import { buildLandBridge, landBridgeCells } from './landBridges.js';
import { planTerraform } from '../../world/cmdTerraform.js';
import { tropicZonesReset } from '../../world/climate.js';
import { unionArea } from '../road/levelRoad.js';
import { getSetting } from '../../core/settings.js';
import { isTrackTypeUnlocked, isRoadTypeUnlocked, isProgressionGated, progressionUnlockMessage } from '../../progression/techTree.js';
import { unlockRefusal, transportRef, isUnlocked } from '../../progression/unlocks.js';
import { queueConstructionJob, registerConstructionExecutors } from '../../city/constructionManager.js';
import { campaignActive } from '../../industry/campaignIndustries.js';
import { PREPAID, immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';
import { featureOn } from '../../../config/features.js';
/**
 * Track commands: buildRail, buildRoad (shared line builder) and demolish.
 */
import { DIRS, OPPOSITE, AXIS_BITS, dirBetween } from '../../core/constants.js';
import { isStationPort } from '../rail/stationLinks.js';
import { constructionTotal } from '../../company/prices.js';
import { getRoadLaneCount, LANE_ADD_COST } from '../road/laneControl.js';
import { MIN_ROAD_LANES, MAX_ROAD_LANES, roadType as roadTypeById } from '../../../config/transport/roadTypes.js';
import { defaultRoadSurfaceFor, ROAD_SURFACES } from '../road/roadSurface.js';
const ROAD_SURFACE_IDS = ROAD_SURFACES.map((r) => r.id);
import { upgradeRoadLine, oneWayDirs, roadTypeLanes } from '../road/roadTypeBuild.js';
import { COSTS } from '../../../config/transport/costs.js';
import { RAIL_TYPES, railBuildCost, railConvertCost } from '../../../config/transport/railTypes.js';
import { linePath, pruneOneWay } from './network.js';
import { pathOk, validShape } from '../../core/shapes.js';
import { CHUNK_SIZE, getTile, inBounds, isLevelTile, markTileDirty, markAreaDirty } from '../../world/map.js';
import { steepRefused, STEEP_ERR } from '../../world/steep.js';
import { straightAxis } from './network.js';
import { spend } from '../../company/economy.js';
import { ERR, MAX_BRIDGE_LENGTH, MAX_TUNNEL_LENGTH, canAddBits, clearingCost, clearTerrain, coordsOk, checkMoney, objectError } from './trackRules.js';
import { removeStationTile, removeDepot, vehicleOnTile } from '../stations/cmdStation.js';
import { airportLayoutFor, airportTypeId, airportType } from '../air/airportTypes.js';
import { sandboxPlan } from './buildPreview.js';

/** Part name of the air depot tile for an airport building (hangar, or helipad for a heliport). */
function airportDepotPart(b) {
  return airportType(airportTypeId(b)).depotPart;
}
import { findTown, findStation } from '../../core/state.js';
import { RIVAL_OWNED, companyById, tileOwnerId, stampTileOwner, isHumanOwner, ownerMismatch } from '../../core/owner.js';
import { demolishRefusal, applyDemolishPenalty } from '../../city/townAuthority.js';
import { magicBulldozer, crossingTunnelsAllowed } from '../../company/cheatFlags.js';
import { recomputeAllAcceptance } from '../stations/stations.js';
import { removeHQ } from '../../company/cmdHQ.js';
import { OBJECT_TYPES } from '../../world/cmdObject.js'; // T31: demolishing any HQ tile removes the whole HQ
import { invalidateBlocks, clearTileReservation } from '../signals/signals.js';
import { clearHouseAt } from '../../city/largeHouses.js';
import { lockParts } from '../water/cmdCanal.js';
import { aqueductCells } from '../water/aqueduct.js';
import { demolishCityBuilding } from '../../city/cityBuildings.js';

/**
 * Plan player bridges for a line. A bridge is a straight run of water tiles (its deck) between two
 * land heads at equal height; deck tiles keep terrain 'water' and carry the layer bits, the same
 * representation legacy bridges use, so rendering and traversal need no special case.
 * @returns {{ok:true,deck:Set<number>}|{ok:false,error:string}}
 */

/** Mark each distinct chunk touched by tile indices dirty once. */
function markIndicesDirty(map, indices) {
  const W = map.width;
  const cols = Math.ceil(W / CHUNK_SIZE);
  const seen = new Set();
  for (const i of indices) {
    const x = i % W;
    const y = (i - x) / W;
    const ck = (y >> 4) * cols + (x >> 4);
    if (seen.has(ck)) continue;
    seen.add(ck);
    markTileDirty(map, x, y);
  }
}

/** Mark each distinct chunk touched by {x,y} coordinates dirty once. */
function markCoordsDirty(map, coords) {
  const cols = Math.ceil(map.width / CHUNK_SIZE);
  const seen = new Set();
  for (const p of coords) {
    if (!p || !inBounds(map, p.x, p.y)) continue;
    const ck = (p.y >> 4) * cols + (p.x >> 4);
    if (seen.has(ck)) continue;
    seen.add(ck);
    markTileDirty(map, p.x, p.y);
  }
}

/** Error text for a locked track type. */
function trackLockMessage(state, trk, electric) {
  return `${RAIL_TYPES[trk].name} track not yet available`;
}

/**
 * Check transport infrastructure tech-tree gating when `techTreeGating` is enabled.
 * Keeps starter steam rail and basic dirt/street roads unlocked at start.
 * @returns {null|{ok:false,error:string,reason:string}}
 */
function checkTrackTech(state, layer, opts = {}, typed = null) {
  if (!isProgressionGated(state)) return null;
  const gate = (key, fallbackKey = null) => {
    const ref = transportRef(key) || (fallbackKey ? transportRef(fallbackKey) : null);
    if (!ref) return null;
    if (isUnlocked(state, ref.category, ref.id)) return null;
    const msg = unlockRefusal(state, ref.category, ref.id) || 'Requires research';
    return { ok: false, error: msg, reason: msg };
  };
  const deny = (msg) => ({ ok: false, error: msg, reason: msg });
  if (layer === 'tram') {
    const msg = unlockRefusal(state, 'tram', 'track');
    return msg ? deny(msg) : null;
  }
  if (layer === 'rail') {
    const railType = opts.railType != null ? (opts.railType | 0) : (opts.trk | 0);
    if (railType === 3) return gate('maglev_rail');
    if (railType === 2) return gate('monorail');
    if (opts.electric === true || railType === 1) return gate('electric_rail');
    if (railType === 0) return gate('steam_rail');
    return null;
  }
  if (layer === 'road') {
    if (typed) {
      if (!isRoadTypeUnlocked(state, typed.id)) return gate(`road_${typed.id}`, typed.id);
      return null;
    }
    if (opts.highway === true && !isRoadTypeUnlocked(state, 'highway')) {
      return gate('road_highway', 'highway');
    }
    const lanes = opts.lanes !== undefined && Number.isFinite(+opts.lanes) ? Math.round(+opts.lanes) : 0;
    if (lanes >= 6 && !isRoadTypeUnlocked(state, 'boulevard')) {
      return gate('road_boulevard', 'boulevard');
    }
    if (lanes >= 4 && !isRoadTypeUnlocked(state, 'avenue')) {
      return gate('road_avenue', 'avenue');
    }
  }
  return null;
}

export function planBridges(map, pts, maxLen = MAX_BRIDGE_LENGTH, state = null, opts = {}) {
  const tiles = pts.map((p) => map.tiles[p.y * map.width + p.x]);
  const water = tiles.map((t) => t.terrain === 'water');
  if (!water.some(Boolean)) return { ok: true, deck: new Set(), heads: new Set(), levels: [], levelRaw: 0, levelArea: null, levelJobs: [] };
  const straight = pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y);
  if (!straight) return { ok: false, error: ERR.water, badTiles: pts.filter((p, k) => water[k]) };
  const deck = new Set();
  const heads = new Set();
  const levels = [];
  const levelMap = new Map();
  let levelRaw = 0;
  let levelArea = null;
  const levelJobs = [];
  const n = pts.length;
  const W = map.width;
  const autoLevel = opts.autoBridge !== false;
  const companyId = opts.owner ?? null;
  let i = 0;
  while (i < n) {
    if (!water[i]) { i++; continue; }
    let j = i;
    while (j < n && water[j]) j++;
    // both heads must be on the line and on land
    if (i === 0 || j >= n) return { ok: false, error: ERR.water, badTiles: pts.slice(i, j) }; // water run ending on the map edge of the line: a head is water
    if (j - i + 2 > maxLen) return { ok: false, error: `Bridge too long (max ${maxLen} tiles)`, badTiles: pts.slice(i + Math.max(0, maxLen - 2), j) };
    const headA = pts[i - 1];
    const headB = pts[j];
    const idxA = headA.y * W + headA.x;
    const idxB = headB.y * W + headB.x;
    const hA = levelMap.has(idxA) ? levelMap.get(idxA) : tiles[i - 1].height;
    const hB = levelMap.has(idxB) ? levelMap.get(idxB) : tiles[j].height;
    if (hA !== hB) {
      if (!autoLevel) {
        return { ok: false, error: 'Bridge heads must be at the same height', badTiles: [headA, headB] };
      }
      let waterH = 0;
      for (let k = i; k < j; k++) {
        if (tiles[k].height > waterH) waterH = tiles[k].height;
      }
      const hiH = Math.max(hA, hB);
      const loH = Math.min(hA, hB);
      const candidates = [hiH];
      if (loH >= waterH + 1) candidates.push(loH);
      const st = state || { map };
      const headsToLevel = [headA, headB];
      const rect = {
        x0: Math.min(headA.x, headB.x),
        y0: Math.min(headA.y, headB.y),
        x1: Math.max(headA.x, headB.x),
        y1: Math.max(headA.y, headB.y),
      };
      let chosen = null;
      let lastErr = '';
      for (const targetH of candidates) {
        const lv = planTerraform(st, 'level', rect, {
          tiles: headsToLevel,
          height: targetH,
          allowShoreLand: true,
          companyId,
        });
        if (lv && lv.ok) {
          const tmp = new Map(levelMap);
          let conflict = false;
          for (const c of lv.changes) {
            if (tmp.has(c.i) && tmp.get(c.i) !== c.to) { conflict = true; break; }
            tmp.set(c.i, c.to);
          }
          const finalA = tmp.has(idxA) ? tmp.get(idxA) : map.tiles[idxA].height;
          const finalB = tmp.has(idxB) ? tmp.get(idxB) : map.tiles[idxB].height;
          if (!conflict && finalA === targetH && finalB === targetH) {
            chosen = lv;
            break;
          }
          lastErr = 'Levelling the bridge heads would disturb the other head';
        } else if (lv && lv.error) {
          lastErr = lv.error;
        }
      }
      if (!chosen) {
        return {
          ok: false,
          error: lastErr ? `Cannot level bridge heads: ${lastErr}` : 'Bridge heads must be at the same height',
          badTiles: [headA, headB],
        };
      }
      for (const c of chosen.changes) {
        if (!levelMap.has(c.i)) {
          levelMap.set(c.i, c.to);
          levels.push(c);
        }
      }
      levelRaw += chosen.raw || 0;
      levelArea = unionArea(levelArea, chosen.area || null);
      if (Array.isArray(chosen.jobs) && chosen.jobs.length) levelJobs.push(...chosen.jobs);
    }
    heads.add(idxA);
    heads.add(idxB);
    for (let k = i; k < j; k++) deck.add(pts[k].y * W + pts[k].x);
    i = j;
  }
  return { ok: true, deck, heads, levels, levelRaw, levelArea, levelJobs };
}

