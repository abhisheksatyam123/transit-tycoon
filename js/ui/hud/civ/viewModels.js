/** Pure view models read from the sim state. No DOM. */

import { CIV_TECHS } from '../../../config/civRtsEras.js';
import { BUILDING_BY_ID, PLAYER_FACTION_ID, UNIT_BY_ID } from './data.js';
import { isMilitaryUnit } from './format.js';

export function findBestEnemyTarget(state, originX, originY, { preferPriorityBuilding = false } = {}) {
  const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];

  if (preferPriorityBuilding) {
    let bestPriority = null;
    let bestPriorityDist = Infinity;
    let bestAnyBld = null;
    let bestAnyBldDist = Infinity;
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (!b || b.factionId === PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
      const d = Math.hypot((b.x || 0) - originX, (b.y || 0) - originY);
      const bDef = BUILDING_BY_ID[b.typeId];
      const isPriority = b.typeId === 'civic_center'
        || Boolean(bDef?.isWonder || bDef?.category === 'wonder' || String(b.typeId || '').startsWith('wonder_'));
      if (isPriority && d < bestPriorityDist) {
        bestPriorityDist = d;
        bestPriority = b;
      }
      if (d < bestAnyBldDist) {
        bestAnyBldDist = d;
        bestAnyBld = b;
      }
    }
    const chosenBld = bestPriority || bestAnyBld;
    if (chosenBld) {
      return {
        x: Math.round(Number(chosenBld.x) || 0),
        y: Math.round(Number(chosenBld.y) || 0),
        label: BUILDING_BY_ID[chosenBld.typeId]?.name || chosenBld.typeId,
      };
    }
  }

  let bestUnit = null;
  let bestUnitDist = Infinity;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId === PLAYER_FACTION_ID || u.action === 'dead') continue;
    const d = Math.hypot((u.x || 0) - originX, (u.y || 0) - originY);
    if (d < bestUnitDist) {
      bestUnitDist = d;
      bestUnit = u;
    }
  }

  let bestBld = null;
  let bestBldDist = Infinity;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || b.factionId === PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
    const d = Math.hypot((b.x || 0) - originX, (b.y || 0) - originY);
    if (d < bestBldDist) {
      bestBldDist = d;
      bestBld = b;
    }
  }

  if (bestUnit && (!bestBld || bestUnitDist <= bestBldDist)) {
    return {
      x: Math.round(Number(bestUnit.x) || 0),
      y: Math.round(Number(bestUnit.y) || 0),
      label: UNIT_BY_ID[bestUnit.typeId]?.name || bestUnit.typeId,
    };
  }
  if (bestBld) {
    return {
      x: Math.round(Number(bestBld.x) || 0),
      y: Math.round(Number(bestBld.y) || 0),
      label: BUILDING_BY_ID[bestBld.typeId]?.name || bestBld.typeId,
    };
  }
  return null;
}

export function readDiplomacyRelation(state, rival) {
  const rid = rival?.id;
  const diplo = state?.civDiplomacy;
  const keyA = `${PLAYER_FACTION_ID}:${rid}`;
  const keyB = `${rid}:${PLAYER_FACTION_ID}`;
  const keyMinMax = PLAYER_FACTION_ID < rid ? keyA : keyB;

  let status = 'neutral';
  let tradePact = false;
  let score = Number(
    diplo?.scores?.[keyMinMax] ??
    diplo?.scores?.[keyA] ??
    diplo?.scores?.[rid] ??
    0,
  ) || 0;

  const rec =
    diplo?.relations?.[keyMinMax] ??
    diplo?.relations?.[keyA] ??
    diplo?.relations?.[keyB] ??
    diplo?.[keyMinMax] ??
    diplo?.[keyA] ??
    diplo?.[rid] ??
    rival?.diplomacy?.[PLAYER_FACTION_ID] ??
    null;

  if (typeof rec === 'string') {
    status = rec;
  } else if (rec && typeof rec === 'object') {
    status = String(rec.state ?? rec.status ?? rec.relation ?? 'neutral');
    tradePact = Boolean(rec.tradePact ?? rec.trade ?? false);
    const recScore = Number(rec.score ?? rec.relationScore ?? rec.trust);
    if (Number.isFinite(recScore)) score = recScore;
  }

  let normalized = status.toLowerCase();
  if (normalized === 'ally') normalized = 'alliance';
  if (diplo?.tradePacts) {
    if (diplo.tradePacts instanceof Set) {
      if (diplo.tradePacts.has(keyMinMax) || diplo.tradePacts.has(keyA) || diplo.tradePacts.has(rid)) tradePact = true;
    } else if (typeof diplo.tradePacts === 'object') {
      if (diplo.tradePacts[keyMinMax] || diplo.tradePacts[keyA] || diplo.tradePacts[rid]) tradePact = true;
    }
  }

  const safeStatus = ['war', 'neutral', 'peace', 'alliance'].includes(normalized) ? normalized : 'neutral';
  return { status: safeStatus, tradePact, score: Math.round(score) };
}

