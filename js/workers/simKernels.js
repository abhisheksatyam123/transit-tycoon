/**
 * Pure, deterministic simulation kernels for multi-worker parallel execution.
 * No DOM, no Math.random, no UI/renderer imports.
 *
 * All environment band computations preserve exact floating-point accumulation
 * order and Float32Array precision so striped parallel results match
 * single-threaded `computeEnvironmentMap()` byte-for-byte.
 */
import { getRoadLaneCount } from '../simulation/transport/road/laneControl.js';
import { CITY_BUILDING_BY_ID } from '../config/city/cityBuildings.js';
import { getTownEnvironmentReport } from '../simulation/city/environment.js';
import { getTechBonuses } from '../simulation/progression/techTree.js';
import { DIRS, OPPOSITE } from '../simulation/core/constants.js';
import { isTypedSignal } from '../simulation/transport/signals/pathSignals.js';

const HEAVY_INDUSTRIES = new Set([
  'coal_mine', 'power_station', 'oil_wells', 'refinery', 'factory',
  'factory_tropic', 'iron_mine', 'steel_mill', 'quarry', 'paper_mill',
  'building_materials', 'copper_mine', 'chemical_plant', 'printing_works',
]);

const CLEAN_INDUSTRIES = new Set([
  'forest', 'water_supply', 'water_tower', 'bank', 'bank_tropic',
  'cotton_candy_forest', 'toy_shop',
]);

const LIGHT_INDUSTRIES = new Set([
  'farm', 'sawmill', 'food_plant', 'food_plant_tropic', 'maize_farm',
  'fruit_plantation', 'rubber_plantation', 'lumber_mill', 'diamond_mine',
]);

/** Generous vertical halo (rows) covering max radiation radius + multi-tile building offsets. */
const DEFAULT_HALO_ROWS = 12;

function hasTrees(tile) {
  return !!(tile && (tile.terrain === 'forest' || (tile.trees && tile.trees > 0)));
}

function isPark(tile) {
  return !!(tile && (
    tile.park ||
    tile.roundaboutIsland === 1 ||
    (tile.building && tile.building.type === 'park') ||
    tile.object === 'park'
  ));
}

function isAirport(tile) {
  return !!(tile && (
    tile.airport ||
    (tile.building && tile.building.type === 'station' && tile.building.kind === 'airport')
  ));
}

function industryPollution(tile, industryById) {
  const b = tile.building;
  if (!b || b.type !== 'industry') return 0;
  let typeId = b.industryType || b.kind || null;
  if (!typeId && b.industryId != null && industryById) {
    const ind = industryById.get(b.industryId);
    if (ind) typeId = ind.type;
  }
  if (!typeId) return 42;
  if (CLEAN_INDUSTRIES.has(typeId)) return 0;
  if (LIGHT_INDUSTRIES.has(typeId)) return 10;
  if (HEAVY_INDUSTRIES.has(typeId)) return 46;
  return 28;
}

/** Radiate positive emission into a horizontal band `[y0..y1]` matching `environment.js` bit-for-bit. */
function radiateBand(slice, W, H, y0, y1, cx, cy, strength, radius) {
  if (strength <= 0) return;
  const ry0 = Math.max(y0, Math.max(0, cy - radius));
  const ry1 = Math.min(y1, Math.min(H - 1, cy + radius));
  if (ry0 > ry1) return;
  const rx0 = Math.max(0, cx - radius);
  const rx1 = Math.min(W - 1, cx + radius);
  for (let y = ry0; y <= ry1; y++) {
    const dy = Math.abs(y - cy);
    const localRow = (y - y0) * W;
    for (let x = rx0; x <= rx1; x++) {
      const d = Math.abs(x - cx) + dy;
      if (d > radius) continue;
      const falloff = 1 - d / (radius + 1);
      slice[localRow + x] += strength * falloff * falloff;
    }
  }
}

/** Radiate signed delta into a horizontal band `[y0..y1]` matching `environment.js` bit-for-bit. */
function radiateSignedBand(slice, W, H, y0, y1, cx, cy, delta, radius) {
  if (!delta) return;
  const ry0 = Math.max(y0, Math.max(0, cy - radius));
  const ry1 = Math.min(y1, Math.min(H - 1, cy + radius));
  if (ry0 > ry1) return;
  const rx0 = Math.max(0, cx - radius);
  const rx1 = Math.min(W - 1, cx + radius);
  for (let y = ry0; y <= ry1; y++) {
    const dy = Math.abs(y - cy);
    const localRow = (y - y0) * W;
    for (let x = rx0; x <= rx1; x++) {
      const d = Math.abs(x - cx) + dy;
      if (d > radius) continue;
      const falloff = 1 - d / (radius + 1);
      slice[localRow + x] += delta * falloff * falloff;
    }
  }
}

/**
 * Extract a lightweight, structured-cloneable snapshot of `state` containing only
 * the map tiles, industries, towns and research unlocks needed by simulation workers.
 * @param {object} state
 * @returns {{map:{width:number,height:number,tiles:Array},industries:Array,towns:Array,research:object|null}}
 */
export function extractCompactMap(state) {
  const map = state && state.map;
  if (!map || !map.width || !map.height) {
    return {
      map: { width: 0, height: 0, tiles: [] },
      industries: [],
      towns: [],
      research: null,
    };
  }

  const width = map.width;
  const height = map.height;
  const N = width * height;
  const srcTiles = map.tiles || [];
  const tiles = new Array(N);

  for (let i = 0; i < N; i++) {
    const t = srcTiles[i];
    if (!t) {
      tiles[i] = null;
      continue;
    }
    const ct = {};
    if (t.terrain !== undefined) ct.terrain = t.terrain;
    if (t.trees) ct.trees = t.trees;
    if (t.park) ct.park = t.park;
    if (t.roundaboutIsland !== undefined) ct.roundaboutIsland = t.roundaboutIsland;
    if (t.object !== undefined) ct.object = t.object;
    if (t.airport) ct.airport = t.airport;
    if (t.road) ct.road = t.road;
    if (t.roadLanes !== undefined) ct.roadLanes = t.roadLanes;
    if (t.roadType !== undefined) ct.roadType = t.roadType; // Road Builder type id (routing uses oneWay; type is for the kernel's road info)
    if (t.roadHighway !== undefined) ct.roadHighway = t.roadHighway;
    if (t.highway !== undefined) ct.highway = t.highway;
    if (t.roundabout !== undefined) ct.roundabout = t.roundabout;
    if (t.trafficControl !== undefined) ct.trafficControl = t.trafficControl;
    if (t.oneWay !== undefined) ct.oneWay = t.oneWay;
    if (t.roadOneWay !== undefined) ct.roadOneWay = t.roadOneWay;
    if (t.rail) ct.rail = t.rail;
    if (t.building) {
      const b = t.building;
      const cb = { type: b.type };
      if (b.kind !== undefined) cb.kind = b.kind;
      if (b.industryType !== undefined) cb.industryType = b.industryType;
      if (b.industryId !== undefined) cb.industryId = b.industryId;
      if (b.buildingId !== undefined) cb.buildingId = b.buildingId;
      if (b.anchor !== undefined) cb.anchor = b.anchor;
      if (b.w !== undefined) cb.w = b.w;
      if (b.h !== undefined) cb.h = b.h;
      ct.building = cb;
    }
    tiles[i] = ct;
  }

  const industries = Array.isArray(state.industries)
    ? state.industries.map((ind) => ({ id: ind.id, type: ind.type }))
    : [];

  const towns = Array.isArray(state.towns)
    ? state.towns.map((town) => ({
        id: town.id,
        name: town.name,
        x: town.x,
        y: town.y,
        houses: Array.isArray(town.houses)
          ? town.houses.map((h) => ({ x: h.x, y: h.y }))
          : [],
      }))
    : [];

  const research = state.research && Array.isArray(state.research.unlocked)
    ? { unlocked: state.research.unlocked.slice() }
    : null;

  return {
    map: {
      width,
      height,
      tiles,
    },
    industries,
    towns,
    research,
  };
}

// ---------------------------------------------------------------------------------------------
// Compact environment input (worker transfer format)
//
// computeEnvironmentBand reads only these tile properties: terrain (forest / water), trees > 0,
// park, roundaboutIsland === 1, object === 'park', airport, road, roadLanes, roadHighway,
// highway === 1, rail, building. Instead of cloning ~20 fields of every tile object to every
// worker, the main thread packs exactly those into typed arrays (+ one JSON string for the
// buildings, which are sparse). Unpacking rebuilds tile objects that the kernel reads identically,
// so results stay byte-for-byte equal to computeEnvironmentMap().
// ---------------------------------------------------------------------------------------------
const F_TREES = 1, F_PARK = 2, F_ISLAND = 4, F_OBJPARK = 8, F_AIRPORT = 16, F_ROAD = 32,
  F_ROADHWY = 64, F_HWY = 128, F_RAIL = 256, F_MISSING = 512;
const T_OTHER = 0, T_FOREST = 1, T_WATER = 2;

/**
 * Pack the environment-relevant part of `state` (main thread). Cost: one pass over the tiles.
 * @param {object} state
 * @returns {{width:number,height:number,terrain:Uint8Array,flags:Uint16Array,lanes:Uint8Array,
 *   bIdx:Int32Array,bJson:string,industries:{id:any,type:any}[],research:{unlocked:any[]}|null,sig:number}}
 */
