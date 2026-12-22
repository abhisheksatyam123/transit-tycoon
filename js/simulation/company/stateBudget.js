/**
 * R13 State budget (G9, docs/SPEC_COUNTRY_MANAGEMENT.md §4 Phase D): the state's monthly ledger of wages, retail
 * sales, service and utility upkeep, the trade balance and loans in both currencies. Opt-in setting `stateBudget`
 * (false by default, true in the Republic preset). Off: no state, no money moved, saves unchanged.
 *
 * The monthly money pass that already exists (`simulation/company/companyManager.js:updateMonthly1`) charges loan interest,
 * property upkeep, service upkeep and city taxes, and `simulation/industry/supplyChain.js` credits export revenue ('commerce') as goods
 * are produced. Those lines are *booked* here from the same sources but not moved twice: the record carries the full
 * ledger `net = income - expense` and `cashNet = net - settled income + settled expense`, the part this module
 * actually moves (wages, retail, utilities).
 * `ALREADY_SETTLED` names the lines the classic finances pass pays, so the window can group them.
 *
 * Bankruptcy (briefing: consequence at BANKRUPT_GRACE_MONTHS months stuck at the loan ceiling with negative cash):
 * a forced borrow up to the cap, a flag and a happiness penalty exposed through `budgetHappinessDelta()` (the
 * simulation/city/cityServices.js hook the lead wires next to `taxHappinessDelta`). Hard-currency debt lives in
 * `state.stateBudget.hardDebt` and warns at HARD_CURRENCY_DEBT_LIMIT.
 *
 * Pure/deterministic: no Math.random, no Date.now, plain-JSON state, object keys walked in sorted order.
 */
import { getSetting } from '../core/settings.js';
import { hasCitizenNeeds, hasRepublicMode, hasStateBudget, hasWorkforce } from '../core/rules.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { SUPPLY_RESOURCE_BY_ID } from '../../config/industry/supplyChain.js';
import { cityBudgetLines } from '../city/cityBudget.js';
import { SERVICE_UPKEEP_PERCENT } from '../city/serviceUpkeep.js';
import { maxLoanCap, monthlyLoanInterest, spend, earn } from './economy.js';
import { inflateCost, COST_INDEX } from './cargoPayment.js';
import { customsEnabled, ensureCustoms } from './customs.js';

/** Monthly wage per staffed worker (city-building jobs are the workforce). */
export const WAGE_PER_WORKER_MONTH = 12;
/** Share of a workplace's jobs that counts as staffed when the `workforce` setting is off. */
export const WAGE_OCCUPANCY_DEFAULT = 0.75;
/** Share of shop sales that reaches the state treasury (the rest is the shopkeeper's). */
export const RETAIL_MARGIN = 0.35;
/** Monthly interest the state plan books per unit of loan (independent of the classic `loanInterestRate`). */
export const LOAN_INTEREST_RATE_MONTH = 0.004;
/** Months at the loan ceiling with negative cash before the bankruptcy consequence fires. */
export const BANKRUPT_GRACE_MONTHS = 3;
/** Hard-currency debt above this is a warning (and a bankruptcy trigger, like the local ceiling). */
export const HARD_CURRENCY_DEBT_LIMIT = 50000;
/** Happiness points the state loses while bankrupt (local or hard), exposed via budgetHappinessDelta(). */
export const BANKRUPT_HAPPINESS_PENALTY = 10;
/** Ring-buffer length of `state.stateBudget.history` (small per-month records). */
export const BUDGET_HISTORY_MONTHS = 24;
/** Default amount for the window's Borrow/Repay buttons. */
export const BUDGET_LOAN_STEP = 10000;

/**
 * Ledger lines the existing monthly pass settles in cash (booked here, not moved again):
 * trade = simulation/industry/supplyChain.js exports credited as 'commerce'; taxes = cityBudget.monthlyTaxIncome;
 * upkeep = serviceUpkeep; interest = the loan interest CompanyManager charges. Wages, retail and utilities are the
 * lines this module moves.
 */
export const ALREADY_SETTLED = Object.freeze({ trade: true, taxes: true, upkeep: true, interest: true });

/** Industry kinds whose completed buildings pay utility upkeep (power grid and water network nodes). */
export const UTILITY_INDUSTRY_KINDS = Object.freeze(['power', 'water']);

