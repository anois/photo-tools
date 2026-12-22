// Exports the cases through the real batch path (Exporter -> worker pool ->
// ZIP) and compares each file with the same photo rendered on the main thread.
import { EXPORT_CASES } from './lib/cases.mjs';

// Text, badges and SVG seals reach the worker as bitmaps, so antialiased edges
// round differently; anything missing or moved goes far beyond this.
const LIMIT = { max: 64, mean: 0.03 };
const BATCH = 12;

export default async function parity(ctx) {
  const url = await ctx.serve();
  const page = await ctx.browser.newPage();
  await page.goto(url);
  await page.eval(`T.load('head')`);
  const ids = EXPORT_CASES.map((c) => c.id).filter(ctx.wants);
  let workers = 0, main = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    const r = await page.eval(`T.parity(${JSON.stringify(batch)}, ${JSON.stringify(LIMIT)})`, 180000);
    workers += r.inWorkers;
    main += r.onMain;
    batch.forEach((id, n) => {
      const c = r.cases[n];
      ctx.check(id, !c.error && !c.png, c.error || `max ${c.max}  mean ${c.mean}  ${c.size}`, c);
      if (c.png) ctx.savePng(id, c.png);
    });
  }
  // The app falls back to the main thread silently; the encode counters in
  // lib/prelude.mjs show where each photo was really made.
  ctx.check('every photo was encoded in a worker', workers === ids.length && main === 0,
    `${workers} of ${ids.length} in workers, ${main} on the main thread`);
  const sides = ids.filter((id) => id.startsWith('caption-side-'));
  if (sides.length) {
    const wrong = await page.eval(`T.captionSide(${JSON.stringify(sides)})`);
    ctx.check('the caption is on the chosen side', !wrong.length, wrong.join(' | '));
  }
  for (const e of new Set(page.errors)) ctx.check('no errors in the page', false, e.slice(0, 300));
}
