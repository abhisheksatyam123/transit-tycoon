/**
 * Geological Deposits & Blank Frontier Nation Map (Track A).
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO renderer/UI imports.
 */

/**
 * Ordered catalog of geological & natural surface deposit types.
 * `eraMin`: 0 = Stone Age, 1 = Bronze Age, 2 = Iron Age, 3 = Industrial Age, 4 = Modern Age.
 */
export const DEPOSIT_TYPES = [
  {
    id: 'timber',
    name: 'Timber',
    color: '#15803d',
    eraMin: 0,
    resourceId: 'timber',
    extractors: ['timber_camp', 'lumber_mill'],
  },
  {
    id: 'stone',
    name: 'Stone',
    color: '#78716c',
    eraMin: 0,
    resourceId: 'stone',
    extractors: ['stone_quarry', 'flint_quarry', 'gravel_quarry'],
  },
  {
    id: 'clay',
    name: 'Clay',
    color: '#c2410c',
    eraMin: 0,
    resourceId: 'clay',
    extractors: ['clay_pit'],
  },
  {
    id: 'fertile',
    name: 'Fertile Soil',
    color: '#eab308',
    eraMin: 0,
    resourceId: 'crops',
    extractors: ['grain_farm', 'greenhouse_farm'],
  },
  {
    id: 'copper',
    name: 'Copper Ore',
    color: '#b45309',
    eraMin: 1,
    resourceId: 'copper_ore',
    extractors: ['copper_mine'],
  },
  {
    id: 'iron',
    name: 'Iron Ore',
    color: '#8b5a3c',
    eraMin: 2,
    resourceId: 'iron_ore',
    extractors: ['iron_mine'],
  },
  {
    id: 'coal',
    name: 'Coal',
    color: '#334155',
    eraMin: 3,
    resourceId: 'coal',
    extractors: ['coal_mine', 'coal_shaft'],
  },
  {
    id: 'oil',
    name: 'Crude Oil',
    color: '#1e293b',
    eraMin: 3,
    resourceId: 'oil',
    extractors: ['oil_derrick', 'oil_well', 'oil_pumpjack'],
  },
  {
    id: 'bauxite',
    name: 'Bauxite',
    color: '#c26d4a',
    eraMin: 4,
    resourceId: 'bauxite',
    extractors: ['bauxite_mine'],
  },
  {
    id: 'uranium',
    name: 'Uranium Ore',
    color: '#22c55e',
    eraMin: 4,
    resourceId: 'uranium_ore',
    extractors: ['uranium_mine'],
  },
];

/** Lookup map from deposit id -> deposit definition. */
export const DEPOSIT_BY_ID = Object.fromEntries(DEPOSIT_TYPES.map((d) => [d.id, d]));

/** Lookup map from extractor buildingId -> required deposit type id. */
const EXTRACTOR_TO_DEPOSIT = (() => {
  const out = Object.create(null);
  for (let i = 0; i < DEPOSIT_TYPES.length; i++) {
    const dep = DEPOSIT_TYPES[i];
    for (let j = 0; j < dep.extractors.length; j++) {
      out[dep.extractors[j]] = dep.id;
    }
  }
  return out;
})();

/** Distinct integer salts per deposit type for independent spatial clustering. */
const TYPE_SALTS = {
  timber: 101,
  stone: 211,
  clay: 307,
  fertile: 401,
  copper: 503,
  iron: 601,
  coal: 701,
  oil: 809,
  bauxite: 907,
  uranium: 1009,
};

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
 * Pure 32-bit integer coordinate hash.
 * @param {number} seedInt
 * @param {number} x
 * @param {number} y
 * @param {number} salt
 * @returns {number}
 */
