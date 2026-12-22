/**
 * Realistic Wilderness Map Generation & 10,000-Year Jungle-to-Agriculture Loop.
 *
 * 100% pure deterministic simulation module: ZERO DOM, ZERO Math.random, ZERO circular imports.
 * - Blankets ~74% of non-water land in untamed jungle/forest (zero pre-built industries)
 * - Places sparse, realistic geological veins (<= 6% of land, hidden until surveyed)
 * - Starts with a single ~40-person Neolithic settlement in a small clearing
 * - Requires clearing jungle (taking real time) -> converting to agriculture (Food) ->
 *   growing population before heavy industrialization unlocks.
 */
import { ERA_START_YEAR } from '../../config/progression/eraTable.js';
import { clearTreesInFootprint } from '../civ/economy/civTrees.js';
import {
  WILDERNESS_MAP_CONFIG,
  historyEraForYear,
  formatHistoryYear,
} from '../../config/progression/history10k.js';
import { allocId, manhattan } from '../core/state.js';
import { consumeSettlementDeliveries } from '../industry/campaignIndustries.js';
import { creditGood, installHistory10kViews } from '../company/campaignEconomy.js';

/** Deterministic integer hash in [0, 0xffffffff]. */
function hash3(x, y, seed) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

/** Smooth bilinear value noise in [0,1]. */
function valueNoise(fx, fy, seed) {
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const v = (ix, iy) => hash3(ix, iy, seed) / 4294967295;
  const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
  const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

function isWater(tile) {
  return !tile || tile.terrain === 'water' || tile.terrain === 'river' || tile.terrain === 'canal';
}

/** Lazily initialize `state.history10k` tracking the 10,000-year clock, clearing jobs, and agriculture. */
export function ensureHistory10kState(state) {
  if (!state) return null;
  if (!state.history10k) {
    state.history10k = {
      enabled: true,
      historicalYear: -8000,
      eraId: 'neolithic_wilderness',
      clearingJobs: [], // { x, y, daysLeft, totalDays }
      farmTiles: 0,
      clearedTiles: 0,
      foodProducedPerMonth: 0,
      foodDemandPerMonth: 0,
      foodRatio: 1,
      industrializationUnlocked: false,
    };
  }
  installHistory10kViews(state);
  return state.history10k;
}

/**
 * Transform `state.map` into a realistic untamed wilderness:
 * - Zero pre-built industries or roads
 * - 1 small starting settlement (~40 people) in a river-valley clearing
 * - ~72-78% of non-water land covered in dense jungle/forest
 * - Only ~3-5.5% of non-water land holds sparse, realistic, unsurveyed mineral veins (<= 6% cap)
 */
export function generateWildernessMap(state, seed = 10000, opts = {}) {
  const preserve = !!(opts && opts.preserveIndustries === true);
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles) || !(map.width > 0) || !(map.height > 0)) {
    return { ok: false, landTiles: 0, jungleTiles: 0, depositTiles: 0 };
  }

  const W = map.width | 0;
  const H = map.height | 0;
  const tiles = map.tiles;
  const s = (Number(seed) || 10000) | 0;

  // 1. Strip all pre-built industries, roads, rails, buildings, and extra towns
  // preserveIndustries (opt-in open-world mode): keep generated industries, towns, roads and rails untouched.
  if (!preserve) {
    state.industries = [];
    state.stations = [];
    state.depots = [];
    state.vehicles = [];
  }
  // Stone Age purity: no modern power plants, electric lines, pipes or city/supply buildings may survive the wipe.
  for (const k of (preserve ? [] : ['utilityLinks', 'cityBuildings', 'supplyBuildings', 'objects', 'signs'])) {
    if (Array.isArray(state[k])) state[k] = [];
  }
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (!t) continue;
    if (preserve) {
      t.deposit = null;
      if ('farmland' in t) delete t.farmland;
      if ('cleared' in t) delete t.cleared;
      if ('wilderness' in t) delete t.wilderness;
      continue;
    }
    t.building = null;
    t.road = 0;
    t.rail = 0;
    t.owner = null;
    t.deposit = null;
    if ('roadType' in t) t.roadType = null;
    if ('roadLanes' in t) delete t.roadLanes;
    if ('highway' in t) delete t.highway;
    if ('townId' in t) t.townId = null;
    if ('industry' in t) t.industry = null;
    if ('industryId' in t) t.industryId = null;
    if ('farmland' in t) delete t.farmland;
    if ('cleared' in t) delete t.cleared;
    if ('wilderness' in t) delete t.wilderness;
  }

  // 2. Pick a fertile flat starting tile near the map center (preferring proximity to water)
  const cx = Math.floor(W / 2);
  const cy = Math.floor(H / 2);
  let startX = cx;
  let startY = cy;
  let bestScore = Infinity;
  for (let y = 4; y < H - 4; y++) {
    for (let x = 4; x < W - 4; x++) {
      const t = tiles[y * W + x];
      if (isWater(t)) continue;
      const distCenter = Math.abs(x - cx) + Math.abs(y - cy);
      // Prefer lower elevation (river valley) near center
      const score = distCenter + (t.height || 0) * 6;
      if (score < bestScore) {
        bestScore = score;
        startX = x;
        startY = y;
      }
    }
  }

  // 3. Clustered woodland patches over open plains (multi-scale value noise, quantile-calibrated coverage)
  let landTiles = 0;
  let jungleTiles = 0;
  const clearR = WILDERNESS_MAP_CONFIG.startingClearingRadius;
  const noise = new Float32Array(W * H);
  const cand = [];
  // 2-3 guaranteed starter groves just outside the clearing so villagers have wood at once
  const groves = [];
  for (let g = 0; g < 3; g++) {
    const ang = (hash3(g, 7, s ^ 0x77) % 628) / 100;
    const r = clearR + 1 + (g % 3);
    groves.push({ x: Math.round(startX + Math.cos(ang + g * 2.1) * r), y: Math.round(startY + Math.sin(ang + g * 2.1) * r) });
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = tiles[y * W + x];
      if (isWater(t)) continue;
      landTiles++;
      const hVal = hash3(x, y, s ^ 0x1357);
      t.fertility = Math.max(40, Math.min(100, 88 - (t.height || 0) * 8 + ((hVal % 25) - 12)));
      if (manhattan(x, y, startX, startY) <= clearR) {
        t.terrain = 'grass'; t.trees = 0; t.wilderness = false; t.cleared = true;
        continue;
      }
      noise[y * W + x] = 0.55 * valueNoise(x / 16, y / 16, s ^ 0x2468) + 0.3 * valueNoise(x / 6, y / 6, s ^ 0x9753) + 0.15 * valueNoise(x / 2.5, y / 2.5, s ^ 0x4242);
      cand.push(noise[y * W + x]);
    }
  }
  cand.sort((p, q) => p - q);
  const target = WILDERNESS_MAP_CONFIG.jungleCoverageTarget;
  const cut = cand.length ? cand[Math.min(cand.length - 1, Math.floor(cand.length * (1 - target)))] : 1;
  const core = cand.length ? cand[Math.min(cand.length - 1, Math.floor(cand.length * (1 - target * 0.5)))] : 1;
  // Open-world mode: 2-tile open meadow margin around every non-forestry industry and every town/house.
  let keepMask = null;
  if (preserve) {
    keepMask = new Uint8Array(W * H);
    const mark = (x0, y0, w, h, m) => {
      for (let yy = y0 - m; yy < y0 + h + m; yy++) for (let xx = x0 - m; xx < x0 + w + m; xx++) {
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) keepMask[yy * W + xx] = 1;
      }
    };
    for (const ind of state.industries || []) {
      if (ind.typeId === 'forest' || ind.typeId === 'lumber_mill') mark(ind.x, ind.y, ind.w || 1, ind.h || 1, 0);
      else mark(ind.x, ind.y, ind.w || 1, ind.h || 1, 2);
    }
    for (const town of state.towns || []) mark(town.x, town.y, 1, 1, 4);
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (t && (t.townId || t.house || (t.building && t.building.type !== 'industry'))) mark(i % W, (i / W) | 0, 1, 1, 2);
      else if (t && t.building) keepMask[i] = 1;
    }
  }
  const bufferOf = (t) => !!(t.industry || t.industryId || t.townId || t.house || t.road || t.rail || t.station);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = tiles[y * W + x];
      if (isWater(t) || t.cleared) continue;
      let forest = noise[y * W + x] >= cut || groves.some((g) => Math.abs(g.x - x) + Math.abs(g.y - y) <= 2);
      if (forest && (bufferOf(t) || (keepMask && keepMask[y * W + x]))) forest = false;
      if (forest) {
        t.terrain = 'forest';
        const fine = hash3(x, y, s ^ 0x9753);
        t.trees = noise[y * W + x] >= core ? 2 + (fine % 2) : 1 + (fine % 2);
        t.wilderness = true;
        jungleTiles++;
      } else {
        t.terrain = ((t.height || 0) >= 6 && !(keepMask && keepMask[y * W + x])) ? 'rock' : 'grass';
        t.trees = 0;
        t.wilderness = false;
      }
    }
  }

  // 4. Place SPARSE, realistic, unsurveyed geological mineral veins (hard-capped <= 6% of land)
  const maxDepositTiles = Math.max(8, Math.floor(landTiles * (WILDERNESS_MAP_CONFIG.depositCoverageCap - 0.01)));
  const mineralTypes = ['stone', 'coal', 'iron', 'oil'];
  let depositTiles = 0;

  // Deterministic vein clusters away from the starting clearing
  const clustersPerType = Math.max(2, Math.min(4, Math.floor(W / 28)));
  for (let ti = 0; ti < mineralTypes.length && depositTiles < maxDepositTiles; ti++) {
    const depType = mineralTypes[ti];
    for (let c = 0; c < clustersPerType && depositTiles < maxDepositTiles; c++) {
      const ch = hash3(ti * 31 + c, c * 17 + ti, s ^ 0x55aa);
      const vx = 4 + (ch % Math.max(1, W - 8));
      const vy = 4 + ((ch >>> 10) % Math.max(1, H - 8));
      if (manhattan(vx, vy, startX, startY) < clearR + 6) continue;

      const veinRadius = 2 + (ch % 2); // compact 2-3 tile veins
      for (let dy = -veinRadius; dy <= veinRadius && depositTiles < maxDepositTiles; dy++) {
        for (let dx = -veinRadius; dx <= veinRadius && depositTiles < maxDepositTiles; dx++) {
          if (dx * dx + dy * dy > veinRadius * veinRadius) continue;
          const nx = vx + dx;
          const ny = vy + dy;
          if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
          const nt = tiles[ny * W + nx];
          if (isWater(nt) || nt.deposit) continue;
          const dist = Math.hypot(dx, dy);
          const richness = Math.max(30, Math.min(98, Math.round(92 - dist * 18)));
          nt.deposit = { type: depType, richness, surveyed: false };
          depositTiles++;
        }
      }
    }
  }

  // 5. Create 1 small Neolithic starting settlement (aggregate population pool, no sprites)
  const startTown = {
    id: allocId(state),
    name: 'First Valley',
    x: startX,
    y: startY,
    population: WILDERNESS_MAP_CONFIG.startingPopulation,
    houses: 1,
    rating: 60,
    happiness: 65,
    isCapital: true,
    // the statistics counters simulation/city/towns.js gives every town
    passengersLastMonth: 0, passengersTransported: 0, goodsDelivered: 0, growthCounter: 0,
    mailLastMonth: 0, passengersThisMonth: 0, transportedThisMonth: 0, mailThisMonth: 0,
    goodsThisMonth: 0, deliveredPassThisMonth: 0,
  };
  state.towns = preserve ? [...(state.towns || []), startTown] : [startTown];

  const h10 = ensureHistory10kState(state);
  h10.historicalYear = -8000;
  h10.eraId = historyEraForYear(-8000).id;
  h10.clearingJobs = [];
  h10.farmTiles = 0;
  h10.clearedTiles = 0;

  return {
    ok: true,
    startTile: { x: startX, y: startY },
    landTiles,
    jungleTiles,
    jungleShare: landTiles > 0 ? jungleTiles / landTiles : 0,
    depositTiles,
    depositShare: landTiles > 0 ? depositTiles / landTiles : 0,
  };
}

