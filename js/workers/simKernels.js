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
import { findCongestionAwareRoute } from '../simulation/trafficRouting.js';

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

function readCarCount(carCounts, trafficLoad, i) {
  if (carCounts) {
    if (carCounts instanceof Map) return carCounts.get(i) || 0;
    return carCounts[i] || 0;
  }
  return trafficLoad ? (trafficLoad[i] || 0) : 0;
}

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

/** Clone a TypedArray or Array preserving exact numeric type and precision. */
function cloneNumericArray(arr) {
  if (!arr) return null;
  if (ArrayBuffer.isView(arr)) return new arr.constructor(arr);
  if (Array.isArray(arr)) return arr.slice();
  return null;
}

/**
 * Extract a lightweight, structured-cloneable snapshot of `state` containing only
 * the map tiles, industries, towns, and traffic arrays needed by simulation workers.
 * @param {object} state
 * @returns {{map:{width:number,height:number,tiles:Array,pathMaxNodes?:number},industries:Array,towns:Array,traffic:object|null}}
 */
export function extractCompactMap(state) {
  const map = state && state.map;
  if (!map || !map.width || !map.height) {
    return {
      map: { width: 0, height: 0, tiles: [], pathMaxNodes: undefined },
      industries: [],
      towns: [],
      traffic: null,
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

  let traffic = null;
  const tr = state.traffic;
  if (tr) {
    let liveCars = null;
    if (tr.liveCars) {
      liveCars = cloneNumericArray(tr.liveCars);
    } else if (Array.isArray(tr.cars) && tr.cars.length > 0) {
      liveCars = new Float32Array(N);
      for (const c of tr.cars) {
        const idx = c && c.path && c.path[c.i];
        if (idx >= 0 && idx < N) liveCars[idx] += 1;
      }
    }
    traffic = {
      load: cloneNumericArray(tr.load),
      jam: cloneNumericArray(tr.jam),
      liveCars,
    };
  }

  return {
    map: {
      width,
      height,
      tiles,
      pathMaxNodes: map.pathMaxNodes,
    },
    industries,
    towns,
    traffic,
  };
}

/**
 * Compute deterministic noise and pollution slices for rows `[y0..y1]` (inclusive),
 * handling the vertical radiation halo so band boundaries have zero seam differences
 * and match single-threaded `computeEnvironmentMap()` byte-for-byte.
 *
 * @param {{stateSnapshot:object,carCounts?:ArrayLike<number>|Map<number,number>|null,y0:number,y1:number}} payload
 * @returns {{y0:number,y1:number,width:number,noiseSlice:Float32Array,pollutionSlice:Float32Array,maxNoise:number,maxPollution:number}}
 */
export function computeEnvironmentBand(payload) {
  const { stateSnapshot, carCounts = null } = payload || {};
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

  const tr = stateSnapshot.traffic;
  let liveCars = null;
  if (!carCounts && tr) {
    if (tr.liveCars) {
      liveCars = tr.liveCars;
    } else if (Array.isArray(tr.cars) && tr.cars.length > 0) {
      liveCars = new Float32Array(N);
      for (const c of tr.cars) {
        const idx = c && c.path && c.path[c.i];
        if (idx >= 0 && idx < N) liveCars[idx] += 1;
      }
    }
  }
  const trafficLoad = tr && tr.load ? tr.load : null;
  const trafficJam = tr && tr.jam ? tr.jam : null;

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
        const cars = readCarCount(carCounts, trafficLoad, idx) + (liveCars ? liveCars[idx] : 0);
        const jam = trafficJam ? (trafficJam[idx] || 0) : 0;

        const roadNoise = 8 + lanes * 6 + (isHighway ? 16 : 0) + Math.min(40, cars * 8);
        radiateBand(noiseSlice, W, H, y0, y1, x, y, roadNoise, isHighway ? 4 : 3);

        const roadPoll = Math.min(35, cars * 5) + (jam >= 0.25 ? jam * 28 : 0) + (isHighway ? 6 : 0);
        if (roadPoll > 0) {
          radiateBand(pollutionSlice, W, H, y0, y1, x, y, roadPoll, 3);
        }
      }

      if (t.rail) {
        radiateBand(noiseSlice, W, H, y0, y1, x, y, 26, 3);
      }

      if (isAirport(t)) {
        radiateBand(noiseSlice, W, H, y0, y1, x, y, 60, 5);
        radiateBand(pollutionSlice, W, H, y0, y1, x, y, 18, 4);
      }

      if (t.building && t.building.type === 'industry') {
        const poll = industryPollution(t, industryById);
        if (poll > 0) {
          radiateBand(pollutionSlice, W, H, y0, y1, x, y, poll, 5);
          radiateBand(noiseSlice, W, H, y0, y1, x, y, poll * 0.35, 3);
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
            radiateSignedBand(noiseSlice, W, H, y0, y1, cx, cy, spec.noiseDelta, 3 + extent);
          }
          if (spec.pollutionDelta) {
            radiateSignedBand(pollutionSlice, W, H, y0, y1, cx, cy, spec.pollutionDelta, 4 + extent);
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
 * Solve a batch of congestion-aware route requests in deterministic order.
 * @param {{stateSnapshot:object,requests:Array<{id:any,sx:number,sy:number,gx:number,gy:number}>,carCounts?:any,opts?:object}} payload
 * @returns {{results:Array<{id:any,path:Array<{x:number,y:number}>|null}>}}
 */
export function solveRouteBatch(payload) {
  const { stateSnapshot, requests = [], carCounts = null, opts = {} } = payload || {};
  const results = new Array(requests.length);
  for (let i = 0; i < requests.length; i++) {
    const req = requests[i];
    const path = findCongestionAwareRoute(
      stateSnapshot,
      req.sx,
      req.sy,
      req.gx,
      req.gy,
      carCounts,
      opts || {},
    );
    results[i] = { id: req.id, path };
  }
  return { results };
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
