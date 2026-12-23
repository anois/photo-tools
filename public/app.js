'use strict';

const R = window.PhotoRender;
const CR = window.ClientRender;
const T = (k, vars) => window.I18N.t(k, vars);

const DEFAULT_FRAME = 'frosted-noir';

// One immutable factory — every photo gets its own cloned cfg. Each photo
// holds its complete render configuration (frame/aspect/template/padding/bg/
// shadow/showFields/exif). Output format and quality stay global on `state`
// because they apply uniformly to a batch.
// The same two queries as in styles.css. Phone: compact sizes. Side dock: the
// panel stands beside the photo, everywhere else below it.
const PHONE_QUERY = '(max-width: 700px), (max-height: 500px) and (orientation: landscape)';
const SIDE_DOCK = '(orientation: landscape) and (min-width: 560px)';

// What a setting means that an old look or link does not carry. So these values
// can never change; what a new photo starts with is startCfg().
function defaultCfg() {
  const sd = R.FRAMES[DEFAULT_FRAME].shadowDefault;
  const base = {
    aspect: '9:16',   // or 'fit': the paper follows the photo
    frame: DEFAULT_FRAME,
    template: 'minimal-text',
    padding: 70,
    // null: follows `padding` and what the frame adds on that side. A number is
    // taken as it is, even below frame.minPadding (the panel only says so).
    paddingTop: null,
    paddingRight: null,
    paddingBottom: null,
    paddingLeft: null,
    captionHeight: null,
    shadowBlur: sd.blur, shadowOffsetY: sd.offsetY, shadowOpacity: sd.opacity,
    // null: the radius of the frame, or of the ratio.
    radiusOverride: null,
    // true: on the photo, however much room there is beside it.
    captionForceOverlay: false,
    // 'top' | 'left' | 'right': where the caption goes if it fits there.
    // null = below the photo, or wherever there is room.
    captionSide: null,
    // 'brand-model' | 'brand-only' | 'wordmark': above the photo, apart from the
    // caption.
    topTemplate: 'none',
    // 0-120: how far a caption on the photo is lifted. Its shade stays below.
    captionOverlayTextLift: 0,
    // true: only the photo, no margins, caption, badge, shadow or decoration.
    // frame.fx and the sticker still apply.
    frameless: false,
    showFields: { brand: true, model: true, focal: true, aperture: true, shutter: true, iso: true, lens: false, date: false, author: true, flash: false, gps: false },
    // Degrees clockwise, any angle. Belongs to the photo, not to the look.
    rotation: 0,
    // Crop rect in post-rotation [0..1] coordinates, applied at render time.
    // null = no crop (full image). Per-photo correction like rotation —
    // not propagated by Apply-frame-all and not in presets, since cropping
    // is a per-shot composition fix rather than a shared look.
    crop: null,
    // User-supplied background image. When set + frame is frosted/frosted-dark,
    // this image (blurred + tinted with the frame's saturation/brightness/
    // darken) replaces the self-image bg. null = use the photo itself.
    customBg: null,
    // The user's sticker, an image freely placed over the whole canvas
    // (photo OR frame margin/caption) as the last compose layer. null = none;
    // otherwise v2 shape { data: dataURL, type: 'svg'|'png', cx, cy (norm
    // canvas center 0..1), scale (frac of canvas width 0.02–0.60), rotation
    // (deg), flipH (bool), blend ('normal'|'multiply'|'screen'|'overlay'|
    // 'darken'|'lighten'), opacity 0.2–1 }. Edited in the
    // Stickers tab.
    customLogo: null,
    // Collage mode. null = single photo; otherwise { layout: 'h2'|'v2'|
    // 'h3'|'v3'|'2x2' }. Partner Files themselves aren't part of cfg
    // (Files don't serialize to JSON); they live on the per-photo entry as
    // `entry.partnerFiles` (array, length depends on layout).
    collage: null,
    // EXIF user overrides keyed by input name (make/model/focalLength/...) →
    // raw string from the form. Backend applies formatters via formatBrand etc.
    exifOverride: {}
  };
  // Merge in frame-specific cfg defaults from each registered frame's
  // `cfg` schema declaration. Each frame's keys land flat on cfg (e.g.
  // cfg.bgBlur, cfg.tornJitter, cfg.f35Sprocket, ...) with default = null,
  // i.e. "fall through to frameDefault" — the legacy behavior preserved.
  return Object.assign(base, R.collectFrameCfgDefaults());
}

function cloneCfg(c) {
  return {
    ...c,
    showFields: { ...c.showFields },
    exifOverride: { ...c.exifOverride },
    customLogo: c.customLogo ? { ...c.customLogo } : null,
    customBg: c.customBg ? { ...c.customBg } : null,
    collage: c.collage ? { ...c.collage } : null,
    crop: c.crop ? { ...c.crop } : null
  };
}

// The ratio that later photos start with: the last one chosen in the panel.
const RATIO_LS = 'phototools.ratio';
function storedRatio() {
  try {
    const token = localStorage.getItem(RATIO_LS);
    if (R.parseAspectRatio(token)) return token;
  } catch (_) {}
  return 'fit';
}
function rememberRatio(token) {
  state.ratio = token;
  try { localStorage.setItem(RATIO_LS, token); } catch (_) {}   // else for this visit only
}

const state = {
  files: [],            // { file, url, exif, normalized, cfg }
  activeIdx: -1,
  selected: new Set(),  // photos picked out in the roll, for its menu
  selecting: false,     // every press in the roll picks one, for fingers
  ratio: storedRatio(),
  draftCfg: null,       // what activeCfg() is while there is no photo
  draftLook: null,
  format: 'jpeg',
  quality: 'standard',
  metadata: 'keep',
  logos: null,
  fontFaceCss: '',
  rendering: false,
  pendingRender: false
};
state.draftCfg = startCfg(DEFAULT_FRAME);

// Which look a photo carries: { baseline, label, nameKey, isFactory, id, given }.
// The name is `label`, or the text behind `nameKey` where the app gave it.
// `given` is what the photo last got together with others, see
// editedOnItsOwn(); it is there without a name too.
// Each photo entry has its own (`entry.look`); state.draftLook is the one the
// next import starts from. See the "LOOK system" block.
function activeLook() {   // null without a name
  const f = state.files[state.activeIdx], look = f ? f.look : state.draftLook;
  return look?.label || look?.nameKey ? look : null;
}

function activeCfg() {
  const f = state.files[state.activeIdx];
  return f ? f.cfg : state.draftCfg;
}

const els = {
  fileInput: document.getElementById('file-input'),
  thumbRail: document.getElementById('thumb-rail'),
  aspectSeg: document.getElementById('aspect-seg'),
  ratioCustom: document.getElementById('ratio-custom'),
  ratioMore: document.getElementById('ratio-more'),
  ratioW: document.getElementById('ratio-w'),
  ratioH: document.getElementById('ratio-h'),
  ratioBad: document.getElementById('ratio-bad'),
  cropBtn: document.getElementById('crop-btn'),
  frameStrip: document.getElementById('frame-strip'),
  frameKnobs: document.getElementById('frame-knobs'),
  framelessNote: document.getElementById('frameless-note'),
  templateStrip: document.getElementById('template-strip'),
  templateHint: document.getElementById('template-compat-hint'),
  format: document.getElementById('format'),
  quality: document.getElementById('quality'),
  captionSide: document.getElementById('caption-side'),
  captionSideNote: document.getElementById('caption-side-note'),
  topTemplateNote: document.getElementById('top-template-note'),
  topTemplateSeg: document.getElementById('top-template-seg'),
  captionNoneNote: document.getElementById('caption-none-note'),
  lookToOthersBtn: document.getElementById('look-to-others'),
  lookOnly: document.getElementById('look-only'),
  lookBtn: document.getElementById('look-btn'),
  lookBtnName: document.getElementById('look-btn-name'),
  lookBtnDot: document.getElementById('look-btn-dot'),
  lookFactoryGrid: document.getElementById('look-factory-grid'),
  lookUserList: document.getElementById('look-user-list'),
  lookUserCount: document.getElementById('look-user-count'),
  lookUserEmpty: document.getElementById('look-user-empty'),
  lookSaveBtn: document.getElementById('look-save-btn'),
  lookShareBtn: document.getElementById('look-share-btn'),
  lookPasteBtn: document.getElementById('look-paste-btn'),
  infoFields: document.getElementById('info-fields'),
  signatureInput: document.getElementById('signature-input'),
  stickersPage: document.getElementById('page-stickers'),
  signaturePreviewImg: document.getElementById('signature-preview-img'),
  signatureClearBtn: document.getElementById('signature-clear-btn'),
  sealBlendSeg: document.getElementById('seal-blend-seg'),
  sealFlipToggle: document.getElementById('seal-flip-toggle'),
  collageLayout: document.getElementById('collage-layout'),
  collageSlots: document.getElementById('collage-slots'),
  changelogBtn: document.getElementById('changelog-btn'),
  changelogDots: document.querySelectorAll('#changelog-badge, #more-dot'),
  changelogModal: document.getElementById('changelog-modal'),
  changelogModalCloseBtn: document.getElementById('changelog-modal-close'),
  changelogBody: document.getElementById('changelog-body'),
  customBgBlock: document.getElementById('custom-bg-block'),
  customBgInput: document.getElementById('custom-bg-input'),
  customBgHint: document.getElementById('custom-bg-hint'),
  customBgPreview: document.getElementById('custom-bg-preview'),
  customBgName: document.getElementById('custom-bg-name'),
  customBgClearBtn: document.getElementById('custom-bg-clear-btn'),
  exportBtn: document.getElementById('export-btn'),
  exportOneBtn: document.getElementById('export-one'),
  exportSelectedBtn: document.getElementById('export-selected'),
  exportAllBtn: document.getElementById('export-all'),
  exportFile: document.getElementById('export-file'),
  peekBtn: document.getElementById('peek-btn'),
  clearExifBtn: document.getElementById('clear-exif-btn'),
  exifToOthersBtn: document.getElementById('exif-to-others'),
  copyRawExifBtn: document.getElementById('copy-raw-exif-btn'),
  canvasPane: document.getElementById('canvas-pane'),
  canvasStage: document.getElementById('canvas-stage'),
  canvas: document.getElementById('preview-canvas'),
  previewLoading: document.getElementById('preview-loading'),
  empty: document.getElementById('empty'),
  dropHint: document.getElementById('drop-hint'),
  exifWarn: document.getElementById('exif-warn'),
  railPos: document.getElementById('rail-pos'),
  railSelected: document.getElementById('rail-selected'),
  railRemove: document.getElementById('rail-remove'),
};

const pad2 = (n) => String(n).padStart(2, '0');
const isTextField = (el) => !!el?.matches?.('textarea, select, [contenteditable=true], input:not([type=range], [type=checkbox], [type=radio], [type=color], [type=file])');
const dialogOpen = () => !!document.querySelector('dialog[open]');

const TOAST = window.createToast({
  el: document.getElementById('toast'),
  newest: () => HISTORY.top(),
  undo: () => travel('undo')
});
const setStatus = TOAST.show;

// Without the clipboard API (no permission, no https) the old command may do.
// Says whether it worked; the caller says so if it did.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* below */ }
  const area = document.createElement('textarea');
  area.value = text;
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(area);   // the rest is inert
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) setStatus('status.copyFail', 'err');
  return copied;
}

const panel = window.createPanel({
  sideDock: matchMedia(SIDE_DOCK),
  phone: matchMedia(PHONE_QUERY),
  hasPhotos: () => state.files.length > 0,
  leaving: () => endGestures(),
  back: () => endSelection(),
  shown() {
    TESTSTRIP.exit();
    if (benchLive.isOn()) benchLive.exit();
    refreshTool();
    TESTSTRIP.refresh();
    showChosen();
    paintTiles();   // also stops a run for a page that is gone
  },
  say: (key) => setStatus(key, 'long')
});

function refreshLocaleSensitive() {
  TOAST.repaint();
  const cfg = activeCfg();
  paintKnobs(cfg);
  renderRail();
  paintDetected();
  paintSideNote();
  // The factory tiles carry data-i18n; the saved looks name their frame.
  renderLookUserList();
  syncLookValueDisplay();
  syncMetadata();
  syncQuality();
  syncCollageFromActive();
  paintTemplates(cfg);
}

// ─── Asset bundle: pre-baked logos.json + base64-inlined fonts.css ───────
async function loadBundle() {
  const assets = await CR.loadAssets();
  state.logos = assets.logos;
  state.fontFaceCss = assets.fontFaceCss;
}

// EXIF parsing now happens entirely in the browser via the exifr UMD bundle.
// Returns { raw, normalized } — same shape the old /api/exif endpoint emitted.
async function uploadForExif(file) {
  return window.ExifIO.parseExif(file);
}

function hasMeaningfulExif(n) {
  if (!n) return false;
  return !!(n.make || n.model || n.focalLength || n.fNumber || n.exposureTime || n.iso || n.lensModel || n.date);
}

// Compose the EXIF object the renderer sees: auto-parsed normalized base with
// per-photo user overrides layered on top, formatted via shared formatters.
function buildExifForFile(f) {
  const base = f && f.normalized ? { ...f.normalized } : {};
  const override = f && f.cfg ? f.cfg.exifOverride : {};
  let gpsTouched = false;
  for (const [key, raw] of Object.entries(override || {})) {
    const v = String(raw).trim();
    if (v === '') {
      if (key === 'dateTimeOriginal') base.date = '';
      else if (key === 'latitude' || key === 'longitude') { base[key] = null; gpsTouched = true; }
      else base[key] = '';
      continue;
    }
    if (key === 'focalLength')           base.focalLength = R.formatFocalLength(v);
    else if (key === 'fNumber')          base.fNumber = R.formatAperture(v);
    else if (key === 'exposureTime')     base.exposureTime = R.formatShutter(v);
    else if (key === 'iso')              base.iso = R.formatIso(v);
    else if (key === 'dateTimeOriginal') base.date = R.formatDate(v);
    else if (key === 'make')             base.make = R.formatBrand(v);
    else if (key === 'flash')            base.flashFired = (v === 'fired');
    else if (key === 'latitude' || key === 'longitude') {
      const n = Number(v);
      base[key] = isFinite(n) ? n : null;
      gpsTouched = true;
    }
    else                                  base[key] = v;
  }
  if (gpsTouched) base.gps = R.formatGps(base.latitude, base.longitude);
  return base;
}

function buildCurrentExif() {
  return buildExifForFile(state.files[state.activeIdx]);
}
// The same, or null while it is not known: no photo, or its file is being read.
const currentInfo = () => state.files[state.activeIdx]?.normalized ? buildCurrentExif() : null;

// ─── Rail (thumbnail strip) ──────────────────────────────────────────────
let railEntries = [];   // the photos as last drawn
let railShown = null;   // and the one that was shown
function renderRail() {
  HISTORY.noteSoon();
  const rail = els.thumbRail;
  // The items are built anew; focus and scroll position stay with the photo.
  const focusedAt = [...rail.children].indexOf(document.activeElement);
  const { scrollLeft, scrollTop } = rail;
  const next = railEntries.slice(Math.max(0, focusedAt)).find((f) => state.files.includes(f));
  const shown = state.files[state.activeIdx] || null;
  const moved = shown !== railShown || railEntries.length !== state.files.length;
  railEntries = [...state.files];
  railShown = shown;
  rail.replaceChildren(...state.files.map((f, i) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'rail-item' + (f === shown ? ' active' : '');
    item.setAttribute('role', 'option');
    if (f === shown) item.setAttribute('aria-current', 'true');
    item.setAttribute('aria-label', f.file.name);
    item.title = f.file.name;
    item.dataset.idx = i;
    item.innerHTML = `<span class="rail-idx">${pad2(i + 1)}</span><img alt="" src="${f.url}">
      <svg class="rail-check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg>`;
    item.onclick = (e) => pressPhoto(f, e);
    return item;
  }));
  rail.scrollTo(scrollLeft, scrollTop);
  if (focusedAt >= 0) (rail.children[next ? railEntries.indexOf(next) : railEntries.length - 1] || els.empty).focus({ preventScroll: true });
  if (moved) rail.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });

  const n = state.files.length;
  document.body.dataset.roll = n ? 'on' : 'off';
  els.railPos.textContent = n ? `${state.activeIdx + 1}/${n}` : '';
  els.exportFile.textContent = shown?.file.name || '';
  els.exportAllBtn.textContent = T('export.all', { n });
  els.lookOnly.closest('label').hidden = n < 2;
  // Photos that left the roll, also by undo, are no longer selected.
  const had = state.selected.size;
  for (const f of state.selected) if (!state.files.includes(f)) state.selected.delete(f);
  if (!n || had && !state.selected.size) state.selecting = false;
  paintSelection();
  panel.guard();
  refreshPhotoControls();
}

// ── Several photos at once ──
// A press shows a photo. Ctrl or Cmd picks one, Shift all up to it; fingers
// choose "Select several" in the menu first.
let selectedLast = null;   // where a range starts
function pressPhoto(f, e) {
  if (stage.busy) return;
  e.currentTarget.focus({ preventScroll: true });   // Safari does not do it
  const { files, selected } = state;
  if (e.shiftKey) {
    const from = files.includes(selectedLast) ? selectedLast : files[state.activeIdx];
    const [a, b] = [files.indexOf(from), files.indexOf(f)].sort((x, y) => x - y);
    state.selected = new Set(files.slice(a, b + 1));
    selectedLast = from;
  } else if (state.selecting || e.ctrlKey || e.metaKey) {
    if (!selected.delete(f)) selected.add(f);
    selectedLast = f;
  } else {
    endSelection();
    selectFile(files.indexOf(f));
    return;
  }
  paintSelection();
}
function selectAll() {
  state.selected = new Set(state.files);
  paintSelection();
}
function endSelection() {
  if (!state.selecting && !state.selected.size) return false;
  state.selecting = false;
  state.selected.clear();
  selectedLast = null;
  paintSelection();
  return true;
}
function paintSelection() {
  const n = state.selected.size, on = state.selecting || n > 0;
  els.thumbRail.classList.toggle('is-selecting', on);
  railEntries.forEach((f, i) => els.thumbRail.children[i].setAttribute('aria-selected', state.selected.has(f)));
  els.railPos.hidden = on;
  if (!on && document.activeElement === els.railSelected) els.thumbRail.querySelector('.active')?.focus({ preventScroll: true });
  els.railSelected.hidden = !on;
  els.railSelected.firstElementChild.textContent = T('rail.selected', { n });
  els.railSelected.title = T('rail.endSelection');
  els.railSelected.setAttribute('aria-label', `${T('rail.selected', { n })}, ${T('rail.endSelection')}`);
  els.railRemove.title = n > 1 ? T('rail.removeMany', { n }) : T('rail.removeOne');
  els.railRemove.setAttribute('aria-label', els.railRemove.title);
  // Whoever selected photos wants those exported.
  els.exportSelectedBtn.hidden = !n;
  els.exportSelectedBtn.textContent = T('export.selected', { n });
  els.exportOneBtn.classList.toggle('btn-primary', !n);
}
els.railSelected.addEventListener('click', endSelection);

// What the buttons below the roll act on.
const chosenPhotos = () => state.selected.size ? state.files.filter((f) => state.selected.has(f)) : state.files.filter((f, i) => i === state.activeIdx);

// ─── Client-side preview render ──────────────────────────────────────────
// Schedule via requestAnimationFrame so a burst of input events (slider
// drag firing at 100+ Hz) collapses to one render per frame — smoother
// feedback than the old fixed 40ms setTimeout, and never wastes work on
// frames the browser would skip anyway.
let renderRAF = 0;

// CSS pixels the picture can take on the stage.
function previewRoom() {
  const s = els.canvasStage, pad = 2 * parseFloat(getComputedStyle(s).paddingTop);
  return { width: s.clientWidth - pad, height: s.clientHeight - pad };
}

// The only way a picture gets onto the stage: its pixels, their number and the
// ratio that styles.css sizes it by change together, between two frames of the
// screen.
function putOnStage(picture) {
  const c = els.canvas;
  c.width = picture.width;
  c.height = picture.height;
  c.style.setProperty('--ratio', picture.width / picture.height);
  c.getContext('2d').drawImage(picture, 0, 0);
}
// Drawn on out of sight. compose() waits for images between its steps, and on
// the stage one would see the paper without its caption for a moment.
const backCanvas = document.createElement('canvas');

// What the stage shows instead of the picture while something is held: the
// photo itself, or the picture from before. A render that ends meanwhile must
// not cover it, and none is started.
let held = null;
function showHeld(bitmap) {
  held = bitmap;
  margins.flush();
  els.canvasPane.dataset.held = '';
  putOnStage(held);
}
function endHeld() {
  if (!held) return;
  held = null;
  delete els.canvasPane.dataset.held;
  if (state.activeIdx >= 0) requestRender();
}

// The empty places of a collage: only on the stage, never in a file.
function markEmptyPlaces(f) {
  const cells = R.collageCellRects(f.cfg.collage, layoutShown);
  if (!cells) return;
  const g = els.canvas.getContext('2d'), { scale } = layoutShown;
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 3 * scale;
  for (const n of missingPartners(f)) {
    const { x, y, w, h } = cells[n - 1];
    g.fillStyle = '#2b2824';
    g.fillRect(x, y, w, h);
    g.strokeStyle = g.fillStyle = '#d4a574';
    const cx = x + w / 2, cy = y + h / 2, r = Math.min(70 * scale, w / 5, h / 5);
    g.setLineDash([14 * scale, 10 * scale]);
    g.strokeRect(x + 12 * scale, y + 12 * scale, w - 24 * scale, h - 24 * scale);
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(cx - r, cy - r / 2); g.lineTo(cx + r, cy - r / 2);
    g.moveTo(cx, cy - 1.5 * r); g.lineTo(cx, cy + r / 2);
    g.stroke();
    g.font = `600 ${r}px system-ui, sans-serif`;
    g.fillText(n, cx, cy + 1.4 * r);
  }
  g.restore();
}

let pictureOf = null;   // the photo of the last render
let layoutShown = null; // where everything is on the picture on the stage
let photoShown = null;  // the photo on it: { entry, width, height }
async function doRender() {
  const active = state.files[state.activeIdx];
  if (!active || !state.logos || held || stage.tool === 'crop') return;
  // How large the paper is can depend on the photo info. So nothing is drawn
  // before it was read, or the picture would change its size right away.
  if (!active.normalized) { active.exifReady.then(requestRender); return; }
  if (state.rendering) { state.pendingRender = true; return; }
  // Any external render repaints the canvas and destroys the strip pixels —
  // the strip state self-heals by exiting silently before the paint.
  if (benchStrip.active) TESTSTRIP.exit(true);
  state.rendering = true;
  // Suppress the rendering dot during bench drags — low-res frames land in
  // ~10ms and the indicator would just flicker as noise at 60fps.
  if (!benchDrag.live) els.previewLoading.hidden = false;
  try {
    const picture = CR.renderPreview(backCanvas, {
      file: active.file,
      partnerFiles: active.partnerFiles,
      cfg: snapshotCfgForRender(active.cfg),
      normExif: buildCurrentExif(),
      logos: state.logos,
      fontFaceCss: state.fontFaceCss,
      // Lights-down proofing S0: low-res while a bench slider is held —
      // except during a mid-drag hold (pause-to-crisp renders full-res).
      ...(benchDrag.live && !benchDrag.crisp ? { customScale: BENCH_SCALE_DRAG } : { room: previewRoom() }),
      inHand: benchDrag.live
    });
    const [layout, { width, height }] = await Promise.all([picture, CR.loadBitmap(active.file)]);
    // By now something can be held, or the last photo gone.
    if (state.activeIdx >= 0 && !held) {
      putOnStage(backCanvas);
      layoutShown = layout;
      photoShown = { entry: active, width, height };
      // Its box was last painted by the layout before, see requestRender.
      if (stage.tool === 'seal') seal.paint();
      markEmptyPlaces(active);
      els.empty.hidden = true;
      margins.paint();
      if (!benchDrag.live && active === state.files[state.activeIdx]) benchProof.pictureReady();
    }
  } catch (err) {
    console.error('[preview]', err);
    setStatus('status.previewFail', 'err', { msg: err.message });
  } finally {
    state.rendering = false;
    pictureOf = active;
    paintSideNote();
    els.previewLoading.hidden = true;
    if (stage.tool !== 'crop' && !state.pendingRender && !renderRAF) showTool();
    // Letting go of what is held asks for a new one.
    if (state.pendingRender && !held) requestRender();
    state.pendingRender = false;
  }
}

// What needs a photo, or something typed on it.
const typedInfo = (f) => !!f && Object.keys(f.cfg.exifOverride).length > 0;
function refreshPhotoControls() {
  const { crop, rotation } = activeCfg(), f = state.files[state.activeIdx];
  els.cropBtn.disabled = els.lookToOthersBtn.disabled = !f;
  els.exifToOthersBtn.disabled = els.clearExifBtn.disabled = !typedInfo(f);
  for (const { field } of INFO_FIELDS) field.disabled = !f;   // the next import would not keep the text
  els.cropBtn.classList.toggle('is-set', !!rotation || !!crop && (crop.w < 0.999 || crop.h < 0.999));
}