export function packEnvInput(state) {
  const map = state && state.map;
  const W = map && map.width ? map.width : 0, H = map && map.height ? map.height : 0, N = W * H;
  const terrain = new Uint8Array(N), flags = new Uint16Array(N), lanes = new Uint8Array(N);
  const bIdx = [], bRecs = [];
  const tiles = (map && map.tiles) || [];
  let h = (0x811c9dc5 ^ W ^ (H << 16)) | 0; // signature folded into the same pass (no second scan)
  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (!t) { flags[i] = F_MISSING; lanes[i] = 0; h = Math.imul(h ^ (F_MISSING << 2), 16777619); continue; }
    terrain[i] = t.terrain === 'forest' ? T_FOREST : t.terrain === 'water' ? T_WATER : T_OTHER;
    let f = 0;
    if (t.trees && t.trees > 0) f |= F_TREES;
    if (t.park) f |= F_PARK;
    if (t.roundaboutIsland === 1) f |= F_ISLAND;
    if (t.object === 'park') f |= F_OBJPARK;
    if (t.airport) f |= F_AIRPORT;
    if (t.road) f |= F_ROAD;
    if (t.roadHighway) f |= F_ROADHWY;
    if (t.highway === 1) f |= F_HWY;
    if (t.rail) f |= F_RAIL;
    flags[i] = f;
    const ln = (typeof t.roadLanes === 'number' && Number.isFinite(t.roadLanes) && t.roadLanes > 0)
      ? Math.max(1, Math.min(6, Math.floor(t.roadLanes)))
      : 0;
    lanes[i] = ln;
    h = Math.imul(h ^ (terrain[i] | (f << 2) | (ln << 12)), 16777619);
    const b = t.building;
    // only buildings the kernel reacts to: parks, airports, industry, city-building anchors
    // (every other building type leaves noise/pollution unchanged, so it is not sent)
    if (b && (b.type === 'park' || b.type === 'industry' || (b.type === 'station' && b.kind === 'airport')
      || (b.type === 'city' && b.anchor))) {
      const cb = { type: b.type };
      if (b.kind !== undefined) cb.kind = b.kind;
      if (b.industryType !== undefined) cb.industryType = b.industryType;
      if (b.industryId !== undefined) cb.industryId = b.industryId;
      if (b.buildingId !== undefined) cb.buildingId = b.buildingId;
      if (b.anchor !== undefined) cb.anchor = b.anchor;
      if (b.w !== undefined) cb.w = b.w;
      if (b.h !== undefined) cb.h = b.h;
      bIdx.push(i); bRecs.push(cb);
    }
  }
  const industries = Array.isArray(state && state.industries) ? state.industries.map((ind) => ({ id: ind.id, type: ind.type })) : [];
  const research = state && state.research && Array.isArray(state.research.unlocked) ? { unlocked: state.research.unlocked.slice() } : null;
  const packed = { width: W, height: H, terrain, flags, lanes, bIdx: Int32Array.from(bIdx), bJson: JSON.stringify(bRecs), industries, research, sig: 0 };
  const str = packed.bJson + '|' + bIdx.join(',') + '|' + JSON.stringify(industries) + '|' + JSON.stringify(research);
  for (let k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619);
  packed.sig = h >>> 0;
  return packed;
}

/** 32-bit FNV-1a style hash of a packed input (standalone form; packEnvInput computes its own while packing). */
export function envInputSignature(p) {
  let h = 0x811c9dc5 ^ p.width ^ (p.height << 16);
  const mixArr = (a) => { for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619); } };
  mixArr(p.terrain); mixArr(p.flags); mixArr(p.bIdx);
  if (p.lanes instanceof Uint8Array) { mixArr(p.lanes); } else if (p.lanes) { const lb = new Uint32Array(p.lanes.buffer, p.lanes.byteOffset, p.lanes.length); mixArr(lb); }
  const str = p.bJson + '|' + JSON.stringify(p.industries) + '|' + JSON.stringify(p.research);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Rebuild a kernel snapshot (`{map:{width,height,tiles},industries,research}`) from a packed input.
 * @param {ReturnType<typeof packEnvInput>} p
 */
export function unpackEnvInput(p) {
  const W = p.width, H = p.height, N = W * H, tiles = new Array(N);
  for (let i = 0; i < N; i++) {
    const f = p.flags[i];
    if (f & F_MISSING) { tiles[i] = null; continue; }
    const t = {};
    const tc = p.terrain[i];
    if (tc === T_FOREST) t.terrain = 'forest'; else if (tc === T_WATER) t.terrain = 'water';
    if (f & F_TREES) t.trees = 1;
    if (f & F_PARK) t.park = true;
    if (f & F_ISLAND) t.roundaboutIsland = 1;
    if (f & F_OBJPARK) t.object = 'park';
    if (f & F_AIRPORT) t.airport = true;
    if (f & F_ROAD) t.road = 1;
    if (f & F_ROADHWY) t.roadHighway = true;
    if (f & F_HWY) t.highway = 1;
    if (f & F_RAIL) t.rail = 1;
    const ln = p.lanes[i];
    if (ln === ln && ln > 0) t.roadLanes = ln; // 0 = unset sentinel in Uint8Array
    tiles[i] = t;
  }
  const recs = JSON.parse(p.bJson);
  for (let k = 0; k < p.bIdx.length; k++) { const t = tiles[p.bIdx[k]]; if (t) t.building = recs[k]; }
  return { map: { width: W, height: H, tiles }, industries: p.industries || [], towns: [], research: p.research || null };
}

/**
 * Compute deterministic noise and pollution slices for rows `[y0..y1]` (inclusive),
 * handling the vertical radiation halo so band boundaries have zero seam differences
 * and match single-threaded `computeEnvironmentMap()` byte-for-byte.
 *
 * @param {{stateSnapshot:object,y0:number,y1:number}} payload
 * @returns {{y0:number,y1:number,width:number,noiseSlice:Float32Array,pollutionSlice:Float32Array,maxNoise:number,maxPollution:number}}
 */
/** Direct packed-array environment band kernel (zero W*H tile-object allocations, bit-exact with computeEnvironmentMap). */
function computeEnvironmentBandPacked(p, reqY0, reqY1) {
  const W = p.width, H = p.height;
  if (!W || !H) {
    return { y0: 0, y1: -1, width: 0, noiseSlice: new Float32Array(0), pollutionSlice: new Float32Array(0), maxNoise: 0, maxPollution: 0 };
  }
  const y0 = Math.max(0, Math.min(H - 1, Math.floor(reqY0 ?? 0)));
  const y1 = Math.max(y0, Math.min(H - 1, Math.floor(reqY1 ?? (H - 1))));
  const bandLen = (y1 - y0 + 1) * W;
  const noiseSlice = new Float32Array(bandLen);
  const pollutionSlice = new Float32Array(bandLen);

  let industryById = null;
  if (p.industries && p.industries.length > 0) {
    industryById = new Map();
    for (const ind of p.industries) industryById.set(ind.id, ind);
  }
  const { noiseMult, pollutionMult } = getTechBonuses(p);

  // Sparse building lookup for the halo rows only
  const srcY0 = Math.max(0, y0 - DEFAULT_HALO_ROWS);
  const srcY1 = Math.min(H - 1, y1 + DEFAULT_HALO_ROWS);
  const bRecs = p.bJson && p.bJson.length > 2 ? JSON.parse(p.bJson) : [];
  const bMap = bRecs.length ? new Map() : null;
  if (bMap) {
    const minIdx = Math.max(0, (y0 - DEFAULT_HALO_ROWS) * W);
    const maxIdx = Math.min(W * H - 1, (y1 + DEFAULT_HALO_ROWS + 1) * W - 1);
    for (let k = 0; k < p.bIdx.length; k++) {
      const bi = p.bIdx[k];
      if (bi >= minIdx && bi <= maxIdx) bMap.set(bi, bRecs[k]);
    }
  }

  const terrain = p.terrain, flags = p.flags, lanesArr = p.lanes;

  // Pass 1: radiate from sources within vertical halo in exact ascending (y, x) order
  for (let y = srcY0; y <= srcY1; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      const f = flags[idx];
      if (f & F_MISSING) continue;

      if (f & F_ROAD) {
        const ln = lanesArr[idx];
        const lanes = (ln === ln && ln > 0)
          ? Math.max(1, Math.min(6, Math.floor(ln)))
          : ((f & (F_ROADHWY | F_HWY)) ? 4 : 2);
        const isHighway = !!((f & (F_ROADHWY | F_HWY)) || lanes >= 4);
        const roadNoiseBase = 8 + lanes * 6 + (isHighway ? 16 : 0);
        const roadNoise = noiseMult !== 1 ? roadNoiseBase * noiseMult : roadNoiseBase;
        radiateBand(noiseSlice, W, H, y0, y1, x, y, roadNoise, isHighway ? 4 : 3);

        const roadPollBase = isHighway ? 6 : 0;
        const roadPoll = pollutionMult !== 1 ? roadPollBase * pollutionMult : roadPollBase;
        if (roadPoll > 0) radiateBand(pollutionSlice, W, H, y0, y1, x, y, roadPoll, 3);
      }

      if (f & F_RAIL) {
        const railNoise = noiseMult !== 1 ? 26 * noiseMult : 26;
        radiateBand(noiseSlice, W, H, y0, y1, x, y, railNoise, 3);
      }

      const b = bMap ? bMap.get(idx) : undefined;
      if ((f & F_AIRPORT) || (b && b.type === 'station' && b.kind === 'airport')) {
        const airNoise = noiseMult !== 1 ? 60 * noiseMult : 60;
        const airPoll = pollutionMult !== 1 ? 18 * pollutionMult : 18;
        radiateBand(noiseSlice, W, H, y0, y1, x, y, airNoise, 5);
        radiateBand(pollutionSlice, W, H, y0, y1, x, y, airPoll, 4);
      }

      if (b && b.type === 'industry') {
        let typeId = b.industryType || b.kind || null;
        if (!typeId && b.industryId != null && industryById) {
          const ind = industryById.get(b.industryId);
          if (ind) typeId = ind.type;
        }
        const poll = !typeId ? 42 : CLEAN_INDUSTRIES.has(typeId) ? 0 : LIGHT_INDUSTRIES.has(typeId) ? 10 : HEAVY_INDUSTRIES.has(typeId) ? 46 : 28;
        if (poll > 0) {
          const indPoll = pollutionMult !== 1 ? poll * pollutionMult : poll;
          const indNoise = noiseMult !== 1 ? (poll * 0.35) * noiseMult : poll * 0.35;
          radiateBand(pollutionSlice, W, H, y0, y1, x, y, indPoll, 5);
          radiateBand(noiseSlice, W, H, y0, y1, x, y, indNoise, 3);
        }
      }

      if (b && b.type === 'city' && b.anchor) {
        const spec = CITY_BUILDING_BY_ID[b.buildingId];
        if (spec) {
          const bw = b.w || spec.w || 1;
          const bh = b.h || spec.h || 1;
          const cx = x + Math.floor((bw - 1) / 2);
          const cy = y + Math.floor((bh - 1) / 2);
          const extent = Math.max(bw, bh) - 1;
          if (spec.noiseDelta) {
            const noiseDelta = (spec.noiseDelta > 0 && noiseMult !== 1) ? spec.noiseDelta * noiseMult : spec.noiseDelta;
            radiateSignedBand(noiseSlice, W, H, y0, y1, cx, cy, noiseDelta, 3 + extent);
          }
          if (spec.pollutionDelta) {
            const pollDelta = (spec.pollutionDelta > 0 && pollutionMult !== 1) ? spec.pollutionDelta * pollutionMult : spec.pollutionDelta;
            radiateSignedBand(pollutionSlice, W, H, y0, y1, cx, cy, pollDelta, 4 + extent);
          }
        }
      }
    }
  }

  // Pass 2: 8-neighbor vegetative/water damping and clamp [0..100]
  let maxNoise = 0;
  let maxPollution = 0;
  const PARK_FLAGS = F_PARK | F_ISLAND | F_OBJPARK;

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    const localRow = (y - y0) * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      const localIdx = localRow + x;
      const f = flags[idx];
      let noiseDamp = 0;
      let pollDamp = 0;

      if (!(f & F_MISSING)) {
        const tc = terrain[idx];
        if (tc === T_FOREST || (f & F_TREES)) {
          noiseDamp += 0.30;
          pollDamp += 0.35;
        } else if (tc === T_WATER) {
          noiseDamp += 0.22;
        }
        const b = bMap ? bMap.get(idx) : undefined;
        if ((f & PARK_FLAGS) || (b && b.type === 'park')) {
          noiseDamp += 0.15;
          pollDamp += 0.35;
        }
      }

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        const nrow = ny * W;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const nidx = nrow + nx;
          const nf = flags[nidx];
          if (nf & F_MISSING) continue;
          const ntc = terrain[nidx];
          if (ntc === T_FOREST || (nf & F_TREES)) {
            noiseDamp += 0.05;
            pollDamp += 0.06;
          } else if (ntc === T_WATER) {
            noiseDamp += 0.04;
          }
          const nb = bMap ? bMap.get(nidx) : undefined;
          if ((nf & PARK_FLAGS) || (nb && nb.type === 'park')) {
            noiseDamp += 0.04;
            pollDamp += 0.07;
          }
        }
      }

      noiseDamp = Math.min(0.60, noiseDamp);
      pollDamp = Math.min(0.65, pollDamp);

      const nVal = Math.max(0, Math.min(100, noiseSlice[localIdx] * (1 - noiseDamp)));
      const pVal = Math.max(0, Math.min(100, pollutionSlice[localIdx] * (1 - pollDamp)));
      noiseSlice[localIdx] = nVal;
      pollutionSlice[localIdx] = pVal;
      if (nVal > maxNoise) maxNoise = nVal;
      if (pVal > maxPollution) maxPollution = pVal;
    }
  }

  return { y0, y1, width: W, noiseSlice, pollutionSlice, maxNoise, maxPollution };
}

