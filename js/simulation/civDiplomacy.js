/**
 * Pure Civ+RTS Diplomacy, Tribute, Spy Active Abilities & Bilateral Trade Pact simulation module.
 *
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 * Stores canonical symmetric faction-pair records in `state.civDiplomacy` keyed by
 * sorted pair IDs (`"<lowId>:<highId>"`), so both sides always share one source of truth.
 */

export const DIPLO_STATES = Object.freeze(['war', 'neutral', 'peace', 'alliance']);
export const TRIBUTE_RESOURCES = Object.freeze(['gold', 'food', 'wood', 'stone', 'iron', 'science']);

const DIPLO_STATE_SET = new Set(DIPLO_STATES);
const TRIBUTE_RESOURCE_SET = new Set(TRIBUTE_RESOURCES);
const DEFAULT_RIVAL_STATE = 'war';
const TRADE_TICK_INTERVAL = 60;
const MAX_FLOATING_EVENTS = 40;
const MAX_CHRONICLE_EVENTS = 120;
const MAX_CIV_RTS_CHRONICLE = 50;

const SPY_COOLDOWN_SABOTAGE = 120;
const SPY_COOLDOWN_BRIBE = 150;
const SPY_COOLDOWN_STEAL_TECH = 180;
const SABOTAGE_STUN_TICKS = 180;
const STEAL_TECH_FALLBACK_SCIENCE = 120;

/**
 * Clamp a numeric value into `[min, max]`.
 * @param {number} n
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(n, min, max) {
  if (!Number.isFinite(n)) return min;
  return n < min ? min : n > max ? max : n;
}

/**
 * Build a deterministic canonical pair key for two distinct faction IDs.
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {string|null}
 */
function makePairKey(factionA, factionB) {
  if (factionA == null || factionB == null || factionA === factionB) return null;
  const a = String(factionA);
  const b = String(factionB);
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * Look up a faction record in `state.civFactions` by ID.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {object|null}
 */
function findFaction(state, factionId) {
  const list = state?.civFactions;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === factionId) return list[i];
  }
  return null;
}

/**
 * Default baseline relation score for a diplomatic state.
 * @param {string} diploState
 * @returns {number}
 */
function defaultRelationForState(diploState) {
  if (diploState === 'war') return -50;
  if (diploState === 'peace') return 35;
  if (diploState === 'alliance') return 75;
  return 0;
}

/**
 * Ensure a canonical pair record exists in `state.civDiplomacy`.
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {object|null}
 */
function ensurePairRecord(state, factionA, factionB) {
  const diplo = initCivDiplomacy(state);
  const key = makePairKey(factionA, factionB);
  if (!key) return null;
  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  let rec = diplo[key];
  if (!rec) {
    rec = {
      factionA,
      factionB,
      state: DEFAULT_RIVAL_STATE,
      tradePact: false,
      relationScore: defaultRelationForState(DEFAULT_RIVAL_STATE),
      lastChangedTick: nowTick,
      totalTradeGold: 0,
      totalTradeScience: 0,
    };
    diplo[key] = rec;
  }
  return rec;
}

/**
 * Push a floating map notification onto `state.civFloatingEvents`.
 * @param {object} state
 * @param {object} event
 */
