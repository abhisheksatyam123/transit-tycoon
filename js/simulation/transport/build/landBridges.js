/**
 * Player rail/road valley & water bridges (land bridges).
 * Connects two land heads across lower terrain or water, auto-leveling abutments via bridgePlanner.js.
 */
import { COSTS } from '../../../config/transport/costs.js';
import { bridgeType as lookupBridgeType, bridgeCostMult, bridgeSpanLimits } from '../../../config/transport/bridges.js';
import { roadType as lookupRoadType, MIN_ROAD_LANES, MAX_ROAD_LANES } from '../../../config/transport/roadTypes.js';
import { RAIL_TYPES } from '../../../config/transport/railTypes.js';
import { MAX_BRIDGE_LENGTH, ERR, canAddBits, clearingCost, clearTerrain, coordsOk, checkMoney } from './trackRules.js';
import { DIRS, OPPOSITE, AXIS_BITS, dirBetween } from '../../core/constants.js';
import { defaultRoadSurfaceFor, ROAD_SURFACES } from '../road/roadSurface.js';
const ROAD_SURFACE_IDS = ROAD_SURFACES.map((r) => r.id);
import { linePath, straightAxis, pruneOneWay } from './network.js';
import { inBounds } from '../../world/map.js';
import { getSetting } from '../../core/settings.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { PREPAID, immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';
import { invalidateBlocks } from '../signals/signals.js';
import { tropicZonesReset } from '../../world/climate.js';
import { applyDemolishPenalty } from '../../city/townAuthority.js';
import { findTown } from '../../core/state.js';
import { BRIDGE_HEIGHT_FACTOR, bridgeHeightMult, planSmartBridge } from './bridgePlanner.js';
import {
  isTechDrivenAges,
  isTrackTypeUnlocked,
  isRoadTypeUnlocked,
  isBridgeTypeUnlocked,
  autoBridgeTypeForState,
  getProgressionRequirement,
  isProgressionGated,
  progressionUnlockMessage,
} from '../../progression/techTree.js';
import { unlockRefusal } from '../../progression/unlocks.js';

export { BRIDGE_HEIGHT_FACTOR, bridgeHeightMult };

/**
 * Plan a player land bridge along a straight run of tiles using planSmartBridge:
 * - Straight line (same x or same y), length n >= 3, up to maxLen.
 * - First and last tiles are the heads on land; planSmartBridge auto-levels one or both heads in a
 *   single unified shore-safe terraform pass so banks differing by 1, 2, 3+ levels form a level bridge.
 * - Every interior tile is cleared by at least 1 level and free of blocking structures/same-layer track.
 *
 * @param {object} map
 * @param {{x:number,y:number}[]} pts
 * @param {'rail'|'road'} [layer]
 * @param {number} [maxLen]
 * @param {object} [state] game state, for the terraform settings (height cap, autoslope); optional
 * @returns {{ok:true, deck:Set<number>, over:Map, height:number, levels:object[], levelRaw:number, levelCost:number, spanMult:Map<number,number>, area:object, badTiles:object[]}|{ok:false, error:string, badTiles?:object[]}}
 */
export function planLandBridge(map, pts, layer = 'rail', maxLen = MAX_BRIDGE_LENGTH, state = null) {
  const st = state || { map };
  return planSmartBridge(st, pts, { layer, maxLen });
}

/**
 * Layer of the bridge deck on a tile that also carries ground track of the other layer ('rail'|'road'), else null.
 * Only set for deck tiles over a road or rail (OpenTTD-style); valley and water decks have no overBridge.
 */
const overBridgeLayer = (t) => (t && t.bridgeDeck !== undefined && t.overBridge) || null;

/** A tile belongs to a player-built land bridge deck or head. */
const isPlayerLandBridge = (t) => !!(t && (t.playerBridge || t.bridgeDeck !== undefined));

/**
 * All cells of the player land bridge that (x,y) belongs to: both heads and the deck run between them.
 * Returns [] for anything that is not a player land bridge.
 * @param {object} map
 * @param {number} x
 * @param {number} y
 * @returns {{x:number,y:number}[]}
 */
export function landBridgeCells(map, x, y) {
  const t = map.tiles[y * map.width + x];
  if (!t || !isPlayerLandBridge(t)) return [];
  const layer = overBridgeLayer(t) || (t.rail ? 'rail' : 'road');
  if (!t[layer]) return [];

  const axis = straightAxis(t[layer]);
  if (!axis) return [];
  const cells = [{ x, y }];
  const dirs = axis === 'x' ? [DIRS[3], DIRS[1]] : [DIRS[0], DIRS[2]];

  for (const d of dirs) {
    let cx = x, cy = y;
    for (;;) {
      const nx = cx + d.dx, ny = cy + d.dy;
      if (!inBounds(map, nx, ny)) break;
      const nt = map.tiles[ny * map.width + nx];
      if (!isPlayerLandBridge(nt) || !(nt[layer] & OPPOSITE[d.bit])) break;
      cells.push({ x: nx, y: ny });
      // If this tile is a head (not a deck tile), we reached the end of the bridge in this direction
      if (nt.bridgeDeck === undefined) break;
      cx = nx; cy = ny;
    }
  }
  return cells;
}

