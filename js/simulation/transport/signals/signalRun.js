/**
 * Drag signals (OpenTTD CMD_BUILD_SIGNALS drag with signal density, autofill along a run).
 *
 * A run is a list of 4-connected rail tiles in drag order (start first). Build mode places a signal on every
 * `spacing`-th tile counted from the start; a tile that already carries a signal counts as a signal (the spacing
 * restarts there). The run stops at the first tile that cannot take a signal (junction, station, depot, bridge,
 * tunnel, gap): like OTTD autofill it never signals beyond a junction or station. Remove mode deletes every signal
 * on the run. UI-only spacing: the caller passes `spacing`; it is never stored in game state.
 */
import { signalRefusal, buildSignal, removeSignal } from './signals.js';
import { checkMoney } from '../build/trackRules.js';
import { connectedNeighbours } from '../build/network.js';
import { dirBetween } from '../../core/constants.js';

/** Clamp a spacing value to the supported range (1..16 tiles); non-numbers give the OTTD default 4. */
export function clampSignalSpacing(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 4;
  return Math.min(16, Math.max(1, n));
}

/**
 * Plan a build run without changing state.
 * @param {object} state game state (map)
 * @param {{x:number,y:number}[]} tiles run in drag order
 * @param {number} [spacing=4]
 * @returns {{positions:{x:number,y:number}[], stopped:{x:number,y:number,error:string}|null}}
 */
export function planSignalRun(state, tiles, spacing = 4) {
  const every = clampSignalSpacing(spacing);
  const positions = [];
  let since = 0; // tiles since the last signal (or run start / existing signal)
  for (const p of tiles) {
    const t = state.map.tiles[p.y * state.map.width + p.x];
    if (t && t.signal) { since = 1; continue; } // existing signal acts as the anchor
    const err = signalRefusal(state, p.x, p.y);
    if (err) return { positions, stopped: { x: p.x, y: p.y, error: err } };
    if (since % every === 0) positions.push({ x: p.x, y: p.y });
    since++;
  }
  return { positions, stopped: null };
}

/**
 * Build or remove signals along a run. Cost is the sum of the per-tile prices (same as single clicks);
 * dryRun prices and checks money for the whole run without changing state.
 * @param {{state:object}} ctx game context
 * @param {{x:number,y:number}[]} tiles
 * @param {{spacing?:number, remove?:boolean, type?:string, dryRun?:boolean}} [opts]
 */
export function buildSignalRun(ctx, tiles, opts = {}) {
  const { state } = ctx;
  if (!tiles || !tiles.length) return { ok: false, error: 'Nothing to do' };
  if (opts.remove) {
    const targets = tiles.filter((p) => state.map.tiles[p.y * state.map.width + p.x]?.signal);
    if (!targets.length) return { ok: false, error: 'No signals on this run' };
    return runEach(ctx, targets, (p, o) => removeSignal(ctx, p.x, p.y, o), opts);
  }
  const plan = planSignalRun(state, tiles, opts.spacing);
  if (!plan.positions.length) {
    return { ok: false, error: plan.stopped ? plan.stopped.error : 'No signal position on this run' };
  }
  return runEach(ctx, plan.positions, (p, o) => buildSignal(ctx, p.x, p.y, { ...o, owner: opts.owner, type: opts.type || 'block' }), opts);
}

/** Price (dry run) every tile first; commit only if the total is affordable. */
function runEach(ctx, targets, fn, opts) {
  let cost = 0;
  for (const p of targets) {
    const r = fn(p, { dryRun: true });
    if (!r.ok) return { ok: false, error: r.error };
    cost += r.cost || 0;
  }
  const money = checkMoney(ctx.state, cost); // the whole run must be affordable, not each tile alone
  if (money) return money;
  if (opts.dryRun) return { ok: true, cost, tiles: targets.length, positions: targets };
  for (const p of targets) {
    const r = fn(p, {});
    if (!r.ok) return { ok: false, error: r.error, cost, tiles: 0 };
  }
  return { ok: true, cost, tiles: targets.length, positions: targets };
}

/* ---- Auto signals along a whole section (OpenLoco CreateSignalsAuto.cpp) ---- */

const tileAt = (state, x, y) => state.map.tiles[y * state.map.width + x];
const keyOf = (p) => p.x + ',' + p.y;

