// The layout at nine screens: the photo is never covered or blurred, every
// control can be reached and hit, and fingers, keys, the Back button and
// dropped files do what they should.
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from './lib/chrome.mjs';
import { SELECTORS as S, KNOBS, FIELDS, PLACES as P, HIDDEN, NOT_EVERYWHERE } from './lib/adapter.mjs';
import { tempDir } from './lib/env.mjs';

// The last three are phones with the bars of their browser showing. `insets`
// (top, right, bottom, left) stand for a notch and a home indicator.
const SCREENS = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 390, height: 844, insets: [47, 0, 34, 0] },
  { width: 844, height: 390 },
  { width: 844, height: 390, insets: [0, 47, 21, 47] },
  { width: 390, height: 664 },
  { width: 375, height: 553 },
  { width: 844, height: 330, insets: [0, 47, 21, 47] }
];
const TABS = ['edit', 'caption', 'stickers', 'collage'];
const LANGUAGES = ['en', 'zh-CN'];
const label = (s) => `${s.width}x${s.height}${s.insets ? ' with insets' : ''}`;

export default async function layout(ctx) {
  const url = `${await ctx.serve()}/head/index.html`;
  const dir = tempDir('layout');
  const controls = new Map();   // screen -> what can be used there

  // `run` gets the page and `check`; anything it throws fails the check.
  async function session(name, screen, run, photos = 2) {
    if (!ctx.wants(name)) return;
    const check = (what, ...rest) => ctx.check(`${name}: ${what}`, ...rest);
    const page = await ctx.browser.newPage({ ...screen, touch: screen.width !== 1440 });
    try {
      await page.goto(url);
      await page.eval(`(${lab})(${JSON.stringify({ P, HIDDEN: [...HIDDEN, ...NOT_EVERYWHERE], insets: screen.insets })})`);
      await page.eval(`L.photos(${photos})`);
      await run({ page, check, ...tools(page) });
    } catch (err) { check('run finished', false, err.stack.split('\n').slice(0, 3).join(' ')); }
    check('no errors in the page', !page.errors.length, page.errors.slice(0, 3).join(' | ').slice(0, 400));
    await page.close();
  }

  const queue = [...SCREENS];
  const lane = async () => { for (let s; (s = queue.shift());) await session(label(s), s, (t) => states(s, controls, t)); };
  await Promise.all([lane(), lane(), lane()]);

  const [first, ...others] = controls;
  if (first) for (const [name, ids] of others) {
    const known = (id) => !NOT_EVERYWHERE.includes(id);
    const odd = [...first[1].filter((id) => !ids.includes(id)), ...ids.filter((id) => !first[1].includes(id))].filter(known);
    ctx.check(`${name}: has the same controls as ${first[0]}`, !odd.length, odd.join(', '));
  }

  const phone = SCREENS[2], wide = SCREENS[0];
  await session('typing', phone, typing);
  await session('typing in landscape', SCREENS[4], typingLandscape);
  await session('typing on a tablet', SCREENS[1], typingTablet);
  await session('keys', wide, keys);
  await Promise.all([['low', phone], ['high', phone], ['low', SCREENS[4]], ['low', SCREENS[1]]].map(([height, screen]) =>
    session(`sliders at ${label(screen)}, ${height}`, screen, (t) => sliders(t, height))));
  await session('sliders with a mouse', wide, slidersMouse);
  await session('gestures', phone, gestures);
  await session('zoom', phone, zoom);
  await session('crop', phone, crop);
  await session('crop with a mouse', wide, cropMouse);
  await session('sticker', SCREENS[6], sticker);
  await session('sticker with a mouse', wide, stickerMouse);
  for (const aspect of ['9:16', 'fit']) await session(`sticker on ${aspect === 'fit' ? 'paper that follows the photo' : aspect}`, phone, (t) => stickerPaper(t, aspect));
  await session('before', wide, before);
  await session('tiles', phone, tiles, 30);
  await Promise.all([wide, SCREENS[1], phone, SCREENS[4]].map((screen) => session(`presses at ${label(screen)}`, screen, (t) => presses(t, screen))));
  await Promise.all([['what a press hits', partsOnNumbers], ['presses with a mouse', pressesMouse], ['crop by key and double click', cropKeys]]
    .map(([name, run]) => session(name, wide, run)));
  await Promise.all([['low', phone], ['high', phone], ['', SCREENS[1]], ['', SCREENS[4]]].map(([height, screen]) =>
    session(`margins at ${label(screen)}${height && ', ' + height}`, screen, (t) => margins(t, height))));
  await Promise.all([['bars', phone, bars], ['bars and swipes', phone, barSwipes], ['margins with a mouse', wide, marginsMouse]]
    .map(([name, screen, run]) => session(name, screen, run)));
  await session('back', phone, back);
  await session('several photos', wide, severalMouse, 5);
  await session('several photos by touch', phone, severalTouch, 5);
  await session('collage without a photo', phone, collageEmpty, 0);
  await session('cloud', wide, cloud);
  await session('cloud by touch', phone, cloud);
  await session('drop', wide, (t) => drop(t, dir));
}

function tools(page) {
  // Where the centre of a control is, after bringing it into view.
  const spot = (sel) => page.eval(`(() => {
    const e = document.querySelector(${JSON.stringify(sel)});
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const b = e.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width };
  })()`);
  async function tap(sel) {
    const { x, y } = await spot(sel);
    await page.tap(x, y);
    await sleep(60);
  }
  async function key(key, { ctrl = false, repeat = 0 } = {}) {
    const code = key.length === 1 ? 'Key' + key.toUpperCase() : key;
    const windowsVirtualKeyCode = { Tab: 9, ArrowRight: 39, ArrowLeft: 37, Delete: 46, Escape: 27, Enter: 13 }[key] || key.toUpperCase().charCodeAt(0);
    const send = (type, more) => page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode, modifiers: ctrl ? 2 : 0, ...more });
    const down = key === 'Enter' ? { text: '\r' } : {};   // without it Enter presses no button
    await send(down.text ? 'keyDown' : 'rawKeyDown', down);
    for (let n = 0; n < repeat; n++) await send(down.text ? 'keyDown' : 'rawKeyDown', { ...down, autoRepeat: true });
    await send('keyUp');
    await sleep(60);
  }
  return { spot, tap, key };
}

// Runs once in every page; `L` holds what the checks measure with.
async function lab({ P, HIDDEN, insets }) {
  const app = window.__app = await (await import('/t/adapter.mjs')).adapt(window).ready();
  if (insets) ['top', 'right', 'bottom', 'left'].forEach((side, i) => document.documentElement.style.setProperty('--safe-' + side, insets[i] + 'px'));
  const [top, right, bottom, left] = insets || [0, 0, 0, 0];
  const $ = (sel) => document.querySelector(sel);
  const box = (e) => e.getBoundingClientRect();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = (e) => e.id ? '#' + e.id : (e.closest('[id]')?.id || '') + ' ' + (e.dataset.val || e.dataset.loc || e.dataset.action || e.dataset.history || e.className || e.tagName);
  // A check box, a file or a color field is used through its label.
  const face = (e) => e.matches('[type=checkbox], [type=radio], [type=file], [type=color]') ? e.closest('label') || e : e;
  const reach = (e) => { const b = box(face(e)); return b.width > 0 && b.height > 0 && getComputedStyle(face(e)).visibility === 'visible' && getComputedStyle(face(e)).opacity > 0; };
  // Not what is folded away, and not links in running text.
  const list = (root) => [...root.querySelectorAll('button, a[href], input, select, textarea, summary, [role=option]')]
    .filter((e) => !e.matches('details:not([open]) > :not(summary) *, details:not([open]) > :not(summary), p a, li a'));
  // What the open page must offer: the tabs and the three buttons below them,
  // or the export buttons; and always the bars.
  function current() {
    const { page, high } = app.panelState();
    const isTab = !!$('#tab-' + page);
    const away = ['.panel-page[hidden]', '.panel-head[hidden]', !isTab && P.tabs, !(isTab && high) && P.foot, page !== 'export' && P.actions].filter(Boolean).join();
    return [P.topBar, P.roll, P.panel].flatMap((sel) => list($(sel))).filter((e) => !e.closest(away));
  }

  window.L = {
    // One landscape, one portrait and so on. Drawn once: encoding can take a
    // second each in headless Chrome.
    async photos(count) {
      L.pictures ||= await Promise.all([[600, 400, 'tan'], [400, 600, 'teal']].map(([w, h, color]) => {
        const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
        g.fillStyle = color;
        g.fillRect(0, 0, w, h);
        return c.convertToBlob({ type: 'image/jpeg' });
      }));
      const files = Array.from({ length: count }, (_, i) => {
        const n = app.photoCount() + i;
        return new File([L.pictures[n % 2]], `photo-${n}.jpg`, { type: 'image/jpeg', lastModified: n });
      });
      const want = app.photoCount() + count;
      await app.importFiles(files);
      while (app.photoCount() < want) await pause(20);
      await L.rest();
    },
    // Opens the cloud gallery; `L.saved` collects what it saves.
    async cloud(count) {
      L.saved = app.saves();
      await app.openCloud(Array.from({ length: count }, (_, i) => new File([L.pictures[i % 2]], `cloud-${i}-with-a-long-name-from-a-camera.jpg`)));
      await L.rest();
    },
    // Content wider than its place.
    wider: (sel) => [...document.querySelectorAll(sel)].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis').map((e) => `${name(e)} ${e.scrollWidth} > ${e.clientWidth}`).join(' | '),
    // Rows of equal buttons that end where the row does, two of them.
    rows(sel) {
      const row = box($(sel)), rows = new Map();
      for (const b of [...$(sel).children].map(box)) rows.set(Math.round(b.top), [...rows.get(Math.round(b.top)) || [], b]);
      if (rows.size !== 2) return `${rows.size} rows`;
      return [...rows.values()].filter((r) => r[0].left - row.left > 8 || row.right - r.at(-1).right > 8).map((r) => `from ${Math.round(r[0].left - row.left)} to ${Math.round(row.right - r.at(-1).right)} before the end`).join(', ');
    },
    lines(sel, most) {
      const n = Math.round($(sel).clientHeight / parseFloat(getComputedStyle($(sel)).lineHeight));
      return n <= most ? '' : `${n} lines`;
    },
    // Nothing moves and nothing is being drawn.
    async rest() {
      await pause(30);
      await Promise.all(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity && !a.effect.target?.matches(P.lit)).map((a) => a.finished.catch(() => {})));
      await app.settled();
      await pause(30);
    },
    ids: () => current().filter(reach).map(name),
    unfold() { for (const d of $(P.panel).querySelectorAll('details')) d.open = true; },
    // What hides the photo, or null.
    photo(sel = P.photo) {
      const stage = $(P.stage), photo = $(sel), b = box(photo), s = box(stage);
      if (b.width < 60 || b.height < 60) return `the photo is only ${b.width}x${b.height}`;
      if (b.left < s.left - 0.5 || b.top < s.top - 0.5 || b.right > s.right + 0.5 || b.bottom > s.bottom + 0.5) return 'the photo sticks out of the stage';
      for (const sel of [P.panel, P.roll, P.topBar]) {
        const o = box($(sel));
        if (o.width && o.height && o.left < s.right - 0.5 && o.right > s.left + 0.5 && o.top < s.bottom - 0.5 && o.bottom > s.top + 0.5) return sel + ' overlaps the stage';
      }
      for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
        const at = document.elementFromPoint(b.x + b.width * (i + 0.5) / 24, b.y + b.height * (j + 0.5) / 24);
        if (!stage.contains(at)) return `covered by ${at ? name(at) : 'nothing'} at ${i},${j}`;
      }
      for (let e = photo; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (c.filter !== 'none' || c.opacity < 1) return `${name(e)} has filter ${c.filter}, opacity ${c.opacity}`;
      }
      for (const e of document.body.querySelectorAll('*')) {
        const o = box(e);
        if (o.width && o.height && o.left < b.right && o.right > b.left && o.top < b.bottom && o.bottom > b.top && getComputedStyle(e).backdropFilter !== 'none') return `${name(e)} blurs what is behind it`;
      }
      return null;
    },
    // Controls of `root` (or of the state) that cannot be hit or are too small.
    // Dialogs may have parts that wait for something, so there only what shows counts.
    unusable(touch, root) {
      const wrong = [];
      for (const e of root ? list($(root)).filter(reach) : current()) {
        if (!reach(e)) {
          if (!HIDDEN.some((sel) => e.matches(sel))) wrong.push(name(e) + ' is hidden');
          continue;
        }
        const f = face(e);
        f.scrollIntoView({ block: 'center', inline: 'center' });
        const b = box(f), x = b.x + b.width / 2, y = b.y + b.height / 2;
        const size = `${Math.round(b.width)}x${Math.round(b.height)} at ${Math.round(b.x)},${Math.round(b.y)}`;
        if (x < left || y < top || x > innerWidth - right || y > innerHeight - bottom || b.left < left - 0.5 || b.right > innerWidth - right + 0.5) wrong.push(`${name(e)} is outside: ${size}`);
        else if (!f.contains(document.elementFromPoint(x, y))) wrong.push(`${name(e)} is covered by ${name(document.elementFromPoint(x, y))}: ${size}`);
        else if (touch && (b.width < 43.5 || b.height < 43.5)) wrong.push(`${name(e)} is small: ${size}`);
      }
      return wrong.slice(0, 8).join(' | ');
    },
    // Is it wholly on the stage? Empty when it is.
    onStage(sel) {
      const b = box($(sel)), s = box($(P.stage));
      return b.width && b.left >= s.left && b.right <= s.right && b.top >= s.top && b.bottom <= s.bottom ? ''
        : `${sel} ${[b.left, b.right, b.top, b.bottom].map(Math.round)}, stage ${[s.left, s.right, s.top, s.bottom].map(Math.round)}`;
    },
    // The photo takes the room there is, with enough pixels. Empty when it does.
    fills() {
      const photo = $(P.photo), b = box(photo), c = getComputedStyle(photo.parentElement);
      const room = [photo.parentElement.clientWidth - 2 * parseFloat(c.paddingLeft), photo.parentElement.clientHeight - 2 * parseFloat(c.paddingTop)];
      if (Math.abs(Math.max(b.width / room[0], b.height / room[1]) - 1) > 0.01) return `${b.width}x${b.height} in ${room.join('x')}`;
      if (Math.abs(b.width / b.height - photo.width / photo.height) > 0.02) return `${photo.width}x${photo.height} pixels shown as ${b.width}x${b.height}`;
      return photo.width >= b.width - 2 || Math.min(photo.width, photo.height) >= 1438 ? '' : `${photo.width} pixels on ${b.width}`;
    },
    // The chosen item of a row can be seen without scrolling. Empty when it can.
    chosen(sel) {
      const i = box($(sel + ' .active')), r = box($(sel));
      return i.left >= r.left - 1 && i.right <= r.right + 1 ? '' : `${Math.round(i.left)} to ${Math.round(i.right)} in ${Math.round(r.left)} to ${Math.round(r.right)}`;
    },
    // Below this a finger cannot reach every value.
    shortSliders: () => [...document.querySelectorAll(P.sliders)].filter((e) => e.offsetWidth && e.offsetWidth < 130).map((e) => `${name(e)} ${e.offsetWidth}`).join(', '),
    // Without scrolling to them.
    offScreen: (sel) => [...document.querySelectorAll(sel)].filter((e) => {
      const b = box(e);
      return !b.width || b.left < left || b.top < top || b.right > innerWidth - right + 0.5 || b.bottom > innerHeight - bottom + 0.5
        || !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    }).map(name).join(', '),
    // Content wider than its place. Rows made for scrolling sideways are fine on phones.
    tooWide(strict) {
      const page = document.scrollingElement;
      const wrong = [];
      if (page.scrollWidth > innerWidth || page.scrollHeight > innerHeight || scrollX || scrollY) wrong.push(`the page scrolls: ${page.scrollWidth}x${page.scrollHeight}`);
      if ($(P.body).scrollWidth > $(P.body).clientWidth) wrong.push(`the panel scrolls sideways by ${$(P.body).scrollWidth - $(P.body).clientWidth}`);
      if (strict) for (const e of $(P.panel).querySelectorAll('*')) {
        if (e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !e.matches('input, select, canvas') && getComputedStyle(e).textOverflow !== 'ellipsis') wrong.push(`${name(e)} ${e.scrollWidth} > ${e.clientWidth}`);
      }
      return wrong.slice(0, 5).join(' | ');
    },
    // Corners that something else is in front of, that far from their middle.
    grips(from) {
      const b = box($(P.cropFrame));
      return [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].flatMap(([x, y]) =>
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => document.elementFromPoint(x + i * from, y + j * from))
          .filter((e) => e?.dataset.side?.length !== 2).map((e) => `${Math.round(x)},${Math.round(y)}: ${e ? name(e) : 'nothing'}`)).join(' | ');
    },
    // The same for the handles of the sticker, and for its middle, which moves it.
    stickerGrips(from) {
      const wrong = [], round = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (const e of [$(P.sealBox), ...document.querySelectorAll(P.sealGrips)]) {
        const b = box(e), x = b.x + b.width / 2, y = b.y + b.height / 2;
        for (const [i, j] of round) {
          const hit = document.elementFromPoint(x + i * from, y + j * from), grip = hit?.closest('[data-grip]');
          if (!$(P.stage).contains(hit) || (grip || null) !== (e.matches(P.sealBox) ? null : e)) wrong.push(`${e.dataset.grip || 'middle'} at ${Math.round(x + i * from)},${Math.round(y + j * from)}: ${hit ? grip?.dataset.grip || name(hit) : 'nothing'}`);
        }
      }
      return wrong.join(' | ');
    },
    box: (sel) => { const { x, y, width, height, right, bottom } = box($(sel)); return { x, y, width, height, right, bottom }; },
    stops: () => [...document.querySelectorAll('button, a[href], input, select, summary, [tabindex]')].filter((e) => e.tabIndex >= 0 && !e.disabled && e.checkVisibility({ visibilityProperty: true })).length
  };
}

