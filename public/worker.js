/* photo-tools — render worker.
 *
 * Exports one photo at a time off the main thread: decode, draw, encode, put
 * the EXIF back. Spawned by exporter.js for batches; the drawing itself is
 * clientRender.js, the same code the preview uses. What differs here is how
 * images are loaded, see `io`.
 */

// Same ?v= as this file, so a worker never mixes files of two releases.
self.importScripts(...[
  'vendor/piexif.js',
  'shared/render.js',
  'frames/frosted-noir.js',
  'frames/gallery-white.js',
  'frames/instax.js',
  'frames/film-35.js',
  'frames/film-mf.js',
  'frames/slide-mount.js',
  'frames/torn.js',
  'frames/halftone.js',
  'clientRender.js',
  'exifio.js'
].map((f) => f + self.location.search));

let logos = null;
let fontFaceCss = '';
let initialized = false;

// ─── SVG rasterizing, delegated to the main thread ───────────────────────
// createImageBitmap() rejects SVG blobs in Chrome workers. Posts
// { type:'raster', rid, … } and resolves with the ImageBitmap that exporter.js
// transfers back. Rejects when the main thread can't decode it either.
let nextRasterId = 1;
const rasterWaits = new Map();   // rid → { resolve, reject }
function rasterize(req) {
  return new Promise((resolve, reject) => {
    const rid = nextRasterId++;
    rasterWaits.set(rid, { resolve, reject });
    self.postMessage({ type: 'raster', rid, ...req });
  });
}

// Image loading for compose(). Nothing is cached: every image is closed as soon
// as it is drawn. A caption that fails makes the whole job fail, so exporter.js
// tries it again on the main thread; a broken seal or background is left out.
const dataUrlBlob = (url) => fetch(url).then((r) => r.blob());
const skipBroken = (err) => { console.warn('[worker] image left out:', err); return null; };
const io = {
  svg: (svg, _key, w, h) => rasterize({ svg, w, h }),
  seal: (customLogo, layout) => dataUrlBlob(customLogo.data)
    .then((blob) => /svg/.test(blob.type) ? rasterize({ seal: customLogo, layout }) : createImageBitmap(blob))
    .catch(skipBroken),
  bg: (customBg) => dataUrlBlob(customBg.data).then(createImageBitmap).catch(skipBroken),
  done: (image) => image.close()
};

async function renderJob(job) {
  const opened = [];
  try {
    const [bitmap, partnerBms] = await self.ClientRender.loadPhotos(job, async (f) => {
      const bm = await createImageBitmap(f, { imageOrientation: 'from-image' });
      opened.push(bm);
      return bm;
    });
    const blob = await self.ClientRender.renderBitmaps(bitmap, partnerBms, { ...job, logos, fontFaceCss }, io);
    return await self.ExifIO.reattachExif(job.file, blob, job.cfg);
  } finally {
    for (const bm of opened) bm.close();
  }
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'rastered') {
    const wait = rasterWaits.get(msg.rid);
    rasterWaits.delete(msg.rid);
    if (wait) msg.bitmap ? wait.resolve(msg.bitmap) : wait.reject(new Error(msg.error));
    return;
  }
  if (msg.type === 'init') {
    logos = msg.logos;
    fontFaceCss = msg.fontFaceCss;
    initialized = true;
    self.postMessage({ type: 'ready', id: msg.id });
    return;
  }
  if (msg.type === 'render') {
    if (!initialized) {
      self.postMessage({ type: 'result', id: msg.id, ok: false, error: 'worker not initialized' });
      return;
    }
    try {
      const blob = await renderJob(msg);
      self.postMessage({ type: 'result', id: msg.id, ok: true, blob });
    } catch (err) {
      self.postMessage({ type: 'result', id: msg.id, ok: false, error: err && err.message || String(err) });
    }
  }
};