export function computeEnvironmentBand(payload) {
  if (payload && payload.packed) {
    return computeEnvironmentBandPacked(payload.packed, payload.y0, payload.y1);
  }
  const stateSnapshot = (payload || {}).stateSnapshot;
  const map = stateSnapshot && stateSnapshot.map;
  if (!map || !map.width || !map.height) {
    return {
      y0: 0,
      y1: -1,
      width: 0,
      noiseSlice: new Float32Array(0),
      pollutionSlice: new Float32Array(0),
      maxNoise: 0,
      maxPollution: 0,
    };
  }

  const W = map.width;
  const H = map.height;
  const N = W * H;
  const tiles = map.tiles;

  const y0 = Math.max(0, Math.min(H - 1, Math.floor(payload.y0 ?? 0)));
  const y1 = Math.max(y0, Math.min(H - 1, Math.floor(payload.y1 ?? (H - 1))));
  const bandRows = y1 - y0 + 1;
  const bandLen = bandRows * W;

  const noiseSlice = new Float32Array(bandLen);
  const pollutionSlice = new Float32Array(bandLen);

  let industryById = null;
  if (stateSnapshot.industries && stateSnapshot.industries.length > 0) {
    industryById = new Map();
    for (const ind of stateSnapshot.industries) industryById.set(ind.id, ind);
  }

  const { noiseMult, pollutionMult } = getTechBonuses(stateSnapshot);

  // Pass 1: radiate from all sources within vertical halo in exact ascending (y, x) order
  const srcY0 = Math.max(0, y0 - DEFAULT_HALO_ROWS);
  const srcY1 = Math.min(H - 1, y1 + DEFAULT_HALO_ROWS);

  for (let y = srcY0; y <= srcY1; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      const t = tiles[idx];
      if (!t) continue;

      if (t.road) {
        const lanes = getRoadLaneCount(t);
        const isHighway = !!(t.roadHighway || t.highway === 1 || lanes >= 4);
        const roadNoiseBase = 8 + lanes * 6 + (isHighway ? 16 : 0);
        const roadNoise = noiseMult !== 1 ? roadNoiseBase * noiseMult : roadNoiseBase;
        radiateBand(noiseSlice, W, H, y0, y1, x, y, roadNoise, isHighway ? 4 : 3);

        const roadPollBase = isHighway ? 6 : 0;
        const roadPoll = pollutionMult !== 1 ? roadPollBase * pollutionMult : roadPollBase;
        if (roadPoll > 0) {
          radiateBand(pollutionSlice, W, H, y0, y1, x, y, roadPoll, 3);
        }
      }

      if (t.rail) {
        const railNoise = noiseMult !== 1 ? 26 * noiseMult : 26;
        radiateBand(noiseSlice, W, H, y0, y1, x, y, railNoise, 3);
      }

      if (isAirport(t)) {
        const airNoise = noiseMult !== 1 ? 60 * noiseMult : 60;
        const airPoll = pollutionMult !== 1 ? 18 * pollutionMult : 18;
        radiateBand(noiseSlice, W, H, y0, y1, x, y, airNoise, 5);
        radiateBand(pollutionSlice, W, H, y0, y1, x, y, airPoll, 4);
      }

      if (t.building && t.building.type === 'industry') {
        const poll = industryPollution(t, industryById);
        if (poll > 0) {
          const indPoll = pollutionMult !== 1 ? poll * pollutionMult : poll;
          const indNoise = noiseMult !== 1 ? (poll * 0.35) * noiseMult : poll * 0.35;
          radiateBand(pollutionSlice, W, H, y0, y1, x, y, indPoll, 5);
          radiateBand(noiseSlice, W, H, y0, y1, x, y, indNoise, 3);
        }
      }

      if (t.building && t.building.type === 'city' && t.building.anchor) {
        const spec = CITY_BUILDING_BY_ID[t.building.buildingId];
        if (spec) {
          const bw = t.building.w || spec.w || 1;
          const bh = t.building.h || spec.h || 1;
          const cx = x + Math.floor((bw - 1) / 2);
          const cy = y + Math.floor((bh - 1) / 2);
          const extent = Math.max(bw, bh) - 1;
          if (spec.noiseDelta) {
            const noiseDelta = (spec.noiseDelta > 0 && noiseMult !== 1) ? spec.noiseDelta * noiseMult : spec.noiseDelta;
            radiateSignedBand(noiseSlice, W, H, y0, y1, cx, cy, noiseDelta, 3 + extent);
          }
          if (spec.pollutionDelta) {
            const pollDelta = (spec.pollutionDelta > 0 && pollutionMult !== 1) ? spec.pollutionDelta * pollutionMult : spec.pollutionDelta;
            radiateSignedBand(pollutionSlice, W, H, y0, y1, cx, cy, pollDelta, 4 + extent);
          }
        }
      }
    }
  }

  // Pass 2: 8-neighbor vegetative/water damping and clamp [0..100] for band rows [y0..y1]
  let maxNoise = 0;
  let maxPollution = 0;

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    const localRow = (y - y0) * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      const localIdx = localRow + x;
      const t = tiles[idx];

      let noiseDamp = 0;
      let pollDamp = 0;

      if (hasTrees(t)) {
        noiseDamp += 0.30;
        pollDamp += 0.35;
      } else if (t && t.terrain === 'water') {
        noiseDamp += 0.22;
      }
      if (isPark(t)) {
        noiseDamp += 0.15;
        pollDamp += 0.35;
      }

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        const nrow = ny * W;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const nt = tiles[nrow + nx];
          if (hasTrees(nt)) {
            noiseDamp += 0.05;
            pollDamp += 0.06;
          } else if (nt && nt.terrain === 'water') {
            noiseDamp += 0.04;
          }
          if (isPark(nt)) {
            noiseDamp += 0.04;
            pollDamp += 0.07;
          }
        }
      }

      noiseDamp = Math.min(0.60, noiseDamp);
      pollDamp = Math.min(0.65, pollDamp);

      const nVal = Math.max(0, Math.min(100, noiseSlice[localIdx] * (1 - noiseDamp)));
      const pVal = Math.max(0, Math.min(100, pollutionSlice[localIdx] * (1 - pollDamp)));
      noiseSlice[localIdx] = nVal;
      pollutionSlice[localIdx] = pVal;
      if (nVal > maxNoise) maxNoise = nVal;
      if (pVal > maxPollution) maxPollution = pVal;
    }
  }

  return { y0, y1, width: W, noiseSlice, pollutionSlice, maxNoise, maxPollution };
}

/**
 * Stitch horizontal environment band slices back into a full environment map.
 * @param {number} width
 * @param {number} height
 * @param {Array<{y0:number,y1:number,width:number,noiseSlice:Float32Array,pollutionSlice:Float32Array,maxNoise:number,maxPollution:number}>} bands
 * @returns {{width:number,height:number,noise:Float32Array,pollution:Float32Array,maxNoise:number,maxPollution:number}}
 */
export function mergeEnvironmentBands(width, height, bands) {
  if (!width || !height) {
    return {
      width: 0,
      height: 0,
      noise: new Float32Array(0),
      pollution: new Float32Array(0),
      maxNoise: 0,
      maxPollution: 0,
    };
  }

  const N = width * height;
  const noise = new Float32Array(N);
  const pollution = new Float32Array(N);
  let maxNoise = 0;
  let maxPollution = 0;

  if (Array.isArray(bands)) {
    for (const band of bands) {
      if (!band || !band.noiseSlice || !band.pollutionSlice) continue;
      const offset = band.y0 * width;
      noise.set(band.noiseSlice, offset);
      pollution.set(band.pollutionSlice, offset);
      if (band.maxNoise > maxNoise) maxNoise = band.maxNoise;
      if (band.maxPollution > maxPollution) maxPollution = band.maxPollution;
    }
  }

  return { width, height, noise, pollution, maxNoise, maxPollution };
}

