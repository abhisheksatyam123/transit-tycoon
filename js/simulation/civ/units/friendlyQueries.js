/**
 * The friendly-unit queries of the combat tick (command aura, shaman and chieftain support, bodyguard
 * threats), answered from per-faction cells instead of the mixed-faction spatial hash.
 *
 * Results are identical to `queryUnitsInRadius` with the predicates they replace: the line grids use the
 * hash's 8-tile cells, so centroid sums add units in the same order (cell x, cell y, unit array index).
 * Built once per combat tick; anything that changes during the combat loop (`action`, `hp`, targets) is
 * read at query time. All buffers are reused from one tick to the next.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 */

import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { CELL_SIZE, queryUnitsInRadius } from './civSpatialHash.js';
import { createFactionGrid, rebuildFactionGrid } from './factionGrid.js';

const hasAttack = (u) => Number(u.maxHp) > 0 && (Number(CIV_UNIT_BY_ID[u.typeId]?.attack) || 0) > 0;

/** Fighters a shaman follows. */
const isSupportedFighter = (u) => u.insideBuildingId == null && u.typeId !== 'shaman' && hasAttack(u);

/** Fighters of the line a chieftain trails: no civilians, support units or bodyguards. */
const isLineFighter = (u) =>
  u.role !== 'civilian' && u.typeId !== 'shaman' && u.typeId !== 'chieftain' && u.guardChiefId == null && hasAttack(u);

const isIndependentOutside = (u) => u.insideBuildingId == null && isLineFighter(u);

/**
 * @typedef {object} FriendlyQueries
 * @property {import('./factionGrid.js').FactionGrid} supporters Fighters a shaman follows.
 * @property {import('./factionGrid.js').FactionGrid} independents Fighters a chieftain trails.
 * @property {Map<number|string, object[]>} fallback Per faction, built on first use in a tick.
 * @property {boolean} fallbackBuilt
 * @property {Map<object, { x: number, y: number, units: object[] }>} threats Per chief, built on first use in a tick.
 * @property {{ x: number, y: number, units: object[] }[]} pool Spare `threats` entries.
 * @property {Uint8Array} marked Scratch for the aura, by unit array index.
 * @property {{ x: number, y: number }} line Result of `localLine`.
 */

/** @returns {FriendlyQueries} */
export function createFriendlyQueries() {
  return {
    supporters: createFactionGrid(CELL_SIZE, isSupportedFighter),
    independents: createFactionGrid(CELL_SIZE, isIndependentOutside),
    fallback: new Map(),
    fallbackBuilt: false,
    threats: new Map(),
    pool: [],
    marked: new Uint8Array(0),
    line: { x: 0, y: 0 },
  };
}

/**
 * Start a new combat tick. Call after bodyguard assignment and before any unit moves, dies or is ejected
 * from a building.
 * @param {FriendlyQueries} q
 * @param {object[]} units
 * @param {boolean} shamans Whether any shaman will query this tick.
 * @param {boolean} chiefs Whether any chieftain will query this tick.
 */
export function rebuildFriendlyQueries(q, units, shamans, chiefs) {
  if (shamans) rebuildFactionGrid(q.supporters, units);
  if (chiefs) rebuildFactionGrid(q.independents, units);
  for (const entry of q.threats.values()) {
    entry.units.length = 0;
    q.pool.push(entry);
  }
  q.threats.clear();
  for (const list of q.fallback.values()) list.length = 0;
  q.fallbackBuilt = false;
}

/**
 * Add to `ids` every living unit within `radius` of a general (or chieftain) of its own faction.
 * @param {FriendlyQueries} q
 * @param {import('./factionGrid.js').FactionGrid} grid All units, per faction.
 * @param {Map<number|string, object[]>} generalsByFaction
 * @param {number} radius
 * @param {Set<number>} ids
 */
