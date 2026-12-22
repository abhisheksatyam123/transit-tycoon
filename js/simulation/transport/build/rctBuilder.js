/**
 * RollerCoaster Tycoon / Locomotion-inspired piece-by-piece builder for
 * curved roads, curved bridges, elevated viaducts, sloped ramps, and rails.
 *
 * Pure deterministic simulation module (no DOM, no Math.random).
 *
 * Cursor state: { x, y, dir, elev }
 *   - (x, y): next tile to build into
 *   - dir:    0=N, 1=E, 2=S, 3=W (entry travel heading; enters tile from (dir+2)%4)
 *   - elev:   entry elevation level (integer >= 0; > ground height => elevated bridge deck)
 */
import { defaultRoadSurfaceFor } from '../road/roadSurface.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { campaignRefusal } from '../../progression/campaignCharge.js';
import { immediateGoodsBill, payGoods, refundGoods, scaleGoods } from '../../company/campaignEconomy.js';
import { DIRS } from '../../core/constants.js';
import { inBounds } from '../../world/map.js';
import { COSTS } from '../../../config/transport/costs.js';
import { bridgeType as lookupBridgeType, bridgeCostMult } from '../../../config/transport/bridges.js';
import { roadType as roadTypeById } from '../../../config/transport/roadTypes.js';
import { planAutoTunnel, buildTunnel } from './cmdTrack.js';
import { railBuildCost, RAIL_TYPES } from '../../../config/transport/railTypes.js';
import { ERR, canAddBits, clearingCost, clearTerrain, checkMoney, objectBlocks } from './trackRules.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { tileOwnerId, stampTileOwner, companyById, RIVAL_OWNED } from '../../core/owner.js';
import { invalidateBlocks } from '../signals/signals.js';
import { pruneOneWay } from './network.js';
import { levelSpec } from '../road/levelRoad.js';
import { levelFootprint, planLevelFootprint } from '../../world/levelFootprint.js';
import { sandboxPlan } from './buildPreview.js';
import {
  isTechDrivenAges,
  isTrackTypeUnlocked,
  isRoadTypeUnlocked,
  isBridgeTypeUnlocked,
  autoBridgeTypeForState,
  getProgressionRequirement,
  isProgressionGated,
} from '../../progression/techTree.js';
import '../../core/settings.js';

/** Maximum elevation levels above terrain or water for an elevated viaduct/bridge. */
export const RCT_MAX_ELEV_ABOVE = 8;
const MAX_RCT_UNDO_ENTRIES = 30;

/** Piece catalog (RCT / Locomotion palette). */
export const RCT_PIECES = [
  { id: 'left_wide',  label: 'Wide Left 90°',  short: '↶3', turn: -1, radius: 3, allowsSlope: true },
  { id: 'left_med',   label: 'Med Left 90°',   short: '↶2', turn: -1, radius: 2, allowsSlope: true },
  { id: 'left_tight', label: 'Tight Left 90°', short: '↰',  turn: -1, radius: 1, allowsSlope: false },
  { id: 'straight',   label: 'Straight',       short: '↑',  turn: 0,  radius: 0, allowsSlope: true  },
  { id: 'right_tight',label: 'Tight Right 90°',short: '↱',  turn: 1,  radius: 1, allowsSlope: false },
  { id: 'right_med',  label: 'Med Right 90°',  short: '↷2', turn: 1,  radius: 2, allowsSlope: true },
  { id: 'right_wide', label: 'Wide Right 90°', short: '↷3', turn: 1,  radius: 3, allowsSlope: true },
  { id: 's_left',     label: 'S-Bend Left',    short: '⤣',  turn: -1, radius: 0, sBend: true, allowsSlope: false },
  { id: 's_right',    label: 'S-Bend Right',   short: '⤤',  turn: 1,  radius: 0, sBend: true, allowsSlope: false },
];

export const RCT_PIECE_BY_ID = Object.fromEntries(RCT_PIECES.map((p) => [p.id, p]));

/**
 * Slope options (RCT's 3-button row + OpenLoco's steep pair). `steep` entries (dz +-2) are only offered/accepted
 * when the road/rail type carries the `steep: true` trait (OpenLoco ConstructionTab.cpp:695 / :821 / :1033).
 * Per-piece rules (OpenLoco allows slopes on straight + small curve pieces; we differ, see docs below):
 *   straight: -2..2 (steep needs the trait); medium/wide arcs: -1..1 (the one-level step is carried by the arc's
 *   first straight-through tile, rest of the arc stays flat at the exit level so only straight ramps are drawn);
 *   tight (1-tile) curves and S-bends: flat only. A 1-tile corner cannot be a ramp: its entry and exit edges share
 *   a corner, so no deck plane can keep both edge ends at the neighbours' heights (H1 visual4 review: the step).
 */
export const RCT_SLOPES = [
  { id: 'steepdown', dz: -2, label: 'Steep Down (−2)', short: '⇘', steep: true },
  { id: 'down', dz: -1, label: 'Slope Down (−1)', short: '↘' },
  { id: 'flat', dz: 0,  label: 'Level (0)',       short: '→' },
  { id: 'up',   dz: 1,  label: 'Slope Up (+1)',   short: '↗' },
  { id: 'steepup', dz: 2, label: 'Steep Up (+2)', short: '⇗', steep: true },
];

