/** Top bar: resources, era, clock, counters and the action buttons. */

import { playCivSfx } from '../../../audio/civSfx.js';
import { CIV_ERAS, CIV_RESOURCES } from '../../../config/civ/civRtsEras.js';
import { formatClockTime, getDayHour, getDayPhase } from '../../../simulation/world/dayCycle.js';
import { openCivModelViewer } from '../../windows/civ/civModelViewer.js';
import { focusCameraOnTile } from './camera.js';
import { PHASE_ICON, PHASE_LABEL, PLAYER_FACTION_ID, TECH_BY_ID } from './data.js';
import {
  canAfford,
  computePlayerPop,
  countUnlockedInEra,
  formatCostCompact,
  getFactionBadgeMeta,
} from './format.js';

export function createTopBar(ctx, { chronicleButton: chronicleBtn }) {
  const { renderer, rtsController, getPlayerFaction } = ctx;

  // ---- 1. Top Resource / Era / Day-Night Bar ----
  const topbar = document.createElement('div');
  topbar.className = 'civ-rts-topbar';

  const resGroup = document.createElement('div');
  resGroup.className = 'civ-rts-res-group';
  /** @type {Record<string, HTMLElement>} */
  const resValEls = {};
  for (let i = 0; i < CIV_RESOURCES.length; i++) {
    const res = CIV_RESOURCES[i];
    const pill = document.createElement('div');
    pill.className = 'civ-rts-pill';
    pill.title = res.name;
    pill.dataset.res = res.id;
    const ic = document.createElement('span');
    ic.className = 'civ-res-icon';
    ic.textContent = res.icon;
    const val = document.createElement('span');
    val.className = 'civ-res-val';
    val.textContent = '0';
    pill.append(ic, val);
    resGroup.appendChild(pill);
    resValEls[res.id] = val;
  }

  const sep1 = document.createElement('div');
  sep1.className = 'civ-rts-sep';

  const metaGroup = document.createElement('div');
  metaGroup.className = 'civ-rts-meta-group';

  const popPill = document.createElement('div');
  popPill.className = 'civ-rts-pill';
  popPill.title = 'Population / Capacity';
  popPill.textContent = '👥 0/15';

  const eraPill = document.createElement('div');
  eraPill.className = 'civ-rts-pill civ-era-pill';
  eraPill.title = 'Current Civilization Era';
  eraPill.textContent = 'Stone Age';

  const clockPill = document.createElement('div');
  clockPill.className = 'civ-rts-pill civ-clock-pill';
  clockPill.title = '24-Hour Day/Night Cycle';
  clockPill.textContent = '☀️ 07:00 Day';

  const transitPill = document.createElement('div');
  transitPill.className = 'civ-rts-pill civ-transit-pill';
  transitPill.title = 'Transit Boardings & Completed Transit Deliveries';
  transitPill.textContent = '🚌 0 • 📦 0';

  const fleetPill = document.createElement('div');
  fleetPill.className = 'civ-rts-pill civ-fleet-pill';
  fleetPill.dataset.control = 'unified-fleet-counters';
  fleetPill.title = 'Active Trains, Buses/Trucks/Cars, Planes, Ships, and Chariots/Units';
  fleetPill.textContent = '🚆 0 · 🚌 0 · ✈️ 0 · 🚢 0 · 🛞 0/0';

  const battlePill = document.createElement('div');
  battlePill.className = 'civ-rts-pill civ-battle-pill';
  battlePill.dataset.control = 'battle-tracker';
  battlePill.title = 'Live Battle Strength (Blue vs Red active military units)';
  battlePill.hidden = true;

  metaGroup.append(popPill, eraPill, clockPill, transitPill, fleetPill, battlePill);

  const sep2 = document.createElement('div');
  sep2.className = 'civ-rts-sep';

  const actGroup = document.createElement('div');
  actGroup.className = 'civ-rts-act-group';

  // Idle Villager focus button
  const idleBtn = document.createElement('button');
  idleBtn.type = 'button';
  idleBtn.className = 'civ-rts-btn civ-btn-idle';
  idleBtn.title = 'Select and focus next idle villager (.)';
  const idleLabel = document.createElement('span');
  idleLabel.textContent = 'Idle';
  const idleBadge = document.createElement('span');
  idleBadge.className = 'civ-rts-badge';
  idleBadge.textContent = '0';
  idleBtn.append(idleLabel, idleBadge);
  idleBtn.addEventListener('click', () => {
    if (typeof rtsController?.focusNextIdleVillager === 'function') {
      rtsController.focusNextIdleVillager();
      ctx.refresh();
      return;
    }
    const units = Array.isArray(ctx.game?.state?.civUnits) ? ctx.game.state.civUnits : [];
    const idleVillagers = units.filter(
      (u) => u && u.factionId === PLAYER_FACTION_ID && u.typeId === 'villager' && u.action === 'idle',
    );
    if (idleVillagers.length === 0) return;
    const target = idleVillagers[ctx.idleCycleIndex % idleVillagers.length];
    ctx.idleCycleIndex = (ctx.idleCycleIndex + 1) % idleVillagers.length;
    rtsController?.selectUnits?.([target.id]);
    focusCameraOnTile(ctx.game, renderer, target.x, target.y);
    ctx.refresh();
  });

  // Tech Tree button
  const techBtn = document.createElement('button');
  techBtn.type = 'button';
  techBtn.className = 'civ-rts-btn';
  techBtn.textContent = '🔬 Tech Tree';
  techBtn.title = 'Open the research tree';
  techBtn.addEventListener('click', () => {
    playCivSfx('select');
    ctx.modals.tech.toggle();
  });

  // Diplomacy & Tribute / Victory button
  const diploBtn = document.createElement('button');
  diploBtn.type = 'button';
  diploBtn.className = 'civ-rts-btn';
  diploBtn.dataset.action = 'diplomacy';
  diploBtn.textContent = '🤝 Diplomacy';
  diploBtn.title = 'Manage Diplomacy, Tributes, Trade Pacts, and Victory Paths';
  diploBtn.addEventListener('click', () => {
    playCivSfx('select');
    ctx.modals.diplomacy.toggle();
  });

  // Model Showcase / Codex button
  const modelsBtn = document.createElement('button');
  modelsBtn.type = 'button';
  modelsBtn.className = 'civ-rts-btn';
  modelsBtn.textContent = '🎨 Models';
  modelsBtn.title = 'Open Model Showcase & Animation Codex (Units, Buildings, Spline Vehicles)';
  modelsBtn.addEventListener('click', () => {
    playCivSfx('select');
    openCivModelViewer(ctx.game);
  });

  // Advance Era button
  const eraAdvBtn = document.createElement('button');
  eraAdvBtn.type = 'button';
  eraAdvBtn.className = 'civ-rts-btn civ-btn-brass';
  eraAdvBtn.textContent = '⬆️ Advance Era';
  eraAdvBtn.addEventListener('click', () => {
    if (!ctx.game) return;
    const fn = ctx.game.civAdvanceEra;
    if (typeof fn !== 'function') return;
    const res = fn.length >= 1 ? fn.call(ctx.game, PLAYER_FACTION_ID) : fn.call(ctx.game);
    if (res && res.ok !== false) {
      const idx = Number(res.eraIndex ?? getPlayerFaction()?.eraIndex) || 0;
      playCivSfx('era_up', { eraIndex: idx });
      ctx.modals.tech.invalidate();
      ctx.modals.diplomacy.invalidate();
    ctx.modals.warStats.invalidate();
      ctx.refresh();
    }
  });

  // 500 vs 500 Mass War Launch button
  const massWarBtn = document.createElement('button');
  massWarBtn.type = 'button';
  massWarBtn.className = 'civ-rts-btn civ-btn-war';
  massWarBtn.dataset.action = 'spawn-mass-war';
  massWarBtn.textContent = '⚔️ 500v500 War';
  massWarBtn.title = 'Launch a 500 vs 500 multi-era pitched battle';
  massWarBtn.addEventListener('click', () => {
    if (!ctx.game) return;
    if (typeof ctx.game.dispatch === 'function') {
      ctx.game.dispatch('civSpawnMassWar', { perSide: 500 });
    } else if (typeof ctx.game.civSpawnMassWar === 'function') {
      ctx.game.civSpawnMassWar({ perSide: 500 });
    } else {
      return;
    }
    playCivSfx('order');
    ctx.invalidateSelection();
    ctx.refresh();
  });

  // War Analytics & Battle Telemetry button
  const warStatsBtn = document.createElement('button');
  warStatsBtn.type = 'button';
  warStatsBtn.className = 'civ-rts-btn';
  warStatsBtn.dataset.action = 'war-stats';
  warStatsBtn.textContent = '📊 War Stats';
  warStatsBtn.title = 'Open Live War Analytics & Battle Telemetry';
  warStatsBtn.addEventListener('click', () => {
    playCivSfx('select');
    ctx.modals.warStats.toggle();
  });

  // Skirmish Map Preset Picker button
  const skirmishBtn = document.createElement('button');
  skirmishBtn.type = 'button';
  skirmishBtn.className = 'civ-rts-btn';
  skirmishBtn.dataset.action = 'skirmish';
  skirmishBtn.textContent = '🗺️ Skirmish';
  skirmishBtn.title = 'Choose and launch a Skirmish Map Preset';
  skirmishBtn.addEventListener('click', () => {
    playCivSfx('select');
    ctx.modals.skirmish.toggle();
  });

  // Objectives Tracker button
  const objectivesBtn = document.createElement('button');
  objectivesBtn.type = 'button';
  objectivesBtn.className = 'civ-rts-btn';
  objectivesBtn.dataset.action = 'objectives';
  objectivesBtn.textContent = '🎯 Objectives';
  objectivesBtn.title = 'View Scenario Objectives & Victory Progress';
  objectivesBtn.addEventListener('click', () => {
    playCivSfx('select');
    ctx.modals.objectives.toggle();
  });

  // Victory Summary button
  const summaryBtn = document.createElement('button');
  summaryBtn.type = 'button';
  summaryBtn.className = 'civ-rts-btn';
  summaryBtn.dataset.action = 'victory-summary';
  summaryBtn.textContent = '🏆 Summary';
  summaryBtn.title = 'Open Match Victory Summary & Faction Breakdown';
  summaryBtn.addEventListener('click', () => {
    playCivSfx('select');
    ctx.modals.victory.toggle();
  });

  actGroup.append(idleBtn, techBtn, diploBtn, modelsBtn, skirmishBtn, objectivesBtn, summaryBtn, chronicleBtn, massWarBtn, warStatsBtn, eraAdvBtn);
  topbar.append(resGroup, sep1, metaGroup, sep2, actGroup);

  function update(state, faction, counts) {
    const {
      activeTrains, activeRoadVehs, activePlanes, activeShips,
      playerChariots, playerUnits, idleCount, milByFaction,
    } = counts;
    const stockpile = faction?.stockpile || {};

    // 1. Update resource stockpile pills
    for (let i = 0; i < CIV_RESOURCES.length; i++) {
      const res = CIV_RESOURCES[i];
      const elVal = resValEls[res.id];
      if (elVal) {
        elVal.textContent = String(Math.floor(Number(stockpile[res.id]) || 0));
      }
    }

    // 2. Pop, Era, 24h Day/Night clock, Transit Riders
    const { pop, popCap } = computePlayerPop(state, faction);
    popPill.textContent = `👥 ${pop}/${popCap}`;

    const eraIdx = Number(faction?.eraIndex) || 0;
    const curEra = CIV_ERAS[eraIdx] || CIV_ERAS[0];
    eraPill.textContent = curEra.name;

    const hour = getDayHour(state);
    const phase = getDayPhase(state);
    clockPill.dataset.phase = phase;
    clockPill.textContent = `${PHASE_ICON[phase] || '☀️'} ${formatClockTime(hour)} ${PHASE_LABEL[phase] || ''}`;

    const riders = Number(state?.civStats?.transitBoardings) || 0;
    const deliveries = Number(state?.civStats?.transitDeliveries) || 0;
    transitPill.textContent = `🚌 ${riders} • 📦 ${deliveries}`;
    fleetPill.textContent = `🚆 ${activeTrains} · 🚌 ${activeRoadVehs} · ✈️ ${activePlanes} · 🚢 ${activeShips} · 🛞 ${playerChariots}/${playerUnits}`;

    const activeMilFactions = Array.from(milByFaction.entries()).filter(([, cnt]) => cnt > 0);
    if (activeMilFactions.length >= 2) {
      battlePill.hidden = false;
      if (activeMilFactions.length === 2) {
        const blueCount = milByFaction.get(PLAYER_FACTION_ID) || 0;
        const rival = activeMilFactions.find(([fid]) => fid !== PLAYER_FACTION_ID);
        const rivalMeta = getFactionBadgeMeta(rival?.[0] ?? 2);
        battlePill.textContent = `🔵 ${blueCount} vs ${rivalMeta.badge} ${rival?.[1] || 0}`;
      } else {
        battlePill.textContent = activeMilFactions
          .sort((a, b) => a[0] - b[0])
          .map(([fid, cnt]) => `${getFactionBadgeMeta(fid).badge} ${cnt}`)
          .join(' · ');
      }
    } else {
      battlePill.hidden = true;
    }
    idleBadge.textContent = String(idleCount);
    idleBtn.classList.toggle('has-idle', idleCount > 0);
    idleBtn.disabled = idleCount === 0;

    // 4. Tech Tree button active research label
    const activeRes = faction?.activeResearch || null;
    if (activeRes && activeRes.techId) {
      const pct = activeRes.required > 0
        ? Math.min(100, Math.round(((Number(activeRes.progress) || 0) / activeRes.required) * 100))
        : 0;
      const tName = TECH_BY_ID[activeRes.techId]?.name || activeRes.techId;
      techBtn.textContent = `🔬 ${tName} ${pct}%`;
    } else {
      techBtn.textContent = '🔬 Tech Tree';
    }

    // 5. Advance Era button
    const nextEra = CIV_ERAS[eraIdx + 1] || null;
    const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);
    if (!nextEra) {
      eraAdvBtn.textContent = '✨ Max Era';
      eraAdvBtn.disabled = true;
      eraAdvBtn.title = 'You have reached the AI & Singularity Age';
    } else {
      const reqTechCount = Number(nextEra.requiredTechs) || 0;
      const eraTechsDone = countUnlockedInEra(unlockedSet, curEra.id);
      const techsOk = eraTechsDone >= reqTechCount;
      const affordOk = canAfford(stockpile, nextEra.advanceCost);
      eraAdvBtn.textContent = `⬆️ ${nextEra.name}`;
      eraAdvBtn.disabled = !(techsOk && affordOk);
      eraAdvBtn.title = `Advance to ${nextEra.name} — Cost: ${formatCostCompact(nextEra.advanceCost)} (Era techs: ${eraTechsDone}/${reqTechCount})`;
    }
  }

  return { el: topbar, update };
}