export function collectAuraUnits(q, grid, generalsByFaction, radius, ids) {
  if (!generalsByFaction.size) return;
  const cs = grid.cellSize;
  const r2 = radius * radius;
  if (q.marked.length < grid.unitFaction.length) q.marked = new Uint8Array(grid.unitFaction.length * 2);
  const marked = q.marked;
  marked.fill(0);
  for (const [factionId, generals] of generalsByFaction) {
    const f = grid.byId.get(factionId);
    if (!f) continue;
    for (let g = 0; g < generals.length; g++) {
      const { x, y } = generals[g];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const x0 = Math.max(Math.floor((x - radius) / cs), f.l), x1 = Math.min(Math.floor((x + radius) / cs), f.r);
      const y0 = Math.max(Math.floor((y - radius) / cs), f.t), y1 = Math.min(Math.floor((y + radius) / cs), f.b);
      if (y0 <= y1) {
        for (let cx = x0; cx <= x1; cx++) {
          const base = (cx - f.l) * f.h - f.t;
          for (let p = f.start[base + y0], end = f.start[base + y1 + 1]; p < end; p++) {
            const i = f.order[p];
            if (marked[i]) continue;
            const dx = f.xs[p] - x, dy = f.ys[p] - y;
            if (dx * dx + dy * dy > r2) continue;
            const u = f.units[p];
            if (u.action !== 'dead') {
              marked[i] = 1;
              ids.add(u.id);
            }
          }
        }
      }
      for (let i = 0; i < f.far.length; i++) {
        const u = f.far[i];
        const dx = u.x - x, dy = u.y - y;
        if (dx * dx + dy * dy <= r2 && u.action !== 'dead') ids.add(u.id);
      }
    }
  }
}

/** Running sums of the fighting line being gathered (scratch, reset by every `localLine`). */
const sums = { n: 0, x: 0, y: 0, engagedN: 0, engagedX: 0, engagedY: 0 };

function addToLine(f, buildingTargets) {
  sums.n++;
  sums.x += f.x;
  sums.y += f.y;
  if (
    f.targetUnitId != null || (buildingTargets && f.targetBuildingId != null) || f.action === 'attack' ||
    (Number(f.hp) || 0) < (Number(f.maxHp) || 0)
  ) {
    sums.engagedN++;
    sums.engagedX += f.x;
    sums.engagedY += f.y;
  }
}

/**
 * Centroid of the living friendly fighters of `grid` within `radius` of `unit`: of the engaged or injured
 * ones if any, else of all. Null when there are none.
 * @param {FriendlyQueries} q
 * @param {import('./factionGrid.js').FactionGrid} grid `q.supporters` or `q.independents`.
 * @param {{ cellSize: number, buckets: Map<string, object[]> }} hash Only read for units outside the grid range.
 * @param {object} unit The unit asking; never a member of `grid` itself unless its type fights.
 * @param {number} radius
 * @param {boolean} buildingTargets Whether attacking a building counts as engaged.
 * @returns {{ x: number, y: number }|null} Valid until the next call.
 */