// Every page of the panel on one screen.
async function states(screen, controls, { page, check, tap }) {
  const touch = screen.width !== 1440;
  const upright = screen.width < 560;   // the panel has two heights there
  const strict = !touch || screen.width === 768;   // no rows that scroll sideways
  const seen = new Set();
  const pages = [
    ...TABS.flatMap((p) => upright ? [[p, 'low'], [p, 'high']] : [[p]]),
    ...(upright ? [['looks', 'low'], ['looks', 'high']] : [['looks']]),
    ['export'], ['crop']
  ];
  check('an import opens the looks', await page.eval('__app.pageOpen()') === 'looks');

  for (const [name, height] of pages) {
    const state = height ? `${name}, ${height}` : name;
    if (height) await page.eval(`__app.panelHeight('${height}')`);
    await page.eval(`__app.openPage('${name}'); L.rest()`);
    if (name === 'crop') await page.waitFor('__app.cropReady()');
    const hidden = await page.eval(`L.photo('${name === 'crop' ? P.cropFrame : P.photo}')`);
    check(`${state}: the photo is in full view`, !hidden, hidden || '');
    if (upright) {
      const { height: h } = await page.eval(`L.box('${P.stage}')`);
      check(`${state}: the photo has 40% of the screen`, h >= 0.4 * screen.height - 1, `${Math.round(h)} of ${screen.height}`);
    }
    const main = name === 'export' ? P.actions : name === 'crop' ? P.cropMain : TABS.includes(name) && height !== 'low' ? P.foot : null;
    if (main) {
      const off = await page.eval(`L.offScreen('${main}')`);
      check(`${state}: the main commands need no scrolling`, !off, off);
    }
    if (name === 'edit' && screen.width === 768) {
      const [content, room] = await page.eval(`(({ scrollHeight, clientHeight }) => [scrollHeight, clientHeight])(document.querySelector('${P.body}'))`);
      check(`${state}: is at most two screens of the panel`, content <= 2 * room, `${content} in ${room}`);
    }
    for (const language of LANGUAGES) {
      await page.eval(`__app.language('${language}'); L.rest()`);
      const wide = await page.eval(`L.tooWide(${strict})`);
      check(`${state}: nothing is too wide in ${language}`, !wide, wide);
    }
    const short = await page.eval(`L.unfold(); L.shortSliders()`);
    check(`${state}: every slider is long enough to set`, !short, short);
    const wrong = await page.eval(`L.unusable(${touch})`);
    check(`${state}: every control can be reached`, !wrong, wrong);
    for (const id of await page.eval('L.ids()')) seen.add(id);
  }
  // The menus and dialogs, by hand: what opens them is tested elsewhere.
  if (touch) {
    for (const [sel, open, close] of [
      ...P.menus.map((m) => [m, `__app.openMenuAt('${m}')`, '__app.closeMenu()']),
      ...P.dialogs.map((d) => [d, `document.querySelector('${d}').showModal()`, `document.querySelector('${d}').close()`])
    ]) {
      await page.eval(`${open}; L.rest()`);
      const wrong = await page.eval(`L.unusable(true, '${sel}')`);
      check(`${sel}: every control can be reached`, !wrong, wrong);
      await page.eval(`${close}; L.rest()`);
    }
  }
  // The cloud gallery with photos in it.
  await page.eval(`L.cloud(9)`);
  for (const language of LANGUAGES) {
    await page.eval(`__app.language('${language}'); L.rest()`);
    const wrong = await page.eval(`L.offScreen('${P.cloudMain}') || L.unusable(${touch}, '${P.cloud}') || L.wider('${P.cloudParts}')`);
    check(`the cloud gallery fits in ${language}`, !wrong, wrong);
  }
  await page.eval(`__app.closeCloud(); L.rest()`);
  controls.set(label(screen), [...seen]);

  // What Edit shows only for a ratio of your own, or without a frame.
  await page.eval(`__app.openPage('edit'); __app.panelHeight('high'); L.rest()`);
  for (const language of LANGUAGES) {
    const row = await page.eval(`__app.language('${language}'); L.rest().then(() => L.rows('${P.ratioRow}') || L.wider('${P.ratioRow} button'))`);
    check(`the ratios are two full rows in ${language}`, !row, row);
    for (const [key, run] of [
      ['marginAtLeast', `__app.ratio('3:4')`],
      [touch ? 'marginPullTouch' : 'marginPull', `__app.ratio('fit')`],
      ['marginCaption', `__app.ratio('fit'); __app.input('${FIELDS.make}', 'LEICA'); __app.set('padding', 20)`],
      ['marginTight', `__app.chooseFrame('slide-mount'); __app.hold('${KNOBS.margin}'); for (const side of ['top', 'right', 'bottom', 'left']) __app.input('#padding-' + side, 0); __app.release('${KNOBS.margin}')`]
    ]) {
      const before = await page.eval('JSON.stringify(__app.cfg())');
      await page.eval(`${run}; L.rest()`);
      const wrong = await page.eval(`(__app.marginNote() === '${key}' ? '' : 'it says ' + __app.marginNote()) || L.lines('${P.marginNote}', 3) || L.unusable(${touch}, '${P.body}') || L.tooWide(${strict})`);
      check(`the note ${key} fits in ${language}`, !wrong, wrong);
      await page.eval(`__app.setAll(${before}); __app.shows(0); L.rest()`);
    }
  }
  await page.eval(`__app.ownRatio(); L.rest()`);
  const ratio = await page.eval(`L.unusable(${touch}, '${P.ratio}') || L.tooWide(${strict})`);
  check('the fields for another ratio can be used', !ratio && await page.eval(`L.box('${P.ratio}').height > 0`), ratio);
  for (const frame of ['halftone', 'none']) {
    await page.eval(`__app.chooseFrame('${frame}'); L.rest()`);
    const wrong = await page.eval(`L.unusable(${touch}, '${P.body}') || L.tooWide(${strict})`);
    check(`${frame}: every control can be reached`, !wrong, wrong);
  }
  // And Caption: without one, with the longest notes, and with values of your own.
  for (const [what, run] of [
    ['without a caption', `__app.chooseFrame('halftone')`],
    ['without a frame', `__app.chooseFrame('none')`],
    ['with its notes', `__app.chooseFrame('torn'); __app.chooseTemplate('slate'); __app.set('padding', 0); __app.captionAt('left')`],
    ['with typed values', `__app.input('${FIELDS.make}', 'LEICA CAMERA AG'); __app.input('${FIELDS.place}', 'Paris'); __app.leave('${FIELDS.place}')`]
  ]) for (const language of LANGUAGES) {
    await page.eval(`__app.language('${language}'); __app.openPage('caption'); ${run}; L.rest()`);
    const wrong = await page.eval(`L.unusable(${touch}, '${P.body}') || L.tooWide(${strict})`);
    check(`caption ${what}: every control can be reached in ${language}`, !wrong, wrong);
  }
  // And Stickers with one, as it comes: small, near a corner.
  await page.eval(`__app.openPage('stickers'); __app.sticker(120, 80).then(() => L.rest())`);
  for (const height of upright ? ['low', 'high'] : ['high']) {
    await page.eval(`__app.panelHeight('${height}'); L.rest()`);
    for (const language of LANGUAGES) {
      await page.eval(`__app.language('${language}'); L.rest()`);
      const wrong = await page.eval(`L.photo() || L.unusable(${touch}, '${P.body}') || L.tooWide(${strict})`);
      check(`a sticker, ${height}: every control can be reached in ${language}`, !wrong, wrong);
    }
    const off = await page.eval(`document.querySelector('${P.body}').scrollTop = 0; L.offScreen('${P.sealMain}')`);
    check(`a sticker, ${height}: replace, opacity and remove need no scrolling`, !off, off);
    const hit = await page.eval(`L.stickerGrips(${touch ? 21 : 11})`);
    check(`a sticker, ${height}: it and its handles can be taken`, !hit, hit);
  }
  // Collage with every field filled, and a selection in the roll with its menu.
  await page.eval(`__app.openPage('collage'); __app.panelHeight('low'); L.rest()`);
  const layouts = await page.eval(`L.offScreen('${P.layout('off')}, ${P.layout('2x2')}')`);
  check('every collage layout is in view', !layouts, layouts);
  await tap(P.layout('2x2'));
  await page.eval(`L.pictures.reduce((before, b, i) => before.then(() => __app.fillSlot(new File([b], 'a photo with a very long name ' + i + '.jpg', { type: 'image/jpeg' }), i)), Promise.resolve()).then(() => new Promise((r) => setTimeout(r, 300))).then(() => L.rest())`);
  if (upright) check('choosing one makes room for its photos', !await page.eval(`L.offScreen('${P.slot(1)}')`));
  await page.eval(`__app.pressPhoto(0, { ctrlKey: true }); __app.pressPhoto(1, { ctrlKey: true }); L.rest()`);
  for (const language of LANGUAGES) {
    await page.eval(`__app.language('${language}'); L.rest()`);
    const wrong = await page.eval(`L.photo() || L.unusable(${touch}, '${P.body}') || L.tooWide(${strict})`);
    check(`a collage: every control can be reached in ${language}`, !wrong, wrong);
    const roll = await page.eval(`L.unusable(${touch}, '${P.roll}') || L.offScreen('${P.picked}') || (__app.pickedText() ? '' : 'does not say how many')`);
    check(`a selection: every control can be reached in ${language}`, !roll, roll);
    await page.eval(`__app.moreMenu(); L.rest()`);
    const menu = await page.eval(`L.unusable(${touch}, '${P.rollMenu}') || L.offScreen('${P.rollMenu}')`);
    check(`and in its menu in ${language}`, !menu, menu);
    await page.eval(`__app.closeMenu(); __app.openPage('export'); L.rest()`);
    const out = await page.eval(`L.offScreen('${P.actions}') || L.photo() || L.unusable(${touch}, '${P.panel}') || L.tooWide(${strict})`);
    check(`and exported in ${language}`, !out && await page.eval(`document.querySelectorAll('${P.actions}').length`) === 3, out);
    await page.eval(`__app.openPage('collage'); L.rest()`);
  }
  await tap(P.picked);
  check('one press ends the selection', await page.eval(`!__app.picked() && !__app.pickedText()`));

  const back = await page.eval(`document.querySelectorAll('${P.fieldReset}').length`);
  check('every value of your own can be taken back', back === 2, `${back} buttons`);
  await page.eval(`__app.edits.reset(); __app.chooseFrame('frosted-noir'); L.rest()`);

  // Crop: the handles, the fields for a ratio, and a collage, which has a note.
  await page.eval(`__app.openCrop().then(() => L.rest())`);
  const grips = await page.eval(`L.grips(${touch ? 21 : 11})`);
  check('every corner of the crop frame can be taken', !grips, grips);
  const edges = await page.eval(`[...document.querySelectorAll('${P.cropEdges}')].filter((e) => e.offsetWidth).length`);
  check('its edges are offered to a mouse only', edges === (touch ? 0 : 4), `${edges} edges`);
  const unnamed = await page.eval(`L.offScreen('${P.angleLabel}')`);
  check('the angle has its name beside it', !unnamed, unnamed);
  const done = await page.eval(`L.box('${S.cropDone}').y`);
  await page.eval(`__app.cropRatio('custom'); L.rest()`);
  const moved = await page.eval(`L.box('${S.cropDone}').y`) - done;
  check('Done stays where it is when a ratio is typed', Math.abs(moved) < 0.5, `moved by ${moved}`);
  await page.eval(`__app.input('${P.cropWide}', '300'); __app.input('${P.cropHigh}', '1'); document.querySelector('${P.cropOk}').click(); L.rest()`);
  for (const language of LANGUAGES) {
    await page.eval(`__app.language('${language}'); L.rest()`);
    const bad = await page.eval(`L.offScreen('${P.cropBad}, ${P.cropMain}') || L.tooWide(${strict})`);
    check(`a ratio that is too long gets its answer beside it in ${language}`, !bad, bad);
  }
  await page.eval(`document.querySelector('${P.cropBack}').click(); L.rest()`);
  const chips = await page.eval(`document.activeElement === document.querySelector('${P.cropCustom}') && !document.querySelector('${P.cropBad}').offsetWidth && !__app.cfg().crop`);
  check('its Back shows the ratios again and changes nothing', chips);
  await page.eval(`__app.edits.collage(); __app.set('padding', 60); L.rest()`);
  const full = await page.eval(`L.offScreen('${P.cropMain}') || L.tooWide(${strict})`);
  check('the crop page has room for its note', !full, full);
  await page.eval(`__app.cropRatio('custom'); L.rest()`);
  const own = await page.eval(`L.unusable(${touch}, '${P.panel}') || L.tooWide(${strict})`);
  check('the fields for another crop can be used', !own && await page.eval(`L.box('${P.cropFields}').height > 0`), own);
  await page.eval(`__app.travel('undo'); __app.openPage('edit'); L.rest()`);

  // A message with two buttons, a long one, and pictures of any shape.
  await page.eval(`__app.shows(1); L.rest()`);
  await page.eval(`__app.look(2); L.rest()`);
  await page.eval(`L.photos(1)`);
  await page.eval(`__app.set('padding', 33); L.rest()`);
  await page.eval(`__app.shows(0); __app.set('padding', 44); L.rest().then(() => { __app.edits.lookToAll(); return L.rest(); })`);
  const two = await page.eval(`(__app.toast().action && __app.toast().undo ? '' : 'a button is missing') || L.onStage('${S.toast}') || L.unusable(${touch}, '${S.toast}')`);
  check('a message with two buttons fits', !two, two);
  await page.eval(`__app.openPage('collage'); __app.say('caption.compat.narrow', 'long'); L.rest()`);
  const out = await page.eval(`L.onStage('${S.toast}')`);
  check('a long message stays on the stage', !out, out);
  for (const [aspect, n, what] of [['1:1', 0, 'a 1:1'], ['16:9', 0, 'a 16:9'], ['9:16', 0, 'a 9:16'], ['fit', 0, 'the own wide'], ['fit', 1, 'the own tall']]) {
    await page.eval(`__app.shows(${n}); __app.set('aspect', '${aspect}'); L.rest()`);
    const wrong = await page.eval('L.fills()');
    check(`${what} picture fills the stage`, !wrong, wrong);
  }
  await page.eval(`__app.shows(0); L.rest()`);

  // Leaving a page gives back what was there before.
  const at = () => page.eval(`(() => [L.box('${P.stage}').height, document.querySelector('${P.body}').scrollTop, __app.pageOpen()].join())()`);
  for (const height of upright ? ['low', 'high'] : ['low']) {
    await page.eval(`__app.panelHeight('${height}'); __app.openPage('caption'); document.querySelector('${P.body}').scrollTop = 60; L.rest()`);
    const before = await at();
    await page.eval(`__app.openPage('export'); L.rest()`);
    if (upright && height === 'low') check('export needs the high panel', await at() !== before);
    await page.eval(`document.querySelector('${P.close}').click(); L.rest()`);
    check(`closing a page gives the old one back${upright ? ', ' + height : ''}`, await at() === before, `${before} → ${await at()}`);
  }

  for (const height of upright ? ['low', 'high'] : ['low']) {
    await page.eval(`__app.openPage('edit'); __app.panelHeight('${height}'); L.rest()`);
    const before = await at();
    await page.eval(`__app.openCrop().then(() => L.rest())`);
    if (height === 'high') check('crop needs the low panel', await at() !== before);
    await page.eval(`document.querySelector('${S.cropDone}').click(); L.rest()`);
    check(`and so does Done${upright ? ', ' + height : ''}`, await at() === before, `${before} → ${await at()}`);
  }

  // While a slider is held, only the picture and its value are left.
  await page.eval(`__app.openPage('edit'); __app.panelHeight('high'); document.querySelector('${KNOBS.margin}').scrollIntoView({ block: 'center' }); L.rest()`);
  const b = await page.eval(`L.box('${KNOBS.margin}')`);
  const y = b.y + b.height / 2;
  await page.drag([0.4, 0.45, 0.5, 0.55, 0.6].map((f) => ({ x: b.x + b.width * f, y })), { end: 'hold' });
  await page.waitFor('__app.dimmed()', 'the panel to clear for the photo', 3000);
  await sleep(300);
  const covered = await page.eval('L.photo()');
  check('the photo stays in full view while a slider is held', !covered, covered || '');
  const away = await page.eval(`L.onStage('${P.label}')`);
  check('and so does the value', !away, away);
  await page.release();
  await page.eval('L.rest()');
}

