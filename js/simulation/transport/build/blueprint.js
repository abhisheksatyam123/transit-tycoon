/**
 * Blueprints (OpenLoco Blueprints.cpp copyTrackToBlueprint / rotateBlueprint / placeBlueprint): capture the
 * player's track, signals, stops and depots in a rectangle, then paste the layout elsewhere with a 90-degree
 * rotation. Pure simulation module (no DOM). Paste is planned with the real commands on a shadow state
 * (sandboxPlan, buildPreview.js), so the dry-run cost equals the cost of the real paste; the real paste runs
 * inside game._withUndo, so it is one undoable action.
 *
 * Blueprint JSON: { v:1, w, h, tiles:[{dx,dy,h,rail?,trk?,road?,sig?,stop?,depot?}] }
 *   rail/road: 4-bit masks (DIRS bits: N=1 E=2 S=4 W=8); h: height relative to the lowest tile;
 *   sig: 1 (block) or {type, dir}; stop: {kind:'rail'|'bus'|'truck', axis:'x'|'y'}; depot: {kind, dir}.
 * Tiles that are bridges, tunnels, water, trams or other buildings are not copied (counted in `skipped`).
 */
import { defaultRoadSurfaceFor } from '../road/roadSurface.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { campaignRefusal } from '../../progression/campaignCharge.js';
import { immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';
import { AXIS_BITS } from '../../core/constants.js';
import { getTile, inBounds } from '../../world/map.js';
import { COSTS } from '../../../config/transport/costs.js';
import { canAddBits, checkMoney } from './trackRules.js';
import { sandboxPlan } from './buildPreview.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { companyById } from '../../core/owner.js';
import { invalidateBlocks, buildSignal } from '../signals/signals.js';
import { buildRailStation, buildRoadStop, buildDepot } from '../stations/cmdStation.js';

export const BLUEPRINT_MAX = 20;
export const BLUEPRINT_KEY = 'tt.blueprints.v1';

/** Rotate a DIRS bit clockwise by `r` quarter turns: N(1)->E(2)->S(4)->W(8)->N. */
export function rotBit(bit, r) {
  if (!bit) return 0;
  const order = [1, 2, 4, 8];
  const i = order.indexOf(bit);
  return i < 0 ? 0 : order[(i + (r & 3)) & 3];
}
function rotMask(mask, r) {
  let out = 0;
  for (const b of [1, 2, 4, 8]) if (mask & b) out |= rotBit(b, r);
  return out;
}

/** Relative placement of a tile record after `r` quarter turns: vector (dx,dy) -> (-dy,dx) per turn. */
function rotVec(dx, dy, r) {
  for (let i = 0; i < (r & 3); i++) { const nx = -dy; dy = dx; dx = nx; }
  return { dx, dy };
}

/** Rectangle {x0,y0,x1,y1} normalised (x0<=x1, y0<=y1). */
export function normRect(x0, y0, x1, y1) {
  return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
}

/** True when the tile has nothing a blueprint copies besides plain surface track or stops/depots. */
function copyableTile(t) {
  if (!t) return false;
  if (t.terrain === 'water' || t.overBridge || t.bridgeDeck !== undefined || t.playerBridge) return false;
  if (t.tunnel || t.tunnelPortal || t.playerTunnel) return false;
  if (t.tram) return false;
  return true;
}

/**
 * Copy the player's layout in rect {x0,y0,x1,y1}. Relative to the rect's lowest-left corner after
 * the lowest tile is found; heights are relative to the lowest copied tile.
 * @returns {{ok:boolean, error?:string, blueprint?:object, tiles?:number, skipped?:number}}
 */
export function capture(state, rect) {
  const map = state && state.map;
  if (!map) return { ok: false, error: 'No map' };
  const r = normRect(rect.x0, rect.y0, rect.x1, rect.y1);
  const recs = [];
  let skipped = 0;
  let minH = Infinity;
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.x0; x <= r.x1; x++) {
      if (!inBounds(map, x, y)) continue;
      const t = map.tiles[y * map.width + x];
      if (t.owner === 'rival') continue;
      const b = t.building;
      const stop = b && b.type === 'station' && (b.kind === 'rail' || b.kind === 'bus' || b.kind === 'truck') ? { kind: b.kind, axis: b.axis || 'x' } : null;
      const depot = b && b.type === 'depot' && (b.kind === 'rail' || b.kind === 'road') ? { kind: b.kind, dir: b.dir } : null;
      if (b && !stop && !depot) { skipped++; continue; }
      if (!copyableTile(t)) { skipped++; continue; }
      const rec = { x, y, h: t.height | 0 };
      // stop/depot tiles keep their rail/road masks too: the paste step needs the outward links of a stop
      if (t.rail) { rec.rail = t.rail & 0xf; if (t.trk) rec.trk = t.trk; }
      if (t.road) rec.road = t.road & 0xf;
      if (stop) rec.stop = stop;
      if (depot) rec.depot = depot;
      if (t.signal) rec.sig = t.signal === 1 ? { type: 'block' } : { type: t.signal.type, dir: t.signal.dir };
      if (rec.rail === undefined && rec.road === undefined && !rec.stop && !rec.depot && !rec.sig) continue;
      recs.push(rec);
      minH = Math.min(minH, rec.h);
    }
  }
  if (!recs.length) return { ok: false, error: 'Nothing to copy in this area', skipped };
  const ox = Math.min(...recs.map((q) => q.x)), oy = Math.min(...recs.map((q) => q.y));
  const tiles = recs.map((q) => {
    const o = { dx: q.x - ox, dy: q.y - oy, h: q.h - minH };
    if (q.rail !== undefined) o.rail = q.rail;
    if (q.trk) o.trk = q.trk;
    if (q.road !== undefined) o.road = q.road;
    if (q.sig) o.sig = q.sig;
    if (q.stop) o.stop = q.stop;
    if (q.depot) o.depot = q.depot;
    return o;
  });
  const w = Math.max(...tiles.map((q) => q.dx)) + 1, h = Math.max(...tiles.map((q) => q.dy)) + 1;
  return { ok: true, blueprint: { v: 1, w, h, tiles }, tiles: tiles.length, skipped };
}