/**
 * Queue a timed jungle-clearing job on tile (x, y). Clearing takes `jungleClearDays` days.
 */
export function queueJungleClear(state, x, y) {
  const map = state && state.map;
  if (!map || x < 0 || y < 0 || x >= map.width || y >= map.height) {
    return { ok: false, error: 'Out of bounds' };
  }
  const tile = map.tiles[y * map.width + x];
  if (!tile || isWater(tile)) return { ok: false, error: 'Cannot clear water' };
  if (tile.terrain !== 'forest' && !tile.wilderness) return { ok: false, error: 'Tile is already cleared' };

  const h10 = ensureHistory10kState(state);
  if (h10.clearingJobs.some((j) => j.x === x && j.y === y)) {
    return { ok: false, error: 'Clearing already in progress' };
  }
  const totalDays = WILDERNESS_MAP_CONFIG.jungleClearDays;
  const job = { x, y, daysLeft: totalDays, totalDays };
  h10.clearingJobs.push(job);
  return { ok: true, job };
}

/**
 * Advance active timed jungle-clearing jobs by `days` (default 1 day).
 * Completed jobs convert dense forest/jungle into cleared arable land and yield timber.
 */
export function tickWildernessClearing(state, days = 1) {
  const h10 = state && state.history10k;
  const map = state && state.map;
  if (!h10 || !map || !Array.isArray(h10.clearingJobs) || !h10.clearingJobs.length) return 0;

  let completed = 0;
  const remaining = [];
  for (const job of h10.clearingJobs) {
    job.daysLeft -= Math.max(0, Number(days) || 0);
    if (job.daysLeft <= 0) {
      const tile = map.tiles[job.y * map.width + job.x];
      if (tile && !isWater(tile)) {
        clearTreesInFootprint(state, job.x, job.y, 1, 1);
        tile.terrain = 'grass';
        tile.trees = 0;
        tile.wilderness = false;
        tile.cleared = true;
        h10.clearedTiles = (h10.clearedTiles || 0) + 1;
        creditGood(state, 'wood', WILDERNESS_MAP_CONFIG.jungleClearTimberYield);
        completed++;
      }
    } else {
      remaining.push(job);
    }
  }
  h10.clearingJobs = remaining;
  return completed;
}