function hashCoords(seedInt, x, y, salt) {
  let h = (
    seedInt ^
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(salt | 0, 2246822519)
  ) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** Check if (x, y) is inside map bounds. */
function isInBounds(map, x, y) {
  return (
    !!map &&
    Array.isArray(map.tiles) &&
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height
  );
}

/** True if any 4-neighbour (or diagonal neighbour) of (x, y) is water. */
function hasAdjacentWater(map, x, y) {
  const W = map.width;
  const H = map.height;
  const tiles = map.tiles;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= H) continue;
    const row = ny * W;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= W) continue;
      const nt = tiles[row + nx];
      if (nt && nt.terrain === 'water') return true;
    }
  }
  return false;
}

/**
 * Compute a deterministic affinity score (integer) for placing `typeId` at `(x, y)`.
 * Combines 4x4 geological cluster hashing, tile-level detail hashing, terrain, elevation,
 * and water adjacency.
 */
function scoreDepositCandidate(seedInt, x, y, terrain, height, nearWater, typeId) {
  const salt = TYPE_SALTS[typeId];
  const cluster = hashCoords(seedInt, x >> 2, y >> 2, salt) & 0xff; // 0..255
  const fine = hashCoords(seedInt, x, y, salt + 31) & 0xff; // 0..255
  let score = ((cluster * 166 + fine * 90) >> 8);

  switch (typeId) {
    case 'timber':
      if (terrain === 'forest') score += 95;
      else if (terrain === 'grass' && height <= 3) score += 12;
      else score -= 65;
      break;
    case 'stone':
      if (terrain === 'rock') score += 80;
      else if (height >= 3) score += 45;
      else if (height >= 1 && terrain === 'grass') score -= 10;
      else if (terrain === 'grass') score -= 26;
      else score -= 50;
      break;
    case 'clay':
      if (nearWater && height <= 2) score += 88;
      else if (terrain === 'grass' && height <= 1) score -= 14;
      else score -= 65;
      break;
    case 'fertile':
      if (terrain === 'grass' && height <= 2) score += nearWater ? 72 : 34;
      else if (terrain === 'grass') score -= 18;
      else score -= 80;
      break;
    case 'copper':
      if (terrain === 'rock') score += 55;
      else if (height >= 2) score += 30;
      else if (terrain === 'grass') score -= 24;
      else score -= 55;
      break;
    case 'iron':
      if (terrain === 'rock' && height >= 2) score += 72;
      else if (terrain === 'rock') score += 48;
      else if (height >= 3) score += 38;
      else if (terrain === 'grass') score -= 28;
      else score -= 60;
      break;
    case 'coal':
      if (terrain === 'rock' || (height >= 2 && height <= 5)) score += 42;
      else if (terrain === 'grass' || terrain === 'forest') score -= 22;
      else score -= 50;
      break;
    case 'oil':
      if (terrain === 'desert') score += 62;
      else if (terrain === 'grass' && height <= 1) score -= 18;
      else score -= 58;
      break;
    case 'bauxite':
      if (terrain === 'rock' && height >= 3) score += 60;
      else if (terrain === 'desert' || height >= 2) score += 20;
      else if (terrain === 'grass') score -= 32;
      else score -= 60;
      break;
    case 'uranium':
      if (terrain === 'rock' && height >= 3) score += 68;
      else if (terrain === 'desert' || height >= 2) score += 26;
      else if (terrain === 'grass') score -= 34;
      else score -= 60;
      break;
  }

  return score;
}

/**
 * Deterministically populate `tile.deposit = { type, richness }` (integer richness 20..100)
 * as contiguous radial geological clusters across `map.tiles`, skipping water tiles.
 * On `timber` deposit tiles (and a 1-tile natural forest fringe), sets
 * `tile.terrain = 'forest'` and `tile.trees = Math.max(2, Math.round(richness / 25))`.
 *
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {number|string} [seed=1]
 * @returns {object} map
 */
