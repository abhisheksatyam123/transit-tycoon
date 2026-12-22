/**
 * Terraform commands (OpenTTD terraform_cmd.cpp / tree_cmd.cpp, OpenLoco Terraform/*).
 *
 * Height model: one integer height per tile (0..7), which is the tile's N corner (see renderer/terrain/heights.js).
 * A "corner" raise/lower therefore moves the tile's own height by one level. Neighbour rule: every pair of
 * 8-adjacent tiles differs by at most 1 level after the change. Changes cascade to neighbours (raise pulls
 * low neighbours up to h-1, lower pushes high neighbours down to h+1). The command is refused when a changed
 * tile is water, carries a structure/track, or touches water; when a height would leave 0..7; or when the
 * cascade would have to modify such a tile. Level sets a rectangle to the start tile's height. Plant trees
 * turns clear grass into forest (the tree terrain; demolish clears it again).
 *
 * estimateTerraform is pure (no mutation) and shared by the command and the UI preview.
 */
import { clearTreesInFootprint, plantTreeAt } from '../civ/economy/civTrees.js';
import { tropicZonesReset, isArctic, isToyland, isTropic } from './climate.js';
import { COSTS } from '../../config/transport/costs.js';
import { constructionTotal } from '../company/prices.js';
import { spend } from '../company/economy.js';
import { ERR, checkMoney, coordsOk, objectError, clearingCost, clearTerrain } from '../transport/build/trackRules.js';
import { cornerSlopeOk, markAreaDirty } from './map.js';
import { getSetting } from '../core/settings.js';
import { demolishRefusal, applyDemolishPenalty } from '../city/townAuthority.js';
import { magicBulldozer } from '../company/cheatFlags.js';
import { findTown } from '../core/state.js';
import { maxStep } from './steep.js';
import { DIRS, OPPOSITE } from '../core/constants.js';
import { companyById } from '../core/owner.js';

const MIN_HEIGHT = 0;
export const MAX_HEIGHT = 7;
const TERRAFORM_OPS = ['raise', 'lower', 'level', 'plant', 'hill', 'dig'];
/** Mountain brush radius range (OpenLoco LowerRaiseLandMountain). */
export const MOUNTAIN_RADIUS_MAX = 5;

/** Tree-planting modes (OpenTTD tree_gui.cpp PM_NORMAL / PM_FOREST_SM / PM_FOREST_LG). */
export const PLANT_MODES = ['normal', 'forestSmall', 'forestLarge'];
/** OpenTTD DoPlantForest: radius and tree count per forest group. */
export const FOREST_GROUP = { forestSmall: { radius: 5, count: 5 }, forestLarge: { radius: 12, count: 12 } };

/**
 * Tree species the renderer can draw in the game's climate (OpenGFX tree rows): temperate and toyland 9,
 * sub-arctic 8, sub-tropical 4 (rainforest and cactus rows are picked by zone and ignore the index).
 * @param {object} state
 */
export function treeSpeciesCount(state) {
  if (isArctic(state)) return 8;
  if (isToyland(state)) return 9;
  if (isTropic(state)) return 4;
  return 9;
}

/** Deterministic 0..2^32 mix of tile coordinates and a group number (no RNG: estimate == commit). */
function scatterHash(x, y, k) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Forest group around (cx,cy): ports OTTD tree_cmd.cpp PlaceTreeGroupAroundTile (radius 5/count 5 small,
 * 12/12 large). Each of `count` attempts picks an offset by the OTTD quasi-normal distribution (sum of
 * 4 bytes scaled to radius), so plants cluster near the clicked tile; exactly one tree per attempt, no
 * neighbour halo. Deterministic in (cx,cy,k) so estimate == commit.
 * @returns {{x:number,y:number}[]} candidate tiles (may repeat; the caller dedupes and checks terrain)
 */