function pushFloatingEvent(state, event) {
  if (!state || typeof state !== 'object') return;
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push({
    ttl: 90,
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...event,
  });
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Append a diplomacy/trade entry to `state.civChronicle`.
 * @param {object} state
 * @param {object} entry
 */
function pushChronicleEvent(state, entry) {
  if (!state || typeof state !== 'object') return;
  if (!Array.isArray(state.civChronicle)) state.civChronicle = [];
  state.civChronicle.push({
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...entry,
  });
  if (state.civChronicle.length > MAX_CHRONICLE_EVENTS) {
    state.civChronicle.splice(0, state.civChronicle.length - MAX_CHRONICLE_EVENTS);
  }
}

/**
 * Append a pure match chronicle entry to `state.civRts.chronicle` (capped at 50 entries).
 *
 * @param {object} state
 * @param {string} kind
 * @param {string} text
 * @param {number|string|null} [factionId=null]
 * @returns {{ tick: number, kind: string, text: string, factionId: number|string|null }|null}
 */
export function recordCivChronicle(state, kind, text, factionId = null) {
  if (!state || typeof state !== 'object') return null;
  if (!state.civRts || typeof state.civRts !== 'object' || Array.isArray(state.civRts)) {
    state.civRts = {};
  }
  if (!Array.isArray(state.civRts.chronicle)) {
    state.civRts.chronicle = [];
  }
  const entry = {
    tick: Number.isFinite(state.tick) && state.tick >= 0 ? Math.floor(state.tick) : 0,
    kind: typeof kind === 'string' && kind.trim() ? kind.trim() : 'event',
    text: typeof text === 'string' ? text : String(text ?? ''),
    factionId: factionId ?? null,
  };
  state.civRts.chronicle.push(entry);
  if (state.civRts.chronicle.length > MAX_CIV_RTS_CHRONICLE) {
    state.civRts.chronicle.splice(0, state.civRts.chronicle.length - MAX_CIV_RTS_CHRONICLE);
  }
  return entry;
}

/**
 * Ensure `state.civDiplomacy` exists and has a canonical symmetric record for
 * every pair of factions in `state.civFactions`.
 *
 * @param {object} state
 * @param {{ defaultState?: 'war'|'neutral'|'peace'|'alliance' }} [opts]
 * @returns {Record<string, object>}
 */
export function initCivDiplomacy(state, opts = {}) {
  if (!state || typeof state !== 'object') return {};
  if (!state.civDiplomacy || typeof state.civDiplomacy !== 'object' || Array.isArray(state.civDiplomacy)) {
    state.civDiplomacy = {};
  }

  const defaultState = DIPLO_STATE_SET.has(opts.defaultState) ? opts.defaultState : DEFAULT_RIVAL_STATE;
  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  const factions = Array.isArray(state.civFactions) ? state.civFactions : [];

  for (let i = 0; i < factions.length; i++) {
    const fa = factions[i];
    if (!fa || fa.id == null) continue;
    for (let j = i + 1; j < factions.length; j++) {
      const fb = factions[j];
      if (!fb || fb.id == null || fb.id === fa.id) continue;
      const key = makePairKey(fa.id, fb.id);
      if (!key) continue;
      const existing = state.civDiplomacy[key];
      if (!existing || typeof existing !== 'object') {
        state.civDiplomacy[key] = {
          factionA: fa.id,
          factionB: fb.id,
          state: defaultState,
          tradePact: false,
          relationScore: defaultRelationForState(defaultState),
          lastChangedTick: nowTick,
          totalTradeGold: 0,
          totalTradeScience: 0,
        };
      } else {
        if (!DIPLO_STATE_SET.has(existing.state)) existing.state = defaultState;
        if (typeof existing.tradePact !== 'boolean') existing.tradePact = false;
        if (!Number.isFinite(existing.relationScore)) {
          existing.relationScore = defaultRelationForState(existing.state);
        } else {
          existing.relationScore = clamp(existing.relationScore, -100, 100);
        }
        if (!Number.isFinite(existing.lastChangedTick)) existing.lastChangedTick = nowTick;
        if (!Number.isFinite(existing.totalTradeGold)) existing.totalTradeGold = 0;
        if (!Number.isFinite(existing.totalTradeScience)) existing.totalTradeScience = 0;
      }
    }
  }

  return state.civDiplomacy;
}

/**
 * Retrieve the diplomatic state between `factionA` and `factionB`.
 * Same faction always returns `'alliance'`. Uninitialized rival pairs default to `'war'`.
 *
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {'war'|'neutral'|'peace'|'alliance'}
 */
export function getDiplomacyState(state, factionA, factionB) {
  if (factionA == null || factionB == null) return 'neutral';
  if (factionA === factionB) return 'alliance';
  const key = makePairKey(factionA, factionB);
  const rec = key && state?.civDiplomacy ? state.civDiplomacy[key] : null;
  if (rec && DIPLO_STATE_SET.has(rec.state)) return rec.state;
  return DEFAULT_RIVAL_STATE;
}

/**
 * Return `true` when two distinct factions are actively at `'war'`.
 *
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {boolean}
 */
export function areFactionsHostile(state, factionA, factionB) {
  if (factionA == null || factionB == null || factionA === factionB) return false;
  return getDiplomacyState(state, factionA, factionB) === 'war';
}

/**
 * Symmetrically update the diplomatic state between `factionA` and `factionB`,
 * logging both a floating map event and a chronicle entry.
 * Automatically terminates an active trade pact if moving to `'war'` or `'neutral'`.
 *
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @param {'war'|'neutral'|'peace'|'alliance'} nextState
 * @returns {{ ok: boolean, state?: string, tradePact?: boolean, relationScore?: number, reason?: string }}
 */
export function setDiplomacyState(state, factionA, factionB, nextState, opts = {}) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  if (state.civRts?.lockedDiplomacy === true && !opts?.bypassLock) {
    return { ok: false, reason: 'diplomacy_locked' };
  }
  if (factionA == null || factionB == null || factionA === factionB) {
    return { ok: false, reason: 'invalid_factions' };
  }
  if (!DIPLO_STATE_SET.has(nextState)) {
    return { ok: false, reason: 'invalid_diplo_state' };
  }

  const rec = ensurePairRecord(state, factionA, factionB);
  if (!rec) return { ok: false, reason: 'invalid_factions' };

  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  const prevState = rec.state;
  rec.state = nextState;
  rec.lastChangedTick = nowTick;

  if (nextState === 'war') {
    rec.relationScore = Math.min(rec.relationScore ?? -50, -50);
  } else if (nextState === 'neutral') {
    rec.relationScore = clamp(rec.relationScore ?? 0, -25, 25);
  } else if (nextState === 'peace') {
    rec.relationScore = Math.max(rec.relationScore ?? 35, 25);
  } else if (nextState === 'alliance') {
    rec.relationScore = Math.max(rec.relationScore ?? 75, 60);
  }

  if (nextState !== 'peace' && nextState !== 'alliance') {
    rec.tradePact = false;
  }

  const fa = findFaction(state, factionA);
  const fb = findFaction(state, factionB);
  const nameA = fa?.name || `Faction ${factionA}`;
  const nameB = fb?.name || `Faction ${factionB}`;
  const label = nextState.charAt(0).toUpperCase() + nextState.slice(1);
  const color =
    nextState === 'war'
      ? '#ef4444'
      : nextState === 'alliance'
        ? '#38bdf8'
        : nextState === 'peace'
          ? '#22c55e'
          : '#cbd5e1';

  pushFloatingEvent(state, {
    type: 'diplomacy',
    x: Number.isFinite(fa?.capitalX) ? fa.capitalX : 0,
    y: Number.isFinite(fa?.capitalY) ? fa.capitalY : 0,
    text: `${label}: ${nameA} ↔ ${nameB}`,
    color,
  });

  pushChronicleEvent(state, {
    type: 'diplomacy_changed',
    factionA,
    factionB,
    prevState,
    state: nextState,
    text: `${nameA} and ${nameB} entered ${label}.`,
  });
  recordCivChronicle(state, 'diplomacy', `${nameA} and ${nameB} entered ${label}.`, factionA);

  return {
    ok: true,
    state: rec.state,
    tradePact: rec.tradePact,
    relationScore: rec.relationScore,
  };
}

