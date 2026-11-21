/**
 * Trafficity visual layer (render-only): draws live red/green traffic-light heads on controlled
 * junctions and landscaped circular islands inside 3x3 roundabouts.
 */
import { tileToScreen, TILE_H } from '../iso.js';
import { getSignalPhase } from '../../simulation/trafficSignals.js';

/**
 * Draw traffic lights and roundabout center islands within the visible tile range.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game
 * @param {any} heights
 * @param {{x0:number,x1:number,y0:number,y1:number}} range
 */
export function drawTrafficControl(ctx, game, heights, range) {
  const state = game && game.state;
  if (!state || !state.map) return;
  const map = state.map;
  const W = map.width, H = map.height;
  const tick = state.tick || 0;
  const x0 = Math.max(0, range.x0), x1 = Math.min(W - 1, range.x1);
  const y0 = Math.max(0, range.y0), y1 = Math.min(H - 1, range.y1);

  ctx.save();
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * W + x];
      if (!t.trafficControl && !t.roundaboutIsland) continue;
      const h = heights && typeof heights.tileH === 'function' ? heights.tileH(x, y) : (t.height || 0);
      const p = tileToScreen(x, y, h);
      const cx = p.x, cy = p.y + TILE_H / 2;

      if (t.roundaboutIsland) {
        // Landscaped rotary center plaza
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 14, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#86efac';
        ctx.beginPath();
        ctx.ellipse(cx, cy - 1, 6, 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (t.trafficControl && t.trafficControl !== 'roundabout') {
        const sig = getSignalPhase(t, tick);
        const nsGreen = t.trafficControl === 'ns_priority' ? true : t.trafficControl === 'ew_priority' ? false : sig.nsGreen;
        const ewGreen = t.trafficControl === 'ew_priority' ? true : t.trafficControl === 'ns_priority' ? false : sig.ewGreen;
        // Compact signal post + N/S, E/W, and optional protected left-turn indicator lamps
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(cx - 1, cy - 12, 2, 10);
        ctx.fillStyle = nsGreen ? '#22c55e' : '#ef4444';
        ctx.beginPath();
        ctx.arc(cx - 3, cy - 11, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ewGreen ? '#22c55e' : '#ef4444';
        ctx.beginPath();
        ctx.arc(cx + 3, cy - 11, 2.3, 0, Math.PI * 2);
        ctx.fill();
        if (sig.nsLeftGreen || sig.ewLeftGreen) {
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(cx, cy - 15, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}
