/**
 * Split-Tone Atmospheric Grading & Warm Emissive Key-Light Canvas 2D Pass.
 *
 * Pure Canvas 2D (zero DOM, zero Math.random, zero external state mutation).
 * Implements:
 *   1. `drawWarmEmissivePools` — world-space additive (`lighter`) warm light pools
 *      for lit nation buildings (with deterministic tick flicker) and active running
 *      trains/road vehicles (directional forward headlamp pools + rear red tailglows),
 *      culled to the visible tile range.
 *   2. `drawTimeOfDayColorGrade` — screen-space 4-layer Marco Bucci split-tone pass
 *      (cool ambient multiply foundation, directional warm screen key light, neutral
 *      harmony glaze, and contextual edge vignette).
 */
import { tileToScreen, HALF_W, HALF_H } from '../iso.js';
import { NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';
import { drawParallelLightPolePools } from './lightPoles.js';

const HEADLAMP_RGB = [242, 212, 146];
const MAGLEV_BEAM_RGB = [125, 211, 252];
const HOUSE_LIGHT_RGB = [246, 196, 112];
const STATION_LIGHT_RGB = [250, 214, 136];
const GROUND_VEHICLE_KINDS = new Set(['train', 'road', 'bus', 'truck', 'tram', 'trolley']);

/** Most recent `emissiveStrength` observed from time-of-day grading (null if unset). */
let lastEmissiveStrength = null;

/** @returns {number|null} */
export function getLastEmissiveStrength() {
  return lastEmissiveStrength;
}

const DEFAULT_GRADE = {
  ambientRgb: [36, 52, 88],
  ambientAlpha: 0.22,
  keyLightRgb: [255, 206, 142],
  keyAlpha: 0.16,
  shadowRgb: [22, 30, 54],
  neutralWashRgb: [132, 134, 142],
  neutralWashAlpha: 0.05,
  vignetteAlpha: 0.24,
  keyAngleRad: Math.PI * 0.22,
  emissiveStrength: 0,
};

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function clampByte(value, minVal = 0) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return minVal;
  return n < minVal ? minVal : n > 255 ? 255 : n;
}

function rgbaCss(rgb, alpha, minChannel = 0) {
  const arr = Array.isArray(rgb) && rgb.length >= 3 ? rgb : [0, 0, 0];
  const r = clampByte(arr[0], minChannel);
  const g = clampByte(arr[1], minChannel);
  const b = clampByte(arr[2], minChannel);
  const a = +clamp01(alpha).toFixed(4);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function resolveRange(range, map) {
  const maxW = Math.max(0, (Number(map?.width) || 1) - 1);
  const maxH = Math.max(0, (Number(map?.height) || 1) - 1);
  if (!range) {
    return { x0: 0, x1: maxW, y0: 0, y1: maxH };
  }
  const rx0 = range.x0 !== undefined ? range.x0 : range.minX;
  const rx1 = range.x1 !== undefined ? range.x1 : range.maxX;
  const ry0 = range.y0 !== undefined ? range.y0 : range.minY;
  const ry1 = range.y1 !== undefined ? range.y1 : range.maxY;
  return {
    x0: Number.isFinite(rx0) ? rx0 : 0,
    x1: Number.isFinite(rx1) ? rx1 : maxW,
    y0: Number.isFinite(ry0) ? ry0 : 0,
    y1: Number.isFinite(ry1) ? ry1 : maxH,
  };
}

function heightAt(heights, map, x, y, kind = null) {
  const W = Number(map?.width) || 0;
  const H = Number(map?.height) || 0;
  if (W <= 0 || H <= 0) return 0;
  if (heights && typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(x, y, kind);
    return Number.isFinite(h) ? h : 0;
  }
  const ix = Math.max(0, Math.min(W - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(H - 1, Math.round(y)));
  if (heights) {
    if (typeof heights.centerH === 'function') {
      const h = heights.centerH(ix, iy);
      return Number.isFinite(h) ? h : 0;
    }
    if (typeof heights.tileH === 'function') {
      const h = heights.tileH(ix, iy);
      return Number.isFinite(h) ? h : 0;
    }
    if (typeof heights.length === 'number') {
      const h = heights[iy * W + ix];
      return Number.isFinite(h) ? h : 0;
    }
  }
  const tile = Array.isArray(map?.tiles) ? map.tiles[iy * W + ix] : null;
  const th = tile ? Number(tile.height) : 0;
  return Number.isFinite(th) ? th : 0;
}

function numericSeed(id, x, y) {
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  if (typeof id === 'string' && id.length > 0) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
      hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
    }
    return hash;
  }
  return (Math.round(x) * 31 + Math.round(y) * 17) | 0;
}

