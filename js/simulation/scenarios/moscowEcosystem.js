/**
 * Deterministic Moscow industrial supply-chain corridors, starter R/C/I zones,
 * live surface freight rail shuttle, and modern gameplay systems activation.
 *
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 */
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { BUILDING_RECIPES } from '../../config/supplyChain.js';
import { VEHICLE_MODELS } from '../../config/vehicles.js';
import { placeCityBuilding } from '../cityBuildings.js';
import { inBounds, getTile } from '../map.js';
import { objectBlocks, canAddBits } from '../trackRules.js';
import { dirBetween } from '../constants.js';
import { paintZoneRect } from '../zoning.js';
import { setSetting } from '../settings.js';
import { selectResearch } from '../techTree.js';
import { updateMonthly as tickContracts } from '../contracts.js';
import { purchasable } from '../vehicles.js';
import { BRIDGE_RADIUS, syncSupplyStations } from '../supplyFreightBridge.js';

/** Maximum road-network BFS distance (tiles) between supplier and consumer in a cluster. */
export const MAX_CORRIDOR_ROAD_DIST = 28;

/** Starter research target activated for Moscow so daily RP immediately progresses Tier 1. */
export const MOSCOW_STARTER_TECH_ID = 'industrial_metallurgy';

/** Priority industrial cluster buildings targeted for the starter Moscow freight rail shuttle. */
export const MOSCOW_FREIGHT_CLUSTER_IDS = Object.freeze([
  'steel_mill',
  'car_factory',
  'iron_mine',
  'concrete_plant',
  'coal_mine',
]);

const PLACE_OPTS = Object.freeze({ free: true, staged: false, skipEnv: true });

// Cardinal road link directions: N=1, E=2, S=4, W=8
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const BIT = [1, 2, 4, 8];
const OPP = [4, 8, 1, 2];

/** Tightly linked industrial, supply-chain, and university cluster definitions. */
export const MOSCOW_INDUSTRIAL_CLUSTERS = Object.freeze([
  Object.freeze({
    name: 'Steel & Auto (SE Moscow)',
    dx: 35,
    dy: 30,
    buildings: Object.freeze(['iron_mine', 'coal_mine', 'steel_mill', 'concrete_plant', 'car_factory']),
  }),
  Object.freeze({
    name: 'Aluminum & Tech (NW Moscow)',
    dx: -38,
    dy: -25,
    buildings: Object.freeze(['bauxite_mine', 'coal_mine', 'aluminum_smelter', 'electronics_fab']),
  }),
  Object.freeze({
    name: 'Food & Campus (SW Moscow)',
    dx: -25,
    dy: 28,
    buildings: Object.freeze([
      'grain_farm',
      'greenhouse_farm',
      'food_plant',
      'university',
      'research_lab',
      'hospital',
      'civic_park',
    ]),
  }),
]);

/** Starter 4x3 R/C/I zone targets placed around Moscow's rings. */
export const MOSCOW_STARTER_ZONES = Object.freeze([
  Object.freeze({ zoneType: 'R', dx: 22, dy: -18, w: 4, h: 3 }),
  Object.freeze({ zoneType: 'C', dx: -20, dy: -12, w: 4, h: 3 }),
  Object.freeze({ zoneType: 'I', dx: 28, dy: 22, w: 4, h: 3 }),
  Object.freeze({ zoneType: 'R', dx: -18, dy: 20, w: 4, h: 3 }),
]);

/** Collect perimeter road tile indices orthogonally adjacent to a `w x h` footprint at `(cx, cy)`. */
function getAdjacentRoadIndices(map, cx, cy, w, h) {
  const W = map.width;
  const out = [];
  for (let dx = 0; dx < w; dx++) {
    const nx = cx + dx;
    const nyN = cy - 1;
    if (inBounds(map, nx, nyN) && map.tiles[nyN * W + nx]?.road) out.push(nyN * W + nx);
    const nyS = cy + h;
    if (inBounds(map, nx, nyS) && map.tiles[nyS * W + nx]?.road) out.push(nyS * W + nx);
  }
  for (let dy = 0; dy < h; dy++) {
    const ny = cy + dy;
    const nxW = cx - 1;
    if (inBounds(map, nxW, ny) && map.tiles[ny * W + nxW]?.road) out.push(ny * W + nxW);
    const nxE = cx + w;
    if (inBounds(map, nxE, ny) && map.tiles[ny * W + nxE]?.road) out.push(ny * W + nxE);
  }
  return out;
}