export function forestCandidates(map, cx, cy, mode) {
  const { radius, count } = FOREST_GROUP[mode] || FOREST_GROUP.forestSmall;
  const out = [];
  for (let k = 0; k < count; k++) {
    const h = scatterHash(cx, cy, k);
    const byte = (s) => (h >>> s) & 0xff;
    const mkcoord = () => ((byte(0) + byte(8) + byte(16) + byte(24)) * radius / 512 | 0) - radius;
    const x = cx + mkcoord(), y = cy + mkcoord();
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
    out.push({ x, y });
  }
  return out;
}

const NB8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

/** Error messages for terraform commands. */
export const TERRA_ERR = {
  water: 'Cannot terraform water: sea and lakes stay as they are',
  edge: 'Next to water: shore cannot be changed',
  structure: 'Tile occupied by a building',
  max: 'Maximum height reached',
  min: 'Minimum height reached',
  nothing: 'Nothing to change here',
  steep: 'Too much terrain would change',
  slope: 'Track or road would not fit the new slope',
  trackBridge: 'Bridge above: track under it cannot change',
  tunnel: 'Tunnel below: its ground cannot change',
  canal: 'Canals, locks and aqueducts cannot be terraformed',
  bigHouse: 'Large building: demolish it first',
};

/** True for an ordinary one-tile town house: terraform clears it and bills the demolition (OpenLoco TileManager clear). */
function clearableHouse(t) {
  return !!(t.building && t.building.type === 'house' && !t.building.size && !t.rail && !t.road && !t.tram);
}

/** Max water surface height among 8-adjacent water tiles, or -Infinity when no 8-neighbour is water. */
function adjacentMaxWaterH(map, x, y) {
  let maxW = -Infinity;
  for (const [dx, dy] of NB8) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const nb = map.tiles[ny * map.width + nx];
    if (nb.terrain === 'water') {
      const wh = nb.waterH ?? nb.height ?? 0;
      if (wh > maxW) maxW = wh;
    }
  }
  return maxW;
}

/**
 * Why a tile may not change height ('' when it may). With autoslope on, rail/road tiles are not blocked
 * here: they are validated afterwards against the slope rule (see trackSlopeOk).
 * When allowShoreLand is true, land tiles adjacent to water are permitted (caller enforces >= adjacentMaxWaterH + 1);
 * water tiles themselves are never mutable.
 */
/** True when a land tile carries rail/road that directly enters an adjacent water-bridge deck tile. */
function isWaterBridgeHead(map, x, y, t) {
  if (!t.rail && !t.road) return false;
  for (const layer of ['rail', 'road']) {
    if (!t[layer]) continue;
    for (const d of DIRS) {
      if (!(t[layer] & d.bit)) continue;
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const nt = map.tiles[ny * map.width + nx];
      if (nt && nt.terrain === 'water' && (nt[layer] & OPPOSITE[d.bit])) return true;
    }
  }
  return false;
}

function blockReason(map, x, y, autoslope, allowShoreLand = false) {
  const t = map.tiles[y * map.width + x];
  if (t.canal || t.lock || t.aqueduct) return TERRA_ERR.canal;
  if (t.terrain === 'water') return TERRA_ERR.water;
  if (objectError(t)) return objectError(t);
  if (t.building && t.building.type === 'house' && t.building.size) return TERRA_ERR.bigHouse;
  if (t.building && !clearableHouse(t)) return TERRA_ERR.structure;
  if (t.tunnel || t.tunnelPortal || t.playerTunnel) return TERRA_ERR.tunnel;
  if (t.bridgeDeck !== undefined || t.playerBridge) return 'Bridge above: its ground cannot change';
  if (isWaterBridgeHead(map, x, y, t)) return TERRA_ERR.trackBridge;
  if (t.rail || t.road || t.tram) {
    if (!autoslope || t.owner === 'rival' || t.overBridge) return t.overBridge ? TERRA_ERR.trackBridge : ERR.track;
  }
  if (!allowShoreLand) {
    for (const [dx, dy] of NB8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      if (map.tiles[ny * map.width + nx].terrain === 'water') return TERRA_ERR.edge;
    }
  }
  return '';
}

