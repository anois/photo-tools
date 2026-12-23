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
 *   side         of a margin, in place of frameDefault: R.margins() works it out
 *   format       how a slider's number reads, a key of FORMATS
 *   label        i18n key, default 'frame.<key>'
 *   optionLabel  i18n prefix of the option names, default 'frame.<key>Opt.'
 *   optionColors { option: color } of swatches
 *   emptyText    value label for null (toggles and steppers have none), default 'frame.defaultReadout'
 *   id           element id, default the key in kebab-case
 *   flip         toggle that is on while cfg holds false
 *   shown        function of cfg: false hides the row
 *   reads        function of cfg: i18n key of a value label in place of the number, or null
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const T = (key, vars) => window.I18N.t(key, vars);
  const coarse = matchMedia('(pointer: coarse)');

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
  const MARGIN_END = 300;   // of the sliders, more where a margin is wider by itself
  const setByHand = (cfg) => EDGES.filter((k) => cfg[k] != null);
  const edge = (side) => ({ kind: 'slider', min: 0, max: MARGIN_END, step: 1, format: 'px0', side });
  const SHARED_KNOBS = {
    // Only in the cards of frames that change the photo itself (`fx`): those
    // make a picture of their own without the paper around it.
    frameless:              { kind: 'toggle', id: 'paper-margin', label: 'frame.paperMargin', flip: true },
    padding:                { kind: 'slider', min: 0, max: 200, step: 2, format: 'px0',
                              reads: (cfg) => setByHand(cfg).length ? 'frame.marginMixed' : null },
    paddingTop:             edge('top'),
    paddingRight:           edge('right'),
    paddingBottom:          edge('bottom'),
    paddingLeft:            edge('left'),
    radiusOverride:         { kind: 'slider', min: 0, max: 72, step: 1, format: 'px0', id: 'radius', label: 'frame.radius',
                              frameDefault: (frame) => frame.layout.radiusOverride ?? 36 },
    shadowBlur:             { kind: 'slider', min: 0, max: 160, step: 2, format: 'px0',
                              frameDefault: (frame) => frame.shadowDefault.blur },
    shadowOffsetY:          { kind: 'slider', min: 0, max: 80, step: 1, format: 'px0', id: 'shadow-offset', label: 'frame.shadowOffset',
                              frameDefault: (frame) => frame.shadowDefault.offsetY },
    shadowOpacity:          { kind: 'slider', min: 0, max: 0.8, step: 0.02, format: 'fixed2',
                              frameDefault: (frame) => frame.shadowDefault.opacity },
    captionHeight:          { kind: 'slider', min: 60, max: 360, step: 4, format: 'px0', id: 'caption-h', label: 'frame.captionH', emptyText: 'frame.captionAuto',
                              frameDefault: (frame, cfg) => R.resolveAspectPreset(cfg.aspect).bottomCaptionH + (frame.layout.extraBottom || 0),
                              // Makes room above or below the photo, not on it or beside it.
                              // Where the paper follows the photo, that margin is the room.
                              shown: (cfg) => cfg.aspect !== 'fit' && !cfg.captionForceOverlay && (!cfg.captionSide || cfg.captionSide === 'top') },
    // Only does something while the caption sits on the photo.
    captionOverlayTextLift: { kind: 'slider', min: 0, max: 120, step: 2, format: 'px0', id: 'caption-overlay-lift', label: 'frame.captionOverlayLift',
                              frameDefault: 0, shown: (cfg) => !!cfg.captionForceOverlay }
  };
  const NO_EDGES = Object.fromEntries(EDGES.map((k) => [k, null]));
  // What the margins would be with no side set by hand.
  const autoMargins = (cfg, info) => R.margins({ ...cfg, ...NO_EDGES }, info);

  // The sides on which the frame's pattern has too little room: [key, needed].
  // A frame may ask for more than it gives itself, that is no reason to warn.
  function tightSides(cfg, defaults, info) {
    const { minPadding = {} } = R.FRAMES[cfg.frame];
    const now = R.margins(cfg, info), own = R.margins({ ...defaults(cfg.frame), aspect: cfg.aspect }, info);
    return EDGES
      .map((key) => [key, SHARED_KNOBS[key].side])
      .map(([key, side]) => [key, Math.min(minPadding[side] || 0, own[side]), now[side]])
      .filter(([, needed, has]) => has < needed);
  }

  // Go into the element with this data-knobs, around what it already holds.
  const SHARED_GROUPS = {
    margins:  { title: 'frame.margins', main: ['padding'], more: EDGES, moreLabel: 'frame.eachSide' },
    corners:  { main: ['radiusOverride'] },
    shadow:   { title: 'frame.shadow', main: ['shadowBlur', 'shadowOffsetY', 'shadowOpacity'] },
    // `also`: controls that are in the markup, but belong to the group's reset.
    caption:  { title: 'caption.position', main: ['captionHeight', 'captionOverlayTextLift'], also: ['captionSide', 'captionForceOverlay'] }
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
    const row = el('div', { class: `knob knob--${spec.kind}`, 'data-key': key },
      el('span', { id: id + '-label', class: 'knob-label', 'data-i18n': spec.label || 'frame.' + key }), control);
    // A switch and written options say their value themselves.
    const readout = spec.kind === 'toggle' || spec.kind === 'stepper' ? null
      : el('button', { type: 'button', id: id + '-val', class: 'knob-value', 'data-i18n-title': 'frame.resetDefault' });
    if (readout) row.append(readout);
    return { ...spec, key, row, control, readout, picker };
  }
  const optionLabel = (key, spec) => spec.optionLabel || 'frame.' + key + 'Opt.';

  // Is there more room beside the photo than was asked for, because the caption
  // stands there?
  function captionNeedsMore(cfg, info) {
    const side = cfg.padding < 70 && R.captionSide(cfg, info);
    if (!side || cfg[EDGES.find((k) => SHARED_KNOBS[k].side === side)] != null) return false;
    return autoMargins(cfg, info)[side] > cfg.padding + (R.FRAMES[cfg.frame].fit?.add?.[side] || 0);
  }

  // Painting only reads cfg. A slider can't always stand on the stored value
  // (0.45 on a 0.02 grid), so its position must never be written back.
  function paintKnob(k, cfg, info) {
    if (k.shown) {
      k.row.hidden = !k.shown(cfg);
      if (k.row.hidden) return;   // it may have no value there
    }
    const margin = k.side && R.margins(cfg, info)[k.side];
    const own = k.flip ? !cfg[k.key] : k.side && cfg[k.key] != null ? margin : cfg[k.key];
    const rest = typeof k.frameDefault === 'function' ? k.frameDefault(R.FRAMES[cfg.frame], cfg) : k.frameDefault;
    const v = own ?? (k.side ? margin : rest);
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

    if (!k.readout) return;
    const words = k.reads?.(cfg);
    if (words) k.readout.textContent = T(words);
    else if (own == null) k.readout.textContent = T(k.emptyText || 'frame.defaultReadout');
    else if (k.kind === 'slider') k.readout.textContent = FORMATS[k.format](Number(own));
    else if (k.kind === 'color') k.readout.textContent = own;
    else k.readout.textContent = T(optionLabel(k.key, k) + own);
  }

  const SLOP_PX = 8, TAP_MS = 300, SCROLL_REST_MS = 150;
  const THUMB_PX = 22;   // of the sliders on touch screens, see styles.css

  // A finger that scrolls the panel often starts on a slider, and the browser
  // would move the slider at once. So for fingers the sliders are moved here:
  // the first SLOP_PX decide between setting and scrolling, for as long as the
  // finger is down, and nothing is written before. A drag moves the value along
  // from where it is, a tap sets it to the place of the finger. Mouse, pen and
  // keys are left to the browser.
  function guardSliders(panel, hold, release) {
    let touch = null;              // { id, slider, x, y, at, value, way }
    const ours = new Map();        // slider under a finger → the value it has to have
    let scrolledAt = -Infinity;
    panel.addEventListener('scroll', () => { scrolledAt = performance.now(); }, { capture: true, passive: true });

    // What the browser makes of the same finger.
    for (const type of ['input', 'change']) panel.addEventListener(type, (e) => {
      if (!e.isTrusted || !ours.has(e.target)) return;
      e.target.value = ours.get(e.target);
      e.stopPropagation();
    }, true);

    function set(slider, value) {
      const before = slider.value;
      slider.value = value;   // the browser keeps it to the steps and the ends
      ours.set(slider, slider.value);
      if (slider.value !== before) slider.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const find = (e) => touch && [...e.changedTouches].find((t) => t.identifier === touch.id);

    function begin(e) {
      const slider = e.currentTarget, t = e.changedTouches[0];
      ours.set(slider, slider.value);
      if (e.touches.length > 1) return;
      touch = { id: t.identifier, slider, x: t.clientX, y: t.clientY, at: performance.now(), value: Number(slider.value), way: null };
    }
    function move(e) {
      const t = find(e);
      if (!t) return;
      const { slider } = touch;
      if (!touch.way) {
        const dx = Math.abs(t.clientX - touch.x), dy = Math.abs(t.clientY - touch.y);
        if (Math.hypot(dx, dy) < SLOP_PX) return;
        touch.way = dx > dy && e.cancelable ? 'set' : 'scroll';   // not cancelable: it scrolls already
        touch.x = t.clientX;   // the value starts to move here, without a jump
        if (touch.way === 'set') hold(slider);
      }
      if (touch.way === 'scroll') return;
      e.preventDefault();      // the browser must not scroll any more
      const min = Number(slider.min), max = Number(slider.max);
      const value = touch.value + (t.clientX - touch.x) / (slider.clientWidth - THUMB_PX) * (max - min);
      const kept = Math.min(max, Math.max(min, value));
      // Past an end: the way back starts at that end.
      if (kept !== value) Object.assign(touch, { value: kept, x: t.clientX });
      set(slider, kept);
    }
    function end(e) {
      const slider = e.currentTarget, t = find(e);
      if (e.cancelable) e.preventDefault();   // or a click follows, which sets the slider again
      if (t) {
        const { way, at } = touch;
        touch = null;
        // While the panel still scrolls a tap is meant to stop it.
        if (e.type === 'touchend' && !way && performance.now() - at < TAP_MS && at - scrolledAt > SCROLL_REST_MS) {
          const { left, width } = slider.getBoundingClientRect();
          const part = (t.clientX - left - THUMB_PX / 2) / (width - THUMB_PX);
          hold(slider);
          set(slider, Number(slider.min) + part * (slider.max - slider.min));
          release(slider);
        } else if (way === 'set') release(slider);
      }
      if (!e.targetTouches.length) setTimeout(() => ours.delete(slider));   // the browser may report once more
    }
    // On each slider and not on the panel: scrolling waits for a listener that
    // can stop it.
    for (const slider of panel.querySelectorAll('input[type="range"]')) {
      slider.addEventListener('touchstart', begin, { passive: true });
      slider.addEventListener('touchmove', move, { passive: false });
      slider.addEventListener('touchend', end);
      slider.addEventListener('touchcancel', end);
    }
  }

  // activeCfg(): the cfg the controls edit
  // info(): the photo info its caption is made of, null while it is not known
  // defaults(frameName): a cfg with every look field at that frame's default
  // paintOthers(cfg): paints the switches that have no row here
  // changed(): cfg was written
  // hold(slider), release(slider): a finger sets a slider, see guardSliders
  function createKnobs({ activeCfg, info, defaults, paintOthers, changed, hold, release }) {
    const knobs = [];
    const cards = [];   // one per frame: { card, schema }

    // Moving the left or the right side moves the other. On for a photo whose
    // two sides are equal, unless they were taken apart by hand.
    let apart = false;
    const sidesTogether = () => {
      const { left, right } = R.margins(activeCfg(), info());
      return !apart && left === right;
    };

    // The one place where the panel writes look fields.
    function write(values) {
      const cfg = activeCfg();
      const sides = ['paddingLeft', 'paddingRight'].filter((k) => k in values);
      if (sides.length === 1) {
        if (sidesTogether()) values = { ...values, paddingLeft: values[sides[0]], paddingRight: values[sides[0]] };
        else apart = true;   // or this one would take the other along when it comes by its value
      }
      if ('padding' in values || sides.length === 2) apart = false;
      Object.assign(cfg, values);
      // The margin slider takes over from sides set one by one, otherwise it
      // would do nothing.
      if ('padding' in values) for (const k of EDGES) cfg[k] = null;
      paint(cfg);
      changed();
    }
    const setKnob = (key, value) => write({ [key]: value });
    function resetKnobs(keys) {
      const rest = defaults(activeCfg().frame);
      write(Object.fromEntries(keys.map((k) => [k, rest[k]])));
    }

    // For a cfg that was changed elsewhere, or of another photo.
    function paintKnobs(cfg) {
      apart = false;
      if (setByHand(cfg).length) eachSide.open = true;
      setEnds(cfg);
      paint(cfg);
    }
    // Where the sliders of the four sides end. Not from write(): it must not
    // move under the finger that holds one of them.
    let endsFor = '';   // the margins without those set by hand, at that time
    function setEnds(cfg) {
      endsFor = JSON.stringify(autoMargins(cfg, info()));
      for (const { key, side, control } of knobs) if (side) control.max = marginRange(key).end;
    }
    // rest: what a side has while it is not set by hand. end: the most it can
    // be set to, on the stage too.
    function marginRange(key) {
      const cfg = activeCfg(), { side } = SHARED_KNOBS[key], rest = autoMargins(cfg, info())[side];
      return { rest, end: cfg.aspect === 'fit' ? Math.max(MARGIN_END, rest, R.margins(cfg, info())[side]) : MARGIN_END };
    }
    // After anything that may have changed the margins without touching them:
    // the caption, its fields, the badge, the photo info, which comes late.
    function refreshKnobs() {
      const cfg = activeCfg();
      if (JSON.stringify(autoMargins(cfg, info())) === endsFor) return;
      setEnds(cfg);
      paintMargins(cfg);
    }
    function paintMargins(cfg) {
      for (const k of knobs) if (k.side) paintKnob(k, cfg, info());
      togetherSwitch.setAttribute('aria-checked', sidesTogether());
      const tight = tightSides(cfg, defaults, info());
      const text = tight.length ? T('frame.marginTight', { sides: tight.map(([key, needed]) => `${T('frame.' + key)} ${needed}px`).join(' · ') })
        : cfg.aspect !== 'fit' ? T('frame.marginAtLeast')
        : captionNeedsMore(cfg, info()) ? T('frame.marginCaption')
        : T(coarse.matches ? 'frame.marginPullTouch' : 'frame.marginPull');
      marginNote.classList.toggle('is-calm', !tight.length);   // says how it is, not that something is wrong
      if (marginNote.textContent !== text) marginNote.textContent = text;   // or it is read out again
    }
    function paint(cfg) {
      const { cfg: schema } = R.FRAMES[cfg.frame];
      for (const c of cards) c.card.hidden = c.schema !== schema;
      for (const k of knobs) if (!k.side) paintKnob(k, cfg);
      paintMargins(cfg);
      paintOthers(cfg);
    }

    // The slider of a side that was set on the stage. Another page stays open.
    function showSide(key) {
      eachSide.open = true;
      knobs.find((k) => k.key === key).row.scrollIntoView({ block: 'nearest' });
    }

    function addKnob(key, spec) {
      const k = buildKnob(key, spec);
      const { kind, control, picker, readout } = k;
      if (kind === 'slider') control.addEventListener('input', () => setKnob(key, Number(control.value)));
      else if (kind === 'toggle') control.addEventListener('click', () => setKnob(key, (control.getAttribute('aria-checked') === 'true') === !!spec.flip));
      else control.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-val]');
        if (btn) setKnob(key, btn.dataset.val);
      });
      if (picker) picker.addEventListener('input', () => setKnob(key, picker.value));
      readout?.addEventListener('click', () => resetKnobs([key]));
      knobs.push(k);
      return k.row;
    }
    function fillGroup(host, schema, { title, main, more = [], also = [], moreLabel = 'frame.more' }) {
      const rows = (keys) => keys.map((key) => addKnob(key, schema[key]));
      if (title) {
        const reset = el('button', { type: 'button', class: 'knob-reset', 'data-i18n': 'frame.resetDefault' });
        reset.addEventListener('click', () => resetKnobs([...main, ...more, ...also]));
        host.prepend(el('div', { class: 'knob-head' }, el('span', { class: 'knob-title', 'data-i18n': title }), reset));
      }
      host.append(...rows(main));
      if (more.length) host.append(el('details', { class: 'knob-more' }, el('summary', { 'data-i18n': moreLabel }), ...rows(more)));
      return host;
    }

    for (const [name, group] of Object.entries(SHARED_GROUPS)) fillGroup(document.querySelector(`[data-knobs="${name}"]`), SHARED_KNOBS, group);
    const marginCard = document.querySelector('[data-knobs="margins"]');
    const eachSide = marginCard.querySelector('.knob-more');
    const togetherSwitch = el('button', { type: 'button', role: 'switch', class: 'knob-switch', id: 'sides-together', 'aria-labelledby': 'sides-together-label' });
    togetherSwitch.addEventListener('click', () => {
      const cfg = activeCfg();
      apart = sidesTogether();
      if (apart || sidesTogether()) { paint(cfg); return; }
      const { left } = R.margins(cfg, info());
      write({ paddingLeft: left, paddingRight: left });
    });
    eachSide.firstChild.after(el('div', { class: 'knob knob--toggle' }, el('span', { class: 'knob-label', id: 'sides-together-label', 'data-i18n': 'frame.sidesTogether' }), togetherSwitch));
    const marginNote = el('p', { class: 'field-note', role: 'status' });
    marginCard.append(marginNote);

    for (const [name, { cfg: schema, fx }] of Object.entries(R.FRAMES)) {
      if (!schema || cards.some((c) => c.schema === schema)) continue;   // some are registered under an old name too
      const keys = Object.keys(schema);
      const card = fillGroup(el('section', { class: 'knob-card', 'data-frame': name }), { ...SHARED_KNOBS, ...schema }, {
        title: 'frame.styles.' + name, main: [...(fx ? ['frameless'] : []), ...keys.filter((k) => schema[k].main)], more: keys.filter((k) => !schema[k].main)
      });
      cards.push({ card, schema });
    }
    document.getElementById('frame-knobs').append(...cards.map((c) => c.card));
    guardSliders(document.getElementById('panel'), hold, release);

    return { writeKnobs: write, paintKnobs, refreshKnobs, sidesTogether, marginRange, showSide };
  }

  window.createKnobs = createKnobs;
})();