/**
 * Bounded BFS on connected road tiles starting from `seedIndices` up to `maxDist` steps.
 * Returns a Map from road tile index -> shortest road distance from the cluster seed.
 */
function bfsConnectedRoads(map, seedIndices, maxDist) {
  const dist = new Map();
  if (!map || !seedIndices || seedIndices.length === 0) return dist;
  const W = map.width;
  const H = map.height;
  const queue = [];

  for (let i = 0; i < seedIndices.length; i++) {
    const idx = seedIndices[i];
    if (!dist.has(idx)) {
      dist.set(idx, 0);
      queue.push(idx);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const d0 = dist.get(cur);
    if (d0 >= maxDist) continue;
    const t = map.tiles[cur];
    if (!t || !t.road) continue;
    const x = cur % W;
    const y = (cur / W) | 0;

    for (let dir = 0; dir < 4; dir++) {
      if (!(t.road & BIT[dir])) continue;
      const nx = x + DX[dir];
      const ny = y + DY[dir];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nIdx = ny * W + nx;
      if (dist.has(nIdx)) continue;
      const nt = map.tiles[nIdx];
      if (!nt || !(nt.road & OPP[dir])) continue;
      dist.set(nIdx, d0 + 1);
      queue.push(nIdx);
    }
  }
  return dist;
}

/**
 * Try to place `buildingId` on an open lot adjacent to a road tile in `reachableRoads`,
 * searching outward from `(hubX, hubY)` in a deterministic spiral.
 */
function tryPlaceOnRoadNetwork(state, buildingId, hubX, hubY, reachableRoads, maxRadius) {
  const spec = CITY_BUILDING_BY_ID[buildingId];
  const map = state.map;
  if (!spec || !map || !reachableRoads || reachableRoads.size === 0) return null;

  const W = map.width;
  const H = map.height;
  const minX = W >= spec.w + 4 ? 2 : 0;
  const maxX = Math.max(minX, W >= spec.w + 4 ? W - spec.w - 2 : W - spec.w);
  const minY = H >= spec.h + 4 ? 2 : 0;
  const maxY = Math.max(minY, H >= spec.h + 4 ? H - spec.h - 2 : H - spec.h);

  const tried = new Set();
  for (let rad = 0; rad <= maxRadius; rad++) {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (rad > 0 && Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const cx = Math.max(minX, Math.min(maxX, hubX + dx));
        const cy = Math.max(minY, Math.min(maxY, hubY + dy));
        const key = cy * W + cx;
        if (tried.has(key)) continue;
        tried.add(key);

        const adj = getAdjacentRoadIndices(map, cx, cy, spec.w, spec.h);
        let onNetwork = false;
        for (let i = 0; i < adj.length; i++) {
          if (reachableRoads.has(adj[i])) {
            onNetwork = true;
            break;
          }
        }
        if (!onNetwork) continue;

        const res = placeCityBuilding(state, null, buildingId, cx, cy, 0, PLACE_OPTS);
        if (res && res.ok) return res;
      }
    }
  }
  return null;
}

/**
 * Fallback deterministic spiral search around `(ax, ay)` preferring road-adjacent lots first.
 */
