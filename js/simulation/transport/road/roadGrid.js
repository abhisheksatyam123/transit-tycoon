/**
 * Trafficity-style City Grid Road Builder (pure, deterministic simulation module).
 * Computes axis-aligned street grids spanning a drag rectangle and builds all segments
 * atomically via `buildLine` + `sandboxPlan`.
 *
 * Pure simulation: NO DOM, NO Math.random, NO UI/renderer imports.
 */
import { buildLine } from '../build/cmdTrack.js';
import { sandboxPlan } from '../build/buildPreview.js';
import { ERR, coordsOk } from '../build/trackRules.js';

export const GRID_MIN_SPACING = 2;
export const GRID_MAX_SPACING = 8;
export const GRID_DEFAULT_SPACING = 4;

/** Clamp spacing to [GRID_MIN_SPACING, GRID_MAX_SPACING], falling back to GRID_DEFAULT_SPACING. */
function clampSpacing(spacing) {
  if (spacing === undefined || spacing === null) return GRID_DEFAULT_SPACING;
  const n = Number(spacing);
  if (!Number.isFinite(n)) return GRID_DEFAULT_SPACING;
  return Math.max(GRID_MIN_SPACING, Math.min(GRID_MAX_SPACING, Math.round(n)));
}

/**
 * Axis coordinates from `min` to `max` stepping by `step`, always closing the far edge `max`
 * whenever `max > min` so the grid perimeter is sealed cleanly.
 * @returns {number[]}
 */
function gridAxisPositions(min, max, step) {
  if (min === max) return [min];
  const out = [];
  for (let v = min; v < max; v += step) out.push(v);
  if (out[out.length - 1] !== max) out.push(max);
  return out;
}

/**
 * Compute all horizontal and vertical street segments `{ x0, y0, x1, y1 }[]` for a rectangular
 * city grid spanning `[minX..maxX] x [minY..maxY]` at intervals of `spacing` tiles.
 * Always includes the outer boundary edges `minX`, `maxX`, `minY`, `maxY` when width/height >= 1
 * so the perimeter is closed cleanly.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [spacing=GRID_DEFAULT_SPACING]
 * @returns {{x0:number, y0:number, x1:number, y1:number}[]}
 */
export function gridLines(x0, y0, x1, y1, spacing = GRID_DEFAULT_SPACING) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const step = clampSpacing(spacing);

  if (minX === maxX && minY === maxY) {
    return [{ x0: minX, y0: minY, x1: minX, y1: minY }];
  }
  if (minY === maxY) {
    return [{ x0: minX, y0: minY, x1: maxX, y1: minY }];
  }
  if (minX === maxX) {
    return [{ x0: minX, y0: minY, x1: minX, y1: maxY }];
  }

  const ys = gridAxisPositions(minY, maxY, step);
  const xs = gridAxisPositions(minX, maxX, step);
  const segments = [];
  for (const y of ys) segments.push({ x0: minX, y0: y, x1: maxX, y1: y });
  for (const x of xs) segments.push({ x0: x, y0: minY, x1: x, y1: maxY });
  return segments;
}

/**
 * Return the deduplicated list of `{ x, y }` tile coordinates covered by `gridLines`
 * (useful for ghost previews and undo snapshots).
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [spacing=GRID_DEFAULT_SPACING]
 * @returns {{x:number, y:number}[]}
 */
export function gridTiles(x0, y0, x1, y1, spacing = GRID_DEFAULT_SPACING) {
  const segs = gridLines(x0, y0, x1, y1, spacing);
  const seen = new Set();
  const tiles = [];
  const push = (x, y) => {
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    tiles.push({ x, y });
  };
  for (const s of segs) {
    if (s.y0 === s.y1) {
      const a = Math.min(s.x0, s.x1);
      const b = Math.max(s.x0, s.x1);
      for (let x = a; x <= b; x++) push(x, s.y0);
    } else {
      const a = Math.min(s.y0, s.y1);
      const b = Math.max(s.y0, s.y1);
      for (let y = a; y <= b; y++) push(s.x0, y);
    }
  }
  return tiles;
}