const HISTORY = window.createHistory({
  state, cloneCfg,
  paused: () => benchStrip.busy || stage.busy,
  forget: (f) => { URL.revokeObjectURL(f.url); },
  changed: refreshHistoryButtons
});
function requestRender() {
  // Every change of cfg ends here, also before the first photo, so this is
  // where the look button learns that the look was changed.
  syncLookValueDisplay();
  refreshPhotoControls();
  refreshKnobs();
  HISTORY.noteSoon();
  refreshTool();
  if (state.activeIdx < 0 || !state.logos) return;
  if (stage.tool === 'crop') { crop.paint(state.files[state.activeIdx]); return; }
  if (stage.tool === 'seal') seal.paint();
  // Test-strip build window: the ladder drives the real sliders (their
  // handlers write cfg + call here), but those frames must never race the
  // strip composite — the strip IS the render for this interaction.
  if (benchStrip.busy) return;
  if (renderRAF) return;
  renderRAF = requestAnimationFrame(() => { renderRAF = 0; doRender(); });
}

// ─── Label on the stage ─────────────────────────────────────────────────
// Which knob is in hand and its value, or a hint. At the top of the stage, or
// at its bottom while the strip has its values at the top of the picture.
const stageLabel = (() => {
  const el = document.getElementById('stage-label');
  const key = document.getElementById('stage-label-key');
  const val = document.getElementById('stage-label-val');
  let timer = 0;
  return {
    show(name, value, atBottom = false) {
      clearTimeout(timer);
      key.textContent = name;
      val.textContent = value;
      el.classList.toggle('at-bottom', atBottom);
      el.classList.add('is-on');
    },
    value(v) { val.textContent = v; },
    hide(after = 0) {
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove('is-on'), after);
    }
  };
})();

// ─── Tools on the stage ─────────────────────────────────────────────────
// tool: what gets the fingers there: 'crop', in place of the picture, 'seal',
// around the sticker, or null. busy: a gesture is trying values out; cfg must
// not be noted, and the photo must not change, until it ends.
const stage = { tool: null, busy: false };
function stageDrag(on) {
  stage.busy = benchDrag.live = on;
  if (on) return;
  clearTimeout(benchDrag.pauseTimer);
  benchDrag.crisp = false;
  requestRender();
}
function refreshTool() {
  const page = panel.page();
  const tool = page === 'crop' ? 'crop'
    : page === 'stickers' && state.activeIdx >= 0 && activeCfg().customLogo?.data ? 'seal' : null;
  const before = stage.tool;
  if (tool === before) return;
  stage.tool = tool;
  if (tool) {
    margins.flush();
    exitPeek();
    __resetZoom(false);
  }
  if (before === 'crop') crop.leave();
  // The crop stays in view until the new picture is there, see doRender.
  if (before !== 'crop' || state.activeIdx < 0) showTool();
  requestRender();
}
function showTool() {
  if (stage.tool) els.canvasPane.dataset.tool = stage.tool;
  else delete els.canvasPane.dataset.tool;
}

const crop = window.createStageCrop({
  photoOf: (f) => CR.loadBitmap(f.file),
  drag: stageDrag,
  begin: () => HISTORY.begin(),
  changed: requestRender,
  ratios: { token: ratioToken, saved: savedRatio, save: saveRatio }
});
els.cropBtn.addEventListener('click', () => panel.show('crop'));
document.getElementById('crop-done').addEventListener('click', () => panel.close());
document.addEventListener('phototools:photo-switched', () => {
  if (stage.tool === 'crop') crop.paint(state.files[state.activeIdx]);
});

const seal = window.createStageSeal({
  picture: els.canvas,
  layout: () => layoutShown,
  image: els.signaturePreviewImg,
  current: () => activeCfg().customLogo,
  mayStart: () => stage.tool === 'seal' && !held && !__peekActive && !benchDrag.live && !benchStrip.busy,
  drag: stageDrag,
  tryOut(sticker) {
    activeCfg().customLogo = { ...sticker };
    syncSignatureFromCfg(activeCfg());
    requestRender();
  },
  keep: setSeal,
  remove: removeSeal,
  begin: () => HISTORY.begin(),
  label: stageLabel
});
const margins = window.createStageMargins({
  picture: els.canvas,
  stage: els.canvasStage,
  phone: matchMedia(PHONE_QUERY),
  shown() {
    const f = state.files[state.activeIdx];
    if (!f || photoShown?.entry !== f || f.cfg.frameless) return null;
    return { layout: layoutShown, size: photoShown, cfg: snapshotCfgForRender(f.cfg), info: currentInfo() };
  },
  mayStart: () => pictureIsFree() && !stage.tool && !__isZoomed() && !benchDrag.live && !exporting,
  drag: stageDrag,
  moved: pauseToCrisp,
  write: (values) => writeKnobs(values),
  together: () => sidesTogether(),
  range: (key) => marginRange(key),
  pulled: (key) => showSide(key),
  swipe: moveSelection,
  label: stageLabel
});
// Before the roll, the page or the history changes.
function endGestures() {
  crop.flush();
  seal.flush();
  margins.flush();
}

// ─── Lights down: a slider is held ──────────────────────────────────────
// While a pointer is down on any slider of the panel the picture is painted at
// BENCH_SCALE_DRAG, about a sixth of the pixels, so that it follows the finger.
// On release one render at full size follows. Bound once on #panel-body; the
// sliders themselves know nothing of it.
const BENCH_SCALE_DRAG = 0.2;
const BENCH_SETTLE_MS = 120;
// Holding still is when the result is judged: after this many ms without an
// input event one frame at full size is painted. The next movement drops back.
const BENCH_PAUSE_CRISP_MS = 200;
const benchDrag = { live: false, settleTimer: 0, pauseTimer: 0, crisp: false, lastInput: null };

// The test strip's flags, up here because doRender and the code above need them.
// busy: it is driving the slider itself, which must not turn the lights down.
// active: the strip is what the canvas shows.
const benchStrip = { busy: false, active: false };

// After every movement of what is in hand.
function pauseToCrisp() {
  benchDrag.crisp = false;
  clearTimeout(benchDrag.pauseTimer);
  benchDrag.pauseTimer = setTimeout(() => {
    if (!benchDrag.live) return;
    benchDrag.crisp = true;
    requestRender();
  }, BENCH_PAUSE_CRISP_MS);
}

function benchBeginDrag(input) {
  if (onCropPage(input)) { crop.holdSlider(); return; }
  // Grabbing a knob while a test strip is up dissolves the strip first
  // (the drag's own renders will repaint the canvas anyway).
  TESTSTRIP.exit(true);
  margins.flush();
  benchDrag.lastInput = input;
  if (benchDrag.live) return;
  benchDrag.live = true;
  if (benchDrag.settleTimer) { clearTimeout(benchDrag.settleTimer); benchDrag.settleTimer = 0; }
  benchLive.engage(input);
}
// The crop page shows its own result on the stage; nothing has to clear for it.
const onCropPage = (input) => !!input.closest('[data-page="crop"]');
function benchEndDrag() {
  if (!benchDrag.live || stage.busy) return;
  benchDrag.live = false;
  clearTimeout(benchDrag.pauseTimer);
  benchDrag.crisp = false;
  if (benchDrag.settleTimer) clearTimeout(benchDrag.settleTimer);
  // One full-res settle frame after release — without it the canvas would
  // sit at low-res until the next unrelated render.
  benchDrag.settleTimer = setTimeout(() => {
    benchDrag.settleTimer = 0;
    requestRender();
  }, BENCH_SETTLE_MS);
  benchLive.release();
}

// ─── Lights down: only the row in hand stays ─────────────────────────────
// 60ms after the press everything of the panel but the row under the finger is
// gone, and the picture carries a label with the value. After the release it
// fades back in.
//
// A child at opacity 1 inside a parent at opacity 0 stays invisible, so the
// parents of the row stay as they are and their other children are dimmed.
const benchLive = (() => {
  const ENGAGE_MS = 60;     // a bare track-click shouldn't flash the room
  const RESTORE_MS = 240;   // one beat for the eye to confirm the result
  const KB_EXIT_MS = 600;   // keyboard steps are discrete — wider window
  const LABEL_LINGER_MS = 600;

  const panelEl = document.getElementById('panel');

  let activeRow = null;
  let activeInput = null;
  let dimmed = [];
  let pathEls = [];
  let engageTimer = 0, restoreTimer = 0, kbTimer = 0;
  let choreoOn = false;

  function applyDim(row) {
    clearDim();
    let node = row;
    while (node && node !== panelEl && node.parentElement) {
      for (const sib of node.parentElement.children) {
        if (sib !== node) {
          sib.classList.add('bench-dim-t');
          sib.classList.add('bench-dim');
          dimmed.push(sib);
        }
      }
      node = node.parentElement;
      // The row must stay visible through its parents, but their own
      // backgrounds would still cover the photo.
      if (node && node !== panelEl) {
        node.classList.add('bench-live-path');
        pathEls.push(node);
      }
    }
  }
  function clearDim() {
    for (const el of dimmed) el.classList.remove('bench-dim');
    for (const el of pathEls) el.classList.remove('bench-live-path');
    pathEls = [];
    // Keep the transition class until the fade-back completes, then drop it
    // so future non-live opacity changes aren't accidentally animated.
    const batch = dimmed;
    dimmed = [];
    setTimeout(() => { for (const el of batch) el.classList.remove('bench-dim-t'); }, 300);
  }

  function labelOf(row, input) {
    const lab = row.querySelector('[class*="label"]');
    return (lab && lab.textContent.trim()) || input.id;
  }
  function readoutOf(input) {
    const el = document.getElementById(input.id + '-val');
    return el ? el.textContent.trim() : String(input.value);
  }

  // hint: shown instead of the value, by the strip
  function enterChoreo(input, hint) {
    const row = input.parentElement;   // label, slider and value label
    choreoOn = true;
    activeRow = row;
    activeInput = input;
    row.classList.add('bench-live-row');
    applyDim(row);
    panelEl.dataset.live = 'true';
    document.body.dataset.benchLive = 'true';
    stageLabel.show(labelOf(row, input), hint || readoutOf(input), !!hint);
  }
  function exitChoreo(immediate) {
    if (restoreTimer) { clearTimeout(restoreTimer); restoreTimer = 0; }
    const doExit = () => {
      choreoOn = false;
      if (activeRow) activeRow.classList.remove('bench-live-row');
      activeRow = null;
      activeInput = null;
      clearDim();
      delete panelEl.dataset.live;
      delete document.body.dataset.benchLive;
      stageLabel.hide(immediate ? 0 : LABEL_LINGER_MS);
    };
    if (immediate) doExit();
    else restoreTimer = setTimeout(() => { restoreTimer = 0; doExit(); }, RESTORE_MS);
  }

  function engage(input) {
    if (kbTimer) { clearTimeout(kbTimer); kbTimer = 0; }
    if (restoreTimer) { clearTimeout(restoreTimer); restoreTimer = 0; }
    if (choreoOn && activeInput === input) { stageLabel.value(readoutOf(input)); return; }
    if (choreoOn) exitChoreo(true);
    if (engageTimer) clearTimeout(engageTimer);
    engageTimer = setTimeout(() => { engageTimer = 0; enterChoreo(input); }, ENGAGE_MS);
  }
  function release() {
    if (engageTimer) { clearTimeout(engageTimer); engageTimer = 0; }
    if (choreoOn) exitChoreo(false);
  }

  // Keyboard path: arrow keys on a focused slider fire `input` without any
  // pointer. First step enters the choreography; KB_EXIT_MS after the last
  // step it restores.
  function keyboardStep(input) {
    if (benchDrag.live) return;   // pointer drag already owns the state
    if (!choreoOn || activeInput !== input) {
      if (choreoOn) exitChoreo(true);
      enterChoreo(input);
    }
    stageLabel.value(readoutOf(input));
    if (kbTimer) clearTimeout(kbTimer);
    kbTimer = setTimeout(() => { kbTimer = 0; exitChoreo(false); }, KB_EXIT_MS);
  }

  (function wire() {
    const stage = document.getElementById('panel-body');
    // A finger may only be scrolling; guardSliders() in ui/knobs.js decides.
    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' && e.target.type === 'range') benchBeginDrag(e.target);
    });
    // Release can land anywhere (implicit pointer capture retargets to the
    // input but the event still bubbles to window). pointercancel must be
    // handled with the same weight as pointerup — iOS gesture interruptions
    // would otherwise leave the preview stuck at low-res.
    window.addEventListener('pointerup', benchEndDrag);
    window.addEventListener('pointercancel', benchEndDrag);
    // Runs AFTER each slider's own input handler (target listeners fire
    // before this bubbled one), so the row readout is already updated and
    // the label can simply mirror it.
    stage.addEventListener('input', (e) => {
      const input = e.target;
      if (!input || input.type !== 'range' || onCropPage(input)) return;
      if (benchStrip.busy) return;   // programmatic ladder dispatches
      benchDrag.lastInput = input;
      if (benchDrag.live) {
        pauseToCrisp();
        stageLabel.value(readoutOf(input));
      } else {
        keyboardStep(input);
      }
    });
  })();

  // Test-strip mode borrows the choreography, held open without a pointer:
  // enter immediately (no engage delay), and keep the buttons below the page
  // lit: one of them ends the strip.
  function stripEnter(input, hint) {
    if (engageTimer) { clearTimeout(engageTimer); engageTimer = 0; }
    if (restoreTimer) { clearTimeout(restoreTimer); restoreTimer = 0; }
    if (kbTimer) { clearTimeout(kbTimer); kbTimer = 0; }
    if (choreoOn) exitChoreo(true);
    enterChoreo(input, hint);
    panelEl.querySelector('.panel-foot').classList.remove('bench-dim');
  }

  return {
    engage, release, exit: () => exitChoreo(true), isOn: () => choreoOn,
    stripEnter
  };
})();

// ─── Held buttons ───────────────────────────────────────────────────────
// Shows something while the button is down, by pointer or by key.
function holdButton(btn, on, off) {
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); on(); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) btn.addEventListener(type, off);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) on();
  });
  btn.addEventListener('keyup', off);
}
holdButton(els.peekBtn, () => enterPeek(), () => exitPeek());

// ─── Lights-down proofing · D「试印对比 ◐」──────────────────────────────
// Keeps the picture as it was when the photo was shown: the first full-size
// render after that. Hold the button to see it, double-click for a new one.
// The peek (space / long-press) shows the RAW photo instead.
const benchProof = (() => {
  const btn = document.getElementById('bench-proof-btn');
  let bitmap = null;
  let due = false;      // the next full-size picture is the one to keep
  let asked = false;    // by a double click, which gets an answer
  let holding = false;

  function drop() {
    hide();
    bitmap?.close();
    bitmap = null;
    due = false;
    btn.disabled = true;
  }
  async function capture() {
    drop();
    const f = state.files[state.activeIdx], answer = asked;
    asked = false;
    const taken = await createImageBitmap(els.canvas);
    if (f !== state.files[state.activeIdx] || due) { taken.close(); return; }
    bitmap = taken;
    btn.disabled = false;
    if (answer) setStatus('status.proofRepinned');
  }

  function show() {
    if (!bitmap || holding) return;
    holding = true;
    btn.classList.add('is-holding');
    showHeld(bitmap);
    stageLabel.show('', T('panel.before'));
  }
  function hide() {
    if (!holding) return;
    holding = false;
    btn.classList.remove('is-holding');
    stageLabel.hide();
    endHeld();
  }

  holdButton(btn, show, hide);
  // Its second press painted the old picture, so the new one has to be drawn
  // before it can be kept.
  btn.addEventListener('dblclick', () => {
    drop();
    due = asked = true;
    requestRender();
  });
  document.addEventListener('phototools:photo-switched', () => { drop(); due = true; asked = false; });

  return {
    drop,
    // With another render on its way, this one may be older than the request.
    pictureReady() { if (due && !renderRAF && !state.pendingRender) capture(); }
  };
})();

// ─── Try values: the test strip ──────────────────────────────────────────
// Four values of the last slider touched, as four bands of one picture, the way
// a printer tests exposures on one sheet. A tap on a band takes its value; the
// button again, Esc or any slider ends it.
//
// Values are laddered by driving the real slider (set value + dispatch
// 'input' with benchStrip.busy raised): the knob's own handler writes cfg
// and formats the readout, so the strip needs no per-knob field map and
// its band labels always match the row's formatting.
const TESTSTRIP = (() => {
  const N = 4;
  const STRIP_SCALE = 0.25;
  const btn = document.getElementById('bench-strip-btn');
  let values = [];
  let labels = [];
  let input = null;
  let origIdx = 0;
  let run = 0;   // changes when a strip that is being made is no longer wanted

  // Only for a slider that can be seen: nobody should sweep one of another
  // page or of another frame.
  function refresh() {
    const el = benchDrag.lastInput;
    btn.disabled = !(el && state.activeIdx >= 0 && el.offsetParent && !el.closest('details:not([open])'));
  }
  for (const type of ['pointerdown', 'pointerup', 'input', 'toggle']) {
    document.getElementById('panel-body').addEventListener(type, () => setTimeout(refresh, 0), true);
  }
  document.addEventListener('phototools:photo-switched', () => {
    exit(false);
    refresh();
  });

  function ladder(el) {
    const min = Number(el.min), max = Number(el.max);
    const orig = el.value;
    // The knob's own handler may write more than its field (Padding clears the
    // four edges, the sticker is on every photo), so all of it is put back.
    const cfg = activeCfg(), before = cloneCfg(cfg);
    const stickers = [state.draftCfg, ...state.files.map((f) => f.cfg)].map((c) => [c, c.customLogo]);
    const vals = [], labs = [], cfgs = [];
    benchStrip.busy = true;
    try {
      for (let i = 0; i < N; i++) {
        el.value = String(min + ((max - min) * i) / (N - 1));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        vals.push(el.value);   // browser has snapped to step
        const ro = document.getElementById(el.id + '-val');
        labs.push(ro ? ro.textContent.trim() : el.value);
        cfgs.push(snapshotCfgForRender(activeCfg()));
      }
      // Which band carries (or is nearest to) the value we walked in with?
      const on = Number(orig);
      origIdx = vals.reduce((best, v, i) =>
        Math.abs(Number(v) - on) < Math.abs(Number(vals[best]) - on) ? i : best, 0);
      el.value = orig;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      Object.assign(cfg, before);
      for (const [c, sticker] of stickers) c.customLogo = sticker;
      syncControlsFromCfg(cfg);
    } finally {
      benchStrip.busy = false;
    }
    return { vals, labs, cfgs };
  }

  async function enter() {
    if (benchStrip.busy || benchStrip.active) return;
    input = benchDrag.lastInput;
    if (!input || state.activeIdx < 0) return;
    const active = state.files[state.activeIdx];
    if (!active?.normalized || !state.logos) return;
    margins.flush();
    // A pending drag-settle render would race the composite — absorb it.
    if (benchDrag.settleTimer) { clearTimeout(benchDrag.settleTimer); benchDrag.settleTimer = 0; }
    // busy stays raised from ladder through composite: requestRender is
    // suppressed for the whole build (the strip IS this interaction's
    // render), so no late full-res frame can overwrite the bands.
    const { vals, labs, cfgs } = ladder(input);
    values = vals; labels = labs;

    // Render the 4 variants off-screen, sequentially (shares the preview
    // bitmap caches; ~4 × low-res renders ≈ one at-rest render).
    const mine = ++run;
    const normExif = buildCurrentExif();
    benchStrip.busy = true;
    btn.classList.add('is-active');
    let boards;
    try {
      boards = [];
      for (const cfg of cfgs) {
        const cv = document.createElement('canvas');
        const at = await CR.renderPreview(cv, {
          file: active.file,
          partnerFiles: active.partnerFiles,
          cfg,
          normExif,
          logos: state.logos,
          fontFaceCss: state.fontFaceCss,
          customScale: STRIP_SCALE
        });
        if (mine !== run) return;
        boards.push({ cv, at });
      }
    } catch (err) {
      if (mine !== run) return;
      console.error('[teststrip]', err);
      btn.classList.remove('is-active');
      benchStrip.busy = false;
      requestRender();   // repaint the normal preview — bands never landed
      return;
    }

    // Composite the bands and put them on the stage. On paper that follows the
    // photo each value can give another size, so there the boards lie with
    // their photos on top of each other.
    const c = document.createElement('canvas');
    const most = (size) => Math.max(...boards.map(({ at }) => size(at)));
    const fit = boards[0].at.fit;
    const left = fit ? most((l) => l.fgLeft) : 0, top = fit ? most((l) => l.fgTop) : 0;
    const W = fit ? left + most((l) => l.canvas.W - l.fgLeft) : boards[0].cv.width;
    const H = fit ? top + most((l) => l.canvas.H - l.fgTop) : boards[0].cv.height;
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const band = W / N;
    boards.forEach(({ cv, at }, i) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * band, 0, band, H);
      ctx.clip();
      ctx.drawImage(cv, fit ? left - at.fgLeft : 0, fit ? top - at.fgTop : 0);
      ctx.restore();
    });
    ctx.save();
    ctx.fillStyle = 'rgba(212,165,116,0.85)';
    for (let i = 1; i < N; i++) ctx.fillRect(Math.round(i * band) - 0.5, 0, 1, H);
    // Each band is labelled with its value.
    ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      const cx = i * band + band / 2;
      const tw = ctx.measureText(labels[i]).width;
      ctx.fillStyle = 'rgba(10,9,7,0.78)';
      ctx.fillRect(cx - tw / 2 - 7, 10, tw + 14, 18);
      ctx.fillStyle = i === origIdx ? '#e8b97f' : '#d4a574';
      ctx.fillText(labels[i], cx, 19);
    }
    // The walked-in band gets a solid amber outline (this is where you are).
    ctx.strokeStyle = 'rgba(212,165,116,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(origIdx * band + 1, 1, band - 2, H - 2);
    ctx.restore();
    putOnStage(c);

    benchStrip.active = true;
    document.body.dataset.benchStrip = 'true';
    benchLive.stripEnter(input, T('panel.tryHint'));
    benchStrip.busy = false;   // composite landed — renders may flow again
  }

  // silent = a repaint is already on its way; don't request another.
  function exit(silent) {
    if (!benchStrip.active && !benchStrip.busy) return;
    run++;
    benchStrip.active = benchStrip.busy = false;
    delete document.body.dataset.benchStrip;
    btn.classList.remove('is-active');
    benchLive.exit();
    if (!silent && state.activeIdx >= 0) requestRender();
  }

  btn.addEventListener('click', () => {
    if (benchStrip.active) { exit(false); return; }
    enter();
  });

  // Tap a band → adopt its value through the knob's own handler (cfg write
  // + render + a brief lights-down beat as the adoption receipt).
  els.canvas.addEventListener('click', (e) => {
    if (!benchStrip.active || benchStrip.busy || !input) return;
    const r = els.canvas.getBoundingClientRect();
    const idx = Math.max(0, Math.min(N - 1, Math.floor(((e.clientX - r.left) / r.width) * N)));
    exit(true);
    input.value = values[idx];
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Esc ends the strip and nothing else (capture phase beats the other keys).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !benchStrip.active) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    exit(false);
  }, true);

  return { exit, refresh };
})();

// ─── Panel controls ──────────────────────────────────────────────────────
// The rows with a value label come from ui/knobs.js.
const { writeKnobs, paintKnobs, refreshKnobs, sidesTogether, marginRange, showSide } = window.createKnobs({
  activeCfg,
  info: currentInfo,
  defaults: lookDefaults,
  paintOthers: paintSwitches,
  changed: requestRender,
  hold: benchBeginDrag,
  release: (input) => { if (onCropPage(input)) crop.releaseSlider(); else benchEndDrag(); }
});

// What depends on the look but has no value label.
function paintSwitches(cfg) {
  const frame = R.FRAMES[cfg.frame];
  setSegActive(els.topTemplateSeg, cfg.topTemplate || 'none');
  setSegActive(els.captionSide, sideOf(cfg));
  els.captionSide.querySelector('[data-val="top"]').disabled = !!frame.patternOnTop;
  setSegActive(els.frameStrip, activeTile(cfg));
  for (const e of document.querySelectorAll('[data-with-margin]')) e.hidden = !!cfg.frameless;
  els.framelessNote.hidden = !cfg.frameless;
  els.frameKnobs.hidden = !!cfg.frameless && !frame.fx;
  els.customBgBlock.hidden = !!cfg.frameless || frame.bg.type !== 'frosted';
  const noCaption = !!cfg.frameless || !!frame.noCaption;
  for (const e of document.querySelectorAll('[data-with-caption]')) e.hidden = noCaption;
  els.captionNoneNote.hidden = !noCaption;
  els.captionNoneNote.textContent = noCaption ? T(frame.noCaption ? 'caption.noneHere' : 'caption.noneWithoutFrame') : '';
  paintSideNote();
  TESTSTRIP.refresh();
}

