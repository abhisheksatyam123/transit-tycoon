/**
 * Ported from OpenLoco (MIT), src/World/CompanyManager.cpp (tick 0x00430319, updateDaily 0x00437FB8,
 * updateMonthly1 0x0043037B, updateMonthlyHeadquarters 0x0042F213, updateQuarterly 0x00487FC1, updateYearly 0x004312C7)
 * and src/World/Company.cpp (updateMonthly1, updateQuarterly, updateDailyPlayer). Single human company; AI skipped
 * (CompanyManager::tick only drives AI companies, so it is a no-op apart from finishing the monthly ledger, see below).
 *
 * Adaptation: Singularity keeps a monthly ledger (company.ledger, shown by the Finances window and read by the
 * "profit_month" goal). OpenLoco charges vehicle running costs in VehicleManager::updateMonthly *after* CompanyManager::
 * updateMonthly1, so the ledger roll-over + goal evaluation is deferred to CompanyManager.tick (same game tick, after
 * every monthly manager ran): company.pendingLedger holds the month being closed. The goal month counters themselves
 * roll in the date tick (gameLoop tickDate) right after the month-end evaluation, so the next month starts empty.
 */
import { evaluateRandomGoals } from './randomGoals.js';
import { updateHQ } from './cmdHQ.js';
import { notify } from '../core/news.js';
import { infrastructureMaintenance } from './infrastructure.js';
import { serviceUpkeep } from '../city/serviceUpkeep.js';
import { monthlyTaxIncome } from '../city/cityBudget.js';
import { propertyUpkeep, upkeepFor, closeLedgerMonth, spend, earn, monthlyLoanInterest, maxLoanCap } from './economy.js';
import { sharesValue } from './shares.js';
import { findVehicle } from '../core/state.js';
import { infiniteMoney, getSetting } from '../core/settings.js';
import { failObjective } from './objective.js';
import { stopVehicle } from '../transport/vehicles/cmdVehicle.js';
import * as VehicleManager from '../transport/vehicles/vehicleManager.js';
import { ensureEconomy, inflateCost, COST_INDEX, getCurrencyMultiplicationFactor } from './cargoPayment.js';
import {
  ensureCompany, calculatePerformanceIndex, calculateCompanyValue, performanceToRating, headquarterVariation,
  pushHistory, updateYearlyExpenditure, RATING_NAMES, BANKRUPT_MONTHS,
} from './company.js';
import { budgetMonth, stateBudgetEnabled } from './stateBudget.js';

/** CompanyManager::tick: AI scheduling is skipped; finishes the deferred monthly ledger roll-over. */
export function tick(game) {
  const c = game.state.company;
  if (!c.pendingLedger) return;
  const ended = c.pendingLedger;
  c.pendingLedger = null;
  closeLedgerMonth(game.state, ended);
}

/** CompanyManager::updateDaily -> Company::updateDaily -> updateDailyPlayer (challenge progress) + loan autorepay. */
export function updateDaily(game) {
  const c = ensureCompany(game.state.company);
  if (game.state.rgoals) evaluateRandomGoals(game.ctx);
  // Company::updateLoanAutorepay (only when the player enabled it)
  if (c.autopayLoan && c.loan > 0 && c.money > 0) {
    const pay = Math.max(0, Math.min(c.loan, c.money));
    c.loan -= pay;
    c.money -= pay;
  }
  for (const r of game.state.rivals || []) {
    if (!r || !r.isHuman || r.bankrupt) continue;
    ensureCompany(r);
    if (r.autopayLoan && r.loan > 0 && r.money > 0) {
      const pay = Math.max(0, Math.min(r.loan, r.money));
      r.loan -= pay;
      r.money -= pay;
    }
  }
}