/** Does the road type (layer 'road', by id; default street) or rail track type (layer 'rail', by trk id) allow steep slopes? */
export function steepAllowed(layer, opts = {}) {
  if (layer === 'rail') return !!(RAIL_TYPES[opts.trk | 0] && RAIL_TYPES[opts.trk | 0].steep);
  const rt = roadTypeById(opts.roadType || 'street');
  return !!(rt && rt.steep);
}

/** Slope dz values a piece accepts for the given layer/type (always includes 0). */
export function allowedSlopes(pieceId, layer = 'road', opts = {}) {
  const def = RCT_PIECE_BY_ID[pieceId];
  if (!def || !def.allowsSlope) return [0];
  const out = [0, -1, 1];
  if (pieceId === 'straight' && steepAllowed(layer, opts)) out.push(-2, 2);
  return out.sort((a, b) => a - b);
}

/**
 * Monotone 4-connected quarter-circle walk from (0, 0) heading +u to (R, R) heading +v,
 * expressed in local (u = forward, v = turn-side) integer offsets around circle centre (0, R).
 * @param {number} R integer radius >= 2
 * @returns {{u:number,v:number}[]}
 */
function localQuarterArc(R) {
  let u = R, v = R;
  const rev = [{ u, v }];
  let ru = R, rv = R;
  const err = (pu, pv) => {
    const du = pu / R, dv = (pv - R) / R;
    return Math.abs(du * du + dv * dv - 1);
  };
  while (ru > 0 || rv > 0) {
    let useU;
    if (ru === 0) useU = false;
    else if (rv === 0) useU = true;
    else useU = err(u - 1, v) <= err(u, v - 1);
    if (useU) { u--; ru--; } else { v--; rv--; }
    rev.push({ u, v });
  }
  rev.reverse();
  return rev;
}

/**
 * Compute the exact tile sequence, per-tile connection bitmasks, optional exact ellipse
 * shape [cx, cy, R, R], and next cursor for an RCT piece from `cursor`.
 * @param {{x:number,y:number,dir:number,elev:number}} cursor
 * @param {string} pieceId
 * @param {number} [slope=0] -1 | 0 | 1
 * @returns {{ok:true, steps:{x:number,y:number,bits:number,inDir:number,outDir:number}[], shape:number[]|null, nextCursor:{x:number,y:number,dir:number,elev:number}, slope:number}|{ok:false,error:string}}
 */
export function rctPieceGeometry(cursor, pieceId, slope = 0) {
  const def = RCT_PIECE_BY_ID[pieceId];
  if (!def) return { ok: false, error: `Unknown piece: ${pieceId}` };
  const dz = Math.max(-2, Math.min(2, slope | 0));
  if (dz !== 0 && !def.allowsSlope) {
    return { ok: false, error: 'Tight curves and S-bends cannot slope (use a straight, medium or wide piece)' };
  }
  if (Math.abs(dz) === 2 && pieceId !== 'straight') {
    return { ok: false, error: 'Steep slopes are only supported on straight pieces' };
  }

  const dir = ((cursor.dir | 0) + 4) % 4;
  const F = DIRS[dir];
  const elev = cursor.elev | 0;

  // 1. Straight (flat or sloped ramp)
  if (pieceId === 'straight') {
    const opp = (dir + 2) % 4;
    const bits = DIRS[opp].bit | F.bit;
    return {
      ok: true,
      steps: [{ x: cursor.x, y: cursor.y, bits, inDir: dir, outDir: dir, fromH: elev, toH: elev + dz }],
      shape: null,
      slope: dz,
      nextCursor: { x: cursor.x + F.dx, y: cursor.y + F.dy, dir, elev: elev + dz },
    };
  }

  const exitDir = (dir + def.turn + 4) % 4;
  const S = DIRS[exitDir];

  // 2. S-Bend (3 tiles, shifts 1 tile laterally, preserves heading)
  if (def.sBend) {
    const oppF = (dir + 2) % 4;
    const oppS = (exitDir + 2) % 4;
    const p0 = { x: cursor.x, y: cursor.y, bits: DIRS[oppF].bit | S.bit, inDir: dir, outDir: exitDir };
    const p1 = { x: cursor.x + S.dx, y: cursor.y + S.dy, bits: DIRS[oppS].bit | F.bit, inDir: exitDir, outDir: dir };
    const p2 = { x: cursor.x + F.dx + S.dx, y: cursor.y + F.dy + S.dy, bits: DIRS[oppF].bit | F.bit, inDir: dir, outDir: dir };
    return {
      ok: true,
      steps: [p0, p1, p2],
      shape: null,
      slope: 0,
      nextCursor: { x: cursor.x + 2 * F.dx + S.dx, y: cursor.y + 2 * F.dy + S.dy, dir, elev },
    };
  }

  // 3. Tight 90° turn (1 tile, R=1), always flat (see RCT_PIECES allowsSlope)
  if (def.radius === 1) {
    const oppF = (dir + 2) % 4;
    const bits = DIRS[oppF].bit | S.bit;
    return {
      ok: true,
      steps: [{ x: cursor.x, y: cursor.y, bits, inDir: dir, outDir: exitDir }],
      shape: null,
      slope: 0,
      nextCursor: { x: cursor.x + S.dx, y: cursor.y + S.dy, dir: exitDir, elev },
    };
  }

  // 4. Medium (R=2) or Wide (R=3) smooth 90° circular arc with exact rshape [cx, cy, R, R]
  const R = def.radius;
  const local = localQuarterArc(R);
  const pts = local.map(({ u, v }) => ({
    x: cursor.x + u * F.dx + v * S.dx,
    y: cursor.y + u * F.dy + v * S.dy,
  }));
  const steps = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    let bits = 0;
    let inDir = dir;
    let outDir = exitDir;
    if (i === 0) {
      bits |= DIRS[(dir + 2) % 4].bit;
    } else {
      const prev = pts[i - 1];
      const d = DIRS.findIndex((dd) => dd.dx === prev.x - p.x && dd.dy === prev.y - p.y);
      bits |= DIRS[d].bit;
      inDir = (d + 2) % 4;
    }
    if (i === pts.length - 1) {
      bits |= S.bit;
      outDir = exitDir;
    } else {
      const next = pts[i + 1];
      const d = DIRS.findIndex((dd) => dd.dx === next.x - p.x && dd.dy === next.y - p.y);
      bits |= DIRS[d].bit;
      outDir = d;
    }
    steps.push({ x: p.x, y: p.y, bits, inDir, outDir });
  }
  // slope on an arc: the whole rise happens on the first straight-through tile (drawn as an ordinary ramp);
  // every other tile is a flat deck at the entry (before it) or exit (after it) level
  let rampAt = -1;
  if (dz !== 0) {
    rampAt = steps.findIndex((st) => st.inDir === st.outDir);
    if (rampAt < 0) return { ok: false, error: 'This curve has no straight tile to carry a slope' };
  }
  steps.forEach((st, i) => {
    st.fromH = i < rampAt || rampAt < 0 ? elev : elev + dz;
    st.toH = i < rampAt || rampAt < 0 ? elev : elev + dz;
    if (i === rampAt) { st.fromH = elev; st.toH = elev + dz; }
  });
  const last = pts[pts.length - 1];
  const shape = [cursor.x + R * S.dx, cursor.y + R * S.dy, R, R];
  return {
    ok: true,
    steps,
    shape,
    slope: dz,
    nextCursor: { x: last.x + S.dx, y: last.y + S.dy, dir: exitDir, elev: elev + dz },
  };
}

