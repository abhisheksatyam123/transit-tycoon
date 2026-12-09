/**
 * Republic Crisis & State Dispatch Engine (Wave 19B).
 *
 * Pure deterministic simulation module — zero DOM, zero Math.random, zero Date.now.
 * Lazily initializes `state.republicDispatches` ONLY when `republicMode === true`,
 * leaving Classic Mode state and world hashes 100% untouched.
 */
import { getSetting } from './settings.js';
import { pushNews, notify } from './news.js';

/** Default cooldown in game days between repeated firings of the same dispatch ID. */
export const DISPATCH_COOLDOWNS = Object.freeze({
  frost_readiness_warning: 180,
  winter_heating_crisis: 45,
  first_winter_survived: 240,
  hard_currency_crunch: 60,
  customs_border_gridlock: 45,
  state_insolvency_warning: 45,
  productivity_slump: 60,
  civic_pride_surge: 90,
});

const WINTER_MONTHS = new Set([10, 11, 0, 1, 2]);
const HEATING_PLANT_IDS = new Set(['heating_plant', 'district_heating_plant', 'coal_power_plant']);

/** True when Republic Mode is active on `state`. */
export function isRepublicDispatchActive(state) {
  return Boolean(state && getSetting(state, 'republicMode') === true);
}

/** Deterministic monotonic game-day counter derived from `state.date` (or `state.dayCounter`). */
function currentGameDay(state) {
  const d = state && state.date;
  if (d && Number.isFinite(d.year) && Number.isFinite(d.month) && Number.isFinite(d.day)) {
    return (Math.floor(d.year) * 360) + (Math.floor(d.month) * 30) + Math.floor(d.day);
  }
  return Number.isFinite(state?.dayCounter) ? Math.floor(state.dayCounter) : 0;
}

/** Lazily create `state.republicDispatches` (only called in Republic Mode). */
function ensureDispatchState(state) {
  if (!state.republicDispatches || typeof state.republicDispatches !== 'object') {
    state.republicDispatches = {
      lastFiredDay: {},
      winterSeen: false,
      winterMinHeating: 1,
      winterHadResidential: false,
      survivedWinterYear: -1,
      foundingSent: false,
    };
  } else {
    const rec = state.republicDispatches;
    if (!rec.lastFiredDay || typeof rec.lastFiredDay !== 'object') rec.lastFiredDay = {};
    if (typeof rec.winterSeen !== 'boolean') rec.winterSeen = false;
    if (typeof rec.winterMinHeating !== 'number' || !Number.isFinite(rec.winterMinHeating)) rec.winterMinHeating = 1;
    if (typeof rec.winterHadResidential !== 'boolean') rec.winterHadResidential = false;
    if (typeof rec.survivedWinterYear !== 'number' || !Number.isFinite(rec.survivedWinterYear)) rec.survivedWinterYear = -1;
    if (typeof rec.foundingSent !== 'boolean') rec.foundingSent = false;
  }
  return state.republicDispatches;
}

/** Extract `{ x, y }` coordinates from an entity record, or null. */
function coordsOf(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const x = Number.isFinite(entity.originX) ? entity.originX : entity.x;
  const y = Number.isFinite(entity.originY) ? entity.originY : entity.y;
  if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  if (Array.isArray(entity.tiles) && entity.tiles.length > 0) {
    const t = entity.tiles[0];
    if (t && Number.isFinite(t.x) && Number.isFinite(t.y)) return { x: t.x, y: t.y };
  }
  return null;
}

