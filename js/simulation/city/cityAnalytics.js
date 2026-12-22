/**
 * City Analytics & Time-Series History (Round 20 Track 4).
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 * Records periodic snapshots of city-wide KPIs into `state.analyticsHistory` (lazily created,
 * capped at MAX_HISTORY_MONTHS) and computes rolling deltas for the City Analytics UI window.
 */
import { computeCityHappiness } from './cityServices.js';
import { cityNeedsScore } from './citizenNeeds.js';
import { isTechDrivenAges, getResearchSnapshot } from '../progression/techTree.js';

/** Maximum number of monthly snapshots retained in `state.analyticsHistory`. */
export const MAX_HISTORY_MONTHS = 60;

/** Default sampling cadence in simulation ticks (1 game month = 240 ticks). */
const SAMPLE_CADENCE_TICKS = 240;

const DELTA_FIELDS = [
  'treasury',
  'profit',
  'happiness',
  'freightDelivered',
  'population',
];

function finiteOr(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function clamp100(val) {
  if (val < 0) return 0;
  if (val > 100) return 100;
  return val;
}

function computeProfit(company) {
  if (!company || typeof company !== 'object') return 0;
  if (typeof company.profit === 'number' && Number.isFinite(company.profit)) {
    return Math.round(company.profit);
  }
  const cur = company.ledger && company.ledger.current;
  if (cur && typeof cur === 'object') {
    const income = finiteOr(cur.income, 0);
    const expenses = finiteOr(cur.expenses, 0);
    return Math.round(income - expenses);
  }
  return 0;
}

function computePopulation(towns) {
  if (!Array.isArray(towns)) return 0;
  let total = 0;
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (t && typeof t === 'object') {
      total += Math.max(0, finiteOr(t.population, 0));
    }
  }
  return Math.round(total);
}

function computeFreightDelivered(supplyFreight) {
  if (!supplyFreight || typeof supplyFreight !== 'object') return 0;
  if (typeof supplyFreight.totalDeliveredFromRail === 'number' && Number.isFinite(supplyFreight.totalDeliveredFromRail)) {
    return Math.max(0, Math.round(supplyFreight.totalDeliveredFromRail));
  }
  if (typeof supplyFreight.delivered === 'number' && Number.isFinite(supplyFreight.delivered)) {
    return Math.max(0, Math.round(supplyFreight.delivered));
  }
  return 0;
}

function buildSnapshot(state, tick) {
  const date = state.date && typeof state.date === 'object' ? state.date : null;
  const year = date && Number.isFinite(Number(date.year))
    ? Math.trunc(Number(date.year))
    : Math.trunc(finiteOr(state.year, 0));
  const month = date && Number.isFinite(Number(date.month))
    ? Math.trunc(Number(date.month))
    : Math.trunc(finiteOr(state.month, 0));

  const company = state.company && typeof state.company === 'object' ? state.company : null;
  const treasury = company ? Math.round(finiteOr(company.money, 0)) : 0;
  const profit = computeProfit(company);

  const happinessResult = computeCityHappiness(state);
  const happiness = clamp100(Math.round(finiteOr(happinessResult && happinessResult.overall, 0)));

  const freightDelivered = computeFreightDelivered(state.supplyFreight);
  const population = computePopulation(state.towns);

  const snap = {
    tick,
    year,
    month,
    treasury,
    profit,
    happiness,
    freightDelivered,
    population,
  };

  const settings = state.settings && typeof state.settings === 'object' ? state.settings : null;
  const republicOn = !!(settings && settings.republicMode === true);
  if (republicOn || (settings && settings.customs === true) || (state.customs && typeof state.customs === 'object')) {
    snap.hardCurrency = Math.round(finiteOr(state.customs && state.customs.hardCurrency, 0));
  }
  if (republicOn || (settings && settings.citizenNeeds === true) || (state.citizenNeeds && typeof state.citizenNeeds === 'object')) {
    snap.needs = clamp100(Math.round(finiteOr(cityNeedsScore(state), 0)));
  }
  if (isTechDrivenAges(state)) {
    const rs = getResearchSnapshot(state);
    snap.dailyRp = Math.round(finiteOr(rs && rs.dailyRp, 0));
    snap.techAgeIndex = Math.trunc(finiteOr(rs && rs.age && rs.age.index, 0));
  }

  return snap;
}

/**
 * Record a city analytics snapshot on `state.tick % 240 === 0` (or when `opts.force` is truthy).
 * Lazily initializes `state.analyticsHistory` and enforces the `MAX_HISTORY_MONTHS` rolling cap.
 *
 * @param {any} state
 * @param {{ force?: boolean }} [opts]
 * @returns {object|null} The newly recorded snapshot, or null if skipped.
 */
export function recordCityAnalyticsSample(state, opts = {}) {
  if (!state || typeof state !== 'object') return null;

  const tick = Math.trunc(finiteOr(state.tick, 0));
  const force = Boolean(opts && opts.force);
  if (!force && (Math.abs(tick) % SAMPLE_CADENCE_TICKS !== 0)) {
    return null;
  }

  const snapshot = buildSnapshot(state, tick);

  if (!Array.isArray(state.analyticsHistory)) {
    state.analyticsHistory = [];
  }
  state.analyticsHistory.push(snapshot);

  while (state.analyticsHistory.length > MAX_HISTORY_MONTHS) {
    state.analyticsHistory.shift();
  }

  return snapshot;
}

/**
 * Return the recorded analytics history along with `latest`, `prev`, and per-metric `deltas`.
 * Always returns a clean structure even when `state` or `state.analyticsHistory` is empty.
 *
 * @param {any} state
 * @returns {{
 *   samples: Array<object>,
 *   latest: object|null,
 *   prev: object|null,
 *   deltas: {
 *     treasury: number,
 *     profit: number,
 *     happiness: number,
 *     freightDelivered: number,
 *     population: number,
 *   }
 * }}
 */
export function getCityAnalyticsHistory(state) {
  const raw = state && Array.isArray(state.analyticsHistory) ? state.analyticsHistory : [];
  const samples = raw.slice();
  const latest = samples.length > 0 ? samples[samples.length - 1] : null;
  const prev = samples.length > 1 ? samples[samples.length - 2] : null;

  const deltas = {};
  for (let i = 0; i < DELTA_FIELDS.length; i++) {
    const field = DELTA_FIELDS[i];
    if (latest && prev) {
      deltas[field] = finiteOr(latest[field], 0) - finiteOr(prev[field], 0);
    } else {
      deltas[field] = 0;
    }
  }
  for (const optField of ['hardCurrency', 'needs', 'dailyRp']) {
    if (latest && latest[optField] !== undefined) {
      deltas[optField] = prev && prev[optField] !== undefined
        ? finiteOr(latest[optField], 0) - finiteOr(prev[optField], 0)
        : 0;
    }
  }

  return { samples, latest, prev, deltas };
}
