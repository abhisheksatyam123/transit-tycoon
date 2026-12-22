/**
 * Electrification command (OpenTTD CMD_ELECTRIFY_TRACK, lazy): marks every rail tile in a rectangle with
 * `elec = 1` (catenary). Electric locomotives may only route over electrified rail. Station and depot
 * rail tiles can carry catenary too. `unelectrify` clears the flag; demolishing rail also clears it.
 */
import { COSTS } from '../../../config/transport/costs.js';
import { constructionTotal } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { tileOwnerId, RIVAL_OWNED } from '../../core/owner.js';
import { ERR, coordsOk, checkMoney } from '../build/trackRules.js';
import { isTrackTypeUnlocked, progressionUnlockMessage } from '../../progression/techTree.js';
import { getSetting } from '../../core/settings.js';
import { queueConstructionJob, registerConstructionExecutors } from '../../city/constructionManager.js';
import { markTileDirty } from '../../world/map.js';
import { PREPAID, immediateGoodsBill, payGoods } from '../../company/campaignEconomy.js';

/**
 * @param {{state:any}} ctx
 * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 rectangle corners (inclusive)
 * @param {{dryRun?:boolean, unelectrify?:boolean, instant?:boolean, staged?:boolean}} [opts]
 * @returns {{ok:true,cost:number,tiles:number,staged?:boolean,queued?:boolean,jobId?:number,job?:any}|{ok:false,error:string}}
 */
export function convertRail(ctx, x0, y0, x1, y1, opts = {}) {
  const { state } = ctx;
  const map = state.map;
  if (!coordsOk(map, x0, y0, x1, y1)) return { ok: false, error: ERR.bounds };
  if (!opts.unelectrify && !isTrackTypeUnlocked(state, 0, true)) {
    const msg = progressionUnlockMessage(state, 'electric_rail') || 'Requires research: Semiconductors';
    return { ok: false, error: msg, reason: msg };
  }
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const callerOwner = opts.owner !== undefined ? opts.owner : (state.activeCompanyId ?? null);
  const targets = [];
  let sawRival = false;
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const t = map.tiles[y * map.width + x];
      if (!t.rail) continue;
      const tileOwner = tileOwnerId(t);
      if ((t.owner === 'rival' && t.rivalId == null && callerOwner == null) || (tileOwner !== undefined && tileOwner !== callerOwner)) {
        sawRival = true;
        continue;
      }
      if (!!t.elec === !opts.unelectrify) continue; // already in the requested state
      targets.push(y * map.width + x);
    }
  }
  if (targets.length === 0) {
    if (sawRival) return { ok: false, error: RIVAL_OWNED };
    return { ok: false, error: opts.unelectrify ? 'No electrified rail here' : 'No rail to electrify here' };
  }
  // unelectrify is free (refund-less removal); electrify costs per tile at the inflated construction price
  const cost = opts.unelectrify ? 0 : constructionTotal(state, COSTS.electrify * targets.length);
  if (!opts.unelectrify && !opts[PREPAID]) {
    const money = checkMoney(state, cost);
    if (money) return money;
  }
  const bill = opts.unelectrify ? { ok: true, goods: null } : immediateGoodsBill(state, opts, 'catenary', 'rail', targets.length);
  if (opts.dryRun) return bill.ok ? { ok: true, cost, tiles: targets.length, newTiles: targets.length } : bill;

  // Wave 20 Track C3: route rail electrification through staged catenary construction when active
  if (
    !opts.unelectrify &&
    !opts.instant &&
    getSetting(state, 'stagedConstruction') === true &&
    getSetting(state, 'realisticConstruction') === true
  ) {
    const tileCoords = targets.map((i) => ({ x: i % map.width, y: Math.floor(i / map.width) }));
    const q = queueConstructionJob(ctx, {
      kind: 'catenary',
      layer: 'rail',
      x0,
      y0,
      x1,
      y1,
      tiles: tileCoords,
      opts: { ...opts, staged: false, instant: false },
      requireMaterials: true,
    });
    if (!q.ok) return q;
    return { ok: true, staged: true, queued: true, jobId: q.job.id, job: q.job, cost: q.cost, tiles: targets.length };
  }

  if (!bill.ok) return bill;
  for (const i of targets) {
    if (opts.unelectrify) delete map.tiles[i].elec;
    else map.tiles[i].elec = 1;
    markTileDirty(map, i % map.width, Math.floor(i / map.width));
  }
  if (!opts.unelectrify && !opts[PREPAID]) spend(state.company, 'construction', cost);
  if (bill.goods) payGoods(state, bill.goods);
  return { ok: true, cost, tiles: targets.length, ...(bill.goods ? { goodsPaid: bill.goods } : {}) };
}

registerConstructionExecutors({ convertRail });
