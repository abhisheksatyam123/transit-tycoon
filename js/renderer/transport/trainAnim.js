/**
 * Rich procedural locomotive animation & kinetic FX overlays (render-only; NO spinning wheels).
 *
 * Provides:
 *   - `classifyTrainTraction(v, model)`: resolves traction ('steam' | 'diesel' | 'electric' | 'maglev'),
 *     `isHighSpeed`, and `isMaglev` flags from vehicle/model metadata.
 *   - `computeTrainMotion(v, seg, frame, reduceMotion)`: computes per-frame body sway, engine
 *     vibration, maglev hover float, speed-scaled curve banking (<= 3 deg), and steam firebox glow.
 *   - `drawLocomotiveAnimOverlay(ctx, sx, sy, seg, motion, frame, elecActive)`: renders firebox
 *     ember pool, overhead pantograph arc flash, maglev under-hull levitation pulse, high-speed
 *     aerodynamic slipstream highlights, and subtle traction-tinted daytime forward headlight cone.
 */
import { MODEL_BY_ID } from '../../config/transport/vehicles.js';
import { HALF_W, HALF_H } from '../core/iso.js';
import { angleFromBit } from '../net/pose.js';

/** Maximum curve bank rotation in radians (3 degrees). */
const MAX_BANK_RAD = (3 * Math.PI) / 180;

/**
 * Classify a train's traction and high-speed capabilities from its vehicle record or model.
 * @param {any} v
 * @param {any} [model]
 * @returns {{traction:'steam'|'diesel'|'electric'|'maglev', isHighSpeed:boolean, isMaglev:boolean}}
 */
export function classifyTrainTraction(v, model = null) {
  const m = model || (v && v.modelId ? MODEL_BY_ID[v.modelId] : null);
  const idStr = String((v && v.modelId) || (m && m.id) || '');
  const nameStr = String((m && m.name) || '');

  const isMaglev = Boolean(
    (m && (m.railType === 3 || m.traction === 'maglev'))
    || /maglev|neural_maglev/i.test(idStr)
    || /maglev/i.test(nameStr)
  );

  const isHighSpeed = Boolean(
    isMaglev
    || /hst|shinkansen|bullet|bolt/i.test(idStr)
    || /hst|shinkansen|bullet/i.test(nameStr)
    || (m && m.kind === 'engine' && Number(m.speed) >= 200)
  );

  let traction = 'diesel';
  if (isMaglev) {
    traction = 'maglev';
  } else if (
    (m && (m.traction === 'electric' || m.electric))
    || (v && v.metroLine)
    || /electric|emu|shinkansen/i.test(nameStr)
    || /eng_volt|eng_spark|eng_heavy_freight|eng_metro_emu|eng_shinkansen/i.test(idStr)
  ) {
    traction = 'electric';
  } else if (
    /steam|choo/i.test(nameStr)
    || /puffer|comet|choo/i.test(idStr)
  ) {
    traction = 'steam';
  }

  return { traction, isHighSpeed, isMaglev };
}

/**
 * Compute per-frame render-only kinetic motion parameters for a train segment (NO wheel rotation).
 * Respects `reduceMotion` by zeroing sway, hover bob, and banking.
 *
 * @param {any} v vehicle state (read-only)
 * @param {any} seg segment record (read-only; reads `_run`, `_curv`)
 * @param {number} frame render frame counter
 * @param {boolean} [reduceMotion=false]
 * @returns {{dx:number, dy:number, bankRad:number, fireboxAlpha:number, hoverDy:number, traction:string, isHighSpeed:boolean, isMaglev:boolean}}
 */