/**
 * Autoslope check: every rail/road tile whose corner block contains a changed vertex must sit on a valid
 * slope after the change (same rule as rivers: flat or a straight single-step incline, cornerSlopeOk).
 * Corners outside the map clamp to the edge tile, as the renderer draws them.
 * @param {Map<number,number>} cur changed tiles (idx -> planned height)
 * @param {(i:number)=>number} get planned height of any tile
 */
function trackSlopesOk(map, cur, get) {
  const W = map.width, H = map.height, tiles = map.tiles;
  const hAt = (x, y) => get(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x)));
  const seen = new Set();
  for (const i of cur.keys()) {
    const a = i % W, b = Math.floor(i / W);
    for (const [x, y] of [[a, b], [a - 1, b], [a, b - 1], [a - 1, b - 1]]) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const j = y * W + x;
      if (seen.has(j)) continue;
      seen.add(j);
      const t = tiles[j];
      if (!t.rail && !t.road && !t.tram) continue;
      if (!cornerSlopeOk([hAt(x, y), hAt(x + 1, y), hAt(x + 1, y + 1), hAt(x, y + 1)])) return false;
    }
  }
  return true;
}

/**
 * Plan a terraform operation without mutating state.
 * @returns {{ok:true, changes:object[], raw:number, area:object}|{ok:false,error:string}}
 */
