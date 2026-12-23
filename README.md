<div align="center">

<img src="public/logo.svg" width="88" alt="photo-tools logo" />

# photo-tools

**Camera-real finishing aesthetics for your photos.**

Pick a look · change anything beside the photo · share it as a link. 100% in the browser.

<p>
<a href="https://anois.github.io/photo-tools/"><img src="https://img.shields.io/badge/launch_app-anois.github.io%2Fphoto--tools-e5493a?style=for-the-badge" alt="Launch app" /></a>
</p>

<sub>
<a href="https://photo-tools.oss-cn-hangzhou.aliyuncs.com/">CN mirror</a> ·
<a href="public/CHANGELOG.md">Changelog</a> ·
<a href="LICENSE">MIT</a> ·
<a href="README.zh-CN.md">中文</a>
</sub>

</div>

---

photo-tools is a photo-finishing engine that lives entirely in your browser. Drop in a photo (JPEG / PNG / HEIC), pick one of eight finishing aesthetics — silver darkroom print, mounted Kodachrome slide, 35mm negative with sprocket holes, torn paper edge, frosted-glass card, gallery passe-partout, instant print, two-ink halftone — then either keep the look as it is or change every parameter yourself in the panel beside the photo. A look is just a JSON snapshot, so you can save your own and share it as a `#p=...` link. If you want, photos can go to and come from your own S3 / R2 / OSS bucket. Nothing leaves your device unless you ask it to.

## 8 finishing aesthetics, one engine

These are not skins. Each one is a tuned starting point — every render parameter (frame · caption style · margins · corners · caption position · top badge · grain · shadow · …) is reachable from the panel and can be saved in a look of your own.

<table>
  <tr>
    <td width="20%" align="center"><img src="data/samples/01-film-mf_preview.jpg" alt="film-mf · slate template" /></td>
    <td width="20%" align="center"><img src="data/samples/02-slide-mount_preview.jpg" alt="slide-mount · date-lens template" /></td>
    <td width="20%" align="center"><img src="data/samples/03-film-35_preview.jpg" alt="film-35 · wordmark template" /></td>
    <td width="20%" align="center"><img src="data/samples/04-torn_preview.jpg" alt="torn · brand and model as top badge" /></td>
    <td width="20%" align="center"><img src="data/samples/05-frosted-noir_preview.jpg" alt="frosted-noir · brand-logo template" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>📽 Silver print</b><br/><code>film-mf</code> · slate</sub></td>
    <td align="center"><sub><b>🎞 Slide mount</b><br/><code>slide-mount</code> · date-lens</sub></td>
    <td align="center"><sub><b>🎞 35mm film</b><br/><code>film-35</code> · wordmark</sub></td>
    <td align="center"><sub><b>📜 Torn paper</b><br/><code>torn</code> · brand-model</sub></td>
    <td align="center"><sub><b>✨ Frosted noir</b><br/><code>frosted-noir</code> · brand-logo</sub></td>
  </tr>
</table>

<sub>Above are 720px previews. Full-resolution outputs sit under <a href="data/samples/"><code>data/samples/</code></a>.</sub>

## The 30-second loop

1. **Drop a photo anywhere on the window.** EXIF is read automatically. HEIC is converted in the browser (libheif, loaded only when needed), so iPhone photos work without converting them first. Until you choose another ratio, a new photo gets paper of its own shape: the photo plus four margins, upright or landscape.
2. **Pick a look.** The looks page opens by itself and previews each one on your own photo. Six tuned looks ship with the app, the ones you saved are listed below them, and a friend's `#p=` link can be pasted there. A look goes to the whole roll, except photos you edited on their own. The built-in looks bring their own ratio; **Match photo** in the Edit tab gives you the paper in the photo's shape again. Every step can be undone with ⌘Z, also removing a photo.
3. **Export.** One page for quality, format and photo info. One photo → JPEG / PNG; several → a ZIP, rendered in web workers. EXIF is kept (make / model / focal length / aperture / shutter / ISO / lens / date / location); you can also leave out the location or everything.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-desktop-main.png" alt="The main window with a landscape photo in the silver print frame" /></td>
    <td width="50%"><img src="docs/screenshots/02-desktop-looks.png" alt="The looks page with previews of the photo" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Roll, photo and panel side by side, here with paper that matches the photo</sub></td>
    <td align="center"><sub>The looks page: every look on your own photo</sub></td>
  </tr>
</table>

