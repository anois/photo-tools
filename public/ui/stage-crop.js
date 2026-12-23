/* photo-tools — crop and rotation, on the stage.
 *
 * While the crop page is open the stage shows the photo without its frame,
 * and a crop frame in the middle. The photo moves behind that frame; only the
 * corners and edges move the frame itself. The photo is drawn once, everything
 * after that is a transform.
 *
 * `cfg.crop` is normalized in R.inscribedSafeArea(photo, rotation), the area
 * buildLayout and the renderer use. Everything here is computed in that area,
 * so what is inside the frame is what will be exported.
 *
 * A gesture tries its values out in `live` and writes them once at its end:
 * each is one step of undo.
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const T = (key, vars) => window.I18N.t(key, vars);

  const FULL = { x: 0, y: 0, w: 1, h: 1 };
  const MIN = 0.05;             // smallest side of a crop
  const NO_TURN = 0.4;          // degrees that count as straight
  const WHEEL_END_MS = 250;
  const EDGE = { fine: 16, coarse: 24 };   // keeps the corners off the edge of the screen
  const coarse = matchMedia('(pointer: coarse)');

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const round = (v) => Math.round(v * 1e6) / 1e6;   // four turns must end where they began
  const wrap = (angle) => (angle > 180 ? angle - 360 : angle <= -180 ? angle + 360 : angle);
  const swap = (ratio) => ratio.split(':').reverse().join(':');

  // photoOf(entry): its ImageBitmap
  // drag(on): a gesture begins or ends; the end also reports the change
  // begin(): what changes next is a step of its own; what changed is noted
  // changed(): cfg was written without a gesture
  // ratios: { token(w, h) or null, saved(), save(token) }, for a ratio of one's own
  function createStageCrop({ photoOf, drag, begin, changed, ratios }) {
    const $ = (id) => document.getElementById(id);
    const root = $('stage-crop'), photo = $('crop-photo'), frame = $('crop-frame');
    const chips = $('crop-chips'), fields = $('crop-custom'), wide = $('crop-w'), high = $('crop-h'), bad = $('crop-bad');
    const slider = $('crop-angle'), sliderValue = $('crop-angle-val');
    const customChip = chips.querySelector('[data-val="custom"]');

    let entry = null;        // the photo on the stage; the only one written to
    let bitmap = null;       // null until it is decoded
    let live = null;         // { crop, angle } as shown
    let base = null;         // the same, before the angle was changed; see straighten()
    const bases = new WeakMap();   // photo → { what was written: its base }
    let view = null;         // { k, x, y }: screen px per photo px, photo centre on the stage
    let lock = 'free';       // 'free', 'frame' or a ratio
    let gesture = null;      // { move(points), end() }
    let wheelTimer = 0;
    const fingers = new Map();   // pointer id → point

    // ─── Geometry ────────────────────────────────────────────────────────
    const area = (angle = live.angle) => R.inscribedSafeArea(bitmap, angle);
    const quarters = () => Math.round(live.angle / 90) * 90;
    // From the centre of the photo to that of the crop, in photo px.
    const centre = (c, a) => ({ x: (c.x + c.w / 2 - 0.5) * a.w, y: (c.y + c.h / 2 - 0.5) * a.h });
    // A crop of this size around that centre, moved so that it stays on the photo.
    const place = (w, h, at, a) => ({
      x: clamp(at.x / a.w + 0.5 - w / 2, 0, 1 - w), y: clamp(at.y / a.h + 0.5 - h / 2, 0, 1 - h), w, h
    });
    function ratio() {
      const r = R.parseAspectRatio(lock === 'frame' ? entry.cfg.aspect : lock);
      return r ? r.r : null;
    }

    // The crop frame as large as the stage allows.
    function fit(settle = false) {
      const a = area(), c = live.crop, at = centre(c, a);
      const edge = 2 * EDGE[coarse.matches ? 'coarse' : 'fine'];
      const k = Math.min((root.clientWidth - edge) / (c.w * a.w), (root.clientHeight - edge) / (c.h * a.h));
      view = { k, x: root.clientWidth / 2 - at.x * k, y: root.clientHeight / 2 - at.y * k };
      root.classList.toggle('is-settling', settle);
      draw();
    }
    function draw() {
      const a = area(), c = live.crop, { k, x, y } = view;
      photo.style.transform = `translate(${x}px, ${y}px) rotate(${live.angle}deg) scale(${k}) translate(-50%, -50%)`;
      frame.style.left = x + (c.x - 0.5) * a.w * k + 'px';
      frame.style.top = y + (c.y - 0.5) * a.h * k + 'px';
      frame.style.width = c.w * a.w * k + 'px';
      frame.style.height = c.h * a.h * k + 'px';
    }

    // ─── Changes ─────────────────────────────────────────────────────────
    // z: how much closer. at: the point that stays below the finger, by: how far
    // that point moved; both in screen px, `at` from the middle of the frame.
    function zoom(from, k, z, at, by = { x: 0, y: 0 }) {
      const { w, h } = from, a = area(), o = centre(from, a);
      z = clamp(z, Math.max(w, h), Math.max(1, Math.min(w, h) / MIN));
      live.crop = place(w / z, h / z, {
        x: o.x + at.x / k * (1 - 1 / z) - by.x / (k * z), y: o.y + at.y / k * (1 - 1 / z) - by.y / (k * z)
      }, a);
      fit();
    }

    // The corner or edge across from the one in hand stays where it is.
    function resize(from, side, dx, dy) {
      const left = side.includes('l'), top = side.includes('t');
      const maxW = left ? from.x + from.w : 1 - from.x, maxH = top ? from.y + from.h : 1 - from.y;
      let w = from.w, h = from.h;
      if (lock === 'free') {
        if (/[lr]/.test(side)) w = clamp(from.w + (left ? -dx : dx), Math.min(MIN, maxW), maxW);
        if (/[tb]/.test(side)) h = clamp(from.h + (top ? -dy : dy), Math.min(MIN, maxH), maxH);
      } else {
        // Along the diagonal, so that the corner stays below the finger.
        const a = area(), W = from.w * a.w, H = from.h * a.h;
        const s = clamp(1 + ((left ? -dx : dx) * a.w * W + (top ? -dy : dy) * a.h * H) / (W * W + H * H),
          Math.min(1, MIN / Math.min(from.w, from.h)), Math.min(maxW / from.w, maxH / from.h));
        w *= s;
        h *= s;
      }
      live.crop = { x: left ? from.x + from.w - w : from.x, y: top ? from.y + from.h - h : from.y, w, h };
      draw();
    }

    // The area changes its shape with the angle. The crop keeps its own, so it
    // is always computed from the one before the angle was touched; back at that
    // angle it is the same again.
    function straighten(fine) {
      const angle = wrap(quarters() + (Math.abs(fine) < NO_TURN ? 0 : fine));
      live.angle = angle;
      if (angle === base.angle) live.crop = base.crop;
      else {
        const from = area(base.angle), a = area(), at = centre(base.crop, from);
        const w = base.crop.w * from.w / a.w, h = base.crop.h * from.h / a.h;
        const f = Math.min(1, 1 / w, 1 / h);
        const turn = (angle - base.angle) * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
        live.crop = place(w * f, h * f, { x: at.x * cos - at.y * sin, y: at.x * sin + at.y * cos }, a);
      }
      fit();
      paintControls();
    }

    // A press on a button: one change, one step.
    function press(change, settle = false) {
      if (!bitmap) return;
      flush();
      change();
      closeFields();
      rebase();
      write();
      fit(settle);
      changed();
      paintControls();
    }
    function turn(way) {
      press(() => {
        const { x, y, w, h } = live.crop;
        live.crop = way > 0 ? { x: 1 - y - h, y: x, w: h, h: w } : { x: y, y: 1 - x - w, w: h, h: w };
        live.angle = wrap(live.angle + way * 90);
        // The frame does not turn with the photo.
        lock = lock === 'frame' || lock === 'free' ? 'free' : swap(lock);
      });
    }
    // The largest crop of that shape.
    function setRatio(next) {
      press(() => {
        lock = next;
        const r = ratio();
        if (!r) return;
        const a = area(), w = Math.min(1, a.h * r / a.w);
        live.crop = place(w, w * a.w / (a.h * r), { x: 0, y: 0 }, a);
      }, true);
    }

    // ─── Reading and writing cfg ─────────────────────────────────────────
    function read() {
      const { crop, rotation } = entry.cfg;
      const now = { crop: crop || FULL, angle: Number(rotation) || 0 };
      // Unless this is what was written last, an undo or a reset was at work.
      if (live && now.angle === live.angle && Object.keys(FULL).every((k) => now.crop[k] === live.crop[k])) return;
      live = now;
      // It may still be the result of straightening, from an earlier visit or
      // brought back by an undo. Then 0° has to find the crop from before.
      base = bases.get(entry)?.[written()] || { ...live };
      const a = area(), r = ratio();
      if (r && Math.abs(live.crop.w * a.w / (live.crop.h * a.h * r) - 1) > 0.005) lock = 'free';
    }
    const written = () => JSON.stringify([entry.cfg.crop, entry.cfg.rotation]);
    function write() {
      const { crop: c, angle } = live, w = round(c.w), h = round(c.h);
      const whole = c.w >= 0.999 && c.h >= 0.999;
      live.crop = whole ? FULL : { x: round(Math.min(c.x, 1 - w)), y: round(Math.min(c.y, 1 - h)), w, h };
      entry.cfg.crop = whole ? null : { ...live.crop };
      entry.cfg.rotation = angle;
      bases.set(entry, { ...bases.get(entry), [written()]: base });
    }

    // ─── Gestures ────────────────────────────────────────────────────────
    const point = (e) => ({ x: e.clientX, y: e.clientY });
    const between = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const fromCentre = (p) => {
      const r = root.getBoundingClientRect();
      return { x: p.x - r.left - r.width / 2, y: p.y - r.top - r.height / 2 };
    };

    function hold(next) {
      if (!gesture) drag(true);
      root.classList.add('is-busy');
      gesture = next;
    }
    // Every gesture starts from the fingers that are down now, so that the photo
    // does not jump when one of two is lifted.
    function take(side) {
      const [a, b] = fingers.values(), from = live.crop, k = view.k;
      if (b) {
        const middle = between(a, b), at = fromCentre(middle), apart = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        hold({
          move: ([p, q]) => {
            const m = between(p, q);
            zoom(from, k, Math.hypot(p.x - q.x, p.y - q.y) / apart, at, { x: m.x - middle.x, y: m.y - middle.y });
          },
          end: rebase
        });
      } else if (side) {
        const { w, h } = area();
        hold({
          move: ([p]) => resize(from, side, (p.x - a.x) / (k * w), (p.y - a.y) / (k * h)),
          end() { rebase(); fit(true); }
        });
      } else {
        hold({ move: ([p]) => zoom(from, k, 1, { x: 0, y: 0 }, { x: p.x - a.x, y: p.y - a.y }), end: rebase });
      }
    }
    const rebase = () => { base = { ...live }; };
    function finish() {
      const { end } = gesture;
      gesture = null;
      fingers.clear();
      root.classList.remove('is-busy');
      end();
      write();
      drag(false);
    }

    root.addEventListener('pointerdown', (e) => {
      if (!bitmap || e.button || fingers.size > 1 || (gesture && !fingers.size)) return;
      flushWheel();
      try { root.setPointerCapture(e.pointerId); } catch (_) {}   // throws for a pointer that is gone
      fingers.set(e.pointerId, point(e));
      const side = e.target.dataset.side;
      fit();   // a second finger may come while a corner is in hand
      // Fingers get the corners only: an edge would take the place of the photo.
      take(fingers.size === 1 && !(e.pointerType === 'touch' && side?.length === 1) ? side : null);
    });
    window.addEventListener('pointermove', (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, point(e));
      gesture.move([...fingers.values()]);
    });
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, (e) => {
        if (fingers.delete(e.pointerId)) {
          if (fingers.size) take();
          else finish();
        } else if (gesture && !fingers.size) finish();   // the slider
      });
    }

    function wheel(z, e) {
      if (!bitmap || gesture) return;
      zoom(live.crop, view.k, z, fromCentre(point(e)));
      rebase();
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(flushWheel, WHEEL_END_MS);
    }
    function flushWheel() {
      if (!wheelTimer) return;
      clearTimeout(wheelTimer);
      wheelTimer = 0;
      begin();
      write();
      begin();   // noted now: a gesture that starts here stops the notes
      changed();
    }
    // Writes what is still being tried out, before anything else changes the
    // roll or leaves the page.
    function flush() {
      if (gesture) finish();
      else flushWheel();
    }

    // ─── Controls ────────────────────────────────────────────────────────
    slider.addEventListener('input', () => {
      if (!bitmap || fingers.size) return;
      flushWheel();
      straighten(Number(slider.value));
      if (gesture) return;
      write();   // by key
      changed();
    });
    sliderValue.addEventListener('click', () => press(() => straighten(0)));
    $('crop-left').addEventListener('click', () => turn(-1));
    $('crop-right').addEventListener('click', () => turn(1));
    $('crop-reset').addEventListener('click', () => press(() => { live = { crop: FULL, angle: 0 }; lock = 'free'; }));

    chips.addEventListener('click', (e) => {
      const val = e.target.closest('button')?.dataset.val;
      if (val === 'custom') openFields();
      else if (val) setRatio(val);
    });
    function openFields() {
      [wide.value, high.value] = (isOwn(lock) ? lock : ratios.saved()).split(':');
      chips.hidden = true;
      fields.hidden = false;
      wide.focus();
      wide.select();
    }
    function closeFields() {
      chips.hidden = false;
      fields.hidden = bad.hidden = true;
    }
    // What had the focus is gone.
    function backToChips() {
      closeFields();
      customChip.focus();
    }
    fields.addEventListener('submit', (e) => {
      e.preventDefault();
      const token = ratios.token(wide.value, high.value);
      bad.hidden = !!token;
      if (!token) return;
      ratios.save(token);
      setRatio(token);
      backToChips();
    });
    fields.addEventListener('input', () => { bad.hidden = true; });
    $('crop-custom-back').addEventListener('click', backToChips);
    fields.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      backToChips();
    });

    const isOwn = (token) => token !== 'free' && !chips.querySelector(`[data-val="${token}"]`);
    function paintControls() {
      const { cfg } = entry;
      // Paper that follows the photo has no shape to offer. An undo can bring it
      // back while this page is open.
      const noFrame = cfg.frameless || cfg.aspect === 'fit';
      if (noFrame && lock === 'frame') lock = 'free';
      const own = isOwn(lock);
      for (const b of chips.children) {
        const on = b === customChip ? own : b.dataset.val === lock;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on);
      }
      chips.querySelector('[data-val="frame"]').hidden = noFrame;
      if (own) delete customChip.dataset.i18n;   // or a change of language takes the ratio off
      else customChip.dataset.i18n = 'frame.aspectCustom';
      customChip.textContent = own ? lock : T('frame.aspectCustom');
      const fine = round(live.angle - quarters());
      slider.value = fine;
      sliderValue.textContent = `${fine > 0 ? '+' : ''}${fine.toFixed(1).replace('.0', '')}°`;
      frame.classList.toggle('is-locked', lock !== 'free');
      $('crop-note').hidden = !cfg.collage;
    }

    // ─── In and out ──────────────────────────────────────────────────────
    async function open(next) {
      close();
      root.classList.remove('is-ready');
      entry = next;
      const taken = await photoOf(next);
      if (entry !== next) return;
      bitmap = taken;
      photo.width = taken.width;
      photo.height = taken.height;
      photo.getContext('2d').drawImage(taken, 0, 0);
      root.classList.add('is-ready');
      paint(next);
    }
    function close() {
      entry = bitmap = live = base = null;
      lock = 'free';
      closeFields();
    }
    // The photo, its cfg or the size of the stage may have changed.
    function paint(shown) {
      if (shown !== entry) { open(shown); return; }
      if (!bitmap || gesture) return;
      if (!wheelTimer) read();
      fit();
      paintControls();
    }
    new ResizeObserver(() => { if (entry) { flush(); paint(entry); } }).observe(root);

    return {
      paint, flush, wheel,
      leave: () => { flush(); close(); },
      // The slider is in hand. It is let go like a finger, see above.
      holdSlider() {
        if (!bitmap || gesture) return;
        flushWheel();
        hold({ move() {}, end() {} });
      },
      // After a tap: that is over before the slider was set.
      releaseSlider() { if (gesture && !fingers.size) finish(); }
    };
  }

  window.createStageCrop = createStageCrop;
})();