// A finger that goes sideways from a slider sets it and one that goes up or
// down scrolls the page; no path does both.
async function sliders({ page, check }, height) {
  const at = () => page.eval(`({ value: __app.cfg().padding, top: document.querySelector('${P.body}').scrollTop })`);
  let b;
  // The middle of the page, 150 px, and long enough at rest for a tap.
  async function start(sel = KNOBS.margin, value = 150) {
    await page.eval(`__app.hold('${sel}'); __app.input('${sel}', ${value}); __app.release('${sel}'); document.querySelector('${sel}').scrollIntoView({ block: 'center' }); L.rest()`);
    await sleep(300);
    b = await page.eval(`L.box('${sel}')`);
    b.max = await page.eval(`+document.querySelector('${sel}').max`);
    b.mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  const along = (points) => page.drag([[0, 0], ...points].map(([x, y]) => ({ x: b.mid.x + x, y: b.mid.y + y })));
  const line = (angle, n = 12, length = 60) => Array.from({ length: n }, (_, i) => [Math.cos, Math.sin].map((f) => -f(angle * Math.PI / 180) * length * (i + 1) / n));
  await page.eval(`__app.openPage('edit'); __app.panelHeight('${height}'); L.rest()`);

  const paths = [0, 20, 35, 45, 55, 70, 90].map((angle) => [`${angle} degrees`, line(angle), angle < 45 ? 'sets' : angle > 45 ? 'scrolls' : 'sets or scrolls']);
  paths.push(['a quick flick at 60 degrees', line(60, 4, 90), 'scrolls'],
    ['first sideways, then up', [[-3, 0], [-6, -1], [-9, -2], [-10, -8], [-10, -20], [-10, -35], [-10, -50], [-10, -62]], 'sets or scrolls'],
    ['first up, then sideways', [[0, -4], [0, -9], [-1, -13], [-10, -14], [-25, -14], [-40, -14], [-60, -14]], 'scrolls']);
  for (const [name, points, does] of paths) {
    await start();
    const before = await at();
    await along(points);
    await sleep(300);
    const after = await at();
    const did = [after.value !== before.value && 'sets', after.top !== before.top && 'scrolls'].filter(Boolean).join(' and ');
    check(`${name}: ${does}, never both`, did && did !== 'sets and scrolls' && does.includes(did), `value ${before.value} → ${after.value}, page ${before.top} → ${after.top}`);
  }

  await start();
  await page.eval(`window.__log = __app.logValues('${KNOBS.margin}')`);
  await along(Array.from({ length: 40 }, (_, i) => [i + 1, 0]));   // Chrome keeps the first 15 px to itself
  const log = await page.eval('__log');
  check('a drag begins where the slider is', log.length > 1 && Math.abs(log[0] - 150) <= 2, log.join());

  const want = Math.round((b.width * 0.8 - 11) / (b.width - 22) * b.max);
  await start();
  await page.tap(b.x + b.width * 0.8, b.mid.y);
  await sleep(100);
  const tapped = (await at()).value;
  check('a tap sets the slider to the finger', Math.abs(tapped - want) <= 2, `${tapped}, not ${want}`);
  await sleep(500);
  check('and does not clear the panel for long', !await page.eval('__app.dimmed()') && (await at()).value === tapped);

  await start();
  await page.eval(`(() => { const e = document.querySelector('${P.body}'); e.scrollTop += e.scrollTop > 20 ? -12 : 12; return new Promise((r) => requestAnimationFrame(() => setTimeout(r))); })()`);
  await page.tap(b.x + b.width * 0.8, b.mid.y);
  await sleep(300);
  check('a tap that stops the page sets nothing', (await at()).value === 150, String((await at()).value));

  // Another way to be let go of: the crop has a gesture of its own.
  await page.eval(`__app.openCrop().then(() => L.rest())`);
  const angle = () => page.eval(`+document.querySelector('${KNOBS.angle}').value`);
  await sleep(300);
  const c = await page.eval(`L.box('${KNOBS.angle}')`);
  await page.tap(c.x + c.width * 0.7, c.y + c.height / 2);
  await sleep(100);
  check('a tap sets the angle of the crop, and lets go of it', await angle() > 5 && await page.eval('!__app.inHand()'), String(await angle()));
}

// Under a mouse the slider stays the browser's own.
async function slidersMouse({ page, check }) {
  await page.eval(`__app.input('${FIELDS.make}', 'FUJIFILM'); __app.chooseFrame('gallery-white'); __app.openPage('edit'); document.querySelector('${KNOBS.margin}').scrollIntoView({ block: 'center' }); L.rest()`);
  const b = await page.eval(`L.box('${KNOBS.margin}')`), y = b.y + b.height / 2;
  const value = () => page.eval('__app.cfg().padding');
  // The backgrounds that are kept, see below.
  const first = await value();
  await page.eval(`window.__caption = __app.watchCaption(); window.__kept = 0;
    { const make = createImageBitmap; window.createImageBitmap = (from, ...a) => { window.__kept += from instanceof HTMLCanvasElement; return make(from, ...a); }; }`);
  await page.drag(Array.from({ length: 60 }, (_, i) => ({ x: b.x + b.width * (0.2 + i / 100), y })), { end: 'hold' });
  const { frames, without } = await page.eval('__caption()');
  check('the caption is there in every frame of a drag', frames > 30 && !without, `missing in ${without} of ${frames}`);
  const want = await page.eval(`+document.querySelector('${KNOBS.margin}').max`) * 0.79;
  check('the slider is where the mouse is', Math.abs(await value() - want) < 12, `${await value()}, not ${want}`);
  await page.release();
  await page.eval('L.rest()');
  check('and stays there', Math.abs(await value() - want) < 12);
  // Every step of a margin has a background in another size.
  await page.eval(`window.__kept = 0; __app.set('padding', ${first}); L.rest()`);
  check('the drag has not pushed the background from before out', await page.eval('__kept') === 0);
}

// The keyboard takes 336 of 844 px. Headless Chrome has none, so the same
// function is called by hand.
async function typing({ page, check }) {
  await page.eval(`__app.openPage('caption'); L.rest()`);
  const before = await page.eval(`L.box('${P.stage}')`);
  const inView = (sel) => page.eval(`(() => { const r = document.querySelector('${sel}').closest('${P.field}').getBoundingClientRect(), b = L.box('${P.body}'); return r.top >= b.y - 1 && r.bottom <= b.bottom + 1 && b.bottom <= 508; })()`);
  await page.eval(`document.querySelector('${FIELDS.make}').focus(); __app.typing(508, 0); L.rest()`);
  check('the field in use is above the keyboard', await inView(FIELDS.make));
  check('and so is the next one', await inView(FIELDS.model));
  check('the photo is still there', (await page.eval(`L.box('${P.stage}')`)).height > 150);
  await page.eval(`document.querySelector('${FIELDS.model}').focus(); L.rest()`);
  check('going to the next field brings it into view', await inView(FIELDS.model));
  await page.eval(`__app.typing(null); L.rest()`);
  check('afterwards everything is as before', JSON.stringify(await page.eval(`L.box('${P.stage}')`)) === JSON.stringify(before));
}
async function typingLandscape({ page, check }) {
  await page.eval(`__app.openPage('caption'); document.querySelector('${FIELDS.model}').focus(); __app.typing(200, 0); L.rest()`);
  const { y, bottom } = await page.eval(`L.box('${FIELDS.model}')`);
  check('the field in use is above the keyboard', y >= 0 && bottom <= 200, `${y} to ${bottom}`);
}

// An upright tablet whose page the keyboard shrinks: wider than high, but
// still held upright.
async function typingTablet({ page, check, tap }) {
  const height = (height) => page.cdp('Emulation.setDeviceMetricsOverride', { width: 768, height, deviceScaleFactor: 2, mobile: true });
  const below = () => page.eval(`L.box('${P.panel}').y >= L.box('${P.stage}').bottom - 1`);
  await page.eval(`__app.openPage('caption'); L.rest()`);
  await tap(FIELDS.model);
  await height(704);
  await page.eval('L.rest()');
  check('the panel stays below the photo', await below());
  const { y, bottom } = await page.eval(`L.box('${FIELDS.model}')`);
  check('the field in use is above the keyboard', y >= 0 && bottom <= 704, `${y} to ${bottom}`);
  await height(1024);
  await page.eval('L.rest()');
  const off = await page.eval(`L.offScreen('${FIELDS.model}')`);
  check('it is still in view afterwards', !off && await below(), off);
}

async function keys({ page, check, tap, key }) {
  const shown = () => page.eval('__app.shown()');
  const frame = () => page.eval('__app.cfg().frame');
  const focus = () => page.eval(`(({ dataset, id, tagName }) => dataset.val || id || tagName)(document.activeElement)`);
  await page.eval(`__app.openPage('edit'); L.rest()`);
  await tap(S.frameTile('torn'));
  check('a click picks a frame', await frame() === 'torn');
  await key('ArrowRight');
  check('after a click the arrow keys change the photo', await shown() === 1 && await focus() === 'torn');
  await key('ArrowLeft');
  check('and leave the frame alone', await shown() === 0 && await frame() === 'torn');
  await key('Tab');
  await page.eval(`document.querySelector('${S.frameTile('torn')}').focus()`);
  await key('ArrowRight');
  const next = await focus();
  check('after Tab they move inside the group', await shown() === 0 && await frame() === 'torn' && next !== 'torn', next);
  const few = await page.eval('L.stops()');
  await page.eval('L.photos(28)');
  await key('Tab');
  check('more photos make no more Tab stops', await page.eval('L.stops()') === few, `${few} → ${await page.eval('L.stops()')}`);
  await page.eval(`document.querySelector('${P.rollItem(4)}').focus()`);
  await key('Delete');
  check('Delete in the roll removes a photo', await page.eval('__app.photoCount()') === 29);
  check('and the focus stays in the roll', await page.eval(`document.querySelector('${P.roll}').contains(document.activeElement)`), await focus());
  await key('e', { ctrl: true });
  check('Ctrl E opens the export', await page.eval('__app.pageOpen()') === 'export');
  await key('Escape');
  check('Esc goes back', await page.eval('__app.pageOpen()') === 'edit');
  // A menu that belongs to another photo than the one shown.
  await page.eval(`__app.shows(0)`);
  const other = await page.eval(`__app.everything().roll[3]`);
  await page.eval(`__app.openMenu(3); __app.menuRemove(); L.rest()`);
  check('a right click acts on the photo under it', await page.eval(`!__app.everything().roll.includes('${other}') && __app.photoCount() === 28 && __app.shown() === 0`));
  await page.eval(`__app.openMenu(3); L.rest()`);
  await key('j');
  check('the photo does not change below an open menu', await shown() === 0 && await page.eval('__app.menuShown()'));
  await tap(P.rollItem(3));
  check('a press on the photo closes its menu', !await page.eval('__app.menuShown()') && await shown() === 3);

  await page.eval(`__app.openPage('looks'); __app.openCloud(); L.rest()`);
  const behind = await shown();
  await key('j');
  await key('2');
  check('keys do nothing behind the cloud gallery', await shown() === behind && await page.eval('__app.pageOpen()') === 'looks');
  await key('Escape');
  check('Esc closes the cloud gallery and leaves the page open', !await page.eval('__app.cloudOpen()') && await page.eval('__app.pageOpen()') === 'looks');

  await page.eval(`__app.progress('open', 3)`);
  for (let n = 0; n < 3; n++) await key('Escape');   // browsers let a second one through
  const working = await page.eval('__app.progress()');
  check('Esc does not hide an export that is still running', working.open && !working.closable, JSON.stringify(working));
  await page.eval(`__app.progress('done', [], false)`);
  const ready = await page.eval('__app.progress()');
  await key('Escape');
  check('and closes it when it is done', ready.open && ready.closable && !(await page.eval('__app.progress()')).open, JSON.stringify(ready));
}

async function cloud({ page, check, tap }) {
  const can = () => page.eval('Object.entries(__app.cloudCan()).filter(([, on]) => on).map(([k]) => k).join()');
  const before = await page.eval('__app.photoCount()');
  await page.eval('L.cloud(5)');
  const names = await page.eval('__app.cloudNames()');
  check('it lists the photos', names.length === 5, names.join());
  check('nothing is selected at first', await can() === '', await can());
  await tap(P.cloudCell(1));
  check('a press selects a photo, for both commands', await can() === 'original,load', await can());
  await tap(P.cloudOriginal);
  await page.eval('L.rest()');
  const saved = await page.eval('L.saved');
  check('its original is saved as it is', saved.length === 1 && saved[0] === `${names[1]} ${await page.eval('L.pictures[1].size')}`, saved.join());
  await tap(P.cloudCell(3));
  check('originals come one at a time', await can() === 'load', await can());
  await tap(P.cloudCell(1));
  check('another press takes it back', await can() === 'original,load', await can());
  await tap(P.cloudCell(2));
  await tap(P.cloudImport);
  await page.waitFor(`__app.photoCount() === ${before + 2}`);
  await page.eval('L.rest()');
  check('importing closes the gallery', !await page.eval('__app.cloudOpen()'));
  check('and shows the first of them', await page.eval('__app.shown()') === before && await page.eval(`__app.everything().roll[${before}]`) === names[2], await page.eval('__app.everything().roll.join()'));
}

async function gestures({ page, check, spot, tap }) {
  const high = async () => (await page.eval(`L.box('${P.stage}')`)).height < 500;
  const top = () => page.eval(`document.querySelector('${P.body}').scrollTop`);
  const swipe = async (x, y, dy) => { await page.drag(Array.from({ length: 11 }, (_, i) => ({ x, y: y + dy * i / 10 }))); await sleep(200); await page.eval('L.rest()'); };
  await page.eval(`__app.openPage('edit'); __app.panelHeight('low'); L.rest()`);
  await tap(S.frameTile('instax'));
  check('a frame can be tapped in the low panel', await page.eval('__app.cfg().frame') === 'instax');
  await tap(P.size);
  await page.eval('L.rest()');
  check('the arrow makes the panel high', await high());
  await tap(S.tab('edit'));
  await page.eval('L.rest()');
  check('a tap on the open tab makes it low', !await high());
  await tap(S.tab('caption'));
  await page.eval('L.rest()');
  await tap(S.template('slate'));
  check('a template can be tapped', await page.eval('__app.cfg().template') === 'slate');

  await page.eval(`__app.openPage('edit'); __app.panelHeight('high'); L.rest()`);
  const body = await page.eval(`L.box('${P.body}')`);
  await page.eval(`document.querySelector('${P.body}').scrollTop = 300`);
  await swipe(body.x + 8, body.y + 40, 90);
  check('pulling down in the middle of a page scrolls it', await high() && await top() < 300, String(await top()));
  await page.eval(`document.querySelector('${KNOBS.margin}').scrollIntoView({ block: 'center' }); L.rest()`);
  const from = await top(), slider = await page.eval(`L.box('${KNOBS.margin}')`);
  await swipe(slider.x + slider.width * 0.8, slider.y + slider.height / 2, -90);
  check('a swipe over a slider scrolls the page', await top() > from + 40, `${from} → ${await top()}`);
  await page.eval(`document.querySelector('${P.body}').scrollTop = 0`);
  await swipe(body.x + 8, body.y + 20, 120);
  check('pulling down at the top lowers the panel', !await high());

  await page.eval(`__app.openPage('looks'); __app.panelHeight('low'); L.rest()`);
  await tap(P.looksSize);
  await page.eval('L.rest()');
  check('the looks have an arrow too', await high());
  const head = await spot(P.looksHead);
  await swipe(head.x, head.y, 60);
  check('and can be pulled down', !await high());
  await swipe(head.x, (await spot(P.looksHead)).y, -60);
  check('and up', await high());

  // The last look and its frame lie to the right of what a row shows.
  await page.eval(`__app.panelHeight('low'); __app.lastLook(); L.rest()`);
  const out = [await page.eval(`L.chosen('#look-factory-grid')`)];
  await page.eval(`__app.openPage('edit'); L.rest()`);
  out.push(await page.eval(`L.chosen('${S.frames}')`));
  await page.eval(`__app.shows(1)`);
  out.push(await page.eval(`L.rest().then(() => L.chosen('${S.frames}'))`));
  await page.eval(`__app.shows(0)`);
  out.push(await page.eval(`L.rest().then(() => L.chosen('${S.frames}'))`));
  check('the chosen item of a row is in view', !out.join(''), out.join(' | '));
  await page.eval(`__app.say('caption.compat.narrow', 'long'); __app.openMenuAt('${P.menus[0]}'); L.rest()`);
  const hit = await page.eval(`L.unusable(true, '${P.menus[0]}')`);
  check('a message does not cover a menu', !hit, hit);
  await page.eval(`__app.closeMenu(); L.rest()`);

  await page.eval(`__app.chooseFrame('instax'); __app.panelHeight('high'); L.rest()`);
  const blur = await spot(KNOBS.blur);
  await page.drag([0.4, 0.5, 0.6].map((f) => ({ x: blur.x + blur.w * (f - 0.5), y: blur.y })));
  await page.waitFor('!__app.dimmed()', 'the panel after the drag', 3000);
  await page.eval('L.rest()');
  const off = await page.eval(`L.offScreen('${P.strip}')`);
  check('the strip is one press away from a slider', !off, off);
  await tap(P.strip);
  await page.waitFor('__app.stripOpen()', 'the strip', 3000).catch(() => {});
  check('a press starts it', await page.eval('__app.stripOpen()'));
  const away = await page.eval(`L.onStage('${P.label}')`);
  check('and says on the stage how to use it', !away, away);
  await tap(P.strip);
  await sleep(300);
  check('a second one ends it', !await page.eval('__app.stripOpen()'));
}

async function zoom({ page, check }) {
  await page.eval(`__app.openPage('edit'); __app.panelHeight('low'); L.rest()`);
  const stage = await page.eval(`L.box('${P.stage}')`);
  const x = stage.x + stage.width / 2, y = stage.y + stage.height / 2;
  const line = (from, to) => Array.from({ length: 11 }, (_, i) => ({ x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 }));
  // No gap on a side where the photo is larger than the stage. Empty when so.
  const gap = () => page.eval(`(() => {
    const b = L.box('${P.photo}'), s = L.box('${P.stage}');
    const wrong = (size, start, end) => b[size] > s[size] ? b[start] > s[start] + 1 || b[end] < s[end] - 1 : Math.abs(b[start] + b[end] - s[start] - s[end]) > 2;
    return wrong('width', 'x', 'right') || wrong('height', 'y', 'bottom') ? JSON.stringify([b, s]) : '';
  })()`);
  const zoomed = () => page.eval(`L.box('${P.photo}').width > L.box('${P.stage}').width + 20`);
  await page.pinch(line({ x: x - 30, y }, { x: x - 90, y }), line({ x: x + 30, y }, { x: x + 90, y }));
  await page.eval('L.rest()');
  check('two fingers make the photo larger', await zoomed());
  for (const [dx, dy] of [[150, 200], [-150, -200], [-150, -200]]) await page.drag(line({ x: x - dx / 2, y: y - dy / 2 }, { x: x + dx / 2, y: y + dy / 2 }));
  await page.eval('L.rest()');
  check('it can be moved up to its edge', await zoomed() && !await gap(), await gap());
  await page.eval(`__app.panelHeight('high'); L.rest()`);
  check('and has no gap when the stage changes', !await gap(), await gap());
  await page.tap(x, y - 100);
  await sleep(500);
  check('one tap leaves it as it is', await zoomed());
  await page.tap(x, y - 100);
  await sleep(60);
  await page.tap(x, y - 100);
  await sleep(400);
  const wrong = await page.eval('L.fills()');
  check('two taps show the whole photo again', !wrong, wrong);
}

// What both crop sessions need: each gesture is one step, and one undo gives
// back exactly what was there.
function cropping(page, check) {
  const cfg = () => page.eval('JSON.stringify([__app.cfg().crop, __app.cfg().rotation])');
  return {
    cfg,
    async step(name, gesture) {
      const before = await cfg();
      await gesture();
      await sleep(320);   // the wheel is written after a pause
      const after = await cfg();
      await page.eval(`__app.travel('undo'); L.rest()`);
      const back = await cfg();
      await page.eval(`__app.travel('redo'); L.rest()`);
      const valid = JSON.parse(after)[0] === null || (({ x, y, w, h }) => x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1)(JSON.parse(after)[0]);
      check(`${name} is one step`, after !== before && back === before && await cfg() === after, [before, after, back].join(' → '));
      check(`${name} stays on the photo`, valid, after);
    }
  };
}

async function crop({ page, check, tap }) {
  const { cfg, step } = cropping(page, check);
  const line = (x, y, dx, dy) => Array.from({ length: 9 }, (_, i) => ({ x: x + dx * i / 8, y: y + dy * i / 8 }));
  const frame = () => page.eval(`L.box('${P.cropFrame}')`);
  await page.eval(`__app.openPage('edit'); __app.panelHeight('low'); L.rest()`);
  const low = (await page.eval(`L.box('${P.stage}')`)).height;
  await tap(S.crop);
  await page.waitFor('__app.cropReady()');
  await page.eval('L.rest()');
  const s = await page.eval(`L.box('${P.stage}')`), x = s.x + s.width / 2, y = s.y + s.height / 2;

  await step('a pinch', () => page.pinch(line(x - 30, y, -60, 0), line(x + 30, y, 60, 0)));
  const { crop: { w, h } } = await page.eval('__app.cfg()');
  check('and zooms by as much as the fingers do', Math.abs(w - 1 / 3) < 0.02 && Math.abs(w - h) < 1e-6, `${w}x${h}`);
  await step('moving the photo', () => page.drag(line(x, y, 60, 30)));
  await step('moving it far too far', () => page.drag(line(x, y, 380, 700)));
  await step('a pinch that ends with one finger', () => page.pinch(line(x - 100, y, 60, 0).slice(0, 5), line(x + 100, y, -60, -90)));
  await step('pulling a corner', async () => { const f = await frame(); await page.drag(line(f.right + 12, f.bottom + 12, -90, -140)); });
  await step('a finger that is lost', () => page.drag(line(x, y, -40, -60), { end: 'cancel' }));
  await step('the gesture after it', () => page.drag(line(x, y, 30, 40)));
  const f = await frame();
  check('the crop frame is as large as the stage allows', Math.min(Math.abs(f.width - s.width + 48), Math.abs(f.height - s.height + 48)) < 1, JSON.stringify(f));
  const bent = await page.eval(`__app.cropAgainstExport()`);
  check('it has the shape of the export', Math.abs(bent.width / bent.height / (f.width / f.height) - 1) < 0.02, `${bent.width}x${bent.height}, ${f.width}x${f.height}`);

  await tap(S.ratioChip('custom'));
  await page.eval(`__app.typing(508, 0); L.rest()`);
  const fields = await page.eval(`L.box('${P.cropFields}')`);
  check('the fields for a ratio are above the keyboard', fields.bottom <= 508 && fields.height > 0, `${fields.y} to ${fields.bottom}`);
  await page.eval(`__app.input('${P.cropWide}', '5'); __app.input('${P.cropHigh}', '4')`);
  await tap(P.cropOk);
  await page.eval(`document.activeElement.blur(); __app.typing(null); L.rest()`);
  const own = await frame();
  check('any other ratio can be typed', Math.abs(own.width / own.height - 1.25) < 0.005, `${own.width}x${own.height}`);
  check('and the panel is as low as before', (await page.eval(`L.box('${P.stage}')`)).height === low);
  const shown = await page.eval(`L.chosen('${P.cropChips}')`);
  check('the chosen ratio is in view', !shown, shown);

  const last = await cfg();
  await page.eval('history.back()');
  await sleep(200);
  await page.eval('L.rest()');
  check('Back leaves the page and keeps photos and crop', await page.eval(`__app.pageOpen() === 'edit' && __app.photoCount() === 2`) && await cfg() === last);
}

async function cropMouse({ page, check, key }) {
  const { cfg, step } = cropping(page, check);
  const line = (x, y, dx, dy) => Array.from({ length: 6 }, (_, i) => ({ x: x + dx * i / 5, y: y + dy * i / 5 }));
  const frame = () => page.eval(`L.box('${P.cropFrame}')`);
  await page.eval(`__app.openPage('edit'); L.rest()`);
  const s = await page.eval(`L.box('${P.stage}')`), x = s.x + s.width / 2, y = s.y + s.height / 2;
  const width = () => page.eval(`L.box('${P.photo}').width`);
  const small = await width();
  await page.wheel({ x, y }, -100, { ctrl: true });
  await page.eval('L.rest()');
  check('Ctrl and the wheel enlarge the photo, not the page', await width() > small + 20 && await page.eval('visualViewport.scale') === 1);
  await page.wheel({ x, y }, 2000);
  await page.eval('L.rest()');
  check('and back', Math.abs(await width() - small) < 1);

  await page.eval(`__app.openCrop().then(() => L.rest())`);
  const wheel = async () => { for (let i = 0; i < 3; i++) { await page.wheel({ x: x + 50, y: y - 50 }, -120); await sleep(16); } };
  await step('the wheel', wheel);
  await step('dragging the photo', () => page.drag(line(x, y, 70, 40)));
  await step('pulling an edge', async () => { const f = await frame(); await page.drag(line(f.right, y, -120, 0)); });
  await step('pulling a corner', async () => { const f = await frame(); await page.drag(line(f.x, f.y, 60, 90)); });
  await step('straightening', async () => {
    const b = await page.eval(`L.box('${KNOBS.angle}')`), v = b.y + b.height / 2;
    await page.drag(line(b.x + b.width / 2, v, 40, 0));
  });
  await step('a key on the slider', async () => { await page.eval(`document.querySelector('${KNOBS.angle}').focus()`); await key('ArrowRight'); });

  const before = await cfg();
  await wheel();
  await page.eval(`__app.travel('undo'); L.rest()`);
  await sleep(320);
  check('undo right after the wheel takes it back', await cfg() === before);
  await page.eval(`__app.travel('redo'); L.rest()`);
  check('and redo brings it again', await cfg() !== before);
  await page.eval('document.activeElement.blur()');
  const kept = await cfg();
  await wheel();
  await key('j');
  await sleep(320);
  await page.waitFor('__app.cropReady()');
  check('the wheel belongs to the photo it was turned over', await page.eval('__app.shown()') === 1 && await cfg() === '[null,0]');
  await key('k');
  await page.waitFor('__app.cropReady()');
  check('also when the next one comes at once', await page.eval('__app.shown()') === 0 && await cfg() !== kept);
  await page.eval(`__app.cropRatio('custom'); L.rest()`);
  await key('Escape');
  check('Esc in the fields for a ratio goes back to the ratios', await page.eval(`__app.pageOpen() === 'crop' && document.activeElement === document.querySelector('${P.cropCustom}')`));
  await key('Escape');
  check('Esc leaves the page', await page.eval('__app.pageOpen()') === 'edit');
}

// Gestures on the sticker. Each is one step, on every photo, and changes only
// what it is for.
function stickers(page, check) {
  const now = () => page.eval('__app.cfg().customLogo');
  const everywhere = () => page.eval('__app.stickers()');
  return {
    now,
    line: (x, y, dx, dy, steps = 8) => Array.from({ length: steps + 1 }, (_, i) => ({ x: x + dx * i / steps, y: y + dy * i / steps })),
    middle: async () => { const b = await page.eval(`L.box('${P.sealBox}')`); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; },
    grip: async (kind) => { const b = await page.eval(`L.box('${P.sealGrip[kind]}')`); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; },
    async step(name, keys, gesture, want = () => '') {
      const before = await now(), stored = (await everywhere()).join();
      await gesture();
      await page.eval('L.rest()');
      const after = await now();
      const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
      check(`${name} changes ${keys.join(', ')} and nothing else`, changed.length && changed.every((k) => keys.includes(k)) && await page.eval('__app.shown()') === 0, changed.join());
      const wrong = want(before, after);
      check(`${name} goes as far as the hand`, !wrong, wrong);
      const all = await everywhere();
      check(`${name} is on every photo`, new Set(all).size === 1);
      const off = await page.eval('__app.stickerOff()');
      check(`${name}: the box fits the drawn sticker`, off < 1.6, `${off.toFixed(2)} px off`);
      await page.eval(`__app.travel('undo'); L.rest()`);
      check(`${name} is one step`, (await everywhere()).join() === stored);
      await page.eval(`__app.travel('redo'); L.rest()`);
    }
  };
}

async function sticker({ page, check }) {
  const { now, line, middle, grip, step } = stickers(page, check);
  await page.eval(`__app.openPage('stickers'); __app.panelHeight('high'); __app.sticker(120, 80).then(() => L.rest())`);
  const photo = await page.eval(`L.box('${P.photo}')`), stage = await page.eval(`L.box('${P.stage}')`);
  const near = (what, got, want, by) => Math.abs(got - want) <= by ? '' : `${what} ${got}, not ${want.toFixed(4)}`;
  const moved = (dx, dy) => (a, b) => near('cx', b.cx, a.cx + dx / photo.width, 0.004) || near('cy', b.cy, a.cy + dy / photo.height, 0.004);
  const place = ['cx', 'cy'];

  let m = await middle();
  await step('a drag from its edge', place, () => page.drag(line(m.x - 11, m.y - 10, -40, -50)), moved(-40, -50));
  await step('a drag on the empty stage', place, () => page.drag(line(stage.x + 40, stage.y + 30, 24, -9)), moved(24, -9));
  await step('a swipe', place, () => page.drag(line(stage.x + 200, stage.y + 60, -70, 0, 3)), moved(-70, 0));
  m = await middle();
  let g = await grip('size');
  await step('the size handle', ['scale'], () => page.drag(line(g.x, g.y, g.x - m.x, g.y - m.y)), (a, b) => near('scale', b.scale, a.scale * 2, 0.004));
  g = await grip('turn');
  const { x, y } = await middle(), r = Math.hypot(g.x - x, g.y - y), start = Math.atan2(g.y - y, g.x - x);
  const arc = (degrees) => Array.from({ length: 9 }, (_, i) => { const a = start + degrees * i / 8 * Math.PI / 180; return { x: x + r * Math.cos(a), y: y + r * Math.sin(a) }; });
  await step('the turn handle', ['rotation'], () => page.drag(arc(40)), (a, b) => near('angle', b.rotation, a.rotation + 40, 1));

  const cx = stage.x + stage.width / 2, cy = stage.y + stage.height / 2;
  await step('two fingers', ['scale', 'rotation', ...place], () => page.pinch(line(cx - 40, cy, -20, -20), line(cx + 40, cy, 20, 20)),
    (a, b) => near('scale', b.scale, a.scale * Math.hypot(120, 40) / 80, 0.004) || near('angle', b.rotation, a.rotation + 18.4, 1));
  // Both move down, then one is lifted and the other goes on to the right.
  const first = line(cx - 50, cy - 40, 0, 40, 4), second = line(cx + 50, cy - 40, 0, 40, 4);
  await step('lifting one of two fingers', place, () => page.pinch(first, [...second, ...line(cx + 50, cy, 30, 0, 4)]), moved(30, 40));
  await step('a finger that is lost', place, () => page.drag(line(cx, cy, 20, -30), { end: 'cancel' }), moved(20, -30));

  const last = JSON.stringify(await now());
  await page.drag([{ x: cx, y: cy }, { x: cx + 2, y: cy + 1 }], { end: 'hold' });
  await page.waitFor('__app.originalShown()', 'the original', 3000).catch(() => {});
  const shown = await page.eval('__app.originalShown()');
  await page.release();
  await page.eval('L.rest()');
  check('a finger held still shows the original', shown && !await page.eval('__app.originalShown()') && JSON.stringify(await now()) === last);
  await page.eval(`__app.edits.clearSeal(); L.rest()`);
  await page.drag(line(cx + 80, cy, -150, 0, 4));
  await page.eval('L.rest()');
  check('without a sticker a swipe changes the photo', await page.eval('__app.shown()') === 1);
}

async function stickerMouse({ page, check, key }) {
  const { now, line, middle, grip, step } = stickers(page, check);
  await page.eval(`__app.openPage('stickers'); __app.sticker(120, 80).then(() => L.rest())`);
  const photo = await page.eval(`L.box('${P.photo}')`);
  const m = await middle();
  await page.wheel(m, -100, { ctrl: true });
  await page.eval('L.rest()');
  check('the wheel enlarges neither the photo nor the page', (await page.eval(`L.box('${P.photo}')`)).width === photo.width && await page.eval('visualViewport.scale') === 1);
  await step('dragging it', ['cx', 'cy'], () => page.drag(line(m.x, m.y, -200, -150)));
  const g = await grip('size');
  await step('a corner', ['scale'], () => page.drag(line(g.x, g.y, -60, -40)));

  await key('ArrowRight');
  check('after a press the arrow keys change the photo', await page.eval('__app.shown()') === 1);
  await key('ArrowLeft');
  const focus = async () => { await key('Tab'); await page.eval(`document.querySelector('${P.sealBox}').focus()`); };
  await focus();
  await step('arrow keys', ['cx'], async () => { for (let i = 0; i < 3; i++) await key('ArrowRight'); }, (a, b) => Math.abs(b.cx - a.cx - 0.03) < 1e-3 ? '' : `${a.cx} → ${b.cx}`);
  await focus();
  await key('ArrowLeft');
  await sleep(1100);
  const between = JSON.stringify(await now());
  await key('ArrowLeft');
  await page.eval(`__app.travel('undo'); L.rest()`);
  check('after a pause they start another step', JSON.stringify(await now()) === between);
  await focus();
  await key('Delete');
  check('Delete removes the sticker, not the photo', !await now() && await page.eval('__app.photoCount() === 2 && __app.toast().undo'));
  check('and the focus stays on the page', await page.eval(`document.querySelector('${P.sealField}').contains(document.activeElement)`));
}

// The box stays on the drawn sticker whatever happens to the paper under it:
// also when the picture keeps its size while the photo in it moves, and when
// another photo comes. Uneven margins put the photo beside the middle.
async function stickerPaper({ page, check }, aspect) {
  const { line, middle, step } = stickers(page, check);
  const fits = async (when) => {
    await page.eval('L.rest()');
    const off = await page.eval('__app.stickerOff()');
    check(`${when}: the box fits the drawn sticker`, off < 1.6, `${off.toFixed(2)} px off`);
  };
  const size = () => page.eval(`(({ width, height }) => width + ',' + height)(document.querySelector('${P.photo}'))`);
  await page.eval(`__app.openPage('stickers'); __app.panelHeight('high'); __app.sticker(120, 80).then(() => L.rest())`);
  await page.eval(`__app.setAll({ aspect: '${aspect}', paddingLeft: 20, paddingRight: 200 }); L.rest()`);
  await fits('more margin on the right');
  const was = await size(), at = await middle();
  await page.eval(`__app.beginStep(); __app.setAll({ paddingLeft: 200, paddingRight: 20 }); L.rest()`);
  await fits('more margin on the left');
  check('the picture has kept its size', await size() === was);
  if (aspect === 'fit') check('the sticker has gone with the photo', (await middle()).x - at.x > 5);
  for (const way of ['undo', 'redo']) { await page.eval(`__app.travel('${way}')`); await fits(way); }

  const m = await middle();
  await step('a drag', ['cx', 'cy'], () => page.drag(line(m.x, m.y, -60, -50)));
  // Held in the middle, the lines go through it, and there it is on the photo.
  const from = await middle();
  const to = await page.eval(`(() => {
    const { width, height } = L.box('${P.photo}'), { x, y } = L.box('${P.photo}');
    const l = __app.layoutOf({ width: 600, height: 400 }, __app.cfg(), {}, { customScale: 1 });
    return ${aspect === 'fit'} ? { x: x + (l.fgLeft + l.fgW / 2) / l.canvas.W * width, y: y + (l.fgTop + l.fgH / 2) / l.canvas.H * height } : { x: x + width / 2, y: y + height / 2 };
  })()`);
  await page.drag(line(from.x, from.y, to.x - from.x, to.y - from.y), { end: 'hold' });
  await sleep(100);
  const lines = await page.eval('__app.stickerLines()'), held = await middle();
  await page.release();
  check(`the lines go through the middle of ${aspect === 'fit' ? 'the photo' : 'the paper'}`, lines && Math.hypot(lines.x - to.x, lines.y - to.y) < 1.5 && Math.hypot(held.x - to.x, held.y - to.y) < 1.5,
    JSON.stringify({ lines, held, to }));

  await page.eval('__app.shows(1)');
  await fits('another photo');
  check('it is the other photo', await page.eval('__app.shown()') === 1);
  await page.eval('__app.shows(0)');
  await fits('and back');
}

async function before({ page, check, spot }) {
  // On the colour behind it: the edges of a blurred background are see-through.
  const keep = (name) => page.eval(`(window.kept ||= {}).${name} = (() => {
    const photo = document.querySelector('${P.photo}'), c = new OffscreenCanvas(photo.width, photo.height), g = c.getContext('2d');
    g.fillStyle = getComputedStyle(photo).backgroundColor;
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(photo, 0, 0);
    return g.getImageData(0, 0, c.width, c.height).data;
  })(); 0`);
  const same = (a, b) => page.eval(`kept.${a}.length === kept.${b}.length && kept.${a}.every((v, i) => Math.abs(v - kept.${b}[i]) < 5)`);
  // Is it shown in its own shape? A margin gives the paper another one.
  const stretched = () => page.eval(`(() => { const c = document.querySelector('${P.photo}'), b = L.box('${P.photo}'); return Math.abs(b.width / b.height * c.height / c.width - 1); })()`);
  await page.eval(`__app.language('en'); __app.openPage('edit'); L.rest()`);
  await keep('first');
  await page.eval(`__app.set('padding', 160); L.rest()`);
  await keep('now');
  const { x, y } = await spot(P.before);
  const mouse = (type) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  await mouse('mousePressed');
  await keep('held');
  check('holding the button shows the picture from before', await same('held', 'first') && !await same('held', 'now'));
  const by = await stretched();
  check('in its own shape', by < 0.01, String(by));
  await mouse('mouseReleased');
  await page.eval(`L.rest().then(() => { __app.doubleClick('${P.before}'); return L.rest(); })`);
  check('a double click says what it did', await page.eval('/Before/.test(__app.toast().text)'));
  await mouse('mousePressed');
  await keep('held');
  check('and keeps the picture as it is now', await same('held', 'now'));
  await mouse('mouseReleased');

  // A picture that is finished meanwhile, or was being drawn already.
  await mouse('mousePressed');
  await page.eval(`__app.set('padding', 20); L.rest()`);
  await keep('held');
  check('a new picture does not cover the held one', await same('held', 'now'));
  await mouse('mouseReleased');
  await page.eval(`L.rest()`);
  await keep('new');
  check('and is there after letting go', !await same('new', 'now'));
  await page.eval(`__app.duringRender(() => __app.hold('${P.before}')); __app.set('padding', 90); L.rest()`);
  await keep('held');
  check('nor does one that was being drawn', await same('held', 'now'));
  await page.eval(`__app.release('${P.before}'); L.rest()`);
  await keep('late');
  check('which comes back too', !await same('late', 'now') && !await same('late', 'new'));
}

// The pictures in the tiles wait for the photo and for the hand.
async function tiles({ page, check, key }) {
  await page.eval(`window.log = __app.logRenders(); __app.openPage('edit'); L.rest()`);
  const all = (n) => page.waitFor(`log.filter(([tile, , end]) => tile && end < Infinity).length >= ${n}`, `${n} tiles`, 20000);
  const count = await page.eval('__app.frames().length');
  await all(3);
  // In the middle of it, one photo after another.
  for (let i = 0; i < 3; i++) { await page.eval('log.length = 0; window.pressed = performance.now(); 0'); await key('j'); await sleep(150); }
  await all(count);
  const [main, first] = await page.eval('[log.find(([tile]) => !tile)[2] - pressed, log.find(([tile]) => tile)[1] - pressed]');
  check('no tile is drawn before the photo is there', main < first && first >= 300, `photo after ${Math.round(main)} ms, first tile after ${Math.round(first)}`);
  const { x, y } = await page.eval(`L.box('${P.body}')`);
  await page.eval(`log.length = 0; __app.shows(0)`);
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 100, y: y + 30 }] });
  await sleep(900);
  const held = await page.eval('log.filter(([tile]) => tile).length');
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check('nor while a finger is down', !held, `${held} drawn`);
  await all(count);
}

