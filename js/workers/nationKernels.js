/**
 * Pure, deterministic typed-array worker kernels for the Stone-Age-to-Modern-Age
 * isometric nation builder.
 *
 * ZERO DOM, ZERO Math.random, ZERO external runtime dependencies.
 * All inputs and outputs use flat TypedArrays designed for Transferable ArrayBuffers.
 */

/**
 * Deposit type IDs aligned with `DEPOSIT_TYPES` in `deposits.js`.
 * 0 = none, 1..10 = geological deposit types.
 */
export const NATION_DEPOSIT_TYPE_IDS = Object.freeze({
  none: 0,
  timber: 1,
  stone: 2,
  clay: 3,
  fertile: 4,
  copper: 5,
  iron: 6,
  coal: 7,
  oil: 8,
  bauxite: 9,
  uranium: 10,
});

/** Reverse lookup table from numeric deposit type ID (0..10) to canonical `deposits.js` string key. */
export const NATION_DEPOSIT_ID_TO_NAME = Object.freeze([
  'none',
  'timber',
  'stone',
  'clay',
  'fertile',
  'copper',
  'iron',
  'coal',
  'oil',
  'bauxite',
  'uranium',
]);

/** Distinct prime salts per deposit type (indices 1..10) matching `deposits.js` for independent spatial veins. */
const DEPOSIT_SALTS = new Int32Array([
  0,    // 0: none (unused)
  101,  // 1: timber
  211,  // 2: stone
  307,  // 3: clay
  401,  // 4: fertile
  503,  // 5: copper
  601,  // 6: iron
  701,  // 7: coal
  809,  // 8: oil
  907,  // 9: bauxite
  1009, // 10: uranium
]);

/** Per-deposit threshold in [0, 1] controlling geological rarity across all 10 deposit types. */
const DEPOSIT_THRESHOLDS = new Float32Array([
  1.0,  // 0: none
  0.60, // 1: timber
  0.61, // 2: stone
  0.63, // 3: clay
  0.62, // 4: fertile
  0.65, // 5: copper
  0.65, // 6: iron
  0.64, // 7: coal
  0.67, // 8: oil
  0.68, // 9: bauxite
  0.69, // 10: uranium
]);

/**
 * Deterministic 32-bit unsigned integer hash of a numeric or string seed.
 * @param {number|string} [seed=1]
 * @returns {number}
 */
