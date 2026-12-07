/**
 * Parallel Road & Rail Light Poles (Railhead Dispatch aesthetic).
 *
 * Pure Canvas 2D (zero DOM, zero Math.random).
 * Places deterministic, staggered outer-shoulder gooseneck light poles on
 * corridors with 2+ parallel paved/avenue road tiles or 2+ parallel rail tracks,
 * plus twin-arm median poles on 4-lane (3+ parallel) paved roads and shorter
 * parapet-mounted lamps on parallel road/rail bridge decks, while skipping
 * single isolated roads/tracks, tunnels, ramps, aqueducts, buildings,
 * non-bridge water, and level crossings.
 */
import { tileToScreen, HALF_W, HALF_H } from '../iso.js';
import { straightAxis } from '../../simulation/network.js';
import { isPavedRoad } from '../../config/roadTypes.js';

const SHOULDER_OFFSET = 0.44;
const ELEC_AXIAL_SHIFT = 0.15;
const SIGNAL_AXIAL_SHIFT = 0.28;
const ROAD_POST_HEIGHT = 14;
const RAIL_POST_HEIGHT = 15.5;
const BRIDGE_POST_HEIGHT = 10.5;

const SHADOW_COLOR = 'rgba(20, 30, 52, 0.36)';
const IRON_CHARCOAL = '#23201c';
const IRON_RIM = '#4a443c';
const BRASS_CAP = '#e0a12b';

const LANTERN_HALO_RGB = [245, 212, 162]; // #f5d4a2
const GROUND_SPILL_RGB = [224, 161, 43];  // #e0a12b

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function isBridgeDeckTile(tile) {
  return Boolean(
    tile && (
      tile.bridgeDeck !== undefined
      || tile.overBridge
      || tile.gradeSep
    )
  );
}

function isBlockedTerrainOrStructure(tile) {
  if (!tile) return true;
  if (tile.tunnel || tile.tunnelPortal) return true;
  if (tile.bridgeRamp || tile.aqueduct) return true;
  if (tile.building) return true;
  if (tile.terrain === 'water' && !isBridgeDeckTile(tile)) return true;
  if (tile.road && tile.rail && !isBridgeDeckTile(tile)) return true; // level crossing
  return false;
}

function resolvePoleCandidate(tile) {
  if (!tile) return null;
  if (tile.overBridge === 'road') {
    const bits = tile.overBits || tile.road;
    if (!bits) return null;
    if (!isPavedRoad(tile.overBits ? { ...tile, road: tile.overBits } : tile)) return null;
    const axis = straightAxis(bits);
    return axis ? { kind: 'road', axis } : null;
  }
  if (tile.overBridge === 'rail') {
    const bits = tile.overBits || tile.rail;
    if (!bits || (tile.trk && tile.trk > 1)) return null;
    const axis = straightAxis(bits);
    return axis ? { kind: 'rail', axis } : null;
  }
  if (tile.road) {
    if (!isPavedRoad(tile)) return null;
    const axis = straightAxis(tile.road);
    return axis ? { kind: 'road', axis } : null;
  }
  if (tile.rail) {
    if (tile.trk && tile.trk > 1) return null;
    const axis = straightAxis(tile.rail);
    return axis ? { kind: 'rail', axis } : null;
  }
  return null;
}

function isParallelNeighbor(tile, nb, kind, axis) {
  if (isBlockedTerrainOrStructure(nb)) return false;
  if (isBridgeDeckTile(tile) !== isBridgeDeckTile(nb)) return false;
  const cand = resolvePoleCandidate(nb);
  return !!cand && cand.kind === kind && cand.axis === axis;
}

function resolveSurfaceH(heights, tile, px, py, kind) {
  if (heights) {
    if (typeof heights.surfaceH === 'function') {
      const h = heights.surfaceH(px, py, kind);
      if (Number.isFinite(h)) return h;
    }
    if (typeof heights.centerH === 'function') {
      const h = heights.centerH(Math.round(px), Math.round(py));
      if (Number.isFinite(h)) return h;
    }
    if (typeof heights.tileH === 'function') {
      const h = heights.tileH(Math.round(px), Math.round(py));
      if (Number.isFinite(h)) return h;
    }
  }
  const th = tile ? Number(tile.height) : 0;
  return Number.isFinite(th) ? th : 0;
}

