/* photo-tools — the sticker, on the stage.
 *
 * While the Stickers tab is open the picture has a box around the sticker,
 * with handles for its size and angle. The handles never come closer to the
 * middle of the sticker than their own size, so that a tiny one can still be
 * taken; then only one size handle is left, on the side where there is room.
 *
 * Position and size are fractions of the whole picture, frame included, so the
 * picture's own box on the screen is all that has to be known here.
 *
 * A gesture tries its values out on the photo that is shown and hands them
 * over once, at its end: each is one step of undo.
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const T = (key, vars) => window.I18N.t(key, vars);

  const SIZE = { min: 0.02, max: 0.6 };
  // From the middle of the sticker to a handle, at least: --grip in styles.css,
  // what can be hit, and a pixel, or rounding lets two of them overlap.
  const REACH = { fine: 25, coarse: 45 };
  const START_PX = 4;          // less is a press
  const SNAP = 0.015;          // to the middle of the picture
  const SNAP_ANGLE = 3;        // to the quarter turns
  const KEY_PAUSE_MS = 1000;
  const FINE = 100;            // the renderer rounds to whole pixels, a box on the screen need not
  const coarse = matchMedia('(pointer: coarse)');

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const round = (v, unit) => Math.round(v / unit) * unit;
  const DEG = 180 / Math.PI;

  // picture: the canvas with the photo. image: an <img> of the sticker
  // current(): the sticker of the photo that is shown, or null
  // mayStart(): nothing else holds the picture
  // drag(on): a gesture begins or ends
  // tryOut(seal): on the photo that is shown. keep(seal): on every photo
  // begin(): what changes next is a step of its own
  // label: { show(name, value), hide() }
  function createStageSeal({ picture, image, current, mayStart, drag, tryOut, keep, remove, begin, label }) {
    const layer = document.getElementById('stage-seal');
    const box = document.getElementById('seal-box');
    const handles = [...box.children];

    let live = null;             // the sticker as it is being tried out
    let gesture = null;          // { move(points, free), from }
    // Where the handles are, in the sticker's own directions. They stay there
    // while something moves.
    let corner = { x: -1, y: -1 }, turnAt = -1;
    let keyAt = 0;
    const fingers = new Map();   // pointer id → point

    const width = () => picture.offsetWidth, height = () => picture.offsetHeight;
    // The middle of the sticker in the layer.
    const middle = (seal) => ({ x: picture.offsetLeft + seal.cx * width(), y: picture.offsetTop + seal.cy * height() });

    function paint() {
      const seal = live || current();
      if (!seal || !width()) return;
      const rect = R.customLogoRect({ canvas: { W: width() * FINE, H: height() * FINE } }, seal, image.naturalWidth / image.naturalHeight);
      const w = rect.w / FINE, h = rect.h / FINE, { x, y } = middle(seal);
      Object.assign(box.style, {
        width: w + 'px', height: h + 'px', left: x - w / 2 + 'px', top: y - h / 2 + 'px', transform: `rotate(${rect.rotation}deg)`
      });

      if (!live) {
        // Towards the middle of the stage, where a finger has room.
        const dx = layer.clientWidth / 2 - x, dy = layer.clientHeight / 2 - y;
        const cos = Math.cos(rect.rotation / DEG), sin = Math.sin(rect.rotation / DEG);
        turnAt = dy * cos - dx * sin > 1 ? 1 : -1;
        corner = { x: dx * cos + dy * sin < -1 ? -1 : 1, y: turnAt };
      }
      const reach = REACH[coarse.matches ? 'coarse' : 'fine'];
      const outX = Math.max(w / 2, reach), outY = Math.max(h / 2, reach);
      const small = w < 2 * reach || h < 2 * reach;
      for (const handle of handles) {
        const side = sideOf(handle);
        handle.hidden = small && side.x !== 0 && (side.x !== corner.x || side.y !== corner.y);
        const px = side.x * outX, py = side.y * outY;
        // A line back to the sticker, when the handle is away from it.
        const backX = side.x * w / 2 - px, backY = side.y * h / 2 - py;
        for (const [name, value] of [['x', px + 'px'], ['y', py + 'px'], ['line', Math.hypot(backX, backY) + 'px'], ['to', Math.atan2(backY, backX) + 'rad']]) {
          handle.style.setProperty('--' + name, value);
        }
      }
    }
    // Which corner a handle is for; x is 0 for the one that turns.
    function sideOf(handle) {
      const { grip } = handle.dataset;
      return grip === 'turn' ? { x: 0, y: turnAt } : { x: grip.includes('l') ? -1 : 1, y: grip.includes('t') ? -1 : 1 };
    }

    // ─── Gestures ────────────────────────────────────────────────────────
    const angleOf = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * DEG;
    const between = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const apart = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) || 1;
    function point(e) {
      const r = layer.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    const snap = (v) => (Math.abs(v - 0.5) < SNAP ? 0.5 : v);

    function place(from, dx, dy, free) {
      const to = (v) => (free ? v : snap(v));
      live.cx = round(to(clamp(from.cx + dx / width(), 0, 1)), 1e-4);
      live.cy = round(to(clamp(from.cy + dy / height(), 0, 1)), 1e-4);
    }
    function size(from, by) {
      live.scale = round(clamp(from.scale * by, SIZE.min, SIZE.max), 1e-4);
    }
    function turn(from, by, free) {
      let angle = ((from.rotation + by) % 360 + 540) % 360 - 180;
      const quarter = Math.round(angle / 90) * 90;
      if (!free && Math.abs(angle - quarter) < SNAP_ANGLE) angle = quarter;
      live.rotation = round(angle === -180 ? 180 : angle, 0.1);
    }
    const percent = () => Math.round(live.scale * 100) + '%';
    const degrees = () => Math.round(live.rotation) + '°';

    // Every gesture starts from the fingers that are down now, so that the
    // sticker does not jump when one of two is lifted.
    function take(grip) {
      const [a, b] = fingers.values(), from = { ...(live || current()) };
      let move;
      if (b) {
        move = ([p, q], free) => {
          const m = between(p, q), m0 = between(a, b);
          size(from, apart(p, q) / apart(a, b));
          turn(from, angleOf(p, q) - angleOf(a, b), free);
          place(from, m.x - m0.x, m.y - m0.y, free);
          label.show(T('stickers.size'), `${percent()} · ${degrees()}`);
        };
      } else if (grip) {
        const o = middle(from);
        move = grip === 'turn' ? ([p], free) => {
          turn(from, angleOf(o, p) - angleOf(o, a), free);
          label.show(T('stickers.angle'), degrees());
        } : ([p]) => {
          size(from, apart(o, p) / apart(o, a));
          label.show(T('stickers.size'), percent());
        };
      } else {
        move = ([p], free) => {
          place(from, p.x - a.x, p.y - a.y, free);
          layer.classList.toggle('is-mid-x', live.cx === 0.5);
          layer.classList.toggle('is-mid-y', live.cy === 0.5);
          label.hide();
        };
      }
      gesture = { move, start: gesture ? gesture.start : from, at: a, handle: grip };
    }
    function start() {
      const { handle } = gesture;
      live = { ...gesture.start };
      if (handle && handle !== 'turn') corner = sideOf(handles.find((h) => h.dataset.grip === handle));
      layer.classList.add('is-busy');
      drag(true);
    }
    function finish() {
      const made = live, { start: before } = gesture;
      gesture = live = null;
      fingers.clear();
      layer.classList.remove('is-busy', 'is-mid-x', 'is-mid-y');
      if (!made) return;
      label.hide();
      if (['cx', 'cy', 'scale', 'rotation'].some((k) => made[k] !== before[k])) keep(made);
      drag(false);
    }

    layer.addEventListener('pointerdown', (e) => {
      if (e.button || fingers.size > 1 || !current() || (!live && !mayStart())) return;
      try { layer.setPointerCapture(e.pointerId); } catch (_) {}   // throws for a pointer that is gone
      if (box.contains(e.target)) box.focus({ preventScroll: true });
      fingers.set(e.pointerId, point(e));
      take(fingers.size === 1 ? e.target.closest('[data-grip]')?.dataset.grip : null);
    });
    window.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      const p = point(e);
      if (!live) {
        if (fingers.size === 1 && apart(gesture.at, p) < START_PX) return;
        if (!mayStart()) return;   // held still for long enough to see the original
        start();
      }
      fingers.set(e.pointerId, p);
      gesture.move([...fingers.values()], e.shiftKey);
      tryOut(live);
      paint();
    });
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, (e) => {
        if (!fingers.delete(e.pointerId)) return;
        if (fingers.size) take();
        else finish();
      });
    }

    // ─── Keys ────────────────────────────────────────────────────────────
    const WAYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    box.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || gesture) return;
      const way = document.body.dataset.nav === 'keys' && WAYS[e.key];
      if (way) {
        const seal = current(), by = e.shiftKey ? 0.05 : 0.01, now = performance.now();
        if (now - keyAt > KEY_PAUSE_MS) begin();
        keyAt = now;
        const at = (v, d) => round(clamp(v + d * by, 0, 1), 1e-4);
        keep({ ...seal, cx: at(seal.cx, way[0]), cy: at(seal.cy, way[1]) });
      } else if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else return;
      e.preventDefault();
      e.stopPropagation();   // they would change the photo
    });

    image.addEventListener('load', paint);
    const resized = new ResizeObserver(paint);
    resized.observe(layer);
    resized.observe(picture);

    return {
      paint,
      // Ends a gesture before anything else changes the roll or leaves the page.
      flush() { if (gesture) finish(); }
    };
  }

  window.createStageSeal = createStageSeal;
})();
