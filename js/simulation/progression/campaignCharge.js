/**
 * Campaign-match gate and goods bill for transport commands that do not go through a construction job.
 * Outside a campaign match every function here allows and charges nothing.
 */
import { campaignMatch } from './campaignMatch.js';
import { unlockRefusal, campaignEraIndex } from './unlocks.js';
import { transportGoodsFor } from '../../config/transport/infraGoods.js';
import { checkGoodsAffordable } from '../company/campaignEconomy.js';
import { isHumanOwner } from '../core/owner.js';

/** Era/tech refusal of the one unlock table in a campaign match, else null. */
export function campaignRefusal(state, category, id) {
  return campaignMatch(state) ? unlockRefusal(state, category, id) : null;
}

/**
 * Goods a paid road job of `tiles` tiles would take (kind 'station' is flat). `goods` is null when none are due.
 * The caller pays with payGoods() and returns them as `goodsPaid`.
 * @returns {{ok:true,goods:Object<string,number>|null}|{ok:false,error:string,reason:string}}
 */
export function campaignGoodsBill(state, tiles, owner = null, kind = 'road') {
  if (!campaignMatch(state) || !isHumanOwner(state, owner)) return { ok: true, goods: null };
  const goods = transportGoodsFor(campaignEraIndex(state), kind, kind === 'station' ? null : kind, tiles);
  const afford = checkGoodsAffordable(state, goods);
  return afford.ok ? { ok: true, goods } : { ok: false, error: afford.error, reason: 'goods' };
}