async function partsOnNumbers({ page, check }) {
  const above = '(l) => [l.canvas.W / 2, l.fgTop / 2]', below = '(l) => [l.canvas.W / 2, (l.fgTop + l.fgH + l.canvas.H) / 2]';
  const at = async (what, want, cfg, where, how = {}) => {
    const got = await page.eval(`__app.partAt(${JSON.stringify(cfg)}, ${where}, ${JSON.stringify(how)})`);
    check(what, String(got) === String(want), `${got}, not ${want}`);
  };
  // The middle of its text, and some px into the photo from there. On a small
  // picture the caption takes more of it, to be large enough for a finger.
  const SIDES = (into) => ({
    bottom: [below, `(l, px) => [l.canvas.W / 2, l.fgTop + l.fgH - ${into} * px]`],
    top: [above, `(l, px) => [l.canvas.W / 2, l.fgTop + ${into} * px]`],
    left: ['(l) => [l.fgLeft / 2, l.fgTop + l.fgH / 2]', `(l, px) => [l.fgLeft + ${into} * px, l.fgTop + l.fgH / 2]`],
    right: ['(l) => [(l.fgLeft + l.fgW + l.canvas.W) / 2, l.fgTop + l.fgH / 2]', `(l, px) => [l.fgLeft + l.fgW - ${into} * px, l.fgTop + l.fgH / 2]`]
  });
  for (const zoom of [1, 3]) for (const [captionSide, [middle, photo]] of Object.entries(SIDES(zoom > 1 ? 14 : 30))) {
    const how = zoom > 1 ? ', zoomed' : '';
    await at(`the caption at the ${captionSide}${how}`, 'caption', { captionSide }, middle, { zoom });
    await at(`the photo next to it${how}`, 'photo', { captionSide }, photo, { zoom });
  }
  await at('the caption at the bottom of 9:16', 'caption', { aspect: '9:16' }, '(l) => [l.canvas.W / 2, l.caption.y + l.caption.height / 2]');
  await at('the caption on the photo', 'caption', { captionForceOverlay: true }, '(l, px) => [l.canvas.W / 2, l.fgTop + l.fgH - 15 * px]');
  await at('the photo above it', 'photo', { captionForceOverlay: true }, '(l) => [l.canvas.W / 2, l.fgTop + l.fgH / 2]');
  // 14 px high: only with its margin and some of the photo it is large enough.
  await at('a low caption takes some of the photo', 'caption', { captionSide: 'bottom', paddingBottom: 60 }, '(l, px) => [l.canvas.W / 2, l.canvas.H - 43 * px]');
  await at('but not more', 'photo', { captionSide: 'bottom', paddingBottom: 60 }, '(l, px) => [l.canvas.W / 2, l.canvas.H - 46 * px]');
  await at('no photo info: nothing is written there', 'paper', {}, below, { exif: {} });
  await at('a frame without a caption', 'paper', { frame: 'halftone' }, '(l) => [l.canvas.W / 2, l.canvas.H - 2]');
  await at('without a frame there is only the photo', 'photo', { frameless: true, topTemplate: 'wordmark' }, '(l) => [l.canvas.W / 2, l.canvas.H - 2]');
  await at('also at the top', 'photo', { frameless: true, topTemplate: 'wordmark' }, '(l) => [l.canvas.W / 2, 2]');

  const badge = { topTemplate: 'wordmark' };
  await at('the badge', 'badge', badge, above);
  await at('beside it the paper', 'paper', badge, '(l) => [l.fgLeft + 0.1 * l.fgW, l.fgTop / 2]');
  await at('no badge', 'paper', {}, above);
  await at('a badge without photo info', 'paper', badge, above, { exif: {} });

  // 864 x 576 base px, turned by 45 degrees: 368 from its middle one is still
  // on it along the long side, and not across it.
  const customLogo = { data: 'data:,', cx: 0.5, cy: 0.5, scale: 0.6, rotation: 45 };
  const along = (sign) => `(l) => [l.canvas.W / 2 + 260 * l.scale, l.fgTop + l.fgH / 2 + ${sign * 260} * l.scale]`;
  await at('a turned sticker, along it', 'sticker', { customLogo }, along(1));
  await at('and across it', 'photo', { customLogo }, along(-1));
  await at('a tiny one can be hit too', 'sticker', { customLogo: { ...customLogo, scale: 0.02 } }, '(l, px) => [l.canvas.W / 2 + 14 * px, l.fgTop + l.fgH / 2 - 14 * px]');
  await at('it lies above the caption', 'sticker', { customLogo: { ...customLogo, cy: 0.98 } }, below);

  const collage = { layout: '2x2' };
  for (const [n, x, y] of [[0, 0.2, 0.2], [1, 0.8, 0.2], [2, 0.2, 0.8], [3, 0.8, 0.8]]) {
    await at(`photo ${n + 1} of a collage`, `cell${n}`, { collage }, `(l) => [l.fgLeft + ${x} * l.fgW, l.fgTop + ${y} * l.fgH]`, { zoom: n % 2 ? 2 : 1 });
  }
  await at('the paper', 'paper', {}, '(l) => [l.fgLeft / 2, l.fgTop + l.fgH / 2]');
  for (const [side, where] of [['left', '(l, px) => [-px, 50]'], ['right', '(l, px) => [l.canvas.W + px, 50]'], ['above', '(l, px) => [50, -px]'], ['below', '(l, px) => [50, l.canvas.H + px]']]) await at(`${side} of the picture`, null, {}, where);
}