/**
 * Plan an RCT piece on `map` without mutating state.
 * Handles ground placement, sloped bridge ramps, curved elevated bridges, water spans,
 * and grade-separated overpasses over existing ground track/roads.
 */
export function planRctPiece(state, cursor, pieceId, opts = {}) {
  let core = planRctPieceCore(state, cursor, pieceId, opts);
  // opts.auto (API default off, the builder UI turns it on): a flat straight piece may become an auto bridge
  // span (deck run over a valley/water until the far bank) or an auto tunnel (through a hill that clips the piece)
  // Sloped (ramp) straights: an elevated ramp whose far end is above ground continues as the same auto bridge deck
  // (flat after the ramp); a clipping ramp is not tunnelled (the tunnel portal must sit at the entry ground level).
  if (opts.auto && pieceId === 'straight') {
    if (core.ok) core = extendBridgeSpan(state, cursor, opts, core);
    else if ((opts.slope | 0) === 0) {
      const tn = planTunnelPiece(state, cursor, opts, core);
      if (tn) return tn;
    }
  }
  if (core.ok || !opts.level) return core;
  const lv = pieceLevelSpec(state, cursor, pieceId, opts);
  if (!lv) return core;
  // cut/fill: the piece fails on this ground, so level its footprint to the piece height and re-plan on a shadow
  const { level: _l, ...o } = opts; // eslint-disable-line no-unused-vars
  let lvRes = null;
  const pre = sandboxPlan(state, null, (c) => {
    lvRes = levelFootprint(c, lv.tiles, { height: lv.height });
    if (!lvRes.ok) return { ok: false, error: lvRes.error };
    return planRctPieceCore(c.state, cursor, pieceId, o);
  });
  if (!pre.ok) return pre.error === undefined ? core : pre;
  const { plan: _p, ...plan } = pre; // eslint-disable-line no-unused-vars
  return { ...plan, cost: plan.cost + lvRes.cost, levelCost: lvRes.cost, levelTiles: lvRes.changes, levelHeight: lv.height };
}

/** Longest auto bridge run in tiles (OpenLoco bridges are span-limited too; landBridges uses the type's span). */
export const RCT_AUTO_BRIDGE_MAX = 12;

/**
 * Auto bridge: `first` is a valid flat straight piece whose tile is elevated (deck above ground or water).
 * Keep extending straight decks at the same level until the first tile that is ordinary ground level
 * (the landing head, not included: the next piece builds it). The run is one plan: cost = sum of its pieces.
 * Falls back to the single piece when the far side cannot be reached (clip / blocked / too long).
 */
function extendBridgeSpan(state, cursor, opts, first) {
  const t0 = first.tiles[0];
  if (!first.isBridge || !t0 || !t0.elevated || t0.overBridge) return first;
  // the span continues flat at the (possibly ramped) end level of the first piece
  const { auto: _a, slope: _s, ...o } = opts; // eslint-disable-line no-unused-vars
  const tiles = [...first.tiles];
  let cost = first.cost;
  let cur = first.nextCursor;
  for (let i = 0; i < RCT_AUTO_BRIDGE_MAX; i++) {
    const r = planRctPieceCore(state, cur, 'straight', { ...o, slope: 0 });
    if (!r.ok) return first;
    if (!r.isBridge) {
      return tiles.length === first.tiles.length ? first : { ...first, tiles, cost, nextCursor: cur, autoBridge: true, spanTiles: tiles.length };
    }
    if (r.tiles[0].overBridge) return first;
    tiles.push(...r.tiles);
    cost += r.cost;
    cur = r.nextCursor;
  }
  return first;
}

