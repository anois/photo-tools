# Architecture

This document is for a curious developer who wants to understand how the engine works, the cfg / look / share-link data model, the frame and caption-template systems, and how to extend any of them in a fork. Internal Claude-Code maintenance conventions live in [`CLAUDE.md`](../CLAUDE.md) at the repo root — that file is dense and optimized for AI sessions iterating on the project; this one is optimized for a human reading sideways.

## High-level shape

photo-tools is a pure-frontend single-page app — no backend at runtime. Every pixel operation happens in the browser via Canvas2D / `OffscreenCanvas`, EXIF parsing via [exifr](https://github.com/MikeKovarik/exifr), EXIF writeback via [piexifjs](https://github.com/hMatoba/piexifjs), batch packaging via [JSZip](https://stuk.github.io/jszip/). HEIC and S3 cloud are lazy-loaded — non-users pay zero bytes.

```
┌──────────────────────────────── browser tab ────────────────────────────────┐
│                                                                              │
│  HTML index → <script> vendored libs (exifr, piexif, jszip)                  │
│             → <script> shared/render.js   (layout + caption SVG + helpers)   │
│             → <script> frames/<name>.js   (8× one per style; self-register)  │
│             → <script> exifio.js          (parse + write JPEG EXIF)          │
│             → <script> heic.js            (lazy libheif-js shim — HEIC→JPEG) │
│             → <script> clientRender.js    (Canvas pipeline; preview + final) │
│             → <script> exporter.js        (single + batch + ZIP + download)  │
│             → <script> cloudS3.js         (lazy aws4fetch shim — S3 gallery) │
│             → <script> progressModal.js   (<dialog> controller)              │
│             → <script> shareSheet.js      (phone: share / save to Photos)    │
│             → <script> history.js         (undo / redo)                      │
│             → <script> ui/knobs.js        (panel rows built from schemas)    │
│             → <script> ui/toast.js        (messages on the photo)            │
│             → <script> ui/panel.js        (pages, menus, keys, Back)         │
│             → <script> ui/stage-crop.js   (crop and rotation on the stage)   │
│             → <script> ui/stage-seal.js   (the sticker on the stage)         │
│             → <script> ui/stage-margins.js (margins pulled on the stage)     │
│             → <script> ui/stage-parts.js  (what a press on it has hit)       │
│             → <script> app.js             (UI wiring + per-photo cfg state)  │
│                                                                              │
│  Static fetched at boot: logos.json (~57KB), fonts.css (~150KB base64)       │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

`npm run dev` is just `serve public/`. There is no build step at runtime — vendored libraries (`exifr`, `piexifjs`, `JSZip`, `aws4fetch`, `libheif-js`) sit under `public/vendor/` and load as plain `<script>` tags. The two Node helpers in `scripts/` (`build-logos`, `build-fonts`) are one-shot authoring tools, not a runtime pipeline.

## Render pipeline

`compose(canvas, args)` in [`public/clientRender.js`](../public/clientRender.js) is the single core. It draws, onto one Canvas2D context: background → shadow → photo or collage cells → frame `fx` hook → caption → top badge → frame `decorate` hook → sticker. Two thin entry points share it:

| Entry | Canvas | Use |
|-------|--------|-----|
| `renderPreview(canvas, args)` | the visible `<canvas>` (`customScale=0.5`, more on a large stage) | live UI preview while the user adjusts sliders |
| `renderFinal(args)` | a new canvas at `quality` scale | full-resolution export, returns a Blob |

Batch export (all photos, or those selected in the roll) goes off the main thread via a Worker pool ([`public/worker.js`](../public/worker.js)); it imports the same `clientRender.js`, so batch and preview share one `compose()`. Pool size = two or three workers (`max(2, min(3, hardwareConcurrency - 1))`), never more than there are photos. Workers cannot decode SVG, so they ask the main thread to rasterize captions, badges and SVG stickers. A job that fails in a worker is redone on the main thread, which is also the path used when `new Worker()` throws.

Browser GPU does the heavy lifting:

- `createImageBitmap(file, { imageOrientation: 'from-image' })` decodes + applies EXIF Orientation on the GPU
- `ctx.filter = 'blur(Npx) saturate(...) brightness(...)'` is GPU-composited (not in Safari and not on very large papers, see below)
- `ctx.shadowBlur` for the floating-card shadow under the rounded foreground is GPU
- `canvas.toBlob('image/jpeg', q)` / `OffscreenCanvas.convertToBlob` for encoding

Captions are rendered as SVG (via `R.buildCaptionSvg`), rasterized on the main thread through an `<img>` and drawn with `drawImage`. Preview, single export and batch export share the same markup — one source of truth in [`public/shared/render.js`](../public/shared/render.js).

### Safari

WebKit, and so every browser on an iPhone, has no `ctx.filter`. There `drawWithoutFilter()` in `clientRender.js` makes the frosted background: it draws the picture small, in whole halvings of the photo so that fine patterns leave no stripes, blurs it in JavaScript, applies saturation and brightness as CSS defines them, and enlarges the result. The preview, the export and the workers use the same code, and the picture matches Chrome's within a few levels out of 255. Chrome takes the same path where a paper is too large for the graphics chip, because its filter then draws nothing. Safari also makes pictures smaller without averaging, which adds noise, so photos are drawn with `R.drawSmall()`, which halves them step by step first. An iPhone canvas holds at most 8192 × 8192 pixels, so an export in "original" quality stops at 66 megapixels in Safari.

`npm run test:webkit` draws all frames and caption styles in WebKit and compares them with Chrome. It needs macOS with the Xcode command line tools and is skipped elsewhere.

### Caches (preview hot path)

Three caches keep preview cheap when switching photos or dragging sliders. All in `clientRender.js`. Bypassed on the export path because full-resolution renders are rare and would just bloat memory.

| Cache | Key | Stores | Hits when |
|---|---|---|---|
| `bitmapCache` (WeakMap) | source `File` | `ImageBitmap` in preview size | re-select same photo |
| `bgCache` (LRU, max 6) | `File + canvas dim + bg params` | bg-only `ImageBitmap` (post-blur, pre-fg) | switching back to a photo with same frame/aspect/padding |
| `captionCache` (LRU, max 20) | `normExif + layout zone + template + textStyle + showFields` | rasterized caption `<img>` | tweaking non-caption params on the same photo |

Plus two main-thread niceties: **eager prefetch** (`mergeFiles()` fires `loadBitmap()` + `uploadForExif()` immediately for newly-imported files, so by the time the user clicks/keys to that photo, decode + EXIF parse are usually done), and **rAF debounce** (`requestRender()` collapses a burst of slider input into one render per frame).

## cfg / LOOK / share-link data model

Each `state.files[i]` carries its own complete `cfg` object — frame · aspect · template · padding · **paddingTop/Right/Bottom/Left** (1.1+ per-edge overrides) · captionHeight · bg* · shadow* · radiusOverride · captionSide · captionForceOverlay · captionOverlayTextLift · topTemplate · the knobs of every frame · frameless · showFields · customLogo · customBg · collage · rotation · crop · exifOverride. Only `format` and `quality` are global (apply to a whole batch uniformly).

Switching the active photo in the roll or with J/K re-syncs **all** controls to that photo's cfg via `syncControlsFromCfg(cfg)`. Editing any control writes through to `activeCfg()` only — other photos are unaffected. The roll menu copies the look or the typed photo info to the selected photos or to all others; of the photo info only the fields that were typed, so the others keep theirs. Newly imported photos take the look of the active photo (or `state.draftCfg` if nothing is loaded), but nothing that was done to that photo alone: no crop, rotation, collage, typed photo info or margin of a single side that was set by hand. Their ratio is the one chosen last, by a press or with a look. A pressed one is remembered in `localStorage['phototools.ratio']` for the next visit; until then it is `fit`.

### Ratio and margins

`cfg.aspect` is `'fit'` ("Match photo") or a `"W:H"` token.

- With `fit` the paper follows the photo: `fitLayout()` in `shared/render.js` gives every photo the same area in its own shape and adds the four margins around it. A margin is exactly what is set, or the room its caption, badge or pattern needs while it is not set by hand. `frame.fit` says what a frame's pattern takes of a margin.
- With a fixed ratio `computeLayout()` fits the photo into the paper, and the margins are the least there is.

`R.margins(cfg, normExif)` gives the four margins for both, in base-1440 px. The sliders use the same function. `cfg.frameless` wins over the ratio: the canvas is then the photo itself.

A look without an `aspect`, from an old link for example, still means 9:16.

### On the picture

A press on the stage goes to `partAt()` in [`public/ui/stage-parts.js`](../public/ui/stage-parts.js), which works out from the layout alone whether it hit the sticker, the caption, the badge, a collage photo, the photo or the paper. `pressPart()` in `app.js` then opens the settings of that part.

[`public/ui/stage-margins.js`](../public/ui/stage-margins.js) puts a bar on each edge of the photo that can be pulled. The margin that brings the photo's edge under the pointer is found by halving the range over `R.buildLayout()`, so it is right for every ratio, frame and caption. A pull that stops at the default writes `null`.

### Crop and rotation

`cfg.rotation` is in degrees clockwise. `cfg.crop` is `null` or `{ x, y, w, h }` in 0–1, measured in `R.inscribedSafeArea(bitmap, rotation)`: the largest upright rectangle inside the rotated photo. Both are set on the stage by [`public/ui/stage-crop.js`](../public/ui/stage-crop.js), and both belong to one photo: looks leave them alone, also when they are copied to other photos. Straightening is always computed from the crop as it was before, which is kept per photo while the app is open, so 0° gives it back exactly.

### Sticker

`cfg.customLogo` is `null` or `{ data, type, cx, cy, scale, rotation, flipH, blend, opacity }`: one SVG or PNG, drawn last. `cx` and `cy` are its middle and `scale` its width, all as fractions of the whole canvas, so it may also lie on the frame. There is one sticker for all photos: every change, also a saved look that brings one, is written to each of them, to the draft and to `localStorage`. It is moved, sized and turned on the photo by [`public/ui/stage-seal.js`](../public/ui/stage-seal.js).

### LOOK_KEYS and presets

`LOOK_KEYS` in [`public/app.js`](../public/app.js) is the canonical list of cfg fields that travel into a preset / share-link. Saving a LOOK takes a snapshot:

```js
{
  v: 1,
  aspect, frame, template, padding, captionHeight,      // aspect: 'fit' or "W:H"
  paddingTop, paddingRight, paddingBottom, paddingLeft,  // 1.1+, null = follow `padding`
  bgBlur, bgBrightness, bgSaturation,
  shadowBlur, shadowOffsetY, shadowOpacity,
  radiusOverride, captionSide, captionForceOverlay, captionOverlayTextLift,
  topTemplate, frameless, tornJitter, filmMfAge, …      // and all other knobs of the frames
  showFields,
  customLogo?  // local presets only; share codes strip this
}
```

Two storage paths:

| Storage | Where | Includes `customLogo`? | Use |
|---|---|---|---|
| Named local presets | `localStorage['phototools.presets']` | yes | long-term personal library |
| Share code | URL hash `#p=<base64url-encoded-JSON>` | no | one-shot link to a friend |

Schema v:1 stays additive — new fields are introduced without bumping `v`. A field that an old preset or share-code doesn't carry takes the frame's default on apply. The version bumps only when an existing field's *meaning* changes.

Applying a preset writes to the shown photo, to all photos that were not edited on their own, and to `state.draftCfg` so future imports inherit. Every photo remembers what it last got together with others (`entry.look.given`); if its look differs from that, it was edited on its own, is skipped, and the message says so. The switch "This photo only" limits a look to the shown photo.

`applyHashPresetIfPresent()` runs once after `loadBundle()` — decodes `#p=…`, applies it, then `history.replaceState`s the hash away so a refresh doesn't reapply.

### Factory presets

`FACTORY_PRESETS` (also in `app.js`) is a curated array of seed looks — read-only, never written to localStorage, shown as tiles at the top of the looks page, each with a preview of the user's own photo. Each entry uses the same v:1 schema as user presets, so the same `applyPresetToCfg` code path handles both.

**Design rule**: every parameter a seed touches must also be reachable from the UI. If a seed needs a knob a user can't dial themselves, expose the knob first (slider / toggle / picker), then add the seed. Otherwise the user can't fork the preset, and we've shipped a skin instead of an engine showcase.

## Frame system

Each frame style is a single self-contained file under [`public/frames/`](../public/frames/). It runs an IIFE on load and calls `R.registerFrame(name, definition)` to slot itself into the shared `FRAMES` registry. `shared/render.js` only holds the empty registry + `resolveFrame(name)` lookup — no frame data.

The 8 shipped frames sit in 5 families:

| Family | Frame | Look |
|---|---|---|
| Editorial | `frosted-noir` | blurred-self background, strong dim, light text |
| Gallery | `gallery-white` | solid `#f4f3ee`, dark text, passe-partout double thin lines |
| Instant | `instax` | solid `#fffdf6`, dark text, instant-print bottom slab |
| Instant | `torn` | solid `#f4ecd6`, procedural jagged silhouette + dark hairline along the tear |
| Film | `film-35` | solid `#100c08`, sprocket-hole rows top+bottom + cream "BRAND · ISOT · DX" edge print + EXIF-day frame number |
| Film | `film-mf` | solid `#e8d7ab` (aged amber fiber paper), aged gelatin-silver-print decorate baked in (sepia tint, diagonal partial fade, corner vignette, 18 deterministic foxing spots) |
| Film | `slide-mount` | solid `#e6dac0` cream cardstock with pebbled-leather pattern + deep-wine outer border + recessed photo aperture with embossed caption |
| Print | `halftone` | the photo itself screened into two inks; no caption |

A frame definition is `{ bg, textStyle, layout, shadowDefault, cfg?, fit?, minPadding?, decorate?, clipPath?, fx? }`. Fields:

- `bg.type` is `'frosted'` (blur the photo itself as background) or `'solid'` (solid color). For frosted, blur / brightness / saturation / darken / grain are all cfg-overrideable.
- `textStyle` is `'light'` or `'dark'` — picks default caption text color.
- `layout` carries asymmetric layout options: `topPaddingBoost` / `bottomPaddingBoost` (vertical extension), `extraRightInset` (carves a strip out of the right for editorial layouts), `captionPrefer: 'right' | 'left' | 'top'` (tried before the default bottom-first order; normally set by `cfg.captionSide`).
- `shadowDefault` is the drop-shadow tuple under the rounded foreground photo. cfg can override per photo.
- `decorate(ctx, layout, args)` is an optional post-caption hook for frame-specific decoration: gallery passe-partout, film sprocket holes, film-mf aging, slide-mount leather + bevel. Runs in worker context too (no DOM), so it uses ctx primitives only + `R.pathRoundRect` for rounded-rect paths.
- `clipPath` reshapes the outline of the photo (`torn`), `fx(ctx, layout, args)` rewrites its pixels (`halftone`). Both run in workers too.
- `cfg` declares the knobs of the frame: kind, range, default and format. The panel builds their controls from it, and they become part of looks and links by themselves.
- `fit: { add, band }` is what the pattern takes of the margins when the paper follows the photo.
- `minPadding` is the room the pattern needs; the Edit tab says so when a margin is smaller, but does not stop anyone. `patternOnTop: true` takes "above" from the caption, `noCaption: true` the whole caption.

### Render parameter resolution

`R.resolveRenderParams(frame, cfg)` is the single fallback ladder for render parameters. Returns the background, the shadow and one group per frame with knobs, all with concrete values. Renderers never re-implement `cfg.X ?? frame.X ?? hardcoded` themselves.

A change of frame starts from that frame's defaults; the values a photo had with a frame come back with it as long as the app is open. Some of the fields and their ranges (`null` = as the frame has it):

- `bgBlur` (0–120) / `bgBrightness` (0.5–1.2) / `bgSaturation` (0.5–1.6) — only for `frame.bg.type === 'frosted'`.
- `shadowBlur` (0–160) / `shadowOffsetY` (0–80) / `shadowOpacity` (0–0.8) — for any frame.
- `radiusOverride` (0–72, or `null`) — overrides the frame's default corner radius.
- `captionSide` (`'top' | 'left' | 'right'`, or `null`) — the side the caption is put on if it fits there; `null` = below, or wherever there is room.
- `captionForceOverlay` (boolean) — short-circuits `computeCaptionZone` to overlay regardless of available padding.
- `captionOverlayTextLift` (0–120) — when overlay is on, floats the text up within the gradient.
- `tornJitter` / `tornStep` / `tornEdgeOpacity` — `torn` frame's procedural-tear knobs.
- `filmMfAge` (0–1, or `null`) — `film-mf` vintage-aging composite scalar.
- `paddingTop` / `paddingRight` / `paddingBottom` / `paddingLeft` (0–300, or `null`) — per-edge padding overrides (1.1+, set with the margin sliders in the Edit tab or by pulling the photo's edge; a caption can need more than 300 with `fit`). When non-null, the override WINS on that edge. With a fixed ratio that means the frame's `topPaddingBoost` / `bottomPaddingBoost` and aspect's `bottomPaddingBias` are bypassed for that edge alone.

## Caption template system

Templates are organized into 4 grammars. The grammar tells you the role the caption metadata plays in the composition:

| Grammar | Templates | Role |
|---|---|---|
| **Spec** | `minimal-text` · `tech-stack` · `spec-grid` · `spec-rail` | Camera spec readout — brand · model · focal · aperture · shutter · ISO |
| **Brand** | `brand-logo` · `brand-right` | Brand-logo + model + spec, two-column with a divider |
| **Editorial** | `wordmark` · `headline` | Oversized brand mark, big GPS+date hero line |
| **Stamp** | `date-lens` · `slate` · `passport` | Minimal stamp variants — single line, OSD field grid, postmark (`passport` is no longer offered, but looks that use it still work) |

Templates are functions in `public/shared/render.js`, registered in the `TEMPLATES` map. They draw into a local coordinate system where `layout.W × layout.H` is the caption zone; the outer wrapper handles translate/rotate (caption can sit on any side of the foreground).

### Caption auto-placement

With a fixed ratio, `computeCaptionZone` picks the caption location based on available space around the foreground. Priority order:

| Placement | When | Rotation | Visual |
|---|---|---|---|
| `top` | only when chosen (`captionSide: 'top'`) AND the top gap is large enough | 0° | caption above the photo |
| `bottom` | bottom gap ≥ ~70·scale | 0° | traditional below-photo caption |
| `right` | right gap ≥ ~40·scale | −90° | vertical caption reading bottom→top on the right edge |
| `left` | left gap ≥ ~40·scale | +90° | vertical caption on the left edge |
| `overlay` | otherwise (tight padding) | 0° | semi-transparent gradient strip overlaid on bottom of photo; text forced to white |

`top` is opt-in only — never auto-routes. Frames like `film-35` / `instax` / `slide-mount` reserve their top padding for sprockets / edge prints / brand stamps via their `decorate` hook, and the auto-router would happily squat captions on top of those decorations. `cfg.captionSide` is tried first; a side without room falls back to the order above. A frame with `patternOnTop: true` does not offer "above".

With `fit` there is nothing to search for: the margin on the caption's side is made wide enough for it. Only when that side is set very narrow by hand does the caption shrink and then go onto the photo.

## EXIF round-trip

`canvas.toBlob('image/jpeg')` strips all metadata. To preserve the source photo's Make / Model / focal / aperture / shutter / ISO / lens / date / GPS in the export, [`public/exifio.js`](../public/exifio.js) does:

1. `FileReader.readAsBinaryString(sourceFile)` → Latin-1 string of the original JPEG
2. `piexif.load(srcBin)` → EXIF object (drops `1st` / `thumbnail` since the original thumb refers to the un-framed image)
3. **Reset `0th[Orientation] = 1`** — `createImageBitmap` already baked the orientation into the rendered pixels; re-injecting the source's tag would double-rotate
4. If `cfg.exif.latitude` and `cfg.exif.longitude` are both present, replace the GPS IFD via `piexif.GPSHelper.degToDmsRational` + N/S/E/W refs
5. `piexif.dump(exifObj)` → EXIF segment binary string
6. `piexif.insert(exifBin, outputBin)` → JPEG with EXIF segment spliced in front of the SOI

PNG output skips this — browsers don't write EXIF chunks for PNG, and piexifjs is JPEG-only.

## HEIC import

HEIC arrives only via the import path. `mergeFiles()` checks `HeicTools.isHeic(file)` and on a hit awaits `HeicTools.transcode(file)` before probing the bitmap.

`HeicTools.transcode()`:

1. Lazy-loads `public/vendor/libheif-bundle.js` (~1.2 MB) by injecting a `<script>` tag on first call. Its global `libheif` is a factory: `libheif()` returns the module
2. `decoder.decode(arrayBuffer)` returns an array of HeifImage; the first is the primary. One decoder serves all photos, because `decode()` frees the previous one's memory
3. `image.display({ data, width, height }, cb)` fills an RGBA `Uint8ClampedArray`, already upright. iPhones store Display P3, so the `ImageData` gets the colour space named in the ICC profile
4. Paint into a Canvas2D / OffscreenCanvas, encode as JPEG at 0.95 quality
5. Wrap the Blob in a fresh `File({ type: 'image/jpeg', lastModified })` with `.heic` swapped to `.jpg`

Photos are converted one at a time: each takes ~100 MB meanwhile.

The original HEIC `File` stays on `entry.heicSource` so `uploadForExif` can feed it to exifr (exifr handles HEIC natively). Everything downstream (loadBitmap, worker render jobs, Exporter, EXIF reattach) only ever sees standard JPEG — no other module needs HEIC awareness.

Right after transcode, `mergeFiles` calls `ExifIO.injectExifFromHeic(originalHeic, transcodedJpeg)`, which uses exifr to parse the HEIC's metadata and translates the curated tag set into a piexif IFD object, then `piexif.insert`s it as an APP1 segment into the JPEG. From that point on the JPEG's EXIF is identical to a native-JPEG source's.

The lazy load means non-HEIC users never download the wasm bundle.

## PWA / offline

The app is installable to home screen and runs offline after the first visit. Two pieces:

- [`public/manifest.json`](../public/manifest.json) declares app metadata (name, icons, theme color, standalone display). Uses `.json` extension deliberately — Aliyun OSS's default MIME map doesn't include `.webmanifest`
- [`public/service-worker.js`](../public/service-worker.js) serves pages network-first and the app's scripts and stylesheets cache-first. Their URLs carry the release number (`app.js?v=2.2.0`), so an update always loads as a whole. On localhost everything is network-first.

Precached: every script and stylesheet the page loads, `fonts.css`, `logos.json`, `logo.svg`, the manifest and the changelog. Not precached: `vendor/libheif-bundle.js` (~1.2 MB) and `vendor/aws4fetch.js`, which are cached on first use.

`npm run set-version <x.y.z>` writes the release number to every place that needs it; a change that ships without a new number does not reach returning users.

A page opened after a deploy already runs the new release. One that was open before shows the `#update-banner` ("New version available · Refresh") and reloads only when asked.

## Cloud module (S3-compatible)

[`public/cloudS3.js`](../public/cloudS3.js) is an optional branch — upload the roll to a user-owned S3-compatible bucket, share via a credential-bearing URL hash, let recipients pull thumbnails + originals back into their roll. Pure-frontend: every PUT / GET / LIST is browser-signed via SigV4 (vendored [aws4fetch](https://github.com/mhart/aws4fetch), ~12 KB, loaded when the gallery is first opened). Three providers handled (AWS S3, Cloudflare R2 — uses `auto` as signing region, Aliyun OSS — auto-strips `oss-` prefix from region).

Storage layout in the bucket:

```
<prefix>/<filename>                  ← original (what mergeFiles() will receive)
<prefix>/_thumbs/<filename>.jpg      ← 480px JPEG q=0.7 thumbnail
```

The cloud gallery is a dialog that works like a file picker. It lists `<prefix>/` and shows the originals that have a thumbnail — thumbnail blob URLs populate as GETs resolve. A press selects a photo. "Import selected" GETs each original, wraps in a fresh `File` (with `lastModified` stamped to `Date.now()` so a re-load doesn't dedup against a same-name local file), and imports them. An upload never replaces another photo: it is stored as `name_2.jpg` when a file of another size has its name already. "Download original" saves a single one as it was uploaded.

Share URL semantics — `#s3=<base64url(JSON)>` bundles the full config object including read/write credentials. The app says so when the link is copied. Recipients: `applyHashS3IfPresent()` at boot decodes → writes to localStorage → strips the hash → opens the gallery.

The most common failure mode is CORS misconfiguration on the bucket (browser fetch can't tell CORS failure from network failure — both surface as `TypeError: Failed to fetch`). The guide in the settings ("How to set it up") has the rules for each provider to copy, and errors come as one plain sentence: wrong keys, no such bucket, or a bucket that does not answer this page.

## Extending — adding new content in a fork

### Add a frame style

1. Create `public/frames/<slug>.js` — an IIFE that calls `PhotoRender.registerFrame('<slug>', { bg, textStyle, layout, shadowDefault, cfg })`. Copy any existing file under that directory as a starting point.
2. Add a `<script src="frames/<slug>.js">` tag to `public/index.html`, immediately after the existing frame scripts and before `exifio.js`.
3. Add the same path to the list in `worker.js` and to `VERSIONED` in `service-worker.js`, then run `npm run set-version <next version>`.
4. Add `<script src="public/frames/<slug>.js">` to `smoke.html` so the regression page can render fixtures using the new frame.
5. Add a `frame.styles.<slug>` entry to both locales in `public/i18n.js`. The tile in the Edit tab is built from the registry, and shows the user's own photo. Knobs declared in the frame's `cfg` get their controls by themselves (see the top of `public/ui/knobs.js`); they only need `frame.<key>` labels.

### Add a caption template

1. Write a function inside `public/shared/render.js` and register it in the `TEMPLATES` map.
2. Add its name to `TEMPLATES` in `public/app.js`, which builds the tiles.
3. Add a `caption.templates.<key>` entry to both locales in `public/i18n.js`.

### Add an aspect ratio

`fit` is no `"W:H"`: code that splits the token must ask for it first. For a one-off / experimental ratio, end users can use the **Custom** button in `#aspect-seg` (writes a literal `"W:H"` token into `cfg.aspect`; `R.resolveAspectPreset(token)` synthesizes the layout on the fly). No code change needed.

To promote a ratio into the seg as a first-class preset with tuned layout constants:

1. Extend `BASE_PRESETS` in `public/shared/render.js` with hand-tuned `bottomCaptionH` / `fgYOffset` / `bottomPaddingBias` for that ratio.
2. Add a `<button data-val="W:H">` to `#aspect-seg` in `public/index.html`, before the Custom button.

### Add a brand logo

1. Drop a well-formed SVG into `public/logos/<brand-slug>.svg` (multi-color Wikimedia-style preferred; single-color simple-icons-style works).
2. `npm run build-logos` to rebuild `public/logos.json`.
3. Refresh browser.
4. If EXIF `Make` doesn't directly match the slug, add an entry to `ALIASES` in `public/shared/render.js`.

### Add a toggleable caption field

1. Seed the default in `defaultCfg().showFields` in `public/app.js`.
2. Respect it in any template that references it (use the `on(show, key)` helper in `public/shared/render.js`).
3. Add `[key in showFields, key in exifOverride]` to `INFO_FIELDS` in `public/app.js`, which builds the row with its switch and field.
4. Add `caption.fields.<key>` to both locales in `public/i18n.js`.

### Add a translatable string

Put the key in *both* `zh-CN` and `en` blocks of `DICT` in `public/i18n.js`. Static markup uses `data-i18n="..."`; runtime code calls `T('key', vars)`. `npm run test:e2e` fails if a key is missing in one language, unknown or unused. Don't add literal Chinese or English copy anywhere outside `i18n.js` — that's the convention. Keep keys grouped by section (`status.*`, `frame.*`, `caption.fields.*`, …).
