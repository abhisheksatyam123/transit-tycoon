/**
 * Player rail valley bridges (land bridges).
 * Connects two land heads at equal height across lower terrain (valleys/water).
 */
import { COSTS } from '../config/costs.js';
import { bridgeType as lookupBridgeType, bridgeCostMult, bridgeSpanLimits, autoBridgeType } from '../config/bridges.js';
import { roadType as lookupRoadType, MIN_ROAD_LANES, MAX_ROAD_LANES } from '../config/roadTypes.js';
import { RAIL_TYPES, trackTypeAvailable } from '../config/railTypes.js';
import { MAX_BRIDGE_LENGTH, ERR, canAddBits, clearingCost, clearTerrain, coordsOk, checkMoney, objectBlocks } from './trackRules.js';
import { DIRS, OPPOSITE, AXIS_BITS } from './constants.js';
import { linePath, straightAxis, pruneOneWay } from './network.js';
import { inBounds } from './map.js';
import { getSetting } from './settings.js';
import { constructionTotal } from './prices.js';
import { spend } from './economy.js';
import { invalidateBlocks } from './signals.js';
import { planTerraform } from './cmdTerraform.js';
import { tropicZonesReset } from './climate.js';

/**
 * Bridge cost grows with the deck's height above the ground under each span tile (OpenLoco prices a bridge by height
 * too: CreateTrack.cpp:563, heightCost = height * heightCostFactor; here a multiplier on the span tile's bridge price).
 *   extraLevels = max(0, deckHeight - groundHeight(tile) - 1)   (a span over 1-level-deep ground has none)
 *   perTile     = (COSTS[layer] + bridge surcharge) * (1 + extraLevels * BRIDGE_HEIGHT_FACTOR)
 * Clearing cost is not scaled (it depends on the terrain, not the height). A span over ground 1 level below the deck
 * costs exactly the base price; each further level adds 5%.
 */
export const BRIDGE_HEIGHT_FACTOR = 0.05;

/** Cost multiplier for a deck at `deckH` over ground at `groundH` (see BRIDGE_HEIGHT_FACTOR). */
export function bridgeHeightMult(deckH, groundH) {
  return 1 + Math.max(0, deckH - groundH - 1) * BRIDGE_HEIGHT_FACTOR;
}

/**
 * Plan a player rail land bridge along a straight run of tiles:
 * - Straight line (same x or same y)
 * - Length n >= 3
 * - First and last tiles are the heads: land, free or carrying straight track on that axis. Their heights may differ by
 *   one level: the higher head is then levelled down to the lower head's height as part of the same action (the
 *   terraform cost is in `cost`). The deck height is the lower head's height. Differences of 2+ are refused.
 * - Every tile between is land (or water) with height < deck height, and free (no building, industry, station, depot,
 *   track, road) of the bridge's own layer. Ground track of the other layer (road under a rail bridge, rail under a road
 *   bridge) may be crossed at any height not above the deck; the deck then sits on tile[layer] and tile.overBridge = layer.
 * - Max length MAX_BRIDGE_LENGTH
 * @param {object} map
 * @param {{x:number,y:number}[]} pts
 * @param {'rail'|'road'} [layer]
 * @param {number} [maxLen]
 * @param {object} [state] game state, for the terraform settings (height cap, autoslope); optional
 * @returns {{ok:true, deck:Set<number>, over:Map, height:number, levels:object[], levelRaw:number, spanMult:Map<number,number>}|{ok:false, error:string}}
 *   levels: terraform changes ({i,x,y,from,to}) to apply before building; levelRaw: their raw cost (before inflation);
 *   spanMult: deck tile index -> cost multiplier (bridgeHeightMult).
 */
