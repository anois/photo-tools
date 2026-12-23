/* photo-tools — what a press on the picture has hit.
 *
 * Numbers only, no page: where the sticker, the caption, the badge and the
 * collage photos are follows from the layout of the picture that is shown and
 * from its box on the screen, so it is also right while the picture is zoomed.
 */
(function () {
  'use strict';

  const R = window.PhotoRender;
  const LEAST = 44;           // what can be hit, on the screen
  const INTO_PHOTO = 8;       // of the photo next to the caption; more would take its lower edge
  const BADGE_WIDTH = 0.6;    // of the photo's; the badge's own is not known here

  // from, to: a stretch, made at least `least` long: first towards `edge`, the
  // outer edge of the paper, and what is still missing the other way.
  function stretch(from, to, least, edge) {
    const missing = least - (to - from);
    if (missing <= 0) return [from, to];
    if (edge <= from) {
      const start = Math.max(edge, from - missing);
      return [start, Math.max(to, start + least)];
    }
    const end = Math.min(edge, to + missing);
    return [Math.min(from, end - least), end];
  }
  const widen = (from, to, least) => {
    const missing = Math.max(0, least - (to - from)) / 2;
    return [from - missing, to + missing];
  };

  // In canvas px: { x: [from, to], y: [from, to] }, or null without a caption.
  // px: how many canvas px one on the screen is.
  function captionArea(layout, cfg, exif, px) {
    const c = layout.caption;
    if (cfg.frameless || !c.width || !R.captionShows(cfg, exif)) return null;
    const { canvas: { W, H }, fgLeft, fgTop, fgW, fgH } = layout;
    const least = LEAST * px, into = INTO_PHOTO * px, right = fgLeft + fgW, bottom = fgTop + fgH;
    if (c.placement === 'overlay') {
      const s = c.shade || { x: c.x, y: c.y, w: c.width, h: c.height };
      const lift = (c.textLift || 0) * (c.zoom || 1);
      return { x: widen(s.x, s.x + s.w, least), y: stretch(s.y - lift, s.y + s.h, least, H) };
    }
    if (c.placement === 'left' || c.placement === 'right') {   // the text runs up or down
      const y = widen(c.y, c.y + c.width, least);
      return { y, x: c.placement === 'left' ? stretch(Math.max(0, c.x), Math.min(right, c.x + c.height, fgLeft + into), least, 0)
        : stretch(Math.max(c.x, right - into), Math.min(W, c.x + c.height), least, W) };
    }
    const x = widen(c.x, c.x + c.width, least);
    return { x, y: c.placement === 'top' ? stretch(Math.max(0, c.y), Math.min(c.y + c.height, fgTop + into), least, 0)
      : stretch(Math.max(c.y, bottom - into), Math.min(H, c.y + c.height), least, H) };
  }

  function onSticker(layout, cfg, ratio, px, x, y) {
    const s = R.customLogoRect(layout, cfg.customLogo, ratio);
    if (!s) return false;
    const a = -s.rotation * Math.PI / 180, dx = x - s.x - s.w / 2, dy = y - s.y - s.h / 2, least = LEAST * px;
    return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= Math.max(least, s.w) / 2
      && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= Math.max(least, s.h) / 2;
  }

  // layout: of the picture that is shown. box: its place on the screen
  // x, y: the press, on the screen
  // exif: the info of the photo, stickerRatio: width by height. cfg has neither
  // → { part: 'sticker' | 'caption' | 'badge' | 'cell' | 'photo' | 'paper', cell }
  //   or null beside the picture. cell: 0 is the photo itself.
  function partAt(layout, box, cfg, x, y, { exif, stickerRatio } = {}) {
    const { canvas: { W, H }, fgLeft, fgTop, fgW, fgH } = layout;
    const px = W / box.width, at = { x: (x - box.x) * px, y: (y - box.y) * px };
    const inside = (area) => at.x >= area.x[0] && at.x < area.x[1] && at.y >= area.y[0] && at.y < area.y[1];

    if (onSticker(layout, cfg, stickerRatio, px, at.x, at.y)) return { part: 'sticker' };
    if (!inside({ x: [0, W], y: [0, H] })) return null;
    const caption = captionArea(layout, cfg, exif, px);
    if (caption && inside(caption)) return { part: 'caption' };
    const [from, to] = layout.badgeBand || [0, fgTop];
    if (!cfg.frameless && to - from >= 30 * layout.scale && R.badgeShows(cfg.topTemplate, exif)) {   // as in buildTopBadgeSvg
      const middle = fgLeft + fgW / 2, half = fgW * BADGE_WIDTH / 2;
      if (inside({ x: widen(middle - half, middle + half, LEAST * px), y: [0, fgTop] })) return { part: 'badge' };
    }
    const cells = R.collageCellRects(cfg.collage, layout) || [];
    const cell = cells.findIndex((c) => inside({ x: [c.x, c.x + c.w], y: [c.y, c.y + c.h] }));
    if (cell >= 0) return { part: 'cell', cell };
    return { part: inside({ x: [fgLeft, fgLeft + fgW], y: [fgTop, fgTop + fgH] }) ? 'photo' : 'paper' };
  }

  window.partAt = partAt;
})();