/**
 * Walk one side of a section from `start` through `first`, sharing `seen` with the other side.
 * Stops before a junction (>2 rail connections), a station/depot/no-rail tile, or a loop revisit; a dead end
 * is included as the last tile. Curves, bridges and road crossings are walked through (not signalled later).
 */
function walkSide(state, start, first, seen) {
  const out = [];
  let prev = start;
  let cur = first;
  while (cur && !seen.has(keyOf(cur))) {
    seen.add(keyOf(cur));
    const t = tileAt(state, cur.x, cur.y);
    if (!t || !t.rail || t.building) break;
    const nb = connectedNeighbours(state.map, 'rail', cur.x, cur.y);
    if (nb.length > 2) break; // junction: never part of the section
    out.push(cur);
    if (nb.length < 2) break; // track end
    const next = nb.find((n) => !(n.x === prev.x && n.y === prev.y));
    if (!next) break;
    prev = cur;
    cur = { x: next.x, y: next.y };
  }
  return out;
}

/**
 * Ordered tiles of the rail section containing (x,y): walks both ways from the clicked tile until a junction,
 * station, depot or track end. Returns [] when (x,y) is not plain rail (no rail, station/depot or junction).
 * The list runs from one end of the section to the other, so its order gives the travel direction.
 * @param {object} state
 * @param {number} x @param {number} y
 * @returns {{x:number,y:number}[]}
 */
export function traceRailSection(state, x, y) {
  if (!state || !state.map) return [];
  const map = state.map;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return [];
  const t = tileAt(state, x, y);
  if (!t || !t.rail || t.building) return [];
  const nb = connectedNeighbours(map, 'rail', x, y);
  if (nb.length > 2) return [];
  const start = { x, y };
  const seen = new Set([keyOf(start)]);
  const sideA = nb[0] ? walkSide(state, start, nb[0], seen) : [];
  const sideB = nb[1] ? walkSide(state, start, nb[1], seen) : [];
  return [...sideA.reverse(), start, ...sideB];
}

/**
 * Plan signals along an ordered section (traceRailSection order). Spacing counts every section tile from the
 * first one (same rule as planSignalRun); tiles that cannot carry a signal (curves, bridges, crossings) still
 * count but get none; an existing signal is an anchor. Each position carries the travel direction bit
 * (dirBetween) so a one-way/path section faces one way throughout.
 * @returns {{x:number,y:number,dir:number}[]}
 */
export function planSectionSignals(state, tiles, spacing = 4) {
  const every = clampSignalSpacing(spacing);
  const positions = [];
  let since = 0;
  for (let i = 0; i < tiles.length; i++) {
    const p = tiles[i];
    const t = tileAt(state, p.x, p.y);
    if (t && t.signal) { since = 1; continue; }
    if (signalRefusal(state, p.x, p.y)) { since++; continue; }
    if (since % every === 0) {
      // travel direction along the walk: towards the next tile (the last tile uses its predecessor)
      let dir = 0;
      if (i + 1 < tiles.length) dir = dirBetween(p.x, p.y, tiles[i + 1].x, tiles[i + 1].y);
      else if (i > 0) dir = dirBetween(tiles[i - 1].x, tiles[i - 1].y, p.x, p.y);
      positions.push({ x: p.x, y: p.y, dir });
    }
    since++;
  }
  return positions;
}

/**
 * Auto signals along the whole rail section under (x,y) (Ctrl+click in the signal tool). One action: all
 * signals are priced first and charged together (runEach); dryRun gives the same cost and count for the
 * hover preview. opts.remove removes every signal on the section. Plain-track clicks only (see traceRailSection).
 * @param {{state:object}} ctx
 * @param {number} x @param {number} y
 * @param {{spacing?:number, type?:string, dryRun?:boolean, remove?:boolean, owner?:any}} [opts]
 */
export function buildSignalSection(ctx, x, y, opts = {}) {
  const { state } = ctx;
  const tiles = traceRailSection(state, x, y);
  if (!tiles.length) return { ok: false, error: 'Click plain track to signal a section' };
  if (opts.remove) return buildSignalRun(ctx, tiles, opts);
  const positions = planSectionSignals(state, tiles, opts.spacing);
  if (!positions.length) return { ok: false, error: 'No signal position on this section' };
  return runEach(ctx, positions, (p, o) => buildSignal(ctx, p.x, p.y, { ...o, owner: opts.owner, type: opts.type || 'block', dir: p.dir }), opts);
}