/**
 * Auto tunnel: a flat straight piece refused because its tile clips (rises by one level) becomes a tunnel
 * starting at that tile as the entry portal (planAutoTunnel finds the same-height exit portal across the hill,
 * <= maxTunnelLength). Returns null (keep the original refusal) when it does not apply or no tunnel fits.
 */
function planTunnelPiece(state, cursor, opts, core) {
  if (!/^Piece clips/.test(core.error || '')) return null;
  const map = state.map;
  if (!inBounds(map, cursor.x, cursor.y)) return null;
  const t = map.tiles[cursor.y * map.width + cursor.x];
  const elev = cursor.elev | 0;
  if (t.terrain === 'water' || (t.height | 0) - elev !== 1) return null;
  const layer = opts.layer === 'rail' ? 'rail' : 'road';
  const dir = ((cursor.dir | 0) + 4) % 4;
  const F = DIRS[dir];
  const found = planAutoTunnel(state, cursor.x, cursor.y, F.dx, F.dy, { layer });
  if (!found.ok) return null;
  const topts = { layer, trk: layer === 'rail' ? (opts.trk | 0) : 0, electric: layer === 'rail' && !!opts.electric };
  const dry = buildTunnel({ state }, cursor.x, cursor.y, found.x1, found.y1, { ...topts, dryRun: true });
  if (!dry.ok) return { ok: false, error: dry.error, ...(dry.badTiles ? { badTiles: dry.badTiles } : {}) };
  const bits = DIRS[(dir + 2) % 4].bit | F.bit;
  const tiles = [];
  const n = Math.abs(found.x1 - cursor.x) + Math.abs(found.y1 - cursor.y) + 1;
  for (let k = 0; k < n; k++) {
    const x = cursor.x + F.dx * k, y = cursor.y + F.dy * k;
    tiles.push({ x, y, idx: y * map.width + x, bits, elevated: false, tunnel: k > 0 && k < n - 1, deckH: t.height | 0, ramp: null, overBridge: null, groundH: t.height | 0 });
  }
  return {
    ok: true, layer, pieceId: 'straight', slope: 0, tiles, shape: null,
    nextCursor: { x: found.x1 + F.dx, y: found.y1 + F.dy, dir, elev: t.height | 0 },
    cost: dry.cost, isBridge: false, isRamp: false, isTunnel: true, tunnelLength: n,
    tunnel: { x0: cursor.x, y0: cursor.y, x1: found.x1, y1: found.y1, ...topts },
  };
}

/** Tiles (road corner vertices under every step, like levelRoad.levelSpec) and height to level a flat piece to; null for ramps. */
function pieceLevelSpec(state, cursor, pieceId, opts) {
  if ((opts.slope | 0) !== 0) return null;
  const geom = rctPieceGeometry(cursor, pieceId, 0);
  if (!geom.ok) return null;
  const spec = levelSpec(state.map, geom.steps);
  return spec ? { tiles: spec.tiles, height: cursor.elev | 0 } : null;
}

