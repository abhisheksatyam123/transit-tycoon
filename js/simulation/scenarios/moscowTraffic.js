/**
 * Moscow arterial traffic signal & green-wave corridor configuration.
 * Pure & deterministic — no DOM, no Math.random, no UI/renderer imports.
 */
import { configureTrafficLight, syncTrafficLightCorridor } from '../trafficSignals.js';

export const DEFAULT_MAX_SIGNALS = 36;
export const DEFAULT_MIN_SPACING = 12;
export const DEFAULT_MAX_CORRIDORS = 6;

export const DEFAULT_SIGNAL_TIMING = Object.freeze({
  nsTicks: 28,
  ewTicks: 28,
  protectedTurnTicks: 6,
  enableIfUnset: true,
});

export const DEFAULT_CORRIDOR_OPTS = Object.freeze({
  radius: 24,
  stepTicks: 4,
});

/** Score a 4-way intersection tile for arterial priority near the Kremlin / Garden Ring / TTK. */
function scoreIntersection(tile, dist) {
  let score = 0;
  if (tile.highway) score += 400;
  if (tile.avenue === 1 || tile.avenue === true) score += 350;
  else if (tile.avenue === 2) score += 280;
  else if (tile.avenue === 3) score += 200;
  else if (tile.avenue) score += 200;
  score += Math.max(0, 200 - dist * 1.5);
  return score;
}

/**
 * Scan Moscow's road network for major 4-way arterial intersections, install well-spaced
 * traffic lights with balanced timing, and synchronize up to 6 key arterial hubs into
 * progressive green-wave corridors.
 *
 * @param {object} state
 * @param {{x:number,y:number}|null|undefined} kremlin
 * @param {string[]} [log]
 * @param {{maxSignals?:number, minSpacing?:number, maxCorridors?:number, radius?:number, stepTicks?:number}} [opts]
 * @returns {{signalized:number, greenWaveCorridors:number}}
 */
export function configureMoscowTrafficControls(state, kremlin, log = [], opts = {}) {
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles) || !map.width || !map.height) {
    return { signalized: 0, greenWaveCorridors: 0 };
  }

  const W = map.width;
  const H = map.height;
  const kx = kremlin && Number.isFinite(kremlin.x) ? kremlin.x : Math.floor(W / 2);
  const ky = kremlin && Number.isFinite(kremlin.y) ? kremlin.y : Math.floor(H / 2);

  const maxSignals = Number.isFinite(opts.maxSignals) ? Math.max(0, Math.floor(opts.maxSignals)) : DEFAULT_MAX_SIGNALS;
  const minSpacing = Number.isFinite(opts.minSpacing) ? Math.max(1, Math.floor(opts.minSpacing)) : DEFAULT_MIN_SPACING;
  const maxCorridors = Number.isFinite(opts.maxCorridors) ? Math.max(0, Math.floor(opts.maxCorridors)) : DEFAULT_MAX_CORRIDORS;
  const radius = Number.isFinite(opts.radius) ? opts.radius : DEFAULT_CORRIDOR_OPTS.radius;
  const stepTicks = Number.isFinite(opts.stepTicks) ? opts.stepTicks : DEFAULT_CORRIDOR_OPTS.stepTicks;

  const candidates = [];
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const t = map.tiles[row + x];
      if (!t || t.road !== 15 || t.tunnel || t.building || t.roundabout || t.trafficControl === 'roundabout') {
        continue;
      }
      const dist = Math.hypot(x - kx, y - ky);
      candidates.push({
        x,
        y,
        dist,
        score: scoreIntersection(t, dist),
      });
    }
  }

  // Deterministic ordering: highest arterial/centrality score, then nearest Kremlin, then row-major (y, x).
  candidates.sort((a, b) => (
    (b.score - a.score)
    || (a.dist - b.dist)
    || (a.y - b.y)
    || (a.x - b.x)
  ));

  const selected = [];
  for (const cand of candidates) {
    if (selected.length >= maxSignals) break;
    let tooClose = false;
    for (const prev of selected) {
      if (Math.max(Math.abs(cand.x - prev.x), Math.abs(cand.y - prev.y)) < minSpacing) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) selected.push(cand);
  }

  let signalized = 0;
  const signalizedHubs = [];
  for (const j of selected) {
    const t = map.tiles[j.y * W + j.x];
    t.trafficControl = 'lights';
    const res = configureTrafficLight(state, j.x, j.y, DEFAULT_SIGNAL_TIMING);
    if (res && res.ok) {
      signalized++;
      signalizedHubs.push(j);
    }
  }

  let greenWaveCorridors = 0;
  const syncedKeys = new Set();
  for (const hub of signalizedHubs) {
    if (greenWaveCorridors >= maxCorridors) break;
    const key = `${hub.x},${hub.y}`;
    if (syncedKeys.has(key)) continue;
    const syncGroup = Math.min(15, greenWaveCorridors + 1);
    const res = syncTrafficLightCorridor(state, hub.x, hub.y, {
      radius,
      stepTicks,
      baseOffset: 0,
      syncGroup,
    });
    if (res && res.ok && res.syncedCount > 0) {
      greenWaveCorridors++;
      for (const j of res.junctions) {
        syncedKeys.add(`${j.x},${j.y}`);
      }
    }
  }

  if (Array.isArray(log)) {
    log.push(`traffic: configured ${signalized} arterial traffic signals and ${greenWaveCorridors} green-wave corridors`);
  }

  return { signalized, greenWaveCorridors };
}
