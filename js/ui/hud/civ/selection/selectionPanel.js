/** Selection body: works out what is selected, redraws only when its signature changes. */

import { onPaintedManifestLoaded } from '../../../../renderer/core/paintedSprites.js';
import { getTreeGrove } from '../../../../simulation/civ/economy/civTrees.js';
import { BUILDING_BY_ID, PLAYER_FACTION_ID } from '../data.js';
import { isUnitLowSupply } from '../format.js';
import { renderBuilding } from './buildingInspector.js';
import { renderGroup } from './groupSummary.js';
import { renderPlacement } from './placementCard.js';
import { renderUnit } from './unitInspector.js';

export function createSelectionPanel(ctx, {
  selSection, selBody, orders, renderTreeInspector, renderResourceInspector,
  appendCampaignUnitSelectionHeader, appendFormationAndStanceControls,
}) {
  const { rtsController } = ctx;

  // Flips once when painted manifest lands; included in sel sig so thumbs re-render once (no loop).
  let paintedManifestReady = false;
  const offPaintedManifestLoaded = onPaintedManifestLoaded(() => { paintedManifestReady = true; });
  const { disarm: disarmCampaignOrder } = orders;

  function renderSelectionPanel(state, faction, campaignExternalSelIds) {
    const sel = rtsController?.getSelection?.() || {
      selectedUnitIds: [],
      selectedBuildingId: null,
      pendingBuildTypeId: null,
      attackMoveArmed: false,
      activeFormation: 'line',
    };
    const stockpile = faction?.stockpile || {};
    const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);
    const eraIdx = Number(faction?.eraIndex) || 0;

    // Campaign: the bottom-centre panel follows the controller selection,
    // but also honours a selection placed directly on state (harvested in
    // ctx.refresh() into campaignExternalSelIds) so externally-set selections
    // show up exactly like controller selections.
    const isCampaignSel = !!state?.history10k?.enabled;
    const effectiveUnitIds = (isCampaignSel && campaignExternalSelIds.length > 0)
      ? campaignExternalSelIds.slice()
      : (Array.isArray(sel.selectedUnitIds) ? sel.selectedUnitIds : []);

    let bld = null;
    if (sel.selectedBuildingId != null && Array.isArray(state?.civBuildings)) {
      bld = state.civBuildings.find((b) => b && b.id === sel.selectedBuildingId) || null;
    }

    const allUnits = Array.isArray(state?.civUnits) ? state.civUnits : [];
    const selSet = new Set(effectiveUnitIds);
    const selectedUnits = effectiveUnitIds.length > 0
      ? allUnits.filter((u) => u && selSet.has(u.id))
      : [];
    const treeSelTile = sel.selectedTreeTile || null;
    const treeGrove = treeSelTile && state ? getTreeGrove(state, treeSelTile.tx, treeSelTile.ty) : null;
    const showTree = Boolean(treeGrove) && !sel.pendingBuildTypeId && !bld && selectedUnits.length === 0;
    const resNode = sel.selectedResourceId != null && Array.isArray(state?.civResources)
      ? state.civResources.find((r) => r && r.id === sel.selectedResourceId && !(Number.isFinite(r.amount) && r.amount <= 0)) || null
      : null;
    const showRes = Boolean(resNode) && !showTree && !sel.pendingBuildTypeId && !bld && selectedUnits.length === 0;

    // Campaign split layout: the selection panel only exists while units,
    // a building, or a placement are active.
    if (isCampaignSel) {
      const hasCampaignSel = Boolean(sel.pendingBuildTypeId) || Boolean(bld) || selectedUnits.length > 0 || showTree || showRes;
      selSection.hidden = !hasCampaignSel;
      selSection.classList.toggle('campaign-sel-empty', !hasCampaignSel);
      if (!hasCampaignSel && orders.getArmed()) disarmCampaignOrder();
    } else {
      selSection.hidden = false;
      selSection.classList.remove('campaign-sel-empty');
    }

    const singleUnit = selectedUnits.length === 1 ? selectedUnits[0] : null;
    const passengerSig = singleUnit
      ? (Array.isArray(singleUnit.passengers) ? singleUnit.passengers.length : (Number(singleUnit.passengerCount) || 0))
      : 0;
    const curTick = Number(state?.tick) || 0;
    const sortieCdSig = singleUnit
      ? Math.max(0, Math.ceil(Number(
        singleUnit.sortieCooldownUntilTick != null
          ? Number(singleUnit.sortieCooldownUntilTick) - curTick
          : (singleUnit.sortieCooldown ?? singleUnit.cooldown ?? singleUnit.cooldownTicks)
      ) || 0))
      : 0;
    const singleSig = singleUnit
      ? `${singleUnit.id}:${Math.round(singleUnit.hp ?? 0)}:${singleUnit.action}:${singleUnit.carryType ?? ''}:${Math.floor(singleUnit.carryAmt ?? 0)}:${singleUnit.homeBuildingId ?? ''}:${singleUnit.vehicleId ?? ''}:${singleUnit.stance ?? ''}:${isUnitLowSupply(singleUnit) ? 1 : 0}:${passengerSig}:${sortieCdSig}:${singleUnit.targetResourceId ?? ''}:${singleUnit.targetDeerId ?? ''}:${singleUnit.targetBuildingId ?? ''}`
      : '';

    // Campaign command availability (Repair/Deposit/Gather enable state
    // and tooltips) depends on live world facts outside the selection:
    // damaged own buildings, any live resource node, and carried cargo.
    let campaignCmdSig = '';
    if (isCampaignSel && selectedUnits.length > 0) {
      const pfIdForSig = faction?.id ?? PLAYER_FACTION_ID;
      let damagedCountSig = 0;
      const allBldsSig = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      for (let i = 0; i < allBldsSig.length; i++) {
        const bb = allBldsSig[i];
        if (!bb || bb.factionId !== pfIdForSig || !bb.completed) continue;
        const bbMax = Number(bb.maxHp ?? BUILDING_BY_ID[bb.typeId]?.hp) || 0;
        if (bbMax > 0 && Number(bb.hp ?? bbMax) < bbMax && Number(bb.hp ?? bbMax) > 0) damagedCountSig++;
      }
      const anyResSig = (Array.isArray(state?.civResources) ? state.civResources : []).some(
        (r) => r && !(Number.isFinite(r.amount) && r.amount <= 0),
      ) ? 1 : 0;
      const carrySig = selectedUnits
        .map((u) => `${Math.floor(Number(u?.carryAmt) || 0)}:${u?.carryType ?? ''}:${u?.targetResourceId ?? ''}:${u?.action ?? ''}`)
        .join(',');
      campaignCmdSig = `${damagedCountSig}:${anyResSig}:${carrySig}:${orders.getArmed()?.kind ?? ''}`;
    }

    const queueSig = bld && Array.isArray(bld.trainQueue)
      ? bld.trainQueue.map((q) => `${q.typeId}:${Math.round(q.remainingTicks)}`).join(',')
      : '';
    const rallyXVal = bld?.rallyPoint?.x ?? bld?.rallyX;
    const rallyYVal = bld?.rallyPoint?.y ?? bld?.rallyY;
    const rallySig = bld && Number.isFinite(rallyXVal) && Number.isFinite(rallyYVal)
      ? `${Math.round(rallyXVal)},${Math.round(rallyYVal)}`
      : '';

    const sig = [
      sel.selectedBuildingId ?? '',
      showTree ? 'tree:' + treeGrove.key + ':' + Math.floor(treeGrove.amount) + ':' + treeGrove.stage : '',
      showRes ? 'res:' + resNode.id + ':' + Math.floor(resNode.amount) : '',
      bld ? `${Math.round(bld.hp ?? 0)}:${bld.completed ? 1 : 0}:${Math.round(bld.buildProgress ?? 0)}:${Math.max(0, Math.ceil(Number(bld.missileCooldownUntilTick != null ? Number(bld.missileCooldownUntilTick) - curTick : (bld.missileCooldown ?? bld.cooldown ?? bld.cooldownTicks)) || 0))}:${queueSig}:${rallySig}:${(bld.typeId === 'train_station' || bld.typeId === 'bus_depot' || bld.typeId === 'market') ? `${state?.splineNet?.segments?.length || 0}:${state?.splineNet?.vehicles?.length || 0}:${state?.civStats?.transitDeliveries || 0}` : ''}` : '',
      effectiveUnitIds.join(','),
      isCampaignSel ? 1 : 0,
      singleSig,
      campaignCmdSig,
      sel.pendingBuildTypeId ?? '',
      sel.attackMoveArmed ? 1 : 0,
      sel.activeFormation || 'line',
      selectedUnits[0]?.stance || '',
      eraIdx,
      paintedManifestReady ? 1 : 0,
      unlockedSet.size,
      Math.floor(stockpile.food || 0),
      Math.floor(stockpile.wood || 0),
      Math.floor(stockpile.stone || 0),
      Math.floor(stockpile.gold || 0),
      Math.floor(stockpile.iron || 0),
      Math.floor(stockpile.oil || 0),
      Math.floor(stockpile.compute || 0),
    ].join('|');

    if (sig === ctx.selectionSignature) return;
    const prevScroll = selBody.scrollTop;
    const prevContext = selBody.dataset.selContext || '';
    const nextContext = sel.pendingBuildTypeId
      ? `place:${sel.pendingBuildTypeId}`
      : showTree
        ? 'tree:' + treeGrove.key
        : showRes
        ? 'res:' + resNode.id
        : bld
        ? `bld:${bld.id}`
        : selectedUnits.length > 0
          ? `units:${effectiveUnitIds.join(',')}`
          : 'empty';
    ctx.selectionSignature = sig;
    selBody.dataset.selContext = nextContext;
    selBody.replaceChildren();
    const restoreScroll = () => {
      if (prevContext === nextContext && prevScroll > 0) {
        selBody.scrollTop = prevScroll;
      } else {
        selBody.scrollTop = 0;
      }
    };

    if (showTree) {
      renderTreeInspector(treeGrove, state);
      restoreScroll();
      return;
    }
    if (showRes) {
      renderResourceInspector(resNode, state);
      restoreScroll();
      return;
    }

    const view = {
      selBody, restoreScroll, sel, state, faction, stockpile, unlockedSet, eraIdx, isCampaignSel,
      bld, allUnits, curTick, selectedUnits, singleUnit, armCampaignOrder: orders.arm, orders,
      appendCampaignUnitSelectionHeader, appendFormationAndStanceControls,
    };

    if (sel.pendingBuildTypeId) {
      renderPlacement(ctx, view);
      return;
    }

    if (bld) {
      renderBuilding(ctx, view);
      return;
    }

    // Live Citizen / Unit Inspector when exactly 1 unit is selected
    if (singleUnit) {
      renderUnit(ctx, view);
      return;
    }

    if (selectedUnits.length > 1) {
      renderGroup(view);
      return;
    }

    const empty = document.createElement('div');
    empty.className = 'civ-sel-hint';
    empty.textContent = 'Click/drag units (double-click = all of type), press (.) for idle villager, or click a building to train & set rally.';
    selBody.appendChild(empty);
  }

  return {
    update: renderSelectionPanel,
    destroy: () => { offPaintedManifestLoaded?.(); },
  };
}
