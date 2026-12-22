/**
 * City Telemetry Export (CSV & JSON) — Round 21 Track C.
 *
 * Pure read-only UI export helper — zero simulation mutations, safe in headless
 * environments (Node / Bun tests) as well as browser runtimes.
 */
import { getCityAnalyticsHistory } from '../../../simulation/city/cityAnalytics.js';
import { getFreightBridgeStats } from '../../../simulation/industry/supplyFreightBridge.js';
import { getAllLineHeadways } from '../../../simulation/transport/orders/headwaySpacing.js';
import { getSupplyChainSnapshot } from '../../../simulation/industry/supplyChain.js';

/** Ordered columns exported in the City Analytics CSV. */
export const CSV_COLUMNS = Object.freeze([
  'tick',
  'year',
  'month',
  'treasury',
  'profit',
  'happiness',
  'freightDelivered',
  'population',
]);

function truncFinite(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function extractDate(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.date && typeof state.date === 'object') {
    return {
      year: truncFinite(state.date.year, 0),
      month: truncFinite(state.date.month, 0),
      day: truncFinite(state.date.day, 1),
    };
  }
  if (
    (typeof state.year === 'number' && Number.isFinite(state.year)) ||
    (typeof state.month === 'number' && Number.isFinite(state.month))
  ) {
    return {
      year: truncFinite(state.year, 0),
      month: truncFinite(state.month, 0),
      day: truncFinite(state.day, 1),
    };
  }
  return null;
}

/**
 * RFC-4180 CSV cell escaping.
 * Wraps values containing commas, double quotes, CR, or LF in double quotes
 * and doubles any embedded double quotes.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Build an RFC-4180 CSV string containing the header row (`CSV_COLUMNS`) followed
 * by one row per recorded snapshot in `getCityAnalyticsHistory(state).samples`.
 *
 * @param {object|null|undefined} state
 * @returns {string}
 */
export function buildAnalyticsCsv(state) {
  const history = getCityAnalyticsHistory(state);
  const lines = [CSV_COLUMNS.map(escapeCsvCell).join(',')];

  for (let i = 0; i < history.samples.length; i++) {
    const sample = history.samples[i];
    const row = CSV_COLUMNS.map((col) =>
      escapeCsvCell(sample && typeof sample === 'object' ? sample[col] : '')
    );
    lines.push(row.join(','));
  }

  return lines.join('\n');
}

/**
 * Build a structured, JSON-serializable telemetry report capturing city analytics
 * history, freight bridge stats, transit line headways, and supply chain state.
 * Strictly read-only — never mutates `state`.
 *
 * @param {object|null|undefined} state
 * @returns {{
 *   version: 1,
 *   scenario: string|null,
 *   tick: number,
 *   date: { year: number, month: number, day: number }|null,
 *   summary: {
 *     sampleCount: number,
 *     latest: object|null,
 *     deltas: object,
 *     activeLines: number,
 *     bunchedLines: number,
 *     bridgedStations: number,
 *     supplyShortages: number,
 *     supplyDailyRevenue: number,
 *   },
 *   history: { samples: object[], latest: object|null, prev: object|null, deltas: object },
 *   freightBridge: { bridgedStations: number, totalLoadedToRail: number, totalDeliveredFromRail: number },
 *   lineHeadways: Array<object>,
 *   supplyChain: {
 *     stockpile: Record<string,number>,
 *     dailyIn: Record<string,number>,
 *     dailyOut: Record<string,number>,
 *     netFlow: Record<string,number>,
 *     shortages: object[],
 *     dailyRevenue: number,
 *     totalProduced: Record<string,number>,
 *   },
 * }}
 */
export function buildAnalyticsJsonReport(state) {
  const rawHistory = getCityAnalyticsHistory(state);
  const samples = rawHistory.samples.map((s) => (s && typeof s === 'object' ? { ...s } : s));
  const latest = samples.length > 0 ? { ...samples[samples.length - 1] } : null;
  const prev = samples.length > 1 ? { ...samples[samples.length - 2] } : null;
  const deltas = { ...rawHistory.deltas };
  const history = { samples, latest, prev, deltas };

  const freightBridge = getFreightBridgeStats(state);
  const lineHeadways = getAllLineHeadways(state);
  const supplyChain = getSupplyChainSnapshot(state);

  const scenario =
    state && typeof state === 'object' && state.scenario != null && state.scenario !== ''
      ? String(state.scenario)
      : null;
  const tick = state && typeof state === 'object' ? truncFinite(state.tick, 0) : 0;
  const date = extractDate(state);

  let bunchedLines = 0;
  for (let i = 0; i < lineHeadways.length; i++) {
    if (lineHeadways[i] && lineHeadways[i].bunched) bunchedLines++;
  }

  const summary = {
    sampleCount: samples.length,
    latest: latest ? { ...latest } : null,
    deltas: { ...deltas },
    activeLines: lineHeadways.length,
    bunchedLines,
    bridgedStations: freightBridge.bridgedStations,
    supplyShortages: supplyChain.shortages.length,
    supplyDailyRevenue: supplyChain.dailyRevenue,
  };

  return {
    version: 1,
    scenario,
    tick,
    date,
    summary,
    history,
    freightBridge,
    lineHeadways,
    supplyChain,
  };
}

/**
 * Trigger a client-side file download in browser environments when `document`,
 * `Blob`, and `URL.createObjectURL` are available. Safely returns
 * `{ ok: false, reason: 'headless' }` when running headless.
 *
 * @param {string} filename
 * @param {string} content
 * @param {string} [mimeType='text/plain;charset=utf-8']
 * @returns {{ ok: boolean, reason?: string, filename?: string, bytes?: number, mimeType?: string }}
 */
export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const hasDom =
    typeof document !== 'undefined' &&
    document !== null &&
    typeof document.createElement === 'function' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function';

  if (!hasDom) {
    return { ok: false, reason: 'headless' };
  }

  try {
    const text = content == null ? '' : String(content);
    const resolvedName = String(filename || 'export.txt');
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = resolvedName;
    if (link.style) link.style.display = 'none';

    if (document.body && typeof document.body.appendChild === 'function') {
      document.body.appendChild(link);
      if (typeof link.click === 'function') link.click();
      if (typeof document.body.removeChild === 'function') {
        document.body.removeChild(link);
      }
    } else if (typeof link.click === 'function') {
      link.click();
    }

    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }

    return {
      ok: true,
      filename: resolvedName,
      bytes: text.length,
      mimeType,
    };
  } catch (err) {
    return {
      ok: false,
      reason: String((err && err.message) || err || 'download_failed'),
    };
  }
}