// What a press opens, by hand: page, place and height of the panel.
function pressing(page, touch) {
  const at = (part) => page.eval(`__app.partPoint('${part}')`);
  const look = () => page.eval(`[__app.pageOpen(), document.querySelector('${P.body}').scrollTop, L.box('${P.panel}').height].join()`);
  const remember = () => page.eval(`window.before = JSON.stringify(__app.everything()); window.step = __app.newestStep(); 0`);
  const untouched = () => page.eval(`JSON.stringify(__app.everything()) === before && __app.newestStep() === step`);
  // Returns how many ms were between the two for the app.
  async function twice({ x, y }, gap) {
    if (touch) {
      await page.eval(`window.taken = 0; addEventListener('touchend', ({ timeStamp }) => addEventListener('touchstart', (e) => { taken = e.timeStamp - timeStamp; }, { capture: true, once: true }), { capture: true, once: true }); 0`);
      // From the end of the first: a page that is busy answers late.
      const finger = (type, touchPoints) => page.cdp('Input.dispatchTouchEvent', { type, touchPoints });
      await finger('touchStart', [{ x, y }]);
      await Promise.all([finger('touchEnd', []), sleep(gap)]);
      await page.tap(x, y);
      return page.eval('taken');
    }
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
  }
  // Longer than the wait for a second tap.
  const settle = async () => { await sleep(touch ? 400 : 60); await page.eval('L.rest()'); };
  return { at, look, remember, untouched, twice, settle };
}

