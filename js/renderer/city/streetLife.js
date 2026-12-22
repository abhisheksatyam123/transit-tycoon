/**
 * Street, Sidewalk & Station Platform Life (render-only; never mutates state).
 * Deterministic Canvas2D micro-life: waiting station commuters, cargo pallets,
 * sidewalk pedestrians, and curbside parked neighborhood cars.
 * Obeys reduceMotion and zoom LOD (zoom >= 0.65). No imports from js/ui/.
 */
import { isReduceMotion } from '../transport/vehicleFx.js';

let _hidePeopleSprites = false;

/** Control whether individual pedestrian/commuter sprites are suppressed (people as aggregate resources). */
export function setHidePeopleSprites(hide) {
  _hidePeopleSprites = Boolean(hide);
}

/** True when individual pedestrian/commuter sprites are suppressed. */
export function isHidePeopleSprites() {
  return _hidePeopleSprites;
}

const PED_COAT_COLORS = [
  '#dc2626', '#2563eb', '#059669', '#d97706',
  '#7c3aed', '#0891b2', '#be185d', '#475569',
];

const CAR_BODY_COLORS = [
  '#e2e8f0', '#3b82f6', '#ef4444', '#10b981',
  '#f59e0b', '#64748b', '#8b5cf6', '#cbd5e1',
];

const INTERSECTION_CORNERS = [
  [0, -9.5, 1, 0.5],
  [16, 0, -0.5, 1],
  [0, 9.5, -1, -0.5],
  [-16, 0, 0.5, -1],
];

function hash2d(x, y, salt = 0) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

export function hasAdjacentUrban(tile, x, y, map) {
  if (map && Array.isArray(map.tiles) && map.width > 0 && map.height > 0) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const nt = map.tiles[ny * map.width + nx];
      const bt = nt && nt.building && nt.building.type;
      if (bt === 'city' || bt === 'house' || bt === 'station' || (nt && nt.station)) {
        return true;
      }
    }
    return false;
  }
  if (!tile || tile.hasSidewalk === false || tile.adjacentUrban === false) return false;
  return Boolean(tile.hasSidewalk || tile.adjacentUrban || tile.adjacentBuilding);
}