function evaluate(state, op, rect, opts = {}) {
  const map = state.map, W = map.width, tiles = map.tiles;
  if (!TERRAFORM_OPS.includes(op)) return { ok: false, error: 'Unknown operation' };
  let effRect = rect;
  if (!effRect && op === 'level' && Array.isArray(opts.tiles) && opts.tiles.length > 0 && opts.tiles[0]) {
    const t0 = opts.tiles[0];
    effRect = { x0: t0.x, y0: t0.y, x1: t0.x, y1: t0.y };
  }
  if (!effRect || !coordsOk(map, effRect.x0, effRect.y0, effRect.x1, effRect.y1)) return { ok: false, error: ERR.bounds };
  const xa = Math.min(effRect.x0, effRect.x1), xb = Math.max(effRect.x0, effRect.x1);
  const ya = Math.min(effRect.y0, effRect.y1), yb = Math.max(effRect.y0, effRect.y1);
  const area = { x0: xa, y0: ya, x1: xb, y1: yb };
  if (op === 'plant') {
    const tree = opts.tree;
    if (tree !== undefined && !(Number.isInteger(tree) && tree >= 0 && tree < treeSpeciesCount(state))) {
      return { ok: false, error: 'Unknown tree type' };
    }
    const mode = opts.mode || 'normal';
    if (mode !== 'normal' && !FOREST_GROUP[mode]) return { ok: false, error: 'Unknown planting mode' };
    // H6 density: fraction of plantable tiles kept (1 = all); deterministic per tile so estimate == commit
    const density = opts.density ?? 1;
    if (typeof density !== 'number' || !(density > 0 && density <= 1)) return { ok: false, error: 'Bad density' };
    const plantable = (x, y) => {
      const t = tiles[y * W + x];
      return t.terrain === 'grass' && !t.building && !t.rail && !t.road;
    };
    const changes = [];
    const seen = new Set();
    const add = (x, y) => {
      const i = y * W + x;
      if (seen.has(i) || !plantable(x, y)) return;
      if (density < 1 && scatterHash(x, y, 0x6a09e667) / 4294967296 >= density) return;
      seen.add(i);
      const c = { i, x, y, terrain: 'forest' };
      if (tree !== undefined) c.tree = tree;
      changes.push(c);
    };
    if (mode === 'normal') {
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) add(x, y);
      area.x0 = xa; area.y0 = ya; area.x1 = xb; area.y1 = yb;
    } else {
      // forest modes plant around the clicked (start) tile only; the drag rectangle is not used
      const cx = effRect.x0, cy = effRect.y0;
      for (const c of forestCandidates(map, cx, cy, mode)) add(c.x, c.y);
      if (!changes.length) return { ok: false, error: TERRA_ERR.nothing };
      area.x0 = Math.min(...changes.map((c) => c.x)); area.x1 = Math.max(...changes.map((c) => c.x));
      area.y0 = Math.min(...changes.map((c) => c.y)); area.y1 = Math.max(...changes.map((c) => c.y));
    }
    if (!changes.length) return { ok: false, error: TERRA_ERR.nothing };
    return { ok: true, changes, raw: changes.length * COSTS.plantTree, area };
  }
  const startH = tiles[effRect.y0 * W + effRect.x0].height;
  const heightCap = getSetting(state, 'mapHeightLimit') ?? MAX_HEIGHT; // construction.map_height_limit (default = MAX_HEIGHT)
  const allowShoreLand = opts.allowShoreLand === true;
  // rect tiles are pinned to their target height; every other tile relaxes toward the neighbour rule.
  // Level with opts.tiles + opts.height pins just those tiles (e.g. the ground under a Circle road, simulation/transport/road/levelRoad.js)
  const pinned = new Map(); // idx -> target height
  const pin = (x, y, v) => {
    const h = tiles[y * W + x].height;
    // the cap only refuses RAISING a tile above it; lowering (or levelling down) is always allowed
    if (v > h && v > heightCap) return TERRA_ERR.max;
    if (v < MIN_HEIGHT) return TERRA_ERR.min;
    pinned.set(y * W + x, v);
    return '';
  };
  if (op === 'hill' || op === 'dig') {
    // mountain brush: only the centre tile (rect.x0,y0) moves r levels; the neighbour cascade shapes the slope (r tiles wide)
    const r = opts.radius ?? 1;
    if (!Number.isInteger(r) || r < 1 || r > MOUNTAIN_RADIUS_MAX) return { ok: false, error: 'Bad mountain radius' };
    const h = tiles[effRect.y0 * W + effRect.x0].height;
    const v = op === 'hill' ? Math.min(h + r, Math.max(heightCap, h)) : Math.max(h - r, MIN_HEIGHT);
    const e = pin(effRect.x0, effRect.y0, v);
    if (e) return { ok: false, error: e };
    area.x0 = area.x1 = effRect.x0; area.y0 = area.y1 = effRect.y0;
  } else if (op === 'level' && Array.isArray(opts.tiles)) {
    const v = opts.height;
    if (!Number.isInteger(v) || v < MIN_HEIGHT || v > MAX_HEIGHT) return { ok: false, error: 'Bad level height' };
    for (const c of opts.tiles) {
      if (!c || !coordsOk(map, c.x, c.y, c.x, c.y)) return { ok: false, error: ERR.bounds };
      const e = pin(c.x, c.y, v);
      if (e) return { ok: false, error: e };
    }
  } else {
    // OpenLoco RaiseLand/LowerLand area rule: over a multi-tile rectangle only the lowest tiles rise / the highest sink
    const multi = xa !== xb || ya !== yb;
    let ext = op === 'raise' ? Infinity : -Infinity;
    if (multi && (op === 'raise' || op === 'lower')) {
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
        const h = tiles[y * W + x].height;
        ext = op === 'raise' ? Math.min(ext, h) : Math.max(ext, h);
      }
    }
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const h = tiles[y * W + x].height;
      if (multi && (op === 'raise' || op === 'lower') && h !== ext) continue;
      const e = pin(x, y, op === 'raise' ? h + 1 : op === 'lower' ? h - 1 : startH);
      if (e) return { ok: false, error: e };
    }
  }
  const cur = new Map(); // idx -> planned height (changed tiles only)
  for (const [i, v] of pinned) if (v !== tiles[i].height) cur.set(i, v);
  if (!cur.size) return { ok: false, error: TERRA_ERR.nothing };
  const get = (i) => (cur.has(i) ? cur.get(i) : tiles[i].height);
  const autoslope = !!getSetting(state, 'autoslope');
  const blocked = new Map(); // idx -> block reason ('' = modifiable), cached
  const reasonOf = (i) => {
    if (!blocked.has(i)) blocked.set(i, blockReason(map, i % W, Math.floor(i / W), autoslope, allowShoreLand));
    return blocked.get(i);
  };
  const shoreMin = new Map(); // idx -> minimum allowed height when allowShoreLand is true
  const minShoreHeight = (i) => {
    if (!allowShoreLand) return -Infinity;
    if (!shoreMin.has(i)) {
      const mw = adjacentMaxWaterH(map, i % W, Math.floor(i / W));
      shoreMin.set(i, mw === -Infinity ? -Infinity : mw + 1);
    }
    return shoreMin.get(i);
  };
  let skipped = 0;
  for (const i of [...cur.keys()]) {
    let e = reasonOf(i);
    if (!e && allowShoreLand && cur.get(i) < minShoreHeight(i)) e = TERRA_ERR.edge;
    if (!e) continue;
    if (!opts.skipBlocked) return { ok: false, error: e };
    cur.delete(i); pinned.delete(i); skipped++; // skipBlocked: leave this tile unchanged
  }
  if (!cur.size) return { ok: false, error: TERRA_ERR.nothing, skipped };
  // worklist: neighbours of changed tiles; each step clamps a free tile into [max(nb)-1, min(nb)+1]
  const queue = [];
  const inQueue = new Set();
  const enqueueAround = (i) => {
    const x = i % W, y = Math.floor(i / W);
    for (const [dx, dy] of NB8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= map.height) continue;
      const j = ny * W + nx;
      if (allowShoreLand && tiles[j].terrain === 'water') continue;
      if (pinned.has(j) || inQueue.has(j)) continue;
      inQueue.add(j); queue.push(j);
    }
  };
  for (const i of [...cur.keys()]) enqueueAround(i);
  let steps = 0;
  const limit = 64 * map.width * map.height + 1000;
  const step = maxStep(); // 1 level, or 2 with the steepLand feature (steep.js)
  while (queue.length) {
    const j = queue.shift();
    inQueue.delete(j);
    if (++steps > limit) return { ok: false, error: TERRA_ERR.steep };
    const x = j % W, y = Math.floor(j / W);
    const v = get(j);
    // a free tile already above the cap may be pulled down (never capped from below); it is never raised above the cap
    let lo = MIN_HEIGHT, hi = Math.max(heightCap, v);
    for (const [dx, dy] of NB8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= map.height) continue;
      const nj = ny * W + nx;
      if (allowShoreLand && tiles[nj].terrain === 'water') continue;
      const g = get(nj);
      if (g - step > lo) lo = g - step;
      if (g + step < hi) hi = g + step;
    }
    const nv = v < lo ? lo : v > hi ? hi : v;
    if (nv === v) continue;
    let e = reasonOf(j);
    if (!e && allowShoreLand && nv < minShoreHeight(j)) e = TERRA_ERR.edge;
    if (e) return { ok: false, error: e };
    cur.set(j, nv);
    enqueueAround(j);
  }
  // every changed tile must satisfy the rule against all its neighbours (blocked ones included)
  for (const i of cur.keys()) {
    const x = i % W, y = Math.floor(i / W), v = get(i);
    // final check (not per step: the worklist may raise a tile transiently): no tile ends raised above the cap
    if (v > tiles[i].height && v > heightCap) return { ok: false, error: TERRA_ERR.max };
    if (allowShoreLand && v < minShoreHeight(i)) return { ok: false, error: TERRA_ERR.edge };
    for (const [dx, dy] of NB8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= map.height) continue;
      const nj = ny * W + nx;
      if (allowShoreLand && tiles[nj].terrain === 'water') continue;
      if (Math.abs(get(nj) - v) > step) return { ok: false, error: TERRA_ERR.steep };
    }
  }
  if (autoslope && !trackSlopesOk(map, cur, get)) return { ok: false, error: TERRA_ERR.slope };
  const changes = [];
  const jobs = [];
  let raw = 0;
  for (const [i, v] of cur) {
    const from = tiles[i].height;
    if (v === from) continue;
    const x = i % W, y = Math.floor(i / W), t = tiles[i];
    const c = { i, x, y, from, to: v };
    if (clearableHouse(t)) { c.clear = 'house'; raw += COSTS.demolishHouse; jobs.push({ x, y, kind: 'house' }); }
    else if (t.terrain === 'forest') { c.clear = 'forest'; raw += clearingCost(t); jobs.push({ x, y, kind: 'clear' }); }
    changes.push(c);
    raw += Math.abs(v - from) * COSTS.terraformStep;
    area.x0 = Math.min(area.x0, x); area.x1 = Math.max(area.x1, x);
    area.y0 = Math.min(area.y0, y); area.y1 = Math.max(area.y1, y);
  }
  if (!changes.length) return { ok: false, error: TERRA_ERR.nothing, skipped };
  if (jobs.length && !state.editor && !magicBulldozer(state)) {
    const refused = demolishRefusal(state, jobs);
    if (refused) return { ok: false, error: refused };
  }
  return { ok: true, changes, raw, area, jobs, skipped };
}

