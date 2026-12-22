/**
 * Live maritime motion & nautical FX overlays for ships (render-only, deterministic, no RNG).
 *
 * Provides:
 *   - `computeShipMotion(v, seg, frame, reduceMotion)`: deterministic buoyancy heave (±1.2px)
 *     and subtle roll (±0.025 rad), both zeroed when `reduceMotion` is true.
 *   - `drawShipAnimOverlay(ctx, sx, sy, seg, motion, frame, emissive, pass)`: renders soft
 *     waterline contact shadow, animated bow V-wake chevrons & stern foam ribbons oriented
 *     along isometric heading (ux, uy) when moving, and night navigation lights (port #ef4444,
 *     starboard #22c55e, masthead #f8fafc, warm wheelhouse glow #f2b24c) when emissive > 0.35.
 */
import { HALF_W, HALF_H } from '../core/iso.js';
import { angleFromBit } from '../net/pose.js';

/** Maximum buoyancy heave amplitude in screen pixels. */
const MAX_HEAVE_PX = 1.2;
/** Maximum roll oscillation amplitude in radians. */
const MAX_ROLL_RAD = 0.025;

/**
 * Compute deterministic per-frame maritime buoyancy heave and roll for a ship segment.
 * Respects `reduceMotion` by zeroing both heave and roll.
 *
 * @param {any} v vehicle state (read-only)
 * @param {any} seg segment record (read-only)
 * @param {number} frame render frame counter
 * @param {boolean} [reduceMotion=false]
 * @returns {{heaveDy:number, rollRad:number, moving:boolean, speed:number, wakePhase:number, reduceMotion:boolean}}
 */
export function computeShipMotion(v, seg, frame, reduceMotion = false) {
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const speed = Math.max(0, Number(v && v.speed) || 0);
  const running = Boolean((seg && seg._run) || (v && v.state === 'running'));
  const moving = running && speed > 0.002;

  if (reduceMotion) {
    return {
      heaveDy: 0,
      rollRad: 0,
      moving,
      speed,
      wakePhase: 0,
      reduceMotion: true,
    };
  }

  // Deterministic buoyancy heave (±1.2px) and subtle roll (±0.025 rad)
  const heaveDy = Math.sin(f * 0.085 + vid * 1.9) * MAX_HEAVE_PX;
  const rollRad = Math.sin(f * 0.062 + vid * 2.7 + 0.9) * MAX_ROLL_RAD;
  const wakePhase = (f * 0.06 + (vid % 17) * 0.19) % 1;

  return {
    heaveDy,
    rollRad,
    moving,
    speed,
    wakePhase,
    reduceMotion: false,
  };
}

/**
 * Draw a small circular light dot with minimal Canvas2D mock fallback.
 */