export function drawTinyPerson(ctx, px, py, coatColor, bob = 0, stride = 0) {
  // Ground shadow
  ctx.fillStyle = 'rgba(15,23,42,0.28)';
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(px + 0.6, py + 0.5, 1.8, 0.9, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(px + 0.6, py + 0.5, 1.2, 0, Math.PI * 2);
  }
  ctx.fill();
  // Subtle 1px stride-leg alternation when walking
  const leftLegOff = stride === 0 ? 0 : (stride > 0 ? -0.5 : 0.5);
  const rightLegOff = stride === 0 ? 0 : (stride > 0 ? 0.5 : -0.5);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(px - 0.95, py - 1.3 + bob + leftLegOff, 0.85, 1.3);
  ctx.fillRect(px + 0.1, py - 1.3 + bob + rightLegOff, 0.85, 1.3);
  // Torso / coat
  ctx.fillStyle = coatColor;
  ctx.fillRect(px - 1.1, py - 4.2 + bob, 2.2, 2.9);
  // Head
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(px, py - 5.2 + bob, 1.1, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Where the commuters waiting on a station tile stand in animation frame `t` (0 = still).
 * @returns {{px:number,py:number,coat:string,bob:number,stride:number,case:string|null}[]}
 */
export function stationCommuters(tile, x, y, sx, sy, t = 0) {
  const st = tile.station || (tile.building && tile.building.type === 'station' ? tile.building : null);
  if (!st) return [];
  const stType = String(st.stationType || st.kind || st.type || 'rail').toLowerCase();
  if (stType === 'truck' || stType === 'cargo' || stType === 'freight') return [];
  const reduce = t === 0;
  const isRail = stType === 'rail' || stType === 'train' || stType === 'station';
  const isY = (st.axis === 'y');
  const count = 2 + (hash2d(x, y, 101) % 4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const ph = hash2d(x, y, 300 + i);
    const phase = (ph % 64) * 0.1;
    const sway = reduce ? 0 : Math.sin(t * 0.08 + phase) * 0.9;
    const bob = reduce ? 0 : Math.abs(Math.sin(t * 0.12 + phase)) * -0.45;
    const coat = PED_COAT_COLORS[ph % PED_COAT_COLORS.length];
    let px;
    let py;
    if (isRail) {
      // Distribute along actual track axis onto the two raised outer platforms (~9px perpendicular iso offset)
      const along = -8.5 + (i * (17 / Math.max(1, count - 1))) + ((ph & 3) - 1.5);
      const platSide = (i % 2 === 0) ? 1 : -1;
      const perp = platSide * 9;
      const aTotal = along + sway;
      if (isY) {
        px = sx - aTotal * 0.9 + perp;
        py = sy + aTotal * 0.45 + perp * 0.5 - 3;
      } else {
        px = sx + aTotal * 0.9 - perp;
        py = sy + aTotal * 0.45 + perp * 0.5 - 3;
      }
    } else {
      px = sx - 11 + (i * 6.2) + ((ph & 3) - 1.5) + sway;
      py = sy - 1.5 + ((i % 2) * 2.5);
    }
    // Deterministic tiny suitcase/briefcase beside commuter when (ph & 3) === 0
    out.push({ px, py, coat, bob, stride: 0, case: (ph & 3) === 0 ? ((ph & 4) ? '#78350f' : '#334155') : null });
  }
  return out;
}

/** Suitcase beside a commuter standing at (px, py). */
export function drawSuitcase(ctx, px, py, color) {
  ctx.fillStyle = color;
  ctx.fillRect(px + 1.5, py - 1.8, 2.2, 1.8);
}

/**
 * Draw waiting commuters on rail/bus/tram/metro platforms and cargo crates/pallets on truck stops.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {number} animFrame
 * @param {number} [zoom=1]
 */
export function drawStationLife(ctx, tile, x, y, sx, sy, animFrame = 0, zoom = 1, opts = null) {
  if (!ctx || !tile || (Number.isFinite(zoom) && zoom < 0.65)) return;
  const st = tile.station || (tile.building && tile.building.type === 'station' ? tile.building : null);
  if (!st) return;

  const stType = String(st.stationType || st.kind || st.type || 'rail').toLowerCase();
  const isCivRts = Boolean(opts?.state?.settings?.civRtsMode || opts?.civRtsMode);
  const hidePeople =
    isCivRts || (opts && typeof opts.hidePeople === 'boolean' ? opts.hidePeople : _hidePeopleSprites);
  const reduce = isReduceMotion();
  const t = reduce ? 0 : (Number(animFrame) || 0);
  const h = hash2d(x, y, 101);

  ctx.save();
  if (stType === 'truck' || stType === 'cargo' || stType === 'freight') {
    // Cargo crates & wooden pallets on truck loading apron
    const crateCount = 2 + (h % 3);
    for (let i = 0; i < crateCount; i++) {
      const ch = hash2d(x, y, 200 + i);
      const ox = -9 + (i * 6.5) + ((ch & 3) - 1.5);
      const oy = 2 - ((i % 2) * 3.5);
      // Wooden pallet base
      ctx.fillStyle = '#78350f';
      ctx.fillRect(sx + ox - 2.6, sy + oy - 1.2, 5.2, 1.5);
      // Stacked crate
      ctx.fillStyle = (ch & 1) ? '#d97706' : '#b45309';
      ctx.fillRect(sx + ox - 2.2, sy + oy - 4.4, 4.4, 3.2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(sx + ox - 1.8, sy + oy - 4.0, 3.6, 0.9);
    }
    ctx.restore();
    return;
  }

  // Waiting passengers on rail/bus/tram/metro platform
  if (isCivRts) {
    // Civ-RTS mode renders real simulated citizens and commuter badges in renderer/civ/civWorldLayer.js.
    ctx.restore();
    return;
  }
  if (hidePeople) {
    // Aggregate resource mode: never render individual people sprites; show a compact waiting count badge if waiting > 0.
    const waiting = Number(st.waiting?.PASS ?? st.waitingPassengers ?? 0) | 0;
    if (waiting > 0 && typeof ctx.fillText === 'function') {
      const label = waiting >= 1000 ? `${(waiting / 1000).toFixed(1)}k` : String(waiting);
      ctx.font = 'bold 8px system-ui,sans-serif';
      const tw = Math.max(12, label.length * 5 + 6);
      ctx.fillStyle = 'rgba(15,23,42,0.78)';
      ctx.fillRect(sx - tw / 2, sy - 10, tw, 10);
      ctx.fillStyle = '#93c5fd';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, sx, sy - 5);
    }
    ctx.restore();
    return;
  }
  for (const q of stationCommuters(tile, x, y, sx, sy, t)) {
    drawTinyPerson(ctx, q.px, q.py, q.coat, q.bob, 0);
    if (q.case) drawSuitcase(ctx, q.px, q.py, q.case);
  }
  ctx.restore();
}

/**
 * Where the pedestrians of an urban road tile are in animation frame `t` (0 = still).
 * @returns {{px:number,py:number,coat:string,bob:number,stride:number}[]}
 */
export function sidewalkWalkers(tile, x, y, sx, sy, t = 0) {
  const reduce = t === 0;
  const out = [];
  const h = hash2d(x, y, 409);
  const count = 1 + (h % 3); // 1..3 pedestrians per urban sidewalk tile
  const mask = Number(tile.road) || 0;
  const hasNS = Boolean(mask & 5);
  const hasEW = Boolean(mask & 10);

  for (let i = 0; i < count; i++) {
    const ph = hash2d(x, y, 500 + i);
    const dir = (ph & 1) === 0 ? 1 : -1;
    const side = (ph & 2) === 0 ? -1 : 1;
    const phase = ((ph >>> 2) % 100) / 100;
    const prog = reduce ? phase : ((phase + t * 0.008 * dir) % 1 + 1) % 1;

    let px;
    let py;
    if (hasNS && hasEW) {
      // Clamp to outer sidewalk corners on 4-way / T intersections
      const corner = INTERSECTION_CORNERS[(ph >>> 3) & 3];
      const step = (prog - 0.5) * 3.2;
      px = sx + corner[0] + corner[2] * step;
      py = sy + corner[1] + corner[3] * step;
    } else if (hasNS && !hasEW) {
      // NE–SW road axis (-1, +0.5); shoulder offset along (+1, +0.5)
      const u = (prog - 0.5) * 18;
      px = sx - u + side * 7;
      py = sy + u * 0.5 + side * 3.5;
    } else {
      // NW–SE road axis (+1, +0.5); shoulder offset along (-1, +0.5)
      const u = (prog - 0.5) * 18;
      px = sx + u - side * 7;
      py = sy + u * 0.5 + side * 3.5;
    }

    const bob = reduce ? 0 : Math.abs(Math.sin(t * 0.25 + i * 2.1)) * -0.6;
    const stride = reduce ? 0 : Math.sin(t * 0.35 + i * 2.1);
    const coat = PED_COAT_COLORS[ph % PED_COAT_COLORS.length];
    out.push({ px, py, coat, bob, stride });
  }
  return out;
}

/**
 * Draw strolling pedestrians along paved `tile.road` sidewalks adjacent to city, house, or station tiles.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {number} animFrame
 * @param {number} [zoom=1]
 * @param {any} [map=null]
 */
export function drawSidewalkPedestrians(ctx, tile, x, y, sx, sy, animFrame = 0, zoom = 1, map = null, opts = null) {
  const isCivRts = Boolean(opts?.state?.settings?.civRtsMode || opts?.civRtsMode);
  const hidePeople =
    isCivRts || (opts && typeof opts.hidePeople === 'boolean' ? opts.hidePeople : _hidePeopleSprites);
  if (hidePeople) return;
  if (!ctx || !tile || !tile.road || (Number.isFinite(zoom) && zoom < 0.65)) return;
  if (!hasAdjacentUrban(tile, x, y, map)) return;

  ctx.save();
  for (const q of sidewalkWalkers(tile, x, y, sx, sy, isReduceMotion() ? 0 : (Number(animFrame) || 0))) {
    drawTinyPerson(ctx, q.px, q.py, q.coat, q.bob, q.stride);
  }
  ctx.restore();
}

/**
 * Draw deterministic parked neighborhood cars along residential/commercial road shoulders.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {number} [zoom=1]
 * @param {any} [map=null]
 * @param {number} [darkness=0]
 */
export function drawCurbsideParkedCars(ctx, tile, x, y, sx, sy, zoom = 1, map = null, darkness = 0) {
  if (!ctx || !tile || !tile.road || (Number.isFinite(zoom) && zoom < 0.65)) return;
  if (!hasAdjacentUrban(tile, x, y, map)) return;

  const mask = Number(tile.road) || 0;
  const popcount = ((mask & 1) ? 1 : 0) + ((mask & 2) ? 1 : 0) + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0);
  // Skip 3/4-way intersections and 90-degree corners
  if (popcount > 2 || ((mask & 5) && (mask & 10))) return;

  const h = hash2d(x, y, 733);
  if ((h % 3) !== 0) return; // ~33% of straight urban road tiles have a curbside parked car

  // Choose axis aligned with road bitmask (N=1, E=2, S=4, W=8)
  const ew = Boolean(mask & 10) || !(mask & 5);
  const side = (h & 4) ? 1 : -1;
  const cx = sx + side * (ew ? -6.5 : 6.5);
  const cy = sy + side * 3.25;
  const bodyCol = CAR_BODY_COLORS[(h >>> 3) % CAR_BODY_COLORS.length];

  ctx.save();
  // Ground shadow
  ctx.fillStyle = 'rgba(15,23,42,0.28)';
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(cx + 0.8, cy + 1.0, 5.2, 2.6, ew ? 0.45 : -0.45, 0, Math.PI * 2);
  } else {
    ctx.arc(cx + 0.8, cy + 1.0, 3.4, 0, Math.PI * 2);
  }
  ctx.fill();

  // Car chassis (compact isometric block aligned to road axis)
  const dx = ew ? 4.2 : -4.2;
  const dy = 2.1;
  ctx.fillStyle = bodyCol;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(cx - dx, cy - dy - 2.4);
  ctx.lineTo(cx + dx, cy + dy - 2.4);
  ctx.lineTo(cx + dx, cy + dy + 0.6);
  ctx.lineTo(cx - dx, cy - dy + 0.6);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Isometric 4-point parallelogram cabin aligned to (dx, dy)
  const cdx = dx * 0.56;
  const cdy = dy * 0.56;
  const cabBaseY = cy - 2.2;
  const cabTopY = cy - 4.1;
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.moveTo(cx - cdx, cabBaseY - cdy);
  ctx.lineTo(cx + cdx, cabBaseY + cdy);
  ctx.lineTo(cx + cdx * 0.82, cabTopY + cdy * 0.82);
  ctx.lineTo(cx - cdx * 0.82, cabTopY - cdy * 0.82);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();

  // Windshield glass parallelogram
  const wdx = dx * 0.40;
  const wdy = dy * 0.40;
  ctx.fillStyle = '#bae6fd';
  ctx.beginPath();
  ctx.moveTo(cx - wdx, cabBaseY - 0.3 - wdy);
  ctx.lineTo(cx + wdx, cabBaseY - 0.3 + wdy);
  ctx.lineTo(cx + wdx * 0.84, cabTopY + 0.45 + wdy * 0.84);
  ctx.lineTo(cx - wdx * 0.84, cabTopY + 0.45 - wdy * 0.84);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();

  // 1px sunlit roof strip
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(cx - cdx * 0.8, cabTopY - cdy * 0.8);
  ctx.lineTo(cx + cdx * 0.8, cabTopY + cdy * 0.8);
  ctx.stroke();

  // Optional night headlight / taillight dots
  if (Number(darkness) > 0.25) {
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(cx + dx * 0.9, cy + dy * 0.9 - 1.0, 1.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx - dx * 0.9, cy - dy * 0.9 - 1.0, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