export function generateDeposits(map, seed = 1, opts = null) {
  // opts.frontier (Nation frontier map): fewer, smaller clusters; later-era types (eraMin >= 2) get one
  // small cluster that prefers hills and sits away from the map centre (where the start tile goes).
  const frontier = !!(opts && opts.frontier);
  if (!map || !Array.isArray(map.tiles)) return map;
  const W = map.width | 0;
  const H = map.height | 0;
  if (W <= 0 || H <= 0) return map;

  const tiles = map.tiles;
  const seedInt = hashSeedInt(seed);

  /** @type {{x:number,y:number,tile:object,terrain:string,height:number,nearWater:boolean}[]} */
  const landTiles = [];

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const tile = tiles[row + x];
      if (!tile) continue;

      // Always reset before assigning so re-seeding is clean and deterministic.
      tile.deposit = null;

      const terrain = tile.terrain || 'grass';
      if (terrain === 'water') continue;

      const height = Number.isFinite(tile.height) ? tile.height : 0;
      const nearWater = hasAdjacentWater(map, x, y);
      landTiles.push({ x, y, tile, terrain, height, nearWater });
    }
  }

  if (landTiles.length === 0) return map;

  const isLargeMap = W >= 32 && H >= 32;
  const baseClusters = isLargeMap
    ? Math.max(1, Math.min(7, Math.round((W * H) / 1400)))
    : Math.max(1, Math.min(2, Math.round((W * H) / 256)));

  /** @type {{x:number,y:number,type:string}[]} */
  const placedCenters = [];
  const sampleCount = Math.min(landTiles.length, 28);

  for (let tIdx = 0; tIdx < DEPOSIT_TYPES.length; tIdx++) {
    const dep = DEPOSIT_TYPES[tIdx];
    const typeId = dep.id;
    const salt = TYPE_SALTS[typeId];
    const isBio = typeId === 'timber' || typeId === 'fertile';
    const late = frontier && dep.eraMin >= 2;
    // frontier: smaller clusters (timber/fertile 2-3, stone-age others 2-3, later era 1-2)
    const minR = late ? 1 : frontier ? 2 : isBio ? 3 : 2;
    const maxR = late ? 2 : frontier ? 3 : isBio ? 4 : 3;
    let clusterCount = isLargeMap && isBio ? baseClusters + 1 : baseClusters;
    if (frontier) {
      if (late) clusterCount = Math.max(1, Math.round(baseClusters / 3));
      else if (typeId === 'timber') clusterCount = Math.max(2, baseClusters - 1);
      else clusterCount = Math.max(1, baseClusters - 2);
    }

    for (let c = 0; c < clusterCount; c++) {
      let bestCand = null;
      let bestScore = -Infinity;

      for (let k = 0; k < sampleCount; k++) {
        const idx = hashCoords(seedInt, c, k, salt + 13) % landTiles.length;
        const cand = landTiles[idx];
        let s = scoreDepositCandidate(
          seedInt,
          cand.x,
          cand.y,
          cand.terrain,
          cand.height,
          cand.nearWater,
          typeId
        );

        if (cand.tile.deposit) s -= 140;

        if (late) {
          if (cand.height >= 3) s += 25;
          if (Math.abs(cand.x - (W - 1) / 2) < W / 4 && Math.abs(cand.y - (H - 1) / 2) < H / 4) s -= 40;
        }

        let minCenterDist = Infinity;
        for (let p = 0; p < placedCenters.length; p++) {
          const pc = placedCenters[p];
          const d = Math.abs(cand.x - pc.x) + Math.abs(cand.y - pc.y);
          if (d < minCenterDist) minCenterDist = d;
        }
        if (minCenterDist < 5) s -= 90;
        else if (minCenterDist < 8) s -= 30;

        if (W >= 8 && H >= 8 && cand.x >= 2 && cand.x < W - 2 && cand.y >= 2 && cand.y < H - 2) {
          s += 15;
        }

        if (s > bestScore) {
          bestScore = s;
          bestCand = cand;
        }
      }

      if (!bestCand) continue;

      const cx = bestCand.x;
      const cy = bestCand.y;
      placedCenters.push({ x: cx, y: cy, type: typeId });

      const rHash = hashCoords(seedInt, cx, cy, salt + 17 + c);
      const R = minR + (rHash % (maxR - minR + 1));
      const peakRichness = 74 + ((rHash >>> 8) % 27); // 74..100

      for (let dy = -R; dy <= R; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= H) continue;
        const row = ny * W;
        for (let dx = -R; dx <= R; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= W) continue;
          const nt = tiles[row + nx];
          if (!nt || nt.terrain === 'water') continue;

          const dist = Math.hypot(dx, dy);
          if (dist > R + 0.35) continue;

          const fine = (hashCoords(seedInt, nx, ny, salt + 53) & 0xff) / 255;
          const normDist = dist / (R + 0.35);
          if (dist > 1.15 && normDist > 0.78 + fine * 0.30) continue;

          const falloff = Math.max(0, 1 - dist / (R + 0.6));
          const jitter = (hashCoords(seedInt, nx, ny, salt + 73) % 15) - 7;
          const rawRichness = Math.round(24 + (peakRichness - 24) * (0.35 + 0.65 * falloff) + jitter);
          const richness = Math.max(20, Math.min(100, rawRichness));

          if (!nt.deposit || (nt.deposit.type === typeId && richness > nt.deposit.richness)) {
            nt.deposit = { type: typeId, richness };
          }
        }
      }
    }
  }

  // Convert timber deposit tiles and a 1-tile natural forest fringe into visible forest tiles.
  /** @type {{x:number,y:number,richness:number}[]} */
  const timberCoords = [];
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const tile = tiles[row + x];
      if (!tile || !tile.deposit || tile.deposit.type !== 'timber') continue;
      tile.terrain = 'forest';
      tile.trees = Math.max(2, Math.round(tile.deposit.richness / 25));
      timberCoords.push({ x, y, richness: tile.deposit.richness });
    }
  }

  for (let i = 0; i < timberCoords.length; i++) {
    const { x, y, richness } = timberCoords[i];
    const fringeTrees = Math.max(2, Math.round((richness * 0.65) / 25));
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= H) continue;
      const row = ny * W;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= W) continue;
        const nt = tiles[row + nx];
        if (!nt || nt.terrain === 'water' || nt.deposit) continue;
        nt.terrain = 'forest';
        nt.trees = Math.max(nt.trees | 0, fringeTrees);
      }
    }
  }

  return map;
}

