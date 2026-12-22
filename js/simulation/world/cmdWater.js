/**
 * Raise / lower water (OpenLoco GameCommands/Terraform/RaiseWater.cpp, LowerWater.cpp; SurfaceElement water).
 *
 * Model (optional tile field, absent = sea level 0, so old saves are unchanged):
 *   - sea: terrain 'water' with no `waterH` (never changed here).
 *   - lake: terrain 'water' with `waterH` = water level (1..MAX_HEIGHT). Tiles with waterH > height are water;
 *     the tile keeps its land `height`, so draining it restores the land under it.
 * Raising floods the 4-connected land area below the level around the rectangle; lowering drains the
 * connected lake tiles above the new level. Flooding refuses company/town infrastructure (rail, road, buildings,
 * bridges, tunnels, canals, objects); forest and rock are cleared and billed (clearingCost).
 * Area is bounded by WATER_MAX_AREA tiles per command. estimateWater is pure and shared by the UI preview.
 */
import { MAX_HEIGHT } from './cmdTerraform.js';
import '../../config/transport/costs.js';
import { constructionTotal } from '../company/prices.js';
import { spend } from '../company/economy.js';
import { coordsOk, objectError, clearingCost, clearTerrain, checkMoney, ERR } from '../transport/build/trackRules.js';
import { tropicZonesReset } from './climate.js';
import { markAreaDirty } from './map.js';

/** Most tiles one raise/lower command may change (bounded flood fill). */
export const WATER_MAX_AREA = 400;
/** Per-tile cost of flooding or draining (raw, before construction cost inflation). */
export const WATER_TILE_COST = 40;

export const WATER_ERR = {
  level: 'Water level must be between 1 and the maximum height',
  seaLevel: 'Sea level cannot be lowered: only lakes drain',
  notLand: 'Start tile is not land: nothing to flood',
  noLake: 'No lake water here to drain',
  nothing: 'Nothing to change here',
  area: 'Too much land would flood: lower the level or use a smaller basin',
  blocked: 'Track, road, building, bridge, tunnel or canal would flood',
};

const NB4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Tiles of a flood that must not be touched (company / town infrastructure). */
function floodBlocked(t) {
  if (t.canal || t.lock || t.aqueduct) return true;
  if (t.rail || t.road || t.tram || t.building || t.tunnel || t.tunnelPortal) return true;
  if (t.bridgeDeck !== undefined || t.playerBridge || t.overBridge) return true;
  return !!objectError(t) || (!!t.object && t.object.type !== 'owned');
}

/** Lake tile: water with an explicit level (sea tiles have no waterH). */
export function isLake(t) {
  return t.terrain === 'water' && typeof t.waterH === 'number' && t.waterH > 0;
}

function rectTiles(map, rect) {
  const xa = Math.min(rect.x0, rect.x1), xb = Math.max(rect.x0, rect.x1);
  const ya = Math.min(rect.y0, rect.y1), yb = Math.max(rect.y0, rect.y1);
  const out = [];
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) out.push(y * map.width + x);
  return { list: out, area: { x0: xa, y0: ya, x1: xb, y1: yb } };
}

/** Pure plan of a raise: flood set below `level` connected to the rectangle. */
function planRaise(map, level, rect) {
  const W = map.width, H = map.height, tiles = map.tiles;
  const { list, area } = rectTiles(map, rect);
  const seen = new Set();
  const queue = [];
  for (const i of list) {
    const t = tiles[i];
    if (t.terrain === 'water' || t.height >= level || seen.has(i)) continue;
    seen.add(i); queue.push(i);
  }
  if (!queue.length) return { ok: false, error: WATER_ERR.nothing };
  for (let q = 0; q < queue.length; q++) {
    if (queue.length > WATER_MAX_AREA) return { ok: false, error: WATER_ERR.area };
    const i = queue[q], x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of NB4) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (seen.has(j)) continue;
      const u = tiles[j];
      if (u.terrain === 'water' || u.height >= level) continue; // lakes and sea are barriers; higher land holds the basin
      seen.add(j); queue.push(j);
    }
  }
  if (queue.length > WATER_MAX_AREA) return { ok: false, error: WATER_ERR.area };
  const changes = [];
  let raw = 0;
  for (const i of queue) {
    const t = tiles[i];
    if (floodBlocked(t)) return { ok: false, error: WATER_ERR.blocked };
    raw += WATER_TILE_COST + clearingCost(t);
    changes.push({ i, x: i % W, y: (i / W) | 0, waterH: level, clearTerrain: t.terrain === 'forest' || t.terrain === 'rock' });
  }
  return { ok: true, op: 'raise', changes, raw, area };
}

