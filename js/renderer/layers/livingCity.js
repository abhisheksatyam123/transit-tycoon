/**
 * Living City Renderer (render-only; never mutates simulation state).
 * Renders two deterministic visual layers animated purely from `state.tick`:
 *   1. Visible Supply-Chain Haulers travelling back-and-forth between completed
 *      Tier-1 suppliers, Tier-2 plants, and Tier-3 factories within 40 tiles.
 *   2. Ambient Pedestrians strolling along the perimeters of completed parks,
 *      plazas/malls, and educational campuses.
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H, TILE_H } from '../iso.js';
import { BUILDING_RECIPES } from '../../config/supplyChain.js';

/** Maximum corridor length (in tiles) for pairing supply-chain haulers. */
export const MAX_HAULER_DISTANCE = 40;

/** Tier-1 raw extraction & farming building IDs. */
const TIER1_IDS = new Set([
  'iron_mine',
  'bauxite_mine',
  'coal_mine',
  'grain_farm',
  'greenhouse_farm',
]);

/** Tier-2 refining & processing building IDs. */
const TIER2_IDS = new Set([
  'steel_mill',
  'aluminum_smelter',
  'concrete_plant',
  'food_plant',
  'electronics_fab',
]);

/** Tier-3 finished manufacturing & distribution building IDs. */
const TIER3_IDS = new Set([
  'car_factory',
  'auto_workshop',
  'logistics_hub',
]);

/** Completed parks, plazas/malls, and campuses that attract ambient pedestrians. */
const PEDESTRIAN_HUB_IDS = new Set([
  'pocket_park',
  'civic_park',
  'shopping_mall',
  'retail_strip',
  'university',
  'tech_campus',
  'school',
]);

/** Cargo bed colors keyed by cargo/source type. */
export const HAULER_CARGO_COLORS = {
  iron_ore: '#a0522d',      // rust ore
  bauxite: '#c97b36',       // ochre bauxite
  coal: '#334155',          // charcoal coal
  crops: '#eab308',         // golden grain
  steel: '#94a3b8',         // silver steel
  aluminum: '#cbd5e1',      // bright aluminum
  concrete: '#a8a29e',      // concrete grey
  electronics: '#0ea5e9',   // blue electronics
  packaged_food: '#22c55e', // packaged food green
  vehicles: '#ef4444',      // red auto carrier
  consumer_goods: '#3b82f6',
};

/** Deterministic clothing palette for ambient strolling pedestrians. */
const PEDESTRIAN_COLORS = [
  '#f97316',
  '#38bdf8',
  '#a855f7',
  '#facc15',
  '#ec4899',
  '#10b981',
  '#e2e8f0',
  '#fb7185',
];

/** Maximum supply corridors drawn per frame to keep rendering lightweight on huge maps. */
const MAX_CORRIDORS = 64;

/**
 * Module-level cache keyed by `state` storing `{ bldCount, stationCount, roadCount,
 * completedSig, source, rangeKey, anchors, corridors }` so large maps (e.g. 320x320)
 * never repeat full-map O(W*H) tile scans or O(N^2) corridor pairing every frame.
 */
const _roadAnchorCache = new WeakMap();

/** Reusable scratch point for perimeterPoint() to avoid per-pedestrian allocations. */
const _perimPt = { fx: 0, fy: 0 };

/** Check whether a building record represents a completed structure. */
function isCompleted(b) {
  if (!b) return false;
  return b.stage === 3 || b.stage === 'complete';
}

/**
 * Collect completed city buildings without mutating state.
 * Prefers `state.cityBuildings` when populated; falls back to scanning only
 * the clamped viewport bounds `(minX..maxX, minY..maxY)` on `map.tiles`
 * for lightweight test fixtures that place buildings directly on tiles.
 */