function drawNavDot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  if (typeof ctx.arc === 'function') {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/**
 * Draw live maritime overlays for a ship segment:
 *   - `pass === 'under'` (or `'all'`): soft waterline contact shadow, animated bow V-wake chevrons,
 *     and stern foam ribbons oriented along isometric heading `(ux, uy)` when moving.
 *   - `pass === 'over'` (or `'all'`): night navigation lights (`emissive > 0.35`): port `#ef4444`,
 *     starboard `#22c55e`, masthead `#f8fafc`, and warm wheelhouse glow `#f2b24c`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx
 * @param {number} sy
 * @param {any} seg
 * @param {{heaveDy:number,rollRad:number,moving:boolean,speed:number,wakePhase:number,reduceMotion?:boolean}} motion
 * @param {number} frame
 * @param {number} [emissive=0]
 * @param {'all'|'under'|'over'} [pass='all']
 */
export function drawShipAnimOverlay(ctx, sx, sy, seg, motion, frame, emissive = 0, pass = 'all') {
  if (!ctx || !seg || !motion) return;
  const em = Number.isFinite(Number(emissive)) ? Math.max(0, Math.min(1, Number(emissive))) : 0;
  const isNight = em > 0.35;
  const rm = Boolean(motion.reduceMotion);
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(seg._info && seg._info.id) || 0;

  const ang = seg.ang !== undefined ? seg.ang : angleFromBit(seg.dir || 2);
  const fx = Math.cos(ang);
  const fy = Math.sin(ang);
  const isoX = (fx - fy) * HALF_W;
  const isoY = (fx + fy) * HALF_H;
  const isoLen = Math.hypot(isoX, isoY) || 1;
  const ux = isoX / isoLen;
  const uy = isoY / isoLen;
  const nx = -uy;
  const ny = ux;
  const isoAng = Math.atan2(uy, ux);

  const hasPath = typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function';

  ctx.save();

  if (pass === 'all' || pass === 'under') {
    // 1. Soft waterline contact shadow beneath the hull
    if (typeof ctx.ellipse === 'function') {
      ctx.fillStyle = isNight ? 'rgba(6, 14, 24, 0.32)' : 'rgba(8, 22, 34, 0.24)';
      ctx.beginPath();
      ctx.ellipse(sx + 1, sy + 2.5, 13.5, 5.2, isoAng, 0, Math.PI * 2);
      ctx.fill();
    } else if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = isNight ? 'rgba(6, 14, 24, 0.32)' : 'rgba(8, 22, 34, 0.24)';
      ctx.fillRect(sx - 10, sy, 20, 5);
    }

    // 2. Animated bow V-wake chevrons & stern foam ribbons when moving
    if (motion.moving && hasPath) {
      const wakeCol = isNight ? 'rgba(226, 240, 248, 0.20)' : 'rgba(226, 240, 248, 0.32)';
      const phase = rm ? 0.35 : ((motion.wakePhase ?? ((f * 0.06) % 1)) % 1);
      const bowX = sx + ux * 10.5;
      const bowY = sy + uy * 10.5 + 1.5;

      ctx.strokeStyle = wakeCol;
      ctx.lineCap = 'round';

      // Two trailing bow V-wake chevrons fanning backward from the bow
      for (let k = 0; k < 2; k++) {
        const t = (phase + k * 0.5) % 1;
        const back = 5 + t * 11;
        const spread = 4.2 + t * 5.8;
        const tipX = bowX - ux * (t * 3.5);
        const tipY = bowY - uy * (t * 3.5);
        ctx.lineWidth = k === 0 ? 1.2 : 0.9;
        ctx.beginPath();
        ctx.moveTo(tipX - ux * back + nx * spread, tipY - uy * back + ny * spread);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(tipX - ux * back - nx * spread, tipY - uy * back - ny * spread);
        ctx.stroke();
      }

      // Twin stern foam ribbons extending aft
      const sternX = sx - ux * 10.0;
      const sternY = sy - uy * 10.0 + 1.5;
      const ripple = rm ? 0 : Math.sin(f * 0.18 + vid) * 1.1;
      ctx.lineWidth = 1.05;
      for (const side of [-1, 1]) {
        const lat = side * 2.4;
        const ox = sternX + nx * lat;
        const oy = sternY + ny * lat;
        const midX = ox - ux * 6.5 + nx * (side * 0.9 + ripple * 0.35);
        const midY = oy - uy * 6.5 + ny * (side * 0.9 + ripple * 0.35);
        const endX = ox - ux * 13.5 + nx * (side * 2.2 - ripple * 0.45);
        const endY = oy - uy * 13.5 + ny * (side * 2.2 - ripple * 0.45);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(midX, midY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
      }
    }
  }

  if ((pass === 'all' || pass === 'over') && isNight) {
    // 3. Night navigation lights (port #ef4444, starboard #22c55e, masthead #f8fafc, wheelhouse #f2b24c)
    // Port (left, -n) & Starboard (right, +n) sidelights near forward-mid hull
    const sideBaseX = sx + ux * 4.0;
    const sideBaseY = sy + uy * 4.0 - 3.0;
    drawNavDot(ctx, sideBaseX - nx * 4.0, sideBaseY - ny * 4.0, 1.25, '#ef4444');
    drawNavDot(ctx, sideBaseX + nx * 4.0, sideBaseY + ny * 4.0, 1.25, '#22c55e');

    // Masthead white light elevated on the mast
    const mastX = sx - ux * 1.5;
    const mastY = sy - uy * 1.5 - 9.5;
    drawNavDot(ctx, mastX, mastY, 1.2, '#f8fafc');

    // Warm wheelhouse cabin glow
    const cabinX = sx - ux * 3.0;
    const cabinY = sy - uy * 3.0 - 5.2;
    drawNavDot(ctx, cabinX, cabinY, 1.8, '#f2b24c');
  }

  ctx.restore();
}