/**
 * Plan a player rail tunnel along a straight run of tiles: the first and last tile are the portals
 * (equal height, free or carrying straight track on the axis), the tiles between are the underground
 * run (no water, building, track or road; each strictly higher than the portals). Interior tiles keep
 * their surface terrain.
 * @returns {{ok:true,inner:Set<number>,portals:Set<number>}|{ok:false,error:string}}
 */
function planTunnel(map, pts, layer = 'rail', maxLen = MAX_TUNNEL_LENGTH, opts = {}) {
  const other = layer === 'rail' ? 'road' : 'rail';
  const n = pts.length;
  if (n < 3) return { ok: false, error: 'Tunnel needs at least one tile between the portals' };
  const straight = pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y);
  if (!straight) return { ok: false, error: 'Tunnels must be straight' };
  if (n > maxLen) return { ok: false, error: `Tunnel too long (max ${maxLen} tiles)` };
  const axis = pts[0].x === pts[1].x ? 'y' : 'x';
  const tiles = pts.map((p) => map.tiles[p.y * map.width + p.x]);
  const a = tiles[0], b = tiles[n - 1];
  if (a.height !== b.height) return { ok: false, error: 'Tunnel portals must be at the same height' };
  for (const [pk, t] of [[0, a], [n - 1, b]]) {
    if (objectError(t)) return { ok: false, error: objectError(t), badTiles: [pts[pk]] };
    if (t.tunnel || t.tunnelPortal || t.playerTunnel) {
      return { ok: false, error: ERR.tunnel, badTiles: [pts[pk]] };
    }
    if (t.bridgeDeck !== undefined || t.playerBridge || t.overBridge) {
      return { ok: false, error: ERR.bridge, badTiles: [pts[pk]] };
    }
    if (t.canal || t.lock || t.aqueduct) {
      return { ok: false, error: 'Tunnel portals need a free tile or straight track on the axis', badTiles: [pts[pk]] };
    }
    if (t.terrain === 'water' || t.building || t[other] || (t[layer] & ~AXIS_BITS[axis])) {
      return { ok: false, error: 'Tunnel portals need a free tile or straight track on the axis', badTiles: [pts[pk]] };
    }
  }
  const inner = new Set();
  for (let k = 1; k < n - 1; k++) {
    const t = tiles[k];
    if (t.terrain === 'water') return { ok: false, error: ERR.water, badTiles: [pts[k]] };
    if (t.canal || t.lock || t.aqueduct) return { ok: false, error: 'Tunnel is blocked by a canal or aqueduct', badTiles: [pts[k]] };
    if (t.building) return { ok: false, error: 'Tunnel is blocked by a building', badTiles: [pts[k]] };
    if (t.rail || t.road) {
      if (!(opts.crossingTunnels && t.playerTunnel && t.tunnel)) return { ok: false, error: 'Tunnel is blocked by track or road', badTiles: [pts[k]] };
    }
    if (t.height <= a.height) return { ok: false, error: 'Tunnel must run higher than its portals', badTiles: [pts[k]] };
    inner.add(pts[k].y * map.width + pts[k].x);
  }
  const portals = new Set([pts[0].y * map.width + pts[0].x, pts[n - 1].y * map.width + pts[n - 1].x]);
  return { ok: true, inner, portals };
}

/** A tile belongs to a player-built tunnel (not a metro tunnel). */
const isPlayerTunnel = (t) => !!(t && t.playerTunnel);

/**
 * All cells of the player tunnel that (x,y) belongs to: both portals and the underground run between
 * them, found by walking along the rail axis from (x,y). Returns [] for anything that is not a player tunnel.
 * @returns {{x:number,y:number}[]}
 */
export function tunnelCells(map, x, y) {
  const t = map.tiles[y * map.width + x];
  if (!isPlayerTunnel(t)) return [];
  const layer = t.rail ? 'rail' : 'road';
  if (!t[layer]) return [];
  const axis = straightAxis(t[layer]);
  if (!axis) return [];
  const cells = [{ x, y }];
  for (const d of (axis === 'x' ? [DIRS[3], DIRS[1]] : [DIRS[0], DIRS[2]])) {
    let cx = x, cy = y;
    let firstStep = true;
    for (;;) {
      const nx = cx + d.dx, ny = cy + d.dy;
      if (!inBounds(map, nx, ny)) break;
      const nt = map.tiles[ny * map.width + nx];
      if (!isPlayerTunnel(nt) || !(nt[layer] & OPPOSITE[d.bit])) break;
      if (firstStep && t.tunnelPortal && !nt.tunnel) break;
      firstStep = false;
      cells.push({ x: nx, y: ny });
      if (nt.tunnelPortal) break;
      cx = nx; cy = ny;
    }
  }
  return cells;
}

/**
 * Build a straight player rail tunnel along a drag (portal, underground run, portal). Portals are
 * ordinary surface track tiles flagged tunnelPortal; the run between them gets tunnel=1 (rendered
 * underground, hidden vehicles) and playerTunnel=1. Costs a normal track tile per tile plus tunnelRail
 * per underground tile. The portals' outer neighbours connect to existing track of the same line.
 * @returns {{ok:true,cost:number,tiles:number}|{ok:false,error:string}}
 */
/**
 * U1b: campaign manual road/tunnel/bridge lines carry opts.builderIds (possibly empty) and must stage as builder-gated jobs.
 * Sandbox, NPC and dry-run callers never pass builderIds, so they keep the old paths.
 */
function campaignBuilderGate(state, opts) {
  return Array.isArray(opts?.builderIds) && !opts.instant && !opts.dryRun
    && campaignActive(state) && isHumanOwner(state, opts.owner ?? null);
}

