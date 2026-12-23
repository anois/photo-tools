// Renders every case with the baseline and with the tested copy of the app, in
// the same browser, and compares the pixels.
import fs from 'node:fs';
import path from 'node:path';
import { CASES, FILTER_CASES } from './lib/cases.mjs';

const LIMIT = { max: 2, mean: 0.02 };   // of 255; two identical copies give 0 / 0
const NO_FILTER = { mean: 0.6, block: 3 };   // Chrome may also sample the edges in the photo anew: no max

export default async function golden(ctx) {
  const url = await ctx.serve({ base: ctx.baseCopy() });
  const page = await ctx.browser.newPage();
  await page.goto(url);
  await page.eval(`Promise.all([T.load('base'), T.load('head')])`);
  const rows = [];
  for (const { id } of CASES.filter((c) => !c.parityOnly && ctx.wants(c.id))) {
    let r;
    try { r = await page.eval(`T.golden(${JSON.stringify(id)}, ${JSON.stringify(LIMIT)})`); }
    catch (err) { ctx.check(id, false, err.message.split('\n')[0]); continue; }
    rows.push([id, r.size, r.max, r.mean].join('\t'));
    ctx.check(id, !r.png, `max ${r.max}  mean ${r.mean}  ${r.size}`, r);
    if (r.png) ctx.savePng(id, r.png);
  }
  // The way that is used in Safari makes the same picture.
  for (const id of FILTER_CASES) {
    const name = `without ctx.filter: ${id}`;
    if (!ctx.wants(name)) continue;
    const r = await page.eval(`T.withoutFilter(${JSON.stringify(id)}, ${JSON.stringify(id.includes('slide') ? LIMIT : NO_FILTER)})`);
    ctx.check(name, !r.png && r.max > 0, `max ${r.max}  mean ${r.mean}  ${r.size}`, r);
    if (r.png) ctx.savePng(name, r.png);
  }
  for (const e of new Set(page.errors)) ctx.check('no errors in the page', false, e.slice(0, 300));
  if (ctx.opt.verbose) fs.writeFileSync(path.join(ctx.out, 'golden.tsv'), 'case\tsize\tmax\tmean\n' + rows.join('\n') + '\n');
}
