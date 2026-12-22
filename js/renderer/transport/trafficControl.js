/**
 * Trafficity visual layer (render-only): draws live red/green traffic-light heads on controlled
 * junctions, yellow diagonal-hatched Keep-Clear junction boxes, spiral roundabout lane dividers,
 * and landscaped circular islands inside 3x3 roundabouts.
 */
import { tileToScreen, TILE_H } from '../core/iso.js';
import { getSignalPhase } from '../../simulation/transport/road/trafficSignals.js';

/**
 * Draw traffic lights, keep-clear junction boxes, spiral roundabout dividers,
 * and roundabout center islands within the visible tile range.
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
      if (!t.trafficControl && !t.roundaboutIsland && !t.keepClear && !t.spiralRoundabout) continue;
      const h = heights && typeof heights.tileH === 'function' ? heights.tileH(x, y) : (t.height || 0);
      const p = tileToScreen(x, y, h);
      const cx = p.x, cy = p.y + TILE_H / 2;

      if (t.keepClear === 1) {
        // Crisp yellow diagonal-hatched "Keep Clear" junction box inside the tile diamond
        const rx = 15, ry = 7.5;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry);
        ctx.lineTo(cx + rx, cy);
        ctx.lineTo(cx, cy + ry);
        ctx.lineTo(cx - rx, cy);
        ctx.closePath();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.clip();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let o = -12; o <= 12; o += 6) {
          ctx.moveTo(cx - rx + o, cy - ry);
          ctx.lineTo(cx + rx + o, cy + ry);
          ctx.moveTo(cx - rx + o, cy + ry);
          ctx.lineTo(cx + rx + o, cy - ry);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (t.spiralRoundabout === 1) {
        // Subtle white dashed circular lane-divider arcs for spiral/turbo roundabouts
        ctx.save();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        ctx.lineWidth = 1.25;
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.ellipse(cx, cy, 12, 6, 0, 0.15 * Math.PI, 1.35 * Math.PI);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(cx, cy, 8, 4, 0, 1.1 * Math.PI, 2.2 * Math.PI);
        ctx.stroke();
        ctx.restore();
      }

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
        const nsHalo = nsGreen ? 'rgba(34,197,94,0.24)' : 'rgba(239,68,68,0.24)';
        const ewHalo = ewGreen ? 'rgba(34,197,94,0.24)' : 'rgba(239,68,68,0.24)';

        // Faint 8x4px ground-splash tint on intersection asphalt
        ctx.fillStyle = (nsGreen || ewGreen) ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 4, 2, 0, 0, Math.PI * 2);
        ctx.fill();

        // Compact signal post
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(cx - 1, cy - 12, 2, 10);

        // Soft radial emissive halos (r = 6px) around active traffic signal lamps
        for (const [lx, ly, haloCol] of [[cx - 3, cy - 11, nsHalo], [cx + 3, cy - 11, ewHalo]]) {
          if (typeof ctx.createRadialGradient === 'function') {
            const grad = ctx.createRadialGradient(lx, ly, 0.5, lx, ly, 6);
            grad.addColorStop(0, haloCol);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = haloCol;
          }
          ctx.beginPath();
          ctx.arc(lx, ly, 6, 0, Math.PI * 2);
          ctx.fill();
        }

        // N/S, E/W, and optional protected left-turn indicator lamps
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