/** Company::updateMonthly1 (via CompanyManager::updateMonthly1). */
export function updateMonthly1(game) {
  const s = game.state;
  const c = ensureCompany(s.company);
  ensureEconomy(s);
  const ended = s.date.month === 0 ? { year: s.date.year - 1, month: 11 } : { year: s.date.year, month: s.date.month - 1 };
  // the player's vehicles only: AI rivals' vehicles carry ownerId (aiCompanies) and have their own value/performance
  const vehicles = s.vehicles.filter((v) => v.ownerId == null);

  // cargo delivered / distance histories
  pushHistory(c.cargoUnitsDeliveredHistory, c.cargoUnitsTotalDelivered);
  c.cargoUnitsTotalDelivered = 0;
  pushHistory(c.cargoUnitsDistanceHistory, c.cargoUnitsTotalDistance);
  c.cargoUnitsTotalDistance = 0;

  // performance index + rating
  const eco = (getCurrencyMultiplicationFactor(s, COST_INDEX.general) / s.economy.base[COST_INDEX.general]) * 1024;
  const perf = calculatePerformanceIndex(c, vehicles, eco);
  pushHistory(c.performanceIndexHistory, perf);
  c.performanceIndex = perf;
  const rating = performanceToRating(perf);
  if (rating > c.currentRating) {
    c.currentRating = rating;
    notify(game.ctx, `${c.name} has been promoted to corporate rating "${RATING_NAMES[rating]}"!`, 'good', undefined, undefined, 'company');
  }

  // company value
  const value = calculateCompanyValue(c, vehicles);
  c.companyValue = Math.max(0, (value.rawValue ?? 0) + sharesValue(s));
  pushHistory(c.companyValueHistory, c.companyValue);
  c.vehicleProfit = value.vehicleProfit;
  c.historySize = Math.min(120, c.historySize + 1);

  // loan interest (World/Company.cpp:724, loanInterestRate setting), then property upkeep (Singularity addition)
  const monthlyInterest = monthlyLoanInterest(s, c.loan);
  spend(c, 'interest', monthlyInterest);
  // negative cash interest (OpenTTD economy.cpp:818-826 charges the same rate on negative money; here its monthly share): off by default
  if (getSetting(s, 'negativeCashInterest') && c.money < 0 && !infiniteMoney(s)) {
    spend(c, 'interest', Math.trunc((-c.money * getSetting(s, 'loanInterestRate')) / 1200));
  }
  spend(c, 'property', inflateCost(s, COST_INDEX.property, propertyUpkeep(s)));
  for (const r of s.rivals || []) {
    if (!r || r.bankrupt) continue;
    spend(r, 'property', inflateCost(s, COST_INDEX.property, upkeepFor(s, r.id)));
  }
  // infrastructure maintenance (OpenTTD economy.infrastructure_maintenance, economy.cpp CompaniesGenStatistics): off by default
  spend(c, 'infrastructure', inflateCost(s, COST_INDEX.property, infrastructureMaintenance(s)));
  // civic city building upkeep (opt-in serviceUpkeep, on in the City sim play style): 0 when off
  spend(c, 'services', inflateCost(s, COST_INDEX.property, serviceUpkeep(s)));
  // city taxes (opt-in cityTaxes, on in the City sim play style): 0 when off
  earn(c, inflateCost(s, COST_INDEX.general, monthlyTaxIncome(s)), 'taxes');
  // R13 state budget (opt-in): book the month's ledger after the lines above were settled; moves only
  // wages, retail and utilities (cashNet). Runs after TownManager.updateMonthly, so tickCustoms has rolled up.
  budgetMonth(s);

  // Reconcile stateBudget and classic bankruptcy: when stateBudget is active and cash is negative,
  // auto-draw available local loan headroom before counting months in the red so players with unused
  // loan capacity never hit surprise game-over while maxed-out debtors are bailed out by stateBudget.
  if (!c.bankrupt && stateBudgetEnabled(s) && !infiniteMoney(s) && c.money < 0) {
    const headroom = Math.max(0, maxLoanCap(s, c) - (Number(c.loan) || 0));
    if (headroom > 0) {
      const draw = Math.min(headroom, Math.ceil(-c.money));
      c.loan = (Number(c.loan) || 0) + draw;
      c.money += draw;
    }
  }

  // Unified Civ-RTS economy bridge: auto-convert surplus player stockpile gold (1 gold = 10 money)
  // to cover negative company cash balances before monthly bankruptcy checks.
  if (!c.bankrupt && s.settings?.civRtsMode && !infiniteMoney(s) && c.money < 0 && Array.isArray(s.civFactions)) {
    const playerFaction = s.civFactions.find((f) => f && (f.isPlayer || f.id === 1));
    const availGold = Math.floor(Number(playerFaction?.stockpile?.gold) || 0);
    if (playerFaction && availGold > 0) {
      const neededGold = Math.ceil(-c.money / 10);
      const usedGold = Math.min(availGold, neededGold);
      if (usedGold > 0) {
        playerFaction.stockpile.gold = (Number(playerFaction.stockpile.gold) || 0) - usedGold;
        c.money += usedGold * 10;
      }
    }
  }

  // bankruptcy: 3 / 6 months warnings, 9 months declared
  if (!c.bankrupt) {
    // default: any negative balance is trouble. bankruptcyNegativeLoanRule (OpenTTD economy.cpp:557): only when money - loan < -maxLoan
    const inDebt = getSetting(s, 'bankruptcyNegativeLoanRule') ? c.money - c.loan < -maxLoanCap(s, c) : c.money < 0;
    if (inDebt && !infiniteMoney(s)) {
      c.numMonthsInTheRed++;
      if (c.numMonthsInTheRed === BANKRUPT_MONTHS) declareBankrupt(game, c);
      else if (c.numMonthsInTheRed === 3) notify(game.ctx, `${c.name} has been in debt for 3 months! Bankruptcy in 6 months unless the balance recovers.`, 'bad', undefined, undefined, 'company');
      else if (c.numMonthsInTheRed === 6) notify(game.ctx, `${c.name} has been in debt for 6 months! Bankruptcy in 3 months unless the balance recovers.`, 'bad', undefined, undefined, 'company');
    } else {
      c.numMonthsInTheRed = 0;
    }
  }
  c.negativeMonths = c.numMonthsInTheRed; // legacy mirror (diagnostics)

  // Human rivals (MP): negative cash interest and bankruptcy warning / declaration parity
  for (const r of s.rivals || []) {
    if (!r || !r.isHuman || r.bankrupt) continue;
    ensureCompany(r);
    if (getSetting(s, 'negativeCashInterest') && r.money < 0 && !infiniteMoney(s)) {
      spend(r, 'interest', Math.trunc((-r.money * getSetting(s, 'loanInterestRate')) / 1200));
    }
    const inDebt = getSetting(s, 'bankruptcyNegativeLoanRule') ? r.money - r.loan < -maxLoanCap(s, r) : r.money < 0;
    if (inDebt && !infiniteMoney(s)) {
      r.numMonthsInTheRed++;
      if (r.numMonthsInTheRed === BANKRUPT_MONTHS) declareBankrupt(game, r);
      else if (r.numMonthsInTheRed === 3) notify(game.ctx, `${r.name} has been in debt for 3 months! Bankruptcy in 6 months unless the balance recovers.`, 'bad', undefined, undefined, 'company');
      else if (r.numMonthsInTheRed === 6) notify(game.ctx, `${r.name} has been in debt for 6 months! Bankruptcy in 3 months unless the balance recovers.`, 'bad', undefined, undefined, 'company');
    } else {
      r.numMonthsInTheRed = 0;
    }
    r.negativeMonths = r.numMonthsInTheRed;
  }

  c.pendingLedger = ended;
}