function planRctPieceCore(state, cursor, pieceId, opts = {}) {
  const pieceDef = RCT_PIECE_BY_ID[pieceId];
  if (opts && opts.layer === 'rail' && pieceDef && pieceDef.radius === 1) {
    return { ok: false, error: 'Rail tracks cannot take tight 1-tile 90° turns (use Med or Wide curve)' };
  }
  const map = state.map;
  const layer = opts.layer === 'rail' ? 'rail' : 'road';
  const other = layer === 'rail' ? 'road' : 'rail';
  const slope = opts.slope | 0;
  const geom = rctPieceGeometry(cursor, pieceId, slope);
  if (!geom.ok) return geom;

  const elev = cursor.elev | 0;
  const exitElev = geom.nextCursor.elev;
  if (elev < 0 || exitElev < 0) return { ok: false, error: 'Cannot build below sea level' };
  if (Math.abs(slope) === 2 && !steepAllowed(opts.layer === 'rail' ? 'rail' : 'road', opts)) {
    return { ok: false, error: 'Steep slopes need a steep-capable ' + (opts.layer === 'rail' ? 'track type' : 'road type') };
  }

  // Resolve bridge type if any tile will be elevated or over water
  let btype = null;
  let bCostMult = 1;
  if (opts.bridgeType !== undefined) {
    btype = opts.bridgeType === 'auto' ? autoBridgeTypeForState(state, geom.steps.length + 2) : lookupBridgeType(opts.bridgeType);
    if (!btype) return { ok: false, error: 'Unknown bridge type' };
    if (!isBridgeTypeUnlocked(state, btype)) {
      if (isTechDrivenAges(state)) {
        const req = getProgressionRequirement(state, btype.id);
        const msg = req ? `Requires research: ${req.name}` : `${btype.name} bridge not yet available`;
        return { ok: false, error: msg, reason: msg };
      }
      return { ok: false, error: `${btype.name} bridge not yet available` };
    }
    bCostMult = bridgeCostMult(btype);
  }

  // campaign: the one unlock table decides first, with its era message
  const eraGates = [layer === 'rail' ? ['rail', String(opts.trk | 0)] : ['road', opts.roadType || (opts.highway ? 'highway' : (opts.lanes >= 6 ? 'boulevard' : opts.lanes >= 4 ? 'avenue' : 'street'))]];
  if (layer === 'rail' && opts.electric) eraGates.push(['rail', '1']);
  if (layer === 'road' && opts.roadSurface) eraGates.push(['surface', opts.roadSurface]);
  for (const [category, id] of eraGates) {
    const locked = campaignRefusal(state, category, id);
    if (locked) return { ok: false, error: locked, reason: locked };
  }

  // Rail track type validation
  const trk = layer === 'rail' ? (opts.trk | 0) : 0;
  if (layer === 'rail' && !isTrackTypeUnlocked(state, trk, !!opts.electric)) {
    if (isProgressionGated(state)) {
      const key = trk === 3 ? 'maglev_rail' : trk === 2 ? 'monorail' : 'electric_rail';
      const req = getProgressionRequirement(state, key);
      const msg = req ? `Requires research: ${req.name}` : 'Track type not yet available';
      return { ok: false, error: msg, reason: msg };
    }
    return { ok: false, error: 'Track type not yet available' };
  }

  const rType = layer === 'road' && opts.roadType ? roadTypeById(opts.roadType) : null;
  if (layer === 'road') {
    const roadId = rType ? rType.id : (opts.highway ? 'highway' : (opts.lanes >= 6 ? 'boulevard' : opts.lanes >= 4 ? 'avenue' : 'street'));
    if (!isRoadTypeUnlocked(state, roadId)) {
      const req = getProgressionRequirement(state, `road_${roadId}`) || getProgressionRequirement(state, roadId);
      const msg = `Requires research: ${req ? req.name : roadId}`;
      return { ok: false, error: msg, reason: msg };
    }
  }
  const callerOwner = opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const planTiles = [];
  let cost = 0;
  let isBridge = false;
  let isRamp = slope !== 0;

  for (const s of geom.steps) {
    if (!inBounds(map, s.x, s.y)) {
      return { ok: false, error: ERR.bounds, badTiles: [{ x: s.x, y: s.y }] };
    }
    const idx = s.y * map.width + s.x;
    const t = map.tiles[idx];
    const bad = [{ x: s.x, y: s.y }];
    const groundH = t.terrain === 'water' ? 0 : (t.height | 0);
    const sFrom = s.fromH === undefined ? elev : s.fromH;
    const sTo = s.toH === undefined ? elev : s.toH;
    const minTileElev = Math.min(sFrom, sTo);
    const maxTileElev = Math.max(sFrom, sTo);

    if (objectBlocks(t)) return { ok: false, error: ERR.object, badTiles: bad };
    const tOwner = tileOwnerId(t);
    if ((t.owner === 'rival' && t.rivalId == null && callerOwner == null) || (tOwner !== undefined && tOwner !== callerOwner)) return { ok: false, error: RIVAL_OWNED, badTiles: bad };
    if (t.building) return { ok: false, error: 'Blocked by a building', badTiles: bad };
    if (t.tunnel || t.playerTunnel) return { ok: false, error: 'Blocked by a tunnel', badTiles: bad };

    // Water requires at least 1 level of clearance (or flat bank bridge at elev >= 1)
    if (t.terrain === 'water' && minTileElev < 1) {
      return { ok: false, error: 'Bridge over water must be at least 1 level above water (slope up first)', badTiles: bad };
    }
    if (minTileElev < groundH) {
      return { ok: false, error: 'Piece clips into terrain (slope up first)', badTiles: bad };
    }
    if (maxTileElev - groundH > RCT_MAX_ELEV_ABOVE) {
      return { ok: false, error: `Max bridge height is +${RCT_MAX_ELEV_ABOVE} levels above ground`, badTiles: bad };
    }

    const elevated = maxTileElev > groundH || t.terrain === 'water';
    let overBridge = null;
    if (elevated) {
      isBridge = true;
      if (t.bridgeDeck !== undefined || t.playerBridge) {
        return { ok: false, error: 'Blocked by another bridge', badTiles: bad };
      }
      if (t[layer] && t.bridgeDeck === undefined) {
        // Crossing same layer on the ground: require at least +1 clearance above ground
        if (minTileElev <= groundH) {
          return { ok: false, error: 'Overpass must clear the ground track below (+1 level)', badTiles: bad };
        }
        overBridge = layer;
      } else if (t[other]) {
        if (minTileElev <= groundH) {
          return { ok: false, error: 'Overpass must clear the road or rail below (+1 level)', badTiles: bad };
        }
        overBridge = layer;
      }
    } else {
      // Ground-level build
      if (t.bridgeDeck !== undefined) {
        return { ok: false, error: 'Cannot build on a bridge deck at ground level', badTiles: bad };
      }
      const err = canAddBits(t, layer, s.bits);
      if (err) return { ok: false, error: err, badTiles: bad };
    }

    const baseTileCost = layer === 'rail'
      ? railBuildCost(trk, !!opts.electric)
      : COSTS.road + (rType ? rType.costPerTile || 0 : 0); // road types carry costPerTile (no costMult field)
    const bridgeExtra = elevated
      ? Math.round((layer === 'road' ? COSTS.bridgeRoad : COSTS.bridgeRail) * bCostMult)
      : 0;
    cost += baseTileCost + bridgeExtra + (elevated ? 0 : clearingCost(t));

    planTiles.push({
      x: s.x,
      y: s.y,
      idx,
      bits: s.bits,
      elevated,
      deckH: sFrom === sTo ? sFrom : (sFrom + sTo) / 2,
      ramp: sFrom !== sTo ? { dir: s.outDir, fromH: sFrom, toH: sTo } : null,
      overBridge,
      groundH,
    });
  }

  cost = constructionTotal(state, cost);
  if (isBridge) {
    const locked = campaignRefusal(state, 'bridge', btype ? btype.id : 'wooden');
    if (locked) return { ok: false, error: locked, reason: locked };
  }

  return {
    ok: true,
    layer,
    pieceId,
    slope,
    tiles: planTiles,
    shape: geom.shape,
    nextCursor: geom.nextCursor,
    cost,
    isBridge,
    isRamp,
    ...(btype ? { bridgeType: btype.id } : {}),
  };
}

