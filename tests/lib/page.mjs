// Browser side of the golden, parity and compat runs: hosts copies of the app
// in same-origin iframes, makes the synthetic photos and compares pixels.
import { adapt } from './adapter.mjs';
import { ALL_FIELDS, BASE, CASES, EXIF, FRAMES, SEAL, TEMPLATES } from './cases.mjs';
import { unzip } from './unzip.mjs';

const apps = {};

async function open(url) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;inset:0;width:1280px;height:800px;border:0';
  f.src = url;
  await new Promise((r) => { f.onload = r; document.body.append(f); });
  return { frame: f, app: await adapt(f.contentWindow).ready() };
}
const load = async (name) => { apps[name] = (await open(`/${name}/index.html`)).app; };

// ── synthetic photos ─────────────────────────────────────────────────────
function draw(w, h, hue) {
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 70% 75%)`); g.addColorStop(0.5, `hsl(${hue + 60} 45% 45%)`); g.addColorStop(1, `hsl(${hue + 150} 60% 12%)`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 14; i++) {
    x.fillStyle = `hsl(${hue + i * 47} 80% ${25 + (i * 13) % 60}%)`;
    x.beginPath(); x.arc((i * 0.37 % 1) * w, (i * 0.61 % 1) * h, h * (0.03 + 0.012 * (i % 5)), 0, 7); x.fill();
  }
  x.strokeStyle = '#fff'; x.lineWidth = 3;
  for (let i = 1; i < 6; i++) { x.beginPath(); x.moveTo(0, h * i / 6); x.lineTo(w * i / 6, 0); x.stroke(); }
  x.fillStyle = '#111'; x.font = `bold ${Math.round(h / 8)}px sans-serif`; x.fillText('F' + hue, w * 0.08, h * 0.9);  // asymmetric: shows flips
  return c;
}
const jpeg = (w, h, hue) => draw(w, h, hue).convertToBlob({ type: 'image/jpeg', quality: 0.92 });
// Hard to make smaller: single pixels of noise, or stripes 4 pixels wide.
async function fine(kind) {
  const [w, h] = kind === 'noise' ? [3000, 2000] : [6000, 4000];
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d'), row = x.createImageData(w, kind === 'noise' ? h : 1);
  const p = new Uint32Array(row.data.buffer);
  for (let i = 0, s = 7; i < p.length; i++) {
    s = Math.imul(s, 1664525) + 1013904223 | 0;
    const v = kind === 'noise' ? 64 + (s >>> 25) : i % 8 < 4 ? 17 : 255;
    p[i] = 0xff000000 | v << 16 | v << 8 | v;
  }
  for (let y = 0; y < h; y += row.height) x.putImageData(row, 0, y);
  return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })], kind + '.jpg', { type: 'image/jpeg', lastModified: 1 });
}
// Marks a JPEG "turn 90 degrees clockwise to display" (EXIF Orientation 6), as phones do.
const turned = (blob) => new Blob([blob.slice(0, 2), new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0,
  0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]), blob.slice(2)], { type: 'image/jpeg' });
const dataUrl = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });

let photos = (async () => ({
  wide: await jpeg(1500, 1000, 20), tall: await jpeg(1000, 1500, 200), turned: turned(await jpeg(1500, 1000, 60)),
  partners: await Promise.all([jpeg(900, 1200, 100), jpeg(1200, 900, 260), jpeg(1000, 1000, 320)]),
  'png:seal': await dataUrl(await draw(240, 160, 0).convertToBlob()),
  'png:bg': await dataUrl(await draw(640, 480, 290).convertToBlob())
}))();

const PARTNERS = { h2: 1, v2: 1, h3: 2, v3: 2, '2x2': 3 };
async function job(app, c, name = 'photo.jpg') {
  const p = await photos;
  const file = (blob, n) => new File([blob], n, { type: 'image/jpeg', lastModified: 1 });
  const cfg = { ...structuredClone(BASE), format: 'jpeg', quality: 'standard', ...structuredClone(c.cfg) };
  for (const k of ['customLogo', 'customBg']) if (cfg[k]) cfg[k].data = p[cfg[k].data] || cfg[k].data;
  return {
    file: file(p[c.photo || 'wide'], name), cfg, normExif: app.normalizeExif(c.exif || EXIF),
    partnerFiles: p.partners.slice(0, PARTNERS[cfg.collage?.layout] || 0).map((b, i) => c.emptyCells ? null : file(b, `p${i}.jpg`))
  };
}

// ── pixels ───────────────────────────────────────────────────────────────
const read = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
async function decode(blob) {
  const bm = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bm.width, bm.height);
  c.getContext('2d', { willReadFrequently: true }).drawImage(bm, 0, 0);
  return read(c);
}
function compare(a, b) {
  if (a.width !== b.width || a.height !== b.height) return { max: 255, mean: 255, block: 255, size: `${a.width}x${a.height} vs ${b.width}x${b.height}` };
  let max = 0, sum = 0;
  const p = a.data, q = b.data;
  for (let i = 0; i < p.length; i++) { const d = Math.abs(p[i] - q[i]); if (d) { sum += d; if (d > max) max = d; } }
  return { max, mean: +(sum / p.length).toFixed(4), size: `${a.width}x${a.height}` };
}
// The largest difference between averages of 16 × 16 pixels: two browsers draw
// the edge of a letter in different ways, but not a place without letters.
function blocks(a, b) {
  const cols = Math.floor(a.width / 16), rows = Math.floor(a.height / 16), sum = new Float64Array(cols * rows * 4);
  for (let y = 0, i = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) for (let c = 0; c < 4; c++, i++) {
    if (x >> 4 < cols && y >> 4 < rows) sum[((y >> 4) * cols + (x >> 4)) * 4 + c] += a.data[i] - b.data[i];
  }
  return +(sum.reduce((max, v) => Math.max(max, Math.abs(v)), 0) / 256).toFixed(1);
}
// expected | actual | difference x8, as a PNG data URL
async function sheet(a, b) {
  const W = Math.max(a.width, b.width), H = Math.max(a.height, b.height);
  const c = new OffscreenCanvas(W * 3, H);
  const x = c.getContext('2d');
  x.putImageData(a, 0, 0); x.putImageData(b, W, 0);
  const A = x.getImageData(0, 0, W, H), B = x.getImageData(W, 0, W, H);
  for (let i = 0; i < A.data.length; i++) A.data[i] = i % 4 === 3 ? 255 : Math.min(255, 8 * Math.abs(A.data[i] - B.data[i]));
  x.putImageData(A, 2 * W, 0);
  return dataUrl(await c.convertToBlob());
}
async function verdict(a, b, limit) {
  const r = compare(a, b);
  if (limit.block) r.block ??= blocks(a, b);
  if (Object.keys(limit).some((k) => r[k] > limit[k])) r.png = await sheet(a, b);
  return r;
}
const fineFiles = {};
const byId = (id) => CASES.find((c) => c.id === id);

// ── entry points called from Node ────────────────────────────────────────
globalThis.T = {
  load,

  async golden(id, limit) {
    const c = byId(id);
    const out = [];
    for (const app of [apps.base, apps.head]) {
      const canvas = document.createElement('canvas');
      await app.renderPreview(canvas, await job(app, c), c.scale);
      out.push(read(canvas));
    }
    return verdict(...out, limit);
  },

  // As in Safari, which has no ctx.filter, against the picture with it.
  async withoutFilter(id, limit) {
    const c = byId(id), win = document.querySelector('iframe').contentWindow;
    const types = [win.CanvasRenderingContext2D, win.OffscreenCanvasRenderingContext2D].map((C) => C.prototype);
    const filters = types.map((p) => Object.getOwnPropertyDescriptor(p, 'filter'));
    const draw = async () => {
      const canvas = win.document.createElement('canvas');
      await apps.head.renderPreview(canvas, { ...await job(apps.head, c), transient: true }, c.scale);
      return read(canvas);
    };
    const usual = await draw();
    types.forEach((p) => { delete p.filter; });
    try { return await verdict(usual, await draw(), limit); }
    finally { types.forEach((p, i) => Object.defineProperty(p, 'filter', filters[i])); }
  },

  // Exports `ids` as one batch, then each on the main thread.
  async parity(ids, limit) {
    const app = apps.head;
    const jobs = await Promise.all(ids.map((id, i) => job(app, byId(id), `c${i}.jpg`)));
    let inWorkers = 0;
    const bus = new BroadcastChannel('__test_encodes');
    bus.onmessage = () => { inWorkers++; };
    const win = document.querySelector('iframe').contentWindow;
    win.__encodes = 0;
    const zip = await unzip(await (await app.exportBatch(jobs)).arrayBuffer());
    for (let i = 0; i < 20 && inWorkers < ids.length; i++) await new Promise((r) => setTimeout(r, 10));
    bus.close();
    const onMain = win.__encodes;
    const errors = zip.has('_errors.txt') ? new TextDecoder().decode(zip.get('_errors.txt')) : '';
    const cases = [];
    for (let i = 0; i < ids.length; i++) {
      const bytes = zip.get(`c${i}_framed.jpg`);
      if (!bytes) { cases.push({ error: errors.split('\n').find((l) => l.startsWith(`c${i}.jpg:`)) || 'missing from the ZIP' }); continue; }
      const [worker, main] = await Promise.all([decode(new Blob([bytes])), app.renderFinal(jobs[i]).then(decode)]);
      cases.push(await verdict(main, worker, limit));
    }
    return { cases, inWorkers, onMain };
  },

  // A caption that is not drawn, or not in its place, would be the same on both
  // paths. Returns what is wrong.
  async captionSide(ids) {
    const app = apps.head, wrong = [];
    const where = (job) => app.layout(job.file, job.cfg, job.normExif);
    const off = Object.fromEntries(Object.keys(BASE.showFields).map((k) => [k, false]));
    for (const id of ids) {
      const j = await job(app, byId(id)), { captionSide, ...without } = j.cfg;
      const at = (await where(j)).caption.placement, usual = JSON.stringify(await where({ ...j, cfg: without }));
      const want = id.includes('no-room') ? JSON.parse(usual).caption.placement : captionSide;
      if (at !== want) wrong.push(`${id}: is at ${at}, not ${want}`);
      if (JSON.stringify(await where({ ...j, cfg: { ...without, captionSide: null } })) !== usual) wrong.push(`${id}: null moves something`);
      if ((await where({ ...j, cfg: { ...j.cfg, captionForceOverlay: true } })).caption.placement !== 'overlay') wrong.push(`${id}: "on photo" does not win`);
      const [shown, empty] = await Promise.all([j.cfg.showFields, off].map(async (showFields) => {
        const canvas = document.createElement('canvas');
        await app.renderPreview(canvas, { ...j, cfg: { ...j.cfg, showFields } }, 0.3);
        return read(canvas);
      }));
      if (compare(shown, empty).max < 60) wrong.push(`${id}: no caption is drawn`);
    }
    return wrong;
  },

  // Paper that follows the photo: [check, what is wrong] pairs.
  async paper() {
    const app = apps.head, exif = app.normalizeExif(EXIF), out = [];
    const sizes = [[3, 2], [2, 3], [4, 3], [1, 1], [21, 9], [9, 19.5]].map(([w, h]) => ({ width: 1000 * w, height: 1000 * h }));
    const cfgOf = (cfg) => ({ ...BASE, aspect: 'fit', ...cfg });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const say = (cfg, size, text) => `${cfg.frame} ${size.width}x${size.height}: ${text}`;

    const apart = [], torn = [];
    for (const frame of FRAMES) for (const own of [{}, { paddingLeft: 13, paddingTop: 333 }]) {
      const cfg = cfgOf({ frame, ...own }), due = app.margins(cfg, exif);
      for (const size of sizes) for (const customScale of [0.2, 0.5, 1, 2]) {
        const l = app.layoutOf(size, cfg, exif, { customScale }), s = l.scale, shape = size.width / size.height;
        const [w, h] = [1440 * Math.sqrt(shape), 1440 / Math.sqrt(shape)];
        const off = Math.max(Math.abs(l.canvas.W - s * (w + due.left + due.right)), Math.abs(l.canvas.H - s * (h + due.top + due.bottom)),
          Math.abs(l.fgLeft - s * due.left), Math.abs(l.fgTop - s * due.top), Math.abs(l.fgW - s * w), Math.abs(l.fgH - s * h));
        if (!(off <= 2)) apart.push(say(cfg, size, `${off} px at ${s}`));
        if (!same(l.margins, due)) torn.push(say(cfg, size, JSON.stringify(l.margins)));
      }
    }
    out.push(['the paper is the photo and its four margins', apart], ['its margins are those the panel shows, for every shape', torn]);

    const strips = [];
    for (const frame of FRAMES) for (const badge of ['brand-model', 'brand-only', 'wordmark']) for (const [info, there] of [[{}, false], [{ model: 'X' }, badge === 'brand-model'], [{ make: 'X' }, true], [null, true]]) {
      const plain = app.margins(cfgOf({ frame }), info).top, top = app.margins(cfgOf({ frame, topTemplate: badge }), info).top;
      if (there ? top < 100 || top < plain : top !== plain) strips.push(`${frame} ${badge} ${JSON.stringify(info)}: ${plain} → ${top}`);
      if (!there && info.model && app.layoutOf(sizes[0], cfgOf({ frame, topTemplate: badge }), info, { customScale: 1 }).fgTop !== plain) strips.push(`${frame} ${badge}: drawn`);
    }
    out.push(['a badge has room only where it is drawn', strips]);

    const text = [];
    for (const frame of ['gallery-white', 'slide-mount']) for (const template of TEMPLATES) for (const captionSide of [null, 'top', 'left', 'right']) for (const size of [sizes[0], sizes[5]]) {
      const cfg = cfgOf({ frame, template, captionSide, showFields: ALL_FIELDS });
      const by = await app.captionOut(size, cfg, exif);
      if (!(by <= 1)) text.push(say(cfg, size, `${template} ${captionSide || 'bottom'} ${by}`));
    }
    out.push(['every caption stays in its margin', text]);

    const into = [];
    for (const template of TEMPLATES) for (const info of [EXIF, { ...EXIF, Make: 'Pentacon', ExposureTime: 1 / 8000 }]) {
      const cfg = cfgOf({ frame: 'gallery-white', template, showFields: ALL_FIELDS });
      for (const pair of await app.captionOverlaps(sizes[0], cfg, app.normalizeExif(info))) into.push(`${template}: ${pair}`);
    }
    out.push(['no part of a caption is drawn into another', into]);

    const badges = [];
    for (const aspect of ['fit', '3:4']) for (const topTemplate of ['brand-only', 'wordmark']) for (const paddingTop of [40, 180]) {
      const [small, rest, full] = await Promise.all([0.2, 0.5, 1].map((k) => app.badgeHeight(sizes[1], cfgOf({ aspect, topTemplate, paddingTop }), exif, k)));
      if (Math.abs(small - full) > 6 || Math.abs(rest - full) > 3) badges.push(`${aspect} ${topTemplate} ${paddingTop}: ${small}, ${rest}, ${full}`);
    }
    out.push(['a badge is as large while dragging as in the export', badges]);

    const large = [], max = 66e6;
    for (const frame of FRAMES) for (const { width, height } of [...sizes, { width: 10000, height: 1000 }]) for (const quality of ['standard', 'high', 'original']) {
      const size = { width: width * 1.2, height: height * 1.2 }, cfg = cfgOf({ frame, paddingTop: 600, paddingRight: 600, paddingBottom: 600, paddingLeft: 600 });
      const { W, H } = app.layoutOf(size, cfg, exif, { quality, maxPixels: max }).canvas, free = app.layoutOf(size, cfg, exif, { quality });
      if (W * H > max * 1.001 || Math.max(free.canvas.W, free.canvas.H) > 16384) large.push(say(cfg, size, `${quality} ${W}x${H}, without a limit ${free.canvas.W}x${free.canvas.H}`));
    }
    const full = app.layoutOf({ width: 6000, height: 4000 }, cfgOf({}), exif, { quality: 'original' }).fgW;
    if (Math.abs(full - 6000) > 1) large.push(`6000 px wide in its original size: ${full}`);
    out.push(['an export is as large as it may be', large]);

    // The same photo with one wide margin: all else is where it was. The blurred
    // background is stretched over the paper, and two frames draw on its edge.
    const moved = [], photo = await job(app, { photo: 'wide', cfg: {} }), scale = 0.5;
    for (const frame of FRAMES.slice(1)) for (const side of ['Left', 'Top']) {
      const [a, b] = await Promise.all([{}, { ['padding' + side]: 280 }].map(async (own) => {
        const cfg = cfgOf({ frame, customLogo: SEAL, ...own }), canvas = document.createElement('canvas');
        await app.renderPreview(canvas, { ...photo, cfg }, scale);
        return { canvas, l: app.layoutOf({ width: 1500, height: 1000 }, cfg, photo.normExif, { customScale: scale }) };
      }));
      const near = ['film-35', 'slide-mount'].includes(frame) ? 35 : 1e4;   // px around the photo that are compared
      const least = (of) => Math.min(near, of(a.l), of(b.l));
      const left = least((l) => l.fgLeft), top = least((l) => l.fgTop), right = least((l) => l.canvas.W - l.fgLeft - l.fgW);
      const w = left + a.l.fgW + right, h = top + a.l.fgH + least((l) => l.canvas.H - l.fgTop - l.fgH);
      const part = ({ canvas, l }) => canvas.getContext('2d').getImageData(l.fgLeft - left, l.fgTop - top, w, h);
      const by = blocks(part(a), part(b));   // not the smoothed edge of the sticker, pixel by pixel
      if (by > 1.5) moved.push(`${frame} ${side}: ${by}`);
    }
    out.push(['a margin moves nothing else', moved]);
    return out;
  },

  // ── compat ──
  async compatInit() {
    await load('head');
    await apps.head.importFiles([(await job(apps.head, { cfg: {} })).file]);
    while (!apps.head.painted()) await new Promise((r) => setTimeout(r, 50));
    return { defaults: apps.head.defaultCfg(), start: apps.head.startCfg(), keys: apps.head.lookKeys() };
  },
  // Applies one look to a photo whose cfg is defaults + edits, then renders it.
  async applyLook({ preset, code }, edits) {
    const app = apps.head;
    app.setCfg({ ...app.defaultCfg(), ...structuredClone(edits) });
    if (code) await app.applyCode(code); else app.applySaved(preset);
    const cfg = structuredClone(app.cfg());
    await app.settled();
    const error = await app.renderActive(0.1).then(() => null, (e) => e.message);
    return { cfg, error };
  },
  // What the share button makes of the photo as it is.
  shareCode: () => apps.head.shareLink().then((link) => link.split('#p=')[1]),
  // Opens the app on a #p= link, as a recipient would: with nothing stored, for
  // example no sticker of an earlier case.
  async bootLink(code) {
    localStorage.clear();
    const { frame, app } = await open(`/head/index.html?${Math.random()}#p=${code}`);
    const cfg = structuredClone(app.cfg());
    frame.remove();
    return cfg;
  },

  // ── two browsers ──
  // The photos of this browser for the other one: each draws and encodes them
  // in its own way.
  async givePhotos() {
    const p = await photos, out = {};
    for (const [k, v] of Object.entries(p)) out[k] = Array.isArray(v) ? await Promise.all(v.map(dataUrl)) : typeof v === 'string' ? v : await dataUrl(v);
    return out;
  },
  takePhotos(urls) {
    const get = (url) => fetch(url).then((r) => r.blob());
    photos = (async () => {
      const out = {};
      for (const [k, v] of Object.entries(urls)) out[k] = Array.isArray(v) ? await Promise.all(v.map(get)) : k.startsWith('png:') ? v : await get(v);
      return out;
    })();
  },
  async render(id) {
    const c = byId(id), canvas = document.createElement('canvas');
    await apps.head.renderPreview(canvas, await job(apps.head, c), c.scale);
    return canvas.toDataURL();
  },
  async exported(id, cfg) {
    const j = await job(apps.head, byId(id));
    Object.assign(j.cfg, cfg);
    return dataUrl(await apps.head.renderFinal(j));
  },
  // A large photo in its original size: how large that gets, and how far the
  // background above the photo is from the one in standard quality.
  async largeExport(w, h) {
    const j = await job(apps.head, byId('orientation-tag'));
    const photo = await jpeg(w, h, 20);
    Object.assign(j, { file: new File([photo], 'large.jpg', { type: photo.type }) });
    const small = async (quality) => {
      Object.assign(j.cfg, { aspect: '9:16', bgGrain: 0, bgDarken: 0, quality });
      const bm = await createImageBitmap(await apps.head.renderFinal(j)), size = [bm.width, bm.height];
      const c = new OffscreenCanvas(45, 80), x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(bm, 0, 0, 45, 80);
      bm.close();
      return { size, above: x.getImageData(0, 4, 45, 11) };
    };
    const [large, usual] = [await small('original'), await small('standard')];
    return { size: large.size, max: compare(usual.above, large.above).max };
  },
  // What is left of a fine() photo in an export ({ quality }) or a preview
  // ({ scale }). rough: how much neighbouring pixels of the photo differ.
  // stripes: how much the columns of the background differ.
  async fineDetail(kind, cfg, { quality, scale }) {
    const j = { ...await job(apps.head, { cfg: { ...cfg, format: 'png', quality } }), file: fineFiles[kind] ??= await fine(kind) };
    const canvas = document.createElement('canvas');
    if (scale) await apps.head.renderPreview(canvas, j, scale);
    const { data, width: W, height: H } = scale ? read(canvas) : await decode(await apps.head.renderFinal(j));
    const at = (x, y) => data[4 * (y * W + x) + 1];
    let rough = 0, n = 0;
    for (let y = Math.round(H * 0.42); y < H * 0.55; y++) for (let x = Math.round(W * 0.2); x < W * 0.8; x++, n++) {
      rough += Math.abs(2 * at(x, y) - at(x - 1, y) - at(x + 1, y)) + Math.abs(2 * at(x, y) - at(x, y - 1) - at(x, y + 1));
    }
    const columns = [];
    for (let x = Math.round(W * 0.25); x < W * 0.75; x++) columns.push(at(x, Math.round(H * 0.1)));
    return { rough: +(rough / n / 2).toFixed(2), stripes: Math.max(...columns) - Math.min(...columns) };
  },
  // How many canvases of half the paper and more a large export takes.
  async largeCanvases(id) {
    const R = document.querySelector('iframe').contentWindow.PhotoRender, { newCanvas } = R, sizes = [];
    R.newCanvas = (w, h) => { sizes.push(w * h); return newCanvas(w, h); };
    const j = await job(apps.head, byId(id));
    j.cfg.quality = 'high';
    try { await apps.head.renderFinal(j); } finally { R.newCanvas = newCanvas; }
    return sizes.filter((s) => s > Math.max(...sizes) / 2).length;
  },
  // Exports of one photo, one after the other: a fingerprint of each file.
  async exportsInTurn(qualities) {
    const j = { ...await job(apps.head, { cfg: { frame: 'gallery-white' } }), file: fineFiles.noise ??= await fine('noise') }, out = [];
    for (const quality of qualities) {
      j.cfg.quality = quality;
      const file = await (await apps.head.renderFinal(j)).arrayBuffer();
      out.push([...new Uint8Array(await crypto.subtle.digest('SHA-256', file))].map((b) => b.toString(16).padStart(2, '0')).join(''));
    }
    return out;
  },

  async photo(w, h, hue) { return dataUrl(await jpeg(w, h, hue)); },
  async compareUrls(a, b, limit) {
    const [x, y] = await Promise.all([a, b].map((u) => fetch(u).then((r) => r.blob()).then(decode)));
    return verdict(x, y, limit);
  }
};