// Reflect a per-photo cfg into all the DOM controls. Called whenever the
// active photo changes (or apply-to-all rewrites the active photo's EXIF).
function syncControlsFromCfg(cfg) {
  // Guard against a cfg carrying a retired frame name that slipped past the
  // applyPresetToCfg migration path (e.g. a future session where someone
  // hand-edits localStorage). resolveFrame's alias table covers rendering,
  // but the UI sync touches R.FRAMES[cfg.frame] directly below, which would
  // throw on an unknown key. Migrate in place here too.
  const aliases = R.FRAME_ALIASES || {};
  if (cfg.frame && !R.FRAMES[cfg.frame] && aliases[cfg.frame]) {
    cfg.frame = aliases[cfg.frame];
  }
  if (cfg.frame && !R.FRAMES[cfg.frame]) cfg.frame = DEFAULT_FRAME;
  syncRatio(cfg.aspect);
  paintTemplates(cfg);
  paintKnobs(cfg);
  paintInfo(cfg);
  paintDetected();
  syncSignatureFromCfg(cfg);
  syncCollageFromActive();
  syncCustomBgFromCfg(cfg);
  showChosen();
}

// On phones the frames, templates and looks are rows that scroll sideways. The
// chosen one goes to the middle of its row, unless it can be seen already.
let chosenRAF = 0;
function showChosen() {
  chosenRAF ||= requestAnimationFrame(() => {
    chosenRAF = 0;
    for (const item of document.querySelectorAll('#panel-body :is(.seg-wrap, .tiles, .crop-chips) > .active')) {
      const row = item.parentElement;
      const r = row.getBoundingClientRect(), i = item.getBoundingClientRect();
      if (i.left < r.left || i.right > r.right) row.scrollLeft += (i.left + i.right - r.left - r.right) / 2;
    }
  });
}
new ResizeObserver(showChosen).observe(document.getElementById('panel-body'));

function syncCustomBgFromCfg(cfg) {
  const cb = cfg.customBg;
  const has = !!(cb && cb.data);
  els.customBgBlock.classList.toggle('has-image', has);
  els.customBgPreview.hidden = els.customBgName.hidden = els.customBgClearBtn.hidden = !has;
  els.customBgHint.hidden = has;
  if (has) els.customBgPreview.src = cb.data;
  els.customBgName.textContent = has ? cb.name || '' : '';
}

// Layout → number of partner photos required.
const COLLAGE_PARTNERS = { h2: 1, v2: 1, h3: 2, v3: 2, '2x2': 3 };

function syncCollageFromActive() {
  const layout = activeCfg().collage?.layout;
  setSegActive(els.collageLayout, COLLAGE_PARTNERS[layout] ? layout : 'off');
  renderCollageSlots(COLLAGE_PARTNERS[layout] || 0, state.files[state.activeIdx]);
}

// One field per further photo. Another file can be chosen for a filled one,
// or dropped on it.
function renderCollageSlots(count, active) {
  const make = (tag, className, ...children) => {
    const e = document.createElement(tag);
    e.className = className;
    e.append(...children);
    return e;
  };
  els.collageSlots.replaceChildren(...Array.from({ length: count }, (_, i) => {
    const file = active?.partnerFiles[i] || null, n = i + 2;
    const input = make('input', '');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/heic,image/heif,.heic,.heif';
    input.disabled = !active;
    input.addEventListener('change', () => { if (input.files[0]) fillCollageSlot(active, i, input.files[0]); });
    const picture = make('canvas', 'slot-picture');
    const icon = make('span', 'file-drop-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    const field = make('label', 'file-drop', input, make('span', 'file-drop-inner', file ? picture : icon,
      make('span', 'file-drop-copy', make('strong', '', T('collage.photo', { n })),
        make('span', 'file-drop-name', file ? file.name : T(active ? 'collage.choose' : 'collage.needsPhoto')))));
    const slot = make('div', 'file-slot', field);
    if (!file) return slot;
    paintThumb(picture, file);
    const remove = make('button', 'btn', T('collage.clear'));
    remove.type = 'button';
    remove.setAttribute('aria-label', `${T('collage.clear')}, ${T('collage.photo', { n })}`);
    remove.addEventListener('click', () => {
      active.partnerFiles[i] = null;
      syncCollageFromActive();
      els.collageSlots.children[i].querySelector('input').focus({ preventScroll: true });
      requestRender();
      paintTiles();
      setStatus('status.collagePartnerRemoved', null, { name: file.name });
    });
    slot.append(remove);
    return slot;
  }));
}
// The middle of the photo as a square, from the copy that the stage uses too.
async function paintThumb(canvas, file) {
  const bm = await CR.loadBitmap(file).catch(() => null);
  if (!bm) return;
  const side = Math.min(bm.width, bm.height);
  canvas.width = canvas.height = 88;
  R.drawSmall(canvas.getContext('2d'), bm, (bm.width - side) / 2, (bm.height - side) / 2, side, side, 0, 0, 88, 88);
}
async function fillCollageSlot(photo, i, file) {
  try {
    const partner = window.HeicTools.isHeic(file) ? await window.HeicTools.transcode(file) : file;
    await CR.loadBitmap(partner).catch((err) => { throw new Error(humanizeDecodeError(err, partner)); });
    // Undone, removed or another layout while the file was read.
    if (!state.files.includes(photo) || !(i < COLLAGE_PARTNERS[photo.cfg.collage?.layout])) return;
    photo.partnerFiles[i] = partner;
    syncCollageFromActive();
    requestRender();
    paintTiles();
    setStatus('status.collagePartnerSet', null, { n: i + 2, name: partner.name });
  } catch (err) {
    console.warn('[collage]', err);
    setStatus('status.collagePartnerFail', 'err', { msg: err.message });
  }
}

// The Stickers page. Without a sticker there is only the field to choose one.
let stickerShown = '';
function syncSignatureFromCfg(cfg) {
  const sticker = cfg.customLogo, has = !!sticker?.data;
  for (const e of els.stickersPage.querySelectorAll('[data-with-sticker]')) e.hidden = !has;
  for (const e of els.stickersPage.querySelectorAll('[data-without-sticker]')) e.hidden = has;
  if (!has) return;
  // The same picture again would be decoded again.
  if (sticker.data !== stickerShown) els.signaturePreviewImg.src = stickerShown = sticker.data;
  for (const k of SEAL_KNOBS) {
    const v = sticker[k.key] ?? k.rest;   // some old looks lack the opacity
    k.slider.value = v;
    k.readout.textContent = k.text(v);
  }
  setSegActive(els.sealBlendSeg, sticker.blend);
  els.sealFlipToggle.setAttribute('aria-checked', sticker.flipH);
}

// Migrate persisted customLogo schemas to the current v2 shape (1.11.0):
//   v0: { data, type, position: 'br'|'bl'|'bc', scale(fg-rel), opacity }
//   v1: { data, type, position: { anchor, dx, dy }, scale(fg-rel), opacity }
//   v2: { data, type, cx, cy (norm canvas center), scale(canvas-rel),
//         rotation, flipH, blend, opacity }
// It moved from a 9-anchor, fg-clipped overlay to a freely-placed,
// whole-canvas watermark. Migration maps the old anchor → a normalized
// canvas center (table mirrors render.js legacyAnchorCenter, biased inward
// to approximate the old ~20px margin), folds dx/dy (base-1440 px) into
// cx/cy as canvas fractions, and rescales: old scale was fg-width-relative
// and fg ≈ 0.85 of canvas width, so ×0.85 keeps the seal visually the same
// size. New fields default rotation:0 / flipH:false / blend:'normal'.
// Run at every persistence boundary (localStorage load, preset apply,
// share-code decode); customLogoRect also tolerates un-migrated cfg.
function migrateCustomLogo(cl) {
  if (!cl || typeof cl !== 'object') return cl;
  // Already v2 — just backfill any missing additive fields.
  if (cl.cx != null && cl.cy != null && cl.position == null) {
    const out = { ...cl };
    if (out.rotation == null) out.rotation = 0;
    if (out.flipH == null) out.flipH = false;
    if (!out.blend) out.blend = 'normal';
    return out;
  }
  // v0 / v1 → v2.
  const out = { ...cl };
  const pos = out.position;
  let anchor = 'br', dx = 0, dy = 0;
  if (typeof pos === 'string') {
    anchor = pos;
  } else if (pos && typeof pos === 'object') {
    anchor = pos.anchor || 'br';
    dx = Number(pos.dx) || 0;
    dy = Number(pos.dy) || 0;
  }
  const ay = anchor.charAt(0) || 'b', ax = anchor.charAt(1) || 'r';
  let cx = ax === 'l' ? 0.18 : ax === 'c' ? 0.50 : 0.82;
  let cy = ay === 't' ? 0.16 : ay === 'c' ? 0.50 : 0.84;
  cx += dx / 1440; cy += dy / 1440;
  out.cx = Math.max(0, Math.min(1, cx));
  out.cy = Math.max(0, Math.min(1, cy));
  out.scale = Math.max(0.02, Math.min(0.60, (Number(out.scale) || 0.06) * 0.85));
  out.rotation = 0;
  out.flipH = false;
  out.blend = 'normal';
  delete out.position;
  return out;
}

function setSegActive(seg, val) {
  seg.querySelectorAll('button').forEach((b) => {
    const on = b.dataset.val === val;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}

// ─── File selection ──────────────────────────────────────────────────────
async function selectFile(idx) {
  endGestures();
  state.activeIdx = idx;
  renderRail();
  document.dispatchEvent(new CustomEvent('phototools:photo-switched'));
  const f = state.files[idx];
  if (!f) return;
  syncControlsFromCfg(f.cfg);
  syncLookValueDisplay();
  if (!f.normalized) {
    const failed = await f.exifReady;
    if (state.files[state.activeIdx] !== f) return;   // another photo by now
    paintDetected();
    if (failed) {
      console.warn('[exif]', f.file.name, failed);
      setStatus('status.exifFail', 'err');
    }
  }
  refreshExportButtons();
  requestRender();
}

// Reset to the "no photo" state — used when removing the last file.
// Mirrors the visual state the app boots into before any import.
function clearActivePreview() {
  state.activeIdx = -1;
  els.empty.hidden = false;
  const ctx = els.canvas.getContext('2d');
  ctx.clearRect(0, 0, els.canvas.width, els.canvas.height);
  benchProof.drop();
  exitPeek();
  TESTSTRIP.exit();
  TESTSTRIP.refresh();
  refreshTool();
  paintTiles();
  refreshExportButtons();
  if (['export', 'crop'].includes(panel.page())) panel.close();
}

// Removes photos in one undo step. When the shown one goes, the next that is
// left is shown. The entries live on in the undo history, which revokes their
// blob URLs once nothing can bring them back.
function removeFiles(list) {
  endGestures();
  const gone = state.files.filter((f) => list.includes(f));
  if (!gone.length) return;
  const before = state.activeIdx, shown = state.files[before];
  const next = state.files.slice(before).find((f) => !gone.includes(f));
  state.files = state.files.filter((f) => !gone.includes(f));
  for (const f of gone) CR.forgetBitmaps(f.file);
  if (gone.length > 1) setStatus('status.photosRemoved', null, { n: gone.length });
  else setStatus('status.photoRemoved', null, { name: gone[0].file.name });
  if (!state.files.length) {
    clearActivePreview();
    syncControlsFromCfg(state.draftCfg);
    renderRail();
    return;
  }
  const idx = next ? state.files.indexOf(next) : state.files.length - 1;
  if (gone.includes(shown)) {
    selectFile(idx);
  } else {
    state.activeIdx = idx;
    renderRail();
  }
}

// What a new photo starts with: the settings of the shown one, or of the draft
// while there is none, without what belongs to that one photo. A ratio pressed
// last counts, which the shown photo need not have; one that came with a look
// for other photos does not. A side of the margins stays only if it came with
// a look.
function cfgForNewPhoto() {
  const f = state.files[state.activeIdx];
  const cfg = { ...cloneCfg(activeCfg()), exifOverride: {}, collage: null, crop: null, rotation: 0 };
  if (state.draftCfg.aspect !== state.draftLook?.baseline.aspect) cfg.aspect = state.draftCfg.aspect;
  if (f) for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) {
    if (cfg[k] !== null && cfg[k] !== f.look.baseline?.[k]) cfg[k] = f.look.given[k];
  }
  return cfg;
}

const keyOf = (file) => file.name + ':' + file.size + ':' + file.lastModified;
const inRoll = () => new Map(state.files.map((s) => [keyOf(s.heicSource || s.file), s]));
async function mergeFiles(newFiles) {
  const seen = new Set(inRoll().keys());
  const added = [];
  for (const file of newFiles) {
    if (seen.has(keyOf(file))) continue;
    seen.add(keyOf(file));
    // entry.heicSource (if set) keeps the original HEIC file around for
    // exifr — exifr can parse HEIC EXIF directly, but the bitmap pipeline
    // works on the transcoded JPEG (entry.file).
    const entry = { file, url: URL.createObjectURL(file), normalized: null, cfg: null, look: null, heicSource: null, partnerFiles: [] };
    added.push(entry);
  }

  // HEIC is decoded only via libheif-js — browsers don't natively decode it
  // in createImageBitmap. Transcode to JPEG up front so the rest of the
  // pipeline (preview, worker batch, EXIF rewrite) sees only standard formats.
  const heicCount = added.filter((e) => window.HeicTools && window.HeicTools.isHeic(e.file)).length;
  if (heicCount) {
    setStatus('status.heicDecoding', 'busy', { n: heicCount });
  }
  await Promise.all(added.map(async (entry) => {
    if (!window.HeicTools || !window.HeicTools.isHeic(entry.file)) return;
    try {
      const original = entry.file;
      const jpeg = await window.HeicTools.transcode(original);
      // Splice the source HEIC's EXIF into the transcoded JPEG so the
      // exported file preserves Make / Model / focal / aperture / shutter
      // / ISO / lens / date — without this step HEIC sources would lose
      // all metadata round-trip on export.
      const withExif = await window.ExifIO.injectExifFromHeic(original, jpeg);
      entry.heicSource = original;
      URL.revokeObjectURL(entry.url);
      entry.file = new File([withExif], jpeg.name, {
        type: 'image/jpeg',
        lastModified: original.lastModified || Date.now()
      });
      entry.url = URL.createObjectURL(entry.file);
    } catch (err) {
      entry._heicFail = err;
    }
  }));

  // Probe each new file via createImageBitmap before adding to state.files.
  // Truncated downloads and renamed non-image files all surface here.
  // Probing in parallel keeps it fast for big batches; failures are dropped
  // with a friendly localized error message shown as a toast.
  const rejected = [];
  await Promise.all(added.map(async (entry) => {
    if (entry._heicFail) {
      rejected.push({ name: entry.file.name, reason: humanizeDecodeError(entry._heicFail, entry.file) });
      URL.revokeObjectURL(entry.url);
      entry._broken = true;
      return;
    }
    try {
      // loadBitmap will populate the bitmap cache so the subsequent preview
      // render reuses the decoded ImageBitmap rather than decoding again.
      await CR.loadBitmap(entry.file);
    } catch (err) {
      rejected.push({ name: entry.file.name, reason: humanizeDecodeError(err, entry.file) });
      URL.revokeObjectURL(entry.url);
      entry._broken = true;
    }
  }));

  // Added to the roll as it is now, with the look as it is now: photos can come
  // and go while these decode, and a look or a sticker can be chosen.
  const there = inRoll();
  const arrived = added.filter((e) => !e._broken && !there.has(keyOf(e.heicSource || e.file)));
  const cfg = cfgForNewPhoto();
  const look = { ...activeLook(), given: captureLookBaseline(cfg) };
  // A collage belongs to one photo; a layout chosen before there was any waits
  // for the first.
  const waiting = state.files.length ? null : state.draftCfg.collage;
  arrived.forEach((entry, i) => {
    entry.cfg = { ...cloneCfg(cfg), collage: i ? null : waiting };
    entry.partnerFiles.length = COLLAGE_PARTNERS[entry.cfg.collage?.layout] || 0;
    entry.look = look;
  });
  state.files = [...state.files, ...arrived];

  // Resolves with the error, if there was one.
  for (const entry of arrived) {
    entry.exifReady = uploadForExif(entry.heicSource || entry.file)
      .then((r) => { entry.normalized = r.normalized; entry.rawExif = r.slim; })
      .catch((err) => { entry.normalized = {}; return err; });
  }

  if (rejected.length) {
    const msg = rejected.length === 1
      ? `${rejected[0].name}: ${rejected[0].reason}`
      : T('status.decodeFailMany', { n: rejected.length });
    setStatus(msg, 'err');
    if (rejected.length > 1) console.warn('[import] rejected files:', rejected);
  } else {
    TOAST.settle();
  }
  return arrived;
}

// Every import ends here: add the photos, show the first new one.
async function importFiles(files) {
  endGestures();
  const wasEmpty = !state.files.length;
  const arrived = await mergeFiles(files);
  renderRail();
  if (!arrived.length) {
    // Another reason than being there already was said by mergeFiles.
    const there = inRoll(), again = files.map((file) => there.get(keyOf(file)));
    if (again.length && again.every(Boolean)) {
      await selectFile(state.files.indexOf(again[0]));
      setStatus('status.alreadyThere');
    }
    return 0;
  }
  // A look is the first thing to choose for new photos.
  if (wasEmpty) panel.show('looks');
  await selectFile(state.files.indexOf(arrived[0]));
  return arrived.length;
}

// Browsers name the same failure differently, and in English. So this says it
// in our words, and what they said goes to the console.
function humanizeDecodeError(err, file) {
  console.warn('[decode]', file.name, err);
  const ext = (file.name.match(/\.([^.]+)$/) || ['',''])[1].toLowerCase();
  const mime = (file.type || '').toLowerCase();
  // HEIC arrives here only when libheif-js itself failed (corrupt bitstream,
  // wasm load error, etc.) — the import path transcodes successful HEICs to
  // JPEG before probing.
  if (ext === 'heic' || ext === 'heif' || mime.includes('heic') || mime.includes('heif')) {
    return T('status.decodeHeicFail');
  }
  if (mime && mime !== 'image/jpeg' && mime !== 'image/png') {
    return T('status.decodeUnsupported', { mime });
  }
  return T('status.decodeBroken');
}

els.fileInput.addEventListener('change', async () => {
  const files = Array.from(els.fileInput.files || []);
  if (!files.length) return;
  setStatus('status.reading', 'busy');
  await importFiles(files);
  els.fileInput.value = '';
});

// ─── Tiles: the photo in each frame and look, its caption in each style ───
// They are drawn for the open page only, one after another, and must never
// delay the photo on the stage: they wait until its picture is finished and
// nothing was touched for a moment. Seal, background, crop and rotation stay
// the photo's own, as when choosing the tile.
const TILE_QUIET_MS = 300;
const TILE_PAUSE_MS = 16;
const tilePictures = new WeakMap();   // canvas → draw(canvas, photo or undefined): false if it can't
let tileRun = 0;

const hands = { mouse: false, fingers: 0, last: 0 };
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  addEventListener(type, (e) => {
    if (e.pointerType === 'touch') return;   // cancelled as soon as it scrolls
    const down = e.buttons !== 0;
    if (down || hands.mouse) hands.last = performance.now();
    hands.mouse = down;
  }, { capture: true, passive: true });
}
for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
  addEventListener(type, (e) => { hands.fingers = e.touches.length; hands.last = performance.now(); }, { capture: true, passive: true });
}
addEventListener('keydown', () => { hands.last = performance.now(); }, true);

function tileMayStart() {
  const f = state.files[state.activeIdx];
  return (!f || pictureOf === f) && !state.rendering && !state.pendingRender && !renderRAF
    && !benchDrag.settleTimer && !benchStrip.busy && !hands.mouse && !hands.fingers
    && performance.now() - hands.last >= TILE_QUIET_MS;
}

function tilePicture(draw) {
  const canvas = document.createElement('canvas');
  canvas.className = 'tile-shot';
  canvas.setAttribute('aria-hidden', 'true');
  tilePictures.set(canvas, draw);
  return canvas;
}
// dress(cfg) changes a copy of the photo's settings, false if it can't.
const photoWearing = (dress, scale) => async (canvas, f) => {
  if (!f) return false;
  const cfg = cloneCfg(f.cfg);
  if (!dress(cfg)) return false;
  await CR.renderPreview(canvas, {
    file: f.file,
    partnerFiles: f.partnerFiles,
    cfg: snapshotCfgForRender(cfg),
    normExif: buildExifForFile(f),
    logos: state.logos,
    fontFaceCss: state.fontFaceCss,
    customScale: scale,
    transient: true
  });
  return true;
};
// The sign stands in for the picture until there is one.
function buildTile({ sign, signClass, label, draw }) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'tile';
  sign.classList.add('tile-sign', ...signClass.split(' '));
  sign.setAttribute('aria-hidden', 'true');
  const pic = document.createElement('span');
  pic.className = 'tile-pic';
  pic.append(tilePicture(draw), sign);
  const name = document.createElement('span');
  name.className = 'tile-label';
  name.dataset.i18n = label;
  name.textContent = T(label);
  tile.append(pic, name);
  return tile;
}

async function paintTiles() {
  const run = ++tileRun;
  const active = state.files[state.activeIdx];
  if (!active) for (const c of document.querySelectorAll('.tile-shot')) c.classList.remove('is-painted');
  const body = document.getElementById('panel-body');
  const todo = [...body.querySelectorAll('.panel-page:not([hidden]) .tile-shot')];
  if (!todo.length || !state.logos) return;
  await active?.exifReady;
  const inView = (c) => {
    const { left, right, top, bottom } = c.parentElement.getBoundingClientRect(), b = body.getBoundingClientRect();
    return right > b.left && left < b.right && bottom > b.top && top < b.bottom;
  };
  for (;;) {
    while (run === tileRun && !tileMayStart()) await new Promise((r) => setTimeout(r, 50));
    if (run !== tileRun || !todo.length) return;
    const canvas = todo.splice(Math.max(0, todo.findIndex(inView)), 1)[0];
    const shot = document.createElement('canvas');
    let drawn = false;
    try { drawn = await tilePictures.get(canvas)(shot, active); }
    catch (err) { console.warn('[tile]', err); }
    if (run !== tileRun) return;
    canvas.classList.toggle('is-painted', drawn);
    if (!drawn) continue;
    canvas.width = shot.width;
    canvas.height = shot.height;
    canvas.getContext('2d').drawImage(shot, 0, 0);
    await new Promise((r) => setTimeout(r, TILE_PAUSE_MS));
  }
}
document.addEventListener('phototools:photo-switched', () => { hands.last = performance.now(); paintTiles(); });

// ─── Paper ratio ────────────────────────────────────────────────────────
// The first button is no ratio: the paper follows the photo. The last one opens
// fields for any other ratio, a "W:H" token like the rest. The one last used is
// kept on this device.
const ASPECT_CUSTOM_LS = 'phototools.aspectCustom';
function ratioToken(w, h) {   // null unless between 1:10 and 10:1
  const token = [w, h].map((n) => Math.round(Number(n) * 100) / 100).join(':');
  return R.parseAspectRatio(token) ? token : null;
}
function savedRatio() {
  try {
    const { w, h } = JSON.parse(localStorage.getItem(ASPECT_CUSTOM_LS));
    const token = ratioToken(w, h);
    if (token && !R.BASE_PRESETS[token]) return token;
  } catch (_) {}
  return '3:2';
}
function saveRatio(token) {
  const [w, h] = token.split(':').map(Number);
  try { localStorage.setItem(ASPECT_CUSTOM_LS, JSON.stringify({ w, h })); } catch (_) {}
}
function markRatio(token) {
  setSegActive(els.aspectSeg, R.BASE_PRESETS[token] ? token : 'custom');
  setSegActive(els.ratioMore, token);
  els.ratioBad.hidden = true;
}
function syncRatio(token) {
  markRatio(token);
  els.ratioCustom.hidden = !!R.BASE_PRESETS[token];
  if (token === 'fit') return;   // the fields keep what is in them
  [els.ratioW.value, els.ratioH.value] = token.split(':');
}
// The only place that remembers a ratio for later photos. A look, a link or a
// copy brings its own without being asked for one.
function writeRatio(token) {
  const cfg = activeCfg();
  cfg.aspect = state.draftCfg.aspect = token;
  rememberRatio(token);
  if (!R.BASE_PRESETS[token]) saveRatio(token);
  paintKnobs(cfg);   // some defaults follow the ratio
  paintTemplates(cfg);
  requestRender();
  paintTiles();
  if (state.files.some((f) => f.cfg.aspect !== token)) {
    setStatus('status.ratioOnlyHere', null, null, { key: 'frame.ratioToAll', vars: { n: state.files.length }, run: () => ratioToAll(token) });
  } else TOAST.takeBack('status.ratioOnlyHere');
}
// To every photo, also to those edited on their own. It counts as given to all
// of them together, so none leaves the group or joins it by this.
function ratioToAll(token) {
  for (const f of state.files) {
    f.cfg.aspect = token;
    f.look = { ...f.look, given: { ...f.look.given, aspect: token } };
  }
  syncControlsFromCfg(activeCfg());
  requestRender();
  paintTiles();
  setStatus('status.ratioAll', null, { n: state.files.length });
}
els.aspectSeg.addEventListener('click', (e) => {
  const val = e.target.closest('button')?.dataset.val;
  const open = !els.ratioCustom.hidden;
  if (!val || val === 'custom' && open && !R.BASE_PRESETS[activeCfg().aspect]) return;
  const token = val === 'custom' ? savedRatio() : val;
  writeRatio(token);
  syncRatio(token);
});
els.ratioMore.addEventListener('click', (e) => {
  const token = e.target.closest('button')?.dataset.val;
  if (!token) return;
  writeRatio(token);
  syncRatio(token);
});
for (const field of [els.ratioW, els.ratioH]) {
  // The fields stay as typed and in place, even when 1:1 comes by on the way.
  field.addEventListener('input', () => {
    const { value: w } = els.ratioW, { value: h } = els.ratioH;
    if (!w || !h) return;
    const token = ratioToken(w, h);
    els.ratioBad.hidden = !!token;
    if (!token) return;
    writeRatio(token);
    markRatio(token);
  });
  field.addEventListener('change', () => { if (!field.value) syncRatio(activeCfg().aspect); });
}

