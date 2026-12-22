/**
 * Road type build helpers (Road Builder P1, sim side): typed road lines (opts.roadType), one-way
 * direction along a drag, and in-place upgrade/downgrade of existing road tiles (opts.upgrade).
 * Pure simulation module: no DOM, no Math.random, no UI/renderer imports.
 */
import { roadType, roadTypeOf } from '../../../config/transport/roadTypes.js';
import { constructionTotal } from '../../company/prices.js';
import { checkMoney } from '../build/trackRules.js';
import { spend } from '../../company/economy.js';
import { PREPAID, immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';
import { invalidateBlocks } from '../signals/signals.js';
import { straightAxis } from '../build/network.js';
import { isRoadTypeUnlocked, getTransportTechRequirement, progressionUnlockMessage } from '../../progression/techTree.js';

/** Cost per tile of converting a road tile to a narrower type (flat, before construction inflation). */
export const ROAD_DOWNGRADE_COST = 15;

/** Lane count of the road type a tile currently counts as (roadTypeOf), 0 without road. */
export function roadTypeLanes(t) {
  const id = roadTypeOf(t);
  const rt = id ? roadType(id) : null;
  return rt ? rt.lanes : 0;
}

/**
 * One-way direction of each tile along a drag path: a step +x / +y is 1 (travel +axis), -x / -y is 2. reverse=true flips every value (1<->2).
 * Corner and junction tiles are pruned later by pruneOneWay. A single-tile path has no direction.
 * @returns {Map<number, 1|2>} tile index -> direction
 */
export function oneWayDirs(pts, width, reverse = false) {
  const dirs = new Map();
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], b = pts[k + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const fwd = dx + dy > 0 ? 1 : 2;
    const d = reverse ? 3 - fwd : fwd; // reverse: the one-way runs against the drag (opts.oneWayDir 'reverse')
    dirs.set(a.y * width + a.x, d);
    dirs.set(b.y * width + b.x, d);
  }
  return dirs;
}

/**
 * Upgrade (or downgrade) the EXISTING road tiles of a path in place to a road type. Tiles without road
 * are skipped; no road bits are added. Costs per changed tile: constructionTotal(type.costPerTile), or a
 * flat constructionTotal(ROAD_DOWNGRADE_COST) when the type has fewer lanes than the tile now has.
 * @returns {{ok:true,cost:number,tiles:number}|{ok:false,error:string}}
 */
export function upgradeRoadLine(state, pts, type, opts = {}) {
  if (type && !isRoadTypeUnlocked(state, type.id)) {
    const req = getTransportTechRequirement(`road_${type.id}`) || getTransportTechRequirement(type.id);
    const msg = progressionUnlockMessage(state, 'road_' + type.id) || ('Requires research: ' + (req ? req.name : type.name));
    return { ok: false, error: msg, reason: msg };
  }
  const map = state.map;
  const dirs = type.lanesBack === 0 ? oneWayDirs(pts, map.width, opts.oneWayDir === 'reverse') : null;
  const plan = [];
  const seen = new Set();
  let cost = 0;
  for (const p of pts) {
    const i = p.y * map.width + p.x;
    if (seen.has(i)) continue;
    seen.add(i);
    const t = map.tiles[i];
    if (!t.road) continue;
    // one-way only on plain straight road (same rule as network.pruneOneWay)
    const dir = dirs && !t.rail && !t.building && straightAxis(t.road) !== null ? dirs.get(i) || 0 : 0;
    const changed = t.roadType !== type.id || (t.oneWay | 0) !== dir;
    if (!changed) continue;
    const down = type.lanes < roadTypeLanes(t);
    cost += constructionTotal(state, down ? ROAD_DOWNGRADE_COST : type.costPerTile);
    plan.push({ i, dir });
  }
  if (plan.length === 0) return { ok: false, error: 'No road to upgrade' };
  // a job charged when queued (PREPAID) never charges or checks again
  const money = opts[PREPAID] ? null : checkMoney(state, cost);
  if (money) return money;
  const bill = immediateGoodsBill(state, opts, 'road', 'road', plan.length);
  if (!bill.ok) return bill;
  if (opts.dryRun) {
    // exact plan of the apply below: one 'upgrade' per changed road tile, final type/lanes/highway/oneWay
    const tilesPlan = plan.map(({ i, dir }) => {
      const t = map.tiles[i];
      const e = { x: i % map.width, y: (i - (i % map.width)) / map.width, op: 'upgrade', layer: 'road', road: t.road | 0, roadType: type.id, lanes: type.lanes, highway: !!type.highway, oneWay: dir | 0 };
      return e;
    });
    return { ok: true, cost, tiles: plan.length, plan: tilesPlan };
  }
  for (const { i, dir } of plan) {
    const t = map.tiles[i];
    t.roadType = type.id;
    t.roadLanes = type.lanes;
    if (type.highway) t.highway = 1;
    else { delete t.highway; delete t.roadHighway; }
    if (dir) t.oneWay = dir;
    else delete t.oneWay;
  }
  invalidateBlocks(state);
  if (!opts[PREPAID]) spend(state.company, 'construction', state.editor ? 0 : cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, tiles: plan.length, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}