function tryPlaceSpiral(state, buildingId, ax, ay, maxRadius, requireRoad) {
  const spec = CITY_BUILDING_BY_ID[buildingId];
  const map = state.map;
  if (!spec || !map) return null;

  const W = map.width;
  const H = map.height;
  const minX = W >= spec.w + 4 ? 2 : 0;
  const maxX = Math.max(minX, W >= spec.w + 4 ? W - spec.w - 2 : W - spec.w);
  const minY = H >= spec.h + 4 ? 2 : 0;
  const maxY = Math.max(minY, H >= spec.h + 4 ? H - spec.h - 2 : H - spec.h);

  const tried = new Set();
  for (let rad = 0; rad <= maxRadius; rad++) {
    const step = rad <= 12 ? 1 : 2;
    if (rad > 12 && rad % 2 !== 0) continue;
    for (let dy = -rad; dy <= rad; dy += step) {
      for (let dx = -rad; dx <= rad; dx += step) {
        if (rad > 0 && Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const cx = Math.max(minX, Math.min(maxX, ax + dx));
        const cy = Math.max(minY, Math.min(maxY, ay + dy));
        const key = cy * W + cx;
        if (tried.has(key)) continue;
        tried.add(key);

        if (requireRoad && getAdjacentRoadIndices(map, cx, cy, spec.w, spec.h).length === 0) {
          continue;
        }
        const res = placeCityBuilding(state, null, buildingId, cx, cy, 0, PLACE_OPTS);
        if (res && res.ok) return res;
      }
    }
  }
  return null;
}

/**
 * Deterministically seed tightly road-linked industrial supply-chain and university clusters
 * around Moscow so road-bound `freight_supply` trucks complete deliveries within `<= 28` road tiles.
 *
 * @param {object} state game state containing `map`
 * @param {{x:number, y:number}|null} [kremlin] Kremlin center anchor (defaults to map center)
 * @param {string[]} [log=[]] optional scenario build log array
 * @returns {{ placed: number, ids: string[] }}
 */
export function seedMoscowIndustrialCorridors(state, kremlin, log = []) {
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles) || !map.width || !map.height) {
    return { placed: 0, ids: [] };
  }

  const W = map.width;
  const H = map.height;
  const kx = kremlin && Number.isFinite(kremlin.x) ? Math.round(kremlin.x) : Math.floor(W / 2);
  const ky = kremlin && Number.isFinite(kremlin.y) ? Math.round(kremlin.y) : Math.floor(H / 2);

  const ids = [];

  for (let c = 0; c < MOSCOW_INDUSTRIAL_CLUSTERS.length; c++) {
    const cluster = MOSCOW_INDUSTRIAL_CLUSTERS[c];
    const ax = Math.max(2, Math.min(W - 4, kx + cluster.dx));
    const ay = Math.max(2, Math.min(H - 4, ky + cluster.dy));

    let hubX = ax;
    let hubY = ay;
    let reachableRoads = null;

    for (let i = 0; i < cluster.buildings.length; i++) {
      const buildingId = cluster.buildings[i];
      const spec = CITY_BUILDING_BY_ID[buildingId];
      if (!spec) continue;

      let res = null;
      if (reachableRoads && reachableRoads.size > 0) {
        // Place tightly on the same connected road network within <= MAX_CORRIDOR_ROAD_DIST road tiles
        res = tryPlaceOnRoadNetwork(state, buildingId, hubX, hubY, reachableRoads, Math.min(20, MAX_CORRIDOR_ROAD_DIST));
      }
      if (!res) {
        // Prefer road-adjacent placement near cluster hub/anchor
        res = tryPlaceSpiral(state, buildingId, hubX, hubY, 28, true);
      }
      if (!res && spec.requiresRoadAccess === false) {
        res = tryPlaceSpiral(state, buildingId, hubX, hubY, 28, false);
      }

      if (res && res.ok && res.building) {
        ids.push(buildingId);
        if (!reachableRoads) {
          hubX = res.building.originX;
          hubY = res.building.originY;
          const seedRoads = getAdjacentRoadIndices(map, hubX, hubY, res.building.w, res.building.h);
          if (seedRoads.length > 0) {
            reachableRoads = bfsConnectedRoads(map, seedRoads, MAX_CORRIDOR_ROAD_DIST);
          }
        }
      }
    }
  }

  if (Array.isArray(log)) {
    log.push(`ecosystem: seeded ${ids.length} road-linked industrial & campus buildings across ${MOSCOW_INDUSTRIAL_CLUSTERS.length} clusters`);
  }

  return { placed: ids.length, ids };
}

/** True when a tile is open, unzoned buildable land. */
function isOpenUnzonedLand(tile) {
  if (!tile) return false;
  if (tile.terrain === 'water') return false;
  if (tile.road || tile.rail) return false;
  if (tile.building) return false;
  if (tile.zone) return false;
  if (objectBlocks(tile)) return false;
  return true;
}

/** Count open unzoned land tiles and road-adjacent open tiles in a `w x h` rectangle at `(x0, y0)`. */
function scoreZoneRect(map, x0, y0, w, h) {
  let open = 0;
  let roadAdj = 0;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = x0 + dx;
      const y = y0 + dy;
      if (!inBounds(map, x, y)) return { open: 0, roadAdj: 0 };
      const tile = getTile(map, x, y);
      if (!isOpenUnzonedLand(tile)) continue;
      open++;
      for (let dir = 0; dir < 4; dir++) {
        const nt = getTile(map, x + DX[dir], y + DY[dir]);
        if (nt && nt.road) {
          roadAdj++;
          break;
        }
      }
    }
  }
  return { open, roadAdj };
}

