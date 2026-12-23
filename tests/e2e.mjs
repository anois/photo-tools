// Uses the app like a person: real clicks and taps, real files, real
// downloads, at four screen sizes.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { sleep } from './lib/chrome.mjs';
import { SELECTORS as S, KNOBS, FIELDS, VENDOR } from './lib/adapter.mjs';
import { ROOT, tempDir } from './lib/env.mjs';
import { unzip } from './lib/unzip.mjs';

const SCREENS = [
  { name: 'desktop 1440x900', width: 1440, height: 900 },
  { name: 'tablet 768x1024', width: 768, height: 1024, touch: true },
  { name: 'phone 390x844', width: 390, height: 844, touch: true },
  { name: 'phone landscape 844x390', width: 844, height: 390, touch: true }
];

// IMG_0001.jpg exists twice, as with two memory cards. `tags` is what exifr
// must read back from every export.
const PHOTOS = [
  { file: 'card-1/IMG_0001.jpg', size: [1200, 800, 20], orientation: 6, tags: { Make: 'FUJIFILM', Model: 'X-T5', LensModel: 'XF23mmF1.4 R LM WR', FNumber: 1.4, ISO: 400, FocalLength: 23 } },
  { file: 'card-1/IMG_0002.jpg', size: [800, 1200, 140], orientation: 1, tags: { Make: 'SONY', Model: 'ILCE-7M4', LensModel: 'FE 35mm F1.8', FNumber: 8, ISO: 100, FocalLength: 35 }, gps: [-33.8568, 151.2153] },
  { file: 'card-2/IMG_0001.jpg', size: [900, 900, 260], orientation: 1, tags: { Make: 'Canon', Model: 'EOS R5', LensModel: 'RF50mm F1.2 L USM', FNumber: 2, ISO: 800, FocalLength: 50 } },
  { file: 'phone/IMG_0002.heic', from: 'files/iphone.heic', tags: { Make: 'Apple', Model: 'iPhone 15 Pro', LensModel: 'iPhone 15 Pro back camera', FNumber: 1.78, ISO: 64, FocalLength: 6.86 }, gps: [31.2305333, 121.4736667] }
];
const TYPED_GPS = [39.9042, -116.4074];