/**
 * Set diplomatic stance cleanly using `'war'`, `'neutral'`, or `'ally'`
 * (also accepting `'peace'` and `'alliance'`).
 *
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @param {'war'|'neutral'|'ally'|'peace'|'alliance'} stance
 * @returns {{ ok: boolean, stance?: string, state?: string, tradePact?: boolean, relationScore?: number, reason?: string }}
 */
export function setCivDiplomaticStance(state, factionA, factionB, stance, opts = {}) {
  if (state?.civRts?.lockedDiplomacy === true && !opts?.bypassLock) {
    return { ok: false, reason: 'diplomacy_locked' };
  }
  if (typeof stance !== 'string') {
    return { ok: false, reason: 'invalid_stance' };
  }
  const normalized = stance.trim().toLowerCase();
  const mapped = normalized === 'ally' ? 'alliance' : normalized;
  if (!DIPLO_STATE_SET.has(mapped)) {
    return { ok: false, reason: 'invalid_stance' };
  }
  const res = setDiplomacyState(state, factionA, factionB, mapped, opts);
  if (!res.ok) return res;
  return {
    ...res,
    stance: mapped === 'alliance' ? 'ally' : mapped,
  };
}

/**
 * Transfer `amount` of `resource` (`gold`, `food`, `wood`, `stone`, `iron`, `science`)
 * from `fromFactionId` to `toFactionId` if sufficient stockpile exists, increasing the
 * bilateral diplomatic relation score and recording a concise diplomatic event.
 *
 * @param {object} state
 * @param {number|string} fromFactionId
 * @param {number|string} toFactionId
 * @param {'gold'|'food'|'wood'|'stone'|'iron'|'science'} resource
 * @param {number} amount
 * @returns {{ ok: boolean, fromFactionId?: number|string, toFactionId?: number|string, resource?: string, amount?: number, relationScore?: number, state?: string, reason?: string }}
 */