/** Snapshot mutable tile fields so undoRctPiece restores the exact prior tile state. */
function snapshotTile(t) {
  return {
    terrain: t.terrain,
    road: t.road,
    rail: t.rail,
    trk: t.trk,
    elec: t.elec,
    highway: t.highway,
    lanes: t.lanes,
    roadLanes: t.roadLanes,
    roadType: t.roadType,
    roadSurface: t.roadSurface,
    avenue: t.avenue,
    rshape: t.rshape ? [...t.rshape] : undefined,
    playerBridge: t.playerBridge,
    bridgeDeck: t.bridgeDeck,
    bridgeRamp: t.bridgeRamp ? { ...t.bridgeRamp } : undefined,
    bridgeType: t.bridgeType,
    overBridge: t.overBridge,
    overBits: t.overBits,
    owner: t.owner,
    rivalId: t.rivalId,
    signal: t.signal,
    oneWay: t.oneWay,
    trees: t.trees,
    tunnel: t.tunnel,
    playerTunnel: t.playerTunnel,
    tunnelPortal: t.tunnelPortal,
  };
}

function restoreTile(t, snap) {
  for (const k of Object.keys(snap)) {
    if (snap[k] === undefined) delete t[k];
    else t[k] = snap[k];
  }
}

/**
 * Place one RCT-style piece on the map, advancing the cursor and returning an undo record.
 * @param {{state:any}} ctx
 * @param {{x:number,y:number,dir:number,elev:number}} cursor
 * @param {string} pieceId
 * @param {object} [opts]
 */
export function placeRctPiece(ctx, cursor, pieceId, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  let plan = planRctPiece(state, cursor, pieceId, opts);
  if (!plan.ok) return plan;

  const money = checkMoney(state, plan.cost);
  if (money) return money;
  if (plan.tunnel) return opts.dryRun ? plan : placeTunnelPiece(ctx, cursor, plan, opts); // buildTunnel bills itself
  // campaign: goods of the new tiles, priced like a job of the same kind; checked before anything changes
  const pieceLayer = plan.layer;
  const fresh = plan.tiles.filter((p) => p.overBridge || (p.bits & ~(map.tiles[p.idx][pieceLayer] | 0))).length;
  const bill = immediateGoodsBill(state, opts, plan.isBridge ? 'flyover' : pieceLayer, pieceLayer, fresh);
  if (!bill.ok) return bill;
  if (opts.dryRun) return plan;

  // opts.level: the piece only plans on levelled ground -> level for real (heights recorded for undo), then place
  let levelCost = 0;
  const heightSnaps = [];
  if (plan.levelCost !== undefined) {
    const lv = pieceLevelSpec(state, cursor, pieceId, opts);
    for (const c of planLevelFootprint(state, lv.tiles, lv.height).changes) heightSnaps.push({ idx: c.i, h: c.from }); // the cascade moves neighbours too
    const r = levelFootprint(ctx, lv.tiles, { height: lv.height });
    if (!r.ok) return { ok: false, error: r.error };
    levelCost = r.cost;
    const { level: _l, ...o } = opts; // eslint-disable-line no-unused-vars
    plan = planRctPieceCore(state, cursor, pieceId, o);
    if (!plan.ok) return plan;
  }

  const callerOwner = opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const layer = plan.layer;
  const rType = layer === 'road' && opts.roadType ? roadTypeById(opts.roadType) : null;
  const undoSnaps = [];
  const snapSet = new Set();
  const recordSnap = (idx) => {
    if (snapSet.has(idx)) return;
    snapSet.add(idx);
    undoSnaps.push({ idx, snap: snapshotTile(map.tiles[idx]) });
  };

  for (const pt of plan.tiles) {
    const t = map.tiles[pt.idx];
    recordSnap(pt.idx);
    if (!pt.elevated) clearTerrain(t);
    // campaign: a new road tile gets the chosen surface, else the era default (none would count as asphalt)
    if (layer === 'road' && campaignMatch(state) && (opts.roadSurface || !t.road)) t.roadSurface = opts.roadSurface || defaultRoadSurfaceFor(state);

    if (pt.overBridge === layer && t[layer]) {
      // Same-layer overpass: keep ground bits in t[layer], store elevated overpass bits in t.overBits
      t.overBits = (t.overBits | 0) | pt.bits;
      t.overBridge = layer;
    } else {
      t[layer] = (t[layer] | 0) | pt.bits;
      if (pt.overBridge) t.overBridge = pt.overBridge;
    }

    if (layer === 'road') {
      if (rType) {
        t.roadType = rType.id;
        t.lanes = rType.lanes;
        t.roadLanes = t.lanes;
        t.highway = rType.highway ? 1 : 0;
        if (rType.lanes >= 4) t.avenue = 1;
      } else if (opts.lanes) {
        t.lanes = opts.lanes;
        t.roadLanes = t.lanes;
        if (opts.highway) t.highway = 1;
      }
      if (plan.shape && !t.overBridge) t.rshape = [...plan.shape];
    } else {
      if (opts.trk) t.trk = opts.trk | 0;
      if (opts.electric) t.elec = 1;
      if (plan.shape && !t.overBridge) t.rshape = [...plan.shape];
    }

    if (pt.elevated) {
      t.playerBridge = 1;
      t.bridgeDeck = pt.deckH;
      if (pt.ramp) t.bridgeRamp = { ...pt.ramp };
      if (plan.bridgeType) t.bridgeType = plan.bridgeType;
    }

    if (!t.owner) stampTileOwner(t, callerOwner);
    if (!pt.overBridge) {
      delete t.signal;
      pruneOneWay(t);
    }
  }

  const tileElev = (t) => (t.bridgeDeck !== undefined ? Math.round(t.bridgeDeck) : (t.terrain === 'water' ? 0 : (t.height | 0)));

  // Seamlessly stitch entry edge to the previous tile behind cursor only at matching elevation
  const backDir = (cursor.dir + 2) % 4;
  const bx = cursor.x + DIRS[backDir].dx;
  const by = cursor.y + DIRS[backDir].dy;
  if (inBounds(map, bx, by)) {
    const bIdx = by * map.width + bx;
    const bt = map.tiles[bIdx];
    const bMatch = bt.bridgeRamp ? bt.bridgeRamp.toH === cursor.elev : tileElev(bt) === cursor.elev;
    if (bt[layer] && !bt.building && bMatch) {
      recordSnap(bIdx);
      if (bt.overBridge === layer && bt.overBits) bt.overBits |= DIRS[cursor.dir].bit;
      else bt[layer] |= DIRS[cursor.dir].bit;
    }
  }

  // Seamlessly stitch exit edge to existing tile ahead of nextCursor only at matching elevation
  const nx = plan.nextCursor.x;
  const ny = plan.nextCursor.y;
  if (inBounds(map, nx, ny)) {
    const nIdx = ny * map.width + nx;
    const nt = map.tiles[nIdx];
    const nMatch = nt.bridgeRamp ? nt.bridgeRamp.fromH === plan.nextCursor.elev : tileElev(nt) === plan.nextCursor.elev;
    const exitBackBit = DIRS[(plan.nextCursor.dir + 2) % 4].bit;
    if (nt[layer] && !nt.building && nMatch && !canAddBits(nt, layer, exitBackBit)) {
      recordSnap(nIdx);
      if (nt.overBridge === layer && nt.overBits) nt.overBits |= exitBackBit;
      else nt[layer] |= exitBackBit;
    }
  }

  invalidateBlocks(state);
  const payee = companyById(state, callerOwner) || state.company;
  spend(payee, 'construction', plan.cost);
  if (bill.goods) payGoods(state, bill.goods);

  const undoRecord = recordRctUndo(state, callerOwner, cursor, plan.cost + levelCost, undoSnaps, heightSnaps, { goods: bill.goods });
  return {
    ok: true,
    cost: plan.cost + levelCost,
    ...(levelCost || heightSnaps.length ? { levelCost } : {}),
    tiles: plan.tiles.length,
    isBridge: plan.isBridge,
    isRamp: plan.isRamp,
    nextCursor: plan.nextCursor,
    prevCursor: { ...cursor },
    undoRecord,
    ...(bill.goods ? { goodsPaid: bill.goods } : {}),
    ...(plan.bridgeType ? { bridgeType: plan.bridgeType } : {}),
  };
}