/** Shops sell these citizen-needs resources; `rec.food`/`rec.goods` is the citizens' monthly consumption. */
const SHOP_SALE_RESOURCES = Object.freeze([['food', 'packaged_food'], ['goods', 'consumer_goods']]);

/** True when the `stateBudget` setting is on for this state. */
export function stateBudgetEnabled(state) {
  return hasStateBudget(state);
}

/** Month key (year * 12 + month) of the state date, the idempotency gate of one monthly pass. */
export function budgetMonthKey(state) {
  const d = state && state.date;
  const y = d && Number.isFinite(d.year) ? d.year : 0;
  const m = d && Number.isFinite(d.month) ? d.month : 0;
  return y * 12 + m;
}

/** Lazily create/fill `state.stateBudget` (old saves load unchanged). */
export function ensureStateBudget(state) {
  if (!state || typeof state !== 'object') return null;
  let rec = state.stateBudget;
  if (!rec || typeof rec !== 'object') rec = state.stateBudget = {};
  if (!Array.isArray(rec.history)) rec.history = [];
  if (!Number.isFinite(rec.monthKey)) rec.monthKey = -1;
  if (!Number.isFinite(rec.bankruptMonths)) rec.bankruptMonths = 0;
  if (!Number.isFinite(rec.hardDebt)) rec.hardDebt = 0;
  if (!Number.isFinite(rec.tradeAccum)) rec.tradeAccum = 0;
  if (!Number.isFinite(rec.happinessPenalty)) rec.happinessPenalty = 0;
  if (rec.bankrupt !== true) rec.bankrupt = false;
  if (rec.hardBankrupt !== true) rec.hardBankrupt = false;
  if (rec.thisMonth === undefined) rec.thisMonth = null;
  return rec;
}

/**
 * Staffed workers: `state.workforce.byBuilding` sums `staffed` when the `workforce` setting is on; otherwise the
 * completed buildings' jobs at WAGE_OCCUPANCY_DEFAULT (simulation/industry/workforce.js:84 is the same `spec.jobs` source).
 */
export function staffedWorkers(state, companyId = null) {
  const cid = companyId ?? null;
  if (hasWorkforce(state)) {
    const byBuilding = state.workforce && state.workforce.byBuilding;
    if (byBuilding && typeof byBuilding === 'object') {
      const ownerById = new Map();
      for (const b of state.cityBuildings || []) {
        if (b && b.id != null) ownerById.set(String(b.id), b.ownerId ?? null);
      }
      let sum = 0;
      for (const id of Object.keys(byBuilding).sort()) {
        const bOwner = ownerById.has(id) ? ownerById.get(id) : null;
        if (bOwner !== cid) continue;
        sum += Number(byBuilding[id] && byBuilding[id].staffed) || 0;
      }
      return Math.max(0, sum);
    }
  }
  let jobs = 0;
  for (const b of state.cityBuildings || []) {
    if (!b || b.stage !== 3) continue;
    if ((b.ownerId ?? null) !== cid) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    jobs += (spec && Number(spec.jobs)) || 0;
  }
  return Math.round(jobs * WAGE_OCCUPANCY_DEFAULT);
}

/** Wages line: staffed workers x WAGE_PER_WORKER_MONTH. */
export function budgetWages(state, companyId = null) {
  return Math.round(staffedWorkers(state, companyId) * WAGE_PER_WORKER_MONTH);
}

/** Retail line: citizens' monthly shop purchases valued at the resource `unitValue` x RETAIL_MARGIN. */
export function budgetRetail(state) {
  if (!hasCitizenNeeds(state)) return 0;
  const rec = state.citizenNeeds;
  if (!rec || typeof rec !== 'object') return 0;
  let sales = 0;
  for (const [key, resId] of SHOP_SALE_RESOURCES) {
    const units = Number(rec[key] && rec[key].supplied) || 0;
    const spec = SUPPLY_RESOURCE_BY_ID[resId];
    sales += Math.max(0, units) * ((spec && Number(spec.unitValue)) || 0);
  }
  return Math.round(sales * RETAIL_MARGIN);
}

