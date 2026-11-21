/**
 * Road noise and industrial pollution engine (pure, deterministic).
 * Computes per-tile noise (0..100) and pollution (0..100) fields and evaluates
 * town environmental quality impacts on growth.
 * No DOM, no Math.random, no UI/renderer imports.
 */
import { getRoadLaneCount } from './laneControl.js';
import { CITY_BUILDING_BY_ID } from '../config/cityBuildings.js';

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

/** Resolve live car count at tile index `i` from optional `carCounts` or `state.traffic`. */
function readCarCount(carCounts, trafficLoad, i) {
  if (carCounts) {
    if (carCounts instanceof Map) return carCounts.get(i) || 0;
    return carCounts[i] || 0;
  }
  return trafficLoad ? (trafficLoad[i] || 0) : 0;
}

/** True if tile has trees (forest terrain or explicit tree count). */
function hasTrees(tile) {
  return !!(tile && (tile.terrain === 'forest' || (tile.trees && tile.trees > 0)));
}

/** True if tile is a park or landscaped green space. */
function isPark(tile) {
  return !!(tile && (
    tile.park ||
    tile.roundaboutIsland === 1 ||
    (tile.building && tile.building.type === 'park') ||
    tile.object === 'park'
  ));
}

/** True if tile is an airport tile. */
function isAirport(tile) {
  return !!(tile && (
    tile.airport ||
    (tile.building && tile.building.type === 'station' && tile.building.kind === 'airport')
  ));
}

/** Radiate an emission value across tiles within Manhattan radius `radius` using deterministic falloff. */
function radiate(grid, W, H, cx, cy, strength, radius) {
  if (strength <= 0) return;
  const y0 = Math.max(0, cy - radius);
  const y1 = Math.min(H - 1, cy + radius);
  const x0 = Math.max(0, cx - radius);
  const x1 = Math.min(W - 1, cx + radius);
  for (let y = y0; y <= y1; y++) {
    const dy = Math.abs(y - cy);
    for (let x = x0; x <= x1; x++) {
      const d = Math.abs(x - cx) + dy;
      if (d > radius) continue;
      const falloff = 1 - d / (radius + 1);
      grid[y * W + x] += strength * falloff * falloff;
    }
  }
}

/** Radiate a signed delta (positive emission or negative damping) across tiles within Manhattan radius `radius`. */
function radiateSigned(grid, W, H, cx, cy, delta, radius) {
  if (!delta) return;
  const y0 = Math.max(0, cy - radius);
  const y1 = Math.min(H - 1, cy + radius);
  const x0 = Math.max(0, cx - radius);
  const x1 = Math.min(W - 1, cx + radius);
  for (let y = y0; y <= y1; y++) {
    const dy = Math.abs(y - cy);
    for (let x = x0; x <= x1; x++) {
      const d = Math.abs(x - cx) + dy;
      if (d > radius) continue;
      const falloff = 1 - d / (radius + 1);
      grid[y * W + x] += delta * falloff * falloff;
    }
  }
}

/** Determine pollution emission strength for an industrial tile. */
function industryPollution(tile, industryById) {
  const b = tile.building;
  if (!b || b.type !== 'industry') return 0;
  let typeId = b.industryType || b.kind || null;
  if (!typeId && b.industryId != null && industryById) {
    const ind = industryById.get(b.industryId);
    if (ind) typeId = ind.type;
  }
  if (!typeId) return 42; // generic industry building defaults to heavy industrial emission
  if (CLEAN_INDUSTRIES.has(typeId)) return 0;
  if (LIGHT_INDUSTRIES.has(typeId)) return 10;
  if (HEAVY_INDUSTRIES.has(typeId)) return 46;
  return 28;
}

/**
 * Compute deterministic per-tile noise (0..100) and pollution (0..100) maps.
 * @param {object} state game state containing `map` (and optionally `traffic`, `industries`)
 * @param {ArrayLike<number>|Map<number,number>|null} [carCounts=null] optional per-tile car counts
 * @returns {{width:number,height:number,noise:Float32Array,pollution:Float32Array,maxNoise:number,maxPollution:number}}
 */