/** Place an auto tunnel plan through cmdTrack.buildTunnel, recording every touched tile for undo. */
function placeTunnelPiece(ctx, cursor, plan, opts) {
  const { state } = ctx;
  const map = state.map;
  const tn = plan.tunnel;
  const F = DIRS[((cursor.dir | 0) + 4) % 4];
  const undoSnaps = [];
  const seen = new Set();
  const snap = (x, y) => {
    if (!inBounds(map, x, y)) return;
    const idx = y * map.width + x;
    if (seen.has(idx)) return;
    seen.add(idx);
    undoSnaps.push({ idx, snap: snapshotTile(map.tiles[idx]) });
  };
  for (const t of plan.tiles) snap(t.x, t.y);
  snap(tn.x0 - F.dx, tn.y0 - F.dy); // buildTunnel connects the outer neighbours of both portals
  snap(tn.x1 + F.dx, tn.y1 + F.dy);
  const r = buildTunnel(ctx, tn.x0, tn.y0, tn.x1, tn.y1, { layer: tn.layer, trk: tn.trk, electric: tn.electric });
  if (!r.ok) return r;
  const rType = tn.layer === 'road' && opts.roadType ? roadTypeById(opts.roadType) : null;
  for (const pt of plan.tiles) {
    const t = map.tiles[pt.idx];
    if (rType) {
      t.roadType = rType.id; t.lanes = rType.lanes; t.roadLanes = t.lanes; t.highway = rType.highway ? 1 : 0;
      if (rType.lanes >= 4) t.avenue = 1;
    }
  }
  const callerOwner = opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  // a staged tunnel is a construction job: undo cancels it and returns what it charged
  const goods = r.goodsPaid || r.job?.goodsPaid || null;
  const undoRecord = recordRctUndo(state, callerOwner, cursor, r.cost, undoSnaps, [], { goods, jobId: r.jobId });
  return {
    ok: true, cost: r.cost, tiles: plan.tiles.length, isBridge: false, isRamp: false, isTunnel: true,
    tunnelLength: plan.tunnelLength, nextCursor: plan.nextCursor, prevCursor: { ...cursor },
    undoRecord,
    ...(goods ? { goodsPaid: goods } : {}),
  };
}