// ─── Caption style ───────────────────────────────────────────────────────
// `passport` can no longer be chosen; a photo that has it keeps it.
const TEMPLATES = ['minimal-text', 'tech-stack', 'spec-grid', 'spec-rail', 'brand-logo', 'brand-right', 'wordmark', 'headline', 'date-lens', 'slate', 'passport'];
// Said, not forbidden: these have more lines than fit below the photo there.
// Only with a fixed ratio; paper that follows the photo makes room for them.
const TIGHT_TEMPLATES = { instax: ['slate', 'tech-stack'], torn: ['slate', 'tech-stack'] };
// Fills the gaps in a tile that would be empty with the info and fields as they are.
const SAMPLE_INFO = {
  make: 'Fujifilm', model: 'X-T5', focalLength: '35mm', fNumber: 'F2', exposureTime: '1/250s', iso: 'ISO400',
  lensMake: 'Fujifilm', lensModel: 'XF35mmF1.4 R', date: '2026.05.01', author: '', gps: '39.9042°N · 116.4074°E', latitude: 39.9042, longitude: 116.4074
};

// Fields that are off at first and that a style is about. Choosing it with none
// of them on switches them on, or its own content would be missing. Not the
// place: nobody should show it by accident.
const STYLE_FIELDS = { 'date-lens': ['date', 'lens'], headline: ['date', 'gps'] };
function fieldsFor(template, fields) {
  const own = STYLE_FIELDS[template] || [];
  return own.some((k) => fields[k]) ? fields
    : { ...fields, ...Object.fromEntries(own.filter((k) => k !== 'gps').map((k) => [k, true])) };
}

let isEmpty = () => false;   // was this found to have nothing to show?
function paintTemplates(cfg) {
  setSegActive(els.templateStrip, cfg.template);
  els.templateStrip.querySelector('[data-val="passport"]').hidden = cfg.template !== 'passport';
  const tight = cfg.aspect !== 'fit' && !!TIGHT_TEMPLATES[cfg.frame]?.includes(cfg.template);
  const text = isEmpty(cfg) ? T('caption.styleEmpty') : tight ? T('caption.compat.narrow') : '';
  els.templateHint.hidden = !text;
  els.templateHint.textContent = text;
}
const captionIn = (template) => async (canvas, f) => {
  const cfg = activeCfg();
  const textStyle = cfg.captionForceOverlay ? 'light' : R.FRAMES[cfg.frame].textStyle;
  const opts = { template, textStyle, logos: state.logos, fontFaceCss: state.fontFaceCss };
  const info = buildExifForFile(f);
  const known = Object.fromEntries(Object.entries(info).filter(([, value]) => value));
  // Some styles draw their lines also around nothing.
  const hasInfo = hasMeaningfulExif(info) || !!info.author || !!info.gps;
  const draw = (target, showFields) => hasInfo && CR.renderCaption(target, { ...opts, normExif: info, showFields });
  if (f && template === cfg.template) {
    const drawsNow = await draw(document.createElement('canvas'), cfg.showFields);
    isEmpty = (c) => !drawsNow && c === cfg && c.template === template;
    paintTemplates(activeCfg());
  }
  const drawn = await draw(canvas, fieldsFor(template, cfg.showFields)) || await CR.renderCaption(canvas, { ...opts, normExif: { ...SAMPLE_INFO, ...known }, showFields: { ...cfg.showFields, brand: true, model: true, date: true, lens: true } });
  els.templateStrip.querySelector(`[data-val="${template}"]`).dataset.text = textStyle;
  return drawn;
};
els.templateStrip.append(...TEMPLATES.map((name) => {
  const sign = document.createElement('span');
  sign.textContent = 'Aa';
  const tile = buildTile({ sign, signClass: 'tile-letters', label: 'caption.templates.' + name, draw: captionIn(name) });
  tile.dataset.val = name;
  tile.setAttribute('role', 'radio');
  tile.addEventListener('click', () => {
    const cfg = activeCfg();
    cfg.template = name;
    cfg.showFields = fieldsFor(name, cfg.showFields);
    paintTemplates(cfg);
    paintInfo(cfg);
    paintTiles();
    showChosen();
    requestRender();
  });
  return tile;
}));

// ─── Caption position ────────────────────────────────────────────────────
const sideOf = (cfg) => cfg.captionForceOverlay ? 'photo' : cfg.captionSide || 'bottom';
els.captionSide.addEventListener('click', (e) => {
  const side = e.target.closest('button')?.dataset.val;
  const cfg = activeCfg();
  if (!side || side === sideOf(cfg)) return;
  // The badge and a caption above the photo share one place.
  const badgeOff = side === 'top' && cfg.topTemplate !== 'none';
  writeKnobs({
    captionForceOverlay: side === 'photo',
    captionSide: side === 'photo' || side === 'bottom' ? null : side,
    ...(badgeOff && { topTemplate: 'none' })
  });
  gaveWay = badgeOff ? { cfg, what: 'badge' } : null;
  paintSideNote();
  paintTiles();
});
els.topTemplateSeg.addEventListener('click', (e) => {
  const val = e.target.closest('button')?.dataset.val;
  const cfg = activeCfg();
  if (!val || val === cfg.topTemplate) return;
  const captionDown = val !== 'none' && sideOf(cfg) === 'top';
  writeKnobs({ topTemplate: val, ...(captionDown && { captionSide: null }) });
  gaveWay = captionDown ? { cfg, what: 'caption' } : null;
  paintSideNote();
  els.topTemplateNote.scrollIntoView({ block: 'nearest' });   // the last line of the page
});
// What the other of the two did, said below the control that was pressed.
let gaveWay = null;
const ONE_LINE = ['minimal-text', 'wordmark', 'date-lens'];
// The caption goes elsewhere when the chosen side has too little room. Where it
// only just fits it gets close to the edge, or smaller where the paper follows
// the photo.
function paintSideNote() {
  const cfg = activeCfg();
  const side = sideOf(cfg);
  const { caption, scale, fit } = pictureOf && pictureOf === state.files[state.activeIdx] && layoutShown || {};
  const where = { overlay: 'photo', none: undefined }[caption?.placement] || caption?.placement;
  const isTight = fit ? where !== 'photo' && caption.zoom < 0.8
    : cfg.captionSide && caption?.height < (ONE_LINE.includes(cfg.template) ? 56 : 100) * scale;
  const gone = gaveWay?.cfg === cfg && gaveWay.what;
  const moved = where && where !== side ? T('caption.noRoom.' + side, { where: T('caption.where.' + where) })
    : isTight ? T('caption.tight')
    : R.FRAMES[cfg.frame].patternOnTop ? T('caption.patternOnTop') : '';
  const text = [gone === 'badge' && side === 'top' && T('caption.badgeOff'), moved].filter(Boolean).join('\n');
  els.captionSideNote.hidden = !text;
  els.captionSideNote.textContent = text;
  els.topTemplateNote.hidden = !(gone === 'caption' && side === 'bottom' && cfg.topTemplate !== 'none');
  els.topTemplateNote.textContent = T('caption.captionDown');
}

// ─── Frames ─────────────────────────────────────────────────────────────
// A frame starts from its own defaults: its knobs, the shadow, the radius and
// the edge margins (film-35's sprocket boost must kick in even if the previous
// frame had paddingTop: 0). What stays says what the user wants to make, not
// how this frame is tuned. Coming back to a frame gives back what was set there.
const NO_FRAME = 'none';
// Some frames are registered under an old name too.
const FRAME_TILES = Object.keys(R.FRAMES).filter((name, i, all) => all.findIndex((n) => R.FRAMES[n] === R.FRAMES[name]) === i);
const KEPT_ON_FRAME_CHANGE = ['frame', 'aspect', 'template', 'padding', 'captionHeight', 'frameless'];
const frameMemory = new WeakMap();   // photo, or `state` without one → { frame: its values }

const tileOfFrame = (frame) => FRAME_TILES.find((n) => R.FRAMES[n] === R.FRAMES[frame]);
const memoryOwner = () => state.files[state.activeIdx] || state;
// A frame with `fx` makes a picture of its own from the photo, so it is a frame
// also without paper around it, and that is one of its settings.
const frameValues = (cfg) => Object.fromEntries(LOOK_KEYS
  .filter((k) => !KEPT_ON_FRAME_CHANGE.includes(k) || k === 'frameless' && R.FRAMES[cfg.frame].fx).map((k) => [k, cfg[k]]));

function activeTile(cfg) {
  return cfg.frameless && !R.FRAMES[cfg.frame].fx ? NO_FRAME : tileOfFrame(cfg.frame);
}
// What choosing a tile writes. Its picture is drawn from the same values.
function cfgForFrame(name) {
  const cfg = activeCfg();
  if (name === activeTile(cfg)) return {};
  const now = tileOfFrame(cfg.frame);
  const frameless = name === NO_FRAME;
  const next = !frameless ? name : R.FRAMES[now].fx ? DEFAULT_FRAME : now;
  if (next === now) return { frameless };
  return { frameless, frame: next, ...(frameMemory.get(memoryOwner())?.[next] || frameValues(lookDefaults(next))) };
}
function chooseFrame(name) {
  const cfg = activeCfg();
  const values = cfgForFrame(name);
  if (values.frame) {
    const owner = memoryOwner();
    frameMemory.set(owner, { ...frameMemory.get(owner), [tileOfFrame(cfg.frame)]: frameValues(cfg) });
  }
  if ('frameless' in values) {
    Object.assign(cfg, values);
    paintKnobs(cfg);
    paintTemplates(cfg);
    requestRender();
    paintTiles();
  }
  showChosen();
}
// A small photo on the paper of a frame, until there is a real picture.
function frameSign(name) {
  const { bg } = R.FRAMES[name] || {};
  const sign = document.createElement('span');
  if (bg) sign.style.setProperty('--c', bg.color || 'linear-gradient(135deg, #3d4a52, #17191c)');
  return { sign, signClass: bg ? 'tile-frame' : 'tile-frame is-none' };
}
els.frameStrip.append(...[NO_FRAME, ...FRAME_TILES].map((name) => {
  const tile = buildTile({
    ...frameSign(name), label: name === NO_FRAME ? 'frame.noFrame' : 'frame.styles.' + name,
    draw: photoWearing((cfg) => Object.assign(cfg, cfgForFrame(name)), 0.1)
  });
  tile.dataset.val = name;
  tile.setAttribute('role', 'radio');
  tile.addEventListener('click', () => chooseFrame(name));
  return tile;
}));

// ─── Photo info: is it in the caption, and what does it say ──────────────
// [key in showFields, key in exifOverride, its input]. The typed value wins over
// what the file says; an empty field goes back to that.
const INFO_FIELDS = [
  ['brand', 'make'],
  ['model', 'model'],
  ['focal', 'focalLength', { type: 'number', step: 1 }],
  ['aperture', 'fNumber', { type: 'number', step: 0.1 }],
  ['shutter', 'exposureTime'],
  ['iso', 'iso', { type: 'number', step: 1 }],
  ['lens', 'lensModel'],
  ['date', 'dateTimeOriginal'],
  ['author', 'author'],
  ['flash', 'flash'],
  ['gps', 'gps']   // one field for latitude and longitude
].map(([show, key, attrs]) => buildInfoRow(show, key, attrs));

function buildInfoRow(show, key, attrs = { type: 'text' }) {
  const make = (tag, props, ...children) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  };
  const label = 'caption.fields.' + show;
  const name = make('span', { textContent: T(label) });
  name.dataset.i18n = label;
  const on = make('input', { type: 'checkbox', className: 'knob-switch', id: 'show-' + show });
  on.setAttribute('role', 'switch');
  on.dataset.key = show;
  const field = key === 'flash'
    ? make('select', {}, ...['', 'fired', 'off'].map((value) => make('option', { value })))
    : make('input', { ...attrs, autocomplete: 'off', spellcheck: false });
  if (attrs.type === 'number') field.inputMode = 'decimal';
  field.id = 'exif-' + key;
  field.setAttribute('aria-label', T(label));
  field.dataset.i18nAriaLabel = label;
  const back = make('button', { type: 'button', className: 'field-reset', textContent: '↺', title: T('exif.useDetected') });
  back.dataset.i18nTitle = back.dataset.i18nAriaLabel = 'exif.useDetected';
  back.setAttribute('aria-label', T('exif.useDetected'));
  const note = make('p', { className: 'field-detected', id: field.id + '-note' });
  field.setAttribute('aria-describedby', note.id);
  const row = make('div', { className: 'field-row' },
    make('label', { className: 'field-on' }, on, name), make('span', { className: 'field-value' }, field, back), note);
  const f = { show, key, on, field, back, note, row, detected: '', wrong: false };

  on.addEventListener('change', () => {
    activeCfg().showFields[show] = on.checked;
    requestRender();
    paintTiles();
  });
  field.addEventListener('input', () => write(field.value.trim()));
  field.addEventListener('change', () => {   // when the field is left
    f.wrong = key === 'gps' && !!field.value.trim() && !R.parseGps(field.value);
    paintInfoRow(f);
  });
  back.addEventListener('click', () => {
    field.value = '';
    write('');
    if (document.body.dataset.nav === 'keys') field.focus();
  });
  function write(text) {
    f.wrong = false;
    const { exifOverride: typed, showFields } = activeCfg();
    const has = () => (key === 'gps' ? 'latitude' : key) in typed;
    const had = has();
    const place = key === 'gps' && R.parseGps(text);
    if (key === 'gps') {
      if (place) Object.assign(typed, { latitude: String(place.latitude), longitude: String(place.longitude) });
      else if (!text) { delete typed.latitude; delete typed.longitude; }
    } else if (text) typed[key] = text;
    else delete typed[key];
    // Who fills in a field wants to see it.
    if (has() && !had) showFields[show] = on.checked = true;
    paintInfoRow(f);
    if (key === 'gps' && text && !place) return;   // not a place yet
    requestRender();
    paintTiles();
  }
  return f;
}
els.infoFields.append(...INFO_FIELDS.map((f) => f.row));

// The second line of a row and its button, which only a typed value has.
function paintInfoRow({ key, field, back, note, row, detected, wrong }) {
  const typed = field.value !== '';
  row.classList.toggle('is-typed', typed);
  row.classList.toggle('is-wrong', wrong);
  field.setAttribute('aria-invalid', wrong);
  back.hidden = !typed;
  note.textContent = !typed ? '' : wrong ? T('exif.badPlace') : detected && T('exif.detected', { value: detected });
  note.hidden = !note.textContent;
}
// What the photo's own settings say.
function paintInfo(cfg) {
  const { latitude = '', longitude = '', ...typed } = cfg.exifOverride;
  if (latitude || longitude) typed.gps = `${latitude}, ${longitude}`;
  for (const f of INFO_FIELDS) {
    f.on.checked = !!cfg.showFields[f.show];
    f.field.value = typed[f.key] ?? '';
    f.wrong = false;
    paintInfoRow(f);
  }
}
// What was read from the file. It can come late, so it leaves alone what is
// being typed.
function paintDetected() {
  const f = state.files[state.activeIdx];
  const info = f?.normalized;
  const found = info ? {
    ...info,
    dateTimeOriginal: info.date,
    flash: info.flashFired ? T('exif.flashFired') : info.flash ? T('exif.flashOff') : ''
  } : {};
  for (const row of INFO_FIELDS) {
    row.detected = String(found[row.key] || '');
    const empty = info ? T('exif.notFound') : '';
    if (row.key === 'flash') {
      const [auto, fired, off] = row.field.options;
      auto.textContent = row.detected ? T('exif.flashAuto', { value: row.detected }) : empty || '—';
      fired.textContent = T('exif.flashFired');
      off.textContent = T('exif.flashOff');
    } else row.field.placeholder = row.detected || empty;
    paintInfoRow(row);
  }
  els.exifWarn.hidden = !info || hasMeaningfulExif(info);
}

// Initialize UI to the draft cfg's frame defaults.
syncControlsFromCfg(state.draftCfg);

// ─── Export page: the same for every photo ───────────────────────────────
function onChoice(seg, choose) {
  seg.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) choose(btn.dataset.val);
  });
}
function syncQuality() {
  setSegActive(els.quality, state.quality);
  document.getElementById('quality-help').textContent = T('export.qualityHelp.' + state.quality);
}
onChoice(els.quality, (quality) => { state.quality = quality; syncQuality(); });
syncQuality();
onChoice(els.format, (format) => { state.format = format; setSegActive(els.format, format); syncMetadata(); });
setSegActive(els.format, state.format);

// What an exported JPEG says about the shot: 'keep' | 'noGps' | 'none'.
// Remembered on this device; it isn't part of a look.
const METADATA_KEY = 'phototools.metadata';
const metadataSeg = document.getElementById('metadata-seg');
function syncMetadata() {
  setSegActive(metadataSeg, state.metadata);
  document.getElementById('metadata-help').textContent = T('export.metadata.help.' + (state.format === 'png' ? 'png' : state.metadata));
}
function setMetadata(mode) {
  state.metadata = mode;
  try { localStorage.setItem(METADATA_KEY, mode); } catch (_) {}
  syncMetadata();
}
onChoice(metadataSeg, setMetadata);
try {
  const saved = localStorage.getItem(METADATA_KEY);
  if (['keep', 'noGps', 'none'].includes(saved)) state.metadata = saved;
} catch (_) {}
syncMetadata();

// Will this photo's export say where it was taken?
function exportsLocation(f) {
  if (state.metadata !== 'keep' || state.format !== 'jpeg') return false;
  const typed = f.cfg.exifOverride || {};
  if (typed.latitude && typed.longitude) return true;
  return f.normalized?.latitude != null;
}

// ─── Sticker ────────────────────────────────────────────────────────────
// `customLogo` in cfg, "signature" and "seal" in older names. There is one,
// the same on every photo: each change goes to all of them, to the draft and
// to localStorage.
const SIGNATURE_STORAGE_KEY = 'phototools.customLogo';
const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024;

function readSignatureFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

// Many hand-authored SVGs ship with only a viewBox and no width/height attrs.
// Chrome's createImageBitmap rejects such blobs, which silently nukes the
// sticker in batch export (the worker has no HTMLImageElement fallback).
// Patching the dataURL once at upload time is cheaper and more robust than
// guarding every decode site downstream.
function ensureSvgDimensions(dataURL) {
  if (!/^data:image\/svg/i.test(dataURL)) return dataURL;
  const comma = dataURL.indexOf(',');
  if (comma < 0) return dataURL;
  const meta = dataURL.slice(0, comma);
  const body = dataURL.slice(comma + 1);
  let svgText;
  try {
    svgText = /;base64/i.test(meta)
      ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)))
      : decodeURIComponent(body);
  } catch (_) { return dataURL; }
  let doc;
  try { doc = new DOMParser().parseFromString(svgText, 'image/svg+xml'); }
  catch (_) { return dataURL; }
  const root = doc && doc.documentElement;
  if (!root || root.nodeName !== 'svg' || root.querySelector('parsererror')) return dataURL;
  const hasW = root.hasAttribute('width');
  const hasH = root.hasAttribute('height');
  if (hasW && hasH) return dataURL;
  const vb = root.getAttribute('viewBox');
  if (!vb) return dataURL;
  const parts = vb.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !isFinite(n)) || parts[2] <= 0 || parts[3] <= 0) {
    return dataURL;
  }
  if (!hasW) root.setAttribute('width', String(parts[2]));
  if (!hasH) root.setAttribute('height', String(parts[3]));
  const out = new XMLSerializer().serializeToString(doc);
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out);
}

// Sticker and custom background survive a reload.
function storeImage(key, payload) {
  try {
    if (payload) localStorage.setItem(key, JSON.stringify(payload));
    else localStorage.removeItem(key);
  } catch (_) { /* private mode / quota — non-fatal */ }
}

function applyCustomLogoEverywhere(payload) {
  state.draftCfg.customLogo = payload ? { ...payload } : null;
  for (const f of state.files) {
    f.cfg.customLogo = payload ? { ...payload } : null;
  }
  if (!benchStrip.busy) storeImage(SIGNATURE_STORAGE_KEY, payload);   // the strip only looks
}
function setSeal(sticker) {
  applyCustomLogoEverywhere(sticker);
  syncSignatureFromCfg(activeCfg());
  requestRender();
}
function removeSeal() {
  setSeal(null);
  els.signatureInput.focus({ preventScroll: true });   // what had the focus is gone
  setStatus('status.sealRemoved');
}
const SEAL_PLACE = { cx: 0.85, cy: 0.88, scale: 0.10, rotation: 0 };

els.signatureInput.addEventListener('change', async () => {
  const file = els.signatureInput.files && els.signatureInput.files[0];
  els.signatureInput.value = '';
  if (!file) return;
  if (file.size > SIGNATURE_MAX_BYTES) {
    setStatus('status.signatureTooBig', 'err', { mb: (file.size / 1024 / 1024).toFixed(1) });
    return;
  }
  try {
    const raw = await readSignatureFile(file);
    const data = ensureSvgDimensions(raw);
    const type = /^data:image\/svg/i.test(data) ? 'svg' : 'png';
    // Another image takes the place and the look of the one before.
    setSeal({ ...SEAL_PLACE, flipH: false, blend: 'normal', opacity: 1, ...activeCfg().customLogo, data, type });
    setStatus('status.signatureLoaded');
  } catch (err) {
    console.error('[signature]', err);
    setStatus('status.signatureFail', 'err', { msg: err.message });
  }
});

els.signatureClearBtn.addEventListener('click', removeSeal);

function patchSeal(patch) {
  const sticker = activeCfg().customLogo;
  if (sticker) setSeal({ ...sticker, ...patch });
}
const SEAL_KNOBS = [
  { id: 'signature-opacity', key: 'opacity', rest: 1, text: (v) => Math.round(v * 100) + '%' },
  { id: 'seal-size', key: 'scale', rest: SEAL_PLACE.scale, text: (v) => Math.round(v * 100) + '%' },
  { id: 'seal-angle', key: 'rotation', rest: SEAL_PLACE.rotation, text: (v) => Math.round(v) + '°' }
].map((k) => ({ ...k, slider: document.getElementById(k.id), readout: document.getElementById(k.id + '-val') }));
for (const { key, rest, slider, readout } of SEAL_KNOBS) {
  slider.addEventListener('input', () => patchSeal({ [key]: Number(slider.value) }));
  readout.addEventListener('click', () => patchSeal({ [key]: rest }));
}
for (const [id, by] of [['seal-left', -90], ['seal-right', 90]]) {
  document.getElementById(id).addEventListener('click', () => {
    const angle = activeCfg().customLogo.rotation + by;
    patchSeal({ rotation: angle > 180 ? angle - 360 : angle < -180 ? angle + 360 : angle });
  });
}
document.getElementById('seal-reset').addEventListener('click', () => patchSeal(SEAL_PLACE));
els.sealFlipToggle.addEventListener('click', () => patchSeal({ flipH: !activeCfg().customLogo.flipH }));
els.sealBlendSeg.addEventListener('click', (e) => {
  const blend = e.target.closest('button')?.dataset.val;
  if (blend) patchSeal({ blend });
});

// ─── Collage (2–4 photos in one frame) wiring ───────────────────────────
els.collageLayout.addEventListener('click', (e) => {
  const v = e.target.closest('button')?.dataset.val;
  const cfg = activeCfg();
  if (!v || v === (cfg.collage?.layout || 'off')) return;
  cfg.collage = COLLAGE_PARTNERS[v] ? { layout: v } : null;
  // Keeps the photos already chosen, as far as the new layout has room.
  const active = state.files[state.activeIdx];
  if (active) active.partnerFiles.length = COLLAGE_PARTNERS[v] || 0;
  syncCollageFromActive();
  requestRender();
  paintTiles();
  if (cfg.collage) panel.raise();   // to the photos that it needs
});