/** Planned changes for a terraform op (pure): {ok, changes:[{x,y,...}], raw, area} or {ok:false,error}. */
export function planTerraform(state, op, rect, opts) {
  return evaluate(state, op, rect, opts);
}

/**
 * Pure cost/validity estimate (also used by the drag preview).
 * @param {object} state
 * @param {'raise'|'lower'|'level'|'plant'} op
 * @param {{x0:number,y0:number,x1:number,y1:number}} rect start tile (x0,y0) and end tile (x1,y1)
 * @returns {{ok:boolean, cost:number, tiles:number, error:string|null}}
 */
export function estimateTerraform(state, op, rect, opts = {}) {
  const p = evaluate(state, op, rect, opts);
  if (!p.ok) return { ok: false, cost: 0, tiles: 0, error: p.error, skipped: p.skipped || 0 };
  const cost = constructionTotal(state, p.raw);
  const payee = companyById(state, opts && opts.owner != null ? opts.owner : null) || state.company;
  const money = checkMoney(state, cost, payee);
  if (money) return { ok: false, cost, tiles: p.changes.length, error: money.error, skipped: p.skipped || 0 };
  return { ok: true, cost, tiles: p.changes.length, error: null, skipped: p.skipped || 0 };
}

/**
 * Apply a terraform operation over a rectangle (or the single tile x0,y0 == x1,y1).
 * @param {{state:object}} ctx
 * @returns {{ok:true,cost:number,tiles:number,area?:object}|{ok:false,error:string}}
 */