export function sendCivTribute(state, fromFactionId, toFactionId, resource, amount) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  if (fromFactionId == null || toFactionId == null || fromFactionId === toFactionId) {
    return { ok: false, reason: 'invalid_factions' };
  }
  if (typeof resource !== 'string' || !TRIBUTE_RESOURCE_SET.has(resource)) {
    return { ok: false, reason: 'invalid_resource' };
  }
  const qty = Math.floor(Number(amount));
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, reason: 'invalid_amount' };
  }

  const fromFaction = findFaction(state, fromFactionId);
  const toFaction = findFaction(state, toFactionId);
  if (!fromFaction || !toFaction) {
    return { ok: false, reason: 'faction_not_found' };
  }

  if (!fromFaction.stockpile || typeof fromFaction.stockpile !== 'object') fromFaction.stockpile = {};
  if (!toFaction.stockpile || typeof toFaction.stockpile !== 'object') toFaction.stockpile = {};

  const available = Number(fromFaction.stockpile[resource]) || 0;
  if (available < qty) {
    return { ok: false, reason: 'insufficient_resource', available, required: qty };
  }

  fromFaction.stockpile[resource] = available - qty;
  toFaction.stockpile[resource] = (Number(toFaction.stockpile[resource]) || 0) + qty;

  const rec = ensurePairRecord(state, fromFactionId, toFactionId);
  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  const relationGain = clamp(Math.round(qty / 15), 5, 35);
  rec.relationScore = clamp((Number(rec.relationScore) || 0) + relationGain, -100, 100);
  rec.lastChangedTick = nowTick;

  const fromName = fromFaction.name || `Faction ${fromFactionId}`;
  const toName = toFaction.name || `Faction ${toFactionId}`;

  pushFloatingEvent(state, {
    type: 'tribute',
    x: Number.isFinite(toFaction.capitalX) ? toFaction.capitalX : 0,
    y: Number.isFinite(toFaction.capitalY) ? toFaction.capitalY : 0,
    text: `Tribute: ${qty} ${resource} → ${toName} (+${relationGain} rel)`,
    color: '#fbbf24',
  });

  pushChronicleEvent(state, {
    type: 'diplomacy_tribute',
    fromFactionId,
    toFactionId,
    resource,
    amount: qty,
    relationGain,
    relationScore: rec.relationScore,
    text: `${fromName} sent ${qty} ${resource} tribute to ${toName} (+${relationGain} relation).`,
  });
  recordCivChronicle(
    state,
    'tribute',
    `${fromName} sent ${qty} ${resource} tribute to ${toName}.`,
    fromFactionId,
  );

  return {
    ok: true,
    fromFactionId,
    toFactionId,
    resource,
    amount: qty,
    relationScore: rec.relationScore,
    state: rec.state,
  };
}

/**
 * Execute an active Spy espionage ability:
 *  - `'sabotage'`: damages target enemy building and applies a production/cooldown stun.
 *  - `'bribe'`: converts non-wonder/non-general enemy unit to spy's faction for a gold cost.
 *  - `'steal_tech'`: copies an enemy-unlocked tech (or grants science boost if none left).
 *
 * @param {object} state
 * @param {number|string} spyId
 * @param {'sabotage'|'bribe'|'steal_tech'} action
 * @param {number|string} targetId
 * @returns {{ ok: boolean, action?: string, reason?: string, [key: string]: any }}
 */
export const SPY_ACTION_RANGE = 6;