function computeLampGeometry(placement, foot) {
  const postH = placement.bridge
    ? BRIDGE_POST_HEIGHT
    : (placement.kind === 'rail' ? RAIL_POST_HEIGHT : ROAD_POST_HEIGHT);
  const topX = foot.x;
  const topY = foot.y - postH;

  // Arm reaches inward from outer shoulder toward the carriageway / track
  const inX = -placement.dirX;
  const inY = -placement.dirY;
  const isoX = (inX - inY) * HALF_W;
  const isoY = (inX + inY) * HALF_H;
  const len = Math.hypot(isoX, isoY) || 1;
  const ux = isoX / len;
  const uy = isoY / len;
  const reach = placement.median ? 4.8 : (placement.kind === 'rail' ? 5.8 : 5.2);

  const arms = [
    {
      lampX: topX + ux * reach,
      lampY: topY + uy * reach * 0.65 + 1.2,
      ctrlX: topX + ux * (reach * 0.45),
      ctrlY: topY - 2.4,
    },
  ];

  if (placement.median) {
    arms.push({
      lampX: topX - ux * reach,
      lampY: topY - uy * reach * 0.65 + 1.2,
      ctrlX: topX - ux * (reach * 0.45),
      ctrlY: topY - 2.4,
    });
  }

  return {
    postH,
    topX,
    topY,
    lampX: arms[0].lampX,
    lampY: arms[0].lampY,
    ctrlX: arms[0].ctrlX,
    ctrlY: arms[0].ctrlY,
    arms,
  };
}

