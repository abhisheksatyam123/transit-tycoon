/**
 * Per-faction unit grid: a search reads only the factions it cares about instead of every unit around it.
 * Used for nearest-enemy searches and for the friendly queries in friendlyQueries.js.
 *
 * Membership matches `rebuildCivSpatialHash` in civSpatialHash.js. The grid is a snapshot: it is only valid
 * while no indexed unit moves or changes faction. All buffers are reused from one build to the next.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 */

/** Default cell edge in tiles. */
export const FACTION_GRID_CELL_SIZE = 4;

/**
 * Cell coordinates in `[MIN, MAX)` are gridded (default cells: tiles -256..2303, beyond any map). Units outside go to the
 * faction's `far` list, so one stray coordinate cannot size a huge cell array.
 */
const MIN_CELL = -64;
const MAX_CELL = 576;

/**
 * Units of one faction. Cell `(cx, cy)` with `l <= cx <= r`, `t <= cy <= b` is
 * `c = (cx - l) * h + cy - t` and holds `units[start[c] .. start[c + 1])`, in unit array order.
 * `order[p]` is the unit array index of `units[p]`, `xs[p]` / `ys[p]` its position at build time.
 * @typedef {object} FactionCells
 * @property {number|string} id
 * @property {number} l
 * @property {number} r
 * @property {number} t
 * @property {number} b
 * @property {number} h
 * @property {number} count
 * @property {Int32Array} start
 * @property {object[]} units
 * @property {Int32Array} order
 * @property {Float64Array} xs
 * @property {Float64Array} ys
 * @property {object[]} far Units outside the gridded range.
 * @property {number[]} farOrder Unit array index of each `far` unit.
 */

/**
 * @typedef {object} FactionGrid
 * @property {FactionCells[]} factions Only the first `factionCount` entries are in use.
 * @property {number} factionCount
 * @property {Map<number|string, FactionCells>} byId
 * @property {Int32Array} unitCell Scratch: cell of each gridded unit.
 * @property {(FactionCells|null)[]} unitFaction Scratch: faction of each gridded unit, else null.
 * @property {number} cellSize Cell edge in tiles.
 * @property {((unit: object) => boolean)|null} accept Extra membership test, checked at build time.
 */

/**
 * @param {number} [cellSize]
 * @param {((unit: object) => boolean)|null} [accept]
 * @returns {FactionGrid}
 */
export function createFactionGrid(cellSize = FACTION_GRID_CELL_SIZE, accept = null) {
  return { factions: [], factionCount: 0, byId: new Map(), unitCell: new Int32Array(0), unitFaction: [], cellSize, accept };
}

function createFactionCells() {
  return {
    id: 0, l: 0, r: 0, t: 0, b: 0, h: 0, count: 0,
    start: new Int32Array(0), units: [], order: new Int32Array(0), xs: new Float64Array(0), ys: new Float64Array(0),
    far: [], farOrder: [],
  };
}

/**
 * Clear and repopulate `grid` from a list of units.
 * Only alive, non-riding units with finite coordinates, outside buildings and vehicles are indexed.
 * @param {FactionGrid} grid
 * @param {object[]} units
 * @returns {FactionGrid}
 */
export function rebuildFactionGrid(grid, units) {
  const n = units.length;
  if (grid.unitCell.length < n) grid.unitCell = new Int32Array(n * 2);
  const { factions, byId, unitCell, unitFaction, cellSize, accept } = grid;
  byId.clear();
  unitFaction.length = n;
  let used = 0;

  // Pass 1: faction of each unit and each faction's bounding box.
  for (let i = 0; i < n; i++) {
    const u = units[i];
    unitFaction[i] = null;
    if (!u || u.action === 'dead' || u.action === 'riding' || u.insideBuildingId || (Number(u.hp) || 0) <= 0 || u.embarkedIn != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    if (accept && !accept(u)) continue;

    let f = byId.get(u.factionId);
    if (!f) {
      if (used === factions.length) factions.push(createFactionCells());
      f = factions[used++];
      f.id = u.factionId;
      f.l = f.t = Infinity;
      f.r = f.b = -Infinity;
      f.count = 0;
      f.far.length = 0;
      f.farOrder.length = 0;
      byId.set(u.factionId, f);
    }
    const cx = Math.floor(u.x / cellSize);
    const cy = Math.floor(u.y / cellSize);
    if (cx < MIN_CELL || cx >= MAX_CELL || cy < MIN_CELL || cy >= MAX_CELL) {
      f.far.push(u);
      f.farOrder.push(i);
      continue;
    }
    unitFaction[i] = f;
    f.count++;
    if (cx < f.l) f.l = cx;
    if (cx > f.r) f.r = cx;
    if (cy < f.t) f.t = cy;
    if (cy > f.b) f.b = cy;
  }

  // Pass 2: size and zero each faction's cell table.
  for (let s = 0; s < used; s++) {
    const f = factions[s];
    f.h = f.count ? f.b - f.t + 1 : 0;
    const cells = f.count ? (f.r - f.l + 1) * f.h : 0;
    if (f.start.length < cells + 1) f.start = new Int32Array((cells + 1) * 2);
    f.start.fill(0, 0, cells + 1);
    if (f.order.length < f.count) {
      f.order = new Int32Array(f.count * 2);
      f.xs = new Float64Array(f.count * 2);
      f.ys = new Float64Array(f.count * 2);
    }
    f.units.length = f.count; // drops references to units that are gone
  }
  // Factions that vanished since the last build must not keep their units alive.
  for (let s = used; s < factions.length; s++) {
    factions[s].units.length = 0;
    factions[s].far.length = 0;
    factions[s].farOrder.length = 0;
  }

  // Pass 3: count per cell, turn counts into end offsets, fill backwards so each cell keeps array order.
  for (let i = 0; i < n; i++) {
    const f = unitFaction[i];
    if (!f) continue;
    const u = units[i];
    const c = (Math.floor(u.x / cellSize) - f.l) * f.h + Math.floor(u.y / cellSize) - f.t;
    unitCell[i] = c;
    f.start[c]++;
  }
  for (let s = 0; s < used; s++) {
    const f = factions[s];
    if (!f.count) continue;
    const cells = (f.r - f.l + 1) * f.h;
    let end = 0;
    for (let c = 0; c < cells; c++) {
      end += f.start[c];
      f.start[c] = end;
    }
    f.start[cells] = end;
  }
  for (let i = n - 1; i >= 0; i--) {
    const f = unitFaction[i];
    if (!f) continue;
    const p = --f.start[unitCell[i]];
    const u = units[i];
    f.units[p] = u;
    f.order[p] = i;
    f.xs[p] = u.x;
    f.ys[p] = u.y;
  }
  grid.factionCount = used;
  return grid;
}
