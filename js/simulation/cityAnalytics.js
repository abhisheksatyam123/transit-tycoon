/**
 * City Analytics & Time-Series History (Round 20 Track 4).
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 * Records periodic snapshots of city-wide KPIs into `state.analyticsHistory` (lazily created,
 * capped at MAX_HISTORY_MONTHS) and computes rolling deltas for the City Analytics UI window.
 */
import { computeCityHappiness } from './cityServices.js';

/** Maximum number of monthly snapshots retained in `state.analyticsHistory`. */
export const MAX_HISTORY_MONTHS = 60;

/** Default sampling cadence in simulation ticks (1 game month = 240 ticks). */
const SAMPLE_CADENCE_TICKS = 240;

const DELTA_FIELDS = [
  'treasury',
  'profit',
  'happiness',
  'modeSharePct',
  'trafficFlowPct',
  'freightDelivered',
  'activeCars',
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

function computeModeSharePct(traffic) {
  if (!traffic || typeof traffic !== 'object') return 0;
  const stats = traffic.stats && typeof traffic.stats === 'object' ? traffic.stats : traffic;
  if (typeof stats.modeSharePct === 'number' && Number.isFinite(stats.modeSharePct)) {
    return clamp100(Math.round(stats.modeSharePct));
  }
  const shiftedTotal = finiteOr(stats.shiftedTotal, 0);
  const tripsTotal = finiteOr(stats.tripsTotal, 0);
  if (shiftedTotal + tripsTotal > 0) {
    return clamp100(Math.round((shiftedTotal / (shiftedTotal + tripsTotal)) * 100));
  }
  const shiftedToday = finiteOr(stats.shiftedToday, 0);
  const tripsToday = finiteOr(stats.tripsToday, 0);
  if (shiftedToday + tripsToday > 0) {
    return clamp100(Math.round((shiftedToday / (shiftedToday + tripsToday)) * 100));
  }
  return 0;
}

function computeTrafficFlowPct(traffic) {
  if (!traffic || typeof traffic !== 'object') return 0;
  const stats = traffic.stats && typeof traffic.stats === 'object' ? traffic.stats : traffic;
  if (typeof stats.trafficFlowPct === 'number' && Number.isFinite(stats.trafficFlowPct)) {
    return clamp100(Math.round(stats.trafficFlowPct));
  }
  const raw = stats.avgSpeedRatio;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const scaled = raw <= 1 ? raw * 100 : raw;
    return clamp100(Math.round(scaled));
  }
  return 100;
}

function computeActiveCars(traffic) {
  if (!traffic || typeof traffic !== 'object') return 0;
  const stats = traffic.stats && typeof traffic.stats === 'object' ? traffic.stats : null;
  if (stats && typeof stats.active === 'number' && Number.isFinite(stats.active)) {
    return Math.max(0, Math.round(stats.active));
  }
  if (Array.isArray(traffic.cars)) return traffic.cars.length;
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

  const modeSharePct = computeModeSharePct(state.traffic);
  const trafficFlowPct = computeTrafficFlowPct(state.traffic);
  const freightDelivered = computeFreightDelivered(state.supplyFreight);
  const activeCars = computeActiveCars(state.traffic);
  const population = computePopulation(state.towns);

  return {
    tick,
    year,
    month,
    treasury,
    profit,
    happiness,
    modeSharePct,
    trafficFlowPct,
    freightDelivered,
    activeCars,
    population,
  };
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
 *     modeSharePct: number,
 *     trafficFlowPct: number,
 *     freightDelivered: number,
 *     activeCars: number,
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

  return { samples, latest, prev, deltas };
}