/**
 * Paint 3–4 neat `4x3` starter R, C, and I development zones on open road-adjacent land
 * around Moscow's rings, enabling `state.hasZones = true` when at least one tile is painted.
 *
 * @param {object} state game state containing `map`
 * @param {{x:number, y:number}|null} [kremlin] Kremlin center anchor (defaults to map center)
 * @param {string[]} [log=[]] optional scenario build log array
 * @returns {{ zonedTiles: number }}
 */
export function seedMoscowStarterZones(state, kremlin, log = []) {
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles) || !map.width || !map.height) {
    return { zonedTiles: 0 };
  }

  const W = map.width;
  const H = map.height;
  const kx = kremlin && Number.isFinite(kremlin.x) ? Math.round(kremlin.x) : Math.floor(W / 2);
  const ky = kremlin && Number.isFinite(kremlin.y) ? Math.round(kremlin.y) : Math.floor(H / 2);

  let zonedTiles = 0;
  let patches = 0;

  for (let i = 0; i < MOSCOW_STARTER_ZONES.length; i++) {
    const z = MOSCOW_STARTER_ZONES[i];
    const ax = Math.max(2, Math.min(W - z.w - 2, kx + z.dx));
    const ay = Math.max(2, Math.min(H - z.h - 2, ky + z.dy));

    let best = null;
    for (let rad = 0; rad <= 24; rad += 2) {
      for (let dy = -rad; dy <= rad; dy += 2) {
        for (let dx = -rad; dx <= rad; dx += 2) {
          if (rad > 0 && Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
          const x0 = Math.max(1, Math.min(W - z.w - 1, ax + dx));
          const y0 = Math.max(1, Math.min(H - z.h - 1, ay + dy));
          const s = scoreZoneRect(map, x0, y0, z.w, z.h);
          if (s.roadAdj === 0 || s.open < 4) continue;
          if (!best || s.open > best.open || (s.open === best.open && s.roadAdj > best.roadAdj)) {
            best = { x0, y0, open: s.open, roadAdj: s.roadAdj };
          }
          if (best.open === z.w * z.h && best.roadAdj >= 2) break;
        }
        if (best && best.open === z.w * z.h && best.roadAdj >= 2) break;
      }
      if (best && best.open === z.w * z.h && best.roadAdj >= 2) break;
    }

    if (best) {
      const res = paintZoneRect(state, best.x0, best.y0, best.x0 + z.w - 1, best.y0 + z.h - 1, z.zoneType);
      if (res && res.ok && res.painted > 0) {
        zonedTiles += res.painted;
        patches++;
      }
    }
  }

  if (zonedTiles > 0) {
    state.hasZones = true;
  }

  if (Array.isArray(log)) {
    log.push(`zoning: painted ${zonedTiles} starter R/C/I tiles across ${patches} Moscow development zones`);
  }

  return { zonedTiles };
}

/**
 * Activate modern simulation systems for Moscow:
 * - Enables `contracts`, `rushHourTraffic`, and `trafficEnvironment` via `setSetting`
 * - Selects `'industrial_metallurgy'` as active Tier 1 research
 * - Runs `tickContracts` (monthly contract offer generator) when date/news state is ready
 *
 * @param {object} state game state
 * @param {string[]} [log=[]] optional scenario build log array
 * @returns {{ activeTechId: string|null, contractsEnabled: boolean, rushHourEnabled: boolean }}
 */
export function enableMoscowModernSystems(state, log = []) {
  if (!state) {
    return { activeTechId: null, contractsEnabled: false, rushHourEnabled: false };
  }

  setSetting(state, 'contracts', true);
  setSetting(state, 'rushHourTraffic', true);
  setSetting(state, 'cityEvents', true);
  setSetting(state, 'trafficEnvironment', true);

  const res = selectResearch(state, MOSCOW_STARTER_TECH_ID);
  const activeTechId = res && res.ok
    ? res.activeTechId
    : (state.research && typeof state.research.activeTechId === 'string' ? state.research.activeTechId : null);

  if (state.date && Array.isArray(state.news)) {
    tickContracts({ state, ctx: { state } });
  }

  if (Array.isArray(log)) {
    const offers = state.contracts && Array.isArray(state.contracts.offers) ? state.contracts.offers.length : 0;
    log.push(
      `systems: enabled contracts (offers:${offers}), rushHourTraffic, trafficEnvironment; active research=${activeTechId || 'none'}`,
    );
  }

  return {
    activeTechId,
    contractsEnabled: true,
    rushHourEnabled: true,
  };
}