## The panel — looks are seeds, not skins

This is an **engine plus a library of looks**, not a fixed set of frames with a few sliders. When a look isn't quite right for your photo, everything the engine can do is beside the photo (below it on an upright phone or tablet) and never covers it, in four tabs:

- **Edit** — frames as previews of your own photo, crop, a ratio or paper that matches the photo, margins for all sides or each one, corners, shadow, and what belongs to the frame: tear depth and edge, the age of the print, film holes, inks and dots, a background image.
- **Caption** — ten styles previewed with the photo's own info, on any side of the photo or on it, a badge at the top, and every line of the photo info to switch on or correct.
- **Stickers** — an SVG or PNG of yours, dragged, sized and turned right on the photo or its frame, with opacity, flip and blend modes.
- **Collage** — two to four photos in one frame.

Whatever you change can be saved as a new look, shared as a link, or copied to other photos.

You can also start from the picture. Press the caption, the top badge, a sticker or a collage photo, and the panel opens its settings. Pull an edge of the photo to change that margin: with a mouse right at the edge, on a touch screen by the white bars that a tap on the photo shows. With **Match photo** a margin is exactly what you set; with a fixed ratio it is the least there will be.

Hold a slider and the panel fades away, so that only the photo and the value are left. On a touch screen a slider moves only when your finger goes sideways; up and down scrolls the panel. Hold ◐ to see the photo as it was when you opened it. Press ◫ to see the last slider at four values side by side, and tap the one you like.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-desktop-caption.png" alt="The Caption tab with an instant print" /></td>
    <td width="50%"><img src="docs/screenshots/04-desktop-lightsdown.png" alt="Dragging a slider: the panel has faded away" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Caption styles, previewed with the photo's own info</sub></td>
    <td align="center"><sub>Hold a slider and only the photo and the value are left</sub></td>
  </tr>
</table>

## Crop and straighten on the photo

There is no separate window for cropping: press Crop, double-click the photo or press `C`. The crop frame stands still in the middle and the photo moves behind it: drag to move, pinch or scroll to zoom, pull a corner to change the shape. Lock one of five common ratios, the ratio of the paper if it has a fixed one, or your own. What is about to be cut off stays visible, only darker. The slider straightens by almost 45° either way, two buttons turn by 90°, and the crop keeps its shape meanwhile. Go back to 0° and you get back exactly what you had. Every gesture is one step of undo, and the original file is never changed.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/07-crop.png" alt="Cropping to 3:4, the outside is dimmed" /></td>
    <td width="50%"><img src="docs/screenshots/08-crop-angle.png" alt="Straightening by 10.5 degrees" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Crop: the photo moves behind the frame</sub></td>
    <td align="center"><sub>Straighten: the crop keeps its shape</sub></td>
  </tr>
</table>

## Share a link, not a file

A look is a JSON snapshot written into a link. Copy the `#p=<code>` link and send it as a message; the app applies it when the link is opened. To share *photos*, connect a storage bucket of your own (AWS S3 / Cloudflare R2 / Aliyun OSS): upload the roll, copy a `#s3=<code>` link, and whoever opens it can pick photos from your cloud gallery, import them, or download an original. That link contains the keys of the bucket, and the app says so when you copy it. Requests are signed in the browser (aws4fetch, ~12 KB, loaded when the gallery is first opened), with no server in between.

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/05-mobile-main.png" alt="The app on an upright phone, with bars on the edges of the photo" width="300" /></td>
    <td width="50%" align="center"><img src="docs/screenshots/06-mobile-looks.png" alt="The looks page on an upright phone" width="300" /></td>
  </tr>
  <tr>
    <td align="center"><sub>On a phone the panel is below the photo; tap the photo to pull its margins</sub></td>
    <td align="center"><sub>Looks on a phone</sub></td>
  </tr>
</table>

## What's inside the toolkit

