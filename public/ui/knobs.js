/* photo-tools — the generated controls of the panel.
 *
 * A knob is one cfg key with a control and a value label. Each frame declares
 * its own in `cfg` (public/frames/*.js); the ones every frame shares are below.
 * Rows are built from these declarations, so a new knob needs no markup.
 *
 *   kind         slider | toggle | swatches | stepper | color
 *   min max step of a slider; `options` of swatches and steppers; `swatches` of a color
 *   main         a frame's knob that is always in view, the others are under "More"
 *   frameDefault what the control shows while cfg holds null ("follow the
 *                frame"): a value, or a function of frame and cfg
 *   format       how a slider's number reads, a key of FORMATS
 *   label        i18n key, default 'frame.<key>'
 *   optionLabel  i18n prefix of the option names, default 'frame.<key>Opt.'
 *   optionColors { option: color } of swatches
 *   emptyText    value label for null, default 'frame.defaultReadout'
 *   id           element id, default the key in kebab-case
 *   shown        function of cfg: false hides the row
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const T = (key) => window.I18N.t(key);

  const FORMATS = {
    px0: (v) => Math.round(v) + 'px',
    px1: (v) => v.toFixed(1) + 'px',
    fixed2: (v) => v.toFixed(2),
    signed2: (v) => (v > 0 ? '+' : '') + v.toFixed(2),
    times0: (v) => Math.round(v) + '×',
    times2: (v) => v.toFixed(2) + '×',
    deg0: (v) => Math.round(v) + '°',
    pct0: (v) => Math.round(v * 100) + '%'
  };

  const EDGES = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
  // `extra`: what the frame and the ratio add to the margin on this side.
  const edge = (extra = () => 0) => ({
    kind: 'slider', min: 0, max: 300, step: 1, format: 'px0',
    frameDefault: (frame, cfg) => cfg.padding + extra(frame.layout, cfg)
  });
  const SHARED_KNOBS = {
    padding:                { kind: 'slider', min: 0, max: 200, step: 2, format: 'px0' },
    paddingTop:             edge((layout) => layout.topPaddingBoost || 0),
    paddingRight:           edge(),
    paddingBottom:          edge((layout, cfg) => R.resolveAspectPreset(cfg.aspect).bottomPaddingBias + (layout.bottomPaddingBoost || 0)),
    paddingLeft:            edge(),
    radiusOverride:         { kind: 'slider', min: 0, max: 72, step: 1, format: 'px0', id: 'radius', label: 'frame.radius',
                              frameDefault: (frame) => frame.layout.radiusOverride ?? 36 },
    shadowBlur:             { kind: 'slider', min: 0, max: 160, step: 2, format: 'px0',
                              frameDefault: (frame) => frame.shadowDefault.blur },
    shadowOffsetY:          { kind: 'slider', min: 0, max: 80, step: 1, format: 'px0', id: 'shadow-offset', label: 'frame.shadowOffset',
                              frameDefault: (frame) => frame.shadowDefault.offsetY },
    shadowOpacity:          { kind: 'slider', min: 0, max: 0.8, step: 0.02, format: 'fixed2',
                              frameDefault: (frame) => frame.shadowDefault.opacity },
    captionHeight:          { kind: 'slider', min: 60, max: 360, step: 4, format: 'px0', id: 'caption-h', label: 'frame.captionH', emptyText: 'frame.captionAuto',
                              frameDefault: (frame, cfg) => R.resolveAspectPreset(cfg.aspect).bottomCaptionH + (frame.layout.extraBottom || 0) },
    // Only does something while the caption sits on the photo.
    captionOverlayTextLift: { kind: 'slider', min: 0, max: 120, step: 2, format: 'px0', id: 'caption-overlay-lift', label: 'frame.captionOverlayLift',
                              frameDefault: 0, shown: (cfg) => !!cfg.captionForceOverlay }
  };
  // Go into the element with this data-knobs, around what it already holds.
  const SHARED_GROUPS = {
    geometry: { title: 'workshop.caliper.frameGeom', main: ['padding', 'radiusOverride'], more: EDGES, moreLabel: 'frame.eachSide' },
    shadow:   { title: 'workshop.instrument.lighting', main: ['shadowBlur', 'shadowOffsetY', 'shadowOpacity'] },
    caption:  { title: 'workshop.notebook.captionStripZone', main: ['captionHeight', 'captionOverlayTextLift'] }
  };

  function el(tag, attrs, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...children);
    return e;
  }
  const option = (value, attrs) => el('button', { type: 'button', role: 'radio', 'data-val': value, ...attrs });

  // { row, control, readout, picker }. The class names knob-label and knob-value
  // and the "-val" id are also what the drag readout (benchLive in app.js) reads.
  function buildKnob(key, spec) {
    const id = spec.id || key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
    const name = { id, 'aria-labelledby': id + '-label' };
    let control, picker = null;
    if (spec.kind === 'slider') {
      control = el('input', { ...name, type: 'range', min: spec.min, max: spec.max, step: spec.step });
    } else if (spec.kind === 'toggle') {
      control = el('button', { ...name, type: 'button', role: 'switch', class: 'knob-switch' });
    } else if (spec.kind === 'stepper') {
      control = el('div', { ...name, role: 'radiogroup', class: 'seg' },
        ...spec.options.map((v) => option(v, { 'data-i18n': optionLabel(key, spec) + v })));
    } else if (spec.kind === 'swatches') {
      control = el('div', { ...name, role: 'radiogroup', class: 'knob-swatches' },
        ...spec.options.map((v) => option(v, { class: 'knob-swatch', style: '--c:' + spec.optionColors[v], 'data-i18n-aria-label': optionLabel(key, spec) + v })));
    } else {
      picker = el('input', { id: id + '-pick', type: 'color', 'data-i18n-title': 'frame.htCustomColor', 'data-i18n-aria-label': 'frame.htCustomColor' });
      control = el('div', { ...name, role: 'radiogroup', class: 'knob-swatches' },
        ...spec.swatches.map((v) => option(v, { class: 'knob-swatch', style: '--c:' + v, 'aria-label': v })),
        el('label', { class: 'knob-swatch knob-swatch--free' }, picker));
    }
    const readout = el('button', { type: 'button', id: id + '-val', class: 'knob-value', 'data-i18n-title': 'frame.resetDefault' });
    const row = el('div', { class: `knob knob--${spec.kind}`, 'data-key': key },
      el('span', { id: id + '-label', class: 'knob-label', 'data-i18n': spec.label || 'frame.' + key }), control, readout);
    return { ...spec, key, row, control, readout, picker };
  }
  const optionLabel = (key, spec) => spec.optionLabel || 'frame.' + key + 'Opt.';

  // Painting only reads cfg. A slider can't always stand on the stored value
  // (0.45 on a 0.02 grid), so its position must never be written back.
  function paintKnob(k, cfg) {
    const own = cfg[k.key];
    const rest = typeof k.frameDefault === 'function' ? k.frameDefault(R.FRAMES[cfg.frame], cfg) : k.frameDefault;
    const v = own ?? rest;
    if (k.shown) k.row.hidden = !k.shown(cfg);
    if (k.kind === 'slider') k.control.value = v;
    else if (k.kind === 'toggle') k.control.setAttribute('aria-checked', !!v);
    else {
      for (const b of k.control.querySelectorAll('[data-val]')) {
        b.classList.toggle('active', b.dataset.val === v);
        b.setAttribute('aria-checked', b.dataset.val === v);
      }
    }
    if (k.picker) {
      k.picker.value = /^#[0-9a-fA-F]{6}$/.test(v) ? v : rest;
      k.picker.parentElement.classList.toggle('active', !k.swatches.includes(v));
    }

    if (own == null) k.readout.textContent = T(k.emptyText || 'frame.defaultReadout');
    else if (k.kind === 'slider') k.readout.textContent = FORMATS[k.format](Number(own));
    else if (k.kind === 'toggle') k.readout.textContent = T(own ? 'frame.toggleOn' : 'frame.toggleOff');
    else if (k.kind === 'color') k.readout.textContent = own;
    else k.readout.textContent = T(optionLabel(k.key, k) + own);
  }

  // A finger that scrolls the panel often starts on a slider, and the browser
  // moves the slider at once. Nothing is written until the direction is known.
  // Mouse and pen are not affected.
  function guardSliders(panel, hold) {
    const undecided = new Map();   // slider → { id, x, y, start, last }
    const own = (e) => {
      const f = undecided.get(e.target);
      return f && f.id === e.pointerId ? f : null;
    };
    function accept(slider, f) {
      undecided.delete(slider);
      hold(slider);
      if (f.last === f.start) return;
      slider.value = f.last;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function reject(slider, f) {
      undecided.delete(slider);
      slider.value = f.start;
    }
    panel.addEventListener('pointerdown', (e) => {
      const s = e.target;
      if (e.pointerType !== 'touch' || s.type !== 'range' || undecided.has(s)) return;
      undecided.set(s, { id: e.pointerId, x: e.clientX, y: e.clientY, start: s.value, last: s.value });
    }, true);
    panel.addEventListener('input', (e) => {
      const f = undecided.get(e.target);
      if (!f) return;
      f.last = e.target.value;
      e.target.value = f.start;
      e.stopPropagation();
    }, true);
    panel.addEventListener('pointermove', (e) => {
      const f = own(e);
      if (!f) return;
      const dx = Math.abs(e.clientX - f.x);
      if (dx > 6 && dx > Math.abs(e.clientY - f.y)) accept(e.target, f);
    }, true);
    panel.addEventListener('pointerup', (e) => {
      const f = own(e);
      // Up and down without a pointercancel: there was nothing to scroll.
      if (f) (Math.abs(e.clientY - f.y) > 10 ? reject : accept)(e.target, f);
    }, true);
    panel.addEventListener('pointercancel', (e) => {
      const f = own(e);
      if (f) reject(e.target, f);
    }, true);
  }

  // activeCfg(): the cfg the controls edit
  // defaults(frameName): a cfg with every look field at that frame's default
  // paintOthers(cfg): paints the switches that have no row here
  // changed(): cfg was written
  // hold(slider): a finger has taken hold of a slider, see guardSliders
  function createKnobs({ activeCfg, defaults, paintOthers, changed, hold }) {
    const knobs = [];
    const cards = [];   // one per frame: { card, schema }

    // The one place where the panel writes look fields.
    function write(values) {
      const cfg = activeCfg();
      Object.assign(cfg, values);
      // The margin slider takes over from sides set one by one, otherwise it
      // would do nothing.
      if ('padding' in values) for (const k of EDGES) cfg[k] = null;
      paintKnobs(cfg);
      changed();
    }
    const setKnob = (key, value) => write({ [key]: value });
    function resetKnobs(keys) {
      const rest = defaults(activeCfg().frame);
      write(Object.fromEntries(keys.map((k) => [k, rest[k]])));
    }

    function paintKnobs(cfg) {
      const { cfg: schema } = R.FRAMES[cfg.frame];
      for (const c of cards) c.card.hidden = c.schema !== schema;
      for (const k of knobs) paintKnob(k, cfg);
      paintOthers(cfg);
    }

    function addKnob(key, spec) {
      const k = buildKnob(key, spec);
      const { kind, control, picker, readout } = k;
      if (kind === 'slider') control.addEventListener('input', () => setKnob(key, Number(control.value)));
      else if (kind === 'toggle') control.addEventListener('click', () => setKnob(key, control.getAttribute('aria-checked') !== 'true'));
      else control.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-val]');
        if (btn) setKnob(key, btn.dataset.val);
      });
      if (picker) picker.addEventListener('input', () => setKnob(key, picker.value));
      readout.addEventListener('click', () => resetKnobs([key]));
      knobs.push(k);
      return k.row;
    }
    function fillGroup(host, schema, { title, main, more = [], moreLabel = 'frame.more' }) {
      const reset = el('button', { type: 'button', class: 'knob-reset', 'data-i18n': 'frame.resetDefault' });
      reset.addEventListener('click', () => resetKnobs([...main, ...more]));
      const rows = (keys) => keys.map((key) => addKnob(key, schema[key]));
      host.prepend(el('div', { class: 'knob-head' }, el('span', { class: 'knob-title', 'data-i18n': title }), reset));
      host.append(...rows(main));
      if (more.length) host.append(el('details', { class: 'knob-more' }, el('summary', { 'data-i18n': moreLabel }), ...rows(more)));
      return host;
    }

    for (const [name, group] of Object.entries(SHARED_GROUPS)) fillGroup(document.querySelector(`[data-knobs="${name}"]`), SHARED_KNOBS, group);
    for (const [name, { cfg: schema }] of Object.entries(R.FRAMES)) {
      if (!schema || cards.some((c) => c.schema === schema)) continue;   // some are registered under an old name too
      const keys = Object.keys(schema);
      const card = fillGroup(el('section', { class: 'knob-card', 'data-frame': name }), schema, {
        title: 'frame.styles.' + name, main: keys.filter((k) => schema[k].main), more: keys.filter((k) => !schema[k].main)
      });
      cards.push({ card, schema });
    }
    document.getElementById('frame-knobs').append(...cards.map((c) => c.card));
    guardSliders(document.getElementById('workshop'), hold);

    return { setKnob, paintKnobs };
  }

  window.createKnobs = createKnobs;
})();