/** True when a tile is completely clear surface land (no water, road, rail, tunnel, building, or blocking object). */
function isClearSurfaceTile(map, x, y) {
  if (!inBounds(map, x, y)) return false;
  const t = map.tiles[y * map.width + x];
  if (!t) return false;
  if (t.terrain === 'water') return false;
  if (t.building || t.road || t.rail || t.tunnel || t.tram) return false;
  if (objectBlocks(t)) return false;
  return true;
}

/** Return the footprint tile list of a rail station candidate. */
function stationTilesOf(st) {
  const out = [];
  for (let i = 0; i < st.length; i++) {
    out.push(st.axis === 'x' ? { x: st.x + i, y: st.y } : { x: st.x, y: st.y + i });
  }
  return out;
}

/** True when any tile orthogonally adjacent to the footprint already holds a station (prevents unintended merges). */
function touchesExistingStation(map, tiles) {
  for (let i = 0; i < tiles.length; i++) {
    const p = tiles[i];
    for (let d = 0; d < 4; d++) {
      const nx = p.x + DX[d];
      const ny = p.y + DY[d];
      if (!inBounds(map, nx, ny)) continue;
      const b = map.tiles[ny * map.width + nx]?.building;
      if (b && b.type === 'station') return true;
    }
  }
  return false;
}

/** Minimum Manhattan distance from a station footprint to `(bx, by)`. */
function minDistToAnchor(tiles, bx, by) {
  let best = Infinity;
  for (let i = 0; i < tiles.length; i++) {
    const d = Math.abs(tiles[i].x - bx) + Math.abs(tiles[i].y - by);
    if (d < best) best = d;
  }
  return best;
}

