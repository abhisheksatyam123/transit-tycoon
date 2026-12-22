/**
 * Trafficity-inspired traffic engineering & prefab highway/junction builders (pure, deterministic).
 *
 * Provides:
 *  - upgradeHighway(ctx, x0, y0, x1, y1, opts): upgrades roads to 4-lane highways (tile.highway = 1, 2x lane capacity)
 *  - buildRoundabout(ctx, cx, cy, opts): 3x3 clockwise rotary interchange around a central landscaped island
 *  - buildInterchange(ctx, cx, cy, opts): 5x5 highway diamond/flyover interchange with slip links
 *  - setIntersectionControl(ctx, x, y, mode, opts): traffic lights / priority rules on 3-way & 4-way road junctions
 */
import '../../../config/transport/costs.js';
import { DIRS, OPPOSITE } from '../../core/constants.js';
import { inBounds } from '../../world/map.js';
import { linePath } from '../build/network.js';
import { coordsOk, checkMoney, ERR } from '../build/trackRules.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { companyById } from '../../core/owner.js';
import { campaignRefusal, campaignGoodsBill } from '../../progression/campaignCharge.js';
import { payGoods } from '../../company/campaignEconomy.js';

export const TRAFFIC_CONTROL_MODES = ['none', 'lights', 'priority_ns', 'priority_ew'];
export const TRAFFIC_LIGHT_CYCLE_TICKS = 32;

const HIGHWAY_UPGRADE_COST = 90;
const ROUNDABOUT_COST = 1200;
const INTERCHANGE_COST = 3600;
export const TRAFFIC_LIGHT_COST = 250;

/** Count cardinal road links on a tile (3 or 4 = junction). */
export function roadDegree(roadBits) {
  let b = roadBits | 0, c = 0;
  while (b) { c += b & 1; b >>= 1; }
  return c;
}

/**
 * Deterministic green-axis check for a traffic-light junction tile.
 * Returns true if movement in direction bit `dirBit` (1=N,2=E,4=S,8=W) has a green light on `tick`.
 */
export function trafficLightAllows(tile, dirBit, tick) {
  const mode = tile && tile.trafficControl;
  if (!mode || mode === 'none') return true;
  const isNS = (dirBit === 1 || dirBit === 4);
  if (mode === 'priority_ns') return isNS || ((tick % 16) >= 10);
  if (mode === 'priority_ew') return !isNS || ((tick % 16) >= 10);
  if (mode === 'lights') {
    const phase = Math.floor((tick || 0) / TRAFFIC_LIGHT_CYCLE_TICKS) % 2;
    return phase === 0 ? isNS : !isNS;
  }
  return true;
}

/**
 * Upgrade existing road tiles along a line to 4-lane highways (tile.highway = 1).
 * @returns {{ok:true,cost:number,upgraded:number}|{ok:false,error:string}}
 */
