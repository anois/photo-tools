// Makes one edit of every kind through the real controls, then undoes them all
// and redoes them all. Each edit must be exactly one step, and every state on
// the way must equal the one seen the first time: all photos, the roll, and
// what is kept for the next visit. Then a few gestures that need care.
export default async function undo(ctx) {
  const page = await ctx.browser.newPage();
  await page.goto(`${await ctx.serve()}/head/index.html`);
  const { steps, stale, back, forth, left, after } = await page.eval(`(async () => {
    const { adapt } = await import('/t/adapter.mjs');
    const app = await adapt(window).ready();
    const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
    canvas.getContext('2d').fillRect(0, 0, 150, 200);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg'));
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const now = () => JSON.stringify(app.everything());
    // Something changed, then nothing more for a moment (decoding, uploads).
    async function changed(from) {
      for (let n = 0; now() === from; n++) { if (n > 150) return false; await pause(20); }
      for (let s = now(), t = 0; t < 8; t++) { await pause(20); if (now() !== s) { s = now(); t = 0; } }
      await app.settled();
      return true;
    }
    const seen = [now()];
    const steps = [], stale = [];
    async function edit(name, run) {
      const from = now();
      let error = null;
      try { await run(); if (!await changed(from)) error = 'changed nothing'; }
      catch (err) { error = err.message; }
      if (!error) seen.push(now());
      steps.push({ name, error });
      const old = await oldControls();
      if (old) stale.push(name + ': ' + old);
    }
    // The panels must show the photo as if it had just been opened.
    async function oldControls() {
      const panel = app.controls();
      if (app.photoCount()) await app.shows(app.shown());
      const fresh = app.controls();
      return [...new Set([...Object.keys(panel), ...Object.keys(fresh)])].filter((k) => panel[k] !== fresh[k]).map((k) => k + ' ' + panel[k] + '≠' + fresh[k]).join(', ');
    }
    const photos = [1, 2, 3].map((n) => new File([blob], n + '.jpg', { type: 'image/jpeg', lastModified: n }));
    await edit('import one', () => app.importFiles(photos.slice(0, 1)));
    await edit('remove the only one', app.edits.removeOne);
    await edit('import', () => app.importFiles(photos));
    for (const [i, [name, run]] of Object.entries(app.edits).entries()) {
      // Edits on different photos in between, as in a real session.
      if (!/partner/i.test(name)) await app.shows(i % app.photoCount());
      await edit(name, run);
    }
    const done = steps.filter((s) => !s.error).map((s) => s.name);
    async function walk(direction, order) {
      const wrong = [];
      for (const n of order) {
        const from = now();
        if (!app.canTravel(direction)) { wrong.push(done[n] + ': nothing to ' + direction); break; }
        app.travel(direction);
        await changed(from);
        const want = direction === 'undo' ? seen[n] : seen[n + 1];
        if (now() !== want) {
          const a = JSON.parse(now()), b = JSON.parse(want);
          const where = Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
          const cfg = b.photos.flatMap((p, i) => Object.keys(p.cfg).filter((k) => JSON.stringify(a.photos[i]?.cfg[k]) !== JSON.stringify(p.cfg[k])));
          wrong.push(done[n] + ': ' + [...where, ...new Set(cfg)].join(' '));
        }
        const old = await oldControls();
        if (old) wrong.push(done[n] + ' panel: ' + old);
      }
      return wrong;
    }
    const order = done.map((_, n) => n);
    const back = await walk('undo', [...order].reverse());
    const left = app.canTravel('undo');
    const forth = await walk('redo', order);
    // A new edit after an undo leaves nothing to redo.
    app.travel('undo'); await pause(100);
    await app.edits.aspect(); await pause(100);
    return { steps, stale, back, forth, left, after: app.canTravel('redo') };
  })()`, 120000);
  for (const s of steps) ctx.check(`edit: ${s.name}`, !s.error, s.error || '');
  ctx.check('the panel is up to date after every edit', !stale.length, stale.join(' | '));
  ctx.check('undoing everything passes every earlier state', !back.length, back.join(' | '));
  ctx.check('nothing is left to undo', !left);
  ctx.check('redoing everything passes every later state', !forth.length, forth.join(' | '));
  ctx.check('a new edit clears redo', !after);
  for (const [name, wrong] of await page.eval(`(${gestures})()`, 120000)) ctx.check(name, !wrong, wrong || '');
  // What later photos start with, over several visits.
  // Leaving with photos in the roll asks first.
  page.on((method) => { if (method === 'Page.javascriptDialogOpening') page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); });
  const home = `${await ctx.serve()}/head/index.html`;
  const visit = async (before = '') => {
    await page.goto(home);
    return page.eval(`(async () => {
      const { adapt } = await import('/t/adapter.mjs');
      const app = await adapt(window).ready(), pause = (ms) => new Promise((r) => setTimeout(r, ms));
      ${before}
      const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
      canvas.getContext('2d').fillRect(0, 0, 150, 200);
      await app.importFiles([new File([await new Promise((r) => canvas.toBlob(r, 'image/jpeg'))], 'a.jpg', { type: 'image/jpeg' })]);
      while (!app.photoCount()) await pause(20);
      window.__app = app;
      return app.cfg().aspect;
    })()`);
  };
  const visitAfter = async (what) => { await page.eval(what); await page.eval('new Promise((r) => setTimeout(r, 60))'); return visit(); };
  const seenThen = [await visit(), await visitAfter(`__app.ratio('9:16')`), await visitAfter(`__app.ratio('4:3')`)];
  await page.eval(`__app.ratio('1:1')`);
  seenThen.push(await visitAfter(`__app.travel('undo')`), await visit(`app.ratio('16:9'); await pause(60);`), await visit());
  ctx.check('a ratio is kept for the next visit, also when undo brought it back', seenThen.join() === 'fit,9:16,4:3,4:3,16:9,16:9', seenThen.join());
  const bad = [];
  for (const text of ['abc', '100:1', '', '9:16', '2.35:1']) { await page.eval(`__app.keepRatio('${text}')`); bad.push(await visit()); }
  ctx.check('a stored ratio that is none counts as the first one', bad.join() === 'fit,fit,fit,9:16,2.35:1', bad.join());
  for (const e of new Set(page.errors)) ctx.check('no errors in the page', false, e.slice(0, 300));
}