/**
 * Build a straight player rail or road land bridge along a drag (head, deck run, head).
 * @param {object} ctx {state}
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {object} [opts]
 * @returns {{ok:true,cost:number,bridgeCost:number,earthworksCost:number,tiles:number,levelTiles:number,deckHeight:number,area:object,bridgeType?:string}|{ok:false,error:string,badTiles?:object[]}}
 */
export function buildLandBridge(ctx, x0, y0, x1, y1, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };

  const pts = linePath(x0, y0, x1, y1);
  const layer = opts.layer === 'road' ? 'road' : 'rail';
  const plan = planLandBridge(map, pts, layer, getSetting(state, 'maxBridgeLength'), state);
  if (!plan.ok) return plan;

  const rType = layer === 'road' && opts.roadType !== undefined && opts.roadType !== null ? lookupRoadType(opts.roadType) : null;
  if (layer === 'road' && opts.roadType !== undefined && opts.roadType !== null && !rType) {
    return { ok: false, error: 'Unknown road type' };
  }
  if (layer === 'road' && opts.roadSurface !== undefined && opts.roadSurface !== null && ROAD_SURFACE_IDS.includes(opts.roadSurface)) {
    const faceErr = unlockRefusal(state, 'surface', opts.roadSurface);
    if (faceErr) return { ok: false, error: faceErr, reason: faceErr };
  }
  const lanesReq = layer === 'road' && !rType && opts.lanes !== undefined && Number.isFinite(+opts.lanes)
    ? Math.min(MAX_ROAD_LANES, Math.max(MIN_ROAD_LANES, Math.round(+opts.lanes))) : 0;
  if (layer === 'road') {
    const roadId = rType ? rType.id : (opts.highway ? 'highway' : lanesReq >= 6 ? 'boulevard' : lanesReq >= 4 ? 'avenue' : 'street');
    if (!isRoadTypeUnlocked(state, roadId)) {
      const req = getProgressionRequirement(state, 'road_' + roadId) || getProgressionRequirement(state, roadId);
      const msg = progressionUnlockMessage(state, 'road_' + roadId) || ('Requires research: ' + (req ? req.name : roadId));
      return { ok: false, error: msg, reason: msg };
    }
  }
  const trk = layer === 'rail' ? (opts.trk | 0) : 0;
  if (layer === 'rail') {
    if (trk && !RAIL_TYPES[trk]) return { ok: false, error: 'Unknown track type' };
    if ((trk || opts.electric) && !isTrackTypeUnlocked(state, trk, !!opts.electric)) {
      if (isProgressionGated(state)) {
        const key = trk === 3 ? 'maglev_rail' : trk === 2 ? 'monorail' : 'electric_rail';
        const req = getProgressionRequirement(state, key);
        const msg = progressionUnlockMessage(state, key) || (req ? ('Requires research: ' + req.name) : ((RAIL_TYPES[trk]?.name || 'Rail') + ' track not yet available'));
        return { ok: false, error: msg, reason: msg };
      }
      return { ok: false, error: `${RAIL_TYPES[trk].name} track not yet available` };
    }
  }

  // Bridge type (config/transport/bridges.js): absent = the standard bridge (no speed cap, base cost). In the campaign
  // even the untyped wooden bridge follows the era table (bridge:wooden, Bronze & Iron).
  if (opts.bridgeType === undefined) {
    const woodErr = unlockRefusal(state, 'bridge', 'wooden');
    if (woodErr) return { ok: false, error: woodErr, reason: woodErr };
  }
  let btype = null, costMult = 1;
  if (opts.bridgeType !== undefined) {
    btype = opts.bridgeType === 'auto' ? autoBridgeTypeForState(state, pts.length) : lookupBridgeType(opts.bridgeType); // auto: fastest that fits
    if (!btype) return { ok: false, error: 'Unknown bridge type' };
    if (!isBridgeTypeUnlocked(state, btype)) {
      if (isTechDrivenAges(state)) {
        const req = getProgressionRequirement(state, btype.id);
        const msg = unlockRefusal(state, 'bridge', btype.id) || (req ? ('Requires research: ' + req.name) : (btype.name + ' bridge not yet available'));
        return { ok: false, error: msg, reason: msg };
      }
      return { ok: false, error: `${btype.name} bridge not yet available` };
    }
    const [minSpan, maxSpan] = bridgeSpanLimits(btype);
    if (pts.length < minSpan) return { ok: false, error: `${btype.name} bridge needs a longer span` };
    if (pts.length > maxSpan) return { ok: false, error: `${btype.name} bridge too long (max ${maxSpan - 2} tiles)`, badTiles: pts.slice(maxSpan) };
    costMult = bridgeCostMult(btype);
  }
  const n = pts.length;
  const axis = pts[0].x === pts[1].x ? 'y' : 'x';
  const bits = AXIS_BITS[axis];
  // Earthworks (plan.levels) are priced separately from bridge deck/heads and billed together atomically.
  let bridgeRaw = 0, changed = plan.levels.length;
  const outer = [];

  for (let k = 0; k < n; k++) {
    const p = pts[k];
    const i = p.y * map.width + p.x;
    const t = map.tiles[i];
    if (plan.deck.has(i)) {
      const surcharge = COSTS[layer] + Math.round((layer === 'road' ? COSTS.bridgeRoad : COSTS.bridgeRail) * costMult);
      bridgeRaw += Math.round(surcharge * plan.spanMult.get(i)) + clearingCost(t);
      changed++;
      continue;
    }
    if ((t[layer] | bits) !== t[layer]) {
      bridgeRaw += COSTS[layer] + clearingCost(t);
      changed++;
    }
  }

  // The outer neighbours of both heads connect to existing track beyond them, if any
  for (const [p, nextP] of [[pts[0], pts[1]], [pts[n - 1], pts[n - 2]]]) {
    const outBit = dirBetween(nextP.x, nextP.y, p.x, p.y);
    const d = DIRS.find((q) => q.bit === outBit);
    if (!d) continue;
    const nx = p.x + d.dx, ny = p.y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (nt[layer] && !canAddBits(nt, layer, OPPOSITE[d.bit])) outer.push({ x: nx, y: ny, bit: OPPOSITE[d.bit] });
  }

  if (changed === 0) return { ok: false, error: ERR.built };
  const cost = constructionTotal(state, plan.levelRaw + bridgeRaw);
  const earthworksCost = plan.levelRaw ? constructionTotal(state, plan.levelRaw) : 0;
  const bridgeCost = cost - earthworksCost;
  const money = opts[PREPAID] ? null : checkMoney(state, cost);
  if (money) return money;
  const newTiles = changed - plan.levels.length;
  const bill = immediateGoodsBill(state, opts, 'flyover', layer, newTiles);
  if (opts.dryRun && !bill.ok) return bill;
  const summary = {
    ok: true,
    cost,
    bridgeCost,
    earthworksCost,
    tiles: n,
    levelTiles: plan.levels.length,
    deckHeight: plan.height,
    area: plan.area,
    ...(btype ? { bridgeType: btype.id } : {}),
  };
  if (opts.dryRun) return { ...summary, newTiles };
  if (!bill.ok) return bill;

  if (plan.levels.length) {
    if (plan.jobs && plan.jobs.length && !state.editor) applyDemolishPenalty(state, plan.jobs);
    for (const c of plan.levels) {
      const t = map.tiles[c.i];
      if (c.clear === 'house') {
        const town = findTown(state, t.building.townId);
        if (town) town.houses = town.houses.filter((h) => h.x !== c.x || h.y !== c.y);
        t.building = null;
        t.owner = null;
      } else if (c.clear === 'forest') {
        clearTerrain(t);
      }
      t.height = c.to;
    }
    tropicZonesReset(map); // sub-tropical zones depend on heights (simulation/world/climate.js)
  }

  for (const p of pts) {
    const i = p.y * map.width + p.x;
    const t = map.tiles[i];
    clearTerrain(t);
    const hadRoad = (t.road | 0) !== 0;
    t[layer] |= bits;
    t.playerBridge = 1;
    if (btype) t.bridgeType = btype.id; // heads and deck alike: a typed bridge tile caps its traffic
    if (plan.deck.has(i)) t.bridgeDeck = plan.height;
    if (layer === 'road') {
      const exp = ROAD_SURFACE_IDS.includes(opts.roadSurface) ? opts.roadSurface : null;
      if (exp) t.roadSurface = exp;
      else if (!hadRoad) { const ds = defaultRoadSurfaceFor(state); if (ds) t.roadSurface = ds; else delete t.roadSurface; }
      if (rType) {
        t.roadType = rType.id;
        t.roadLanes = rType.lanes;
        t.lanes = rType.lanes;
        if (rType.highway) t.highway = 1;
        else { delete t.highway; delete t.roadHighway; }
        if (rType.lanes >= 4) t.avenue = 1;
      } else {
        if (lanesReq) {
          t.roadLanes = lanesReq;
          t.lanes = lanesReq;
          if (lanesReq >= 4) t.avenue = 1;
        }
        if (opts.highway) t.highway = 1;
      }
    } else {
      if (trk) t.trk = trk;
      if (opts.electric) t.elec = 1;
    }
    if (plan.over.has(i)) {
      // ground track of the other layer stays as it is; the deck is only added above it
      t.overBridge = plan.over.get(i);
      if (!t.owner) t.owner = 'company';
      continue;
    }
    delete t.signal;
    if (!t.owner) t.owner = 'company';
    pruneOneWay(t);
  }
  for (const o of outer) map.tiles[o.y * map.width + o.x][layer] |= o.bit;
  invalidateBlocks(state);
  if (!opts[PREPAID]) spend(state.company, 'construction', cost);
  if (bill.goods) payGoods(state, bill.goods);
  return bill.goods ? { ...summary, goodsPaid: bill.goods } : summary;
}
