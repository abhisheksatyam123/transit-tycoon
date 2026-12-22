/** Build section of the command bar: header, category tabs, action strip and build grid. */

import { createBuildPalette } from './buildPalette.js';
import { createUnifiedStrip } from './unifiedStrip.js';

export function createBuildPanel(ctx, { startBuild }) {
  const { rtsController, splineBuildTool } = ctx;

  const buildSection = document.createElement('div');
  buildSection.className = 'civ-cmd-section civ-cmd-build';

  const buildHeader = document.createElement('div');
  buildHeader.className = 'civ-cmd-header';
  const buildTitle = document.createElement('span');
  buildTitle.textContent = 'Unified Transit & Civ';

  const unifiedCounters = document.createElement('div');
  unifiedCounters.className = 'civ-unified-counters';
  const trainCountEl = document.createElement('span');
  trainCountEl.className = 'civ-unified-counter';
  trainCountEl.dataset.counter = 'trains';
  trainCountEl.textContent = '🚆 Trains: 0';
  const roadVehCountEl = document.createElement('span');
  roadVehCountEl.className = 'civ-unified-counter';
  roadVehCountEl.dataset.counter = 'road-vehicles';
  roadVehCountEl.textContent = '🚌 Bus/Truck/Car: 0';
  const planeCountEl = document.createElement('span');
  planeCountEl.className = 'civ-unified-counter';
  planeCountEl.dataset.counter = 'planes';
  planeCountEl.textContent = '✈️ Planes: 0';
  const shipCountEl = document.createElement('span');
  shipCountEl.className = 'civ-unified-counter';
  shipCountEl.dataset.counter = 'ships';
  shipCountEl.textContent = '🚢 Ships: 0';
  const unitCountEl = document.createElement('span');
  unitCountEl.className = 'civ-unified-counter';
  unitCountEl.dataset.counter = 'chariots-units';
  unitCountEl.textContent = '🛞 Chariots: 0 · ⚔️ Units: 0';
  unifiedCounters.append(trainCountEl, roadVehCountEl, planeCountEl, shipCountEl, unitCountEl);

  const cancelBuildBtn = document.createElement('button');
  cancelBuildBtn.type = 'button';
  cancelBuildBtn.className = 'civ-rts-btn';
  cancelBuildBtn.textContent = 'Cancel Build';
  cancelBuildBtn.hidden = true;
  cancelBuildBtn.addEventListener('click', () => {
    rtsController?.setPendingBuild?.(null);
    splineBuildTool?.disarm?.();
    ctx.refresh();
  });
  buildHeader.append(buildTitle, unifiedCounters, cancelBuildBtn);

  const strip = createUnifiedStrip(ctx);
  const palette = createBuildPalette(ctx, { getUnifiedTab: strip.getTab, startBuild });
  const { tabsBar: unifiedTabsBar, actionsRow: unifiedActionsRow } = strip;
  const { tabs: campaignBuildTabs, grid: buildGrid } = palette;

  buildSection.append(buildHeader, campaignBuildTabs, unifiedTabsBar, unifiedActionsRow, buildGrid);

  function update(view) {
    const {
      inCampaign, pendingBuild, armedSplineKind, counts,
    } = view;
    const {
      activeTrains, activeRoadVehs, activePlanes, activeShips,
      playerChariots, playerUnits, playerVillagers, playerSoldiers,
    } = counts;
    trainCountEl.textContent = `🚆 Trains: ${activeTrains}`;
    roadVehCountEl.textContent = `🚌 Bus/Truck/Car: ${activeRoadVehs}`;
    planeCountEl.textContent = `✈️ Planes: ${activePlanes}`;
    shipCountEl.textContent = `🚢 Ships: ${activeShips}`;
    unitCountEl.textContent = `🛞 Chariots: ${playerChariots} · ⚔️ Units: ${playerUnits}`;

    strip.update(view);
    palette.update(view);

    if (inCampaign) {
      buildTitle.textContent = 'Civilization';
      unitCountEl.textContent = `Villagers ${playerVillagers} · Soldiers ${playerSoldiers}`;
      for (const el of [trainCountEl, roadVehCountEl, planeCountEl, shipCountEl]) el.hidden = true;
    }
    cancelBuildBtn.hidden = !pendingBuild && !armedSplineKind;
  }

  return {
    el: buildSection,
    update,
    setUnifiedTab: strip.setTab,
    getUnifiedTab: strip.getTab,
    triggerUnifiedAction: strip.triggerAction,
    setCampaignBuildTab: palette.setCampaignTab,
  };
}