function isCivRtsPlayerAlive(state) {
  if (!state || !state.settings?.civRtsMode) return false;
  const pf = Array.isArray(state.civFactions)
    ? state.civFactions.find((f) => f && (f.isPlayer || f.id === 1))
    : null;
  const fid = pf ? pf.id : 1;
  if (Array.isArray(state.civBuildings)) {
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (b && b.factionId === fid && (Number(b.hp) || 0) > 0) return true;
    }
  }
  if (Array.isArray(state.civUnits)) {
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (u && u.factionId === fid && u.action !== 'dead' && (Number(u.hp) || 0) > 0) return true;
    }
  }
  return false;
}

/** Bankruptcy: flag the company and stop every vehicle (stopAllCompanyVehicles). */
export function declareBankrupt(game, c) {
  const isHost = c === game.state.company || c.id == null;
  // Unified Civ-RTS mode: never bankrupt the player while their civilization is still alive.
  if (isHost && isCivRtsPlayerAlive(game.state)) {
    return;
  }
  // bankruptcySinglePlayerContinue (OpenTTD economy.cpp:600-612): the local company keeps playing; warn only, no game over
  if (isHost && getSetting(game.state, 'bankruptcySinglePlayerContinue')) {
    notify(game.ctx, `${c.name} is bankrupt, but the game goes on (single-player rule).`, 'bad', undefined, undefined, 'company');
    return;
  }
  c.bankrupt = true;
  notify(game.ctx, `${c.name} has been declared bankrupt!`, 'bad', undefined, undefined, 'company');
  // OL Company.cpp:745-748: bankruptcy sets challengeFailed unless the challenge is already beaten/completed.
  const obj = game.state.objective;
  if (isHost && obj && obj.status === 'active') failObjective(game, obj, 'the company went bankrupt');
  const ownerId = isHost ? null : c.id;
  for (const v of game.state.vehicles) {
    if ((v.ownerId ?? null) !== ownerId) continue;
    if (findVehicle(game.state, v.id)) stopVehicle(game.ctx, v.id, { owner: ownerId });
  }
}

/** Company::updateMonthlyHeadquarters (headquarters variation follows the performance index). */
export function updateMonthlyHeadquarters(game) {
  const c = ensureCompany(game.state.company);
  c.hqVariation = headquarterVariation(c);
  updateHQ(game.ctx); // T31: HQ level follows the performance index (cmdHQ.js)
}

/** CompanyManager::updateQuarterly: only AI thoughts are updated in OpenLoco, so nothing to do for the player company. */
export function updateQuarterly(_game) {}

/** CompanyManager::updateYearly: rotate expenditure years; vehicle yearly bookkeeping. */
export function updateYearly(game) {
  updateYearlyExpenditure(ensureCompany(game.state.company));
  for (const r of game.state.rivals || []) {
    if (!r) continue;
    updateYearlyExpenditure(ensureCompany(r));
  }
  VehicleManager.updateYearly(game);
}
