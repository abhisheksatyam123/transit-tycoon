/**
 * Deterministic deer-herd simulation for the Civ+RTS layer (hunting).
 *
 * Deer are real simulation entities on `state.civGame` (<= 20): herds are seeded
 * at world start from a tile-hash of the map seed, on grass/forest land > 8 tiles
 * from the settlement, then wander/graze and flee from nearby civ units with a
 * tiny per-deer deterministic PRNG. No Math.random / clock reads, so host and
 * guest stay identical; the array is part of the save payload and the checksum.
 * A killed deer becomes a 'food' carcass resource in `state.civResources`.
 *
 * Pure simulation module: zero DOM, zero renderer/UI imports.
 */

import { initCivState, allocCivId } from '../units/civUnits.js';

export const DEER_MAX_COUNT = 20;
export const DEER_DEFAULT_HP = 30;
export const DEER_CARCASS_FOOD = 150;
export const DEER_WALK_SPEED = 0.014; // tiles/tick
export const DEER_FLEE_SPEED = 0.044; // tiles/tick (villager walk is 0.055)
export const DEER_FLEE_RADIUS = 2; // tiles
export const DEER_HERD_COUNT = 4;
/** Huntable campaign cats, one each; seeded separately so deer RNG/counts are untouched. */
export const PREDATOR_SPECIES = Object.freeze(['lion', 'lioness', 'tiger', 'tigress']);

const TAU = Math.PI * 2;
const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea', 'lake']);
const DEER_STATES = new Set(['graze', 'walk', 'flee', 'dead']);

