/**
 * City taxes (opt-in setting `cityTaxes`, on in the City sim play style).
 *
 * Service upkeep (serviceUpkeep.js) is the city's cost side; taxes are its income side. Every month the player
 * collects `cityTaxRate` percent from the tax base: residents of towns the company serves (a player station within
 * the local-authority radius of the town centre), residents of zoned/placed city buildings, and half of their jobs
 * (business tax). Higher rates pay more but make every town less happy (cityServices.js applies
 * taxHappinessDelta), and happiness drives growth (happinessGrowth.js) and R/C/I demand (cityDemand.js).
 * Off (default): no income, no happiness change, saves unchanged.
 */
import { getSetting, localAuthorityDist } from '../core/settings.js';
import { hasCityTaxes } from '../core/rules.js';
import { manhattan } from '../core/state.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { serviceUpkeep } from './serviceUpkeep.js';

export const TAX_RATE_MIN = 0;
export const TAX_RATE_MAX = 20;
/** Default rate and the rate at which taxes neither help nor hurt happiness. */
export const TAX_RATE_NEUTRAL = 6;
/** Happiness points lost per percent above the neutral rate, and gained per percent below it. */
export const TAX_UNHAPPY_PER_PERCENT = 2;
export const TAX_HAPPY_PER_PERCENT = 3;
/**
 * Above this rate taxes get progressively worse: each further percent costs TAX_HEAVY_UNHAPPY_PER_PERCENT happiness
 * and only TAX_HEAVY_COLLECTED of it is collected (evasion). A balance audit found 20% earned no more than 12% yet
 * froze every served town, so the top of the range should read as clearly punitive.
 */
export const TAX_HEAVY_ABOVE = 12;
export const TAX_HEAVY_UNHAPPY_PER_PERCENT = 4;
export const TAX_HEAVY_COLLECTED = 0.5;
/** Monthly money per taxpayer per percent of tax (before inflation). */
export const TAX_PER_PAYER_PERCENT = 0.02;
/** Share of city-building jobs that count as taxpayers (business tax). */
export const BUSINESS_TAX_SHARE = 0.5;

/** Current tax rate in percent (integer, clamped). */
export function getTaxRate(state) {
  const v = Number(getSetting(state, 'cityTaxRate'));
  if (!Number.isFinite(v)) return TAX_RATE_NEUTRAL;
  return Math.max(TAX_RATE_MIN, Math.min(TAX_RATE_MAX, Math.round(v)));
}

/** Happiness points added to every town (negative above the neutral rate). 0 when `cityTaxes` is off. */
export function taxHappinessDelta(state) {
  if (!hasCityTaxes(state)) return 0;
  const rate = getTaxRate(state);
  if (rate > TAX_HEAVY_ABOVE) {
    return -((TAX_HEAVY_ABOVE - TAX_RATE_NEUTRAL) * TAX_UNHAPPY_PER_PERCENT + (rate - TAX_HEAVY_ABOVE) * TAX_HEAVY_UNHAPPY_PER_PERCENT);
  }
  if (rate > TAX_RATE_NEUTRAL) return -(rate - TAX_RATE_NEUTRAL) * TAX_UNHAPPY_PER_PERCENT;
  return (TAX_RATE_NEUTRAL - rate) * TAX_HAPPY_PER_PERCENT;
}

/** True when the player owns a station within the local-authority radius of the town centre. */
export function townServed(state, town, rad = localAuthorityDist(state)) {
  if (!town) return false;
  for (const st of state.stations || []) {
    if (st && st.ownerId == null && manhattan(st.x, st.y, town.x, town.y) <= rad) return true;
  }
  return false;
}

/**
 * Tax base breakdown: served town residents, city-building residents and business taxpayers.
 * @returns {{servedTowns:number, townResidents:number, cityResidents:number, business:number, total:number}}
 */
export function taxBase(state) {
  const rad = localAuthorityDist(state);
  let servedTowns = 0;
  let townResidents = 0;
  for (const t of state.towns || []) {
    if (!t || !t.population || !townServed(state, t, rad)) continue;
    servedTowns++;
    townResidents += t.population;
  }
  let cityResidents = 0;
  let jobs = 0;
  for (const b of state.cityBuildings || []) {
    if (!b || b.stage !== 3) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    if (!spec) continue;
    cityResidents += spec.pop || 0;
    jobs += spec.jobs || 0;
  }
  const business = Math.round(jobs * BUSINESS_TAX_SHARE);
  return { servedTowns, townResidents, cityResidents, business, total: townResidents + cityResidents + business };
}

/** Rate actually collected: percents above TAX_HEAVY_ABOVE only yield TAX_HEAVY_COLLECTED each (evasion). */
export function collectedTaxRate(rate) {
  return rate > TAX_HEAVY_ABOVE ? TAX_HEAVY_ABOVE + (rate - TAX_HEAVY_ABOVE) * TAX_HEAVY_COLLECTED : rate;
}

/** Monthly tax income before inflation. 0 when `cityTaxes` is off. */
export function monthlyTaxIncome(state) {
  if (!hasCityTaxes(state)) return 0;
  return Math.round(taxBase(state).total * collectedTaxRate(getTaxRate(state)) * TAX_PER_PAYER_PERCENT);
}

/**
 * The city's two state-budget lines (R13 simulation/company/stateBudget.js): monthly taxes in, civic service upkeep out. Both are 0
 * when their own settings are off, so this is a pure read of the existing numbers and changes nothing by itself.
 * @returns {{taxes:number, upkeep:number}}
 */
export function cityBudgetLines(state) {
  return { taxes: monthlyTaxIncome(state), upkeep: serviceUpkeep(state) };
}