// Runs in the page. Returns [name, what went wrong or null] pairs.
async function gestures() {
  const { adapt, KNOBS, FIELDS } = await import('/t/adapter.mjs');
  const app = adapt(window);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const jpeg = async (n, w, h) => {
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').fillRect(0, 0, w / 2, h);
    return new File([await c.convertToBlob({ type: 'image/jpeg' })], n + '.jpg', { type: 'image/jpeg', lastModified: 7 });
  };
  const small = await jpeg('small', 300, 200), big = await jpeg('big', 6000, 4000);
  // Four colours and a soft pattern: any part, angle or mirror of it is different.
  const picture = async () => {
    const c = new OffscreenCanvas(1500, 1000), g = c.getContext('2d');
    ['#c33', '#3c3', '#33c', '#cc3'].forEach((color, i) => { g.fillStyle = color; g.fillRect(i % 2 * 750, i > 1 ? 500 : 0, 750, 500); });
    const shade = g.createLinearGradient(0, 0, 1500, 1000);
    shade.addColorStop(0, '#0000'); shade.addColorStop(1, '#000a');
    g.fillStyle = shade; g.fillRect(0, 0, 1500, 1000);
    return new File([await c.convertToBlob({ type: 'image/jpeg' })], 'picture.jpg', { type: 'image/jpeg', lastModified: 7 });
  };
  const undo = async () => { app.travel('undo'); await pause(60); await app.settled(); };
  async function count(n) {
    for (let i = 0; app.photoCount() !== n; i++) { if (i > 250) throw new Error(`waited for ${n} photos`); await pause(20); }
    await pause(100); await app.settled();
  }
  const results = [];
  async function check(name, run) {
    try {
      while (app.photoCount()) app.remove(0);
      app.ratio('fit');   // an earlier check may have left another for new photos
      await app.importFiles([small]); await count(1);
      results.push([name, await run() || null]);
    } catch (err) { results.push([name, err.message]); }
  }
  // Not all in one go: undo has to see the values in between.
  async function drag(sel, values) {
    app.hold(sel);
    for (const v of values) { app.input(sel, v); await pause(5); }
    app.release(sel);
  }
  // One undo must bring back the state before the gesture, no less and no more.
  async function oneStep(gesture) {
    const before = JSON.stringify(app.cfg());
    await gesture(); await pause(60);
    if (JSON.stringify(app.cfg()) === before) return 'changed nothing';
    await undo();
    if (app.photoCount() !== 1) return 'undid the import';
    if (JSON.stringify(app.cfg()) !== before) return 'one undo was not enough';
    const now = JSON.stringify(app.everything());
    await undo();
    if (JSON.stringify(app.everything()) === now) return 'left an empty step';
    app.travel('redo'); await pause(60); await app.settled();
    return null;
  }

  await check('a drag past its start is one step', () => oneStep(() => drag(KNOBS.margin, [120, 90, app.cfg().padding, 50, 30])));
  await check('a drag back to its start is no step', async () => {
    const start = app.cfg().padding;
    await drag(KNOBS.margin, [start + 20, start + 40, start]); await pause(60);
    await undo();
    return app.photoCount() ? 'left an empty step' : null;
  });
  await check('correcting a typing mistake is one step', async () => {
    app.type(FIELDS.make, 'Leica'); await pause(60);
    return oneStep(async () => {
      app.focus(FIELDS.make);
      for (const v of ['Leic', 'Leica', 'Leica M']) { app.input(FIELDS.make, v); await pause(5); }
    });
  });
  await check('one margin over four of their own is one step', async () => {
    app.set('paddingTop', 20); await pause(60);
    return oneStep(() => drag(KNOBS.margin, [90, 120, 160]));
  });
  await check('a step can be started by hand', async () => {
    app.set('padding', 90); await pause(20);
    app.beginStep();
    app.set('padding', 120); await pause(60);
    await undo();
    return app.cfg().padding === 90 ? null : 'the two changes became one step';
  });
  await check('a frame takes back "no frame" in one step', async () => {
    app.chooseFrame('none'); await pause(60);
    if (!app.cfg().frameless || app.chosenFrame() !== 'none') return 'no frame was not chosen';
    let there = false;
    const wrong = await oneStep(() => { app.chooseFrame('torn'); there = !app.cfg().frameless && app.cfg().frame === 'torn'; });
    return wrong || (there ? null : 'the frame is not there');
  });
  await check('pressing the chosen frame changes nothing', async () => {
    app.edits.reset(); await pause(20);
    for (const name of app.frames()) {
      app.chooseFrame(name); await pause(20);
      const before = JSON.stringify(app.cfg());
      app.chooseFrame(name); await pause(20);
      if (app.chosenFrame() !== name) return name + ' is not shown as chosen';
      if (JSON.stringify(app.cfg()) !== before) return name + ' was set again';
      if (app.marginWarning()) return name + ' warns about its own margins';
    }
    return null;
  });
  await check('a frame keeps its settings while another is on', async () => {
    app.chooseFrame('torn'); await pause(20);
    app.edits.knob(); app.edits.edge(); await pause(20);
    const before = JSON.stringify(app.cfg());
    app.chooseFrame('film-35'); await pause(20);
    if (app.cfg().tornJitter !== null || app.cfg().paddingTop !== null) return 'the next frame does not start from its own defaults';
    app.chooseFrame('torn'); await pause(20);
    return JSON.stringify(app.cfg()) === before ? null : 'they are gone';
  });
  await check('and loses them with a reset', async () => {
    app.chooseFrame('torn'); app.edits.knob(); await pause(20);
    app.chooseFrame('film-35'); app.edits.reset(); await pause(20);
    app.chooseFrame('torn'); await pause(20);
    return app.cfg().tornJitter === null ? null : 'they came back';
  });
  await check('halftone without paper is a frame, with its settings', async () => {
    app.lastLook(); await pause(20);
    if (!app.cfg().frameless || app.chosenFrame() !== 'halftone') return 'another tile is chosen';
    app.openPage('edit');
    if (!document.querySelector('#ht-cell').offsetWidth) return 'its settings are hidden';
    await drag('#ht-cell', [8, 12]); await pause(20);
    if (!app.cfg().frameless) return 'a setting brought the paper back';
    app.chooseFrame('none'); await pause(20);
    return !app.cfg().frameless || app.changesPhoto() ? 'no frame still has the dots' : null;
  });
  await check('and keeps being without it while another frame is on', async () => {
    app.lastLook(); await pause(20);
    const before = JSON.stringify(app.cfg());
    app.chooseFrame('torn'); await pause(20);
    if (app.cfg().frameless) return 'the next frame has no paper either';
    app.chooseFrame('halftone'); await pause(20);
    return JSON.stringify(app.cfg()) === before ? null : 'the paper is back';
  });
  await check('left and right move together until told otherwise', async () => {
    const sides = () => [app.cfg().paddingLeft, app.cfg().paddingRight].join();
    app.edits.reset(); app.chooseFrame('film-35'); await pause(20);
    await drag('#padding-left', [30]);
    if (sides() !== '30,30') return 'the right side is ' + sides();
    app.toggleSides();
    await drag('#padding-right', [50]);
    if (sides() !== '30,50') return 'switched off: ' + sides();
    app.toggleSides();
    if (sides() !== '30,30') return 'switched on again: ' + sides();
    await drag('#padding-top', [100]);
    if (app.marginWarning()) return 'warns although there is room';
    await drag('#padding-top', [20]);
    if (!/70/.test(app.marginWarning())) return 'no warning above the film holes';
    await drag(KNOBS.margin, [80]);
    return sides() === ',' && !app.marginWarning() ? null : 'the margin of all sides does not clear them';
  });
  for (const aspect of ['9:16', 'fit']) {
    const name = aspect === 'fit' ? 'on paper that follows the photo' : 'with a fixed ratio';
    await check(`the margin sliders are where the margins are, ${name}`, async () => {
      const wrong = [];
      const look = async (what, change) => {
        await change(); await pause(20);
        if (app.marginsWrong()) wrong.push(`${what}: ${app.marginsWrong()}`);
      };
      app.edits.reset(); app.set('aspect', aspect);
      await look('at first', () => {});
      app.readInfo(() => ['SLOW', 500]);   // longer than a busy machine takes to look
      await app.settled();
      const log = app.logRenders();
      // Only those on the stage: tiles of the photo before may still be drawn.
      const drawn = () => log.filter(([tile]) => !tile).length;
      await look('while the info is read', async () => { await app.importFiles([await jpeg('read', 300, 200)]); while (app.photoCount() < 2) await pause(5); });
      const early = drawn();
      await look('when it is there', () => pause(700));
      if (early || !drawn()) wrong.push(`${early} pictures before the info was read, ${drawn()} in all; tiles: ${log.length - drawn()}`);
      for (const frame of ['gallery-white', 'film-35', 'instax', 'film-mf', 'slide-mount', 'torn', 'halftone', 'frosted-noir']) await look(frame, () => app.chooseFrame(frame));
      await look('a lens is typed', () => app.type(FIELDS.lens, 'Summicron 35'));
      await look('a make is cleared', () => app.leave(FIELDS.make) || app.input(FIELDS.make, ' '));
      await look('and typed', () => app.type(FIELDS.make, 'LEICA'));
      for (const template of ['brand-logo', 'spec-grid', 'wordmark', 'minimal-text']) await look(template, () => app.chooseTemplate(template));
      await look('a field is switched', () => app.toggleField(FIELDS.make));
      await look('and back', () => app.toggleField(FIELDS.make));
      for (const side of ['left', 'top', 'photo', 'bottom']) await look('caption: ' + side, () => app.captionAt(side));
      for (const badge of ['wordmark', 'none']) await look('badge: ' + badge, () => app.badge(badge));
      app.chooseFrame('instax');
      await look('the edge of instax', () => drag('#instax-slab', [300, 340]));
      await look('the other photo', () => app.shows(0));
      await app.shows(1);
      await look('its info for all', async () => { app.edits.exifToAll(); await pause(20); await app.shows(0); });
      await look('undone', undo);
      return wrong.join(' | ');
    });
  }
  await check('a side that is set alone leaves the other alone', async () => {
    app.edits.reset(); app.chooseFrame('frosted-noir'); app.set('aspect', 'fit'); app.type(FIELDS.make, 'LEICA'); await pause(20);
    const sides = () => [app.cfg().paddingLeft, app.cfg().paddingRight].join();
    if (!app.sidesTogether()) return 'they are not together at first';
    app.captionAt('left'); await pause(20);
    if (app.sidesTogether()) return 'they are together with a caption on the left';
    await drag('#padding-left', [120, 70, 90]);
    if (sides() !== '90,') return 'next to the caption: ' + sides();
    app.captionAt('bottom'); await drag(KNOBS.margin, [72, 70]); await pause(20);
    if (!app.sidesTogether()) return 'the margin of all sides does not bring them together';
    app.toggleSides();
    await drag('#padding-left', [60, 70, 80]);
    if (sides() !== '80,') return 'switched off: ' + sides();
    app.toggleSides();
    if (sides() !== '80,80') return 'switched on again: ' + sides();
    await drag('#padding-right', [40]);
    return sides() === '40,40' ? null : 'and then: ' + sides();
  });
  await check('a slider reaches every margin, and its end stays while it moves', async () => {
    app.edits.reset(); app.chooseFrame('film-35'); app.chooseTemplate('brand-logo'); await pause(20);
    const end = () => app.marginEnd('bottom');
    if (end() !== 300) return 'with a fixed ratio it ends at ' + end();
    app.set('aspect', 'fit');
    for (const field of ['make', 'model', 'lens', 'author']) app.type(FIELDS[field], 'Something');
    await drag(KNOBS.margin, [150, 200]); await pause(20);
    const tall = end();
    if (tall <= 400) return 'it ends at ' + tall;
    await drag('#padding-bottom', [420]);
    app.chooseTemplate('minimal-text'); await pause(20);
    if (end() !== 420 || app.marginsWrong()) return `420 under another style: ends at ${end()}, ${app.marginsWrong()}`;
    await drag('#padding-bottom', [410, 350]); await pause(20);
    if (end() !== 420) return 'it moved to ' + end();
    app.set('aspect', '3:4'); await app.shows(0);
    return end() === 300 && !app.marginsWrong() ? null : `with a fixed ratio again: ${end()}, ${app.marginsWrong()}`;
  });
  await check('any other ratio can be typed', async () => {
    app.edits.aspect(); app.ownRatio(); await pause(20);
    if (app.cfg().aspect === '1:1' || app.ratioFields().startsWith('true')) return 'the fields did not open';
    app.input('#ratio-w', '4'); app.input('#ratio-h', '3');
    if (app.cfg().aspect !== '4:3' || app.ratioFields() !== 'false,4,3,true') return `4:3 gives ${app.cfg().aspect}, ${app.ratioFields()}`;
    app.input('#ratio-h', '90');
    if (app.cfg().aspect !== '4:3' || !app.ratioFields().endsWith('false')) return 'an impossible ratio got no answer';
    app.input('#ratio-h', '7'); await pause(20);
    return app.cfg().aspect === '4:7' && app.ratioFields() === 'false,4,7,true' ? null : app.cfg().aspect;
  });
  await check('a caption above the photo takes the badge off, and back, in one step', async () => {
    app.chooseFrame('gallery-white'); app.badge('wordmark'); await pause(60);
    const state = () => [app.captionChosen(), app.cfg().topTemplate].join();
    let up = '', down = '', said = '';
    const wrong = await oneStep(() => { app.captionAt('top'); up = state(); said = app.sideNote(); })
      || (said ? null : 'the badge went without a word')
      || (app.captionAt('top'), await pause(60), null)
      || await oneStep(() => { app.badge('brand-only'); down = state(); said = app.badgeNote(); })
      || (said ? null : 'the caption went without a word');
    return wrong || (up === 'top,none' && down === 'bottom,brand-only' ? null : up + ' ' + down);
  });
  await check('the position says when the photo leaves no room', async () => {
    app.chooseFrame('gallery-white'); app.setAll({ aspect: '9:16', padding: 0 }); app.captionAt('left'); await pause(60); await app.settled();
    const tight = app.sideNote();
    await drag('#padding-left', [200]); await pause(60); await app.settled();
    if (!tight || app.sideNote() === tight) return `"${tight}" then "${app.sideNote()}"`;
    app.captionAt('photo');
    if (app.cfg().captionSide || !app.cfg().captionForceOverlay) return 'on the photo keeps the side';
    app.captionAt('right');
    if (app.cfg().captionSide !== 'right' || app.cfg().captionForceOverlay) return 'a side keeps it on the photo';
    app.chooseFrame('film-35'); await pause(60);
    return !app.canBeAbove() && app.captionChosen() === 'bottom' ? null : 'above is offered over the film holes';
  });
  await check('one field takes a place in any usual form', async () => {
    const place = () => { const { latitude, longitude } = app.cfg().exifOverride; return [latitude, longitude].join(); };
    const wrong = [];
    for (const [text, want] of [
      ['39.9042, 116.4074', '39.9042,116.4074'], ['-33.8568 151.2153', '-33.8568,151.2153'],
      ['39.9042°N · 116.4074°W', '39.9042,-116.4074'], ['  48.8584，2.2945 ', '48.8584,2.2945']
    ]) {
      app.input(FIELDS.place, text); app.leave(FIELDS.place);
      if (place() !== want || / wrong/.test(app.fieldState(FIELDS.place))) wrong.push(`${text} gives ${place()}`);
    }
    for (const text of ['Paris', '95, 10', '39.9042']) {
      app.input(FIELDS.place, text); app.leave(FIELDS.place);
      if (place() !== '48.8584,2.2945' || !/ wrong$/.test(app.fieldState(FIELDS.place))) wrong.push(`${text} gives ${place()}`);
    }
    app.resetField(FIELDS.place);
    if (place() !== ',' || app.fieldState(FIELDS.place)) wrong.push('its button leaves ' + place());
    return wrong.join();
  });
  await check('filling in a field shows it, in one step', async () => {
    app.openPage('caption');
    for (const [sel, text] of [[FIELDS.lens, 'Summicron 35'], [FIELDS.place, '39.9042, 116.4074']]) {
      const name = app.fieldName(sel);
      if (app.fields().includes(name)) return name + ' is on from the start';
      const type = async () => { app.focus(sel); for (const n of [2, 0]) { app.input(sel, text.slice(0, text.length - n)); await pause(5); } app.leave(sel); };
      const wrong = await oneStep(type);
      if (wrong) return `${name}: ${wrong}`;
      await type();
      if (!app.fields().includes(name)) return name + ' is still off';
      if (app.fieldNote(sel)) return `${name}: "${app.fieldNote(sel)}"`;
      app.toggleField(sel);
      app.input(sel, text.slice(0, -1));
      if (app.fields().includes(name)) return name + ' cannot be switched off';
      await pause(60);
    }
    return null;
  });
  await check('a caption style brings the fields it is about, but not the place', async () => {
    app.readInfo(() => ['QUICK', 0]);
    app.openPage('caption');
    const own = () => app.fields().filter((k) => ['date', 'lens', 'gps'].includes(k)).join();
    app.input(FIELDS.make, 'LEICA'); await pause(60);
    const wrong = await oneStep(() => app.chooseTemplate('date-lens'));
    if (wrong) return wrong;
    app.chooseTemplate('date-lens');
    if (own() !== 'lens,date') return 'date-lens has ' + own();
    // The note comes with the tiles, which wait until nothing was touched for a while.
    const noted = async (wanted) => { for (let i = 0; i < 60 && !!app.styleNote() !== wanted; i++) await pause(50); return !!app.styleNote() === wanted; };
    if (!await noted(true)) return 'nothing to show, and nothing said';
    app.input(FIELDS.lens, 'Summicron 35');
    if (!await noted(false)) return 'it still says so with a lens';
    app.toggleField(FIELDS.lens); app.toggleField(FIELDS.date);
    app.chooseTemplate('headline');
    if (own() !== 'date') return 'headline has ' + own();
    app.chooseTemplate('slate');
    return own() === 'date' ? null : 'slate has ' + own();
  });
  await check('an empty field shows and uses what the file says', async () => {
    app.readInfo(() => ['QUICK', 0]);
    await app.importFiles([await jpeg('info', 300, 200)]); await count(2);
    await app.shows(1); await pause(60);
    if (app.infoShown() !== 'QUICK' || app.fieldState(FIELDS.make)) return 'shows ' + app.infoShown();
    app.type(FIELDS.make, 'LEICA');
    if (app.fieldState(FIELDS.make) !== 'LEICA typed') return app.fieldState(FIELDS.make);
    app.resetField(FIELDS.make);
    return 'make' in app.cfg().exifOverride || app.fieldState(FIELDS.make) ? 'the typed value stays' : null;
  });
  await check('a caption style from before 2.0 stays until another is chosen', async () => {
    if (app.templates().includes('passport')) return 'it is offered to every photo';
    app.set('template', 'passport'); await app.shows(0); await pause(20);
    if (app.chosenTemplate() !== 'passport' || !app.templates().includes('passport')) return 'the photo that has it does not show it';
    app.chooseTemplate('slate'); await pause(20);
    return app.templates().includes('passport') ? 'it is still offered' : null;
  });
  await check('the crop frame shows what will be exported', async () => {
    await app.importFiles([await picture()]); await count(2);
    await app.shows(1); await pause(60);
    await app.openCrop();
    const wrong = [];
    for (const [what, run] of [
      ['whole', () => {}],
      ['at 7.5 degrees', () => drag(KNOBS.angle, [4, 7.5])],
      ['and square', () => app.cropRatio('1:1')],
      ['and at -20 degrees', () => drag(KNOBS.angle, [-20])],
      ['and turned', () => app.turnRight()],
      ['and wide', () => app.cropRatio('16:9')]
    ]) {
      await run(); await pause(300);
      const { off } = await app.cropAgainstExport();
      if (off > 1) wrong.push(what + ' differs by ' + off.toFixed(1));
    }
    return wrong.join();
  });
  await check('a square crop stays square at any angle', async () => {
    await app.openCrop();
    app.cropRatio('1:1'); await pause(60);
    const square = JSON.stringify(app.cfg());
    const wrong = await oneStep(() => drag(KNOBS.angle, [4, 10]));
    if (wrong) return wrong;
    const { width, height } = await app.cropAgainstExport();
    if (Math.abs(width - height) > 1) return `${width}x${height} at 10 degrees`;
    await drag(KNOBS.angle, [5, 0]); await pause(60);
    if (JSON.stringify(app.cfg()) !== square) return 'back at 0 degrees the crop is another';
    await drag(KNOBS.angle, [10]); await pause(60);
    const { crop } = app.cfg();
    app.cropReset(); await pause(60);
    return !crop || app.cfg().crop || app.cfg().rotation ? 'a reset leaves something' : null;
  });
  await check('0 degrees gives back what was cut off, also on a later visit', async () => {
    await app.importFiles([await picture()]); await count(2);
    const angle = async (v) => { await drag(KNOBS.angle, [v / 2, v]); await pause(60); };
    const whole = () => app.cfg().crop || app.cfg().rotation ? JSON.stringify([app.cfg().crop, app.cfg().rotation]) : null;
    const wrong = [];
    const visit = async (n) => { app.openPage('edit'); await app.shows(n); await app.openCrop(); await pause(60); };
    await visit(1);
    await angle(3); await visit(0); await visit(1);
    if (!app.cfg().crop) return 'nothing was cut off';
    await angle(0); if (whole()) wrong.push('another photo in between: ' + whole());
    await angle(27); app.openPage('edit'); await pause(60); await app.openCrop(); await angle(0);
    if (whole()) wrong.push('the page left: ' + whole());
    await angle(5); app.cropReset(); await pause(60); await undo(); await angle(0);
    if (whole()) wrong.push('a reset undone: ' + whole());
    // A crop made at that angle is what counts from then on.
    await angle(5); app.cropRatio('1:1'); await pause(60);
    const made = app.cfg().crop;
    await visit(0); await visit(1); await angle(0); await angle(5);
    if (JSON.stringify(app.cfg().crop) !== JSON.stringify(made)) wrong.push('a crop at 5 degrees changed');
    return wrong.join();
  });
  await check('four turns end where they began', async () => {
    await app.openCrop();
    app.cropRatio('4:3'); await drag(KNOBS.angle, [7.5]); await pause(60);
    const before = JSON.stringify(app.cfg());
    app.turnRight(); await pause(60);
    if (app.cfg().rotation !== 97.5) return 'one turn gives ' + app.cfg().rotation;
    for (let i = 0; i < 3; i++) { app.turnRight(); await pause(20); }
    return JSON.stringify(app.cfg()) === before ? null : 'something is left of them';
  });
  // cfg.crop from before 2.0, at an angle, must open as it is.
  await check('looking at an old crop changes nothing', async () => {
    Object.assign(app.cfg(), { crop: { x: 0.1, y: 0.2, w: 0.55, h: 0.6 }, rotation: 12.3 });
    app.set('padding', 80); await pause(60);
    const before = JSON.stringify(app.cfg());
    await app.openCrop(); await pause(60);
    const { off } = await app.cropAgainstExport();
    app.openPage('edit'); await pause(60);
    return JSON.stringify(app.cfg()) !== before ? 'it was written again' : off > 1 ? 'it is shown differently' : null;
  });
  await check('trying sizes of the sticker leaves every photo as it was', async () => {
    await app.importFiles([await jpeg('second', 300, 200)]); await count(2);
    app.openPage('stickers');
    await app.sticker(120, 60);
    await drag(KNOBS.sealSize, [0.2, 0.25]); await pause(400); await app.settled();
    const before = app.stickers().join(), all = JSON.stringify(app.everything());
    if (new Set(app.stickers()).size !== 1) return 'it is not the same everywhere';
    await app.tryValues();
    if (app.stickers().join() !== before) return 'the strip changed it';
    await app.takeValue(3); await pause(60); await app.settled();
    if (app.stripOpen() || app.cfg().customLogo.scale !== 0.6) return 'a value was not taken: ' + app.cfg().customLogo.scale;
    if (new Set(app.stickers()).size !== 1) return 'the value went only to one photo';
    await undo();
    return JSON.stringify(app.everything()) === all ? null : 'that was more than one step';
  });
  await check('moving the sticker is one step, on every photo', async () => {
    await app.importFiles([await jpeg('second', 300, 200)]); await count(2);
    app.openPage('stickers');
    await app.sticker(120, 60); await pause(60);
    const before = app.stickers().join(), from = app.cfg().customLogo;   // where the last one was
    app.dragSticker(-0.2, -0.1); await pause(60);
    const { cx, cy } = app.cfg().customLogo;
    if (Math.abs(cx - from.cx + 0.2) > 0.002 || Math.abs(cy - from.cy + 0.1) > 0.002) return `it went from ${from.cx}, ${from.cy} to ${cx}, ${cy}`;
    if (new Set(app.stickers()).size !== 1) return 'it is not the same everywhere';
    await undo();
    return app.stickers().join() === before ? null : 'one undo was not enough';
  });
  await check('a saved look puts its sticker on every photo, in one step', async () => {
    await app.importFiles([await jpeg('second', 300, 200)]); await count(2);
    app.openPage('stickers');
    await app.sticker(120, 60); await pause(60);
    app.saveLook('with a sticker'); await pause(60);
    await app.sticker(60, 60); await pause(60);
    const before = JSON.stringify(app.everything()), other = app.stickers()[0];
    app.savedLook(); await pause(60); await app.settled();
    app.deleteLook();
    if (new Set(app.stickers()).size !== 1 || app.stickers()[0] === other) return 'the photos have different ones';
    await undo();
    return JSON.stringify(app.everything()) === before ? null : 'one undo was not enough';
  });
  await check('undoing the import ends the cropping', async () => {
    await app.openCrop();
    app.travel('undo'); await pause(200); await app.settled();
    return app.photoCount() || !app.emptyShown() || app.pageOpen() === 'crop' ? 'the page is still there' : null;
  });
  // The button in a message takes back what the message is about, or is not there.
  const { seal, background, collage, partner, look, reset, clearSeal, clearBackground, clearPartner } = app.edits;
  for (const [what, setUp, run] of [
    ['applying a look', [], look], ['resetting a photo', [], reset], ['removing the seal', [seal], clearSeal],
    ['removing the background', [background], clearBackground], ['removing a collage photo', [collage, partner], clearPartner]
  ]) {
    await check(`the message after ${what} undoes just that`, async () => {
      app.set('padding', 90); await pause(20);
      for (const f of setUp) { await f(); await pause(250); }
      const before = JSON.stringify(app.everything());
      run(); await pause(60);
      if (JSON.stringify(app.everything()) === before) return 'changed nothing';
      if (!app.toast().undo) return 'has no undo button';
      app.pressToastUndo(); await pause(60); await app.settled();
      if (app.toast().undo) return 'still offers undo afterwards';
      return JSON.stringify(app.everything()) === before ? null : 'something else was undone';
    });
  }
  await check('the undo button goes away after another edit', async () => {
    app.set('padding', 90); await pause(20);   // or the look may be on already
    app.edits.look(); await pause(60);
    if (!app.toast().undo) return 'there was none';
    await drag(KNOBS.margin, [110, 120]); await pause(60);
    return app.toast().undo ? 'it would undo the other edit' : null;
  });
  await check('a message about nothing new offers no undo', async () => {
    app.edits.look(); await pause(60);
    app.edits.look(); await pause(60);
    return app.toast().undo ? 'it would undo an older edit' : null;
  });
  await check('messages end by themselves and in order', async () => {
    app.say('status.exported'); app.workOver();
    const done = app.toast().text;
    if (!app.toast().shown) return 'the end of some work closed a result';
    app.say('status.exporting', 'busy'); await pause(100);
    if (app.toast().text !== done) return 'quick work was announced';
    await pause(400);
    if (app.toast().text === done) return 'long work was not announced';
    app.workOver();
    if (app.toast().shown) return 'the busy message stayed';
    app.say('status.exported'); await pause(3200);
    return app.toast().shown ? 'the result stayed' : null;
  });
  await check('saving a look is no step and joins no other', async () => {
    app.saveLook('mine'); await pause(60);
    const wrong = await oneStep(() => drag(KNOBS.margin, [90, 120, 160]));
    if (wrong) return wrong;
    if (app.lookName() !== 'mine') return 'the undo took the saved name off';
    app.saveLook('mine'); await pause(60);   // something to redo, then saved again
    app.travel('redo'); await pause(60); await undo();
    if (app.lookName() !== 'mine') return 'going back and forth took the saved name off';
    app.deleteLook(); await pause(60);
    if (app.lookName()) return 'the deleted name is still there';
    await undo();
    return app.photoCount() ? 'saving or deleting made a step' : null;
  });
  await check('a photo that arrives after the roll was emptied is shown', async () => {
    app.importFiles([big]);
    app.remove(0);
    if (app.photoCount()) return 'the import was too quick to test this';
    await count(1);
    return app.shown() !== 0 ? 'nothing is selected' : app.emptyShown() ? 'the canvas is empty' : null;
  });
  await check('the info of a photo stays with it', async () => {
    app.readInfo((f) => f.name === 'slow.jpg' ? ['SLOW', 400] : f.name === 'bad.jpg' ? [new Error('broken'), 0] : ['QUICK', 0]);
    for (const name of ['slow', 'quick', 'bad']) { await app.importFiles([await jpeg(name, 300, 200)]); await pause(30); }
    await count(4);
    app.shows(1); await pause(50);
    if (app.infoShown()) return 'shows the info of another photo while reading';
    app.shows(2); await pause(600);
    if (app.infoShown() !== 'QUICK') return `shows ${app.infoShown()} for the quick one`;
    await app.shows(1);
    if (app.infoShown() !== 'SLOW') return `shows ${app.infoShown()} for the slow one`;
    await app.shows(3); await pause(60); await app.settled();
    return !app.infoShown() && !app.canvasBlank() ? null : 'a photo without readable info is not shown';
  });
  await check('a change of language reaches every text', async () => {
    app.language('zh-CN');
    app.edits.collage(); await pause(60);
    app.lastLook(); await pause(60);
    const chinese = app.builtTexts();
    app.language('en'); await pause(60);
    const left = app.builtTexts().match(/[\u4e00-\u9fff]+/g);
    return !/[\u4e00-\u9fff]/.test(chinese) ? 'there was no Chinese' : left && 'left: ' + left.join(' ');
  });
  await check('undoing an import leaves an empty canvas', async () => {
    app.remove(0);
    await app.importFiles([big]); await count(1);
    app.remove(0); await pause(60);
    app.travel('undo'); await pause(30); app.travel('undo');
    await pause(1500); await app.settled();
    return app.photoCount() ? 'photos are left' : !app.emptyShown() || !app.canvasBlank() ? 'the removed photo is still on the canvas' : null;
  });
  // Four photos, the shown one is the first.
  async function four() {
    await app.importFiles([await jpeg('b', 300, 200), await jpeg('c', 300, 200), await jpeg('d', 300, 200)]); await count(4);
    await app.shows(0); await pause(60);
  }
  const photos = () => app.everything().photos;
  const paddings = () => photos().map((p) => p.cfg.padding).join();
  const frames = () => photos().map((p) => p.cfg.frame).join();
  async function editOnItsOwn(n, padding) { await app.shows(n); app.set('padding', padding); await pause(60); }
  // The state before, whatever the gesture did to however many photos.
  async function wholeStep(gesture) {
    const before = JSON.stringify(app.everything());
    await gesture(); await pause(60);
    if (JSON.stringify(app.everything()) === before) return 'changed nothing';
    await undo();
    if (JSON.stringify(app.everything()) !== before) return 'one undo was not enough';
    app.travel('redo'); await pause(60); await app.settled();
    return null;
  }
  await check('removing three photos is one step', async () => {
    await four();
    await app.shows(2);
    for (const n of [0, 2, 3]) app.pressPhoto(n, { ctrlKey: true });
    app.moreMenu();
    const wrong = await wholeStep(() => app.menuPress('remove'));
    return wrong || (app.everything().roll.join() === 'b.jpg' && app.shown() === 0 && !app.pickedText() ? null : 'wrong ones are gone: ' + app.everything().roll);
  });
  await check('copying to a selection leaves the others alone', async () => {
    await four();
    await editOnItsOwn(3, 33); await editOnItsOwn(0, 90);
    app.pressPhoto(1, { ctrlKey: true }); app.pressPhoto(3, { ctrlKey: true });
    app.moreMenu();
    const wrong = await wholeStep(() => app.menuPress('look-selected'));
    const others = photos()[2].cfg.padding;
    if (wrong || paddings() !== [90, 90, others, 90].join() || others === 90) return wrong || paddings();
    app.type(FIELDS.make, 'Leica'); await pause(60);
    app.moreMenu(); app.menuPress('exif-selected'); await pause(60);
    const makes = photos().map((p) => p.cfg.exifOverride.make || '').join();
    return makes === 'Leica,Leica,,Leica' ? null : 'photo info: ' + makes;
  });
  await check('copying photo info takes nothing away from the others', async () => {
    await four();
    app.type(FIELDS.make, 'Leica'); app.type(FIELDS.model, 'M6'); await pause(20);
    await app.shows(1); await pause(20);
    if (app.canCopyInfo()) return 'an empty form can be copied';
    app.openMenu(1); if (app.menuCan('exif')) return 'the menu copies an empty form';
    app.closeMenu();
    app.type(FIELDS.model, 'M3');
    if (!app.canCopyInfo()) return 'the button does not notice the typing';
    app.openMenu(1); app.menuPress('exif'); await pause(60);
    const info = photos().map((p) => [p.cfg.exifOverride.make, p.cfg.exifOverride.model].join(' ')).join();
    return info === 'Leica M3, M3, M3, M3' ? null : info;
  });
  await check('the thumbnail menu says which photo it copies from', async () => {
    await four();
    app.openMenu(2); if (app.menuSource()) return 'twice for a photo on its own';
    app.closeMenu();
    app.pressPhoto(2, { ctrlKey: true }); await pause(20);   // shown: the first, selected: the third
    app.moreMenu();
    return app.menuSource().includes('small.jpg') ? null : 'it says "' + app.menuSource() + '"';
  });
  await check('the menu of a photo that is not shown acts on that photo', async () => {
    await four();
    await editOnItsOwn(2, 120); await app.shows(0);
    app.openMenu(2); app.menuPress('look'); await pause(60); await app.settled();
    if (paddings() !== '120,120,120,120') return 'copied: ' + paddings();
    if (app.controls().padding !== '120') return 'the panel shows the old margin of the shown photo';
    app.openMenu(2); app.menuPress('remove'); await pause(60);
    return app.everything().roll.join() === 'small.jpg,b.jpg,d.jpg' && app.shown() === 0 ? null : 'removed another one: ' + app.everything().roll;
  });
  await check('a menu elsewhere leaves the selection alone', async () => {
    await four();
    app.pressPhoto(1, { ctrlKey: true }); app.pressPhoto(2, { ctrlKey: true });
    app.openMenu(3); app.menuPress('remove'); await pause(60);
    if (app.picked() !== '1,2') return 'selected afterwards: ' + app.picked();
    app.openMenu(2); app.menuPress('remove'); await pause(60);
    return app.everything().roll.join() === 'small.jpg' && !app.pickedText() ? null : 'left: ' + app.everything().roll;
  });
  await check('a look goes to the whole roll, not to photos edited on their own', async () => {
    await four();
    await editOnItsOwn(1, 33); await app.shows(2); app.edits.reset(); await pause(60);
    await app.shows(0);
    const own = photos()[1];
    const wrong = await wholeStep(() => app.look(2));
    if (wrong) return wrong;
    if (frames() !== `torn,${own.cfg.frame},torn,torn` || photos()[1].cfg.padding !== 33) return frames();
    // Crop, rotation and photo info are no part of a look.
    await app.shows(2); app.set('rotation', 7); app.type(FIELDS.make, 'Leica'); await pause(60);
    app.look(3); await pause(60);
    if (!/3.* 1/.test(app.toast().text)) return 'said ' + app.toast().text;
    return photos().filter((p) => p.cfg.frame === 'film-35').length === 3 && photos()[2].cfg.rotation === 7 ? null : 'then: ' + frames();
  });
  await check('this photo only means it', async () => {
    await four();
    app.onlyThis(true);
    app.look(2); await pause(60);
    app.onlyThis(false);
    if (frames().split(',').filter((f) => f === 'torn').length !== 1) return frames();
    await app.shows(1); app.look(3); await pause(60);
    return frames() === 'torn,film-35,film-35,film-35' ? null : 'then: ' + frames();
  });
  await check('copying to all others skips the same photos, and offers them', async () => {
    await four();
    await editOnItsOwn(1, 33); await editOnItsOwn(0, 90);
    app.edits.lookToAll(); await pause(60);
    if (paddings() !== '90,33,90,90') return paddings();
    if (!app.toast().action || !app.toast().undo) return 'the message has no two buttons';
    const wrong = await wholeStep(() => app.pressToastAction());
    if (wrong || paddings() !== '90,90,90,90') return wrong || 'included: ' + paddings();
    await editOnItsOwn(1, 33); await app.shows(0);
    app.edits.lookToAll(); await pause(60);
    if (!app.toast().action) return 'no offer the second time';
    await drag(KNOBS.margin, [110, 120]); await pause(60);
    return app.toast().action ? 'the offer outlives another edit' : null;
  });
  const ratios = () => photos().map((p) => p.cfg.aspect).join();
  await check('the next photo after a reset has the remembered ratio', async () => {
    app.look(1); await pause(60);   // 3:4
    app.edits.reset(); await pause(60);
    await app.importFiles([await jpeg('b', 300, 200)]); await count(2);
    return ratios() === 'fit,fit' ? null : ratios();
  });
  await check('a new photo has the ratio of the look it is named after', async () => {
    await four();
    app.look(1); await pause(60);   // 3:4
    await app.shows(1); app.onlyThis(true); app.ratio('1:1'); await pause(20); app.look(2); app.onlyThis(false); await pause(60);
    const others = ratios().split(',');
    await app.shows(0);
    await app.importFiles([await jpeg('e', 300, 200)]); await count(5);
    return others[1] !== '3:4' && ratios().split(',')[4] === '3:4' ? null : ratios();
  });
  await check('a ratio is remembered, and undo takes that back', async () => {
    const kept = () => app.everything().ratio.join();
    app.ratio('1:1'); await pause(60);
    const seen = [kept()];
    await undo(); seen.push(kept());
    app.travel('redo'); await pause(60); seen.push(kept());
    app.look(1); await pause(60); seen.push(kept());   // 3:4
    app.edits.reset(); await pause(60);
    if (seen.join(' ') !== '1:1,1:1 fit,fit 1:1,1:1 1:1,1:1') return seen.join(' ');
    return app.cfg().aspect === '1:1' ? null : 'a reset gives ' + app.cfg().aspect;
  });
  await check('a new photo takes nothing that belongs to the shown one', async () => {
    app.set('padding', 90); app.edits.edge();   // a side set by hand
    await app.edits.crop(); await app.edits.turn(); await pause(60);
    const { crop, rotation, paddingTop } = app.cfg();
    if (!crop || !rotation || paddingTop === null) return 'nothing was set';
    await app.importFiles([await jpeg('b', 300, 200)]); await count(2);
    const b = photos()[1].cfg;
    if (b.crop || b.rotation || b.paddingTop !== null || b.padding !== 90) return JSON.stringify([b.crop, b.rotation, b.paddingTop, b.padding]);
    // It has not been edited, so it takes the look chosen for the other one.
    await app.shows(0); app.look(2); await pause(60);
    return frames() === 'torn,torn' ? null : 'it counts as edited: ' + frames();
  });
  await check('margins that came with a look stay with new photos', async () => {
    app.set('paddingTop', 120); await pause(20); app.saveLook('high'); await pause(20);
    const tops = () => photos().map((p) => p.cfg.paddingTop).join();
    app.edits.reset(); app.savedLook(); await pause(60);
    await app.importFiles([await jpeg('b', 300, 200)]); await count(2);
    const all = tops();
    app.edits.reset(); app.onlyThis(true); app.savedLook(); app.onlyThis(false); await pause(60);
    await drag('#padding-top', [30]); await pause(60);
    await app.importFiles([await jpeg('c', 300, 200)]); await count(3);
    const own = tops();
    await app.shows(1); app.savedLook(); await pause(60);
    app.deleteLook();
    return all === '120,120' && own === '120,30,' ? null : `${all} and ${own}`;
  });
  await check('margins of a look that were cleared do not come back with a new photo', async () => {
    app.set('paddingLeft', 200); app.set('paddingRight', 200); await pause(20); app.saveLook('wide'); await pause(20);
    app.edits.reset(); app.savedLook(); await pause(60);
    await drag(KNOBS.margin, [100, 90]); await pause(60);   // clears the four sides
    await app.importFiles([await jpeg('b', 300, 200)]); await count(2);
    const sides = photos().map((p) => [p.cfg.padding, p.cfg.paddingLeft, p.cfg.paddingRight].join()).join(' ');
    app.deleteLook();
    return sides === '90,, 90,,' ? null : sides;
  });
  await check('a new photo has the ratio chosen last, not that of the shown one', async () => {
    app.ratio('9:16'); await pause(20); await four();
    app.ratio('fit'); await pause(20); await app.shows(1); await pause(20);
    await app.importFiles([await jpeg('e', 300, 200)]); await count(5);
    return ratios() === 'fit,9:16,9:16,9:16,fit' ? null : ratios();
  });
  await check('a ratio for the whole roll changes nothing else, in one step', async () => {
    app.chooseFrame('instax'); await pause(20); await four();
    app.ratio('fit'); await pause(60);
    if (app.toast().action) return 'it is offered although all have it';
    await editOnItsOwn(1, 33); await app.shows(0);
    app.ratio('4:3'); await pause(60);
    if (ratios() !== '4:3,fit,fit,fit') return 'at first: ' + ratios();
    if (app.toast().text !== app.text('status.ratioOnlyHere') || app.toastAction() !== app.text('frame.ratioToAll', { n: 4 })) return `says ${app.toast().text}, ${app.toastAction()}`;
    app.ratio('fit'); await pause(60);
    if (app.toast().shown && app.toast().text === app.text('status.ratioOnlyHere')) return 'the message stays when all are the same again';
    app.ratio('4:3'); await pause(60);
    const rest = () => JSON.stringify(photos().map((p) => ({ ...p.cfg, aspect: 0 }))), before = rest();
    const wrong = await wholeStep(() => app.pressToastAction());
    if (wrong || ratios() !== '4:3,4:3,4:3,4:3' || rest() !== before) return wrong || 'then: ' + ratios();
    app.undoKey(); await pause(60);
    const named = app.text('status.undone', { what: app.text('history.steps.many', { what: app.text('history.steps.aspect'), n: 4 }) });
    if (app.toast().text !== named) return `undo says "${app.toast().text}"`;
    app.travel('redo'); await pause(60);
    app.look(2); await pause(60);
    return frames() === 'torn,instax,torn,torn' ? null : 'the next look goes to ' + frames();
  });
  await check('the message about a ratio for all undoes just that', async () => {
    await four();
    app.ratio('4:3'); await pause(60);
    app.pressToastAction(); await pause(60);
    if (app.toast().text !== app.text('status.ratioAll', { n: 4 }) || !app.toast().undo) return 'says ' + app.toast().text;
    app.pressToastUndo(); await pause(60); await app.settled();
    return ratios() === '4:3,fit,fit,fit' ? null : ratios();
  });
  await check('a deleted look comes back with its place and its photos', async () => {
    await four();
    for (const name of ['one', 'two', 'three']) { app.set('padding', 50 + name.length); await pause(20); app.saveLook(name); await pause(20); }
    app.savedLook(); await pause(60);
    const first = app.lookName(), before = JSON.stringify(app.everything()), kept = app.looksKept();
    app.deleteLook(); await pause(60);
    if (app.lookName() || app.looksKept() === kept) return 'it was not deleted';
    if (!app.toast().action) return 'there is no undo';
    app.pressToastAction(); await pause(60);
    if (app.looksKept() !== kept || app.lookName() !== first) return `back: ${app.looksKept()}, ${app.lookName()}`;
    return JSON.stringify(app.everything()) === before ? null : 'the photos are different';
  });
  await check('a file that is no photo leaves the collage alone', async () => {
    app.edits.collage(); await app.edits.partner(); await pause(250);
    const before = JSON.stringify(app.everything());
    await app.fillSlot(new File(['no photo'], 'broken.jpg', { type: 'image/jpeg' })); await pause(250);
    return JSON.stringify(app.everything()) === before && app.toast().text === app.text('status.collagePartnerFail', { msg: app.text('status.decodeBroken') }) ? null : 'said ' + app.toast().text;
  });
  await check('a photo that is there already is shown, and that is said', async () => {
    await app.importFiles([big]); await count(2);
    await app.importFiles([small]); await pause(200);
    return app.photoCount() === 2 && app.shown() === 0 && app.toast().text === app.text('status.alreadyThere') ? null : `shows ${app.shown()}, says ${app.toast().text}`;
  });
  await check('a photo that is still being read gets the sticker chosen meanwhile', async () => {
    app.importFiles([await jpeg('large', 7000, 5000)]);
    await app.sticker(120, 60);
    if (app.photoCount() !== 1) return 'the import was too quick to test this';
    app.edits.look();
    await count(2);
    return new Set(app.stickers()).size === 1 && new Set(photos().map((p) => p.cfg.frame)).size === 1 ? null : 'it has another one';
  });
  await check('the text of a sticker keeps its letters', async () => {
    const svg = await app.textSticker('印 é');
    return svg.includes('印 é') ? null : svg;
  });
  await check('the undo key after deleting a look brings it back', async () => {
    app.set('padding', 90); await pause(20);
    app.saveLook('kept'); await pause(20);
    const looks = app.looksKept();
    app.deleteLook(); await pause(60);
    app.undoKey(); await pause(60);
    if (app.looksKept() !== looks || app.cfg().padding !== 90) return `looks: ${app.looksKept()}, margin: ${app.cfg().padding}`;
    app.undoKey(); await pause(60);
    app.deleteLook();
    return app.cfg().padding === 90 ? 'the next one does nothing' : null;
  });
  await check('looks from before 2.0 say their frame and style in words', async () => {
    app.oldLooks({ a: { v: 1, frame: 'polaroid', template: 'gone' }, b: { v: 1, frame: 'frosted-dark', template: 'slate' } });
    const said = app.looksSay();
    app.oldLooks({});
    const want = [['instax', 'minimal-text'], ['frosted-noir', 'slate']].map(([f, t]) => `${app.text('frame.styles.' + f)} · ${app.text('caption.templates.' + t)}`);
    return said.join() !== want.join() ? said.join() : null;
  });
  await check('photos stay in place while a slider is held', async () => {
    await app.importFiles([big]); await count(2);
    const shown = app.shown();
    app.hold(KNOBS.margin); app.key('j'); const held = app.shown();
    app.release(KNOBS.margin); app.key('j'); await pause(60);
    return held !== shown ? 'the key changed the photo' : app.shown() === shown ? 'the key does nothing afterwards' : null;
  });
  await check('another photo ends the strip that is being made', async () => {
    await app.importFiles([await jpeg('other', 300, 200)]); await count(2);
    app.openPage('edit');
    await drag(KNOBS.margin, [90]); await pause(400); await app.settled();
    const trying = app.tryValues().catch(() => 'never');
    await app.shows(0);
    if (await Promise.race([trying, pause(1500)]) !== undefined || app.stripOpen()) return 'the strip of the other photo is shown';
    app.set('padding', 60); await pause(60); await app.settled();
    return app.cfg().padding === 60 && !app.canvasBlank() ? null : 'nothing is drawn any more';
  });
  await check('undo names the paper margin and a single photo', async () => {
    app.chooseFrame('halftone'); await pause(60);
    app.paperMargin(); await pause(60);
    app.undoKey(); await pause(60);
    const wrong = [];
    const said = (step) => { const want = app.text('status.undone', { what: app.text('history.steps.' + step) }); if (app.toast().text !== want) wrong.push(`"${app.toast().text}" instead of "${want}"`); };
    said('paperMargin');
    while (app.photoCount()) { app.undoKey(); await pause(60); }
    said('import');
    return wrong.join();
  });
  await check('a caption with nothing but a name is something to show', async () => {
    app.readInfo(() => ['', 0]);
    app.remove(0); await app.importFiles([await jpeg('bare', 300, 200)]); await count(1);
    app.openPage('caption'); app.chooseTemplate('minimal-text');
    const noted = async (wanted) => { for (let i = 0; i < 60 && !!app.styleNote() !== wanted; i++) await pause(50); return !!app.styleNote() === wanted; };
    if (!await noted(true)) return 'nothing to show, and nothing said';
    app.input(FIELDS.author, 'Li Wei');
    return await noted(false) ? null : app.styleNote();
  });
  await check('the caption height is there only where it does something', async () => {
    app.chooseFrame('gallery-white');
    const there = [];
    for (const ratio of ['9:16', 'fit']) {
      app.ratio(ratio);
      for (const side of ['bottom', 'photo', 'top', 'left', 'right']) { app.captionAt(side); await pause(20); if (app.captionHeightShown()) there.push(`${side} ${ratio}`); }
    }
    return there.join() === 'bottom 9:16,top 9:16' ? null : there.join();
  });
  await check('every value is a number on paper that follows the photo', async () => {
    const wrong = [];
    for (const frame of app.frames()) {
      app.chooseFrame(frame); await pause(20);
      const odd = Object.entries(app.controls()).filter(([, v]) => /NaN|undefined|Infinity/.test(v));
      if (odd.length) wrong.push(`${frame}: ${odd.join(' ')}`);
    }
    return wrong.join(' | ');
  });
  await check('the position says when the caption gets small or goes onto the photo', async () => {
    app.type(FIELDS.make, 'LEICA'); app.chooseFrame('gallery-white'); await pause(60); await app.settled();
    const said = [];
    for (const margin of [130, 90, 40]) { await drag('#padding-bottom', [margin]); await pause(200); await app.settled(); said.push(app.sideNote()); }
    if (said.join('|') !== ['', app.text('caption.tight'), app.text('caption.noRoom.bottom', { where: app.text('caption.where.photo') })].join('|')) return said.join('|');
    app.chooseFrame('instax'); app.chooseTemplate('slate'); await pause(20);
    if (app.styleNote() === app.text('caption.compat.narrow')) return 'the style is called too tall';
    app.ratio('9:16'); await pause(20);
    return app.styleNote() === app.text('caption.compat.narrow') ? null : 'with a fixed ratio it is not';
  });
  await check('a margin set by hand is told apart from that of all sides', async () => {
    app.chooseFrame('frosted-noir'); app.edits.resetOne(); await pause(20);
    if (app.marginValue() !== '70px') return 'at first: ' + app.marginValue();
    await drag('#padding-top', [40]);
    if (app.marginValue() !== app.text('frame.marginMixed')) return 'then: ' + app.marginValue();
    const wrong = await oneStep(() => app.edits.resetOne());
    if (wrong) return wrong;
    app.edits.resetOne(); await pause(20);
    return (app.marginValue() === '70px' && app.cfg().paddingTop === null ? null : 'pressing it gives ' + app.marginValue());
  });
  await check('the line under the margins says what they mean', async () => {
    app.type(FIELDS.make, 'LEICA'); app.chooseFrame('frosted-noir'); app.edits.resetOne(); await pause(20);
    const said = [app.marginNote()];
    const then = async (run) => { await run(); await pause(20); said.push(app.marginNote()); };
    await then(() => drag(KNOBS.margin, [40]));
    await then(() => app.captionAt('photo'));
    await then(() => app.captionAt('left'));
    await then(() => { app.toggleSides(); return drag('#padding-left', [30]); });
    await then(() => app.ratio('3:4'));
    await then(() => { app.chooseFrame('film-35'); return drag('#padding-top', [20]); });
    await then(() => app.ratio('fit'));
    const want = 'marginPull,marginCaption,marginPull,marginCaption,marginPull,marginAtLeast,marginTight,marginTight';
    return said.join() === want ? null : said.join();
  });
  await check('an unfinished collage is not exported without asking', async () => {
    const made = app.countExports();
    app.edits.collage(); await pause(60);
    app.exportOne(); await pause(60);
    if (made.length || !app.toast().action) return 'it was exported';
    if (!/2/.test(app.toast().text)) return 'said ' + app.toast().text;
    app.pressToastAction(); await pause(100);
    if (made.join() !== '1') return 'the answer does nothing';
    app.exportAll(); await pause(60);
    if (made.length !== 1 || !app.toast().action) return 'all were exported';
    await app.edits.partner(); await pause(250);
    app.exportOne(); await pause(100);
    return made.length === 2 ? null : 'asks although it is full';
  });
  await check('a collage stays with its photo when more are imported', async () => {
    app.edits.collage();
    await app.importFiles([await jpeg('more', 320, 200)]); await count(2);
    const kept = photos().map((p) => !!p.cfg.collage).join();
    while (app.photoCount()) app.remove(0);
    app.edits.collage();   // before there is a photo
    await app.importFiles([small, big]); await count(2);
    const waited = photos().map((p) => !!p.cfg.collage).join();
    return kept !== 'true,false' ? 'imported next to a collage: ' + kept : waited !== 'true,false' ? 'chosen before there was one: ' + waited : null;
  });
  await check('an upload replaces no other photo of the same name', async () => {
    const pic = (w) => jpeg('IMG_1', w, 200);
    const [a, b] = [await pic(300), await pic(700)];
    await app.openCloud([a]);
    await app.upload([b]); await app.upload([b]); await app.upload([a]);
    const names = app.cloudNames().sort().join();
    app.closeCloud();
    return names === 'IMG_1.jpg,IMG_1_2.jpg' ? null : names;
  });
  await check('a cloud gallery that is opened again is ready', async () => {
    const saved = app.saves();
    await app.openCloud([small], 1000);
    app.pickCloud(0); app.getOriginal(); await pause(400);
    app.closeCloud(); await pause(50);
    await app.openCloud([small], 1000);
    app.pickCloud(0);
    const ready = app.cloudCan();
    app.getOriginal(); await pause(750);   // the first one ends meanwhile
    const busy = app.cloudCan();
    await pause(600);
    app.closeCloud();
    return !ready.original || !ready.load ? 'its buttons are still off' : busy.original ? 'the first download switched them on during the second' : saved.length !== 2 ? 'saved ' + saved : null;
  });
  await check('an Aliyun address from before 2.0 is corrected', async () => {
    const address = app.oldCloudAddress('https://b.oss-oss-cn-hangzhou.aliyuncs.com/');
    return address === 'https://b.oss-cn-hangzhou.aliyuncs.com/' ? null : address;
  });
  await check('the thumbnail menu keeps its photo through an undo', async () => {
    await app.importFiles([await jpeg('other', 300, 200)]); await count(2);
    app.remove(0); await pause(60);
    app.openMenu(0);
    app.undoKey(); await count(2);   // a click would close the menu
    app.menuRemove(); await pause(60);
    return app.everything().roll.join() === 'small.jpg' ? null : 'another photo was removed';
  });
  return results;
}