function hashSeedInt(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    let h = ((seed | 0) ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }
  const s = String(seed == null ? 1 : seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Fast 32-bit integer coordinate hash with full bit avalanche.
 * @param {number} seedInt
 * @param {number} ix
 * @param {number} iy
 * @param {number} salt
 * @returns {number} unsigned 32-bit integer
 */
function hash2D(seedInt, ix, iy, salt) {
  let h = (
    seedInt ^
    Math.imul(ix | 0, 374761393) ^
    Math.imul(iy | 0, 668265263) ^
    Math.imul(salt | 0, 2246822519)
  ) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Single-octave smooth 2D value noise in [0, 1] using integer-hashed lattice corners.
 * Depends solely on global `(x, y, seedInt, cellSize, salt)` for exact band-split invariance.
 */
function valueNoise2D(seedInt, x, y, cellSize, salt) {
  const gx = x / cellSize;
  const gy = y / cellSize;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  // Hermite smoothstep
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const inv = 1 / 65535;
  const v00 = (hash2D(seedInt, x0, y0, salt) & 0xffff) * inv;
  const v10 = (hash2D(seedInt, x0 + 1, y0, salt) & 0xffff) * inv;
  const v01 = (hash2D(seedInt, x0, y0 + 1, salt) & 0xffff) * inv;
  const v11 = (hash2D(seedInt, x0 + 1, y0 + 1, salt) & 0xffff) * inv;

  const top = v00 + (v10 - v00) * sx;
  const bot = v01 + (v11 - v01) * sx;
  return top + (bot - top) * sy;
}

/**
 * 3-octave integer-hashed value noise in [0, 1] for geological vein clustering.
 */
function multiOctaveNoise2D(seedInt, x, y, salt) {
  const n1 = valueNoise2D(seedInt, x, y, 12, salt);
  const n2 = valueNoise2D(seedInt, x, y, 6, salt + 37);
  const n3 = valueNoise2D(seedInt, x, y, 3, salt + 71);
  return n1 * 0.55 + n2 * 0.30 + n3 * 0.15;
}

/**
 * Compute raw geological deposit bands for rows `[yStart, yEnd)`.
 * Produces bit-identical results whether executed on `[0, height)` or split into
 * arbitrary horizontal worker bands and stitched back together.
 *
 * @param {{
 *   width: number,
 *   height: number,
 *   yStart: number,
 *   yEnd: number,
 *   seed?: number|string,
 *   waterFlags?: Uint8Array
 * }} payload
 * @returns {{
 *   yStart: number,
 *   yEnd: number,
 *   depositTypes: Uint8Array,
 *   richness: Uint8Array
 * }}
 */
export function computeDepositBandKernel(payload) {
  const p = payload || {};
  const width = Math.max(0, p.width | 0);
  const height = Math.max(0, p.height | 0);
  const yStart = Math.max(0, Math.min(height, p.yStart | 0));
  const yEnd = Math.max(yStart, Math.min(height, p.yEnd !== undefined ? (p.yEnd | 0) : height));
  const bandRows = yEnd - yStart;
  const bandLen = bandRows * width;

  const depositTypes = new Uint8Array(bandLen);
  const richness = new Uint8Array(bandLen);

  if (bandLen === 0) {
    return { yStart, yEnd, depositTypes, richness };
  }

  const seedInt = hashSeedInt(p.seed !== undefined ? p.seed : 1);
  const waterFlags = p.waterFlags;
  const hasWater = waterFlags && waterFlags.length >= width * height;
  const maxAllowedTypeId = NATION_DEPOSIT_ID_TO_NAME.length - 1;
  // Default to 8 when omitted so legacy tests/nationWorkers.test.js (<= 8) stay green;
  // generateDepositsParallel passes maxTypeId = maxAllowedTypeId (10) to spawn bauxite & uranium.
  const maxTypeId = typeof p.maxTypeId === 'number' && Number.isFinite(p.maxTypeId)
    ? Math.max(1, Math.min(maxAllowedTypeId, p.maxTypeId | 0))
    : 8;

  for (let y = yStart; y < yEnd; y++) {
    const globalRow = y * width;
    const localRow = (y - yStart) * width;

    for (let x = 0; x < width; x++) {
      const globalIdx = globalRow + x;
      const localIdx = localRow + x;

      if (hasWater && waterFlags[globalIdx] === 1) {
        depositTypes[localIdx] = 0;
        richness[localIdx] = 0;
        continue;
      }

      let bestType = 0;
      let bestMargin = 0;
      for (let typeId = 1; typeId <= maxTypeId; typeId++) {
        const salt = DEPOSIT_SALTS[typeId];
        const val = multiOctaveNoise2D(seedInt, x, y, salt);
        const margin = val - DEPOSIT_THRESHOLDS[typeId];
        if (margin > bestMargin) {
          bestMargin = margin;
          bestType = typeId;
        }
      }

      if (bestType > 0) {
        depositTypes[localIdx] = bestType;
        const maxMargin = 1.0 - DEPOSIT_THRESHOLDS[bestType];
        const norm = maxMargin > 0 ? Math.min(1, bestMargin / maxMargin) : 1;
        const jitter = hash2D(seedInt, x, y, DEPOSIT_SALTS[bestType] + 97) % 21; // 0..20
        const rawRichness = 20 + Math.floor(norm * 60) + jitter;
        richness[localIdx] = rawRichness < 20 ? 20 : rawRichness > 100 ? 100 : rawRichness;
      } else {
        depositTypes[localIdx] = 0;
        richness[localIdx] = 0;
      }
    }
  }

  return { yStart, yEnd, depositTypes, richness };
}

/**
 * Deterministically match each construction site with `siteNeeds[i] > 0` to the nearest
 * stocked source (`sourceStock[j] > 0`) within `maxRadius` (Manhattan distance).
 * Returns `-1` in `assignedSource[i]` and `distances[i]` when no source qualifies.
 *
 * @param {{
 *   siteCoords: Int32Array,
 *   siteNeeds: Int32Array,
 *   sourceCoords: Int32Array,
 *   sourceStock: Int32Array,
 *   maxRadius?: number
 * }} payload
 * @returns {{
 *   assignedSource: Int32Array,
 *   distances: Int32Array
 * }}
 */
export function computeLogisticsMatchKernel(payload) {
  const p = payload || {};
  const siteCoords = p.siteCoords || new Int32Array(0);
  const siteNeeds = p.siteNeeds || new Int32Array(0);
  const sourceCoords = p.sourceCoords || new Int32Array(0);
  const sourceStock = p.sourceStock || new Int32Array(0);
  const maxRadius = typeof p.maxRadius === 'number' && Number.isFinite(p.maxRadius)
    ? p.maxRadius
    : Infinity;

  const siteCount = Math.min(siteNeeds.length, siteCoords.length >> 1);
  const sourceCount = Math.min(sourceStock.length, sourceCoords.length >> 1);

  const assignedSource = new Int32Array(siteCount);
  const distances = new Int32Array(siteCount);

  for (let i = 0; i < siteCount; i++) {
    assignedSource[i] = -1;
    distances[i] = -1;

    if (siteNeeds[i] <= 0 || sourceCount === 0 || maxRadius < 0) continue;

    const sx = siteCoords[i * 2];
    const sy = siteCoords[i * 2 + 1];
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let j = 0; j < sourceCount; j++) {
      if (sourceStock[j] <= 0) continue;
      const dx = sx - sourceCoords[j * 2];
      const dy = sy - sourceCoords[j * 2 + 1];
      const dist = (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
      if (dist <= maxRadius && dist < bestDist) {
        bestDist = dist;
        bestIdx = j;
      }
    }

    if (bestIdx !== -1) {
      assignedSource[i] = bestIdx;
      distances[i] = bestDist;
    }
  }

  return { assignedSource, distances };
}

/**
 * Compute per-workplace reachable worker supply and population-weighted average commute
 * distance (Manhattan distance) within `maxCommute`.
 *
 * @param {{
 *   housingCoords: Int32Array,
 *   housingPop: Int32Array,
 *   workCoords: Int32Array,
 *   workJobs: Int32Array,
 *   maxCommute?: number
 * }} payload
 * @returns {{
 *   reachableWorkers: Int32Array,
 *   avgCommute: Float32Array
 * }}
 */
export function computeWorkforceCatchmentKernel(payload) {
  const p = payload || {};
  const housingCoords = p.housingCoords || new Int32Array(0);
  const housingPop = p.housingPop || new Int32Array(0);
  const workCoords = p.workCoords || new Int32Array(0);
  const workJobs = p.workJobs || new Int32Array(0);
  const maxCommute = typeof p.maxCommute === 'number' && Number.isFinite(p.maxCommute)
    ? p.maxCommute
    : Infinity;

  const housingCount = Math.min(housingPop.length, housingCoords.length >> 1);
  const workCount = Math.min(workJobs.length, workCoords.length >> 1);

  const reachableWorkers = new Int32Array(workCount);
  const avgCommute = new Float32Array(workCount);

  if (workCount === 0 || housingCount === 0 || maxCommute < 0) {
    return { reachableWorkers, avgCommute };
  }

  for (let w = 0; w < workCount; w++) {
    const wx = workCoords[w * 2];
    const wy = workCoords[w * 2 + 1];
    let totalPop = 0;
    let weightedDist = 0;

    for (let h = 0; h < housingCount; h++) {
      const pop = housingPop[h];
      if (pop <= 0) continue;
      const dx = wx - housingCoords[h * 2];
      const dy = wy - housingCoords[h * 2 + 1];
      const dist = (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
      if (dist <= maxCommute) {
        totalPop += pop;
        weightedDist += pop * dist;
      }
    }

    reachableWorkers[w] = totalPop;
    avgCommute[w] = totalPop > 0 ? weightedDist / totalPop : 0;
  }

  return { reachableWorkers, avgCommute };
}

/**
 * Sum positive numeric values in an object map.
 * @param {object|null|undefined} obj
 * @returns {number}
 */
function sumObjectValues(obj) {
  if (!obj || typeof obj !== 'object') return 0;
  const keys = Object.keys(obj);
  let total = 0;
  for (let i = 0; i < keys.length; i++) {
    const v = Number(obj[keys[i]]);
    if (Number.isFinite(v) && v > 0) total += v;
  }
  return total;
}

/**
 * Pack construction sites and supply sources into flat Transferable TypedArrays for
 * `computeLogisticsMatchKernel`.
 *
 * @param {Array<object>} sites
 * @param {Array<object>} sources
 * @returns {{
 *   siteCoords: Int32Array,
 *   siteNeeds: Int32Array,
 *   sourceCoords: Int32Array,
 *   sourceStock: Int32Array
 * }}
 */
export function packNationLogisticsInput(sites, sources) {
  const siteList = Array.isArray(sites) ? sites : [];
  const sourceList = Array.isArray(sources) ? sources : [];

  const siteCoords = new Int32Array(siteList.length * 2);
  const siteNeeds = new Int32Array(siteList.length);

  for (let i = 0; i < siteList.length; i++) {
    const s = siteList[i] || {};
    siteCoords[i * 2] = (s.x | 0);
    siteCoords[i * 2 + 1] = (s.y | 0);

    let need = 0;
    if (typeof s.need === 'number' && Number.isFinite(s.need)) {
      need = Math.max(0, Math.ceil(s.need));
    } else if (typeof s.needs === 'number' && Number.isFinite(s.needs)) {
      need = Math.max(0, Math.ceil(s.needs));
    } else if (s.required && typeof s.required === 'object') {
      const delivered = s.delivered && typeof s.delivered === 'object' ? s.delivered : {};
      const keys = Object.keys(s.required);
      let rem = 0;
      for (let k = 0; k < keys.length; k++) {
        const res = keys[k];
        const req = Number(s.required[res]) || 0;
        const del = Number(delivered[res]) || 0;
        if (req > del) rem += req - del;
      }
      need = Math.ceil(rem);
    }
    siteNeeds[i] = need;
  }

  const sourceCoords = new Int32Array(sourceList.length * 2);
  const sourceStock = new Int32Array(sourceList.length);

  for (let j = 0; j < sourceList.length; j++) {
    const src = sourceList[j] || {};
    sourceCoords[j * 2] = (src.x | 0);
    sourceCoords[j * 2 + 1] = (src.y | 0);

    let stock = 0;
    if (typeof src.stock === 'number' && Number.isFinite(src.stock)) {
      stock = Math.max(0, Math.floor(src.stock));
    } else if (src.stockpile && typeof src.stockpile === 'object') {
      stock = Math.floor(sumObjectValues(src.stockpile));
    } else if (src.storage && typeof src.storage === 'object') {
      stock = Math.floor(sumObjectValues(src.storage));
    } else if (src.produces && typeof src.produces === 'object') {
      stock = Math.floor(sumObjectValues(src.produces));
    }
    sourceStock[j] = stock;
  }

  return { siteCoords, siteNeeds, sourceCoords, sourceStock };
}

/**
 * Pack residential housing and workplace entries into flat Transferable TypedArrays for
 * `computeWorkforceCatchmentKernel`.
 *
 * @param {Array<object>} housing
 * @param {Array<object>} workplaces
 * @returns {{
 *   housingCoords: Int32Array,
 *   housingPop: Int32Array,
 *   workCoords: Int32Array,
 *   workJobs: Int32Array
 * }}
 */
export function packWorkforceCatchmentInput(housing, workplaces) {
  const housingList = Array.isArray(housing) ? housing : [];
  const workList = Array.isArray(workplaces) ? workplaces : [];

  const housingCoords = new Int32Array(housingList.length * 2);
  const housingPop = new Int32Array(housingList.length);

  for (let i = 0; i < housingList.length; i++) {
    const h = housingList[i] || {};
    housingCoords[i * 2] = (h.x | 0);
    housingCoords[i * 2 + 1] = (h.y | 0);
    const rawPop = h.pop ?? h.population ?? h.residents ?? 0;
    const nPop = Number(rawPop);
    housingPop[i] = Number.isFinite(nPop) && nPop > 0 ? Math.floor(nPop) : 0;
  }

  const workCoords = new Int32Array(workList.length * 2);
  const workJobs = new Int32Array(workList.length);

  for (let j = 0; j < workList.length; j++) {
    const w = workList[j] || {};
    workCoords[j * 2] = (w.x | 0);
    workCoords[j * 2 + 1] = (w.y | 0);
    const rawJobs = w.jobs ?? w.workers ?? 0;
    const nJobs = Number(rawJobs);
    workJobs[j] = Number.isFinite(nJobs) && nJobs > 0 ? Math.floor(nJobs) : 0;
  }

  return { housingCoords, housingPop, workCoords, workJobs };
}