/**
 * Evaluate town environmental quality reports for a slice of towns using `envMap`.
 * @param {{stateSnapshot:object,towns?:Array,envMap:object}} payload
 * @returns {{reports:Array<{townId:any,report:{avgNoise:number,avgPollution:number,growthMultiplier:number}}>}}
 */
export function evaluateTownEnvBatch(payload) {
  const { stateSnapshot, towns, envMap = null } = payload || {};
  const list = Array.isArray(towns)
    ? towns
    : (stateSnapshot && Array.isArray(stateSnapshot.towns) ? stateSnapshot.towns : []);
  const reports = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    const town = list[i];
    const report = getTownEnvironmentReport(stateSnapshot, town, envMap);
    reports[i] = { townId: town ? town.id : null, report };
  }
  return { reports };
}


// ---------------------------------------------------------------------------------------------
// Compact Navigation Graph & Deterministic A* Route Batch Kernel (for worker route prefetch)
// ---------------------------------------------------------------------------------------------
const NF_DEPOT = 1;
const NF_ELEC = 2;
const NF_ONEWAY_POS = 4;
const NF_ONEWAY_NEG = 8;
const WRONG_WAY_SIGNAL = 5000;

/**
 * Pack road/rail/tram connectivity, one-way rules, depots, electrification, track types, and
 * typed signal directions into compact typed arrays with a 32-bit FNV-1a signature.
 * @param {object} state
 * @returns {{width:number,height:number,road:Uint8Array,rail:Uint8Array,tram:Uint8Array,flags:Uint8Array,trk:Uint8Array,sigDir:Uint8Array,sig:number}}
 */
export function packNavGraph(state) {
  const map = state && state.map;
  const W = map && map.width ? map.width : 0;
  const H = map && map.height ? map.height : 0;
  const N = W * H;
  const road = new Uint8Array(N);
  const rail = new Uint8Array(N);
  const tram = new Uint8Array(N);
  const flags = new Uint8Array(N);
  const trk = new Uint8Array(N);
  const sigDir = new Uint8Array(N);
  const tiles = (map && map.tiles) || [];
  let h = (0x811c9dc5 ^ W ^ (H << 16)) | 0;

  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (!t) continue;
    const r = (t.road | 0) & 15;
    const rl = (t.rail | 0) & 15;
    const tr = (t.tram | 0) & 15;
    if (!(r | rl | tr)) continue;
    road[i] = r;
    rail[i] = rl;
    tram[i] = tr;
    let f = 0;
    if (t.building && t.building.type === 'depot') f |= NF_DEPOT;
    if (t.elec) f |= NF_ELEC;
    if (t.oneWay === 1) f |= NF_ONEWAY_POS;
    else if (t.oneWay) f |= NF_ONEWAY_NEG;
    flags[i] = f;
    const tk = (t.trk | 0) & 15;
    trk[i] = tk;
    const sd = (t.signal && isTypedSignal(t.signal) ? (t.signal.dir | 0) : 0) & 15;
    sigDir[i] = sd;
    h = Math.imul(h ^ (i * 31 + (r | (rl << 4) | (tr << 8) | (f << 12) | (tk << 16) | (sd << 20))), 16777619);
  }

  return { width: W, height: H, road, rail, tram, flags, trk, sigDir, sig: h >>> 0 };
}

class WorkerMinHeap {
  constructor() { this.items = []; this.keys = []; }
  get size() { return this.items.length; }
  push(item, key) {
    const a = this.items, k = this.keys;
    let i = a.length;
    a.push(item); k.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      a[i] = a[p]; k[i] = k[p];
      i = p;
    }
    a[i] = item; k[i] = key;
  }
  pop() {
    const a = this.items, k = this.keys;
    const top = a[0];
    const lastItem = a.pop(), lastKey = k.pop();
    const n = a.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = lastKey;
        if (l < n && k[l] < mk) { m = l; mk = k[l]; }
        if (r < n && k[r] < mk) { m = r; mk = k[r]; }
        if (m === i) break;
        a[i] = a[m]; k[i] = k[m];
        i = m;
      }
      a[i] = lastItem; k[i] = lastKey;
    }
    return top;
  }
}

let _routeScratch = { n: 0, gen: 0, g: null, came: null, closed: null, seen: null, queue: null };
function routeScratchFor(n) {
  if (_routeScratch.n < n) {
    _routeScratch = {
      n, gen: 0,
      g: new Float64Array(n),
      came: new Int32Array(n),
      closed: new Uint32Array(n),
      seen: new Uint32Array(n),
      queue: new Int32Array(n),
    };
  }
  if (_routeScratch.gen >= 0xfffffffe) {
    _routeScratch.closed.fill(0);
    _routeScratch.seen.fill(0);
    _routeScratch.gen = 0;
  }
  return _routeScratch;
}

function navOneWayAllows(f, dx, dy) {
  if (f & NF_ONEWAY_POS) return dx + dy > 0;
  if (f & NF_ONEWAY_NEG) return dx + dy < 0;
  return true;
}

function solveSingleRoute(graph, req) {
  const { width, height, road, rail, tram, flags, trk, sigDir } = graph;
  const goals = req && req.goals;
  const start = req && req.start;
  if (!width || !height || !start || !goals || !goals.length) return null;
  const layer = req.layer || 'road';
  const layerArr = layer === 'rail' ? rail : layer === 'tram' ? tram : road;
  const n = width * height;
  const startIdx = start.y * width + start.x;
  if (startIdx < 0 || startIdx >= n) return null;

  const goalSet = new Set();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < goals.length; i++) {
    const g0 = goals[i];
    if (g0.x < 0 || g0.y < 0 || g0.x >= width || g0.y >= height) continue;
    goalSet.add(g0.y * width + g0.x);
    if (g0.x < minX) minX = g0.x;
    if (g0.x > maxX) maxX = g0.x;
    if (g0.y < minY) minY = g0.y;
    if (g0.y > maxY) maxY = g0.y;
  }
  if (!goalSet.size) return null;
  if (goalSet.has(startIdx)) return [{ x: start.x, y: start.y }];

  const sc = routeScratchFor(n);
  const gen = ++sc.gen;
  const { g, came, closed, seen } = sc;
  const heap = new WorkerMinHeap();
  seen[startIdx] = gen;
  g[startIdx] = 0;
  came[startIdx] = -1;
  const h0 = (start.x < minX ? minX - start.x : start.x > maxX ? start.x - maxX : 0)
    + (start.y < minY ? minY - start.y : start.y > maxY ? start.y - maxY : 0);
  heap.push(startIdx, h0);

  const maxNodes = req.maxNodes ?? n;
  const avoid = req.avoidFirst ? req.avoidFirst.y * width + req.avoidFirst.x : -1;
  const electric = !!req.electric && layer === 'rail';
  const trkReq = layer === 'rail' && req.trk !== undefined ? (req.trk | 0) : -1;
  let expanded = 0;

  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur] === gen) continue;
    if (goalSet.has(cur)) {
      const rev = [];
      let k = cur;
      while (k !== -1) {
        const x = k % width;
        rev.push({ x, y: (k - x) / width });
        k = came[k];
      }
      rev.reverse();
      return rev;
    }
    closed[cur] = gen;
    if (++expanded > maxNodes) break;
    const cx = cur % width, cy = (cur - cx) / width;
    const cf = flags[cur];
    if (cur !== startIdx && (cf & NF_DEPOT)) continue;
    const bits = layerArr[cur];
    if (!bits) continue;

    for (let i = 0; i < 4; i++) {
      const d = DIRS[i];
      if (!(bits & d.bit)) continue;
      const nx = cx + d.dx, ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (closed[ni] === gen) continue;
      if (cur === startIdx && ni === avoid) continue;
      if (!(layerArr[ni] & OPPOSITE[d.bit])) continue;
      const nf = flags[ni];
      if (electric && !(nf & NF_ELEC)) continue;
      if (trkReq >= 0 && trk[ni] !== trkReq) continue;
      if (layer === 'road' && ((cf | nf) & (NF_ONEWAY_POS | NF_ONEWAY_NEG))) {
        if (!(navOneWayAllows(cf, d.dx, d.dy) && navOneWayAllows(nf, d.dx, d.dy))) continue;
      }
      const against = layer === 'rail' && sigDir[ni] !== 0 && sigDir[ni] !== d.bit;
      const prev = came[cur];
      let step = 1;
      if (against) step += WRONG_WAY_SIGNAL;
      if (prev >= 0 && prev !== cur - (ni - cur)) step += 0.2;
      const ng = g[cur] + step;
      if (seen[ni] !== gen || ng < g[ni]) {
        seen[ni] = gen;
        g[ni] = ng;
        came[ni] = cur;
        const hn = (nx < minX ? minX - nx : nx > maxX ? nx - maxX : 0)
          + (ny < minY ? minY - ny : ny > maxY ? ny - maxY : 0);
        heap.push(ni, ng + hn);
      }
    }
  }
  return null;
}

/**
 * Solve a batch of deterministic A* routes against a packed navigation graph.
 * @param {{graph:ReturnType<typeof packNavGraph>, requests:Array<{key:string,start:{x:number,y:number},goals:Array<{x:number,y:number}>,layer:'road'|'rail'|'tram',electric?:boolean,trk?:number,avoidFirst?:{x:number,y:number}}>}} payload
 * @returns {{sig:number, results:Array<{key:string, path:Array<{x:number,y:number}>|null}>}}
 */
export function solveRouteBatch(payload) {
  const graph = payload && payload.graph;
  const requests = (payload && Array.isArray(payload.requests)) ? payload.requests : [];
  if (!graph || !graph.width || !graph.height) {
    return { sig: 0, results: requests.map((r) => ({ key: r.key, path: null })) };
  }
  const results = new Array(requests.length);
  for (let i = 0; i < requests.length; i++) {
    const req = requests[i];
    results[i] = { key: req.key, path: solveSingleRoute(graph, req) };
  }
  return { sig: graph.sig >>> 0, results };
}


