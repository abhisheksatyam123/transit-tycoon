/**
 * R/C/I demand (opt-in setting `rciDemand`, on in the City sim play style).
 *
 * Painted zones used to develop whatever was zoned, at a fixed rate. With demand on, zoning.js tickZoning only
 * develops a zone type while its demand is positive, so a city has to stay balanced:
 * - Residential: jobs attract workers (WORKER_SHARE of residents work); a happy city also draws newcomers.
 * - Commercial: residents want shops (SHOPS_PER_RESIDENT jobs each); nearby towns add a little custom.
 * - Industrial (industry, offices, farms): unemployed workers want jobs.
 * Taxes above the neutral rate lower every demand; low taxes raise it (cityBudget.js).
 * Values are percentages in -100..100. Pure and deterministic; no state is written. Buildings under construction
 * count as built.
 */
import { hasCityTaxes } from '../core/rules.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { getTaxRate, TAX_RATE_NEUTRAL } from './cityBudget.js';
import { townHousePopulation } from './towns.js';

import { WORKER_SHARE } from './cityStateHelpers.js';
export { WORKER_SHARE };
export const SHOPS_PER_RESIDENT = 0.25;
/** Demand before anything is built, so the first zones of each kind develop. */
export const BASE_RESIDENTS = 200;
export const BASE_SHOP_JOBS = 30;
export const BASE_INDUSTRY_JOBS = 60;
/** Share of town (non-zoned) population that shops in the zoned city. */
export const TOWN_SHOPPER_SHARE = 0.01;
/** Demand points per tax percent away from neutral (above: minus, below: plus). */
export const TAX_DEMAND_PER_PERCENT = 2;

const JOB_KIND = { commercial: 'C', industrial: 'I', office: 'I', agriculture: 'I' };

const clampPct = (v) => Math.max(-100, Math.min(100, Math.round(v)));

/**
 * @param {any} state
 * @param {{happiness?:number}} [opts] citywide happiness 0..100 (default 50 = neutral)
 * @returns {{R:number, C:number, I:number, residents:number, jobsC:number, jobsI:number, jobsOther:number, townPop:number}}
 */
export function computeRciDemand(state, opts = {}) {
  let residents = 0;
  let jobsC = 0;
  let jobsI = 0;
  let jobsOther = 0;
  // buildings under construction count too: they are committed capacity, so zoning does not overshoot meanwhile
  for (const b of (state && state.cityBuildings) || []) {
    if (!b) continue;
    const spec = CITY_BUILDING_BY_ID[b.buildingId];
    if (!spec) continue;
    residents += spec.pop || 0;
    const kind = JOB_KIND[b.category || spec.category];
    if (kind === 'C') jobsC += spec.jobs || 0;
    else if (kind === 'I') jobsI += spec.jobs || 0;
    else jobsOther += spec.jobs || 0;
  }
  let townPop = 0;
  for (const t of (state && state.towns) || []) townPop += townHousePopulation(state, t);

  const happiness = Number.isFinite(opts.happiness) ? opts.happiness : 50;
  let tax = 0;
  if (hasCityTaxes(state)) tax = (TAX_RATE_NEUTRAL - getTaxRate(state)) * TAX_DEMAND_PER_PERCENT;

  const jobs = jobsC + jobsI + jobsOther;
  const wantResidents = jobs / WORKER_SHARE + BASE_RESIDENTS * Math.max(0.25, happiness / 50);
  const R = (100 * (wantResidents - residents)) / Math.max(BASE_RESIDENTS, wantResidents, residents);
  const wantShops = residents * SHOPS_PER_RESIDENT + townPop * TOWN_SHOPPER_SHARE + BASE_SHOP_JOBS;
  const C = (100 * (wantShops - jobsC)) / Math.max(BASE_SHOP_JOBS, wantShops, jobsC);
  const wantJobs = residents * WORKER_SHARE + BASE_INDUSTRY_JOBS;
  const I = (100 * (wantJobs - jobs)) / Math.max(BASE_INDUSTRY_JOBS, wantJobs, jobs);

  return { R: clampPct(R + tax), C: clampPct(C + tax), I: clampPct(I + tax), residents, jobsC, jobsI, jobsOther, townPop };
}

/** One-line label for HUD pills: "R +40 · C -12 · I +5". */
export function rciLabel(d) {
  const f = (v) => (v > 0 ? `+${v}` : String(v));
  return `R ${f(d.R)} · C ${f(d.C)} · I ${f(d.I)}`;
}