export function localLine(q, grid, hash, unit, radius, buildingTargets) {
  const f = grid.byId.get(unit.factionId);
  const { x, y } = unit;
  if (!f || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  sums.n = sums.x = sums.y = sums.engagedN = sums.engagedX = sums.engagedY = 0;
  const r2 = radius * radius;
  if (f.far.length) {
    // Units outside the gridded range would break the visiting order: read the hash instead.
    const found = queryUnitsInRadius(hash, x, y, radius, (o) =>
      o.id !== unit.id && o.factionId === unit.factionId && o.action !== 'dead' && o.insideBuildingId == null && grid.accept(o));
    for (let i = 0; i < found.length; i++) addToLine(found[i], buildingTargets);
  } else {
    const cs = grid.cellSize;
    const x0 = Math.max(Math.floor((x - radius) / cs), f.l), x1 = Math.min(Math.floor((x + radius) / cs), f.r);
    const y0 = Math.max(Math.floor((y - radius) / cs), f.t), y1 = Math.min(Math.floor((y + radius) / cs), f.b);
    if (y0 <= y1) {
      const { xs, ys, units: members, start } = f;
      for (let cx = x0; cx <= x1; cx++) {
        const base = (cx - f.l) * f.h - f.t;
        for (let p = start[base + y0], end = start[base + y1 + 1]; p < end; p++) {
          const dx = xs[p] - x, dy = ys[p] - y;
          if (dx * dx + dy * dy > r2) continue;
          const o = members[p];
          if (o.action !== 'dead' && o !== unit) addToLine(o, buildingTargets);
        }
      }
    }
  }
  if (!sums.n) return null;
  const engaged = sums.engagedN > 0;
  const n = engaged ? sums.engagedN : sums.n;
  q.line.x = (engaged ? sums.engagedX : sums.x) / n;
  q.line.y = (engaged ? sums.engagedY : sums.y) / n;
  return q.line;
}

/**
 * Nearest living line fighter of the chieftain's faction anywhere (lower id on ties). Unlike the grids this
 * includes units ejected from a destroyed building during the current tick.
 * @param {FriendlyQueries} q
 * @param {object[]} units
 * @param {object} chief
 * @returns {object|null}
 */
export function nearestLineFighter(q, units, chief) {
  const { fallback } = q;
  if (!q.fallbackBuilt) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || !isLineFighter(u)) continue;
      let list = fallback.get(u.factionId);
      if (!list) fallback.set(u.factionId, (list = []));
      list.push(u);
    }
    q.fallbackBuilt = true;
  }
  const list = fallback.get(chief.factionId);
  let best = null;
  let bestD2 = Infinity;
  for (let i = 0; list && i < list.length; i++) {
    const o = list[i];
    if (o === chief || o.action === 'dead' || o.action === 'riding' || o.insideBuildingId != null || o.embarkedIn != null) continue;
    const dx = o.x - chief.x, dy = o.y - chief.y, d2 = dx * dx + dy * dy;
    if (d2 < bestD2 || (d2 === bestD2 && best && o.id < best.id)) {
      best = o;
      bestD2 = d2;
    }
  }
  return best;
}

/**
 * Units of hostile factions within `radius` of `chief`, in no particular order. Gathered once per chief and
 * tick, so the caller must still test whether each one is alive and visible.
 * @param {FriendlyQueries} q
 * @param {import('./factionGrid.js').FactionGrid} grid All units, per faction.
 * @param {object} chief
 * @param {number} radius
 * @param {(factionId: number|string) => boolean} isHostile
 * @returns {object[]}
 */
export function threatsAround(q, grid, chief, radius, isHostile) {
  const { x, y } = chief;
  let entry = q.threats.get(chief);
  // A garrisoned chief moves when his building is destroyed mid-tick: gather again from where he is now.
  if (entry && entry.x === x && entry.y === y) return entry.units;
  if (!entry) q.threats.set(chief, (entry = q.pool.pop() ?? { x: 0, y: 0, units: [] }));
  entry.x = x;
  entry.y = y;
  const found = entry.units;
  found.length = 0;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return found;
  const cs = grid.cellSize;
  const r2 = radius * radius;
  const add = (o) => {
    const dx = o.x - x, dy = o.y - y;
    if (dx * dx + dy * dy <= r2 && o !== chief && o.insideBuildingId == null) found.push(o);
  };
  for (let s = 0; s < grid.factionCount; s++) {
    const f = grid.factions[s];
    if (f.id === chief.factionId || !isHostile(f.id)) continue;
    const x0 = Math.max(Math.floor((x - radius) / cs), f.l), x1 = Math.min(Math.floor((x + radius) / cs), f.r);
    const y0 = Math.max(Math.floor((y - radius) / cs), f.t), y1 = Math.min(Math.floor((y + radius) / cs), f.b);
    if (y0 <= y1) {
      for (let cx = x0; cx <= x1; cx++) {
        const base = (cx - f.l) * f.h - f.t;
        for (let p = f.start[base + y0], end = f.start[base + y1 + 1]; p < end; p++) add(f.units[p]);
      }
    }
    f.far.forEach(add);
  }
  return found;
}