/** Record an authoritative RCT undo entry on `state.rctUndoStack` (lazily initialized). */
function recordRctUndo(state, companyId, cursor, cost, snaps, heightSnaps, { goods = null, jobId = null } = {}) {
  if (!Array.isArray(state.rctUndoStack)) state.rctUndoStack = [];
  const prev = state.rctUndoStack.length > 0 ? state.rctUndoStack[state.rctUndoStack.length - 1] : null;
  const id = prev ? prev.id + 1 : 1;
  const entry = {
    id,
    companyId: companyId ?? null,
    peerId: state._activePeerId ?? null,
    prevCursor: { ...cursor },
    cost: Math.max(0, Number(cost) || 0),
    snaps,
    ...(goods ? { goods: { ...goods } } : {}),
    ...(jobId != null ? { jobId } : {}),
    ...(heightSnaps && heightSnaps.length ? { heightSnaps } : {}),
  };
  state.rctUndoStack.push(entry);
  if (state.rctUndoStack.length > MAX_RCT_UNDO_ENTRIES) {
    state.rctUndoStack.splice(0, state.rctUndoStack.length - MAX_RCT_UNDO_ENTRIES);
  }
  return {
    id,
    prevCursor: { ...cursor },
    cost: entry.cost,
    snaps,
    ...(heightSnaps && heightSnaps.length ? { heightSnaps } : {}),
  };
}

/**
 * Undo the last RCT piece (Backspace), restoring tiles and refunding construction cost.
 * Uses the authoritative state-stored `state.rctUndoStack` entry so untrusted client payloads
 * cannot overwrite arbitrary map tiles or inflate refunds.
 */
export function undoRctPiece(ctx, undoRecord) {
  const { state } = ctx;
  if (!state || !Array.isArray(state.rctUndoStack) || state.rctUndoStack.length === 0) {
    return { ok: false, error: 'Nothing to undo' };
  }
  const callerCompanyId = state.activeCompanyId ?? null;
  const callerPeerId = state._activePeerId ?? null;

  let matchIdx = -1;
  if (undoRecord !== undefined && undoRecord !== null) {
    if (typeof undoRecord !== 'object' || !Number.isInteger(undoRecord.id)) {
      return { ok: false, error: 'Invalid undo record' };
    }
    for (let i = state.rctUndoStack.length - 1; i >= 0; i--) {
      const cand = state.rctUndoStack[i];
      if (!cand || cand.id !== undoRecord.id) continue;
      if ((cand.companyId ?? null) !== callerCompanyId) continue;
      if (callerPeerId !== null && (cand.peerId ?? null) !== callerPeerId) continue;
      matchIdx = i;
      break;
    }
    if (matchIdx < 0) return { ok: false, error: 'Invalid undo record' };
    const cand = state.rctUndoStack[matchIdx];
    if (undoRecord.cost !== undefined && undoRecord.cost !== cand.cost) {
      return { ok: false, error: 'Invalid undo record' };
    }
  } else {
    for (let i = state.rctUndoStack.length - 1; i >= 0; i--) {
      const cand = state.rctUndoStack[i];
      if (!cand) continue;
      if ((cand.companyId ?? null) !== callerCompanyId) continue;
      if (callerPeerId !== null && (cand.peerId ?? null) !== callerPeerId) continue;
      matchIdx = i;
      break;
    }
    if (matchIdx < 0) return { ok: false, error: 'Nothing to undo' };
  }

  const entry = state.rctUndoStack[matchIdx];
  const map = state.map;
  for (const { idx } of entry.snaps) {
    const t = map.tiles[idx];
    if (!t) continue;
    const tOwner = tileOwnerId(t);
    if ((t.owner === 'rival' && t.rivalId == null && callerCompanyId == null) || (tOwner !== undefined && tOwner !== callerCompanyId)) {
      return { ok: false, error: RIVAL_OWNED };
    }
  }

  state.rctUndoStack.splice(matchIdx, 1);
  // read before the tiles are restored: did a queued tunnel job finish?
  const jobFinished = entry.jobId != null && !!map.tiles[entry.snaps[0].idx]?.tunnelPortal;
  for (const { idx, snap } of entry.snaps) {
    restoreTile(map.tiles[idx], snap);
  }
  const comp = companyById(state, callerCompanyId) || state.company;
  let refunded = entry.cost;
  let goods = entry.goods || null;
  if (entry.jobId != null) {
    // only what the job still holds: a job cancelled or failed earlier was already refunded
    const jobs = state.construction?.jobs || [];
    const i = jobs.findIndex((j) => j && j.id === entry.jobId && (j.status === 'active' || j.status === 'paused'));
    if (i >= 0) {
      const [job] = jobs.splice(i, 1);
      state.construction.canceled = (state.construction.canceled || 0) + 1;
      const left = 1 - Math.max(0, Math.min(1, Number(job.progress) || 0));
      refunded = Math.round((Number(job.moneyPaid) || 0) * left);
      goods = scaleGoods(job.goodsPaid, left);
    } else if (!jobFinished) {
      refunded = 0;
      goods = null;
    }
  }
  if (refunded > 0 && comp) comp.money += refunded;
  if (goods) refundGoods(state, goods);
  for (const { idx, h } of entry.heightSnaps || []) map.tiles[idx].height = h;
  invalidateBlocks(state);
  return { ok: true, cursor: { ...entry.prevCursor }, refunded, ...(goods ? { goodsRefunded: goods } : {}) };
}
