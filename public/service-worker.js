/* photo-tools — service worker.
 *
 *   - Pages (`document`) → network first, so a returning user gets the latest
 *     deploy; the cached copy is for offline.
 *   - Files with a ?v= (every script and stylesheet the page loads) → cache
 *     first, never refreshed: another release means another URL. A page can
 *     therefore not end up with files of two releases.
 *   - Everything else → from the cache, refreshed in the background.
 *   - On localhost everything is network first: edits show up on reload.
 *   - Every fetch made here uses {cache: 'reload'}, so the browser's own HTTP
 *     cache can't hand over stale files that would then be stored as fresh.
 *   - vendor/libheif-bundle.js (~1.2MB) and Leaflet (~165KB) are not in the
 *     precache: most users never need them. They are cached on first use.
 *
 * VERSION is set by `npm run set-version`, together with the ?v= in index.html.
 */

const VERSION = '1.18.0';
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
  'geopicker.js',
  'clientRender.js',
  'exporter.js',
  'cloudS3.js',
  'progressModal.js',
  'shareSheet.js',
  'app.js',
  'worker.js'
];
const PRECACHE = [
  './', 'index.html', 'logo.svg', 'manifest.json', 'CHANGELOG.md',
  ...VERSIONED.map((f) => `${f}?v=${VERSION}`)
];

self.addEventListener('install', (event) => {
  // No skipWaiting() here: the page decides when to switch, see "PWA" in app.js.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))
    )
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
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

  const isNavigation = req.mode === 'navigate' || req.destination === 'document';

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Helper: fetch from origin (NOT browser HTTP cache) and put a copy
    // into the SW cache before returning. cache:'reload' is what makes
    // the SW the authoritative cache layer — without it, browser's HTTP
    // cache can hand the SW stale bytes that get re-cached as "fresh".
    const fromNetwork = () => fetch(req, { cache: 'reload' }).then((res) => {
      if (res && res.status === 200 && res.type === 'basic') {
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
      if (!isNavigation && !DEV && !url.searchParams.has('v')) fromNetwork().catch(() => {});
      return cached;
    }
    try { return await fromNetwork(); }
    catch { return new Response('Offline and not in cache', { status: 503, statusText: 'Offline' }); }
  })());
});
