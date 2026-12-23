/* photo-tools — phone share sheet: the last step of an export on touch devices.
 *
 * iOS only opens its share menu straight from a tap, and rendering takes
 * longer than a tap stays valid. So the finished photos wait in a dialog whose
 * button does the sharing ("Save Image" puts them in Photos). Desktop
 * browsers keep downloading directly.
 *
 *   available(files) — can this device share them?
 *   open(files, { errors, hasLocation, stripLocation, download })
 */
(function () {
  'use strict';

  const T = (k, vars) => window.I18N.t(k, vars);
  const $ = (id) => document.getElementById(id);
  const dlg = $('share-modal');
  const el = {
    title: $('share-title'), photos: $('share-photos'), errors: $('share-errors'),
    location: $('share-location'), strip: $('share-strip-location'),
    go: $('share-go'), download: $('share-download'), note: $('share-note')
  };

  // Chrome refuses more than 10 files or 50 MB per share, and canShare doesn't
  // tell. Larger batches go out in parts, one tap each.
  const PART = navigator.userAgent.includes('Chrome/')
    ? { files: 10, bytes: 50 * 1024 * 1024 }
    : { files: Infinity, bytes: Infinity };
  function nextPart() {
    let to = shared, bytes = 0;
    while (to < files.length && to - shared < PART.files && (bytes += files[to].size) <= PART.bytes) to++;
    return Math.max(to, shared + 1);
  }

  let files = [];
  let shared = 0;   // files already handed over, in parts
  let opts = {};
  let urls = [];
  let failed = false;

  function available(list) {
    if (!list.length || !matchMedia('(pointer: coarse)').matches || !navigator.canShare) return false;
    try { return navigator.canShare({ files: list }); } catch { return false; }
  }

  function paint() {
    const n = files.length;
    el.title.textContent = T(n > 1 ? 'share.titleMany' : 'share.title', { n });
    const to = nextPart();
    el.go.textContent = to - shared < n
      ? T('share.goPart', { from: shared + 1, to, n })
      : T(n > 1 ? 'share.goMany' : 'share.go', { n });
    el.download.textContent = T(n > 1 ? 'share.downloadZip' : 'share.download');
    el.note.hidden = !failed;
    el.location.hidden = !opts.hasLocation;
    const errors = opts.errors || [];
    el.errors.hidden = !errors.length;
    el.errors.textContent = [T('share.failed', { n: errors.length }), ...errors].join('\n');
  }

  function open(list, options) {
    files = list;
    shared = 0;
    el.go.disabled = false;
    opts = options;
    failed = false;
    urls = files.map((f) => URL.createObjectURL(f));
    el.photos.dataset.many = files.length > 1;
    el.photos.replaceChildren(...urls.map((url, i) => {
      const img = new Image();
      img.src = url;
      img.alt = files[i].name;
      return img;
    }));
    paint();
    dlg.showModal();
  }

  el.go.addEventListener('click', async () => {
    const to = nextPart();
    el.go.disabled = true;
    try {
      await navigator.share({ files: files.slice(shared, to) });
      shared = to;
      failed = false;
      if (shared < files.length) paint();
      else dlg.close();
    } catch (err) {
      if (err.name === 'AbortError') return;   // menu dismissed: keep the photos here
      console.warn('[share]', err);
      failed = true;
      paint();
    } finally {
      el.go.disabled = false;
    }
  });
  el.download.addEventListener('click', async () => {
    el.download.disabled = true;
    try { await opts.download(); } finally { el.download.disabled = false; }
  });
  el.strip.addEventListener('click', () => {
    const strip = opts.stripLocation;
    dlg.close();
    strip();
  });
  $('share-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls = []; files = []; opts = {};   // lets go of the full-size photos
    el.photos.replaceChildren();
  });
  window.I18N.onChange(() => { if (dlg.open) paint(); });

  window.ShareSheet = { available, open };
})();