// ---------------------------------------------------------------------------------------------
// Wave 19A Track 2 — Multi-Rate Staggered Econ, Spatial Cadence, and Batched Path Kernels
// Pure, deterministic, side-effect-free functions executing identically in Workers or Main/Node.
// ---------------------------------------------------------------------------------------------

export const ECON_CYCLE_TICKS = 24;
export const ECON_PHASE_TICKS = Object.freeze([0, 6, 12, 18]);

export const SPATIAL_CADENCE_MIN = 16;
export const SPATIAL_CADENCE_MAX = 20;
export const SPATIAL_DEFAULT_CADENCE = 16;

function round4(v) {
  return Math.round((Number(v) || 0) * 10000) / 10000;
}

function clamp01(v) {
  const n = Number(v) || 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function manhattan(ax, ay, bx, by) {
  return Math.abs((ax || 0) - (bx || 0)) + Math.abs((ay || 0) - (by || 0));
}

/**
 * Return the staggered econ phase index (`0 | 1 | 2 | 3`) for `tick` on the 24-tick cycle,
 * or `-1` if no econ phase fires on `tick`.
 * - Phase 0: `tick % 24 === 0` (power & water)
 * - Phase 1: `tick % 24 === 6` (supply chain & waste)
 * - Phase 2: `tick % 24 === 12` (distribution matching / route priority plan)
 * - Phase 3: `tick % 24 === 18` (workforce, citizen needs & population pressure delta)
 * @param {number} tick
 * @returns {number}
 */
export function econPhaseForTick(tick) {
  const t = ((Math.trunc(Number(tick) || 0) % ECON_CYCLE_TICKS) + ECON_CYCLE_TICKS) % ECON_CYCLE_TICKS;
  if (t === 0) return 0;
  if (t === 6) return 1;
  if (t === 12) return 2;
  if (t === 18) return 3;
  return -1;
}

function normalizeEconPhase(phase) {
  const p = Math.trunc(Number(phase));
  if (p === 0 || p === 1 || p === 2 || p === 3) return p;
  if (p === 6) return 1;
  if (p === 12) return 2;
  if (p === 18) return 3;
  throw new Error(`Invalid econ stagger phase: ${String(phase)}`);
}

/**
 * Phase 0 (tick % 24 === 0): Power & water supply/demand balance and coverage summary.
 */
function runEconPhasePowerWater(snapshot) {
  const snap = snapshot || {};
  const powerPlants = Array.isArray(snap.powerPlants) ? snap.powerPlants : [];
  const substations = Array.isArray(snap.substations) ? snap.substations : [];
  const waterSources = Array.isArray(snap.waterSources) ? snap.waterSources : [];
  const buildings = Array.isArray(snap.buildings) ? snap.buildings : [];

  let totalPowerSupply = 0;
  for (let i = 0; i < powerPlants.length; i++) {
    const p = powerPlants[i];
    if (!p || p.disabled) continue;
    const fuelRatio = p.fuelRatio === undefined ? 1 : clamp01(p.fuelRatio);
    const staffRatio = p.staffRatio === undefined ? 1 : clamp01(p.staffRatio);
    totalPowerSupply += Math.max(0, Number(p.capacity) || 0) * fuelRatio * staffRatio;
  }

  let totalWaterSupply = 0;
  for (let i = 0; i < waterSources.length; i++) {
    const w = waterSources[i];
    if (!w || w.disabled) continue;
    const powerRatio = w.powerRatio === undefined ? 1 : clamp01(w.powerRatio);
    totalWaterSupply += Math.max(0, Number(w.capacity) || 0) * powerRatio;
  }

  const powerNodes = substations.length > 0 ? substations : powerPlants;
  let totalPowerDemand = 0;
  let totalWaterDemand = 0;
  const powerCoverageMap = new Map();
  const waterCoverageMap = new Map();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const id = b.id != null ? b.id : i;
    const pDem = Math.max(0, Number(b.powerDemand) || 0);
    const wDem = Math.max(0, Number(b.waterDemand) || 0);

    let hasPowerReach = powerNodes.length === 0 && totalPowerSupply > 0;
    if (!hasPowerReach && pDem > 0) {
      for (let j = 0; j < powerNodes.length; j++) {
        const n = powerNodes[j];
        if (!n || n.disabled) continue;
        const rad = Number(n.radius) > 0 ? Number(n.radius) : 16;
        if (manhattan(b.x, b.y, n.x, n.y) <= rad) {
          hasPowerReach = true;
          break;
        }
      }
    }
    if (pDem > 0 && hasPowerReach) totalPowerDemand += pDem;
    powerCoverageMap.set(id, { demand: pDem, reachable: hasPowerReach });

    let hasWaterReach = waterSources.length === 0 && totalWaterSupply > 0;
    if (!hasWaterReach && wDem > 0) {
      for (let j = 0; j < waterSources.length; j++) {
        const w = waterSources[j];
        if (!w || w.disabled) continue;
        const rad = Number(w.radius) > 0 ? Number(w.radius) : 14;
        if (manhattan(b.x, b.y, w.x, w.y) <= rad) {
          hasWaterReach = true;
          break;
        }
      }
    }
    if (wDem > 0 && hasWaterReach) totalWaterDemand += wDem;
    waterCoverageMap.set(id, { demand: wDem, reachable: hasWaterReach });
  }

  const powerGridRatio = totalPowerDemand > 0 ? clamp01(totalPowerSupply / totalPowerDemand) : 1;
  const waterGridRatio = totalWaterDemand > 0 ? clamp01(totalWaterSupply / totalWaterDemand) : 1;

  const powerByBuilding = [];
  const waterByBuilding = [];
  let powerDeficitCount = 0;
  let dryCount = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const id = b.id != null ? b.id : i;
    const pc = powerCoverageMap.get(id);
    if (pc && pc.demand > 0) {
      const ratio = pc.reachable ? round4(powerGridRatio) : 0;
      if (ratio < 1) powerDeficitCount++;
      powerByBuilding.push({ id, ratio, reachable: pc.reachable });
    }
    const wc = waterCoverageMap.get(id);
    if (wc && wc.demand > 0) {
      const ratio = wc.reachable ? round4(waterGridRatio) : 0;
      if (ratio < 1) dryCount++;
      waterByBuilding.push({ id, ratio, reachable: wc.reachable });
    }
  }

  return {
    phase: 0,
    tickOffset: 0,
    kind: 'power_water',
    power: {
      totalSupply: round4(totalPowerSupply),
      totalDemand: round4(totalPowerDemand),
      netBalance: round4(totalPowerSupply - totalPowerDemand),
      coverageRatio: round4(powerGridRatio),
      deficitCount: powerDeficitCount,
      byBuilding: powerByBuilding,
    },
    water: {
      totalSupply: round4(totalWaterSupply),
      totalDemand: round4(totalWaterDemand),
      netBalance: round4(totalWaterSupply - totalWaterDemand),
      coverageRatio: round4(waterGridRatio),
      dryCount,
      byBuilding: waterByBuilding,
    },
  };
}

/**
 * Phase 1 (tick % 24 === 6): Supply chain & waste throughput balance.
 */
function runEconPhaseSupplyWaste(snapshot) {
  const snap = snapshot || {};
  const producers = Array.isArray(snap.producers) ? snap.producers : [];
  const consumers = Array.isArray(snap.consumers) ? snap.consumers : [];
  const stockpiles = snap.stockpiles && typeof snap.stockpiles === 'object' ? snap.stockpiles : {};
  const stockpileCap = Number(snap.stockpileCap) > 0 ? Number(snap.stockpileCap) : 500;
  const wasteGenerators = Array.isArray(snap.wasteGenerators) ? snap.wasteGenerators : [];
  const wasteFacilities = Array.isArray(snap.wasteFacilities) ? snap.wasteFacilities : [];

  const producedByRes = {};
  const consumedByRes = {};
  let totalProduced = 0;
  let totalConsumed = 0;

  for (let i = 0; i < producers.length; i++) {
    const p = producers[i];
    if (!p || !p.resource) continue;
    const eff = p.efficiency === undefined ? 1 : clamp01(p.efficiency);
    const qty = Math.max(0, Number(p.rate) || 0) * eff;
    producedByRes[p.resource] = (producedByRes[p.resource] || 0) + qty;
    totalProduced += qty;
  }

  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    if (!c || !c.resource) continue;
    const qty = Math.max(0, Number(c.rate) || 0);
    consumedByRes[c.resource] = (consumedByRes[c.resource] || 0) + qty;
    totalConsumed += qty;
  }

  const allRes = Array.from(new Set([
    ...Object.keys(producedByRes),
    ...Object.keys(consumedByRes),
    ...Object.keys(stockpiles),
  ])).sort();

  const netDeltaByResource = {};
  const bottlenecks = [];
  let utilSum = 0;
  let utilCount = 0;

  for (let i = 0; i < allRes.length; i++) {
    const res = allRes[i];
    const prod = producedByRes[res] || 0;
    const cons = consumedByRes[res] || 0;
    const delta = round4(prod - cons);
    netDeltaByResource[res] = delta;
    const stock = Math.max(0, Number(stockpiles[res]) || 0);
    if (stockpiles[res] !== undefined) {
      utilSum += clamp01(stock / stockpileCap);
      utilCount++;
    }
    if (delta < 0 && stock + delta < 0) {
      bottlenecks.push({ resource: res, deficit: round4(-(stock + delta)), stock: round4(stock) });
    }
  }

  let totalWasteGenerated = 0;
  for (let i = 0; i < wasteGenerators.length; i++) {
    const g = wasteGenerators[i];
    if (!g) continue;
    const pop = Math.max(0, Number(g.population) || 0);
    const jobs = Math.max(0, Number(g.jobs) || 0);
    const explicit = Number(g.waste) || 0;
    totalWasteGenerated += explicit > 0 ? explicit : (pop * 0.08 + jobs * 0.15);
  }

  let totalWasteCapacity = 0;
  let recyclingCapacity = 0;
  for (let i = 0; i < wasteFacilities.length; i++) {
    const f = wasteFacilities[i];
    if (!f || f.disabled) continue;
    const eff = f.efficiency === undefined ? 1 : clamp01(f.efficiency);
    const cap = Math.max(0, Number(f.capacity) || 0) * eff;
    totalWasteCapacity += cap;
    if (f.kind === 'recycling') recyclingCapacity += cap;
  }

  const totalProcessed = Math.min(totalWasteGenerated, totalWasteCapacity);
  const recycledInput = Math.min(totalWasteGenerated, recyclingCapacity);
  const scrapRecovered = recycledInput * 0.15;
  const overflow = Math.max(0, totalWasteGenerated - totalWasteCapacity);
  const wasteCoverage = totalWasteGenerated > 0 ? clamp01(totalProcessed / totalWasteGenerated) : 1;

  return {
    phase: 1,
    tickOffset: 6,
    kind: 'supply_waste',
    supplyChain: {
      totalProduced: round4(totalProduced),
      totalConsumed: round4(totalConsumed),
      netDeltaByResource,
      bottlenecks,
      stockpileUtilization: utilCount > 0 ? round4(utilSum / utilCount) : 0,
    },
    waste: {
      totalGenerated: round4(totalWasteGenerated),
      totalProcessed: round4(totalProcessed),
      recyclingCapacity: round4(recyclingCapacity),
      scrapRecovered: round4(scrapRecovered),
      overflow: round4(overflow),
      coverageRatio: round4(wasteCoverage),
    },
  };
}