function isRunningGroundVehicle(v) {
  if (!v) return false;
  if (v.state !== undefined) {
    if (v.state !== 'running') return false;
  } else if (v.running === false || v.stopped || v.inDepot || v.crashed) {
    return false;
  }
  if (v.kind !== undefined && !GROUND_VEHICLE_KINDS.has(v.kind)) {
    return false;
  }
  return true;
}

function resolveVehicleHeading(v) {
  if (!v) return null;
  if (v.ang !== undefined && Number.isFinite(Number(v.ang))) {
    const a = Number(v.ang);
    return { fx: Math.cos(a), fy: Math.sin(a) };
  }
  if (v.dir !== undefined && Number.isFinite(Number(v.dir)) && Number(v.dir) > 0) {
    const bit = Number(v.dir) | 0;
    const dx = ((bit & 2) ? 1 : 0) - ((bit & 8) ? 1 : 0);
    const dy = ((bit & 4) ? 1 : 0) - ((bit & 1) ? 1 : 0);
    const len = Math.hypot(dx, dy);
    if (len > 0) return { fx: dx / len, fy: dy / len };
  }
  if (Array.isArray(v.path) && v.path.length >= 2) {
    const pi = Number.isInteger(v.pathIndex) ? Math.max(0, Math.min(v.path.length - 2, v.pathIndex)) : 0;
    const p0 = v.path[pi];
    const p1 = v.path[pi + 1];
    if (p0 && p1) {
      const dx = Number(p1.x) - Number(p0.x);
      const dy = Number(p1.y) - Number(p0.y);
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) return { fx: dx / len, fy: dy / len };
    }
  }
  if (Array.isArray(v.history) && v.history.length >= 2) {
    const h0 = v.history[0];
    const h1 = v.history[1];
    if (h0 && h1) {
      const dx = Number(h0.x) - Number(h1.x);
      const dy = Number(h0.y) - Number(h1.y);
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) return { fx: dx / len, fy: dy / len };
    }
  }
  return null;
}

function drawRadialLightPool(ctx, cx, cy, radius, rgb, alpha) {
  // Subtle diffused bloom: soft falloff so overlapping night lights never blow out to white
  const r = Math.max(2, Number(radius) || 0) * 1.25;
  const a = clamp01(alpha);
  if (a <= 0.001) return false;

  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, rgbaCss(rgb, a * 0.38));
    grad.addColorStop(0.28, rgbaCss(rgb, a * 0.20));
    grad.addColorStop(0.60, rgbaCss(rgb, a * 0.07));
    grad.addColorStop(1, rgbaCss(rgb, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    return true;
  }

  // Fallback for minimal mock contexts without createRadialGradient:
  // two layered translucent arcs (outer halo + warm core).
  ctx.fillStyle = rgbaCss(rgb, a * 0.18);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgbaCss(rgb, a * 0.34);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
  return true;
}

/**
 * Project a subtle, feathered headlight cone from the front of a vehicle onto the road or track.
 */
function drawHeadlightConePool(ctx, sx, sy, ux, uy, isTrain, rgb, alpha) {
  const a = clamp01(alpha);
  if (a <= 0.001) return false;

  const nx = -uy;
  const ny = ux;
  const fwdStart = isTrain ? 8 : 5.5;
  const reach = isTrain ? 34 : 24;
  const w0 = isTrain ? 2.2 : 1.5;
  const w1 = isTrain ? 10.5 : 7.2;

  const ox = sx + ux * fwdStart;
  const oy = sy - 1.5 + uy * fwdStart;
  const ex = ox + ux * reach;
  const ey = oy + uy * reach;
  const tipX = ox + ux * (reach * 1.12);
  const tipY = oy + uy * (reach * 1.12);

  if (typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(ox, oy, tipX, tipY);
    grad.addColorStop(0, rgbaCss(rgb, a * 0.56));
    grad.addColorStop(0.35, rgbaCss(rgb, a * 0.28));
    grad.addColorStop(0.72, rgbaCss(rgb, a * 0.09));
    grad.addColorStop(1, rgbaCss(rgb, 0));
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = rgbaCss(rgb, a * 0.24);
  }

  ctx.beginPath();
  ctx.moveTo(ox + nx * w0, oy + ny * w0);
  ctx.lineTo(ex + nx * w1, ey + ny * w1);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(tipX, tipY, ex - nx * w1, ey - ny * w1);
  } else {
    ctx.lineTo(ex - nx * w1, ey - ny * w1);
  }
  ctx.lineTo(ox - nx * w0, oy - ny * w0);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();
  return true;
}

