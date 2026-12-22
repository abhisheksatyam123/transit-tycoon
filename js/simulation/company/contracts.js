/**
 * Dynamic City & Industry Contracts (pure, deterministic, opt-in via settings.contracts).
 *
 * Offers timed cargo-delivery quotas in both random worlds and scenarios.
 * State lives lazily in state.contracts = { nextId, offers:[], active:[], completed:0, failed:0 }.
 * Uses an isolated monthly PRNG derived from (seed, year*12+month) so game.rng is never touched.
 */
import { makeRng } from '../core/rng.js';
import { getSetting } from '../core/settings.js';
import { notify } from '../core/news.js';
import { findIndustry, findTown, manhattan } from '../core/state.js';
import { adjustCompanyRating } from '../city/townTick.js';
import { formatMoney } from './currency.js';
import { generalAmount } from './prices.js';
import { earn, spend } from './economy.js';
import { INDUSTRY_BY_ID } from '../../config/industry/industries.js';
import { CARGO_BY_ID } from '../../config/industry/cargos.js';

export const MAX_CONTRACT_OFFERS = 3;
export const MAX_ACTIVE_CONTRACTS = 3;
const OFFER_MONTHS = 6;
const OFFER_CHANCE = 0.65;
const TOWN_RADIUS = 14;
const INDUSTRY_RADIUS = 6;
const TOWN_CARGOS = ['PASS', 'MAIL'];

/** Resolve contract destination entity or null. */
function targetEntity(state, dst) {
  return dst.type === 'town' ? findTown(state, dst.id) : findIndustry(state, dst.id);
}

/** Centre coordinates of a contract target. */
export function contractTargetPos(state, c) {
  const ent = targetEntity(state, c.dst);
  if (!ent) return null;
  return c.dst.type === 'town'
    ? { x: ent.x, y: ent.y }
    : { x: ent.x + (ent.w - 1) / 2, y: ent.y + (ent.h - 1) / 2 };
}

/** Human-readable target name. */
export function contractTargetName(state, c) {
  const ent = targetEntity(state, c.dst);
  return ent ? ent.name : '(gone)';
}

/** One-line description of a contract. */
export function describeContract(state, c) {
  const name = contractTargetName(state, c);
  const cargo = CARGO_BY_ID[c.cargoId];
  return `Deliver ${c.target} ${cargo ? cargo.name : c.cargoId} to ${name}`;
}

/** True when station (x,y) is within delivery radius of dst. */
function nearDst(state, dst, x, y) {
  const ent = targetEntity(state, dst);
  if (!ent) return false;
  if (dst.type === 'town') return manhattan(ent.x, ent.y, x, y) <= TOWN_RADIUS;
  return x >= ent.x - INDUSTRY_RADIUS && x <= ent.x + ent.w - 1 + INDUSTRY_RADIUS &&
    y >= ent.y - INDUSTRY_RADIUS && y <= ent.y + ent.h - 1 + INDUSTRY_RADIUS;
}

/** Pay reward and mark contract completed. */
function completeContract(ctx, c) {
  const { state } = ctx;
  const reward = generalAmount(state, c.reward);
  if (state.company.ledger && state.company.ledger.current) earn(state.company, reward, 'contracts');
  else state.company.money += reward;
  state.contracts.completed++;
  if (c.dst && c.dst.type === 'town') { const t = findTown(state, c.dst.id); if (t) adjustCompanyRating(t, 100); }
  notify(ctx, `Contract completed: ${describeContract(state, c)} (+${formatMoney(reward, 'DEFAULT')})`, 'good', 'general');
  if (ctx.emit) ctx.emit('contract', { status: 'completed', contract: c, reward });
}

/** Apply breach penalty and mark contract failed. */
function failContract(ctx, c) {
  const { state } = ctx;
  const penalty = generalAmount(state, c.penalty);
  if (state.company.ledger && state.company.ledger.current) spend(state.company, 'contractPenalties', penalty);
  else state.company.money -= penalty;
  state.contracts.failed++;
  if (c.dst && c.dst.type === 'town') { const t = findTown(state, c.dst.id); if (t) adjustCompanyRating(t, -50); }
  notify(ctx, `Contract expired: ${describeContract(state, c)} (-${formatMoney(penalty, 'DEFAULT')})`, 'bad', 'general');
  if (ctx.emit) ctx.emit('contract', { status: 'failed', contract: c, penalty });
}