// Hydrate from localStorage on boot so a returning user finds their sticker
// pre-loaded. Falls through silently when storage is unavailable or empty.
(function hydrateSignature() {
  try {
    const raw = localStorage.getItem(SIGNATURE_STORAGE_KEY);
    if (!raw) return;
    const payload = JSON.parse(raw);
    if (payload && payload.data) {
      // Migrate legacy schema (string position) to the current shape so
      // every downstream consumer sees the same { anchor, dx, dy } object.
      state.draftCfg.customLogo = migrateCustomLogo(payload);
      syncSignatureFromCfg(state.draftCfg);
    }
  } catch (_) { /* malformed entry — drop silently */ }
})();

// ─── Custom bg image (frosted bg replacement) wiring ────────────────────
// Same shape as signature: upload cascades to draftCfg + every loaded photo
// + localStorage. Uploads of any size are accepted but downscaled to
// CUSTOMBG_MAX_EDGE long-edge and re-encoded as JPEG q=0.85 before storage —
// the bg gets blurred anyway, so a 4K source contributes zero visual benefit
// over a 1920px one and would balloon localStorage. CUSTOMBG_HARD_CAP is
// only there to refuse genuinely insane files (decoding a 100MB JPEG just
// to throw it out is wasteful).
const CUSTOMBG_STORAGE_KEY = 'phototools.customBg';
const CUSTOMBG_HARD_CAP = 32 * 1024 * 1024;
// The bg layer renders behind a sigma-60..90 blur, so detail below ~4 px
// in the source is invisible in output. 1024 long-edge + q=0.72 is the
// sweet spot — any smaller and JPEG block-artifacts start poking through
// the blur in the lighter midtones; larger is just bytes for nothing.
const CUSTOMBG_MAX_EDGE = 1024;
const CUSTOMBG_QUALITY = 0.72;

function applyCustomBgEverywhere(payload) {
  state.draftCfg.customBg = payload ? { ...payload } : null;
  for (const f of state.files) {
    f.cfg.customBg = payload ? { ...payload } : null;
  }
  storeImage(CUSTOMBG_STORAGE_KEY, payload);
}

// Downscale + JPEG-encode any image File. HEIC sources go through
// HeicTools.transcode first since createImageBitmap can't decode HEIC. The
// returned dataURL is suitable for stuffing into customBg.data.
async function compressBgImage(file) {
  let workFile = file;
  if (window.HeicTools && window.HeicTools.isHeic(file)) {
    workFile = await window.HeicTools.transcode(file);
  }
  const bm = await createImageBitmap(workFile, { imageOrientation: 'from-image' });
  try {
    const ratio = Math.min(1, CUSTOMBG_MAX_EDGE / Math.max(bm.width, bm.height));
    const dw = Math.max(1, Math.round(bm.width * ratio));
    const dh = Math.max(1, Math.round(bm.height * ratio));
    const canvas = (typeof OffscreenCanvas !== 'undefined')
      ? new OffscreenCanvas(dw, dh)
      : Object.assign(document.createElement('canvas'), { width: dw, height: dh });
    const ctx = canvas.getContext('2d');
    R.drawSmall(ctx, bm, 0, 0, bm.width, bm.height, 0, 0, dw, dh);
    const blob = canvas.convertToBlob
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality: CUSTOMBG_QUALITY })
      : await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', CUSTOMBG_QUALITY));
    const dataURL = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(r.error || new Error('read failed'));
      r.readAsDataURL(blob);
    });
    return { data: dataURL, type: 'jpeg', name: file.name };
  } finally {
    bm.close();
  }
}

els.customBgInput.addEventListener('change', async () => {
  const file = els.customBgInput.files && els.customBgInput.files[0];
  els.customBgInput.value = '';
  if (!file) return;
  if (file.size > CUSTOMBG_HARD_CAP) {
    setStatus('status.customBgTooBig', 'err', { mb: (file.size / 1024 / 1024).toFixed(1) });
    return;
  }
  setStatus('status.customBgCompressing', 'busy');
  try {
    const payload = await compressBgImage(file);
    applyCustomBgEverywhere(payload);
    syncCustomBgFromCfg(activeCfg());
    requestRender();
    setStatus('status.customBgLoaded');
  } catch (err) {
    console.error('[customBg]', err);
    setStatus('status.customBgFail', 'err', { msg: humanizeDecodeError(err, file) });
  }
});

els.customBgClearBtn.addEventListener('click', () => {
  applyCustomBgEverywhere(null);
  syncCustomBgFromCfg(activeCfg());
  requestRender();
  setStatus('status.customBgRemoved');
});

(function hydrateCustomBg() {
  try {
    const raw = localStorage.getItem(CUSTOMBG_STORAGE_KEY);
    if (!raw) return;
    const payload = JSON.parse(raw);
    if (payload && payload.data) {
      state.draftCfg.customBg = payload;
      syncCustomBgFromCfg(state.draftCfg);
    }
  } catch (_) { /* malformed entry — drop silently */ }
})();

// Diagnostic helper — copies the raw exifr output for the active photo to
// the clipboard as pretty JSON. Use this when EXIF fields look unexpectedly
// empty: the raw dump tells us whether the file actually contained metadata
// and which exact tag names exifr surfaced.
els.copyRawExifBtn.addEventListener('click', async () => {
  const f = state.files[state.activeIdx];
  if (!f) {
    setStatus('status.noPhoto', 'err');
    return;
  }
  if (!f.rawExif) {
    setStatus('status.exifLoading');
    return;
  }
  if (await copyText(JSON.stringify(f.rawExif, null, 2))) setStatus('status.copiedRaw', null, { n: Object.keys(f.rawExif).length });
});

els.clearExifBtn.addEventListener('click', () => {
  const cfg = activeCfg();
  cfg.exifOverride = {};
  paintInfo(cfg);
  requestRender();
  paintTiles();
});

// Copies the look of one photo to others: LOOK_KEYS, the list of everything a
// look consists of, and the caption fields. What belongs to a photo stays:
// photo info, crop, rotation and collage. All of them count as given together
// afterwards, also the one it came from.
// `skipped`: photos left out because of their own edits. The message offers
// to include them.
function applyFrameToAll(src, targets, skipped = []) {
  const given = captureLookBaseline(src.cfg);
  if (targets.length) src.look = { ...src.look, given };
  for (const f of targets) {
    for (const k of LOOK_KEYS) f.cfg[k] = src.cfg[k];
    f.cfg.showFields = { ...src.cfg.showFields };
    f.look = src.look;
  }
  if (targets.includes(state.files[state.activeIdx])) {
    syncControlsFromCfg(activeCfg());
    paintTiles();
  }
  requestRender();
  const n = targets.length;
  if (!skipped.length) setStatus('status.appliedFrame', null, { n });
  else setStatus(n ? 'status.appliedFrameSome' : 'status.appliedFrameNone', null, { n, skipped: skipped.length },
    { key: 'look.includeOwn', run: () => applyFrameToAll(src, skipped) });
}
// To all others, except those that were edited on their own.
function lookToOthers(src) {
  const others = state.files.filter((f) => f !== src);
  if (!others.length) { setStatus('status.onlyOne', 'err'); return; }
  applyFrameToAll(src, others.filter((f) => !editedOnItsOwn(f)), others.filter(editedOnItsOwn));
}
els.lookToOthersBtn.addEventListener('click', () => lookToOthers(state.files[state.activeIdx]));

// Copies the photo info that was typed. A field that is empty here keeps what
// the other photo has.
function applyExifToAll(src, targets) {
  if (!targets.length) { setStatus('status.onlyOne', 'err'); return; }
  for (const f of targets) Object.assign(f.cfg.exifOverride, src.cfg.exifOverride);
  if (targets.includes(state.files[state.activeIdx])) {
    paintInfo(activeCfg());
    paintTiles();
  }
  requestRender();
  setStatus('status.appliedExif', null, { n: targets.length });
}
els.exifToOthersBtn.addEventListener('click', () => {
  const src = state.files[state.activeIdx];
  applyExifToAll(src, state.files.filter((f) => f !== src));
});

// ─── Keyboard nav ────────────────────────────────────────────────────────
els.railRemove.addEventListener('click', () => removeFiles(chosenPhotos()));

function moveSelection(delta) {
  if (!state.files.length || benchDrag.live) return;   // with something in hand
  const next = (state.activeIdx + delta + state.files.length) % state.files.length;
  selectFile(next);
}

// ─── Undo / redo ─────────────────────────────────────────────────────────
// What a step is called: '已撤销：边距'. The first group that covers every
// changed field names it.
const HISTORY_NAMES = [
  ['noFrame', ['frameless']],
  ['exif', ['exifOverride']],
  ['seal', ['customLogo']],
  ['background', ['customBg', 'bgBlur', 'bgBrightness', 'bgSaturation', 'bgDarken', 'bgGrain']],
  ['collage', ['collage', 'partners']],
  ['margins', ['padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']],
  ['crop', ['crop']],
  ['rotation', ['rotation']],
  ['turn', ['crop', 'rotation']],   // the angle changes both
  ['aspect', ['aspect']],
  ['radius', ['radiusOverride']],
  ['shadow', ['shadowBlur', 'shadowOffsetY', 'shadowOpacity']],
  ['caption', ['template', 'showFields', 'captionHeight', 'captionSide', 'captionForceOverlay', 'captionOverlayTextLift', 'topTemplate']],
  ['exif', ['exifOverride', 'showFields']],   // filling in a field shows it
  ['knob', R.collectFrameCfgKeys()],
  ['frame', ['frameless', 'frame', ...R.collectFrameCfgKeys(), 'shadowBlur', 'shadowOffsetY', 'shadowOpacity', 'radiusOverride',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'captionSide', 'captionForceOverlay', 'captionOverlayTextLift', 'topTemplate']]
];
function historyLabel({ added, removed, photos, keys }) {
  if (added.length) return added.length > 1 ? T('history.steps.importMany', { n: added.length }) : T('history.steps.import');
  if (removed.length > 1) return T('history.steps.removeMany', { n: removed.length });
  if (removed.length) return T('history.steps.remove', { name: removed[0].file.name });
  // `given` alone: the photos were given a look, all with the same values. With
  // the ratio it is that ratio, given to all.
  const fields = keys.filter((k) => k !== 'given');
  const group = HISTORY_NAMES.find(([, own]) => fields.every((k) => own.includes(k)));
  const wasGiven = keys.includes('look') || keys.includes('given') && fields.join() !== 'aspect';
  let name = wasGiven ? 'look' : group ? group[0] : 'several';
  // To a frame that makes its own picture the same key means the paper around it.
  if (name === 'noFrame' && R.FRAMES[(photos[0]?.cfg || activeCfg()).frame].fx) name = 'paperMargin';
  const label = T('history.steps.' + name);
  return photos.length > 1 ? T('history.steps.many', { what: label, n: photos.length }) : label;
}

function refreshHistoryButtons() {
  for (const b of document.querySelectorAll('[data-history]')) {
    b.disabled = !HISTORY[b.dataset.history === 'undo' ? 'canUndo' : 'canRedo']();
  }
  TOAST.stepsChanged();
}

function travel(direction) {   // 'undo' | 'redo'
  if (stage.busy) return;
  endGestures();
  const { customLogo, customBg } = state.draftCfg, { ratio } = state;
  const before = state.files[state.activeIdx];
  const step = HISTORY[direction]();
  if (!step) return;
  if (state.draftCfg.customLogo !== customLogo) storeImage(SIGNATURE_STORAGE_KEY, state.draftCfg.customLogo);
  if (state.draftCfg.customBg !== customBg) storeImage(CUSTOMBG_STORAGE_KEY, state.draftCfg.customBg);
  if (state.ratio !== ratio) rememberRatio(state.ratio);
  const f = step.show;
  if (!f) {
    clearActivePreview();
    syncControlsFromCfg(state.draftCfg);
    renderRail();
  } else if (f !== before) {
    selectFile(state.files.indexOf(f));
  } else {
    state.activeIdx = state.files.indexOf(f);
    renderRail();
    syncControlsFromCfg(f.cfg);
  }
  refreshExportButtons();
  requestRender();
  paintTiles();
  setStatus(direction === 'undo' ? 'status.undone' : 'status.redone', null, { what: historyLabel(step.diff) });
}
for (const b of document.querySelectorAll('[data-history]')) b.addEventListener('click', () => travel(b.dataset.history));

document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  const direction = key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && e.ctrlKey ? 'redo' : null;
  if (!direction) return;
  // Text fields have their own undo, and an open dialog its own Cancel.
  if (isTextField(e.target) || dialogOpen()) return;
  e.preventDefault();
  if (benchDrag.live || direction === 'undo' && TOAST.pressUndo()) return;
  travel(direction);
});

// A clicked button keeps the focus, so Space and Enter only press buttons once
// Tab says that the keyboard moves through the page.
const keysOnControl = (t) => document.body.dataset.nav === 'keys' && !!t.closest?.('button, a, input:not([type=range]), summary');

document.addEventListener('keydown', (e) => {
  // An open dialog edits one photo. Switching photos behind it would make its
  // Apply land on the wrong one.
  if (dialogOpen()) return;
  const t = e.target;
  const key = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    if (key === 'o' && !e.shiftKey) {
      e.preventDefault();
      els.fileInput.click();
    } else if (key === 'e') {
      e.preventDefault();
      if (e.shiftKey) runBatch();
      else if (panel.page() === 'export') runExport();
      else if (state.files.length) panel.show('export');
    } else if (key === 'a' && els.thumbRail.contains(t)) {
      e.preventDefault();
      selectAll();
    }
    return;
  }
  // Every other chord belongs to the browser: Ctrl K must not mean K.
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (isTextField(t)) {
    if (key === 'escape') t.blur();
    return;
  }
  // The menu belongs to the photo it was opened on.
  if (panel.menuOpen() && key !== 'escape') return;
  if (t.type === 'range' && key.startsWith('arrow')) return;
  if (key === 'escape') {
    if (!panel.closeMenu() && !margins.flush() && !panel.close() && !endSelection()) document.activeElement.blur();
  } else if (key === 'j' || key === 'arrowdown' || key === 'arrowright') {
    e.preventDefault(); moveSelection(1);
  } else if (key === 'k' || key === 'arrowup' || key === 'arrowleft') {
    e.preventDefault(); moveSelection(-1);
  } else if (key === 'c') {
    if (state.activeIdx >= 0) panel.show('crop');
  } else if (key === 'enter' && panel.page() === 'crop') {
    if (keysOnControl(t)) return;
    e.preventDefault();   // or the button that was clicked last is pressed again
    if (!e.repeat) panel.close();
  } else if (key >= '1' && key <= '4' && key.length === 1) {
    panel.show(['edit', 'caption', 'stickers', 'collage'][key - 1]);
  } else if (key === 'delete' || key === 'backspace') {
    const item = t.closest?.('.rail-item');
    if (item) removeFiles(state.selected.size ? chosenPhotos() : [state.files[item.dataset.idx]]);
  }
});

// ─── Peek at original — shared between mobile long-press + desktop Space ──
// Mobile holds the canvas to peek; desktop holds the spacebar (Photoshop /
// Lightroom convention). Both show the photo as it came, and so does the
// button below the panel. Entering twice or leaving twice does nothing.
let __peekActive = false;
async function enterPeek() {
  if (__peekActive || stage.busy || stage.tool === 'crop') return;
  if (state.activeIdx < 0) return;
  const f = state.files[state.activeIdx];
  if (!f || !f.file) return;
  __peekActive = true;
  margins.flush();
  try {
    const bm = await CR.loadBitmap(f.file);
    if (!__peekActive || f !== state.files[state.activeIdx]) return;   // released during decode
    showHeld(bm);
  } catch (_) {
    __peekActive = false;
  }
}
function exitPeek() {
  if (!__peekActive) return;
  __peekActive = false;
  endHeld();
}
document.addEventListener('phototools:photo-switched', exitPeek);

// ─── A press on the picture opens the settings of what is there ─────────
// Does a hand on it mean the picture? Not on the export page and not while the
// stage shows something else.
function pictureIsFree() {
  const f = state.files[state.activeIdx];
  return !!f && pictureOf === f && !!layoutShown && !held && !__peekActive && !benchStrip.active && !benchStrip.busy
    && !['export', 'crop'].includes(panel.page());
}
// What is under a point on the screen, see ui/stage-parts.js, or null.
function partBelow(x, y) {
  if (!pictureIsFree()) return null;
  const f = state.files[state.activeIdx];
  const img = els.signaturePreviewImg;
  return window.partAt(layoutShown, els.canvas.getBoundingClientRect(), f.cfg, x, y,
    { exif: currentInfo(), stickerRatio: img.naturalWidth / img.naturalHeight });
}
// The place of a collage photo that was not chosen yet: its file field.
function emptyField({ part, cell }) {
  if (part !== 'cell' || !cell || state.files[state.activeIdx].partnerFiles[cell - 1]) return null;
  return els.collageSlots.children[cell - 1]?.querySelector('input');
}
// Only the panel shows what was pressed. The photo and the paper have no page;
// a tap there shows what can be pulled, see tapped().
function pressPart(found) {
  const { part, cell } = found;
  if (part === 'sticker') panel.showControl(document.getElementById('signature-drop'));
  if (part === 'caption') panel.showControl(els.templateStrip, els.templateStrip.closest('.group').querySelector('.group-title'));
  if (part === 'badge') panel.showControl(els.topTemplateSeg, els.topTemplateSeg.closest('.group').querySelector('.group-title'));
  if (part !== 'cell') return;
  const slot = els.collageSlots.children[cell - 1];   // the photo itself has none
  if (slot) panel.showControl(slot, slot.querySelector('strong'));
  else panel.showControl(els.collageLayout);
  // Within the event of the press, or the browser blocks it.
  emptyField(found)?.click();
}

// ─── Gestures on the picture ─────────────────────────────────────────────
//
// Fingers:
//  1. Two → zoom (1x to 4x) and move.
//  2. One sideways (50px or more within 800ms, not steeper than 0.7) → the
//     next or previous photo. Not while zoomed, and not from the edge of the
//     screen, which is the system's own Back.
//  3. One while zoomed → moves the picture.
//  4. One held still for 500ms → the original, enterPeek().
//  5. A tap (under TAP_MS) → pressPart(), once TAP_MS have passed without a
//     second one; a second one zooms to 2x there, or back to 1x. On the photo
//     or the paper it shows the bars for the margins, or hides them.
//  6. On one of these bars → a margin, see ui/stage-margins.js. A quick one
//     sideways is still 2.
// Mouse: wheel, dragging, click → pressPart() at once, double click → crop,
// or back to 1x, and 6 without a click before. With the sticker's box on the stage only taps and clicks and 4
// remain, the rest is its own; crop has a stage of its own.
//
// touchmove and touchend are bound to the document, so that a finger that
// leaves the stage still ends its gesture.

const __zoom = { scale: 1, tx: 0, ty: 0 };
function __isZoomed() { return __zoom.scale > 1.02; }
// The zoomed picture may leave no gap at an edge of the stage; a side that is
// smaller than the stage stays in the middle.
function __clampPan() {
  const c = els.canvas, pane = els.canvasPane;
  const x = Math.max(0, (c.offsetWidth * __zoom.scale - pane.clientWidth) / 2);
  const y = Math.max(0, (c.offsetHeight * __zoom.scale - pane.clientHeight) / 2);
  __zoom.tx = Math.max(-x, Math.min(x, __zoom.tx));
  __zoom.ty = Math.max(-y, Math.min(y, __zoom.ty));
}
function __applyZoomTransform() {
  const c = els.canvas;
  if (!c) return;
  if (!__isZoomed() && Math.abs(__zoom.tx) < 0.5 && Math.abs(__zoom.ty) < 0.5) {
    c.style.transform = '';
    if (els.canvasPane) els.canvasPane.dataset.zoomed = 'false';
  } else {
    c.style.transform = `translate(${__zoom.tx.toFixed(1)}px, ${__zoom.ty.toFixed(1)}px) scale(${__zoom.scale.toFixed(3)})`;
    if (els.canvasPane) els.canvasPane.dataset.zoomed = 'true';
  }
}
function __resetZoom(animated) {
  const c = els.canvas;
  if (!c) return;
  if (animated) {
    c.style.transition = 'transform 260ms cubic-bezier(0.32,0.72,0,1)';
    setTimeout(() => { c.style.transition = ''; }, 280);
  }
  __zoom.scale = 1; __zoom.tx = 0; __zoom.ty = 0;
  __applyZoomTransform();
}

// The stage or the picture has another size: keep the zoomed picture inside, and
// draw one that is shown larger with more pixels.
{
  const observer = new ResizeObserver(() => {
    if (__isZoomed()) { __clampPan(); __applyZoomTransform(); }
    if (els.canvas.clientWidth > els.canvas.width + 1 && !benchDrag.live && !benchStrip.active) requestRender();
    margins.paint();
  });
  observer.observe(els.canvasStage);
  observer.observe(els.canvas);
}

// z: how many times as large as now. What is below the point stays there.
function zoomAt(z, clientX, clientY) {
  const r = els.canvasPane.getBoundingClientRect();
  const x = clientX - r.left - r.width / 2, y = clientY - r.top - r.height / 2;
  const scale = Math.max(1, Math.min(4, __zoom.scale * z)), f = scale / __zoom.scale;
  __zoom.tx = x - (x - __zoom.tx) * f;
  __zoom.ty = y - (y - __zoom.ty) * f;
  __zoom.scale = scale;
  __clampPan();
  __applyZoomTransform();
}

