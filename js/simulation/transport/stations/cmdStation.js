/**
 * Station, road stop and depot commands plus their removal helpers.
 */
import { DIRS, OPPOSITE, AXIS_BITS, DIR_BY_BIT } from '../../core/constants.js';
import { constructionTotal } from '../../company/prices.js';
import { COSTS } from '../../../config/transport/costs.js';
import { getTile, inBounds, markTileDirty, markAreaDirty } from '../../world/map.js';
import { spend } from '../../company/economy.js';
import { companyById, stampOwner, ownerMismatch, RIVAL_OWNED, tileOwnerId, stampTileOwner, isHumanOwner } from '../../core/owner.js';
import { straightAxis } from '../build/network.js';
import { ERR, clearingCost, clearTerrain, coordsOk, checkMoney, canAddBits, objectError } from '../build/trackRules.js';
import { createStation, adjacentStations, spreadOk, refreshKinds, recomputeAcceptance } from './stations.js';
import { levelThenBuild } from '../../world/levelFootprint.js';
import { DEFAULT_STYLE, styleAvailable, styleById } from '../../../config/transport/stationTypes.js';
import { allocId, findStation } from '../../core/state.js';
import { stationTileBits } from '../rail/stationLinks.js';
import { refusalAt } from '../../city/townAuthority.js';
import { getSetting } from '../../core/settings.js';
import { isTrackTypeUnlocked, isProgressionGated } from '../../progression/techTree.js';
import { unlockRefusal, transportRef, isUnlocked } from '../../progression/unlocks.js';
import { queueConstructionJob, registerConstructionExecutors } from '../../city/constructionManager.js';
import { PREPAID, immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';
import { featureOn } from '../../../config/features.js';
import { steepRefused, STEEP_ERR } from '../../world/steep.js';
import { invalidateBlocks } from '../signals/signals.js';
import { deleteOrdersMatching } from '../orders/condOrders.js';
import { extraEngineCount } from '../vehicles/consistEngines.js';

/**
 * Check rail station / depot tech-tree gating when `techTreeGating` is enabled.
 * Starter plain rail stations and depots remain unlocked at start.
 * @returns {null|{ok:false,error:string,reason:string}}
 */
function checkRailTech(state, opts = {}, extraElec = false, extraTrk = 0) {
  if (!isProgressionGated(state)) return null;
  const gate = (key, fallbackKey = null) => {
    const ref = transportRef(key) || (fallbackKey ? transportRef(fallbackKey) : null);
    if (!ref) return null;
    if (isUnlocked(state, ref.category, ref.id)) return null;
    const msg = unlockRefusal(state, ref.category, ref.id) || 'Requires research';
    return { ok: false, error: msg, reason: msg };
  };
  const railType = opts.railType != null ? (opts.railType | 0) : ((opts.trk | 0) || (extraTrk | 0));
  if (railType === 3) return gate('maglev', 'maglev_rail');
  if (railType === 2) return gate('monorail', 'monorail');
  if (opts.electric === true || railType === 1 || extraElec) return gate('elrail', 'electric_rail');
  return null;
}

/** Player station spread limit (settings.stationSpread; default = STATION_SPREAD). */
export function spreadLimit(state) {
  return getSetting(state, 'stationSpread');
}

/**
 * OpenTTD distant_join (station_cmd.cpp:1463,2097,2632,2900): a join to a station that is not next to the new
 * tiles is refused while station.distant_join_stations is off. A join to an adjacent station is never refused.
 * Default on (true): no change.
 * @returns {boolean} true when the join must be refused
 */
export function distantJoinRefused(state, opts, tiles) {
  if (!opts || opts.joinStationId == null) return false;
  if (getSetting(state, 'distantJoinStations') !== false) return false;
  return !adjacentStations(state, tiles).some((st) => st.id === opts.joinStationId);
}

/**
 * Distant join (OpenTTD station picker): the station the player chose with Ctrl+click via
 * opts.joinStationId. Only player builds are checked; the chosen station must exist and stay within the spread limit. Returns null when no join was requested,
 * the station record when valid, or {error} when refused.
 */
function joinTarget(state, opts, kind, tiles) {
  if (!opts || opts.joinStationId == null) return null;
  const st = findStation(state, opts.joinStationId);
  if (!st) return { error: 'No such station to join' };
  if (distantJoinRefused(state, opts, tiles)) return { error: 'Distant join is disabled in game settings' };
  // OpenTTD: any facility may join any own station within spread (a bus stop can join a rail station)
  if (!spreadOk(st, tiles, spreadLimit(state))) return { error: 'Station too spread out' };
  return st;
}

/**
 * True when a non-depot vehicle occupies (x,y) (head, next tile or trailing tiles).
 */
export function vehicleOnTile(state, x, y) {
  for (const v of state.vehicles) {
    if (v.state === 'depot' || (v.kind === 'aircraft' && v.alt > 0)) continue;
    const n = v.kind === 'train' ? Math.ceil(((v.wagons || 0) + extraEngineCount(v)) * 0.5) + 1 : 1;
    for (let i = 0; i < Math.min(n, v.history.length); i++) {
      if (v.history[i].x === x && v.history[i].y === y) return true;
    }
    const nx = v.path[v.pathIndex + 1];
    if (nx && nx.x === x && nx.y === y) return true;
  }
  return false;
}

/**
 * Build a rail station of `length` tiles along `axis` starting at (x,y) (extending +x or +y),
 * as `opts.platforms` parallel platforms (default 1, stacked on the perpendicular axis) in one
 * command. Tiles may be empty land or straight rail along the axis. Adjacent own station tiles
 * merge, unless the merged station would exceed STATION_SPREAD (refused).
 * `opts.style` picks a station style (config/transport/stationTypes.js) available in the current year.
 * @returns {{ok:true,cost:number,stationId:number}|{ok:false,error:string}}
 */
export function buildRailStation(ctx, x, y, axis, length = 1, opts = {}) {
  const { state } = ctx;
  if (opts.owner != null && !companyById(state, opts.owner)) return { ok: false, error: 'Unknown company' };
  const eraErr = unlockRefusal(state, 'station', 'rail');
  if (eraErr) return { ok: false, error: eraErr, reason: eraErr };
  const map = state.map;
  if (axis !== 'x' && axis !== 'y') return { ok: false, error: 'Invalid axis' };
  length = Math.max(1, Math.min(10, Math.floor(length) || 1));
  const platforms = Math.max(1, Math.min(6, Math.floor(opts.platforms) || 1));
  const style = opts.style && opts.style !== DEFAULT_STYLE ? opts.style : null;
  if (style && !styleAvailable('rail', style, state.date.year)) return { ok: false, error: 'Station style not available' };
  const factor = style ? styleById('rail', style).costFactor : 1;
  // track type of the platforms (config/transport/railTypes.js): plain by default; monorail/maglev stations carry tile.trk
  const techErr = checkRailTech(state, opts);
  if (techErr) return techErr;
  const trk = opts.trk | 0;
  if (trk && !isTrackTypeUnlocked(state, trk, !!opts.electric)) return { ok: false, error: 'Track type not yet available' };
  const tiles = [];
  for (let p = 0; p < platforms; p++) {
    for (let i = 0; i < length; i++) {
      tiles.push(axis === 'x' ? { x: x + i, y: y + p } : { x: x + p, y: y + i });
    }
  }
  if (opts.levelGround) return levelThenBuild(ctx, tiles, opts, (c, o) => buildRailStation(c, x, y, axis, length, o)); // simulation/world/levelFootprint.js
  const last = tiles[tiles.length - 1];
  if (!coordsOk(map, x, y, last.x, last.y)) return { ok: false, error: ERR.bounds };
  if (steepRefused(map, tiles)) return { ok: false, error: STEEP_ERR };
  const refused = refusalAt(state, x, y, opts.owner ?? null);
  if (refused) return { ok: false, error: refused };
  let cost = 0;
  for (const p of tiles) {
    const t = getTile(map, p.x, p.y);
    if (t.terrain === 'water') return { ok: false, error: ERR.water };
    if (objectError(t)) return { ok: false, error: objectError(t) };
    if (t.building) return { ok: false, error: ERR[t.building.type] || 'Tile occupied' };
    if (t.road) return { ok: false, error: ERR.track };
    if (t.rail) {
      if ((t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== (opts.owner ?? null)) return { ok: false, error: RIVAL_OWNED };
      const have = straightAxis(t.rail);
      if (have === null) return { ok: false, error: ERR.railCurve };
      if (have !== axis) return { ok: false, error: ERR.railAxis };
      if ((t.trk | 0) !== trk) return { ok: false, error: 'Track type differs here' }; // a station keeps the track type of the line it sits on
    }
    cost += COSTS.railStation + clearingCost(t);
  }
  cost = constructionTotal(state, factor === 1 ? cost : Math.round(cost * factor));
  const money = opts[PREPAID] ? null : checkMoney(state, cost, companyById(state, opts.owner ?? null));
  if (money) return money;
  // Merge rule unchanged: join the first adjacent station. Player builds (opts.player) are refused
  // when that merge would exceed STATION_SPREAD; scenario code is not limited.
  const join = joinTarget(state, opts, 'rail', tiles);
  if (join && join.error) return { ok: false, error: join.error };
  if (join && ownerMismatch(join, opts)) return { ok: false, error: RIVAL_OWNED };
  // a station of another company next door is not joined (OpenTTD builds a separate station)
  const existing = join || adjacentStations(state, tiles).find((st) => !ownerMismatch(st, opts)) || null;
  if (opts.player && existing && !spreadOk(existing, tiles, spreadLimit(state))) return { ok: false, error: 'Station too spread out' };
  const bill = immediateGoodsBill(state, opts, 'station', 'rail', 1);
  if (opts.dryRun) return bill.ok ? { ok: true, cost, stationId: existing ? existing.id : null } : bill;
  if ((getSetting(state, 'realisticConstruction') === true || opts.staged === true) && !opts.instant && isHumanOwner(state, opts.owner ?? null)) {
    const q = queueConstructionJob(ctx, {
      kind: 'station',
      layer: 'rail',
      x0: x, y0: y,
      x1: last.x, y1: last.y,
      axis,
      length,
      tiles,
      opts: { ...opts, staged: false, instant: false },
      requireMaterials: true,
    });
    if (!q.ok) return q;
    return { ok: true, staged: true, queued: true, jobId: q.job.id, job: q.job, cost: q.cost, stationId: null };
  }
  if (!bill.ok) return bill;
  const st = existing || stampOwner(state, createStation(state, x, y), opts.owner ?? null);
  invalidateBlocks(ctx.state);
  const extraDirty = [];
  tiles.forEach((p, i) => {
    const t = map.tiles[p.y * map.width + p.x];
    clearTerrain(t);
    const idx = i % length;
    let bits = stationTileBits(axis, idx, length);
    const [negBit, posBit, dx, dy] = axis === 'x' ? [8, 2, 1, 0] : [1, 4, 0, 1];
    if (idx === 0) {
      const nx = p.x - dx, ny = p.y - dy;
      const nt = getTile(map, nx, ny);
      if (nt && nt.rail && !nt.building && (nt.trk | 0) === trk && ((nt.rail & posBit) || nt.rail === negBit)) {
        bits |= negBit;
        const nextRail = (nt.rail | posBit) & 0xf;
        if (nextRail !== nt.rail) {
          nt.rail = nextRail;
          if ((nx >> 4) !== (p.x >> 4) || (ny >> 4) !== (p.y >> 4)) extraDirty.push({ x: nx, y: ny });
        }
      }
    }
    if (idx === length - 1) {
      const nx = p.x + dx, ny = p.y + dy;
      const nt = getTile(map, nx, ny);
      if (nt && nt.rail && !nt.building && (nt.trk | 0) === trk && ((nt.rail & negBit) || nt.rail === posBit)) {
        bits |= posBit;
        const nextRail = (nt.rail | negBit) & 0xf;
        if (nextRail !== nt.rail) {
          nt.rail = nextRail;
          if ((nx >> 4) !== (p.x >> 4) || (ny >> 4) !== (p.y >> 4)) extraDirty.push({ x: nx, y: ny });
        }
      }
    }
    t.rail = (t.rail | bits) & 0xf;
    if (trk) t.trk = trk; // monorail / maglev platform (lazy field; absent = plain rail)
    delete t.signal; // a signal cannot stay on a station tile
    t.building = { type: 'station', stationId: st.id, kind: 'rail', axis };
    if (style) t.building.style = style;
    stampTileOwner(t, opts.owner ?? null);
    const rec = { x: p.x, y: p.y, kind: 'rail' };
    if (style) rec.style = style;
    st.tiles.push(rec);
  });
  markAreaDirty(map, { x0: x, y0: y, x1: last.x, y1: last.y });
  for (const ep of extraDirty) markTileDirty(map, ep.x, ep.y);
  refreshKinds(st);
  recomputeAcceptance(state, st);
  if (!opts[PREPAID]) spend(companyById(state, opts.owner ?? null), 'construction', cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, stationId: st.id, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/** Owner id of a road tile: null = player ('company'), else the rival id ('rival' tiles, t.rivalId). */
function roadOwnerId(t) { return t.owner === 'rival' ? (t.rivalId ?? null) : null; }

/**
 * Opt-in terminal entrance (setting terminalRoadStops): the single road bit of an existing road end,
 * or opts.dir on clear land next to a road tile that already has the bit pointing back at it.
 * @returns {{dir:number}|{error:string}}
 */
function terminalEntry(map, t, x, y, dir) {
  if (t.road) {
    const bits = t.road;
    if (bits & (bits - 1)) return { error: 'Terminal stops need a road end' };
    return { dir: bits };
  }
  const d = DIR_BY_BIT[dir];
  if (!d) return { error: 'Terminal stop needs a connecting road' };
  const nt = getTile(map, x + d.dx, y + d.dy);
  if (!nt || !nt.road || !(nt.road & OPPOSITE[dir])) return { error: 'Terminal stop needs a connecting road' };
  return { dir };
}

/**
 * Build a drive-through bus/truck stop on a straight road tile (keeps road bits) or on
 * empty land (lays road along opts.axis, default 'x', linking to roads beyond each end).
 * @returns {{ok:true,cost:number,stationId:number}|{ok:false,error:string}}
 */
export function buildRoadStop(ctx, x, y, kind, opts = {}) {
  const { state } = ctx;
  if (opts.owner != null && !companyById(state, opts.owner)) return { ok: false, error: 'Unknown company' };
  const map = state.map;
  if (kind !== 'bus' && kind !== 'truck' && kind !== 'tram') return { ok: false, error: 'Invalid stop kind' };
  const eraErr = unlockRefusal(state, 'stop', kind);
  if (eraErr) return { ok: false, error: eraErr, reason: eraErr };
  if (kind === 'tram' && !featureOn('trams')) return { ok: false, error: 'Trams are disabled' };
  if (!coordsOk(map, x, y)) return { ok: false, error: ERR.bounds };
  if (steepRefused(map, [{ x, y }])) return { ok: false, error: STEEP_ERR };
  const refused = refusalAt(state, x, y, opts.owner ?? null);
  if (refused) return { ok: false, error: refused };
  const t = getTile(map, x, y);
  if (t.terrain === 'water') return { ok: false, error: ERR.water };
  if (objectError(t)) return { ok: false, error: objectError(t) };
  if (t.building) return { ok: false, error: ERR[t.building.type] || 'Tile occupied' };
  if (t.rail) return { ok: false, error: ERR.track };
  // OpenTTD construction.road_stop_on_town_road (station_cmd.cpp, def true): town roads are t.owner 'town' (as simulation/transport/road/cmdOneWay.js); off = no bus/truck stop on them
  if (kind !== 'tram' && t.road && t.owner === 'town' && getSetting(state, 'roadStopOnTownRoad') === false) return { ok: false, error: 'Drive-through stops cannot be built on town roads (game settings)' };
  // OpenTTD construction.road_stop_on_competitor_road (world_settings.ini ~544, def true): a road owned by another company (t.owner 'rival' or 'company' with a different builder; rival id in t.rivalId, player = null) is refused when off
  if (kind !== 'tram' && t.road && (t.owner === 'rival' || t.owner === 'company') && roadOwnerId(t) !== (opts.owner ?? null) && getSetting(state, 'roadStopOnCompetitorRoad') === false) return { ok: false, error: 'Drive-through stops cannot be built on competitor roads (game settings)' };
  // opt-in terminal stop (setting terminalRoadStops, default off): one entrance bit, no through road
  const terminalOn = opts.terminal === true && getSetting(state, 'terminalRoadStops') === true;
  if (terminalOn && kind === 'tram') return { ok: false, error: 'Terminal stops are for bus and truck' };
  let axis;
  let terminalDir = 0;
  if (kind === 'tram') {
    // tram stop: straight tram track only (trams stop there; buses do not); no road bits are added
    if (!t.tram) return { ok: false, error: 'Tram stops need tram track' };
    axis = straightAxis(t.tram);
    if (!axis) return { ok: false, error: 'Tram stops need a straight tram track' };
    if (t.road && (t.road & ~AXIS_BITS[axis])) return { ok: false, error: 'Tram stops need a straight tram track' };
  } else if (terminalOn) {
    const te = terminalEntry(map, t, x, y, opts.dir);
    if (te.error) return { ok: false, error: te.error };
    terminalDir = te.dir;
    axis = straightAxis(terminalDir);
  } else if (t.road) {
    axis = straightAxis(t.road);
    if (!axis) return { ok: false, error: 'Road stops need a straight road' };
  } else axis = opts.axis === 'y' ? 'y' : 'x';
  const style = opts.style && opts.style !== DEFAULT_STYLE ? opts.style : null;
  if (style && !styleAvailable(kind, style, state.date.year)) return { ok: false, error: 'Station style not available' };
  let cost = COSTS.roadStop + clearingCost(t);
  if (style) cost = Math.round(cost * styleById(kind, style).costFactor);
  cost = constructionTotal(state, cost);
  const money = checkMoney(state, cost, companyById(state, opts.owner ?? null));
  if (money) return money;
  const join = joinTarget(state, opts, kind, [{ x, y }]);
  if (join && join.error) return { ok: false, error: join.error };
  if (join && ownerMismatch(join, opts)) return { ok: false, error: RIVAL_OWNED };
  // a station of another company next door is not joined (OpenTTD builds a separate station)
  const existing = join || adjacentStations(state, [{ x, y }]).find((st) => !ownerMismatch(st, opts)) || null;
  if (opts.player && existing && !spreadOk(existing, [{ x, y }], spreadLimit(state))) return { ok: false, error: 'Station too spread out' };
  const bill = immediateGoodsBill(state, opts, 'station', 'road', 1);
  if (!bill.ok) return bill;
  if (opts.dryRun) return { ok: true, cost, stationId: existing ? existing.id : null };
  const st = existing || stampOwner(state, createStation(state, x, y), opts.owner ?? null);
  clearTerrain(t);
  if (terminalDir && !t.road) {
    t.road = terminalDir;
  } else if (!t.road && kind !== 'tram') {
    t.road = AXIS_BITS[axis];
    for (const d of DIRS) {
      if (!(t.road & d.bit)) continue;
      const nx = x + d.dx, ny = y + d.dy;
      const nt = getTile(map, nx, ny);
      if (nt && nt.road && !canAddBits(nt, 'road', OPPOSITE[d.bit])) {
        const nextRoad = nt.road | OPPOSITE[d.bit];
        if (nextRoad !== nt.road) {
          nt.road = nextRoad;
          if ((nx >> 4) !== (x >> 4) || (ny >> 4) !== (y >> 4)) markTileDirty(map, nx, ny);
        }
      }
    }
  }
  t.building = { type: 'station', stationId: st.id, kind, axis };
  if (style) t.building.style = style;
  if (!t.owner) stampTileOwner(t, opts.owner ?? null);
  markTileDirty(map, x, y);
  st.tiles.push(style ? { x, y, kind, style } : { x, y, kind });
  refreshKinds(st);
  recomputeAcceptance(state, st);
  spend(companyById(state, opts.owner ?? null), 'construction', cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, stationId: st.id, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

export const STOP_SIDE_ERR = 'Depot exit would face the side of a station: place it beside plain track or road';

/** True when the tile next to (x,y) in direction `dir` is a stop that a depot exit cannot join from its side. */
export function exitFacesStopSide(map, x, y, kind, dir) {
  const d = DIRS.find((q) => q.bit === dir);
  if (!d || !inBounds(map, x + d.dx, y + d.dy)) return false;
  const nt = map.tiles[(y + d.dy) * map.width + x + d.dx];
  const b = nt && nt.building;
  if (!b || b.type !== 'station' || b.axis == null) return false;
  return !!(OPPOSITE[dir] & ~AXIS_BITS[b.axis]); // a stop only takes links along its own axis
}

/**
 * Build a rail or road depot on empty land with its exit facing `dir`.
 * The depot tile gets the `dir` bit; the adjacent tile gets the opposite bit if it
 * already carries track/road of that kind (and the bit is legal there).
 * @returns {{ok:true,cost:number,depotId:number}|{ok:false,error:string}}
 */
export function buildDepot(ctx, x, y, kind, dir, opts = {}) {
  const { state } = ctx;
  if (opts.owner != null && !companyById(state, opts.owner)) return { ok: false, error: 'Unknown company' };
  const map = state.map;
  if (kind !== 'rail' && kind !== 'road') return { ok: false, error: 'Invalid depot kind' };
  const eraErr = unlockRefusal(state, 'depot', kind);
  if (eraErr) return { ok: false, error: eraErr, reason: eraErr };
  if (![1, 2, 4, 8].includes(dir)) return { ok: false, error: 'Invalid direction' };
  if (!coordsOk(map, x, y)) return { ok: false, error: ERR.bounds };
  if (steepRefused(map, [{ x, y }])) return { ok: false, error: STEEP_ERR };
  const t = getTile(map, x, y);
  if (t.terrain === 'water') return { ok: false, error: ERR.water };
  if (objectError(t)) return { ok: false, error: objectError(t) };
  if (t.building) return { ok: false, error: ERR[t.building.type] || 'Tile occupied' };
  if (t.rail || t.road) return { ok: false, error: ERR.track };
  // OpenTTD: a drive-through stop cannot be entered from its side, so an exit facing one is unusable
  if (exitFacesStopSide(map, x, y, kind, dir)) return { ok: false, error: STOP_SIDE_ERR };
  if (kind === 'rail') {
    const ed = DIRS.find((q) => q.bit === dir);
    const ent = ed && inBounds(map, x + ed.dx, y + ed.dy) ? map.tiles[(y + ed.dy) * map.width + x + ed.dx] : null;
    const depTechErr = checkRailTech(state, opts, !!(ent && ent.elec), (ent && ent.trk) | 0);
    if (depTechErr) return depTechErr;
  }
  let cost = (kind === 'rail' ? COSTS.depotRail : COSTS.depotRoad) + clearingCost(t);
  cost = constructionTotal(state, cost);
  const money = checkMoney(state, cost, companyById(state, opts.owner ?? null));
  if (money) return money;
  const bill = immediateGoodsBill(state, opts, 'station', kind, 1);
  if (!bill.ok) return bill;
  if (opts.dryRun) return { ok: true, cost, depotId: null };
  const id = allocId(state);
  clearTerrain(t);
  t.building = { type: 'depot', depotId: id, kind, dir };
  stampTileOwner(t, opts.owner ?? null);
  t[kind] = dir;
  const d = DIRS.find((q) => q.bit === dir);
  if (inBounds(map, x + d.dx, y + d.dy)) {
    const nx = x + d.dx, ny = y + d.dy;
    const nt = map.tiles[ny * map.width + nx];
    let ntChanged = false;
    if (kind === 'rail' && nt.trk) t.trk = nt.trk; // monorail / maglev depot: carries the track type of its exit (config/transport/railTypes.js)
    if (nt[kind] && !canAddBits(nt, kind, OPPOSITE[dir])) {
      const next = nt[kind] | OPPOSITE[dir];
      if (next !== nt[kind]) { nt[kind] = next; ntChanged = true; }
    }
    if (kind === 'road' && nt.tram) {
      t.tram = dir; // a road depot on tram track: trams enter/leave through its exit
      const nextTram = nt.tram | OPPOSITE[dir];
      if (nextTram !== nt.tram) { nt.tram = nextTram; ntChanged = true; } // the tram track next to it must open toward the depot too (else trams are lost)
    }
    if (ntChanged && ((nx >> 4) !== (x >> 4) || (ny >> 4) !== (y >> 4))) markTileDirty(map, nx, ny);
  }
  markTileDirty(map, x, y);
  const depot = stampOwner(state, { id, kind, x, y, dir }, opts.owner ?? null);
  if (!state.scenario || state.tick > 0) depot.builtDate = { year: state.date.year, month: state.date.month, day: state.date.day };
  state.depots.push(depot);
  spend(companyById(state, opts.owner ?? null), 'construction', cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, depotId: id, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/**
 * Remove a station tile from its station record (tile itself is cleared by caller).
 * Deletes the station when it has no tiles left and drops orders to it.
 */
export function removeStationTile(ctx, x, y) {
  const { state } = ctx;
  const t = getTile(state.map, x, y);
  const st = t && t.building && findStation(state, t.building.stationId);
  if (!st) return;
  st.tiles = st.tiles.filter((p) => p.x !== x || p.y !== y);
  refreshKinds(st);
  if (st.tiles.length === 0) {
    state.stations = state.stations.filter((s) => s !== st);
    for (const v of state.vehicles) {
      if (!v.orders || !v.orders.length) continue;
      // Remove the station's orders while keeping each vehicle on the order it is currently on; conditional
      // targets are renumbered by deleteOrderAt (was: raw filter + index % length, which jumped to another stop).
      const r = deleteOrdersMatching(v.orders, (o) => o.stationId === st.id, v.orderIndex);
      if (r.orders !== v.orders) {
        v.orders = r.orders;
        v.orderIndex = r.orderIndex;
      }
    }
  } else {
    if (st.x === x && st.y === y) { st.x = st.tiles[0].x; st.y = st.tiles[0].y; }
    recomputeAcceptance(state, st);
  }
}

/** Remove a depot record. */
export function removeDepot(ctx, depotId) {
  const { state } = ctx;
  state.depots = state.depots.filter((d) => d.id !== depotId);
  // OpenTTD Depot::~Depot -> OrderBackup::Reset(tile): the depot's order backup goes with it
  if (state.orderBackups) {
    delete state.orderBackups[depotId];
    if (!Object.keys(state.orderBackups).length) delete state.orderBackups;
  }
  for (const v of state.vehicles) {
    if (v.goingToDepot === depotId) v.goingToDepot = null;
  }
}

/** Move station/waypoint name sign to any tile of the station (OpenTTD CmdMoveStationName / CmdMoveWaypointName). */
export function moveStationSign(ctx, id, x, y, opts = {}) {
  const st = ctx.state.stations.find((s) => s.id === id);
  if (!st) return { ok: false, error: 'Unknown station' };
  if (ownerMismatch(st, opts)) return { ok: false, error: RIVAL_OWNED };
  if (!st.tiles.some((t) => t.x === x && t.y === y)) return { ok: false, error: 'Tile is not part of this station' };
  if (opts.dryRun) return { ok: true, cost: 0, x, y };
  if (x === st.x && y === st.y) delete st.signTile;
  else st.signTile = { x, y };
  return { ok: true, cost: 0, x, y };
}

registerConstructionExecutors({ buildRailStation, buildRoadStop, buildDepot });
