/** Lazy-loaded sim modules (war stats, victory) and the snapshots read through them. No DOM. */

import { PLAYER_FACTION_ID } from './data.js';
import { formatVictoryDuration, getFactionBadgeMeta } from './format.js';

export let warStatsModPromise = null;
export let warStatsMod = null;
export function ensureWarStatsModule(onReady) {
  if (warStatsMod) return;
  if (!warStatsModPromise) {
    warStatsModPromise = import('../../../simulation/civ/combat/civWarStats.js')
      .then((m) => {
        warStatsMod = m;
        if (typeof onReady === 'function') onReady();
        return m;
      })
      .catch(() => null);
  }
}

export function readWarStatsFallback(state) {
  const raw = state?.civWarStats;
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const byId = raw?.factions || raw?.byFaction || raw || {};
  const list = [];
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f) continue;
    const rec = byId[f.id] || byId[String(f.id)] || {};
    list.push({
      factionId: f.id,
      name: f.name || (f.id === PLAYER_FACTION_ID ? 'Player' : `Faction #${f.id}`),
      color: getFactionBadgeMeta(f.id, f.color).color,
      kills: Number(rec.kills) || 0,
      deaths: Number(rec.deaths) || 0,
      damageDealt: Number(rec.damageDealt) || 0,
      healingDone: Number(rec.healingDone) || 0,
      attritionBlocked: Number(rec.attritionBlocked) || 0,
      buildingsCaptured: Number(rec.buildingsCaptured) || 0,
      killsByClass: rec.killsByClass && typeof rec.killsByClass === 'object' ? rec.killsByClass : {},
    });
  }
  return { factions: list };
}

export let civVictoryModPromise = null;
export let civVictoryMod = null;
export function ensureCivVictoryModule(onReady) {
  if (civVictoryMod) return;
  if (!civVictoryModPromise) {
    civVictoryModPromise = import('../../../simulation/civ/ai/civVictory.js')
      .then((m) => {
        civVictoryMod = m;
        if (typeof onReady === 'function') onReady();
        return m;
      })
      .catch(() => null);
  }
}

export function readObjectivesSnapshot(state) {
  if (civVictoryMod && typeof civVictoryMod.getCivScenarioObjectives === 'function') {
    try {
      const res = civVictoryMod.getCivScenarioObjectives(state);
      if (Array.isArray(res)) return { objectives: res };
      if (res && Array.isArray(res.objectives)) return res;
    } catch (_) {
      // fall back below
    }
  }
  const evalData = civVictoryMod && typeof civVictoryMod.evaluateCivVictory === 'function'
    ? civVictoryMod.evaluateCivVictory(state)
    : null;
  const presetId = state?.skirmishPresetId || state?.settings?.skirmishPresetId || null;
  const custom = Array.isArray(state?.civObjectives) ? state.civObjectives : null;
  if (custom && custom.length > 0) {
    return { presetId, objectives: custom };
  }
  const singPct = Math.round(Number(evalData?.singularityPct) || 0);
  const conqPct = Math.round(Number(evalData?.conquestPct) || 0);
  const terrPct = Math.round(Number(evalData?.territoryPct) || 0);
  const econPct = Math.round(Number(evalData?.economicPct) || 0);
  const wondPts = Number(evalData?.wonderPoints) || 0;
  const wondTarget = Number(evalData?.wonderTarget) || 8;
  const wondPct = Math.round(Number(evalData?.wonderPct) || Math.min(100, (wondPts / Math.max(1, wondTarget)) * 100));
  return {
    presetId,
    objectives: [
      { id: 'conquest', title: 'Conquest Victory', description: 'Eliminate all rival Civic Centers and military units', pct: conqPct, done: conqPct >= 100 },
      { id: 'wonder', title: 'Wonder Victory', description: `Accumulate ${wondTarget} Wonder Points`, progress: wondPts, target: wondTarget, pct: wondPct, done: wondPct >= 100 },
      { id: 'territory', title: 'Territory Victory', description: 'Control 65% of claimable territory', pct: terrPct, done: terrPct >= 100 },
      { id: 'economic', title: 'Economic Hegemony', description: 'Reach 5,000 Gold & 50 Deliveries (or 3,000 Science in Era 7)', pct: econPct, done: econPct >= 100 },
      { id: 'singularity', title: 'Singularity Victory', description: 'Reach Singularity Age & complete Singularity Core', pct: singPct, done: singPct >= 100 },
    ],
  };
}

export function readVictorySummarySnapshot(state) {
  if (civVictoryMod && typeof civVictoryMod.getCivVictorySummary === 'function') {
    try {
      const res = civVictoryMod.getCivVictorySummary(state);
      if (res && typeof res === 'object') return res;
    } catch (_) {
      // fall back below
    }
  }
  const v = state?.civVictory || null;
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const war = warStatsMod && typeof warStatsMod.getWarStatsSnapshot === 'function'
    ? warStatsMod.getWarStatsSnapshot(state)
    : readWarStatsFallback(state);
  const warFactions = Array.isArray(war?.factions) ? war.factions : [];
  const winnerFaction = v
    ? factions.find((f) => f && f.id === v.winnerFactionId) || null
    : null;
  const ticks = Number(v?.tick ?? state?.tick) || 0;
  return {
    over: Boolean(v),
    winnerFactionId: v?.winnerFactionId ?? null,
    winnerName: winnerFaction?.name || (v?.winnerFactionId === PLAYER_FACTION_ID ? 'Player' : v?.winnerFactionId != null ? `Faction #${v.winnerFactionId}` : null),
    winnerColor: winnerFaction?.color || '#fde047',
    victoryType: v?.victoryType || null,
    summary: v?.summary || '',
    tick: ticks,
    durationText: formatVictoryDuration(ticks),
    factions: warFactions.map((f) => {
      const kills = Number(f.kills) || 0;
      const deaths = Number(f.deaths) || 0;
      return {
        factionId: f.factionId,
        name: f.name,
        color: f.color,
        kills,
        deaths,
        kd: deaths > 0 ? (kills / deaths).toFixed(2) : kills > 0 ? `${kills}.00` : '0.00',
        damageDealt: Number(f.damageDealt) || 0,
        healingDone: Number(f.healingDone) || 0,
        interceptions: Number(f.interceptions ?? f.attritionBlocked) || 0,
        captures: Number(f.captures ?? f.buildingsCaptured) || 0,
      };
    }),
  };
}
