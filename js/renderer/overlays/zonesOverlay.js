/**
 * R/C/I Zone Overlay Renderer (render-only; never mutates simulation state).
 * Renders translucent isometric diamonds, dashed colored borders, and subtle
 * centered R/C/I micro-labels on undeveloped zoned tiles within the visible range.
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H, TILE_H } from '../core/iso.js';

/** Visual styling for Residential (R), Commercial (C), and Industrial (I) zones. */
export const ZONE_COLORS = {
  R: { fill: 'rgba(34, 197, 94, 0.28)', stroke: '#16a34a', label: 'R' },
  C: { fill: 'rgba(56, 189, 248, 0.28)', stroke: '#0284c7', label: 'C' },
  I: { fill: 'rgba(245, 158, 11, 0.28)', stroke: '#d97706', label: 'I' },
};

/** Trace an isometric tile diamond centered at (cx, cy) scaled by `scale`. */
function traceDiamond(ctx, cx, cy, scale = 1) {
  const hw = HALF_W * scale;
  const hh = HALF_H * scale;
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
}

/**
 * Draw translucent R/C/I zone diamonds on undeveloped zoned tiles in `range`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights instance with `tileH(x, y)`
 * @param {{x0:number,x1:number,y0:number,y1:number}} [range]
 */
export function drawZonesOverlay(ctx, game, heights, range) {
  if (!ctx || !game) return;
  const state = game.state || game;
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles)) return;

  const W = map.width;
  const H = map.height;
  const r = range || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };

  const x0 = Math.max(0, r.x0 | 0);
  const x1 = Math.min(W - 1, r.x1 | 0);
  const y0 = Math.max(0, r.y0 | 0);
  const y1 = Math.min(H - 1, r.y1 | 0);
  if (x0 > x1 || y0 > y1) return;

  const hAt = (x, y) => (heights && typeof heights.tileH === 'function'
    ? heights.tileH(x, y)
    : (map.tiles[y * W + x]?.height || 0));

  const labelFontSize = Math.max(8, Math.round(TILE_H * 0.28));

  ctx.save();
  ctx.lineWidth = 1.25;
  ctx.font = `700 ${labelFontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      if (!tile || !tile.zone || tile.building) continue;
      const style = ZONE_COLORS[tile.zone];
      if (!style) continue;

      const c = tileToScreen(x, y, hAt(x, y));

      // Translucent isometric tile fill
      traceDiamond(ctx, c.x, c.y, 0.96);
      ctx.fillStyle = style.fill;
      ctx.fill();

      // Dashed colored border inset slightly for crisp district edges
      traceDiamond(ctx, c.x, c.y, 0.90);
      ctx.strokeStyle = style.stroke;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
      ctx.stroke();

      // Subtle centered R/C/I micro-label
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.fillStyle = style.stroke;
      ctx.fillText(style.label, c.x, c.y);
    }
  }

  ctx.restore();
}
