// The ONLY file that knows how the app is built: its globals, element ids and
// function names. When the app moves to ES modules, change this file alone.
// Runs in the browser; `win` is the window that holds the app.

export const SELECTORS = {
  importBtn: '#import-btn',
  lookBtn: '#look-btn',
  exportBtn: '#export-btn',   // opens the export page
  exportOne: '#export-one',
  exportAll: '#export-all',
  exportSelected: '#export-selected',
  tab: (name) => `#tab-${name}`,
  frameTile: (name) => `#frame-strip [data-val="${name}"]`,
  frames: '#frame-strip',
  template: (name) => `#template-strip [data-val="${name}"]`,
  lookTile: (n) => `#look-factory-grid > :nth-child(${n})`,
  undo: '[data-history="undo"]',
  ratio: (token) => `#aspect-seg [data-val="${token}"]`,
  crop: '#crop-btn',
  cropDone: '#crop-done',
  ratioChip: (ratio) => `#crop-chips [data-val="${ratio}"]`,
  modalClose: '#export-modal-close',
  shareGo: '#share-go',
  shareDownload: '#share-download',
  shareClose: '#share-close',
  toast: '#toast',
  toastUndo: '#toast .toast-undo',
  toastAction: '#toast .toast-action'
};

// Controls the suites use by hand, by meaning.
export const KNOBS = { margin: '#padding', blur: '#shadow-blur', angle: '#crop-angle', sealSize: '#seal-size' };
export const FIELDS = { make: '#exif-make', model: '#exif-model', lens: '#exif-lensModel', date: '#exif-dateTimeOriginal', author: '#exif-author', place: '#exif-gps' };

// Where things are, for the layout suite.
export const PLACES = {
  stage: '#canvas-pane', photo: '#preview-canvas', label: '#stage-label', topBar: '.topbar', roll: '.pane-rail', panel: '#panel', body: '#panel-body',
  tabs: '#panel-tabs', size: '#panel-size', looksSize: '#looks-size', looksHead: '#looks-title', close: '.panel-head:not([hidden]) .panel-close', foot: '.panel-foot button', actions: '.panel-actions button:not([hidden])',
  ratioRow: '#aspect-seg', ratio: '#ratio-custom', marginNote: '[data-knobs="margins"] .field-note', field: '.field-row', fieldReset: '.is-typed .field-reset', lit: '.is-lit',
  cropFrame: '#crop-frame', cropMain: '#crop-reset, #crop-done', cropChips: '#crop-chips', cropFields: '#crop-custom', cropWide: '#crop-w', cropHigh: '#crop-h', cropOk: '#crop-custom-ok', cropBack: '#crop-custom-back', cropBad: '#crop-bad', cropCustom: '#crop-chips [data-val=custom]', cropTurn: '#crop-right', cropEdges: '#crop-frame > :is([data-side=t], [data-side=b], [data-side=l], [data-side=r])', angleLabel: '#crop-angle-label', sliders: '#panel input[type=range]',
  strip: '#bench-strip-btn', before: '#bench-proof-btn', sealField: '#signature-drop', sealBox: '#seal-box', sealGrips: '#seal-box > :not([hidden])',
  sealGrip: { size: '#seal-box > :not([hidden], [data-grip=turn])', turn: '#seal-box > [data-grip=turn]' },
  sealMain: '#signature-drop, #signature-opacity, #signature-clear-btn', rollItem: (n) => `#thumb-rail [data-idx="${n}"]`, rollMore: '#rail-more', rollMenu: '#roll-menu', picked: '#rail-selected', onlyThis: '#look-only',
  menuItem: (action) => `#roll-menu [data-action="${action}"]`, layout: (name) => `#collage-layout [data-val="${name}"]`, slot: (n) => `#collage-slots > :nth-child(${n})`,
  menus: ['#more-menu', '#roll-menu'],
  cloud: '#cloud-dialog', cloudParts: '.cloud-head > *, #gallery-grid, .cloud-foot, .cloud-foot > *', cloudMain: '.cloud-tools button, .cloud-upload button, .cloud-foot button', cloudCell: (n) => `#gallery-grid > :nth-child(${n + 1})`,
  cloudOriginal: '#gallery-download-selected', cloudImport: '#gallery-load-selected',
  dialogs: ['#changelog-modal', '#share-modal', '#s3-modal']
};
// Controls that are not on the screen, on purpose.
export const HIDDEN = [
  '#frame-knobs [hidden] *',                       // of the frames not in use
  '#caption-overlay-lift', '#caption-overlay-lift-val',   // only with the caption on the photo
  '#caption-h', '#caption-h-val', '#crop-chips [data-val=frame]',   // only with a fixed ratio
  '#ratio-custom[hidden] *', '#crop-custom[hidden] *',   // only for a ratio of your own
  '.field-reset',                                  // only with a value of your own
  '#template-strip [data-val="passport"]',         // only on photos that have it from before 2.0
  '#custom-bg-clear-btn',                          // nothing to remove yet
  '#rail-selected[hidden]', '#export-selected[hidden]',   // only with photos selected
  '[data-with-sticker][hidden], [data-with-sticker][hidden] *'
];
// Not on every screen: only upright phones have two heights, and phones have
// no room for this button beside the photos. It is in the menu there.
export const NOT_EVERYWHERE = ['#panel-size', '#looks-size', '#rail-remove'];

// Used from Node to write and read test files.
export const VENDOR = { piexif: 'vendor/piexif.js', exifr: 'vendor/exifr.umd.js' };

const PRESETS_LS = 'phototools.presets';
const KEPT_LS = ['phototools.customLogo', 'phototools.customBg'];
const RATIO_LS = 'phototools.ratio';

