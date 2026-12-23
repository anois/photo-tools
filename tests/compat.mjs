// Applies the looks in compat.json (every historical preset and share-code
// shape) through the app's own paths: saved presets, a pasted link, and opening
// the app on a #p= link. Rules:
//   - the result is the same on a fresh and on a heavily edited photo: a field
//     the look does not carry goes to its default, never to what was there;
//   - it equals `defaults` + `expect` (`loose` fields hold bad input, their
//     stored value is up to the app); expect: null = refused, photo untouched;
//   - per-photo choices stay, and so does the seal unless the look has one;
//   - the photo still renders.
// `expect` is frozen on purpose: a mismatch means someone's old look changes.
import fs from 'node:fs';

const PER_PHOTO = ['rotation', 'crop', 'collage', 'exifOverride', 'customBg'];
// One frame registered under two names.
const TWINS = { 'frosted-dark': 'frosted-noir', white: 'gallery-white' };

const isObject = (v) => v && typeof v === 'object';
function same(a, b) {
  if (a == null || b == null) return a == b;
  if (isObject(a) && isObject(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]));
  return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b;
}
const show = (v) => isObject(v) ? JSON.stringify(v).replace(/data:[^"]{40,}/g, 'data:…') : String(v);
// The fields that differ, e.g. "padding 33≠70".
function diff(got, want, keys) {
  return keys.flatMap((k) => {
    if (same(got[k], want[k])) return [];
    if (k === 'showFields' && got[k] && want[k]) {
      return [...new Set([...Object.keys(got[k]), ...Object.keys(want[k])])].filter((f) => got[k][f] !== want[k][f])
        .map((f) => `${k}.${f} ${got[k][f]}≠${want[k][f]}`);
    }
    return [`${k} ${show(got[k])}≠${show(want[k])}`];
  });
}
const code = (preset) => Buffer.from(JSON.stringify(preset)).toString('base64url');
const canon = (cfg) => ({ ...cfg, frame: TWINS[cfg.frame] || cfg.frame });

export default async function compat(ctx) {
  const { defaults, edited, cases } = JSON.parse(fs.readFileSync(new URL('./compat.json', import.meta.url), 'utf8'));
  const url = await ctx.serve();
  const page = await ctx.browser.newPage();
  await page.goto(url);
  const app = await page.eval('T.compatInit()');
  const say = (list) => list.slice(0, 6).join(', ') + (list.length > 6 ? ` … ${list.length} fields` : '');

  const lookKeys = [...app.keys, 'showFields'];
  const lost = Object.keys(defaults).filter((k) => !lookKeys.includes(k));
  ctx.check('every known look field still exists', !lost.length, lost.join(', '));
  const moved = diff(app.defaults, defaults, Object.keys(defaults));
  ctx.check('defaults are unchanged', !moved.length, say(moved));
  // Fields newer than compat.json: only "same on both photos" is checked.
  for (const k of lookKeys) if (!(k in edited)) edited[k] = '(edited)';

  for (const c of cases.filter((x) => ctx.wants(x.name))) {
    const errorsBefore = page.errors.length;
    const problems = [];
    try {
      const look = JSON.stringify(c.code ? { code: c.code } : { preset: c.preset });
      const clean = await page.eval(`T.applyLook(${look}, {})`);
      const dirty = await page.eval(`T.applyLook(${look}, ${JSON.stringify(edited)})`);
      const results = [['fresh photo', clean, app.defaults], ['edited photo', dirty, { ...app.defaults, ...edited }]];
      // Without a look the app opens with what a new photo starts with.
      if (c.code) results.push(['opened link', { cfg: await page.eval(`T.bootLink('${c.code}')`) }, c.expect === null ? app.start : app.defaults]);

      for (const [where, { cfg, error }, before] of results) {
        const got = canon(cfg);
        const bad = [];
        if (c.expect === null) bad.push(...diff(cfg, before, Object.keys(before)));
        else {
          const want = canon({ ...defaults, ...c.expect, showFields: { ...defaults.showFields, ...c.expect.showFields } });
          bad.push(...diff(got, want, Object.keys(want).filter((k) => !c.loose?.includes(k))));
          bad.push(...diff(got, canon(clean.cfg), lookKeys.filter((k) => !(k in want) || c.loose?.includes(k))));
          bad.push(...diff(got, before, PER_PHOTO));
          bad.push(...diff(got, { customLogo: c.seal || before.customLogo }, ['customLogo']));
        }
        if (bad.length) problems.push(`${where}: ${say([...new Set(bad)])}`);
        if (error) problems.push(`${where} does not render: ${error}`);
      }
    } catch (err) { problems.push(err.message.split('\n')[0]); }
    problems.push(...new Set(page.errors.slice(errorsBefore).map((e) => e.split('\n')[0].slice(0, 200))));
    ctx.check(c.name, !problems.length, problems.join('\n            '));
  }

  // The ratio `fit` is newer than compat.json. New photos start with it, but a
  // look without a ratio still means 9:16.
  if (!ctx.wants('fit')) return;
  const fit = async (look, edits) => (await page.eval(`T.applyLook(${JSON.stringify(look)}, ${JSON.stringify(edits)})`)).cfg.aspect;
  ctx.check('fit: new photos start with it', app.start.aspect === 'fit' && !diff(app.start, app.defaults, Object.keys(app.defaults)).filter((d) => !d.startsWith('aspect')).length, app.start.aspect);
  const old = [await fit({ preset: { v: 1, frame: 'instax' } }, { aspect: 'fit' }), (await page.eval(`T.bootLink('${code({ v: 1, frame: 'instax' })}')`)).aspect];
  ctx.check('fit: a look without a ratio is still 9:16', old.join() === '9:16,9:16', old.join());
  const saved = await fit({ preset: { v: 1, frame: 'instax', aspect: 'fit' } }, { aspect: '1:1' });
  const link = await page.eval('T.shareCode()');
  const passed = [saved, await fit({ code: link }, { aspect: '1:1' }), (await page.eval(`T.bootLink('${link}')`)).aspect];
  ctx.check('fit: saved, pasted and opened', passed.join() === 'fit,fit,fit', passed.join());
}