(function wireCanvasGestures() {
  const pane = els.canvasPane;
  const PEEK_DELAY_MS = 500;
  const EDGE_PX = 24;
  const TAP_MS = 300, TAP_PX = 8, CLICK_PX = 4;   // the sticker moves from 4px on
  const ALMOST_1X = 1.05;   // nobody sees that it is zoomed, so it is not
  const WHEEL_REST_MS = 150;
  let touch = null;     // the finger that is down: { x, y, at, far, on, second, zoomed, startTx, startTy }
  let peekTimer = 0;
  let pinch = null;     // { startDist, startCenter, startScale, startTx, startTy }
  let lastTap = 0;      // when, for the second one
  let waiting = 0;      // timer of what the first one opens
  let menuWasOpen = false;   // this press only closes it
  window.addEventListener('pointerdown', () => { menuWasOpen = panel.menuOpen(); }, true);

  function dist(t1, t2) {
    const dx = t1.clientX - t2.clientX, dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  }
  function center(t1, t2) {
    return { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
  }
  function toggleZoom(x, y) {
    if (__isZoomed()) { __resetZoom(true); return; }
    els.canvas.style.transition = 'transform 260ms cubic-bezier(0.32,0.72,0,1)';
    setTimeout(() => { els.canvas.style.transition = ''; }, 280);
    zoomAt(2, x, y);
  }
  // x, y: a press that landed on `on`. A handle of the sticker is the sticker.
  function pressed(x, y, on) {
    if (menuWasOpen || on.closest('button')) return null;
    const found = partBelow(x, y);
    return found && on.closest('#seal-box') ? { part: 'sticker' } : found;
  }

  function cancelTouch() {
    touch = null;
    clearTimeout(peekTimer);
  }
  function cancelTap() {
    clearTimeout(waiting);
    lastTap = 0;
  }
  pane.addEventListener('touchstart', (e) => {
    if (margins.pulling()) return;   // with another finger
    // The time of the events: a picture that is being drawn delays them.
    const second = lastTap > 0 && e.timeStamp - lastTap < TAP_MS;
    cancelTap();
    cancelTouch();
    if (stage.tool === 'crop') return;
    if (e.touches.length > 1) {
      if (stage.tool === 'seal') return;   // two fingers belong to the sticker
      margins.flush();
      pinch = {
        startDist: dist(e.touches[0], e.touches[1]),
        startCenter: center(e.touches[0], e.touches[1]),
        startScale: __zoom.scale,
        startTx: __zoom.tx,
        startTy: __zoom.ty,
      };
      els.canvas.style.transition = 'none';
      return;
    }
    const { clientX: x, clientY: y } = e.touches[0];
    touch = { x, y, at: e.timeStamp, far: 0, on: e.target, second, zoomed: __isZoomed(), startTx: __zoom.tx, startTy: __zoom.ty };
    if (touch.zoomed) els.canvas.style.transition = 'none';
    else peekTimer = setTimeout(enterPeek, PEEK_DELAY_MS);
  }, { passive: true });

  pane.addEventListener('touchmove', (e) => {
    if (pinch && e.touches.length >= 2) {
      const d = dist(e.touches[0], e.touches[1]);
      const c = center(e.touches[0], e.touches[1]);
      const factor = d / pinch.startDist;
      __zoom.scale = Math.max(1, Math.min(4, pinch.startScale * factor));
      __zoom.tx = pinch.startTx + (c.x - pinch.startCenter.x);
      __zoom.ty = pinch.startTy + (c.y - pinch.startCenter.y);
      __clampPan();
      __applyZoomTransform();
      e.preventDefault();
      return;
    }
    if (touch?.zoomed && e.touches.length === 1) {
      __zoom.tx = touch.startTx + e.touches[0].clientX - touch.x;
      __zoom.ty = touch.startTy + e.touches[0].clientY - touch.y;
      __clampPan();
      __applyZoomTransform();
      e.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('touchmove', (e) => {
    if (margins.pulling()) cancelTouch();
    if (!touch) return;
    const { clientX, clientY } = e.touches[0];
    touch.far = Math.max(touch.far, Math.hypot(clientX - touch.x, clientY - touch.y));
    if (touch.far > 10) clearTimeout(peekTimer);
  }, { passive: true });

  document.addEventListener('touchcancel', () => {
    cancelTouch();
    cancelTap();
    pinch = null;
    exitPeek();
  });

  document.addEventListener('touchend', (e) => {
    // Settle pinch — snap back to 1x if close, otherwise let zoom persist.
    if (pinch && e.touches.length < 2) {
      pinch = null;
      els.canvas.style.transition = '';
      if (__zoom.scale < ALMOST_1X) __resetZoom(true);
      return;
    }
    if (!touch) return;
    const { x, y, at, far, on, second, zoomed } = touch, time = e.timeStamp - at;
    cancelTouch();
    if (zoomed) els.canvas.style.transition = '';
    if (__peekActive) { exitPeek(); return; }
    if (time < TAP_MS && far < (stage.tool ? CLICK_PX : TAP_PX)) { tapped(x, y, on, second, e.timeStamp); return; }
    if (zoomed || stage.tool) return;
    const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
    if (time > 800 || Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx) * 0.7) return;
    if (x < EDGE_PX || x > innerWidth - EDGE_PX) return;
    moveSelection(dx < 0 ? 1 : -1);
  }, { passive: true });

  function tapped(x, y, on, second, now) {
    if (state.activeIdx < 0 || benchStrip.active || benchStrip.busy) return;
    if (second) {
      margins.choose(false);
      if (!stage.tool) toggleZoom(x, y);
      return;
    }
    const found = pressed(x, y, on), page = panel.page();
    if (found && emptyField(found)) { pressPart(found); return; }
    lastTap = now;
    const bars = ['photo', 'paper', 'cell'].includes(found?.part) && !margins.chosen();
    margins.choose(bars);
    if (!found || found.part === 'photo' || found.part === 'paper') return;
    waiting = setTimeout(() => {
      lastTap = 0;
      if (page !== panel.page() || dialogOpen()) return;
      pressPart(found);
      margins.choose(bars);   // the other page has hidden them
    }, TAP_MS);
  }

  // The wheel, a pinch on a trackpad (a wheel with ctrlKey, in smaller steps)
  // and Safari's own events for it. Not passive: the browser would zoom the page.
  let restTimer = 0;
  function zoomBy(z, e) {
    if (state.activeIdx < 0 || benchStrip.active || stage.tool === 'seal') return;
    if (stage.tool === 'crop') { crop.wheel(z, e); return; }
    if (margins.pulling()) return;
    zoomAt(z, e.clientX, e.clientY);
    clearTimeout(restTimer);
    restTimer = setTimeout(() => { if (__zoom.scale > 1 && __zoom.scale < ALMOST_1X && !pinch) __resetZoom(true); }, WHEEL_REST_MS);
  }
  els.canvasStage.addEventListener('wheel', (e) => {
    if (state.activeIdx < 0) return;
    e.preventDefault();
    const by = -e.deltaY * (e.deltaMode ? 30 : 1) * (e.ctrlKey ? 0.01 : 0.002);
    zoomBy(Math.exp(Math.max(-0.25, Math.min(0.25, by))), e);
  }, { passive: false });
  let lastScale = 1;
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    els.canvasStage.addEventListener(type, (e) => {
      if (hands.fingers || state.activeIdx < 0) return;   // iPhones send them too, beside the touch events
      e.preventDefault();
      if (type === 'gesturestart') { lastScale = 1; return; }
      if (type === 'gesturechange') zoomBy(e.scale / lastScale, e);
      lastScale = e.scale;
    }, { passive: false });
  }

  // A click comes after a tap as well, so it only counts when a mouse was down.
  let mouse = null;     // its last press: { x, y, far, on, strip, afterStrip, pan }
  pane.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') { mouse = null; return; }
    if (e.button) return;
    mouse = { x: e.clientX, y: e.clientY, far: 0, on: e.target, strip: benchStrip.active, afterStrip: !!mouse?.strip };
    if (stage.tool || benchStrip.active || !__isZoomed()) return;
    mouse.pan = { x: e.clientX - __zoom.tx, y: e.clientY - __zoom.ty };   // it holds the zoomed picture
    try { pane.setPointerCapture(e.pointerId); } catch (_) {}   // throws for a pointer that is gone
  });
  pane.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!e.buttons) {
      menuWasOpen = panel.menuOpen();
      const part = pressed(e.clientX, e.clientY, e.target)?.part;
      pane.classList.toggle('on-part', ['caption', 'badge', 'cell'].includes(part) || part === 'sticker' && !stage.tool);
      return;
    }
    if (!mouse) return;
    mouse.far = Math.max(mouse.far, Math.hypot(e.clientX - mouse.x, e.clientY - mouse.y));
    if (!mouse.pan) return;
    __zoom.tx = e.clientX - mouse.pan.x;
    __zoom.ty = e.clientY - mouse.pan.y;
    __clampPan();
    __applyZoomTransform();
  });
  for (const type of ['pointerup', 'pointercancel']) pane.addEventListener(type, () => {
    if (!mouse) return;
    mouse.pan = null;
    if (margins.pulling()) mouse.far = Infinity;   // however short, it was no press
  });
  pane.addEventListener('click', (e) => {
    if (!mouse || !e.detail || mouse.strip || mouse.far >= CLICK_PX) return;
    const found = pressed(mouse.x, mouse.y, mouse.on);
    if (found) pressPart(found);
  });
  pane.addEventListener('dblclick', (e) => {
    if (!mouse || stage.tool || mouse.strip || mouse.afterStrip || mouse.far >= CLICK_PX) return;
    if (__isZoomed()) { __resetZoom(true); return; }
    const found = pressed(e.clientX, e.clientY, mouse.on);
    if (found?.part === 'photo' || found?.cell === 0) panel.show('crop');
  });

  // Reset zoom when switching photos — keeps the new photo unzoomed.
  document.addEventListener('phototools:photo-switched', () => {
    cancelTap();
    __resetZoom(false);
  });
})();

// ─── Hold Space to peek at original (desktop equivalent) ───────────────
// Photoshop / Lightroom convention.
// window.blur releases peek to avoid a stuck state if the user alt-tabs.
(function wireKeyboardPeek() {
  let spaceHeld = false;
  function keepsSpace(t) {
    return isTextField(t) || dialogOpen() || !!t.closest?.('.menu') || keysOnControl(t);
  }
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    if (spaceHeld) { e.preventDefault(); return; }   // auto-repeat
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (keepsSpace(e.target)) return;
    spaceHeld = true;
    e.preventDefault();
    enterPeek();
  });
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Space') return;
    if (!spaceHeld) return;
    e.preventDefault();   // or a focused button is pressed
    spaceHeld = false;
    exitPeek();
  });
  window.addEventListener('blur', () => {
    if (spaceHeld) { spaceHeld = false; exitPeek(); }
  });
})();

// ─── Drag-drop ───────────────────────────────────────────────────────────
// Files dropped anywhere in the window are imported. A file field takes its
// own; one missed preventDefault elsewhere and the browser leaves the page.
(function wireDrop() {
  const hint = (on) => els.dropHint.classList.toggle('visible', on);
  // Where a drop goes: 'import', 'field' (the browser fills it) or null.
  function target(e) {
    if (dialogOpen()) return null;
    if (e.target.matches?.('input[type=file]')) return 'field';
    return e.target.closest?.('.file-drop') ? null : 'import';
  }
  const hasFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  for (const type of ['dragenter', 'dragover']) window.addEventListener(type, (e) => {
    if (!hasFiles(e)) return;
    const to = target(e);
    hint(to === 'import');
    if (to === 'field') return;
    e.preventDefault();
    if (!to) e.dataTransfer.dropEffect = 'none';
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hint(false); });
  window.addEventListener('drop', async (e) => {
    hint(false);
    if (!hasFiles(e)) return;
    const to = target(e);
    if (to === 'field') return;
    e.preventDefault();
    if (!to) return;
    const files = [...e.dataTransfer.files].filter((f) =>
      f.type === 'image/jpeg' || f.type === 'image/png' || window.HeicTools.isHeic(f));
    if (!files.length) { setStatus('status.notAPhoto', 'err'); return; }
    setStatus('status.reading', 'busy');
    await importFiles(files);
  });
})();

// ─── Export (single + batch) ─────────────────────────────────────────────
// Per-photo cfg shape consumed by ClientRender + Exporter. exifOverride (raw
// form strings) is shipped as cfg.exif so buildExifForFile can format/normalize.
// Always-set LOOK_KEYS fields — defaultCfg gives them non-null defaults
// (numeric or string), and the render code expects them present. Other
// LOOK_KEYS fields are optional: when null they signal "follow frame
// default", and we omit them entirely from the exported cfg (export
// convention "absent = use frame default"). Centralized here so adding a
// LOOK_KEYS field doesn't require touching buildConfigForFile.
const EXPORT_ALWAYS_SET = new Set([
  'aspect', 'frame', 'template', 'padding',
  'shadowBlur', 'shadowOffsetY', 'shadowOpacity'
]);

function buildConfigForFile(f) {
  const c = f.cfg;
  const exifPayload = {};
  for (const [k, v] of Object.entries(c.exifOverride || {})) {
    if (typeof v === 'string' && v.trim() !== '') exifPayload[k] = v.trim();
  }
  // Always-set base. format/quality come from global state, not cfg.
  const cfg = {
    format: state.format,
    quality: state.quality,
    metadata: state.metadata,
    showFields: { ...c.showFields },
    exif: exifPayload
  };
  // LOOK_KEYS sweep — every "look" field, harness-included frame.cfg
  // knobs too. Always-set fields land unconditionally; the rest only
  // when non-null. captionForceOverlay / topTemplate keep their
  // "truthy-only" semantics (false / 'none' = absent).
  for (const k of LOOK_KEYS) {
    const v = c[k];
    if (EXPORT_ALWAYS_SET.has(k)) {
      cfg[k] = v;
    } else if (k === 'captionForceOverlay' || k === 'frameless') {
      if (v) cfg[k] = true;
    } else if (k === 'topTemplate') {
      if (v && v !== 'none') cfg[k] = v;
    } else if (v != null) {
      cfg[k] = v;
    }
  }
  // What does not belong to the look
  if (c.customLogo) cfg.customLogo = { ...c.customLogo };
  if (c.customBg)   cfg.customBg = { ...c.customBg };
  if (c.collage)    cfg.collage = { ...c.collage };
  if (c.rotation)   cfg.rotation = c.rotation;
  if (c.crop)       cfg.crop = { ...c.crop };
  return cfg;
}

const assets = () => ({ logos: state.logos, fontFaceCss: state.fontFaceCss });

let exporting = false;   // one export at a time
function refreshExportButtons() {
  const none = state.activeIdx < 0;
  els.exportBtn.disabled = els.peekBtn.disabled = none;
  for (const b of [els.exportOneBtn, els.exportSelectedBtn, els.exportAllBtn]) b.disabled = exporting || none;
  els.canvasPane.toggleAttribute('data-exporting', exporting);
}

// The numbers of the collage photos that were not chosen yet.
function missingPartners(f) {
  const count = COLLAGE_PARTNERS[f.cfg.collage?.layout] || 0;
  return Array.from({ length: count }, (_, i) => i + 2).filter((n) => !f.partnerFiles[n - 2]);
}

// anyway: also with empty places in a collage
async function runExport(active = state.files[state.activeIdx], anyway = false) {
  endGestures();
  if (!active || exporting) return;
  const missing = missingPartners(active);
  if (missing.length && !anyway) {
    setStatus('status.collageMissing', 'err', { list: missing.join(', ') }, { key: 'export.anyway', run: () => runExport(active, true) });
    return;
  }
  exporting = true;
  refreshExportButtons();
  setStatus('status.exporting', 'busy');
  try {
    await active.exifReady;
    const cfg = buildConfigForFile(active);
    const hasLocation = exportsLocation(active);
    const { sheet } = await window.Exporter.exportSingle(
      { file: active.file, normExif: buildExifForFile(active), partnerFiles: active.partnerFiles, hasLocation },
      cfg, assets(),
      () => { setMetadata('noGps'); runExport(active, true); }
    );
    if (sheet) { TOAST.settle(); return; }
    if (hasLocation) setStatus('status.exportedLocation', 'long');
    else setStatus('status.exported');
  } catch (err) {
    console.error('[export]', err);
    setStatus('status.exportFail', 'err', { msg: err.message });
  } finally {
    exporting = false;
    refreshExportButtons();
  }
}
els.exportBtn.addEventListener('click', () => panel.show('export'));
els.exportOneBtn.addEventListener('click', () => runExport());

async function runBatch(photos = state.files, anyway = false) {
  endGestures();
  if (!photos.length || exporting) return;
  const unfinished = photos.filter((f) => missingPartners(f).length).length;
  if (unfinished && !anyway) {
    setStatus('status.collagesMissing', 'err', { n: unfinished }, { key: 'export.anyway', run: () => runBatch(photos, true) });
    return;
  }
  exporting = true;
  refreshExportButtons();
  try {
    // Exporting right after an import must not drop captions still parsing.
    await Promise.all(photos.map((f) => f.exifReady));
    const entries = photos.map((f) => ({
      file: f.file,
      normExif: buildExifForFile(f),
      cfg: buildConfigForFile(f),
      partnerFiles: f.partnerFiles,
      hasLocation: exportsLocation(f)
    }));
    // Exporter shows the progress in its own dialog; only the result is
    // reported here.
    const { errors, sheet } = await window.Exporter.exportBatch(entries, assets(), () => {
      setMetadata('noGps');
      runBatch(photos, true);
    });
    if (sheet) return;
    if (errors.length) setStatus('status.batchDone', 'err', { n: errors.length });
    else setStatus('status.exported');
  } catch (err) {
    console.error('[batch]', err);
    window.ProgressModal.close();
    setStatus('status.exportFail', 'err', { msg: err.message });
  } finally {
    exporting = false;
    refreshExportButtons();
  }
}
els.exportAllBtn.addEventListener('click', () => runBatch());
els.exportSelectedBtn.addEventListener('click', () => {
  const photos = chosenPhotos();
  if (photos.length === 1) runExport(photos[0]);   // no ZIP around a single file
  else runBatch(photos);
});

// ─── Menus ───────────────────────────────────────────────────────────────
// The roll menu, by right click, long press or its button. The button acts on
// the selected photos or, without any, on the shown one. So does a press on a
// selected photo; on any other the menu acts on that one alone.
(function wireRollMenu() {
  const menu = document.getElementById('roll-menu');
  const rail = els.thumbRail;
  const LONGPRESS_MS = 500;
  // The photos themselves: undo can move them while the menu is open.
  let source = null;   // "this photo", the one to copy from
  let list = [];       // what the menu acts on
  const others = () => state.files.filter((f) => f !== source);
  const selected = () => others().filter((f) => state.selected.has(f));

  function open(f, photos, at, from) {
    source = f;
    list = photos;
    const many = list.length > 1, n = selected().length;
    const $ = (sel) => menu.querySelector(sel);
    $('#roll-menu-head').textContent = many ? T('rail.photos', { n: list.length }) : list[0].file.name;
    $('#roll-menu-source').hidden = !many && list[0] === source;
    $('#roll-menu-source').textContent = T('rail.thisPhoto', { name: source.file.name });
    for (const [action, text] of [['look-selected', 'rail.lookToSelected'], ['exif-selected', 'rail.infoToSelected']]) {
      $(`[data-action="${action}"]`).hidden = !n;
      $(`[data-action="${action}"]`).textContent = T(text, { n });
    }
    $('[data-action=look]').disabled = state.files.length < 2;
    $('[data-action=exif]').disabled = state.files.length < 2 || !typedInfo(source);
    $('[data-action="exif-selected"]').disabled = !typedInfo(source);
    $('[data-action=select]').hidden = state.selecting;
    $('[data-action=remove]').textContent = many ? T('rail.removeMany', { n: list.length }) : T('rail.removeOne');
    panel.openMenu(menu, at, from);
  }
  const more = document.getElementById('rail-more');
  more.addEventListener('click', () => {
    if (menu.hidden) open(state.files[state.activeIdx], chosenPhotos(), more);
    else panel.closeMenu();
  });

  function openOn(item, at) {
    const f = state.files[item.dataset.idx];
    open(f, state.selected.has(f) ? chosenPhotos() : [f], at, item);
  }
  rail.addEventListener('contextmenu', (e) => {
    const item = e.target.closest('.rail-item');
    if (!item) return;
    e.preventDefault();
    clearTimeout(press.timer);
    openOn(item, { x: e.clientX, y: e.clientY });
  });

  const press = { timer: 0, x: 0, y: 0 };
  let swallowClick = false;   // the click that ends a long press selects nothing
  rail.addEventListener('touchstart', (e) => {
    clearTimeout(press.timer);
    swallowClick = false;
    const item = e.target.closest('.rail-item');
    if (!item || e.touches.length !== 1) return;
    press.x = e.touches[0].clientX;
    press.y = e.touches[0].clientY;
    press.timer = setTimeout(() => {
      swallowClick = true;
      openOn(item, item);
    }, LONGPRESS_MS);
  }, { passive: true });
  rail.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (Math.hypot(t.clientX - press.x, t.clientY - press.y) > 10) clearTimeout(press.timer);
  }, { passive: true });
  for (const type of ['touchend', 'touchcancel']) rail.addEventListener(type, () => clearTimeout(press.timer));
  rail.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
  }, true);

  menu.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action || !state.files.includes(source)) return;
    if (action === 'remove') removeFiles(list);
    else if (action === 'look') lookToOthers(source);
    else if (action === 'look-selected') applyFrameToAll(source, selected());
    else if (action === 'exif') applyExifToAll(source, others());
    else if (action === 'exif-selected') applyExifToAll(source, selected());
    else if (action === 'select') {
      state.selecting = true;
      for (const f of list) state.selected.add(f);
      selectedLast = source;
      paintSelection();
    }
  });
})();

(function wireMoreMenu() {
  const button = document.getElementById('more-btn');
  button.addEventListener('click', () => panel.toggleMenu(document.getElementById('more-menu'), button));
  const shortcuts = document.getElementById('shortcuts-modal');
  document.getElementById('shortcuts-btn').addEventListener('click', () => shortcuts.showModal());
  shortcuts.addEventListener('click', (e) => { if (e.target === shortcuts) shortcuts.close(); });
  if (/Mac|iPad/.test(navigator.platform)) {
    for (const key of shortcuts.querySelectorAll('kbd')) {
      key.textContent = key.textContent.replace('Shift ', '⇧').replace('Ctrl ', '⌘');
    }
  }
})();

// ─── Presets ─────────────────────────────────────────────────────────────
// A preset captures the "look" half of cfg (everything except per-photo EXIF
// overrides + global format/quality). Saved ones may carry the sticker; share
// links never do, it would make them far too long.
const PRESET_STORAGE_KEY = 'phototools.presets';
const PRESET_SCHEMA_VERSION = 1;
// Everything that belongs to a look: the keys below and those the frames
// declare in their own `cfg` (R.collectFrameCfgKeys). The schema stays at v:1
// while keys are only added; an old preset without one gets its default.
const LOOK_KEYS = [
  'aspect', 'frame', 'template', 'padding', 'captionHeight',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',   // null: follow padding
  'shadowBlur', 'shadowOffsetY', 'shadowOpacity',
  'radiusOverride', 'captionForceOverlay',
  'topTemplate', 'captionOverlayTextLift',
  'captionSide',   // null: below the photo
  'frameless',
  ...R.collectFrameCfgKeys()
];

// ─── cfg snapshot helpers ──────────────────────────────────────────────
// Two projections feed the render pipeline:
//   · snapshotCfgForRender(c) → preview path (doRender). All LOOK_KEYS
//     fields included verbatim (null is fine — render code handles it).
//     rotation/crop normalized to 0 / null when falsy.
//   · compactCfgForExport(c) → export path (buildConfigForFile, below).
//     Same fields but with conditional inclusion (absent = "follow frame
//     default"), matching the export convention.
//
// Both walk LOOK_KEYS, so a knob declared by a frame arrives by itself.
function snapshotCfgForRender(c) {
  const out = {};
  for (const k of LOOK_KEYS) out[k] = c[k];
  out.showFields = c.showFields;
  out.customLogo = c.customLogo;
  out.customBg = c.customBg;
  out.collage = c.collage;
  out.rotation = c.rotation || 0;
  out.crop = c.crop || null;
  return out;
}

// ─── On localhost: is every declared knob wired up? ─────────────────────
// A knob declared in a frame's `cfg` reaches the panel, presets and exports by
// itself, but R.resolveRenderParams reads the keys by hand. One that is missing
// there would be ignored without a word, so each is tried with another value and
// must change the result.
(function frameSchemaSanity() {
  if (typeof window === 'undefined' || !window.location) return;
  if (!/localhost|127\.0\.0\.1/.test(window.location.host)) return;
  const harnessed = R.collectFrameCfgKeys();
  if (harnessed.length < 20) {
    console.warn('[frame-cfg] only', harnessed.length, 'frame knobs found');
  }
  const FRAMES_WITH_KNOBS = ['frosted-noir', 'torn', 'film-mf', 'gallery-white', 'film-35', 'instax', 'slide-mount', 'halftone'];
  for (const name of FRAMES_WITH_KNOBS) {
    const f = R.FRAMES[name];
    if (f && !f.cfg) {
      console.warn('[frame-cfg]', name, 'is registered but has no cfg schema');
    }
  }

  try {
    const probeValue = (spec) => {
      if (!spec) return undefined;
      if (Array.isArray(spec.options)) {
        const alt = spec.options.find((o) => o !== spec.frameDefault);
        return alt !== undefined ? alt : undefined;
      }
      if (typeof spec.frameDefault === 'boolean') return !spec.frameDefault;
      if (typeof spec.frameDefault === 'number') {
        const max = typeof spec.max === 'number' ? spec.max : spec.frameDefault + 1;
        const min = typeof spec.min === 'number' ? spec.min : spec.frameDefault - 1;
        if (spec.frameDefault !== max) return max;
        if (spec.frameDefault !== min) return min;
        return spec.frameDefault + 1;
      }
      return undefined; // unknown shape — skip (no false positive)
    };
    for (const [frameName, frame] of Object.entries(R.FRAMES)) {
      if (!frame || !frame.cfg) continue;
      let base;
      try { base = JSON.stringify(R.resolveRenderParams(frame, {})); }
      catch (_) { continue; }
      for (const [key, spec] of Object.entries(frame.cfg)) {
        const probe = probeValue(spec);
        if (probe === undefined) continue;
        let probed;
        try { probed = JSON.stringify(R.resolveRenderParams(frame, { [key]: probe })); }
        catch (_) { continue; }
        if (probed === base) {
          console.warn('[frame-cfg] resolveRenderParams ignores cfg.' + key + ' of frame ' + frameName);
        }
      }
    }
  } catch (_) { /* must never stop the app from starting */ }
})();