export function executeSpyAction(state, spyId, action, targetId, opts = {}) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  const spy = units.find((u) => u && u.id === spyId);
  if (!spy || spy.action === 'dead' || (Number(spy.hp) || 0) <= 0) {
    return { ok: false, reason: 'spy_not_found' };
  }
  if (spy.typeId !== 'spy' && spy.unitClass !== 'spy') {
    return { ok: false, reason: 'unit_not_spy' };
  }

  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  if (Number.isFinite(spy.spyCooldownUntilTick) && nowTick < spy.spyCooldownUntilTick) {
    return {
      ok: false,
      reason: 'spy_on_cooldown',
      remainingTicks: spy.spyCooldownUntilTick - nowTick,
    };
  }

  const spyFaction = findFaction(state, spy.factionId);
  if (!spyFaction) return { ok: false, reason: 'spy_faction_not_found' };
  if (!spyFaction.stockpile || typeof spyFaction.stockpile !== 'object') spyFaction.stockpile = {};

  const ignoreRange = Boolean(opts && opts.ignoreRange === true);

  if (action === 'sabotage') {
    const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
    const target = buildings.find((b) => b && b.id === targetId && (Number(b.hp) || 0) > 0);
    if (!target) return { ok: false, reason: 'target_building_not_found' };
    if (target.factionId === spy.factionId) return { ok: false, reason: 'cannot_target_ally_building' };
    if (!areFactionsHostile(state, spy.factionId, target.factionId)) {
      return { ok: false, reason: 'not_hostile' };
    }
    if (target.completed === false) {
      return { ok: false, reason: 'building_not_completed' };
    }
    if (!ignoreRange && Number.isFinite(spy.x) && Number.isFinite(spy.y)) {
      const bx = (Number(target.x) || 0) + (Number(target.w) || 1) * 0.5;
      const by = (Number(target.y) || 0) + (Number(target.h) || 1) * 0.5;
      if (Math.hypot(bx - spy.x, by - spy.y) > SPY_ACTION_RANGE) {
        return { ok: false, reason: 'out_of_range' };
      }
    }

    const baseHp = Number(target.maxHp) || Number(target.hp) || 200;
    const damage = Math.max(40, Math.round(baseHp * 0.25));
    target.hp = Math.max(1, (Number(target.hp) || 0) - damage);
    target.sabotagedUntilTick = nowTick + SABOTAGE_STUN_TICKS;
    target.productionStunTicks = SABOTAGE_STUN_TICKS;
    spy.spyCooldownUntilTick = nowTick + SPY_COOLDOWN_SABOTAGE;

    pushFloatingEvent(state, {
      type: 'spy_sabotage',
      x: Number.isFinite(target.x) ? target.x : spy.x,
      y: Number.isFinite(target.y) ? target.y : spy.y,
      text: `Sabotage! -${damage} HP (Stunned)`,
      color: '#f97316',
    });

    pushChronicleEvent(state, {
      type: 'spy_sabotage',
      spyId: spy.id,
      factionId: spy.factionId,
      targetBuildingId: target.id,
      targetFactionId: target.factionId,
      damage,
      text: `Spy #${spy.id} sabotaged ${target.typeId || 'building'} for ${damage} damage.`,
    });

    return {
      ok: true,
      action: 'sabotage',
      targetId: target.id,
      damage,
      remainingHp: target.hp,
      sabotagedUntilTick: target.sabotagedUntilTick,
      cooldownUntilTick: spy.spyCooldownUntilTick,
    };
  }

  if (action === 'bribe') {
    const target = units.find((u) => u && u.id === targetId && u.action !== 'dead' && (Number(u.hp) || 0) > 0);
    if (!target) return { ok: false, reason: 'target_unit_not_found' };
    if (target.factionId === spy.factionId) return { ok: false, reason: 'cannot_bribe_own_unit' };
    if (!areFactionsHostile(state, spy.factionId, target.factionId)) {
      return { ok: false, reason: 'not_hostile' };
    }
    if (target.embarkedIn != null) {
      return { ok: false, reason: 'target_embarked' };
    }
    if (target.typeId === 'transport_ship' && Array.isArray(target.passengers) && target.passengers.length > 0) {
      return { ok: false, reason: 'transport_occupied' };
    }
    if (
      target.typeId === 'general' ||
      target.unitClass === 'general' ||
      target.isWonder ||
      target.typeId?.startsWith('wonder_')
    ) {
      return { ok: false, reason: 'target_immune_to_bribe' };
    }
    if (!ignoreRange && Number.isFinite(spy.x) && Number.isFinite(spy.y) && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      if (Math.hypot(target.x - spy.x, target.y - spy.y) > SPY_ACTION_RANGE) {
        return { ok: false, reason: 'out_of_range' };
      }
    }

    const bribeCost = Math.max(50, Math.round((Number(target.maxHp) || 60) * 1.25));
    const availableGold = Number(spyFaction.stockpile.gold) || 0;
    if (availableGold < bribeCost) {
      return { ok: false, reason: 'insufficient_gold', available: availableGold, required: bribeCost };
    }

    const prevFactionId = target.factionId;
    spyFaction.stockpile.gold = availableGold - bribeCost;
    target.factionId = spy.factionId;
    target.targetUnitId = null;
    target.targetBuildingId = null;
    target.action = 'idle';
    spy.spyCooldownUntilTick = nowTick + SPY_COOLDOWN_BRIBE;

    pushFloatingEvent(state, {
      type: 'spy_bribe',
      x: Number.isFinite(target.x) ? target.x : spy.x,
      y: Number.isFinite(target.y) ? target.y : spy.y,
      text: `Bribed ${target.typeId || 'unit'} (-${bribeCost}g)`,
      color: '#a855f7',
    });

    pushChronicleEvent(state, {
      type: 'spy_bribe',
      spyId: spy.id,
      factionId: spy.factionId,
      targetUnitId: target.id,
      prevFactionId,
      cost: bribeCost,
      text: `Spy #${spy.id} bribed enemy ${target.typeId || 'unit'} for ${bribeCost} gold.`,
    });

    return {
      ok: true,
      action: 'bribe',
      targetId: target.id,
      cost: bribeCost,
      newFactionId: spy.factionId,
      cooldownUntilTick: spy.spyCooldownUntilTick,
    };
  }

  if (action === 'steal_tech') {
    let enemyFaction = findFaction(state, targetId);
    let resolvedEntityPos = null;
    if (!enemyFaction || enemyFaction.id === spy.factionId) {
      const targetBuilding = (Array.isArray(state.civBuildings) ? state.civBuildings : []).find(
        (b) => b && b.id === targetId && b.factionId !== spy.factionId,
      );
      const targetUnit = units.find((u) => u && u.id === targetId && u.factionId !== spy.factionId);
      const resolvedFactionId = targetBuilding?.factionId ?? targetUnit?.factionId ?? null;
      if (resolvedFactionId != null) {
        enemyFaction = findFaction(state, resolvedFactionId);
        if (targetBuilding) {
          resolvedEntityPos = {
            x: (Number(targetBuilding.x) || 0) + (Number(targetBuilding.w) || 1) * 0.5,
            y: (Number(targetBuilding.y) || 0) + (Number(targetBuilding.h) || 1) * 0.5,
          };
        } else if (targetUnit && Number.isFinite(targetUnit.x) && Number.isFinite(targetUnit.y)) {
          resolvedEntityPos = { x: targetUnit.x, y: targetUnit.y };
        }
      }
    }

    if (!enemyFaction || enemyFaction.id === spy.factionId) {
      return { ok: false, reason: 'target_faction_not_found' };
    }
    if (!areFactionsHostile(state, spy.factionId, enemyFaction.id)) {
      return { ok: false, reason: 'not_hostile' };
    }
    if (!ignoreRange && Number.isFinite(spy.x) && Number.isFinite(spy.y)) {
      let inRange = false;
      if (resolvedEntityPos) {
        inRange = Math.hypot(resolvedEntityPos.x - spy.x, resolvedEntityPos.y - spy.y) <= SPY_ACTION_RANGE;
      } else {
        const bldgs = Array.isArray(state.civBuildings) ? state.civBuildings : [];
        for (let i = 0; i < bldgs.length; i++) {
          const b = bldgs[i];
          if (!b || b.factionId !== enemyFaction.id || (Number(b.hp) || 0) <= 0) continue;
          const bx = (Number(b.x) || 0) + (Number(b.w) || 1) * 0.5;
          const by = (Number(b.y) || 0) + (Number(b.h) || 1) * 0.5;
          if (Math.hypot(bx - spy.x, by - spy.y) <= SPY_ACTION_RANGE) {
            inRange = true;
            break;
          }
        }
        if (!inRange) {
          for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (!u || u.factionId !== enemyFaction.id || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
            if (Math.hypot((Number(u.x) || 0) - spy.x, (Number(u.y) || 0) - spy.y) <= SPY_ACTION_RANGE) {
              inRange = true;
              break;
            }
          }
        }
        if (!inRange && Number.isFinite(enemyFaction.capitalX) && Number.isFinite(enemyFaction.capitalY)) {
          inRange = Math.hypot(enemyFaction.capitalX - spy.x, enemyFaction.capitalY - spy.y) <= SPY_ACTION_RANGE;
        }
      }
      if (!inRange) {
        return { ok: false, reason: 'out_of_range' };
      }
    }

    if (!Array.isArray(spyFaction.unlockedTechs)) spyFaction.unlockedTechs = [];
    const enemyTechs = Array.isArray(enemyFaction.unlockedTechs) ? enemyFaction.unlockedTechs : [];
    const stealable = enemyTechs.find((t) => t && !spyFaction.unlockedTechs.includes(t)) || null;

    spy.spyCooldownUntilTick = nowTick + SPY_COOLDOWN_STEAL_TECH;

    if (stealable) {
      spyFaction.unlockedTechs.push(stealable);
      pushFloatingEvent(state, {
        type: 'spy_steal_tech',
        x: Number.isFinite(spy.x) ? spy.x : 0,
        y: Number.isFinite(spy.y) ? spy.y : 0,
        text: `Tech Stolen: ${stealable}`,
        color: '#38bdf8',
      });
      pushChronicleEvent(state, {
        type: 'spy_steal_tech',
        spyId: spy.id,
        factionId: spy.factionId,
        targetFactionId: enemyFaction.id,
        stolenTechId: stealable,
        text: `Spy #${spy.id} stole technology '${stealable}' from ${enemyFaction.name || enemyFaction.id}.`,
      });
      return {
        ok: true,
        action: 'steal_tech',
        targetFactionId: enemyFaction.id,
        stolenTechId: stealable,
        scienceBoost: 0,
        cooldownUntilTick: spy.spyCooldownUntilTick,
      };
    }

    spyFaction.stockpile.science = (Number(spyFaction.stockpile.science) || 0) + STEAL_TECH_FALLBACK_SCIENCE;
    pushFloatingEvent(state, {
      type: 'spy_steal_tech',
      x: Number.isFinite(spy.x) ? spy.x : 0,
      y: Number.isFinite(spy.y) ? spy.y : 0,
      text: `Intel Gathered: +${STEAL_TECH_FALLBACK_SCIENCE} Science`,
      color: '#38bdf8',
    });
    pushChronicleEvent(state, {
      type: 'spy_steal_tech',
      spyId: spy.id,
      factionId: spy.factionId,
      targetFactionId: enemyFaction.id,
      stolenTechId: null,
      scienceBoost: STEAL_TECH_FALLBACK_SCIENCE,
      text: `Spy #${spy.id} gathered +${STEAL_TECH_FALLBACK_SCIENCE} science intel from ${enemyFaction.name || enemyFaction.id}.`,
    });

    return {
      ok: true,
      action: 'steal_tech',
      targetFactionId: enemyFaction.id,
      stolenTechId: null,
      scienceBoost: STEAL_TECH_FALLBACK_SCIENCE,
      cooldownUntilTick: spy.spyCooldownUntilTick,
    };
  }

  return { ok: false, reason: 'invalid_spy_action' };
}