export default async function e2e(ctx) {
  const vendor = (f) => path.join(ctx.headDir, f);
  const exifr = createRequire(import.meta.url)(vendor(VENDOR.exifr));
  const readExif = (bytes) => exifr.parse(Buffer.from(bytes), { translateValues: false, gps: true });

  // As deployed: with a wrong hash the service worker would never install.
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/hash-release.js'), ctx.headDir]);

  const dir = tempDir('e2e');
  const url = await ctx.serve({ files: dir });
  const lab = await ctx.browser.newPage();   // makes the photos, compares pixels
  await lab.goto(url);
  const files = [];
  for (const p of PHOTOS) {
    const file = path.join(dir, p.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (p.from) fs.copyFileSync(path.join(ROOT, 'tests', p.from), file);
    else fs.writeFileSync(file, withExif(vendor(VENDOR.piexif), await lab.eval(`T.photo(${p.size})`), p));
    files.push(file);
  }
  const source = await readExif(fs.readFileSync(files[0]));
  if (source.Make !== 'FUJIFILM' || source.Orientation !== 6) throw new Error('test photos have no EXIF');

  await texts(ctx, url);

  for (const [i, screen] of SCREENS.entries()) {
    if (!ctx.wants(screen.name)) continue;
    const check = (what, ...rest) => ctx.check(`${screen.name}: ${what}`, ...rest);
    const downloads = path.join(dir, `downloads-${i}`);
    fs.mkdirSync(downloads);
    // The service worker is on for the first screen only; the check is slow.
    const page = await ctx.browser.newPage({ ...screen, downloads, sw: i === 0 });
    try { await run({ page, check, downloads, url, files, lab, readExif, sw: i === 0 }); }
    catch (err) { check('run finished', false, err.stack.split('\n').slice(0, 3).join(' ')); }
    const errors = [...new Set(page.errors)];
    check('no console errors', !errors.length, errors.slice(0, 3).join(' | ').slice(0, 400));
    if (ctx.opt.verbose) await page.screenshot(path.join(ctx.out, screen.name.replace(/ /g, '-') + '.png'));
    await page.close();

    async function run({ page, check, downloads, url, files, lab, readExif, sw }) {
      await page.goto(`${url}/head/index.html`);
      if (sw) {
        await page.eval('window.__sameDocument = true');
        await page.waitFor('!!navigator.serviceWorker.controller', 'the service worker to take over');
        await sleep(500);
        check('first visit does not reload itself', await page.eval('window.__sameDocument === true'),
          'photos imported in the first seconds would be lost');
        // Forgotten in the service worker's list: missing offline. Without the
        // release number: old and new files get mixed after an update.
        const [, version] = fs.readFileSync(path.join(ctx.headDir, 'CHANGELOG.md'), 'utf8').match(/^## (\S+)/m);
        const bad = await page.eval(`(async () => {
          const cache = await caches.open('phototools-shell-${version}');
          const cached = (await cache.keys()).map((r) => r.url);
          const loaded = [...document.querySelectorAll('script[src], link[rel=stylesheet]')].map((e) => e.src || e.href)
            .filter((u) => u.startsWith(location.origin));
          return [...loaded.filter((u) => !u.endsWith('?v=${version}') || !cached.includes(u)), ...loaded.length ? [] : ['nothing loaded'],
            ...cached.filter((u) => /CHANGELOG/.test(u) && !u.endsWith('?v=${version}'))];
        })()`);
        check('the service worker keeps every file of this release', !bad.length, bad.join(', '));
      }
      await page.eval(`import('/t/adapter.mjs').then((m) => m.adapt(window).ready()).then((a) => { window.__app = a; })`);

      // ── empty state ──
      await usable(S.importBtn, 'import button');
      await noOverflow('before import');

      // ── import ──
      await page.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
      const chooser = page.once('Page.fileChooserOpened', 3000).catch(() => null);
      await page.eval('window.__papers = __app.logPapers()');
      await press(S.importBtn);
      const opened = await chooser;
      check('import button opens the file dialog', !!opened);
      if (opened) await page.cdp('DOM.setFileInputFiles', { files, backendNodeId: opened.backendNodeId });
      else throw new Error('cannot import');
      await page.waitFor(`__app.photoCount() === ${files.length} && __app.painted()`, 'the imported photos');
      await noOverflow('after import');
      for (const sel of [S.importBtn, S.lookBtn, S.exportBtn]) await usable(sel, `${sel} after import`);
      // The photo info comes late and can make the paper larger.
      const papers = await page.eval('__papers');
      check('the first picture already has its final size', papers.length > 0 && new Set(papers).size === 1, papers.join());
      const ratios = () => page.eval('__app.everything().photos.map((p) => p.cfg.aspect).join()');
      const all = (token) => files.map(() => token).join();
      check('the paper of new photos follows them', await ratios() === all('fit') && papers[0] < 0.9, `${await ratios()}, ${papers[0]}`);

      // ── messages ──
      await page.eval('__app.remove(0)');
      await page.waitFor('__app.toast().undo', 'an undo button in the message about a removed photo');
      await press(S.toastUndo);
      await page.waitFor(`__app.photoCount() === ${files.length} && __app.shown() === 0 && __app.painted()`, 'the photo that undo brings back');
      check('the message after removing a photo brings it back', true);
      const message = [];
      for (const dialog of [false, true]) {
        await page.eval(`__app.showDialog(${dialog}); __app.say('status.exported')`);
        message.push(await inside(S.toast));
      }
      await page.eval(`document.querySelector('${S.toast}').style.visibility = 'hidden'`);
      message.push(await inside(S.toast));
      await page.eval(`document.querySelector('${S.toast}').style.visibility = ''`);
      check('a message is visible above an open dialog', message[0] === message[1] && message[1] !== message[2],
        message[1] === message[2] ? 'nothing is drawn' : 'the dialog covers or dims it');
      await page.eval('__app.showDialog(false)');

      // ── the ratio, for one photo and for all ──
      const imported = await page.eval('JSON.stringify(__app.everything())');
      await press(S.lookTile(3));
      await page.waitFor(`__app.cfg().frame === 'film-35' && __app.painted()`, 'a look for all');
      check('a look brings its own ratio', await ratios() === all('9:16'), await ratios());
      await press(S.lookBtn);
      await press(S.tab('edit'));
      await press(S.ratio('fit'));
      await page.waitFor(`__app.cfg().aspect === 'fit' && __app.painted()`, 'the ratio');
      await press(S.toastAction);
      await page.waitFor('__app.painted()');
      check('one press gives the ratio to all photos', await ratios() === all('fit'), await ratios());
      await press(S.lookBtn);
      await press(S.lookTile(2));
      await page.waitFor(`__app.cfg().frame === 'torn' && __app.painted()`, 'the next look');
      const frames = await page.eval('__app.everything().photos.map((p) => p.cfg.frame).join()');
      check('the next look still reaches all of them', frames === files.map(() => 'torn').join(), frames);
      for (let n = 0; n < 4; n++) await page.eval(`__app.travel('undo'); __app.settled()`);
      check('four undos take all of that back', await page.eval('JSON.stringify(__app.everything())') === imported);
      // Crop has a ratio "as the frame", which this paper has not.
      await page.eval(`__app.openPage('edit'); __app.openCrop()`);
      const asFrame = [await page.eval('__app.canCropAsFrame()')];
      await press(S.cropDone);
      await press(S.ratio('4:3'));
      await page.eval('__app.openCrop()');
      asFrame.push(await page.eval('__app.canCropAsFrame()'));
      await press(S.ratioChip('frame'));
      asFrame.push(await page.eval('__app.cropRatioChosen()'));
      for (let n = 0; n < 5 && await page.eval(`__app.cfg().aspect !== 'fit'`); n++) await page.eval(`__app.travel('undo'); __app.settled()`);
      asFrame.push(await page.eval('__app.canCropAsFrame()'), await page.eval('__app.cropRatioChosen()'));
      check('crop offers the ratio of the frame only where it has one', asFrame.join() === 'false,true,frame,false,free', asFrame.join());
      await press(S.cropDone);
      // Every strip has paper of another size, but the photo in one place.
      await page.eval(`__app.hold('${KNOBS.margin}'); __app.release('${KNOBS.margin}'); new Promise((r) => setTimeout(r, 400)).then(() => __app.settled()).then(() => __app.tryValues())`);
      const off = await page.eval('__app.stripOff()');
      check('trying margins leaves the photo in its place', off.every((v) => v < 2), off.map((v) => v.toFixed(1)).join());
      await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); __app.settled()`);
      check('and nothing of all this is left', await page.eval('JSON.stringify(__app.everything())') === imported);
      await page.eval(`__app.openPage('looks'); __app.settled()`);

      // ── a look, chosen on the page that an import opens ──
      const plain = await page.eval('JSON.stringify(__app.everything())');
      await press(S.lookTile(3));
      await page.waitFor(`__app.cfg().frame === 'film-35' && __app.painted()`, 'the chosen look');
      check('a look is chosen right after the import', true);

      // ── edit the first photo ──
      await press(S.lookBtn);
      for (const name of ['edit', 'caption', 'stickers', 'collage']) await usable(S.tab(name), `tab ${name}`);
      await press(S.tab('edit'));
      await press(S.frameTile('torn'));
      await page.waitFor('__app.painted()');
      check('picking a frame changes the photo', await page.eval(`__app.cfg().frame`) === 'torn');
      await press(S.undo);
      await page.waitFor(`__app.cfg().frame === 'film-35' && __app.painted()`, 'the frame before');
      await press(S.undo);
      await page.waitFor('__app.painted()');
      check('two undos take back the frame and the look', await page.eval('JSON.stringify(__app.everything())') === plain);
      await press(S.frameTile('torn'));
      await page.waitFor(`__app.cfg().frame === 'torn' && __app.painted()`, 'the frame');
      await page.eval(`__app.input('${FIELDS.place}', '${TYPED_GPS.join(', ')}')`);

      // ── a finger on a slider ──
      if (screen.touch) {
        await page.eval(`__app.panelHeight('high')`);
        // The wait: a tap right after the panel has scrolled only stops it.
        const center = () => page.eval(`document.querySelector('${KNOBS.margin}').scrollIntoView({ block: 'center' })`).then(() => sleep(200));
        await center();
        const read = () => page.eval(`({ cfg: JSON.stringify(__app.cfg()), margin: __app.cfg().padding, at: +document.querySelector('${KNOBS.margin}').value, undo: __app.canTravel('undo'), everything: JSON.stringify(__app.everything()) })`);
        const { x, y, w, thumb } = await page.eval(`(() => {
          const s = document.querySelector('${KNOBS.margin}'), b = s.getBoundingClientRect(), t = 22;
          return { x: b.x, y: b.y + b.height / 2, w: b.width, thumb: b.x + t / 2 + (b.width - t) * (s.value - s.min) / (s.max - s.min) };
        })()`);
        const line = (from, dx, dy, n = 8) => Array.from({ length: n + 1 }, (_, i) => ({ x: from + dx * i / n, y: y + dy * i / n }));
        await page.eval(`window.__dimmed = false; new MutationObserver(() => { window.__dimmed ||= __app.dimmed(); }).observe(document.body, { attributes: true })`);
        for (const [where, from] of [['track', x + w * 0.85], ['thumb', thumb]]) {
          for (const [way, dy] of [['up', -90], ['down', 90]]) {
            const before = await read();
            await page.drag(line(from, 3, dy));
            await sleep(300);
            const after = await read();
            const wrong = after.cfg !== before.cfg ? 'the photo changed' : after.at !== before.at ? 'the slider moved' : await page.eval('__dimmed') ? 'the panel was dimmed' : '';
            check(`scrolling ${way} from the ${where} of a slider changes nothing`, !wrong, wrong);
          }
        }
        // No step was added: one undo takes back what was done before the swipes.
        await center();
        const start = await read();
        await page.tap(x + w * 0.85, y);
        await page.waitFor(`__app.cfg().padding !== ${start.margin}`, 'the tap on the slider', 3000).catch(() => {});
        const tapped = await read();
        check('a tap on a slider sets it', tapped.margin > start.margin, `${start.margin} → ${tapped.margin}`);
        await page.drag(line(x + w * 0.85, -w * 0.5, 4), { end: 'hold' });
        const held = await read();
        check('a sideways drag moves a slider at once', held.margin < tapped.margin - 40, `${tapped.margin} → ${held.margin}`);
        await page.waitFor('__app.dimmed()', 'the panel to clear for the photo', 3000);
        await page.release();
        for (const [what, want] of [['drag', tapped], ['tap', start]]) {
          await page.eval(`__app.travel('undo'); __app.settled()`);
          check(`one undo takes back the ${what}`, (await read()).everything === want.everything);
        }
        await page.eval(`__app.travel('undo')`);
        check('the swipes added no undo step', (await read()).cfg !== start.cfg);
        await page.eval(`__app.travel('redo'); __app.settled()`);
        await page.eval(`__app.panelHeight('low')`);
      }

      // ── single export ──
      await press(S.exportBtn);
      await usable(S.exportOne, 'export one');
      await usable(S.exportAll, 'export all');
      await press(S.exportOne);
      const single = await saved(/\.jpe?g$/, 'single export');
      check('single export keeps the EXIF', ...await exifOk(fs.readFileSync(single), PHOTOS[0], TYPED_GPS));

      // ── batch export ──
      await page.waitFor('!__app.exportBusy()', 'the export buttons');
      await press(S.exportAll);
      const zip = await zipOf('batch export');
      check('the ZIP holds every photo', zip.size === files.length && !zip.has('_errors.txt'), [...zip.keys()].join(', '));
      const byModel = new Map();
      for (const [name, bytes] of zip) if (/\.jpe?g$/.test(name)) byModel.set((await readExif(bytes))?.Model, bytes);
      for (const p of PHOTOS) {
        const bytes = byModel.get(p.tags.Model);
        check(`batch export keeps the EXIF of ${p.file}`, ...(bytes ? await exifOk(bytes, p, p === PHOTOS[0] ? TYPED_GPS : p.gps) : [false, 'not in the ZIP']));
      }
      if (byModel.has(PHOTOS[0].tags.Model)) {
        fs.writeFileSync(path.join(downloads, 'batch.jpg'), byModel.get(PHOTOS[0].tags.Model));
        const at = (f) => JSON.stringify('/files/' + path.relative(dir, f));
        const r = await lab.eval(`T.compareUrls(${at(single)}, ${at(path.join(downloads, 'batch.jpg'))}, { max: 64, mean: 0.05 })`);
        check('single and batch export look the same', !r.png, `max ${r.max}  mean ${r.mean}  ${r.size}`);
        if (r.png) ctx.savePng(`${screen.name} single vs batch`, r.png);
      }
      if (!screen.touch) await press(S.modalClose);

      // ── a selection: only those, and as one file when it is one ──
      await page.waitFor('!__app.exportBusy()', 'the export buttons');
      await page.eval(`__app.pressPhoto(1, { ctrlKey: true }); __app.pressPhoto(2, { ctrlKey: true })`);
      await usable(S.exportSelected, 'export selected');
      await press(S.exportSelected);
      const some = await zipOf('export of two selected photos');
      const models = await Promise.all([...some.values()].map(async (bytes) => (await readExif(bytes)).Model));
      check('a selection exports those photos only', models.join() === [PHOTOS[1], PHOTOS[2]].map((p) => p.tags.Model).join(), models.join());
      if (!screen.touch) {
        await press(S.modalClose);
        await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'E', code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 2 | 8 });
        const all = await zipOf('Shift Ctrl E');
        check('Shift Ctrl E exports all, whatever is selected', all.size === files.length, [...all.keys()].join(', '));
        await press(S.modalClose);
        await page.waitFor('!__app.exportBusy()', 'the export buttons');
        fs.rmSync(single);
        fs.rmSync(path.join(downloads, 'batch.jpg'));
        await page.eval(`__app.pressPhoto(1, { ctrlKey: true }); __app.exportOption('png')`);
        await press(S.exportSelected);
        check('one selected photo is one file', /IMG_0001_framed\.png$/.test(await saved(/\.(zip|png)$/, 'export of one selected photo')));
      }

      // HEIC becomes JPEG on import and keeps its location, which must be said.
      await page.waitFor('!__app.exportBusy()', 'the export buttons');
      await page.eval(`__app.exportOption('jpeg'); __app.shows(3)`);
      await press(S.exportOne);
      check('exporting an iPhone photo says that the file holds its location', await page.waitFor('__app.saysLocation()', 'the notice', 20000).then(() => true, () => false));

      // Where the centre of a control is, and whether a click there reaches it.
      function spot(sel) {
        return page.eval(`(() => {
          const e = document.querySelector(${JSON.stringify(sel)});
          if (!e) return { why: 'does not exist' };
          const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          const at = Math.round(b.width) + 'x' + Math.round(b.height) + ' at ' + Math.round(b.x) + ',' + Math.round(b.y);
          if (!b.width || !b.height) return { why: 'is hidden' };
          if (b.left < 0 || b.top < 0 || b.right > ${screen.width} + 0.5 || b.bottom > ${screen.height} + 0.5) return { why: 'is off screen: ' + at };
          const h = document.elementFromPoint(x, y);
          if (!h || !e.contains(h)) return { why: 'is covered by ' + (h ? h.tagName + '.' + h.className : 'nothing') + ': ' + at };
          return { x, y, disabled: !!e.disabled };
        })()`);
      }
      async function usable(sel, what) {
        const s = await spot(sel);
        check(`${what} is on screen and clickable`, !s.why && !s.disabled, s.why || (s.disabled ? 'is disabled' : ''));
      }
      // Clicks once the control is reachable and has stopped moving. A control
      // that never is gets a scripted click, so later steps still run.
      async function press(sel) {
        await page.eval(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'nearest' })`);
        let last;
        for (let n = 0; n < 40; n++) {
          const s = await spot(sel);
          if (!s.why && !s.disabled && last && last.x === s.x && last.y === s.y) return page.tap(s.x, s.y);
          last = s;
          await sleep(50);
        }
        check(`can press ${sel}`, false, last.why || 'is disabled');
        await page.eval(`document.querySelector(${JSON.stringify(sel)}).click()`);
      }
      // A picture of an element without its round ends. Hit tests are no use for
      // one that lets the pointer through.
      async function inside(sel) {
        await page.eval(`Promise.all(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})))`);
        const clip = await page.eval(`(({ x, y, width, height }) => ({ x: x + height / 2, y, width: width - height, height, scale: 1 }))(document.querySelector('${sel}').getBoundingClientRect())`);
        return (await page.cdp('Page.captureScreenshot', { clip })).data;
      }
      async function noOverflow(when) {
        const w = await page.eval('document.scrollingElement.scrollWidth');
        check(`no sideways scrolling ${when}`, w <= screen.width, `content is ${w} px wide`);
      }
      // Touch screens get the share sheet first; the file comes from its
      // download button.
      async function saved(pattern, what) {
        if (!screen.touch) return downloaded(pattern);
        await page.waitFor('__app.shareSheetOpen()', `the share sheet after ${what}`);
        await usable(S.shareGo, `share button after ${what}`);
        await press(S.shareDownload);
        const f = await downloaded(pattern);
        await press(S.shareClose);
        return f;
      }
      // Gone afterwards, so that the next one is not mistaken for it.
      async function zipOf(what) {
        const file = await saved(/\.zip$/, what);
        const zip = await unzip(fs.readFileSync(file));
        fs.rmSync(file);
        return zip;
      }
      async function downloaded(pattern) {
        // Chrome first creates an empty file, then renames the .crdownload over it.
        for (let t = 0; t < 30000; t += 100) {
          const names = fs.readdirSync(downloads);
          const f = names.find((n) => pattern.test(n));
          if (f && fs.statSync(path.join(downloads, f)).size && !names.some((n) => n.endsWith('.crdownload'))) return path.join(downloads, f);
          await sleep(100);
        }
        throw new Error(`nothing downloaded that matches ${pattern}`);
      }
      async function exifOk(bytes, photo, gps) {
        const got = await readExif(bytes) || {};
        const want = { ...photo.tags, Orientation: 1 };
        if (gps) [want.latitude, want.longitude] = gps;
        const bad = Object.keys(want).filter((k) => typeof want[k] === 'number' ? !(Math.abs(got[k] - want[k]) < 1e-4) : got[k] !== want[k]);
        if (!gps && got.latitude != null) bad.push('latitude');
        return [!bad.length, bad.map((k) => `${k} ${got[k]}≠${want[k]}`).join(', ')];
      }
    }
  }
}

