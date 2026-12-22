/**
 * "Level ground" for a building footprint (OpenLoco levels the site under buildings, industries and airports):
 * pin the footprint tiles to ONE height (default the lower median, least earth moved) with the cmdTerraform
 * level op, whose cascade keeps neighbours within one level. Dry run == real (same plan), refused -> unchanged.
 */
import { planTerraform, terraform, TERRA_ERR } from './cmdTerraform.js';
import { sandboxPlan } from '../transport/build/buildPreview.js';

/** Footprint area -> tile list. `area` is {x0,y0,x1,y1} or an array of {x,y}. In-bounds only. */
export function footprintTiles(map, area) {
  const out = [];
  const push = (x, y) => { if (x >= 0 && y >= 0 && x < map.width && y < map.height) out.push({ x, y }); };
  if (Array.isArray(area)) { for (const p of area) if (p) push(p.x, p.y); return out; }
  if (!area) return out;
  for (let y = Math.min(area.y0, area.y1); y <= Math.max(area.y0, area.y1); y++)
    for (let x = Math.min(area.x0, area.x1); x <= Math.max(area.x0, area.x1); x++) push(x, y);
  return out;
}

/** True when terraforming may never change this tile (water, shore, buildings), see cmdTerraform blockReason. */
export function fixedTile(map, x, y) {
  const W = map.width, H = map.height, t = map.tiles[y * W + x];
  if (t.terrain === 'water' || t.building) return true;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy;
    if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H && map.tiles[ny * W + nx].terrain === 'water') return true;
  }
  return false;
}

/**
 * Target height for levelling `tiles`: the one height all fixed tiles share (when opts.honourFixed), else the
 * lower median (on an even split prefer cutting over filling; the cap refuses raising, never lowering).
 */
export function pickLevelHeight(map, tiles, opts = {}) {
  const W = map.width, hs = [], fixedH = new Set();
  for (const t of tiles) {
    const h = map.tiles[t.y * W + t.x].height | 0;
    hs.push(h);
    if (opts.honourFixed && fixedTile(map, t.x, t.y)) fixedH.add(h);
  }
  if (!hs.length) return 0;
  hs.sort((a, b) => a - b);
  return fixedH.size === 1 ? [...fixedH][0] : hs[(hs.length - 1) >> 1];
}

function bbox(tiles) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of tiles) { x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y); }
  return { x0, y0, x1, y1 };
}

/**
 * Pure plan for levelling a footprint. @returns {{ok:boolean, error?:string, cost:number, height:number, changes:object[], tiles:object[], rect:object, raw?:number}}
 * Already-flat footprints are ok with cost 0 and no changes.
 */
export function planLevelFootprint(state, area, height) {
  const map = state.map;
  const tiles = footprintTiles(map, area);
  if (!tiles.length) return { ok: false, error: 'Nothing to level', cost: 0, height: 0, changes: [], tiles, rect: null };
  const h = Number.isFinite(height) ? height | 0 : pickLevelHeight(map, tiles);
  const rect = bbox(tiles);
  const p = planTerraform(state, 'level', rect, { tiles, height: h });
  if (!p.ok) {
    if (p.error === TERRA_ERR.nothing) return { ok: true, cost: 0, height: h, changes: [], tiles, rect };
    return { ok: false, error: p.error, cost: 0, height: h, changes: [], tiles, rect };
  }
  return { ok: true, cost: 0, height: h, changes: p.changes, tiles, rect, raw: p.raw };
}

/**
 * Level a footprint. opts: {height?, dryRun?, skipBlocked?}. dryRun prices exactly what the real call charges.
 * @returns {{ok:boolean, error?:string, cost:number, height:number, changes:number, area?:object}}
 */
export function levelFootprint(ctx, area, opts = {}) {
  const pl = planLevelFootprint(ctx.state, area, opts.height);
  if (!pl.ok) return { ok: false, error: pl.error, cost: 0, height: pl.height, changes: 0 };
  if (!pl.changes.length) return { ok: true, cost: 0, height: pl.height, changes: 0 };
  const t = terraform(ctx, 'level', pl.rect, { tiles: pl.tiles, height: pl.height, skipBlocked: !!opts.skipBlocked, dryRun: !!opts.dryRun });
  if (!t.ok) return { ok: false, error: t.error, cost: 0, height: pl.height, changes: 0 };
  return { ok: true, cost: t.cost, height: pl.height, changes: t.tiles, area: t.area };
}

/**
 * Level `area` and then run `build(ctx, opts)` as one action: the pair is checked on a shadow state first, so a
 * refused build leaves the ground untouched; cost = level + build. `build` must not itself level.
 * @returns the build's result plus levelCost/levelTiles/levelHeight.
 */
export function levelThenBuild(ctx, area, opts, build) {
  const { levelGround: _lg, ...o } = opts || {}; // eslint-disable-line no-unused-vars
  const run = (c) => {
    const lv = levelFootprint(c, area, { height: o.levelHeight });
    if (!lv.ok) return { ok: false, error: 'Cannot level the ground: ' + lv.error };
    const r = build(c, { ...o, dryRun: false });
    if (!r || !r.ok) return r;
    return { ...r, cost: (r.cost || 0) + lv.cost, levelCost: lv.cost, levelTiles: lv.changes, levelHeight: lv.height };
  };
  const pre = sandboxPlan(ctx.state, null, run);
  if (!pre.ok || o.dryRun) { const { plan: _p, ...rest } = pre; return rest; } // eslint-disable-line no-unused-vars
  return run(ctx);
}