/** Compute live progress (0..100) for the 4 Civ+RTS Victory Paths. */
export function computeVictoryPaths(state, faction) {
  const vic = state?.civVictory || {};
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);

  // 1. Singularity Core
  let singPct = Number(vic.singularityPct ?? vic.progress?.singularity);
  let singSub = 'Research Singularity Core & complete Singularity Core Site';
  if (!Number.isFinite(singPct)) {
    const hasTech = unlockedSet.has('singularity_core');
    const site = buildings.find((b) => b && b.factionId === PLAYER_FACTION_ID && b.typeId === 'singularity_core_site');
    if (site && site.completed) {
      singPct = 100;
      singSub = 'Singularity Core online!';
    } else if (site) {
      const work = Number(BUILDING_BY_ID.singularity_core_site?.buildWork) || 1200;
      const bPct = Math.min(100, Math.round(((Number(site.buildProgress) || 0) / Math.max(1, work)) * 100));
      singPct = Math.min(99, 50 + Math.round(bPct * 0.5));
      singSub = `Core site constructing (${bPct}%)`;
    } else if (hasTech) {
      singPct = 50;
      singSub = 'Tech unlocked — construct Singularity Core Site';
    } else {
      singPct = Math.min(45, Math.round((unlockedSet.size / Math.max(1, CIV_TECHS.length)) * 45));
      singSub = `${unlockedSet.size}/${CIV_TECHS.length} techs unlocked`;
    }
  }

  // 2. Military Conquest
  let conqPct = Number(vic.conquestPct ?? vic.progress?.conquest);
  let conqSub = 'Defeat all rival Civic Centers';
  if (!Number.isFinite(conqPct)) {
    const rivals = factions.filter((f) => {
      if (!f || f.id === PLAYER_FACTION_ID || f.isPlayer) return false;
      const diploInfo = getDiplomacyInfo(state, f.id);
      return diploInfo.status !== 'alliance';
    });
    if (rivals.length === 0) {
      conqPct = 0;
      conqSub = 'No active rival civilizations';
    } else {
      let defeated = 0;
      for (let i = 0; i < rivals.length; i++) {
        const rid = rivals[i].id;
        const aliveCC = buildings.some(
          (b) => b && b.factionId === rid && b.typeId === 'civic_center' && (b.hp === undefined || b.hp > 0),
        );
        if (!aliveCC) defeated++;
      }
      conqPct = Math.round((defeated / rivals.length) * 100);
      conqSub = `${defeated} / ${rivals.length} rival capitals defeated`;
    }
  }

  // 3. 65% Territory Domination
  let terrPct = Number(vic.territoryPct ?? vic.progress?.territory);
  let terrSub = 'Control 65% of map territory';
  if (!Number.isFinite(terrPct)) {
    const owners = state?.civTerritory?.owners;
    if (owners && typeof owners.length === 'number' && owners.length > 0) {
      let playerTiles = 0;
      for (let i = 0; i < owners.length; i++) {
        if (owners[i] === PLAYER_FACTION_ID) playerTiles++;
      }
      const share = (playerTiles / owners.length) * 100;
      terrPct = Math.min(100, Math.round((share / 65) * 100));
      terrSub = `${share.toFixed(1)}% / 65.0% territory owned`;
    } else {
      terrPct = 0;
      terrSub = '0.0% / 65.0% territory owned';
    }
  }

  // 4. Economic / Transit Dominance
  let econPct = Number(vic.economicPct ?? vic.progress?.economic);
  let econSub = 'Reach 5000 Gold + 50 Transit Deliveries (or 3000 Science + Era 6)';
  if (!Number.isFinite(econPct)) {
    const sp = faction?.stockpile || {};
    const gold = Number(sp.gold) || 0;
    const science = Number(sp.science) || 0;
    const deliveries = Number(state?.civStats?.transitDeliveries) || 0;
    const eraIndex = Number(faction?.eraIndex) || 0;
    const tradeScore = (Math.min(1, gold / 5000) + Math.min(1, deliveries / 50)) * 50;
    const sciScore = (Math.min(1, science / 3000) + Math.min(1, eraIndex / 6)) * 50;
    econPct = Math.min(100, Math.round(Math.max(tradeScore, sciScore)));
    econSub = `Deliveries: ${deliveries}/50 • Gold: ${Math.floor(gold)}/5000`;
  }

  const winnerId = vic.winnerFactionId ?? vic.winner ?? null;
  const winnerFaction = winnerId != null ? factions.find((f) => f && f.id === winnerId) : null;
  const winnerName = vic.winnerName || winnerFaction?.name || (winnerId != null ? `Faction #${winnerId}` : null);
  const victoryType = vic.victoryType || vic.type || vic.path || null;

  // 5. Wonder Victory (wonderPoints / wonderTarget)
  const rawWonderTarget = Number(vic.wonderTarget ?? vic.progress?.wonderTarget ?? vic.factions?.[PLAYER_FACTION_ID]?.wonderTarget);
  const wonderTarget = Number.isFinite(rawWonderTarget) && rawWonderTarget > 0 ? rawWonderTarget : 6;
  let wonderPoints = Number(vic.wonderPoints ?? vic.progress?.wonderPoints ?? vic.factions?.[PLAYER_FACTION_ID]?.wonderPoints);
  if (!Number.isFinite(wonderPoints)) {
    wonderPoints = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== PLAYER_FACTION_ID || !b.completed) continue;
      if (b.hp !== undefined && b.hp <= 0) continue;
      const bDef = BUILDING_BY_ID[b.typeId];
      if (bDef?.isWonder || bDef?.category === 'wonder' || String(b.typeId || '').startsWith('wonder_')) {
        wonderPoints += Number(bDef?.wonderPoints) || 1;
      }
    }
  }
  const explicitWonderPct = Number(vic.wonderPct ?? vic.progress?.wonder);
  const wonderPct = Number.isFinite(explicitWonderPct)
    ? explicitWonderPct
    : Math.min(100, Math.round((wonderPoints / Math.max(1, wonderTarget)) * 100));
  const wonderSub = wonderPoints >= wonderTarget
    ? `${wonderPoints} / ${wonderTarget} Wonder Points — Wonder Victory ready!`
    : `${wonderPoints} / ${wonderTarget} Wonder Points built`;

  return {
    winnerId,
    winnerName,
    victoryType,
    paths: [
      { id: 'wonder', name: '🏛️ Wonder Victory', pct: Math.max(0, Math.min(100, Math.round(wonderPct))), sub: wonderSub },
      { id: 'singularity', name: 'Singularity Core', pct: Math.max(0, Math.min(100, Math.round(singPct))), sub: singSub },
      { id: 'conquest', name: 'Military Conquest', pct: Math.max(0, Math.min(100, Math.round(conqPct))), sub: conqSub },
      { id: 'territory', name: '65% Territory Domination', pct: Math.max(0, Math.min(100, Math.round(terrPct))), sub: terrSub },
      { id: 'economic', name: 'Economic & Transit Dominance', pct: Math.max(0, Math.min(100, Math.round(econPct))), sub: econSub },
    ],
  };
}

