/**
 * Campaign economy helpers (owner rules D1 direct transport payment, D6 one goods store).
 * Pure, deterministic functions over `state`; no DOM, no random.
 *
 * The player faction's stockpile (js/simulation/civUnits.js, state.civFactions[0].stockpile) is the
 * one goods store of the campaign. Transport infrastructure jobs pay goods from it when queued and
 * get a proportional refund when cancelled or undone.
 */
import { STOCK_GOOD_NAMES } from '../config/infraGoods.js';

/** Player faction record of the campaign (first faction / the isPlayer one), or null. */
export function playerCivFaction(state) {
  const list = Array.isArray(state && state.civFactions) ? state.civFactions : null;
  if (!list || !list.length) return null;
  return list.find((f) => f && f.isPlayer) || list[0];
}

function ensureStockpile(state) {
  const f = playerCivFaction(state);
  if (!f) return null;
  if (!f.stockpile || typeof f.stockpile !== 'object') f.stockpile = {};
  return f.stockpile;
}

/** Read a stockpile resource quantity (0 when absent). */
export function stockGood(state, resId) {
  const f = playerCivFaction(state);
  const v = f && f.stockpile ? Number(f.stockpile[resId]) : 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Check a goods bill `{resId: qty}` against the stockpile.
 * @returns {{ok:true}|{ok:false, resId:string, need:number, have:number, error:string}}
 */
export function checkGoodsAffordable(state, goods) {
  const keys = goods ? Object.keys(goods) : [];
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = Math.max(0, Math.ceil(Number(goods[resId]) || 0));
    if (need <= 0) continue;
    const have = stockGood(state, resId);
    if (have < need) {
      const name = STOCK_GOOD_NAMES[resId] || resId;
      return {
        ok: false, resId, need, have,
        error: 'Not enough ' + name + ' in your stockpile: need ' + need + ', have ' + Math.floor(have),
      };
    }
  }
  return { ok: true };
}

/** Remove a goods bill from the stockpile (assumes checkGoodsAffordable passed). */
export function payGoods(state, goods) {
  const stock = ensureStockpile(state);
  if (!stock || !goods) return false;
  const keys = Object.keys(goods);
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const qty = Math.max(0, Math.ceil(Number(goods[resId]) || 0));
    if (qty > 0) stock[resId] = Math.max(0, (Number(stock[resId]) || 0) - qty);
  }
  return true;
}

/** Refund a (possibly partial) goods bill to the stockpile. */
export function refundGoods(state, goods) {
  const stock = ensureStockpile(state);
  if (!stock || !goods) return;
  const keys = Object.keys(goods);
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const qty = Math.floor(Number(goods[resId]) || 0);
    if (qty > 0) stock[resId] = (Number(stock[resId]) || 0) + qty;
  }
}

/** Scale a goods bill by `fraction` (0..1), rounding each entry down to whole units. */
export function scaleGoods(goods, fraction) {
  const out = {};
  if (!goods) return out;
  const f = Math.max(0, Math.min(1, Number(fraction) || 0));
  for (const [resId, qty] of Object.entries(goods)) {
    const v = Math.floor((Number(qty) || 0) * f + 1e-9);
    if (v > 0) out[resId] = v;
  }
  return out;
}