/**
 * Return the deposit object `{ type, richness }` at `(x, y)`, or `null` if none / out of bounds.
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {number} x
 * @param {number} y
 * @returns {{type:string,richness:number}|null}
 */
export function getDepositAt(map, x, y) {
  if (!isInBounds(map, x, y)) return null;
  const tile = map.tiles[y * map.width + x];
  return tile && tile.deposit ? tile.deposit : null;
}

/**
 * Compute counts and average richness per deposit type across the map.
 * @param {{width:number,height:number,tiles:object[]}} map
 * @returns {Record<string, {count:number, avgRichness:number}>}
 */
export function getDepositStats(map) {
  const accum = {};
  for (let i = 0; i < DEPOSIT_TYPES.length; i++) {
    accum[DEPOSIT_TYPES[i].id] = { count: 0, totalRichness: 0 };
  }

  if (map && Array.isArray(map.tiles)) {
    const tiles = map.tiles;
    for (let i = 0; i < tiles.length; i++) {
      const dep = tiles[i] && tiles[i].deposit;
      if (!dep || !accum[dep.type]) continue;
      accum[dep.type].count += 1;
      accum[dep.type].totalRichness += dep.richness | 0;
    }
  }

  const stats = {};
  for (let i = 0; i < DEPOSIT_TYPES.length; i++) {
    const id = DEPOSIT_TYPES[i].id;
    const entry = accum[id];
    const avgRichness = entry.count > 0
      ? Math.round((entry.totalRichness / entry.count) * 10) / 10
      : 0;
    stats[id] = { count: entry.count, avgRichness };
  }
  return stats;
}