/**
 * Build all street segments of `gridLines(x0, y0, x1, y1, opts.spacing)` as a single atomic
 * operation. Always pre-flights on a copy-on-write shadow state via `sandboxPlan` so dry-runs
 * never mutate live state and live builds guarantee full affordability (all-or-nothing rollback
 * on insufficient funds).
 *
 * @param {{state:any, emit?:Function}} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {{
 *   roadType?: string,
 *   highway?: boolean,
 *   lanes?: number,
 *   upgrade?: boolean,
 *   dryRun?: boolean,
 *   plan?: boolean,
 *   spacing?: number,
 *   owner?: number|null,
 *   oneWayDir?: string,
 *   axis?: 'x'|'y',
 * }} [opts]
 * @returns {{ok:true, cost:number, tiles:number, segments:number, area:{x0:number,y0:number,x1:number,y1:number}, plan?:object[]}|{ok:false, error:string, plan?:object[]}}
 */
export function buildRoadGrid(ctx, x0, y0, x1, y1, opts = {}) {
  if (!ctx || !ctx.state || !ctx.state.map) return { ok: false, error: ERR.bounds };
  const map = ctx.state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };

  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const segs = gridLines(x0, y0, x1, y1, opts.spacing);
  const tileCoords = gridTiles(x0, y0, x1, y1, opts.spacing);

  const segOpts = { dryRun: false, plan: false };
  if (opts.roadType !== undefined) segOpts.roadType = opts.roadType;
  if (opts.highway !== undefined) segOpts.highway = opts.highway;
  if (opts.lanes !== undefined) segOpts.lanes = opts.lanes;
  if (opts.upgrade !== undefined) segOpts.upgrade = opts.upgrade;
  if (opts.owner !== undefined) segOpts.owner = opts.owner;
  if (opts.oneWayDir !== undefined) segOpts.oneWayDir = opts.oneWayDir;
  if (opts.axis !== undefined) segOpts.axis = opts.axis;
  if (opts.roadSurface !== undefined) segOpts.roadSurface = opts.roadSurface;

  const runAll = (runCtx) => {
    let cost = 0;
    let built = 0;
    let lastError = null;
    for (const seg of segs) {
      const r = buildLine(runCtx, 'road', seg.x0, seg.y0, seg.x1, seg.y1, segOpts);
      if (r.ok) {
        cost += r.cost || 0;
        built++;
      } else {
        if (r.error === ERR.money) return { ok: false, error: ERR.money };
        // campaign: never leave a partial grid when the stockpile runs short (the preflight refuses first)
        if (r.reason === 'goods') return { ok: false, error: r.error, reason: r.reason };
        lastError = r.error || lastError;
      }
    }
    if (built === 0) return { ok: false, error: lastError || ERR.built };
    return { ok: true, cost, segments: built };
  };

  // Pre-flight on shadow state: computes exact unified plan, total cost, and atomic affordability.
  const preview = sandboxPlan(ctx.state, tileCoords, runAll);
  if (!preview.ok) {
    const err = preview.error || ERR.built;
    const why = preview.reason ? { reason: preview.reason } : {};
    return opts.dryRun ? { ok: false, error: err, ...why, plan: [] } : { ok: false, error: err, ...why };
  }

  let ax0 = minX, ay0 = minY, ax1 = maxX, ay1 = maxY;
  for (const e of preview.plan) {
    if (e.x < ax0) ax0 = e.x;
    if (e.y < ay0) ay0 = e.y;
    if (e.x > ax1) ax1 = e.x;
    if (e.y > ay1) ay1 = e.y;
  }
  const area = { x0: ax0, y0: ay0, x1: ax1, y1: ay1 };

  if (opts.dryRun) {
    return {
      ok: true,
      cost: preview.cost,
      tiles: preview.plan.length,
      segments: preview.segments,
      plan: preview.plan,
      area,
    };
  }

  const live = runAll(ctx);
  if (!live.ok) return { ok: false, error: live.error || ERR.built };
  return {
    ok: true,
    cost: live.cost,
    tiles: preview.plan.length,
    segments: live.segments,
    area,
  };
}
