// Headless Chrome over CDP. Uses --remote-debugging-pipe: no port, no
// WebSocket (so any Node >= 18 works), and Chrome quits by itself when this
// process dies. Only ever touches the Chrome it started.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { onCleanup, tempDir } from './env.mjs';
import { PRELUDE } from './prelude.mjs';

const CHROME = process.env.CHROME_PATH || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'
].find((p) => fs.existsSync(p));

const FLAGS = [
  '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
  '--use-mock-keychain', '--password-store=basic', '--disable-extensions', '--disable-sync',
  '--disable-background-networking', '--disable-component-update', '--mute-audio',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--force-color-profile=srgb', '--lang=en-US'
];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch() {
  if (!CHROME) throw new Error('Google Chrome not found; set CHROME_PATH');
  const profile = tempDir('chrome');
  const proc = spawn(CHROME, [...FLAGS, `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  onCleanup(() => proc.kill('SIGKILL'));
  const [, , , tx, rx] = proc.stdio;
  const pending = new Map();
  const sessions = new Map();
  const errors = [];   // of all pages, for when a suite cannot go on
  let nextId = 0;
  let gone = null;
  const die = (why) => {
    gone = gone || new Error(why);
    for (const p of pending.values()) p.reject(gone);
    pending.clear();
  };
  proc.on('error', (e) => die(`Chrome failed to start: ${e.message}`));
  proc.on('exit', (code, sig) => die(`Chrome exited (${code ?? sig})`));
  tx.on('error', () => {});
  rx.on('error', () => {});

  let chunks = [];
  rx.on('data', (buf) => {
    let end;
    while ((end = buf.indexOf(0)) >= 0) {
      const m = JSON.parse(Buffer.concat([...chunks, buf.subarray(0, end)]).toString());
      chunks = [];
      buf = buf.subarray(end + 1);
      if (m.id) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (p) m.error ? p.reject(new Error(`${p.method}: ${m.error.message}`)) : p.resolve(m.result);
      } else {
        for (const f of sessions.get(m.sessionId || '') || []) f(m.method, m.params);
      }
    }
    if (buf.length) chunks.push(buf);
  });

  function send(method, params = {}, sessionId, timeout = 60000) {
    if (gone) return Promise.reject(gone);
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} timed out after ${timeout} ms`));
      }, timeout);
      const done = (f) => (v) => { clearTimeout(timer); f(v); };
      pending.set(id, { method, resolve: done(resolve), reject: done(reject) });
      tx.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  const listen = (sessionId, f) => {
    if (!sessions.has(sessionId)) sessions.set(sessionId, new Set());
    sessions.get(sessionId).add(f);
    return () => sessions.get(sessionId).delete(f);
  };

  // Every page gets its own browser context, so storage is empty. The app's
  // service worker is off unless asked for: it reloads the page on first visit
  // and answers from its own cache.
  async function newPage({ width = 1440, height = 900, touch = false, sw = false, downloads } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (method, params, timeout) => send(method, params, sessionId, timeout);
    const own = [];
    listen(sessionId, (method, p) => {
      const add = (text) => { own.push(text); errors.push(text); };
      if (method === 'Runtime.exceptionThrown') {
        const d = p.exceptionDetails;
        add('exception: ' + (d.exception?.description || d.text));
      } else if (method === 'Runtime.consoleAPICalled' && p.type === 'error') {
        add('console.error: ' + p.args.map((a) => a.value ?? a.description).join(' '));
      } else if (method === 'Log.entryAdded' && p.entry.level === 'error') {
        add(`log: ${p.entry.text} ${p.entry.url || ''}`);
      }
    });
    await Promise.all([cdp('Page.enable'), cdp('Runtime.enable'), cdp('Log.enable')]);
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE + (sw ? '' : 'delete Navigator.prototype.serviceWorker;') });
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: touch ? 2 : 1, mobile: touch });
    if (touch) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    if (downloads) {
      await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, browserContextId });
    }
    await cdp('Page.bringToFront');

    // A pause after each event, or Chrome merges the moves into one.
    let held = null;
    const fingers = async (type, at) => {
      await cdp('Input.dispatchTouchEvent', { type, touchPoints: at.flatMap((p, id) => p ? { x: p.x, y: p.y, id } : []) });
      await sleep(16);
    };
    const mouse = async (type, { x, y }, buttons = 1) => {
      await cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
      await sleep(16);
    };

    const page = {
      errors: own, cdp,
      on: (f) => listen(sessionId, f),
      once(method, timeout = 15000) {
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => { off(); reject(new Error(`no ${method} within ${timeout} ms`)); }, timeout);
          const off = listen(sessionId, (m, p) => { if (m === method) { clearTimeout(timer); off(); resolve(p); } });
        });
      },
      async eval(expression, timeout) {
        const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeout);
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async goto(url) {
        const loaded = page.once('Page.loadEventFired', 30000);
        await cdp('Page.navigate', { url });
        await loaded;
      },
      async waitFor(expression, what = expression, timeout = 20000) {
        const t = Date.now();
        while (!(await page.eval(expression))) {
          if (Date.now() - t > timeout) throw new Error(`timed out waiting for ${what}`);
          await sleep(50);
        }
      },
      // Real input at a point, so covered or off-screen controls do not react.
      async tap(x, y) {
        if (touch) {
          await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          for (const type of ['mousePressed', 'mouseReleased']) {
            await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
          }
        }
      },
      // One finger, or the mouse with its button down, along the points. `end`:
      // 'cancel' loses the finger, 'hold' keeps it down for a look at the page;
      // page.release() lifts it.
      async drag(points, { end = 'release' } = {}) {
        const [first, ...rest] = points;
        if (touch) {
          await fingers('touchStart', [first]);
          for (const p of rest) await fingers('touchMove', [p]);
        } else {
          await mouse('mouseMoved', first, 0);
          await mouse('mousePressed', first);
          for (const p of rest) await mouse('mouseMoved', p);
        }
        held = points.at(-1);
        if (end !== 'hold') await page.release(end === 'cancel');
      },
      async release(cancel = false) {
        if (touch) await fingers(cancel ? 'touchCancel' : 'touchEnd', []);
        else await mouse('mouseReleased', held, 0);
      },
      // Two fingers, each along its own points. When one list ends first, that
      // finger lifts and the other goes on.
      async pinch(a, b) {
        for (let n = 0; n < Math.max(a.length, b.length); n++) {
          // touchEnd lifts the fingers it names. One that a touchMove leaves out stays down.
          if (n && n === a.length) await fingers('touchEnd', [a[n - 1], null]);
          if (n && n === b.length) await fingers('touchEnd', [null, b[n - 1]]);
          await fingers(n ? 'touchMove' : 'touchStart', [a[n], b[n]]);
        }
        await fingers('touchEnd', []);
      },
      // `ctrl` is also how a trackpad pinch arrives.
      wheel: ({ x, y }, deltaY, { deltaX = 0, ctrl = false } = {}) =>
        cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY, modifiers: ctrl ? 2 : 0 }),
      async screenshot(file) {
        const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      close: () => send('Target.disposeBrowserContext', { browserContextId })
    };
    return page;
  }

  async function close() {
    const exited = new Promise((r) => (proc.exitCode ?? proc.signalCode) !== null ? r() : proc.once('exit', r));
    await send('Browser.close', {}, undefined, 3000).catch(() => {});
    await Promise.race([exited, sleep(3000)]);
    proc.kill('SIGKILL');
  }
  return { newPage, close, errors };
}