/**
 * Validate placement of a building at `(x, y)` with footprint `w x h`.
 * - For extractor buildings (e.g. `stone_quarry`, `timber_camp`, `clay_pit`, `copper_mine`,
 *   `iron_mine`, `coal_mine`, `oil_derrick`, `bauxite_mine`, `uranium_mine`, `grain_farm`),
 *   requires at least one tile in the footprint to contain a matching geological deposit.
 * - Non-extractor buildings return `{ ok: true }`.
 *
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {string} buildingId
 * @param {number} x
 * @param {number} y
 * @param {number} [w=1]
 * @param {number} [h=1]
 * @returns {{ok:boolean, depositType?:string, richness?:number, error?:string|null}}
 */
export function validateExtractorPlacement(map, buildingId, x, y, w = 1, h = 1) {
  const requiredType = EXTRACTOR_TO_DEPOSIT[buildingId];
  if (!requiredType) return { ok: true };

  const fw = Math.max(1, w | 0);
  const fh = Math.max(1, h | 0);

  if (
    !map ||
    !Array.isArray(map.tiles) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x + fw > map.width ||
    y + fh > map.height
  ) {
    return {
      ok: false,
      depositType: requiredType,
      richness: 0,
      error: `Placement footprint for ${buildingId} is out of map bounds.`,
    };
  }

  let bestRichness = 0;
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const dep = getDepositAt(map, x + dx, y + dy);
      if (dep && dep.type === requiredType && dep.richness > bestRichness) {
        bestRichness = dep.richness;
      }
    }
  }

  if (bestRichness > 0) {
    return {
      ok: true,
      depositType: requiredType,
      richness: bestRichness,
      error: null,
    };
  }

  const spec = DEPOSIT_BY_ID[requiredType];
  return {
    ok: false,
    depositType: requiredType,
    richness: 0,
    error: `${buildingId} requires a ${spec ? spec.name : requiredType} deposit within its footprint.`,
  };
}

/** True if tile at (x, y) is flat relative to its in-bounds 4-neighbours. */
function isFlatTile(map, x, y) {
  const W = map.width;
  const H = map.height;
  const tiles = map.tiles;
  const t = tiles[y * W + x];
  if (!t) return false;
  const h0 = t.height || 0;
  if (x > 0 && (tiles[y * W + (x - 1)]?.height || 0) !== h0) return false;
  if (x + 1 < W && (tiles[y * W + (x + 1)]?.height || 0) !== h0) return false;
  if (y > 0 && (tiles[(y - 1) * W + x]?.height || 0) !== h0) return false;
  if (y + 1 < H && (tiles[(y + 1) * W + x]?.height || 0) !== h0) return false;
  return true;
}