/** Deterministic 2D integer hash -> [0,1). */
function hash01(x, y, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Per-deer deterministic PRNG step (mutates only deer.rng). */
function deerRand(deer) {
  let s = (deer.rng + 0x6d2b79f5) | 0;
  deer.rng = s;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function tileAt(map, x, y) {
  if (!map || !Array.isArray(map.tiles)) return null;
  const W = map.width | 0;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= (map.height | 0)) return null;
  return map.tiles[iy * W + ix] || null;
}

function isPassableLand(map, x, y) {
  if (!map || !Array.isArray(map.tiles) || map.tiles.length === 0) return true;
  const t = tileAt(map, x, y);
  if (!t) return false;
  if (t.isWater || t.water || t.canal) return false;
  const terr = t.terrain;
  if (typeof terr === 'string' && WATER_TERRAINS.has(terr)) return false;
  return terr !== 'rock';
}

function isGrazeTile(map, x, y) {
  if (!map || !Array.isArray(map.tiles) || map.tiles.length === 0) return true;
  const t = tileAt(map, x, y);
  if (!t) return false;
  return (t.terrain === 'grass' || t.terrain === 'forest') && isPassableLand(map, x, y);
}

/** Nearest dry tile centre to (x,y) within `maxR` tiles, or null. */
export function findNearestDryLand(map, x, y, maxR = 12) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best = null;
  let bestD = Infinity;
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const px = cx + dx + 0.5;
        const py = cy + dy + 0.5;
        if (!isPassableLand(map, px, py)) continue;
        const d = (px - x) * (px - x) + (py - y) * (py - y);
        if (d < bestD) {
          bestD = d;
          best = { x: px, y: py };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function mapSeedOf(state) {
  if (Number.isFinite(state?.seed)) return state.seed | 0;
  if (Number.isFinite(state?.rngState)) return state.rngState | 0;
  const w = state?.map?.width | 0;
  const h = state?.map?.height | 0;
  return (Math.imul(w, 2654435761) ^ Math.imul(h, 40503)) | 0;
}

function settlementCenter(state) {
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const cc =
    buildings.find((b) => b && b.typeId === 'civic_center' && b.completed && (Number(b.hp) || 0) > 0) ||
    buildings.find((b) => b && b.typeId === 'civic_center');
  if (cc) return { x: (Number(cc.x) || 0) + (Number(cc.w) || 3) * 0.5, y: (Number(cc.y) || 0) + (Number(cc.h) || 3) * 0.5 };
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const f = factions.find((x) => x && x.isPlayer) || factions[0];
  if (f && Number.isFinite(f.capitalX) && Number.isFinite(f.capitalY)) return { x: f.capitalX, y: f.capitalY };
  const town = Array.isArray(state?.towns) ? state.towns[0] : null;
  if (town && Number.isFinite(town.x) && Number.isFinite(town.y)) return { x: town.x + 1.5, y: town.y + 1.5 };
  const w = Number.isFinite(state?.map?.width) ? state.map.width : 96;
  const h = Number.isFinite(state?.map?.height) ? state.map.height : 96;
  return { x: w * 0.5, y: h * 0.5 };
}

/**
 * Seed the deer herds once (idempotent). Called at world start (bootstrap) and
 * lazily on the first civ tick for worlds that pre-date / bypass bootstrap.
 * @param {object} state
 * @returns {object[]} state.civGame
 */
export function seedCivGame(state) {
  if (!state || typeof state !== 'object') return [];
  if (!Array.isArray(state.civGame)) state.civGame = [];
  if (state.civGameSeeded) return state.civGame;
  if (state.civGame.length > 0) {
    state.civGameSeeded = true;
    return state.civGame;
  }
  state.civGameSeeded = true;
  initCivState(state);
  if (!Array.isArray(state.civGame)) state.civGame = [];

  const map = state.map;
  const W = Number.isFinite(map?.width) ? map.width : 96;
  const H = Number.isFinite(map?.height) ? map.height : 96;
  const seed = mapSeedOf(state);
  const center = settlementCenter(state);
  const centers = [];

  const separated = (x, y) => {
    // Herd centres >10 out, so every deer (<=~1.7 tiles of herd scatter)
    // stays >8 tiles from the settlement centre.
    if (Math.hypot(x - center.x, y - center.y) <= 10) return false;
    for (let i = 0; i < centers.length; i++) {
      if (Math.hypot(x - centers[i].x, y - centers[i].y) <= 9) return false;
    }
    return true;
  };

  for (let herdIdx = 0; herdIdx < DEER_HERD_COUNT; herdIdx++) {
    let placed = null;
    for (let attempt = 0; attempt < 160 && !placed; attempt++) {
      const ang = hash01(herdIdx * 101 + attempt, 911, seed ^ 0x51ab) * TAU;
      const rHash = hash01(attempt, herdIdx * 131 + 17, seed ^ 0x62cd);
      // The first herds sit in the near ring so idle villagers can reach them;
      // later herds roam further out.
      const radius = herdIdx < 2 ? 11 + rHash * 8 : 11 + rHash * 26;
      const tx = Math.floor(center.x + Math.cos(ang) * radius);
      const ty = Math.floor(center.y + Math.sin(ang) * radius);
      if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
      if (!isGrazeTile(map, tx, ty)) continue;
      if (!separated(tx + 0.5, ty + 0.5)) continue;
      placed = { x: tx + 0.5, y: ty + 0.5 };
    }
    if (!placed && Array.isArray(map?.tiles) && map.tiles.length > 0) {
      // Fallback: hashed scan of every graze tile.
      let best = null;
      let bestKey = Infinity;
      for (let ty = 2; ty < H - 2; ty++) {
        for (let tx = 2; tx < W - 2; tx++) {
          if (!isGrazeTile(map, tx, ty) || !separated(tx + 0.5, ty + 0.5)) continue;
          const key = hash01(tx, ty, seed ^ (0x7000 + herdIdx * 977));
          if (key < bestKey) {
            bestKey = key;
            best = { x: tx + 0.5, y: ty + 0.5 };
          }
        }
      }
      placed = best;
    }
    if (!placed) continue;
    centers.push(placed);

    const count = Math.min(5, 3 + Math.floor(hash01(placed.x | 0, placed.y | 0, seed ^ 0x3333) * 3));
    for (let j = 0; j < count && state.civGame.length < DEER_MAX_COUNT; j++) {
      const r1 = hash01(placed.x | 0, (placed.y | 0) + j * 17, seed ^ (0x1000 + herdIdx * 100 + j));
      const r2 = hash01((placed.x | 0) + j * 11, placed.y | 0, seed ^ (0x2000 + herdIdx * 100 + j));
      const r3 = hash01((placed.x | 0) + j * 7, (placed.y | 0) + j * 3, seed ^ (0x3000 + herdIdx * 100 + j));
      const ang = r1 * TAU;
      const rad = 0.2 + r2 * 1.5;
      let x = placed.x + Math.cos(ang) * rad;
      let y = placed.y + Math.sin(ang) * rad;
      if (!isGrazeTile(map, x, y)) {
        x = placed.x;
        y = placed.y;
      }
      const hp = 25 + Math.floor(r3 * 11); // 25..35
      state.civGame.push({
        id: allocCivId(state),
        x,
        y,
        vx: 0,
        vy: 0,
        hp,
        maxHp: hp,
        species: 'deer',
        state: 'graze',
        timer: 60 + Math.floor(r2 * 180),
        homeX: placed.x,
        homeY: placed.y,
        herdId: herdIdx,
        targetX: x,
        targetY: y,
        fleeX: 1,
        fleeY: 0,
        dir: 0,
        screenFace: r3 > 0.5 ? 1 : -1,
        walkDist: 0,
        antlers: r3 > 0.45,
        size: 0.9 + r2 * 0.2,
        seed01: r1,
        rng: ((Math.floor(r3 * 0x7fffffff) ^ Math.imul(j + 1 + herdIdx * 31, 0x9e3779b1)) | 0),
        carcassResourceId: null,
      });
    }
  }
  // Campaign cats: deterministic separate placement (own hash salts, deer loop above untouched).
  // Only on campaign maps with a real tile grid; battle arena sets civGameSeeded (empty) before this runs.
  const hasTiles = Array.isArray(map?.tiles) && map.tiles.length > 0;
  if (hasTiles) {
    const usedCenters = centers.slice();
    for (let pi = 0; pi < PREDATOR_SPECIES.length; pi++) {
      const species = PREDATOR_SPECIES[pi];
      let placed = null;
      for (let attempt = 0; attempt < 200 && !placed; attempt++) {
        const ang = hash01(pi * 271 + attempt, 4711, seed ^ 0x9a11) * TAU;
        const rHash = hash01(attempt, pi * 337 + 23, seed ^ 0x77c3);
        const radius = 14 + rHash * 30;
        const tx = Math.floor(center.x + Math.cos(ang) * radius);
        const ty = Math.floor(center.y + Math.sin(ang) * radius);
        if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) continue;
        if (!isGrazeTile(map, tx, ty)) continue;
        const px = tx + 0.5, py = ty + 0.5;
        if (Math.hypot(px - center.x, py - center.y) <= 10) continue;
        let ok = true;
        for (let u = 0; u < usedCenters.length; u++) {
          if (Math.hypot(px - usedCenters[u].x, py - usedCenters[u].y) <= 6) { ok = false; break; }
        }
        if (!ok) continue;
        placed = { x: px, y: py };
      }
      if (!placed) continue;
      usedCenters.push(placed);
      const r1 = hash01(placed.x | 0, placed.y | 0, seed ^ (0x5100 + pi * 101));
      const r2 = hash01((placed.x | 0) + pi * 13, placed.y | 0, seed ^ (0x5200 + pi * 101));
      const r3 = hash01((placed.x | 0) + pi * 7, (placed.y | 0) + pi * 3, seed ^ (0x5300 + pi * 101));
      const hp = 90 + Math.floor(r3 * 61); // 90..150: tougher than deer, still huntable
      state.civGame.push({
        id: allocCivId(state),
        species,
        x: placed.x, y: placed.y, vx: 0, vy: 0,
        hp, maxHp: hp,
        state: 'graze',
        timer: 120 + Math.floor(r2 * 240),
        homeX: placed.x, homeY: placed.y,
        herdId: 10 + pi,
        targetX: placed.x, targetY: placed.y,
        fleeX: 1, fleeY: 0, dir: 0,
        screenFace: r3 > 0.5 ? 1 : -1,
        walkDist: 0, antlers: false,
        size: 1.15 + r2 * 0.15,
        seed01: r1,
        rng: ((Math.floor(r3 * 0x7fffffff) ^ Math.imul(pi + 11, 0x9e3779b1)) | 0),
        carcassResourceId: null,
      });
    }
  }
  return state.civGame;
}

/** Lazily ensure `state.civGame` exists and is seeded (first civ tick). */
export function ensureCivGame(state) {
  if (!state || typeof state !== 'object') return [];
  if (!Array.isArray(state.civGame)) state.civGame = [];
  if (!state.civGameSeeded) seedCivGame(state);
  return state.civGame;
}

/** Find a deer by id in `state.civGame`. */
export function getCivDeer(state, deerId) {
  const list = state?.civGame;
  if (!Array.isArray(list) || deerId == null) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === deerId) return list[i];
  }
  return null;
}