/**
 * Draw world-space additive warm emissive key-light pools for visible lit nation
 * buildings and active running trains/road vehicles.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} state Simulation state containing `map`, `nationBuildings`, `vehicles`
 * @param {any} heights Heights helper, flat elevation array, or null
 * @param {{x0?:number,x1?:number,y0?:number,y1?:number,minX?:number,maxX?:number,minY?:number,maxY?:number}|null} range
 * @param {{emissiveStrength?:number}|null} grade
 * @param {(buildingId:string)=>{colorRgb:number[],radius:number,intensity:number,flicker?:number}|null} [getEmissiveProfileFn]
 * @param {number} [tick=0]
 * @returns {{poolsDrawn:number}}
 */
export function nightEmissiveFactor(hour) {
  if (hour === undefined || hour === null || !Number.isFinite(Number(hour))) return 1;
  const h = ((Number(hour) % 24) + 24) % 24;
  if (h >= 5.5 && h <= 18.5) return 0;
  if (h > 4.5 && h < 5.5) return 5.5 - h;
  if (h > 18.5 && h < 19.5) return h - 18.5;
  return 1;
}

export function drawWarmEmissivePools(ctx, state, heights, range, grade, getEmissiveProfileFn, tick = 0, opts = null) {
  if (grade && grade.emissiveStrength !== undefined && Number.isFinite(Number(grade.emissiveStrength))) {
    lastEmissiveStrength = clamp01(grade.emissiveStrength);
  }
  if (!ctx || !grade || !(Number(grade.emissiveStrength) > 0.05) || !state || !state.map) {
    return { poolsDrawn: 0 };
  }

  const nightFactor = nightEmissiveFactor(grade.hour);
  const emissiveStrength = clamp01(Number(grade.emissiveStrength) * nightFactor);
  if (!(emissiveStrength > 0.05)) {
    return { poolsDrawn: 0 };
  }
  const map = state.map;
  const bounds = resolveRange(range, map);
  const safeTick = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  let poolsDrawn = 0;

  ctx.save();
  try {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;

    // 1. Lit nation buildings inside visible range (centered on footprint centroid with ±4 culling padding)
    const buildings = state.nationBuildings;
    if (Array.isArray(buildings) && typeof getEmissiveProfileFn === 'function') {
      const padX0 = bounds.x0 - 4;
      const padX1 = bounds.x1 + 4;
      const padY0 = bounds.y0 - 4;
      const padY1 = bounds.y1 + 4;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b) continue;
        const bx = Number(b.x);
        const by = Number(b.y);
        if (!Number.isFinite(bx) || !Number.isFinite(by)) continue;

        const bid = b.buildingId || b.id || '';
        const fp =
          (Array.isArray(b.footprint) ? b.footprint : null) ||
          (bid && NATION_BUILDING_BY_ID[bid]?.footprint);
        const fw = Array.isArray(fp) && Number.isFinite(fp[0]) && fp[0] > 0 ? fp[0] : 1;
        const fh = Array.isArray(fp) && Number.isFinite(fp[1]) && fp[1] > 0 ? fp[1] : 1;
        const cx = bx + (fw - 1) * 0.5;
        const cy = by + (fh - 1) * 0.5;
        if (cx < padX0 || cx > padX1 || cy < padY0 || cy > padY1) continue;

        const profile = getEmissiveProfileFn(bid);
        if (!profile || !(Number(profile.intensity) > 0) || !(Number(profile.radius) > 0)) continue;

        const h = heightAt(heights, map, cx, cy);
        const p = tileToScreen(cx, cy, h);
        const flickerAmp = Number.isFinite(Number(profile.flicker)) ? Number(profile.flicker) : 0;
        const seed = numericSeed(b.id, bx, by);
        const flickerMult = 1 + Math.sin(safeTick * 0.23 + seed) * flickerAmp;
        const alpha = clamp01(emissiveStrength * Number(profile.intensity) * flickerMult * 0.42);
        const spanScale = 1 + ((fw + fh) * 0.5 - 1) * 0.25;
        const radius = Number(profile.radius) * spanScale * 0.85;

        if (drawRadialLightPool(ctx, p.x, p.y - 6, radius, profile.colorRgb, alpha)) {
          poolsDrawn++;
        }
      }
    }

    // 2. Active running trains and road vehicles inside visible range (headlight cones onto road/track)
    const leadSegments = opts && Array.isArray(opts.leadSegments) ? opts.leadSegments : null;
    if (leadSegments) {
      for (let i = 0; i < leadSegments.length; i++) {
        const ls = leadSegments[i];
        if (!ls) continue;
        const beamRgb = ls.isMaglev ? MAGLEV_BEAM_RGB : HEADLAMP_RGB;
        const coneAlpha = clamp01(emissiveStrength * (ls.isTrain ? 0.52 : 0.40));
        if (drawHeadlightConePool(ctx, ls.sx, ls.sy, ls.ux, ls.uy, ls.isTrain, beamRgb, coneAlpha)) {
          poolsDrawn++;
        }
      }
    } else {
      const vehicles = state.vehicles;
      if (Array.isArray(vehicles)) {
        const vPadX0 = bounds.x0 - 2;
        const vPadX1 = bounds.x1 + 2;
        const vPadY0 = bounds.y0 - 2;
        const vPadY1 = bounds.y1 + 2;
        const mapW = Number(map.width) || 0;
        const mapH = Number(map.height) || 0;
        const mapTiles = Array.isArray(map.tiles) ? map.tiles : null;
        const metroOverlay = Boolean(opts && opts.metroOverlay);
        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          if (!isRunningGroundVehicle(v)) continue;
          const vx = Number.isFinite(Number(v.x)) ? Number(v.x) : Number(v.tx);
          const vy = Number.isFinite(Number(v.y)) ? Number(v.y) : Number(v.ty);
          if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
          if (vx < vPadX0 || vx > vPadX1 || vy < vPadY0 || vy > vPadY1) continue;
          if (mapTiles && mapW > 0 && mapH > 0) {
            const tx = Math.round(vx);
            const ty = Math.round(vy);
            if (tx >= 0 && ty >= 0 && tx < mapW && ty < mapH) {
              const tile = mapTiles[ty * mapW + tx];
              if (tile && tile.tunnel && !(metroOverlay && v.metroLine)) continue;
            }
          }

          const layer = v.kind === 'train' ? 'rail' : (v.kind ? 'road' : null);
          const h = heightAt(heights, map, vx, vy, layer);
          const p = tileToScreen(vx, vy, h);
          const heading = resolveVehicleHeading(v);
          if (heading) {
            const isoX = (heading.fx - heading.fy) * HALF_W;
            const isoY = (heading.fx + heading.fy) * HALF_H;
            const isoLen = Math.hypot(isoX, isoY) || 1;
            const ux = isoX / isoLen;
            const uy = isoY / isoLen;
            const isTrain = v.kind === 'train';
            const isMaglev = isTrain && v.modelId && /maglev/i.test(v.modelId);
            const beamRgb = isMaglev ? MAGLEV_BEAM_RGB : HEADLAMP_RGB;
            const coneAlpha = clamp01(emissiveStrength * (isTrain ? 0.52 : 0.40));

            if (drawHeadlightConePool(ctx, p.x, p.y, ux, uy, isTrain, beamRgb, coneAlpha)) {
              poolsDrawn++;
            }
          } else {
            const radius = v.kind === 'train' ? 11 : 8;
            const alpha = clamp01(emissiveStrength * (v.kind === 'train' ? 0.32 : 0.24));
            if (drawRadialLightPool(ctx, p.x, p.y - 2, radius, HEADLAMP_RGB, alpha)) {
              poolsDrawn++;
            }
          }
        }
      }
    }

    // 3. Parallel road & rail light poles inside visible range
    poolsDrawn += drawParallelLightPolePools(ctx, map, heights, { x0: bounds.x0, x1: bounds.x1, y0: bounds.y0, y1: bounds.y1, pad: 2 }, emissiveStrength, drawRadialLightPool);

    // 4. Town houses, completed city buildings, stations & depots inside visible range
    const mapW = Number(map.width) || 0;
    const mapH = Number(map.height) || 0;
    const mapTiles = Array.isArray(map.tiles) ? map.tiles : null;
    if (mapTiles && mapW > 0 && mapH > 0) {
      const tx0 = Math.max(0, Math.floor(bounds.x0) - 2);
      const tx1 = Math.min(mapW - 1, Math.ceil(bounds.x1) + 2);
      const ty0 = Math.max(0, Math.floor(bounds.y0) - 2);
      const ty1 = Math.min(mapH - 1, Math.ceil(bounds.y1) + 2);
      for (let y = ty0; y <= ty1; y++) {
        const row = y * mapW;
        for (let x = tx0; x <= tx1; x++) {
          const tile = mapTiles[row + x];
          const b = tile && tile.building;
          if (!b) continue;
          if (b.type === 'house') {
            const seed = numericSeed(null, x, y);
            if ((seed % 3) !== 0) continue; // subtle neighborhood light variety (~33%)
            const h = heightAt(heights, map, x, y);
            const p = tileToScreen(x, y, h);
            const alpha = clamp01(emissiveStrength * (0.14 + 0.02 * Math.sin(safeTick * 0.11 + seed)));
            if (drawRadialLightPool(ctx, p.x, p.y - 6, 13, HOUSE_LIGHT_RGB, alpha)) poolsDrawn++;
          } else if (b.type === 'city' && b.anchor !== false && b.category !== 'park') {
            if (b.stage !== undefined && b.stage !== 3 && b.stage !== 'complete') continue;
            const bw = Math.max(1, Math.round(Number(b.w) || 1));
            const bh = Math.max(1, Math.round(Number(b.h) || 1));
            const cx = (b.originX !== undefined ? b.originX : x) + (bw - 1) * 0.5;
            const cy = (b.originY !== undefined ? b.originY : y) + (bh - 1) * 0.5;
            const h = heightAt(heights, map, cx, cy);
            const p = tileToScreen(cx, cy, h);
            const radius = 16 + Math.min(12, (bw + bh) * 2);
            if (drawRadialLightPool(ctx, p.x, p.y - 8, radius, HOUSE_LIGHT_RGB, clamp01(emissiveStrength * 0.18))) {
              poolsDrawn++;
            }
          } else if (b.type === 'station' || b.type === 'depot') {
            const h = heightAt(heights, map, x, y);
            const p = tileToScreen(x, y, h);
            if (drawRadialLightPool(ctx, p.x, p.y - 5, 15, STATION_LIGHT_RGB, clamp01(emissiveStrength * 0.20))) {
              poolsDrawn++;
            }
          }
        }
      }
    }
  } finally {
    ctx.restore();
  }

  return { poolsDrawn };
}