export function computeEnvironmentMap(state, carCounts = null) {
  const map = state && state.map;
  if (!map || !map.width || !map.height || !map.tiles) {
    return {
      width: 0,
      height: 0,
      noise: new Float32Array(0),
      pollution: new Float32Array(0),
      maxNoise: 0,
      maxPollution: 0,
    };
  }

  const W = map.width;
  const H = map.height;
  const N = W * H;
  const tiles = map.tiles;
  const noise = new Float32Array(N);
  const pollution = new Float32Array(N);

  // Build industry lookup by ID if available
  let industryById = null;
  if (state.industries && state.industries.length > 0) {
    industryById = new Map();
    for (const ind of state.industries) industryById.set(ind.id, ind);
  }

  // If no explicit carCounts provided, combine live car positions with traffic load EMA
  let liveCars = null;
  const tr = state.traffic;
  if (!carCounts && tr && Array.isArray(tr.cars) && tr.cars.length > 0) {
    liveCars = new Float32Array(N);
    for (const c of tr.cars) {
      const idx = c.path && c.path[c.i];
      if (idx >= 0 && idx < N) liveCars[idx] += 1;
    }
  }
  const trafficLoad = tr && tr.load ? tr.load : null;
  const trafficJam = tr && tr.jam ? tr.jam : null;

  // Pass 1: radiate noise & pollution from sources
  for (let y = 0; y < H; y++) {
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
        radiate(noise, W, H, x, y, roadNoise, isHighway ? 4 : 3);

        // Congested or heavy-traffic roads emit exhaust pollution
        const roadPoll = Math.min(35, cars * 5) + (jam >= 0.25 ? jam * 28 : 0) + (isHighway ? 6 : 0);
        if (roadPoll > 0) {
          radiate(pollution, W, H, x, y, roadPoll, 3);
        }
      }

      if (t.rail) {
        radiate(noise, W, H, x, y, 26, 3);
      }

      if (isAirport(t)) {
        radiate(noise, W, H, x, y, 60, 5);
        radiate(pollution, W, H, x, y, 18, 4);
      }

      if (t.building && t.building.type === 'industry') {
        const poll = industryPollution(t, industryById);
        if (poll > 0) {
          radiate(pollution, W, H, x, y, poll, 5);
          radiate(noise, W, H, x, y, poll * 0.35, 3);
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
            radiateSigned(noise, W, H, cx, cy, spec.noiseDelta, 3 + extent);
          }
          if (spec.pollutionDelta) {
            radiateSigned(pollution, W, H, cx, cy, spec.pollutionDelta, 4 + extent);
          }
        }
      }
    }
  }

  // Pass 2: damping by trees, water (noise), and trees/parks (pollution), then clamp 0..100
  let maxNoise = 0;
  let maxPollution = 0;

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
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

      // Check immediate 8-neighborhood for vegetative/water buffering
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

      const nVal = Math.max(0, Math.min(100, noise[idx] * (1 - noiseDamp)));
      const pVal = Math.max(0, Math.min(100, pollution[idx] * (1 - pollDamp)));
      noise[idx] = nVal;
      pollution[idx] = pVal;
      if (nVal > maxNoise) maxNoise = nVal;
      if (pVal > maxPollution) maxPollution = pVal;
    }
  }

  return { width: W, height: H, noise, pollution, maxNoise, maxPollution };
}

/**
 * Evaluate average noise and pollution for a town and derive its deterministic growth multiplier
 * clamped to [0.65, 1.10].
 * @param {object} state
 * @param {object} town
 * @param {{width:number,height:number,noise:Float32Array,pollution:Float32Array}|null} [envMap=null]
 * @returns {{avgNoise:number,avgPollution:number,growthMultiplier:number}}
 */
export function getTownEnvironmentReport(state, town, envMap = null) {
  const env = envMap || computeEnvironmentMap(state);
  if (!town || !env || env.width === 0 || env.height === 0) {
    return { avgNoise: 0, avgPollution: 0, growthMultiplier: 1.0 };
  }

  const W = env.width;
  const H = env.height;
  let noiseSum = 0;
  let pollSum = 0;
  let count = 0;

  if (Array.isArray(town.houses) && town.houses.length > 0) {
    for (const h of town.houses) {
      if (h.x >= 0 && h.y >= 0 && h.x < W && h.y < H) {
        const idx = h.y * W + h.x;
        noiseSum += env.noise[idx] || 0;
        pollSum += env.pollution[idx] || 0;
        count++;
      }
    }
  }

  // Fallback to town center radius if town has no recorded houses
  if (count === 0 && typeof town.x === 'number' && typeof town.y === 'number') {
    const radius = 4;
    const y0 = Math.max(0, town.y - radius);
    const y1 = Math.min(H - 1, town.y + radius);
    const x0 = Math.max(0, town.x - radius);
    const x1 = Math.min(W - 1, town.x + radius);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (Math.abs(x - town.x) + Math.abs(y - town.y) > radius) continue;
        const idx = y * W + x;
        noiseSum += env.noise[idx] || 0;
        pollSum += env.pollution[idx] || 0;
        count++;
      }
    }
  }

  const avgNoise = count > 0 ? Math.round((noiseSum / count) * 100) / 100 : 0;
  const avgPollution = count > 0 ? Math.round((pollSum / count) * 100) / 100 : 0;

  // Weighted environmental stress (0..1): pollution weighs slightly heavier than noise
  const stress = (avgNoise * 0.45 + avgPollution * 0.55) / 100;
  const rawMultiplier = 1.10 - stress * 0.65;
  const growthMultiplier = Math.max(0.65, Math.min(1.10, Math.round(rawMultiplier * 1000) / 1000));

  return { avgNoise, avgPollution, growthMultiplier };
}