/**
 * Enable or disable a bilateral trade pact between `factionA` and `factionB`.
 * Activating a trade pact requires `'peace'` or `'alliance'`.
 *
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @param {boolean} active
 * @returns {{ ok: boolean, tradePact?: boolean, state?: string, reason?: string }}
 */
export function toggleTradePact(state, factionA, factionB, active) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  if (factionA == null || factionB == null || factionA === factionB) {
    return { ok: false, reason: 'invalid_factions' };
  }

  const rec = ensurePairRecord(state, factionA, factionB);
  if (!rec) return { ok: false, reason: 'invalid_factions' };

  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  const wantActive = Boolean(active);
  if (wantActive && rec.state !== 'peace' && rec.state !== 'alliance') {
    return {
      ok: false,
      reason: 'requires_peace_or_alliance',
      state: rec.state,
      tradePact: false,
    };
  }

  rec.tradePact = wantActive;
  rec.lastChangedTick = nowTick;

  const fa = findFaction(state, factionA);
  const fb = findFaction(state, factionB);
  const nameA = fa?.name || `Faction ${factionA}`;
  const nameB = fb?.name || `Faction ${factionB}`;

  pushFloatingEvent(state, {
    type: 'trade_pact',
    x: Number.isFinite(fa?.capitalX) ? fa.capitalX : 0,
    y: Number.isFinite(fa?.capitalY) ? fa.capitalY : 0,
    text: wantActive ? `Trade Pact Signed: ${nameB}` : `Trade Pact Ended: ${nameB}`,
    color: wantActive ? '#f59e0b' : '#94a3b8',
  });

  pushChronicleEvent(state, {
    type: 'trade_pact_toggled',
    factionA,
    factionB,
    tradePact: wantActive,
    text: wantActive
      ? `${nameA} and ${nameB} signed a bilateral Trade Pact.`
      : `${nameA} and ${nameB} ended their Trade Pact.`,
  });

  return { ok: true, tradePact: rec.tradePact, state: rec.state };
}

