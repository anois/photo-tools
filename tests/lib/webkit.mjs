// The engine of Safari, in a window nobody sees (webkit.swift, built on the
// spot). It has the parts of a page from chrome.mjs that the tests need.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { onCleanup, ROOT, tempDir } from './env.mjs';
import { PRELUDE } from './prelude.mjs';

// Why this machine cannot run it, or ''.
export function missing() {
  if (process.platform !== 'darwin') return 'needs macOS';
  return spawnSync('xcrun', ['--find', 'swiftc']).status === 0 ? '' : 'needs swiftc, from the Xcode command line tools';
}

const REPORT = `(() => {
  const say = (text) => { try { webkit.messageHandlers.log.postMessage(String(text)); } catch {} };
  addEventListener('error', (e) => { if (e.message) say('exception: ' + e.message + ' ' + (e.error?.stack || '')); });
  addEventListener('unhandledrejection', (e) => say('exception: ' + e.reason + ' ' + (e.reason?.stack || '')));
  const error = console.error;
  console.error = (...a) => { say('console.error: ' + a.join(' ')); error.apply(console, a); };
})();\n`;

export async function launchWebKit() {
  const dir = tempDir('app');
  const program = path.join(dir, 'webkit'), first = path.join(dir, 'first.js');
  const built = spawnSync('xcrun', ['swiftc', path.join(ROOT, 'tests/lib/webkit.swift'), '-o', program], { encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`swiftc: ${built.stderr}`);
  fs.writeFileSync(first, PRELUDE + REPORT + 'delete Navigator.prototype.serviceWorker;');
  const proc = spawn(program, [first], { stdio: ['pipe', 'pipe', 'ignore'] });
  onCleanup(() => proc.kill('SIGKILL'));
  const pending = new Map(), errors = [];
  let nextId = 0;
  proc.stdin.on('error', () => {});
  proc.on('exit', (code, sig) => {
    for (const p of pending.values()) p.reject(new Error(`WebKit exited (${code ?? sig})`));
    pending.clear();
  });
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const m = JSON.parse(line);
    if (m.log) return errors.push(m.log);
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (p) m.error ? p.reject(new Error(m.error)) : p.resolve(m.result);
  });
  const send = (command, timeout = 60000) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`WebKit: no answer after ${timeout} ms`)); }, timeout);
    const done = (f) => (v) => { clearTimeout(timer); f(v); };
    pending.set(id, { resolve: done(resolve), reject: done(reject) });
    proc.stdin.write(JSON.stringify({ id, ...command }) + '\n');
  });
  const page = {
    errors,
    async goto(url) {
      await send({ load: url });
      // The answer can come before the page has run its scripts.
      await page.eval(`new Promise((r) => document.readyState === 'complete' ? r() : addEventListener('load', () => r()))`);
    },
    async eval(expression, timeout) {
      const json = await send({ eval: `const r = await (0, eval)(${JSON.stringify(expression)}); return r === undefined ? null : JSON.stringify(r);` }, timeout);
      return json == null ? undefined : JSON.parse(json);
    },
    size: (width, height) => send({ size: [width, height] }),
    screenshot: (file) => send({ shot: file }),
    close: () => proc.kill('SIGKILL')
  };
  return page;
}
