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

function defaultCfg() {
  const sd = R.FRAMES[DEFAULT_FRAME].shadowDefault;
  const base = {
    aspect: '9:16',
    frame: DEFAULT_FRAME,
    template: 'minimal-text',
    padding: 70,
    // Per-edge padding overrides (1.1+). null = follow scalar `padding` +
    // frame's topPaddingBoost / bottomPaddingBias. Any non-null value WINS
    // outright: the user has explicitly dialed that edge,
    // bypassing frame boosts (frame.minPadding then nudges via warning,
    // doesn't block). Reset to null on frame switch (consistent with
    // bgBlur / shadowBlur). Same v:1 additive contract as radiusOverride.
    paddingTop: null,
    paddingRight: null,
    paddingBottom: null,
    paddingLeft: null,
    captionHeight: null,
    // bg.*  · torn*  · filmMfAge  · gal*  · f35*  · instax*  · slide*  —
    // all 25 frame-specific cfg keys are now harnessed from each frame's
    // `cfg` schema declaration (see public/frames/*.js). Object.assign
    // below merges them in. Frame-specific keys default to null = "use
    // frame's frameDefault" (the legacy fall-through behavior).
    shadowBlur: sd.blur, shadowOffsetY: sd.offsetY, shadowOpacity: sd.opacity,
    // null = use frame.layout.radiusOverride or aspect base.radius (default 36).
    // Exposed in B · Frame so any user can dial it down to 0 (35mm authentic
    // look) or up beyond defaults — not just factory presets that flip it.
    radiusOverride: null,
    // false = caption auto-routes via computeCaptionZone priority.
    // true = force overlay placement regardless of available padding,
    // for "watermark stamped inside the photo" looks (e.g. authentic film).
    captionForceOverlay: false,
    // 'top' | 'left' | 'right': where the caption goes if it fits there.
    // null = below the photo, or wherever there is room.
    captionSide: null,
    // [frame-specific cfg keys harnessed below via R.collectFrameCfgDefaults]
    // Top-of-frame badge (cfg.topTemplate). Independent of bottom caption —
    // stamps brand identity into the frame's top padding. 'none' = no badge.
    // 'brand-model' = logo + " · " + model. 'brand-only' = logo alone.
    // 'wordmark' = oversized uppercase brand name (no logo).
    topTemplate: 'none',
    // captionOverlayTextLift: only meaningful with captionForceOverlay = true.
    // 0–120 base-1440 px. Floats the overlay TEXT up by N px while the
    // semi-transparent gradient backdrop stays pinned to the photo's bottom
    // edge. 0 = caption text sits at the very bottom (legacy behavior).
    captionOverlayTextLift: 0,
    // Frameless mode (1.12.0+): true = the canvas IS the photo — no padding,
    // caption, badge, decoration, or shadow; frame.fx + seal still apply.
    // "What product do I want" rather than "how is this frame tuned", so it
    // deliberately SURVIVES frame switches (like aspect, unlike bg*/shadow*).
    frameless: false,
    showFields: { brand: true, model: true, focal: true, aperture: true, shutter: true, iso: true, lens: false, date: false, author: true, flash: false, gps: false },
    // Rotation applied at render time, in degrees clockwise. 0 / 90 / 180 / 270.
    // Per-photo correction — not propagated by "Apply frame to all" or by
    // presets, since it's more of a "this specific photo was shot wrong"
    // fix than a stylistic choice.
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
    // User-uploaded seal/signature image, freely placed over the whole canvas
    // (photo OR frame margin/caption) as the last compose layer. null = none;
    // otherwise v2 shape { data: dataURL, type: 'svg'|'png', cx, cy (norm
    // canvas center 0..1), scale (frac of canvas width 0.02–0.60), rotation
    // (deg), flipH (bool), blend ('normal'|'multiply'|'screen'|'overlay'|
    // 'darken'|'lighten'), opacity 0.2–1 }. Placement edited in #seal-modal.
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

const state = {
  files: [],            // { file, url, exif, normalized, cfg }
  activeIdx: -1,
  draftCfg: defaultCfg(),  // referenced via activeCfg() when no files are loaded
  draftLook: null,
  format: 'jpeg',
  quality: 'standard',
  metadata: 'keep',
  logos: null,
  fontFaceCss: '',
  rendering: false,
  pendingRender: false
};

// Which look a photo carries: { baseline, label, nameKey, isFactory, id }. The
// name is `label`, or the text behind `nameKey` where the app gave it.
// Each photo entry has its own (`entry.look`); state.draftLook is the one the
// next import starts from. null = no named look. See the "LOOK system" block.
function activeLook() {
  const f = state.files[state.activeIdx];
  return (f ? f.look : state.draftLook) || null;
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
  topTemplateSeg: document.getElementById('top-template-seg'),
  captionNoneNote: document.getElementById('caption-none-note'),
  lookToOthersBtn: document.getElementById('look-to-others'),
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
  signaturePreview: document.getElementById('signature-preview'),
  signaturePreviewImg: document.getElementById('signature-preview-img'),
  signatureClearBtn: document.getElementById('signature-clear-btn'),
  signatureOpacity: document.getElementById('signature-opacity'),
  signatureOpacityVal: document.getElementById('signature-opacity-val'),
  sealBlendSeg: document.getElementById('seal-blend-seg'),
  sealFlipToggle: document.getElementById('seal-flip-toggle'),
  sealPlaceBtn: document.getElementById('seal-place-btn'),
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
};

const pad2 = (n) => String(n).padStart(2, '0');
const isTextField = (el) => !!el?.matches?.('textarea, select, [contenteditable=true], input:not([type=range], [type=checkbox], [type=radio], [type=color], [type=file])');
const dialogOpen = () => !!document.querySelector('dialog[open]');

// 'status.ready' means the work is over: it takes away a 'busy' message and
// leaves every other one its time.
const TOAST = window.createToast({
  el: document.getElementById('toast'),
  newest: () => HISTORY.top(),
  undo: () => travel('undo')
});
function setStatus(key, mode, vars) {
  if (key === 'status.ready') TOAST.settle();
  else TOAST.show(key, mode, vars);
}

const panel = window.createPanel({
  sideDock: matchMedia(SIDE_DOCK),
  phone: matchMedia(PHONE_QUERY),
  hasPhotos: () => state.files.length > 0,
  leaving: () => crop.flush(),
  shown(page) {
    if (benchStrip.active) TESTSTRIP.exit();
    if (benchLive.isOn()) benchLive.exit();
    setTool(page === 'crop' ? 'crop' : null);
    TESTSTRIP.refresh();
    showChosen();
    paintTiles();   // also stops a run for a page that is gone
  },
  say: (key) => setStatus(key, 'long')
});

// Number + dim unit ('70 px' rendered as `70` strong + `PX` dim·smaller).
// Pass null/empty unit for unitless values; falls back to plain textContent.
function setReadoutNum(el, value, unit) {
  if (unit) el.innerHTML = String(value) + '<span class="ru">' + unit + '</span>';
  else el.textContent = String(value);
}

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
  syncQualityHelp();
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

// ─── Rail (thumbnail strip) ──────────────────────────────────────────────
let railEntries = [];   // the photos as last drawn
function renderRail() {
  HISTORY.noteSoon();
  const rail = els.thumbRail;
  // The items are built anew; focus and scroll position stay with the photo.
  const focusedAt = [...rail.children].indexOf(document.activeElement);
  const focused = railEntries[focusedAt];
  const { scrollLeft, scrollTop } = rail;
  railEntries = [...state.files];
  rail.replaceChildren(...state.files.map((f, i) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'rail-item' + (i === state.activeIdx ? ' active' : '');
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', i === state.activeIdx);
    item.setAttribute('aria-label', f.file.name);
    item.title = f.file.name;
    item.dataset.idx = i;
    item.innerHTML = `<span class="rail-idx">${pad2(i + 1)}</span><img alt="" src="${f.url}">`;
    item.onclick = () => { if (!stage.busy) selectFile(i); };
    return item;
  }));
  rail.scrollTo(scrollLeft, scrollTop);
  if (focusedAt >= 0) {
    const kept = railEntries.indexOf(focused);
    const next = rail.children[kept >= 0 ? kept : Math.min(focusedAt, railEntries.length - 1)] || els.empty;
    next.focus({ preventScroll: true });
  }
  rail.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });

  const n = state.files.length;
  document.body.dataset.roll = n ? 'on' : 'off';
  els.railPos.textContent = n ? `${state.activeIdx + 1}/${n}` : '';
  els.exportFile.textContent = state.files[state.activeIdx]?.file.name || '';
  els.exportAllBtn.textContent = T('export.all', { n });
  panel.guard();
  refreshCropButton();
}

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

// What the stage shows instead of the picture while something is held: the
// photo itself, or the picture from before. A render that ends meanwhile must
// not cover it, and none is started.
let held = null;
function showHeld(bitmap) {
  held = bitmap;
  if (!state.rendering) paintHeld();
}
function paintHeld() {
  els.canvas.width = held.width;
  els.canvas.height = held.height;
  els.canvas.getContext('2d').drawImage(held, 0, 0);
}
function endHeld() {
  if (!held) return;
  held = null;
  if (state.activeIdx >= 0) requestRender();
}

let pictureOf = null;   // the photo of the last render
let layoutShown = null; // and where everything is on it
async function doRender() {
  const active = state.files[state.activeIdx];
  if (!active || !state.logos || held || stage.tool === 'crop') return;
  if (state.rendering) { state.pendingRender = true; return; }
  // Any external render repaints the canvas and destroys the strip pixels —
  // the strip state self-heals by exiting silently before the paint.
  if (benchStrip.active && !benchStrip.rendering && benchStrip.exitSilent) benchStrip.exitSilent();
  state.rendering = true;
  // Suppress the rendering dot during bench drags — low-res frames land in
  // ~10ms and the indicator would just flicker as noise at 60fps.
  if (!benchDrag.live) els.previewLoading.hidden = false;
  try {
    // cfg snapshot for the preview render. snapshotCfgForRender (defined
    // near LOOK_KEYS, lower in file) iterates the canonical look whitelist
    // plus the per-photo extras (showFields / customLogo / customBg /
    // collage / rotation / crop) — same drift-proofing pattern as 1.10.4's
    // applyFrameToAll. Adding a new frame.cfg knob to a frame file now
    // propagates to the preview path automatically.
    layoutShown = await CR.renderPreview(els.canvas, {
      file: active.file,
      partnerFiles: active.partnerFiles,
      cfg: snapshotCfgForRender(active.cfg),
      normExif: buildCurrentExif(),
      logos: state.logos,
      fontFaceCss: state.fontFaceCss,
      // Lights-down proofing S0: low-res while a bench slider is held —
      // except during a mid-drag hold (pause-to-crisp renders full-res).
      ...(benchDrag.live && !benchDrag.crisp ? { customScale: BENCH_SCALE_DRAG } : { room: previewRoom() })
    });
    // The last photo can be gone by the time its picture is ready.
    if (state.activeIdx < 0) clearActivePreview();
    else els.empty.hidden = true;
    if (!benchDrag.live && active === state.files[state.activeIdx]) benchProof.pictureReady();
  } catch (err) {
    console.error('[preview]', err);
    setStatus('status.previewFail', 'err', { msg: err.message });
  } finally {
    state.rendering = false;
    pictureOf = active;
    paintSideNote();
    els.previewLoading.hidden = true;
    if (!stage.tool && !state.pendingRender && !renderRAF) delete els.canvasPane.dataset.tool;
    if (held) {
      state.pendingRender = false;   // letting go asks for a new one
      paintHeld();
    } else if (state.pendingRender) {
      state.pendingRender = false;
      requestRender();
    }
  }
}

function refreshCropButton() {
  const { crop, rotation } = activeCfg();
  els.cropBtn.disabled = state.activeIdx < 0;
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
  refreshCropButton();
  HISTORY.noteSoon();
  if (state.activeIdx < 0 || !state.logos) return;
  if (stage.tool === 'crop') { crop.paint(state.files[state.activeIdx]); return; }
  // Test-strip build window: the ladder drives the real sliders (their
  // handlers write cfg + call here), but those frames must never race the
  // strip composite — the strip IS the render for this interaction.
  if (benchStrip.busy) return;
  if (renderRAF) return;
  renderRAF = requestAnimationFrame(() => { renderRAF = 0; doRender(); });
}

// ─── Tools on the stage ─────────────────────────────────────────────────
// tool: what takes the place of the picture and gets the fingers there, 'crop'
// or null. busy: a gesture is trying values out; cfg must not be noted, and
// the photo must not change, until it ends.
const stage = { tool: null, busy: false };
function stageDrag(on) {
  stage.busy = benchDrag.live = on;
  if (!on) requestRender();
}
function setTool(tool) {
  if (stage.tool === tool) return;
  const before = stage.tool;
  stage.tool = tool;
  if (tool) {
    exitPeek();
    __resetZoom(false);
    els.canvasPane.dataset.tool = tool;
  }
  if (before === 'crop') crop.leave();
  // The tool stays in view until the new picture is there, see doRender.
  if (state.activeIdx < 0) delete els.canvasPane.dataset.tool;
  requestRender();
}

const crop = window.createStageCrop({
  photoOf: (f) => CR.loadBitmap(f.file, 1440),
  drag: stageDrag,
  begin: () => HISTORY.begin(),
  changed: requestRender,
  ratios: { token: ratioToken, saved: savedRatio, save: saveRatio },
  say: (key) => setStatus(key, 'err')
});
els.cropBtn.addEventListener('click', () => panel.show('crop'));
document.getElementById('crop-done').addEventListener('click', () => panel.close());
document.addEventListener('phototools:photo-switched', () => {
  if (stage.tool === 'crop') crop.paint(state.files[state.activeIdx]);
});