/** Rotate a blueprint by `rot` quarter turns (0..3); returns a new blueprint, normalised to (0,0). */
export function rotateBlueprint(bp, rot = 0) {
  const r = ((rot | 0) % 4 + 4) % 4;
  const tiles = bp.tiles.map((q) => {
    const v = rotVec(q.dx, q.dy, r);
    const o = { dx: v.dx, dy: v.dy, h: q.h };
    if (q.rail !== undefined) o.rail = rotMask(q.rail, r);
    if (q.trk) o.trk = q.trk;
    if (q.road !== undefined) o.road = rotMask(q.road, r);
    if (q.sig) o.sig = q.sig.type === 'block' ? { type: 'block' } : { type: q.sig.type, dir: rotBit(q.sig.dir, r) };
    if (q.stop) o.stop = { kind: q.stop.kind, axis: r & 1 ? (q.stop.axis === 'x' ? 'y' : 'x') : q.stop.axis };
    if (q.depot) o.depot = { kind: q.depot.kind, dir: rotBit(q.depot.dir, r) };
    return o;
  });
  const mx = Math.min(...tiles.map((q) => q.dx)), my = Math.min(...tiles.map((q) => q.dy));
  for (const q of tiles) { q.dx -= mx; q.dy -= my; }
  const w = Math.max(...tiles.map((q) => q.dx)) + 1, h = Math.max(...tiles.map((q) => q.dy)) + 1;
  return { v: 1, w, h, tiles };
}

/** Campaign era refusal for one blueprint tile record, or null. */
function lockedItem(state, q) {
  const list = [];
  if (q.rail) list.push(['rail', String(q.trk || 0)]);
  if (q.road) list.push(['road', 'street']);
  if (q.sig) list.push(['signal', q.sig.type]);
  if (q.stop) list.push(q.stop.kind === 'rail' ? ['station', 'rail'] : ['stop', q.stop.kind]);
  if (q.depot) list.push(['depot', q.depot.kind]);
  for (const [category, id] of list) {
    const msg = campaignRefusal(state, category, id);
    if (msg) return msg;
  }
  return null;
}

