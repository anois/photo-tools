// The ONLY file that knows how the app is built: its globals, element ids and
// function names. When the app moves to ES modules, change this file alone.
// Runs in the browser; `win` is the window that holds the app.

export const SELECTORS = {
  importBtn: '#import-btn',
  exportBtn: '#export-btn',
  batchBtn: '#batch-btn',
  frameChip: '.lookchip[data-picker="frame"]',
  frameTile: (name) => `.frame-tile[data-val="${name}"]`,
  modalClose: '#export-modal-close',
  shareGo: '#share-go',
  shareDownload: '#share-download',
  shareClose: '#share-close'
};

// Used from Node to write and read test files.
export const VENDOR = { piexif: 'vendor/piexif.js', exifr: 'vendor/exifr.umd.js' };

const PRESETS_LS = 'phototools.presets';

export function adapt(win) {
  // Indirect eval reaches the top-level const / let of the classic scripts.
  const app = (expr) => win.eval(expr);
  const $ = (sel) => win.document.querySelector(sel);
  const R = () => win.PhotoRender;
  let assets = null;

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
    lookKeys: () => [...app('LOOK_KEYS')],
    photoCount: () => app('state.files.length'),
    cfg: () => app('activeCfg()'),   // of the active photo, else what the next import gets
    setCfg(cfg) { app('state').files[app('state.activeIdx')].cfg = cfg; },
    renderActive(scale) {
      const f = app('state').files[app('state.activeIdx')];
      return self.renderPreview(win.document.createElement('canvas'),
        { file: f.file, cfg: app('snapshotCfgForRender')(f.cfg), normExif: app('buildCurrentExif()'), partnerFiles: [] }, scale);
    },
    async importFiles(files) {
      const dt = new win.DataTransfer();
      for (const f of files) dt.items.add(f);
      const input = $('#file-input');
      input.files = dt.files;
      input.dispatchEvent(new win.Event('change'));
    },
    applySaved(preset) {
      win.localStorage.setItem(PRESETS_LS, JSON.stringify({ compat: preset }));
      app('applyPresetByName')(app('loadPresets()').compat, 'compat');
    },
    async applyCode(code) {
      Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { readText: async () => '#p=' + code } });
      $('#look-paste-btn').click();
      await new Promise((r) => win.setTimeout(r, 0));
    },

    // ── UI state for the end-to-end run ──
    async settled() { while (app('state.rendering || state.pendingRender || renderRAF')) await new Promise((r) => win.setTimeout(r, 5)); },
    painted: () => app('!state.rendering && !state.pendingRender && !renderRAF') && $('#preview-canvas').width > 300 && $('#empty').hidden,
    shareSheetOpen: () => $('#share-modal').open,
    exportBusy: () => $(SELECTORS.exportBtn).disabled || $(SELECTORS.batchBtn).disabled,
    setExif(field, value) {
      const el = $('#exif-' + field);
      el.value = value;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
    }
  };
  return self;
}