const PARTS = { sticker: 'stickers', caption: 'caption', badge: 'caption', cell0: 'collage', cell1: 'collage', cell2: 'collage' };

async function presses({ page, check }, screen) {
  const touch = screen.width !== 1440, upright = screen.width < 560;
  const { at, look, remember, untouched, twice, settle } = pressing(page, touch);
  await page.eval(`__app.openPage('caption'); __app.type('${FIELDS.make}', 'SONY'); __app.badge('wordmark'); __app.sticker(120, 80)
    .then(() => { __app.setAll({ customLogo: { ...__app.cfg().customLogo, cx: 0.6, cy: 0.3 } }); return L.rest(); })`);
  const collage = () => page.eval(`__app.setAll({ customLogo: null }); document.querySelector('${P.layout('h3')}').click(); __app.fillSlot(new File([L.pictures[1]], 'second.jpg', { type: 'image/jpeg' })).then(() => L.rest())`);

  for (const part of Object.keys(PARTS)) {
    if (part === 'cell0') await collage();
    for (const from of ['edit', 'looks']) for (const height of upright ? ['low', 'high'] : ['']) {
      const name = `${part.replace(/\d/, (n) => ' ' + (Number(n) + 1))} from ${from}${height && ', ' + height}`;
      // The panel was high on the tabs and is low now, or the other way round.
      if (height) await page.eval(`__app.openPage('edit'); __app.panelHeight('${height === 'low' && from === 'looks' ? 'high' : 'low'}')`);
      await page.eval(`__app.openPage('${from}')`);
      if (height) await page.eval(`__app.panelHeight('${height}')`);
      await page.eval(`document.querySelector('${P.body}').scrollTop = 1e4; L.rest()`);
      await remember();
      const [, , tall] = (await look()).split(','), { x, y } = await at(part);
      const choosing = part === 'cell2' && page.once('Page.fileChooserOpened', 2000).then(() => true, () => false);
      if (choosing) await page.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
      await page.tap(x, y);
      if (choosing) check(`${name}: the file chooser opens`, await choosing);
      await settle();
      const [opened, , nowTall] = (await look()).split(',');
      check(`${name}: opens its page`, opened === PARTS[part], opened);
      // Scrolled there by the app: L.offScreen does not scroll.
      const control = await page.eval(`__app.partControl('${part}')`), off = await page.eval(`(() => {
        const c = L.box('${control}'), b = L.box('${P.body}');
        return c.y >= b.y - 0.5 && c.bottom <= b.bottom + 0.5 ? L.offScreen('${control}') : [c.y, c.bottom, 'in', b.y, b.bottom].join(' ');
      })()`);
      check(`${name}: its first control is in full view`, !off, off);
      check(`${name}: the panel keeps its height`, nowTall === tall, `${tall} → ${nowTall}`);
      check(`${name}: no undo step`, await untouched());
    }
  }

  // Photo and paper: nothing, on every page, also when pressed twice.
  await page.eval(`__app.setAll({ collage: null }); __app.sticker(120, 80).then(() => { __app.setAll({ customLogo: { ...__app.cfg().customLogo, cx: 0.9, cy: 0.1, scale: 0.05 } }); return L.rest(); })`);
  for (const from of screen.width === 390 || !touch ? [...TABS, 'looks', 'export'] : ['edit', 'stickers']) {
    await page.eval(`__app.openPage('${from}'); document.querySelector('${P.body}').scrollTop = 40; L.rest()`);
    await remember();
    const before = await look();
    for (const part of from === 'export' ? ['photo', 'paper', 'caption', 'badge', 'sticker'] : ['photo', 'paper']) {
      const { x, y } = await at(part);
      await page.tap(x, y);
      await settle();
      check(`${from}: a press on the ${part} changes nothing`, await look() === before && await untouched(), await look());
    }
    if (!touch) continue;
    for (const part of ['photo', 'caption']) for (const gap of [150, 280]) {
      // On a busy machine 280 ms can become 300, and then it is right that they
      // are two single taps: put back what those did, and try again.
      const both = async (where) => {
        for (let tries = 5; tries; tries--) {
          const taken = await twice(await at(where), gap);
          await settle();
          if (taken < 300) return;
          await page.eval(`__app.openPage('${from}'); document.querySelector('${P.body}').scrollTop = 40; L.rest()`);
        }
      };
      await both(part);
      const zoomed = await page.eval('__app.zoomedIn()');
      check(`${from}: two taps on the ${part}, ${gap} ms apart, leave the page`, await look() === before && await untouched(), `${before} → ${await look()}`);
      check(`${from}: and ${from === 'stickers' ? 'do not zoom' : 'zoom'} (${part}, ${gap} ms)`, zoomed === (from !== 'stickers'));
      if (zoomed) await both('photo');
      check(`${from}: and back (${part}, ${gap} ms)`, !await page.eval('__app.zoomedIn()') && await look() === before);
    }
  }
  if (!touch) return;

  await page.eval(`__app.openPage('edit'); L.rest()`);
  const photo = await at('photo'), caption = await at('caption');
  await twice({ x: photo.x + 40, y: photo.y - 20 }, 150);
  await settle();
  const moved = await at('photo');
  check('two taps enlarge around the finger', Math.abs(moved.x - photo.x + 40) < 41 && moved.x < photo.x && await page.eval('__app.zoomedIn()'), JSON.stringify([photo, moved]));
  await twice(photo, 150);
  await settle();
  await page.tap(caption.x, caption.y);
  await page.drag(Array.from({ length: 6 }, (_, i) => ({ x: photo.x + 80 - 25 * i, y: photo.y })));
  await settle();
  check('a swipe changes the photo, and a tap before it opens nothing', await page.eval(`__app.shown() === 1 && __app.pageOpen() === 'edit'`));
}

async function pressesMouse({ page, check }) {
  const { at, look, remember, untouched, settle } = pressing(page, false);
  const over = async (part) => { const p = await at(part); await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p, button: 'none', buttons: 0 }); await sleep(30); return page.eval('__app.pointsAtPart()'); };
  await page.eval(`__app.language('en'); __app.openPage('caption'); __app.type('${FIELDS.make}', 'SONY'); __app.badge('wordmark'); __app.openPage('edit'); L.rest()`);
  check('the pointer says what can be pressed', await over('caption') && await over('badge') && !await over('photo') && !await over('paper'));
  const badge = await at('badge');
  await page.tap(badge.x, badge.y);
  await settle();
  const title = await page.eval('__app.litTitle()');
  await sleep(1300);
  check('the title is amber for a moment', title === 'Top badge' && !await page.eval('__app.litTitle()'), title);

  await page.eval(`__app.openPage('edit'); L.rest()`);
  const c = await at('caption');
  await page.drag([c, { x: c.x + 30, y: c.y }, c]);
  await settle();
  check('a drag is no press', await page.eval('__app.pageOpen()') === 'edit');
  await page.wheel(await at('photo'), -300);
  await settle();
  const large = await at('photo');
  await page.drag([large, { x: large.x, y: large.y - 60 }, { x: large.x, y: large.y - 400 }]);
  const low = await at('caption');
  await page.tap(low.x, low.y);
  await settle();
  check('the caption can be pressed on the enlarged picture', await page.eval(`__app.zoomedIn() && __app.pageOpen() === 'caption'`), JSON.stringify(low));
  await page.wheel(await at('photo'), 2000);
  await settle();

  // One turn of the wheel by a hair.
  await page.eval(`__app.openPage('edit'); L.rest()`);
  const photo = await at('photo');
  await page.wheel(photo, -10);
  await sleep(500);
  await page.eval('L.rest()');
  const wrong = await page.eval('L.fills()');
  check('almost 1x is 1x', !wrong && !await page.eval('__app.zoomedIn()'), wrong);
  await page.wheel(photo, -100);
  await sleep(500);
  check('more than that stays', await page.eval('__app.zoomedIn()'));
  await page.wheel(photo, 2000);

  // A pinch on a trackpad as Safari reports it: always as many times the start.
  const small = (await page.eval(`L.box('${P.photo}')`)).width;
  await page.eval('L.rest()');
  const pinch = (...scales) => page.eval(`${JSON.stringify([['gesturestart', 1], ...scales.map((s) => ['gesturechange', s]), ['gestureend', scales.at(-1)]])}
    .map(([type, scale]) => document.querySelector('${P.photo}').dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: ${photo.x}, clientY: ${photo.y} })))`);
  const taken = !(await pinch(1.2, 1.5, 2)).includes(true);
  const twofold = (await page.eval(`L.box('${P.photo}')`)).width / small;
  check('a pinch in Safari on a Mac enlarges the photo, not the page', taken && Math.abs(twofold - 2) < 0.01, `${taken}, ${twofold}`);
  await pinch(0.8, 0.51);
  await sleep(500);
  check('and back', !await page.eval('__app.zoomedIn()'));

  // On the photo with the sticker's box around it.
  await page.eval(`__app.openPage('stickers'); __app.sticker(120, 80).then(() => L.rest())`);
  await remember();
  await page.tap(c.x, c.y);
  await settle();
  check('beside the sticker a press counts like any other', await page.eval('__app.pageOpen()') === 'caption' && await untouched());

  await page.eval(`__app.openPage('edit'); __app.edits.margins(); L.rest()`);
  await page.eval('__app.tryValues()');
  const first = await at('photo');
  await page.tap(first.x - 60, first.y);
  await settle();
  check('with the strip open a press takes a value', !await page.eval('__app.stripOpen()') && await page.eval('__app.pageOpen()') === 'edit');
  await page.eval(`__app.openMenuAt('${P.menus[0]}'); L.rest()`);
  const last = await at('caption');
  await page.tap(last.x, last.y);
  await settle();
  check('a press that closes a menu does only that', !await page.eval('__app.menuShown()') && await page.eval('__app.pageOpen()') === 'edit', await look());
}