/** Center the renderer camera on a map tile `(x, y)`. */

/** Fleet, unit and military counters shown in the top bar and the build header. */
export function countFleetAndUnits(state) {
  // Unified fleet & unit counters (SplineNet + legacy vehicles + CivRTS units)
  const splineVehs = Array.isArray(state?.splineNet?.vehicles) ? state.splineNet.vehicles : [];
  const tileVehs = Array.isArray(state?.vehicles) ? state.vehicles : [];
  let activeTrains = 0;
  let activeRoadVehs = 0;
  let activePlanes = 0;
  let activeShips = 0;
  for (let i = 0; i < splineVehs.length; i++) {
    const sv = splineVehs[i];
    if (!sv) continue;
    if (sv.kind === 'air' || sv.vehicleType === 'plane' || sv.vehicleType === 'cargo_plane') activePlanes++;
    else if (sv.kind === 'naval' || sv.kind === 'water' || sv.vehicleType === 'ship' || sv.vehicleType === 'cargo_ship') activeShips++;
    else if (sv.kind === 'rail' || sv.vehicleType === 'train') activeTrains++;
    else activeRoadVehs++;
  }
  for (let i = 0; i < tileVehs.length; i++) {
    const tv = tileVehs[i];
    if (!tv) continue;
    if (tv.type === 'air') activePlanes++;
    else if (tv.type === 'water') activeShips++;
    else if (tv.type === 'rail') activeTrains++;
    else if (tv.type === 'road') activeRoadVehs++;
  }
  const unifiedCrafts = Array.isArray(state?.civRts?.unifiedCrafts) ? state.civRts.unifiedCrafts : [];
  for (let i = 0; i < unifiedCrafts.length; i++) {
    const c = unifiedCrafts[i];
    if (!c) continue;
    if (c.domain === 'air' || c.craftType === 'cargo_plane' || c.craftType === 'fighter_jet') activePlanes++;
    else activeShips++;
  }

  // 3. Idle Villager button & Live Battle Strength Tracker
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  let idleCount = 0;
  let playerChariots = 0;
  let playerUnits = 0;
  let playerVillagers = 0;
  let playerSoldiers = 0;
  /** @type {Map<number, number>} */
  const milByFaction = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead') continue;
    const uDef = UNIT_BY_ID[u.typeId];
    const uRole = u.role || uDef?.role;
    const uClass = u.unitClass || uDef?.unitClass;
    const uAnim = u.animProfile || uDef?.animProfile;
    if (uRole === 'air_ai' || uClass === 'air' || uAnim === 'aircraft' || uAnim === 'bomber') {
      activePlanes++;
    } else if (uRole === 'naval' || uClass === 'naval' || uAnim === 'naval_oar' || uAnim === 'naval_sail' || uAnim === 'naval_steel') {
      activeShips++;
    }
    if (u.factionId === PLAYER_FACTION_ID) {
      playerUnits++;
      if (uRole === 'civilian') playerVillagers++;
      else playerSoldiers++;
      if (u.typeId === 'war_chariot' || u.animProfile === 'chariot') {
        playerChariots++;
      }
      if (u.typeId === 'villager' && u.action === 'idle') {
        idleCount++;
      }
    }
    if (isMilitaryUnit(u)) {
      const fid = Number(u.factionId) || 0;
      milByFaction.set(fid, (milByFaction.get(fid) || 0) + 1);
    }
  }

  return {
    activeTrains, activeRoadVehs, activePlanes, activeShips,
    idleCount, playerChariots, playerUnits, playerVillagers, playerSoldiers, milByFaction,
  };
}

