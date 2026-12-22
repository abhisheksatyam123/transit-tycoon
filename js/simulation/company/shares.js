/**
 * Company shares (OpenTTD CmdBuyShareInCompany / CmdSellShareInCompany, economy.cpp), simplified.
 *
 * Opt-in: the `shares` setting (default off). Each rival company has 4 shares of 25%. The player may buy
 * and sell them while the setting is on. Price per share = company value / 4 (OpenTTD uses the company
 * value >> 2). Buying is not allowed in a company younger than 6 months, nor the player's own company.
 * Buying the 4th share (the last 25%) takes the whole company over: the same transfer as a takeover offer.
 * Rival shares the player holds count towards the player's company value at their share price.
 *
 * Simplified: AI rivals never buy or sell shares, and the player cannot sell a share to a rival.
 * Lazy state: rivals carry `playerShares` (0..4) only once the player bought a share.
 */
import { getSetting, infiniteMoney } from '../core/settings.js';
import { spend, earn } from './economy.js';
import { companyById } from '../core/owner.js';
import { transferRival } from './ai/aiCompanies.js';
import { pushNews } from '../core/news.js';

/** OpenTTD: a company can be bought only after it is this many months old. */
const SHARE_MIN_AGE_MONTHS = 6;
/** Shares per company (OpenTTD: 4 shares of 25%). */
const SHARES_PER_COMPANY = 4;

const monthOf = (date) => date.year * 12 + date.month;

/** Shares held in a rival by `owner` (null/undefined = host player, number = MP rival id). */
export function playerSharesOf(r, owner = null) {
  if (!r) return 0;
  if (owner == null) return r.playerShares | 0;
  return (r.sharesByOwner && r.sharesByOwner[owner]) | 0;
}

/** Total shares held across all owners in a rival. */
function totalSharesHeld(r) {
  if (!r) return 0;
  let total = r.playerShares | 0;
  if (r.sharesByOwner && typeof r.sharesByOwner === 'object') {
    for (const v of Object.values(r.sharesByOwner)) total += v | 0;
  }
  return total;
}

/** Share price of a rival: its company value / 4 (OpenTTD). */
export function sharePrice(r) {
  return Math.floor(Math.max(0, r.companyValue || 0) / SHARES_PER_COMPANY);
}

/** Value of the player's rival shares (added to the player's company value). */
export function sharesValue(state) {
  let v = 0;
  for (const r of state.rivals || []) if (!r.bankrupt && playerSharesOf(r)) v += playerSharesOf(r) * sharePrice(r);
  return v;
}

/**
 * Buy or sell one share (25%) of an AI rival.
 * @param {{state:any}} ctx
 * @param {number} rivalId
 * @param {'buy'|'sell'} action
 * @param {number|{owner?:number|null}|null} [ownerOrOpts=null]
 * @returns {{ok:true, price:number, takeover?:boolean}|{ok:false, error:string}}
 */
export function tradeShare(ctx, rivalId, action, ownerOrOpts = null) {
  const { state } = ctx;
  if (!getSetting(state, 'shares')) return { ok: false, error: 'Company shares are switched off in Settings' };
  const owner = (ownerOrOpts && typeof ownerOrOpts === 'object') ? (ownerOrOpts.owner ?? state.activeCompanyId ?? null) : (ownerOrOpts ?? state.activeCompanyId ?? null);
  const buyer = owner == null ? state.company : companyById(state, owner);
  if (!buyer || buyer.bankrupt) return { ok: false, error: 'No such buyer company' };
  const r = (state.rivals || []).find((q) => q.id === rivalId);
  if (!r || r.bankrupt) return { ok: false, error: 'No such company' };
  if (r.isHuman) return { ok: false, error: 'Cannot trade shares in a human company' };
  if (owner != null && owner === r.id) return { ok: false, error: 'Cannot trade shares in your own company' };
  const held = playerSharesOf(r, owner);
  const totalHeld = totalSharesHeld(r);
  const price = sharePrice(r);
  const buyerLabel = owner == null ? 'You' : (buyer.name || 'A company');
  if (action === 'buy') {
    if (monthOf(state.date) - (r.foundedAt ?? 0) < SHARE_MIN_AGE_MONTHS) return { ok: false, error: `Company is younger than ${SHARE_MIN_AGE_MONTHS} months` };
    if (held >= SHARES_PER_COMPANY) return { ok: false, error: 'You own all the shares' };
    if (totalHeld >= SHARES_PER_COMPANY) return { ok: false, error: 'All shares are already owned' };
    if (!infiniteMoney(state) && price > 0 && price > buyer.money) return { ok: false, error: 'Not enough money for a share' };
    spend(buyer, 'property', price);
    if (owner == null) {
      r.playerShares = held + 1;
    } else {
      (r.sharesByOwner ??= {})[owner] = held + 1;
    }
    if (held + 1 === SHARES_PER_COMPANY) {
      // the 4th share is the whole company: takeover (OpenTTD ownership transfer)
      pushNews(state, `${buyerLabel} bought the last shares in ${r.name} for ${price} and took it over.`, 'good', undefined, undefined, 'company');
      transferRival(ctx, r, owner);
      return { ok: true, price, takeover: true };
    }
    pushNews(state, `${buyerLabel} bought a 25% share in ${r.name} for ${price}.`, 'info', undefined, undefined, 'company');
    return { ok: true, price };
  }
  if (action === 'sell') {
    if (held <= 0) return { ok: false, error: 'You own no shares in this company' };
    earn(buyer, price, 'property');
    if (owner == null) {
      r.playerShares = held - 1;
    } else if (r.sharesByOwner) {
      r.sharesByOwner[owner] = held - 1;
      if (r.sharesByOwner[owner] <= 0) delete r.sharesByOwner[owner];
    }
    pushNews(state, `${buyerLabel} sold a 25% share in ${r.name} for ${price}.`, 'info', undefined, undefined, 'company');
    return { ok: true, price };
  }
  return { ok: false, error: 'Unknown action' };
}

/** Why a trade is not possible right now ('' when allowed): used by the Companies window tooltips. */
export function shareBlock(state, rivalId, action, owner = null) {
  if (!getSetting(state, 'shares')) return 'Company shares are switched off (Settings > Companies)';
  const r = (state.rivals || []).find((q) => q.id === rivalId);
  if (!r || r.bankrupt) return 'This company is no longer listed';
  if (r.isHuman) return 'Shares cannot be traded in a human company';
  const buyer = owner == null ? state.company : companyById(state, owner);
  if (!buyer || buyer.bankrupt) return 'Buyer company is not active';
  const held = playerSharesOf(r, owner);
  const totalHeld = totalSharesHeld(r);
  if (action === 'buy') {
    if (monthOf(state.date) - (r.foundedAt ?? 0) < SHARE_MIN_AGE_MONTHS) return `Shares can be bought only after ${SHARE_MIN_AGE_MONTHS} months of company life`;
    if (held >= SHARES_PER_COMPANY) return 'You own all the shares';
    if (totalHeld >= SHARES_PER_COMPANY) return 'All shares are already owned';
    if (!infiniteMoney(state) && sharePrice(r) > 0 && sharePrice(r) > buyer.money) return 'Not enough money';
    return '';
  }
  return held <= 0 ? 'You own no shares in this company' : '';
}
