/**
 * Dynamic City Events Engine (Round 21 Track A).
 *
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 * Manages temporary city-wide events (festivals, expos, blizzards, booms, stadium nights)
 * that apply bounded multipliers to passenger demand, freight payouts, road speeds, and
 * factory output.
 */
import { TICKS_PER_DAY } from './constants.js';
import { pushNews } from './news.js';

/** Ticks between event rolls: one game month (30 days of TICKS_PER_DAY). */
export const CITY_EVENT_CHECK_INTERVAL = 30 * TICKS_PER_DAY;
/** Chance (percent) that a monthly roll starts an event: about four or five events a year. */
export const CITY_EVENT_CHANCE_PERCENT = 40;
/** Months (0 = January) in which a blizzard may start. */
export const BLIZZARD_MONTHS = Object.freeze([11, 0, 1]);
export const MAX_CITY_EVENT_HISTORY = 20;

const NEUTRAL_MULTIPLIERS = Object.freeze({
  passengerDemandMul: 1.0,
  freightPayoutMul: 1.0,
  roadSpeedMul: 1.0,
  factoryOutputMul: 1.0,
});

function defineEvent(id, name, icon, description, durationTicks, multipliers) {
  const frozenMul = Object.freeze({
    passengerDemandMul: multipliers.passengerDemandMul,
    freightPayoutMul: multipliers.freightPayoutMul,
    roadSpeedMul: multipliers.roadSpeedMul,
    factoryOutputMul: multipliers.factoryOutputMul,
  });
  return Object.freeze({
    id,
    name,
    icon,
    description,
    durationTicks,
    passengerDemandMul: frozenMul.passengerDemandMul,
    freightPayoutMul: frozenMul.freightPayoutMul,
    roadSpeedMul: frozenMul.roadSpeedMul,
    factoryOutputMul: frozenMul.factoryOutputMul,
    multipliers: frozenMul,
  });
}

export const CITY_EVENT_CATALOG = Object.freeze([
  defineEvent(
    'stadium_match',
    'Stadium Match Night',
    '🏟️',
    'A sold-out championship match surges citywide passenger demand while slowing stadium-area road traffic.',
    3 * TICKS_PER_DAY,
    { passengerDemandMul: 1.45, freightPayoutMul: 1.0, roadSpeedMul: 0.9, factoryOutputMul: 1.0 }
  ),
  defineEvent(
    'tech_expo',
    'International Tech Expo',
    '💻',
    'Global delegates pack the convention center, lifting passenger travel, freight rates, and industrial output.',
    10 * TICKS_PER_DAY,
    { passengerDemandMul: 1.3, freightPayoutMul: 1.15, roadSpeedMul: 0.95, factoryOutputMul: 1.25 }
  ),
  defineEvent(
    'heavy_blizzard',
    'Heavy Winter Blizzard',
    '❄️',
    'Severe snowfall slows road speeds across the city while shifting commuters to transit and raising freight payouts.',
    7 * TICKS_PER_DAY,
    { passengerDemandMul: 1.15, freightPayoutMul: 1.2, roadSpeedMul: 0.72, factoryOutputMul: 0.9 }
  ),
  defineEvent(
    'steel_boom',
    'Infrastructure Steel Boom',
    '🏗️',
    'Major civic construction projects drive strong factory output and premium freight payouts across the network.',
    30 * TICKS_PER_DAY,
    { passengerDemandMul: 1.0, freightPayoutMul: 1.35, roadSpeedMul: 1.0, factoryOutputMul: 1.3 }
  ),
  defineEvent(
    'transit_festival',
    'City Transit Festival',
    '🎉',
    'A citywide mobility celebration boosts passenger ridership, eases road flow, and raises freight payouts.',
    5 * TICKS_PER_DAY,
    { passengerDemandMul: 1.35, freightPayoutMul: 1.1, roadSpeedMul: 1.05, factoryOutputMul: 1.0 }
  ),
]);

const CATALOG_BY_ID = new Map(CITY_EVENT_CATALOG.map((ev) => [ev.id, ev]));

/**
 * Pure 32-bit integer hash of (seed, tick) with no floating-point or Math.random usage.
 */
