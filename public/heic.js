/* photo-tools — HEIC import shim.
 *
 * Lazy-loads the vendored libheif-js WASM bundle (~1.2MB) on first HEIC
 * encounter so users who never touch HEIC don't pay for it. Decodes the
 * primary image to RGBA, paints onto a canvas, and re-encodes as JPEG.
 * The pixels come out upright. The JPEG carries no EXIF; the import adds it
 * back with ExifIO.injectExifFromHeic.
 */
(function () {
  'use strict';

  let libheifReady = null;

  function ensureLibheif() {
    if (libheifReady) return libheifReady;
    libheifReady = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/libheif-bundle.js';
      s.async = true;
      s.onload = () => {
        // The bundle's global is a factory. Calling it starts the decoder.
        if (typeof window.libheif === 'function') resolve(window.libheif());
        else reject(new Error('libheif loaded but global missing'));
      };
      s.onerror = () => reject(new Error('libheif load failed'));
      document.head.appendChild(s);
    });
    return libheifReady;
  }

  function isHeic(file) {
    if (!file) return false;
    const mime = (file.type || '').toLowerCase();
    if (mime === 'image/heic' || mime === 'image/heif' ||
        mime === 'image/heic-sequence' || mime === 'image/heif-sequence') return true;
    const name = (file.name || '').toLowerCase();
    return /\.(heic|heif)$/.test(name);
  }

  // One decoder for all photos: decode() frees what the previous photo took.
  let decoder = null;

  async function decodeToRgba(arrayBuffer) {
    const libheif = await ensureLibheif();
    decoder = decoder || new libheif.HeifDecoder();
    const images = decoder.decode(arrayBuffer);
    if (!images || !images.length) throw new Error('no images in HEIC');
    try {
      const width = images[0].get_width(), height = images[0].get_height();
      if (!width || !height) throw new Error('invalid HEIC dimensions');
      const data = new Uint8ClampedArray(width * height * 4);
      await new Promise((resolve, reject) => {
        images[0].display({ data, width, height }, (done) => done ? resolve() : reject(new Error('HEIC decode failed')));
      });
      return { width, height, data };
    } finally {
      images.forEach((image) => image.free());
    }
  }

  // libheif hands out the stored numbers. iPhones store Display P3; read as
  // sRGB they would look washed out.
  async function colorSpaceOf(file) {
    try {
      const icc = await window.exifr.parse(file, { icc: true, tiff: false, mergeOutput: true }) || {};
      return /P3/.test(icc.ProfileDescription || '') ? 'display-p3' : 'srgb';
    } catch { return 'srgb'; }
  }

  async function rgbaToJpegBlob({ data, width, height }, colorSpace) {
    const canvas = (typeof OffscreenCanvas !== 'undefined')
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height });
    canvas.getContext('2d').putImageData(new ImageData(data, width, height, { colorSpace }), 0, 0);
    if (canvas.convertToBlob) return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  }

  function renamedJpegName(originalName) {
    const base = (originalName || 'photo').replace(/\.(heic|heif)$/i, '');
    return base + '.jpg';
  }

  async function convert(file) {
    const pixels = await decodeToRgba(await file.arrayBuffer());
    const blob = await rgbaToJpegBlob(pixels, await colorSpaceOf(file));
    return new File([blob], renamedJpegName(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now()
    });
  }

  // Public entry: take the original HEIC File, return a JPEG File the rest of
  // the pipeline can treat as native input. Throws on decode failure. One photo
  // at a time: each takes ~100MB while it is converted, too much for a phone
  // when twenty are imported together.
  let last = Promise.resolve();
  function transcode(file) {
    const result = last.then(() => convert(file));
    last = result.catch(() => {});
    return result;
  }

  window.HeicTools = { isHeic, transcode };
})();
