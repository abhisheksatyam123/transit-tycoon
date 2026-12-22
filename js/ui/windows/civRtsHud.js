/**
 * Civilization + RTS HUD, Command Bar, Live Unit Inspector,
 * 8-Era Industrial Tech Tree Modal, and Diplomacy & Victory Modal.
 *
 * Pure UI module (named exports only).
 */

import { createCivMinimap } from './civMinimap.js';
import { closeCivModelViewer, isCivModelViewerOpen, openCivModelViewer } from './civModelViewer.js';
import { createBuildPanel } from '../hud/civ/build/buildPanel.js';
import { createCampaignOrders } from '../hud/civ/campaignOrders.js';
import { createChronicle } from '../hud/civ/chronicle.js';
import { createCommandBar } from '../hud/civ/commandBar.js';
import { createHudContext } from '../hud/civ/context.js';
import { HUD_BUILDING_BY_ID, PLAYER_FACTION_ID } from '../hud/civ/data.js';
import { createHeadlessHud } from '../hud/civ/headless.js';
import { createDiplomacyModal } from '../hud/civ/modals/diplomacy.js';
import { createObjectivesModal } from '../hud/civ/modals/objectives.js';
import { createSkirmishModal } from '../hud/civ/modals/skirmish.js';
import { createTechTreeModal } from '../hud/civ/modals/techTree.js';
import { createVictorySummaryModal } from '../hud/civ/modals/victorySummary.js';
import { createWarStatsModal } from '../hud/civ/modals/warStats.js';
import { createCampaignUnitHeader } from '../hud/civ/selection/campaignUnitHeader.js';
import { createControlGroups } from '../hud/civ/selection/controlGroups.js';
import { createFormationStance } from '../hud/civ/selection/formationStance.js';
import { createNodeInspectors } from '../hud/civ/selection/nodeInspectors.js';
import { createSelectionPanel } from '../hud/civ/selection/selectionPanel.js';
import { createSelectionSection } from '../hud/civ/selection/selectionSection.js';
import { createSfxPlayer } from '../hud/civ/sfx.js';
import { createStartBuild } from '../hud/civ/startBuild.js';
import { createTopBar } from '../hud/civ/topBar.js';
import { countFleetAndUnits } from '../hud/civ/viewModels.js';

/**
 * Create the Civilization + RTS HUD overlay, command bar, live inspector,
 * Industrial Tech Tree modal, and Diplomacy & Victory modal.
 *

 * @param {{
 *   game: any,
 *   renderer: any,
 *   rtsController: any,
 *   container?: HTMLElement | null,
 * }} opts
 */