function hashSeedTick(seed, tick) {
  let s = 1;
  if (typeof seed === 'string') {
    s = 0;
    for (let i = 0; i < seed.length; i++) {
      s = (Math.imul(s, 31) + seed.charCodeAt(i)) | 0;
    }
  } else if (typeof seed === 'number' && Number.isFinite(seed)) {
    s = seed | 0;
  }
  let h = (s ^ Math.imul((tick | 0) + 0x9e3779b9, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function ensureCityEventsState(state, initialNextCheckTick = 0) {
  if (!state.cityEvents || typeof state.cityEvents !== 'object') {
    state.cityEvents = {
      active: null,
      history: [],
      nextCheckTick: initialNextCheckTick,
    };
  } else {
    if (!Array.isArray(state.cityEvents.history)) {
      state.cityEvents.history = [];
    }
    if (typeof state.cityEvents.nextCheckTick !== 'number' || !Number.isFinite(state.cityEvents.nextCheckTick)) {
      state.cityEvents.nextCheckTick = initialNextCheckTick;
    }
    if (!('active' in state.cityEvents)) {
      state.cityEvents.active = null;
    }
  }
  return state.cityEvents;
}

/**
 * Activates a catalog city event on `state`, lazily initializing `state.cityEvents`
 * and appending the event to `state.cityEvents.history` (capped at 20).
 *
 * @param {object} state
 * @param {string} eventId
 * @param {object} [opts]
 * @returns {{ ok: boolean, event: object | null }}
 */
export function triggerCityEvent(state, eventId, opts = {}) {
  if (!state || typeof state !== 'object') {
    return { ok: false, event: null };
  }
  const def = CATALOG_BY_ID.get(eventId);
  if (!def) {
    return { ok: false, event: null };
  }

  const startTick = Number.isFinite(opts.startTick)
    ? Math.floor(opts.startTick)
    : (Number.isFinite(state.tick) ? Math.floor(state.tick) : 0);
  const durationTicks = Number.isFinite(opts.durationTicks) && opts.durationTicks > 0
    ? Math.floor(opts.durationTicks)
    : def.durationTicks;
  const endTick = startTick + durationTicks;

  const bucket = ensureCityEventsState(state, startTick + CITY_EVENT_CHECK_INTERVAL);

  const event = {
    id: def.id,
    name: def.name,
    icon: def.icon,
    description: def.description,
    startTick,
    endTick,
    multipliers: {
      passengerDemandMul: def.multipliers.passengerDemandMul,
      freightPayoutMul: def.multipliers.freightPayoutMul,
      roadSpeedMul: def.multipliers.roadSpeedMul,
      factoryOutputMul: def.multipliers.factoryOutputMul,
    },
  };

  bucket.active = event;
  bucket.history.push(event);
  if (bucket.history.length > MAX_CITY_EVENT_HISTORY) {
    bucket.history.splice(0, bucket.history.length - MAX_CITY_EVENT_HISTORY);
  }
  if (bucket.nextCheckTick < startTick + CITY_EVENT_CHECK_INTERVAL) {
    bucket.nextCheckTick = startTick + CITY_EVENT_CHECK_INTERVAL;
  }

  return { ok: true, event };
}

/**
 * Advances the city events simulation for the current `state.tick`.
 * No-ops without mutating `state` when disabled and not yet initialized.
 *
 * @param {object} state
 * @param {object} [opts]
 * @returns {object | null} Currently active event, or null if none is active.
 */
export function tickCityEvents(state, opts = {}) {
  if (!state || typeof state !== 'object') return null;
  if (!opts.force && !state?.settings?.cityEvents && !state?.cityEvents) {
    return null;
  }

  const tick = Number.isFinite(state.tick) ? Math.floor(state.tick) : 0;
  const bucket = ensureCityEventsState(state, CITY_EVENT_CHECK_INTERVAL);

  if (bucket.active && tick >= bucket.active.endTick) {
    bucket.active = null;
  }

  if (!bucket.active && tick >= bucket.nextCheckTick) {
    bucket.nextCheckTick = tick + CITY_EVENT_CHECK_INTERVAL;
    const h = hashSeedTick(state.seed, tick);
    if ((h >>> 8) % 100 >= CITY_EVENT_CHANCE_PERCENT) return null; // a quiet month
    // blizzards only in winter (and never in desert or toyland climates); avoid repeating the previous event
    const month = state.date && Number.isFinite(state.date.month) ? state.date.month : 0;
    const climate = state.mapgen && state.mapgen.climate;
    const winter = BLIZZARD_MONTHS.includes(month) && climate !== 'tropic' && climate !== 'toyland';
    const lastId = bucket.history.length > 0 ? bucket.history[bucket.history.length - 1]?.id : null;
    const baseEligible = winter
      ? CITY_EVENT_CATALOG
      : CITY_EVENT_CATALOG.filter((ev) => ev.id !== 'heavy_blizzard');
    const withoutLast = lastId ? baseEligible.filter((ev) => ev.id !== lastId) : baseEligible;
    const eligible = withoutLast.length > 0 ? withoutLast : baseEligible;
    const chosen = eligible[h % eligible.length];
    const res = triggerCityEvent(state, chosen.id, { startTick: tick });
    if (res.event && state.date && state.news) {
      const days = Math.max(1, Math.round((res.event.endTick - res.event.startTick) / TICKS_PER_DAY));
      pushNews(state, `${res.event.icon} ${res.event.name} (${days} days): ${res.event.description}`, 'info', undefined, undefined, 'general');
    }
    return res.event;
  }

  return bucket.active || null;
}

/**
 * Returns the currently active city event if `state.tick < active.endTick`, otherwise null.
 *
 * @param {object} state
 * @returns {object | null}
 */
export function getActiveCityEvent(state) {
  const active = state?.cityEvents?.active;
  if (!active || typeof active !== 'object') return null;
  const tick = Number.isFinite(state?.tick) ? state.tick : 0;
  if (typeof active.endTick === 'number' && tick >= active.endTick) {
    return null;
  }
  return active;
}

/**
 * Returns the active city event multipliers, or all 1.0 when no event is active.
 *
 * @param {object} state
 * @returns {{ passengerDemandMul: number, freightPayoutMul: number, roadSpeedMul: number, factoryOutputMul: number }}
 */
export function getCityEventMultipliers(state) {
  const active = getActiveCityEvent(state);
  if (!active || !active.multipliers) {
    return { ...NEUTRAL_MULTIPLIERS };
  }
  const m = active.multipliers;
  return {
    passengerDemandMul: Number.isFinite(m.passengerDemandMul) ? m.passengerDemandMul : 1.0,
    freightPayoutMul: Number.isFinite(m.freightPayoutMul) ? m.freightPayoutMul : 1.0,
    roadSpeedMul: Number.isFinite(m.roadSpeedMul) ? m.roadSpeedMul : 1.0,
    factoryOutputMul: Number.isFinite(m.factoryOutputMul) ? m.factoryOutputMul : 1.0,
  };
}
