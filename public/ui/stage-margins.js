/* photo-tools — the margins, pulled on the stage.
 *
 * A bar on each edge of the photo. Pulling it moves that edge, and it stays
 * under the finger: into the photo is more margin. The edge of the paper on that
 * side stands still, the paper grows on the far side, and the picture gets
 * smaller only when the stage has no more room.
 *
 * With a mouse the bar shows on hover. A finger has none: a tap on the photo
 * shows all of them for a moment, or every swipe that begins at the edge of the
 * photo would set a margin instead of showing the next photo.
 *
 * Coordinates are px in the stage, k is px on the screen per base px.
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const T = (key) => window.I18N.t(key);

  const KEY = { t: 'paddingTop', b: 'paddingBottom', l: 'paddingLeft', r: 'paddingRight' };
  const FAR = { l: 'r', r: 'l' };
  const START_PX = { mouse: 2, touch: 4 };
  const SNAP_PX = { mouse: 2, touch: 1.5 };   // a finger moves a margin by 4 to 6 per px
  const SHOWN_MS = 3000;
  const LABEL_MS = 600;
  const FLICK_MS = 250, FLICK_PX = 50, FLICK_SLOPE = 0.7;   // the last as for swipes, see app.js
  const TRY = 24;               // a side that this much does not move has no bar
  // Across the edge, what can be hit; fingers stay clear of the edges of the
  // screen, where the system takes them.
  const FINGER = 44, MOUSE = 16;
  const SCREEN_AREA = 24, SCREEN_BAR = 34;
  const coarse = matchMedia('(pointer: coarse)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const sideways = (side) => side === 'l' || side === 'r';

  // picture: the canvas, stage: its element. phone: media query, as in styles.css
  // shown(): { layout, size, cfg, info } of the picture on the stage: where all
  //   is on it, width and height of the photo; or null when it has no margins
  // mayStart(): nothing else holds the picture
  // drag(on): a pull begins or ends. moved(): it has gone on
  // write(values): as from the panel. together(): left and right are one
  // range(key): { rest, end }: a margin that is not set by hand, and its most
  // pulled(key): this one was set. swipe(by): it was none, but a swipe
  // label: { show(name, value, atBottom), hide(after) }
  function createStageMargins({ picture, stage, phone, shown, mayStart, drag, moved, write, together, range, pulled, swipe, label }) {
    const layer = document.getElementById('stage-margins');
    const bars = Object.fromEntries([...layer.children].map((e) => [e.dataset.side, e]));
    let chosen = false, going = 0;
    let pull = null;       // the pointer that is down: see pointerdown and start()
    let gliding = [];      // the way back to the middle

    // Where the picture is, however it is transformed at the moment.
    function box() {
      const { width, height } = getComputedStyle(picture), s = stage.getBoundingClientRect();
      const w = parseFloat(width), h = parseFloat(height);
      return { x: (s.width - w) / 2, y: (s.height - h) / 2, w, h };
    }

    // ─── One side in hand ────────────────────────────────────────────────
    function grasp(side, { layout, size, cfg, info }) {
      const linked = sideways(side) && together(), keys = linked ? [KEY[side], KEY[FAR[side]]] : [KEY[side]];
      const lay = (values) => R.buildLayout(size, { ...cfg, ...values }, { customScale: 1, normExif: info }).layout;
      const b = box(), s = stage.getBoundingClientRect(), pad = parseFloat(getComputedStyle(stage).paddingTop);
      const { rest, end } = range(KEY[side]);
      const now = R.margins(cfg, info)[{ t: 'top', b: 'bottom', l: 'left', r: 'right' }[side]];
      const g = {
        side, keys, end, rest,
        // Without a value of its own each side has the one from the frame. Two
        // that go together may differ there; then it is no place to stop at.
        mayRest: keys.every((k) => range(k).rest === rest),
        now, value: keys.every((k) => cfg[k] === cfg[keys[0]]) ? cfg[keys[0]] ?? null : now,
        before: Object.fromEntries(keys.map((k) => [k, cfg[k]])),
        k0: b.w / lay({}).canvas.W,
        near: { l: b.x, r: b.x + b.w, t: b.y, b: b.y + b.h }[side],
        room: { left: pad, top: pad, right: s.width - pad, bottom: s.height - pad },
        // Where the edge of the photo is with this margin; null: the frame's.
        edge(value) {
          const l = lay(Object.fromEntries(keys.map((k) => [k, value])));
          return edgeOf(side, l, standing(g, l.canvas));
        }
      };
      return g;
    }
    // The place of a paper of W × H base px while a side of it is in hand.
    function standing({ side, k0, near, room }, { W, H }) {
      const cx = (room.left + room.right) / 2, cy = (room.top + room.bottom) / 2;
      const wide = side === 'l' ? room.right - near : side === 'r' ? near - room.left : room.right - room.left;
      const high = side === 't' ? room.bottom - near : side === 'b' ? near - room.top : room.bottom - room.top;
      const k = Math.min(k0, wide / W, high / H), w = W * k, h = H * k;
      return { k, w, h, x: side === 'l' ? near : side === 'r' ? near - w : cx - w / 2, y: side === 't' ? near : side === 'b' ? near - h : cy - h / 2 };
    }
    function edgeOf(side, l, { x, y, k }) {
      return side === 'l' ? x + l.fgLeft * k : side === 'r' ? x + (l.fgLeft + l.fgW) * k
        : side === 't' ? y + l.fgTop * k : y + (l.fgTop + l.fgH) * k;
    }
    // The margin with which the edge is at `at`. It never runs back while the
    // margin grows, so halving finds it with every ratio, frame and caption.
    function solve(g, at) {
      const off = (value) => Math.abs(g.edge(value) - at);
      if (off(g.value) <= 0.5) return g.value;   // where a margin moves nothing, all are as good
      if (g.mayRest && off(null) <= SNAP_PX[g.kind]) return null;
      if (off(0) <= SNAP_PX[g.kind]) return 0;
      const inward = g.side === 'l' || g.side === 't' ? 1 : -1;
      let low = 0, high = g.end;
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if ((g.edge(mid) - at) * inward < 0) low = mid; else high = mid;
      }
      const best = off(low) < off(high) ? low : high;
      // With a fixed ratio the frame's own margin can be wider than the end.
      return g.mayRest && g.rest > g.end && off(null) < off(best) ? null : best;
    }
    function moves(side, picture) {
      const g = grasp(side, picture), at = g.edge(g.value);
      return [g.now + TRY, g.now - TRY].some((v) => Math.abs(g.edge(clamp(v, 0, g.end)) - at) >= 1);
    }

    // ─── The bars ────────────────────────────────────────────────────────
    // photo: its box in the stage
    function place(photo) {
      const s = stage.getBoundingClientRect(), finger = chosen || coarse.matches, across = finger ? FINGER : MOUSE;
      const inX = Math.min(across / 2, photo.w / 4), inY = Math.min(across / 2, photo.h / 4);
      const along = (length, most) => finger ? clamp(length * 0.4, FINGER, most) : length - 24;
      const wide = along(photo.w, 120), high = along(photo.h, phone.matches ? 60 : 120);
      const midX = photo.x + photo.w / 2, midY = photo.y + photo.h / 2;
      function put(side, left, top, width, height, x, y) {
        if (finger) {
          left = clamp(left, Math.max(0, SCREEN_AREA - s.left), Math.min(s.width, innerWidth - SCREEN_AREA - s.left) - width);
          top = clamp(top, Math.max(0, SCREEN_AREA - s.top), Math.min(s.height, innerHeight - SCREEN_AREA - s.top) - height);
          x = clamp(x, SCREEN_BAR - s.left, innerWidth - SCREEN_BAR - s.left);
          y = clamp(y, SCREEN_BAR - s.top, innerHeight - SCREEN_BAR - s.top);
        }
        const { style } = bars[side];
        for (const [name, value] of Object.entries({ left, top, width, height, '--x': x - left, '--y': y - top })) style.setProperty(name, value + 'px');
      }
      put('t', midX - wide / 2, photo.y + inY - across, wide, across, midX, photo.y);
      put('b', midX - wide / 2, photo.y + photo.h - inY, wide, across, midX, photo.y + photo.h);
      put('l', photo.x + inX - across, midY - high / 2, across, high, photo.x, midY);
      put('r', photo.x + photo.w - inX, midY - high / 2, across, high, photo.x + photo.w, midY);
    }
    // After every picture, together with its pixels, and when the stage has
    // another size.
    function paint() {
      const now = shown();
      const { layout: l } = now || {};
      if (pull?.on) {
        if (!now) return;
        const at = pull.at = standing(pull, { W: l.canvas.W / l.scale, H: l.canvas.H / l.scale }), k = at.k / l.scale;
        const s = stage.getBoundingClientRect();
        Object.assign(picture.style, { width: at.w + 'px', height: at.h + 'px',
          transform: `translate(${at.x + (at.w - s.width) / 2}px, ${at.y + (at.h - s.height) / 2}px)` });
        place({ x: at.x + l.fgLeft * k, y: at.y + l.fgTop * k, w: l.fgW * k, h: l.fgH * k });
        return;
      }
      const b = now && box();
      if (!b?.w) { for (const bar of Object.values(bars)) bar.hidden = true; return; }
      const k = b.w / l.canvas.W;
      place({ x: b.x + l.fgLeft * k, y: b.y + l.fgTop * k, w: l.fgW * k, h: l.fgH * k });
      for (const [side, bar] of Object.entries(bars)) bar.hidden = !moves(side, now);
    }

    // For a finger. They go by themselves.
    function choose(on) {
      clearTimeout(going);
      const before = chosen;
      chosen = on && mayStart();
      layer.classList.toggle('is-chosen', chosen);
      if (!chosen) return before;
      going = setTimeout(() => choose(false), SHOWN_MS);
      paint();
      return before;
    }

    // ─── The pull ────────────────────────────────────────────────────────
    layer.addEventListener('pointerdown', (e) => {
      const { side } = e.target.dataset;
      if (!side || e.button || pull || !mayStart() || e.pointerType === 'touch' && !chosen) return;
      try { e.target.setPointerCapture(e.pointerId); } catch (_) {}   // throws for a pointer that is gone
      pull = { id: e.pointerId, kind: e.pointerType === 'mouse' ? 'mouse' : 'touch', side, on: false, x: e.clientX, y: e.clientY, since: e.timeStamp };
    });
    function start() {
      const now = shown();
      if (!now || !mayStart()) return false;   // held still for long enough to see the original
      clearTimeout(going);
      for (const a of gliding) a.cancel();
      picture.style.transition = '';
      Object.assign(pull, grasp(pull.side, now), { on: true });
      pull.first = pull.value;
      pull.from = pull.edge(pull.value);
      layer.classList.add('is-busy');
      bars[pull.side].classList.add('is-held');
      drag(true);
      return true;
    }
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pull?.id) return;
      const dx = e.clientX - pull.x, dy = e.clientY - pull.y;
      if (!pull.on && (Math.hypot(dx, dy) < START_PX[pull.kind] || !start())) return;
      // The way until it began is not lost: the edge catches up.
      const value = solve(pull, pull.from + (sideways(pull.side) ? dx : dy));
      if (value !== pull.value) {
        pull.value = value;
        write(Object.fromEntries(pull.keys.map((k) => [k, value])));
      }
      layer.classList.toggle('is-snapped', value === null || value === 0);
      label.show(T('stage.margin.' + (pull.keys.length > 1 ? 'lr' : pull.side)), (value ?? pull.rest) + 'px', pull.side === 't');
      moved();
    });
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, (e) => { if (e.pointerId === pull?.id) finish(e); });
    }
    // e: missing when something else begins
    function finish(e) {
      const p = pull;
      pull = null;
      if (!p?.on) return;
      layer.classList.remove('is-busy', 'is-snapped');
      bars[p.side].classList.remove('is-held');
      const dx = e ? e.clientX - p.x : 0;
      // Whoever swipes to the next photo may begin on a bar.
      const flick = e?.type === 'pointerup' && p.kind === 'touch' && sideways(p.side) && e.timeStamp - p.since <= FLICK_MS
        && Math.abs(dx) > FLICK_PX && Math.abs(e.clientY - p.y) <= Math.abs(dx) * FLICK_SLOPE;
      if (flick) write(p.before);
      // Before the drag ends: a picture that is shown larger than it is asks
      // for a new one.
      Object.assign(picture.style, { width: '', height: '', transform: '' });
      drag(false);
      label.hide(e && !flick ? LABEL_MS : 0);
      if (flick) { choose(false); swipe(dx < 0 ? 1 : -1); return; }
      if (!e) return;
      paint();
      if (p.at) glide(p.at);
      if (p.kind === 'touch') choose(true);
      if (p.value !== p.first) pulled(KEY[p.side]);
    }
    // The bars go along: the middle of the layer is that of the picture.
    function glide(from) {
      if (calm.matches) return;
      const to = box(), x = from.x + from.w / 2 - to.x - to.w / 2, y = from.y + from.h / 2 - to.y - to.h / 2;
      gliding = [picture, layer].map((el) => el.animate(
        [{ transform: `translate(${x}px, ${y}px) scale(${from.w / to.w})` }, { transform: 'none' }],
        { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' }));
    }

    return {
      paint, choose,
      chosen: () => chosen,
      pulling: () => !!pull?.on,
      // Ends a pull, with the value it has reached, and hides the bars.
      flush() { finish(); return choose(false); }
    };
  }

  window.createStageMargins = createStageMargins;
})();