/** Resolve first town center (or map center fallback) for News click-to-jump. */
function findTownCenterCoords(state) {
  const towns = Array.isArray(state?.towns) ? state.towns : [];
  for (let i = 0; i < towns.length; i++) {
    const c = coordsOf(towns[i]);
    if (c) return c;
  }
  const map = state?.map;
  if (map && Number.isFinite(map.width) && Number.isFinite(map.height)) {
    return { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  }
  return null;
}

/** Resolve a customs house/station coordinate, falling back to town center. */
function findCustomsCoords(state) {
  const candidates = [
    ...(Array.isArray(state?.customs?.houses) ? state.customs.houses : []),
    ...(Array.isArray(state?.customs?.stations) ? state.customs.stations : []),
    ...(Array.isArray(state?.customs?.borderStations) ? state.customs.borderStations : []),
  ];
  for (let i = 0; i < candidates.length; i++) {
    const c = coordsOf(candidates[i]);
    if (c) return c;
  }
  const stations = Array.isArray(state?.stations) ? state.stations : [];
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (st && (st.kind === 'customs' || st.isCustoms)) {
      const c = coordsOf(st);
      if (c) return c;
    }
  }
  const buildings = Array.isArray(state?.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && typeof b.buildingId === 'string' && b.buildingId.includes('customs')) {
      const c = coordsOf(b);
      if (c) return c;
    }
  }
  return findTownCenterCoords(state);
}

/** Resolve an unheated (or first) completed residential building coordinate, falling back to town center. */
function findResidentialCoords(state) {
  const buildings = Array.isArray(state?.cityBuildings) ? state.cityBuildings : [];
  let firstRes = null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.category !== 'residential') continue;
    const c = coordsOf(b);
    if (!c) continue;
    if (!firstRes) firstRes = c;
    if (b.heated === false || (typeof b.heatSupply === 'number' && b.heatSupply < 0.5)) {
      return c;
    }
  }
  return firstRes || findTownCenterCoords(state);
}

/** Emit a news item via `notify` when an emitter is provided, else `pushNews`. */
function postDispatch(state, emit, text, kind, coords = null) {
  if (!Array.isArray(state.news)) state.news = [];
  const x = coords && Number.isFinite(coords.x) ? coords.x : undefined;
  const y = coords && Number.isFinite(coords.y) ? coords.y : undefined;
  if (typeof emit === 'function') {
    return notify({ state, emit }, text, kind, x, y, 'republic');
  }
  return pushNews(state, text, kind, x, y, 'republic');
}

/**
 * Emit the State Planning Committee founding dispatch at game start (Republic Mode only).
 * @param {object} ctxOrState Either `{ state, emit }` or raw `state`.
 * @returns {object|null} The emitted news item, or null if not in Republic Mode / already sent.
 */
export function emitFoundingDispatch(ctxOrState) {
  const isCtx = Boolean(ctxOrState && ctxOrState.state && typeof ctxOrState.state === 'object');
  const state = isCtx ? ctxOrState.state : ctxOrState;
  const emit = isCtx && typeof ctxOrState.emit === 'function' ? ctxOrState.emit : null;
  if (!isRepublicDispatchActive(state)) return null;
  const rec = ensureDispatchState(state);
  if (rec.foundingSent) return null;
  rec.foundingSent = true;
  const year = state.date && Number.isFinite(state.date.year) ? state.date.year : 1960;
  const text = `STATE PLANNING COMMITTEE DIRECTIVE № 01 (${year}): You are appointed Chief Planner. Connect East and West border customs, commission your Construction Office, and secure power, water, and district heating before the first frost.`;
  return postDispatch(state, emit, text, 'good', findCustomsCoords(state));
}

/** Read current heating coverage ratio (0..1), accounting for October pre-winter readiness. */
function readHeatingRatio(state, month) {
  const cn = state.citizenNeeds;
  if (cn && typeof cn.heatingRatio === 'number' && Number.isFinite(cn.heatingRatio)) {
    // In October (month 9), citizenNeeds sets heatingRatio = 1 outside winter; check if residential exists with 0 heating plants.
    if (month === 9 && cn.heatingRatio >= 1 && Array.isArray(state.cityBuildings) && state.cityBuildings.length > 0) {
      let hasRes = false;
      let hasHeat = false;
      for (let i = 0; i < state.cityBuildings.length; i++) {
        const b = state.cityBuildings[i];
        if (!b || b.stage !== 3) continue;
        if (b.category === 'residential') hasRes = true;
        if (HEATING_PLANT_IDS.has(b.buildingId)) hasHeat = true;
      }
      if (hasRes && !hasHeat) return 0;
    }
    return Math.max(0, Math.min(1, cn.heatingRatio));
  }
  return 1;
}

