/**
 * Pure Civ+RTS live battle analytics and war telemetry simulation module.
 *
 * Tracks per-faction kills, deaths, damage dealt, healing done, attrition blocked
 * by supply wagons, Civic Centers captured, and kills broken down by unit class.
 *
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

/**
 * Ensure `byFaction[factionId]` exists on `warStats` with all telemetry counters.
 * @param {object} warStats
 * @param {string|number} factionId
 * @returns {{
 *   kills: number,
 *   deaths: number,
 *   damageDealt: number,
 *   healingDone: number,
 *   attritionBlocked: number,
 *   buildingsCaptured: number,
 *   killsByClass: Record<string, number>
 * }}
 */
function ensureFactionStats(warStats, factionId) {
  const key = String(factionId);
  let entry = warStats.byFaction[key];
  if (!entry || typeof entry !== 'object') {
    entry = {
      kills: 0,
      deaths: 0,
      damageDealt: 0,
      healingDone: 0,
      attritionBlocked: 0,
      buildingsCaptured: 0,
      killsByClass: {},
    };
    warStats.byFaction[key] = entry;
  } else if (!entry.killsByClass || typeof entry.killsByClass !== 'object') {
    entry.killsByClass = {};
  }
  return entry;
}

/**
 * Idempotently initialize and return `state.civRts.warStats`.
 *
 * @param {object} state
 * @returns {{ byFaction: Record<string, {
 *   kills: number,
 *   deaths: number,
 *   damageDealt: number,
 *   healingDone: number,
 *   attritionBlocked: number,
 *   buildingsCaptured: number,
 *   killsByClass: Record<string, number>
 * }> }}
 */
export function ensureWarStats(state) {
  if (!state || typeof state !== 'object') {
    return { byFaction: {} };
  }
  if (!state.civRts || typeof state.civRts !== 'object') {
    state.civRts = {};
  }
  if (!state.civRts.warStats || typeof state.civRts.warStats !== 'object') {
    state.civRts.warStats = { byFaction: {} };
  }
  if (!state.civRts.warStats.byFaction || typeof state.civRts.warStats.byFaction !== 'object') {
    state.civRts.warStats.byFaction = {};
  }
  return state.civRts.warStats;
}

/**
 * Record combat damage dealt (and optional kill/death + victim class breakdown).
 *
 * @param {object} state
 * @param {string|number|null|undefined} attackerFactionId
 * @param {string|number|null|undefined} victimFactionId
 * @param {number} amount
 * @param {boolean} [isKill=false]
 * @param {string} [victimClass='unknown']
 */
export function recordWarDamage(
  state,
  attackerFactionId,
  victimFactionId,
  amount,
  isKill = false,
  victimClass = 'unknown',
) {
  if (!state || typeof state !== 'object') return;
  const warStats = ensureWarStats(state);
  const dmg = Number.isFinite(amount) && amount > 0 ? amount : 0;

  if (attackerFactionId != null) {
    const atk = ensureFactionStats(warStats, attackerFactionId);
    atk.damageDealt += dmg;
    if (isKill) {
      atk.kills += 1;
      const cls = victimClass || 'unknown';
      atk.killsByClass[cls] = (atk.killsByClass[cls] || 0) + 1;
    }
  }

  if (isKill && victimFactionId != null) {
    const vic = ensureFactionStats(warStats, victimFactionId);
    vic.deaths += 1;
  }
}

/**
 * Record healing performed for a faction (e.g. Monk healing aura or Versailles wagon healing).
 *
 * @param {object} state
 * @param {string|number|null|undefined} factionId
 * @param {number} amount
 */
export function recordWarHeal(state, factionId, amount) {
  if (!state || typeof state !== 'object' || factionId == null) return;
  const heal = Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (heal <= 0) return;

  const warStats = ensureWarStats(state);
  const entry = ensureFactionStats(warStats, factionId);
  entry.healingDone += heal;
}

/**
 * Record attrition events blocked for a faction (e.g. by Supply Wagons in enemy/neutral territory).
 *
 * @param {object} state
 * @param {string|number|null|undefined} factionId
 * @param {number} [count=1]
 */
export function recordWarAttritionBlocked(state, factionId, count = 1) {
  if (!state || typeof state !== 'object' || factionId == null) return;
  const n = Number.isFinite(count) && count > 0 ? count : 0;
  if (n <= 0) return;

  const warStats = ensureWarStats(state);
  const entry = ensureFactionStats(warStats, factionId);
  entry.attritionBlocked += n;
}

/**
 * Record a Civic Center capture for `capturerFactionId`.
 *
 * @param {object} state
 * @param {string|number|null|undefined} capturerFactionId
 */
export function recordCityCapture(state, capturerFactionId) {
  if (!state || typeof state !== 'object' || capturerFactionId == null) return;
  const warStats = ensureWarStats(state);
  const entry = ensureFactionStats(warStats, capturerFactionId);
  entry.buildingsCaptured += 1;
}

/**
 * Return a clean, sorted summary of per-faction war telemetry for the HUD.
 * Sorted by `kills` descending, then `damageDealt` descending.
 *
 * @param {object} state
 * @returns {Array<{
 *   factionId: string,
 *   name: string,
 *   isPlayer: boolean,
 *   kills: number,
 *   deaths: number,
 *   kdRatio: number,
 *   damageDealt: number,
 *   healingDone: number,
 *   attritionBlocked: number,
 *   buildingsCaptured: number,
 *   killsByClass: Record<string, number>
 * }>}
 */
export function getWarStatsSnapshot(state) {
  const warStats = ensureWarStats(state);
  const factionMeta = new Map();
  if (Array.isArray(state?.civFactions)) {
    for (let i = 0; i < state.civFactions.length; i++) {
      const f = state.civFactions[i];
      if (f && f.id != null) {
        factionMeta.set(String(f.id), f);
      }
    }
  }

  const rows = [];
  const keys = Object.keys(warStats.byFaction);
  for (let i = 0; i < keys.length; i++) {
    const factionId = keys[i];
    const s = warStats.byFaction[factionId];
    if (!s) continue;
    const meta = factionMeta.get(factionId);
    const kills = Number(s.kills) || 0;
    const deaths = Number(s.deaths) || 0;
    rows.push({
      factionId,
      name: meta?.name ?? `Faction ${factionId}`,
      isPlayer: Boolean(meta?.isPlayer),
      kills,
      deaths,
      kdRatio: deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills,
      damageDealt: Math.round(Number(s.damageDealt) || 0),
      healingDone: Math.round((Number(s.healingDone) || 0) * 10) / 10,
      attritionBlocked: Number(s.attritionBlocked) || 0,
      buildingsCaptured: Number(s.buildingsCaptured) || 0,
      killsByClass: { ...(s.killsByClass || {}) },
    });
  }

  rows.sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
    return a.factionId.localeCompare(b.factionId);
  });

  return rows;
}