// A finger or the mouse, step by step.
function hand(page, touch) {
  let at = null;
  const send = async (type, p, buttons = 1) => {
    if (touch) await page.cdp('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    else await page.cdp('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(16);
  };
  return {
    async down(x, y) { at = { x, y }; if (!touch) await send('mouseMoved', at, 0); await send(touch ? 'touchStart' : 'mousePressed', at); },
    async move(dx, dy = 0) { at = { x: at.x + dx, y: at.y + dy }; await send(touch ? 'touchMove' : 'mouseMoved', at); },
    up: () => send(touch ? 'touchEnd' : 'mouseReleased', null, 0)
  };
}
const SIDE_OF = { l: 'left', r: 'right', t: 'top', b: 'bottom' };
const INWARD = { l: [1, 0], r: [-1, 0], t: [0, 1], b: [0, -1] };

function pulling(page, touch) {
  const { down, move, up } = hand(page, touch);
  const all = () => page.eval('__app.bars()');
  return {
    down, move, up, all,
    edges: () => page.eval('__app.photoEdges()'),
    side: (key) => page.eval(`__app.cfg().padding${key}`),
    sides: () => page.eval(`['Top', 'Right', 'Bottom', 'Left'].map((s) => __app.cfg()['padding' + s])`),
    // With a finger they have to be asked for, by a tap on the photo.
    async show() {
      if (!touch) return;
      if (await page.eval('__app.barsShown()')) return;
      const { x, y } = await page.eval(`__app.partPoint('photo')`);
      await page.tap(x, y);
      await sleep(350);   // or the next touch is the second of two taps
    },
    // Where the bars should be: on the edges of the photo, clear of the edges of
    // the screen, large enough and with nothing before them. Empty when they are.
    async wrong(phone) {
      const [bars, e, screen, front] = await page.eval('[__app.bars(), __app.photoEdges(), [innerWidth, innerHeight], __app.bars().map((b) => __app.barAt(b.x, b.y))]');
      if (!bars.length) return 'no bars';
      const clear = (v, max) => touch ? Math.min(max - 34, Math.max(34, v)) : v, out = [];
      for (const [i, b] of bars.entries()) {
        const sideways = b.side === 'l' || b.side === 'r', long = sideways ? e.b - e.t : e.r - e.l;
        const x = clear(sideways ? e[b.side] : (e.l + e.r) / 2, screen[0]), y = clear(sideways ? (e.t + e.b) / 2 : e[b.side], screen[1]);
        const w = b.right - b.left, h = b.bottom - b.top, [across, along] = sideways ? [w, h] : [h, w];
        const want = touch ? Math.min(sideways && phone ? 60 : 120, Math.max(44, long * 0.4)) : long - 24;
        const bad = Math.hypot(b.x - x, b.y - y) > 1 ? `is at ${b.x},${b.y}, not ${x},${y}`
          : Math.abs(across - (touch ? 44 : 16)) > 0.1 || Math.abs(along - want) > 1 ? `is ${w}x${h}`
          : touch && (b.left < 23.9 || b.top < 23.9 || b.right > screen[0] - 23.9 || b.bottom > screen[1] - 23.9) ? `is near the edge: ${b.left} to ${b.right}, ${b.top} to ${b.bottom}`
          : b.x < b.left + 2 || b.x > b.right - 2 || b.y < b.top + 2 || b.y > b.bottom - 2 ? 'is outside its area'
          : front[i] !== b.side ? `is behind ${front[i] || 'something'}` : '';
        if (bad) out.push(`${b.side} ${bad}`);
      }
      return out.join(' | ');
    }
  };
}

// Every side of a landscape and a portrait photo, on paper that follows it and
// on 9:16. The edge of the photo goes with the finger.
async function margins({ page, check }, height) {
  const { down, move, up, all, edges, sides, show, wrong } = pulling(page, true);
  const phone = (await page.eval('Math.min(innerWidth, innerHeight)')) < 500;
  await page.eval(`__app.openPage('edit'); if ('${height}') __app.panelHeight('${height}'); __app.toggleSides(); L.rest()`);
  for (const photo of [0, 1]) for (const ratio of ['fit', '9:16']) {
    const name = `${photo ? 'portrait' : 'landscape'} photo, ${ratio}`;
    await page.eval(`__app.shows(${photo}).then(() => { __app.ratio('${ratio}'); return L.rest(); })`);
    await sleep(700);
    await show();
    const bad = await wrong(phone);
    check(`${name}: the bars are on the edges`, !bad && (await all()).length === 4, bad || JSON.stringify(await all()));
    for (const side of 'lrtb') {
      if (await page.eval('__app.sidesTogether()')) await page.eval('__app.toggleSides()');
      await show();
      const before = JSON.stringify(await sides()), bar = (await all()).find((b) => b.side === side), [x, y] = INWARD[side], off = [];
      // Not on what is seen of it, but 21 px beside.
      await down(bar.x + 21 * Math.abs(y), bar.y + 21 * Math.abs(x));
      const from = (await edges())[side];
      let gone = 0;
      for (const px of [6, 12, 15, 11, 7]) {
        while (gone !== px) { const by = Math.sign(px - gone); gone += by; await move(by * x, by * y); }
        await page.eval('L.rest()');
        const now = (await edges())[side] - from - px * (x + y);
        // On small paper 15 px are a lot of margin; the most there is ends it.
        const end = now * (x + y) < 0 && await page.eval(`__app.cfg().padding${SIDE_OF[side].replace(/^./, (c) => c.toUpperCase())} === __app.marginEnd('${SIDE_OF[side]}')`);
        if (Math.abs(now) > 2 && !end) off.push(`${px}: ${now.toFixed(1)}`);
      }
      const label = await page.eval('__app.stageLabel()'), seen = await page.eval('__app.barsShown()');
      await up();
      await page.eval('L.rest()');
      check(`${name}, ${side}: the edge stays under the finger`, !off.length, off.join(', '));
      check(`${name}, ${side}: only its bar is there meanwhile`, seen === side, seen);
      const said = await page.eval(`[__app.sideValue('${SIDE_OF[side]}'), __app.marginValue(), __app.text('frame.marginMixed'), document.querySelector('${P.body}').scrollTop, L.offScreen(__app.sideRow('${SIDE_OF[side]}')), __app.marginsWrong()]`);
      check(`${name}, ${side}: the panel says the same as the stage`, label.endsWith(' ' + said[0]) && said[1] === said[2] && !said[4] && !said[5], [label, ...said].join(' | '));
      const wrongNow = await page.eval('L.photo() || L.fills()');
      check(`${name}, ${side}: afterwards it is in the middle and all there`, !wrongNow, wrongNow);
      const after = await sides(), changed = after.filter((v, i) => v !== JSON.parse(before)[i]).length;
      await page.eval(`__app.travel('undo'); L.rest()`);
      check(`${name}, ${side}: one side, one step`, changed === 1 && JSON.stringify(await sides()) === before, `${before} → ${JSON.stringify(after)} → ${JSON.stringify(await sides())}`);
    }
  }
}

// When the bars are there and where.
async function bars({ page, check, key }) {
  const { down, move, up, all, edges, sides, show, wrong } = pulling(page, true);
  const shown = () => page.eval('__app.barsShown()');
  const at = (part) => page.eval(`__app.partPoint('${part}')`);
  const tap = async (part) => { const { x, y } = await at(part); await page.tap(x, y); await sleep(400); await page.eval('L.rest()'); };
  await page.eval(`__app.openPage('looks'); __app.panelHeight('low'); __app.sticker(120, 80).then(() => { __app.setAll({ customLogo: { ...__app.cfg().customLogo, cx: 0.8, cy: 0.2, scale: 0.05 } }); __app.type('${FIELDS.make}', 'LEICA'); return L.rest(); })`);
  check('none before a tap', !await shown());
  await tap('photo');
  check('a tap on the photo shows all four, also among the looks', await shown() === 'tblr' && await page.eval('__app.pageOpen()') === 'looks', await shown());
  await tap('photo');
  check('another one hides them', !await shown());
  await tap('paper');
  check('one on the paper shows them too', await shown() === 'tblr', await shown());
  await key('Escape');
  await page.eval('L.rest()');
  check('Esc hides them and nothing else', !await shown() && await page.eval('__app.pageOpen()') === 'looks');
  await show();
  await sleep(1500);
  const still = await shown();
  await sleep(1700);
  check('they go by themselves', still === 'tblr' && !await shown(), `${still}, ${await shown()}`);

  // A pull takes as long as it takes.
  await show();
  const [{ x, y }] = await all();
  await down(x, y);
  for (let i = 0; i < 8; i++) await move(0, 1);
  await sleep(3500);
  const during = await shown();
  await move(0, 2);
  await up();
  await page.eval('L.rest()');
  check('not during a pull, and not right after it', during === 't' && await shown() === 'tblr', `${during}, ${await shown()}`);
  check('another page stays open', await page.eval('__app.pageOpen()') === 'looks');
  await page.eval(`__app.travel('undo'); L.rest()`);
  check('an undo hides them', !await shown());

  // What takes the picture away from them.
  for (const [what, run, back] of [
    ['another page', `__app.openPage('caption')`, `__app.openPage('looks')`],
    ['another photo', `__app.shows(1)`, `__app.shows(0)`],
    ['a slider in hand', `__app.openPage('edit'); __app.hold('${KNOBS.margin}')`, `__app.release('${KNOBS.margin}'); __app.openPage('looks')`],
    ['the picture from before', `__app.hold('${P.before}')`, `__app.release('${P.before}')`]
  ]) {
    await show();
    const first = await shown();
    await page.eval(`${run}; L.rest()`);
    check(`${what} hides them`, first && !await shown(), `${first}, ${await shown()}`);
    await page.eval(`${back}; L.rest()`);
    await sleep(700);
  }
  await page.eval(`__app.openPage('edit'); __app.edits.margins(); __app.travel('undo'); L.rest().then(() => __app.tryValues())`);
  await page.eval(`__app.openPage('looks'); L.rest()`);
  for (const [what, run, back] of [
    ['on the export page', `__app.openPage('export')`, `__app.openPage('looks')`],
    ['with the sticker in hand', `__app.openPage('stickers')`, `__app.openPage('looks')`],
    ['without a frame', `__app.chooseFrame('none')`, `__app.travel('undo')`]
  ]) {
    await page.eval(`${run}; L.rest()`);
    await tap('photo');
    check(`none ${what}`, !await shown(), await shown());
    await page.eval(`${back}; L.rest()`);
  }
  const middle = await at('photo');
  await page.tap(middle.x, middle.y);
  await sleep(100);
  await page.tap(middle.x, middle.y);
  await sleep(400);
  const zoomed = await page.eval('__app.zoomedIn()');
  await tap('photo');
  check('none on the enlarged picture', zoomed && !await shown(), await shown());
  await page.tap(middle.x, middle.y);
  await sleep(100);
  await page.tap(middle.x, middle.y);
  await sleep(700);

  // Held still a bar is the photo.
  await show();
  const [top] = await all();
  await down(top.x, top.y);
  await sleep(700);
  const original = await page.eval('__app.originalShown()');
  for (let i = 0; i < 8; i++) await move(0, 1);
  await up();
  await page.eval('L.rest()');
  check('held still, a bar shows the original like the photo', original && !await page.eval('__app.originalShown()') && (await sides()).every((v) => v === null));

  // The caption's area and that of the lower bar overlap.
  await sleep(400);
  await show();
  const low = (await all()).find((b) => b.side === 'b'), y2 = (await edges()).b + 19;
  check('the lower bar and the caption overlap', y2 < low.bottom && await page.eval(`__app.barAt(${low.x}, ${y2})`) === 'b', `${y2}, ${low.bottom}`);
  await page.tap(low.x, y2);
  await sleep(400);
  check('a tap there opens the caption', await page.eval('__app.pageOpen()') === 'caption');
  await page.eval(`__app.openPage('edit'); L.rest()`);

  // Two fingers of which one is on a bar: a pinch.
  await show();
  const left = (await all()).find((b) => b.side === 'l');
  await page.pinch([0, 1, 2, 3, 4, 5].map((i) => ({ x: left.x - 2 * i, y: left.y })), [0, 1, 2, 3, 4, 5].map((i) => ({ x: left.x + 100 + 12 * i, y: left.y })));
  await page.eval('L.rest()');
  check('two fingers zoom, also when one is on a bar', await page.eval('__app.zoomedIn()') && (await sides()).every((v) => v === null), JSON.stringify(await sides()));
  await page.eval(`__app.shows(1).then(() => __app.shows(0)).then(() => L.rest())`);

  // The stage has another size without a new picture.
  const size = (width, height) => page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  const where = async (what, run) => {
    await sleep(350);
    await show();
    await run();
    await sleep(100);
    await page.eval('L.rest()');
    const bad = await wrong(true);
    check(`they stay on the edges when ${what}`, await shown() && !bad, bad);
  };
  await where('the panel goes up', () => page.eval(`__app.panelHeight('high')`));
  await where('the panel goes down', () => page.eval(`__app.panelHeight('low')`));
  await where('the window gets lower', () => size(390, 700));
  await where('the phone is turned', () => size(844, 390));
  await size(390, 844);
  await page.eval('L.rest()');

  // Other shapes, and no margin at all.
  await page.eval(`Promise.all([[500, 500], [900, 300], [260, 563]].map(async ([w, h]) => {
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').fillRect(0, 0, w, h);
    return new File([await c.convertToBlob({ type: 'image/jpeg' })], w + 'x' + h + '.jpg', { type: 'image/jpeg' });
  })).then((files) => __app.importFiles(files))`);
  await page.waitFor('__app.photoCount() === 5');
  await page.eval(`__app.openPage('edit'); L.rest()`);
  for (const n of [0, 1, 2, 3, 4]) for (const padding of [70, 0]) {
    await page.eval(`__app.shows(${n}).then(() => { __app.setAll({ padding: ${padding} }); return L.rest(); })`);
    await sleep(400);
    await show();
    const bad = await wrong(true);
    check(`photo ${n + 1} with a margin of ${padding}: they are on the edges`, !bad && await shown() === 'tblr', bad || await shown());
  }

  // Where the paper has a ratio of its own, a margin may move nothing.
  for (const [photo, ratio, want] of [[1, '3:4', 'tb'], [0, '3:4', 'tblr'], [1, '1:1', 'tb'], [0, '4:3', 'tlr'], [0, '16:9', 'tb'], [1, '9:16', 'tblr']]) {
    await page.eval(`__app.shows(${photo}).then(() => { __app.setAll({ padding: 70, aspect: '${ratio}' }); return L.rest(); })`);
    await sleep(400);
    await show();
    check(`${photo ? 'portrait' : 'landscape'} photo on ${ratio}: only sides that move something`, await shown() === want, `${await shown()}, not ${want}`);
  }
}

// On a phone the bars lie where swipes begin.
async function barSwipes({ page, check }) {
  const { down, move, up, all, edges, sides, show } = pulling(page, true);
  await page.eval(`__app.openPage('edit'); __app.panelHeight('low'); L.rest()`);
  await page.eval(`window.before = JSON.stringify(__app.everything()); window.step = __app.newestStep(); 0`);
  for (const bars of [false, true]) for (const x of [195, 330, 340, 362]) {
    await page.eval(`__app.shows(0).then(() => L.rest())`);
    await sleep(350);
    if (bars) await show();
    const { r, t, b } = await edges(), y = (t + b) / 2 + 10;
    await page.drag([0, 30, 60, 90, 120].map((dx) => ({ x: x - dx, y })));
    await page.eval('L.rest()');
    check(`a swipe from ${x}${bars ? ', with bars' : ''} shows the next photo`, await page.eval('__app.shown()') === 1, `${r}`);
    check(`and sets nothing (${x}${bars ? ', with bars' : ''})`, await page.eval(`JSON.stringify(__app.everything()) === before && __app.newestStep() === step`) && (await page.eval(`(L.photo() || L.fills())`)) === '', JSON.stringify(await sides()));
  }

  // The last values of a finger that goes back and forth over the default.
  for (const photo of [0, 1]) {
    await page.eval(`__app.shows(${photo}).then(() => L.rest())`);
    await sleep(350);
    await show();
    const bar = (await all()).find((b) => b.side === 'l'), got = [];
    await down(bar.x, bar.y);
    for (const by of [...Array(9).fill(1), ...Array(16).fill(-1)]) { await move(by); got.push(await page.eval('__app.cfg().paddingLeft')); }
    const between = (a, b) => got.some((v) => v !== null && v >= a && v <= b);
    check(`photo ${photo + 1}: values on both sides of the default can be had`, between(50, 65) && between(75, 90) && got.slice(9).includes(null), got.join());
    // Back onto the default, there the bar is amber.
    let amber = false;
    for (let i = 0; i < 9 && !amber; i++) { await move(1); await sleep(130); amber = (await page.eval('__app.bars()')).some((b) => b.seen && b.amber) && (await page.eval('__app.cfg().paddingLeft')) === null; }
    check(`photo ${photo + 1}: the bar is amber on it`, amber);
    const label = await page.eval('__app.stageLabel()');
    await up();
    await page.eval('L.rest()');
    check(`photo ${photo + 1}: which is the frame's own margin, for both sides`, (await sides()).every((v) => v === null) && label.endsWith(' 70px'), `${label}, ${JSON.stringify(await sides())}`);
    // From a margin that no whole px on the screen leads back from.
    await page.eval(`__app.setAll({ paddingLeft: 92, paddingRight: 92 }); L.rest()`);
    await sleep(350);
    await show();
    const start = (await all()).find((b) => b.side === 'l'), back = [];
    await down(start.x, start.y);
    for (let i = 0; i < 10; i++) { await move(-1); back.push(await page.eval('__app.cfg().paddingLeft')); }
    await up();
    await page.eval('L.rest()');
    check(`photo ${photo + 1}: near the default a pull stops on it`, back.includes(null), back.join());
  }
}

async function marginsMouse({ page, check, key }) {
  const { down, move, up, all, edges, sides, wrong } = pulling(page, false);
  const shown = () => page.eval('__app.barsShown()');
  const over = async (x, y) => { await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 }); await sleep(200); return shown(); };
  await page.eval(`__app.openPage('looks'); __app.type('${FIELDS.make}', 'LEICA'); L.rest()`);
  const bad = await wrong();
  check('the edges can be taken without a click before', !bad, bad);
  const by = Object.fromEntries((await all()).map((b) => [b.side, b])), seen = [];
  for (const side of 'tblr') seen.push(await over(by[side].x, by[side].y));
  const photo = await page.eval(`__app.partPoint('photo')`);
  check('a bar is seen under the mouse, no other', seen.join() === 't,b,l,r' && await over(photo.x, photo.y) === '', seen.join());

  // Both sides, as the switch in the panel says; the caption never blinks.
  const before = await sides(), from = await edges(), first = await page.eval(`L.box('${P.photo}')`);
  await page.eval(`window.__caption = __app.watchCaption(); 0`);
  await down(by.l.x, by.l.y - 60);
  for (let i = 0; i < 30; i++) await move(2);
  await page.eval('L.rest()');
  const now = await edges(), paper = await page.eval(`L.box('${P.photo}')`), label = await page.eval('__app.stageLabel()');
  check('the edge follows the mouse', Math.abs(now.l - from.l - 60) <= 2, String(now.l - from.l));
  check('the paper stands still there', Math.abs(paper.x - first.x) < 0.6, `${first.x} → ${paper.x}`);
  const { frames, without } = await page.eval('__caption()');
  check('the caption is there in every frame', frames > 20 && !without, `missing in ${without} of ${frames}`);
  await up();
  await page.eval('L.rest()');
  const [top, right, bottom, left] = await sides();
  check('left and right go together', left > 150 && left === right && top === null && bottom === null && label === `${await page.eval(`__app.text('stage.margin.lr')`)} ${left}px`, `${label}, ${[top, right, bottom, left]}`);
  const off = await page.eval('L.photo() || L.fills()');
  check('afterwards the picture is in the middle', !off, off);
  await page.eval(`__app.travel('undo'); L.rest()`);
  check('it was one step', (await sides()).join() === before.join());

  // A pull that is as short as can be is no press.
  await page.eval(`__app.setAll({ paddingBottom: 100 }); L.rest()`);
  const low = (await all()).find((b) => b.side === 'b'), at = { x: (await page.eval(`__app.partPoint('caption')`)).x, y: low.bottom - 1 };
  await down(at.x, at.y);
  await move(0, -2);
  await up();
  await page.eval('L.rest()');
  check('the shortest pull is no press', await page.eval('__app.pageOpen()') === 'looks' && (await sides())[2] > 100 && (await sides())[2] < 110, JSON.stringify(await sides()));
  await down(at.x, at.y);
  await up();
  await page.eval('L.rest()');
  check('a press there is one', await page.eval('__app.pageOpen()') === 'caption');
  await page.eval(`__app.travel('undo'); __app.travel('undo'); __app.openPage('looks'); L.rest()`);

  // Another page while it is held: the value stays, the picture is as always.
  await down(by.t.x, by.t.y);
  for (let i = 0; i < 10; i++) await move(0, 2);
  await key('2');
  await move(0, 20);
  await up();
  await page.eval('L.rest()');
  const kept = await sides(), away = await page.eval('L.photo() || L.fills()');
  check('a page that opens meanwhile ends it', kept[0] > 100 && kept[0] < 140 && await page.eval('__app.pageOpen()') === 'caption' && !away, `${kept}, ${away}`);
  await page.eval(`__app.travel('undo'); __app.openPage('edit'); L.rest()`);
  check('also as one step', (await sides()).join() === before.join());

  // To the very ends.
  await down(by.t.x, by.t.y);
  for (let i = 0; i < 12; i++) await move(0, 50);
  const most = await sides();
  for (let i = 0; i < 24; i++) await move(0, -50);
  const least = await sides();
  await up();
  await page.eval('L.rest()');
  check('it ends where the slider does', most[0] === await page.eval(`__app.marginEnd('top')`) && least[0] === 0, `${most[0]}, ${least[0]}`);

  // A tall caption takes more than 300 by itself, and after a change to a lower
  // one a margin set by hand may still be wider than that.
  await page.eval(`__app.chooseFrame('film-35'); __app.setAll({ template: 'brand-logo', showFields: {}, padding: 200, paddingTop: null }); L.rest()`);
  const wide = await page.eval(`__app.marginRange('paddingBottom')`);
  for (const [what, set, value] of [['a margin that is wide by itself', '{}', wide.rest], ['one of 420 set by hand', `{ template: 'minimal-text', padding: 70, paddingBottom: 420 }`, 420]]) {
    await page.eval(`__app.setAll(${set}); L.rest()`);
    const bar = (await all()).find((b) => b.side === 'b'), start = (await edges()).b;
    await down(bar.x, bar.y);
    await move(0, 3);
    await page.eval('L.rest()');
    const jump = (await edges()).b - start - 3;
    await move(0, 7);
    await page.eval('L.rest()');
    const then = (await edges()).b - start - 10, set2 = (await sides())[2];
    await up();
    await page.eval('L.rest()');
    check(`${what} does not jump`, value > 300 && Math.abs(jump) <= 2 && Math.abs(then) <= 2 && set2 < value && set2 > value - 60, `${value}: ${jump.toFixed(1)}, ${then.toFixed(1)}, ${set2}`);
    await page.eval(`__app.travel('undo'); L.rest()`);
  }
}

