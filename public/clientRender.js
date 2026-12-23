/* photo-tools — client-side Canvas renderer (preview + final export).
 *
 * One pipeline drives both the on-screen preview (low-res, displayed canvas,
 * customScale=0.5) and the full-resolution export (OffscreenCanvas, quality
 * setting drives scale). Browser Canvas2D operations are GPU-accelerated by
 * default — that's the "use GPU" of this app: blur via ctx.filter, scaled
 * drawImage, alpha compositing, and toBlob encoding all happen on GPU.
 * Safari has no ctx.filter; there drawWithoutFilter makes the same picture.
 *
 * worker.js imports this file too, so batch exports are drawn by the same
 * code: no `window` or `document` at load time, and images are loaded through
 * the `io` argument (see pageIo).
 */
(function () {
  'use strict';

  const R = self.PhotoRender;
  // '?v=1.18.0' as this file was loaded with, '' without. Files requested later
  // get the same, so a page never mixes files of two releases.
  const VERSION_QUERY = self.document ? new URL(document.currentScript.src).search : '';
  const PREVIEW_SCALE = 0.5;
  const PREVIEW_MAX_EDGE = 1440;   // long-edge cap for the bitmap used by the preview path

  // iPhones draw nothing on a canvas of more than 8192 × 8192 pixels, and a
  // photo of 24 megapixels in its original size needs more on some papers. Only
  // Safari lacks ctx.filter; on a Mac it could do more, which is not worth
  // telling the two apart.
  const SAFARI_MAX_PIXELS = 66e6;   // a little less, for rounding
  const hasFilter = (ctx) => 'filter' in ctx;

  // Photos decoded for the preview, long edge ≤ PREVIEW_MAX_EDGE: blur and
  // drawImage stay fast even when the source is a 6000px native JPEG.
  const bitmapCache = new WeakMap();   // File → Promise<ImageBitmap>

  function loadBitmap(file) {
    if (bitmapCache.has(file)) return bitmapCache.get(file);
    const maxEdge = PREVIEW_MAX_EDGE;
    // Resize at decode time so the GPU never materializes a full-res bitmap.
    // resizeWidth/resizeHeight on createImageBitmap is the cheapest path —
    // skips main-thread JS, runs on the codec thread.
    const opts = { imageOrientation: 'from-image', resizeWidth: maxEdge, resizeHeight: maxEdge, resizeQuality: 'medium' };
    const p = createImageBitmap(file, opts).then(async (bm) => {
      // resizeWidth/Height fits *into* the box, but createImageBitmap may
      // letterbox by default. We want "fit, keep aspect" — re-derive from
      // the source dims and re-decode if the result isn't aspect-correct.
      // (In practice Chrome/Firefox preserve aspect when only one dim is
      // smaller than source. This branch is a safety net for engines that
      // letterbox.)
      if (Math.abs(bm.width / bm.height - 1) < 0.01 && bm.width === maxEdge) {
        // Looks square but source probably isn't — re-decode honoring aspect.
        bm.close();
        const probe = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const ratio = Math.min(maxEdge / probe.width, maxEdge / probe.height);
        const w = Math.round(probe.width * ratio);
        const h = Math.round(probe.height * ratio);
        probe.close();
        return createImageBitmap(file, {
          imageOrientation: 'from-image',
          resizeWidth: w, resizeHeight: h, resizeQuality: 'medium'
        });
      }
      return bm;
    });
    bitmapCache.set(file, p);
    return p;
  }

  // Lets go of a photo's decoded pixels; it is decoded again when needed.
  function forgetBitmaps(file) { bitmapCache.delete(file); }

  // Caption-SVG → HTMLImageElement LRU cache. The SVG payload is dominated by
  // an 868KB base64-inlined Inter font face that the browser must parse on
  // every <img>.decode(). Without this cache, every preview render eats that
  // cost. Cache key = JSON of the inputs that actually change the SVG.
  const captionCache = new Map();        // key → { img, url }
  const CAPTION_CACHE_MAX = 20;

  function captionCacheKey(args) {
    return JSON.stringify({
      n: args.normExif,
      l: { W: args.layout.W, H: args.layout.H, scale: args.layout.scale,
           cap: args.layout.caption, baseY: args.layout.textBaselineY,
           cW: args.layout.canvas.W, cH: args.layout.canvas.H },
      t: args.template, ts: args.textStyle, sf: args.showFields
    });
  }

  function captionCacheTouch(key, entry) {
    captionCache.delete(key);
    captionCache.set(key, entry);   // moves to most-recent
    while (captionCache.size > CAPTION_CACHE_MAX) {
      const oldestKey = captionCache.keys().next().value;
      const oldest = captionCache.get(oldestKey);
      captionCache.delete(oldestKey);
      if (oldest && oldest.url) URL.revokeObjectURL(oldest.url);
    }
  }

  function svgToImage(svg, cacheKey) {
    if (cacheKey) {
      const hit = captionCache.get(cacheKey);
      if (hit) { captionCacheTouch(cacheKey, hit); return Promise.resolve(hit.img); }
    }
    return new Promise((resolve, reject) => {
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        if (cacheKey) captionCacheTouch(cacheKey, { img, url });
        else setTimeout(() => URL.revokeObjectURL(url), 5000);
        resolve(img);
      };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  // Rendered-background ImageBitmap cache. The bg pass (full-canvas blur +
  // saturate + brightness + darken + grain tile) is the second-most expensive
  // step after the caption SVG decode. Because bg only depends on the source
  // photo + bg params + canvas dim — not on caption text or padding — switching
  // back to a photo we've already rendered hits the cache and skips the entire
  // blur compute. Keyed by File identity (not pixels) so frame switches that
  // touch bg params correctly invalidate.
  const bgCache = new Map();   // key → { bitmap, key }
  const BG_CACHE_MAX = 6;
  let bgKeyBefore = null;      // of the render before
  let bgKeyInHand = null;      // of the last one kept while something was in hand

  function bgCacheKey(file, layout, params, rot, crop) {
    const k = params.bg.type === 'frosted'
      ? `f|${layout.canvas.W}x${layout.canvas.H}|s${params.bg.blurSigma}|b${params.bg.brightness}|sat${params.bg.saturation}|d${params.bg.darken}|g${params.bg.grainOpacity}`
      : `s|${layout.canvas.W}x${layout.canvas.H}|c${params.bg.color}`;
    // File identity is required only for frosted bg (the photo IS the bg);
    // solid frames don't need it, but mixing keys is harmless. Rotation +
    // crop are mixed in so changing either invalidates the right cache slot
    // — otherwise the rotated/cropped fg would float over a stale bg.
    const cropTag = crop
      ? `c${(crop.x || 0).toFixed(3)},${(crop.y || 0).toFixed(3)},${(crop.w || 1).toFixed(3)},${(crop.h || 1).toFixed(3)}`
      : 'c0';
    // Round rotation to 0.1° so float-y slider values don't shard the
    // cache across imperceptibly-different angles.
    const rotTag = 'r' + (rot ? Number(rot).toFixed(1) : '0');
    return k + '|' + rotTag + '|' + cropTag + '|' + (file ? (file.name + ':' + file.size + ':' + file.lastModified) : 'na');
  }

  function bgCacheTouch(key, entry) {
    bgCache.delete(key);
    bgCache.set(key, entry);
    while (bgCache.size > BG_CACHE_MAX) {
      const oldestKey = bgCache.keys().next().value;
      const oldest = bgCache.get(oldestKey);
      bgCache.delete(oldestKey);
      if (oldest && oldest.bitmap && oldest.bitmap.close) oldest.bitmap.close();
    }
  }

  // Pre-generated grain tile: 256×256 noise rasterized once at first use, then
  // tiled via createPattern. Replaces a 1M+ iteration Math.random loop that
  // ran on every preview render. Visual difference is imperceptible (the
  // human eye doesn't notice 256-px noise repetition under a heavy blur).
  let grainTile = null;
  function ensureGrainTile() {
    if (grainTile) return grainTile;
    const TILE = 256;
    const c = R.newCanvas(TILE, TILE);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(TILE, TILE);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = 180 + ((Math.random() * 40) | 0);
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    grainTile = c;
    return c;
  }

  // User-supplied signature + background image caches. Keyed by dataURL so a
  // re-upload of the same file (identical bytes → identical dataURL) reuses
  // the decoded bitmap. Capped at 3 entries each since we only support one
  // active signature / bg at a time — extra entries appear when the user
  // swaps the active image live.
  const customLogoCache = new Map();
  const customBgCache = new Map();
  const CUSTOM_LOGO_CACHE_MAX = 3;
  const CUSTOM_BG_CACHE_MAX = 3;

  // Generic dataURL → ImageBitmap (or HTMLImageElement fallback for
  // dimension-less SVGs). Two named caches share this body — signature
  // and background — so the same dataURL doesn't get decoded twice if the
  // user happens to re-use the file.
  async function decodeDataUrlToBitmap(dataURL, cache, cap) {
    if (!dataURL) return null;
    const hit = cache.get(dataURL);
    if (hit) return hit;
    const p = (async () => {
      // Prefer createImageBitmap (off-thread, returns a true ImageBitmap), but
      // Chrome rejects SVG blobs that lack explicit width/height attrs even
      // when a viewBox is present. HTMLImageElement is more lenient — it will
      // raster the SVG at its viewBox's intrinsic size. Both objects work
      // equally well as drawImage sources.
      try {
        const blob = await fetch(dataURL).then((r) => r.blob());
        return await createImageBitmap(blob);
      } catch (cibErr) {
        try {
          return await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = (e) => reject(e);
            img.src = dataURL;
          });
        } catch (imgErr) {
          console.warn('[customLogo] decode failed', cibErr, imgErr);
          return null;
        }
      }
    })();
    cache.set(dataURL, p);
    while (cache.size > cap) {
      const oldestKey = cache.keys().next().value;
      const oldest = cache.get(oldestKey);
      cache.delete(oldestKey);
      try {
        const bm = await oldest;
        if (bm && bm.close) bm.close();
      } catch { /* never resolved → nothing to close */ }
    }
    return p;
  }

  function decodeCustomLogo(dataURL) {
    return decodeDataUrlToBitmap(dataURL, customLogoCache, CUSTOM_LOGO_CACHE_MAX);
  }
  function decodeCustomBg(dataURL) {
    return decodeDataUrlToBitmap(dataURL, customBgCache, CUSTOM_BG_CACHE_MAX);
  }

  function drawGrain(ctx, W, H, opacity, scale) {
    if (opacity <= 0) return;
    const tile = ensureGrainTile();
    const pattern = ctx.createPattern(tile, 'repeat');
    if (!pattern) return;
    // Below the at-rest preview scale (lights-down 0.2× drag frames) the
    // canvas-px tile would upscale into visibly coarser specks than the
    // 0.5× rest frame shows — compensate so drag and rest grain match.
    // At ≥ PREVIEW_SCALE the tile renders as before (export look unchanged).
    if (scale && scale < PREVIEW_SCALE && pattern.setTransform) {
      try {
        pattern.setTransform(new DOMMatrix().scale(scale / PREVIEW_SCALE));
      } catch (_) { /* older engines: keep untransformed tile */ }
    }
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function clipRoundRect(ctx, x, y, w, h, r) {
    R.pathRoundRect(ctx, x, y, w, h, r);
    ctx.clip();
  }

  // Draw `bm` cover-fit into `cell`, applying CW rotation `rot` (any
  // angle in degrees) and crop `crop` ({x,y,w,h} normalized in post-
  // rotation [0..1]² of the rotated bbox). Cell is clipped to a rounded
  // rect of `radius`.
  //
  // Implementation: transform composition. We don't compute axis-aligned
  // bitmap source rects (which only worked for 90° multiples); instead we
  // set up a coordinate system on canvas where the crop rect's center is
  // at the cell center, scaled to cover-fit, then rotate, then drawImage
  // the bitmap centered at the (rotated) origin. This handles 0°, 90°,
  // and any angle in between with a single code path.
  function drawCellPhoto(ctx, cell, bm, rot, radius, crop, clipFn) {
    ctx.save();
    if (clipFn) {
      clipFn(ctx, cell.x, cell.y, cell.w, cell.h);
      ctx.clip();
    } else {
      clipRoundRect(ctx, cell.x, cell.y, cell.w, cell.h, radius);
    }
    drawRotatedCroppedSrc(ctx, bm, cell, rot, crop);
    ctx.restore();
  }

  // Shared between fg cells and the frosted bg pass. Both want "draw the
  // rotated+cropped bitmap, cover-fit into a destination rect" — so the
  // bg uses this with cell = full canvas, crop = the user's crop, rot =
  // the user's rotation.
  //
  // Crop coordinates are normalized in the inscribed safe area (the
  // largest rect inside the rotated bitmap that has no transparent
  // corners). At axis-aligned angles (0°/90°/180°/270°) the safe area
  // equals the full rotated bitmap, so this is the same as cropping
  // against the rotated bbox; at other angles the safe area shrinks
  // smoothly to inscribe the rotated content. Net effect: the visible
  // crop output is always free of transparent corners.
  function drawRotatedCroppedSrc(ctx, bm, dst, rot, crop, forBlur) {
    const rRad = ((Number(rot) || 0) % 360 + 360) % 360 * Math.PI / 180;
    const safe = R.inscribedSafeArea(bm, rot);
    const safeW = safe.w, safeH = safe.h;

    const cx = crop && crop.x != null ? crop.x : 0;
    const cy = crop && crop.y != null ? crop.y : 0;
    const cw = crop && crop.w > 0 ? crop.w : 1;
    const ch = crop && crop.h > 0 ? crop.h : 1;
    // Crop center offset from the safe area's center (which is the
    // rotated-frame origin = source center).
    const cropOffX = (cx + cw / 2 - 0.5) * safeW;
    const cropOffY = (cy + ch / 2 - 0.5) * safeH;
    const ratio = coverRatio(bm, dst, rot, crop);

    ctx.translate(dst.x + dst.w / 2, dst.y + dst.h / 2);
    ctx.scale(ratio, ratio);
    ctx.translate(-cropOffX, -cropOffY);
    ctx.rotate(rRad);
    R.drawSmall(ctx, bm, 0, 0, bm.width, bm.height, -bm.width / 2, -bm.height / 2, bm.width, bm.height, forBlur);
  }

  // How large one pixel of the photo gets when the crop covers all of dst.
  function coverRatio(bm, dst, rot, crop) {
    const safe = R.inscribedSafeArea(bm, rot);
    return Math.max(dst.w / (safe.w * (crop && crop.w > 0 ? crop.w : 1)), dst.h / (safe.h * (crop && crop.h > 0 ? crop.h : 1)));
  }

  // Chrome paints nothing at all when the paper and what the blur takes in on
  // both sides, max(W, H) + 2 * ceil(3 * sigma) + 2, are more than a texture of
  // the graphics chip holds. That is 16384 pixels on most, less on some, so
  // look at the middle of the paper instead of doing the sum. 4096 fits always.
  // (With a side over 16384 Chrome draws without the chip, and the blur works.)
  function filterDrewNothing(canvas, sigma) {
    const { width, height } = canvas;
    if (Math.max(width, height) + 6 * sigma < 4000) return false;
    const spot = R.newCanvas(1, 1).getContext('2d');
    spot.drawImage(canvas, width >> 1, height >> 1, 1, 1, 0, 0, 1, 1);
    return spot.getImageData(0, 0, 1, 1).data[3] === 0;
  }

  // What draw(ctx) paints on a W×H paper, as if ctx.filter were blur(sigma)
  // saturate() brightness(): for Safari, which has no ctx.filter, and for papers
  // too large for the filter. A wide blur leaves nothing fine, so it is made on
  // a small canvas and enlarged. One small pixel is 1, 2, 4 … pixels of the
  // photo (or 1/2, 1/4 …), which on the paper are `ratio` large: any other size
  // makes stripes out of a fine pattern, and no blur takes those away. Like the
  // filter it takes in what lies outside the paper, `pad` small pixels of it,
  // and fades where the picture ends.
  const SMALL_SIGMA = 2.5;   // the blur on the small canvas, in its own pixels: 2.5 to 5
  const STRIP = 1024;        // its rows: a narrow blur in a large export would need too much memory in one piece
  function drawWithoutFilter(ctx, W, H, { sigma, saturation, brightness }, ratio, draw) {
    if (!(sigma > 0)) sigma = 0;   // old links can hold any number
    const sharp = sigma < 1.5;
    const shrink = sharp ? 1
      : ratio * 2 ** Math.max(Math.floor(Math.log2(sigma / SMALL_SIGMA / ratio)), Math.round(Math.log2(1 / ratio)));
    // Shrinking and enlarging blur a little as well: (shrink / 2)² of variance.
    const smallSigma = sharp ? sigma : Math.sqrt(sigma * sigma - shrink * shrink / 4) / shrink;
    const pad = Math.ceil(3 * smallSigma) + 2;
    const w = Math.ceil(W / shrink) + 2 * pad, rows = Math.ceil(H / shrink);
    for (let row = 0; row < rows; row += STRIP) {
      const next = Math.min(rows, row + STRIP), h = next - row + 2 * pad;
      const small = R.newCanvas(w, h);
      const g = small.getContext('2d', { willReadFrequently: true });
      g.setTransform(1 / shrink, 0, 0, 1 / shrink, pad, pad - row);
      draw(g, !sharp);

      const img = g.getImageData(0, 0, w, h);
      blurPixels(img, smallSigma);
      colorPixels(img.data, saturation, brightness);
      g.putImageData(img, 0, 0);
      const top = Math.round(row * shrink);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, W, Math.round(next * shrink) - top);
      ctx.clip();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(small, -pad * shrink, (row - pad) * shrink, w * shrink, h * shrink);
      ctx.restore();
      small.width = 0;
    }
  }

  // Gaussian blur in place, first along the rows, then along the columns.
  // Leaves the colors multiplied by alpha, see colorPixels.
  function blurPixels({ data, width, height }, sigma) {
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255;
      if (a < 1) { data[i] *= a; data[i + 1] *= a; data[i + 2] *= a; }
    }
    const r = Math.ceil(3 * sigma);
    if (!r) return;
    const kernel = Float32Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
    const sum = kernel.reduce((a, b) => a + b);
    for (let i = 0; i <= 2 * r; i++) kernel[i] /= sum;

    const line = new Float32Array(4 * (Math.max(width, height) + 2 * r));   // with r empty pixels at both ends
    function pass(count, next, length, step) {
      for (let n = 0; n < count; n++) {
        const start = n * next, end = 4 * (r + length);
        for (let i = 4 * r, p = start; i < end; i += 4, p += step) {
          line[i] = data[p]; line[i + 1] = data[p + 1]; line[i + 2] = data[p + 2]; line[i + 3] = data[p + 3];
        }
        line.fill(0, end);
        for (let i = 0, p = start; i < 4 * length; i += 4, p += step) {
          let red = 0, green = 0, blue = 0, alpha = 0;
          for (let j = 0, q = i; j < kernel.length; j++, q += 4) {
            const f = kernel[j];
            red += f * line[q]; green += f * line[q + 1]; blue += f * line[q + 2]; alpha += f * line[q + 3];
          }
          data[p] = red; data[p + 1] = green; data[p + 2] = blue; data[p + 3] = alpha;
        }
      }
    }
    pass(height, 4 * width, width, 4);
    pass(width, 4, height, 4 * width);
  }

  // saturate() and brightness() as CSS defines them, on what blurPixels left.
  function colorPixels(data, s, b) {
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const full = 255 / data[i + 3];
      const red = data[i] * full, green = data[i + 1] * full, blue = data[i + 2] * full;
      const grey = (0.213 * red + 0.715 * green + 0.072 * blue) * (1 - s);
      data[i] = b * Math.min(255, Math.max(0, grey + s * red));
      data[i + 1] = b * Math.min(255, Math.max(0, grey + s * green));
      data[i + 2] = b * Math.min(255, Math.max(0, grey + s * blue));
    }
  }

  // How compose() gets its images on the page: decoded once and kept in the
  // caches above, so done() must not close them. An image that can't be decoded
  // is left out of the picture. worker.js has its own version.
  const pageIo = {
    svg: (svg, key) => svgToImage(svg, key).catch((err) => {
      console.warn('[render] caption / badge could not be decoded:', err);
      return null;
    }),
    seal: (customLogo) => decodeCustomLogo(customLogo.data),
    bg: (customBg) => decodeCustomBg(customBg.data),
    done() {}
  };

  // Core compose: draws the bg + foreground + caption on the given canvas
  // sized to layout.canvas.W × layout.canvas.H. Preview, single export and
  // batch export all end up here.
  async function compose(canvas, args, io) {
    const { bitmap, layout, params, captionSvg } = args;
    const W = layout.canvas.W, H = layout.canvas.H;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const rotForBg = ((Number(args.rotation) || 0) % 360 + 360) % 360;
    // Custom bg image: when present + frame is frosted, the user-supplied
    // image becomes the bg source instead of the photo itself. Decoded
    // lazily by decodeCustomBg (cached) so re-renders don't re-decode.
    const customBgBm = (params.bg.type === 'frosted' && args.customBg && args.customBg.data)
      ? await io.bg(args.customBg)
      : null;
    // ─── Background ──────────────────────────────────────────────────────
    // bg cache is bypassed entirely when customBg is set — caching the
    // composited bg per-dataURL would balloon memory and the blur compute
    // is GPU-cheap to redo. Self-bg (frosted from photo) keeps its cache.
    const bgKey = (args.cacheBg && !customBgBm) ? bgCacheKey(args.file, layout, params, rotForBg, args.crop) : null;
    const bgHit = bgKey ? bgCache.get(bgKey) : null;
    // While something is in hand each frame can have a background of its own, a
    // margin with paper that follows the photo, for example. These would push
    // the useful ones out, so only one that comes twice in a row is kept, and
    // in place of the last such one.
    const keepBg = bgKey && (!args.inHand || bgKey === bgKeyBefore);
    if (bgKey) bgKeyBefore = bgKey;
    if (bgHit) {
      bgCacheTouch(bgKey, bgHit);
      ctx.drawImage(bgHit.bitmap, 0, 0);
    } else if (params.bg.type === 'frosted') {
      const sigma = params.bg.blurSigma * layout.scale;
      const src = customBgBm || bitmap;
      // Custom bg ignores the user's rotation + crop — the bg image is
      // independent of the photo and shouldn't tilt or crop with it. The
      // self-bg path uses the same transform-composition helper as the fg
      // cells so 0°, 90°, or arbitrary angles all go through one code path.
      const paper = { x: 0, y: 0, w: W, h: H };
      const [turn, crop] = customBgBm ? [0, null] : [rotForBg, args.crop];
      const { saturation, brightness } = params.bg;
      if (hasFilter(ctx)) {
        ctx.save();
        ctx.filter = `blur(${sigma}px) saturate(${saturation}) brightness(${brightness})`;
        drawRotatedCroppedSrc(ctx, src, paper, turn, crop);
        ctx.restore();
      }
      if (!hasFilter(ctx) || filterDrewNothing(canvas, sigma)) {
        drawWithoutFilter(ctx, W, H, { sigma, saturation, brightness }, coverRatio(src, paper, turn, crop),
          (g, forBlur) => drawRotatedCroppedSrc(g, src, paper, turn, crop, forBlur));
      }
      if (params.bg.darken) {
        ctx.fillStyle = `rgba(0,0,0,${params.bg.darken})`;
        ctx.fillRect(0, 0, W, H);
      }
      drawGrain(ctx, W, H, params.bg.grainOpacity, layout.scale);
      if (customBgBm) io.done(customBgBm);
    } else {
      ctx.fillStyle = params.bg.color;
      ctx.fillRect(0, 0, W, H);
    }
    // Snapshot bg into the cache after rendering, so subsequent renders for
    // the same {file, dims, bg-params} skip the blur compute. We snapshot
    // BEFORE drawing fg/caption so the cached bitmap is bg-only.
    if (keepBg && !bgHit) {
      try {
        const snap = await createImageBitmap(canvas, 0, 0, W, H);
        if (args.inHand) {
          bgCache.get(bgKeyInHand)?.bitmap.close();
          bgCache.delete(bgKeyInHand);
          bgKeyInHand = bgKey;
        }
        bgCacheTouch(bgKey, { bitmap: snap, key: bgKey });
      } catch { /* createImageBitmap may fail on some Safari versions; skip cache */ }
    }

    // ─── Foreground silhouette path ──────────────────────────────────────
    // Frames can override the default rounded-rect clip with their own
    // path generator (`frame.clipPath(ctx, x, y, w, h, layout, args)`).
    // The override is used for: shadow casting (so the shadow tracks the
    // actual silhouette) and the photo clip in `drawCellPhoto` — so a
    // torn-paper frame produces a torn shadow + torn photo edge. (The seal
    // overlay is NOT clipped since 1.11.0 — it free-places over the whole
    // canvas, including the frame margin.)
    // Frameless mode skips every frame-chrome pass (shadow / clipPath /
    // decorate — caption + badge SVGs were never built); frame.fx and the
    // seal still run, they're the point of the mode.
    const clipFn = (!args.frameless && args.frame && typeof args.frame.clipPath === 'function')
      ? (ctx2, x, y, w, h) => args.frame.clipPath(ctx2, x, y, w, h, layout, args)
      : null;

    // ─── Foreground shadow ───────────────────────────────────────────────
    if (!args.frameless && params.shadow.opacity > 0) {
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${params.shadow.opacity})`;
      ctx.shadowBlur = params.shadow.blur * layout.scale;
      ctx.shadowOffsetY = params.shadow.offsetY * layout.scale;
      ctx.fillStyle = '#000';
      if (clipFn) clipFn(ctx, layout.fgLeft, layout.fgTop, layout.fgW, layout.fgH);
      else        R.pathRoundRect(ctx, layout.fgLeft, layout.fgTop, layout.fgW, layout.fgH, layout.radius);
      ctx.fill();
      ctx.restore();
    }

    // ─── Foreground (rounded photo, or N-cell collage) ───────────────────
    const rot = ((Number(args.rotation) || 0) % 360 + 360) % 360;
    const cells = R.collageCellRects(args.collage, layout);
    if (cells && Array.isArray(args.bitmaps) && args.bitmaps.length >= cells.length) {
      for (let i = 0; i < cells.length; i++) {
        if (!args.bitmaps[i]) continue;
        // Crop applies to the primary photo only — partner files have no
        // per-cell crop UI and cropping them with the primary's coords would
        // be nonsense.
        const cellCrop = (i === 0) ? args.crop : null;
        drawCellPhoto(ctx, cells[i], args.bitmaps[i], rot, layout.radius, cellCrop, clipFn);
      }
    } else {
      drawCellPhoto(ctx, {
        x: layout.fgLeft, y: layout.fgTop, w: layout.fgW, h: layout.fgH
      }, bitmap, rot, layout.radius, args.crop, clipFn);
    }

    // ─── Frame fx hook (pixel effects — e.g. halftone screening) ─────────
    // Runs on the composed foreground region AFTER the photo/collage cells
    // and BEFORE caption / top badge / decorate / seal, so text and stamps
    // stay crisp solid ink over the processed pixels. Hooks also run in the
    // export workers: OffscreenCanvas + ctx primitives only, no DOM.
    if (args.frame && typeof args.frame.fx === 'function') {
      ctx.save();
      try { args.frame.fx(ctx, layout, args); }
      catch (err) { console.warn('[render] frame.fx failed:', err); }
      ctx.restore();
    }

    // ─── Caption (SVG → Image → drawImage) ───────────────────────────────
    // Stash the rasterized caption on `args` so any frame.decorate hook
    // that paints destructively over the caption zone (slide-mount's
    // tile-pattern leather fill) can re-stamp the caption on top with
    // its own treatment. Non-destructive decorate hooks ignore it.
    const captionImg = captionSvg ? await io.svg(captionSvg, args.captionKey, W, H) : null;
    if (captionImg) ctx.drawImage(captionImg, 0, 0);
    args.captionImg = captionImg;

    // ─── Top-of-frame badge (cfg.topTemplate) ────────────────────────────
    // Painted BEFORE decorate so frames whose decorate hook already owns
    // the top padding (e.g., film-35's edge stamp) keep their identity if
    // a user happens to combine them — frame decoration wins visually.
    // Stash the rasterized bitmap on `args` for the same reason as
    // captionImg: a destructive decorate hook (slide-mount's leather
    // tile fill) can re-stamp it on top with its own treatment.
    const topBadgeImg = args.topBadgeSvg ? await io.svg(args.topBadgeSvg, null, W, H) : null;
    if (topBadgeImg) ctx.drawImage(topBadgeImg, 0, 0);
    args.topBadgeImg = topBadgeImg;

    // ─── Frame decorate hook (passe-partout, sprocket holes, etc.) ───────
    // Runs after caption so decorative elements draw on top of captions in
    // the rare overlap case (film-35 stamps cover caption corners), and
    // before signature so user signatures still sit at the very top.
    if (!args.frameless && args.frame && typeof args.frame.decorate === 'function') {
      ctx.save();
      try { args.frame.decorate(ctx, layout, args); }
      catch (err) { console.warn('[render] frame.decorate failed:', err); }
      ctx.restore();
    }
    if (captionImg) io.done(captionImg);
    if (topBadgeImg) io.done(topBadgeImg);

    // ─── Custom seal overlay (drawn last; free-placed over the WHOLE canvas —
    //     photo OR frame margin / border / caption — so NOT clipped to fg).
    //     Transform order: translate→rotate→flipH→draw-centered. save/restore
    //     resets globalCompositeOperation + alpha + transform (blend can't
    //     leak into later draws). ─
    if (args.customLogo && args.customLogo.data) {
      const bm = await io.seal(args.customLogo, layout);
      if (bm) {
        const bw = bm.naturalWidth  || bm.width;
        const bh = bm.naturalHeight || bm.height;
        const rect = R.customLogoRect(layout, args.customLogo, bw / bh);
        if (rect) {
          ctx.save();
          ctx.globalAlpha = rect.opacity;
          ctx.globalCompositeOperation = rect.blend;
          ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
          if (rect.rotation) ctx.rotate(rect.rotation * Math.PI / 180);
          if (rect.flipH) ctx.scale(-1, 1);
          R.drawSmall(ctx, bm, 0, 0, bw, bh, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
          ctx.restore();
        }
        io.done(bm);
      }
    }
  }

  function buildLayoutAndCaption(bitmap, cfg, normExif, opts) {
    const { frame, rot, frameless, layout } = R.buildLayout(bitmap, cfg,
      { normExif, ...(opts.quality ? { quality: opts.quality, maxPixels: opts.maxPixels } : { customScale: opts.customScale }) });
    const params = R.resolveRenderParams(frame, cfg);
    const effectiveTextStyle = layout.caption.placement === 'overlay' ? 'light' : frame.textStyle;
    // frame.noCaption (halftone): the frame renders no EXIF caption at all —
    // template / caption knobs are inert while it's active. Frameless skips
    // the caption for every frame. 'none': no field has anything to say.
    const captionSvg = (frameless || frame.noCaption || layout.caption.placement === 'none') ? null : R.buildCaptionSvg(normExif, layout, {
      template: cfg.template,
      textStyle: effectiveTextStyle,
      showFields: cfg.showFields,
      fontFaceCss: opts.fontFaceCss,
      logos: opts.logos
    });
    // Top badge (cfg.topTemplate): independent of caption template; sits
    // in the frame's top padding. textStyle is the frame's native style
    // (not the caption's overlay-forced 'light') because the badge lives
    // outside the photo. Frameless has no top padding — skip.
    const topBadgeSvg = frameless ? null : R.buildTopBadgeSvg(normExif, layout, {
      topTemplate: cfg.topTemplate,
      textStyle: frame.textStyle,
      fontFaceCss: opts.fontFaceCss,
      logos: opts.logos
    });
    // Cache only the preview path — full-resolution exports are ad-hoc and
    // rarely repeated, so caching them just wastes memory on multi-MB SVGs.
    const captionKey = (opts.cacheCaption && captionSvg)
      ? captionCacheKey({ normExif, layout, template: cfg.template, textStyle: effectiveTextStyle, showFields: cfg.showFields })
      : null;
    const validLayouts = ['h2', 'v2', 'h3', 'v3', '2x2'];
    const collage = (cfg.collage && validLayouts.indexOf(cfg.collage.layout) >= 0)
      ? { layout: cfg.collage.layout }
      : null;
    return {
      layout, params, captionSvg, captionKey, topBadgeSvg, frame, normExif,
      frameless,
      customLogo: cfg.customLogo || null,
      customBg: cfg.customBg || null,
      collage,
      rotation: rot,
      crop: cfg.crop || null
    };
  }

  // The picture has at least the pixels it is shown with, up to a short edge
  // of 1440. room: the CSS pixels it may take.
  function scaleFor(room, bitmap, cfg, normExif) {
    const { W, H } = R.buildLayout(bitmap, cfg, { customScale: PREVIEW_SCALE, normExif }).layout.canvas;
    return Math.min(1, PREVIEW_SCALE * Math.max(1, Math.min(room.width / W, room.height / H)));
  }

  // Preview entry point — draws to a canvas of the page. Uses a downsampled
  // ImageBitmap (long edge ≤ PREVIEW_MAX_EDGE) so blur + drawImage stay fast
  // even on multi-MB native originals. Resolves to the layout it drew.
  async function renderPreview(canvas, args) {
    const { file, cfg, normExif, logos, fontFaceCss } = args;
    if (!file) {
      canvas.width = 1; canvas.height = 1;
      return;
    }
    const [bitmap, partnerBms] = await loadPhotos(args, loadBitmap);
    // customScale override — a slider in hand passes a smaller value
    // (0.2-ish) so the canvas is ~1/6 the pixel area, drops render time
    // from ~50-80ms to ~10ms for smooth 60fps drag feedback. cfg values
    // are resolution-independent (crop normalized 0..1, padding in base-
    // 1440 px), so the same cfg produces the right geometry at any scale.
    const useScale = (args.customScale != null && isFinite(args.customScale))
      ? Math.max(0.05, Math.min(2, Number(args.customScale)))
      : args.room ? scaleFor(args.room, bitmap, cfg, normExif) : PREVIEW_SCALE;
    // transient: a side render (look previews) that must not push the main
    // preview's entries out of the small bg / caption caches.
    const built = buildLayoutAndCaption(bitmap, cfg, normExif, {
      customScale: useScale, fontFaceCss, logos, cacheCaption: !args.transient
    });
    const bitmaps = built.collage && partnerBms.length ? [bitmap, ...partnerBms] : null;
    await compose(canvas, { bitmap, bitmaps, file, cacheBg: !args.transient, inHand: args.inHand, ...built }, pageIo);
    return built.layout;
  }

  const CAPTION_MAX_EDGE = 320, CAPTION_MAX_RATIO = 22;
  // Only the text of a caption, small and cut to what it covers. False when it
  // is empty.
  // It is drawn as an image and not put into the page: every template brings a
  // <style>, whose class names would apply to the app too.
  async function renderCaption(canvas, { normExif, ...opts }) {
    const zone = { x: 200, y: 100, width: 1000, height: 150, rotation: 0, placement: 'bottom' };
    const W = zone.width + 2 * zone.x, H = zone.height + 2 * zone.y;   // room for text wider than its zone
    const img = await svgToImage(R.buildCaptionSvg(normExif, {
      W: zone.width, H: zone.height, scale: 1, outputPx: 0.6, textBaselineY: Math.round(zone.height / 2), caption: zone, canvas: { W, H }
    }, opts));
    const sheet = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const ctx = sheet.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, W, H);
    let left = W, right = -1, top = H, bottom = -1;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 8) continue;
      const x = (i >> 2) % W, y = Math.floor((i >> 2) / W);
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    if (right < 0) return false;
    // A long line is cut, or its letters would be too small to read.
    const whole = right - left + 1, h = bottom - top + 1, w = Math.min(whole, h * CAPTION_MAX_RATIO), k = Math.min(1, CAPTION_MAX_EDGE / w);
    canvas.width = Math.ceil(w * k);
    canvas.height = Math.ceil(h * k);
    const out = canvas.getContext('2d');
    out.imageSmoothingQuality = 'high';
    R.drawSmall(out, sheet, left, top, w, h, 0, 0, w * k, h * k);
    if (w < whole) {   // fades out where it goes on
      const fade = out.createLinearGradient(canvas.width * 0.85, 0, canvas.width, 0);
      fade.addColorStop(0, 'transparent');
      fade.addColorStop(1, '#000');
      out.globalCompositeOperation = 'destination-out';
      out.fillStyle = fade;
      out.fillRect(0, 0, canvas.width, canvas.height);
    }
    return true;
  }

  // Decoded photos → JPEG or PNG Blob. partnerBms: the other photos of a
  // collage, null where one is missing.
  async function renderBitmaps(bitmap, partnerBms, job, io) {
    const { cfg, normExif, logos, fontFaceCss, format } = job;
    const quality = job.quality || 'standard';
    const maxPixels = hasFilter(R.newCanvas(1, 1).getContext('2d')) ? 0 : SAFARI_MAX_PIXELS;
    const built = buildLayoutAndCaption(bitmap, cfg, normExif, { quality, maxPixels, fontFaceCss, logos });
    const bitmaps = built.collage && partnerBms.length ? [bitmap, ...partnerBms] : null;
    const { W, H } = built.layout.canvas;
    const canvas = R.newCanvas(W, H);
    await compose(canvas, { bitmap, bitmaps, ...built }, io);
    const type = format === 'png' ? 'image/png' : 'image/jpeg';
    const q = quality === 'original' ? 0.98 : quality === 'high' ? 0.95 : 0.92;
    if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality: q });
    return new Promise((resolve) => canvas.toBlob(resolve, type, q));
  }

  // Loads every photo of a job with load(file). A partner that is missing or
  // can't be decoded leaves its cell empty.
  function loadPhotos({ file, cfg, partnerFiles }, load) {
    const partners = cfg.collage ? partnerFiles || [] : [];
    return Promise.all([
      load(file),
      Promise.all(partners.map((f) => f ? load(f).catch(() => null) : null))
    ]);
  }

  // Full-size export, without EXIF (see ExifIO.reattachExif). Runs on the page
  // and in the export workers. The photos are decoded for this one picture: of a
  // phone's photo that is 100 MB and more.
  async function renderFinal(job, io = pageIo) {
    const opened = [];
    try {
      const [bitmap, partnerBms] = await loadPhotos(job, async (f) => {
        const bm = await createImageBitmap(f, { imageOrientation: 'from-image' });
        opened.push(bm);
        return bm;
      });
      return await renderBitmaps(bitmap, partnerBms, job, io);
    } finally {
      for (const bm of opened) bm.close();
    }
  }

  // Boot helper: fetch logos.json + fonts.css concurrently.
  async function loadAssets() {
    const [lj, fc] = await Promise.all([
      fetch('logos.json' + VERSION_QUERY).then((r) => r.json()),
      fetch('fonts.css' + VERSION_QUERY).then((r) => r.text())
    ]);
    return { logos: lj, fontFaceCss: fc };
  }

  self.ClientRender = {
    renderPreview, renderCaption, renderFinal, loadBitmap, forgetBitmaps, loadAssets, VERSION_QUERY
  };
})();