/**
 * Phase 2 (tick % 24 === 12): Distribution office matching & route priority plan.
 */
function runEconPhaseDistribution(snapshot) {
  const snap = snapshot || {};
  const offices = Array.isArray(snap.offices) ? snap.offices : [];
  const sources = Array.isArray(snap.sources) ? snap.sources.map((s) => ({ ...s, avail: Math.max(0, Number(s.stock) || 0) })) : [];
  const sinks = Array.isArray(snap.sinks) ? snap.sinks.map((s) => ({ ...s, stock: Math.max(0, Number(s.stock) || 0) })) : [];
  const defaultRadius = Number(snap.maxRadius) > 0 ? Number(snap.maxRadius) : 32;

  // Deterministic urgency order for sinks: lowest fill ratio first, then id
  const orderedSinks = sinks
    .map((s, idx) => {
      const cap = Math.max(1, Number(s.capacity) || 100);
      const maxRatio = s.maxRatio !== undefined ? clamp01(s.maxRatio) : 0.7;
      const target = cap * maxRatio;
      const need = Math.max(0, target - s.stock);
      return {
        ...s,
        _idx: idx,
        cap,
        need,
        fillRatio: s.stock / cap,
      };
    })
    .filter((s) => s.need > 0)
    .sort((a, b) => (a.fillRatio - b.fillRatio) || String(a.id).localeCompare(String(b.id)));

  const officeRemaining = new Map();
  const officeInitial = new Map();
  for (let i = 0; i < offices.length; i++) {
    const o = offices[i];
    if (!o || o.disabled) continue;
    const cap = Math.max(0, Number(o.fleetCapacity) || 10);
    officeRemaining.set(o.id, cap);
    officeInitial.set(o.id, cap);
  }

  const assignments = [];
  const unmetSinks = [];
  let totalPlannedQty = 0;

  for (let i = 0; i < orderedSinks.length; i++) {
    const sink = orderedSinks[i];
    let remainingNeed = sink.need;

    // Candidate offices covering this sink
    const candidateOffices = offices
      .filter((o) => {
        if (!o || o.disabled) return false;
        if ((officeRemaining.get(o.id) || 0) <= 0) return false;
        const rad = Number(o.radius) > 0 ? Number(o.radius) : defaultRadius;
        return manhattan(o.x, o.y, sink.x, sink.y) <= rad;
      })
      .sort((a, b) => (manhattan(a.x, a.y, sink.x, sink.y) - manhattan(b.x, b.y, sink.x, sink.y)) || String(a.id).localeCompare(String(b.id)));

    for (let oi = 0; oi < candidateOffices.length && remainingNeed > 0; oi++) {
      const office = candidateOffices[oi];
      const oRad = Number(office.radius) > 0 ? Number(office.radius) : defaultRadius;

      // Candidate sources for sink.resource within office radius with surplus above minRatio
      const candidateSources = sources
        .filter((src) => {
          if (!src || src.resource !== sink.resource) return false;
          const cap = Math.max(1, Number(src.capacity) || 100);
          const minRatio = src.minRatio !== undefined ? clamp01(src.minRatio) : 0.3;
          const surplus = src.avail - cap * minRatio;
          if (surplus <= 0) return false;
          return manhattan(office.x, office.y, src.x, src.y) <= oRad;
        })
        .sort((a, b) => (manhattan(a.x, a.y, sink.x, sink.y) - manhattan(b.x, b.y, sink.x, sink.y)) || String(a.id).localeCompare(String(b.id)));

      for (let si = 0; si < candidateSources.length && remainingNeed > 0; si++) {
        const src = candidateSources[si];
        const oCap = officeRemaining.get(office.id) || 0;
        if (oCap <= 0) break;
        const srcCap = Math.max(1, Number(src.capacity) || 100);
        const minRatio = src.minRatio !== undefined ? clamp01(src.minRatio) : 0.3;
        const surplus = Math.max(0, src.avail - srcCap * minRatio);
        const qty = Math.min(remainingNeed, surplus, oCap);
        if (qty <= 0) continue;

        src.avail -= qty;
        remainingNeed -= qty;
        officeRemaining.set(office.id, oCap - qty);
        totalPlannedQty += qty;

        const dist = manhattan(office.x, office.y, src.x, src.y) + manhattan(src.x, src.y, sink.x, sink.y);
        const priorityScore = round4((1 - sink.fillRatio) * 100 - dist * 0.5);
        assignments.push({
          officeId: office.id,
          sourceId: src.id,
          sinkId: sink.id,
          resource: sink.resource,
          qty: round4(qty),
          distance: dist,
          priorityScore,
        });
      }
    }

    if (remainingNeed > 0.0001) {
      unmetSinks.push({
        sinkId: sink.id,
        resource: sink.resource,
        deficit: round4(remainingNeed),
      });
    }
  }

  let totalOfficeCap = 0;
  let usedOfficeCap = 0;
  for (const [id, initCap] of officeInitial.entries()) {
    totalOfficeCap += initCap;
    usedOfficeCap += initCap - (officeRemaining.get(id) || 0);
  }

  return {
    phase: 2,
    tickOffset: 12,
    kind: 'distribution_plan',
    assignments,
    unmetSinks,
    totalPlannedQty: round4(totalPlannedQty),
    officeUtilization: totalOfficeCap > 0 ? round4(usedOfficeCap / totalOfficeCap) : 0,
  };
}

/**
 * Phase 3 (tick % 24 === 18): Workforce, citizen needs & population pressure delta.
 */
function runEconPhaseWorkforcePopulation(snapshot) {
  const snap = snapshot || {};
  const towns = Array.isArray(snap.towns) ? snap.towns : [];
  const workplaces = Array.isArray(snap.workplaces) ? snap.workplaces : [];
  const winter = Boolean(snap.winter || snap.season === 'winter');

  let totalWorkers = 0;
  let totalPop = 0;
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const pop = Math.max(0, Number(t.population) || 0);
    const workers = t.workers !== undefined ? Math.max(0, Number(t.workers) || 0) : Math.round(pop * 0.65);
    totalPop += pop;
    totalWorkers += workers;
  }

  let totalJobs = 0;
  const byWorkplace = [];
  for (let i = 0; i < workplaces.length; i++) {
    const w = workplaces[i];
    if (!w) continue;
    const jobs = Math.max(0, Number(w.jobs) || 0);
    totalJobs += jobs;
  }

  const globalStaffRatio = totalJobs > 0 ? clamp01(totalWorkers / totalJobs) : 1;
  let filledJobs = 0;
  for (let i = 0; i < workplaces.length; i++) {
    const w = workplaces[i];
    if (!w) continue;
    const jobs = Math.max(0, Number(w.jobs) || 0);
    const localReach = w.localWorkers !== undefined ? Math.max(0, Number(w.localWorkers) || 0) : null;
    const filled = localReach !== null ? Math.min(jobs, localReach) : jobs * globalStaffRatio;
    filledJobs += filled;
    byWorkplace.push({
      id: w.id != null ? w.id : i,
      jobs,
      filled: round4(filled),
      staffingRatio: jobs > 0 ? round4(clamp01(filled / jobs)) : 1,
    });
  }

  const unemploymentRate = totalWorkers > 0 ? clamp01((totalWorkers - filledJobs) / totalWorkers) : 0;

  // Citizen needs & happiness + population pressure per town
  let foodSum = 0;
  let goodsSum = 0;
  let clothesSum = 0;
  let heatSum = 0;
  let happySum = 0;
  let birthsTotal = 0;
  let deathsTotal = 0;
  let migrationTotal = 0;
  const byTown = [];

  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const pop = Math.max(0, Number(t.population) || 0);
    const workers = t.workers !== undefined ? Math.max(0, Number(t.workers) || 0) : pop * 0.65;
    const food = t.foodSatisfaction !== undefined ? clamp01(t.foodSatisfaction) : 0.75;
    const goods = t.goodsSatisfaction !== undefined ? clamp01(t.goodsSatisfaction) : 0.7;
    const clothes = t.clothesSatisfaction !== undefined ? clamp01(t.clothesSatisfaction) : 0.7;
    const heat = winter
      ? (t.heatingSatisfaction !== undefined ? clamp01(t.heatingSatisfaction) : 0.6)
      : 1;

    const winterPenalty = winter ? (1 - heat) * 30 * (1 - clothes * 0.33) : 0;
    const baseHappiness = (food * 35 + goods * 25 + clothes * 15 + heat * 25) - winterPenalty - unemploymentRate * 20;
    const happiness = Math.max(0, Math.min(100, baseHappiness));

    const births = workers * (1 / 900);
    const deaths = pop * (1 / 2400);
    let migration = 0;
    if (happiness >= 65) migration = pop * 0.02 * ((happiness - 65) / 35);
    else if (happiness < 40) migration = -pop * 0.02 * ((40 - happiness) / 40);
    if (unemploymentRate > 0.25) migration -= pop * 0.01 * (unemploymentRate - 0.25);

    const netDelta = births - deaths + migration;
    birthsTotal += births;
    deathsTotal += deaths;
    migrationTotal += migration;

    foodSum += food;
    goodsSum += goods;
    clothesSum += clothes;
    heatSum += heat;
    happySum += happiness;

    byTown.push({
      id: t.id != null ? t.id : i,
      happiness: round4(happiness),
      netDelta: round4(netDelta),
    });
  }

  const nTowns = Math.max(1, towns.length);
  const netDelta = birthsTotal - deathsTotal + migrationTotal;
  const pressureIndex = totalPop > 0 ? round4(netDelta / totalPop) : 0;

  return {
    phase: 3,
    tickOffset: 18,
    kind: 'workforce_population',
    workforce: {
      totalWorkers: round4(totalWorkers),
      totalJobs: round4(totalJobs),
      filledJobs: round4(filledJobs),
      unemploymentRate: round4(unemploymentRate),
      staffingRatio: totalJobs > 0 ? round4(clamp01(filledJobs / totalJobs)) : 1,
      byWorkplace,
    },
    citizenNeeds: {
      foodSatisfaction: towns.length ? round4(foodSum / nTowns) : 1,
      goodsSatisfaction: towns.length ? round4(goodsSum / nTowns) : 1,
      clothesSatisfaction: towns.length ? round4(clothesSum / nTowns) : 1,
      heatingSatisfaction: towns.length ? round4(heatSum / nTowns) : 1,
      avgHappiness: towns.length ? round4(happySum / nTowns) : 50,
    },
    populationDelta: {
      births: round4(birthsTotal),
      deaths: round4(deathsTotal),
      migration: round4(migrationTotal),
      netDelta: round4(netDelta),
      pressureIndex,
      byTown,
    },
  };
}