async function cropKeys({ page, check, key, tap }) {
  const { at, twice, settle } = pressing(page, false);
  const open = () => page.eval('__app.pageOpen()');
  const angle = () => page.eval('__app.cfg().rotation');
  const ready = async () => { await page.waitFor('__app.cropReady()'); await page.eval('L.rest()'); };
  await page.eval(`__app.openPage('edit'); L.rest()`);
  await key('c');
  await ready();
  await tap(P.cropTurn);
  await key('Enter', { repeat: 3 });
  await page.eval('L.rest()');
  check('after a click on turn Enter is Done', await open() === 'edit' && await angle() === 90, `${await open()}, ${await angle()}`);
  await page.eval(`__app.travel('undo'); L.rest()`);

  await key('c');
  await ready();
  await key('Tab');
  await page.eval(`document.querySelector('${P.cropTurn}').focus()`);
  for (let n = 0; n < 2; n++) await key('Enter');
  check('reached with Tab it presses the button', await open() === 'crop' && await angle() === 180, `${await open()}, ${await angle()}`);
  await page.eval(`document.querySelector('${KNOBS.angle}').focus()`);
  await key('Enter');
  check('on the slider it is Done', await open() === 'edit');
  await page.eval(`__app.travel('undo'); __app.openPage('looks'); L.rest()`);

  await twice(await at('photo'));
  await ready();
  check('a double click on the photo opens crop', await open() === 'crop');
  await twice(await page.eval(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(L.box('${P.cropFrame}'))`));
  await key('Escape');
  await page.eval('L.rest()');
  check('and leaving it leads back to where it was opened', await open() === 'looks', await open());
  await page.wheel(await at('photo'), -300);
  await settle();
  await twice(await at('photo'));
  await sleep(400);
  check('when enlarged, back to all of it', await open() === 'looks' && !await page.eval('__app.zoomedIn()'));
  await page.eval(`__app.openPage('caption'); document.querySelector('${FIELDS.make}').focus()`);
  await key('c');
  check('C in a text field is a letter', await open() === 'caption');
}

async function back({ page, check, tap }) {
  const goBack = async () => { await page.eval('history.back()'); await sleep(200); await page.eval('L.rest()'); };
  const photos = () => page.eval('__app.photoCount()');
  await tap(S.exportBtn);
  await goBack();
  check('Back closes the export page and keeps the photos', await page.eval('__app.pageOpen()') !== 'export' && await photos() === 2);
  await tap(S.tab('edit'));
  await page.eval(`document.querySelector('#changelog-modal').showModal()`);
  await goBack();
  check('Back closes a dialog', !await page.eval(`document.querySelector('#changelog-modal').open`) && await photos() === 2);
  await page.eval(`location.hash = 'x'; L.rest()`);
  check('a link with a hash is no Back', !await page.eval('__app.toast().shown') && await photos() === 2);
  await page.eval(`history.back()`);
  await tap(S.tab('collage'));
  await page.eval(`__app.panelHeight('low')`);
  await goBack();
  check('with nothing open it warns first', await page.eval('__app.toast().shown') && await photos() === 2);
  const asked = page.once('Page.javascriptDialogOpening', 3000);
  page.eval('history.back()').catch(() => {});
  const dialog = await asked.catch(() => null);
  check('and leaves the second time', dialog?.type === 'beforeunload', JSON.stringify(dialog));
  if (dialog) await page.cdp('Page.handleJavaScriptDialog', { accept: false });
}

// Ctrl, Shift and the keys, with real clicks.
async function severalMouse({ page, check, spot, tap, key }) {
  const state = () => page.eval(`__app.picked() + '; ' + __app.shown()`);
  const click = async (n, modifiers = 0) => {
    const { x, y } = await spot(P.rollItem(n));
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers });
    await page.eval('L.rest()');
  };
  const CTRL = 4, SHIFT = 8;   // Cmd: with Ctrl a Mac makes it a right click
  await page.eval(`__app.shows(0); L.rest()`);
  await click(1, CTRL); await click(3, CTRL); await click(1, CTRL);
  check('Cmd adds and takes away one, and shows none', await state() === '3; 0', await state());
  await click(4, SHIFT);
  check('Shift selects from the last one up to it', await state() === '1,2,3,4; 0', await state());
  await key('a', { ctrl: true });
  check('Ctrl A selects all', await state() === '0,1,2,3,4; 0', await state());
  await page.eval(`__app.openPage('export')`);
  await key('Escape');
  check('Esc closes the page first', await page.eval('__app.pageOpen()') !== 'export' && await state() === '0,1,2,3,4; 0');
  await key('Escape');
  check('and then ends the selection', await state() === '; 0', await state());
  await click(2, SHIFT);
  check('Shift starts at the shown photo', await state() === '0,1,2; 0', await state());
  await click(4);
  check('a click shows the photo and ends the selection', await state() === '; 4', await state());
  await click(1, CTRL); await click(2, CTRL);
  await key('Delete');
  await page.eval('L.rest()');
  check('Delete removes the selected ones', await page.eval('__app.photoCount()') === 3 && await state() === '; 2', await state());
  await page.eval(`document.querySelector('${P.panel} button').focus()`);
  await key('a', { ctrl: true });
  check('Ctrl A elsewhere selects no photo', await state() === '; 2', await state());
}

async function severalTouch({ page, check, spot, tap }) {
  const state = () => page.eval(`__app.picked() + '; ' + __app.shown()`);
  const hold = async (n) => {
    const { x, y } = await spot(P.rollItem(n));
    await page.drag([{ x, y }, { x, y }], { end: 'hold' });
    await page.waitFor('__app.menuShown()', 'the menu', 3000);
    await page.release();
    await page.eval('L.rest()');
  };
  await page.eval(`__app.language('en'); __app.openPage('edit'); __app.shows(0); L.rest()`);
  await tap(P.rollMore);
  await tap(P.menuItem('select'));
  await tap(P.rollItem(2)); await tap(P.rollItem(3)); await tap(P.rollItem(2)); await tap(P.rollItem(1));
  check('taps select and take back', await state() === '0,1,3; 0', await state());
  await hold(3);
  const menu = await page.eval('__app.menuText()');
  check('holding a selected photo opens the menu for all of them', /^3 photos/.test(menu) && /2 selected/.test(menu) && /these 3/.test(menu) && !/Select several/.test(menu), menu);
  check('and the hold itself selects nothing', await state() === '0,1,3; 0', await state());
  await page.eval('__app.closeMenu()');
  await hold(4);
  const other = await page.eval('__app.menuText()');
  check('holding another one means that one', /^photo-4/.test(other) && /3 selected/.test(other), other);
  await tap(P.menuItem('look-selected'));
  check('and leaves the selection', await state() === '0,1,3; 0', await state());
  for (const n of [0, 1, 3]) await tap(P.rollItem(n));
  check('with none left more can be selected', /0/.test(await page.eval('__app.pickedText()')), await page.eval('__app.pickedText()'));
  await page.eval(`history.back()`); await sleep(200);
  check('Back ends it', await page.eval(`!__app.pickedText() && __app.photoCount() === 5`));
  await tap(P.rollItem(2));
  check('and a tap shows a photo again', await state() === '; 2', await state());
}

async function collageEmpty({ page, check, tap }) {
  await page.eval(`__app.openPage('collage'); L.rest()`);
  await tap(P.layout('h2'));
  const off = await page.eval(`document.querySelector('${P.slot(1)} input').disabled`);
  await page.eval('L.photos(1)');
  check('its field waits for the first photo', off && !await page.eval(`document.querySelector('${P.slot(1)} input').disabled`));
}

// Real files over real elements: what is not caught makes the browser leave.
async function drop({ page, check, spot }, dir) {
  const save = async (name, type) => {
    const data = await page.eval(`(() => { const c = document.createElement('canvas'); c.width = c.height = ${name.length * 20}; c.getContext('2d').fillRect(0, 0, 50, 50); return c.toDataURL('${type}'); })()`);
    fs.writeFileSync(path.join(dir, name), Buffer.from(data.split(',')[1], 'base64'));
    return path.join(dir, name);
  };
  async function dropOn(sel, file) {
    const { x, y } = await spot(sel);
    const data = { items: [], files: [file], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await page.cdp('Input.dispatchDragEvent', { type, x, y, data });
    await sleep(400);
    await page.eval('L.rest()');
  }
  await page.eval(`__app.openPage('stickers'); L.rest()`);
  await dropOn(P.sealField, await save('seal.png', 'image/png'));
  check('an image dropped on the sticker field is used there', await page.eval('!!__app.cfg().customLogo && __app.photoCount() === 2'));
  let count = 2;
  for (const [sel, name] of [[P.panel, 'on-panel.jpg'], [P.roll, 'on-roll.jpg'], [P.topBar, 'on-top-bar.jpg'], [P.stage, 'on-stage.jpg']]) {
    await dropOn(sel, await save(name, 'image/jpeg'));
    count++;
    check(`a photo dropped on ${sel} is imported`, await page.eval('window.__app?.photoCount()') === count);
  }
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'text');
  await dropOn(P.stage, path.join(dir, 'notes.txt'));
  check('a file that is no photo gets an answer', await page.eval(`/HEIC/.test(__app.toast().text) && __app.photoCount()`) === count);
}
