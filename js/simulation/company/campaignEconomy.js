/**
 * Campaign economy helpers (owner rules D1 direct transport payment, D6 one goods store).
 * Pure, deterministic functions over `state`; no DOM, no random.
 *
 * The player faction's stockpile (js/simulation/civ/units/civUnits.js, state.civFactions[0].stockpile) is the
 * one goods store of the campaign. Transport infrastructure jobs pay goods from it when queued and
 * get a proportional refund when cancelled or undone.
 */
import { STOCK_GOOD_NAMES, transportGoodsFor } from '../../config/transport/infraGoods.js';
import { currentHistory10kEra } from '../../config/transport/historicalVehicles.js';
import { isHumanOwner } from '../core/owner.js';

/**
 * Trusted flags of build command options. Symbol keys cannot be written in JSON command payloads, so only
 * simulation code can set them; they survive the `{ ...opts }` copies the build commands make.
 */
/** The job was charged (money and goods) when queued: the finishing build must not charge or check money again. */
export const PREPAID = Symbol('prepaid');
/** The build is run by the construction manager, which handles goods itself. */
export const FROM_JOB = Symbol('fromJob');

/**
 * Goods bill of a road build that does not go through a construction job (campaign, human owner): the same
 * price a queued job pays for `units` new tiles. Rail builds outside a job keep taking money only.
 * @returns {{ok:true, goods:Record<string,number>|null}|{ok:false, error:string, reason:'goods'}}
 */
export function immediateGoodsBill(state, opts, kind, layer, units) {
  const owner = opts.owner !== undefined ? (opts.owner ?? null) : (state.activeCompanyId ?? null);
  if (layer !== 'road' || opts[PREPAID] || opts[FROM_JOB] || state.editor || !(units > 0)
    || !(state.history10k && state.history10k.enabled === true) || !isHumanOwner(state, owner)) return { ok: true, goods: null };
  const era = currentHistory10kEra(state);
  const goods = transportGoodsFor(era ? era.index : 0, kind, layer, units);
  const afford = checkGoodsAffordable(state, goods);
  return afford.ok ? { ok: true, goods } : { ok: false, error: afford.error, reason: 'goods' };
}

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

/** Add a stockpile good directly to the player faction (campaign jungle clearing yield, etc.). */
export function creditGood(state, resId, qty) {
  const n = Number(qty);
  if (!resId || !Number.isFinite(n) || n <= 0) return;
  const stock = ensureStockpile(state);
  if (!stock) return;
  stock[resId] = (Number(stock[resId]) || 0) + n;
}

/**
 * D6 one wallet: in the campaign the player faction's stockpile.gold is company.money.
 * The accessor is non-enumerable so saves store only company.money (one value, never both).
 * A legacy own `gold` value (old save or the fresh bootstrap) is folded into company.money 1:1
 * once, then removed. Idempotent: calling again only ensures the accessor.
 * @returns {boolean} true when the campaign wallet is installed
 */
export function installUnifiedWallet(state) {
  if (!state || !state.history10k || state.history10k.enabled !== true) return false;
  const comp = state.company;
  if (!comp || typeof comp.money !== 'number') return false;
  const f = playerCivFaction(state);
  if (!f) return false;
  if (!f.stockpile || typeof f.stockpile !== 'object') f.stockpile = {};
  const sp = f.stockpile;
  if (Object.prototype.hasOwnProperty.call(sp, 'gold') && typeof Object.getOwnPropertyDescriptor(sp, 'gold').get !== 'function') {
    const legacyGold = Number(sp.gold);
    delete sp.gold;
    if (Number.isFinite(legacyGold) && legacyGold !== 0) comp.money = (Number(comp.money) || 0) + legacyGold;
  }
  if (typeof Object.getOwnPropertyDescriptor(sp, 'gold')?.get === 'function') return true;
  Object.defineProperty(sp, 'gold', {
    enumerable: false,
    configurable: true,
    get() { return Number(comp.money) || 0; },
    set(v) { comp.money = Number(v) || 0; },
  });
  return true;
}

/**
 * D6 one goods store: the campaign HUD reads history10k.timberStock / stoneStock as derived views of
 * the faction stockpile (wood / stone). Non-enumerable getters, never saved.
 */
export function installHistory10kViews(state) {
  const h = state && state.history10k;
  if (!h || h.enabled !== true) return false;
  for (const pair of [['timberStock', 'wood'], ['stoneStock', 'stone']]) {
    const view = pair[0], resId = pair[1];
    const desc = Object.getOwnPropertyDescriptor(h, view);
    if (desc && typeof desc.get === 'function') continue;
    if (Object.prototype.hasOwnProperty.call(h, view)) delete h[view];
    Object.defineProperty(h, view, {
      enumerable: false,
      configurable: true,
      get() { return stockGood(state, resId); },
      set(v) { const sp = ensureStockpile(state); if (sp) sp[resId] = Math.max(0, Number(v) || 0); },
    });
  }
  return true;
}
