/**
 * Contiguous (CSR) unit grid for the local separation pass.
 *
 * Holds the same cells, members and per-cell order as a `civSpatialHash` built at the same moment, but
 * with each cell's units stored next to each other and their positions copied into typed arrays.
 *
 * Membership and cells are fixed at build time: a unit that crosses a cell border stays listed in its old
 * cell until the next build. A caller that moves a listed unit must also write `xs`/`ys` at its slot.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 */

import { cellKey } from './civSpatialHash.js';

/** Largest cell bounding box indexed directly; wider spreads (e.g. a stray far off the map) use a Map. */
export const MAX_DENSE_CELLS = 65536;

/**
 * Create an empty grid. All buffers grow on demand and are reused by later builds.
 * @param {number} cellSize
 */
export function createSepGrid(cellSize) {
  return {
    cellSize,
    // Cell lookup: a dense box of `width * height` cells from (`left`, `top`), else the `sparse` Map.
    dense: true,
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    /** @type {Map<number|string, number>} */
    sparse: new Map(),
    /** Units of cell `c` occupy slots `start[c] .. start[c + 1] - 1`. */
    start: new Int32Array(1),
    // Per slot.
    /** @type {(object|null)[]} */
    units: [],
    xs: new Float64Array(0),
    ys: new Float64Array(0),
    // Per index in the unit list: slot (-1 when not listed), cell index, cell coordinates.
    slotOf: new Int32Array(0),
    cellOf: new Int32Array(0),
    cellX: new Float64Array(0),
    cellY: new Float64Array(0),
  };
}

function reserve(grid, n) {
  if (grid.slotOf.length >= n) return;
  const cap = n + (n >> 1) + 16;
  grid.xs = new Float64Array(cap);
  grid.ys = new Float64Array(cap);
  grid.slotOf = new Int32Array(cap);
  grid.cellOf = new Int32Array(cap);
  grid.cellX = new Float64Array(cap);
  grid.cellY = new Float64Array(cap);
}

/**
 * Rebuild `grid` from the current positions in `list`. Units that can never be a separation neighbour
 * (dead, riding, sleeping, waiting for transit, inside a building, embarked, no hp, non-finite
 * position) are left out.
 * @param {ReturnType<typeof createSepGrid>} grid
 * @param {object[]} list
 */
export function buildSepGrid(grid, list) {
  const n = list.length;
  reserve(grid, n);
  const cs = grid.cellSize;
  const { slotOf, cellOf, cellX, cellY, xs, ys, units, sparse } = grid;

  let count = 0;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < n; i++) {
    const u = list[i];
    slotOf[i] = -1;
    cellOf[i] = -1;
    if (!u) continue;
    const action = u.action;
    if (action === 'dead' || action === 'riding' || action === 'sleep' || action === 'wait_transit') continue;
    if (u.insideBuildingId != null || (Number(u.hp) || 0) <= 0 || u.embarkedIn != null) continue;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) continue;
    const cx = Math.floor(u.x / cs);
    const cy = Math.floor(u.y / cs);
    cellX[i] = cx;
    cellY[i] = cy;
    cellOf[i] = 0; // listed; the real index follows once the bounds are known
    count++;
    if (cx < left) left = cx;
    if (cx > right) right = cx;
    if (cy < top) top = cy;
    if (cy > bottom) bottom = cy;
  }

  const width = count ? right - left + 1 : 0;
  const height = count ? bottom - top + 1 : 0;
  const dense = width * height <= MAX_DENSE_CELLS;
  grid.dense = dense;
  grid.left = left;
  grid.top = top;
  grid.width = width;
  grid.height = height;
  sparse.clear();
  for (let i = 0; i < n; i++) {
    if (cellOf[i] < 0) continue;
    if (dense) {
      cellOf[i] = (cellX[i] - left) * height + (cellY[i] - top);
    } else {
      const key = cellKey(cellX[i], cellY[i]);
      let c = sparse.get(key);
      if (c === undefined) sparse.set(key, c = sparse.size);
      cellOf[i] = c;
    }
  }

  const cells = dense ? width * height : sparse.size;
  if (grid.start.length < cells + 1) grid.start = new Int32Array(cells + 1 + (cells >> 1));
  const start = grid.start;
  start.fill(0, 0, cells + 1);
  for (let i = 0; i < n; i++) if (cellOf[i] >= 0) start[cellOf[i]]++;
  for (let c = 0, end = 0; c < cells; c++) start[c] = end += start[c];
  start[cells] = count;

  if (units.length > count) units.length = count;
  else while (units.length < count) units.push(null);
  // Filled back to front, so each cell keeps the list order and `start[c]` ends at its first slot.
  for (let i = n - 1; i >= 0; i--) {
    const c = cellOf[i];
    if (c < 0) continue;
    const slot = --start[c];
    const u = list[i];
    slotOf[i] = slot;
    units[slot] = u;
    xs[slot] = u.x;
    ys[slot] = u.y;
  }
}

/**
 * Index into `grid.start` for cell (cx, cy), or -1 when that cell holds no index.
 * @param {ReturnType<typeof createSepGrid>} grid
 * @param {number} cx
 * @param {number} cy
 * @returns {number}
 */
export function sepCellIndex(grid, cx, cy) {
  if (grid.dense) {
    const gx = cx - grid.left;
    const gy = cy - grid.top;
    return gx >= 0 && gy >= 0 && gx < grid.width && gy < grid.height ? gx * grid.height + gy : -1;
  }
  const c = grid.sparse.get(cellKey(cx, cy));
  return c === undefined ? -1 : c;
}

/**
 * Drop every unit reference (buffers are kept), so removed units are not held between passes.
 * @param {ReturnType<typeof createSepGrid>} grid
 */
export function releaseSepGrid(grid) {
  grid.units.fill(null);
}
