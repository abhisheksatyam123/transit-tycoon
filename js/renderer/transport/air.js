/**
 * Aircraft layer: drawn after the map pass so planes sit above everything. Each aircraft has a
 * ground shadow at its tile position and a body lifted by `alt * ALT_PX` world px.
 */
import { aircraftSprite, headingIndex, liveryIndex } from '../sprites/aircraft.js';
import { blit } from '../sprites/canvas.js';
import { packActive } from '../pack/state.js';
import { drawPackAircraft } from '../pack/vehicles.js';
import { MODEL_BY_ID } from '../../config/transport/vehicles.js';
import { vehicleStyle, vehicleArtReady } from '../canvasArt/vehicles/vehicleArt.js';
import { aircraftArtReady, vectorAircraftSprite } from '../canvasArt/vehicles/aircraftArt.js';
import { angleFromDir } from '../canvasArt/isoAngle.js';
import { getVehicleSprite, drawVehicleSprite } from './vehicleSprites.js';
import { HALF_W, HALF_H } from '../core/iso.js';

/** True for a helicopter model id. */
function isHeliModel(id) {
  const m = MODEL_BY_ID[id];
  return !!(m && m.helicopter);
}

/** World px of lift at full altitude (alt = 1). */
const ALT_PX = 46;

/** @type {Map<number, {x:number,y:number,h:number,ang:number}>} last screen-independent position per vehicle */
const prev = new Map();
/** @type {Map<number, {x:number,y:number,nx:number,ny:number}[]>} per-aircraft contrail buffer (max 10 points) */
const trails = new Map();
const MAX_TRAIL_POINTS = 10;

/**
 * Heading (`h` 0..7 and continuous `ang` in tile-space radians) for an aircraft from its
 * movement since the last frame; falls back to the segment's direction bit (E=0, S=2, W=4, N=6)
 * when stationary.
 * @param {any} s segment (x,y tile floats, dir bit, _vid)
 * @returns {{h:number, ang:number}}
 */
function airHeading(s) {
  const p = prev.get(s._vid);
  let h = null;
  let ang = null;
  if (p) {
    const dx = s.x - p.x, dy = s.y - p.y;
    if (dx * dx + dy * dy > 1e-8) {
      h = headingIndex(dx, dy);
      ang = Math.atan2(dy, dx);
    }
  }
  if (h === null) {
    if (p) {
      h = p.h;
      ang = p.ang;
    } else {
      h = s.dir === 2 ? 0 : s.dir === 4 ? 2 : s.dir === 8 ? 4 : s.dir === 1 ? 6 : 0;
      ang = angleFromDir(s.dir);
    }
  }
  if (p) { p.x = s.x; p.y = s.y; p.h = h; p.ang = ang; }
  else prev.set(s._vid, { x: s.x, y: s.y, h, ang });
  return { h, ang };
}

/** Forget aircraft that did not appear this frame (call with the live id set size check). */
export function pruneAir(seen) {
  if (prev.size > seen.size) {
    for (const id of prev.keys()) if (!seen.has(id)) prev.delete(id);
  }
  if (trails.size > seen.size) {
    for (const id of trails.keys()) if (!seen.has(id)) trails.delete(id);
  }
}

/**
 * Draw all aircraft. Segments carry `_vid`, `_model`, `_alt` (set by the renderer) and `dir`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any[]} segs
 * @param {(x:number,y:number)=>{x:number,y:number}} toScreen tile float -> world px (ground)
 * @param {number} selV selected vehicle id
 */