/** Build one new deterministic contract offer, or null if no valid target exists. */
function makeContractOffer(state, rng) {
  const existing = [...(state.contracts?.offers || []), ...(state.contracts?.active || [])];
  const hasSimilar = (kind, dst, cargoId) => existing.some(
    (c) => c.kind === kind && c.dst.type === dst.type && c.dst.id === dst.id && c.cargoId === cargoId
  );

  const hasCargoProducer = (cargoId) => {
    if (TOWN_CARGOS.includes(cargoId)) return (state.towns || []).some((t) => (t.population || 0) > 0);
    return (state.industries || []).some((p) => (INDUSTRY_BY_ID[p.typeId]?.produces || []).includes(cargoId));
  };

  // Build candidate cargo destinations (industries + towns)
  const candidates = [];
  for (const ind of state.industries || []) {
    const def = INDUSTRY_BY_ID[ind.typeId];
    if (!def) continue;
    for (const cargoId of def.accepts || []) {
      if (!CARGO_BY_ID[cargoId]) continue;
      // Only offer if at least one active producer of this cargo exists on the map
      if (hasCargoProducer(cargoId) && !hasSimilar('cargo', { type: 'industry', id: ind.id }, cargoId)) {
        candidates.push({ dst: { type: 'industry', id: ind.id }, cargoId, scale: 1 });
      }
    }
  }
  for (const t of state.towns || []) {
    if (!t.population) continue;
    for (const cargoId of ['PASS', 'MAIL', 'GOOD', 'FOOD']) {
      if (CARGO_BY_ID[cargoId] && hasCargoProducer(cargoId) && !hasSimilar('cargo', { type: 'town', id: t.id }, cargoId)) {
        candidates.push({ dst: { type: 'town', id: t.id }, cargoId, scale: Math.max(1, t.population / 500) });
      }
    }
  }
  if (!candidates.length) return null;

  const pick = rng.pick(candidates);
  const cargo = CARGO_BY_ID[pick.cargoId];
  const baseQty = pick.cargoId === 'PASS' ? 250 : 180;
  const target = Math.max(80, Math.round((baseQty * Math.min(3, pick.scale) * (0.8 + rng.next() * 0.6)) / 10) * 10);
  const durationMonths = 12;
  const reward = Math.max(25000, Math.round((target * (cargo?.basePay || 30) * 6.5) / 1000) * 1000);
  return {
    id: 0, kind: 'cargo', cargoId: pick.cargoId,
    dst: pick.dst,
    target, progress: 0,
    durationMonths, remainingMonths: durationMonths, expiresMonths: OFFER_MONTHS,
    reward, penalty: Math.round(reward * 0.15),
  };
}

/**
 * Accept an open contract offer by id.
 * @param {{state:any, emit?:Function}} ctx
 * @param {number} contractId
 * @returns {{ok:true, contract:any}|{ok:false, error:string}}
 */
export function acceptContract(ctx, contractId) {
  const state = ctx.state;
  if (state.activeCompanyId != null) return { ok: false, error: 'Contracts are host-only' };
  const store = state.contracts;
  if (!store) return { ok: false, error: 'No contracts available' };
  if (store.active.length >= MAX_ACTIVE_CONTRACTS) return { ok: false, error: `Maximum ${MAX_ACTIVE_CONTRACTS} active contracts` };
  const idx = store.offers.findIndex((o) => o.id === contractId);
  if (idx < 0) return { ok: false, error: 'Contract offer not found' };
  const [offer] = store.offers.splice(idx, 1);
  offer.remainingMonths = offer.durationMonths;
  offer.progress = 0;
  store.active.push(offer);
  notify(ctx, `Contract accepted: ${describeContract(state, offer)}`, 'info', 'general');
  return { ok: true, contract: offer };
}

/**
 * Record a player cargo delivery toward any matching active cargo contract.
 * No-op when state.contracts is absent or delivery is from a rival vehicle.
 */
export function noteContractDelivery(ctx, cargoId, amount, toStation, ownerId = null) {
  const state = ctx.state;
  if (!state.contracts || !state.contracts.active.length || !(amount > 0) || ownerId != null || !toStation) return;
  const remaining = [];
  for (const c of state.contracts.active) {
    if (c.kind === 'cargo' && c.cargoId === cargoId && nearDst(state, c.dst, toStation.x, toStation.y)) {
      c.progress += amount;
      if (c.progress >= c.target) {
        c.progress = c.target;
        completeContract(ctx, c);
        continue;
      }
    }
    remaining.push(c);
  }
  state.contracts.active = remaining;
}

/** Monthly update: age offers, evaluate active contracts, and generate new offers when enabled. */
export function updateMonthly(game) {
  const state = game.state;
  const store = state.contracts;
  if (store) {
    store.offers = store.offers.filter((o) => {
      o.expiresMonths--;
      return o.expiresMonths > 0 && !!targetEntity(state, o.dst);
    });
    const nextActive = [];
    for (const c of store.active) {
      if (!targetEntity(state, c.dst)) continue;
      c.remainingMonths--;
      if (c.remainingMonths <= 0) { failContract(game.ctx, c); continue; }
      nextActive.push(c);
    }
    store.active = nextActive;
  }

  if (!getSetting(state, 'contracts')) return;
  if (store && store.offers.length >= MAX_CONTRACT_OFFERS) return;
  const rng = makeRng(`contract:${state.seed}:${state.date.year * 12 + state.date.month}`);
  if (!rng.chance(OFFER_CHANCE)) return;
  const offer = makeContractOffer(state, rng);
  if (!offer) return;
  if (!state.contracts) state.contracts = { nextId: 1, offers: [], active: [], completed: 0, failed: 0 };
  offer.id = state.contracts.nextId++;
  state.contracts.offers.push(offer);
  notify(game.ctx, `New contract offered: ${describeContract(state, offer)}`, 'info', 'general');
}

/** Return a read-only snapshot of offers, active contracts, and counts. */
export function listContracts(state) {
  const s = state.contracts;
  if (!s) return { offers: [], active: [], completed: 0, failed: 0 };
  return { offers: s.offers, active: s.active, completed: s.completed || 0, failed: s.failed || 0 };
}