/**
 * Estimate transit & road connectivity between two factions for trade-pact scaling.
 *
 * @param {object} state
 * @param {object} fa
 * @param {object} fb
 * @returns {{ connectedVehicles: number, corridorInfraRatio: number, multiplier: number }}
 */
function measureBilateralTransitLink(state, fa, fb) {
  const width = Number(state?.map?.width) || 0;
  const height = Number(state?.map?.height) || 0;
  const tiles = state?.map?.tiles;
  const territory = Array.isArray(state?.civTerritory) ? state.civTerritory : null;

  let corridorInfraRatio = 0;
  if (
    width > 0 &&
    height > 0 &&
    Array.isArray(tiles) &&
    Number.isFinite(fa?.capitalX) &&
    Number.isFinite(fa?.capitalY) &&
    Number.isFinite(fb?.capitalX) &&
    Number.isFinite(fb?.capitalY)
  ) {
    const steps = Math.max(
      1,
      Math.min(
        48,
        Math.round(Math.hypot(fb.capitalX - fa.capitalX, fb.capitalY - fa.capitalY)),
      ),
    );
    let infraHits = 0;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const tx = Math.max(0, Math.min(width - 1, Math.round(fa.capitalX + (fb.capitalX - fa.capitalX) * t)));
      const ty = Math.max(0, Math.min(height - 1, Math.round(fa.capitalY + (fb.capitalY - fa.capitalY) * t)));
      const tile = tiles[ty * width + tx];
      if (tile && (tile.road || tile.rail || tile.highway)) {
        infraHits++;
      }
    }
    corridorInfraRatio = infraHits / (steps + 1);
  }

  let connectedVehicles = 0;
  const stations = Array.isArray(state?.stations) ? state.stations : [];
  const vehicles = Array.isArray(state?.vehicles) ? state.vehicles : [];

  if (stations.length >= 2 && vehicles.length > 0) {
    const stationFaction = new Map();
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      if (!st || st.id == null) continue;
      const sx = Math.round(Number(st.x) || 0);
      const sy = Math.round(Number(st.y) || 0);
      let owner = 0;
      if (territory && width > 0 && sx >= 0 && sy >= 0 && sx < width && sy < height) {
        owner = territory[sy * width + sx] || 0;
      }
      if (!owner && Number.isFinite(fa?.capitalX) && Number.isFinite(fb?.capitalX)) {
        const dA = Math.hypot(sx - fa.capitalX, sy - fa.capitalY);
        const dB = Math.hypot(sx - fb.capitalX, sy - fb.capitalY);
        if (dA <= 16 && dA < dB) owner = fa.id;
        else if (dB <= 16 && dB < dA) owner = fb.id;
      }
      if (owner) stationFaction.set(st.id, owner);
    }

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v || !Array.isArray(v.orders) || v.orders.length < 2) continue;
      let touchesA = false;
      let touchesB = false;
      for (let k = 0; k < v.orders.length; k++) {
        const stId = v.orders[k]?.stationId ?? v.orders[k]?.targetId;
        const owner = stationFaction.get(stId);
        if (owner === fa.id) touchesA = true;
        else if (owner === fb.id) touchesB = true;
      }
      if (touchesA && touchesB) connectedVehicles++;
    }
  }

  // Include Layer 2 splineNet road/rail segments & active unified vehicles
  const splineSegs = state?.splineNet?.segments;
  if (Array.isArray(splineSegs) && splineSegs.length > 0) {
    corridorInfraRatio = Math.min(1, corridorInfraRatio + Math.min(0.5, splineSegs.length * 0.05));
  }
  const splineVehs = state?.splineNet?.vehicles;
  if (Array.isArray(splineVehs)) {
    for (let i = 0; i < splineVehs.length; i++) {
      const sv = splineVehs[i];
      if (!sv) continue;
      if (sv.factionId === fa.id || sv.factionId === fb.id) {
        connectedVehicles++;
      }
    }
  }

  const multiplier = 1 + corridorInfraRatio * 1.5 + Math.min(5, connectedVehicles) * 0.5;
  return { connectedVehicles, corridorInfraRatio, multiplier };
}