/** Minimum Manhattan distance between two station footprints. */
function minFootprintSeparation(tilesA, tilesB) {
  let best = Infinity;
  for (let i = 0; i < tilesA.length; i++) {
    for (let j = 0; j < tilesB.length; j++) {
      const d = Math.abs(tilesA[i].x - tilesB[j].x) + Math.abs(tilesA[i].y - tilesB[j].y);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Collect deterministic candidate rail station sites within `BRIDGE_RADIUS` of a completed
 * supply-chain building anchor.
 */
function findStationCandidatesForBuilding(game, building, length, maxCandidates = 28) {
  const { map } = game.state;
  const W = map.width;
  const H = map.height;
  const bx = building.originX;
  const by = building.originY;
  const found = [];

  for (let y = Math.max(1, by - BRIDGE_RADIUS); y <= Math.min(H - 2, by + BRIDGE_RADIUS); y++) {
    for (let x = Math.max(1, bx - BRIDGE_RADIUS); x <= Math.min(W - 2, bx + BRIDGE_RADIUS); x++) {
      for (let a = 0; a < 2; a++) {
        const axis = a === 0 ? 'x' : 'y';
        const endX = axis === 'x' ? x + length - 1 : x;
        const endY = axis === 'y' ? y + length - 1 : y;
        if (endX >= W - 1 || endY >= H - 1) continue;

        const st = { x, y, axis, length, buildingId: building.buildingId, anchorX: bx, anchorY: by };
        const tiles = stationTilesOf(st);
        const dist = minDistToAnchor(tiles, bx, by);
        if (dist > BRIDGE_RADIUS) continue;

        let ok = true;
        for (let i = 0; i < tiles.length; i++) {
          if (!isClearSurfaceTile(map, tiles[i].x, tiles[i].y)) {
            ok = false;
            break;
          }
        }
        if (!ok || touchesExistingStation(map, tiles)) continue;

        const dry = game.buildRailStation(x, y, axis, length, { dryRun: true });
        if (!dry || !dry.ok) continue;

        found.push({ ...st, tiles, dist });
      }
    }
  }

  found.sort((a, b) => (a.dist - b.dist) || (a.y - b.y) || (a.x - b.x) || (a.axis < b.axis ? -1 : 1));
  return found.slice(0, maxCandidates);
}

/** Build a straight or L-shaped surface track path connecting an end port of `stA` to an end port of `stB`. */
function buildConnectingPath(stA, stB) {
  // Case 1: Straight horizontal shuttle
  if (stA.axis === 'x' && stB.axis === 'x' && stA.y === stB.y) {
    const left = stA.x < stB.x ? stA : stB;
    const right = stA.x < stB.x ? stB : stA;
    const x0 = left.x + left.length;
    const x1 = right.x - 1;
    if (x1 - x0 + 1 < 2 || x1 - x0 + 1 > 28) return null;
    const pts = [];
    for (let x = x0; x <= x1; x++) pts.push({ x, y: left.y });
    return { pts, bends: 0 };
  }

  // Case 2: Straight vertical shuttle
  if (stA.axis === 'y' && stB.axis === 'y' && stA.x === stB.x) {
    const top = stA.y < stB.y ? stA : stB;
    const bot = stA.y < stB.y ? stB : stA;
    const y0 = top.y + top.length;
    const y1 = bot.y - 1;
    if (y1 - y0 + 1 < 2 || y1 - y0 + 1 > 28) return null;
    const pts = [];
    for (let y = y0; y <= y1; y++) pts.push({ x: top.x, y });
    return { pts, bends: 0 };
  }

  // Case 3: Clean L-shaped track (one 'x' station, one 'y' station)
  if (stA.axis !== stB.axis) {
    const sx = stA.axis === 'x' ? stA : stB;
    const sy = stA.axis === 'y' ? stA : stB;
    const cornerX = sy.x;
    const cornerY = sx.y;

    let startX;
    let stepX;
    if (cornerX >= sx.x + sx.length + 1) {
      startX = sx.x + sx.length;
      stepX = 1;
    } else if (cornerX <= sx.x - 2) {
      startX = sx.x - 1;
      stepX = -1;
    } else {
      return null;
    }

    let endY;
    let stepY;
    if (cornerY <= sy.y - 2) {
      endY = sy.y - 1;
      stepY = 1;
    } else if (cornerY >= sy.y + sy.length + 1) {
      endY = sy.y + sy.length;
      stepY = -1;
    } else {
      return null;
    }

    const pts = [];
    for (let x = startX; x !== cornerX; x += stepX) pts.push({ x, y: cornerY });
    pts.push({ x: cornerX, y: cornerY });
    for (let y = cornerY + stepY; y !== endY + stepY; y += stepY) pts.push({ x: cornerX, y });

    if (pts.length < 3 || pts.length > 32) return null;
    return { pts, bends: 1 };
  }

  return null;
}

/**
 * Validate every tile of `pts` for 0-error surface rail construction and find a valid
 * adjacent rail depot site beside a plain non-road track tile.
 */
function validateTrackAndDepot(game, stA, stB, pts) {
  const { map } = game.state;
  const W = map.width;
  const occupied = new Set();
  for (const p of stA.tiles) occupied.add(p.y * W + p.x);
  for (const p of stB.tiles) occupied.add(p.y * W + p.x);

  const trackSet = new Set();
  let roadCrossings = 0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!inBounds(map, p.x, p.y)) return null;
    const key = p.y * W + p.x;
    if (occupied.has(key) || trackSet.has(key)) return null;
    trackSet.add(key);

    const t = map.tiles[key];
    if (!t || t.terrain === 'water' || t.building || t.rail || t.tunnel || t.tram || objectBlocks(t)) {
      return null;
    }

    let bits = 0;
    if (i > 0) bits |= dirBetween(p.x, p.y, pts[i - 1].x, pts[i - 1].y);
    if (i < pts.length - 1) bits |= dirBetween(p.x, p.y, pts[i + 1].x, pts[i + 1].y);
    if (i === 0 && pts.length > 1) bits |= dirBetween(pts[1].x, pts[1].y, pts[0].x, pts[0].y);
    if (i === pts.length - 1 && pts.length > 1) bits |= dirBetween(pts[pts.length - 2].x, pts[pts.length - 2].y, pts[pts.length - 1].x, pts[pts.length - 1].y);

    if (canAddBits(t, 'rail', bits, false)) return null;
    if (t.road) roadCrossings++;
  }

  // Dry-run the track line to guarantee 0 failed tiles
  const dryTrack = game.buildRailPath(pts, { dryRun: true });
  if (!dryTrack || !dryTrack.ok) return null;

  // Find a deterministic rail depot site adjacent to a plain (non-road) track tile
  let bestDepot = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const pt = map.tiles[p.y * W + p.x];
    if (pt.road) continue; // keep depot junction off road level crossings

    for (let d = 0; d < 4; d++) {
      const dx = p.x + DX[d];
      const dy = p.y + DY[d];
      if (!inBounds(map, dx, dy)) continue;
      const dKey = dy * W + dx;
      if (occupied.has(dKey) || trackSet.has(dKey)) continue;
      if (!isClearSurfaceTile(map, dx, dy)) continue;

      const dir = dirBetween(dx, dy, p.x, p.y);
      const dryDep = game.buildDepot(dx, dy, 'rail', dir, { dryRun: true });
      if (!dryDep || !dryDep.ok) continue;

      bestDepot = { x: dx, y: dy, dir };
      break;
    }
    if (bestDepot) break;
  }

  if (!bestDepot) return null;
  return { depot: bestDepot, roadCrossings };
}

