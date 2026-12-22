// Temp dirs, app copies and the static server. Everything registered here is
// undone on normal exit, on error and on SIGINT / SIGTERM.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRELUDE } from './prelude.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const cleanups = [];
export const onCleanup = (f) => cleanups.push(f);
export function cleanup() {
  while (cleanups.length) { try { cleanups.pop()(); } catch { /* best effort */ } }
}
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));

// Named after this process, so a later run can remove what a killed one left.
// `keep`: stays if something was written to it.
const PREFIX = 'phototools-test-';
export function tempDir(name, { keep = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${PREFIX}${process.pid}-${name}-`));
  onCleanup(() => keep ? fs.rmdirSync(dir) : fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return dir;
}
for (const name of fs.readdirSync(os.tmpdir())) {
  const m = name.match(/^phototools-test-(\d+)-(app|chrome|e2e)-/);
  if (!m) continue;
  try { process.kill(Number(m[1]), 0); }
  catch (err) { if (err.code === 'ESRCH') fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true }); }
}

// A private copy of public/: 'worktree' is the working tree as it is now (so
// edits made during the run do not matter), a path is another checkout, and
// anything else is a git ref.
export function appCopy(ref) {
  const dir = tempDir('app');
  const from = ref === 'worktree' ? ROOT : ref.startsWith('/') || ref.startsWith('.') ? path.resolve(ref) : null;
  if (from) {
    const skip = path.join(from, 'public', 'data');   // git-ignored private photos
    fs.cpSync(path.join(from, 'public'), path.join(dir, 'public'), { recursive: true, filter: (p) => p !== skip });
  } else {
    const run = (cmd, args, input) => {
      const r = spawnSync(cmd, args, { cwd: ROOT, input, maxBuffer: 1 << 28 });
      if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr}`);
      return r.stdout;
    };
    run('tar', ['-x', '-C', dir], run('git', ['archive', ref, 'public']));
  }
  return path.join(dir, 'public');
}

const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css',
  json: 'application/json', svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png', md: 'text/plain; charset=utf-8'
};

// mounts: { head: dir, ... } served as /head/...; / is the page that hosts
// lib/page.mjs.
export function serve(mounts) {
  mounts = { t: path.join(ROOT, 'tests/lib'), ...mounts };
  const server = http.createServer((req, res) => {
    const [, mount, ...rest] = decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/');
    const send = (status, type, body) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    if (mount === 'favicon.ico') return send(204, 'text/plain');
    if (!mount) return send(200, MIME.html, '<!doctype html><body style="margin:0"><script type="module" src="/t/page.mjs"></script>');
    const root = mounts[mount];
    const file = root && path.join(root, rest.join('/') || 'index.html');
    if (!root || path.relative(root, file).startsWith('..') || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, 'text/plain', 'not found');
    let body = fs.readFileSync(file);
    if (req.headers['sec-fetch-dest'] === 'worker') body = Buffer.concat([Buffer.from(PRELUDE), body]);
    send(200, MIME[path.extname(file).slice(1)] || 'application/octet-stream', body);
  });
  onCleanup(() => { server.close(); server.closeAllConnections?.(); });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}