// The looks that come with the app: starting points, each a finished picture.
// They are not stored, and everything they set has a control, so that a person
// can change one and save it under "My looks".
const FACTORY_PRESETS = [
  // Frosted noir · tech-stack — dark blurred-self-bg with a moody
  // depth pop. Showcases bg dim + heavy floating shadow + bumped radius.
  { id: 'frosted-noir-stack', nameKey: 'preset.factory.frostedNoirStack',
    preset: { v: 1, frame: 'frosted-noir', template: 'tech-stack',
              aspect: '3:4', padding: 70, captionHeight: 252,
              bgBlur: 72, bgBrightness: 0.98, bgSaturation: 1.32,
              shadowBlur: 124, shadowOffsetY: 34, shadowOpacity: 0.64,
              radiusOverride: 44, captionForceOverlay: false,
              frameless: false,
              captionOverlayTextLift: 0, topTemplate: 'none',
              tornJitter: null, tornStep: null, tornEdgeOpacity: null,
              filmMfAge: null,
              paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
              showFields: { brand: true, model: true, focal: true, aperture: true, shutter: true, iso: true, lens: false, date: true, gps: false, author: true, flash: false } } },
  // Torn paper · date-lens + top brand-model — handmade scrapbook feel.
  // Brand and model stand above the photo.
  { id: 'torn-paper-stack',   nameKey: 'preset.factory.tornPaperStack',
    preset: { v: 1, frame: 'torn', template: 'date-lens',
              aspect: '9:16', padding: 32, captionHeight: 360,
              bgBlur: null, bgBrightness: null, bgSaturation: null,
              shadowBlur: 50, shadowOffsetY: 16, shadowOpacity: 0.20,
              radiusOverride: 0, captionForceOverlay: false,
              frameless: false,
              captionOverlayTextLift: 0, topTemplate: 'brand-model',
              tornJitter: 9.5, tornStep: 6.5, tornEdgeOpacity: 0.28,
              filmMfAge: null,
              paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
              showFields: { brand: true, model: true, focal: true, aperture: true, shutter: true, iso: true, lens: false, date: true, gps: false, author: true, flash: false } } },
  // Film 35mm · tech-stack + overlay watermark — caption stamped onto the
  // negative, lifted 32px from the bottom edge for breathing room.
  { id: 'film-35-stack',      nameKey: 'preset.factory.film35Stack',
    preset: { v: 1, frame: 'film-35', template: 'tech-stack',
              aspect: '9:16', padding: 60, captionHeight: 228,
              bgBlur: null, bgBrightness: null, bgSaturation: null,
              shadowBlur: 0, shadowOffsetY: 0, shadowOpacity: 0,
              radiusOverride: 0, captionForceOverlay: true,
              frameless: false,
              captionOverlayTextLift: 32, topTemplate: 'none',
              tornJitter: null, tornStep: null, tornEdgeOpacity: null,
              filmMfAge: null,
              paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
              showFields: { brand: true, model: true, focal: false, aperture: false, shutter: false, iso: false, lens: false, date: true, gps: false, author: true, flash: false } } },
  // Medium format · slate — gelatin silver darkroom print with the
  // monospace slate template carrying full spec + lens. The hand-written
  // library notation comes from the frame's decorate hook.
  { id: 'film-mf-print',      nameKey: 'preset.factory.filmMfPrint',
    preset: { v: 1, frame: 'film-mf', template: 'slate',
              aspect: '9:16', padding: 60, captionHeight: 360,
              bgBlur: null, bgBrightness: null, bgSaturation: null,
              shadowBlur: 40, shadowOffsetY: 12, shadowOpacity: 0.14,
              radiusOverride: 0, captionForceOverlay: false,
              frameless: false,
              captionOverlayTextLift: 0, topTemplate: 'none',
              tornJitter: null, tornStep: null, tornEdgeOpacity: null,
              filmMfAge: null,
              paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
              showFields: { brand: true, model: true, focal: false, aperture: false, shutter: false, iso: true, lens: true, date: true, gps: false, author: true, flash: false } } },
  // Slide mount — Kodachrome-era mounted transparency. Top + bottom
  // EXIF-stamps (BRAND / TRANSPARENCY / PROCESSED BY BRAND, bottom
  // mirrored 180°) carry the brand identity, so the inner caption stays
  // minimal: just date + lens for the per-shot stamp.
  { id: 'slide-mount-print',  nameKey: 'preset.factory.slideMountPrint',
    preset: { v: 1, frame: 'slide-mount', template: 'date-lens',
              aspect: '4:3', padding: 70, captionHeight: null,
              bgBlur: null, bgBrightness: null, bgSaturation: null,
              shadowBlur: 0, shadowOffsetY: 0, shadowOpacity: 0,
              radiusOverride: 0, captionForceOverlay: false,
              frameless: false,
              captionOverlayTextLift: 0, topTemplate: 'none',
              tornJitter: null, tornStep: null, tornEdgeOpacity: null,
              filmMfAge: null,
              paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
              showFields: { brand: false, model: false, focal: true, aperture: true, shutter: true, iso: true, lens: true, date: true, gps: false, author: true, flash: false } } },
  // Riso halftone — two-ink screen print of the photo itself, FRAMELESS by
  // design ruling (1.12.0): this seed outputs just the screened image; every
  // other seed explicitly sets frameless: false so applying one exits the
  // mode. Caption fields are inert (frame.noCaption) but showFields kept
  // uniform for a clean fork-and-save.
  { id: 'riso-halftone',      nameKey: 'preset.factory.risoHalftone',
    preset: { v: 1, frame: 'halftone', template: 'minimal-text',
              aspect: '3:4', padding: 70, captionHeight: null,
              bgBlur: null, bgBrightness: null, bgSaturation: null,
              shadowBlur: 0, shadowOffsetY: 0, shadowOpacity: 0,
              radiusOverride: 0, captionForceOverlay: false,
              frameless: true,
              captionOverlayTextLift: 0, topTemplate: 'none',
              tornJitter: null, tornStep: null, tornEdgeOpacity: null,
              filmMfAge: null,
              htInk: '#2b56a5', htPaper: '#f2ead6', htCell: 8, htPx: 2,
              htAngle: 45, htShape: 'cross', htTone: 0,
              paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
              showFields: { brand: true, model: true, focal: true, aperture: true, shutter: true, iso: true, lens: false, date: false, gps: false, author: true, flash: false } } }
];

function presetFromCfg(cfg, opts) {
  const out = { v: PRESET_SCHEMA_VERSION };
  for (const k of LOOK_KEYS) out[k] = cfg[k];
  out.showFields = { ...cfg.showFields };
  if (opts && opts.includeCustomLogo && cfg.customLogo) {
    out.customLogo = { ...cfg.customLogo };
  }
  return out;
}

// Every look field at its default for `frameName`. Shadow is the one frame
// default that lives on cfg as a number instead of null.
function lookDefaults(frameName) {
  const cfg = defaultCfg();
  const sd = R.FRAMES[frameName].shadowDefault;
  cfg.frame = frameName;
  cfg.shadowBlur = sd.blur;
  cfg.shadowOffsetY = sd.offsetY;
  cfg.shadowOpacity = sd.opacity;
  return cfg;
}

// What a new photo starts with, and one that is reset. Not what a look without a
// ratio means, see defaultCfg().
function startCfg(frameName) {
  return { ...lookDefaults(frameName), aspect: state.ratio };
}

// A look is applied onto its frame's defaults, never onto whatever the photo
// had before: a field the preset doesn't carry (older share-codes, or knobs
// added later) goes back to its default. So one look gives one result.
function applyPresetToCfg(preset, cfg) {
  if (!preset || preset.v !== PRESET_SCHEMA_VERSION) return false;
  // Frames retired in 0.22.0 resolve to their closest survivor.
  const wanted = (R.FRAME_ALIASES || {})[preset.frame] || preset.frame;
  const base = lookDefaults(R.FRAMES[wanted] ? wanted : DEFAULT_FRAME);
  for (const k of LOOK_KEYS) cfg[k] = k in preset && k !== 'frame' ? preset[k] : base[k];
  // A hand-edited link can hold a ratio no layout exists for.
  if (!R.resolveAspectPreset(cfg.aspect)) cfg.aspect = base.aspect;
  cfg.showFields = { ...base.showFields, ...preset.showFields };
  // Applied only when the preset carries one, so a share code (which never
  // does) doesn't wipe the seal the user has. Older shapes are migrated.
  if (preset.customLogo) cfg.customLogo = migrateCustomLogo({ ...preset.customLogo });
  return true;
}

function loadPresets() {
  try {
    const raw = localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : {};
  } catch (_) { return {}; }
}

function savePresets(map) {
  try { localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(map)); return true; }
  catch (_) { return false; }   // private mode or storage full
}

// Base64url codec for the share code. JSON → UTF-8 → base64 → +/= swap.
// Stays under URL length limits for any typical preset (~700 bytes when
// customLogo is excluded).
function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(code) {
  let s = code.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function nowDefaultPresetName() {
  const d = new Date();
  const ts = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
           + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  return T('look.defaultName', { ts });
}

// ─── LOOK system ──────────────────────────────────────────────────────────
// The button in the top bar opens the looks page. It shows the name of the
// photo's look, and a dot once something was changed since.

// ── Applied look ─────────────────────────────────────────────────────────
// `look.baseline` is a snapshot of the look-relevant cfg right after the look
// was applied. syncLookValueDisplay() compares the live cfg against it and
// shows the "modified" dot once the user has dialed away from it.

function captureLookBaseline(preset) {
  // showFields is included because divergence in field toggles also reads as
  // "I tweaked this look". customLogo / customBg / collage / exifOverride are
  // intentionally excluded — they're orthogonal asset choices, not aesthetic.
  const snap = { v: PRESET_SCHEMA_VERSION };
  for (const k of LOOK_KEYS) snap[k] = preset[k];
  snap.showFields = preset.showFields ? { ...preset.showFields } : null;
  return snap;
}

function cfgDivergesFromBaseline(cfg, baseline) {
  if (!baseline) return false;
  for (const k of LOOK_KEYS) {
    // Use loose comparison (==) so null vs undefined doesn't count as drift —
    // legacy share-codes that omit additive fields land as undefined, the
    // baseline carries them as null, and they should agree.
    if (cfg[k] != baseline[k]) return true;
  }
  if (baseline.showFields) {
    for (const k of Object.keys(baseline.showFields)) {
      if (!!(cfg.showFields || {})[k] !== !!baseline.showFields[k]) return true;
    }
  }
  return false;
}

// Did the photo get edits that the others don't have? Such a photo keeps them
// when a look is chosen for the whole roll.
const editedOnItsOwn = (f) => cfgDivergesFromBaseline(f.cfg, f.look?.given);

// Every path that names a look (apply / save / paste) goes through here. The
// draft follows along so the next import inherits it.
function setLookActive(look) {
  const f = state.files[state.activeIdx];
  if (f) f.look = { given: f.look.given, ...look };
  state.draftLook = look;
  syncLookValueDisplay();
  showChosen();
}

const lookName = (look) => look.nameKey ? T(look.nameKey) : look.label;

function syncLookValueDisplay() {
  const look = activeLook();
  els.lookBtnName.textContent = look ? lookName(look) : T('look.title');
  els.lookBtnDot.hidden = !look || !cfgDivergesFromBaseline(activeCfg(), look.baseline);
  highlightActiveLook();
}
els.lookBtn.addEventListener('click', () => { if (panel.page() === 'looks') panel.close(); else panel.show('looks'); });

function highlightActiveLook() {
  const look = activeLook();
  if (els.lookFactoryGrid) {
    els.lookFactoryGrid.querySelectorAll('.tile').forEach((t) => {
      t.classList.toggle('active', !!look && !!look.isFactory && t.dataset.id === look.id);
    });
  }
  if (els.lookUserList) {
    els.lookUserList.querySelectorAll('.look-user-row').forEach((r) => {
      r.classList.toggle('active', !!look && !look.isFactory && r.dataset.name === look.label);
    });
  }
}

// Shared apply path of the factory tiles, the saved looks and a pasted link.
// It goes to the shown photo and to all that were not edited on their own, or
// with "This photo only" just to the shown one.
// look: how it is called, see activeLook().
function applyPresetByName(preset, look) {
  if (!preset) return false;
  const target = activeCfg();
  if (!applyPresetToCfg(preset, target)) return false;
  // draftCfg always tracks the latest applied look so future imports inherit.
  if (target !== state.draftCfg) applyPresetToCfg(preset, state.draftCfg);
  look = { ...look, baseline: captureLookBaseline(target) };
  const shown = state.files[state.activeIdx];
  const together = !(els.lookOnly.checked && state.files.length > 1);
  const others = shown && together ? state.files.filter((f) => f !== shown) : [];
  const takers = others.filter((f) => !editedOnItsOwn(f));
  for (const f of takers) {
    applyPresetToCfg(preset, f.cfg);
    f.look = { ...look, given: look.baseline };
  }
  // There is one sticker, the same on every photo.
  if (preset.customLogo) applyCustomLogoEverywhere(target.customLogo);
  syncControlsFromCfg(target);
  if (shown && together) shown.look = { given: look.baseline };
  setLookActive(look);
  requestRender();
  if (preset.customLogo) paintTiles();   // the seal shows in every tile
  const skipped = others.length - takers.length;
  if (skipped) setStatus('status.presetAppliedSome', null, { n: takers.length + 1, skipped });
  // A getter: the message follows a change of language, and so must the name.
  else setStatus(takers.length ? 'status.presetAppliedAll' : 'status.presetApplied', null,
    { n: takers.length + 1, get name() { return lookName(look); } });
  return true;
}

// Put the active photo back to what a new one starts with in its frame: look,
// caption fields, typed EXIF, crop, rotation and collage. The seal and the
// custom background stay, because they belong to the whole roll.
function resetActivePhoto() {
  const cfg = activeCfg();
  const active = state.files[state.activeIdx];
  const { customLogo, customBg } = cfg;
  Object.assign(cfg, startCfg(cfg.frame), { customLogo, customBg });
  state.draftCfg.aspect = cfg.aspect;   // else the next photo gets the ratio of the look
  if (active) { active.partnerFiles = []; active.look = { given: captureLookBaseline(cfg) }; }
  else state.draftLook = null;
  frameMemory.delete(active || state);
  syncControlsFromCfg(cfg);
  requestRender();
  paintTiles();
  setStatus('status.photoReset');
}

const lookPicture = (preset) => photoWearing((cfg) => applyPresetToCfg(preset, cfg), 0.2);

// ── Render: factory grid (curated seeds) ──────────────────────────────
function renderLookFactoryGrid() {
  const root = els.lookFactoryGrid;
  if (!root) return;
  root.innerHTML = '';
  for (const f of FACTORY_PRESETS) {
    const btn = buildTile({ ...frameSign(f.preset.frame), label: f.nameKey, draw: lookPicture(f.preset) });
    btn.dataset.id = f.id;
    btn.setAttribute('role', 'listitem');
    btn.addEventListener('click', () => {
      applyPresetByName(f.preset, { nameKey: f.nameKey, isFactory: true, id: f.id });
    });
    root.appendChild(btn);
  }
}

// ── Render: user-saved presets list ──────────────────────────────────
function renderLookUserList() {
  const root = els.lookUserList;
  const empty = els.lookUserEmpty;
  if (!root) return;
  root.innerHTML = '';
  const map = loadPresets();
  const names = Object.keys(map);
  if (els.lookUserCount) els.lookUserCount.textContent = names.length;
  if (empty) empty.hidden = names.length > 0;
  for (const name of names) {
    const preset = map[name];
    const row = document.createElement('div');
    row.className = 'look-user-row';
    row.dataset.name = name;
    row.setAttribute('role', 'listitem');
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'look-user-row-use';

    const text = document.createElement('span');
    text.className = 'look-user-row-text';
    const nameEl = document.createElement('span');
    nameEl.className = 'look-user-row-name';
    nameEl.textContent = name;
    const metaEl = document.createElement('span');
    metaEl.className = 'look-user-row-meta';
    // An old look can name a frame or a style that is gone; it gets the same
    // stand-ins as in applyPresetToCfg and the renderer.
    const frame = tileOfFrame(R.FRAME_ALIASES[preset.frame] || preset.frame) || DEFAULT_FRAME;
    const style = TEMPLATES.includes(preset.template) ? preset.template : TEMPLATES[0];
    metaEl.textContent = T('frame.styles.' + frame) + ' · ' + T('caption.templates.' + style);
    text.appendChild(nameEl);
    text.appendChild(metaEl);

    const action = (cls, label, sign) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'look-user-row-action' + cls;
      b.title = T(label);
      b.setAttribute('aria-label', T(label) + ' · ' + name);
      b.textContent = sign;
      return b;
    };
    const shareAction = action('', 'look.share', '↗');
    shareAction.addEventListener('click', () => shareCfgAsLink(preset));

    const delAction = action(' is-danger', 'look.delete', '×');
    delAction.addEventListener('click', () => {
      const before = loadPresets();
      const { [name]: gone, ...rest } = before;
      savePresets(rest);
      // Photos wearing the deleted look keep their settings, not its name.
      const wears = (l) => l && !l.isFactory && l.label === name;
      const worn = new Map(state.files.filter((f) => wears(f.look)).map((f) => [f, f.look]));
      for (const [f, { given }] of worn) f.look = { given };
      const draft = wears(state.draftLook) ? state.draftLook : null;
      if (draft) state.draftLook = null;
      const shown = () => { HISTORY.adopt(); syncLookValueDisplay(); renderLookUserList(); };
      shown();
      setStatus('status.presetDeleted', null, { name }, {
        key: 'history.undo',
        run() {
          // Back in its place, unless its name was used again.
          const now = loadPresets();
          savePresets({ ...Object.fromEntries(Object.entries(before).filter(([k]) => k === name || k in now)), ...now });
          for (const [f, l] of worn) if (!f.look?.baseline) f.look = { ...l, given: f.look.given };
          if (draft && !state.draftLook) state.draftLook = draft;
          shown();
          setStatus('status.presetBack', null, { name });
        }
      });
    });

    use.append(tilePicture(lookPicture(preset)), text);
    row.append(use, shareAction, delAction);
    use.addEventListener('click', () => applyPresetByName(preset, { label: name }));
    root.appendChild(row);
  }
  highlightActiveLook();
  paintTiles();
}

renderLookFactoryGrid();
renderLookUserList();

// ── Save / share-current / paste-share-code ──────────

async function shareCfgAsLink(preset) {
  // preset === null → share current cfg; preset === {…} → share that specific
  // saved preset (used by the per-row share action).
  const p = preset || presetFromCfg(activeCfg(), { includeCustomLogo: false });
  const code = b64urlEncode(JSON.stringify(p));
  const url = location.origin + location.pathname + '#p=' + code;
  if (await copyText(url)) setStatus('status.presetShareCopied');
}

els.lookSaveBtn.addEventListener('click', () => {
  const def = nowDefaultPresetName();
  const raw = window.prompt(T('look.namePrompt'), def);
  if (raw == null) return;
  const name = raw.trim().slice(0, 60);
  if (!name) {
    setStatus('status.presetEmptyName', 'err');
    return;
  }
  const map = loadPresets();
  map[name] = presetFromCfg(activeCfg(), { includeCustomLogo: true });
  if (!savePresets(map)) {
    setStatus('status.presetSaveFail', 'err');
    return;
  }
  // The looks button shows the new name, without the sign for "changed".
  setLookActive({ baseline: captureLookBaseline(map[name]), label: name });
  HISTORY.adopt();
  renderLookUserList();
  setStatus('status.presetSaved', null, { name });
});

els.lookShareBtn.addEventListener('click', () => shareCfgAsLink(null));

els.lookPasteBtn.addEventListener('click', async () => {
  // Try clipboard read first; fall back to a prompt() when the browser
  // refuses (Safari requires a permission grant for readText).
  let raw = '';
  try { raw = await navigator.clipboard.readText(); }
  catch (_) { raw = window.prompt(T('look.pastePrompt')) || ''; }
  raw = raw.trim();
  if (!raw) return;
  // Accept a full URL with #p=... or a bare base64url code.
  const m = raw.match(/#p=([A-Za-z0-9_-]+)/);
  const code = m ? m[1] : raw;
  let preset;
  try { preset = JSON.parse(b64urlDecode(code)); }
  catch (_) {
    setStatus('status.presetHashBad', 'err');
    return;
  }
  if (!applyPresetByName(preset, { nameKey: 'look.pastedLabel' })) {
    setStatus('status.presetHashBad', 'err');
  }
});

// Decode and apply a #p=<code> hash on boot. Caller invokes this after
// loadBundle() succeeds so the rest of the UI is interactive.
function applyHashPresetIfPresent() {
  const m = location.hash.match(/^#p=([A-Za-z0-9_-]+)/);
  if (!m) return;
  let preset;
  try { preset = JSON.parse(b64urlDecode(m[1])); }
  catch (_) {
    setStatus('status.presetHashBad', 'err');
    return;
  }
  if (!applyPresetToCfg(preset, state.draftCfg)) {
    setStatus('status.presetHashBad', 'err');
    return;
  }
  syncControlsFromCfg(state.draftCfg);
  // So that the looks button names it and shows when something was changed.
  setLookActive({ baseline: captureLookBaseline(state.draftCfg), nameKey: 'look.pastedLabel' });
  // Strip the hash so a refresh doesn't reapply (and so the user doesn't
  // accidentally copy the preset URL into their next share).
  history.replaceState(null, '', location.pathname + location.search);
  setStatus('status.presetHashApplied');
}

// ─── Boot ────────────────────────────────────────────────────────────────
// Non-blocking: kick off the asset fetch in parallel with UI hydration. The
// rest of the page (rail, preset list, hash preset) is interactive while
// logos.json + fonts.css are still flying. requestRender already guards on
// `state.logos`; once the bundle resolves we trigger a render of the active
// photo (if any) so the user doesn't see an empty canvas after they import.
setStatus('status.loadingAssets', 'busy');
const bundlePromise = loadBundle();
applyHashPresetIfPresent();
renderRail();
bundlePromise.then(() => {
  TOAST.settle();
  if (state.activeIdx >= 0) requestRender();
  paintTiles();
}).catch((err) => {
  setStatus('status.bundleFail', 'err');
  console.error(err);
});

// ─── Changelog modal ────────────────────────────────────────────────────
// public/CHANGELOG.md is the single source of truth. The entry in the More
// menu fetches it on first click and renders into a <dialog>. A small dot on
// it and on the More button flags any version newer than what the user last opened
// (tracked in localStorage). The first heading-2 in the file is treated as
// the "latest version" string.
const CHANGELOG_SEEN_KEY = 'phototools.lastSeenChangelog';
let changelogCachedMd = null;

function escapeChangelogHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// Inline markdown applied AFTER the line has been HTML-escaped — `code`,
// **bold**, *italic*, [text](url). Order matters: code first so its content
// isn't re-processed; links before bold so [**X**](url) works.
function renderChangelogInline(s) {
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

// Line-based markdown → HTML for the small subset we use in CHANGELOG.md:
// h1/h2/h3, paragraphs, bullet lists, horizontal rules, plus the inline
// patterns above. No tables, code blocks, blockquotes, or nested lists —
// keeps the renderer < 30 lines and the changelog itself stays scannable.
function renderChangelogMarkdown(md) {
  const lines = md.split('\n');
  const out = [];
  let inList = false;
  function endList() { if (inList) { out.push('</ul>'); inList = false; } }
  for (const line of lines) {
    const escaped = escapeChangelogHtml(line);
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.+)$/))) {
      endList();
      const lvl = m[1].length;
      out.push('<h' + lvl + '>' + renderChangelogInline(escapeChangelogHtml(m[2])) + '</h' + lvl + '>');
    } else if ((m = line.match(/^[-*]\s+(.+)$/))) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push('<li>' + renderChangelogInline(escapeChangelogHtml(m[1])) + '</li>');
    } else if (/^---+\s*$/.test(line)) {
      endList();
      out.push('<hr>');
    } else if (line.trim() === '') {
      endList();
    } else {
      endList();
      out.push('<p>' + renderChangelogInline(escaped) + '</p>');
    }
  }
  endList();
  return out.join('');
}

function changelogLatestVersion(md) {
  // First "## " heading is the most recent release entry. Trim trailing
  // whitespace + treat the whole heading text as the seen-version key.
  const m = md.match(/^##\s+([^\n]+)/m);
  return m ? m[1].trim() : '';
}

async function fetchChangelog() {
  if (changelogCachedMd != null) return changelogCachedMd;
  changelogCachedMd = await fetch('CHANGELOG.md' + CR.VERSION_QUERY).then((r) => r.text());
  return changelogCachedMd;
}

async function checkChangelogBadge() {
  try {
    const md = await fetchChangelog();
    const latest = changelogLatestVersion(md);
    if (!latest) return;
    const seen = localStorage.getItem(CHANGELOG_SEEN_KEY) || '';
    if (latest !== seen) for (const dot of els.changelogDots) dot.hidden = false;
  } catch (_) { /* offline / 404 — silently skip */ }
}

async function openChangelog() {
  els.changelogModal.showModal();
  try {
    const md = await fetchChangelog();
    els.changelogBody.innerHTML = renderChangelogMarkdown(md);
    const latest = changelogLatestVersion(md);
    if (latest) {
      try { localStorage.setItem(CHANGELOG_SEEN_KEY, latest); } catch (_) {}
    }
    for (const dot of els.changelogDots) dot.hidden = true;
  } catch (err) {
    els.changelogBody.innerHTML = '<p>' + escapeChangelogHtml(err.message || 'load failed') + '</p>';
  }
}

els.changelogBtn.addEventListener('click', () => { openChangelog(); });
els.changelogModalCloseBtn.addEventListener('click', () => els.changelogModal.close());
// Tap on backdrop closes the modal (mobile users have no Esc key; desktop
// gets it for free as a parity bonus). The backdrop is the dialog element
// itself outside its inner content rect, so we test the click target.
els.changelogModal.addEventListener('click', (e) => {
  if (e.target === els.changelogModal) els.changelogModal.close();
});
checkChangelogBadge();

// On phones it is a sheet at the bottom; pulling its head down closes it.
(function wireChangelogSwipe() {
  const sheetEl = els.changelogModal;
  const phone = matchMedia(PHONE_QUERY);
  const HANDLE_AREA_PX = 36;
  const DISMISS_PCT = 0.28;
  const VELOCITY_THRESHOLD = 0.55;
  let startY = 0, startTime = 0, dy = 0, dragging = false;
  let savedTransition = '';
  sheetEl.addEventListener('touchstart', (e) => {
    if (!phone.matches) return;
    if (e.touches.length !== 1) { dragging = false; return; }
    // Only initiate drag if the touch starts within the top "handle"
    // strip — content scrolling below should still work normally.
    const r = sheetEl.getBoundingClientRect();
    const localY = e.touches[0].clientY - r.top;
    if (localY < 0 || localY > HANDLE_AREA_PX) return;
    startY = e.touches[0].clientY;
    startTime = Date.now();
    dy = 0;
    dragging = true;
    savedTransition = sheetEl.style.transition;
    sheetEl.style.transition = 'none';
  }, { passive: true });
  sheetEl.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const dyRaw = e.touches[0].clientY - startY;
    // Resist upward drag — sqrt-style rubber-band so the sheet feels
    // anchored rather than locked.
    dy = dyRaw < 0 ? -Math.sqrt(-dyRaw * 6) : dyRaw;
    sheetEl.style.transform = `translateY(${dy.toFixed(1)}px)`;
  }, { passive: true });
  function settle() {
    if (!dragging) return;
    dragging = false;
    sheetEl.style.transition = savedTransition;
    const dt = Math.max(1, Date.now() - startTime);
    const r = sheetEl.getBoundingClientRect();
    const velocity = dy / dt;
    const dismiss = dy > r.height * DISMISS_PCT || velocity > VELOCITY_THRESHOLD;
    sheetEl.style.transform = '';
    if (dismiss) sheetEl.close();
    dy = 0;
  }
  sheetEl.addEventListener('touchend', settle, { passive: true });
  sheetEl.addEventListener('touchcancel', settle, { passive: true });
})();

