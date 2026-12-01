/**
 * Real-world comparison for the Moscow scenario: game counts vs approximate real Moscow figures.
 *
 * IMPORTANT: every figure in REAL_MOSCOW is an approximate public number compiled from memory.
 * They are NOT verified against the sources named in REAL_MOSCOW_SOURCE. Check before relying on them.
 *
 * compareToReal() is pure: it reads the state and returns plain data; it never mutates its input,
 * does no I/O and uses no randomness or wall-clock time.
 */

export const REAL_MOSCOW_SOURCE =
  'approximate public figures (Rosstat 2021 census, Moscow Metro / Mosgortrans reports), compiled from memory, ' +
  'NOT verified — check before relying on them';

/** Approximate real-world Moscow figures. Each entry: { value, unit, note }. */
export const REAL_MOSCOW = Object.freeze({
  population: Object.freeze({ value: 13_000_000, unit: 'people', note: 'city population, Rosstat 2021 census order of magnitude' }),
  metroLines: Object.freeze({ value: 17, unit: 'lines', note: 'numbered metro lines plus MCC ring and monorail; counting differs between sources' }),
  metroTrainsets: Object.freeze({ value: 750, unit: 'trainsets', note: '~700-800 in service, 7-8 cars each' }),
  metroCars: Object.freeze({ value: 6000, unit: 'cars', note: 'total metro cars in service (approx. trainsets x 7-8)' }),
  buses: Object.freeze({ value: 6000, unit: 'buses', note: 'Mosgortrans fleet, including electric buses' }),
  trams: Object.freeze({ value: 700, unit: 'trams', note: 'Mosgortrans tram fleet' }),
  areaKm2: Object.freeze({ value: 2560, unit: 'km2', note: 'city area within the MKAD ring road' }),
});

const realOf = (key) => REAL_MOSCOW[key].value;

/** Wagon count of a train: `wagons` may be an array of wagons or a number; minimum 1. */
function wagonCount(v) {
  const w = v.wagons;
  if (Array.isArray(w)) return Math.max(1, w.length);
  if (Number.isFinite(w)) return Math.max(1, Math.round(w));
  return 1;
}

/** Road vehicle class by modelId prefix: bus / tram / truck. */
function roadClass(v) {
  const id = String(v.modelId || '');
  if (id.startsWith('bus')) return 'bus';
  if (id.includes('tram')) return 'tram';
  return 'truck';
}

/** Ratio string `1 : N` with N = round(real/game); '—' when game is 0 or real is missing. */
function ratioOf(game, real) {
  if (!Number.isFinite(game) || !Number.isFinite(real) || game === 0) return '—';
  const n = real / game;
  return n >= 1 ? `1 : ${Math.round(n)}` : `1 : ${n.toFixed(2)}`;
}

/**
 * Compare a game state with approximate real Moscow figures.
 * @param {object} state game state (read-only)
 * @param {{tileMeters?: number}} [opts]
 * @returns {{rows: Array<{key, label, game, real, ratio, note, vsPopulationScale}>, populationRatio: number|null}}
 */
