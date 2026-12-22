/* photo-tools — single + batch export orchestration (frontend-only).
 *
 * Single export runs on the main thread (one render, user is waiting).
 * Batch export uses a worker pool so the UI stays interactive while N photos
 * are rendered + EXIF-reattached in parallel. Results stream back; main
 * thread packs the ZIP and triggers download.
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const CR = window.ClientRender;
  const ExifIO = window.ExifIO;
  // Resolve lazily — script ordering is index.html → exporter.js → progressModal.js,
  // and capturing at IIFE time would freeze undefined.
  const PM = () => window.ProgressModal;
  const POOL_SIZE = Math.max(2, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));

  function triggerDownload(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function outName(file, format) {
    const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
    const ext = format === 'png' ? 'png' : 'jpg';
    return `${base}_framed.${ext}`;
  }

  // Photos from different folders, or IMG_1.HEIC next to IMG_1.JPG, map to the
  // same output name; without a suffix the later one replaces the earlier in
  // the ZIP. Case-insensitive, like the disks it gets unpacked onto.
  function uniqueName(name, taken) {
    const dot = name.lastIndexOf('.');
    let out = name;
    for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${name.slice(0, dot)}_${n}${name.slice(dot)}`;
    taken.add(out.toLowerCase());
    return out;
  }

  // Pull a numeric { lat, lng } from cfg.exif when both fields are populated;
  // null otherwise. Forwarded to reattachExif so user-provided GPS lands in
  // the output JPEG's GPS IFD even when the source had no EXIF at all.
  function readGpsOverride(cfg) {
    const ovr = cfg && cfg.exif;
    if (!ovr) return null;
    if (ovr.latitude == null || ovr.longitude == null) return null;
    const lat = Number(ovr.latitude);
    const lng = Number(ovr.longitude);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return { lat, lng };
  }

  const toFile = (blob, name) => new File([blob], name, { type: blob.type });

  // Single-photo export, main thread (renderFinal already uses GPU canvas).
  // Both exports resolve to { errors, sheet }: `sheet` means the photos are
  // waiting in the phone share sheet instead of having been downloaded.
  // entry.hasLocation: the file will say where it was taken. stripLocation:
  // offered by the sheet in that case, exports again without it.
  async function exportSingle(entry, cfg, assets, stripLocation) {
    const out = await renderOnMainThread({ ...entry, cfg }, assets);
    const file = toFile(out, outName(entry.file, cfg.format));
    const sheet = window.ShareSheet.available([file]);
    if (sheet) window.ShareSheet.open([file], { hasLocation: entry.hasLocation, stripLocation, download: () => triggerDownload(file, file.name) });
    else triggerDownload(file, file.name);
    return { errors: [], sheet };
  }

  // ─── Worker pool ──────────────────────────────────────────────────────
  // One pool per app session, kept warm so subsequent batches reuse the
  // initialized workers (logos+fonts already loaded).
  let pool = null;

  // SVG → ImageBitmap for the workers, which can't decode SVG themselves.
  // { svg, w, h } is a full-canvas caption / badge; { seal, layout } is an
  // SVG seal, rasterized at the size it will be drawn so it stays sharp.
  async function rasterizeSvg(req) {
    const url = req.seal
      ? req.seal.data
      : URL.createObjectURL(new Blob([req.svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('SVG could not be decoded'));
        i.src = url;
      });
      const size = req.seal
        ? R.customLogoRect(req.layout, req.seal, img.naturalWidth / img.naturalHeight)
        : { w: req.w, h: req.h };
      const canvas = new OffscreenCanvas(size.w, size.h);
      canvas.getContext('2d').drawImage(img, 0, 0, size.w, size.h);
      return canvas.transferToImageBitmap();
    } finally {
      if (!req.seal) URL.revokeObjectURL(url);
    }
  }

  // An older service worker answers from its own cache, so without a version in
  // the URL a new page could get an old worker, one that ignores newer options
  // such as leaving out the location. Same string in service-worker.js; bump
  // both when worker.js changes.
  const WORKER_URL = 'worker.js?v=1.17.0';

  function makePool(assets) {
    const workers = [];
    try {
      for (let i = 0; i < POOL_SIZE; i++) {
        workers.push({ worker: new Worker(WORKER_URL), job: null, ready: false, dead: false });
      }
    } catch {
      for (const w of workers) w.worker.terminate();
      return null;
    }
    let nextId = 1;

    // One request at a time per worker: { id, resolve, reject }.
    function send(w, msg) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        w.job = { id, resolve, reject };
        w.worker.postMessage({ ...msg, id });
      });
    }
    function settle(w, method, value) {
      const job = w.job;
      w.job = null;
      if (job) job[method](value);
    }

    for (const w of workers) {
      w.worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'raster') {
          rasterizeSvg(m).then(
            (bitmap) => w.worker.postMessage({ type: 'rastered', rid: m.rid, bitmap }, [bitmap]),
            (err) => w.worker.postMessage({ type: 'rastered', rid: m.rid, error: err.message })
          );
          return;
        }
        if (!w.job || w.job.id !== m.id) return;
        if (m.type === 'ready' || m.ok) settle(w, 'resolve', m.blob);
        else settle(w, 'reject', new Error(m.error));
      };
      // A crashed worker never answers again: fail its job so the caller can
      // retry elsewhere, and rebuild the pool for the next batch.
      w.worker.onerror = (err) => {
        w.dead = true;
        w.worker.terminate();
        pool = null;
        settle(w, 'reject', new Error(err.message || 'worker crashed'));
      };
    }

    const ready = Promise.all(workers.map((w) =>
      send(w, { type: 'init', logos: assets.logos, fontFaceCss: assets.fontFaceCss })
        .then(() => { w.ready = true; }, () => {})
    ));

    function render(job) {
      const w = workers.find((x) => x.ready && !x.dead && !x.job);
      return w ? send(w, { type: 'render', ...job }) : Promise.reject(new Error('no worker available'));
    }

    return { ready, render, usable: () => workers.some((w) => w.ready && !w.dead) };
  }

  function getPool(assets) {
    if (!pool) pool = makePool(assets);
    return pool;
  }

  const toJob = (e) => ({
    file: e.file, cfg: e.cfg, normExif: e.normExif,
    format: e.cfg.format, quality: e.cfg.quality,
    partnerFiles: e.partnerFiles || []
  });

  async function renderOnMainThread(e, assets) {
    const blob = await CR.renderFinal({
      ...toJob(e), logos: assets.logos, fontFaceCss: assets.fontFaceCss
    });
    return ExifIO.reattachExif(e.file, blob, readGpsOverride(e.cfg), e.cfg.metadata);
  }

  // Runs every entry through the worker pool, at most POOL_SIZE at a time.
  // Whatever a worker can't deliver (no Worker support, crash, render error)
  // is rendered on the main thread, one at a time to bound memory; only a
  // photo that fails both ways ends up in the error list.
  async function renderAll(entries, assets, onProgress) {
    const results = new Array(entries.length);
    const p = getPool(assets);
    if (p) await p.ready;

    let mainQueue = Promise.resolve();
    const onMain = (e) => (mainQueue = mainQueue.catch(() => {}).then(() => renderOnMainThread(e, assets)));

    async function renderOne(e) {
      if (!p || !p.usable()) return onMain(e);
      try { return await p.render(toJob(e)); }
      catch (err) {
        console.warn('[export] worker failed, retrying on the main thread:', e.file.name, err);
        return onMain(e);
      }
    }

    let cursor = 0;
    let done = 0;
    async function lane() {
      while (cursor < entries.length) {
        const i = cursor++;
        try { results[i] = { ok: true, blob: await renderOne(entries[i]) }; }
        catch (err) { results[i] = { ok: false, error: (err && err.message) || String(err) }; }
        onProgress(++done, entries[i].file.name);
      }
    }
    await Promise.all(Array.from({ length: Math.min(POOL_SIZE, entries.length) }, lane));
    return results;
  }

  async function zipFiles(files, errors) {
    const zip = new window.JSZip();
    for (const f of files) zip.file(f.name, f);
    if (errors.length) zip.file('_errors.txt', errors.join('\n') + '\n');
    const out = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    triggerDownload(out, `framed_${Date.now().toString(36)}.zip`);
  }

  async function exportBatch(entries, assets, stripLocation) {
    { const m = PM(); if (m) m.open(entries.length); }
    const results = await renderAll(entries, assets, (done, name) => {
      const m = PM(); if (m) m.render(done, name);
    });

    const files = [];
    const errors = [];
    const taken = new Set();
    results.forEach((r, i) => {
      const e = entries[i];
      if (r.ok) files.push(toFile(r.blob, uniqueName(outName(e.file, e.cfg.format), taken)));
      else errors.push(`${e.file.name}: ${r.error}`);
    });

    const hasLocation = results.some((r, i) => r.ok && entries[i].hasLocation);

    if (window.ShareSheet.available(files)) {
      const m = PM(); if (m) m.close();
      window.ShareSheet.open(files, { errors, hasLocation, stripLocation, download: () => zipFiles(files, errors) });
      return { errors, sheet: true };
    }

    { const m = PM(); if (m) m.pack(); }
    // Yield once so the modal repaints into the pack stage before JSZip
    // starts its synchronous scan over all blobs.
    await new Promise((r) => requestAnimationFrame(r));
    await zipFiles(files, errors);
    { const m = PM(); if (m) m.done(errors, hasLocation); }
    return { errors, sheet: false };
  }

  window.Exporter = {
    exportSingle,
    exportBatch,
    // Stream any Blob (or File) to disk as `name`. Exposed for surfaces that
    // need to deliver bytes verbatim — e.g. the cloud gallery's per-image
    // "Download" button and batch "Download selected" ZIP — so they don't
    // re-implement the anchor-click dance. Pure pass-through; no canvas, no
    // EXIF rewrite, no encoding decisions.
    downloadBlob: triggerDownload
  };
})();