export function computeTrainMotion(v, seg, frame, reduceMotion = false) {
  const { traction, isHighSpeed, isMaglev } = classifyTrainTraction(v);
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const speed = Math.max(0, Number(v && v.speed) || 0);
  const running = Boolean((seg && seg._run) || (v && v.state === 'running'));
  const moving = running && speed > 0.002;

  if (reduceMotion) {
    const fireboxAlpha = traction === 'steam' ? (running ? 0.45 : 0.22) : 0;
    return {
      dx: 0,
      dy: 0,
      bankRad: 0,
      fireboxAlpha,
      hoverDy: 0,
      traction,
      isHighSpeed,
      isMaglev,
      reduceMotion: true,
    };
  }

  let dx = 0;
  let dy = 0;
  let hoverDy = 0;
  let fireboxAlpha = 0;
  const speedNorm = Math.min(1, speed / 0.24);

  if (traction === 'steam') {
    // Speed-scaled rhythmic chuff cadence sway (<= 0.45px y, <= 0.35px x)
    const chuffPhase = f * (0.14 + Math.min(0.42, speed * 2.2)) + vid * 1.7;
    if (moving) {
      const amp = 0.4 + 0.6 * speedNorm;
      dy = Math.sin(chuffPhase * 2) * 0.45 * amp;
      dx = Math.sin(chuffPhase) * 0.35 * amp;
    }
    if (running) {
      const flicker = 0.5 + 0.5 * Math.sin(f * 0.31 + vid * 2.3) * (0.7 + 0.3 * Math.cos(f * 0.17 + vid));
      fireboxAlpha = 0.35 + 0.30 * flicker; // 0.35..0.65
    } else {
      fireboxAlpha = 0.22;
    }
  } else if (traction === 'diesel') {
    // Subtle low-amplitude engine vibration (<= 0.25px y)
    if (running) {
      dy = Math.sin(f * 0.85 + vid * 1.3) * (moving ? 0.25 : 0.12);
    }
  } else if (isMaglev) {
    // Smooth sinusoidal electromagnetic hover float (zero wheels)
    hoverDy = Math.sin(f * 0.14 + vid) * 1.1;
  }

  // Smooth speed-scaled curve banking (clamped to <= 3 degrees; stronger tilt for HST / Maglev)
  const curv = Number(seg && seg._curv) || 0;
  let bankRad = 0;
  if (moving && curv !== 0) {
    const tiltGain = isMaglev ? 0.44 : isHighSpeed ? 0.38 : 0.24;
    const rawBank = curv * tiltGain * Math.min(1, speed / 0.14);
    bankRad = Math.max(-MAX_BANK_RAD, Math.min(MAX_BANK_RAD, rawBank));
  }

  return {
    dx,
    dy,
    bankRad,
    fireboxAlpha,
    hoverDy,
    traction,
    isHighSpeed,
    isMaglev,
    reduceMotion: false,
  };
}

/**
 * Draw crisp per-frame kinetic overlays around/over the lead locomotive sprite (NO spinning wheels).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx locomotive anchor screen x (already offset by motion dx)
 * @param {number} sy locomotive anchor screen y (already offset by motion dy + hoverDy)
 * @param {any} seg segment record
 * @param {{dx:number,dy:number,bankRad:number,fireboxAlpha:number,hoverDy:number,traction:string,isHighSpeed:boolean,isMaglev:boolean}} motion
 * @param {number} frame render frame counter
 * @param {boolean} [elecActive=false] whether the tile has overhead catenary
 */