/**
 * Convert a cleared fertile tile into agricultural farmland producing monthly Food.
 */
export function convertClearedToFarm(state, x, y) {
  const map = state && state.map;
  if (!map || x < 0 || y < 0 || x >= map.width || y >= map.height) {
    return { ok: false, error: 'Out of bounds' };
  }
  const tile = map.tiles[y * map.width + x];
  if (!tile || isWater(tile)) return { ok: false, error: 'Cannot farm water' };
  if (tile.terrain === 'forest' || tile.wilderness) {
    return { ok: false, error: 'Must clear jungle before converting land to agriculture' };
  }
  if (tile.farmland) return { ok: false, error: 'Already cultivated farmland' };

  const fertility = Number.isFinite(tile.fertility) ? tile.fertility : 70;
  const outputFoodPerMonth = Math.round(12 * (fertility / 70));
  tile.farmland = {
    fertility,
    outputFoodPerMonth,
    plantedTick: state.tick || 0,
  };
  tile.building = { type: 'field', farmland: true };

  const h10 = ensureHistory10kState(state);
  h10.farmTiles = (h10.farmTiles || 0) + 1;
  return { ok: true, farmland: tile.farmland };
}

/**
 * Monthly agriculture & population growth step for 10,000-year history mode:
 * - Sums Food output across cultivated farmland tiles
 * - Compares against total settlement food demand (0.35 food/person/month)
 * - Surplus food grows population; food deficit stalls growth
 */