/** Minimum Manhattan distance from (x, y) to any point in `points`, or Infinity if empty. */
function minManhattanDist(x, y, points) {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const d = Math.abs(x - p.x) + Math.abs(y - p.y);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Prepare a blank Frontier Nation map:
 * 1. Clears pre-existing towns, buildings, roads, rail, owners, and zones on `map.tiles`.
 * 2. Generates deterministic geological deposits via `generateDeposits(map, seed)`.
 * 3. Picks a deterministic flat grass tile near both `timber` and `stone` deposits
 *    for the Stone Age starting camp.
 *
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {number|string} [seed=1]
 * @returns {{ok:boolean, startTile:{x:number,y:number}, stats:Record<string,{count:number,avgRichness:number}>}}
 */
export function createFrontierNationMap(map, seed = 1) {
  if (!map || !Array.isArray(map.tiles) || map.width <= 0 || map.height <= 0) {
    return { ok: false, startTile: { x: 0, y: 0 }, stats: getDepositStats(null) };
  }

  const W = map.width | 0;
  const H = map.height | 0;
  const tiles = map.tiles;

  // Clear pre-existing infrastructure, buildings, towns, and zones.
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (!t) continue;
    t.building = null;
    t.road = 0;
    t.rail = 0;
    t.owner = null;
    // natural forest is kept (Nation frontier should look like untouched nature)
    if ('zone' in t) t.zone = null;
    if ('townId' in t) t.townId = null;
    if ('roadType' in t) t.roadType = null;
    if ('railType' in t) t.railType = null;
    if ('signals' in t) t.signals = null;
    if ('bridge' in t) t.bridge = null;
    if ('tunnel' in t) t.tunnel = null;
  }

  if (Array.isArray(map.towns)) map.towns.length = 0;
  if (Array.isArray(map.industries)) map.industries.length = 0;

  // Populate geological deposits deterministically.
  generateDeposits(map, seed, { frontier: true });

  // Collect timber & stone deposit positions.
  const timberPts = [];
  const stonePts = [];
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const dep = tiles[row + x]?.deposit;
      if (!dep) continue;
      if (dep.type === 'timber') timberPts.push({ x, y });
      else if (dep.type === 'stone') stonePts.push({ x, y });
    }
  }

  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  const margin = W >= 6 && H >= 6 ? 1 : 0;

  const pickBestStart = (requireFlat, requireGrass, preferClearOfDeposit) => {
    let bestTile = null;
    let bestRank = Infinity;

    for (let y = margin; y < H - margin; y++) {
      const row = y * W;
      for (let x = margin; x < W - margin; x++) {
        const t = tiles[row + x];
        if (!t || t.terrain === 'water') continue;
        if (requireGrass && t.terrain !== 'grass') continue;
        if (requireFlat && !isFlatTile(map, x, y)) continue;
        if (preferClearOfDeposit && t.deposit) continue;

        const dTimber = timberPts.length ? minManhattanDist(x, y, timberPts) : 0;
        const dStone = stonePts.length ? minManhattanDist(x, y, stonePts) : 0;
        const dCenter = Math.abs(x - cx) + Math.abs(y - cy);

        // Balance proximity to both timber and stone, penalizing lopsided distances,
        // with a gentle center tie-breaker for playable camera framing.
        const rank = (dTimber + dStone) * 10 + Math.max(dTimber, dStone) * 6 + dCenter * 0.1;
        if (rank < bestRank) {
          bestRank = rank;
          bestTile = { x, y };
        }
      }
    }
    return bestTile;
  };

  const startTile =
    pickBestStart(true, true, true) ||
    pickBestStart(true, true, false) ||
    pickBestStart(false, true, false) ||
    pickBestStart(false, false, false) ||
    { x: Math.floor(W / 2), y: Math.floor(H / 2) };

  // Guarantee a starter cluster of each Stone Age resource near the start (deterministic, land only).
  for (const type of ['timber', 'stone', 'clay', 'fertile']) {
    let near = false;
    for (let y = Math.max(0, startTile.y - 10); y <= Math.min(H - 1, startTile.y + 10) && !near; y++) {
      for (let x = Math.max(0, startTile.x - 10); x <= Math.min(W - 1, startTile.x + 10); x++) {
        const d = tiles[y * W + x]?.deposit;
        if (d && d.type === type && Math.abs(x - startTile.x) + Math.abs(y - startTile.y) <= 10) { near = true; break; }
      }
    }
    if (near) continue;
    stampStarterCluster(map, startTile, type);
  }

  const stats = getDepositStats(map);
  return { ok: true, startTile, stats };
}