export function nearestPlayerVillager(state, tx, ty) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId !== PLAYER_FACTION_ID || u.typeId !== 'villager' || u.action === 'dead') continue;
    const d = Math.hypot(u.x - tx, u.y - ty) + (u.action === 'idle' ? 0 : 1000);
    if (d < bestScore) { bestScore = d; best = u; }
  }
  return best;
}

/**
 * Campaign: a selection placed directly on state (state.civSelectedUnitIds or
 * unit.selected), which drives the campaign selection panel without the RTS controller.
 */
export function harvestCampaignSelection(state) {
  const pfId = (Array.isArray(state.civFactions)
    ? state.civFactions.find((f) => f && f.isPlayer)?.id
    : undefined) ?? PLAYER_FACTION_ID;
  const aliveById = new Map();
  const stateUnits = Array.isArray(state.civUnits) ? state.civUnits : [];
  for (let i = 0; i < stateUnits.length; i++) {
    const u = stateUnits[i];
    if (!u || u.action === 'dead') continue;
    if (u.factionId === pfId || u.factionId === PLAYER_FACTION_ID) aliveById.set(u.id, u);
  }
  const seen = new Set();
  const harvested = [];
  const pushAlive = (id) => {
    if (seen.has(id) || !aliveById.has(id)) return;
    seen.add(id);
    harvested.push(id);
  };
  if (Array.isArray(state.civSelectedUnitIds)) {
    for (let i = 0; i < state.civSelectedUnitIds.length; i++) pushAlive(state.civSelectedUnitIds[i]);
  }
  for (let i = 0; i < stateUnits.length; i++) {
    const u = stateUnits[i];
    if (u && u.selected) pushAlive(u.id);
  }
    return harvested;
}
