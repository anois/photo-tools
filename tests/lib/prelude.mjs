// Runs before any app script in every document; the server also prepends it to
// worker scripts. Noise tiles are filled right after createImageData(), so
// restarting the sequence there gives every tile the same content whatever was
// rendered before it. Encodes are counted to tell which thread did the export.
export const PRELUDE = `(() => {
  const g = globalThis;
  let s = 1;
  Math.random = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const wrap = (C, name, before) => {
    const f = C && C.prototype[name];
    if (f) C.prototype[name] = function (...a) { before(); return f.apply(this, a); };
  };
  wrap(g.CanvasRenderingContext2D, 'createImageData', () => { s = 1; });
  wrap(g.OffscreenCanvasRenderingContext2D, 'createImageData', () => { s = 1; });
  g.__encodes = 0;
  const bus = g.document ? null : new BroadcastChannel('__test_encodes');
  const count = () => { g.__encodes++; if (bus) bus.postMessage(1); };
  wrap(g.OffscreenCanvas, 'convertToBlob', count);
  wrap(g.HTMLCanvasElement, 'toBlob', count);
})();\n`;