/**
 * Nearest living deer to `(x, y)` within `maxDist`. With `excludeTargeted`,
 * deer already chased by a civ unit are skipped (auto-hunt spreading).
 */
export function findNearestDeer(state, x, y, maxDist = 18, excludeTargeted = false) {
  const list = state?.civGame;
  if (!Array.isArray(list)) return null;
  const targeted = excludeTargeted && Array.isArray(state?.civUnits)
    ? new Set(state.civUnits.filter((u) => u && u.targetDeerId != null).map((u) => u.targetDeerId))
    : null;
  let best = null;
  let bestD = Number.isFinite(maxDist) ? maxDist : 18;
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (!d || d.state === 'dead' || !(d.hp > 0)) continue;
    if (targeted && targeted.has(d.id)) continue;
    const dist = Math.hypot(d.x - x, d.y - y);
    if (dist <= bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

/**
 * Kill a deer: mark it dead and spawn its food carcass resource node.
 * @returns {object|null} the carcass resource
 */
export function killCivDeer(state, deer) {
  if (!deer || deer.state === 'dead') return null;
  deer.hp = 0;
  deer.state = 'dead';
  deer.timer = 0;
  deer.vx = 0;
  deer.vy = 0;
  if (!Array.isArray(state.civResources)) state.civResources = [];
  if (deer.carcassResourceId != null) {
    const existing = state.civResources.find((r) => r && r.id === deer.carcassResourceId);
    if (existing) return existing;
  }
  const res = {
    id: allocCivId(state),
    type: 'food',
    x: deer.x,
    y: deer.y,
    amount: DEER_CARCASS_FOOD,
    maxAmount: DEER_CARCASS_FOOD,
    kind: 'carcass',
    deerId: deer.id,
  };
  state.civResources.push(res);
  deer.carcassResourceId = res.id;
  if (state.civStats && typeof state.civStats === 'object') {
    state.civStats.deerHunted = (Number(state.civStats.deerHunted) || 0) + 1;
  }
  return res;
}

function moveDeer(state, deer, nx, ny) {
  const dx = nx - deer.x;
  const dy = ny - deer.y;
  const step = Math.hypot(dx, dy);
  if (!(step > 0)) return false;
  deer.x = nx;
  deer.y = ny;
  deer.vx = dx;
  deer.vy = dy;
  deer.walkDist = (Number(deer.walkDist) || 0) + step;
  deer.dir = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  const sx = dx - dy;
  if (Math.abs(sx) > 1e-6) deer.screenFace = sx >= 0 ? 1 : -1;
  return true;
}

function chooseWalkTarget(state, deer) {
  const map = state.map;
  const distHome = Math.hypot(deer.x - deer.homeX, deer.y - deer.homeY);
  const cx = distHome > 4 ? deer.homeX : deer.x;
  const cy = distHome > 4 ? deer.homeY : deer.y;
  for (let attempt = 0; attempt < 6; attempt++) {
    const ang = deerRand(deer) * TAU;
    const rad = 0.4 + deerRand(deer) * 2;
    const tx = cx + Math.cos(ang) * rad;
    const ty = cy + Math.sin(ang) * rad;
    if (!isGrazeTile(map, tx, ty)) continue;
    if (Math.hypot(tx - deer.x, ty - deer.y) < 0.3) continue;
    deer.targetX = tx;
    deer.targetY = ty;
    deer.state = 'walk';
    return true;
  }
  deer.state = 'graze';
  deer.timer = 80 + Math.floor(deerRand(deer) * 160);
  return false;
}

function nearestUnitWithin(state, deer, radius) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  let best = null;
  let bestD2 = radius * radius;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || u.action === 'sleep' || u.insideBuildingId != null || u.embarkedIn != null) continue;
    if (!(u.hp > 0)) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    const dx = deer.x - u.x;
    const dy = deer.y - u.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = u;
    }
  }
  return best;
}