export function createCivRtsHud({ game, renderer, rtsController, splineBuildTool, container, onToolClear, onToolbarRefresh } = {}) {
  const ctx = createHudContext({ game, renderer, rtsController, splineBuildTool, onToolClear, onToolbarRefresh });
  ctx.refresh = update;
  // Campaign split panels: active build-menu tab, plus a selection harvested
  // from state.civSelectedUnitIds / unit.selected flags (the campaign
  // verification path sets those directly, bypassing the RTS controller).
  let campaignExternalSelIds = [];
  const { getPlayerFaction } = ctx;
  const playNewSfx = createSfxPlayer(ctx);
  const startBuild = createStartBuild(ctx);

  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) return createHeadlessHud(ctx, playNewSfx, startBuild);

  // ---- Root Container ----
  const root = document.createElement('div');
  root.className = 'civ-rts-hud';
  root.hidden = true;
  const chronicle = createChronicle(ctx);
  const { button: chronicleBtn, popover: chroniclePopover } = chronicle;
  const topBar = createTopBar(ctx, { chronicleButton: chronicleBtn });
  const topbar = topBar.el;

  const buildPanel = createBuildPanel(ctx, { startBuild });
  const { el: buildSection, setCampaignBuildTab } = buildPanel;
  ctx.buildingLookup = HUD_BUILDING_BY_ID;

  const controlGroups = createControlGroups(ctx);
  const { el: selSection, body: selBody } = createSelectionSection(ctx, { cgStrip: controlGroups.el });

  const commandBar = createCommandBar({ buildSection, selSection });
  const cmdbar = commandBar.el;

  const orders = createCampaignOrders(ctx);
  const {
    el: armCatcher, arm: armCampaignOrder, disarm: disarmCampaignOrder, issue: issueCampaignCivOrder,
  } = orders;

  const techModal = ctx.modals.add('tech', createTechTreeModal(ctx)).el;
  const diploModal = ctx.modals.add('diplomacy', createDiplomacyModal(ctx)).el;
  const warStatsModal = ctx.modals.add('warStats', createWarStatsModal(ctx)).el;
  const skirmishModal = ctx.modals.add('skirmish', createSkirmishModal(ctx)).el;
  const objectivesModal = ctx.modals.add('objectives', createObjectivesModal(ctx)).el;
  const victorySummaryModal = ctx.modals.add('victory', createVictorySummaryModal(ctx)).el;
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (orders.getArmed()) {
        e.preventDefault();
        e.stopPropagation();
        disarmCampaignOrder();
      } else if (isCivModelViewerOpen()) {
        e.preventDefault();
        e.stopPropagation();
        closeCivModelViewer();
      } else if (chronicle.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        chronicle.close();
      } else if (ctx.modals.victory.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.victory.close();
      } else if (ctx.modals.objectives.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.objectives.close();
      } else if (ctx.modals.skirmish.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.skirmish.close();
      } else if (ctx.modals.warStats.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.warStats.close();
      } else if (ctx.modals.diplomacy.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.diplomacy.close();
      } else if (ctx.modals.tech.isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        ctx.modals.tech.close();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  const hasNativeMinimap = typeof document !== 'undefined' && typeof document.getElementById === 'function' && Boolean(document.getElementById('minimap-wrap'));
  let minimapDock = null;
  if (!hasNativeMinimap) {
    minimapDock = document.createElement('div');
    minimapDock.className = 'civ-minimap-dock';
    ctx.minimap = createCivMinimap(minimapDock, ctx.game, renderer);
  }

  if (minimapDock) {
    root.append(topbar, chroniclePopover, minimapDock, cmdbar, armCatcher, techModal, diploModal, warStatsModal, skirmishModal, objectivesModal, victorySummaryModal);
  } else {
    root.append(topbar, chroniclePopover, cmdbar, armCatcher, techModal, diploModal, warStatsModal, skirmishModal, objectivesModal, victorySummaryModal);
  }
  if (container && typeof container.appendChild === 'function') {
    container.appendChild(root);
  }

  /** Render Formation (Line/Wedge/Box) & Stance (Aggressive/Defensive/Stand Ground) controls. */
  const appendFormationAndStanceControls = createFormationStance(ctx);
  const appendCampaignUnitSelectionHeader = createCampaignUnitHeader(ctx, { orders, setCampaignBuildTab });

  const { renderTreeInspector, renderResourceInspector } = createNodeInspectors(ctx, { selBody });

  const selectionPanel = createSelectionPanel(ctx, {
    selSection, selBody, orders, renderTreeInspector, renderResourceInspector,
    appendCampaignUnitSelectionHeader, appendFormationAndStanceControls,
  });

  function update() {
    const state = ctx.game?.state;
    const active = Boolean(state?.settings?.civRtsMode);
    const inCampaign = !!ctx.game?.state?.history10k?.enabled;
    root.hidden = !active;
    root.classList.toggle('is-campaign', inCampaign);
    // In the campaign the campaign HUD already shows resources/pop/military/era/research.
    topbar.hidden = inCampaign;
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.toggle('civ-rts-active', active);
    }

    if (!active) {
      if (ctx.modals.tech.isOpen()) ctx.modals.tech.close();
      if (ctx.modals.diplomacy.isOpen()) ctx.modals.diplomacy.close();
      if (ctx.modals.warStats.isOpen()) ctx.modals.warStats.close();
      if (ctx.modals.skirmish.isOpen()) ctx.modals.skirmish.close();
      if (ctx.modals.objectives.isOpen()) ctx.modals.objectives.close();
      if (ctx.modals.victory.isOpen()) ctx.modals.victory.close();
      if (chronicle.isOpen()) chronicle.close();
      closeCivModelViewer();
      return;
    }

    playNewSfx();
    // Campaign: harvest a selection placed directly on state
    // (state.civSelectedUnitIds / unit.selected) BEFORE the controller
    // sync overwrites it from its own internal list. When present it
    // drives the campaign selection panel (see renderSelectionPanel);
    // the controller sync is skipped so the harvested ids survive.
    campaignExternalSelIds = [];
    if (inCampaign && state) {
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
      campaignExternalSelIds = harvested;
    }
    if (campaignExternalSelIds.length === 0) {
      rtsController?.syncSelection?.();
    }

    const faction = getPlayerFaction();
    const stockpile = faction?.stockpile || {};

    const counts = countFleetAndUnits(state);
    const {
      activeTrains, activeRoadVehs, activePlanes, activeShips,
      playerChariots, playerUnits, playerVillagers, playerSoldiers,
    } = counts;
    topBar.update(state, faction, counts);

    const eraIdx = Number(faction?.eraIndex) || 0;
    const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);

    // 6. Build palette buttons & Unified Transit/Civ tab visibility
    const pendingBuild = rtsController?.getSelection?.()?.pendingBuildTypeId || null;
    const armedSplineKind = splineBuildTool?.isArmed?.() ? splineBuildTool.getKind?.() : null;
    const armedSplineBridge = Boolean(splineBuildTool?.isArmed?.() && typeof splineBuildTool.isBridge === 'function' && splineBuildTool.isBridge());
    buildPanel.update({
      inCampaign, eraIdx, stockpile, unlockedSet, pendingBuild, armedSplineKind, armedSplineBridge, counts,
    });

    commandBar.update({ inCampaign, eraIdx });

    // 7. Selection, Control Groups, Chronicle Ticker, Live Inspector & Train panel
    chronicle.render(state);
    controlGroups.update(state);
    selectionPanel.update(state, faction, campaignExternalSelIds);

    // 7b. Tactical Minimap
    ctx.minimap?.update?.(state);

    // 8. Auto-open Victory Summary once when match ends, and render open modals
    ctx.modals.victory.autoOpen(state);

    if (ctx.modals.tech.isOpen()) {
      ctx.modals.tech.render();
    }
    if (ctx.modals.diplomacy.isOpen()) {
      ctx.modals.diplomacy.render();
    }
    if (ctx.modals.warStats.isOpen()) {
      ctx.modals.warStats.render();
    }
    if (ctx.modals.objectives.isOpen()) {
      ctx.modals.objectives.render();
    }
    if (ctx.modals.victory.isOpen()) {
      ctx.modals.victory.render();
    }
  }

  function setGame(nextGame) {
    ctx.game = nextGame || null;
    ctx.idleCycleIndex = 0;
    ctx.modals.victory.resetAutoOpen();
    ctx.invalidateSelection();
    ctx.modals.tech.invalidate();
    ctx.modals.diplomacy.invalidate();
    ctx.modals.warStats.invalidate();
    ctx.modals.objectives.invalidate();
    ctx.modals.victory.invalidate();
    ctx.minimap?.setGame?.(ctx.game, renderer);
    ctx.refresh();
  }

  function destroy() {
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.remove('civ-rts-active');
    }
    selectionPanel.destroy();
    ctx.minimap?.destroy?.();
    closeCivModelViewer();
    window.removeEventListener('keydown', onKeyDown, true);
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  function openModelViewer() {
    openCivModelViewer(ctx.game);
  }

  return {
    el: root,
    update,
    setGame,
    startBuild,
    triggerUnifiedAction: buildPanel.triggerUnifiedAction,
    openModelViewer,
    setUnifiedTab: buildPanel.setUnifiedTab,
    getActiveUnifiedTab: buildPanel.getUnifiedTab,
    isTechTreeOpen: () => ctx.modals.tech.isOpen(),
    isDiplomacyOpen: () => ctx.modals.diplomacy.isOpen(),
    isSkirmishOpen: () => ctx.modals.skirmish.isOpen(),
    openTechTree: ctx.modals.tech.open,
    closeTechTree: ctx.modals.tech.close,
    toggleTechTree: ctx.modals.tech.toggle,
    openDiplomacy: ctx.modals.diplomacy.open,
    closeDiplomacy: ctx.modals.diplomacy.close,
    toggleDiplomacy: ctx.modals.diplomacy.toggle,
    openWarStats: ctx.modals.warStats.open,
    closeWarStats: ctx.modals.warStats.close,
    toggleWarStats: ctx.modals.warStats.toggle,
    openSkirmish: ctx.modals.skirmish.open,
    closeSkirmish: ctx.modals.skirmish.close,
    toggleSkirmish: ctx.modals.skirmish.toggle,
    openObjectives: ctx.modals.objectives.open,
    closeObjectives: ctx.modals.objectives.close,
    toggleObjectives: ctx.modals.objectives.toggle,
    openVictorySummary: ctx.modals.victory.open,
    closeVictorySummary: ctx.modals.victory.close,
    toggleVictorySummary: ctx.modals.victory.toggle,
    destroy,
  };
}