/** Apply the blueprint's commands at (x,y) on ctx.state (the real or the shadow state). */
function applyBlueprint(ctx, bp, x, y) {
  const state = ctx.state;
  const map = state.map;
  const W = map.width;
  const at = (q) => ({ X: x + q.dx, Y: y + q.dy });
  let cost = 0;
  let count = 0;
  const fail = (error, X, Y) => ({ ok: false, error, badTiles: [{ x: X, y: Y }] });
  const owner = companyById(state, null);
  // campaign era gate for every item first, so a paste is refused whole with the reason
  for (const q of bp.tiles) {
    const locked = lockedItem(state, q);
    if (locked) { const { X, Y } = at(q); return fail(locked, X, Y); }
  }
  // goods of the new track, priced per layer like one job (stations, depots: their own commands)
  const paid = {};
  const addPaid = (goods) => { for (const [k, v] of Object.entries(goods || {})) paid[k] = (paid[k] || 0) + v; };
  for (const layer of ['rail', 'road']) {
    const fresh = bp.tiles.filter((q) => !q.stop && !q.depot && q[layer]
      && (q[layer] & ~(map.tiles[(y + q.dy) * W + x + q.dx][layer] | 0))).length;
    const bill = immediateGoodsBill(state, {}, layer, layer, fresh);
    if (!bill.ok) return bill;
    if (bill.goods) { payGoods(state, bill.goods); addPaid(bill.goods); }
  }
  // 1. surface track and road (stops and depots take their own bits in step 2)
  for (const q of bp.tiles) {
    if (q.stop || q.depot) continue;
    const { X, Y } = at(q);
    const t = map.tiles[Y * W + X];
    for (const layer of ['rail', 'road']) {
      const bits = q[layer];
      if (!bits) continue;
      const want = bits & ~(t[layer] | 0);
      if (!want) continue;
      const err = canAddBits(t, layer, want);
      if (err) return fail(err, X, Y);
      const c = constructionTotal(state, layer === 'rail' ? COSTS.rail : COSTS.road);
      const money = checkMoney(state, c, owner);
      if (money) return fail(money.error, X, Y);
      if (layer === 'road' && !t.road && campaignMatch(state)) t.roadSurface = defaultRoadSurfaceFor(state);
      t[layer] = (t[layer] | 0) | want;
      if (layer === 'rail' && q.trk) t.trk = q.trk;
      if (!t.owner) t.owner = 'company';
      spend(owner, 'construction', c);
      cost += c;
      count++;
    }
  }
  // 2. stops and depots (their commands add the stop/depot tile's own bits and neighbour links)
  for (const q of bp.tiles) {
    if (!q.stop && !q.depot) continue;
    const { X, Y } = at(q);
    const t = map.tiles[Y * W + X];
    let r;
    if (q.stop && q.stop.kind === 'rail') r = buildRailStation(ctx, X, Y, q.stop.axis, 1, { player: true, trk: q.trk | 0 });
    else if (q.stop) r = buildRoadStop(ctx, X, Y, q.stop.kind, { player: true, axis: q.stop.axis });
    else r = buildDepot(ctx, X, Y, q.depot.kind, q.depot.dir, { player: true });
    if (!r || !r.ok) return fail(r ? r.error : 'Build failed', X, Y);
    cost += r.cost || 0;
    addPaid(r.goodsPaid || r.job?.goodsPaid);
    count++;
    if (q.stop) {
      // the stop keeps the outward links of its source tile along its axis (the track next to it)
      const layer = q.stop.kind === 'rail' ? 'rail' : 'road';
      const add = (q[layer] | 0) & (AXIS_BITS[q.stop.axis] || 0);
      if (add) t[layer] = (t[layer] | 0) | add;
    }
  }
  // 3. signals on the straight track just pasted
  for (const q of bp.tiles) {
    if (!q.sig) continue;
    const { X, Y } = at(q);
    const opts = q.sig.type === 'block' ? {} : { type: q.sig.type, dir: q.sig.dir };
    const r = buildSignal(ctx, X, Y, { ...opts, owner: null });
    if (!r || !r.ok) return fail(r ? r.error : 'Signal failed', X, Y);
    cost += r.cost || 0;
    count++;
  }
  invalidateBlocks(state);
  return { ok: true, cost, tiles: count, ...(Object.keys(paid).length ? { goodsPaid: paid } : {}) };
}

/** Bounding box of a list of {x,y} tiles. */
function bboxOf(list) {
  if (!list.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of list) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x0, y0, x1, y1 };
}

/**
 * Dry run of a paste: the blueprint rotated by `rot` and placed with its top-left at (x,y).
 * Refuses (ok:false) when a tile is off the map, when ground heights differ from the blueprint's
 * relative heights (the pattern must match the ground), or when a command refuses.
 * @returns {{ok:boolean, cost?:number, error?:string, errors:{x:number,y:number,error:string}[], plan:object[], area?:object}}
 */