document.getElementById('import-btn').addEventListener('click', () => els.fileInput.click());
els.empty.addEventListener('click', () => els.fileInput.click());
document.getElementById('reset-photo-btn').addEventListener('click', resetActivePhoto);

// ─── PWA service-worker registration + upgrade prompt ──────────────────
// Precaches the SPA shell so the app loads instantly + works offline. The
// SW is at public/service-worker.js so its scope is the deploy root.
//
// Upgrade flow: pages come network-first, so after a deploy a fresh page already
// runs the new files while the new SW still waits. That SW takes over at once,
// nothing needs reloading. A page that was open before the deploy gets a banner
// instead, since reloading loses the imported photos. Click → SKIP_WAITING → the
// SW activates → controllerchange → reload.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      // updateViaCache:'none' forces the browser to bypass its HTTP cache
      // when fetching the SW file itself. Without this, a 24h-cached
      // service-worker.js would mean a deploy + version bump wouldn't
      // reach the user for up to a day. With it, every navigation re-
      // checks the SW from origin so update checks land within minutes.
      const reg = await navigator.serviceWorker.register('service-worker.js', {
        updateViaCache: 'none'
      });
      // A SW can already be in `waiting` at registration time if the user
      // closed the tab during a previous update window — surface that too.
      if (reg.waiting && navigator.serviceWorker.controller) onUpdateReady(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const newer = reg.installing;
        if (!newer) return;
        newer.addEventListener('statechange', () => {
          if (newer.state === 'installed' && navigator.serviceWorker.controller) {
            onUpdateReady(newer);
          }
        });
      });
      // Reload only where the user pressed Refresh. The first install also
      // fires controllerchange (clients.claim), and so does a refresh in
      // another tab: reloading there would throw away the imported photos.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (updateRequested) location.reload();
      });
    } catch (err) {
      console.warn('[sw] register failed', err);
    }
  });
}

let updateRequested = false;
async function onUpdateReady(waitingSw) {
  const mine = 'phototools-shell-' + CR.VERSION_QUERY.replace('?v=', '');
  const caught = (await caches.keys()).filter((k) => k.startsWith('phototools-shell-')).pop() === mine;
  if (caught) waitingSw.postMessage({ type: 'SKIP_WAITING_IF_ALONE' });
  else showUpdateBanner(waitingSw);
}
function showUpdateBanner(waitingSw) {
  const banner = document.getElementById('update-banner');
  if (!banner) return;
  banner.hidden = false;
  document.getElementById('update-banner-btn').onclick = () => {
    updateRequested = true;
    // Already activated from another tab: no controllerchange will follow.
    if (waitingSw.state === 'activated') { location.reload(); return; }
    waitingSw.postMessage({ type: 'SKIP_WAITING' });
  };
  document.getElementById('update-banner-dismiss').onclick = () => {
    banner.hidden = true;
  };
}

// ─── Language switcher ──────────────────────────────────────────────────
// Two entries of the More menu. Clicking flips the active locale, which
// re-walks all data-i18n hooks and fires our refresh hook for live readouts.
(function wireLangSeg() {
  const seg = document.getElementById('lang-seg');
  function syncActive() {
    const cur = window.I18N.getLocale();
    seg.querySelectorAll('button[data-loc]').forEach((b) => {
      const on = b.dataset.loc === cur;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  seg.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-loc]');
    if (!btn) return;
    window.I18N.setLocale(btn.dataset.loc);
  });
  window.I18N.onChange(() => {
    syncActive();
    refreshLocaleSensitive();
  });
  syncActive();
})();

// ─── S3 cloud gallery — settings, upload, choosing photos, share ──
// Self-contained block. Reuses outer-scope helpers (setStatus, T, state,
// importFiles). All DOM lookups are local to keep `els` lean.
// Storage / dataflow / share-code semantics are documented in CLAUDE.md.
(function wireS3() {
  const CS = window.CloudS3;
  if (!CS) {
    console.warn('[s3] CloudS3 module not present — feature disabled');
    return;
  }

  const S3_STORAGE_KEY = 'phototools.s3Config';
  const SHARE_PREFIX = '#s3=';
  const THUMB_PREFIX = '_thumbs/';

  const modal = document.getElementById('s3-modal');
  const cloud = document.getElementById('cloud-dialog');
  const trigger = document.getElementById('s3-trigger');
  if (!modal || !trigger) return;

  const el = {
    // ── Settings ──────────────────────────────────────────────────────
    close: document.getElementById('s3-close'),
    providerSeg: document.getElementById('s3-provider-seg'),
    region: document.getElementById('s3-region'),
    accountField: document.getElementById('s3-field-account'),
    account: document.getElementById('s3-account'),
    bucket: document.getElementById('s3-bucket'),
    prefix: document.getElementById('s3-prefix'),
    endpoint: document.getElementById('s3-endpoint'),
    accessKey: document.getElementById('s3-access-key'),
    secretKey: document.getElementById('s3-secret-key'),
    secretToggle: document.getElementById('s3-secret-toggle'),
    configError: document.getElementById('s3-config-error'),
    guideBody: document.getElementById('s3-guide-body'),
    save: document.getElementById('s3-save'),
    test: document.getElementById('s3-test'),
    share: document.getElementById('s3-share'),
    // ── The cloud dialog ──────────────────────────────────────────────
    path: document.getElementById('gallery-path'),
    settings: document.getElementById('gallery-config'),
    uploadCurrent: document.getElementById('gallery-upload-current'),
    uploadLocal: document.getElementById('gallery-upload-local'),
    localInput: document.getElementById('gallery-local-input'),
    refresh: document.getElementById('gallery-refresh'),
    grid: document.getElementById('gallery-grid'),
    nothing: document.getElementById('gallery-nothing'),
    status: document.getElementById('gallery-status'),
    download: document.getElementById('gallery-download-selected'),
    load: document.getElementById('gallery-load-selected')
  };

  let formCfg = CS.normalizeConfig({ provider: 'aws' });
  let liveCfg = null;        // the settings in use
  let endpointDirty = false;
  let listedCfg = null;      // the settings the cloud dialog shows photos of
  let gallery = [];          // [{ thumbKey, origKey, name, selected, cell }]
  let thumbUrls = [];
  let listRun = 0;           // a newer list is on its way when it changed
  let visit = 0;             // the dialog was closed when it changed
  let note = null;           // { key, vars, bad } said instead of the count
  let busy = false;          // originals are being fetched

  function renderGuide(provider) {
    if (!el.guideBody) return;
    // i18n stores the per-provider guide as a pre-built HTML fragment with a
    // {origin} placeholder — `T(...)` is the project's vars-substituting
    // accessor (see public/i18n.js → t()). Content is developer-authored, so
    // innerHTML is safe; do NOT concatenate any user-supplied input here.
    const html = window.I18N.t('s3.guide.' + provider, { origin: location.origin });
    el.guideBody.innerHTML = html || '';
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(S3_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return CS.normalizeConfig(parsed);
    } catch (_) { return null; }
  }

  function adopt(cfg) {
    liveCfg = cfg;
    try { localStorage.setItem(S3_STORAGE_KEY, JSON.stringify(cfg)); }
    catch (_) { /* quota; ignore */ }
  }

  function setProvider(provider) {
    formCfg.provider = provider;
    el.providerSeg.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-checked', b.dataset.val === provider ? 'true' : 'false');
    });
    // R2 needs an account ID (not a region in the conventional sense). Toggle
    // visibility — region stays in the form for AWS/Aliyun.
    el.accountField.classList.toggle('s3-field-hidden', provider !== 'r2');
    renderGuide(provider);
    rederiveEndpoint();
  }

  function rederiveEndpoint() {
    if (endpointDirty && el.endpoint.value.trim()) return;
    const auto = CS.resolveEndpoint(formCfg.provider, el.region.value, el.bucket.value, el.account.value);
    if (auto) {
      el.endpoint.value = auto;
      endpointDirty = false;
    }
  }

  function readForm() {
    return CS.normalizeConfig({
      provider: formCfg.provider,
      endpoint: el.endpoint.value,
      region: el.region.value,
      bucket: el.bucket.value,
      prefix: el.prefix.value,
      accountId: el.account.value,
      accessKeyId: el.accessKey.value,
      secretAccessKey: el.secretKey.value
    });
  }

  function writeForm(cfg) {
    if (!cfg) return;
    setProvider(cfg.provider || 'aws');
    el.region.value = cfg.region || '';
    el.account.value = cfg.accountId || '';
    el.bucket.value = cfg.bucket || '';
    el.prefix.value = cfg.prefix || '';
    el.endpoint.value = cfg.endpoint || '';
    el.accessKey.value = cfg.accessKeyId || '';
    el.secretKey.value = cfg.secretAccessKey || '';
    endpointDirty = !!cfg.endpoint && cfg.endpoint !== CS.resolveEndpoint(cfg.provider, cfg.region, cfg.bucket, cfg.accountId);
  }

  function showConfigError(msg) {
    if (!msg) { el.configError.hidden = true; el.configError.textContent = ''; return; }
    el.configError.hidden = false;
    el.configError.textContent = msg;
  }

  // ── Settings ────────────────────────────────────────────────────────────
  function openConfigModal() {
    CS.ensureLoaded().catch((err) => console.warn('[s3] aws4fetch load failed', err));
    const stored = loadFromStorage();
    if (stored) writeForm(stored);
    else setProvider(formCfg.provider || 'aws');
    showConfigError('');
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
  }

  function closeModal() {
    if (typeof modal.close === 'function') modal.close();
    else modal.removeAttribute('open');
  }

  // ── The cloud dialog: choose photos, like in a file picker ──────────────
  // The first use has no settings yet, so it asks for them.
  function openCloud() {
    const cfg = liveCfg || loadFromStorage();
    if (!CS.isUsable(cfg)) { openConfigModal(); return; }
    liveCfg = listedCfg = cfg;
    el.path.textContent = (cfg.bucket || '?') + (cfg.prefix ? '/' + cfg.prefix : '') + '/';
    el.uploadCurrent.disabled = !state.files.length;
    showList([]);
    if (!cloud.open) cloud.showModal();
    refreshGallery();
  }

  // ── Hash boot: #s3=<base64url(JSON)> ────────────────────────────────────
  function applyHashS3IfPresent() {
    const m = location.hash.match(/^#s3=([A-Za-z0-9_-]+)/);
    if (!m) return;
    let cfg;
    try { cfg = CS.decodeShareCode(m[1]); }
    catch (_) {
      setStatus('status.s3HashBad', 'err');
      return;
    }
    if (!CS.isUsable(cfg)) {
      setStatus('status.s3HashBad', 'err');
      return;
    }
    adopt(cfg);
    writeForm(cfg);
    history.replaceState(null, '', location.pathname + location.search);
    // Photos to look at are what the link was sent for.
    openCloud();
  }

  // ── Form wiring ─────────────────────────────────────────────────────────
  el.providerSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-val]');
    if (!b) return;
    setProvider(b.dataset.val);
  });
  el.region.addEventListener('input', rederiveEndpoint);
  el.account.addEventListener('input', rederiveEndpoint);
  el.bucket.addEventListener('input', rederiveEndpoint);
  el.endpoint.addEventListener('input', () => { endpointDirty = true; });

  el.secretToggle.addEventListener('click', () => {
    el.secretKey.type = el.secretKey.type === 'password' ? 'text' : 'password';
  });

  el.close.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    // Click outside .s3-modal-inner (i.e. on backdrop) closes the dialog.
    if (e.target === modal) closeModal();
  });

  trigger.addEventListener('click', openCloud);
  el.settings.addEventListener('click', openConfigModal);
  cloud.addEventListener('click', (e) => { if (e.target === cloud) cloud.close(); });
  cloud.addEventListener('close', () => { visit++; setBusy(false); });
  modal.addEventListener('close', () => { if (cloud.open && liveCfg !== listedCfg) openCloud(); });

  // ── Save / Test / Share ─────────────────────────────────────────────────
  el.save.addEventListener('click', () => {
    const cfg = readForm();
    if (!CS.isUsable(cfg)) {
      showConfigError(T('status.s3MissingFields'));
      return;
    }
    showConfigError('');
    adopt(cfg);
    setStatus('status.s3Saved');
    closeModal();
  });

  el.test.addEventListener('click', async () => {
    const cfg = readForm();
    if (!CS.isUsable(cfg)) {
      showConfigError(T('status.s3MissingFields'));
      return;
    }
    showConfigError('');
    el.test.disabled = true;
    setStatus('s3.testing', 'busy');
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      await CS.listObjects(client, cfg.endpoint, cfg.prefix ? cfg.prefix + '/' : '', { maxKeys: 1, pageLimit: 1 });
      setStatus('status.s3TestOk');
      // After a successful test, treat the form values as live so subsequent
      // gallery actions don't require a separate Save click.
      adopt(cfg);
    } catch (err) {
      const msg = CS.describeError(err);
      showConfigError(msg);
      setStatus('status.s3TestFail', 'err', { msg });
    } finally {
      el.test.disabled = false;
    }
  });

  el.share.addEventListener('click', async () => {
    const cfg = readForm();
    if (!CS.isUsable(cfg)) {
      showConfigError(T('status.s3MissingFields'));
      return;
    }
    const code = CS.encodeShareCode(cfg);
    const url = location.origin + location.pathname + SHARE_PREFIX + code;
    if (!await copyText(url)) return;
    // Only settings that work are worth sharing, so keep them.
    adopt(cfg);
    setStatus('status.s3LinkCopied');
    // Who has the link has the keys. That needs more than a passing message.
    window.setTimeout(() => alert(T('s3.shareWarning')), 50);
  });

  // ── Upload helpers ──────────────────────────────────────────────────────
  // Generate the thumbnail blob for the gallery. HEIC files can't be fed to
  // createImageBitmap directly (browsers don't decode HEIC), so we transcode
  // via the same lazy libheif shim mergeFiles uses. The HEIC original itself
  // is still uploaded as-is — when someone loads it back through the gallery,
  // mergeFiles transcodes it at import time the same way local-import does.
  async function makeThumbForUpload(file) {
    if (window.HeicTools && window.HeicTools.isHeic(file)) {
      const jpeg = await window.HeicTools.transcode(file);
      return await CS.makeThumb(jpeg, 480);
    }
    return await CS.makeThumb(file, 480);
  }

  // Shows its progress and what failed in the ProgressModal.
  async function uploadFiles(files) {
    const PM = window.ProgressModal;
    const errors = [];
    const uploadKeys = {
      title: 's3.upload.modalTitle',
      stageRender: 's3.upload.stageUpload',
      stageDone: 's3.upload.stageDone',
      currentEmpty: 's3.upload.currentEmpty',
      currentDone: 's3.upload.currentDone',
      doneTitle: 's3.upload.modalDoneTitle',
      doneWithErrors: 's3.upload.modalDoneWithErrors'
    };
    let done = 0, sent = 0;
    PM.open(files.length, uploadKeys);
    try {
      const cfg = liveCfg;
      const client = await connect();
      const basePrefix = cfg.prefix ? cfg.prefix + '/' : '';
      // Another photo of the same name must not take the place of one that is
      // there, but the same one again, told by its size, may.
      const there = new Map((await CS.listObjects(client, cfg.endpoint, basePrefix, { maxKeys: 1000 }))
        .map((it) => [it.key.slice(basePrefix.length), it.size]));
      for (const file of files) {
        const name = window.Exporter.freeName(file.name || ('photo-' + Date.now() + '.jpg'),
          (n) => there.has(n) && there.get(n) !== file.size);
        PM.render(done, name);
        try {
          // Thumbnail first — if the source can't be decoded we fail before
          // pushing the original up, so the bucket never holds an original-
          // without-thumbnail (gallery list keys off `_thumbs/`).
          const thumb = await makeThumbForUpload(file).catch((err) => { throw new Error(humanizeDecodeError(err, file)); });
          await CS.putObject(client, cfg.endpoint, basePrefix + name, file);
          await CS.putObject(client, cfg.endpoint, basePrefix + THUMB_PREFIX + name + '.jpg', thumb);
          there.set(name, null);
          sent++;
        } catch (err) {
          console.warn('[s3] upload failed for', name, err);
          errors.push(name + ': ' + CS.describeError(err));
        }
        PM.render(++done, name);
      }
    } catch (err) {
      errors.push(CS.describeError(err));
    }
    PM.done(errors);
    setStatus('status.s3UploadDone', errors.length ? 'err' : null, { n: sent });
    refreshGallery();
  }

  el.uploadCurrent.addEventListener('click', () => {
    uploadFiles(state.files.map((entry) => entry.file));
  });

  // Straight from the disk; these do not join the roll.
  el.uploadLocal.addEventListener('click', () => el.localInput.click());
  el.localInput.addEventListener('change', () => {
    const picked = Array.from(el.localInput.files);
    el.localInput.value = '';   // the same files can be picked again
    if (picked.length) uploadFiles(picked);
  });

  // ── What is in the cloud ────────────────────────────────────────────────
  async function connect() {
    await CS.ensureLoaded();
    return CS.buildClient(liveCfg);
  }

  async function refreshGallery() {
    const run = ++listRun;
    const cfg = liveCfg;
    tell('s3.listing');
    el.refresh.disabled = true;
    try {
      const client = await connect();
      const basePrefix = cfg.prefix ? cfg.prefix + '/' : '';
      const thumbPrefix = basePrefix + THUMB_PREFIX;
      const all = (await CS.listObjects(client, cfg.endpoint, basePrefix, { maxKeys: 1000 })).filter((it) => it.size > 0);
      if (run !== listRun) return;
      const thumbs = new Set(all.map((it) => it.key).filter((key) => key.startsWith(thumbPrefix)));
      // Only what this app uploaded has a small picture to show.
      const items = all
        .filter((it) => !it.key.startsWith(thumbPrefix))
        .map((it) => ({ origKey: it.key, name: it.key.slice(basePrefix.length), selected: false }))
        .map((it) => ({ ...it, thumbKey: thumbPrefix + it.name + '.jpg' }))
        .filter((it) => thumbs.has(it.thumbKey))
        .sort((a, b) => b.name.localeCompare(a.name));   // most cameras count up: the newest first
      showList(items);
      for (const item of items) {
        CS.getObject(client, cfg.endpoint, item.thumbKey).then(({ blob }) => {
          if (run !== listRun) return;
          const url = URL.createObjectURL(blob);
          thumbUrls.push(url);
          item.cell.querySelector('img').src = url;
        }).catch((err) => console.warn('[s3] thumb fetch failed', item.thumbKey, err));
      }
    } catch (err) {
      if (run === listRun) tell('status.s3TestFail', { msg: CS.describeError(err) }, true);
    } finally {
      if (run === listRun) el.refresh.disabled = false;
    }
  }

  function showList(items) {
    thumbUrls.forEach((url) => URL.revokeObjectURL(url));
    thumbUrls = [];
    gallery = items;
    for (const item of items) {
      const cell = item.cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'gallery-cell';
      cell.setAttribute('role', 'option');
      cell.setAttribute('aria-selected', 'false');
      cell.title = item.name;
      cell.innerHTML = `<img alt=""><span class="gallery-cell-name"></span>
        <svg class="rail-check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg>`;
      cell.querySelector('span').textContent = item.name;
      cell.addEventListener('click', () => {
        if (busy) return;
        item.selected = !item.selected;
        cell.setAttribute('aria-selected', item.selected);
        tell(null);
      });
    }
    el.grid.replaceChildren(...items.map((item) => item.cell));
    tell(null);
  }

  // Without a key: how many there are, or how many are selected.
  function tell(key, vars, bad) {
    note = key ? { key, vars, bad } : null;
    paintFoot();
  }
  function paintFoot() {
    const n = gallery.filter((g) => g.selected).length;
    const said = note || (n ? { key: n > 1 ? 's3.pickedMany' : 's3.picked', vars: { n } }
      : gallery.length ? { key: 's3.count', vars: { n: gallery.length } } : { key: 's3.empty' });
    // Below the photos, or in their place while there are none.
    const none = !gallery.length;
    el.grid.hidden = none;
    el.nothing.hidden = !none;
    el.nothing.textContent = none ? T(said.key, said.vars) : '';
    el.status.textContent = none ? '' : T(said.key, said.vars);
    for (const line of [el.nothing, el.status]) line.classList.toggle('is-bad', !!said.bad);
    el.load.disabled = busy || !n;
    el.download.disabled = busy || n !== 1;
  }
  function setBusy(on) {
    busy = on;
    paintFoot();
  }

  el.refresh.addEventListener('click', refreshGallery);

  el.download.addEventListener('click', async () => {
    const item = gallery.find((g) => g.selected), here = visit;
    setBusy(true);
    tell('s3.downloading', { name: item.name });
    try {
      const got = await CS.getObject(await connect(), liveCfg.endpoint, item.origKey);
      window.Exporter.downloadBlob(got.blob, item.name);
      if (here === visit) tell('s3.downloaded', { name: item.name });
    } catch (err) {
      if (here === visit) tell('s3.downloadFail', { msg: CS.describeError(err) }, true);
      else setStatus('s3.downloadFail', 'err', { msg: CS.describeError(err) });
    } finally {
      if (here === visit) setBusy(false);
    }
  });

  // ── Selected photos → the roll ──────────────────────────────────────────
  el.load.addEventListener('click', async () => {
    const picks = gallery.filter((g) => g.selected);
    const here = visit;
    const files = [];
    const errors = [];
    // Never the same time twice: importing a photo again must not count as
    // the one that is already there.
    const now = Date.now();
    setBusy(true);
    try {
      const client = await connect();
      for (const [i, { origKey, name }] of picks.entries()) {
        if (here !== visit) return;   // closing the dialog cancels
        tell('s3.loading', { done: i + 1, total: picks.length });
        try {
          const got = await CS.getObject(client, liveCfg.endpoint, origKey);
          files.push(new File([got.blob], name, { type: got.contentType, lastModified: now + i }));
        } catch (err) {
          errors.push(name + ': ' + CS.describeError(err));
        }
      }
    } catch (err) {
      errors.push(CS.describeError(err));
    } finally {
      if (here === visit) setBusy(false);
    }
    if (here !== visit) return;
    if (!files.length) {
      tell('s3.loadFail', { msg: errors[0] }, true);
      return;
    }
    cloud.close();
    setStatus('status.reading', 'busy');
    const added = await importFiles(files);
    if (errors.length) setStatus('status.s3LoadedSome', 'err', { n: added, bad: errors.length });
    // Fewer than that: the import has said why.
    else if (added === files.length) setStatus('status.s3Loaded', null, { n: added });
  });

  // ── Boot: rehydrate from localStorage; then check share-URL hash ──────
  const stored = loadFromStorage();
  if (stored) {
    liveCfg = stored;
    writeForm(stored);
  } else {
    setProvider('aws');
  }
  // Repaint the setup guide on locale flip so a mid-modal language toggle
  // doesn't strand the user on a stale-language walkthrough.
  if (window.I18N && typeof window.I18N.onChange === 'function') {
    window.I18N.onChange(() => { renderGuide(formCfg.provider); paintFoot(); });
  }
  applyHashS3IfPresent();
})();

// i18n.js fills in the static texts at this point, over the values shown for a
// look that came with the link.
document.addEventListener('DOMContentLoaded', refreshLocaleSensitive);
HISTORY.clear();   // what boot restored is the starting point