export function terraform(ctx, op, rect, opts = {}) {
  const { state } = ctx;
  const p = evaluate(state, op, rect, opts);
  if (!p.ok) return { ok: false, error: p.error, ...(p.skipped ? { skipped: p.skipped } : {}) };
  const cost = constructionTotal(state, p.raw);
  const payee = companyById(state, opts.owner ?? null);
  if (opts.owner != null && !payee) return { ok: false, error: 'Unknown company' };
  const money = checkMoney(state, cost, payee || state.company);
  if (money) return money;
  const skipped = p.skipped || 0;
  if (opts.dryRun) return { ok: true, cost, tiles: p.changes.length, skipped };
  const map = state.map;
  if (p.jobs && p.jobs.length && !state.editor) applyDemolishPenalty(state, p.jobs);
  for (const c of p.changes) {
    const t = map.tiles[c.i];
    if (c.clear === 'house') {
      const town = findTown(state, t.building.townId);
      if (town) town.houses = town.houses.filter((h) => h.x !== c.x || h.y !== c.y);
      t.building = null; t.owner = null;
    } else if (c.clear === 'forest') { clearTreesInFootprint(state, c.x, c.y, 1, 1); clearTerrain(t); }
    if (c.terrain) { t.terrain = c.terrain; if (c.terrain === 'forest') plantTreeAt(state, c.x, c.y); }
    else t.height = c.to;
    if (c.tree !== undefined) t.tree = c.tree; // lazy: only tiles planted with a chosen type carry the field
  }
  markAreaDirty(map, p.area, 1);
  tropicZonesReset(map); // sub-tropical zones depend on heights and water (climate.js)
  spend(payee || state.company, 'construction', state.editor ? 0 : cost);
  return { ok: true, cost, tiles: p.changes.length, area: p.area, skipped };
}