/**
 * Periodic diplomacy tick (runs every 60 ticks).
 * Awards bilateral gold & science income for active trade pacts, scaled by
 * alliance bonus, average era, and cross-border road/rail/transit links.
 *
 * @param {object} state
 * @returns {{ processed: boolean, payouts: Array<object> }}
 */
export function tickCivDiplomacy(state) {
  if (!state || typeof state !== 'object') return { processed: false, payouts: [] };
  const tick = Number.isFinite(state.tick) ? state.tick : 0;
  if (tick % TRADE_TICK_INTERVAL !== 0) {
    return { processed: false, payouts: [] };
  }

  const diplo = initCivDiplomacy(state);
  const payouts = [];

  for (const key of Object.keys(diplo)) {
    const rec = diplo[key];
    if (!rec || !rec.tradePact) continue;
    if (rec.state !== 'peace' && rec.state !== 'alliance') {
      rec.tradePact = false;
      continue;
    }

    const fa = findFaction(state, rec.factionA);
    const fb = findFaction(state, rec.factionB);
    if (!fa || !fb) continue;

    const hasAliveEntity = (fid) => {
      const bldgs = Array.isArray(state.civBuildings) ? state.civBuildings : [];
      for (let i = 0; i < bldgs.length; i++) {
        if (bldgs[i] && bldgs[i].factionId === fid && (Number(bldgs[i].hp) || 0) > 0) return true;
      }
      const uList = Array.isArray(state.civUnits) ? state.civUnits : [];
      for (let i = 0; i < uList.length; i++) {
        if (uList[i] && uList[i].factionId === fid && uList[i].action !== 'dead' && (Number(uList[i].hp) || 0) > 0) return true;
      }
      return false;
    };
    if (!hasAliveEntity(fa.id) || !hasAliveEntity(fb.id)) {
      rec.tradePact = false;
      continue;
    }

    const link = measureBilateralTransitLink(state, fa, fb);
    const avgEra = ((Number(fa.eraIndex) || 0) + (Number(fb.eraIndex) || 0)) / 2;
    const allianceBonus = rec.state === 'alliance' ? 1.35 : 1.0;

    const goldGain = Math.max(4, Math.round((8 + avgEra * 4) * link.multiplier * allianceBonus));
    const scienceGain = Math.max(2, Math.round((3 + avgEra * 2) * link.multiplier * allianceBonus));

    if (!fa.stockpile || typeof fa.stockpile !== 'object') fa.stockpile = {};
    if (!fb.stockpile || typeof fb.stockpile !== 'object') fb.stockpile = {};

    fa.stockpile.gold = (Number(fa.stockpile.gold) || 0) + goldGain;
    fa.stockpile.science = (Number(fa.stockpile.science) || 0) + scienceGain;
    fb.stockpile.gold = (Number(fb.stockpile.gold) || 0) + goldGain;
    fb.stockpile.science = (Number(fb.stockpile.science) || 0) + scienceGain;

    rec.totalTradeGold = (Number(rec.totalTradeGold) || 0) + goldGain;
    rec.totalTradeScience = (Number(rec.totalTradeScience) || 0) + scienceGain;

    if (state.civStats && typeof state.civStats === 'object') {
      state.civStats.tradeGoldEarned = (Number(state.civStats.tradeGoldEarned) || 0) + goldGain;
    }

    if (fa.isPlayer || fb.isPlayer) {
      const player = fa.isPlayer ? fa : fb;
      pushFloatingEvent(state, {
        type: 'trade_income',
        x: Number.isFinite(player.capitalX) ? player.capitalX : 0,
        y: Number.isFinite(player.capitalY) ? player.capitalY : 0,
        text: `+${goldGain}g +${scienceGain}sci Trade`,
        color: '#fbbf24',
      });
    }

    payouts.push({
      key,
      factionA: fa.id,
      factionB: fb.id,
      goldGain,
      scienceGain,
      multiplier: Number(link.multiplier.toFixed(2)),
      connectedVehicles: link.connectedVehicles,
    });
  }

  return { processed: true, payouts };
}
