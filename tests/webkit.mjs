// Safari's engine against Chrome: the same cases, drawn by both, then exports
// from the page and from a worker. Every iPhone browser is WebKit. What only
// Chrome can do (ctx.filter) or only WebKit does wrong shows up here.
import { WEBKIT_CASES } from './lib/cases.mjs';
import { LARGE, sameAgain } from './parity.mjs';
import { launchWebKit } from './lib/webkit.mjs';
export { missing } from './lib/webkit.mjs';

// Both draw letters, thin lines and dots in their own way, see `block`.
const LIMIT = { mean: 5, block: 14 };
const BATCH = ['orientation-tag', 'badge-wordmark/slide-mount', 'seal-svg-turned', 'custom-bg-crop-rotation'];
const PARITY = { max: 64, mean: 0.03 };   // as in parity.mjs

export default async function webkit(ctx) {
  const url = await ctx.serve();
  const [chrome, safari] = await Promise.all([ctx.browser.newPage(), launchWebKit()]);
  await Promise.all([chrome, safari].map(async (p) => { await p.goto(url); await p.eval(`T.load('head')`); }));
  await safari.eval(`T.takePhotos(${JSON.stringify(await chrome.eval('T.givePhotos()'))})`);
  ctx.check('WebKit has no ctx.filter', !await safari.eval(`'filter' in document.createElement('canvas').getContext('2d')`), 'if it has one now, the way without it can go');

  async function same(name, expression, limit = LIMIT) {
    if (!ctx.wants(name)) return;
    try {
      const [a, b] = await Promise.all([chrome, safari].map((p) => p.eval(expression)));
      const r = await chrome.eval(`T.compareUrls(${JSON.stringify(a)}, ${JSON.stringify(b)}, ${JSON.stringify(limit)})`);
      ctx.check(name, !r.png, `max ${r.max}  mean ${r.mean}  block ${r.block}  ${r.size}`, r);
      if (r.png) ctx.savePng(name, r.png);
    } catch (err) { ctx.check(name, false, err.message.split('\n')[0]); }
  }
  for (const id of WEBKIT_CASES) await same(id, `T.render(${JSON.stringify(id)})`);
  for (const format of ['jpeg', 'png']) await same(`export as ${format}`, `T.exported('orientation-tag', { format: '${format}' })`);
  if (ctx.wants('batch export')) {
    const { cases, inWorkers, onMain } = await safari.eval(`T.parity(${JSON.stringify(BATCH)}, ${JSON.stringify(PARITY)})`);
    ctx.check('batch export: in workers', inWorkers === BATCH.length && onMain === 0, `${inWorkers} of ${BATCH.length} in workers, ${onMain} on the main thread`);
    BATCH.forEach((id, i) => {
      const c = cases[i];
      ctx.check(`batch export like a single one: ${id}`, !c.error && !c.png, c.error || `max ${c.max}  mean ${c.mean}  ${c.size}`, c);
      if (c.png) ctx.savePng(`batch ${id}`, c.png);
    });
  }
  if (ctx.wants('large export')) {
    const { size: [w, h], max } = await safari.eval('T.largeExport(5712, 4284)');
    ctx.check('large export: as large as a canvas can be on an iPhone', w * h > 60e6 && w * h <= 8192 * 8192, `${w}x${h}`);
    ctx.check('large export: its background is that of a small one', max <= LARGE, `max ${max}`);
  }
  if (ctx.wants('memory')) {
    const n = await safari.eval(`T.largeCanvases('badge-wordmark/slide-mount')`);
    ctx.check('memory: slide-mount takes one canvas as large as the paper', n === 1, `${n}`);
  }
  await sameAgain(ctx, safari);
  // Averages of 16 × 16 pixels do not show noise. WebKit leaves pixels out when
  // it makes a picture smaller; the app has to see to it.
  for (const [name, how] of [['export in standard', { quality: 'standard' }], ['export in high', { quality: 'high' }],
    ['preview', { scale: 0.5 }], ['preview while dragging', { scale: 0.2 }], ['tile', { scale: 0.1 }]]) {
    const check = `noise in the ${name}`;
    if (!ctx.wants(check)) continue;
    const [a, b] = await Promise.all([chrome, safari].map((p) => p.eval(`T.fineDetail('noise', { frame: 'gallery-white' }, ${JSON.stringify(how)})`)));
    ctx.check(check, b.rough <= a.rough * 1.1 && (!how.quality || b.rough >= a.rough * 0.9), `${b.rough}, in Chrome ${a.rough}`);
  }
  for (const [bgBlur, quality] of [[4, 'standard'], [6, 'standard'], [70, 'standard'], [10, 'original']]) {
    const check = `no stripes in the background: blur ${bgBlur}, ${quality}`;
    if (!ctx.wants(check)) continue;
    const { stripes } = await safari.eval(`T.fineDetail('stripes', { bgBlur: ${bgBlur}, bgGrain: 0, bgDarken: 0, bgBrightness: 1 }, { quality: '${quality}' })`);
    ctx.check(check, stripes <= 3, `${stripes} of 255`);
  }
  for (const p of [chrome, safari]) for (const e of new Set(p.errors)) ctx.check('no errors in the page', false, e.slice(0, 300));
  safari.close();
}