/** Utilities line: completed power-grid / water-network buildings at SERVICE_UPKEEP_PERCENT of build cost. */
export function budgetUtilities(state, companyId = null) {
  const cid = companyId ?? null;
  let total = 0;
  for (const b of state.cityBuildings || []) {
    if (!b || b.stage !== 3) continue;
    if ((b.ownerId ?? null) !== cid) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    if (!spec || !UTILITY_INDUSTRY_KINDS.includes(spec.industryKind)) continue;
    const price = Number.isFinite(b.cost) ? b.cost : Number(spec.cost) || 0;
    total += Math.round((Math.max(0, price) * SERVICE_UPKEEP_PERCENT) / 100);
  }
  return total;
}

/**
 * Interest line: the same `monthlyLoanInterest` companyManager.js charges (loanInterestRate setting), so the
 * already-settled interest line matches the cash that really left. LOAN_INTEREST_RATE_MONTH is only the fallback
 * for a state without the economy settings (unit fixtures).
 */
export function budgetInterest(state, loan) {
  const l = Number.isFinite(loan) ? Math.max(0, loan) : 0;
  if (state && state.settings && getSetting(state, 'loanInterestRate') != null) {
    const v = monthlyLoanInterest(state, l);
    if (Number.isFinite(v)) return Math.max(0, Math.round(v));
  }
  return Math.round(l * LOAN_INTEREST_RATE_MONTH);
}

/**
 * Trade line: export revenue credited since the start of the month. `noteBudgetSupplyTick` accumulates
 * supplyChain.dailyRevenue when the lead wires it; otherwise the month's 'commerce' ledger entry (the same money,
 * credited at simulation/industry/supplyChain.js:441) is the source of record.
 */
