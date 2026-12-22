/** Unified Transit/Civ tabs and the direct action strip above the build grid. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { openCivModelViewer } from '../../../windows/civ/civModelViewer.js';
import {
  BUILDING_BY_ID,
  ERA_BY_ID,
  HUD_BUILDING_BY_ID,
  PLAYER_FACTION_ID,
  UNIT_BY_ID,
} from '../data.js';

export function createUnifiedStrip(ctx) {
  const { rtsController, splineBuildTool, onToolClear, onToolbarRefresh, getPlayerFaction } = ctx;

  // Unified Transit & Civ Tabs + Direct Action Strip
  let activeUnifiedTab = 'all';
  const unifiedTabsBar = document.createElement('div');
  unifiedTabsBar.className = 'civ-unified-tabs';
  unifiedTabsBar.setAttribute('role', 'tablist');

  const unifiedTabDefs = [
    { id: 'all', label: 'All' },
    { id: 'transit', label: 'Transit' },
    { id: 'civ', label: 'Civ & Military' },
    { id: 'wonders', label: 'Wonders & Tech' },
  ];
  /** @type {Map<string, HTMLButtonElement>} */
  const unifiedTabBtns = new Map();

  const unifiedActionsRow = document.createElement('div');
  unifiedActionsRow.className = 'civ-unified-actions';

  function setUnifiedTab(tabId) {
    activeUnifiedTab = tabId;
    for (const [id, btn] of unifiedTabBtns.entries()) {
      const on = id === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    ctx.refresh();
  }

  for (let i = 0; i < unifiedTabDefs.length; i++) {
    const td = unifiedTabDefs[i];
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.role = 'tab';
    tb.className = td.id === activeUnifiedTab ? 'civ-unified-tab is-active' : 'civ-unified-tab';
    tb.dataset.unifiedTab = td.id;
    tb.setAttribute('aria-selected', td.id === activeUnifiedTab ? 'true' : 'false');
    tb.textContent = td.label;
    tb.addEventListener('click', () => {
      playCivSfx('select');
      setUnifiedTab(td.id);
    });
    unifiedTabsBar.appendChild(tb);
    unifiedTabBtns.set(td.id, tb);
  }

  function spawnUnifiedSplineVehicle(kind, vehicleType, modelId, label, opts = {}) {
    const state = ctx.game?.state;
    if (!state) return;
    const segs = Array.isArray(state?.splineNet?.segments) ? state.splineNet.segments : [];
    const seg = segs.find((s) => s && s.kind === kind) || null;
    if (!seg) {
      // No matching spline road/rail built yet — arm the appropriate spline build tool
      rtsController?.setPendingBuild?.(null);
      splineBuildTool?.arm?.(kind);
      playCivSfx('select');
      ctx.refresh();
      return;
    }
    const eraIdx = Number(getPlayerFaction()?.eraIndex) || 0;
    const resolvedModelId = modelId || (kind === 'rail'
      ? (eraIdx <= 4 ? 'steam_train' : eraIdx === 5 ? 'diesel_train' : eraIdx === 6 ? 'bullet_train' : 'maglev_train')
      : (eraIdx <= 3 ? 'carriage' : eraIdx === 4 ? 'city_bus' : eraIdx === 5 ? 'articulated_bus' : 'auto_shuttle'));
    const spec = {
      kind,
      vehicleType,
      modelId: resolvedModelId,
      factionId: PLAYER_FACTION_ID,
      name: label,
      startNodeId: seg.fromNodeId ?? seg.a,
      destNodeId: seg.toNodeId ?? seg.b,
      cars: Number.isFinite(opts.cars) ? opts.cars : (kind === 'rail' ? 3 : 1),
      speed: Number.isFinite(opts.speed) ? opts.speed : (kind === 'rail' ? 0.16 : 0.13),
      capacity: Number.isFinite(opts.capacity) ? opts.capacity : (kind === 'rail' ? 48 : vehicleType === 'bus' ? 24 : vehicleType === 'truck' ? 16 : 4),
    };
    if (typeof ctx.game?.spawnUnifiedTransitVehicle === 'function') {
      ctx.game.spawnUnifiedTransitVehicle(spec);
    } else if (typeof ctx.game?.dispatch === 'function') {
      ctx.game.dispatch('spawnUnifiedTransitVehicle', spec);
    } else if (typeof ctx.game?.spawnSplineTrainOrBus === 'function') {
      ctx.game.spawnSplineTrainOrBus(spec);
    }
    playCivSfx('order');
    ctx.refresh();
  }

  function trainUnifiedCivUnit(candidateTypeIds, preferredBuildingIds, fallbackBuildId) {
    const state = ctx.game?.state;
    const faction = getPlayerFaction();
    if (!state || !faction) return;
    const eraIdx = Number(faction.eraIndex) || 0;
    const unlockedSet = new Set(Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : []);
    const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
    const playerBuildings = buildings.filter(
      (b) => b && b.factionId === PLAYER_FACTION_ID && b.completed && (Number(b.hp) || 0) > 0,
    );

    let chosenTypeId = null;
    for (let i = 0; i < candidateTypeIds.length; i++) {
      const uDef = UNIT_BY_ID[candidateTypeIds[i]];
      if (!uDef) continue;
      const reqEra = uDef.eraIndex ?? uDef.era ?? 0;
      const reqTech = uDef.techReq ?? uDef.techRequired ?? uDef.requiresTech ?? null;
      if (eraIdx >= reqEra && (!reqTech || unlockedSet.has(reqTech))) {
        chosenTypeId = uDef.id;
        break;
      }
    }
    if (!chosenTypeId) chosenTypeId = candidateTypeIds[candidateTypeIds.length - 1];

    let trainer = null;
    for (let i = 0; i < preferredBuildingIds.length && !trainer; i++) {
      trainer = playerBuildings.find((b) => b.typeId === preferredBuildingIds[i]) || null;
    }
    if (!trainer) {
      trainer = playerBuildings.find((b) => b.typeId === 'civic_center') || playerBuildings[0] || null;
    }
    if (!trainer) {
      if (fallbackBuildId) {
        splineBuildTool?.disarm?.();
        rtsController?.setPendingBuild?.(fallbackBuildId);
      }
      playCivSfx('select');
      ctx.refresh();
      return;
    }

    const res = ctx.game?.civTrain?.(trainer.id, chosenTypeId);
    if (res && res.ok !== false) {
      playCivSfx('order');
    } else if (fallbackBuildId && res?.reason === 'invalid_building') {
      splineBuildTool?.disarm?.();
      rtsController?.setPendingBuild?.(fallbackBuildId);
      playCivSfx('select');
    }
    ctx.invalidateSelection();
    ctx.refresh();
  }

  function makeUnifiedActionBtn(actionId, group, label, title, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-unified-action-btn';
    btn.dataset.unifiedAction = actionId;
    btn.dataset.unifiedGroup = group;
    btn.title = title;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    unifiedActionsRow.appendChild(btn);
    return btn;
  }

  // Transit actions
  const uBuildRoadBtn = makeUnifiedActionBtn('build-road', 'transit', 'Build Road', 'Draw free-form spline road', () => {
    onToolClear?.();
    rtsController?.setPendingBuild?.(null);
    const curBridge = typeof splineBuildTool?.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
    if (splineBuildTool?.isArmed?.() && splineBuildTool.getKind?.() === 'road' && !curBridge) splineBuildTool.disarm();
    else if (splineBuildTool?.arm) splineBuildTool.arm('road');
    else ctx.game?.setTool?.('road');
    playCivSfx('select');
    ctx.refresh();
    onToolbarRefresh?.();
  });
  const uBuildRailBtn = makeUnifiedActionBtn('build-rail', 'transit', 'Build Rail', 'Draw free-form spline railway', () => {
    onToolClear?.();
    rtsController?.setPendingBuild?.(null);
    const curBridge = typeof splineBuildTool?.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
    if (splineBuildTool?.isArmed?.() && splineBuildTool.getKind?.() === 'rail' && !curBridge) splineBuildTool.disarm();
    else if (splineBuildTool?.arm) splineBuildTool.arm('rail');
    else ctx.game?.setTool?.('rail');
    playCivSfx('select');
    ctx.refresh();
    onToolbarRefresh?.();
  });
  const uSpawnTrainBtn = makeUnifiedActionBtn('spawn-train', 'transit', 'Spawn Train', 'Spawn a multi-car train on your spline railway', () => {
    spawnUnifiedSplineVehicle('rail', 'train', null, 'Express Train', { cars: 3, speed: 0.16, capacity: 48 });
  });
  const uSpawnBusBtn = makeUnifiedActionBtn('spawn-bus', 'transit', 'Spawn Bus', 'Spawn a city bus on your spline road', () => {
    const eraIdx = Number(getPlayerFaction()?.eraIndex) || 0;
    spawnUnifiedSplineVehicle('road', 'bus', eraIdx >= 5 ? 'articulated_bus' : 'city_bus', 'City Bus', { cars: 1, speed: 0.13, capacity: 28 });
  });
  const uSpawnTruckBtn = makeUnifiedActionBtn('spawn-truck', 'transit', 'Spawn Truck', 'Spawn a cargo truck on your spline road', () => {
    spawnUnifiedSplineVehicle('road', 'truck', 'cargo_truck', 'Cargo Truck', { cars: 1, speed: 0.11, capacity: 20 });
  });
  const uSpawnCarBtn = makeUnifiedActionBtn('spawn-car', 'transit', 'Spawn Car', 'Spawn a road car / shuttle on your spline road', () => {
    spawnUnifiedSplineVehicle('road', 'car', 'city_car', 'City Car', { cars: 1, speed: 0.16, capacity: 4 });
  });
  const uBuildBridgeBtn = makeUnifiedActionBtn('build-bridge', 'transit', 'Build Bridge', 'Build a road/rail bridge across water or arm bridge placement', () => {
    onToolClear?.();
    rtsController?.setPendingBuild?.(null);
    if (typeof splineBuildTool?.arm === 'function') {
      const curBridge = typeof splineBuildTool.isBridge === 'function' ? !!splineBuildTool.isBridge() : false;
      if (splineBuildTool.isArmed?.() && curBridge) {
        splineBuildTool.disarm();
      } else {
        splineBuildTool.arm('road', { isBridge: true, elevated: true });
      }
      playCivSfx('select');
      ctx.refresh();
      onToolbarRefresh?.();
      return;
    }
    if (typeof ctx.game?.buildUnifiedBridgeSegment === 'function') {
      const faction = getPlayerFaction();
      const cx = Number.isFinite(faction?.capitalX) ? faction.capitalX : 24;
      const cy = Number.isFinite(faction?.capitalY) ? faction.capitalY : 24;
      const res = ctx.game.buildUnifiedBridgeSegment(
        { x: cx - 3, y: cy, z: 1 },
        { x: cx + 3, y: cy, z: 1 },
        { kind: 'road', isBridge: true, elevated: true, factionId: PLAYER_FACTION_ID },
      );
      if (res && res.ok !== false) {
        playCivSfx('order');
        ctx.refresh();
        return;
      }
    }
    ctx.game?.setTool?.('viaduct');
    playCivSfx('select');
    ctx.refresh();
  });
  const uSpawnPlaneBtn = makeUnifiedActionBtn('spawn-cargo-plane', 'transit', 'Spawn Cargo Plane', 'Spawn a Cargo Plane or arm Airfield/Airport placement', () => {
    if (typeof ctx.game?.spawnUnifiedAirOrNavalCraft === 'function') {
      const res = ctx.game.spawnUnifiedAirOrNavalCraft({ kind: 'air', craftType: 'cargo_plane', factionId: PLAYER_FACTION_ID });
      if (res && res.ok !== false) {
        playCivSfx('order');
        ctx.refresh();
        return;
      }
    }
    splineBuildTool?.disarm?.();
    const blds = Array.isArray(ctx.game?.state?.civBuildings) ? ctx.game.state.civBuildings : [];
    const hasAirfield = blds.some((b) => b && b.factionId === PLAYER_FACTION_ID && b.completed && (Number(b.hp) || 0) > 0 && b.typeId === 'military_airfield');
    if (hasAirfield || (Array.isArray(ctx.game?.state?.airports) && ctx.game.state.airports.length > 0)) {
      ctx.game?.setTool?.('airport');
    } else if (BUILDING_BY_ID.military_airfield) {
      rtsController?.setPendingBuild?.('military_airfield');
    } else {
      ctx.game?.setTool?.('airport');
    }
    playCivSfx('select');
    ctx.refresh();
  });
  const uSpawnShipBtn = makeUnifiedActionBtn('spawn-cargo-ship', 'transit', 'Spawn Cargo Ship', 'Spawn a Cargo Ship or arm Shipyard/Dock placement', () => {
    if (typeof ctx.game?.spawnUnifiedAirOrNavalCraft === 'function') {
      const res = ctx.game.spawnUnifiedAirOrNavalCraft({ kind: 'naval', craftType: 'cargo_ship', factionId: PLAYER_FACTION_ID });
      if (res && res.ok !== false) {
        playCivSfx('order');
        ctx.refresh();
        return;
      }
    }
    splineBuildTool?.disarm?.();
    const blds = Array.isArray(ctx.game?.state?.civBuildings) ? ctx.game.state.civBuildings : [];
    const shipyard = blds.find((b) => b && b.factionId === PLAYER_FACTION_ID && b.completed && (Number(b.hp) || 0) > 0 && b.typeId === 'shipyard');
    if (shipyard && typeof ctx.game?.civTrain === 'function') {
      const res = ctx.game.civTrain(shipyard.id, 'transport_ship');
      if (res && res.ok !== false) {
        playCivSfx('order');
        ctx.refresh();
        return;
      }
    }
    if (BUILDING_BY_ID.shipyard && !shipyard) {
      rtsController?.setPendingBuild?.('shipyard');
    } else {
      ctx.game?.setTool?.('dock');
    }
    playCivSfx('select');
    ctx.refresh();
  });

  // Civ & Military actions
  const uTrainChariotBtn = makeUnifiedActionBtn('train-chariot', 'civ', 'Train Chariot', 'Train a War Chariot at Chariot Stable', () => {
    trainUnifiedCivUnit(['war_chariot'], ['chariot_stable', 'civic_center'], 'chariot_stable');
  });
  const uTrainInfantryBtn = makeUnifiedActionBtn('train-infantry', 'civ', 'Train Infantry', 'Train best unlocked Infantry at Barracks', () => {
    trainUnifiedCivUnit(['musketeer', 'swordsman', 'spearman', 'militia'], ['barracks', 'civic_center'], 'barracks');
  });
  const uTrainArchersBtn = makeUnifiedActionBtn('train-archers', 'civ', 'Train Archers', 'Train Archers / Horse Archers at Archery Range', () => {
    trainUnifiedCivUnit(['horse_archer', 'archer'], ['archery_range', 'chariot_stable', 'barracks', 'civic_center'], 'archery_range');
  });
  const uBuildGatehouseBtn = makeUnifiedActionBtn('build-gatehouse', 'civ', 'Gatehouse', 'Place a fortified Gatehouse defense structure', () => {
    splineBuildTool?.disarm?.();
    const targetId = BUILDING_BY_ID.gatehouse ? 'gatehouse' : (HUD_BUILDING_BY_ID.gatehouse ? 'gatehouse' : 'watchtower');
    const curPending = rtsController?.getSelection?.()?.pendingBuildTypeId;
    onToolClear?.();
    rtsController?.setPendingBuild?.(curPending === targetId ? null : targetId);
    onToolbarRefresh?.();
    playCivSfx('select');
    ctx.refresh();
  });
  const uBuildStructuresBtn = makeUnifiedActionBtn('build-structures', 'civ', 'Build Structures', 'Show Civ & Military structures in build palette', () => {
    playCivSfx('select');
    setUnifiedTab('civ');
  });
  const uWondersBtn = makeUnifiedActionBtn('wonders', 'wonders', 'Wonders', 'Show World Wonders in build palette', () => {
    playCivSfx('select');
    setUnifiedTab('wonders');
  });
  const uTechBtn = makeUnifiedActionBtn('tech', 'wonders', 'Tech', 'Open 8-Era Industrial Tech Tree', () => {
    playCivSfx('select');
    ctx.modals.tech.toggle();
  });

  const unifiedActionHandlers = {
    'build-road': () => uBuildRoadBtn.click(),
    'build-rail': () => uBuildRailBtn.click(),
    'build-bridge': () => uBuildBridgeBtn.click(),
    'spawn-train': () => uSpawnTrainBtn.click(),
    'spawn-bus': () => uSpawnBusBtn.click(),
    'spawn-truck': () => uSpawnTruckBtn.click(),
    'spawn-car': () => uSpawnCarBtn.click(),
    'spawn-cargo-plane': () => uSpawnPlaneBtn.click(),
    'spawn-cargo-ship': () => uSpawnShipBtn.click(),
    'train-chariot': () => uTrainChariotBtn.click(),
    'train-infantry': () => uTrainInfantryBtn.click(),
    'train-archers': () => uTrainArchersBtn.click(),
    'build-gatehouse': () => uBuildGatehouseBtn.click(),
    'build-structures': () => uBuildStructuresBtn.click(),
    wonders: () => uWondersBtn.click(),
    tech: () => uTechBtn.click(),
    diplomacy: () => ctx.modals.diplomacy.toggle(),
    skirmish: () => ctx.modals.skirmish.toggle(),
    models: () => openCivModelViewer(ctx.game),
  };

  function triggerUnifiedAction(actionId) {
    const fn = unifiedActionHandlers[actionId];
    if (typeof fn === 'function') {
      fn();
      return true;
    }
    return false;
  }

  function update({
    inCampaign, eraIdx, pendingBuild, armedSplineKind, armedSplineBridge,
  }) {
    uBuildRoadBtn.classList.toggle('is-active', armedSplineKind === 'road' && !armedSplineBridge);
    uBuildRailBtn.classList.toggle('is-active', armedSplineKind === 'rail' && !armedSplineBridge);
    uBuildBridgeBtn.classList.toggle('is-active', armedSplineBridge);
    uBuildGatehouseBtn.classList.toggle('is-active', pendingBuild === 'gatehouse');
    uBuildStructuresBtn.classList.toggle('is-active', activeUnifiedTab === 'civ');
    uWondersBtn.classList.toggle('is-active', activeUnifiedTab === 'wonders');
    uTechBtn.classList.toggle('is-active', ctx.modals.tech.isOpen());

    // Filter unified action buttons by active tab
    const actionBtns = unifiedActionsRow.children;
    for (let i = 0; i < actionBtns.length; i++) {
      const ab = actionBtns[i];
      const grp = ab.dataset.unifiedGroup;
      ab.hidden = activeUnifiedTab !== 'all' && grp !== activeUnifiedTab;
    }

    if (inCampaign) {
      for (let i = 0; i < actionBtns.length; i++) if (actionBtns[i].dataset.unifiedGroup === 'transit') actionBtns[i].hidden = true;
      const transitTab = unifiedTabBtns.get('transit');
      if (transitTab) transitTab.hidden = true;
      const eraOkFor = (id) => {
        const def = HUD_BUILDING_BY_ID[id] || BUILDING_BY_ID[id];
        return !def || eraIdx >= (ERA_BY_ID[def.eraId]?.index ?? 0);
      };
      if (!eraOkFor('chariot_stable')) uTrainChariotBtn.hidden = true;
      if (!eraOkFor('barracks')) uTrainInfantryBtn.hidden = true;
      if (!eraOkFor('archery_range')) uTrainArchersBtn.hidden = true;
      if (!eraOkFor('gatehouse')) uBuildGatehouseBtn.hidden = true;
    }
  }

  return {
    tabsBar: unifiedTabsBar,
    actionsRow: unifiedActionsRow,
    setTab: setUnifiedTab,
    getTab: () => activeUnifiedTab,
    triggerAction: triggerUnifiedAction,
    update,
  };
}
