/**
 * Exact-paint chunk bands. A cached chunk canvas is mostly transparent (isometric diamonds inside a
 * rectangle). At build time its alpha channel is scanned once and split into horizontal bands of
 * BAND_PX canvas rows; each band keeps only the opaque columns it contains (+1 px seam margin).
 * A frame then draws just those bands, so the compositor never touches transparent pixels.
 */
export const BAND_PX = 32;

/**
 * @param {HTMLCanvasElement} canvas chunk raster
 * @param {number} ww world width of the chunk (for canvas px -> world units)
 * @param {number} wh world height of the chunk
 * @returns {{bands:{sx:number,sy:number,sw:number,sh:number,op:number}[], kx:number, ky:number, opaque:number}}
 */
export function buildBands(canvas, ww, wh) {
  const cw = canvas.width, ch = canvas.height;
  if (!cw || !ch) return { bands: [], kx: 0, ky: 0, opaque: 0 };
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const d = ctx.getImageData(0, 0, cw, ch).data;
  const bands = [];
  let opaque = 0;
  for (let y0 = 0; y0 < ch; y0 += BAND_PX) {
    const y1 = Math.min(ch, y0 + BAND_PX);
    let minx = cw, maxx = -1, op = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * cw * 4 + 3;
      for (let x = 0; x < cw; x++) {
        if (d[row + x * 4] !== 0) { op++; if (x < minx) minx = x; if (x > maxx) maxx = x; }
      }
    }
    if (op === 0) continue;
    const sx = Math.max(0, minx - 1), sx1 = Math.min(cw, maxx + 2);
    const sy = Math.max(0, y0 - 1), sy1 = Math.min(ch, y1 + 1);
    bands.push({ sx, sy, sw: sx1 - sx, sh: sy1 - sy, op });
    opaque += op;
  }
  return { bands, kx: ww / cw, ky: wh / ch, opaque };
}

/**
 * Draw a cached chunk's opaque bands, skipping bands outside `view`.
 * @param {CanvasRenderingContext2D} ctx world-space context (scale = pixelScale)
 * @param {{canvas:HTMLCanvasElement, wx:number, wy:number, paint:any}} rec
 * @param {{x0:number,y0:number,x1:number,y1:number}|null} view visible world rect (null = no culling)
 * @param {number} pixelScale device px per world unit (zoom * dpr)
 * @param {{n:number,px:number,op:number}|null} acc per-frame telemetry accumulator
 */
export function drawChunkBands(ctx, rec, view, pixelScale, acc) {
  const P = rec.paint;
  if (!P || !P.bands.length || !rec.canvas || !rec.canvas.width) return;
  const { kx, ky } = P;
  const z2 = pixelScale * pixelScale;
  for (const b of P.bands) {
    const dx = rec.wx + b.sx * kx, dy = rec.wy + b.sy * ky, dw = b.sw * kx, dh = b.sh * ky;
    let area = dw * dh, vis = 1;
    if (view) {
      const ix = Math.min(dx + dw, view.x1) - Math.max(dx, view.x0);
      const iy = Math.min(dy + dh, view.y1) - Math.max(dy, view.y0);
      if (ix <= 0 || iy <= 0) continue;
      area = ix * iy; vis = area / (dw * dh);
    }
    ctx.drawImage(rec.canvas, b.sx, b.sy, b.sw, b.sh, dx, dy, dw, dh);
    if (acc) { acc.n++; acc.px += area * z2; acc.op += b.op * vis; }
  }
}