// ─── Lights-down proofing · S0 bench-slider drag state ──────────────────
// Every slider of the panel gets the same drag lifecycle: while a
// pointer is down on any range input there, preview renders at
// BENCH_SCALE_DRAG (~1/6 the pixel area, ~10ms/frame instead of 50-80ms)
// so the canvas tracks the finger at 60fps; on release a settle timer
// fires one full-scale render. Bound once, delegated on #panel-body —
// individual slider handlers stay untouched and future harness knobs
// inherit the behavior for free.
const BENCH_SCALE_DRAG = 0.2;
const BENCH_SETTLE_MS = 120;
// Pause-to-crisp (1.16.1): low-res frames track the finger, but the moment
// you HOLD STILL is exactly when you're judging the result — after this
// many ms without an input event, one full-res frame renders mid-drag.
// The next movement drops back to low-res.
const BENCH_PAUSE_CRISP_MS = 200;
const benchDrag = { live: false, settleTimer: 0, pauseTimer: 0, crisp: false, lastInput: null };

// Shared flags for the ◫ test-strip mode (PR-4) — declared up here so the
// bench modules and doRender can consult them without ordering hazards.
// busy = the strip is mid-build (programmatic ladder dispatches must not
// trigger the live choreography); active = strip pixels are on canvas.
// exitSilent is assigned by the TESTSTRIP module below.
const benchStrip = { busy: false, active: false, rendering: false, exitSilent: null };

