/* photo-tools — service worker.
 *
 *   - The page and the files with a ?v= (every script and stylesheet it loads)
 *     are stored by the install step only, complete and checked, so the cache
 *     always holds one whole release. The page is fetched from the network
 *     first, so a returning user gets the latest deploy; the files come from
 *     the cache first, because another release means another URL.
 *   - Everything else → from the cache, refreshed in the background.
 *   - On localhost everything is network first: edits show up on reload.
 *   - Every fetch made here uses {cache: 'reload'}, so the browser's own HTTP
 *     cache can't hand over stale files that would then be stored as fresh.
 *   - vendor/libheif-bundle.js (~1.2MB) is not in the precache: most users
 *     never need it. It is cached on first use.
 *
 * VERSION is set by `npm run set-version`, together with the ?v= in index.html.
 */

const VERSION = '2.2.0';
// { file: SHA-256 }, filled in during the deploy by scripts/hash-release.js. A
// host that uploads file by file can serve the new page beside an old script;
// without the check that mix would be kept until the next release.
const HASHES = null;
const CACHE_NAME = 'phototools-shell-' + VERSION;
const DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname);

// Files that make up the offline-capable SPA shell. Paths are relative to
// the SW scope so the same SW works under '/' or '/photo-tools/' deploys.
const VERSIONED = [
  'styles.css',
  'fonts.css',
  'logos.json',
  'vendor/exifr.umd.js',
  'vendor/piexif.js',
  'vendor/jszip.min.js',
  'i18n.js',
  'shared/render.js',
  'frames/frosted-noir.js',
  'frames/gallery-white.js',
  'frames/instax.js',
  'frames/film-35.js',
  'frames/film-mf.js',
  'frames/slide-mount.js',
  'frames/torn.js',
  'frames/halftone.js',
  'exifio.js',
  'heic.js',
  'clientRender.js',
  'exporter.js',
  'cloudS3.js',
  'progressModal.js',
  'shareSheet.js',
  'history.js',
  'ui/knobs.js',
  'ui/toast.js',
  'ui/panel.js',
  'ui/stage-crop.js',
  'ui/stage-seal.js',
  'ui/stage-margins.js',
  'ui/stage-parts.js',
  'app.js',
  'worker.js',
  'CHANGELOG.md'
];
const PRECACHE = [
  './', 'index.html', 'logo.svg', 'manifest.json',
  ...VERSIONED.map((f) => `${f}?v=${VERSION}`)
];

// When this fails, the browser tries again on the next visit.
async function fetchChecked(url) {
  const res = await fetch(url, { cache: 'reload' });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const want = HASHES && HASHES[url === './' ? 'index.html' : url.split('?')[0]];
  if (want) {
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer()));
    if ([...sum].map((b) => b.toString(16).padStart(2, '0')).join('') !== want) throw new Error(`${url} is not from ${VERSION}`);
  }
  return res;
}

self.addEventListener('install', (event) => {
  // No skipWaiting() here: the page decides when to switch, see "PWA" in app.js.
  event.waitUntil((async () => {
    const files = await Promise.all(PRECACHE.map(async (url) => [url, await fetchChecked(url)]));
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(files.map(([url, res]) => cache.put(url, res)));
  })());
});

// SKIP_WAITING: the user pressed Refresh. SKIP_WAITING_IF_ALONE: the page
// already runs this release and asks quietly. Pages before 1.16.4 reload when
// a worker takes over, which would lose the photos open in another tab.
self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'SKIP_WAITING_IF_ALONE') {
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((windows) => { if (windows.length < 2) return self.skipWaiting(); }));
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('phototools-shell-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only handle same-origin GETs. Cross-origin fonts / fetches pass through.
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const versioned = url.searchParams.has('v');
  const isNavigation = req.mode === 'navigate' || req.destination === 'document';

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    const fromNetwork = () => fetch(req, { cache: 'reload' }).then((res) => {
      if (!versioned && !isNavigation && res.status === 200 && res.type === 'basic') {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    });

    if (isNavigation || DEV) {
      try { return await fromNetwork(); } catch { /* offline */ }
    }
    let cached = await cache.match(req);
    if (!cached && isNavigation) cached = await cache.match('index.html');
    if (cached) {
      if (!isNavigation && !DEV && !versioned) fromNetwork().catch(() => {});
      return cached;
    }
    try { return await fromNetwork(); }
    catch { return new Response('Offline and not in cache', { status: 503, statusText: 'Offline' }); }
  })());
});