/** Pure plan of a lower: drain lake tiles above `level` connected to the rectangle. */
function planLower(map, level, rect) {
  const W = map.width, H = map.height, tiles = map.tiles;
  const { list, area } = rectTiles(map, rect);
  const seen = new Set();
  const queue = [];
  for (const i of list) {
    const t = tiles[i];
    if (!isLake(t) || t.waterH <= level || seen.has(i)) continue;
    seen.add(i); queue.push(i);
  }
  if (!queue.length) return { ok: false, error: WATER_ERR.noLake };
  for (let q = 0; q < queue.length; q++) {
    if (queue.length > WATER_MAX_AREA) return { ok: false, error: WATER_ERR.area };
    const i = queue[q], x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of NB4) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (seen.has(j)) continue;
      const u = tiles[j];
      if (!isLake(u) || u.waterH <= level) continue;
      seen.add(j); queue.push(j);
    }
  }
  const changes = [];
  for (const i of queue) {
    const t = tiles[i];
    const drain = t.height >= level; // land above the new level comes back as land
    changes.push({ i, x: i % W, y: (i / W) | 0, waterH: drain ? null : level, drain });
  }
  return { ok: true, op: 'lower', changes, raw: changes.length * WATER_TILE_COST, area };
}

/**
 * Plan a water change without mutating state.
 * @param {object} state
 * @param {'raise'|'lower'} op
 * @param {number} level target water level (raise 1..MAX_HEIGHT, lower 0..MAX_HEIGHT)
 * @param {{x0:number,y0:number,x1:number,y1:number}} rect
 */
export function planWater(state, op, level, rect) {
  const map = state.map;
  if (!rect || !coordsOk(map, rect.x0, rect.y0, rect.x1, rect.y1)) return { ok: false, error: ERR.bounds };
  const min = op === 'lower' ? 0 : 1; // lowering to 0 drains lakes down to sea level
  if (!Number.isInteger(level) || level < min || level > MAX_HEIGHT) return { ok: false, error: WATER_ERR.level };
  if (op === 'raise') return planRaise(map, level, rect);
  if (op === 'lower') return planLower(map, level, rect);
  return { ok: false, error: 'Unknown operation' };
}

/** Pure cost/validity estimate (drag preview and command share this). */
export function estimateWater(state, op, level, rect) {
  const p = planWater(state, op, level, rect);
  if (!p.ok) return { ok: false, cost: 0, tiles: 0, error: p.error };
  const cost = constructionTotal(state, p.raw);
  const money = checkMoney(state, cost);
  if (money) return { ok: false, cost, tiles: p.changes.length, error: money.error };
  return { ok: true, cost, tiles: p.changes.length, error: null };
}

/**
 * Raise or lower water over the rectangle's connected basin.
 * @param {{state:object}} ctx
 * @param {'raise'|'lower'} op
 * @param {number} level
 * @param {{x0:number,y0:number,x1:number,y1:number}} rect
 * @param {{dryRun?:boolean}} [opts]
 * @returns {{ok:true,cost:number,tiles:number,area?:object,dryRun?:boolean}|{ok:false,error:string}}
 */
export function changeWater(ctx, op, level, rect, opts = {}) {
  const { state } = ctx;
  const p = planWater(state, op, level, rect);
  if (!p.ok) return { ok: false, error: p.error };
  const cost = constructionTotal(state, p.raw);
  const money = checkMoney(state, cost);
  if (money) return money;
  if (opts.dryRun) return { ok: true, cost, tiles: p.changes.length, dryRun: true };
  const map = state.map;
  let dx0 = p.area.x0, dy0 = p.area.y0, dx1 = p.area.x1, dy1 = p.area.y1;
  for (const c of p.changes) {
    if (c.x < dx0) dx0 = c.x;
    if (c.x > dx1) dx1 = c.x;
    if (c.y < dy0) dy0 = c.y;
    if (c.y > dy1) dy1 = c.y;
    const t = map.tiles[c.i];
    if (op === 'raise') {
      if (c.clearTerrain) clearTerrain(t);
      t.terrain = 'water';
      t.waterH = c.waterH;
    } else if (c.drain) {
      delete t.waterH;
      t.terrain = 'grass';
    } else {
      t.waterH = c.waterH;
    }
  }
  markAreaDirty(map, { x0: dx0, y0: dy0, x1: dx1, y1: dy1 }, 1);
  tropicZonesReset(map); // sub-tropical zones depend on water (climate.js)
  spend(state.company, 'construction', state.editor ? 0 : cost);
  return { ok: true, cost, tiles: p.changes.length, area: p.area };
}