function benchBeginDrag(input) {
  if (onCropPage(input)) { crop.holdSlider(); return; }
  // Grabbing a knob while a test strip is up dissolves the strip first
  // (the drag's own renders will repaint the canvas anyway).
  if (benchStrip.active && benchStrip.exitSilent) benchStrip.exitSilent();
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
  if (benchDrag.pauseTimer) { clearTimeout(benchDrag.pauseTimer); benchDrag.pauseTimer = 0; }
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

// ─── Lights-down proofing · B「关灯看样」+ C label ─────────────────────────
// Grip a knob and the bench disappears entirely: 60ms after pointerdown
// only the row under the finger remains, itself semi-transparent, while
// the canvas shows the change at full brightness with a label for the
// value. Release → one settle beat (240ms) → the bench fades back in.
// (1.16.3: the amber region hairline was removed — user ruling: the
// dashed box is meaningless noise on the very picture being judged.)
//
// Opacity does NOT punch through a faded ancestor (a child at opacity:1
// inside an opacity:.05 parent stays dark), so the fade is applied
// structurally: walk the active row's ancestor chain up to the panel
// root and dim only the SIBLINGS at each level — the chain itself stays
// visible. (Trap hit live while building the design-doc mock.)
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
      // The ancestors themselves stay at opacity 1 (the row must remain
      // visible through them), but their own surfaces — instrument-card
      // graphite, accent bars, panel chrome — would otherwise be the one
      // thing still veiling the photo now that everything else clears
      // (1.16.2 user ruling: ONLY the semi-transparent row may remain).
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
    // A finger may only be scrolling; ui/knobs.js decides and begins the drag.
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
        // Pause-to-crisp: movement keeps low-res; 200ms of stillness while
        // still holding renders one full-res frame for honest judgment.
        benchDrag.crisp = false;
        if (benchDrag.pauseTimer) clearTimeout(benchDrag.pauseTimer);
        benchDrag.pauseTimer = setTimeout(() => {
          benchDrag.pauseTimer = 0;
          if (!benchDrag.live) return;
          benchDrag.crisp = true;
          requestRender();
        }, BENCH_PAUSE_CRISP_MS);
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
    bitmap = null;
    due = false;
    btn.disabled = true;
  }
  async function capture() {
    drop();
    const f = state.files[state.activeIdx], answer = asked;
    asked = false;
    const taken = await createImageBitmap(els.canvas);
    if (f !== state.files[state.activeIdx] || due) return;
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

// ─── Lights-down proofing ·「◫ 试印条 test strip」────────────────────────
// The darkroom-orthodox comparison: sweep the last-touched knob across its
// range in 4 evenly-spaced stops and render them as vertical bands of ONE
// composition — exactly how a printer strips exposures on a single sheet.
// Tap a band to adopt its value; the button again / Esc / any slider exits.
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
    if (benchStrip.active) exit(false);
    refresh();
  });

  function ladder(el) {
    const min = Number(el.min), max = Number(el.max);
    const orig = el.value;
    // The knob's own handler may write more than its field (Padding clears the
    // four edges), so the whole cfg is put back afterwards.
    const cfg = activeCfg(), before = cloneCfg(cfg);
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
    if (!active || !state.logos) return;
    // A pending drag-settle render would race the composite — absorb it.
    if (benchDrag.settleTimer) { clearTimeout(benchDrag.settleTimer); benchDrag.settleTimer = 0; }
    // busy stays raised from ladder through composite: requestRender is
    // suppressed for the whole build (the strip IS this interaction's
    // render), so no late full-res frame can overwrite the bands.
    const { vals, labs, cfgs } = ladder(input);
    values = vals; labels = labs;

    // Render the 4 variants off-screen, sequentially (shares the preview
    // bitmap caches; ~4 × low-res renders ≈ one at-rest render).
    benchStrip.busy = true;
    btn.classList.add('is-active');
    let boards;
    try {
      boards = [];
      for (const cfg of cfgs) {
        const cv = document.createElement('canvas');
        await CR.renderPreview(cv, {
          file: active.file,
          partnerFiles: active.partnerFiles,
          cfg,
          normExif: buildCurrentExif(),
          logos: state.logos,
          fontFaceCss: state.fontFaceCss,
          customScale: STRIP_SCALE
        });
        boards.push(cv);
      }
    } catch (err) {
      console.error('[teststrip]', err);
      btn.classList.remove('is-active');
      benchStrip.busy = false;
      requestRender();   // repaint the normal preview — bands never landed
      return;
    }

    // Composite the bands onto the visible canvas.
    const c = els.canvas;
    const W = boards[0].width, H = boards[0].height;
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const band = W / N;
    for (let i = 0; i < N; i++) {
      ctx.drawImage(boards[i], i * band, 0, band, H, i * band, 0, band, H);
    }
    ctx.save();
    ctx.fillStyle = 'rgba(212,165,116,0.85)';
    for (let i = 1; i < N; i++) ctx.fillRect(Math.round(i * band) - 0.5, 0, 1, H);
    // Band labels — dark chip + amber mono value, darkroom grease pencil.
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

    benchStrip.active = true;
    document.body.dataset.benchStrip = 'true';
    benchLive.stripEnter(input, T('workshop.strip.hint'));
    benchStrip.busy = false;   // composite landed — renders may flow again
  }

  // silent = a repaint is already on its way; don't request another.
  function exit(silent) {
    if (!benchStrip.active) return;
    benchStrip.active = false;
    delete document.body.dataset.benchStrip;
    btn.classList.remove('is-active');
    benchLive.exit();
    if (!silent && state.activeIdx >= 0) requestRender();
  }
  benchStrip.exitSilent = () => exit(true);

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
const { setKnob, writeKnobs, paintKnobs } = window.createKnobs({
  activeCfg,
  defaults: lookDefaults,
  paintOthers: paintSwitches,
  changed: requestRender,
  hold: benchBeginDrag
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
  const cfg = activeCfg();
  const active = state.files[state.activeIdx];
  const layout = (cfg.collage && cfg.collage.layout) || 'off';
  setSegActive(els.collageLayout, COLLAGE_PARTNERS[layout] ? layout : 'off');
  renderCollageSlots(layout, active);
}

// Render N-1 file slots for the active layout. Each slot owns a hidden file
// input + a label/readout swap so that when a slot is empty we show the
// upload affordance and when populated we show the filename + a remove
// button. Re-rendered on layout change and on selectFile so the slots
// always reflect the active entry's partnerFiles[].
function renderCollageSlots(layout, active) {
  els.collageSlots.innerHTML = '';
  const N = COLLAGE_PARTNERS[layout] || 0;
  if (!N) return;
  for (let i = 0; i < N; i++) {
    const file = active ? active.partnerFiles[i] : null;
    if (file) {
      const row = document.createElement('div');
      row.className = 'collage-readout';
      const name = document.createElement('span');
      name.className = 'collage-name';
      name.textContent = `#${i + 2}  ${file.name}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-ghost';
      btn.textContent = T('collage.clear');
      btn.addEventListener('click', () => {
        active.partnerFiles[i] = null;
        renderCollageSlots(layout, active);
        requestRender();
        setStatus('status.collagePartnerRemoved', null, { name: file.name });
      });
      row.appendChild(name);
      row.appendChild(btn);
      els.collageSlots.appendChild(row);
    } else {
      const label = document.createElement('label');
      label.className = 'file-drop collage-drop';
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/png,image/heic,image/heif,.heic,.heif';
      input.addEventListener('change', async () => {
        const f = input.files && input.files[0];
        input.value = '';
        if (!f || !active) return;
        try {
          let partner = f;
          if (window.HeicTools && window.HeicTools.isHeic(f)) {
            partner = await window.HeicTools.transcode(f);
          }
          // Undone, removed or another layout while the file was converted.
          const now = active.cfg.collage && COLLAGE_PARTNERS[active.cfg.collage.layout];
          if (!state.files.includes(active) || !(i < now)) return;
          active.partnerFiles[i] = partner;
          syncCollageFromActive();
          requestRender();
          setStatus('status.collagePartnerSet', null, { n: i + 2, name: partner.name });
        } catch (err) {
          console.error('[collage]', err);
          setStatus('status.collagePartnerFail', 'err', { msg: err.message });
        }
      });
      const inner = document.createElement('div');
      inner.className = 'file-drop-inner';
      inner.innerHTML = `
        <div class="file-drop-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 6h7v12H4zM13 6h7v12h-7z" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/></svg>
        </div>
        <div class="file-drop-copy">
          <strong>${T('collage.choose', { n: i + 2 })}</strong>
          <span>JPEG / PNG / HEIC</span>
        </div>`;
      label.appendChild(input);
      label.appendChild(inner);
      els.collageSlots.appendChild(label);
    }
  }
}

// Sync the ❖ Seal tool panel (imprint preview + blend seg + flip toggle +
// opacity + Place CTA) from cfg.customLogo. Position / scale / rotation are
// NOT shown here — they're edited by direct manipulation in #seal-modal.
function syncSignatureFromCfg(cfg) {
  const cl = cfg.customLogo;
  const has = !!(cl && cl.data);
  els.signaturePreview.hidden = !has;
  els.signaturePreviewImg.src = has ? cl.data : '';
  // Blend seg
  const blend = has && cl.blend ? cl.blend : 'normal';
  if (els.sealBlendSeg) {
    els.sealBlendSeg.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.val === blend;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.disabled = !has;
    });
  }
  // Flip toggle
  if (els.sealFlipToggle) {
    const flipped = !!(has && cl.flipH);
    els.sealFlipToggle.classList.toggle('active', flipped);
    els.sealFlipToggle.setAttribute('aria-pressed', flipped ? 'true' : 'false');
    els.sealFlipToggle.disabled = !has;
  }
  // Opacity meter
  const opacity = has ? (cl.opacity != null ? cl.opacity : 1) : 1;
  els.signatureOpacity.value = opacity;
  setReadoutNum(els.signatureOpacityVal, Math.round(opacity * 100), '%');
  els.signatureOpacity.disabled = !has;
  // Place CTA — only usable once a seal is loaded.
  if (els.sealPlaceBtn) els.sealPlaceBtn.disabled = !has;
}

// Migrate persisted customLogo schemas to the current v2 shape (1.11.0):
//   v0: { data, type, position: 'br'|'bl'|'bc', scale(fg-rel), opacity }
//   v1: { data, type, position: { anchor, dx, dy }, scale(fg-rel), opacity }
//   v2: { data, type, cx, cy (norm canvas center), scale(canvas-rel),
//         rotation, flipH, blend, opacity }
// The seal moved from a 9-anchor, fg-clipped overlay to a freely-placed,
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
  crop.flush();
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
    if (failed) setStatus('status.exifFail', 'err', { msg: failed.message });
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
  TESTSTRIP.refresh();
  paintTiles();
  refreshExportButtons();
  if (['export', 'crop'].includes(panel.page())) panel.close();
}

// Remove a single photo from the rail. Adjusts activeIdx to a sensible
// neighbor when the active photo is removed. The entry lives on in the undo
// history, which revokes its blob URL once nothing can bring it back. Used by
// the rail context menu (right-click on desktop, long-press on mobile).
function removeFile(idx) {
  crop.flush();
  if (idx < 0 || idx >= state.files.length) return;
  const wasActive = idx === state.activeIdx;
  const [removed] = state.files.splice(idx, 1);
  CR.forgetBitmaps(removed.file);
  setStatus('status.photoRemoved', null, { name: removed.file.name });
  if (state.files.length === 0) {
    clearActivePreview();
    syncControlsFromCfg(state.draftCfg);
    renderRail();
    return;
  }
  if (wasActive) {
    selectFile(Math.min(idx, state.files.length - 1));
  } else if (idx < state.activeIdx) {
    state.activeIdx -= 1;
    renderRail();
  } else {
    renderRail();
  }
}

// Newly imported files inherit the active photo's full cfg (or the draft when
// no photos exist yet) — so users configure look once, then drag in photos.
// EXIF override is intentionally NOT inherited; each photo keeps its own
// auto-parsed metadata + can be overridden individually.
async function mergeFiles(newFiles) {
  const keyOf = (file) => file.name + ':' + file.size + ':' + file.lastModified;
  const inRoll = () => new Set(state.files.map((s) => keyOf(s.heicSource || s.file)));
  const seen = inRoll();
  const seedCfg = activeCfg();
  const added = [];
  for (const file of newFiles) {
    if (seen.has(keyOf(file))) continue;
    seen.add(keyOf(file));
    const cfg = cloneCfg(seedCfg);
    cfg.exifOverride = {};
    // entry.heicSource (if set) keeps the original HEIC file around for
    // exifr — exifr can parse HEIC EXIF directly, but the bitmap pipeline
    // works on the transcoded JPEG (entry.file).
    const entry = { file, url: URL.createObjectURL(file), normalized: null, cfg, look: activeLook(), heicSource: null, partnerFiles: [] };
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
      await CR.loadBitmap(entry.file, 1440);
    } catch (err) {
      rejected.push({ name: entry.file.name, reason: humanizeDecodeError(err, entry.file) });
      URL.revokeObjectURL(entry.url);
      entry._broken = true;
    }
  }));

  // Added to the roll as it is now: photos can come and go while these decode.
  const there = inRoll();
  const arrived = added.filter((e) => !e._broken && !there.has(keyOf(e.heicSource || e.file)));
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
    setStatus('status.ready');
  }
  return arrived;
}

// Every import ends here: add the photos, show the first new one.
async function importFiles(files) {
  crop.flush();
  const wasEmpty = !state.files.length;
  const arrived = await mergeFiles(files);
  renderRail();
  if (!arrived.length) return 0;
  // A look is the first thing to choose for new photos.
  if (wasEmpty) panel.show('looks');
  await selectFile(state.files.indexOf(arrived[0]));
  return arrived.length;
}

// Translate the various createImageBitmap failure modes into a single short
// Chinese label the user can act on. err.name is `InvalidStateError` /
// `NotFoundError` / `NotSupportedError` depending on the browser; we treat
// them all as "browser refused to decode".
function humanizeDecodeError(err, file) {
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
  console.warn('[decode]', file.name, err);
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
// The last button opens fields for any other ratio, a "W:H" token like the
// rest. The one last used is kept on this device.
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
  [els.ratioW.value, els.ratioH.value] = token.split(':');
}
function writeRatio(token) {
  activeCfg().aspect = token;
  if (!R.BASE_PRESETS[token]) saveRatio(token);
  requestRender();
  paintTiles();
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
const TIGHT_TEMPLATES = { instax: ['slate', 'tech-stack'], torn: ['slate', 'tech-stack'] };
// Fills the gaps in a tile that would be empty with the info and fields as they are.
const SAMPLE_INFO = {
  make: 'Fujifilm', model: 'X-T5', focalLength: '35mm', fNumber: 'F2', exposureTime: '1/250s', iso: 'ISO400',
  lensMake: 'Fujifilm', lensModel: 'XF35mmF1.4 R', date: '2026.05.01', author: '', gps: '39.9042°N · 116.4074°E', latitude: 39.9042, longitude: 116.4074
};

function paintTemplates(cfg) {
  setSegActive(els.templateStrip, cfg.template);
  els.templateStrip.querySelector('[data-val="passport"]').hidden = cfg.template !== 'passport';
  const tight = !!TIGHT_TEMPLATES[cfg.frame]?.includes(cfg.template);
  els.templateHint.hidden = !tight;
  els.templateHint.textContent = tight ? T('caption.compat.narrow') : '';
}
const captionIn = (template) => async (canvas, f) => {
  const cfg = activeCfg();
  const textStyle = cfg.captionForceOverlay ? 'light' : R.FRAMES[cfg.frame].textStyle;
  const opts = { template, textStyle, logos: state.logos, fontFaceCss: state.fontFaceCss };
  const info = buildExifForFile(f);
  const known = Object.fromEntries(Object.entries(info).filter(([, value]) => value));
  const drawn = hasMeaningfulExif(info) && await CR.renderCaption(canvas, { ...opts, normExif: info, showFields: cfg.showFields })
    || await CR.renderCaption(canvas, { ...opts, normExif: { ...SAMPLE_INFO, ...known }, showFields: { ...cfg.showFields, brand: true, model: true, date: true, lens: true } });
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
    paintTemplates(cfg);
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
  if (badgeOff) setStatus('status.badgeOff');
  paintTiles();
});
els.topTemplateSeg.addEventListener('click', (e) => {
  const val = e.target.closest('button')?.dataset.val;
  const cfg = activeCfg();
  if (!val || val === cfg.topTemplate) return;
  const captionDown = val !== 'none' && sideOf(cfg) === 'top';
  writeKnobs({ topTemplate: val, ...(captionDown && { captionSide: null }) });
  if (captionDown) setStatus('status.captionDown');
});
const ONE_LINE = ['minimal-text', 'wordmark', 'date-lens'];
// The caption goes elsewhere when the chosen side has too little room, and gets
// close to the edge where it only just fits.
function paintSideNote() {
  const cfg = activeCfg();
  const side = sideOf(cfg);
  const { caption, scale } = pictureOf && pictureOf === state.files[state.activeIdx] && layoutShown || {};
  const where = caption?.placement === 'overlay' ? 'photo' : caption?.placement;
  const isTight = cfg.captionSide && caption?.height < (ONE_LINE.includes(cfg.template) ? 56 : 100) * scale;
  const text = where && where !== side ? T('caption.noRoom.' + side, { where: T('caption.where.' + where) })
    : isTight ? T('caption.tight')
    : R.FRAMES[cfg.frame].patternOnTop ? T('caption.patternOnTop') : '';
  els.captionSideNote.hidden = !text;
  els.captionSideNote.textContent = text;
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
const frameValues = (cfg) => Object.fromEntries(LOOK_KEYS.filter((k) => !KEPT_ON_FRAME_CHANGE.includes(k)).map((k) => [k, cfg[k]]));

// A frame with `fx` makes a picture of its own from the photo, so it is a frame
// also without paper around it.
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
els.frameStrip.append(...[NO_FRAME, ...FRAME_TILES].map((name) => {
  const { bg } = R.FRAMES[name] || {};
  const sign = document.createElement('span');
  if (bg) sign.style.setProperty('--c', bg.color || 'linear-gradient(135deg, #3d4a52, #17191c)');
  const tile = buildTile({
    sign, signClass: bg ? 'tile-frame' : 'tile-frame is-none',
    label: bg ? 'frame.styles.' + name : 'frame.noFrame',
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
    const typed = activeCfg().exifOverride;
    const place = key === 'gps' && R.parseGps(text);
    if (key === 'gps') {
      if (place) Object.assign(typed, { latitude: String(place.latitude), longitude: String(place.longitude) });
      else if (!text) { delete typed.latitude; delete typed.longitude; }
    } else if (text) typed[key] = text;
    else delete typed[key];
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
  back.hidden = note.hidden = !typed;
  note.textContent = wrong ? T('exif.badPlace') : detected ? T('exif.detected', { value: detected }) : T('exif.notFound');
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
      auto.textContent = row.detected || !info ? T('exif.flashAuto', { value: row.detected }) : empty;
      fired.textContent = T('exif.flashFired');
      off.textContent = T('exif.flashOff');
    } else row.field.placeholder = row.detected || empty;
    paintInfoRow(row);
  }
  els.exifWarn.hidden = !info || hasMeaningfulExif(info);
}

// Initialize UI to the draft cfg's frame defaults.
syncControlsFromCfg(state.draftCfg);

els.format.addEventListener('change',   () => { state.format = els.format.value; });
els.quality.addEventListener('change',  () => { state.quality = els.quality.value; syncQualityHelp(); });
function syncQualityHelp() {
  document.getElementById('quality-help').textContent = T('export.qualityHelp.' + state.quality);
}
syncQualityHelp();

// What an exported JPEG says about the shot: 'keep' | 'noGps' | 'none'.
// Remembered on this device; it isn't part of a look.
const METADATA_KEY = 'phototools.metadata';
const metadataSeg = document.getElementById('metadata-seg');
function syncMetadata() {
  setSegActive(metadataSeg, state.metadata);
  document.getElementById('metadata-help').textContent = T('export.metadata.help.' + state.metadata);
}
function setMetadata(mode) {
  state.metadata = mode;
  try { localStorage.setItem(METADATA_KEY, mode); } catch (_) {}
  syncMetadata();
}
metadataSeg.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (btn) setMetadata(btn.dataset.val);
});
try {
  const saved = localStorage.getItem(METADATA_KEY);
  if (['keep', 'noGps', 'none'].includes(saved)) state.metadata = saved;
} catch (_) {}
syncMetadata();

// Will this photo's export say where it was taken? HEIC sources lose their
// location on import, so for those only typed coordinates count.
function exportsLocation(f) {
  if (state.metadata !== 'keep' || state.format !== 'jpeg') return false;
  const typed = f.cfg.exifOverride || {};
  if (typed.latitude && typed.longitude) return true;
  return !f.heicSource && !!f.normalized && f.normalized.latitude != null;
}

// ─── Signature (custom-logo) wiring ─────────────────────────────────────
// Upload propagates the new image to draftCfg + every loaded photo + localStorage.
// Per-photo position / size / opacity remain editable on the active cfg only.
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
// signature in batch export (the worker has no HTMLImageElement fallback).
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
    svgText = /;base64/i.test(meta) ? atob(body) : decodeURIComponent(body);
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

// Seal and custom background survive a reload.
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
  storeImage(SIGNATURE_STORAGE_KEY, payload);
}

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
    // Re-uploading swaps the image but keeps the existing placement/look
    // (v2 fields). A fresh upload defaults to a modest bottom-right seal.
    const prev = activeCfg().customLogo;
    const payload = {
      data: data,
      type: type,
      cx:       prev && prev.cx != null ? prev.cx : 0.85,
      cy:       prev && prev.cy != null ? prev.cy : 0.88,
      scale:    prev && prev.scale != null ? prev.scale : 0.10,
      rotation: prev && prev.rotation != null ? prev.rotation : 0,
      flipH:    prev ? !!prev.flipH : false,
      blend:    prev && prev.blend ? prev.blend : 'normal',
      opacity:  prev && prev.opacity != null ? prev.opacity : 1
    };
    applyCustomLogoEverywhere(payload);
    syncSignatureFromCfg(activeCfg());
    requestRender();
    setStatus('status.signatureLoaded');
  } catch (err) {
    console.error('[signature]', err);
    setStatus('status.signatureFail', 'err', { msg: err.message });
  }
});

els.signatureClearBtn.addEventListener('click', () => {
  applyCustomLogoEverywhere(null);
  syncSignatureFromCfg(activeCfg());
  requestRender();
  setStatus('status.sealRemoved');
});

// The seal is a single GLOBAL identity (1.11.0): any field edit cascades to
// every photo + draftCfg + localStorage. patchSeal merges a partial change
// into the current seal object and re-commits it globally.
function patchSeal(patch) {
  const cur = activeCfg().customLogo;
  if (!cur || !cur.data) return;
  applyCustomLogoEverywhere({ ...cur, ...patch });
}

// Blend-mode seg (normal / multiply / screen / overlay / darken / lighten).
els.sealBlendSeg.querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!activeCfg().customLogo) return;
    patchSeal({ blend: btn.dataset.val });
    syncSignatureFromCfg(activeCfg());
    requestRender();
  });
});

// Flip-horizontal toggle.
els.sealFlipToggle.addEventListener('click', () => {
  const cur = activeCfg().customLogo;
  if (!cur || !cur.data) return;
  patchSeal({ flipH: !cur.flipH });
  syncSignatureFromCfg(activeCfg());
  requestRender();
});

els.signatureOpacity.addEventListener('input', () => {
  if (!activeCfg().customLogo) return;
  const v = Number(els.signatureOpacity.value);
  patchSeal({ opacity: v });
  setReadoutNum(els.signatureOpacityVal, Math.round(v * 100), '%');
  requestRender();
});

// "Place on canvas…" CTA → opens the direct-manipulation #seal-modal.
els.sealPlaceBtn.addEventListener('click', () => {
  if (els.sealPlaceBtn.disabled) return;
  if (window.SealPlace) window.SealPlace.open();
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
});

// Hydrate from localStorage on boot so a returning user finds their signature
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
    ctx.drawImage(bm, 0, 0, dw, dh);
    const blob = canvas.convertToBlob
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality: CUSTOMBG_QUALITY })
      : await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', CUSTOMBG_QUALITY));
    const dataURL = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(r.error || new Error('read failed'));
      r.readAsDataURL(blob);
    });
    return { data: dataURL, type: 'jpeg', name: file.name, byteSize: blob.size };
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
    setStatus('status.customBgFail', 'err', { msg: err.message });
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
  const json = JSON.stringify(f.rawExif, null, 2);
  try {
    await navigator.clipboard.writeText(json);
    const n = Object.keys(f.rawExif).length;
    setStatus('status.copiedRaw', null, { n });
  } catch {
    // Clipboard API is gated on user gesture + secure context. As a fallback,
    // dump to a hidden <textarea> and run document.execCommand('copy').
    const ta = document.createElement('textarea');
    ta.value = json;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    setStatus('status.copiedRawFallback');
  }
});

els.clearExifBtn.addEventListener('click', () => {
  const cfg = activeCfg();
  cfg.exifOverride = {};
  paintInfo(cfg);
  requestRender();
  paintTiles();
});

// Apply a source photo's full frame configuration (everything *except* EXIF)
// to all OTHER loaded photos. The intent: once you've dialed a look on one
// photo, propagate it across the batch.
//
// LOOK_KEYS is the canonical whitelist (declared once, lower in this file,
// and auto-extended via R.collectFrameCfgKeys for every frame's `cfg`
// schema). We project through it directly so new knobs are propagated
// automatically — previously this function maintained a hand-rolled
// FRAME_KEYS list that silently drifted (1.10.3 audit caught it missing
// topTemplate / captionOverlayTextLift / perEdge padding / filmMfAge).
//
// Source is the active photo, or the one the roll menu was opened on.
function applyFrameToAll(src) {
  if (!src) return;
  if (state.files.length <= 1) {
    setStatus('status.onlyOne', 'err');
    return;
  }
  for (const f of state.files) {
    if (f === src) continue;
    for (const k of LOOK_KEYS) f.cfg[k] = src.cfg[k];
    f.look = src.look;
    // showFields / customLogo / customBg aren't in LOOK_KEYS (they're
    // tracked separately on the preset schema); copy explicitly.
    f.cfg.showFields = { ...src.cfg.showFields };
    f.cfg.customLogo = src.cfg.customLogo ? { ...src.cfg.customLogo } : null;
    f.cfg.customBg = src.cfg.customBg ? { ...src.cfg.customBg } : null;
  }
  // If the active photo received settings, re-sync its controls to reflect
  // them. (When the source IS the active photo this is a noop.)
  if (state.activeIdx >= 0 && state.files[state.activeIdx] !== src) {
    syncControlsFromCfg(state.files[state.activeIdx].cfg);
  }
  requestRender();
  setStatus('status.appliedFrame', null, { n: state.files.length - 1 });
}
els.lookToOthersBtn.addEventListener('click', () => {
  applyFrameToAll(state.files[state.activeIdx]);
});

// Apply a source photo's EXIF override to all OTHER loaded photos. Each
// other photo keeps its own auto-parsed metadata for keys NOT in the
// override — only the user-edited fields propagate. Useful for e.g.
// setting author across the whole batch, or correcting a misparsed brand
// globally.
function applyExifToAll(src) {
  if (!src) return;
  const ov = src.cfg.exifOverride || {};
  if (state.files.length <= 1) {
    setStatus('status.onlyOne', 'err');
    return;
  }
  for (const f of state.files) {
    if (f === src) continue;
    f.cfg.exifOverride = { ...ov };
  }
  if (state.activeIdx >= 0 && state.files[state.activeIdx] !== src) {
    paintInfo(activeCfg());
    paintTiles();
  }
  requestRender();
  setStatus('status.appliedExif', null, { n: state.files.length - 1 });
}
els.exifToOthersBtn.addEventListener('click', () => {
  applyExifToAll(state.files[state.activeIdx]);
});

// ─── Keyboard nav ────────────────────────────────────────────────────────
document.getElementById('rail-remove').addEventListener('click', () => {
  const f = state.files[state.activeIdx];
  if (f) removeFile(state.activeIdx);
});

function moveSelection(delta) {
  if (!state.files.length || stage.busy) return;
  const next = (state.activeIdx + delta + state.files.length) % state.files.length;
  selectFile(next);
}

// ─── Undo / redo ─────────────────────────────────────────────────────────
// What a step is called: '撤销了：边距'. The first group that covers every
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
  ['knob', R.collectFrameCfgKeys()],
  ['frame', ['frameless', 'frame', ...R.collectFrameCfgKeys(), 'shadowBlur', 'shadowOffsetY', 'shadowOpacity', 'radiusOverride',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'captionSide', 'captionForceOverlay', 'captionOverlayTextLift', 'topTemplate']]
];
function historyLabel({ added, removed, photos, keys }) {
  if (added.length) return T('history.steps.import', { n: added.length });
  if (removed.length) return T('history.steps.remove', { name: removed[0].file.name });
  const group = HISTORY_NAMES.find(([, fields]) => keys.every((k) => fields.includes(k)));
  const name = keys.includes('look') ? 'look' : group ? group[0] : 'several';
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
  crop.flush();
  const { customLogo, customBg } = state.draftCfg;
  const before = state.files[state.activeIdx];
  const step = HISTORY[direction]();
  if (!step) return;
  if (state.draftCfg.customLogo !== customLogo) storeImage(SIGNATURE_STORAGE_KEY, state.draftCfg.customLogo);
  if (state.draftCfg.customBg !== customBg) storeImage(CUSTOMBG_STORAGE_KEY, state.draftCfg.customBg);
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
  if (!benchDrag.live) travel(direction);
});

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
    if (!panel.closeMenu() && !panel.close()) document.activeElement.blur();
  } else if (key === 'j' || key === 'arrowdown' || key === 'arrowright') {
    e.preventDefault(); moveSelection(1);
  } else if (key === 'k' || key === 'arrowup' || key === 'arrowleft') {
    e.preventDefault(); moveSelection(-1);
  } else if (key >= '1' && key <= '4' && key.length === 1) {
    panel.show(['edit', 'caption', 'stickers', 'collage'][key - 1]);
  } else if (key === 'delete' || key === 'backspace') {
    const item = t.closest?.('.rail-item');
    if (item) removeFile(Number(item.dataset.idx));
  }
});

// ─── Peek at original — shared between mobile long-press + desktop Space ──
// Mobile holds the canvas to peek; desktop holds the spacebar (Photoshop /
// Lightroom convention). Both show the photo as it came, and so does the
// button below the panel. Entering twice or leaving twice does nothing.
let __peekActive = false;
async function enterPeek() {
  if (__peekActive || stage.tool === 'crop') return;
  if (state.activeIdx < 0) return;
  const f = state.files[state.activeIdx];
  if (!f || !f.file) return;
  __peekActive = true;
  try {
    const bm = await CR.loadBitmap(f.file, 1440);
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

// ─── Canvas touch gestures: pinch-zoom + swipe + long-press peek ────────
// Three coordinated gestures on the preview canvas, multiplexed by touch
// count + zoom state:
//
//  1. Two-finger pinch → zoom canvas (1x–4x) around the centroid; centroid
//     drift pans simultaneously. Double-tap snaps back to 1x.
//  2. One-finger horizontal swipe (dx ≥ 50px, ≤ 800ms, |dy| ≤ |dx|·0.7)
//     → prev/next photo. SUPPRESSED while zoomed (would conflict with pan)
//     and from the edge of the screen (the system's own back gesture).
//  3. One-finger drag while zoomed → pan the zoomed canvas.
//  4. One-finger long-press (≥ 500ms, < 10px movement) → enterPeek().
//
// The mouse has the wheel, dragging and a double click for 1 and 3.
//
// touchmove/touchend live on document so a finger that started on canvas
// and moves/lifts elsewhere still resolves the gesture cleanly.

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
  });
  observer.observe(els.canvasStage);
  observer.observe(els.canvas);
}

(function wireCanvasGestures() {
  const pane = els.canvasPane;
  if (!pane) return;
  const PEEK_DELAY_MS = 500;
  const EDGE_PX = 24;
  const TAP_MS = 300, TAP_PX = 8;
  let startX = 0, startY = 0, startTime = 0, active = false;
  let peekTimer = 0;
  let pinch = null;     // { startDist, startCenter, startScale, startTx, startTy }
  let pan = null;       // { startX, startY, startTx, startTy, at, moved }
  let lastTap = 0;      // when, on the zoomed picture

  function dist(t1, t2) {
    const dx = t1.clientX - t2.clientX, dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  }
  function center(t1, t2) {
    return { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
  }
  pane.addEventListener('touchstart', (e) => {
    if (stage.tool === 'crop') return;
    if (e.touches.length === 2) {
      // Begin pinch — cancel any in-progress single-finger gesture.
      active = false;
      pan = null;
      clearTimeout(peekTimer);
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
    if (e.touches.length !== 1) { active = false; return; }
    if (__isZoomed()) {
      // One finger on a zoomed canvas → pan, not swipe/peek.
      pan = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        startTx: __zoom.tx,
        startTy: __zoom.ty,
        at: Date.now(),
        moved: false
      };
      els.canvas.style.transition = 'none';
      return;
    }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startTime = Date.now();
    active = true;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => { if (active) enterPeek(); }, PEEK_DELAY_MS);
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
    if (pan && e.touches.length === 1) {
      const dx = e.touches[0].clientX - pan.startX, dy = e.touches[0].clientY - pan.startY;
      if (Math.hypot(dx, dy) > TAP_PX) pan.moved = true;
      __zoom.tx = pan.startTx + dx;
      __zoom.ty = pan.startTy + dy;
      __clampPan();
      __applyZoomTransform();
      e.preventDefault();
      return;
    }
  }, { passive: false });

  document.addEventListener('touchmove', (e) => {
    if (!active || __peekActive) return;
    if (!e.changedTouches.length) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) {
      clearTimeout(peekTimer);
    }
  }, { passive: true });

  document.addEventListener('touchcancel', () => {
    active = false;
    pinch = null;
    pan = null;
    clearTimeout(peekTimer);
    exitPeek();
  });

  document.addEventListener('touchend', (e) => {
    // Settle pinch — snap back to 1x if close, otherwise let zoom persist.
    if (pinch && e.touches.length < 2) {
      pinch = null;
      els.canvas.style.transition = '';
      if (__zoom.scale < 1.05) {
        __resetZoom(true);
      } else {
        __clampPan();
        __applyZoomTransform();
      }
      return;
    }
    if (pan && e.touches.length === 0) {
      const now = Date.now();
      const tap = !pan.moved && now - pan.at < TAP_MS;
      pan = null;
      els.canvas.style.transition = '';
      if (tap && now - lastTap < TAP_MS) __resetZoom(true);
      lastTap = tap ? now : 0;
      return;
    }
    if (!active) return;
    active = false;
    clearTimeout(peekTimer);
    if (__peekActive) { exitPeek(); return; }
    if (!e.changedTouches.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    const dt = Date.now() - startTime;
    if (dt > 800) return;
    if (Math.abs(dx) < 50) return;
    if (startX < EDGE_PX || startX > innerWidth - EDGE_PX) return;
    if (Math.abs(dy) > Math.abs(dx) * 0.7) return;
    moveSelection(dx < 0 ? 1 : -1);
  }, { passive: true });

  // A trackpad pinch arrives as a wheel with ctrlKey, in smaller steps. Not
  // passive: the browser would zoom the page.
  els.canvasStage.addEventListener('wheel', (e) => {
    if (state.activeIdx < 0) return;
    e.preventDefault();
    if (benchStrip.active) return;
    const by = -e.deltaY * (e.deltaMode ? 30 : 1) * (e.ctrlKey ? 0.01 : 0.002);
    const z = Math.exp(Math.max(-0.25, Math.min(0.25, by)));
    if (stage.tool === 'crop') { crop.wheel(z, e); return; }
    const r = pane.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const scale = Math.max(1, Math.min(4, __zoom.scale * z)), f = scale / __zoom.scale;
    __zoom.tx = x - (x - __zoom.tx) * f;   // what is below the pointer stays there
    __zoom.ty = y - (y - __zoom.ty) * f;
    __zoom.scale = scale;
    __clampPan();
    __applyZoomTransform();
  }, { passive: false });

  let grip = null;      // the mouse holds the zoomed picture
  pane.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button || stage.tool || benchStrip.active || !__isZoomed()) return;
    grip = { x: e.clientX - __zoom.tx, y: e.clientY - __zoom.ty };
    pane.setPointerCapture(e.pointerId);
  });
  pane.addEventListener('pointermove', (e) => {
    if (!grip) return;
    __zoom.tx = e.clientX - grip.x;
    __zoom.ty = e.clientY - grip.y;
    __clampPan();
    __applyZoomTransform();
  });
  for (const type of ['pointerup', 'pointercancel']) pane.addEventListener(type, () => { grip = null; });
  pane.addEventListener('dblclick', () => { if (!stage.tool && __isZoomed()) __resetZoom(true); });

  // Reset zoom when switching photos — keeps the new photo unzoomed.
  document.addEventListener('phototools:photo-switched', () => __resetZoom(false));
})();

// ─── Hold Space to peek at original (desktop equivalent) ───────────────
// Photoshop / Lightroom convention. A clicked button keeps the focus, so Space
// only presses buttons once Tab says that the keyboard moves through the page.
// window.blur releases peek to avoid a stuck state if the user alt-tabs.
(function wireKeyboardPeek() {
  let spaceHeld = false;
  function keepsSpace(t) {
    if (isTextField(t) || dialogOpen() || t.closest?.('.menu')) return true;
    return document.body.dataset.nav === 'keys' && !!t.closest?.('button, a, input:not([type=range]), summary');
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
    return e.target.closest?.('.file-drop, .sealcard-press') ? null : 'import';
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
  // Per-photo extras (not in LOOK_KEYS — partner files / signature /
  // alternate bg / per-shot crop / rotation are per-photo, not part of
  // the "look" that propagates via presets/share-codes).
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
  els.exportOneBtn.disabled = els.exportAllBtn.disabled = exporting || none;
}

async function runExport(active = state.files[state.activeIdx]) {
  crop.flush();
  if (!active || exporting) return;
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
      () => { setMetadata('noGps'); runExport(active); }
    );
    if (sheet) { setStatus('status.ready'); return; }
    if (hasLocation) setStatus('status.exportedLocation', 'long');
    else setStatus('status.exported');
  } catch (err) {
    console.error('[export]', err);
    setStatus(err.message || T('status.exportFail'), 'err');
  } finally {
    exporting = false;
    refreshExportButtons();
  }
}
els.exportBtn.addEventListener('click', () => panel.show('export'));
els.exportOneBtn.addEventListener('click', () => runExport());

async function runBatch() {
  crop.flush();
  if (state.files.length === 0 || exporting) return;
  exporting = true;
  refreshExportButtons();
  try {
    // Exporting right after an import must not drop captions still parsing.
    await Promise.all(state.files.map((f) => f.exifReady));
    const entries = state.files.map((f) => ({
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
      runBatch();
    });
    if (sheet) return;
    if (errors.length) setStatus('status.batchDone', 'err', { n: errors.length });
    else setStatus('status.exported');
  } catch (err) {
    console.error('[batch]', err);
    setStatus(err.message || T('status.batchFail'), 'err');
  } finally {
    exporting = false;
    refreshExportButtons();
  }
}
els.exportAllBtn.addEventListener('click', runBatch);

// ─── Menus ───────────────────────────────────────────────────────────────
// The roll menu acts on the photo it was opened on: right click, a long press,
// or the button for the photo that is shown.
(function wireRollMenu() {
  const menu = document.getElementById('roll-menu');
  const rail = els.thumbRail;
  const LONGPRESS_MS = 500;
  let source = null;   // the photo itself: undo can move it while the menu is open

  function open(idx, at, from) {
    source = state.files[idx];
    document.getElementById('roll-menu-file').textContent = source.file.name;
    for (const b of menu.querySelectorAll('[data-action=look], [data-action=exif]')) b.disabled = state.files.length < 2;
    panel.openMenu(menu, at, from);
  }
  const more = document.getElementById('rail-more');
  more.addEventListener('click', () => {
    if (menu.hidden) open(state.activeIdx, more);
    else panel.closeMenu();
  });

  const idxOf = (item) => Number(item.dataset.idx);
  rail.addEventListener('contextmenu', (e) => {
    const item = e.target.closest('.rail-item');
    if (!item) return;
    e.preventDefault();
    clearTimeout(press.timer);
    open(idxOf(item), { x: e.clientX, y: e.clientY }, item);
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
      open(idxOf(item), item);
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
    const idx = state.files.indexOf(source);
    if (!action || idx < 0) return;
    if (action === 'remove') removeFile(idx);
    else if (action === 'look') applyFrameToAll(source);
    else if (action === 'exif') applyExifToAll(source);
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
// overrides + global format/quality). Local presets persist to localStorage
// and may carry the user's signature; share codes (URL hash) intentionally
// strip customLogo because dataURLs blow up URL length.
const PRESET_STORAGE_KEY = 'phototools.presets';
const PRESET_SCHEMA_VERSION = 1;
// LOOK_KEYS = cross-frame keys (hardcoded below) + every frame's `cfg`
// schema key (harnessed via R.collectFrameCfgKeys at module load). The
// harnessed half currently produces 32 keys across 8 frames (bg* / torn* /
// filmMfAge / gal* / f35* / instax* / slide*). Adding a new frame knob =
// declaring it on the frame file's cfg block; the preset/share-code
// snapshot automatically picks it up.
const LOOK_KEYS = [
  'aspect', 'frame', 'template', 'padding', 'captionHeight',
  // Per-edge padding (1.1+) — additive in v:1. Old presets / share-codes
  // that don't carry these default to null = follow scalar padding.
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'shadowBlur', 'shadowOffsetY', 'shadowOpacity',
  // Additive in v:1 — old presets / share-codes that don't carry these
  // simply default to null / false on apply, so backwards compat holds.
  'radiusOverride', 'captionForceOverlay',
  // Top-of-frame badge + overlay text-lift (0.22+) — additive in v:1.
  // Old share-codes that don't carry these default to 'none' / 0.
  'topTemplate', 'captionOverlayTextLift',
  // Side of the photo the caption is on (2.0) — additive in v:1, null = below.
  'captionSide',
  // Frameless mode (1.12.0+) — additive in v:1. Old presets / share-codes
  // that don't carry it leave the current value untouched on apply.
  'frameless',
  // Frame-specific cfg keys (32 across 8 frames):
  //   bg*  · torn*  · filmMfAge  · gal*  · f35*  · instax*  · slide*
  // Each frame declares its keys via `def.cfg = { ... }`; the harness
  // walks all registered frames at module load. Old presets / share-codes
  // that don't carry these keys still apply correctly (null → frame default).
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
// Both iterate LOOK_KEYS (canonical + frame.cfg harnessed) so new knobs
// declared in any frame file propagate automatically — preventing the
// silent drift that bit applyFrameToAll for 7 fields between 0.22 and
// 1.10.3 (caught + fixed in 1.10.4).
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

// ─── Dev-only schema sanity check ──────────────────────────────────────
// Warns if a frame with documented user-facing knobs is silent (missing
// its `cfg` declaration), or if the harness produces an unexpectedly
// small key set. Gated on localhost so production console stays clean.
// Catches silent regressions when adding/refactoring frames.
(function frameSchemaSanity() {
  if (typeof window === 'undefined' || !window.location) return;
  if (!/localhost|127\.0\.0\.1/.test(window.location.host)) return;
  const harnessed = R.collectFrameCfgKeys();
  if (harnessed.length < 20) {
    // 8 frames × 4 knobs/frame avg = 32; anything under 20 means a
    // frame regressed its schema or a new frame forgot to declare one.
    // eslint-disable-next-line no-console
    console.warn('[frame-cfg] harness produced only', harnessed.length, 'keys — expected ~32 across 8 frames');
  }
  const FRAMES_WITH_KNOBS = ['frosted-noir', 'torn', 'film-mf', 'gallery-white', 'film-35', 'instax', 'slide-mount', 'halftone'];
  for (const name of FRAMES_WITH_KNOBS) {
    const f = R.FRAMES[name];
    if (f && !f.cfg) {
      // eslint-disable-next-line no-console
      console.warn('[frame-cfg]', name, 'is registered but has no cfg schema');
    }
  }

  // ─── resolveRenderParams drift detector (1.10.6) ──────────────────────
  // The 1.10.x audit flagged that R.resolveRenderParams still reads cfg
  // knobs via hand-written if-chains (cfg.bgBlur, cfg.tornJitter, ...). A
  // knob declared on a frame's `cfg` schema auto-propagates to defaultCfg /
  // LOOK_KEYS / presets / the projection refactors (1.10.5) — but if you
  // forget to wire it into resolveRenderParams, the user's value is
  // silently ignored at render time (same shape as the 1.10.4 bug).
  //
  // A full schema-driven rewrite of resolveRenderParams (each knob declares
  // its target params path) is bigger + render-path risk; deferred. This is
  // the cheap, zero-production-risk detector: feed each knob a value ≠ its
  // frameDefault, run resolveRenderParams with and without it, and warn if
  // the output is byte-identical (→ the knob isn't read). Localhost-only,
  // fully wrapped so it can never break boot.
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
          // eslint-disable-next-line no-console
          console.warn('[frame-cfg] resolveRenderParams ignores cfg.' + key +
            ' (declared by frame "' + frameName + '") — render-path drift: the user\'s value will silently fall back to the frame default. Wire it into resolveRenderParams.');
        }
      }
    }
  } catch (_) { /* detector must never break boot */ }
})();

// Factory ("seed") presets — curated combos shipped with the app to
// showcase what the DIY engine can do. Read-only, never written to
// localStorage. The product position is "starting points the user
// then twists into their own look", not "ready-made skins" — every
// field a factory preset sets is also reachable via UI controls so
// the user can override and save back into "我的预设".
//
// 0.22.0 rework: dropped from 7 → 4 seeds. Each remaining seed
// represents one identifiable real-world aesthetic (frosted glass,
// torn paper, 35mm negative, gelatin silver print), tuned end-to-end
// rather than picking a frame + template + leaving defaults. Removed
// seeds (magazine-editorial / hasselblad-tribute / leica-side-rail /
// kodak-professional / polaroid-classic / frosted-classic / film-35-
// authentic) were unfocused — they showcased frame×template
// combinations without committing to a finished look.
const FACTORY_PRESETS = [
  // Frosted noir · tech-stack — dark blurred-self-bg with a moody
  // depth pop. Showcases bg dim + heavy floating shadow + bumped radius.
  { id: 'frosted-noir-stack', nameKey: 'preset.factory.frostedNoirStack', iconEmoji: '✨',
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
  // Showcases the new topTemplate ('brand-model' stamps FUJIFILM · X-T5
  // above the photo) + torn-paper jitter/density knobs.
  { id: 'torn-paper-stack',   nameKey: 'preset.factory.tornPaperStack',   iconEmoji: '📜',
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
  // Showcases captionForceOverlay + new captionOverlayTextLift knob.
  { id: 'film-35-stack',      nameKey: 'preset.factory.film35Stack',      iconEmoji: '🎞',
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
  { id: 'film-mf-print',      nameKey: 'preset.factory.filmMfPrint',      iconEmoji: '📽',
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
  { id: 'slide-mount-print',  nameKey: 'preset.factory.slideMountPrint',  iconEmoji: '🎞',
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
  { id: 'riso-halftone',      nameKey: 'preset.factory.risoHalftone',     iconEmoji: '🖨',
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
  return T('frame.presetDefaultName', { ts });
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

// Every path that names a look (apply / save / paste) goes through here. The
// draft follows along so the next import inherits it.
function setLookActive(look) {
  const f = state.files[state.activeIdx];
  if (f) f.look = look;
  state.draftLook = look;
  syncLookValueDisplay();
  showChosen();
}

const lookName = (look) => look.nameKey ? T(look.nameKey) : look.label;

function syncLookValueDisplay() {
  const look = activeLook();
  els.lookBtnName.textContent = look ? lookName(look) : T('lookbar.look');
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
// look: how it is called, see activeLook().
function applyPresetByName(preset, look) {
  if (!preset) return false;
  const target = activeCfg();
  if (!applyPresetToCfg(preset, target)) return false;
  // draftCfg always tracks the latest applied look so future imports inherit.
  if (target !== state.draftCfg) applyPresetToCfg(preset, state.draftCfg);
  syncControlsFromCfg(target);
  // customLogo lives outside syncControlsFromCfg's bg/shadow/showFields scope.
  // applyPresetToCfg already migrated target.customLogo to v2, so the Seal
  // panel just re-syncs from cfg (preview + blend + flip + opacity + Place CTA).
  syncSignatureFromCfg(target);
  setLookActive({ ...look, baseline: captureLookBaseline(target) });
  requestRender();
  if (preset.customLogo) paintTiles();   // the seal shows in every tile
  // A getter: the message follows a change of language, and so must the name.
  setStatus('status.presetApplied', null, { get name() { return lookName(look); } });
  return true;
}

// Put the active photo back to its frame's defaults: look, caption fields,
// typed EXIF, crop, rotation and collage. The seal and the custom background
// stay, because they belong to the whole roll.
function resetActivePhoto() {
  const cfg = activeCfg();
  const active = state.files[state.activeIdx];
  const { customLogo, customBg } = cfg;
  Object.assign(cfg, lookDefaults(cfg.frame), { customLogo, customBg });
  if (active) { active.partnerFiles = []; active.look = null; }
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
    const sign = document.createElement('span');
    sign.textContent = f.iconEmoji;
    const btn = buildTile({ sign, signClass: 'tile-emoji', label: f.nameKey, draw: lookPicture(f.preset) });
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
    const frameLabel = preset.frame ? T('frame.styles.' + preset.frame) : '—';
    const tmplLabel = preset.template ? T('caption.templates.' + preset.template) : '—';
    metaEl.textContent = frameLabel + ' · ' + tmplLabel;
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
      const m = loadPresets();
      delete m[name];
      savePresets(m);
      // Photos wearing the deleted look keep their settings, not its name.
      const gone = (l) => l && !l.isFactory && l.label === name;
      for (const f of state.files) if (gone(f.look)) f.look = null;
      if (gone(state.draftLook)) state.draftLook = null;
      HISTORY.adopt();
      syncLookValueDisplay();
      renderLookUserList();
      setStatus('status.presetDeleted', null, { name });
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
  try {
    await navigator.clipboard.writeText(url);
    setStatus('status.presetShareCopied');
  } catch (_) {
    // Clipboard API gated on user gesture + secure context. Try the legacy
    // execCommand path before giving up.
    const ta = document.createElement('textarea');
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); setStatus('status.presetShareCopied'); }
    catch (_) { setStatus('status.presetShareFail', 'err'); }
    document.body.removeChild(ta);
  }
}

els.lookSaveBtn.addEventListener('click', () => {
  const def = nowDefaultPresetName();
  const raw = window.prompt(T('frame.presetSavePrompt'), def);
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
  // Adopt the just-saved preset as the current applied look so the chip
  // shows the new name and modified-state clears.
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
  // Adopt the hash-supplied preset as the current look so the chip reflects
  // it (and modifies-from-baseline detection works correctly when the user
  // starts dialing things).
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
  setStatus('status.ready');
  if (state.activeIdx >= 0) requestRender();
  paintTiles();
}).catch((err) => {
  setStatus('status.bundleFail', 'err', { msg: err.message });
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
  changelogCachedMd = await fetch('CHANGELOG.md').then((r) => r.text());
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

// ─── S3 cloud gallery — config, upload, gallery, share ──
// Self-contained block. Reuses outer-scope helpers (setStatus, T, state,
// activeCfg, mergeFiles). All DOM lookups are local to keep `els` lean.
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
  const trigger = document.getElementById('s3-trigger');
  if (!modal || !trigger) return;

  const el = {
    // ── Config modal (single-pane, no tabs) ────────────────────────────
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
    // ── Gallery pane (top-level, sibling of canvas-pane) ──────────────
    galleryPane: document.getElementById('cloud-gallery-pane'),
    canvasPane: document.getElementById('canvas-pane'),
    galleryBack: document.getElementById('gallery-back'),
    galleryConfig: document.getElementById('gallery-config'),
    galleryPath: document.getElementById('gallery-path'),
    uploadCurrent: document.getElementById('gallery-upload-current'),
    uploadLocal: document.getElementById('gallery-upload-local'),
    localInput: document.getElementById('gallery-local-input'),
    refresh: document.getElementById('gallery-refresh'),
    galleryStatus: document.getElementById('gallery-status'),
    galleryGrid: document.getElementById('gallery-grid'),
    galleryCount: document.getElementById('gallery-count'),
    loadSelected: document.getElementById('gallery-load-selected'),
    downloadSelected: document.getElementById('gallery-download-selected'),
    // ── Lightbox (overlay inside gallery pane) ────────────────────────
    lightbox: document.getElementById('gallery-lightbox'),
    lightboxImg: document.getElementById('lightbox-img'),
    lightboxLoading: document.getElementById('lightbox-loading'),
    lightboxPrev: document.getElementById('lightbox-prev'),
    lightboxNext: document.getElementById('lightbox-next'),
    lightboxClose: document.getElementById('lightbox-close'),
    lightboxName: document.getElementById('lightbox-name'),
    lightboxSize: document.getElementById('lightbox-size'),
    lightboxToggleSelect: document.getElementById('lightbox-toggle-select'),
    lightboxDownload: document.getElementById('lightbox-download')
  };

  // Module-local state.
  // formCfg / liveCfg / endpointDirty — config-modal form state.
  // gallery — current list of remote items.
  // lightboxIdx — currently-previewed item index in `gallery`; -1 when closed.
  // lightboxOriginalUrl — blob URL for the swap-in original; revoked on next nav.
  let formCfg = CS.normalizeConfig({ provider: 'aws' });
  let liveCfg = null;
  let endpointDirty = false;
  let gallery = []; // [{ key, name, size, thumbUrl, selected }]
  const thumbBlobUrls = []; // for cleanup on refresh
  let lightboxIdx = -1;
  let lightboxOriginalUrl = null;
  let lightboxClient = null; // memoized AwsClient for lightbox-original GETs
  state.s3Config = null;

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

  function saveToStorage(cfg) {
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
    endpointDirty = !!cfg.endpoint;
  }

  function showConfigError(msg) {
    if (!msg) { el.configError.hidden = true; el.configError.textContent = ''; return; }
    el.configError.hidden = false;
    el.configError.textContent = msg;
  }

  // ── Config modal (lightweight; bucket / credentials / guide only) ──────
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

  // ── Cloud gallery pane (sibling of canvas pane; toggles via hidden attr).
  // Canvas-pane gets hidden too so the user is on one surface at a time;
  // the rest of the page stays. ──
  function showGalleryPane() {
    const cfg = liveCfg || loadFromStorage();
    if (!CS.isUsable(cfg)) {
      // No usable config yet — drop into the config modal first; user can
      // re-trigger the gallery once credentials land.
      openConfigModal();
      setStatus('status.s3MissingFields', 'err');
      return;
    }
    // Pin liveCfg before downstream paths consult it — refreshGallery and
    // the lightbox both read liveCfg directly, so an explicit assignment here
    // saves them from re-walking localStorage.
    liveCfg = cfg;
    state.s3Config = cfg;
    if (el.canvasPane) el.canvasPane.hidden = true;
    if (el.galleryPane) el.galleryPane.hidden = false;
    updatePathLabel(cfg);
    refreshGallery().catch((err) => console.warn('[s3] auto-refresh failed', err));
    // Wire global keyboard handler while the pane is visible (Esc closes
    // lightbox or pane; arrows nav lightbox).
    document.addEventListener('keydown', onGalleryKeydown, true);
  }

  function hideGalleryPane() {
    closeLightbox();
    if (el.galleryPane) el.galleryPane.hidden = true;
    if (el.canvasPane) el.canvasPane.hidden = false;
    document.removeEventListener('keydown', onGalleryKeydown, true);
  }

  function updatePathLabel(cfg) {
    if (!el.galleryPath) return;
    const path = (cfg.bucket || '?') + (cfg.prefix ? '/' + cfg.prefix : '') + '/';
    el.galleryPath.textContent = path;
  }

  function onGalleryKeydown(e) {
    if (!el.galleryPane || el.galleryPane.hidden) return;
    // A menu, a dialog or a page of the panel lies above: Esc is for them.
    if (lightboxIdx < 0 && (e.key !== 'Escape' || dialogOpen() || panel.menuOpen() || !panel.isTab())) return;
    // Don't hijack typing in text inputs.
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
    const run = lightboxIdx < 0 ? hideGalleryPane : {
      Escape: closeLightbox,
      ArrowLeft: () => navLightbox(-1),
      ArrowRight: () => navLightbox(1),
      ' '() { toggleSelectedAt(lightboxIdx); paintLightboxSelectState(); }
    }[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();   // or the page behind acts on the same key
    run();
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
    saveToStorage(cfg);
    state.s3Config = cfg;
    liveCfg = cfg;
    writeForm(cfg);
    history.replaceState(null, '', location.pathname + location.search);
    setStatus('status.s3HashApplied');
    // Auto-open the gallery pane so the receiver immediately sees the
    // shared photos — the whole point of the share flow.
    setTimeout(() => { showGalleryPane(); }, 100);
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

  // ── Surface routing ─────────────────────────────────────────────────────
  // The cloud button opens the gallery, or the settings while there are none.
  function openCloudEntry() {
    const cfg = liveCfg || loadFromStorage();
    if (CS.isUsable(cfg)) showGalleryPane();
    else openConfigModal();
  }
  trigger.addEventListener('click', openCloudEntry);
  if (el.galleryBack) el.galleryBack.addEventListener('click', hideGalleryPane);
  if (el.galleryConfig) el.galleryConfig.addEventListener('click', openConfigModal);

  // ── Save / Test / Share ─────────────────────────────────────────────────
  el.save.addEventListener('click', () => {
    const cfg = readForm();
    if (!CS.isUsable(cfg)) {
      showConfigError(T('status.s3MissingFields'));
      return;
    }
    showConfigError('');
    saveToStorage(cfg);
    state.s3Config = cfg;
    liveCfg = cfg;
    // Credentials may have changed — drop the cached signer so the next
    // gallery action rebuilds it against the new cfg.
    lightboxClient = null;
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
    setStatus('status.s3Listing', 'busy');
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      await CS.listObjects(client, cfg.endpoint, cfg.prefix ? cfg.prefix + '/' : '', { maxKeys: 1, pageLimit: 1 });
      setStatus('status.s3TestOk');
      // After a successful test, treat the form values as live so subsequent
      // gallery actions don't require a separate Save click.
      saveToStorage(cfg);
      state.s3Config = cfg;
      liveCfg = cfg;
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
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        prompt('Share link:', url);
      }
      // Save-as-side-effect mirrors what users mentally do anyway: they only
      // share configs they've validated as their own.
      saveToStorage(cfg);
      state.s3Config = cfg;
      liveCfg = cfg;
      setStatus('status.s3LinkCopied');
      // Surface the read-write warning conspicuously — the link grants the
      // bearer full bucket permission, and the user just put it on their
      // clipboard.
      window.setTimeout(() => alert(T('s3.shareWarning')), 50);
    } catch (_) {
      setStatus('status.s3LinkFail', 'err');
    }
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

  // Source-agnostic upload helper. Drives the ProgressModal stage-by-stage
  // (one increment per file pair), collects errors into the modal's error
  // list, refreshes the gallery once everything settles. Both
  // #gallery-upload-current (state.files) and #gallery-upload-local
  // (file-picker output) route through this.
  async function uploadFiles(files) {
    // uploadFiles can be triggered from either the gallery pane (where the
    // user is browsing) or, in principle, before any config exists — fall
    // back to opening the config modal so the user can fix it without us
    // dumping them somewhere stateless.
    const cfg = liveCfg && CS.isUsable(liveCfg) ? liveCfg : readForm();
    if (!CS.isUsable(cfg)) {
      showConfigError(T('status.s3MissingFields'));
      openConfigModal();
      return;
    }
    if (!files || files.length === 0) {
      setStatus('status.noPhoto', 'err');
      return;
    }
    saveToStorage(cfg);
    state.s3Config = cfg;
    liveCfg = cfg;

    const PM = window.ProgressModal;
    const total = files.length;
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
    el.uploadCurrent.disabled = true;
    if (el.uploadLocal) el.uploadLocal.disabled = true;
    el.refresh.disabled = true;
    if (PM) PM.open(total, uploadKeys);
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      const basePrefix = cfg.prefix ? cfg.prefix + '/' : '';
      let done = 0;
      for (const file of files) {
        const name = file.name || ('photo-' + Date.now() + '.jpg');
        if (PM) PM.render(done, name);
        try {
          // Thumbnail first — if the source can't be decoded we fail before
          // pushing the original up, so the bucket never holds an original-
          // without-thumbnail (gallery list keys off `_thumbs/`).
          const thumb = await makeThumbForUpload(file);
          await CS.putObject(client, cfg.endpoint, basePrefix + name, file);
          await CS.putObject(client, cfg.endpoint, basePrefix + THUMB_PREFIX + name + '.jpg', thumb);
        } catch (err) {
          console.warn('[s3] upload failed for', name, err);
          errors.push(name + ': ' + CS.describeError(err));
        }
        done++;
        if (PM) PM.render(done, name);
      }
      if (PM) PM.done(errors);
      const ok = total - errors.length;
      setStatus('status.s3UploadDone', errors.length ? 'err' : null, { n: ok });
      await refreshGallery();
    } catch (err) {
      const msg = CS.describeError(err);
      if (PM) PM.done([msg]);
      setStatus('status.s3UploadFail', 'err', { msg });
    } finally {
      el.uploadCurrent.disabled = false;
      if (el.uploadLocal) el.uploadLocal.disabled = false;
      el.refresh.disabled = false;
    }
  }

  // ── Upload current rail ─────────────────────────────────────────────────
  el.uploadCurrent.addEventListener('click', () => {
    const files = state.files.map((entry) => entry.file).filter(Boolean);
    uploadFiles(files);
  });

  // ── Upload from local disk (no rail involvement) ────────────────────────
  if (el.uploadLocal && el.localInput) {
    el.uploadLocal.addEventListener('click', () => {
      // Reset so picking the same files twice fires `change` both times.
      el.localInput.value = '';
      el.localInput.click();
    });
    el.localInput.addEventListener('change', () => {
      const picked = Array.from(el.localInput.files || []);
      el.localInput.value = '';
      if (picked.length) uploadFiles(picked);
    });
  }

  // ── Gallery list + render ───────────────────────────────────────────────
  async function refreshGallery() {
    const cfg = liveCfg || loadFromStorage() || readForm();
    if (!CS.isUsable(cfg)) {
      el.galleryStatus.textContent = T('status.s3MissingFields');
      return;
    }
    el.galleryStatus.textContent = T('status.s3Listing');
    el.refresh.disabled = true;
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      const basePrefix = cfg.prefix ? cfg.prefix + '/' : '';
      // List the whole prefix (one round-trip, paginated internally) and
      // split into originals + thumbs. The `size` field on each item must
      // reflect the *original* photo, not the 480px thumbnail, so the
      // lightbox footer reports something meaningful when the user is
      // about to download. Items without a matching thumbnail are hidden
      // — we never generated one for them, so they don't belong on the
      // grid (was the prior behavior; preserved).
      const all = await CS.listObjects(client, cfg.endpoint, basePrefix, { maxKeys: 1000 });
      // Clear previous blob URLs to avoid leaks across multiple refreshes.
      thumbBlobUrls.forEach((u) => URL.revokeObjectURL(u));
      thumbBlobUrls.length = 0;
      const thumbPrefix = basePrefix + THUMB_PREFIX;
      const thumbBySource = new Map(); // origKey → { key, size, etag }
      const originals = [];
      for (const it of all) {
        if (it.size <= 0) continue;
        if (it.key.startsWith(thumbPrefix)) {
          const fileName = it.key.slice(thumbPrefix.length).replace(/\.jpg$/i, '');
          thumbBySource.set(basePrefix + fileName, it);
        } else if (it.key.startsWith(basePrefix)) {
          originals.push(it);
        }
      }
      gallery = originals
        .filter((it) => thumbBySource.has(it.key))
        .map((it) => {
          const thumb = thumbBySource.get(it.key);
          const fileName = it.key.slice(basePrefix.length);
          return {
            thumbKey: thumb.key,
            origKey: it.key,
            name: fileName,
            size: it.size,        // original photo bytes (was thumb size; bug fix)
            thumbSize: thumb.size,
            etag: it.etag,
            thumbUrl: '',
            selected: false
          };
        });
      // Sort newest-first by file name (timestamps in EXIF flow as suffixes
      // for many cameras; for non-camera names fall back to lexicographic).
      gallery.sort((a, b) => b.name.localeCompare(a.name));
      renderGallery();
      el.galleryStatus.textContent = gallery.length
        ? T('status.s3ListDone', { n: gallery.length })
        : T('status.s3ListEmpty');
      // Fetch thumbnails in parallel-ish (the browser will queue them anyway).
      gallery.forEach(async (item) => {
        try {
          const { blob } = await CS.getObject(client, cfg.endpoint, item.thumbKey);
          const url = URL.createObjectURL(blob);
          thumbBlobUrls.push(url);
          item.thumbUrl = url;
          const img = el.galleryGrid.querySelector('[data-key="' + CSS.escape(item.thumbKey) + '"] img');
          if (img) img.src = url;
        } catch (err) {
          console.warn('[s3] thumb fetch failed', item.thumbKey, err);
        }
      });
    } catch (err) {
      const msg = CS.describeError(err);
      el.galleryStatus.textContent = msg;
      setStatus('status.s3TestFail', 'err', { msg });
    } finally {
      el.refresh.disabled = false;
    }
  }

  // Two distinct click targets per cell so users get fast browse + selection:
  //   • cell body → open lightbox (large preview, navigation, hi-fi review)
  //   • cell checkbox → toggle selected (no lightbox)
  // The checkbox is also surfaced inside the lightbox so users can decide
  // after looking at the original.
  function renderGallery() {
    el.galleryGrid.innerHTML = '';
    if (gallery.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gallery-empty';
      empty.textContent = T('status.s3ListEmpty');
      el.galleryGrid.appendChild(empty);
      updateSelectedCount();
      return;
    }
    gallery.forEach((item, idx) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'gallery-cell';
      cell.setAttribute('aria-selected', item.selected ? 'true' : 'false');
      cell.dataset.key = item.thumbKey;
      cell.dataset.idx = String(idx);
      cell.title = item.name;
      const img = document.createElement('img');
      img.alt = item.name;
      if (item.thumbUrl) img.src = item.thumbUrl;
      const label = document.createElement('span');
      label.className = 'gallery-cell-name';
      label.textContent = item.name;
      const check = document.createElement('span');
      check.className = 'gallery-cell-checkbox';
      check.textContent = '✓';
      check.setAttribute('role', 'checkbox');
      check.setAttribute('aria-checked', item.selected ? 'true' : 'false');
      check.title = T('gallery.lightboxSelect');
      cell.appendChild(img);
      cell.appendChild(label);
      cell.appendChild(check);
      check.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleSelectedAt(idx);
      });
      cell.addEventListener('click', () => openLightbox(idx));
      el.galleryGrid.appendChild(cell);
    });
    updateSelectedCount();
  }

  function toggleSelectedAt(idx) {
    const item = gallery[idx];
    if (!item) return;
    item.selected = !item.selected;
    const cell = el.galleryGrid.querySelector('[data-idx="' + idx + '"]');
    if (cell) {
      cell.setAttribute('aria-selected', item.selected ? 'true' : 'false');
      const cb = cell.querySelector('.gallery-cell-checkbox');
      if (cb) cb.setAttribute('aria-checked', item.selected ? 'true' : 'false');
    }
    updateSelectedCount();
  }

  function updateSelectedCount() {
    const n = gallery.filter((g) => g.selected).length;
    el.loadSelected.disabled = n === 0;
    if (el.downloadSelected) el.downloadSelected.disabled = n === 0;
    el.galleryCount.textContent = n === 0 ? T('s3.noneSelected') : T('status.s3CountSelected', { n });
  }

  // ── Lightbox ────────────────────────────────────────────────────────────
  // Shows the thumbnail instantly (already in cache), then fetches the
  // original via signed GET and swaps the <img src> when it lands. Blob URL
  // for the original is revoked on next nav / close so we don't leak.
  function openLightbox(idx) {
    if (idx < 0 || idx >= gallery.length) return;
    lightboxIdx = idx;
    paintLightboxFor(gallery[idx]);
    if (el.lightbox) el.lightbox.hidden = false;
    // Focus the close button so screen readers / keyboard users land in the
    // overlay; arrow keys are bound at document level via onGalleryKeydown.
    if (el.lightboxClose) el.lightboxClose.focus();
  }

  function closeLightbox() {
    lightboxIdx = -1;
    if (lightboxOriginalUrl) {
      URL.revokeObjectURL(lightboxOriginalUrl);
      lightboxOriginalUrl = null;
    }
    if (el.lightbox) el.lightbox.hidden = true;
    if (el.lightboxImg) el.lightboxImg.removeAttribute('src');
  }

  function navLightbox(dir) {
    if (gallery.length === 0 || lightboxIdx < 0) return;
    const next = (lightboxIdx + dir + gallery.length) % gallery.length;
    openLightbox(next);
  }

  function paintLightboxFor(item) {
    if (!item) return;
    // Revoke previous original blob URL — we're switching photos.
    if (lightboxOriginalUrl) {
      URL.revokeObjectURL(lightboxOriginalUrl);
      lightboxOriginalUrl = null;
    }
    if (el.lightboxImg) {
      el.lightboxImg.src = item.thumbUrl || '';
      el.lightboxImg.alt = item.name;
    }
    if (el.lightboxName) el.lightboxName.textContent = item.name;
    if (el.lightboxSize) el.lightboxSize.textContent = formatBytes(item.size);
    if (el.lightboxLoading) el.lightboxLoading.hidden = !item.thumbUrl;
    paintLightboxSelectState();
    // Fetch the original asynchronously and swap. Track the idx-at-request
    // time so a fast nav doesn't overwrite the current view with a stale
    // original.
    const requestedIdx = lightboxIdx;
    const cfg = liveCfg || loadFromStorage();
    if (!CS.isUsable(cfg)) return;
    if (!lightboxClient) {
      try { lightboxClient = CS.buildClient(cfg); }
      catch (err) { console.warn('[s3] lightbox client failed', err); return; }
    }
    if (el.lightboxLoading) {
      el.lightboxLoading.hidden = false;
      el.lightboxLoading.textContent = T('gallery.lightboxLoading');
    }
    CS.getObject(lightboxClient, cfg.endpoint, item.origKey).then((got) => {
      if (requestedIdx !== lightboxIdx) return; // user navigated away
      lightboxOriginalUrl = URL.createObjectURL(got.blob);
      if (el.lightboxImg) el.lightboxImg.src = lightboxOriginalUrl;
      if (el.lightboxLoading) el.lightboxLoading.hidden = true;
    }).catch((err) => {
      console.warn('[s3] original fetch failed', item.origKey, err);
      if (requestedIdx !== lightboxIdx) return;
      if (el.lightboxLoading) {
        el.lightboxLoading.hidden = false;
        el.lightboxLoading.textContent = CS.describeError(err);
      }
    });
  }

  function paintLightboxSelectState() {
    if (lightboxIdx < 0 || !el.lightboxToggleSelect) return;
    const item = gallery[lightboxIdx];
    if (!item) return;
    const sel = !!item.selected;
    el.lightboxToggleSelect.setAttribute('aria-pressed', sel ? 'true' : 'false');
    el.lightboxToggleSelect.textContent = sel
      ? T('gallery.lightboxSelected')
      : T('gallery.lightboxSelect');
  }

  function formatBytes(n) {
    if (!n || n < 1024) return (n || 0) + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  if (el.lightboxClose) el.lightboxClose.addEventListener('click', closeLightbox);
  if (el.lightboxPrev) el.lightboxPrev.addEventListener('click', () => navLightbox(-1));
  if (el.lightboxNext) el.lightboxNext.addEventListener('click', () => navLightbox(1));
  if (el.lightboxToggleSelect) {
    el.lightboxToggleSelect.addEventListener('click', () => {
      if (lightboxIdx < 0) return;
      toggleSelectedAt(lightboxIdx);
      paintLightboxSelectState();
    });
  }
  if (el.lightboxDownload) {
    el.lightboxDownload.addEventListener('click', () => {
      if (lightboxIdx < 0) return;
      downloadOne(gallery[lightboxIdx]);
    });
  }
  // Lightbox backdrop click closes — except clicks on the image itself or
  // on the nav buttons / footer, which keep it open.
  if (el.lightbox) {
    el.lightbox.addEventListener('click', (e) => {
      if (e.target === el.lightbox) closeLightbox();
    });
  }

  // ── Download to local ──────────────────────────────────────────────────
  // Two surfaces. Single download = lightbox "Download" button — reuses
  // the original blob already in memory if the lightbox finished loading
  // it, otherwise re-GETs. Batch download = toolbar "Download selected" —
  // packs every selected pick into a ZIP via JSZip + uses ProgressModal
  // for the per-file progress (parallel to upload flow's UX). Single-pick
  // selections short-circuit straight to downloadOne to avoid a 1-entry
  // ZIP that nobody asked for.
  async function downloadOne(item) {
    if (!item) return;
    const cfg = liveCfg || loadFromStorage();
    if (!CS.isUsable(cfg)) {
      setStatus('status.s3MissingFields', 'err');
      return;
    }
    // Lightbox path: if the original is already loaded into a blob URL,
    // download it directly without a second GET — instant for users who
    // browsed before deciding.
    if (lightboxIdx >= 0 && gallery[lightboxIdx] === item && lightboxOriginalUrl) {
      const a = document.createElement('a');
      a.href = lightboxOriginalUrl;
      a.download = item.name;
      a.click();
      setStatus('status.s3DownloadDone', null, { name: item.name });
      return;
    }
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      setStatus('status.s3Downloading', 'busy', { name: item.name });
      const got = await CS.getObject(client, cfg.endpoint, item.origKey);
      window.Exporter.downloadBlob(got.blob, item.name);
      setStatus('status.s3DownloadDone', null, { name: item.name });
    } catch (err) {
      setStatus('status.s3DownloadFail', 'err', { msg: CS.describeError(err) });
    }
  }

  async function downloadSelected() {
    const picks = gallery.filter((g) => g.selected);
    if (picks.length === 0) return;
    if (picks.length === 1) { await downloadOne(picks[0]); return; }
    const cfg = liveCfg || loadFromStorage();
    if (!CS.isUsable(cfg)) return;
    if (!window.JSZip) {
      setStatus('status.s3DownloadFail', 'err', { msg: 'JSZip not loaded' });
      return;
    }
    const PM = window.ProgressModal;
    const total = picks.length;
    const errors = [];
    const downloadKeys = {
      title: 's3.download.modalTitle',
      stageRender: 's3.download.stageDownload',
      stagePack: 's3.download.stagePack',
      stageDone: 's3.download.stageDone',
      currentEmpty: 's3.download.currentEmpty',
      currentPack: 's3.download.currentPack',
      currentDone: 's3.download.currentDone',
      doneTitle: 's3.download.modalDoneTitle',
      doneWithErrors: 's3.download.modalDoneWithErrors'
    };
    el.downloadSelected.disabled = true;
    if (PM) PM.open(total, downloadKeys);
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      const zip = new window.JSZip();
      let done = 0;
      for (const pick of picks) {
        if (PM) PM.render(done, pick.name);
        try {
          const got = await CS.getObject(client, cfg.endpoint, pick.origKey);
          // STORE (no deflate) — input is mostly already-compressed JPEG /
          // HEIC bytes, deflate buys ~1-2% at high CPU cost.
          zip.file(pick.name, got.blob, { compression: 'STORE' });
        } catch (err) {
          console.warn('[s3] download failed for', pick.origKey, err);
          errors.push(pick.name + ': ' + CS.describeError(err));
        }
        done++;
        if (PM) PM.render(done, pick.name);
      }
      if (PM) PM.pack();
      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const zipName = (cfg.bucket || 'cloud') + '-' + stamp + '.zip';
      window.Exporter.downloadBlob(zipBlob, zipName);
      if (PM) PM.done(errors);
      const ok = total - errors.length;
      setStatus('status.s3DownloadDone', errors.length ? 'err' : null, { name: zipName + ' · ' + ok + '/' + total });
    } catch (err) {
      const msg = CS.describeError(err);
      if (PM) PM.done([msg]);
      setStatus('status.s3DownloadFail', 'err', { msg });
    } finally {
      el.downloadSelected.disabled = false;
    }
  }

  if (el.downloadSelected) {
    el.downloadSelected.addEventListener('click', () => {
      downloadSelected().catch((err) => console.warn('[s3] download batch', err));
    });
  }

  el.refresh.addEventListener('click', () => {
    refreshGallery().catch((err) => console.warn('[s3] refresh', err));
  });

  // ── Load selected → rail via mergeFiles ─────────────────────────────────
  el.loadSelected.addEventListener('click', async () => {
    const cfg = liveCfg || loadFromStorage();
    const picks = gallery.filter((g) => g.selected);
    if (!cfg || picks.length === 0) return;
    el.loadSelected.disabled = true;
    try {
      await CS.ensureLoaded();
      const client = CS.buildClient(cfg);
      const files = [];
      const errors = [];
      let done = 0;
      // Mint a single base timestamp per click so files within one batch get
      // monotonically-increasing lastModified values. mergeFiles dedups on
      // `name + size + lastModified`; using Date.now() per pick guarantees a
      // fresh dedup key on every "Load selected" click — so re-loading the
      // same photo on purpose isn't silently dropped, and the user always
      // sees rail count increase.
      const baseTs = Date.now();
      for (let i = 0; i < picks.length; i++) {
        const pick = picks[i];
        setStatus('status.s3LoadingRemote', 'busy', { done: done + 1, total: picks.length });
        try {
          const got = await CS.getObject(client, cfg.endpoint, pick.origKey);
          const file = new File([got.blob], pick.name, {
            type: got.contentType || got.blob.type || 'image/jpeg',
            lastModified: baseTs + i
          });
          files.push(file);
        } catch (err) {
          console.warn('[s3] get failed for', pick.origKey, err);
          errors.push({ name: pick.name, msg: CS.describeError(err) });
        }
        done++;
      }
      if (files.length === 0) {
        const msg = errors.length
          ? (errors[0].name + ': ' + errors[0].msg)
          : 'GET returned no files';
        setStatus('status.s3UploadFail', 'err', { msg });
        return;
      }
      const added = await importFiles(files);
      if (errors.length) {
        const detail = errors.length === 1
          ? errors[0].name + ': ' + errors[0].msg
          : T('status.decodeFailMany', { n: errors.length });
        setStatus(detail, 'err');
      } else {
        setStatus('status.s3LoadedRemote', null, { n: added });
      }
      closeModal();
    } catch (err) {
      const msg = CS.describeError(err);
      setStatus('status.s3UploadFail', 'err', { msg });
    } finally {
      el.loadSelected.disabled = false;
      updateSelectedCount();
    }
  });

  // ── Boot: rehydrate from localStorage; then check share-URL hash ──────
  const stored = loadFromStorage();
  if (stored) {
    state.s3Config = stored;
    liveCfg = stored;
    writeForm(stored);
  } else {
    setProvider('aws');
  }
  // Repaint the setup guide on locale flip so a mid-modal language toggle
  // doesn't strand the user on a stale-language walkthrough.
  if (window.I18N && typeof window.I18N.onChange === 'function') {
    window.I18N.onChange(() => renderGuide(formCfg.provider));
  }
  applyHashS3IfPresent();
})();

// Room left for the picture on the Seal stage. On phones the controls
// share the stage: stacked under the picture in portrait, in a side column
// (reserved as padding) in landscape.
function stageRoom(stage) {
  const cs = getComputedStyle(stage);
  let w = (stage.clientWidth || window.innerWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  let h = stage.clientHeight || window.innerHeight;
  if (window.matchMedia(PHONE_QUERY).matches) {
    stage.querySelectorAll('.compose-rot-bar, .compose-mobile-actions').forEach((bar) => {
      if (bar.offsetHeight && getComputedStyle(bar).position !== 'absolute') h -= bar.offsetHeight;
    });
  }
  return { w, h };
}

// ── SEAL_PLACE — direct-manipulation seal placement (#seal-modal, 1.11.0) ──
// The seal is canvas-normalized (cx/cy/scale over the WHOLE canvas), so the
// displayed canvas CSS box IS the coordinate space — positioning needs no
// layout coupling. Drag the body to
// move, corners/pinch to scale, knob/twist/rot-bar to rotate. Apply cascades
// the working seal GLOBALLY via applyCustomLogoEverywhere. Uses the canonical snapshotCfgForRender projection.
(function () {
  'use strict';
  const dlg = document.getElementById('seal-modal');
  if (!dlg) return;
  const el = {
    stage: document.getElementById('seal-stage'),
    stageInner: document.getElementById('seal-stage-inner'),
    canvas: document.getElementById('seal-canvas'),
    box: document.getElementById('seal-box'),
    hint: document.getElementById('seal-hint'),
    hud: document.getElementById('seal-hud'),
    hudKey: document.getElementById('seal-hud-key'),
    hudVal: document.getElementById('seal-hud-val'),
    hudUnit: document.getElementById('seal-hud-unit'),
    rotSlider: document.getElementById('seal-rot-slider'),
    rotBarVal: document.getElementById('seal-rot-bar-val'),
    rotCcw: document.getElementById('seal-rot-ccw'),
    rotCw: document.getElementById('seal-rot-cw'),
    rotZero: document.getElementById('seal-rot-zero'),
    benchPos: document.getElementById('seal-bench-pos'),
    benchSize: document.getElementById('seal-bench-size'),
    benchRot: document.getElementById('seal-bench-rot'),
    close: document.getElementById('seal-close'),
    cancel: document.getElementById('seal-cancel'),
    apply: document.getElementById('seal-apply'),
    mobileActions: document.getElementById('seal-mobile-actions'),
    mobileCancel: document.getElementById('seal-mobile-cancel'),
    mobileApply: document.getElementById('seal-mobile-apply'),
    resetPlace: document.getElementById('seal-reset-place')
  };
  const SEAL = { open: false, working: null, imgAspect: 1, renderRAF: 0,
                 dragging: false, settleTimer: 0, cssW: 0, cssH: 0, freeRotate: false };
  const SCALE_REST = 0.5, SCALE_DRAG = 0.2;
  let rendering = false, pending = false;

  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const isMobile = () => window.matchMedia(PHONE_QUERY).matches;

  // ── render the live composition (with the working seal) onto the stage ──
  function requestSealRender() {
    if (!SEAL.open) return;
    if (SEAL.renderRAF) return;
    SEAL.renderRAF = requestAnimationFrame(() => { SEAL.renderRAF = 0; doRenderStage(); });
  }
  async function doRenderStage() {
    if (rendering) { pending = true; return; }
    rendering = true;
    try {
      const active = state.files[state.activeIdx];
      if (!active) return;
      const proj = snapshotCfgForRender(activeCfg());
      proj.customLogo = SEAL.working;   // show the seal in place as we edit it
      await CR.renderPreview(el.canvas, {
        file: active.file,
        partnerFiles: active.partnerFiles,
        cfg: proj,
        normExif: buildCurrentExif(),
        logos: state.logos,
        fontFaceCss: state.fontFaceCss,
        customScale: SEAL.dragging ? SCALE_DRAG : SCALE_REST
      });
      fitCanvas();
      updateBox();
    } catch (err) {
      console.error('[seal render]', err);
    } finally {
      rendering = false;
      if (pending) { pending = false; requestSealRender(); }
    }
  }

  // Fit the rendered canvas (drawing buffer aspect) into the stage with margin.
  function fitCanvas() {
    const bw = el.canvas.width, bh = el.canvas.height;
    if (!bw || !bh) return;
    const room = stageRoom(el.stage);
    const margin = isMobile() ? 14 : 84;
    const fit = Math.min((room.w - margin * 2) / bw, (room.h - margin * 2) / bh);
    const cssW = Math.max(40, bw * fit), cssH = Math.max(40, bh * fit);
    SEAL.cssW = cssW; SEAL.cssH = cssH;
    el.canvas.style.width = cssW + 'px';
    el.canvas.style.height = cssH + 'px';
    el.stageInner.style.width = cssW + 'px';
    el.stageInner.style.height = cssH + 'px';
  }

  // ── selection-box overlay (mirrors customLogoRect but in display px) ──
  function updateBox() {
    const s = SEAL.working;
    if (!s || !s.data || !SEAL.cssW) { el.box.hidden = true; return; }
    el.box.hidden = false;
    const ar = SEAL.imgAspect || 1;
    const wpx = Math.max(10, clamp(Number(s.scale) || 0.1, 0.02, 0.60) * SEAL.cssW);
    const hpx = wpx / ar;
    const cx = clamp(Number(s.cx), 0, 1) * SEAL.cssW;
    const cy = clamp(Number(s.cy), 0, 1) * SEAL.cssH;
    el.box.style.width = wpx + 'px';
    el.box.style.height = hpx + 'px';
    el.box.style.left = (cx - wpx / 2) + 'px';
    el.box.style.top = (cy - hpx / 2) + 'px';
    el.box.style.transform = 'rotate(' + (Number(s.rotation) || 0) + 'deg)';
    el.benchPos.textContent = Math.round(clamp(s.cx, 0, 1) * 100) + '% · ' + Math.round(clamp(s.cy, 0, 1) * 100) + '%';
    el.benchSize.textContent = Math.round((Number(s.scale) || 0) * 100) + '%';
    el.benchRot.textContent = Math.round(Number(s.rotation) || 0) + '°';
    el.rotSlider.value = String(normRotSlider(s.rotation));
    el.rotBarVal.textContent = normRotSlider(s.rotation).toFixed(1) + '°';
  }
  function normRotSlider(r) {
    const n = ((Number(r) || 0) % 360 + 360) % 360;
    return n > 180 ? n - 360 : n;
  }
  function showHud(key, val, unit) {
    el.hudKey.textContent = key;
    el.hudVal.textContent = val;
    el.hudUnit.textContent = unit || '';
    el.hud.setAttribute('aria-hidden', 'false');
  }
  function hideHud() { el.hud.setAttribute('aria-hidden', 'true'); }

  // ── pointer geometry helpers (relative to the displayed canvas) ──
  function canvasRect() { return el.canvas.getBoundingClientRect(); }
  function ptNorm(e) { const r = canvasRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }
  function ptCss(e) { const r = canvasRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function centerCss() { return { x: clamp(SEAL.working.cx, 0, 1) * SEAL.cssW, y: clamp(SEAL.working.cy, 0, 1) * SEAL.cssH }; }

  // Is the pointer on the seal's own box, minus a rim left to the handles?
  function insideSeal(e) {
    const p = ptCss(e), c = centerCss();
    const a = -(Number(SEAL.working.rotation) || 0) * Math.PI / 180;
    const dx = p.x - c.x, dy = p.y - c.y;
    const x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
    const w = el.box.offsetWidth, h = el.box.offsetHeight;
    const rim = Math.min(8, w * 0.15, h * 0.15);
    return Math.abs(x) <= w / 2 - rim && Math.abs(y) <= h / 2 - rim;
  }

  function beginDrag() {
    if (!SEAL.dragging) { SEAL.dragging = true; requestSealRender(); }
    if (SEAL.settleTimer) { clearTimeout(SEAL.settleTimer); SEAL.settleTimer = 0; }
  }
  function endDrag() {
    if (SEAL.settleTimer) clearTimeout(SEAL.settleTimer);
    SEAL.settleTimer = setTimeout(() => {
      SEAL.dragging = false; SEAL.settleTimer = 0; requestSealRender();
    }, 120);
    hideHud();
  }

  // ── gesture state ──
  const pointers = new Map();   // pointerId → {x,y}
  let gesture = null;           // { mode, ... }

  function gestureStart(e) {
    if (!SEAL.working || !SEAL.working.data) return;
    // On touch the corner hit areas are larger than a small seal and would
    // cover it, so a press on the seal itself is always a move.
    const onSeal = insideSeal(e);
    const isRot = !onSeal && e.target.closest && e.target.closest('[data-h="rot"]');
    const isCorner = !onSeal && e.target.closest && e.target.closest('.seal-corner');
    let mode = 'move';
    if (isRot) mode = 'rotate';
    else if (isCorner) mode = 'scale';
    if (mode === 'move') {
      const p = ptNorm(e);
      gesture = { mode: 'move', grabX: p.x - clamp(SEAL.working.cx, 0, 1), grabY: p.y - clamp(SEAL.working.cy, 0, 1) };
    } else if (mode === 'scale') {
      const p = ptCss(e), c = centerCss();
      gesture = { mode: 'scale', startDist: Math.max(4, Math.hypot(p.x - c.x, p.y - c.y)), startScale: Number(SEAL.working.scale) || 0.1 };
    } else {
      gesture = { mode: 'rotate' };
    }
    beginDrag();
  }
  function gestureMove(e) {
    if (!gesture) return;
    const s = SEAL.working;
    if (pointers.size >= 2) { pinchMove(); return; }
    if (gesture.mode === 'move') {
      const p = ptNorm(e);
      s.cx = clamp(p.x - gesture.grabX, 0, 1);
      s.cy = clamp(p.y - gesture.grabY, 0, 1);
      // soft snap to center lines (within ~1.5%)
      if (Math.abs(s.cx - 0.5) < 0.015) s.cx = 0.5;
      if (Math.abs(s.cy - 0.5) < 0.015) s.cy = 0.5;
      showHud('POS', Math.round(s.cx * 100) + '·' + Math.round(s.cy * 100), '%');
    } else if (gesture.mode === 'scale') {
      const p = ptCss(e), c = centerCss();
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      s.scale = clamp(gesture.startScale * (d / gesture.startDist), 0.02, 0.60);
      showHud('SIZE', Math.round(s.scale * 100), '%');
    } else if (gesture.mode === 'rotate') {
      const p = ptCss(e), c = centerCss();
      let ang = Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI + 90;
      ang = ((ang % 360) + 360) % 360; if (ang > 180) ang -= 360;
      if (!SEAL.freeRotate) {
        for (const snap of [0, 90, 180, -90, -180]) { if (Math.abs(ang - snap) < 3) { ang = snap; break; } }
      }
      s.rotation = ang;
      showHud('ANGLE', ang.toFixed(0), '°');
    }
    requestSealRender();
  }
  function pinchMove() {
    const pts = Array.from(pointers.values());
    if (pts.length < 2 || !gesture) return;
    const r = canvasRect();
    const a = pts[0], b = pts[1];
    const dist = Math.max(4, Math.hypot(b.x - a.x, b.y - a.y));
    const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const midNorm = { x: ((a.x + b.x) / 2 - r.left) / r.width, y: ((a.y + b.y) / 2 - r.top) / r.height };
    if (!gesture.pinch) {
      gesture.pinch = { startDist: dist, startAngle: angle, startScale: Number(SEAL.working.scale) || 0.1,
                        startRot: Number(SEAL.working.rotation) || 0,
                        offX: clamp(SEAL.working.cx, 0, 1) - midNorm.x, offY: clamp(SEAL.working.cy, 0, 1) - midNorm.y };
    }
    const g = gesture.pinch;
    const s = SEAL.working;
    s.scale = clamp(g.startScale * (dist / g.startDist), 0.02, 0.60);
    let rot = g.startRot + (angle - g.startAngle);
    rot = ((rot % 360) + 360) % 360; if (rot > 180) rot -= 360;
    s.rotation = rot;
    s.cx = clamp(midNorm.x + g.offX, 0, 1);
    s.cy = clamp(midNorm.y + g.offY, 0, 1);
    requestSealRender();
  }

  el.stageInner.addEventListener('pointerdown', (e) => {
    if (!SEAL.open || !SEAL.working) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { el.stageInner.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
    if (pointers.size === 1) gestureStart(e);
    else if (pointers.size === 2 && gesture) gesture.pinch = null;   // (re)seed pinch on next move
    e.preventDefault();
  });
  el.stageInner.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gestureMove(e);
  });
  function pointerEnd(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { el.stageInner.releasePointerCapture(e.pointerId); } catch (_) {}
    if (pointers.size < 2 && gesture) gesture.pinch = null;
    if (pointers.size === 0) { gesture = null; endDrag(); }
  }
  el.stageInner.addEventListener('pointerup', pointerEnd);
  el.stageInner.addEventListener('pointercancel', pointerEnd);

  // ── rotation bar ──
  el.rotSlider.addEventListener('input', () => {
    if (!SEAL.working) return;
    beginDrag();
    SEAL.working.rotation = Number(el.rotSlider.value) || 0;
    el.rotBarVal.textContent = (Number(el.rotSlider.value) || 0).toFixed(1) + '°';
    requestSealRender();
    endDrag();
  });
  const bumpRot = (d) => { if (!SEAL.working) return; let r = (Number(SEAL.working.rotation) || 0) + d; r = ((r % 360) + 360) % 360; if (r > 180) r -= 360; SEAL.working.rotation = r; requestSealRender(); };
  el.rotCcw.addEventListener('click', () => bumpRot(-90));
  el.rotCw.addEventListener('click', () => bumpRot(90));
  el.rotZero.addEventListener('click', () => { if (SEAL.working) { SEAL.working.rotation = 0; requestSealRender(); } });
  el.resetPlace.addEventListener('click', () => {
    if (!SEAL.working) return;
    SEAL.working.cx = 0.85; SEAL.working.cy = 0.88; SEAL.working.scale = 0.10; SEAL.working.rotation = 0;
    requestSealRender();
  });

  // ── keyboard (desktop) ──
  dlg.addEventListener('keydown', (e) => {
    if (!SEAL.open || !SEAL.working) return;
    if (e.key === 'Shift') { SEAL.freeRotate = true; return; }
    const step = e.shiftKey ? 0.02 : 0.005;
    if (e.key === 'ArrowLeft')  { SEAL.working.cx = clamp(SEAL.working.cx - step, 0, 1); requestSealRender(); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { SEAL.working.cx = clamp(SEAL.working.cx + step, 0, 1); requestSealRender(); e.preventDefault(); }
    else if (e.key === 'ArrowUp')    { SEAL.working.cy = clamp(SEAL.working.cy - step, 0, 1); requestSealRender(); e.preventDefault(); }
    else if (e.key === 'ArrowDown')  { SEAL.working.cy = clamp(SEAL.working.cy + step, 0, 1); requestSealRender(); e.preventDefault(); }
  });
  dlg.addEventListener('keyup', (e) => { if (e.key === 'Shift') SEAL.freeRotate = false; });

  // ── open / close / commit ──
  function open() {
    const active = state.files[state.activeIdx];
    const cur = activeCfg().customLogo;
    if (!cur || !cur.data) return;
    if (!active) { setStatus('sealPlace.requirePhoto', 'err'); return; }
    SEAL.working = migrateCustomLogo({ ...cur });
    // decode aspect for the selection box
    SEAL.imgAspect = 1;
    const probe = new Image();
    probe.onload = () => { if (probe.naturalWidth && probe.naturalHeight) { SEAL.imgAspect = probe.naturalWidth / probe.naturalHeight; updateBox(); } };
    probe.src = SEAL.working.data;
    SEAL.open = true; SEAL.dragging = false;
    el.mobileActions.hidden = !isMobile();
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    requestSealRender();
  }
  function close() { SEAL.open = false; SEAL.working = null; pointers.clear(); gesture = null; if (dlg.open) dlg.close(); }
  function commit() {
    if (SEAL.working) {
      applyCustomLogoEverywhere(SEAL.working);
      syncSignatureFromCfg(activeCfg());
      requestRender();
    }
    close();
  }
  el.close.addEventListener('click', close);
  el.cancel.addEventListener('click', close);
  el.mobileCancel.addEventListener('click', close);
  el.apply.addEventListener('click', commit);
  el.mobileApply.addEventListener('click', commit);
  // Esc → cancel (native dialog 'cancel'); backdrop tap → cancel.
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  window.addEventListener('resize', () => { if (SEAL.open) requestSealRender(); });
  if (typeof ResizeObserver !== 'undefined' && el.stage) {
    new ResizeObserver(() => { if (SEAL.open) requestSealRender(); }).observe(el.stage);
  }

  window.SealPlace = { open: open };
})();

// i18n.js fills in the static texts at this point, over the values shown for a
// look that came with the link.
document.addEventListener('DOMContentLoaded', refreshLocaleSensitive);
HISTORY.clear();   // what boot restored is the starting point