/** Stamp a small (diamond radius 1) deposit cluster of `type` on the land tile nearest to (sx, sy); timber sits on forest. */
function stampStarterCluster(map, start, type) {
  const W = map.width, H = map.height, tiles = map.tiles;
  let best = null, bestD = Infinity;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = tiles[y * W + x];
      if (!t || t.terrain === 'water' || t.deposit) continue;
      if (type === 'timber' ? t.terrain !== 'forest' && t.terrain !== 'grass' : t.terrain !== 'grass' && t.terrain !== 'rock') continue;
      const d = Math.abs(x - start.x) + Math.abs(y - start.y);
      if (d < bestD) { bestD = d; best = { x, y }; }
    }
  }
  if (!best) return;
  const richness = 60;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 1) continue;
      const nx = best.x + dx, ny = best.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const t = tiles[ny * W + nx];
      if (!t || t.terrain === 'water' || t.deposit) continue;
      t.deposit = { type, richness };
      if (type === 'timber') { t.terrain = 'forest'; t.trees = Math.max(2, Math.round(richness / 25)); }
    }
  }
}

/**
 * Return true when natural resource deposits are unlimited for this state or options object.
 * Natural deposits are unlimited by default and ALWAYS unlimited in Republic Mode
 * (`state.settings.republicMode === true`) — production is gated by tech, workers, utilities,
 * vehicles, and storage rather than mines running dry. Finite depletion is strictly opt-in
 * via `{ infiniteDeposits: false }` when Republic Mode is off.
 *
 * @param {object|null} [stateOrOpts=null]
 * @returns {boolean}
 */
export function isDepositUnlimited(stateOrOpts = null) {
  if (!stateOrOpts || typeof stateOrOpts !== 'object') return true;
  const settings = stateOrOpts.settings && typeof stateOrOpts.settings === 'object'
    ? stateOrOpts.settings
    : stateOrOpts;
  if (settings.republicMode === true) return true;
  if (settings.infiniteDeposits === false) return false;
  return true;
}

/**
 * Extract `amount` units from the geological deposit at `(x, y)`.
 * - When deposits are unlimited (default & always in Republic Mode), the deposit's `richness`
 *   is never reduced and the deposit never depletes.
 * - When finite depletion is explicitly opted in (`infiniteDeposits: false` and `republicMode` off),
 *   reduces `tile.deposit.richness` and clears `tile.deposit` once it reaches 0.
 *
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {number} x
 * @param {number} y
 * @param {number} [amount=1]
 * @param {object|null} [stateOrOpts=null]
 * @returns {{ok:boolean, type:string|null, extracted:number, richness:number, unlimited:boolean, depleted:boolean}}
 */
export function extractFromDeposit(map, x, y, amount = 1, stateOrOpts = null) {
  const unlimited = isDepositUnlimited(stateOrOpts);
  const dep = getDepositAt(map, x, y);
  const req = typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (!dep || req <= 0) {
    return {
      ok: false,
      type: dep ? dep.type : null,
      extracted: 0,
      richness: dep ? dep.richness : 0,
      unlimited,
      depleted: !dep || dep.richness <= 0,
    };
  }

  if (unlimited) {
    return {
      ok: true,
      type: dep.type,
      extracted: req,
      richness: dep.richness,
      unlimited: true,
      depleted: false,
    };
  }

  const taken = Math.min(dep.richness, req);
  dep.richness = Math.max(0, dep.richness - taken);
  const depleted = dep.richness <= 0;
  if (depleted) {
    map.tiles[y * map.width + x].deposit = null;
  }
  return {
    ok: taken > 0,
    type: dep.type,
    extracted: taken,
    richness: dep.richness,
    unlimited: false,
    depleted,
  };
}

/**
 * Return true when no active deposit remains at `(x, y)`.
 * Unlimited deposits (including all deposits in Republic Mode) never report depleted while present.
 *
 * @param {{width:number,height:number,tiles:object[]}} map
 * @param {number} x
 * @param {number} y
 * @param {object|null} [stateOrOpts=null]
 * @returns {boolean}
 */
export function isDepositDepleted(map, x, y, stateOrOpts = null) {
  const dep = getDepositAt(map, x, y);
  if (!dep) return true;
  if (isDepositUnlimited(stateOrOpts)) return false;
  return !(dep.richness > 0);
}