function collectCompletedBuildings(state, map, minX, minY, maxX, maxY) {
  const result = [];
  if (Array.isArray(state.cityBuildings) && state.cityBuildings.length > 0) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!isCompleted(b) || !b.buildingId) continue;
      const w = Math.max(1, Number(b.w) || 1);
      const h = Math.max(1, Number(b.h) || 1);
      const ox = Number(b.originX) || 0;
      const oy = Number(b.originY) || 0;
      result.push({
        buildingId: b.buildingId,
        ox,
        oy,
        w,
        h,
        cx: ox + (w - 1) * 0.5,
        cy: oy + (h - 1) * 0.5,
      });
    }
    return result;
  }

  const W = map.width;
  const seen = new Set();
  for (let y = minY; y <= maxY; y++) {
    const row = y * W;
    for (let x = minX; x <= maxX; x++) {
      const tile = map.tiles[row + x];
      const b = tile && tile.building;
      if (!b || b.type !== 'city' || !isCompleted(b)) continue;
      if (b.anchor === false) continue;
      const buildingId = b.buildingId || b.specId || b.id;
      if (!buildingId || typeof buildingId !== 'string') continue;
      const ox = b.originX !== undefined ? b.originX : x;
      const oy = b.originY !== undefined ? b.originY : y;
      const key = `${ox},${oy},${buildingId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const w = Math.max(1, Number(b.w) || 1);
      const h = Math.max(1, Number(b.h) || 1);
      result.push({
        buildingId,
        ox,
        oy,
        w,
        h,
        cx: ox + (w - 1) * 0.5,
        cy: oy + (h - 1) * 0.5,
      });
    }
  }
  return result;
}

/** Return the primary resource ID produced by `srcId` that `dstId` consumes, or null. */
function matchedCargoResource(srcId, dstId) {
  const srcRecipe = BUILDING_RECIPES[srcId];
  const dstRecipe = BUILDING_RECIPES[dstId];
  if (!srcRecipe || !dstRecipe) return null;
  const outputs = srcRecipe.outputs ? Object.keys(srcRecipe.outputs) : [];
  const inputs = dstRecipe.inputs || {};
  for (let i = 0; i < outputs.length; i++) {
    if (inputs[outputs[i]] > 0) return outputs[i];
  }
  // Allow concrete_plant -> logistics_hub distribution corridors
  if (srcId === 'concrete_plant' && dstId === 'logistics_hub') return 'concrete';
  return null;
}

/**
 * Pair completed Tier-1 -> Tier-2 and Tier-2 -> Tier-3 (plus Tier-2 -> Tier-2
 * aluminum -> electronics_fab) corridors within `MAX_HAULER_DISTANCE` tiles.
 */
function buildSupplyCorridors(buildings) {
  const tier1 = [];
  const tier2 = [];
  const tier3 = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (TIER1_IDS.has(b.buildingId)) tier1.push(b);
    else if (TIER2_IDS.has(b.buildingId)) tier2.push(b);
    else if (TIER3_IDS.has(b.buildingId)) tier3.push(b);
  }

  const corridors = [];
  const pairGroups = (sources, targets) => {
    for (let i = 0; i < sources.length; i++) {
      if (corridors.length >= MAX_CORRIDORS) return;
      const src = sources[i];
      const candidates = [];
      for (let j = 0; j < targets.length; j++) {
        const dst = targets[j];
        if (src === dst) continue;
        const dist = Math.hypot(dst.cx - src.cx, dst.cy - src.cy);
        if (dist <= 0.01 || dist > MAX_HAULER_DISTANCE) continue;
        const cargo = matchedCargoResource(src.buildingId, dst.buildingId);
        if (!cargo) continue;
        candidates.push({ dst, dist, cargo });
      }
      candidates.sort((a, b) => a.dist - b.dist || a.dst.ox - b.dst.ox || a.dst.oy - b.dst.oy);
      const limit = Math.min(2, candidates.length);
      for (let k = 0; k < limit; k++) {
        if (corridors.length >= MAX_CORRIDORS) return;
        const { dst, dist, cargo } = candidates[k];
        const returnCargo = (dst.buildingId === 'car_factory' || dst.buildingId === 'auto_workshop')
          ? 'vehicles'
          : cargo;
        corridors.push({
          src,
          dst,
          dist,
          outColor: HAULER_CARGO_COLORS[cargo] || '#94a3b8',
          backColor: HAULER_CARGO_COLORS[returnCargo] || HAULER_CARGO_COLORS[cargo] || '#94a3b8',
        });
      }
    }
  };

  pairGroups(tier1, tier2);
  pairGroups(tier2, tier2); // e.g. aluminum_smelter -> electronics_fab
  pairGroups(tier2, tier3);
  return corridors;
}

/** Build precomputed pedestrian hub anchors from completed buildings. */
function buildPedestrianAnchors(buildings) {
  const anchors = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!PEDESTRIAN_HUB_IDS.has(b.buildingId)) continue;
    const xMin = b.ox - 0.36;
    const yMin = b.oy - 0.36;
    const xMax = b.ox + b.w - 0.64;
    const yMax = b.oy + b.h - 0.64;
    const perim = 2 * ((xMax - xMin) + (yMax - yMin));
    const count = Math.min(8, Math.max(3, (b.w + b.h) * 2));
    anchors.push({
      ox: b.ox,
      oy: b.oy,
      w: b.w,
      h: b.h,
      xMin,
      yMin,
      xMax,
      yMax,
      perim,
      count,
    });
  }
  return anchors;
}

/**
 * Retrieve cached supply corridors and pedestrian anchors for `state`, rebuilding
 * only when building/station/road counts, completion state, or tile-fallback viewport
 * bounds change.
 */
function getLivingCityCache(state, map, range) {
  const cityBuildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : null;
  const hasCityBuildings = !!(cityBuildings && cityBuildings.length > 0);
  const bldCount = cityBuildings ? cityBuildings.length : 0;
  const stationCount = Array.isArray(state.stations) ? state.stations.length : 0;
  const roadCount = typeof state.roadCount === 'number'
    ? state.roadCount
    : (Array.isArray(state.roads) ? state.roads.length : 0);

  const cached = _roadAnchorCache.get(state);

  if (hasCityBuildings) {
    let completedCount = 0;
    let completedHash = 0;
    for (let i = 0; i < bldCount; i++) {
      const b = cityBuildings[i];
      if (!isCompleted(b) || !b.buildingId) continue;
      completedCount++;
      completedHash = (
        completedHash +
        ((Number(b.originX) || 0) * 31 +
          (Number(b.originY) || 0) * 17 +
          (Number(b.w) || 1) * 7 +
          (Number(b.h) || 1) * 3 +
          b.buildingId.length)
      ) | 0;
    }

    if (
      cached &&
      cached.source === 'cityBuildings' &&
      cached.bldCount === bldCount &&
      cached.stationCount === stationCount &&
      cached.roadCount === roadCount &&
      cached.completedCount === completedCount &&
      cached.completedHash === completedHash
    ) {
      return cached;
    }

    const buildings = collectCompletedBuildings(state, map, 0, 0, 0, 0);
    const entry = {
      source: 'cityBuildings',
      bldCount,
      stationCount,
      roadCount,
      completedCount,
      completedHash,
      rangeKey: '',
      corridors: buildSupplyCorridors(buildings),
      anchors: buildPedestrianAnchors(buildings),
    };
    _roadAnchorCache.set(state, entry);
    return entry;
  }

  // Tile-only fallback: scan only visible viewport bounds when provided, and cache by bounds.
  const W = map.width;
  const H = map.height;
  const minX = range ? Math.max(0, Math.floor(range.x0) - 1) : 0;
  const maxX = range ? Math.min(W - 1, Math.ceil(range.x1) + 1) : W - 1;
  const minY = range ? Math.max(0, Math.floor(range.y0) - 1) : 0;
  const maxY = range ? Math.min(H - 1, Math.ceil(range.y1) + 1) : H - 1;
  const rangeKey = `${minX},${minY},${maxX},${maxY}`;

  if (
    cached &&
    cached.source === 'tiles' &&
    cached.bldCount === bldCount &&
    cached.stationCount === stationCount &&
    cached.roadCount === roadCount &&
    cached.rangeKey === rangeKey
  ) {
    return cached;
  }

  const buildings = collectCompletedBuildings(state, map, minX, minY, maxX, maxY);
  const entry = {
    source: 'tiles',
    bldCount,
    stationCount,
    roadCount,
    completedCount: buildings.length,
    completedHash: 0,
    rangeKey,
    corridors: buildSupplyCorridors(buildings),
    anchors: buildPedestrianAnchors(buildings),
  };
  _roadAnchorCache.set(state, entry);
  return entry;
}

/** Draw a miniature oriented cargo truck (shadow + colored cargo bed + cab) at screen (x, y). */
function drawCargoTruck(ctx, x, y, ux, uy, cargoColor) {
  const px = -uy;
  const py = ux;

  // Ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  ctx.beginPath();
  ctx.moveTo(x + ux * 6 + px * 2.8, y + uy * 6 + py * 2.8 + 1.5);
  ctx.lineTo(x - ux * 6 + px * 2.8, y - uy * 6 + py * 2.8 + 1.5);
  ctx.lineTo(x - ux * 6 - px * 2.8, y - uy * 6 - py * 2.8 + 1.5);
  ctx.lineTo(x + ux * 6 - px * 2.8, y + uy * 6 - py * 2.8 + 1.5);
  ctx.closePath();
  ctx.fill();

  // Rear cargo bed
  ctx.fillStyle = cargoColor;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x + ux * 1.2 + px * 2.6, y + uy * 1.2 + py * 2.6 - 1.2);
  ctx.lineTo(x - ux * 5.6 + px * 2.6, y - uy * 5.6 + py * 2.6 - 1.2);
  ctx.lineTo(x - ux * 5.6 - px * 2.6, y - uy * 5.6 - py * 2.6 - 1.2);
  ctx.lineTo(x + ux * 1.2 - px * 2.6, y + uy * 1.2 - py * 2.6 - 1.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front cab
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(x + ux * 5.4 + px * 2.2, y + uy * 5.4 + py * 2.2 - 1.5);
  ctx.lineTo(x + ux * 1.5 + px * 2.2, y + uy * 1.5 + py * 2.2 - 1.5);
  ctx.lineTo(x + ux * 1.5 - px * 2.2, y + uy * 1.5 - py * 2.2 - 1.5);
  ctx.lineTo(x + ux * 5.4 - px * 2.2, y + uy * 5.4 - py * 2.2 - 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Windshield accent dot on cab front
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(x + ux * 3.8, y + uy * 3.8 - 1.7, 1.1, 0, Math.PI * 2);
  ctx.fill();
}

/** Map perimeter progress `s` around rectangle [xMin..xMax] x [yMin..yMax] into `_perimPt`. */
function perimeterPoint(xMin, yMin, xMax, yMax, s) {
  const dx = Math.max(0.2, xMax - xMin);
  const dy = Math.max(0.2, yMax - yMin);
  const perim = 2 * (dx + dy);
  const p = ((s % perim) + perim) % perim;
  if (p < dx) {
    _perimPt.fx = xMin + p;
    _perimPt.fy = yMin;
  } else if (p < dx + dy) {
    _perimPt.fx = xMax;
    _perimPt.fy = yMin + (p - dx);
  } else if (p < 2 * dx + dy) {
    _perimPt.fx = xMax - (p - dx - dy);
    _perimPt.fy = yMax;
  } else {
    _perimPt.fx = xMin;
    _perimPt.fy = yMax - (p - 2 * dx - dy);
  }
  return _perimPt;
}

/** Draw a small strolling citizen dot at screen (x, y). */
function drawPedestrian(ctx, x, y, color) {
  // Ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.beginPath();
  ctx.arc(x, y + 1.0, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y - 0.8, 1.7, 0, Math.PI * 2);
  ctx.fill();

  // Head
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(x, y - 2.9, 1.05, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Render animated supply-chain cargo haulers and ambient strolling pedestrians.
 * Purely deterministic from `state.tick`; never mutates simulation state.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights instance with `tileH(x, y)`
 * @param {{x0:number,x1:number,y0:number,y1:number}} [range]
 */
export function drawLivingCity(ctx, game, heights, range) {
  if (!ctx || !game) return;
  const state = game.state || game;
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles)) return;

  const W = map.width;
  const H = map.height;
  const r = range || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
  const tick = Number(state.tick) || 0;

  const { corridors, anchors } = getLivingCityCache(state, map, range);
  if (!corridors.length && !anchors.length) return;

  const hasTileH = !!(heights && typeof heights.tileH === 'function');
  const tiles = map.tiles;
  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(W - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(H - 1, Math.round(y)));
    return hasTileH ? heights.tileH(ix, iy) : (tiles[iy * W + ix]?.height || 0);
  };

  let saved = false;
  const ensureSaved = () => {
    if (!saved) {
      ctx.save();
      saved = true;
    }
  };

  const truckMinX = r.x0 - 2;
  const truckMaxX = r.x1 + 2;
  const truckMinY = r.y0 - 2;
  const truckMaxY = r.y1 + 2;

  // 1. Visible Supply-Chain Haulers
  const truckSpeed = 0.14; // tiles per tick
  for (let i = 0; i < corridors.length; i++) {
    const c = corridors[i];
    const phase = ((c.src.ox * 31 + c.src.oy * 17 + c.dst.ox * 13 + c.dst.oy * 7 + i * 23) % 100) / 100;
    const cycle = ((tick * truckSpeed) / c.dist + phase) % 2;
    const goingBack = cycle >= 1;
    const u = goingBack ? (2 - cycle) : cycle;

    const fx = c.src.cx + (c.dst.cx - c.src.cx) * u;
    const fy = c.src.cy + (c.dst.cy - c.src.cy) * u;

    // Viewport culling (padded by 2 tiles)
    if (fx < truckMinX || fx > truckMaxX || fy < truckMinY || fy > truckMaxY) continue;

    const elev = hAt(fx, fy);
    const pos = tileToScreen(fx, fy, elev);

    const aScreen = tileToScreen(c.src.cx, c.src.cy, hAt(c.src.cx, c.src.cy));
    const bScreen = tileToScreen(c.dst.cx, c.dst.cy, hAt(c.dst.cx, c.dst.cy));
    const dirX = goingBack ? (aScreen.x - bScreen.x) : (bScreen.x - aScreen.x);
    const dirY = goingBack ? (aScreen.y - bScreen.y) : (bScreen.y - aScreen.y);
    const len = Math.hypot(dirX, dirY) || 1;

    const cargoColor = goingBack ? c.backColor : c.outColor;
    ensureSaved();
    drawCargoTruck(ctx, pos.x, pos.y, dirX / len, dirY / len, cargoColor);
  }

  // 2. Ambient Pedestrians around parks, plazas/malls, and campuses
  const pedStep = Math.max(0.025, 0.04 * (HALF_H / (TILE_H * 0.5)));
  const pedMinX = r.x0 - 1;
  const pedMaxX = r.x1 + 1;
  const pedMinY = r.y0 - 1;
  const pedMaxY = r.y1 + 1;
  const bobScale = (HALF_W / 32) * 0.8;

  for (let i = 0; i < anchors.length; i++) {
    const b = anchors[i];
    // Viewport culling against building footprint
    if (b.ox + b.w < pedMinX || b.ox > pedMaxX || b.oy + b.h < pedMinY || b.oy > pedMaxY) continue;

    const elev = hAt(b.ox, b.oy);
    const { xMin, yMin, xMax, yMax, perim, count } = b;

    for (let k = 0; k < count; k++) {
      const dir = (k % 2 === 0) ? 1 : -1;
      const speed = pedStep + (k % 3) * 0.012;
      const seedOffset = ((b.ox * 19 + b.oy * 37 + k * 53) % 100) / 100 * perim;
      const s = seedOffset + dir * tick * speed;
      const pt = perimeterPoint(xMin, yMin, xMax, yMax, s);

      // Per-pedestrian tile-bounds culling skips off-screen pedestrians cleanly
      if (pt.fx < pedMinX || pt.fx > pedMaxX || pt.fy < pedMinY || pt.fy > pedMaxY) continue;

      const sc = tileToScreen(pt.fx, pt.fy, elev);
      // Tiny deterministic vertical bob proportional to HALF_W scale
      const bob = Math.abs(Math.sin(tick * 0.35 + k * 1.7)) * bobScale;
      const color = PEDESTRIAN_COLORS[(b.ox + b.oy + k) % PEDESTRIAN_COLORS.length];
      ensureSaved();
      drawPedestrian(ctx, sc.x, sc.y - bob, color);
    }
  }

  if (saved) ctx.restore();
}