| Axis | What's there |
|---|---|
| **Frames** | 8 hand-tuned styles in 5 families — Editorial (`frosted-noir`) · Gallery (`gallery-white`) · Instant (`instax` · `torn`) · Film (`film-35` · `film-mf` · `slide-mount`) · Print (`halftone`, two inks with seven settings) · or no frame at all |
| **Captions** | 10 styles in 4 families — Spec (`minimal-text` · `tech-stack` · `spec-grid` · `spec-rail`) · Brand (`brand-logo` · `brand-right`) · Editorial (`wordmark` · `headline`) · Stamp (`date-lens` · `slate`) · below, above, left, right or on the photo |
| **Engine** | Every render parameter is in the interface and can be saved in a look · six looks to start from · `#p=<code>` links |
| **Input** | JPEG / PNG / HEIC (libheif loaded on demand) · EXIF read automatically · lens name worked out from `LensInfo` when missing · every value can be corrected per photo |
| **Output** | One photo, the selected ones or all · JPEG / PNG · three qualities · on phones, share or save straight to Photos · EXIF kept, or without location, or removed |
| **Composition** | Paper that matches the photo, five fixed ratios or your own · margins per side, by slider or pulled on the photo · crop with fixed or own ratio · straighten and turn · collage of 2 / 3 / 4 photos · location read from the photo or pasted from a map app · applied while rendering, the original stays untouched |
| **Cloud** | Your own bucket (AWS S3 / Cloudflare R2 / Aliyun OSS), signed in the browser · `#s3=<code>` links · upload, import, download an original |
| **Platform** | Installable PWA · works offline · Chinese / English · undo and redo for every edit · brand logos for Fujifilm · Sony · Leica · Nikon · Canon · Apple · Xiaomi · OPPO · Vivo · DJI · … |
| **Surface** | The photo is never covered: panel beside it on desktop and in landscape, below it on upright phones and tablets · press a part of the picture to open its settings · keyboard shortcuts · swipe between photos, double-tap to zoom, sliders that stay put while you scroll · Back closes pages and warns before photos are lost |

## Run it locally

```bash
git clone https://github.com/anois/photo-tools.git
cd photo-tools
npm install
npm run build       # generates logos.json + fonts.css
npm run dev         # → http://localhost:3000
```

No transpilation, no bundler, no backend process — `serve` only serves static files.

- **Deeper architecture** (render pipeline, cfg / LOOK / share-link data model, frame & template systems, PWA cache layering, cloud module, plus step-by-step recipes for adding a frame / template / aspect / brand logo / translation in a fork) → [`docs/architecture.md`](docs/architecture.md)
- **Deployment** (GitHub Pages workflow, other static hosts, full Aliyun OSS China-mirror setup, custom domain) → [`docs/deploy.md`](docs/deploy.md)

## 🤖 Maintained by Claude Code

**Every commit in this repository is produced by a [Claude Code](https://claude.com/claude-code) session.** Code, frame definitions, render math, UI wiring, CSS, i18n strings, this README, the CHANGELOG, the deploy workflow — there is no human-authored line of code in the visible history, and there isn't supposed to be. This is the project's actual operating model, not a marketing flourish.

- **Human-initiated PRs are not part of the workflow.** Please don't open one — it won't be merged. The single committer identity for this repo is the Claude Code maintenance pipeline.
- **Input channel = [GitHub Issues](https://github.com/anois/photo-tools/issues/new).** Plain prose is fine; describe what you'd like in a few lines. Reasonable issues get pulled periodically, handed to a Claude Code session that implements + tests + writes the CHANGELOG bullet + opens the PR + (after the maintainer's local acceptance) merges + auto-deploys.
- **Auditable**: every shipped change shows up in [`public/CHANGELOG.md`](public/CHANGELOG.md). “What's new” in the ⋯ menu shows it inside the app, with a dot whenever there's a version you haven't seen yet. Commit history is the audit trail; PR descriptions document why each shipped.

## License

[MIT](LICENSE) for the code in this repository.

The repository additionally bundles third-party assets that retain their own licenses:

- **Inter** font subset — [SIL Open Font License 1.1](https://fonts.google.com/specimen/Inter)
- **Brand logo SVGs** (`public/logos/*.svg`) — sourced from Wikimedia Commons and [simple-icons](https://simpleicons.org/) (CC0). Trademarks remain with their respective owners; the logos are used here for the personal-use purpose of compositing photo metadata onto user-supplied images
- **Vendored libraries** retain their upstream licenses: exifr (MIT) · piexifjs (MIT) · JSZip (MIT/GPL) · libheif-js (LGPL) · aws4fetch (MIT)

This is a personal photo tool. Bundled third-party assets are used for personal photo compositions; no redistribution, no commercial product. Rendering quality and bug fixes take precedence over theoretical legal hedging.

---

<div align="center">
<sub><a href="https://github.com/anois/photo-tools">github.com/anois/photo-tools</a> · every line shipped by <a href="https://claude.com/claude-code">Claude Code</a></sub>
</div>
