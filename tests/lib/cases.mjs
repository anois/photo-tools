// The render matrix, as plain data. `cfg` is laid over BASE; a case never uses
// the app's own defaults, so changing those does not change what is tested.
export const FRAMES = ['frosted-noir', 'gallery-white', 'instax', 'torn', 'film-35', 'film-mf', 'slide-mount', 'halftone'];
export const TEMPLATES = ['minimal-text', 'tech-stack', 'spec-grid', 'spec-rail', 'brand-logo', 'brand-right',
  'wordmark', 'headline', 'date-lens', 'slate', 'passport'];

const FIELDS = { brand: true, model: true, focal: true, aperture: true, shutter: true, iso: true,
  lens: false, date: false, author: true, flash: false, gps: false };
export const ALL_FIELDS = Object.fromEntries(Object.keys(FIELDS).map((k) => [k, true]));
const NO_FIELDS = Object.fromEntries(Object.keys(FIELDS).map((k) => [k, false]));   // {} means all

export const BASE = {
  aspect: '3:4', frame: 'frosted-noir', template: 'minimal-text', padding: 70, captionHeight: null,
  paddingTop: null, paddingRight: null, paddingBottom: null, paddingLeft: null,
  shadowBlur: null, shadowOffsetY: null, shadowOpacity: null, radiusOverride: null,
  captionForceOverlay: false, captionOverlayTextLift: 0, topTemplate: 'none', frameless: false,
  showFields: FIELDS, rotation: 0, crop: null, collage: null, customLogo: null, customBg: null
};

export const EXIF = {
  Make: 'FUJIFILM', Model: 'X-T5', LensMake: 'FUJIFILM', LensModel: 'XF23mmF1.4 R LM WR', FocalLength: 23,
  FNumber: 1.4, ExposureTime: 1 / 250, ISO: 400, DateTimeOriginal: '2024:05:17 08:09:10', Artist: 'Zoë Müller',
  latitude: 39.9042, longitude: 116.4074, Flash: 'Flash fired'
};