// I18N.t gives the English text, or the key itself, for a text that is missing,
// and nobody sees it who reads the other language.
async function texts(ctx, url) {
  const window = {};
  const source = fs.readFileSync(path.join(ctx.headDir, 'i18n.js'), 'utf8').replace('const DICT =', 'const DICT = window.DICT =');
  vm.runInNewContext(source, {
    window, navigator: { language: 'en', platform: '' }, localStorage: { getItem: () => null },
    document: { readyState: 'loading', addEventListener() {} }
  });
  const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => typeof v === 'string' ? [[at + k, v]] : flat(v, at + k + '.'));
  const [zh, en] = ['zh-CN', 'en'].map((l) => new Map(flat(window.DICT[l])));
  const blanks = (text = '') => [...new Set(text.match(/\{\w+\}/g))].sort().join();
  const unequal = [...new Set([...zh.keys(), ...en.keys()])].filter((k) => !zh.get(k) || !en.get(k) || blanks(zh.get(k)) !== blanks(en.get(k)));
  ctx.check('texts: both languages have the same', !unequal.length, unequal.join(', '));

  const code = fs.readdirSync(ctx.headDir, { recursive: true })
    .filter((f) => /\.(js|html)$/.test(f) && !/^(vendor|logos|fonts)\b|^i18n\.js$/.test(f))
    .map((f) => fs.readFileSync(path.join(ctx.headDir, f), 'utf8')).join('\n')
    .replace(/^\s*(\/?\*|\/\/).*$/gm, '');   // comments
  // 'frame.radius', and the start of a key put together at run time: 'frame.'
  const named = new Set([...code.matchAll(/['"`]([a-z]\w*(?:\.[\w-]+)+|(?:[a-z]\w*\.)+)['"`$]/gi)].map((m) => m[1])
    .filter((k) => Object.hasOwn(window.DICT.en, k.split('.')[0]) && !k.endsWith('.js')));
  const starts = [...named].filter((k) => k.endsWith('.'));
  const missing = [...named].filter((k) => k.endsWith('.') ? ![...en.keys()].some((e) => e.startsWith(k)) : !en.has(k));
  const page = await ctx.browser.newPage();
  await page.goto(`${url}/head/index.html`);   // with the rows that are made from the frames
  missing.push(...await page.eval(`(() => {
    const names = ['data-i18n', 'data-i18n-title', 'data-i18n-aria-label'];
    return [...document.querySelectorAll(names.map((n) => '[' + n + ']'))].flatMap((e) => names.map((n) => e.getAttribute(n)))
      .filter((k) => k && I18N.t(k) === k);
  })()`));
  await page.close();
  ctx.check('texts: every text in use exists', named.size > 200 && !missing.length, missing.join(', ') || `only ${named.size} found`);

  const unused = [...en.keys()].filter((k) => !named.has(k)
    && !(starts.some((s) => k.startsWith(s)) && new RegExp(`(?<![\\w-])${k.split('.').pop()}(?![\\w-])`).test(code)));
  ctx.check('texts: none is left over', !unused.length, unused.join(', '));
}

// Uses the vendored piexif, which expects a browser global.
function withExif(lib, dataUrl, { tags, orientation, gps }) {
  const window = {};
  vm.runInNewContext(fs.readFileSync(lib, 'utf8'), { window, atob, btoa });
  const { piexif } = window;
  const { ImageIFD: I, ExifIFD: E, GPSIFD: G, GPSHelper } = piexif;
  const exif = {
    '0th': { [I.Make]: tags.Make, [I.Model]: tags.Model, [I.Orientation]: orientation },
    Exif: {
      [E.LensModel]: tags.LensModel, [E.FNumber]: [Math.round(tags.FNumber * 10), 10], [E.ISOSpeedRatings]: tags.ISO,
      [E.FocalLength]: [tags.FocalLength, 1], [E.ExposureTime]: [1, 250], [E.DateTimeOriginal]: '2024:05:17 08:09:10'
    },
    GPS: gps ? {
      [G.GPSLatitudeRef]: gps[0] < 0 ? 'S' : 'N', [G.GPSLatitude]: GPSHelper.degToDmsRational(Math.abs(gps[0])),
      [G.GPSLongitudeRef]: gps[1] < 0 ? 'W' : 'E', [G.GPSLongitude]: GPSHelper.degToDmsRational(Math.abs(gps[1]))
    } : {}
  };
  const jpeg = Buffer.from(dataUrl.split(',')[1], 'base64').toString('latin1');
  return Buffer.from(piexif.insert(piexif.dump(exif), jpeg), 'latin1');
}