/**
 * Apply the screen-space 4-layer Marco Bucci split-tone atmospheric color grade:
 *   1. Cool Ambient Shadow Foundation (`multiply`, never crushes to pure black)
 *   2. Directional Warm Key Light (`screen`, linear gradient along `keyAngleRad`)
 *   3. Neutral Harmony Glaze (`source-over`, low-alpha unifying wash)
 *   4. Contextual Edge Vignette (`source-over`, radial edge framing in `shadowRgb`)
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   ambientRgb?: number[],
 *   ambientAlpha?: number,
 *   keyLightRgb?: number[],
 *   keyAlpha?: number,
 *   shadowRgb?: number[],
 *   neutralWashRgb?: number[],
 *   neutralWashAlpha?: number,
 *   vignetteAlpha?: number,
 *   keyAngleRad?: number,
 *   emissiveStrength?: number,
 * }|null} grade
 * @param {{width:number,height:number}|null} viewport
 * @returns {{applied:boolean,layers:number}}
 */
export function drawTimeOfDayColorGrade(ctx, grade, viewport) {
  if (grade && grade.emissiveStrength !== undefined && Number.isFinite(Number(grade.emissiveStrength))) {
    lastEmissiveStrength = clamp01(grade.emissiveStrength);
  }
  if (!ctx || !grade || !viewport) {
    return { applied: false, layers: 0 };
  }
  const w = Number(viewport.width);
  const h = Number(viewport.height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { applied: false, layers: 0 };
  }

  const ambientRgb = Array.isArray(grade.ambientRgb) ? grade.ambientRgb : DEFAULT_GRADE.ambientRgb;
  const ambientAlpha = Math.min(0.85, clamp01(grade.ambientAlpha !== undefined ? grade.ambientAlpha : DEFAULT_GRADE.ambientAlpha));
  const keyLightRgb = Array.isArray(grade.keyLightRgb) ? grade.keyLightRgb : DEFAULT_GRADE.keyLightRgb;
  const keyAlpha = clamp01(grade.keyAlpha !== undefined ? grade.keyAlpha : DEFAULT_GRADE.keyAlpha);
  const shadowRgb = Array.isArray(grade.shadowRgb) ? grade.shadowRgb : DEFAULT_GRADE.shadowRgb;
  const neutralWashRgb = Array.isArray(grade.neutralWashRgb) ? grade.neutralWashRgb : DEFAULT_GRADE.neutralWashRgb;
  const neutralWashAlpha = clamp01(grade.neutralWashAlpha !== undefined ? grade.neutralWashAlpha : DEFAULT_GRADE.neutralWashAlpha);
  const vignetteAlpha = clamp01(grade.vignetteAlpha !== undefined ? grade.vignetteAlpha : DEFAULT_GRADE.vignetteAlpha);
  const keyAngleRad = Number.isFinite(Number(grade.keyAngleRad)) ? Number(grade.keyAngleRad) : DEFAULT_GRADE.keyAngleRad;

  ctx.save();
  try {
    ctx.globalAlpha = 1;

    // Layer 1: Cool Ambient Shadow Foundation (multiply, floored above pure black)
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgbaCss(ambientRgb, ambientAlpha, 14);
    ctx.fillRect(0, 0, w, h);

    // Layer 2: Directional Warm Key Light (screen along keyAngleRad)
    ctx.globalCompositeOperation = 'screen';
    if (typeof ctx.createLinearGradient === 'function') {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const halfSpan = Math.hypot(w, h) * 0.5;
      const dx = Math.cos(keyAngleRad) * halfSpan;
      const dy = Math.sin(keyAngleRad) * halfSpan;
      const keyGrad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
      keyGrad.addColorStop(0, rgbaCss(keyLightRgb, keyAlpha));
      keyGrad.addColorStop(0.5, rgbaCss(keyLightRgb, keyAlpha * 0.62));
      keyGrad.addColorStop(1, rgbaCss(keyLightRgb, keyAlpha * 0.22));
      ctx.fillStyle = keyGrad;
    } else {
      ctx.fillStyle = rgbaCss(keyLightRgb, keyAlpha * 0.5);
    }
    ctx.fillRect(0, 0, w, h);

    // Layer 3: Neutral Harmony Glaze (source-over low-alpha saturation unifier)
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = rgbaCss(neutralWashRgb, neutralWashAlpha);
    ctx.fillRect(0, 0, w, h);

    // Layer 4: Contextual Edge Vignette (soft radial shadow frame)
    ctx.globalCompositeOperation = 'source-over';
    if (typeof ctx.createRadialGradient === 'function') {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const innerR = Math.min(w, h) * 0.28;
      const outerR = Math.hypot(w, h) * 0.58;
      const vigGrad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      vigGrad.addColorStop(0, rgbaCss(shadowRgb, 0));
      vigGrad.addColorStop(0.65, rgbaCss(shadowRgb, vignetteAlpha * 0.35));
      vigGrad.addColorStop(1, rgbaCss(shadowRgb, vignetteAlpha));
      ctx.fillStyle = vigGrad;
    } else {
      ctx.fillStyle = rgbaCss(shadowRgb, vignetteAlpha * 0.25);
    }
    ctx.fillRect(0, 0, w, h);
  } finally {
    ctx.restore();
  }

  return { applied: true, layers: 4 };
}