const svg = (attrs) => 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>` +
  '<rect x="4" y="4" width="112" height="72" rx="14" fill="#c0392b"/><circle cx="38" cy="40" r="20" fill="#fdf6e3"/><path d="M66 58L88 20l20 38z" fill="#2c3e50"/></svg>');
export const SEAL = { data: svg('width="120" height="80" viewBox="0 0 120 80"'), type: 'svg',
  cx: 0.72, cy: 0.62, scale: 0.24, rotation: 0, flipH: false, blend: 'normal', opacity: 1 };

// 'png:seal' and 'png:bg' are replaced by generated images (see page.mjs).
const PNG_SEAL = { ...SEAL, data: 'png:seal', type: 'png' };

const list = [];
const add = (id, cfg, opts = {}) => list.push({ id, cfg, scale: 0.3, ...opts });
// Every case below runs on each of `frames`.
const on = (frames, id, cfg, opts) => frames.forEach((frame) => add(`${id}/${frame}`, { frame, ...cfg }, opts));

for (const frame of FRAMES) for (const template of TEMPLATES) {
  add(`matrix/${frame}/${template}`, { frame, template, showFields: ALL_FIELDS });
}
// No room below the photo: the caption goes to the right side, turned.
const TIGHT = { frame: 'gallery-white', showFields: ALL_FIELDS, paddingTop: 20, paddingBottom: 20 };
for (const template of TEMPLATES) add(`side-caption/${template}`, { ...TIGHT, template, aspect: '1:1' }, { photo: 'tall' });
add('side-caption-left', { ...TIGHT, template: 'spec-rail', paddingLeft: 180, paddingRight: 10 }, { photo: 'tall' });
add('no-room-for-caption', { ...TIGHT, aspect: '2:3', paddingLeft: 10, paddingRight: 10 }, { photo: 'tall' });

for (const aspect of ['9:16', '3:4', '1:1', '4:3', '16:9', '4:5', '2.35:1']) {
  for (const photo of ['wide', 'tall']) on(['frosted-noir', 'film-35'], `aspect-${aspect}-${photo}`, { aspect }, { photo });
}
for (const rotation of [90, 7.5, 270]) on(['frosted-noir', 'torn'], `rotation-${rotation}`, { rotation });

add('orientation-tag', {}, { photo: 'turned' });

const crop = { x: 0.1, y: 0.22, w: 0.55, h: 0.6 };
on(['frosted-noir', 'halftone'], 'crop', { crop });
for (const rotation of [90, 7.5]) add(`crop-rotation-${rotation}`, { crop, rotation });

on(['frosted-noir', 'film-35', 'slide-mount'], 'edges-all', { paddingTop: 20, paddingRight: 160, paddingBottom: 260, paddingLeft: 40 });
on(['film-35', 'instax'], 'edge-top-0', { paddingTop: 0 });
add('padding-200', { padding: 200 });
add('caption-height-300', { captionHeight: 300, template: 'tech-stack' });
for (const radiusOverride of [0, 72]) on(['frosted-noir', 'gallery-white'], `radius-${radiusOverride}`, { radiusOverride });
add('shadow-heavy', { frame: 'gallery-white', shadowBlur: 140, shadowOffsetY: 60, shadowOpacity: 0.7 });
add('shadow-none', { shadowOpacity: 0 });

for (const captionOverlayTextLift of [0, 32, 120]) {
  on(['frosted-noir', 'film-35'], `overlay-lift-${captionOverlayTextLift}`, { captionForceOverlay: true, captionOverlayTextLift, template: 'tech-stack' });
}
for (const topTemplate of ['brand-model', 'brand-only', 'wordmark']) {
  // At the size of the picture on the screen: smaller, `main` draws a badge too large.
  on(['frosted-noir', 'torn', 'slide-mount'], `badge-${topTemplate}`, { topTemplate, paddingTop: 180 }, { scale: 0.5 });
}
// The side the caption was told to be on. `main` does not know the key.
const chosen = (id, frame, captionSide, cfg) => add(`caption-side-${id}/${frame}`, { frame, captionSide, ...cfg }, { parityOnly: true });
for (const frame of ['gallery-white', 'slide-mount']) chosen('top', frame, 'top', { paddingTop: 180 });
for (const frame of ['frosted-noir', 'film-mf']) {
  chosen('left', frame, 'left', { paddingLeft: 200, template: 'spec-rail' });
  chosen('right', frame, 'right', { paddingRight: 200, template: 'tech-stack' });
}
chosen('no-room', 'gallery-white', 'left', { paddingLeft: 10 });
on(['frosted-noir', 'film-35', 'halftone'], 'frameless', { frameless: true });
add('frameless-all', { frame: 'halftone', frameless: true, crop, rotation: 7.5, customLogo: SEAL });

for (const layout of ['h2', 'v2', 'h3', 'v3', '2x2']) on(['frosted-noir', 'torn'], `collage-${layout}`, { collage: { layout } });
add('collage-empty', { collage: { layout: 'h3' } }, { emptyCells: true });
add('collage-crop-rotation', { collage: { layout: 'h2' }, crop, rotation: 7.5 });

for (const blend of ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten']) {
  add(`seal-${blend}`, { frame: 'gallery-white', customLogo: { ...PNG_SEAL, blend, opacity: 0.8 } });
}
add('seal-svg-turned', { customLogo: { ...SEAL, rotation: 30, flipH: true } });
add('seal-svg-in-margin', { frame: 'slide-mount', customLogo: { ...SEAL, cx: 0.5, cy: 0.95, scale: 0.12 } });
add('seal-legacy', { customLogo: { data: SEAL.data, type: 'svg', position: { anchor: 'tl', dx: 0, dy: 0 }, scale: 0.2, opacity: 1 } });

add('custom-bg', { customBg: { data: 'png:bg', type: 'png' } });
add('custom-bg-crop-rotation', { customBg: { data: 'png:bg', type: 'png' }, crop, rotation: 7.5 });
add('bg-sharp', { bgBlur: 0 }, { scale: 1 });
add('bg-narrow', { bgBlur: 3 }, { scale: 1 });
add('bg-knobs', { bgBlur: 20, bgBrightness: 1.1, bgSaturation: 1.5, bgDarken: 0, bgGrain: 0.5 });

const knobs = {
  'gallery-white': [{ galMatWidth: 56, galLineSpacing: 6, galLineWeight: 2.4, galLineColor: 'warm' }],
  instax: [{ instaxSlab: 120, instaxTint: 'cream', instaxStamp: true, instaxRainbow: true }, { instaxTint: 'aged', instaxSlab: 340 }],
  torn: [{ tornJitter: 14, tornStep: 3, tornEdgeOpacity: 0.5 }, { tornJitter: 0 }],
  'film-35': [{ f35Sprocket: 2, f35Grain: 1, f35EdgePrint: false, f35FrameNo: 'a-z' }, { f35Sprocket: 0.5, f35FrameNo: 'xx' }],
  'film-mf': [{ filmMfAge: 0 }, { filmMfAge: 0.5 }],
  'slide-mount': [{ slideMountColor: 'leather', slideOuterRing: 'brass', slidePebble: 1.5, slideBevel: 20 }, { slideMountColor: 'black', slideOuterRing: 'charcoal', slidePebble: 0.5, slideBevel: 4 }],
  halftone: ['cross', 'round', 'line', 'diamond'].map((htShape, i) => ({ htShape, htInk: '#dd4a33', htPaper: '#ffffff', htCell: 6 + 6 * i, htPx: 1 + i, htAngle: 15 * i, htTone: 0.5 - 0.4 * i }))
};
for (const [frame, sets] of Object.entries(knobs)) sets.forEach((k, i) => add(`knobs-${i + 1}/${frame}`, { frame, ...k }));

add('exif-empty', { template: 'tech-stack', topTemplate: 'brand-model' }, { exif: {} });
add('exif-unknown-brand', { template: 'brand-logo' }, { exif: { Make: 'Acme <&> "Optics"', Model: '一号机' } });

for (const scale of [0.2, 0.5, 1]) on(FRAMES, `scale-${scale}`, {}, { scale });

// Paper that follows the photo. `main` does not know the ratio.
const fit = (id, cfg, opts) => add(`fit-${id}`, { aspect: 'fit', ...cfg }, { parityOnly: true, ...opts });
for (const photo of ['wide', 'tall']) for (const frame of FRAMES) fit(`${photo}/${frame}`, { frame, showFields: ALL_FIELDS }, { photo });
for (const frame of ['frosted-noir', 'slide-mount', 'film-mf']) fit(`margins/${frame}`, { frame, paddingLeft: 200, paddingTop: 10, paddingBottom: 180 });
for (const captionSide of ['top', 'left', 'right']) fit(`side-${captionSide}/film-35`, { frame: 'film-35', captionSide });
fit('on-photo', { captionForceOverlay: true, captionOverlayTextLift: 32 }, { photo: 'tall' });
fit('no-caption/film-35', { frame: 'film-35', showFields: NO_FIELDS });
fit('badge/slide-mount', { frame: 'slide-mount', topTemplate: 'brand-model' });
fit('collage/torn', { frame: 'torn', collage: { layout: 'h3' } });
fit('crop-rotation/gallery-white', { frame: 'gallery-white', crop, rotation: 7.5, customLogo: SEAL });
fit('custom-bg', { customBg: { data: 'png:bg', type: 'png' } });
fit('orientation-tag', {}, { photo: 'turned' });

export const CASES = list;

// What the app draws in another way where ctx.filter is missing: the blurred
// background, and the caption pressed into the slide mount.
export const FILTER_CASES = list.map((c) => c.id).filter((id) => /^(bg-|custom-bg|(scale-|aspect-|rotation-|crop\/).*frosted|(scale-|badge-|knobs-).*slide)/.test(id));
// Enough to see that Safari draws like Chrome.
export const WEBKIT_CASES = [...new Set([...FILTER_CASES.filter((id) => !/^(aspect|badge)/.test(id)), ...FRAMES.map((f) => `scale-0.5/${f}`), ...FRAMES.map((f, i) => `matrix/${f}/${TEMPLATES[i]}`),
  ...TEMPLATES.slice(FRAMES.length).map((t) => `matrix/gallery-white/${t}`), 'side-caption/spec-rail', 'orientation-tag', 'collage-2x2/torn', 'seal-svg-turned', 'seal-multiply', 'badge-wordmark/slide-mount', 'frameless/film-35',
  'fit-wide/slide-mount', 'fit-tall/torn', 'fit-on-photo'])];

// Full-size exports are slow, so parity takes each frame and each template
// twice instead of all 88 pairs. Render scale does not apply to exports.
export const EXPORT_CASES = list.filter((c) => {
  const [group, frame, template] = c.id.split('/');
  if (group.startsWith('scale-')) return false;
  if (group !== 'matrix') return true;
  return (TEMPLATES.indexOf(template) - FRAMES.indexOf(frame) + 11) % 11 % 4 === 0;
});
