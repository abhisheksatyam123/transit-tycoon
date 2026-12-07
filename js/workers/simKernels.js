/**
 * Pure, deterministic simulation kernels for multi-worker parallel execution.
 * No DOM, no Math.random, no UI/renderer imports.
 *
 * All environment band computations preserve exact floating-point accumulation
 * order and Float32Array precision so striped parallel results match
 * single-threaded `computeEnvironmentMap()` byte-for-byte.
 */
import { getRoadLaneCount } from '../simulation/laneControl.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';
import { getTownEnvironmentReport } from '../simulation/environment.js';
import { getTechBonuses } from '../simulation/techTree.js';
import { DIRS, OPPOSITE } from '../simulation/constants.js';
import { isTypedSignal } from '../simulation/pathSignals.js';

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
 * @returns {{width:number,height:number,terrain:Uint8Array,flags:Uint16Array,lanes:Float32Array,
 *   bIdx:Int32Array,bJson:string,industries:{id:any,type:any}[],research:{unlocked:any[]}|null,sig:number}}
 */
export function packEnvInput(state) {
  const map = state && state.map;
  const W = map && map.width ? map.width : 0, H = map && map.height ? map.height : 0, N = W * H;
  const terrain = new Uint8Array(N), flags = new Uint16Array(N), lanes = new Float32Array(N);
  const bIdx = [], bRecs = [];
  const tiles = (map && map.tiles) || [];
  let h = (0x811c9dc5 ^ W ^ (H << 16)) | 0; // signature folded into the same pass (no second scan)
  for (let i = 0; i < N; i++) {
    const t = tiles[i];
    if (!t) { flags[i] = F_MISSING; lanes[i] = NaN; h = Math.imul(h ^ (F_MISSING << 2), 16777619); continue; }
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
    const ln = typeof t.roadLanes === 'number' ? t.roadLanes : NaN;
    lanes[i] = ln;
    h = Math.imul(h ^ (terrain[i] | (f << 2)), 16777619);
    if (ln === ln) h = Math.imul(h ^ (Math.round(ln * 64) + 0x5bd1), 16777619); else h = Math.imul(h ^ i, 16777619);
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
  const lb = new Uint32Array(p.lanes.buffer, p.lanes.byteOffset, p.lanes.length); mixArr(lb);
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
    if (ln === ln) t.roadLanes = ln; // not NaN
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

let _routeScratch = { n: 0, gen: 0, g: null, came: null, closed: null, seen: null };
function routeScratchFor(n) {
  if (_routeScratch.n < n) {
    _routeScratch = {
      n, gen: 0,
      g: new Float64Array(n),
      came: new Int32Array(n),
      closed: new Uint32Array(n),
      seen: new Uint32Array(n),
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
      if (prev >= 0 && prev !== cur - (ni - cur)) step = 1.2;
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