/**
 * Execute one of the 4 staggered economy phases (24-tick cycle: offsets 0, 6, 12, 18).
 * Pure, deterministic, side-effect-free.
 * @param {0|1|2|3|6|12|18} phase
 * @param {object} snapshot
 * @returns {object}
 */
export function runEconStaggerPhase(phase, snapshot) {
  const p = normalizeEconPhase(phase);
  if (p === 0) return runEconPhasePowerWater(snapshot);
  if (p === 1) return runEconPhaseSupplyWaste(snapshot);
  if (p === 2) return runEconPhaseDistribution(snapshot);
  return runEconPhaseWorkforcePopulation(snapshot);
}

/**
 * Spatial cadence job: `'env_grid'`, `'diagnostics'`, or `'ai_candidates'`.
 * Pure, deterministic, side-effect-free.
 * @param {'env_grid'|'diagnostics'|'ai_candidates'} kind
 * @param {object} snapshot
 * @returns {object}
 */
export function runSpatialCadenceJob(kind, snapshot) {
  const snap = snapshot || {};

  if (kind === 'env_grid') {
    let band;
    if (snap.packed) {
      const H = snap.packed.height || 0;
      const y0 = snap.y0 !== undefined ? snap.y0 : 0;
      const y1 = snap.y1 !== undefined ? snap.y1 : Math.max(0, H - 1);
      band = computeEnvironmentBand({ packed: snap.packed, y0, y1 });
    } else if (snap.stateSnapshot) {
      const H = (snap.stateSnapshot.map && snap.stateSnapshot.map.height) || 0;
      const y0 = snap.y0 !== undefined ? snap.y0 : 0;
      const y1 = snap.y1 !== undefined ? snap.y1 : Math.max(0, H - 1);
      band = computeEnvironmentBand({ stateSnapshot: snap.stateSnapshot, y0, y1 });
    } else {
      return {
        kind: 'env_grid',
        width: 0,
        height: 0,
        y0: 0,
        y1: -1,
        noise: new Float32Array(0),
        pollution: new Float32Array(0),
        landValue: new Float32Array(0),
        maxNoise: 0,
        maxPollution: 0,
        avgLandValue: 0,
        townReports: [],
      };
    }

    const W = band.width;
    const len = band.noiseSlice.length;
    const landValue = new Float32Array(len);
    const terrain = snap.packed && snap.packed.terrain ? snap.packed.terrain : null;
    const flags = snap.packed && snap.packed.flags ? snap.packed.flags : null;
    const rowOffset = band.y0 * W;
    let lvSum = 0;

    for (let i = 0; i < len; i++) {
      const mapIdx = rowOffset + i;
      let lv = 50 - band.noiseSlice[i] * 0.25 - band.pollutionSlice[i] * 0.45;
      if (terrain && flags) {
        const tc = terrain[mapIdx];
        const f = flags[mapIdx];
        if (tc === T_WATER) lv += 14;
        else if (tc === T_FOREST || (f & F_TREES)) lv += 8;
        if (f & (F_PARK | F_ISLAND | F_OBJPARK)) lv += 16;
      }
      if (lv < 0) lv = 0;
      else if (lv > 100) lv = 100;
      landValue[i] = lv;
      lvSum += lv;
    }

    let townReports = [];
    if (snap.stateSnapshot && Array.isArray(snap.stateSnapshot.towns) && snap.stateSnapshot.towns.length > 0 && band.y0 === 0) {
      const envMap = {
        width: W,
        height: band.y1 - band.y0 + 1,
        noise: band.noiseSlice,
        pollution: band.pollutionSlice,
        maxNoise: band.maxNoise,
        maxPollution: band.maxPollution,
      };
      townReports = evaluateTownEnvBatch({ stateSnapshot: snap.stateSnapshot, envMap }).reports;
    }

    return {
      kind: 'env_grid',
      width: W,
      height: band.y1 >= band.y0 ? (band.y1 - band.y0 + 1) : 0,
      y0: band.y0,
      y1: band.y1,
      noise: band.noiseSlice,
      pollution: band.pollutionSlice,
      landValue,
      maxNoise: band.maxNoise,
      maxPollution: band.maxPollution,
      avgLandValue: len > 0 ? round4(lvSum / len) : 0,
      townReports,
    };
  }

  if (kind === 'diagnostics') {
    const issues = [];
    const vehicles = Array.isArray(snap.vehicles) ? snap.vehicles : [];
    const stations = Array.isArray(snap.stations) ? snap.stations : [];
    const buildings = Array.isArray(snap.buildings) ? snap.buildings : [];

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v) continue;
      if (v.lost) {
        issues.push({ id: `vehicle-lost:${v.id}`, severity: 'warn', category: 'vehicles', score: 65, x: v.x ?? v.tx ?? 0, y: v.y ?? v.ty ?? 0, entityId: v.id });
      }
      if (typeof v.profit === 'number' && v.profit < 0) {
        issues.push({ id: `vehicle-loss-making:${v.id}`, severity: 'info', category: 'finance', score: 30, x: v.x ?? v.tx ?? 0, y: v.y ?? v.ty ?? 0, entityId: v.id });
      }
    }

    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      if (!s) continue;
      const waiting = Number(s.waiting) || 0;
      if (waiting >= 120) {
        issues.push({ id: `station-waiting:${s.id}`, severity: 'warn', category: 'stations', score: Math.min(95, 50 + Math.floor(waiting / 10)), x: s.x ?? 0, y: s.y ?? 0, entityId: s.id });
      }
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b) continue;
      if (b.powerRatio !== undefined && b.powerRatio < 0.5) {
        issues.push({ id: `republic-blackout:${b.id}`, severity: 'error', category: 'republic', score: 90, x: b.x ?? 0, y: b.y ?? 0, entityId: b.id });
      }
      if (b.waterRatio !== undefined && b.waterRatio < 0.5) {
        issues.push({ id: `republic-water-dry:${b.id}`, severity: 'error', category: 'republic', score: 85, x: b.x ?? 0, y: b.y ?? 0, entityId: b.id });
      }
      if (b.wasteOverflow && b.wasteOverflow > 0) {
        issues.push({ id: `republic-sewage-overflow:${b.id}`, severity: 'warn', category: 'republic', score: 70, x: b.x ?? 0, y: b.y ?? 0, entityId: b.id });
      }
    }

    const sevRank = { error: 0, warn: 1, info: 2 };
    issues.sort((a, b) => (sevRank[a.severity] - sevRank[b.severity]) || (b.score - a.score) || a.id.localeCompare(b.id));

    const severityCounts = { error: 0, warn: 0, info: 0 };
    let penalty = 0;
    for (let i = 0; i < issues.length; i++) {
      severityCounts[issues[i].severity]++;
      penalty += issues[i].severity === 'error' ? 15 : issues[i].severity === 'warn' ? 7 : 2;
    }

    return {
      kind: 'diagnostics',
      healthScore: Math.max(0, 100 - penalty),
      severityCounts,
      issues,
      hotspots: issues.slice(0, 5).map((it) => ({ id: it.id, x: it.x, y: it.y, severity: it.severity, score: it.score })),
    };
  }

  if (kind === 'ai_candidates') {
    const towns = Array.isArray(snap.towns) ? snap.towns : [];
    const industries = Array.isArray(snap.industries) ? snap.industries : [];
    const existingKeys = new Set(Array.isArray(snap.existingRoutes) ? snap.existingRoutes : []);
    const maxCandidates = Number(snap.maxCandidates) > 0 ? Math.trunc(Number(snap.maxCandidates)) : 12;
    const candidates = [];

    // Town-to-town passenger route candidates
    for (let i = 0; i < towns.length; i++) {
      const a = towns[i];
      if (!a) continue;
      for (let j = i + 1; j < towns.length; j++) {
        const b = towns[j];
        if (!b) continue;
        const dist = manhattan(a.x, a.y, b.x, b.y);
        if (dist < 6 || dist > 90) continue;
        const pairKey = `town:${a.id}->${b.id}`;
        if (existingKeys.has(pairKey)) continue;
        const popWeight = Math.sqrt(Math.max(1, Number(a.population) || 100) * Math.max(1, Number(b.population) || 100));
        const distFactor = 1 - Math.abs(dist - 28) / 70;
        const score = round4(popWeight * Math.max(0.2, distFactor));
        candidates.push({
          id: pairKey,
          kind: 'passenger',
          fromId: a.id,
          toId: b.id,
          fromX: a.x,
          fromY: a.y,
          toX: b.x,
          toY: b.y,
          distance: dist,
          score,
          estimatedMonthlyRevenue: round4(score * 1.4),
        });
      }
    }

    // Industry producer-to-consumer freight candidates
    for (let i = 0; i < industries.length; i++) {
      const src = industries[i];
      if (!src || !src.produces) continue;
      for (let j = 0; j < industries.length; j++) {
        if (i === j) continue;
        const dst = industries[j];
        if (!dst || !Array.isArray(dst.accepts) || !dst.accepts.includes(src.produces)) continue;
        const dist = manhattan(src.x, src.y, dst.x, dst.y);
        if (dist < 5 || dist > 110) continue;
        const pairKey = `freight:${src.id}->${dst.id}:${src.produces}`;
        if (existingKeys.has(pairKey)) continue;
        const output = Math.max(10, Number(src.output) || 40);
        const score = round4(output * Math.sqrt(dist) * 0.85);
        candidates.push({
          id: pairKey,
          kind: 'freight',
          cargo: src.produces,
          fromId: src.id,
          toId: dst.id,
          fromX: src.x,
          fromY: src.y,
          toX: dst.x,
          toY: dst.y,
          distance: dist,
          score,
          estimatedMonthlyRevenue: round4(score * 2.1),
        });
      }
    }

    candidates.sort((a, b) => (b.score - a.score) || a.id.localeCompare(b.id));
    return {
      kind: 'ai_candidates',
      totalEvaluated: candidates.length,
      candidates: candidates.slice(0, maxCandidates),
    };
  }

  throw new Error(`Unknown spatial cadence job kind: ${String(kind)}`);
}