function lanternGlobeColor(emissiveStrength) {
  const t = clamp01(emissiveStrength);
  const r = Math.round(245 + (255 - 245) * t);
  const g = Math.round(212 + (231 - 212) * t);
  const b = Math.round(162 + (184 - 162) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Resolve deterministic outer-shoulder or 4-lane median pole placement for a tile
 * if it belongs to a parallel 2+ lane/track road or rail corridor.
 *
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @returns {{x:number,y:number,px:number,py:number,side:-1|1,kind:'road'|'rail',dirX:number,dirY:number,median?:boolean,bridge?:boolean}|null}
 */
export function resolveParallelPolePlacement(map, x, y) {
  if (!map || !Array.isArray(map.tiles)) return null;
  const W = map.width | 0;
  const H = map.height | 0;
  if (x < 0 || y < 0 || x >= W || y >= H) return null;

  const tile = map.tiles[y * W + x];
  if (isBlockedTerrainOrStructure(tile)) return null;

  const cand = resolvePoleCandidate(tile);
  if (!cand) return null;
  const { kind, axis } = cand;

  const dx = axis === 'y' ? 1 : 0;
  const dy = axis === 'x' ? 1 : 0;

  const negTile = (x - dx >= 0 && y - dy >= 0) ? map.tiles[(y - dy) * W + (x - dx)] : null;
  const posTile = (x + dx < W && y + dy < H) ? map.tiles[(y + dy) * W + (x + dx)] : null;

  const hasNeg = isParallelNeighbor(tile, negTile, kind, axis);
  const hasPos = isParallelNeighbor(tile, posTile, kind, axis);

  // Twin-arm median pole on the center seam of 4-lane (3+ parallel) paved roads
  if (hasNeg && hasPos) {
    if (kind !== 'road') return null;
    const neg2Tile = (x - 2 * dx >= 0 && y - 2 * dy >= 0) ? map.tiles[(y - 2 * dy) * W + (x - 2 * dx)] : null;
    const hasNeg2 = isParallelNeighbor(tile, neg2Tile, kind, axis);
    if (hasNeg2) return null;

    const axisCoord = axis === 'x' ? x : y;
    if ((axisCoord & 1) !== 0) return null;

    const px = axis === 'x' ? x : x + 0.5;
    const py = axis === 'x' ? y + 0.5 : y;
    const dirX = axis === 'x' ? 0 : 1;
    const dirY = axis === 'x' ? 1 : 0;

    const placement = { x, y, px, py, side: 1, kind, dirX, dirY, median: true };
    if (isBridgeDeckTile(tile)) placement.bridge = true;
    return placement;
  }

  // Skip isolated single roads/tracks
  if (!hasNeg && !hasPos) return null;

  /** @type {-1|1} */
  const side = hasPos ? -1 : 1;
  const axisCoord = axis === 'x' ? x : y;
  if (((axisCoord + (side > 0 ? 1 : 0)) & 1) !== 0) return null;

  const axialShift = tile.signal ? SIGNAL_AXIAL_SHIFT : (tile.elec ? ELEC_AXIAL_SHIFT : 0);
  const px = axis === 'x' ? x + axialShift : x + side * SHOULDER_OFFSET;
  const py = axis === 'x' ? y + side * SHOULDER_OFFSET : y + axialShift;
  const dirX = axis === 'x' ? 0 : side;
  const dirY = axis === 'x' ? side : 0;

  const placement = { x, y, px, py, side, kind, dirX, dirY };
  if (isBridgeDeckTile(tile)) placement.bridge = true;
  return placement;
}

/**
 * Draw a single Railhead Dispatch gooseneck light pole (or twin-arm median pole)
 * on a parallel road or rail corridor.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} tile
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {number} sx
 * @param {number} sy
 * @param {any} heights
 * @param {number} [emissiveStrength=0]
 * @returns {{x:number,y:number,footX:number,footY:number,lampX:number,lampY:number,kind:'road'|'rail',postH:number,median:boolean,bridge:boolean}|null}
 */
export function drawParallelLightPole(ctx, tile, map, x, y, sx, sy, heights, emissiveStrength = 0) {
  if (!ctx || !tile || (!tile.road && !tile.rail && !tile.overBridge)) return null;
  const placement = resolveParallelPolePlacement(map, x, y);
  if (!placement) return null;

  const surfaceH = resolveSurfaceH(heights, tile, placement.px, placement.py, placement.kind);
  const foot = tileToScreen(placement.px, placement.py, surfaceH);
  const geom = computeLampGeometry(placement, foot);
  const { topX, topY, lampX, lampY, arms, postH } = geom;
  const e = clamp01(emissiveStrength);

  ctx.save();
  try {
    const baseAlpha = ctx.globalAlpha;

    // 1. Cool-slate ground contact shadow ellipse
    ctx.fillStyle = SHADOW_COLOR;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') {
      ctx.ellipse(foot.x + 1.4, foot.y + 0.5, 4.1, 1.9, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(foot.x + 1.4, foot.y + 0.5, 3.0, 0, Math.PI * 2);
    }
    ctx.fill();

    // 2. Cast-iron charcoal post & plinth
    ctx.lineCap = 'round';
    ctx.strokeStyle = IRON_CHARCOAL;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(foot.x, foot.y - 2.4);
    ctx.stroke();

    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y - 1.5);
    ctx.lineTo(topX, topY);
    ctx.stroke();

    // 3. Warm rim highlight along the key-lit edge
    ctx.strokeStyle = IRON_RIM;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(foot.x - 0.55, foot.y - 1.5);
    ctx.lineTo(topX - 0.55, topY + 0.5);
    ctx.stroke();

    for (const arm of arms) {
      ctx.globalAlpha = baseAlpha;

      // 4. Curved gooseneck bracket arm
      ctx.strokeStyle = IRON_CHARCOAL;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      if (typeof ctx.quadraticCurveTo === 'function') {
        ctx.quadraticCurveTo(arm.ctrlX, arm.ctrlY, arm.lampX, arm.lampY - 1.4);
      } else {
        ctx.lineTo(arm.lampX, arm.lampY - 1.4);
      }
      ctx.stroke();

      // 5. Timetable brass cap
      ctx.fillStyle = BRASS_CAP;
      ctx.beginPath();
      ctx.arc(arm.lampX, arm.lampY - 1.3, 2.05, Math.PI, 0);
      ctx.fill();

      // 6. Cream lantern globe shifting brighter toward #ffe7b8 as emissiveStrength rises
      ctx.fillStyle = lanternGlobeColor(e);
      ctx.beginPath();
      ctx.arc(arm.lampX, arm.lampY, 1.8, 0, Math.PI * 2);
      ctx.fill();

      if (e > 0.05) {
        ctx.globalAlpha = baseAlpha * (0.45 + 0.45 * e);
        ctx.fillStyle = '#fff7de';
        ctx.beginPath();
        ctx.arc(arm.lampX, arm.lampY, 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } finally {
    ctx.restore();
  }

  return {
    x,
    y,
    footX: foot.x,
    footY: foot.y,
    lampX,
    lampY,
    kind: placement.kind,
    postH,
    median: Boolean(placement.median),
    bridge: Boolean(placement.bridge),
  };
}

/**
 * Emit additive warm lantern halos and ground spill pools for visible parallel
 * road & rail light poles during dusk/night.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {any} heights
 * @param {{x0?:number,x1?:number,y0?:number,y1?:number,minX?:number,maxX?:number,minY?:number,maxY?:number}|null} range
 * @param {number} emissiveStrength
 * @param {(ctx:CanvasRenderingContext2D,cx:number,cy:number,radius:number,rgb:number[],alpha:number)=>boolean} drawRadialLightPoolFn
 * @returns {number} number of radial light pools emitted
 */
export function drawParallelLightPolePools(ctx, map, heights, range, emissiveStrength, drawRadialLightPoolFn) {
  const strength = clamp01(emissiveStrength);
  if (!ctx || !map || !Array.isArray(map.tiles) || strength <= 0.05 || typeof drawRadialLightPoolFn !== 'function') {
    return 0;
  }

  const W = map.width | 0;
  const H = map.height | 0;
  if (W <= 0 || H <= 0) return 0;

  const rx0 = range ? (range.x0 !== undefined ? range.x0 : range.minX) : 0;
  const rx1 = range ? (range.x1 !== undefined ? range.x1 : range.maxX) : W - 1;
  const ry0 = range ? (range.y0 !== undefined ? range.y0 : range.minY) : 0;
  const ry1 = range ? (range.y1 !== undefined ? range.y1 : range.maxY) : H - 1;

  const pad = range && Number.isFinite(range.pad) ? (range.pad | 0) : 0;
  const x0 = Math.max(0, Math.floor(Number.isFinite(rx0) ? rx0 : 0) - pad);
  const x1 = Math.min(W - 1, Math.ceil(Number.isFinite(rx1) ? rx1 : W - 1) + pad);
  const y0 = Math.max(0, Math.floor(Number.isFinite(ry0) ? ry0 : 0) - pad);
  const y1 = Math.min(H - 1, Math.ceil(Number.isFinite(ry1) ? ry1 : H - 1) + pad);

  const haloAlpha = clamp01(strength * 0.28);
  const spillAlpha = clamp01(strength * 0.16);
  let poolsDrawn = 0;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[y * W + x];
      if (!tile || (!tile.road && !tile.rail && !tile.overBridge)) continue;

      const placement = resolveParallelPolePlacement(map, x, y);
      if (!placement) continue;

      const surfaceH = resolveSurfaceH(heights, tile, placement.px, placement.py, placement.kind);
      const foot = tileToScreen(placement.px, placement.py, surfaceH);
      const { arms } = computeLampGeometry(placement, foot);

      for (const arm of arms) {
        if (drawRadialLightPoolFn(ctx, arm.lampX, arm.lampY, 10, LANTERN_HALO_RGB, haloAlpha)) {
          poolsDrawn++;
        }
        if (drawRadialLightPoolFn(ctx, (foot.x + arm.lampX) * 0.5, foot.y + 1, 17, GROUND_SPILL_RGB, spillAlpha)) {
          poolsDrawn++;
        }
      }
    }
  }

  return poolsDrawn;
}