export function adapt(win) {
  // Like a person at the controls, as far as the app can tell.
  // Indirect eval reaches the top-level const / let of the classic scripts.
  const app = (expr) => win.eval(expr);
  const $ = (sel) => win.document.querySelector(sel);
  const R = () => win.PhotoRender;
  let assets = null;
  const at = (sel) => { const e = $(sel); if (!e) throw new Error(`no ${sel}`); return e; };
  const fire = (e, Type, name) => e.dispatchEvent(new win[Type](name, { bubbles: true }));
  const press = (sel) => { const e = at(sel); fire(e, 'PointerEvent', 'pointerdown'); fire(e, 'PointerEvent', 'pointerup'); e.click(); };
  const set = (e, value) => { e.value = value; fire(e, 'Event', 'input'); };
  function captionOf(size, cfg, normExif) {
    const frame = R().FRAMES[cfg.frame], { layout } = R().buildLayout(size, cfg, { customScale: 0.5, normExif });
    return { frame, layout, svg: R().buildCaptionSvg(normExif, layout, { ...cfg, ...assets, textStyle: frame.textStyle }) };
  }
  // The box around what an SVG paints; null when that is nothing.
  async function inkOf(svg, W, H) {
    const img = new win.Image();
    img.src = win.URL.createObjectURL(new win.Blob([svg], { type: 'image/svg+xml' }));
    await img.decode();
    const g = new win.OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    win.URL.revokeObjectURL(img.src);
    const { data } = g.getImageData(0, 0, W, H);
    let [left, top, right, bottom] = [W, H, 0, 0];
    for (let i = 3; i < data.length; i += 4) if (data[i] > 24) {
      const x = (i >> 2) % W, y = Math.floor((i >> 2) / W);
      left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
    }
    return right ? { left, top, right, bottom } : null;
  }
  function drag(sel, values) {
    const e = at(sel);
    fire(e, 'PointerEvent', 'pointerdown');
    for (const v of values) set(e, v);
    fire(e, 'Event', 'change');
    fire(e, 'PointerEvent', 'pointerup');
  }
  function type(sel, text) {
    const e = at(sel);
    fire(e, 'FocusEvent', 'focusin');
    for (let n = 1; n <= text.length; n++) set(e, text.slice(0, n));
  }
  function pick(sel, files) {
    const dt = new win.DataTransfer();
    for (const f of files) dt.items.add(f);
    const e = at(sel);
    fire(e, 'PointerEvent', 'pointerdown'); fire(e, 'PointerEvent', 'pointerup');
    e.files = dt.files;
    fire(e, 'Event', 'change');
  }
  // As a mouse would, over the picture. By fractions of its size.
  function dragSticker(dx, dy) {
    const layer = at('#stage-seal'), photo = at('#preview-canvas').getBoundingClientRect();
    const go = (type, f) => layer.dispatchEvent(new win.PointerEvent(type, { bubbles: true, pointerId: 1,
      clientX: photo.x + photo.width * (0.5 + dx * f), clientY: photo.y + photo.height * (0.5 + dy * f) }));
    go('pointerdown', 0);
    for (const f of [0.3, 0.6, 1]) go('pointermove', f);
    go('pointerup', 1);
  }
  const file = (name, type, content) => new win.File([content], name, { type, lastModified: 1 });
  async function png() {
    const c = new win.OffscreenCanvas(60, 40);
    c.getContext('2d').fillRect(0, 0, 30, 40);
    return c.convertToBlob();
  }
  const pause = (ms) => new Promise((r) => win.setTimeout(r, ms));
  async function wait(done) { for (let n = 0; !done(); n++) { if (n > 200) throw new Error('waited too long'); await pause(20); } }

  const self = {
    // ── boot ──
    async ready() {
      await app('bundlePromise');
      assets = { logos: app('state.logos'), fontFaceCss: app('state.fontFaceCss') };
      return self;
    },

    // ── rendering ──
    normalizeExif: (raw) => R().normalizeExif(raw),
    renderPreview: (canvas, job, scale) => win.ClientRender.renderPreview(canvas, { ...job, ...assets, customScale: scale }),
    layout: async (file, cfg, normExif) => R().buildLayout(await win.createImageBitmap(file), cfg, { quality: 'standard', normExif }).layout,
    // The same for a photo of { width, height }. how: { customScale } or { quality, maxPixels }.
    layoutOf: (size, cfg, normExif, how) => R().buildLayout(size, cfg, { ...how, normExif }).layout,
    margins: (cfg, normExif) => R().margins(cfg, normExif),
    // By how much the text of the caption leaves the place it has in its margin
    // or the paper, in base px. Infinity when nothing is drawn.
    async captionOut(size, cfg, normExif) {
      const { frame, layout, svg } = captionOf(size, cfg, normExif);
      const { canvas: { W, H }, fgLeft, fgTop, fgW, fgH, scale } = layout, { placement } = layout.caption;
      if (placement !== (cfg.captionSide || 'bottom')) return `is at ${placement}`;
      const ink = await inkOf(svg, W, H);
      if (!ink) return Infinity;
      const [inner, outer] = (frame.fit?.band?.(placement, cfg) || [0, 0]).map((v) => v * scale);
      const room = { left: 0, top: 0, right: W, bottom: H, ...{
        top: { top: outer, bottom: fgTop - inner }, bottom: { top: fgTop + fgH + inner, bottom: H - outer },
        left: { left: outer, right: fgLeft - inner }, right: { left: fgLeft + fgW + inner, right: W - outer }
      }[placement] };
      return Math.max(0, room.left - ink.left, room.top - ink.top, ink.right - room.right, ink.bottom - room.bottom) / scale;
    },
    async badgeHeight(size, cfg, normExif, customScale) {
      const { layout } = R().buildLayout(size, cfg, { customScale, normExif }), { W, H } = layout.canvas;
      const ink = await inkOf(R().buildTopBadgeSvg(normExif, layout, { ...cfg, ...assets, textStyle: 'dark' }), W, H);
      return (ink.bottom - ink.top) / layout.scale;
    },
    // Of a caption at the bottom: the parts that are drawn into each other,
    // except for a value that is in its box, with some air.
    async captionOverlaps(size, cfg, normExif) {
      const { layout, svg } = captionOf(size, cfg, normExif), { W, H } = layout.canvas;
      const doc = new win.DOMParser().parseFromString(svg, 'image/svg+xml'), KINDS = 'text, rect, line, svg svg';
      const parts = [...doc.querySelectorAll(KINDS)].filter((el) => !el.parentElement.closest('svg svg, text, defs'));
      const inks = [];
      for (const [i, el] of parts.entries()) {
        const copy = doc.cloneNode(true);
        [...copy.querySelectorAll(KINDS)].filter((x) => !x.parentElement.closest('svg svg, text, defs')).forEach((x, k) => { if (k !== i) x.remove(); });
        inks.push({ name: el.textContent.trim() || el.localName, box: el.localName === 'rect', ...await inkOf(new win.XMLSerializer().serializeToString(copy), W, H) });
      }
      const within = (a, b) => b.box && a.left >= b.left + 3 && a.right <= b.right - 3 && a.top >= b.top && a.bottom <= b.bottom, out = [];
      inks.forEach((a, i) => inks.slice(i + 1).forEach((b) => {
        const by = Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        if (by > 0 && !within(a, b) && !within(b, a)) out.push(`${a.name} / ${b.name}`);
      }));
      return out;
    },
    renderFinal: (job) => win.ClientRender.renderFinal({ ...job, ...assets, format: job.cfg.format, quality: job.cfg.quality }),

    // ── batch export: resolves with the ZIP blob the app would download ──
    async exportBatch(jobs) {
      const proto = win.HTMLAnchorElement.prototype;
      const click = proto.click;
      let download = null;
      proto.click = function () { if (this.download) download = win.fetch(this.href).then((r) => r.blob()); else click.call(this); };
      try { await win.Exporter.exportBatch(jobs, assets); }
      finally { proto.click = click; $(SELECTORS.modalClose)?.click(); }
      if (!download) throw new Error('exportBatch did not download anything');
      return download;
    },

    // ── per-photo cfg and looks ──
    defaultCfg: () => app('defaultCfg()'),
    startCfg: () => app('startCfg(DEFAULT_FRAME)'),   // of the first photo
    lookKeys: () => [...app('LOOK_KEYS')],
    photoCount: () => app('state.files.length'),
    cfg: () => app('activeCfg()'),   // of the active photo, else what the next import gets
    setCfg(cfg) { app('state').files[app('state.activeIdx')].cfg = cfg; },
    renderActive(scale) {
      const f = app('state').files[app('state.activeIdx')];
      return self.renderPreview(win.document.createElement('canvas'),
        { file: f.file, cfg: app('snapshotCfgForRender')(f.cfg), normExif: app('buildCurrentExif()'), partnerFiles: [] }, scale);
    },
    async importFiles(files) { pick('#file-input', files); },
    applySaved(preset) {
      win.localStorage.setItem(PRESETS_LS, JSON.stringify({ compat: preset }));
      app('applyPresetByName')(app('loadPresets()').compat, { label: 'compat' });
    },
    async applyCode(code) {
      Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { readText: async () => '#p=' + code } });
      $('#look-paste-btn').click();
      await new Promise((r) => win.setTimeout(r, 0));
    },

    // ── undo: what the photos look like, and one way to make each kind of edit ──
    everything() {
      const s = app('state');
      const files = (list) => Array.from(list, (f) => f ? f.name : null);
      return JSON.parse(JSON.stringify({
        roll: files(s.files.map((f) => f.file)),
        photos: s.files.map((f) => ({ cfg: f.cfg, look: f.look || null, partners: files(f.partnerFiles) })),
        draft: s.files.length ? null : s.draftCfg,
        ratio: [s.ratio, self.keptRatio()],
        kept: KEPT_LS.map((k) => win.localStorage.getItem(k))
      }));
    },
    // What the panel shows on all its pages: values, readouts, chosen buttons.
    controls: () => Object.fromEntries([...win.document.querySelectorAll(
      ['input:not([type=file])', 'select', '[id$="-val"]', '[role=radiogroup] [data-val].active', '.field-row'].map((s) => '#panel ' + s)
    )].map((e, n) => [e.id || (e.closest('[id]').id + ' ' + (e.dataset.val || e.dataset.field || n)),
      e.matches('.field-row') ? [e.className, e.querySelector('.field-detected').textContent].join(' ') : e.type === 'checkbox' ? e.checked : e.value || e.placeholder || e.textContent.trim()])),
    shown: () => app('state.activeIdx'),
    travel: (direction) => press(`[data-history="${direction}"]`),
    canTravel: (direction) => !$(`[data-history="${direction}"]`).disabled,
    shows: (n) => app('selectFile')(n),
    edits: {
      frame: () => self.chooseFrame('torn'),
      template: () => press(SELECTORS.template('slate')),
      aspect: () => self.ratio('1:1'),
      margins: () => drag(KNOBS.margin, [90, 100, 110]),
      radius: () => drag('#radius', [20, 10, 0]),
      shadow: () => drag('#shadow-blur', [20, 60]),
      knob: () => drag('#torn-jitter', [8, 12]),
      field: () => press('.field-row input[type=checkbox]'),
      badge: () => press('#top-template-seg [data-val="wordmark"]'),
      resetOne: () => press(KNOBS.margin + '-val'),
      edge: () => drag('#padding-top', [40, 20]),
      resetGroup: () => press('[data-knobs="shadow"] .knob-reset'),
      exif: () => type(FIELDS.make, 'LEICA'),
      exifToAll: async () => { await self.shows(app('state').files.findIndex((f) => f.cfg.exifOverride.make)); press('#exif-to-others'); },
      look: () => press('#look-factory-grid > :nth-child(3)'),
      seal: () => pick('#signature-input', [file('seal.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" width="9" height="9"><path d="M0 0h9v9z"/></svg>')]),
      sealOpacity: () => drag('#signature-opacity', [0.8, 0.5]),
      background: async () => pick('#custom-bg-input', [file('bg.png', 'image/png', await png())]),
      collage: () => press('#collage-layout [data-val="h2"]'),
      partner: async () => pick('#collage-slots input[type=file]', [file('partner.png', 'image/png', await png())]),
      clearPartner: () => press('#collage-slots button'),
      crop: async () => { await self.openCrop(); press(SELECTORS.ratioChip('1:1')); press(SELECTORS.cropDone); },
      straighten: async () => { await self.openCrop(); drag(KNOBS.angle, [3, 7.5]); press(SELECTORS.cropDone); },
      turn: async () => { await self.openCrop(); press('#crop-left'); press(SELECTORS.cropDone); },
      lookToAll: () => press('#look-to-others'),
      removeOne: () => press('#rail-remove'),
      reset: () => press('#reset-photo-btn'),
      noFrame: () => self.chooseFrame('none'),
      side: () => drag('#padding-left', [90, 40]),
      ratio: () => type('#ratio-w', '2.35'),
      clearSeal: () => press('#signature-clear-btn'),
      clearBackground: () => press('#custom-bg-clear-btn'),
      captionSide: () => press('#caption-side [data-val="left"]'),
      gps: () => type(FIELDS.place, '39.9042, 116.4074'),
      sealAgain: () => self.edits.seal(),
      sealSize: () => drag(KNOBS.sealSize, [0.2, 0.33]),
      sealDrag: () => { self.openPage('stickers'); dragSticker(-0.2, -0.3); },
      add: async () => self.importFiles([file('late.png', 'image/png', await png())])
    },

    lastLook: () => press('#look-factory-grid > :last-child'),   // halftone

    // ── the Edit page ──
    chooseFrame: (name) => press(SELECTORS.frameTile(name)),
    frames: () => [...win.document.querySelectorAll(SELECTORS.frames + ' [data-val]')].map((b) => b.dataset.val),
    chosenFrame: () => $(SELECTORS.frames + ' .active').dataset.val,
    // Does the frame draw the photo itself in another way?
    changesPhoto: () => !!R().FRAMES[self.cfg().frame].fx,
    paperMargin: () => press('#paper-margin'),
    // The line under the margins: '' or the key of its text.
    marginNote() {
      const note = $(PLACES.marginNote), key = ['marginTight', 'marginAtLeast', 'marginCaption', 'marginPullTouch', 'marginPull'].find((k) => note.textContent.startsWith(win.I18N.t('frame.' + k).split('{')[0]));
      return note.hidden ? '' : key || note.textContent;
    },
    marginWarning: () => self.marginNote() === 'marginTight' ? $(PLACES.marginNote).textContent : '',
    marginValue: () => $(KNOBS.margin + '-val').textContent,
    toggleSides: () => press('#sides-together'),
    sidesTogether: () => $('#sides-together').getAttribute('aria-checked') === 'true',
    // Do the sliders of the four sides stand where the margins are? '' or what is wrong.
    marginsWrong() {
      const f = app('state').files[self.shown()], due = R().margins(self.cfg(), f.normalized ? app('buildCurrentExif()') : null);
      return Object.keys(due).filter((side) => Number($('#padding-' + side).value) !== due[side])
        .map((side) => `${side} ${$('#padding-' + side).value}, not ${due[side]}`).join();
    },
    marginEnd: (side) => Number($('#padding-' + side).max),
    ratio: (token) => press(SELECTORS.ratio(token)),
    // What the next visit starts with: 'fit' too when nothing was kept.
    keptRatio: () => win.localStorage.getItem(RATIO_LS) || 'fit',
    keepRatio: (text) => win.localStorage.setItem(RATIO_LS, text),
    ownRatio: () => self.ratio('custom'),
    ratioFields: () => [$('#ratio-custom').hidden, $('#ratio-w').value, $('#ratio-h').value, $('#ratio-bad').hidden].join(),

    // ── the Caption page ──
    captionAt: (side) => press(`#caption-side [data-val="${side}"]`),
    captionHeightShown: () => !$('#caption-h').parentElement.hidden,
    captionChosen: () => $('#caption-side .active').dataset.val,
    sideNote: () => { const note = $('#caption-side-note'); return note.hidden ? '' : note.textContent; },
    badgeNote: () => { const note = $('#top-template-note'); return note.hidden ? '' : note.textContent; },
    styleNote: () => { const note = $('#template-compat-hint'); return note.hidden ? '' : note.textContent; },
    // Which fields the caption shows, and the switches for them.
    fields: () => [...win.document.querySelectorAll('.field-row')].map((r) => r.querySelector('[type=checkbox]')).filter((b) => b.checked).map((b) => b.dataset.key),
    fieldName: (sel) => at(sel).closest(PLACES.field).querySelector('[type=checkbox]').dataset.key,
    toggleField: (sel) => at(sel).closest(PLACES.field).querySelector('[type=checkbox]').click(),
    canBeAbove: () => !$('#caption-side [data-val="top"]').disabled,
    badge: (name) => press(`#top-template-seg [data-val="${name}"]`),
    // Leaves the field, as a press elsewhere would.
    leave: (sel) => fire(at(sel), 'Event', 'change'),
    fieldState: (sel) => { const row = at(sel).closest(PLACES.field); return [at(sel).value, row.classList.contains('is-typed') && 'typed', row.classList.contains('is-wrong') && 'wrong'].filter(Boolean).join(' '); },
    fieldNote: (sel) => { const note = at(sel).closest(PLACES.field).querySelector('.field-detected'); return note.hidden ? '' : note.textContent; },
    resetField: (sel) => at(sel).closest(PLACES.field).querySelector('.field-reset').click(),
    templates: () => [...win.document.querySelectorAll('#template-strip [data-val]')].filter((b) => !b.hidden).map((b) => b.dataset.val),
    chooseTemplate: (name) => press(SELECTORS.template(name)),
    chosenTemplate: () => $('#template-strip .active').dataset.val,

    // ── the Stickers page ──
    async sticker(width, height) {
      pick('#signature-input', [file('seal.svg', 'image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="M0 0h${width}v${height}H0z"/></svg>`)]);
      await wait(() => self.cfg().customLogo && $('#signature-preview-img').naturalWidth === width);
    },
    // Everywhere it is kept: the photos, the draft, the browser.
    stickers: () => [...app('state').files.map((f) => f.cfg), app('state').draftCfg].map((c) => JSON.stringify(c.customLogo))
      .concat(win.localStorage.getItem(KEPT_LS[0])),
    dragSticker,
    // How far the drawn sticker is from the box around it, in CSS pixels.
    // What hangs over the edge of the paper is not drawn.
    async stickerOff() {
      const photo = $('#preview-canvas'), b = photo.getBoundingClientRect(), box = $('#seal-box').getBoundingClientRect(), info = app('buildCurrentExif()');
      const f = app('state').files[app('state.activeIdx')], cfg = app('snapshotCfgForRender')(f.cfg);
      const w = Math.round(b.width * 2), h = Math.round(b.height * 2);
      const draw = async (customLogo) => {
        const c = win.document.createElement('canvas');
        await self.renderPreview(c, { file: f.file, cfg: { ...cfg, customLogo }, normExif: info, partnerFiles: [] }, 1);
        const small = new win.OffscreenCanvas(w, h), g = small.getContext('2d');
        g.drawImage(c, 0, 0, w, h);
        return g.getImageData(0, 0, w, h).data;
      };
      const [without, drawn] = [await draw(null), await draw({ ...cfg.customLogo, opacity: 1, blend: 'normal' })];
      let [left, top, right, bottom] = [w, h, 0, 0];
      for (let i = 0; i < drawn.length; i += 4) {
        if (Math.abs(drawn[i] - without[i]) + Math.abs(drawn[i + 1] - without[i + 1]) + Math.abs(drawn[i + 2] - without[i + 2]) < 40) continue;
        const x = i / 4 % w, y = Math.floor(i / 4 / w);
        left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
      }
      return Math.max(Math.abs(b.x + left / 2 - Math.max(b.left, box.left)), Math.abs(b.x + right / 2 - Math.min(b.right, box.right)),
        Math.abs(b.y + top / 2 - Math.max(b.top, box.top)), Math.abs(b.y + bottom / 2 - Math.min(b.bottom, box.bottom)));
    },
    // Where the two lines cross that show the middle, or null when they are not both there.
    stickerLines() {
      const layer = $('.stage-seal'), b = layer.getBoundingClientRect(), [x, y] = ['::before', '::after'].map((part) => win.getComputedStyle(layer, part));
      return layer.classList.contains('is-mid-x') && layer.classList.contains('is-mid-y') ? { x: b.left + parseFloat(x.left) + 0.5, y: b.top + parseFloat(y.top) + 0.5 } : null;
    },
    async tryValues() { press(PLACES.strip); await wait(self.stripOpen); },
    // Is the caption on the picture that is on the screen now? Looked at right
    // after every frame, until the returned function is called, which says how
    // often it was missing.
    watchCaption() {
      let frames = 0, without = 0, on = true;
      const look = () => {
        if (!on) return;
        const { canvas, caption: { x, y, width, height } } = app('layoutShown'), c = $('#preview-canvas'), k = c.width / canvas.W;
        const { data } = c.getContext('2d').getImageData(x * k, y * k, width * k, height * k);
        let [low, high] = [255, 0];
        for (let i = 0; i < data.length; i += 4) { low = Math.min(low, data[i + 1]); high = Math.max(high, data[i + 1]); }
        frames++;
        if (high - low < 60) without++;
        next();
      };
      const next = () => win.requestAnimationFrame(() => setTimeout(look));
      next();
      return () => { on = false; return { frames, without }; };
    },
    // Every value that a slider is set to from now on.
    logValues(sel) { const log = []; at(sel).addEventListener('input', (e) => log.push(Number(e.target.value))); return log; },
    // How much the photo in each of the four strips differs from the photo with
    // the last value, there where the most room is around it: mean, 0 to 255.
    async stripOff() {
      const shown = $('#preview-canvas'), slider = $(KNOBS.margin);
      const f = app('state').files[self.shown()], cfg = { ...app('snapshotCfgForRender')(f.cfg), padding: Number(slider.max) };
      const c = win.document.createElement('canvas'), at = await self.renderPreview(c, { file: f.file, cfg, normExif: app('buildCurrentExif()'), partnerFiles: [] }, 0.25);
      const band = shown.width / 4;
      return [0, 1, 2, 3].map((n) => {
        // Not the lines between the strips and not the round corners.
        const left = Math.ceil(Math.max(n * band, at.fgLeft + 12)) + 3, right = Math.floor(Math.min((n + 1) * band, at.fgLeft + at.fgW - 12)) - 3;
        const [a, b] = [shown, c].map((e) => e.getContext('2d').getImageData(left, at.fgTop + 12, right - left, at.fgH - 24).data);
        return a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
      });
    },
    async takeValue(n) {
      const b = $('#preview-canvas').getBoundingClientRect(), at = { clientX: b.x + b.width * (n + 0.5) / 4, clientY: b.y + 50 };
      win.document.elementFromPoint(at.clientX, at.clientY).dispatchEvent(new win.MouseEvent('click', { bubbles: true, ...at }));
    },
    originalShown: () => 'held' in $('#canvas-pane').dataset,

    // ── pressing the picture ──
    // What is hit there on paper of this photo, shown 360 px wide, or `zoom`
    // times that. where(layout, px): the point in canvas px; px: how many of
    // them one on the screen is.
    partAt(values, where, { exif = { make: 'SONY', model: 'A7' }, zoom = 1, size = { width: 600, height: 400 } } = {}) {
      const cfg = { ...self.startCfg(), ...values }, layout = self.layoutOf(size, cfg, exif, { customScale: 0.5 });
      const box = { x: 50 - 90 * zoom, y: 60 - 20 * zoom, width: 360 * zoom }, k = box.width / layout.canvas.W, [x, y] = where(layout, 1 / k);
      const found = win.partAt(layout, box, cfg, box.x + x * k, box.y + y * k, { exif, stickerRatio: 1.5 });
      return found && found.part + (found.cell ?? '');
    },
    // Where a part of the picture is on the screen: its middle.
    partPoint(name) {
      const l = app('layoutShown'), b = $('#preview-canvas').getBoundingClientRect(), k = b.width / l.canvas.W, { caption: c, fgLeft: x, fgTop: y, fgW: w, fgH: h } = l;
      const seal = self.cfg().customLogo && R().customLogoRect(l, self.cfg().customLogo, 1.5);
      const r = {
        sticker: seal, photo: { x, y, w, h }, paper: { x: 0, y, w: x, h }, badge: { x, y: 0, w, h: y },
        caption: c.placement === 'bottom' ? { x: c.x, y: y + h, w: c.width, h: l.canvas.H - y - h } : { x: c.x, y: c.y, w: c.width, h: c.height }
      }[name] || R().collageCellRects(self.cfg().collage, l)[Number(name.slice(4))];
      return { x: b.x + (r.x + r.w / 2) * k, y: b.y + (r.y + r.h / 2) * k };
    },
    // The first control that a press on it leads to.
    partControl: (name) => ({ sticker: '#signature-drop', caption: '#template-strip > :first-child', badge: '#top-template-seg > :first-child', cell0: '#collage-layout > :first-child' })[name]
      || PLACES.slot(name.slice(4)),
    // The title that is amber for a moment, or ''.
    litTitle: () => [...win.document.querySelectorAll(PLACES.lit)].filter((e) => e.offsetParent).map((e) => e.textContent).join(),
    pointsAtPart: () => $('#canvas-pane').matches('.on-part'),
    newestStep: () => app('HISTORY').top(),

    // ── pulling the margins ──
    // The bars that can be pulled: the area of each on the screen, the middle
    // of what is seen of it (x, y), and whether it is seen.
    bars: () => [...win.document.querySelectorAll('#stage-margins > *')].filter((e) => e.offsetWidth).map((e) => {
      const { left, top, right, bottom } = e.getBoundingClientRect(), bar = win.getComputedStyle(e, '::before');
      return { side: e.dataset.side, left, top, right, bottom, seen: bar.opacity > 0.5, amber: bar.backgroundColor !== 'rgb(255, 255, 255)',
        x: left + parseFloat(bar.left) + parseFloat(bar.width) / 2, y: top + parseFloat(bar.top) + parseFloat(bar.height) / 2 };
    }),
    barsShown: () => self.bars().filter((b) => b.seen).map((b) => b.side).join(''),
    barAt: (x, y) => win.document.elementFromPoint(x, y)?.closest('#stage-margins > *')?.dataset.side || '',
    // Of the photo on the picture that is shown: the place of its edges.
    photoEdges() {
      const l = app('layoutShown'), b = $('#preview-canvas').getBoundingClientRect(), k = b.width / l.canvas.W;
      return { l: b.x + l.fgLeft * k, r: b.x + (l.fgLeft + l.fgW) * k, t: b.y + l.fgTop * k, b: b.y + (l.fgTop + l.fgH) * k };
    },
    stageLabel: () => $(PLACES.label).matches('.is-on') ? $(PLACES.label).innerText.replace(/\s+/g, ' ').trim() : '',
    sideRow: (side) => `#padding-${side}`,
    sideValue: (side) => $(`#padding-${side}-val`).textContent,
    marginRange: (key) => app('marginRange')(key),
    zoomedIn: () => app('__isZoomed()'),

    // A sticker with text in it, as a drawing program saves it.
    async textSticker(text) {
      const before = self.cfg().customLogo?.data;
      pick('#signature-input', [file('text.svg', 'image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><text y="20">${text}</text></svg>`)]);
      await wait(() => self.cfg().customLogo?.data !== before);
      return win.fetch(self.cfg().customLogo.data).then((r) => r.text());
    },

    // ── the crop page ──
    cropReady: () => self.pageOpen() === 'crop' && $('#stage-crop').matches('.is-ready'),
    async openCrop() { press(SELECTORS.crop); await wait(self.cropReady); },
    cropRatio: (ratio) => press(SELECTORS.ratioChip(ratio)),
    cropRatioChosen: () => $('#crop-chips .active').dataset.val,
    canCropAsFrame: () => !$(SELECTORS.ratioChip('frame')).hidden,
    turnRight: () => press('#crop-right'),
    cropReset: () => press('#crop-reset'),
    // How much the inside of the crop frame differs from the photo as it is
    // exported without a frame: mean of all values, 0 to 255. And its size.
    async cropAgainstExport() {
      const f = app('state').files[app('state.activeIdx')];
      const cfg = { ...app('snapshotCfgForRender')(f.cfg), frame: 'frosted-noir', frameless: true, customLogo: null, format: 'jpeg', quality: 'standard' };
      const out = await win.createImageBitmap(await self.renderFinal({ file: f.file, cfg, normExif: self.normalizeExif({}), partnerFiles: [] }));
      const data = (draw) => {
        const c = new win.OffscreenCanvas(200, 200), g = c.getContext('2d');
        draw(g);
        return g.getImageData(0, 0, 200, 200).data;
      };
      const frame = $('#crop-frame'), photo = $('#crop-photo');
      const shown = data((g) => {
        g.scale(200 / frame.offsetWidth, 200 / frame.offsetHeight);
        g.translate(-parseFloat(frame.style.left), -parseFloat(frame.style.top));
        const m = new win.DOMMatrix(win.getComputedStyle(photo).transform);
        g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
        g.drawImage(photo, 0, 0);
      });
      const made = data((g) => g.drawImage(out, 0, 0, 200, 200));
      return { off: made.reduce((sum, v, i) => sum + Math.abs(v - shown[i]), 0) / made.length, width: out.width, height: out.height };
    },

    // Runs something while the next picture is being drawn.
    duringRender(run) {
      const { renderPreview } = win.ClientRender;
      win.ClientRender.renderPreview = (...args) => {
        win.ClientRender.renderPreview = renderPreview;
        const drawing = renderPreview(...args);
        run();
        return drawing;
      };
    },
    // One entry per picture drawn from now on: [is it a tile, start, end].
    logRenders() {
      const { renderPreview } = win.ClientRender, log = [];
      win.ClientRender.renderPreview = async (canvas, args) => {
        const entry = [!!args.transient, win.performance.now(), Infinity];
        log.push(entry);
        try { return await renderPreview(canvas, args); } finally { entry[2] = win.performance.now(); }
      };
      return log;
    },

    // The ratio of every picture on the stage from now on, tiles left out.
    logPapers() {
      const { renderPreview } = win.ClientRender, papers = [];
      win.ClientRender.renderPreview = async (canvas, args) => {
        const layout = await renderPreview(canvas, args);
        if (canvas === app('backCanvas')) papers.push(+(layout.canvas.W / layout.canvas.H).toFixed(2));
        return layout;
      };
      return papers;
    },

    // Single gestures that were once recorded wrongly.
    type,
    hold: (sel) => fire(at(sel), 'PointerEvent', 'pointerdown'),
    release: (sel) => fire(at(sel), 'PointerEvent', 'pointerup'),
    // Quicker than the app can draw a picture in between.
    doubleClick(sel) { press(sel); press(sel); fire(at(sel), 'MouseEvent', 'dblclick'); },
    focus: (sel) => fire(at(sel), 'FocusEvent', 'focusin'),
    input: (sel, value) => set(at(sel), value),
    set: (key, value) => self.setAll({ [key]: value }),
    setAll(values) { Object.assign(self.cfg(), values); app('requestRender()'); },
    lookName: () => app('activeLook()')?.label || null,
    saveLook(name) { win.prompt = () => name; press('#look-save-btn'); },
    savedLook: () => press('#look-user-list .look-user-row-use'),   // the first
    deleteLook: () => press('#look-user-list .look-user-row-action.is-danger'),
    remove: (...ns) => app('removeFiles')(ns.map((n) => app('state').files[n])),
    // ── several photos ──
    pressPhoto: (n, keys = {}) => $(PLACES.rollItem(n)).dispatchEvent(new win.MouseEvent('click', { bubbles: true, ...keys })),
    picked: () => [...win.document.querySelectorAll('#thumb-rail [aria-selected=true]')].map((e) => Number(e.dataset.idx)).join(),
    pickedText: () => { const b = $(PLACES.picked); return b.hidden ? '' : b.innerText.trim(); },
    exportOption: (value) => press(`#page-export [data-val="${value}"]`),
    menuText: () => $('#roll-menu').innerText,
    menuPress: (action) => { const b = $(`#roll-menu [data-action="${action}"]`); if (b.hidden || b.disabled) throw new Error(`no ${action} in the menu`); b.click(); },
    menuCan: (action) => { const b = $(PLACES.menuItem(action)); return !b.hidden && !b.disabled; },
    // The line that says which photo "this" is.
    menuSource: () => { const line = $('#roll-menu-source'); return line.hidden ? '' : line.textContent; },
    canCopyInfo: () => !$('#exif-to-others').disabled,
    moreMenu: () => press(PLACES.rollMore),
    onlyThis: (on) => { const box = $(PLACES.onlyThis); if (box.checked !== on) box.click(); },
    look: (n) => press(SELECTORS.lookTile(n)),
    beginStep: () => app('HISTORY').begin(),
    toast: () => ({ shown: !$(SELECTORS.toast).hidden, undo: !$(SELECTORS.toastUndo).hidden, action: !$(SELECTORS.toastAction).hidden, text: $(SELECTORS.toast).querySelector('.toast-text').textContent }),
    pressToastUndo: () => press(SELECTORS.toastUndo),
    toastAction: () => $(SELECTORS.toastAction).textContent,
    pressToastAction: () => press(SELECTORS.toastAction),
    async fillSlot(f, n = 0) { pick(`${PLACES.slot(n + 1)} input`, [f]); await pause(200); },
    // The link that the share button copies.
    async shareLink() {
      let link = '';
      Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { link = text; } } });
      press('#look-share-btn');
      await wait(() => link);
      return link;
    },
    looksKept: () => Object.keys(app('loadPresets()')).join(),
    // Saves these looks without the app, as an older version left them.
    oldLooks(looks) { win.localStorage.setItem(PRESETS_LS, JSON.stringify(looks)); app('renderLookUserList()'); },
    looksSay: () => [...win.document.querySelectorAll('.look-user-row-meta')].map((e) => e.textContent),
    say: (key, mode) => app('setStatus')(key, mode),
    text: (key, vars) => win.I18N.t(key, vars),
    workOver: () => app('TOAST').settle(),
    openMenu(n) { $(`#thumb-rail [data-idx="${n}"]`).dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 })); },
    menuShown: () => !$('#roll-menu').hidden,
    key: (key, more = {}) => win.document.body.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })),
    undoKey: () => self.key('z', { ctrlKey: true }),
    menuRemove: () => $('#roll-menu [data-action=remove]').click(),
    emptyShown: () => !$('#empty').hidden,
    canvasBlank() { const c = $('#preview-canvas'); return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean); },

    // ── photo info, as read from the files ──
    // make: File => [the brand to find in it, after how many ms], or an error
    readInfo(make) {
      win.ExifIO.parseExif = async (f) => {
        const [brand, ms] = make(f);
        await pause(ms);
        if (brand instanceof Error) throw brand;
        return { normalized: self.normalizeExif({ Make: brand }), slim: {} };
      };
    },
    infoShown: () => { const text = $(FIELDS.make).placeholder; return text === win.I18N.t('exif.notFound') ? '' : text; },
    // Texts that are put together while the app runs.
    builtTexts: () => ['#look-btn', '#collage-slots', SELECTORS.toast].map((sel) => $(sel).innerText).join(' '),

    // ── the cloud gallery, with a store that has these files in it ──
    // slow: how long it takes to get an original
    async openCloud(files = [], slow = 0) {
      const store = new Map(files.flatMap((f) => [[f.name, f], [`_thumbs/${f.name}.jpg`, f]]));
      Object.assign(win.CloudS3, {
        ensureLoaded: async () => {}, buildClient: () => ({}),
        listObjects: async () => [...store].map(([key, f]) => ({ key, size: f.size })),
        getObject: async (client, endpoint, key) => { if (!key.startsWith('_thumbs/')) await pause(slow); return { blob: store.get(key), contentType: 'image/jpeg' }; },
        putObject: async (client, endpoint, key, blob) => { store.set(key, blob); }
      });
      win.localStorage.setItem('phototools.s3Config', JSON.stringify({ v: 1, provider: 'aws', endpoint: 'https://example.invalid', region: 'r', bucket: 'b', prefix: '', accessKeyId: 'k', secretAccessKey: 's' }));
      press('#s3-trigger');
      await wait(() => win.document.querySelectorAll('#gallery-grid img[src]').length === files.length);
    },
    cloudOpen: () => $('#cloud-dialog').open,
    async upload(files) {
      pick('#gallery-local-input', files);
      await wait(() => self.progress().closable);
      press(SELECTORS.modalClose);
      await pause(100);
    },
    pickCloud: (n) => $(PLACES.cloudCell(n)).click(),
    getOriginal: () => press(PLACES.cloudOriginal),
    oldCloudAddress: (endpoint) => win.CloudS3.normalizeConfig({ provider: 'aliyun', endpoint }).endpoint,
    closeCloud: () => press('#cloud-dialog form button'),
    cloudCan: () => ({ original: !$(PLACES.cloudOriginal).disabled, load: !$(PLACES.cloudImport).disabled }),
    cloudNames: () => [...win.document.querySelectorAll('.gallery-cell-name')].map((e) => e.textContent),
    // What the page saves instead of putting it on the disk.
    saves() { const saved = []; win.Exporter.downloadBlob = (blob, name) => saved.push(`${name} ${blob.size}`); return saved; },

    // ── UI state for the end-to-end run ──
    language: (locale) => win.I18N.setLocale(locale),
    openPage: (name) => app('panel').show(name),
    pageOpen: () => app('panel').page(),
    // `high` is true where the panel has only one height.
    panelState: () => ({ page: self.pageOpen(), high: win.document.body.dataset.panel === 'high' || !$('#panel-size').offsetWidth }),
    openMenuAt: (sel) => app('panel').openMenu($(sel), $('#rail-more')),
    closeMenu: () => app('panel').closeMenu(),
    stripOpen: () => 'benchStrip' in win.document.body.dataset,
    panelHeight: (height) => app('panel').setHeight(height),
    typing: (...space) => app('panel').typing(...space),
    // Rows dimmed and the value shown on the photo, as during a drag.
    inHand: () => app('stage.busy || benchDrag.live'),
    dimmed: () => 'benchLive' in win.document.body.dataset,
    // A photo is not drawn before its info was read.
    busy: () => app('state.rendering || state.pendingRender || !!renderRAF || !!state.files[state.activeIdx] && !state.files[state.activeIdx].normalized'),
    async settled() { while (self.busy()) await pause(5); },
    painted: () => !self.busy() && $('#preview-canvas').width > 300 && $('#empty').hidden,
    showDialog: (on) => $('#changelog-modal')[on ? 'showModal' : 'close'](),
    shareSheetOpen: () => $('#share-modal').open,
    // Runs a step of the progress dialog.
    progress(step, ...args) {
      if (step) win.ProgressModal[step](...args);
      return { open: $('#export-modal').open, closable: !!$(SELECTORS.modalClose).offsetWidth };
    },
    // Counts the exports instead of making them.
    countExports() {
      const made = [];
      win.Exporter.exportSingle = async () => { made.push(1); return { errors: [], sheet: false }; };
      win.Exporter.exportBatch = async (jobs) => { made.push(jobs.length); return { errors: [], sheet: false }; };
      return made;
    },
    exportAll: () => press(SELECTORS.exportAll),
    exportOne: () => press(SELECTORS.exportOne),
    // Does the app say that the exported files hold the location?
    saysLocation: () => [...win.document.querySelectorAll('#export-location, #share-location')].some((e) => e.offsetWidth) || self.toast().shown && self.toast().text === win.I18N.t('status.exportedLocation'),
    exportBusy: () => [SELECTORS.exportOne, SELECTORS.exportAll, SELECTORS.exportSelected].some((sel) => $(sel).disabled)
  };
  return self;
}