/**
 * Pack compact navigation + dispatch graph (extends `packNavGraph` with optional `water` Uint8Array for ships).
 * @param {object} state
 * @returns {{width:number,height:number,road:Uint8Array,rail:Uint8Array,tram:Uint8Array,flags:Uint8Array,trk:Uint8Array,sigDir:Uint8Array,water:Uint8Array,sig:number}}
 */
export function packDispatchGraph(state) {
  const nav = packNavGraph(state);
  const W = nav.width;
  const H = nav.height;
  const N = W * H;
  const water = new Uint8Array(N);
  const tiles = (state && state.map && state.map.tiles) || [];
  let h = nav.sig | 0;
  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (t && (t.terrain === 'water' || t.canal)) {
      water[i] = 1;
      h = Math.imul(h ^ (i * 17 + 1), 16777619);
    }
  }
  return { ...nav, water, sig: h >>> 0 };
}

/**
 * Deterministic 4-connected road-BFS solver on a compact `Uint8Array` road adjacency grid.
 * Matches `dispatchTrips.js` strict bitmask connectivity: `(road[cur] & d.bit) && (road[ni] & OPPOSITE[d.bit])`.
 */
function solveRoadBfsOnGraph(graph, req) {
  const { width, height, road } = graph;
  if (!width || !height || !road) return null;
  const n = width * height;
  const maxSteps = Number.isFinite(req.maxSteps) && req.maxSteps >= 0 ? Math.trunc(req.maxSteps) : 96;

  const rawStarts = Array.isArray(req.starts) && req.starts.length > 0
    ? req.starts
    : (req.start ? [req.start] : []);
  const rawGoals = Array.isArray(req.goals) && req.goals.length > 0
    ? req.goals
    : (req.goal ? [req.goal] : []);
  if (!rawStarts.length || !rawGoals.length) return null;

  const starts = [];
  const seenStart = new Set();
  for (let i = 0; i < rawStarts.length; i++) {
    const s = rawStarts[i];
    if (!s || s.x < 0 || s.y < 0 || s.x >= width || s.y >= height) continue;
    const idx = s.y * width + s.x;
    if (!road[idx] || seenStart.has(idx)) continue;
    seenStart.add(idx);
    starts.push(idx);
  }
  starts.sort((a, b) => a - b);
  if (!starts.length) return null;

  const goalSet = new Set();
  for (let i = 0; i < rawGoals.length; i++) {
    const g = rawGoals[i];
    if (!g || g.x < 0 || g.y < 0 || g.x >= width || g.y >= height) continue;
    const idx = g.y * width + g.x;
    if (road[idx]) goalSet.add(idx);
  }
  if (!goalSet.size) return null;

  for (let i = 0; i < starts.length; i++) {
    if (goalSet.has(starts[i])) {
      const sx = starts[i] % width;
      return [{ x: sx, y: (starts[i] - sx) / width }];
    }
  }

  const sc = routeScratchFor(n);
  const gen = ++sc.gen;
  const { came, seen, g, queue } = sc;
  let head = 0;
  let tail = 0;

  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    seen[s] = gen;
    g[s] = 0;
    came[s] = -1;
    queue[tail++] = s;
  }

  while (head < tail) {
    const cur = queue[head++];
    const steps = g[cur];
    if (steps >= maxSteps) continue;
    const bits = road[cur];
    if (!bits) continue;
    const cx = cur % width;
    const cy = (cur - cx) / width;

    for (let di = 0; di < 4; di++) {
      const d = DIRS[di];
      if (!(bits & d.bit)) continue;
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (seen[ni] === gen) continue;
      if (!(road[ni] & OPPOSITE[d.bit])) continue;
      seen[ni] = gen;
      g[ni] = steps + 1;
      came[ni] = cur;
      if (goalSet.has(ni)) {
        const rev = [];
        let k = ni;
        while (k !== -1) {
          const rx = k % width;
          rev.push({ x: rx, y: (k - rx) / width });
          k = came[k];
        }
        rev.reverse();
        return rev;
      }
      queue[tail++] = ni;
    }
  }

  return null;
}

/**
 * Deterministic 4-connected water/canal A* solver for ships on a compact `Uint8Array` water grid.
 */
function solveShipRouteOnGraph(graph, req) {
  const { width, height, water } = graph;
  const start = req && req.start;
  const goals = req && (Array.isArray(req.goals) ? req.goals : (req.goal ? [req.goal] : []));
  if (!width || !height || !water || !start || !goals.length) return null;
  const n = width * height;
  const startIdx = start.y * width + start.x;
  if (startIdx < 0 || startIdx >= n || !water[startIdx]) return null;

  const goalSet = new Set();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < goals.length; i++) {
    const g0 = goals[i];
    if (!g0 || g0.x < 0 || g0.y < 0 || g0.x >= width || g0.y >= height) continue;
    const gi = g0.y * width + g0.x;
    if (!water[gi]) continue;
    goalSet.add(gi);
    if (g0.x < minX) minX = g0.x;
    if (g0.x > maxX) maxX = g0.x;
    if (g0.y < minY) minY = g0.y;
    if (g0.y > maxY) maxY = g0.y;
  }
  if (!goalSet.size) return null;
  if (goalSet.has(startIdx)) return [{ x: start.x, y: start.y }];

  const sc = routeScratchFor(n);
  const gen = ++sc.gen;
  const { g, came, closed, seen } = sc;
  const heap = new WorkerMinHeap();
  seen[startIdx] = gen;
  g[startIdx] = 0;
  came[startIdx] = -1;
  heap.push(startIdx, 0);

  const maxNodes = req.maxNodes ?? n;
  let expanded = 0;

  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur] === gen) continue;
    if (goalSet.has(cur)) {
      const rev = [];
      let k = cur;
      while (k !== -1) {
        const rx = k % width;
        rev.push({ x: rx, y: (k - rx) / width });
        k = came[k];
      }
      rev.reverse();
      return rev;
    }
    closed[cur] = gen;
    if (++expanded > maxNodes) break;
    const cx = cur % width;
    const cy = (cur - cx) / width;

    for (let di = 0; di < 4; di++) {
      const d = DIRS[di];
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (closed[ni] === gen || !water[ni]) continue;
      const ng = g[cur] + 1;
      if (seen[ni] !== gen || ng < g[ni]) {
        seen[ni] = gen;
        g[ni] = ng;
        came[ni] = cur;
        const hn = (nx < minX ? minX - nx : nx > maxX ? nx - maxX : 0)
          + (ny < minY ? minY - ny : ny > maxY ? ny - maxY : 0);
        heap.push(ni, ng + hn);
      }
    }
  }
  return null;
}

/**
 * Batched deterministic pathfinding kernel for road-BFS (CO/DO/Technical Services dispatch),
 * road/rail/tram A*, and ship water A* on compact adjacency grids.
 * @param {{graph:object, requests:Array<object>, signature?:number}} batch
 * @returns {{signature:number, solvedCount:number, failedCount:number, results:Array<{key:string,mode:string,found:boolean,steps:number,path:Array<{x:number,y:number}>|null}>}}
 */
export function runPathBatchJob(batch) {
  const graph = batch && batch.graph;
  const requests = batch && Array.isArray(batch.requests) ? batch.requests : [];
  const signature = ((batch && batch.signature !== undefined ? batch.signature : (graph && graph.sig)) || 0) >>> 0;

  if (!graph || !graph.width || !graph.height) {
    return {
      signature,
      solvedCount: 0,
      failedCount: requests.length,
      results: requests.map((r, i) => ({
        key: r && (r.key ?? r.id) !== undefined ? String(r.key ?? r.id) : `req:${i}`,
        mode: (r && r.mode) || (r && r.layer) || 'road_bfs',
        found: false,
        steps: 0,
        path: null,
      })),
    };
  }

  const results = new Array(requests.length);
  let solvedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < requests.length; i++) {
    const req = requests[i] || {};
    const key = (req.key ?? req.id) !== undefined ? String(req.key ?? req.id) : `req:${i}`;
    const mode = req.mode || req.layer || 'road_bfs';
    let path = null;

    if (mode === 'road_bfs') {
      path = solveRoadBfsOnGraph(graph, req);
    } else if (mode === 'ship') {
      path = solveShipRouteOnGraph(graph, req);
    } else {
      const layer = mode === 'rail' ? 'rail' : mode === 'tram' ? 'tram' : (req.layer || 'road');
      const normalizedGoals = Array.isArray(req.goals) ? req.goals : (req.goal ? [req.goal] : []);
      path = solveSingleRoute(graph, { ...req, layer, goals: normalizedGoals });
    }

    const found = Array.isArray(path) && path.length > 0;
    if (found) solvedCount++;
    else failedCount++;

    results[i] = {
      key,
      mode,
      found,
      steps: found ? Math.max(0, path.length - 1) : 0,
      path,
    };
  }

  return {
    signature,
    solvedCount,
    failedCount,
    results,
  };
}
