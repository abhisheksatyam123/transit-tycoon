/** Build grid with its spline buttons and the campaign category tabs. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import {
  CAMPAIGN_BUILD_TABS,
  ERA_BY_ID,
  EXTRA_BUILDING_IDS,
  HUD_BUILDINGS,
  TECH_BY_ID,
} from '../data.js';
import {
  campaignBuildCategoryFor,
  canAfford,
  formatCostCompact,
  getBuildingTrainNames,
  isBuildingDefWonder,
} from '../format.js';
import { campaignBuildingIconSvg } from '../icons.js';

export function createBuildPalette(ctx, { getUnifiedTab, startBuild }) {
  const { rtsController, splineBuildTool, onToolClear, onToolbarRefresh } = ctx;

  let activeCampaignBuildTab = 'shelters';

  const buildGrid = document.createElement('div');
  buildGrid.className = 'civ-cmd-grid';

  const makeSplineBtn = (kind, label, tip) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-cmd-btn';
    btn.dataset.splineKind = kind;
    btn.title = tip;
    const nameEl = document.createElement('span');
    nameEl.className = 'civ-cmd-name';
    nameEl.textContent = label;
    const costEl = document.createElement('span');
    costEl.className = 'civ-cmd-cost';
    costEl.textContent = 'Free-Form';
    btn.append(nameEl, costEl);
    btn.addEventListener('click', () => {
      onToolClear?.();
      rtsController?.setPendingBuild?.(null);
      const curBridge = typeof splineBuildTool?.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
      if (splineBuildTool?.isArmed?.() && splineBuildTool.getKind?.() === kind && !curBridge) {
        splineBuildTool.disarm();
      } else {
        splineBuildTool?.arm?.(kind);
      }
      playCivSfx('select');
      ctx.refresh();
      onToolbarRefresh?.();
    });
    return btn;
  };
  const splineRoadBtn = makeSplineBtn('road', 'Spline Road', 'Draw smooth free-form curved roads (Shift for elevated bridge, Right-click/Esc to finish)');
  const splineRailBtn = makeSplineBtn('rail', 'Spline Rail', 'Draw smooth free-form curved railways (Shift for elevated viaduct, Right-click/Esc to finish)');
  buildGrid.append(splineRoadBtn, splineRailBtn);

  /** @type {Map<string, HTMLButtonElement>} */
  const buildBtns = new Map();

  for (let i = 0; i < HUD_BUILDINGS.length; i++) {
    const b = HUD_BUILDINGS[i];
    const isWonder = isBuildingDefWonder(b);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isWonder ? 'civ-cmd-btn is-wonder-btn' : 'civ-cmd-btn';
    btn.dataset.buildingId = b.id;
    if (isWonder) btn.dataset.wonder = 'true';
    const trains = getBuildingTrainNames(b);
    const trainsNote = trains.length ? ` • Trains: ${trains.join(', ')}` : '';
    const wonderNote = isWonder
      ? ` • 🏛️ Wonder${Number(b.wonderPoints) > 0 ? ` (+${b.wonderPoints} WP)` : ''}${b.wonderBonus ? `: ${b.wonderBonus}` : ''}`
      : '';
    btn.title = `${b.name}${wonderNote}${trainsNote} — ${b.desc}`;

    const headRow = document.createElement('span');
    headRow.className = 'civ-cmd-head';
    if (isWonder) {
      const wb = document.createElement('span');
      wb.className = 'civ-hud-badge is-wonder';
      wb.textContent = Number(b.wonderPoints) > 0 ? `🏛️ +${b.wonderPoints}` : '🏛️';
      headRow.appendChild(wb);
    }
    const nameEl = document.createElement('span');
    nameEl.className = 'civ-cmd-name';
    nameEl.textContent = b.name;
    headRow.appendChild(nameEl);

    const costEl = document.createElement('span');
    costEl.className = 'civ-cmd-cost';
    costEl.textContent = formatCostCompact(b.cost);
    // Campaign build tile: category tab + drawn icon on top (icon only
    // rendered visually inside the campaign split layout; see CSS).
    const campCat = campaignBuildCategoryFor(b);
    btn.dataset.campaignCategory = campCat;
    const iconEl = document.createElement('span');
    iconEl.className = 'civ-campaign-build-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.innerHTML = campaignBuildingIconSvg(campCat);
    btn.append(iconEl, headRow, costEl);
    btn.addEventListener('click', () => {
      startBuild(b.id);
    });
    buildGrid.appendChild(btn);
    buildBtns.set(b.id, btn);
  }
  // Campaign build grid is a fixed 4x3 tile layout: dim recessed empty
  // slots pad the era/tab building tiles out to twelve (a pool of 12 is
  // created here and ctx.refresh() shows only as many as the 4x3 grid needs,
  // based on the currently visible building buttons). The slots are
  // display:none outside campaign mode (see civRts.css), so the sandbox
  // build palette is unchanged.
  /** @type {HTMLElement[]} */
  const buildEmptySlots = [];
  for (let i = 0; i < 12; i++) {
    const slot = document.createElement('div');
    slot.className = 'civ-campaign-build-empty civ-build-empty-slot';
    slot.dataset.emptySlot = String(i);
    slot.setAttribute('aria-hidden', 'true');
    slot.hidden = true;
    buildGrid.appendChild(slot);
    buildEmptySlots.push(slot);
  }
  // Campaign bottom-right build menu: category tabs across the top. These
  // filter the same building buttons by campaignBuildCategoryFor(); the row
  // is only displayed in campaign mode (see CSS) and empty tabs are hidden
  // by ctx.refresh() whenever the active lists change.
  const campaignBuildTabs = document.createElement('div');
  campaignBuildTabs.className = 'civ-campaign-build-tabs';
  campaignBuildTabs.setAttribute('role', 'tablist');
  campaignBuildTabs.setAttribute('aria-label', 'Build categories');
  /** @type {Map<string, HTMLButtonElement>} */
  const campaignBuildTabBtns = new Map();
  function setCampaignBuildTab(tabId) {
    activeCampaignBuildTab = tabId;
    for (const [id, btn] of campaignBuildTabBtns.entries()) {
      const on = id === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    ctx.refresh();
  }
  for (let i = 0; i < CAMPAIGN_BUILD_TABS.length; i++) {
    const td = CAMPAIGN_BUILD_TABS[i];
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.role = 'tab';
    tb.className = td.id === activeCampaignBuildTab ? 'civ-campaign-build-tab is-active' : 'civ-campaign-build-tab';
    tb.dataset.campaignBuildTab = td.id;
    tb.setAttribute('aria-selected', td.id === activeCampaignBuildTab ? 'true' : 'false');
    tb.textContent = td.label;
    tb.addEventListener('click', () => {
      playCivSfx('select');
      setCampaignBuildTab(td.id);
    });
    campaignBuildTabs.appendChild(tb);
    campaignBuildTabBtns.set(td.id, tb);
  }

  function update({
    inCampaign, eraIdx, stockpile, unlockedSet, pendingBuild, armedSplineKind, armedSplineBridge,
  }) {
    const activeUnifiedTab = getUnifiedTab();
    splineRoadBtn.classList.toggle('is-active', armedSplineKind === 'road' && !armedSplineBridge);
    splineRailBtn.classList.toggle('is-active', armedSplineKind === 'rail' && !armedSplineBridge);

    // Spline road/rail quick buttons in buildGrid
    const showTransitInGrid = activeUnifiedTab === 'all' || activeUnifiedTab === 'transit';
    splineRoadBtn.hidden = !showTransitInGrid;
    splineRailBtn.hidden = !showTransitInGrid;
    if (inCampaign) {
      splineRoadBtn.hidden = true;
      splineRailBtn.hidden = true;
    }
    if (inCampaign) {
      // Hide campaign build tabs with no era-available buildings, and fall
      // back to the first non-empty tab when the active one empties out.
      const campCounts = {};
      for (let i = 0; i < HUD_BUILDINGS.length; i++) {
        const b = HUD_BUILDINGS[i];
        if (eraIdx < (ERA_BY_ID[b.eraId]?.index ?? 0)) continue;
        const cat = campaignBuildCategoryFor(b);
        campCounts[cat] = (campCounts[cat] || 0) + 1;
      }
      if (!campCounts[activeCampaignBuildTab]) {
        const firstNonEmpty = CAMPAIGN_BUILD_TABS.find((t) => campCounts[t.id] > 0);
        if (firstNonEmpty) activeCampaignBuildTab = firstNonEmpty.id;
      }
      for (const [tabId, tabBtn] of campaignBuildTabBtns.entries()) {
        tabBtn.hidden = !campCounts[tabId];
        const on = tabId === activeCampaignBuildTab;
        tabBtn.classList.toggle('is-active', on);
        tabBtn.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }
    for (let i = 0; i < HUD_BUILDINGS.length; i++) {
      const b = HUD_BUILDINGS[i];
      const btn = buildBtns.get(b.id);
      if (!btn) continue;
      const reqEraIdx = ERA_BY_ID[b.eraId]?.index ?? 0;
      const eraOk = eraIdx >= reqEraIdx;
      const techOk = !b.techReq || unlockedSet.has(b.techReq);
      const affordOk = canAfford(stockpile, b.cost);
      const isWonder = isBuildingDefWonder(b);
      let tabOk = true;
      if (inCampaign) {
        const campCat = btn.dataset.campaignCategory || campaignBuildCategoryFor(b);
        tabOk = campCat === activeCampaignBuildTab;
      } else if (activeUnifiedTab === 'transit') tabOk = false;
      else if (activeUnifiedTab === 'wonders') tabOk = isWonder;
      else if (activeUnifiedTab === 'civ') tabOk = !isWonder;
      if (inCampaign) {
        btn.hidden = !tabOk || !eraOk;
      } else if (EXTRA_BUILDING_IDS.has(b.id)) {
        btn.hidden = !tabOk || !(eraOk && techOk);
      } else {
        btn.hidden = !tabOk;
      }
      const reqEraName = ERA_BY_ID[b.eraId]?.name || b.eraId;
      const reqTechName = b.techReq ? (TECH_BY_ID[b.techReq]?.name || b.techReq) : null;
      const trains = getBuildingTrainNames(b);
      const trainsNote = trains.length ? ` • Trains: ${trains.join(', ')}` : '';
      const wonderNote = isWonder
        ? ` • 🏛️ Wonder${Number(b.wonderPoints) > 0 ? ` (+${b.wonderPoints} WP)` : ''}${b.wonderBonus ? `: ${b.wonderBonus}` : ''}`
        : '';
      if (!eraOk) {
        btn.title = `${b.name}${wonderNote}${trainsNote} — Locked: Requires ${reqEraName}${reqTechName ? ` & Tech: ${reqTechName} attack attack` : ''}`;
      } else if (!techOk) {
        btn.title = `${b.name}${wonderNote}${trainsNote} — Locked: Research ${reqTechName}`;
      } else {
        btn.title = `${b.name}${wonderNote}${trainsNote} — ${b.desc}`;
      }
      btn.disabled = !(eraOk && techOk && affordOk);
      btn.classList.toggle('active', pendingBuild === b.id);
    }
    if (inCampaign) {
      // Pad the fixed 4x3 campaign build grid with dim recessed empty
      // slots up to twelve tiles (see buildEmptySlots creation above).
      let visibleBuildCount = 0;
      for (const btn of buildBtns.values()) {
        if (!btn.hidden) visibleBuildCount++;
      }
      const emptyNeeded = Math.max(0, 12 - visibleBuildCount);
      for (let i = 0; i < buildEmptySlots.length; i++) {
        buildEmptySlots[i].hidden = i >= emptyNeeded;
      }
    }
  }

  return {
    tabs: campaignBuildTabs,
    grid: buildGrid,
    setCampaignTab: setCampaignBuildTab,
    update,
  };
}