export function tickAgricultureAndPopulation(state) {
  const h10 = ensureHistory10kState(state);
  const map = state && state.map;
  if (!h10 || !map) return null;

  let farmTiles = 0;
  let foodProduced = consumeSettlementDeliveries(state); // food carried to the settlement by carts/trains
  for (let i = 0; i < map.tiles.length; i++) {
    const f = map.tiles[i]?.farmland;
    if (f) {
      farmTiles++;
      foodProduced += f.outputFoodPerMonth || 10;
    }
  }

  let totalPop = 0;
  for (const t of state.towns || []) totalPop += t.population || 0;

  const foodDemand = Math.max(1, totalPop * 0.35);
  const foodRatio = foodProduced / foodDemand;

  // Grow population only when agriculture produces a real food surplus
  if (foodRatio >= 1.0 && Array.isArray(state.towns) && state.towns.length > 0) {
    const growthRate = Math.min(0.08, 0.015 + (foodRatio - 1.0) * 0.03);
    for (const town of state.towns) {
      const gain = Math.max(1, Math.round((town.population || 40) * growthRate));
      town.population = (town.population || 40) + gain;
    }
    totalPop = state.towns.reduce((s, t) => s + (t.population || 0), 0);
  }

  h10.farmTiles = farmTiles;
  h10.foodProducedPerMonth = foodProduced;
  h10.foodDemandPerMonth = Math.round(foodDemand);
  h10.foodRatio = Number(foodRatio.toFixed(2));
  h10.industrializationUnlocked = canIndustrialize(state).allowed;

  return {
    farmTiles,
    foodProduced,
    foodDemand: Math.round(foodDemand),
    foodRatio: h10.foodRatio,
    totalPop,
    industrializationUnlocked: h10.industrializationUnlocked,
  };
}