export function planLandBridge(map, pts, layer = 'rail', maxLen = MAX_BRIDGE_LENGTH, state = null) {
  const other = layer === 'rail' ? 'road' : 'rail';
  const n = pts.length;
  if (n < 3) return { ok: false, error: 'Bridge needs at least one tile between the heads' };
  const straight = pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y);
  if (!straight) return { ok: false, error: 'Bridges must be straight' };
  if (n > maxLen) return { ok: false, error: `Bridge too long (max  tiles)`, badTiles: pts.slice(maxLen) };

  const axis = pts[0].x === pts[1].x ? 'y' : 'x';
  const W = map.width;
  const idx = (p) => p.y * W + p.x;
  const tiles = pts.map((p) => map.tiles[idx(p)]);
  const a = tiles[0], b = tiles[n - 1];

  if (a.terrain === 'water' || b.terrain === 'water') {
    return { ok: false, error: 'Bridge heads must be on land', badTiles: [a, b].map((t, k) => (t.terrain === 'water' ? pts[k ? n - 1 : 0] : null)).filter(Boolean) };
  }
  const diff = Math.abs(a.height - b.height);
  if (diff > 1) {
    return { ok: false, error: 'Bridge heads must be at most one height level apart', badTiles: [pts[0], pts[n - 1]] };
  }

  // Level the higher head down to the lower one (the deck height). Same planner as the terraform tool, so the price
  // and the changes are the same in a dry run and a real build.
  const h = Math.min(a.height, b.height);
  const levelMap = new Map(); // tile index -> planned height (only levelled tiles)
  let levels = [], levelRaw = 0;
  if (diff === 1) {
    const hk = a.height > b.height ? 0 : n - 1;
    const st = state || { map };
    const lv = planTerraform(st, 'level', { x0: pts[hk].x, y0: pts[hk].y, x1: pts[hk].x, y1: pts[hk].y }, { tiles: [pts[hk]], height: h });
    if (!lv.ok) return { ok: false, error: `Cannot level the higher bridge head: `, badTiles: [pts[hk]] };
    levels = lv.changes;
    levelRaw = lv.raw;
    for (const c of levels) levelMap.set(c.i, c.to);
  }
  const hAt = (i) => (levelMap.has(i) ? levelMap.get(i) : map.tiles[i].height);
  if (hAt(idx(pts[0])) !== hAt(idx(pts[n - 1]))) {
    return { ok: false, error: 'Levelling the bridge heads would disturb the other head', badTiles: [pts[0], pts[n - 1]] };
  }

  for (const [k, t] of [[0, a], [n - 1, b]]) {
    if (objectBlocks(t)) return { ok: false, error: ERR.object, badTiles: [pts[k]] };
    if (t.building || t[other] || t.overBridge || (t[layer] & ~AXIS_BITS[axis])) {
      return { ok: false, error: 'Bridge heads need a free tile or straight track on the axis', badTiles: [pts[k]] };
    }
  }

  const deck = new Set();
  const over = new Map(); // tile index -> bridge layer, for deck tiles above ground track of the other layer
  const spanMult = new Map(); // deck tile index -> cost multiplier from the height above its ground
  for (let k = 1; k < n - 1; k++) {
    const t = tiles[k];
    const bad = [pts[k]];
    if (t.building) return { ok: false, error: 'Bridge is blocked by a building', badTiles: bad };
    if (t[layer]) return { ok: false, error: 'Bridge is blocked by track or road', badTiles: bad };
    if (t.tunnel || t.playerTunnel) return { ok: false, error: 'Bridge is blocked by a tunnel', badTiles: bad };
    if (t.bridgeDeck !== undefined || t.playerBridge) return { ok: false, error: 'Bridge is blocked by another bridge', badTiles: bad };
    const i = idx(pts[k]);
    const gh = hAt(i);
    if (t[other]) {
      // OpenTTD-style: the deck runs over ground track of the other layer; that tile keeps its own track
      if (gh >= h) return { ok: false, error: 'Bridge must clear the road or track below', badTiles: bad };
      over.set(i, layer);
    } else if (gh >= h) {
      return { ok: false, error: 'Bridge must run higher than the valley floor', badTiles: bad };
    }
    deck.add(i);
    spanMult.set(i, bridgeHeightMult(h, gh));
  }

  return { ok: true, deck, over, height: h, levels, levelRaw, spanMult };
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
 * Build a straight player rail land bridge along a drag (head, valley deck run, head).
 * @param {object} ctx {state}
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {object} [opts]
 * @returns {{ok:true,cost:number,tiles:number}|{ok:false,error:string}}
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
  const lanesReq = layer === 'road' && !rType && opts.lanes !== undefined && Number.isFinite(+opts.lanes)
    ? Math.min(MAX_ROAD_LANES, Math.max(MIN_ROAD_LANES, Math.round(+opts.lanes))) : 0;
  const trk = layer === 'rail' ? (opts.trk | 0) : 0;
  if (layer === 'rail') {
    if (trk && !RAIL_TYPES[trk]) return { ok: false, error: 'Unknown track type' };
    if (trk && !trackTypeAvailable(trk, state.date.year)) return { ok: false, error: `${RAIL_TYPES[trk].name} track not yet available` };
  }

  // Bridge type (config/bridges.js): absent = the standard bridge (no speed cap, base cost, always available).
  let btype = null, costMult = 1;
  if (opts.bridgeType !== undefined) {
    btype = opts.bridgeType === 'auto' ? autoBridgeType(state.date.year, pts.length) : lookupBridgeType(opts.bridgeType); // auto: fastest that fits
    if (!btype) return { ok: false, error: 'Unknown bridge type' };
    if (btype.introYear > 0 && state.date.year < btype.introYear) return { ok: false, error: `${btype.name} bridge not yet available` };
    const [minSpan, maxSpan] = bridgeSpanLimits(btype);
    if (pts.length < minSpan) return { ok: false, error: `${btype.name} bridge needs a longer span` };
    if (pts.length > maxSpan) return { ok: false, error: `${btype.name} bridge too long (max ${maxSpan - 2} tiles)`, badTiles: pts.slice(maxSpan) };
    costMult = bridgeCostMult(btype);
  }
  const n = pts.length;
  const axis = pts[0].x === pts[1].x ? 'y' : 'x';
  const bits = AXIS_BITS[axis];
  // levelling the higher head (plan.levels) is part of the price; the deck tiles carry the height multiplier
  let cost = plan.levelRaw, changed = plan.levels.length;
  const outer = [];

  for (let k = 0; k < n; k++) {
    const p = pts[k];
    const i = p.y * map.width + p.x;
    const t = map.tiles[i];
    if (plan.deck.has(i)) {
      const surcharge = COSTS[layer] + Math.round((layer === 'road' ? COSTS.bridgeRoad : COSTS.bridgeRail) * costMult);
      cost += Math.round(surcharge * plan.spanMult.get(i)) + clearingCost(t);
      changed++;
      continue;
    }
    if ((t[layer] | bits) !== t[layer]) {
      cost += COSTS[layer] + clearingCost(t);
      changed++;
    }
  }

  // The outer neighbours of both heads connect to existing track beyond them, if any
  for (const [p, out] of [[pts[0], -1], [pts[n - 1], 1]]) {
    const d = axis === 'x' ? DIRS[out < 0 ? 3 : 1] : DIRS[out < 0 ? 0 : 2];
    const nx = p.x + d.dx, ny = p.y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (nt[layer] && !canAddBits(nt, layer, OPPOSITE[d.bit])) outer.push({ x: nx, y: ny, bit: OPPOSITE[d.bit] });
  }

  if (changed === 0) return { ok: false, error: ERR.built };
  cost = constructionTotal(state, cost);
  const money = checkMoney(state, cost);
  if (money) return money;
  if (opts.dryRun) return { ok: true, cost, tiles: n, ...(btype ? { bridgeType: btype.id } : {}) };

  if (plan.levels.length) {
    for (const c of plan.levels) map.tiles[c.i].height = c.to;
    tropicZonesReset(map); // sub-tropical zones depend on heights (climate.js)
  }

  for (const p of pts) {
    const i = p.y * map.width + p.x;
    const t = map.tiles[i];
    clearTerrain(t);
    t[layer] |= bits;
    t.playerBridge = 1;
    if (btype) t.bridgeType = btype.id; // heads and deck alike: a typed bridge tile caps its traffic
    if (plan.deck.has(i)) t.bridgeDeck = plan.height;
    if (layer === 'road') {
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
  spend(state.company, 'construction', cost);
  return { ok: true, cost, tiles: n, ...(btype ? { bridgeType: btype.id } : {}) };
}