/** Pick a deterministic purchasable plain-rail locomotive for the current game year. */
function pickFreightEngineId(state) {
  const year = state && state.date ? state.date.year : 1950;
  const preferred = ['eng_comet', 'eng_thunder', 'eng_puffer', 'eng_arrow', 'eng_bolt'];
  for (let i = 0; i < preferred.length; i++) {
    const m = VEHICLE_MODELS.find((q) => q.id === preferred[i]);
    if (m && purchasable(m, year, false)) return m.id;
  }
  const any = VEHICLE_MODELS.find((q) => q.kind === 'engine' && purchasable(q, year, true));
  return any ? any.id : 'eng_comet';
}

/**
 * Deterministically build a short, 100%-connected surface freight rail shuttle serving
 * Moscow's Steel Mill / Concrete / Auto industrial cluster:
 *  - 2 rail stations within `BRIDGE_RADIUS = 6` tiles of completed cluster buildings
 *  - 1 connecting straight or L-shaped surface rail track (0 failed track tiles)
 *  - 1 rail depot connected directly to the shuttle track
 *  - 1 active freight train with steel (`STEL`), iron ore (`IORE`), and goods (`GOOD`) wagons
 *    and valid shuttle orders between the 2 stations, started and running (0 lost vehicles)
 *  - Calls `syncSupplyStations(game.state, { force: true })` immediately so cargo is bridged on day 1
 *
 * @param {object} game Game instance
 * @param {string[]} [log=[]] optional scenario build log array
 * @returns {{ ok: boolean, stations: object[], depotId: number|null, vehicleId: number|null, trackTiles: number, failedTrackTiles: number, bridgedStations: number, loadedCargo: number }}
 */