export function budgetTrade(state) {
  const sb = state.stateBudget;
  if (sb && Number.isFinite(sb.tradeAccum) && sb.tradeAccum > 0) return Math.round(sb.tradeAccum);
  const cur = state.company && state.company.ledger && state.company.ledger.current;
  const v = cur && cur.byType ? Number(cur.byType.commerce) : 0;
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

/**
 * Optional hook: call after `tickSupplyChain` to accumulate `state.supplyChain.dailyRevenue` into the month's trade
 * line (dailyRevenue is reset every supply cycle, so the month total needs an accumulator). No-op when off.
 * @returns {number} the accumulated trade revenue this month
 */
export function noteBudgetSupplyTick(state) {
  if (!stateBudgetEnabled(state)) return 0;
  const sc = state.supplyChain;
  if (!sc || !(Number(sc.dailyRevenue) > 0)) return 0;
  const sb = ensureStateBudget(state);
  sb.tradeAccum = (sb.tradeAccum || 0) + Number(sc.dailyRevenue);
  return sb.tradeAccum;
}

/**
 * Hard-currency side from customs.js (read defensively; the module may be off). Income = last month's hard export
 * share (`tradeBalance.hard`, rolled up by tickCustoms before this pass), expense = the hard part of last month's
 * import bills (`tradeBalance.hardCost`), balance = the hard purse (`hardCurrency`). Null balance = no customs.
 * @returns {{income:number, expense:number, balance:number|null}}
 */
export function customsHard(state) {
  const c = state && state.customs;
  if (!c || typeof c !== 'object') return { income: 0, expense: 0, balance: null };
  const tb = c.tradeBalance && typeof c.tradeBalance === 'object' ? c.tradeBalance : {};
  const n = (v) => (Number.isFinite(v) ? v : 0);
  return {
    income: n(tb.hard),
    expense: n(tb.hardCost),
    balance: Number.isFinite(c.hardCurrency) ? c.hardCurrency : null,
  };
}

/** Happiness penalty of the budget for simulation/city/cityServices.js: negative while bankrupt, 0 when off or healthy. */
export function budgetHappinessDelta(state) {
  if (!state || !stateBudgetEnabled(state)) return 0;
  const sb = state.stateBudget;
  const p = sb && Number.isFinite(sb.happinessPenalty) ? sb.happinessPenalty : 0;
  return p > 0 ? -Math.round(p) : 0;
}

/** Recompute the exposed penalty from the local/hard bankruptcy flags (never stacks). */
function refreshHappinessPenalty(sb) {
  const local = sb.bankrupt ? BANKRUPT_HAPPINESS_PENALTY : 0;
  const hard = sb.hardBankrupt ? BANKRUPT_HAPPINESS_PENALTY : 0;
  sb.happinessPenalty = Math.max(local, hard);
}

/**
 * Bankruptcy consequence, applied once: an emergency forced borrow that clears the negative balance (it may exceed
 * the normal loan ceiling — that is the penalty: the debt grows and keeps costing interest), the flag and the
 * happiness penalty.
 */
function applyBankruptcy(state, sb, record) {
  const c = state.company;
  const need = Math.max(0, -c.money);
  if (need > 0) {
    c.loan = (Number(c.loan) || 0) + need;
    c.money += need;
  }
  sb.bankrupt = true;
  sb.bankruptMonth = sb.monthKey;
  sb.rescue = need;
  record.bankrupt = { rescue: need };
  record.balance.local = c.money;
}

/**
 * One monthly budget pass (self-gated by `monthKey`, like tickPublicServices). Books the ledger, moves `cashNet` to
 * `state.company.money`, appends the month to the 24-entry ring buffer and runs the bankruptcy checks.
 * @returns {object|null} the month's ledger record (same object on repeat calls in one month); null when off
 */
export function budgetMonth(state) {
  if (!stateBudgetEnabled(state)) return null;
  const sb = ensureStateBudget(state);
  const monthKey = budgetMonthKey(state);
  if (sb.monthKey === monthKey && sb.thisMonth) return sb.thisMonth; // idempotent per month
  const c = state.company;
  if (!c || typeof c.money !== 'number') return null;

  // ---- ledger lines (cityBudgetLines owns the city's taxes-in / upkeep-out numbers)
  const city = cityBudgetLines(state);
  const wages = budgetWages(state, null);
  const retail = budgetRetail(state);
  const taxes = inflateCost(state, COST_INDEX.general, city.taxes); // same scaling as companyManager.js:103
  const upkeep = inflateCost(state, COST_INDEX.property, city.upkeep); // companyManager.js:101
  const utilities = inflateCost(state, COST_INDEX.property, budgetUtilities(state, null));
  const interest = budgetInterest(state, c.loan);
  const trade = budgetTrade(state);
  const otherIn = 0; // hooks for future state plans (R13 contracts)
  const otherOut = 0;

  const incomeTotal = trade + retail + taxes + otherIn;
  const expenseTotal = wages + upkeep + utilities + interest + otherOut;
  const net = incomeTotal - expenseTotal;
  // Lines already settled in cash by the existing monthly pass: remove their signed contribution from the move
  // (income was already credited, so subtract it; expense was already charged, so add it back).
  const settled = trade + taxes + upkeep + interest;
  const cashNet = net - trade - taxes + upkeep + interest;
  // Competitive MP parity: split retail share by owned completed commercial shops when human rivals are active.
  const humanRivals = (state.rivals || []).filter((r) => r && r.isHuman && !r.bankrupt && typeof r.money === 'number');
  let hostRetail = retail;
  const rivalRetailById = new Map();
  if (humanRivals.length > 0 && retail > 0) {
    const shopCounts = new Map();
    let totalShops = 0;
    for (const b of state.cityBuildings || []) {
      if (!b || b.stage !== 3) continue;
      const spec = CITY_BUILDING_BY_ID[b.buildingId];
      if (!spec || spec.category !== 'commercial') continue;
      const owner = b.ownerId ?? null;
      if (owner !== null && !humanRivals.some((r) => r.id === owner)) continue;
      shopCounts.set(owner, (shopCounts.get(owner) || 0) + 1);
      totalShops++;
    }
    if (totalShops > 0) {
      hostRetail = Math.round((retail * (shopCounts.get(null) || 0)) / totalShops);
      for (const r of humanRivals) {
        rivalRetailById.set(r.id, Math.round((retail * (shopCounts.get(r.id) || 0)) / totalShops));
      }
    } else {
      const equalShare = Math.round(retail / (1 + humanRivals.length));
      hostRetail = equalShare;
      for (const r of humanRivals) rivalRetailById.set(r.id, equalShare);
    }
  }
  const hostCashNet = cashNet - retail + hostRetail;

  // Book the un-settled lines through the company ledger so Finances shows them (State wages / Retail sales /
  // Utility upkeep rows); a bare {money} fixture without a ledger just moves the cash. Total move = hostCashNet.
  if (c.ledger && c.ledger.current) {
    if (hostRetail) earn(c, hostRetail, 'retail');
    if (wages) spend(c, 'wages', wages);
    if (utilities) spend(c, 'utilities', utilities);
  } else if (hostCashNet) {
    c.money += hostCashNet;
  }
  // Competitive MP parity: credit each human rival's retail share alongside their own city buildings' wages & utilities.
  for (const r of humanRivals) {
    const rRetail = rivalRetailById.get(r.id) || 0;
    const rWages = budgetWages(state, r.id);
    const rUtils = inflateCost(state, COST_INDEX.property, budgetUtilities(state, r.id));
    if (r.ledger && r.ledger.current) {
      if (rRetail) earn(r, rRetail, 'retail');
      if (rWages) spend(r, 'wages', rWages);
      if (rUtils) spend(r, 'utilities', rUtils);
    } else {
      const rNet = rRetail - rWages - rUtils;
      if (rNet) r.money += rNet;
    }
  }

  const useRepublic = hasRepublicMode(state);
  const h = customsHard(state);
  let hardDebt = Number(sb.hardDebt) || 0;
  let hardPurse = h.balance;
  let hardInterest = 0;
  if (hardDebt > 0) {
    hardInterest = budgetInterest(state, hardDebt);
    if (hardInterest > 0) {
      const cu = state.customs && typeof state.customs === 'object' ? state.customs : null;
      const purse = cu && Number.isFinite(cu.hardCurrency) ? Math.max(0, cu.hardCurrency) : 0;
      const paidFromPurse = Math.min(purse, hardInterest);
      const capitalized = hardInterest - paidFromPurse;
      if (cu && paidFromPurse > 0) {
        cu.hardCurrency = purse - paidFromPurse;
        hardPurse = cu.hardCurrency;
      }
      if (capitalized > 0) {
        sb.hardDebt = hardDebt + capitalized;
        hardDebt = sb.hardDebt;
      }
    }
  }
  const hardExpense = h.expense + hardInterest;
  const hardNet = h.income - hardExpense;
  // Net hard position: the customs purse minus what the state owes abroad.
  const hardBalance = (hardPurse !== null ? hardPurse : 0) - hardDebt;

  const record = {
    year: state.date && Number.isFinite(state.date.year) ? state.date.year : 0,
    month: state.date && Number.isFinite(state.date.month) ? state.date.month : 0,
    income: { trade, retail, taxes, other: otherIn },
    expense: { wages, upkeep, utilities, interest, other: otherOut },
    net,
    cashNet,
    settled: { trade, taxes, upkeep, interest },
    balance: { local: c.money, hard: hardBalance },
    hard: (useRepublic || hardInterest > 0)
      ? { income: h.income, expense: hardExpense, interest: hardInterest, net: hardNet }
      : { income: h.income, expense: h.expense, net: hardNet },
  };
  sb.monthKey = monthKey;

  // ---- local bankruptcy: consecutive months stuck at the loan ceiling with negative cash (balance after cashNet)
  if (!sb.bankrupt) {
    const stuck = c.money < 0 && (Number(c.loan) || 0) >= maxLoanCap(state, c);
    if (stuck) sb.bankruptMonths = (Number(sb.bankruptMonths) || 0) + 1;
    else sb.bankruptMonths = 0;
    if (sb.bankruptMonths >= BANKRUPT_GRACE_MONTHS) applyBankruptcy(state, sb, record);
  } else {
    sb.bankruptMonths = 0; // already declared: the warning counter is spent
    // Recovered: cash back above zero and the debt back under the normal ceiling (the emergency loan repaid).
    if (c.money >= 0 && (Number(c.loan) || 0) <= maxLoanCap(state, c)) {
      sb.bankrupt = false;
      sb.recoveredMonth = monthKey;
      record.recovered = true;
    }
  }

  // ---- hard-currency debt over the limit: one warning episode, same happiness penalty
  if (hardDebt > HARD_CURRENCY_DEBT_LIMIT) {
    if (!sb.hardBankrupt) {
      sb.hardBankrupt = true;
      sb.hardBankruptMonth = monthKey;
    }
  } else if (hardDebt <= HARD_CURRENCY_DEBT_LIMIT) {
    sb.hardBankrupt = false;
  }
  refreshHappinessPenalty(sb);

  // ---- ring buffer (small plain-JSON records) + the full current ledger for the window
  sb.history.push({
    year: record.year, month: record.month, income: incomeTotal, expense: expenseTotal, net, cashNet,
    balance: { local: record.balance.local, hard: record.balance.hard },
  });
  if (sb.history.length > BUDGET_HISTORY_MONTHS) sb.history.splice(0, sb.history.length - BUDGET_HISTORY_MONTHS);
  sb.thisMonth = record;
  sb.tradeAccum = 0;
  return record;
}

/**
 * Borrow for the state plan. `local` reuses the company loan machinery (`company.loan`, capped by maxLoanCap);
 * `hard` adds to `state.stateBudget.hardDebt`. Exact amounts: unlike economy.borrow() this does not round up to
 * LOAN_STEP, so the window and tests can move a precise figure.
 * @returns {{ok:boolean, cost?:number, error?:string, amount?:number, currency?:string, loan?:number, hardDebt?:number}}
 */
export function borrow(state, amount = BUDGET_LOAN_STEP, currency = 'local') {
  const c = state && state.company;
  if (!c || typeof c.money !== 'number') return { ok: false, error: 'No company' };
  const amt = Math.round(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, error: 'Invalid amount' };
  if (currency === 'hard') {
    if (state.activeCompanyId != null) {
      if (!customsEnabled(state) && !(state.customs && typeof state.customs === 'object')) {
        return { ok: false, error: 'Customs is off: no hard-currency account' };
      }
      const curDebt = Math.max(0, Number(c.hardDebt) || 0);
      if (curDebt + amt > HARD_CURRENCY_DEBT_LIMIT) {
        return { ok: false, error: 'Maximum hard-currency loan reached' };
      }
      c.hardDebt = curDebt + amt;
      c.hardCurrency = (Number(c.hardCurrency) || 0) + amt;
      return { ok: true, cost: 0, amount: amt, currency: 'hard', hardDebt: c.hardDebt };
    }
    // Hard-currency loans land in the customs purse (the only place hard currency is spent: imports).
    const cu = (state.customs && typeof state.customs === 'object')
      ? state.customs
      : (customsEnabled(state) ? ensureCustoms(state) : null);
    if (!cu || typeof cu !== 'object') return { ok: false, error: 'Customs is off: no hard-currency account' };
    const sb = ensureStateBudget(state);
    if (!sb) return { ok: false, error: 'No state budget' };
    const curDebt = Math.max(0, Number(sb.hardDebt) || 0);
    if (curDebt + amt > HARD_CURRENCY_DEBT_LIMIT) {
      return { ok: false, error: 'Maximum hard-currency loan reached' };
    }
    sb.hardDebt = curDebt + amt;
    cu.hardCurrency = (Number(cu.hardCurrency) || 0) + amt;
    return { ok: true, cost: 0, amount: amt, currency: 'hard', hardDebt: sb.hardDebt };
  }
  const cap = maxLoanCap(state, c);
  const room = Math.max(0, cap - (Number(c.loan) || 0));
  if (amt > room) return { ok: false, error: 'Maximum loan reached' };
  c.loan = (Number(c.loan) || 0) + amt;
  c.money += amt;
  return { ok: true, cost: 0, amount: amt, currency: 'local', loan: c.loan };
}

/**
 * Repay a budget loan (local: company.loan from company cash; hard: hardDebt). Never takes a balance below zero and
 * never pays more than the debt.
 */
export function repayBudgetLoan(state, amount, currency = 'local') {
  const c = state && state.company;
  if (!c || typeof c.money !== 'number') return { ok: false, error: 'No company' };
  const amt = Math.round(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, error: 'Invalid amount' };
  if (currency === 'hard') {
    if (state.activeCompanyId != null) {
      const purse = Math.max(0, Number(c.hardCurrency) || 0);
      const debt = Math.max(0, Number(c.hardDebt) || 0);
      const pay = Math.min(amt, debt, purse);
      if (pay <= 0) return { ok: false, error: debt <= 0 ? 'No hard-currency debt to repay' : 'Not enough hard currency' };
      c.hardDebt = debt - pay;
      c.hardCurrency = purse - pay;
      return { ok: true, cost: 0, amount: pay, currency: 'hard', hardDebt: c.hardDebt };
    }
    const sb = ensureStateBudget(state);
    if (!sb) return { ok: false, error: 'No state budget' };
    const cu = state.customs && typeof state.customs === 'object' ? state.customs : null;
    const purse = cu ? Math.max(0, Number(cu.hardCurrency) || 0) : 0;
    const debt = Math.max(0, Number(sb.hardDebt) || 0);
    const pay = Math.min(amt, debt, purse);
    if (pay <= 0) return { ok: false, error: debt <= 0 ? 'No hard-currency debt to repay' : 'Not enough hard currency' };
    sb.hardDebt -= pay;
    cu.hardCurrency = purse - pay;
    if (sb.hardDebt <= HARD_CURRENCY_DEBT_LIMIT) sb.hardBankrupt = false;
    refreshHappinessPenalty(sb);
    return { ok: true, cost: 0, amount: pay, currency: 'hard', hardDebt: sb.hardDebt };
  }
  const loan = Math.max(0, Number(c.loan) || 0);
  const pay = Math.min(amt, loan, Math.max(0, c.money));
  if (pay <= 0) return { ok: false, error: loan <= 0 ? 'No loan to repay' : 'Not enough money' };
  c.loan = loan - pay;
  c.money -= pay;
  return { ok: true, cost: 0, amount: pay, currency: 'local', loan: c.loan };
}

/** Warnings for the window (deterministic order). */
export function budgetWarnings(state) {
  const sb = ensureStateBudget(state);
  if (!sb) return [];
  const c = state.company || {};
  const out = [];
  if (sb.bankrupt) out.push('The state is bankrupt: debt was rescheduled and the public is unhappy.');
  else if (sb.bankruptMonths > 0) {
    const left = Math.max(0, BANKRUPT_GRACE_MONTHS - sb.bankruptMonths);
    out.push(`At the loan ceiling with a negative balance for ${sb.bankruptMonths} month${sb.bankruptMonths === 1 ? '' : 's'} — the state goes bankrupt in ${left} month${left === 1 ? '' : 's'}.`);
  }
  if (Number(sb.hardDebt) > HARD_CURRENCY_DEBT_LIMIT) out.push('Hard-currency debt is over the limit.');
  if (!sb.bankrupt && Number(c.loan) >= maxLoanCap(state, c) && Number(c.money) < 0) out.push('The loan ceiling is reached and the treasury is empty.');
  if (sb.thisMonth && Number(sb.thisMonth.cashNet) < 0) out.push('This month moves money out of the treasury.');
  return out;
}

/**
 * Data for the Budget window: this month's ledger, the last 12 months for the strip, both balances, debt, warnings.
 * Returns null when the setting is off (the window shows its "off" message).
 */
export function budgetSummary(state) {
  if (!stateBudgetEnabled(state)) return null;
  const sb = ensureStateBudget(state);
  const c = (state && state.company) || {};
  const history = Array.isArray(sb.history) ? sb.history : [];
  const thisMonth = sb.thisMonth || null;
  const loan = Number.isFinite(c.loan) ? c.loan : 0;
  const money = Number.isFinite(c.money) ? c.money : 0;
  const h = customsHard(state);
  const hardDebt = Number(sb.hardDebt) || 0;
  const hardPurse = h.balance !== null ? h.balance : 0;
  const hardBalance = (h.balance !== null ? h.balance : h.income - h.expense) - hardDebt;
  return {
    enabled: true,
    year: state.date && Number.isFinite(state.date.year) ? state.date.year : 0,
    month: state.date && Number.isFinite(state.date.month) ? state.date.month : 0,
    thisMonth,
    history: history.slice(-12),
    chart: history.slice(-12).map((e) => ({ year: e.year, month: e.month, net: e.net, cashNet: e.cashNet })),
    balance: { local: money, hard: hardBalance },
    hardPurse,
    hardBalance,
    hardDebt,
    debt: { loan, maxLoan: maxLoanCap(state, c), hard: hardDebt, hardLimit: HARD_CURRENCY_DEBT_LIMIT },
    settled: ALREADY_SETTLED,
    bankrupt: !!sb.bankrupt,
    hardBankrupt: !!sb.hardBankrupt,
    bankruptMonths: Number(sb.bankruptMonths) || 0,
    graceMonths: BANKRUPT_GRACE_MONTHS,
    happinessPenalty: Number(sb.happinessPenalty) || 0,
    warnings: budgetWarnings(state),
  };
}