export function planPaste(state, bp, x, y, rot = 0) {
  const map = state.map;
  const rb = rotateBlueprint(bp, rot);
  const errors = [];
  let base = null;
  for (const q of rb.tiles) {
    const X = x + q.dx, Y = y + q.dy;
    if (!inBounds(map, X, Y)) { errors.push({ x: X, y: Y, error: 'Out of map bounds' }); continue; }
    if (base === null && q.h === 0) base = getTile(map, X, Y).height | 0; // anchor: the lowest tile
  }
  if (errors.length) return { ok: false, error: errors[0].error, errors, plan: [] };
  if (base === null) return { ok: false, error: 'Blueprint has no lowest tile', errors, plan: [] };
  for (const q of rb.tiles) {
    const X = x + q.dx, Y = y + q.dy;
    const t = getTile(map, X, Y);
    if ((t.height | 0) - base !== q.h) errors.push({ x: X, y: Y, error: 'Ground heights differ here' });
  }
  if (errors.length) return { ok: false, error: errors[0].error, errors, plan: [] };
  const coords = rb.tiles.map((q) => ({ x: x + q.dx, y: y + q.dy }));
  const res = sandboxPlan(state, coords, (ctx) => applyBlueprint(ctx, rb, x, y));
  if (!res.ok) {
    const bad = res.badTiles || [];
    return { ok: false, error: res.error, errors: bad.map((b) => ({ x: b.x, y: b.y, error: res.error })), plan: res.plan || [] };
  }
  // label the ghost tiles by what they are (renderer buildGhost.js uses kind for the cursor label)
  const kindAt = new Map();
  for (const q of rb.tiles) {
    const k = q.stop ? 'station' : q.depot ? 'depot' : q.sig ? 'signal' : null;
    if (k) kindAt.set((x + q.dx) + ',' + (y + q.dy), k);
  }
  const plan2 = res.plan.map((p) => {
    const k = kindAt.get(p.x + ',' + p.y);
    return k ? { ...p, kind: k } : p;
  });
  return { ok: true, cost: res.cost, errors: [], plan: plan2, area: bboxOf(res.plan), tiles: res.tiles };
}

/**
 * Paste for real through game._withUndo (one undoable action). Returns the same shape as planPaste plus
 * the undo label. opts.dryRun returns the plan only.
 */
export function pasteBlueprint(game, bp, x, y, rot = 0, opts = {}) {
  const plan = planPaste(game.state, bp, x, y, rot);
  if (!plan.ok || opts.dryRun) return plan;
  const rb = rotateBlueprint(bp, rot);
  const coords = rb.tiles.map((q) => ({ x: x + q.dx, y: y + q.dy }));
  const res = game._withUndo('Paste blueprint', coords, {}, () => applyBlueprint(game.ctx, rb, x, y));
  if (!res.ok) return { ok: false, error: res.error, errors: [], plan: [] };
  return { ok: true, cost: res.cost, errors: [], plan: plan.plan, area: plan.area, tiles: res.tiles, ...(res.goodsPaid ? { goodsPaid: res.goodsPaid } : {}) };
}

// ---- named list via injected storage adapter (max BLUEPRINT_MAX) ----

function storageOf(storage) {
  return storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function' ? storage : null;
}
/** @returns {{name:string, blueprint:object}[]} */
export function listBlueprints(storage) {
  const s = storageOf(storage);
  if (!s) return [];
  try { const v = JSON.parse(s.getItem(BLUEPRINT_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeList(s, list) { s.setItem(BLUEPRINT_KEY, JSON.stringify(list)); }
/** Save or replace a named blueprint. Refuses a new name past BLUEPRINT_MAX entries. */
export function saveBlueprint(name, blueprint, storage) {
  const s = storageOf(storage);
  if (!s) return { ok: false, error: 'No storage' };
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return { ok: false, error: 'Name the blueprint' };
  const list = listBlueprints(s);
  const i = list.findIndex((e) => e.name === clean);
  if (i < 0 && list.length >= BLUEPRINT_MAX) return { ok: false, error: 'Blueprint list is full (' + BLUEPRINT_MAX + ')' };
  if (i >= 0) list[i] = { name: clean, blueprint }; else list.push({ name: clean, blueprint });
  writeList(s, list);
  return { ok: true, count: list.length };
}
export function deleteBlueprint(name, storage) {
  const s = storageOf(storage);
  if (!s) return { ok: false, error: 'No storage' };
  const list = listBlueprints(s);
  const next = list.filter((e) => e.name !== name);
  writeList(s, next);
  return { ok: next.length !== list.length, count: next.length };
}