/**
 * Historical industrialization gate:
 * You cannot jump straight to heavy industry on Day 1 — you must first clear jungle,
 * build agriculture, sustain a food surplus, and grow your population.
 */
export function canIndustrialize(state) {
  const gate = WILDERNESS_MAP_CONFIG.industrializationGate;
  const h10 = state && state.history10k;
  const totalPop = (state?.towns || []).reduce((s, t) => s + (t.population || 0), 0);
  const farmTiles = h10 ? (h10.farmTiles || 0) : 0;
  const foodRatio = h10 ? (h10.foodRatio || 0) : 0;

  const missing = [];
  if (farmTiles < gate.minFarmTiles) missing.push(`Farmland: ${farmTiles}/${gate.minFarmTiles} tiles`);
  if (foodRatio < gate.minFoodRatio) missing.push(`Food surplus: ${Math.round(foodRatio * 100)}% / 100%`);
  if (totalPop < gate.minPopulation) missing.push(`Population: ${totalPop}/${gate.minPopulation}`);

  return { allowed: missing.length === 0, missing, farmTiles, foodRatio, totalPop };
}

/**
 * Advance the 10,000-year historical clock by 1 game year (paced by the active epoch).
 */
export function advanceHistoryYear(state) {
  const h10 = ensureHistory10kState(state);
  const era = historyEraForYear(h10.historicalYear);
  // Never step over the start of a canonical era (eraTable.js): coarse 200-yr steps would skip Maritime.
  let nextYear = h10.historicalYear + era.yearsPerGameYear;
  for (const start of ERA_START_YEAR) {
    if (start > h10.historicalYear && start < nextYear) { nextYear = start; break; }
  }
  h10.historicalYear = nextYear;
  const nextEra = historyEraForYear(h10.historicalYear);
  h10.eraId = nextEra.id;
  return {
    year: h10.historicalYear,
    label: formatHistoryYear(h10.historicalYear),
    era: nextEra,
  };
}