export function drawLocomotiveAnimOverlay(ctx, sx, sy, seg, motion, frame, elecActive = false, reduceMotion = Boolean(motion && motion.reduceMotion)) {
  if (!ctx || !seg || !motion) return;
  const rm = Boolean(reduceMotion || (motion && motion.reduceMotion));
  const v = seg._info;
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const speed = Math.max(0, Number(v && v.speed) || 0);
  const running = Boolean(seg._run || (v && v.state === 'running'));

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

  ctx.save();

  // 1. Steam: warm glowing firebox ember pool beneath the boiler/cab
  if (motion.traction === 'steam' && motion.fireboxAlpha > 0.01) {
    const ex = sx - ux * 2.2;
    const ey = sy + 1.2 - uy * 2.2;
    const alpha = Math.max(0, Math.min(1, motion.fireboxAlpha));
    if (typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(ex, ey, 0.5, ex, ey, 7.5);
      grad.addColorStop(0, `rgba(254, 215, 170, ${(alpha * 0.85).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(251, 146, 60, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 7.5, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(251, 146, 60, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 6.2, 3.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Electric: intermittent crisp blue-white pantograph contact arc flash at wire height (sy - 13)
  if (!rm && motion.traction === 'electric' && elecActive && running && speed > 0.01) {
    const hash = ((f * 37 + vid * 97) & 31);
    const flashOn = hash < 3 || (speed > 0.12 && hash === 16);
    if (flashOn) {
      const ax = sx;
      const ay = sy - 13;
      const pulse = hash === 1 ? 1.0 : 0.72;
      ctx.globalAlpha = 0.45 * pulse;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(ax, ay, 5.2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.95 * pulse;
      ctx.fillStyle = '#f0f9ff';
      ctx.beginPath();
      ctx.arc(ax, ay, 2.0 * pulse, 0, Math.PI * 2);
      ctx.fill();

      if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
        ctx.globalAlpha = 0.85 * pulse;
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(ax - 4.2, ay - 1.5);
        ctx.lineTo(ax + 4.2, ay + 1.5);
        ctx.moveTo(ax - 2.0, ay + 3.2);
        ctx.lineTo(ax + 2.0, ay - 3.2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  // 3. Maglev: glowing cyan/violet electromagnetic levitation under-hull pulse (#22d3ee -> #8b5cf6)
  if (motion.isMaglev) {
    const pulse = rm ? 0.35 : (0.5 + 0.5 * Math.sin(f * 0.22 + vid));
    const gx = sx;
    const gy = sy + 2.6;
    const isoAng = Math.atan2(uy, ux);
    const rx = 10.5 + pulse * 2.2;
    const ry = 3.2 + pulse * 0.8;

    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(isoAng);
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(-rx, 0, rx, 0);
      grad.addColorStop(0, `rgba(139, 92, 246, ${(0.22 + 0.16 * pulse).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(34, 211, 238, ${(0.42 + 0.22 * pulse).toFixed(3)})`);
      grad.addColorStop(1, `rgba(139, 92, 246, ${(0.22 + 0.16 * pulse).toFixed(3)})`);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = `rgba(34, 211, 238, ${(0.35 + 0.2 * pulse).toFixed(3)})`;
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(34, 211, 238, ${(0.30 + 0.25 * pulse).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.55, ry * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 4. High-Speed / Maglev: subtle twin aerodynamic slipstream highlights flanking the fuselage at cruise
  if ((motion.isMaglev || motion.isHighSpeed) && running && speed > 0.12) {
    if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
      const cruiseAlpha = Math.min(0.28, 0.12 + (speed - 0.12) * 0.9);
      ctx.strokeStyle = motion.isMaglev
        ? `rgba(165, 243, 252, ${cruiseAlpha.toFixed(3)})`
        : `rgba(224, 242, 254, ${cruiseAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.0;
      const lat = 5.0;
      for (const side of [-1, 1]) {
        const ox = sx + nx * lat * side;
        const oy = sy - 3.0 + ny * lat * side;
        ctx.beginPath();
        ctx.moveTo(ox + ux * 5.5, oy + uy * 5.5);
        ctx.lineTo(ox - ux * 10.5, oy - uy * 10.5);
        ctx.stroke();
      }
    }
  }

  // 5. Dynamic Forward Headlight Cone (subtle daytime/dusk beam; stronger in colorGradePass.js at night)
  if (running && speed > 0.005) {
    const rgb = motion.isMaglev
      ? [56, 189, 248]
      : (motion.traction === 'electric' || motion.isHighSpeed)
        ? [224, 242, 254]
        : [251, 191, 36];
    const baseAlpha = motion.isMaglev ? 0.20 : motion.traction === 'electric' ? 0.17 : 0.16;
    const ox = sx + ux * 7.5;
    const oy = sy - 1.6 + uy * 7.5;
    const reach = motion.isHighSpeed ? 26 : 21;
    const ex = ox + ux * reach;
    const ey = oy + uy * reach;
    const w0 = 1.8;
    const w1 = motion.isHighSpeed ? 7.8 : 6.6;

    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(ox, oy, ex, ey);
      grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${baseAlpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(baseAlpha * 0.38).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(baseAlpha * 0.45).toFixed(3)})`;
    }
    ctx.beginPath();
    ctx.moveTo(ox + nx * w0, oy + ny * w0);
    ctx.lineTo(ex + nx * w1, ey + ny * w1);
    ctx.lineTo(ex - nx * w1, ey - ny * w1);
    ctx.lineTo(ox - nx * w0, oy - ny * w0);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw a grounded SE-offset contact shadow ellipse beneath a rail/maglev segment
 * BEFORE applying vertical hover/sway translation (`hoverDy` / `dy`), so Maglev
 * levitation float and steam sway read cleanly against the track/guideway.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx un-translated ground anchor screen x
 * @param {number} sy un-translated ground anchor screen y
 * @param {any} seg segment record
 * @param {{isMaglev?:boolean, hoverDy?:number}|null} [motion]
 */
export function drawRailContactShadow(ctx, sx, sy, seg, motion = null) {
  if (!ctx) return;
  const ang = seg && seg.ang !== undefined ? seg.ang : angleFromBit((seg && seg.dir) || 2);
  const fx = Math.cos(ang);
  const fy = Math.sin(ang);
  const isoX = (fx - fy) * HALF_W;
  const isoY = (fx + fy) * HALF_H;
  const isoAng = Math.atan2(isoY, isoX);
  const isMaglev = Boolean(motion && motion.isMaglev);
  const hoverLift = isMaglev ? Math.max(0, -(Number(motion && motion.hoverDy) || 0)) : 0;
  const rx = (isMaglev ? 11.2 : 10.5) + hoverLift * 0.35;
  const ry = (isMaglev ? 4.2 : 3.9) + hoverLift * 0.15;

  ctx.save();
  ctx.fillStyle = 'rgba(12, 11, 10, 0.26)';
  if (typeof ctx.ellipse === 'function') {
    ctx.beginPath();
    ctx.ellipse(sx + 1, sy + 2, rx, ry, isoAng, 0, Math.PI * 2);
    ctx.fill();
  } else if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(sx + 1 - rx, sy + 2 - ry, rx * 2, ry * 2);
  }
  ctx.restore();
}