export function buildTunnel(ctx, x0, y0, x1, y1, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  const layer = opts.layer === 'road' ? 'road' : 'rail';
  const techErr = checkTrackTech(state, layer, opts);
  if (techErr) return techErr;
  const tunnelErr = unlockRefusal(state, 'tunnel', layer);
  if (tunnelErr) return { ok: false, error: tunnelErr, reason: tunnelErr };
  const trk = layer === 'rail' ? (opts.trk | 0) : 0;
  if (trk && !RAIL_TYPES[trk]) return { ok: false, error: 'Unknown track type' };
  if (trk && !isTrackTypeUnlocked(state, trk, !!opts.electric)) return { ok: false, error: progressionUnlockMessage(state, trk === 3 ? 'maglev_rail' : trk === 2 ? 'monorail' : 'electric_rail') || trackLockMessage(state, trk, !!opts.electric) };
  const pts = linePath(x0, y0, x1, y1);
  const allowCross = crossingTunnelsAllowed(state);
  const plan = planTunnel(map, pts, layer, getSetting(state, 'maxTunnelLength'), { ...opts, crossingTunnels: allowCross });
  if (!plan.ok) return plan;
  const n = pts.length;
  const axis = pts[0].x === pts[1].x ? 'y' : 'x';
  const bits = AXIS_BITS[axis];
  let cost = 0, changed = 0;
  const caller = opts.owner !== undefined ? (opts.owner ?? null) : (state.activeCompanyId ?? null);
  const trkBase = layer === 'rail' ? (trk ? railBuildCost(trk) : COSTS.rail) : COSTS.road;
  const outer = [];
  for (let k = 0; k < n; k++) {
    const p = pts[k];
    const i = p.y * map.width + p.x;
    const t = map.tiles[i];
    if (layer === 'rail' && t.rail !== 0 && (t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) {
      return { ok: false, error: RIVAL_OWNED };
    }
    const err = canAddBits(t, layer, bits, false, allowCross);
    if (err) return { ok: false, error: err };
    const elecExtra = layer === 'rail' && opts.electric && !t.elec ? COSTS.electrify : 0;
    if (plan.inner.has(i)) { cost += trkBase + COSTS.tunnelRail + clearingCost(t) + elecExtra; changed++; continue; }
    if ((t[layer] | bits) !== t[layer]) { cost += trkBase + clearingCost(t) + elecExtra; changed++; }
    else if (elecExtra) { cost += elecExtra; changed++; }
  }
  // the outer neighbours of both portals connect to the existing track beyond them, if any
  for (const [p, out] of [[pts[0], -1], [pts[n - 1], 1]]) {
    const d = axis === 'x' ? DIRS[out < 0 ? 3 : 1] : DIRS[out < 0 ? 0 : 2];
    const nx = p.x + d.dx, ny = p.y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (nt[layer] && !canAddBits(nt, layer, OPPOSITE[d.bit])) outer.push({ x: nx, y: ny, bit: OPPOSITE[d.bit] });
  }
  if (changed === 0) return { ok: false, error: ERR.built };
  cost = constructionTotal(state, cost);
  const payee = companyById(state, caller);
  if (opts.owner != null && !payee) return { ok: false, error: 'Unknown company' };
  const money = opts[PREPAID] ? null : checkMoney(state, cost, payee || state.company);
  if (money) return money;
  const bill = immediateGoodsBill(state, opts, 'tunnel', layer, changed);
  if (opts.dryRun) return bill.ok ? { ok: true, cost, tiles: n, newTiles: changed } : bill;
  if ((getSetting(state, 'realisticConstruction') === true || opts.staged === true || campaignBuilderGate(state, opts)) && !opts.instant && isHumanOwner(state, caller)) {
    const q = queueConstructionJob(ctx, {
      kind: 'tunnel',
      layer,
      x0, y0, x1, y1,
      tiles: pts,
      opts: { ...opts, staged: false, instant: false },
      requireMaterials: true,
    });
    if (!q.ok) return q;
    return { ok: true, staged: true, queued: true, jobId: q.job.id, job: q.job, cost: q.cost, tiles: n };
  }
  if (!bill.ok) return bill;
  for (const p of pts) {
    const i = p.y * map.width + p.x;
    const t = map.tiles[i];
    clearTerrain(t);
    t[layer] |= bits;
    if (layer === 'rail') {
      if (trk) t.trk = trk; else if (t.trk) delete t.trk;
      if (opts.electric) t.elec = 1;
    }
    t.playerTunnel = 1;
    if (plan.inner.has(i)) t.tunnel = 1;
    else { t.tunnelPortal = 1; delete t.tunnel; }
    delete t.signal;
    if (!t.owner) stampTileOwner(t, caller);
    pruneOneWay(t);
  }
  for (const o of outer) map.tiles[o.y * map.width + o.x][layer] |= o.bit;
  markCoordsDirty(map, outer.length ? [...pts, ...outer] : pts);
  invalidateBlocks(state);
  if (!opts[PREPAID]) spend(payee || state.company, 'construction', state.editor ? 0 : cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, tiles: n, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/**
 * Walk from a land head at (x,y) in direction d over water deck tiles that carry `bit` on `layer`.
 * @returns {{deck:{x:number,y:number}[], head:{x:number,y:number}|null}}
 */
function walkDeck(map, x, y, d, layer) {
  const deck = [];
  let cx = x, cy = y;
  for (;;) {
    cx += d.dx; cy += d.dy;
    if (!inBounds(map, cx, cy)) return { deck, head: null };
    const ct = map.tiles[cy * map.width + cx];
    if (ct.terrain !== 'water') return { deck, head: ct[layer] & OPPOSITE[d.bit] ? { x: cx, y: cy } : null };
    if (!(ct[layer] & d.bit)) return { deck, head: null };
    deck.push({ x: cx, y: cy });
  }
}

/**
 * All cells of the player bridge that (x,y) belongs to on `layer`: deck tiles plus both heads.
 * Returns [] when the tile is not part of a bridge (plain track/road).
 * @returns {{x:number,y:number}[]}
 */
export function bridgeCells(map, x, y, layer) {
  const t = map.tiles[y * map.width + x];
  if (!t[layer]) return [];
  if (t.terrain === 'water') {
    const axis = straightAxis(t[layer]);
    if (!axis) return [];
    const [da, db] = axis === 'x' ? [DIRS[3], DIRS[1]] : [DIRS[0], DIRS[2]];
    const ends = [walkDeck(map, x, y, da, layer), walkDeck(map, x, y, db, layer)];
    // walk from the deck tile outward: the far side of each walk is the deck (or head) beyond
    const cells = [{ x, y }];
    for (const e of ends) { cells.push(...e.deck); if (e.head) cells.push(e.head); }
    return cells;
  }
  const out = [];
  for (const d of DIRS) {
    if (!(t[layer] & d.bit)) continue;
    const nx = x + d.dx, ny = y + d.dy;
    if (!inBounds(map, nx, ny) || map.tiles[ny * map.width + nx].terrain !== 'water') continue;
    const w = walkDeck(map, x, y, d, layer);
    if (w.deck.length) {
      if (!out.length) out.push({ x, y });
      out.push(...w.deck);
      if (w.head) out.push(w.head);
    }
  }
  return out;
}

/**
 * Build a straight or L-shaped line (x first, then y) of rail or road.
 * Consecutive tiles get mutual bits; the line's ends auto-connect to existing
 * track of the same layer directly beyond them along the line direction.
 * A single-tile build lays a straight piece along opts.axis ('x' default).
 * @param {object} ctx {state}
 * @param {'rail'|'road'} layer
 * @returns {{ok:true,cost:number,tiles:number}|{ok:false,error:string}}
 */
export function buildLine(ctx, layer, x0, y0, x1, y1, opts = {}) {
  // dry run: the real apply runs on a shadow state; `plan` lists every tile it would change (buildPreview.js)
  if (opts && opts.dryRun && opts.plan) { // exact tile plan for the UI ghost (opt-in: ~6 ms state clone on large maps)
    return sandboxPlan(ctx.state, null, (c) => buildLine(c, layer, x0, y0, x1, y1, { ...opts, dryRun: false, instant: true, staged: false }));
  }
  const { state } = ctx;
  const map = state.map;
  if (layer === 'tram' && !featureOn('trams')) return { ok: false, error: 'Trams are disabled' };
  const preTyped = layer === 'road' && opts.roadType !== undefined && opts.roadType !== null ? roadTypeById(opts.roadType) : null;
  const techErr = checkTrackTech(state, layer, opts, preTyped);
  if (techErr) return techErr;
  if (layer === 'road' && opts.roadSurface !== undefined && opts.roadSurface !== null && ROAD_SURFACE_IDS.includes(opts.roadSurface)) {
    const faceErr = unlockRefusal(state, 'surface', opts.roadSurface);
    if (faceErr) return { ok: false, error: faceErr, reason: faceErr };
  }
  if (opts.bridge === true) {
    if ((getSetting(state, 'realisticConstruction') === true || opts.staged === true || campaignBuilderGate(state, opts)) && !opts.instant && !opts.dryRun && isHumanOwner(state, opts.owner ?? null)) {
      const q = queueConstructionJob(ctx, {
        kind: 'flyover',
        layer,
        x0, y0, x1, y1,
        opts: { ...opts, bridge: false, staged: false, instant: false },
        requireMaterials: true,
      });
      if (!q.ok) return q;
      return { ok: true, staged: true, queued: true, jobId: q.job.id, job: q.job, cost: q.cost, tiles: q.job.tiles.length };
    }
    const bRes = buildLandBridge(ctx, x0, y0, x1, y1, { ...opts, layer });
    if (bRes && bRes.ok && !opts.dryRun && !bRes.staged) markAreaDirty(map, bRes.area || { x0, y0, x1, y1 });
    return bRes;
  }
  if (opts.tunnel === true) return buildTunnel(ctx, x0, y0, x1, y1, { ...opts, layer });
  const custom = Array.isArray(opts.path) ? opts.path : null;
  const loop = !!(custom && opts.loop === true);
  if (custom) {
    if (!pathOk(custom, loop)) return { ok: false, error: 'Bad path' };
    for (const p of custom) if (!coordsOk(map, p.x, p.y)) return { ok: false, error: ERR.bounds };
  } else if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  const pts = custom || linePath(x0, y0, x1, y1);
  const n = pts.length;
  const straight = pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y);
  // Ground-mode auto-bridge (water with uneven/elevated banks or dry valley depression), strictly gated on opts.autoBridge === true
  if (opts.autoBridge === true && !custom && (layer === 'rail' || layer === 'road') && straight && n >= 3) {
    const tStart = map.tiles[pts[0].y * map.width + pts[0].x];
    const tEnd = map.tiles[pts[n - 1].y * map.width + pts[n - 1].x];
    if (tStart.terrain !== 'water' && tEnd.terrain !== 'water') {
      const hStart = tStart.height;
      const hEnd = tEnd.height;
      const minEndH = Math.min(hStart, hEnd);
      const maxEndH = Math.max(hStart, hEnd);
      let hasWater = false;
      let hasLowerInterior = false;
      let hasBelowMaxEnd = false;
      let hasSameLayer = false;
      for (let k = 1; k < n - 1; k++) {
        const it = map.tiles[pts[k].y * map.width + pts[k].x];
        if (it.terrain === 'water') hasWater = true;
        if (it.height < minEndH) hasLowerInterior = true;
        if (it.height < maxEndH) hasBelowMaxEnd = true;
        if (it[layer]) hasSameLayer = true;
      }
      const needWaterBridge = hasWater && (hStart !== hEnd || maxEndH > 1);
      const needValleyBridge = !hasWater && !hasSameLayer && (hasLowerInterior || (hasBelowMaxEnd && steepRefused(map, pts)));
      if (needWaterBridge || needValleyBridge) {
        const bridgeOpts = { ...opts, layer, bridge: true };
        const probe = buildLandBridge(ctx, x0, y0, x1, y1, { ...bridgeOpts, dryRun: true });
        if (probe && probe.ok) {
          if (opts.dryRun) return probe;
          if ((getSetting(state, 'realisticConstruction') === true || opts.staged === true || campaignBuilderGate(state, opts)) && !opts.instant && isHumanOwner(state, opts.owner ?? null)) {
            const q = queueConstructionJob(ctx, {
              kind: 'flyover',
              layer,
              x0, y0, x1, y1,
              opts: { ...opts, bridge: false, staged: false, instant: false },
              requireMaterials: true,
            });
            if (!q.ok) return q;
            return { ok: true, staged: true, queued: true, jobId: q.job.id, job: q.job, cost: q.cost, tiles: q.job.tiles.length };
          }
          const bRes = buildLandBridge(ctx, x0, y0, x1, y1, bridgeOpts);
          if (bRes && bRes.ok && !opts.dryRun && !bRes.staged) markAreaDirty(map, bRes.area || { x0, y0, x1, y1 });
          return bRes;
        }
      }
    }
  }
  // Road Builder road type (config/transport/roadTypes.js): opts.roadType sets lanes and highway (opts.lanes/highway are ignored).
  // opts.upgrade converts the existing road tiles of the line in place (up or down); tiles without road are skipped.
  const typed = layer === 'road' && opts.roadType !== undefined && opts.roadType !== null ? roadTypeById(opts.roadType) : null;
  if (layer === 'road' && opts.roadType !== undefined && opts.roadType !== null && !typed) return { ok: false, error: 'Unknown road type' };
  if (typed && opts.upgrade === true) {
    const upSteepPts = pts.filter((p) => !map.tiles[p.y * map.width + p.x].playerBridge);
    if (upSteepPts.length && steepRefused(map, upSteepPts)) return { ok: false, error: STEEP_ERR };
    const uRes = upgradeRoadLine(state, pts, typed, opts);
    if (uRes && uRes.ok && !opts.dryRun) markCoordsDirty(map, pts);
    return uRes;
  }
  // water on the line is only allowed as a bridge deck between two land heads (auto-leveling uneven banks when enabled)
  const plan = planBridges(map, pts, getSetting(state, 'maxBridgeLength'), state, opts);
  if (!plan.ok) return plan;
  // steepLand: no track on steep (double-height) tiles (simulation/world/steep.js); exempt existing bridge heads (playerBridge) and planned water bridge deck/heads
  const steepPts = pts.filter((p) => {
    const idx = p.y * map.width + p.x;
    const t = map.tiles[idx];
    if (t.playerBridge) return false;
    if (plan.deck.has(idx) || (plan.heads && plan.heads.has(idx))) return false;
    return true;
  });
  if (steepPts.length && steepRefused(map, steepPts)) return { ok: false, error: STEEP_ERR };
  // construction.build_on_slopes (default on = no check, TT's historic behaviour)
  if (getSetting(state, 'buildOnSlopes') === false) {
    for (const p of pts) if (!isLevelTile(map, p.x, p.y)) return { ok: false, error: ERR.slope };
  }
  // track type (OpenTTD RailType, config/transport/railTypes.js): 0 = plain rail (default, untouched). Monorail / maglev lines
  // carry tile.trk; existing track of another type on the line is converted (OpenTTD CmdConvertRail).
  const trk = layer === 'rail' ? (opts.trk | 0) : 0;
  if (trk && !RAIL_TYPES[trk]) return { ok: false, error: 'Unknown track type' };
  if (trk && !isTrackTypeUnlocked(state, trk, !!opts.electric)) return { ok: false, error: progressionUnlockMessage(state, trk === 3 ? 'maglev_rail' : trk === 2 ? 'monorail' : 'electric_rail') || trackLockMessage(state, trk, !!opts.electric) };
  const want = new Map(); // tile index -> bits to add
  const add = (x, y, bits) => {
    const i = y * map.width + x;
    want.set(i, (want.get(i) || 0) | bits);
  };
  let startOut, endOut;
  if (loop) {
    for (let i = 0; i < n; i++) {
      const a = pts[i], p = pts[(i + 1) % n], q = pts[(i + n - 1) % n];
      add(a.x, a.y, dirBetween(a.x, a.y, p.x, p.y) | dirBetween(a.x, a.y, q.x, q.y));
    }
    // a closed ring has no ends to connect
  } else if (n === 1) {
    const axis = opts.axis === 'y' ? 'y' : 'x';
    add(x0, y0, AXIS_BITS[axis]);
    startOut = axis === 'x' ? 8 : 1;
    endOut = axis === 'x' ? 2 : 4;
  } else {
    for (let i = 0; i < n; i++) {
      let bits = 0;
      if (i > 0) bits |= dirBetween(pts[i].x, pts[i].y, pts[i - 1].x, pts[i - 1].y);
      if (i < n - 1) bits |= dirBetween(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
      add(pts[i].x, pts[i].y, bits);
    }
    startOut = dirBetween(pts[1].x, pts[1].y, pts[0].x, pts[0].y);
    endOut = dirBetween(pts[n - 2].x, pts[n - 2].y, pts[n - 1].x, pts[n - 1].y);
  }

  // validate the line itself
  for (const p of pts) {
    const i = p.y * map.width + p.x;
    const err = canAddBits(getTile(map, p.x, p.y), layer, want.get(i), plan.deck.has(i));
    if (err) return { ok: false, error: err, badTiles: [{ x: p.x, y: p.y }] };
  }
  // apply the requested highway class to road tiles of this line (upgrade in place / fresh build)
  // requested lane count for road tiles of this line (road tool road types: Street 2 / Avenue 4 / Boulevard 6).
  // Undefined = leave tile.roadLanes alone (legacy). Never downgrades an existing road tile.
  const lanesReq = layer === 'road' && !typed && opts.lanes !== undefined && Number.isFinite(+opts.lanes)
    ? Math.min(MAX_ROAD_LANES, Math.max(MIN_ROAD_LANES, Math.round(+opts.lanes))) : 0;
  const laneSet = new Map(); // tile index -> new roadLanes (only tiles whose lane count increases)
  let hwy = 0;
  if (layer === 'road' && opts.highway === true) {
    for (const p of pts) {
      const i = p.y * map.width + p.x;
      if (map.tiles[i].road) hwy++;
    }
  }
  const caller = opts.owner !== undefined ? (opts.owner ?? null) : (state.activeCompanyId ?? null);
  // optional end connections
  for (const [p, out] of loop ? [] : [[pts[0], startOut], [pts[n - 1], endOut]]) {
    const d = DIRS.find((q) => q.bit === out);
    const nx = p.x + d.dx, ny = p.y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (!nt[layer] && !isStationPort(map, nx, ny, layer, OPPOSITE[out])) continue;
    if (layer === 'rail' && nt.rail !== 0 && (nt.owner === 'company' || nt.owner === 'rival') && tileOwnerId(nt) !== caller) continue;
    const pi = p.y * map.width + p.x;
    if (canAddBits(nt, layer, OPPOSITE[out]) || canAddBits(map.tiles[pi], layer, (want.get(pi) || 0) | out)) continue;
    add(p.x, p.y, out);
    add(nx, ny, OPPOSITE[out]);
  }
  let cost = 0, bridgeRaw = 0, changed = 0, newTiles = 0;
  const base = layer === 'rail' ? COSTS.rail : layer === 'tram' ? COSTS.tram : COSTS.road;
  const onLine = new Set(pts.map((p) => p.y * map.width + p.x));
  const isHwy = layer === 'road' && !typed && opts.highway === true;
  // typed road build: tiles that take the type (fresh road, or existing road narrower than the type), and one-way directions
  const typedSet = new Map(); // tile index -> true
  let typedCost = 0;
  const dirOf = typed && typed.lanesBack === 0 ? oneWayDirs(pts, map.width, opts.oneWayDir === 'reverse') : null; // opts.oneWayDir 'reverse': against the drag
  const trkBase = trk ? railBuildCost(trk) : base;
  for (const [i, bits] of want) {
    const t = map.tiles[i];
    if (layer === 'rail' && t.rail !== 0 && (t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) {
      return { ok: false, error: RIVAL_OWNED };
    }
    const fresh = (t[layer] | bits) !== t[layer];
    if (typed) {
      // never downgrades: an existing road tile takes the type only when the type is wider
      const takes = onLine.has(i) && (!t.road || typed.lanes > roadTypeLanes(t));
      if (!fresh && !takes) continue;
      changed++;
      if (onLine.has(i)) newTiles++;
      if (takes) { typedSet.set(i, true); typedCost += constructionTotal(state, typed.costPerTile); }
      if (onLine.has(i)) {
        if (fresh) {
          if (plan.deck.has(i)) { cost += COSTS.bridgeRoad; bridgeRaw += COSTS.bridgeRoad; }
          else cost += trkBase;
        }
        if (!plan.deck.has(i)) cost += clearingCost(t);
      }
      continue;
    }
    const upgrade = isHwy && t[layer] !== 0 && t.highway !== 1;
    // lane upgrade: fresh tiles count from 2 lanes, existing road tiles from their current count
    const laneOld = t.road ? getRoadLaneCount(t) : 2;
    const laneUp = lanesReq > laneOld && onLine.has(i);
    if (lanesReq && onLine.has(i) && (!t.road || laneUp)) laneSet.set(i, lanesReq); // fresh tiles always take the type's lanes
    // track of another type on this line: converted in place (OpenTTD CmdConvertRail, rail.h RailConvertCost)
    const conv = layer === 'rail' && onLine.has(i) && !!t.rail && (t.trk | 0) !== trk && !plan.deck.has(i);
    if (!fresh && !upgrade && !conv && !laneUp) continue;
    changed++;
    if (onLine.has(i)) newTiles++;
    const laneRaw = laneUp ? LANE_ADD_COST * (lanesReq - laneOld) : 0;
    const elecRaw = onLine.has(i) && opts.electric && layer === 'rail' && !t.elec ? COSTS.electrify : 0;
    if (plan.deck.has(i)) {
      if (fresh) {
        const bStep = layer === 'rail' ? COSTS.bridgeRail : COSTS.bridgeRoad;
        cost += bStep;
        bridgeRaw += bStep;
      }
      cost += laneRaw + elecRaw;
      continue;
    }
    if (conv) { cost += railConvertCost(trk) + elecRaw; continue; }
    if (onLine.has(i)) cost += (fresh ? trkBase : 0) + (isHwy ? base * Math.max(0, 2 - (fresh ? 1 : 0)) : 0) + clearingCost(t) + laneRaw;
    if (elecRaw) cost += elecRaw; // rail selector "electric": catenary too
  }
  const levelTiles = plan.levels ? plan.levels.length : 0;
  if (changed === 0 && levelTiles === 0) return { ok: false, error: ERR.built };
  const earthworksCost = plan.levelRaw > 0 ? constructionTotal(state, plan.levelRaw) : 0;
  const bridgeCost = bridgeRaw > 0 ? constructionTotal(state, bridgeRaw) : 0;
  cost = constructionTotal(state, cost) + typedCost + earthworksCost;
  let resultArea = null;
  if (plan.levelArea) {
    let ax0 = Infinity, ay0 = Infinity, ax1 = -Infinity, ay1 = -Infinity;
    for (const p of pts) {
      if (p.x < ax0) ax0 = p.x; if (p.x > ax1) ax1 = p.x;
      if (p.y < ay0) ay0 = p.y; if (p.y > ay1) ay1 = p.y;
    }
    resultArea = unionArea({ x0: ax0, y0: ay0, x1: ax1, y1: ay1 }, plan.levelArea);
  }
  const bridgeMeta = (plan.deck.size > 0 || levelTiles > 0)
    ? { bridgeCost, earthworksCost, levelTiles, ...(resultArea ? { area: resultArea } : {}) }
    : {};
  const payee = companyById(state, opts.owner ?? null);
  if (opts.owner != null && !payee) return { ok: false, error: 'Unknown company' };
  const money = opts[PREPAID] ? null : checkMoney(state, cost, payee || state.company);
  if (money) return money;
  const jobKind = plan.deck.size > 0 ? 'bridge' : (layer === 'rail' ? 'rail' : 'road');
  // trams are not construction jobs and have no goods price
  const bill = immediateGoodsBill(state, opts, jobKind, layer, layer === 'tram' ? 0 : newTiles);
  if (opts.dryRun) return bill.ok ? { ok: true, cost, tiles: n, newTiles, ...bridgeMeta } : bill;
  const realisticOn = getSetting(state, 'realisticConstruction') === true;
  const isPavedOrHeavyRoad = isHwy
    || (typed && (typed.highway === true || typed.id === 'avenue' || typed.id === 'boulevard'))
    || lanesReq >= 4
    || opts.paved === true;
  const shouldStage = !opts.instant && isHumanOwner(state, caller) && (
    opts.staged === true || campaignBuilderGate(state, opts) ||
    (realisticOn && (layer === 'rail' || plan.deck.size > 0 || isPavedOrHeavyRoad))
  );
  if (shouldStage) {
    const q = queueConstructionJob(ctx, {
      kind: jobKind,
      layer,
      x0, y0, x1, y1,
      tiles: pts,
      opts: { ...opts, staged: false, instant: false },
      requireMaterials: true,
    });
    if (!q.ok) return q;
    return { ok: true, staged: true, queued: true, jobId: q.job.id, job: q.job, cost: q.cost, tiles: n };
  }
  if (!bill.ok) return bill;
  if (plan.levels && plan.levels.length) {
    if (plan.levelJobs && plan.levelJobs.length && !state.editor) {
      applyDemolishPenalty(state, plan.levelJobs);
    }
    for (const c of plan.levels) {
      const lt = map.tiles[c.i];
      if (c.clear === 'house' && lt.building && lt.building.type === 'house') {
        const town = findTown(state, lt.building.townId);
        if (town) town.houses = town.houses.filter((h) => h.x !== c.x || h.y !== c.y);
        lt.building = null;
        lt.owner = null;
      } else if (c.clear === 'forest') {
        clearTerrain(lt);
      }
      lt.height = c.to;
    }
    tropicZonesReset(map);
  }
  const shapeOk = layer === 'road' && !!custom && validShape(opts.shape);
  for (const [i, bits] of want) {
    const t = map.tiles[i];
    if (onLine.has(i) && !plan.deck.has(i)) clearTerrain(t);
    if (layer === 'rail' && (t.rail | bits) !== t.rail) delete t.signal; // new rail bits: signal no longer on straight track
    // drawn shape (Circle / Curve, simulation/core/shapes.js geom): new road tiles remember the exact ellipse so the renderer keeps it
    // round when other roads join later; any other new road tile drops a stale one. An existing road tile the shape
    // runs over (a junction with that road now) takes the shape when it has none, so neighbouring junctions on the
    // ring stay on the ellipse too; a tile with its own stored shape keeps it.
    if (layer === 'road' && onLine.has(i)) {
      if (!(t.road | 0)) { if (shapeOk) t.rshape = opts.shape.slice(); else delete t.rshape; }
      else if (shapeOk && !t.rshape) t.rshape = opts.shape.slice();
    }
    const hadRoad = (t.road | 0) !== 0;
    t[layer] |= bits;
    if (layer === 'road' && onLine.has(i) && !t.bridge) { // surface: explicit tool surface wins; else era default for NEW tiles only (old tiles keep theirs)
      const exp = ROAD_SURFACE_IDS.includes(opts.roadSurface) ? opts.roadSurface : null;
      if (exp) t.roadSurface = exp;
      else if (!hadRoad) { const ds = defaultRoadSurfaceFor(state); if (ds) t.roadSurface = ds; else delete t.roadSurface; }
    }
    if (layer === 'rail' && onLine.has(i)) {
      if (trk) t.trk = trk; else if (t.trk) delete t.trk; // lazy track type (absent = plain rail)
      if (opts.electric) t.elec = 1;
    }
    if (isHwy) t.highway = 1;
    if (typedSet.has(i)) {
      t.roadType = typed.id;
      t.roadLanes = typed.lanes;
      if (typed.highway) t.highway = 1;
      else { delete t.highway; delete t.roadHighway; }
      const dir = dirOf && dirOf.get(i);
      if (dir) t.oneWay = dir; else delete t.oneWay; // pruned below when the tile is not plain straight road
    }
    if (laneSet.has(i)) t.roadLanes = laneSet.get(i);
    if (!t.owner) {
      stampTileOwner(t, caller);
    }
  }
  for (const i of want.keys()) pruneOneWay(map.tiles[i]); // T42: a junction or rail crossing is never one-way
  if (plan.levels && plan.levels.length && plan.levelArea) markAreaDirty(map, plan.levelArea, 1);
  markIndicesDirty(map, want.keys());
  invalidateBlocks(state);
  if (!opts[PREPAID]) spend(payee || state.company, 'construction', state.editor ? 0 : cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, tiles: n, ...bridgeMeta, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

/** Demolish job kind of a tile that a multi-tile job clears (station, industry, city, hq...), from its real state. */
function derivedDemolishKind(t) {
  const b = t.building;
  if (t.aqueduct) return 'aqueduct';
  if (b && b.type) return b.type === 'house' ? 'house' : b.type === 'industry' ? 'industry' : b.type;
  if (t.rail || t.road) return 'track';
  if (t.tram) return 'tram';
  if (t.object) return 'object';
  if (t.canal) return 'canal';
  return 'clear';
}

/**
 * Remove a layer's bits from a tile and the matching bits of plain neighbours.
 */
function stripLayer(map, x, y, layer, state = null) {
  const t = map.tiles[y * map.width + x];
  for (const d of DIRS) {
    if (!(t[layer] & d.bit)) continue;
    const nx = x + d.dx, ny = y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (nt.building && (nt.building.type === 'station' || nt.building.type === 'depot')) continue;
    const prevBits = nt[layer];
    nt[layer] &= ~OPPOSITE[d.bit];
    if (layer === 'rail') {
      if (!nt.rail) {
        delete nt.signal;
        delete nt.elec;
        delete nt.trk;
        if (state) clearTileReservation(state, ny * map.width + nx);
        if (!nt.road && !nt.tram && !nt.building && !nt.object && !nt.canal && !nt.aqueduct) {
          nt.owner = null;
          delete nt.rivalId;
        }
      } else if (nt.signal && straightAxis(nt.rail) === null) {
        delete nt.signal;
      }
    }
    pruneOneWay(nt);
    if (prevBits !== nt[layer] && ((nx >> 4) !== (x >> 4) || (ny >> 4) !== (y >> 4))) {
      markTileDirty(map, nx, ny);
    }
  }
  t[layer] = 0;
  if (layer === 'road') delete t.rshape;
  pruneOneWay(t);
}

/**
 * Demolish everything demolishable in the rectangle (houses, track, stations, depots, forest).
 * Industries and water are skipped.
 * @returns {{ok:true,cost:number,tiles:number}|{ok:false,error:string}}
 */
/** Owner id of a station/depot record (null = player, undefined = unknown). Demolishing rival assets is refused. */
function ownerOfStation(state, id) { const st = findStation(state, id); return st ? (st.ownerId ?? null) : undefined; }
function ownerOfDepot(state, id) { const d = state.depots.find((q) => q.id === id); return d ? (d.ownerId ?? null) : undefined; }
/** Owner id of the HQ whose 2x2 footprint contains (x,y) (null = player, undefined = no HQ record). */
function ownerOfHQ(state, x, y) {
  const b = state.map.tiles[y * state.map.width + x].building;
  const ox = x - (b.dx || 0), oy = y - (b.dy || 0);
  const hostCompany = state._hostCompany || state.company;
  const ph = hostCompany && hostCompany.hq;
  if (ph && ph.x === ox && ph.y === oy) return null;
  for (const r of state.rivals || []) {
    if (r.bankrupt || !r.hq) continue;
    if (r.hq.x === ox && r.hq.y === oy) return r.id;
  }
  return undefined;
}

export function demolish(ctx, x0, y0, x1, y1, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const caller = opts.owner !== undefined ? (opts.owner ?? null) : (state.activeCompanyId ?? null);
  const jobs = [];
  let cost = 0, sawIndustry = false;
  // an airport is removed as a whole: expand any touched airport tile to its footprint
  const seenAirport = new Set();
  const seenCity = new Set();
  const cells = [];
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) cells.push({ x, y });
  // a player bridge (deck over water + both heads) is removed as a whole
  const seenBridge = new Set();
  for (const c of [...cells]) {
    const bt = map.tiles[c.y * map.width + c.x];
    if (!bt.rail && !bt.road) continue;
    for (const layer of ['rail', 'road']) {
      if (!bt[layer]) continue;
      for (const q of bridgeCells(map, c.x, c.y, layer)) {
        const k = q.y * map.width + q.x;
        if (seenBridge.has(k)) continue;
        seenBridge.add(k);
        if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
      }
    }
  }
  // a player land bridge (deck + both heads) is removed as a whole
  for (const c of [...cells]) {
    for (const q of landBridgeCells(map, c.x, c.y)) {
      if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
    }
  }
  // a player tunnel (both portals and the run between) is removed as a whole
  for (const c of [...cells]) {
    for (const q of tunnelCells(map, c.x, c.y)) {
      if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
    }
  }
  for (const c of [...cells]) {
    const b = map.tiles[c.y * map.width + c.x].building;
    if (!b || b.type !== 'station' || b.kind !== 'airport') continue;
    const ox = c.x - b.dx, oy = c.y - b.dy;
    if (seenAirport.has(`${ox},${oy}`)) continue;
    seenAirport.add(`${ox},${oy}`);
    for (const p of airportLayoutFor(airportTypeId(b))) {
      const q = { x: ox + p.dx, y: oy + p.dy };
      if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
    }
  }
  // an aqueduct (both heads and the deck between them) is removed as a whole
  for (const c of [...cells]) {
    if (!map.tiles[c.y * map.width + c.x].aqueduct) continue;
    for (const q of aqueductCells(map, c.x, c.y)) {
      if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
    }
  }
  // a canal lock (its three water tiles) is removed as a whole
  for (const c of [...cells]) {
    const lp = map.tiles[c.y * map.width + c.x].lock ? lockParts(map, c.x, c.y) : null;
    for (const q of lp || []) {
      if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
    }
  }
  for (const c of cells) {
    if (c.x < 0 || c.y < 0 || c.x >= map.width || c.y >= map.height) continue;
    const x = c.x, y = c.y;
    const t = map.tiles[y * map.width + x];
    const b = t.building;
    if (t.aqueduct) {
      if ((t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) return { ok: false, error: RIVAL_OWNED };
      if (vehicleOnTile(state, x, y)) return { ok: false, error: ERR.vehicle };
      jobs.push({ x, y, kind: 'aqueduct' }); cost += COSTS.demolishCanal; continue;
    }
    if (b && b.type === 'station' && b.kind === 'airport') {
      const airOwner = ownerOfStation(state, b.stationId);
      if (airOwner !== undefined && airOwner !== caller) return { ok: false, error: RIVAL_OWNED };
      if (b.part === airportDepotPart(b) && state.vehicles.some((v) => v.state === 'depot' && v.tx === x && v.ty === y)) {
        return { ok: false, error: 'Depot contains vehicles' };
      }
      if (vehicleOnTile(state, x, y)) return { ok: false, error: ERR.vehicle };
      jobs.push({ x, y, kind: 'station' }); cost += COSTS.demolishStation; continue;
    }
      if (b && b.type === 'industry') {
        if (magicBulldozer(state) && b.industryId != null) { jobs.push({ x, y, kind: 'industry', industryId: b.industryId }); continue; } // cheat: magic bulldozer (simulation/company/cheats.js)
        sawIndustry = true; continue;
      }
      if (b && b.type === 'depot') {
        const depOwner = ownerOfDepot(state, t.building.depotId);
        if (depOwner !== undefined && depOwner !== caller) return { ok: false, error: RIVAL_OWNED };
        if (state.vehicles.some((v) => v.state === 'depot' && v.tx === x && v.ty === y)) {
          return { ok: false, error: 'Depot contains vehicles' };
        }
        jobs.push({ x, y, kind: 'depot' }); cost += COSTS.demolishDepot; continue;
      }
      if ((b && b.type === 'station') || t.rail || t.road || t.tram) {
        if (vehicleOnTile(state, x, y)) return { ok: false, error: ERR.vehicle };
      }
      if (b && b.type === 'station') {
        const stOwner = ownerOfStation(state, b.stationId);
        if (stOwner !== undefined && stOwner !== caller) return { ok: false, error: RIVAL_OWNED };
        jobs.push({ x, y, kind: 'station' }); cost += b.kind === 'waypoint' ? COSTS.demolishWaypoint : COSTS.demolishStation; continue;
      }
      if (b && b.type === 'house') { jobs.push({ x, y, kind: 'house' }); cost += COSTS.demolishHouse; continue; }
      if (b && b.type === 'hq') {
        const hqOwner = ownerOfHQ(state, x, y);
        if (hqOwner !== undefined && hqOwner !== caller) return { ok: false, error: RIVAL_OWNED }; // demolishing a rival HQ is refused
        jobs.push({ x, y, kind: 'hq', owner: hqOwner }); continue;
      }
      if (b && b.type === 'city') {
        const cbRec = Array.isArray(state.cityBuildings) ? state.cityBuildings.find((q) => q && q.id === b.id) : null;
        const cityOwner = (cbRec && cbRec.ownerId != null) ? cbRec.ownerId : (b.ownerId ?? null);
        if (cityOwner !== caller) return { ok: false, error: RIVAL_OWNED };
        const cid = b.id != null ? b.id : `origin:${b.originX ?? x},${b.originY ?? y}`;
        if (!seenCity.has(cid)) {
          seenCity.add(cid);
          jobs.push({ x, y, kind: 'city' });
        }
        continue;
      }
      if (t.object && !b && OBJECT_TYPES.includes(t.object.type)) {
        if (t.object.type === 'owned' && (t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) {
          return { ok: false, error: RIVAL_OWNED };
        }
        jobs.push({ x, y, kind: 'object' }); continue;
      } // objects: no refund
      if (t.tram && !t.rail) {
        if ((t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) {
          return { ok: false, error: RIVAL_OWNED };
        }
        jobs.push({ x, y, kind: 'tram' });
        cost += COSTS.demolishTrack;
        continue;
      }
      if (t.rail || t.road) {
        if ((t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) {
          return { ok: false, error: RIVAL_OWNED };
        }
        jobs.push({ x, y, kind: 'track' });
        cost += (t.rail ? COSTS.demolishTrack : 0) + (t.road ? COSTS.demolishTrack : 0) + (t.tram ? COSTS.demolishTrack : 0);
        continue;
      }
      if (t.canal && !b) {
        if ((t.owner === 'company' || t.owner === 'rival') && tileOwnerId(t) !== caller) return { ok: false, error: RIVAL_OWNED };
        if (vehicleOnTile(state, x, y)) return { ok: false, error: ERR.vehicle };
        jobs.push({ x, y, kind: 'canal' }); cost += COSTS.demolishCanal; continue;
      }
      if (t.terrain === 'forest' || t.terrain === 'rock') { jobs.push({ x, y, kind: 'clear' }); cost += clearingCost(t); continue; }
      // Check standalone utility links or factory conduits crossing this tile (lazy: only if present)
      let hitOwnedLink = false;
      if (state.utilityLinks && Array.isArray(state.utilityLinks.links)) {
        for (const l of state.utilityLinks.links) {
          if (!l || !Array.isArray(l.tiles)) continue;
          if (!l.tiles.some((pt) => pt && pt.x === x && pt.y === y)) continue;
          if (ownerMismatch(l, { owner: caller })) return { ok: false, error: RIVAL_OWNED };
          hitOwnedLink = true;
        }
      }
      if (state.factoryConduits && Array.isArray(state.factoryConduits.links)) {
        for (const l of state.factoryConduits.links) {
          if (!l || !Array.isArray(l.tiles)) continue;
          if (!l.tiles.some((pt) => pt && pt.x === x && pt.y === y)) continue;
          if (ownerMismatch(l, { owner: caller })) return { ok: false, error: RIVAL_OWNED };
          hitOwnedLink = true;
        }
      }
      if (hitOwnedLink) jobs.push({ x, y, kind: 'link' });
  }
  if (jobs.length === 0) return { ok: false, error: sawIndustry ? "Can't demolish an industry" : 'Nothing to demolish' };
  const refused = magicBulldozer(state) ? null : demolishRefusal(state, jobs); // magic bulldozer ignores the town authority (simulation/company/cheats.js)
  if (refused) return { ok: false, error: refused };
  cost = constructionTotal(state, cost);
  const payee = companyById(state, caller) || state.company;
  const money = checkMoney(state, cost, payee);
  if (money) return money;
  if (opts.dryRun && !opts.plan) return { ok: true, cost, tiles: jobs.length };
  if (opts.dryRun) {
    // exact plan (opt-in, UI ghost): the real demolish runs on a shadow state; job kinds label the tiles the jobs clear
    const jobKind = new Map(jobs.map((j) => [j.y * map.width + j.x, j.kind]));
    const kindOf = (x, y, o) => jobKind.get(y * map.width + x) || derivedDemolishKind(o);
    return sandboxPlan(state, null, (c) => demolish(c, x0, y0, x1, y1, { ...opts, dryRun: false }), { remove: true, kindOf });
  }
  applyDemolishPenalty(state, jobs);
  const dirtyCoords = [];
  for (const j of jobs) {
    dirtyCoords.push({ x: j.x, y: j.y });
    const jk = j.y * map.width + j.x;
    clearTileReservation(state, jk);
    const t = map.tiles[jk];
    if (!t.overBridge) delete t.oneWay; // T42: demolished tiles lose their one-way flag (ground track under a deck keeps it)
    if (j.kind === 'depot') {
      const layer = t.building.kind;
      removeDepot(ctx, t.building.depotId);
      t[layer] = 0;
      delete t.elec; delete t.trk;
      t.building = null; t.owner = null; delete t.rivalId;
    } else if (j.kind === 'station') {
      const kind = t.building.kind;
      const hangarDepot = kind === 'airport' && t.building.part === airportDepotPart(t.building) ? t.building.depotId : null;
      removeStationTile(ctx, j.x, j.y);
      if (hangarDepot != null) removeDepot(ctx, hangarDepot);
      t.building = null;
      if (kind === 'rail') { stripLayer(map, j.x, j.y, 'rail', state); t.owner = null; delete t.rivalId; delete t.elec; delete t.trk; }
      else if (!t.rail && !t.road && !t.tram) { t.owner = null; delete t.rivalId; }
    } else if (j.kind === 'industry') { // magic bulldozer: the whole footprint and the industry record go (industryManager removeIndustry)
      const ind = state.industries.find((i) => i.id === j.industryId);
      if (!ind) continue; // already removed by an earlier tile of this footprint
      for (let yy = ind.y; yy < ind.y + ind.h; yy++) for (let xx = ind.x; xx < ind.x + ind.w; xx++) {
        const ft = map.tiles[yy * map.width + xx];
        if (ft.building && ft.building.type === 'industry' && ft.building.industryId === ind.id) {
          ft.building = null;
          dirtyCoords.push({ x: xx, y: yy });
        }
      }
      state.industries = state.industries.filter((i) => i.id !== ind.id);
      recomputeAllAcceptance(state);
    } else if (j.kind === 'object') {
      delete t.object;
    } else if (j.kind === 'hq') {
      const b = t.building;
      const ox = j.x - ((b && b.dx) || 0), oy = j.y - ((b && b.dy) || 0);
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) dirtyCoords.push({ x: ox + dx, y: oy + dy });
      if (j.owner === undefined) {
        // No company record owns this HQ (hand-built map or a pre-N8 bankrupt rival): clear its 2x2 directly.
        // Passing null would remove the PLAYER's HQ instead.
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const xx = ox + dx, yy = oy + dy;
          if (!coordsOk(map, xx, yy)) continue;
          const ht = map.tiles[yy * map.width + xx];
          if (ht.building && ht.building.type === 'hq') { ht.building = null; ht.owner = null; }
        }
      } else removeHQ(state, j.owner); // T31: no refund; remove the owner that owns this HQ
    } else if (j.kind === 'house') {
      if (!t.building) continue; // already cleared as a part of a multi-tile house
      if (t.building.size) {
        const hb = t.building;
        const hox = j.x - (hb.dx || 0), hoy = j.y - (hb.dy || 0);
        const hw = hb.size === '2x1' || hb.size === '2x2' ? 2 : 1;
        const hh = hb.size === '1x2' || hb.size === '2x2' ? 2 : 1;
        for (let dy = 0; dy < hh; dy++) for (let dx = 0; dx < hw; dx++) dirtyCoords.push({ x: hox + dx, y: hoy + dy });
        clearHouseAt(state, j.x, j.y);
        continue;
      } // largeHouses: all parts go together
      const town = findTown(state, t.building.townId);
      if (town) town.houses = town.houses.filter((h) => h.x !== j.x || h.y !== j.y);
      t.building = null; t.owner = null;
    } else if (j.kind === 'city') {
      const res = demolishCityBuilding(state, payee, j.x, j.y, opts);
      if (res && res.tiles) {
        for (const q of res.tiles) {
          dirtyCoords.push(q);
          if (!cells.some((z) => z.x === q.x && z.y === q.y)) cells.push(q);
        }
      }
    } else if (j.kind === 'tram') {
      stripLayer(map, j.x, j.y, 'tram', state); // a road tile keeps its road; only the tram bits go
    } else if (j.kind === 'track') {
      if (t.overBridge) {
        // OpenTTD/RCT-style: the deck above ground track goes, the ground track underneath stays
        const ol = t.overBridge;
        const hadOverBits = !!t.overBits;
        delete t.overBridge; delete t.overBits; delete t.bridgeDeck; delete t.bridgeRamp; delete t.playerBridge; delete t.bridgeType;
        if (!hadOverBits) {
          if (ol === 'rail') { delete t.signal; delete t.elec; delete t.trk; }
          stripLayer(map, j.x, j.y, ol, state);
        }
        continue;
      }
      delete t.signal;
      delete t.elec; delete t.trk;
      if (t.playerTunnel) { delete t.playerTunnel; delete t.tunnel; delete t.tunnelPortal; }
      if (t.playerBridge) { delete t.playerBridge; delete t.bridgeDeck; delete t.bridgeRamp; delete t.bridgeType; delete t.overBits; }
      if (t.road) { delete t.roadType; delete t.roadLanes; delete t.lanes; delete t.highway; delete t.roadHighway; delete t.avenue; }
      stripLayer(map, j.x, j.y, 'rail', state);
      stripLayer(map, j.x, j.y, 'road', state);
      stripLayer(map, j.x, j.y, 'tram', state);
      t.owner = null; delete t.rivalId;
    } else if (j.kind === 'aqueduct') {
      // aqueduct tile: the deck is removed; a head (canal water) goes back to land at its own height
      delete t.aqueduct;
      if (t.canal) { delete t.canal; delete t.lock; t.terrain = 'grass'; }
    } else if (j.kind === 'canal') {
      // canal or lock tile: back to land at its own height (no sea link is left behind)
      delete t.canal; delete t.lock; t.terrain = 'grass';
      if (!t.rail && !t.road && !t.tram && !t.building) { t.owner = null; delete t.rivalId; }
    } else if (j.kind === 'link') {
      // cleaned up below with utilityLinks / factoryConduits sweep
    } else clearTerrain(t);
  }
  // Clean up any owned utility links or factory conduits crossing demolished tiles or anchored to demolished structures (lazy)
  if ((state.utilityLinks && Array.isArray(state.utilityLinks.links) && state.utilityLinks.links.length) ||
      (state.factoryConduits && Array.isArray(state.factoryConduits.links) && state.factoryConduits.links.length)) {
    const demolishedCoords = new Set(jobs.map((j) => `${j.x},${j.y}`));
    const demolishedIds = new Set();
    for (const j of jobs) {
      if (j.industryId != null) demolishedIds.add(j.industryId);
    }
    if (state.utilityLinks && Array.isArray(state.utilityLinks.links)) {
      state.utilityLinks.links = state.utilityLinks.links.filter((l) => {
        if (!l) return false;
        if (demolishedIds.size && (demolishedIds.has(l.fromId) || demolishedIds.has(l.toId) || demolishedIds.has(l.fromBuildingId) || demolishedIds.has(l.toBuildingId))) {
          return false;
        }
        if (ownerMismatch(l, { owner: caller })) return true;
        if (Array.isArray(l.tiles) && l.tiles.some((pt) => pt && demolishedCoords.has(`${pt.x},${pt.y}`))) return false;
        if (demolishedCoords.has(`${l.x0},${l.y0}`) || demolishedCoords.has(`${l.x1},${l.y1}`)) return false;
        return true;
      });
    }
    if (state.factoryConduits && Array.isArray(state.factoryConduits.links)) {
      state.factoryConduits.links = state.factoryConduits.links.filter((l) => {
        if (!l) return false;
        if (demolishedIds.size && (demolishedIds.has(l.fromId) || demolishedIds.has(l.toId))) return false;
        if (ownerMismatch(l, { owner: caller })) return true;
        if (Array.isArray(l.tiles) && l.tiles.some((pt) => pt && demolishedCoords.has(`${pt.x},${pt.y}`))) return false;
        return true;
      });
    }
  }
  markCoordsDirty(map, dirtyCoords);
  invalidateBlocks(state);
  spend(payee, 'construction', state.editor ? 0 : cost); // scenario editor is free (simulation/world/cmdTerraform.js)
  // expanded footprint (bridges/tunnels/aqueducts/airports can reach far outside the drag rect): renderer invalidation area
  let ax0 = xa, ay0 = ya, ax1 = xb, ay1 = yb;
  for (const c of cells) { if (c.x < ax0) ax0 = c.x; if (c.y < ay0) ay0 = c.y; if (c.x > ax1) ax1 = c.x; if (c.y > ay1) ay1 = c.y; }
  return { ok: true, cost, tiles: jobs.length, area: { x0: ax0, y0: ay0, x1: ax1, y1: ay1 } };
}

export { buildLandBridge, landBridgeCells } from './landBridges.js';

/**
 * Convert road <-> tram command (OpenTTD CMD_CONVERT_ROAD road_cmd.cpp:2482 CmdConvertRoad, lazy):
 * Converts road (t.road) to tram (t.tram) or tram to road over a rectangle. Bits are preserved.
 * Tiles already at target type or empty of both layers are skipped without cost.
 * Level crossing: converting to tram is refused when the tile has rail (tram does not allow level crossings).
 * Refuses on stations, depots, bridges, tunnels.
 * Cost = RoadBuildCost(to) + RoadClearCost(from) per converted tile.
 *
 * @param {{state:any}} ctx
 * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 rectangle corners (inclusive)
 * @param {{dryRun?:boolean, to?: "road"|"tram"}} [opts]
 * @returns {{ok:true,cost:number,tiles:number}|{ok:false,error:string}}
 */
export function convertRoad(ctx, x0, y0, x1, y1, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  const to = opts.to === "road" ? "road" : "tram";
  const from = to === "road" ? "tram" : "road";
  if (to === 'tram') {
    const tramErr = unlockRefusal(state, 'tram', 'track');
    if (tramErr) return { ok: false, error: tramErr, reason: tramErr };
  }
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const targets = [];
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const idx = y * map.width + x;
      const t = map.tiles[idx];
      const hasFrom = !!t[from];
      const hasTo = !!t[to];
      if (!hasFrom || hasTo) continue;
      // Refuse on stations, depots, bridges, tunnels
      if (t.building && (t.building.type === "station" || t.building.type === "depot")) {
        return { ok: false, error: t.building.type === "station" ? ERR.station : ERR.depot };
      }
      if (t.overBridge || t.playerBridge || t.bridgeDeck) {
        return { ok: false, error: ERR.bridge };
      }
      if (t.tunnel || t.playerTunnel || t.tunnelPortal) {
        return { ok: false, error: ERR.tunnel };
      }
      // Tram does not allow level crossings: converting a tile with rail to tram must be refused
      if (to === "tram" && t.rail) {
        return { ok: false, error: ERR.crossing };
      }
      targets.push(idx);
    }
  }
  if (targets.length === 0) {
    return { ok: false, error: to === "tram" ? "No road to convert to tram here" : "No tram to convert to road here" };
  }
  // Cost: build(to) + demolish(from) per tile
  const buildCost = to === "tram" ? COSTS.tram : COSTS.road;
  const demolishCost = COSTS.demolishTrack;
  const perTileCost = buildCost + demolishCost;
  const cost = constructionTotal(state, perTileCost * targets.length);
  const money = checkMoney(state, cost);
  if (money) return money;
  if (opts.dryRun) return { ok: true, cost, tiles: targets.length };

  for (const i of targets) {
    const t = map.tiles[i];
    t[to] = t[from];
    t[from] = 0;
    if (to === "tram") delete t.oneWay;
    if (!t.owner) stampTileOwner(t, opts.owner ?? null);
  }
  markIndicesDirty(map, targets);
  spend(state.company, "construction", state.editor ? 0 : cost);
  return { ok: true, cost, tiles: targets.length };
}

/**
 * Smart portal-pair finder: starting at (x0, y0) and scanning along cardinal unit direction (dx, dy),
 * finds the nearest valid far-side exit portal at the same height across an elevated hill.
 * @param {any} state
 * @param {number} x0
 * @param {number} y0
 * @param {number} dx -1, 0, or 1
 * @param {number} dy -1, 0, or 1
 * @param {{layer?:'rail'|'road'}} [opts]
 * @returns {{ok:true,x0:number,y0:number,x1:number,y1:number,length:number}|{ok:false,error:string}}
 */
export function planAutoTunnel(state, x0, y0, dx, dy, opts = {}) {
  const map = state.map;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return { ok: false, error: 'Direction must be cardinal' };
  if (!coordsOk(map, x0, y0, x0, y0)) return { ok: false, error: ERR.bounds };
  const layer = opts.layer === 'road' ? 'road' : 'rail';
  const maxLen = getSetting(state, 'maxTunnelLength') || 16;
  const allowCross = crossingTunnelsAllowed(state);
  const startH = map.tiles[y0 * map.width + x0].height;
  for (let dist = 2; dist < maxLen; dist++) {
    const x1 = x0 + dx * dist, y1 = y0 + dy * dist;
    if (!coordsOk(map, x0, y0, x1, y1)) break;
    const endH = map.tiles[y1 * map.width + x1].height;
    if (endH === startH) {
      const pts = linePath(x0, y0, x1, y1);
      const plan = planTunnel(map, pts, layer, maxLen, { ...opts, crossingTunnels: allowCross });
      if (plan.ok) return { ok: true, x0, y0, x1, y1, length: pts.length };
      return plan;
    }
    if (endH < startH) return { ok: false, error: 'No elevated hill ahead for tunnel' };
  }
  return { ok: false, error: 'No matching exit portal within tunnel length limit' };
}

registerConstructionExecutors({ buildLine, buildTunnel });
