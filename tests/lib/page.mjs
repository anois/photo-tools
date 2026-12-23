// Browser side of the golden, parity and compat runs: hosts copies of the app
// in same-origin iframes, makes the synthetic photos and compares pixels.
import { adapt } from './adapter.mjs';
import { BASE, CASES, EXIF } from './cases.mjs';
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
// Marks a JPEG "turn 90 degrees clockwise to display" (EXIF Orientation 6), as phones do.
const turned = (blob) => new Blob([blob.slice(0, 2), new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0,
  0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]), blob.slice(2)], { type: 'image/jpeg' });
const dataUrl = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });

const photos = (async () => ({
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
  if (a.width !== b.width || a.height !== b.height) return { max: 255, mean: 255, size: `${a.width}x${a.height} vs ${b.width}x${b.height}` };
  let max = 0, sum = 0;
  const p = a.data, q = b.data;
  for (let i = 0; i < p.length; i++) { const d = Math.abs(p[i] - q[i]); if (d) { sum += d; if (d > max) max = d; } }
  return { max, mean: +(sum / p.length).toFixed(4), size: `${a.width}x${a.height}` };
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
  if (r.max > limit.max || r.mean > limit.mean) r.png = await sheet(a, b);
  return r;
}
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
    const where = (job) => app.layout(job.file, job.cfg);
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

  // ── compat ──
  async compatInit() {
    await load('head');
    await apps.head.importFiles([(await job(apps.head, { cfg: {} })).file]);
    while (!apps.head.painted()) await new Promise((r) => setTimeout(r, 50));
    return { defaults: apps.head.defaultCfg(), keys: apps.head.lookKeys() };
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
  // Opens the app on a #p= link, as a recipient would: with nothing stored, for
  // example no sticker of an earlier case.
  async bootLink(code) {
    localStorage.clear();
    const { frame, app } = await open(`/head/index.html?${Math.random()}#p=${code}`);
    const cfg = structuredClone(app.cfg());
    frame.remove();
    return cfg;
  },

  async photo(w, h, hue) { return dataUrl(await jpeg(w, h, hue)); },
  async compareUrls(a, b, limit) {
    const [x, y] = await Promise.all([a, b].map((u) => fetch(u).then((r) => r.blob()).then(decode)));
    return verdict(x, y, limit);
  }
};