/** True when at least one completed residential building exists on the map. */
function hasCompletedResidential(state) {
  const buildings = Array.isArray(state?.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && b.stage === 3 && b.category === 'residential') return true;
  }
  return false;
}

/** True when `dispatchId` is outside its cooldown window and may fire on `day`. */
function canFire(rec, dispatchId, day) {
  const last = rec.lastFiredDay[dispatchId];
  const cooldown = DISPATCH_COOLDOWNS[dispatchId] ?? 45;
  return last === undefined || (day - last) >= cooldown;
}

/**
 * Evaluate all Republic crisis & milestone thresholds and emit State Dispatches with cooldown deduplication.
 * Completely inert (zero state mutation) when `republicMode` is not enabled.
 *
 * @param {object} state Game state (or `{ state, emit }` context)
 * @param {Function} [emit] Optional event emitter `(eventName, payload) => void`
 * @returns {Array<{ id: string, kind: string, text: string }>} Dispatches emitted on this call
 */
export function tickRepublicDispatches(state, emit = null) {
  if (state && state.state && typeof state.state === 'object' && !state.date) {
    emit = emit || state.emit || null;
    state = state.state;
  }
  if (!isRepublicDispatchActive(state)) return [];

  const rec = ensureDispatchState(state);
  const day = currentGameDay(state);
  const date = state.date || { year: 1960, month: 0, day: 1 };
  const month = Number.isFinite(date.month) ? date.month : 0;
  const year = Number.isFinite(date.year) ? date.year : 1960;

  const cn = state.citizenNeeds || null;
  const winter = typeof cn?.winter === 'boolean' ? cn.winter : WINTER_MONTHS.has(month);
  const heatingRatio = readHeatingRatio(state, month);

  if (winter) {
    const hasRes = hasCompletedResidential(state);
    if (!rec.winterSeen) {
      rec.winterSeen = true;
      rec.winterMinHeating = heatingRatio;
      rec.winterHadResidential = hasRes;
    } else {
      if (heatingRatio < rec.winterMinHeating) {
        rec.winterMinHeating = heatingRatio;
      }
      if (hasRes && !rec.winterHadResidential) {
        rec.winterHadResidential = true;
      }
    }
  }

  const fired = [];
  const fire = (id, kind, text, coords = null) => {
    if (!canFire(rec, id, day)) return;
    rec.lastFiredDay[id] = day;
    postDispatch(state, emit, text, kind, coords);
    const entry = { id, kind, text };
    if (coords && Number.isFinite(coords.x) && Number.isFinite(coords.y)) {
      entry.x = coords.x;
      entry.y = coords.y;
    }
    fired.push(entry);
  };

  const hasResNow = hasCompletedResidential(state);

  // 1. October frost readiness warning (month === 9 && heatingRatio < 0.8)
  if (month === 9 && heatingRatio < 0.8) {
    const pct = Math.round(heatingRatio * 100);
    fire(
      'frost_readiness_warning',
      'bad',
      `AUTUMN FROST WARNING: October temperatures are dropping and district heating readiness is at ${pct}%. Commission a Heating Plant and coal deliveries before November.`,
      findResidentialCoords(state),
    );
  }

  // 2. Winter Heating Crisis (winter && heatingRatio < 0.5 && at least one completed residential building)
  if (winter && heatingRatio < 0.5 && hasResNow) {
    const pct = Math.round(heatingRatio * 100);
    fire(
      'winter_heating_crisis',
      'bad',
      `WINTER HEATING CRISIS: District heating has fallen to ${pct}% across the Republic! Citizens face severe cold — restore coal supply and expand heating capacity immediately.`,
      findResidentialCoords(state),
    );
  }

  // 3. First Winter Survived celebration (month === 3 after surviving winter with >= 1 completed residential building & heatingRatio >= 0.85)
  if (month === 3 && heatingRatio >= 0.85 && rec.survivedWinterYear < year) {
    const hadResInWinter = rec.winterSeen ? Boolean(rec.winterHadResidential) : hasResNow;
    const winterPassed = (!rec.winterSeen || rec.winterMinHeating >= 0.85) && hadResInWinter;
    if (winterPassed) {
      const pct = Math.round((rec.winterSeen ? rec.winterMinHeating : heatingRatio) * 100);
      rec.survivedWinterYear = year;
      rec.winterSeen = false;
      rec.winterMinHeating = 1;
      rec.winterHadResidential = false;
      fire(
        'first_winter_survived',
        'good',
        `SPRING THAW COMMUNIQUÉ: The Republic survived winter with ${pct}% district heating intact. Workers return to full spring shifts with renewed resolve.`,
        findResidentialCoords(state),
      );
    } else if (rec.winterSeen) {
      rec.winterSeen = false;
      rec.winterMinHeating = 1;
      rec.winterHadResidential = false;
    }
  }

  // 4. Hard-Currency Reserve Crunch (hardDebt >= 25000 or hardCurrency < 2000 with Western hard-currency imports)
  const hardDebt = Number(state.stateBudget?.hardDebt) || 0;
  const hardCurrencyRaw = state.customs?.hardCurrency;
  const hasHardPurse = typeof hardCurrencyRaw === 'number' && Number.isFinite(hardCurrencyRaw);
  const hardCurrency = hasHardPurse ? hardCurrencyRaw : 0;
  const hasWesternImports = Boolean(
    (Number(state.customs?.monthImportHard) || 0) > 0 ||
    (Number(state.customs?.byBloc?.west?.importCost) || 0) > 0 ||
    (Number(state.customs?.tradeBalance?.hardCost) || 0) > 0 ||
    (Number(state.customs?.westImportCost) || 0) > 0 ||
    state.customs?.westernImportsActive === true,
  );
  if (hardDebt >= 25000 || (hasHardPurse && hardCurrency < 2000 && hasWesternImports)) {
    fire(
      'hard_currency_crunch',
      'bad',
      `HARD-CURRENCY RESERVE CRUNCH: Western foreign exchange is critically strained ($${Math.round(hardCurrency)} on hand, $${Math.round(hardDebt)} hard debt). Expand Western exports or curtail hard-currency imports.`,
      findCustomsCoords(state),
    );
  }

  // 5. Customs Border Gridlock (throttledUnits > 0)
  const throttledUnits = Number(
    state.customs?.queue?.throttledUnits ??
    state.customs?.customsQueue?.throttledUnits ??
    state.customs?.throttledUnits,
  ) || 0;
  if (throttledUnits > 0) {
    fire(
      'customs_border_gridlock',
      'bad',
      `CUSTOMS BORDER GRIDLOCK: ${Math.round(throttledUnits)} t of freight are queued at border inspection bays. Split routes between East and West customs or widen approach corridors.`,
      findCustomsCoords(state),
    );
  }

  // 6. State Insolvency Warning (bankruptMonths >= 1)
  const bankruptMonths = Number(state.stateBudget?.bankruptMonths) || 0;
  if (bankruptMonths >= 1) {
    fire(
      'state_insolvency_warning',
      'bad',
      `STATE INSOLVENCY WARNING: The Republic treasury has remained at its credit ceiling for ${bankruptMonths} month(s). Cut upkeep or accelerate exports before austerity penalties trigger.`,
      findTownCenterCoords(state),
    );
  }

  // 7. Productivity slump (< 0.72) vs Civic Pride surge (>= 0.90, gated on completed residential)
  const prod = cn && typeof cn.productivityFactor === 'number' && Number.isFinite(cn.productivityFactor)
    ? cn.productivityFactor
    : null;
  if (prod !== null) {
    if (prod < 0.72) {
      fire(
        'productivity_slump',
        'bad',
        `WORKFORCE PRODUCTIVITY SLUMP: Factory efficiency has slipped to ${Math.round(prod * 100)}%. Resolve food, heating, healthcare, or utility deficits to restore worker morale.`,
        findTownCenterCoords(state),
      );
    } else if (prod >= 0.90 && hasResNow) {
      fire(
        'civic_pride_surge',
        'good',
        `CIVIC PRIDE SURGE: High citizen satisfaction has lifted workforce productivity to ${Math.round(prod * 100)}%. Factories and construction brigades are exceeding Five-Year Plan quotas.`,
        findTownCenterCoords(state),
      );
    }
  }

  return fired;
}