export function compareToReal(state, opts = {}) {
  const tileMeters = opts.tileMeters ?? 100;
  const towns = state.towns || [];
  const vehicles = state.vehicles || [];

  const gamePop = towns.reduce((a, t) => a + (t.population || 0), 0);
  const populationRatio = gamePop > 0 ? realOf('population') / gamePop : null;

  const trains = vehicles.filter((v) => v.kind === 'train');
  const metroTrains = trains.filter((v) => v.metroLine != null);
  const otherTrains = trains.filter((v) => v.metroLine == null);
  const metroLines = new Set(metroTrains.map((v) => v.metroLine)).size;
  const metroCars = metroTrains.reduce((a, v) => a + wagonCount(v), 0);
  const roads = vehicles.filter((v) => v.kind === 'road');
  const countRoad = (c) => roads.filter((v) => roadClass(v) === c).length;
  const count = (kind) => vehicles.filter((v) => v.kind === kind).length;

  const mapW = state.map?.width ?? 0, mapH = state.map?.height ?? 0;
  const areaKm2 = (mapW * mapH * tileMeters * tileMeters) / 1e6;

  const raw = [
    { key: 'population', label: 'population', game: gamePop, real: realOf('population'), note: 'sum of town populations' },
    { key: 'areaKm2', label: 'map area km2', game: areaKm2, real: realOf('areaKm2'), note: `${mapW}x${mapH} tiles @ ${tileMeters} m` },
    { key: 'metroLines', label: 'metro lines', game: metroLines, real: realOf('metroLines'), note: REAL_MOSCOW.metroLines.note },
    { key: 'metroTrainsets', label: 'metro trainsets', game: metroTrains.length, real: realOf('metroTrainsets'), note: REAL_MOSCOW.metroTrainsets.note },
    { key: 'metroCars', label: 'metro cars', game: metroCars, real: realOf('metroCars'), note: 'sum of wagons per metro train (min 1)' },
    { key: 'otherTrains', label: 'other trains', game: otherTrains.length, real: null, note: 'trains without metroLine; no comparable real figure' },
    { key: 'buses', label: 'buses', game: countRoad('bus'), real: realOf('buses'), note: REAL_MOSCOW.buses.note },
    { key: 'trams', label: 'trams', game: countRoad('tram'), real: realOf('trams'), note: REAL_MOSCOW.trams.note },
    { key: 'trucks', label: 'trucks', game: countRoad('truck'), real: null, note: 'road vehicles not bus/tram; no comparable real figure' },
    { key: 'aircraft', label: 'aircraft', game: count('aircraft'), real: null, note: 'no comparable real figure here' },
    { key: 'ships', label: 'ships', game: count('ship'), real: null, note: 'no comparable real figure here' },
  ];

  const rows = raw.map((r) => {
    const game = r.game ?? null;
    const real = r.real ?? null;
    const both = game !== null && real !== null && Number.isFinite(game) && Number.isFinite(real);
    // area and line count do not scale with population: no vs-population figure for them
    const popScaled = r.key !== 'areaKm2' && r.key !== 'metroLines';
    const vsPopulationScale = popScaled && both && populationRatio !== null && real !== 0
      ? Number(((game * populationRatio) / real).toFixed(2))
      : null;
    return { key: r.key, label: r.label, game, real, ratio: ratioOf(game, real), note: r.note, vsPopulationScale };
  });

  return { rows, populationRatio: populationRatio === null ? null : Number(populationRatio.toFixed(2)) };
}

/** Thousands-separated integer text (locale independent). */
function fmtNum(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const s = Number.isInteger(n) ? String(n) : n.toFixed(1);
  const [int, frac] = s.split('.');
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac !== undefined ? '.' + frac : '');
}

/** Aligned text table (array of lines) plus the source disclaimer. */
export function formatComparison(result) {
  const head = ['metric', 'game', 'real (approx)', 'ratio', 'vs pop scale'];
  const body = result.rows.map((r) => [
    r.label,
    fmtNum(r.game),
    fmtNum(r.real),
    r.ratio,
    r.vsPopulationScale === null || r.vsPopulationScale === undefined ? '—' : r.vsPopulationScale.toFixed(2),
  ]);
  const all = [head, ...body];
  const widths = head.map((_, i) => Math.max(...all.map((row) => row[i].length)));
  const fmtRow = (row) => row.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  const lines = [fmtRow(head), ...body.map(fmtRow)];
  lines.push('ratio = 1 : real/game; vs pop scale = (game x popRatio)/real, 1.00 = scaled exactly like population (popRatio ' +
    `${result.populationRatio ?? '—'})`);
  lines.push(`source: ${REAL_MOSCOW_SOURCE}`);
  return lines;
}