/**
 * Advance all deer one simulation tick: graze/short wander, flee a civ unit
 * within 2 tiles, and retire carcasses whose food is harvested out.
 * @param {object} state
 */
export function tickCivGame(state) {
  const deer = ensureCivGame(state);
  if (deer.length === 0) return;
  const map = state.map;

  for (let i = deer.length - 1; i >= 0; i--) {
    const d = deer[i];
    if (!d || typeof d !== 'object') {
      deer.splice(i, 1);
      continue;
    }
    if (!DEER_STATES.has(d.state)) d.state = !(d.hp > 0) ? 'dead' : 'graze';

    // A canal/water tile carved under a living deer: nudge it onto dry land.
    if (d.state !== 'dead' && d.hp > 0 && !isPassableLand(map, d.x, d.y)) {
      const dry = findNearestDryLand(map, d.x, d.y);
      if (dry) {
        d.x = dry.x;
        d.y = dry.y;
        d.state = 'graze';
        d.timer = 40;
        d.vx = 0;
        d.vy = 0;
      }
    }

    if (d.state === 'dead' || !(d.hp > 0)) {
      d.state = 'dead';
      const res = d.carcassResourceId != null && Array.isArray(state.civResources)
        ? state.civResources.find((r) => r && r.id === d.carcassResourceId) || null
        : null;
      if (!res || !(res.amount > 0.01)) deer.splice(i, 1); // <=0.01: float-epsilon remainder
      continue;
    }

    // Threat scan: flee when any civ unit is within 2 tiles; while fleeing,
    // keep heading away from the nearest unit within 5 tiles.
    const threat = nearestUnitWithin(state, d, d.state === 'flee' ? 5 : DEER_FLEE_RADIUS);
    if (d.species && d.species !== 'deer') {
      if (d.defensiveSwipeTicks > 0) {
        d.defensiveSwipeTicks -= 1;
      } else if (threat && d.state !== 'flee') {
        // Trigger once on first threat (flee entry at <=2 tiles). Expose swipeDir (0-7, toward
        // threat) + swipeFace for the renderer; sim dir/screenFace keep flee semantics this tick.
        d.defensiveSwipeTicks = 18;
        const tdx = threat.x - d.x, tdy = threat.y - d.y;
        d.swipeDir = ((Math.round(Math.atan2(tdy, tdx) / (Math.PI / 4)) % 8) + 8) % 8;
        const tsx = tdx - tdy;
        d.swipeFace = Math.abs(tsx) > 1e-6 ? (tsx >= 0 ? 1 : -1) : d.screenFace;
      }
    }
    if (threat) {
      let dx = d.x - threat.x;
      let dy = d.y - threat.y;
      let len = Math.hypot(dx, dy);
      if (len < 1e-4) {
        dx = -d.fleeX;
        dy = -d.fleeY;
        len = Math.hypot(dx, dy) || 1;
      }
      d.fleeX = dx / len;
      d.fleeY = dy / len;
      if (d.state !== 'flee') {
        d.state = 'flee';
        d.timer = 30 + Math.floor(deerRand(d) * 30);
        d.vx = 0;
        d.vy = 0;
      }
      if (d.state === 'flee') d.timer = Math.max(d.timer, 20);
    }

    if (d.state === 'graze') {
      d.vx = 0;
      d.vy = 0;
      d.timer -= 1;
      if (d.timer <= 0) chooseWalkTarget(state, d);
      continue;
    }

    if (d.state === 'walk') {
      const dx = d.targetX - d.x;
      const dy = d.targetY - d.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= DEER_WALK_SPEED || dist < 0.05) {
        d.x = d.targetX;
        d.y = d.targetY;
        d.vx = 0;
        d.vy = 0;
        d.state = 'graze';
        d.timer = 80 + Math.floor(deerRand(d) * 180);
        continue;
      }
      const nx = d.x + (dx / dist) * DEER_WALK_SPEED;
      const ny = d.y + (dy / dist) * DEER_WALK_SPEED;
      if (!isPassableLand(map, nx, ny)) {
        d.state = 'graze';
        d.timer = 60 + Math.floor(deerRand(d) * 120);
        d.vx = 0;
        d.vy = 0;
        continue;
      }
      moveDeer(state, d, nx, ny);
      continue;
    }

    // Flee: run along the flee heading, deflecting around blocked tiles.
    d.timer -= 1;
    if (d.timer <= 0) {
      d.state = 'graze';
      d.timer = 40 + Math.floor(deerRand(d) * 80);
      d.vx = 0;
      d.vy = 0;
      continue;
    }
    let moved = false;
    const baseAng = Math.atan2(d.fleeY, d.fleeX);
    for (let k = 0; k < 4 && !moved; k++) {
      const ang = baseAng + (k === 0 ? 0 : k === 1 ? Math.PI / 2 : k === 2 ? -Math.PI / 2 : Math.PI);
      const fx = Math.cos(ang);
      const fy = Math.sin(ang);
      const nx = d.x + fx * DEER_FLEE_SPEED;
      const ny = d.y + fy * DEER_FLEE_SPEED;
      if (!isPassableLand(map, nx, ny)) continue;
      d.fleeX = fx;
      d.fleeY = fy;
      moved = moveDeer(state, d, nx, ny);
    }
    if (!moved) {
      d.state = 'graze';
      d.timer = 30 + Math.floor(deerRand(d) * 60);
      d.vx = 0;
      d.vy = 0;
    }
  }
}
