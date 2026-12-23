// Regression tests. No dependencies beyond Node >= 18, git and Google Chrome.
//
//   npm test                         everything, two suites at a time
//   node tests/run.mjs golden        one suite (golden | parity | compat | undo | e2e | webkit | layout)
//     --head <what>                  what to test            (default: worktree)
//     --base <what>                  golden: compare against (default: main, or $BASE_REF)
//                                    <what>: git ref, worktree, or path of a checkout
//     --only <text>                  only checks whose name contains <text>
//     -v                             print passing checks too
//
// Intended changes and known failures go in tests/allow.json, one section per
// suite: { "name or prefix*": { "reason": "...", "max": 40, "mean": 1.5 } }.
// max / mean (golden, parity, webkit) cap how far a case may move; without them the
// check may fail in any way. An entry that is no longer needed is reported.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { launch } from './lib/chrome.mjs';
import { appCopy, cleanup, ROOT, serve, tempDir } from './lib/env.mjs';

const SUITES = ['golden', 'parity', 'e2e', 'compat', 'undo', 'webkit', 'layout'];
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    head: { type: 'string', default: 'worktree' },
    base: { type: 'string', default: process.env.BASE_REF || 'main' },
    only: { type: 'string', default: '' },
    verbose: { type: 'boolean', short: 'v', default: false }
  }
});
const names = positionals.length ? positionals : SUITES;
const unknown = names.find((n) => !SUITES.includes(n));
if (unknown) { console.error(`unknown suite "${unknown}", expected: ${SUITES.join(', ')}`); process.exit(2); }

process.exitCode = names.length > 1 ? await runMany(names) : await runOne(names[0]);

// At most two at a time: each suite has its own Chrome.
async function runMany(queue) {
  queue = [...queue];
  const flags = process.argv.slice(2).filter((a) => !SUITES.includes(a));
  let failed = 0;
  const lane = async () => {
    for (let s; (s = queue.shift());) {
      const child = spawn(process.execPath, [path.join(ROOT, 'tests/run.mjs'), s, ...flags], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      const code = await new Promise((r) => child.on('close', r));
      if (code) failed++;
      process.stdout.write(out);
    }
  };
  await Promise.all([lane(), lane()]);
  console.log(failed ? `\n${failed} suite(s) failed` : '\nall suites passed');
  return failed ? 1 : 0;
}

async function runOne(suite) {
  const started = Date.now();
  const { default: run, missing } = await import(`./${suite}.mjs`);
  const why = missing?.();
  if (why) { console.log(`\n${suite}: SKIPPED, nothing was tested: it ${why}`); return 0; }
  const allow = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/allow.json'), 'utf8'))[suite] || {});
  const used = new Map(allow.map(([k]) => [k, false]));   // key -> was it needed?
  const matches = (key, name) => key.endsWith('*') ? name.startsWith(key.slice(0, -1)) : key === name;
  const out = tempDir('out', { keep: true });
  const count = { ok: 0, allowed: 0, failed: 0 };
  let browser;

  const ctx = {
    opt, out,
    wants: (name) => name.includes(opt.only),
    // `diff` ({ max, mean }) lets an allow entry cap the size of the change.
    check(name, ok, detail = '', diff) {
      const entry = ok ? null : allow.find(([k]) => matches(k, name));
      const within = entry && ['max', 'mean'].every((m) => entry[1][m] == null || (diff && diff[m] <= entry[1][m]));
      if (entry) used.set(entry[0], true);
      const state = ok ? 'ok' : within ? 'allowed' : 'failed';
      count[state]++;
      if (state !== 'ok' || opt.verbose) {
        console.log(`  ${{ ok: 'ok     ', allowed: 'allowed', failed: 'FAIL   ' }[state]} ${name}${detail && '  ' + detail}${within ? `  (${entry[1].reason})` : ''}`);
      }
      return ok;
    },
    savePng(name, url) {
      const file = path.join(out, name.replace(/[^\w.-]+/g, '_') + '.png');
      fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      return file;
    }
  };

  console.log(`\n${suite}: testing ${opt.head}${suite === 'golden' ? ` against ${opt.base}` : ''}`);
  try {
    ctx.headDir = appCopy(opt.head);
    ctx.browser = browser = await launch();
    ctx.serve = (mounts) => serve({ head: ctx.headDir, ...mounts });
    ctx.baseCopy = () => appCopy(opt.base);
    await run(ctx);
  } catch (err) {
    count.failed++;
    console.log(`  FAIL    ${suite} stopped: ${err.stack}`);
    for (const e of new Set(browser?.errors)) console.log('          ' + e.slice(0, 300));
  }
  await browser?.close();
  cleanup();
  if (!opt.only) for (const [k, need] of used) if (!need) console.log(`  note    allow.json: "${k}" is no longer needed`);
  if (fs.existsSync(out)) console.log(`  files:  ${out}`);
  console.log(`${suite}: ${count.ok} ok, ${count.allowed} allowed, ${count.failed} failed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return count.failed ? 1 : 0;
}