export function upgradeHighway(ctx, x0, y0, x1, y1, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  const locked = campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };
  const pts = linePath(x0, y0, x1, y1);
  const targets = [];
  for (const p of pts) {
    const t = map.tiles[p.y * map.width + p.x];
    if (t && t.road && t.highway !== 1) targets.push(t);
  }
  if (!targets.length) return { ok: false, error: 'No upgradeable road tiles on path' };
  const cost = constructionTotal(state, targets.length * HIGHWAY_UPGRADE_COST);
  const err = checkMoney(state, cost, opts.owner);
  if (err) return { ok: false, error: err };
  const bill = campaignGoodsBill(state, targets.length, opts.owner ?? null);
  if (!bill.ok) return bill;
  if (opts.dryRun) return { ok: true, cost, upgraded: targets.length };
  if (bill.goods) payGoods(state, bill.goods);
  spend(companyById(state, opts.owner), 'construction', cost);
  for (const t of targets) {
    t.highway = 1;
    t.owner = opts.owner != null ? opts.owner : 'company';
  }
  return { ok: true, cost, upgraded: targets.length, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/** Connect two adjacent road tiles bidirectionally. */
function linkRoad(map, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  const d = DIRS.find((q) => q.dx === dx && q.dy === dy);
  if (!d) return;
  const a = map.tiles[y0 * map.width + x0];
  const b = map.tiles[y1 * map.width + x1];
  a.road |= d.bit;
  b.road |= OPPOSITE[d.bit];
}

/**
 * Build a Trafficity-style 3x3 roundabout centered at (cx, cy).
 * Outer 8 tiles form a continuous road loop (`roundabout = 1`, `highway = 1`) around a clear island center.
 * Automatically stitches to any adjacent cardinal road tiles outside the 3x3 ring.
 */
export function buildRoundabout(ctx, cx, cy, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!inBounds(map, cx - 1, cy - 1) || !inBounds(map, cx + 1, cy + 1)) return { ok: false, error: ERR.bounds };

  const locked = campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = map.tiles[(cy + dy) * map.width + (cx + dx)];
      if (t.terrain === 'water') return { ok: false, error: 'Cannot build roundabout on water' };
      if (t.building) return { ok: false, error: 'Roundabout footprint is blocked by a building' };
      if (t.rail) return { ok: false, error: 'Roundabout footprint is blocked by rail' };
    }
  }
  const cost = constructionTotal(state, ROUNDABOUT_COST);
  const err = checkMoney(state, cost, opts.owner);
  if (err) return { ok: false, error: err };
  const bill = campaignGoodsBill(state, 8, opts.owner ?? null);
  if (!bill.ok) return bill;
  if (opts.dryRun) return { ok: true, cost };
  if (bill.goods) payGoods(state, bill.goods);

  spend(companyById(state, opts.owner), 'construction', cost);
  const ring = [
    [cx - 1, cy - 1], [cx, cy - 1], [cx + 1, cy - 1],
    [cx + 1, cy], [cx + 1, cy + 1], [cx, cy + 1],
    [cx - 1, cy + 1], [cx - 1, cy],
  ];
  // Clear center island & mark as roundabout plaza
  const center = map.tiles[cy * map.width + cx];
  center.road = 0;
  delete center.avenue; // avenue class lives only on road tiles
  center.roundaboutIsland = 1;
  center.terrain = 'grass';

  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    const [nx, ny] = ring[(i + 1) % ring.length];
    const t = map.tiles[y * map.width + x];
    if (t.terrain === 'forest') t.terrain = 'grass';
    t.roundabout = 1;
    t.highway = 1;
    t.owner = opts.owner != null ? opts.owner : 'company';
    linkRoad(map, x, y, nx, ny);
  }
  // Stitch cardinal approaches to existing adjacent roads
  const approaches = [
    [cx, cy - 1, cx, cy - 2],
    [cx + 1, cy, cx + 2, cy],
    [cx, cy + 1, cx, cy + 2],
    [cx - 1, cy, cx - 2, cy],
  ];
  for (const [rx, ry, ox, oy] of approaches) {
    if (inBounds(map, ox, oy) && map.tiles[oy * map.width + ox].road) {
      linkRoad(map, rx, ry, ox, oy);
    }
  }
  return { ok: true, cost, cx, cy, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/**
 * Build a Trafficity-style 5x5 highway diamond interchange centered at (cx, cy).
 * Creates intersecting 4-lane N-S and E-W expressways with 4 diagonal slip-ramp connectors
 * and a traffic-controlled central junction.
 */
export function buildInterchange(ctx, cx, cy, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!inBounds(map, cx - 2, cy - 2) || !inBounds(map, cx + 2, cy + 2)) return { ok: false, error: ERR.bounds };

  const locked = campaignRefusal(state, 'road', 'highway');
  if (locked) return { ok: false, error: locked, reason: locked };

  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const t = map.tiles[(cy + dy) * map.width + (cx + dx)];
      if (t.terrain === 'water') return { ok: false, error: 'Cannot build interchange on water' };
      if (t.building) return { ok: false, error: 'Interchange footprint is blocked by a building' };
      if (t.rail) return { ok: false, error: 'Interchange footprint is blocked by rail' };
    }
  }
  const cost = constructionTotal(state, INTERCHANGE_COST);
  const err = checkMoney(state, cost, opts.owner);
  if (err) return { ok: false, error: err };
  const bill = campaignGoodsBill(state, 13, opts.owner ?? null);
  if (!bill.ok) return bill;
  if (opts.dryRun) return { ok: true, cost };
  if (bill.goods) payGoods(state, bill.goods);

  spend(companyById(state, opts.owner), 'construction', cost);
  const setHwy = (x, y) => {
    const t = map.tiles[y * map.width + x];
    if (t.terrain === 'forest') t.terrain = 'grass';
    t.highway = 1;
    t.owner = opts.owner != null ? opts.owner : 'company';
  };
  // N-S and E-W 5-tile expressways
  for (let d = -2; d <= 2; d++) { setHwy(cx, cy + d); setHwy(cx + d, cy); }
  for (let d = -2; d < 2; d++) { linkRoad(map, cx, cy + d, cx, cy + d + 1); linkRoad(map, cx + d, cy, cx + d + 1, cy); }

  // 4 corner diamond slip-ramps at (cx±1, cy±1) connecting N-S to E-W off the main crossing
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    setHwy(cx + sx, cy + sy);
    linkRoad(map, cx + sx, cy + sy, cx, cy + sy);
    linkRoad(map, cx + sx, cy + sy, cx + sx, cy);
  }
  // Traffic lights on the central crossing
  map.tiles[cy * map.width + cx].trafficControl = 'lights';

  // Stitch outer approaches to existing adjacent roads
  for (const [rx, ry, ox, oy] of [[cx, cy - 2, cx, cy - 3], [cx + 2, cy, cx + 3, cy], [cx, cy + 2, cx, cy + 3], [cx - 2, cy, cx - 3, cy]]) {
    if (inBounds(map, ox, oy) && map.tiles[oy * map.width + ox].road) linkRoad(map, rx, ry, ox, oy);
  }
  return { ok: true, cost, cx, cy, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/**
 * Configure traffic control on a 3-way or 4-way road junction ('none'|'lights'|'priority_ns'|'priority_ew').
 * @returns {{ok:true,mode:string,cost:number}|{ok:false,error:string}}
 */
export function setIntersectionControl(ctx, x, y, mode = 'lights', opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!inBounds(map, x, y)) return { ok: false, error: ERR.bounds };
  if (!TRAFFIC_CONTROL_MODES.includes(mode)) return { ok: false, error: `Unknown traffic control mode: ${mode}` };
  const t = map.tiles[y * map.width + x];
  if (!t.road || roadDegree(t.road) < 3) return { ok: false, error: 'Traffic control requires a 3-way or 4-way road junction' };
  const locked = mode === 'lights' ? campaignRefusal(state, 'road', 'highway') : null;
  if (locked) return { ok: false, error: locked, reason: locked };
  const cost = mode === 'none' ? 0 : constructionTotal(state, TRAFFIC_LIGHT_COST);
  const err = checkMoney(state, cost, opts.owner);
  if (err) return { ok: false, error: err };
  if (opts.dryRun) return { ok: true, mode, cost };
  if (cost > 0) spend(companyById(state, opts.owner), 'construction', cost);
  if (mode === 'none') delete t.trafficControl;
  else t.trafficControl = mode;
  return { ok: true, mode, cost };
}