export function seedMoscowFreightRail(game, log = []) {
  const empty = {
    ok: false,
    stations: [],
    depotId: null,
    vehicleId: null,
    trackTiles: 0,
    failedTrackTiles: 0,
    bridgedStations: 0,
    loadedCargo: 0,
  };

  if (
    !game || !game.state || !game.state.map
    || typeof game.buildRailStation !== 'function'
    || typeof game.buildRailPath !== 'function'
    || typeof game.buildDepot !== 'function'
    || typeof game.buyVehicle !== 'function'
    || typeof game.setOrders !== 'function'
    || typeof game.startVehicle !== 'function'
  ) {
    return empty;
  }

  const { state } = game;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];

  // Target completed Steel / Concrete / Auto cluster buildings first, falling back to any completed supply building
  const clusterTargets = [];
  for (let i = 0; i < MOSCOW_FREIGHT_CLUSTER_IDS.length; i++) {
    const id = MOSCOW_FREIGHT_CLUSTER_IDS[i];
    for (let j = 0; j < buildings.length; j++) {
      const b = buildings[j];
      if (b && b.stage === 3 && b.buildingId === id) clusterTargets.push(b);
    }
  }
  const fallbackTargets = buildings.filter((b) => b && b.stage === 3 && BUILDING_RECIPES[b.buildingId]);
  const targets = clusterTargets.length > 0 ? clusterTargets : fallbackTargets;
  if (targets.length === 0) return empty;

  let chosen = null;

  for (const stationLen of [2, 1]) {
    const candidates = [];
    const seenKeys = new Set();
    for (let i = 0; i < targets.length; i++) {
      const cands = findStationCandidatesForBuilding(game, targets[i], stationLen);
      for (let j = 0; j < cands.length; j++) {
        const c = cands[j];
        const k = `${c.x},${c.y},${c.axis},${c.buildingId}`;
        if (seenKeys.has(k)) continue;
        seenKeys.add(k);
        candidates.push(c);
      }
    }

    for (let i = 0; i < candidates.length; i++) {
      const stA = candidates[i];
      for (let j = i + 1; j < candidates.length; j++) {
        const stB = candidates[j];
        if (minFootprintSeparation(stA.tiles, stB.tiles) < 3) continue;

        const conn = buildConnectingPath(stA, stB);
        if (!conn) continue;

        const valid = validateTrackAndDepot(game, stA, stB, conn.pts);
        if (!valid) continue;

        const diffBuilding = stA.buildingId !== stB.buildingId ? 0 : 1;
        const score =
          diffBuilding * 10000
          + conn.bends * 1000
          + valid.roadCrossings * 500
          + conn.pts.length * 10
          + stA.dist + stB.dist;

        if (!chosen || score < chosen.score) {
          chosen = {
            stA,
            stB,
            pts: conn.pts,
            depot: valid.depot,
            score,
          };
        }
        // Early-exit once we find an ideal straight, zero-crossing, two-building shuttle
        if (diffBuilding === 0 && conn.bends === 0 && valid.roadCrossings === 0 && conn.pts.length <= 8) {
          break;
        }
      }
      if (chosen && chosen.score < 100) break;
    }

    if (chosen) break;
  }

  if (!chosen) {
    if (Array.isArray(log)) {
      log.push('freightRail: no clear surface corridor near Moscow industrial cluster; skipped');
    }
    return empty;
  }

  const resA = game.buildRailStation(chosen.stA.x, chosen.stA.y, chosen.stA.axis, chosen.stA.length);
  if (!resA || !resA.ok) return empty;

  const resB = game.buildRailStation(chosen.stB.x, chosen.stB.y, chosen.stB.axis, chosen.stB.length);
  if (!resB || !resB.ok || resB.stationId === resA.stationId) return empty;

  const trackRes = game.buildRailPath(chosen.pts);
  if (!trackRes || !trackRes.ok) {
    return { ...empty, failedTrackTiles: chosen.pts.length };
  }

  const depRes = game.buildDepot(chosen.depot.x, chosen.depot.y, 'rail', chosen.depot.dir);
  if (!depRes || !depRes.ok) return empty;

  const engineId = pickFreightEngineId(state);
  const consist = [
    { modelId: 'wag_flat', cargoId: 'STEL' },
    { modelId: 'wag_hopper', cargoId: 'IORE' },
    { modelId: 'wag_box', cargoId: 'GOOD' },
  ];

  const buyRes = game.buyVehicle(depRes.depotId, { modelId: engineId, consist });
  if (!buyRes || !buyRes.ok || !buyRes.vehicle) return empty;

  const vehicle = buyRes.vehicle;
  const ordersRes = game.setOrders(vehicle.id, [
    { stationId: resA.stationId, full: false },
    { stationId: resB.stationId, full: false },
  ]);
  if (!ordersRes || !ordersRes.ok) return empty;

  game.startVehicle(vehicle.id);

  // Bridge industrial supply-chain outputs onto the new rail stations immediately on day 1
  const bridgeRes = syncSupplyStations(state, { force: true });

  if (Array.isArray(log)) {
    log.push(
      `freightRail: built surface freight shuttle (stations #${resA.stationId} <-> #${resB.stationId}, ${chosen.pts.length} rail tiles, depot #${depRes.depotId}, train #${vehicle.id} [${engineId}: STEL/IORE/GOOD], bridged=${bridgeRes.bridgedStations}, loaded=${bridgeRes.loaded})`,
    );
  }

  return {
    ok: true,
    stations: [
      {
        x: chosen.stA.x,
        y: chosen.stA.y,
        axis: chosen.stA.axis,
        length: chosen.stA.length,
        stationId: resA.stationId,
        anchorBuildingId: chosen.stA.buildingId,
      },
      {
        x: chosen.stB.x,
        y: chosen.stB.y,
        axis: chosen.stB.axis,
        length: chosen.stB.length,
        stationId: resB.stationId,
        anchorBuildingId: chosen.stB.buildingId,
      },
    ],
    depotId: depRes.depotId,
    vehicleId: vehicle.id,
    trackTiles: chosen.pts.length,
    failedTrackTiles: 0,
    bridgedStations: bridgeRes.bridgedStations,
    loadedCargo: bridgeRes.loaded,
  };
}

/**
 * Convenience orchestrator that seeds Moscow's industrial corridors, starter R/C/I zones,
 * modern systems, and live surface freight rail shuttle in one deterministic pass.
 *
 * @param {object} game Game instance
 * @param {{x:number, y:number}|null} [kremlin=null] Kremlin center anchor
 * @param {string[]} [log=[]] optional scenario build log array
 * @returns {{ corridors: object, zones: object, systems: object, freightRail: object }}
 */
export function seedMoscowEcosystem(game, kremlin = null, log = []) {
  const state = game && game.state ? game.state : null;
  const corridors = seedMoscowIndustrialCorridors(state, kremlin, log);
  const zones = seedMoscowStarterZones(state, kremlin, log);
  const systems = enableMoscowModernSystems(state, log);
  const freightRail = seedMoscowFreightRail(game, log);
  return { corridors, zones, systems, freightRail };
}