export function drawAircraftLayer(ctx, segs, toScreen, selV, opts = null) {
  segs.sort((a, b) => a.x + a.y - (b.x + b.y));
  const vec = vehicleStyle() === 'vector' && vehicleArtReady();
  const vecAir = vec && aircraftArtReady();
  const optEmissive = opts && Number.isFinite(Number(opts.emissiveStrength)) ? Number(opts.emissiveStrength) : 0;
  const tick = opts && Number.isFinite(Number(opts.tick)) ? Number(opts.tick) : 0;
  const hasLines = typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function';

  for (const s of segs) {
    const p = toScreen(s.x, s.y);
    const { h, ang } = airHeading(s);
    const alt = Math.max(0, Math.min(1, s._alt || 0));
    const liftY = p.y - alt * ALT_PX;
    const lv = liveryIndex(s._model, s._vid);
    const heli = isHeliModel(s._model);
    const emissiveStrength = s._emissiveStrength !== undefined ? Number(s._emissiveStrength) : optEmissive;

    const fx = Math.cos(ang);
    const fy = Math.sin(ang);
    const isoX = (fx - fy) * HALF_W;
    const isoY = (fx + fy) * HALF_H;
    const isoLen = Math.hypot(isoX, isoY) || 1;
    const ux = isoX / isoLen;
    const uy = isoY / isoLen;
    const nx = -uy;
    const ny = ux;

    // Dual-engine contrail ribbons for high-altitude jets (alt > 0.65)
    if (!heli && alt > 0.65 && s._vid != null) {
      let trail = trails.get(s._vid);
      if (!trail) {
        trail = [];
        trails.set(s._vid, trail);
      }
      const last = trail[trail.length - 1];
      if (!last || Math.hypot(p.x - last.x, liftY - last.y) >= 1.0) {
        trail.push({ x: p.x, y: liftY, nx, ny });
        if (trail.length > MAX_TRAIL_POINTS) trail.shift();
      }
      if (hasLines && trail.length >= 2) {
        ctx.save();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = 'rgba(240, 248, 255, 0.36)';
        for (let i = 1; i < trail.length; i++) {
          const a = trail[i - 1];
          const b = trail[i];
          const frac = i / (trail.length - 1);
          ctx.globalAlpha = 0.08 + 0.28 * frac;
          ctx.beginPath();
          ctx.moveTo(a.x + a.nx * 3.5, a.y + a.ny * 3.5);
          ctx.lineTo(b.x + b.nx * 3.5, b.y + b.ny * 3.5);
          ctx.moveTo(a.x - a.nx * 3.5, a.y - a.ny * 3.5);
          ctx.lineTo(b.x - b.nx * 3.5, b.y - b.ny * 3.5);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // ground shadow (fades as the aircraft climbs away)
    ctx.globalAlpha = 1 - alt * 0.6;
    blit(ctx, aircraftSprite(s._model, h, lv, true), p.x, p.y);
    ctx.globalAlpha = 1;
    if (s._vid === selV) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(p.x, liftY, 18, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // s._gc: group livery (renderer.js; undefined = default colours). Helicopters have no OpenGFX sprite in the atlas: always the procedural rotor model
    // vector style: the SVG aircraft model (16-angle smooth rotation) wins over the OpenGFX pack, falling back cleanly to aircraftSprite if null
    // A4c: SPRITE static 8-dir aircraft sprite (aircraft/<model>) when baked (the ground shadow above stays)
    const spriteAir = getVehicleSprite('aircraft', s._model, ang);
    if (spriteAir) {
      drawVehicleSprite(ctx, spriteAir, p.x, liftY);
    } else if (vec) {
      const sp = vecAir ? vectorAircraftSprite(s._model, h, s._gc || '#2563eb', ang) : null;
      blit(ctx, sp || aircraftSprite(s._model, h, lv, false, s._gc, true), p.x, liftY);
    } else if (!(packActive() && !heli && drawPackAircraft(ctx, s._model, h, p.x, liftY, s._gc))) {
      blit(ctx, aircraftSprite(s._model, h, lv, false, s._gc), p.x, liftY);
    }

    // Night wingtip navigation dots (red port / green starboard) + periodic white strobe pulse
    if (emissiveStrength > 0.35) {
      ctx.save();
      const wingSpan = heli ? 6 : 9;
      ctx.globalAlpha = Math.min(1, 0.55 + emissiveStrength * 0.45);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(p.x - nx * wingSpan, liftY - ny * wingSpan, 1.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(p.x + nx * wingSpan, liftY + ny * wingSpan, 1.35, 0, Math.PI * 2);
      ctx.fill();

      const strobeOn = (((tick + (s._vid || 0) * 5) % 24) + 24) % 24 < 3;
      if (strobeOn) {
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x - ux * 5, liftY - uy * 5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
