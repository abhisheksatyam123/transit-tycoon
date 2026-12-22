/** Selected building: status, rally, queue, special actions and train grid. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { CIV_UNIT_TYPES } from '../../../../config/civUnits.js';
import { makeCampaignCommandButton } from '../commandButton.js';
import {
  BUILDING_BY_ID,
  ERA_BY_ID,
  EXTRA_TRAIN_UNITS_BY_BUILDING,
  EXTRA_UNIT_IDS,
  TECH_BY_ID,
  UNIT_BY_ID,
} from '../data.js';
import {
  canAfford,
  formatCostCompact,
  getFactionBadgeMeta,
  isUnitDefFirearms,
  isUnitDefMounted,
} from '../format.js';
import { appendCostChips, appendIllustratedBuildingIcon } from '../icons.js';
import { appendIllustratedUnitIcon } from '../portraits.js';
import { findBestEnemyTarget } from '../viewModels.js';

export function renderBuilding(ctx, view) {
  const {
    selBody,
    restoreScroll,
    sel,
    state,
    faction,
    stockpile,
    unlockedSet,
    eraIdx,
    isCampaignSel,
    bld,
    allUnits,
    curTick,
    armCampaignOrder,
    orders,
  } = view;

    const def = BUILDING_BY_ID[bld.typeId];
    const maxHp = Number(bld.maxHp ?? def?.hp) || 100;
    const curHp = Math.max(0, Math.round(Number(bld.hp ?? maxHp)));
    const hpPct = Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100));

    const isProdBld = (Array.isArray(def?.trainsUnits) && def.trainsUnits.length > 0) ||
      (EXTRA_TRAIN_UNITS_BY_BUILDING[bld.typeId]?.length > 0);
    const rx = bld.rallyPoint?.x ?? bld.rallyX;
    const ry = bld.rallyPoint?.y ?? bld.rallyY;

    if (isCampaignSel) {
      const bHead = document.createElement('div');
      bHead.className = 'campaign-bld-head';

      const bThumb = document.createElement('div');
      bThumb.className = 'campaign-bld-thumb';
      appendIllustratedBuildingIcon(bThumb, bld.typeId, def, eraIdx);

      const bInfo = document.createElement('div');
      bInfo.className = 'campaign-bld-info';

      const bTop = document.createElement('div');
      bTop.className = 'campaign-bld-title-row';
      const title = document.createElement('div');
      title.className = 'campaign-sel-title';
      title.textContent = def ? def.name : bld.typeId;
      const hpChip = document.createElement('span');
      hpChip.className = 'campaign-bld-hp-text';
      hpChip.textContent = `HP ${curHp}/${maxHp}`;
      bTop.append(title, hpChip);

      const hpBar = document.createElement('div');
      hpBar.className = 'civ-hp-bar campaign-bld-hp-bar';
      const hpFill = document.createElement('div');
      hpFill.className = 'civ-hp-fill';
      hpFill.style.width = `${hpPct.toFixed(1)}%`;
      hpBar.appendChild(hpFill);

      bInfo.append(bTop, hpBar);

      if (!bld.completed) {
        const work = Number(def?.buildWork) || 100;
        const pct = Math.min(100, Math.round(((Number(bld.buildProgress) || 0) / Math.max(1, work)) * 100));
        const stEl = document.createElement('div');
        stEl.className = 'civ-sel-hint';
        stEl.textContent = `Under construction (${pct}%) — Right-click with villagers to build.`;
        bInfo.appendChild(stEl);
        bHead.append(bThumb, bInfo);
        selBody.appendChild(bHead);
        restoreScroll();
        return;
      }

      if (isProdBld || (Number.isFinite(rx) && Number.isFinite(ry))) {
        const rallyEl = document.createElement('div');
        rallyEl.className = 'civ-sel-hint civ-rally-line';
        rallyEl.textContent = Number.isFinite(rx) && Number.isFinite(ry)
          ? `🚩 Rally: (${Math.round(rx)}, ${Math.round(ry)})`
          : '🚩 Rally: Default';
        bInfo.appendChild(rallyEl);
      }

      bHead.append(bThumb, bInfo);

      if (typeof ctx.game?.civSetRally === 'function' || typeof ctx.game?.dispatch === 'function') {
        const bActions = document.createElement('div');
        bActions.className = 'campaign-bld-actions';
        const gpBtn = makeCampaignCommandButton(
          'gather-point',
          'Set Rally',
          'Set Gathering Point — then click the map where new units should gather',
          () => armCampaignOrder({ kind: 'gather-point', buildingId: bld.id, unitIds: [] }),
        );
        gpBtn.classList.add('campaign-bld-rally-btn');
        gpBtn.classList.toggle('active', orders.getArmed()?.kind === 'gather-point' && orders.getArmed()?.buildingId === bld.id);
        bActions.appendChild(gpBtn);
        bHead.appendChild(bActions);
      }

      selBody.appendChild(bHead);
    } else {
      const title = document.createElement('div');
      title.className = 'civ-sel-summary';
      title.textContent = `${def ? def.name : bld.typeId} — HP ${curHp}/${maxHp}`;
      selBody.appendChild(title);

      const hpBar = document.createElement('div');
      hpBar.className = 'civ-hp-bar';
      const hpFill = document.createElement('div');
      hpFill.className = 'civ-hp-fill';
      hpFill.style.width = `${hpPct.toFixed(1)}%`;
      hpBar.appendChild(hpFill);
      selBody.appendChild(hpBar);

      if (!bld.completed) {
        const work = Number(def?.buildWork) || 100;
        const pct = Math.min(100, Math.round(((Number(bld.buildProgress) || 0) / Math.max(1, work)) * 100));
        const stEl = document.createElement('div');
        stEl.className = 'civ-sel-hint';
        stEl.textContent = `Under construction (${pct}%) — Right-click with villagers to build.`;
        selBody.appendChild(stEl);
        restoreScroll();
        return;
      }

      if (isProdBld || (Number.isFinite(rx) && Number.isFinite(ry))) {
        const rallyEl = document.createElement('div');
        rallyEl.className = 'civ-sel-hint civ-rally-line';
        rallyEl.textContent = Number.isFinite(rx) && Number.isFinite(ry)
          ? `🚩 Rally: (${Math.round(rx)}, ${Math.round(ry)})`
          : '🚩 Rally: Default';
        selBody.appendChild(rallyEl);
      }
    }

    if (Array.isArray(bld.trainQueue) && bld.trainQueue.length > 0) {
      const qRow = document.createElement('div');
      qRow.className = 'civ-queue-row';
      for (let i = 0; i < bld.trainQueue.length; i++) {
        const q = bld.trainQueue[i];
        const uDef = UNIT_BY_ID[q.typeId];
        const chip = document.createElement('span');
        chip.className = 'civ-queue-chip';
        if (i === 0 && q.totalTicks > 0) {
          const pct = Math.max(0, Math.min(100, Math.round((1 - q.remainingTicks / q.totalTicks) * 100)));
          chip.textContent = `${uDef ? uDef.name : q.typeId} ${pct}%`;
        } else {
          chip.textContent = uDef ? uDef.name : q.typeId;
        }
        qRow.appendChild(chip);
      }
      selBody.appendChild(qRow);
    }

    // Dynamically gather trainable units including Naval & Air units when defined/unlocked
    const baseTrainable = Array.isArray(def?.trainsUnits)
      ? def.trainsUnits
      : (EXTRA_TRAIN_UNITS_BY_BUILDING[bld.typeId] || []);
    const extraForBld = CIV_UNIT_TYPES
      .filter((u) => u.trainBuilding === bld.typeId && !baseTrainable.includes(u.id))
      .map((u) => u.id);
    const trainable = [...baseTrainable, ...extraForBld];

    if (bld.typeId === 'train_station' || bld.typeId === 'bus_depot' || bld.typeId === 'market') {
      const segs = Array.isArray(state?.splineNet?.segments) ? state.splineNet.segments : [];
      const vehs = Array.isArray(state?.splineNet?.vehicles) ? state.splineNet.vehicles : [];
      const wantKind = bld.typeId === 'train_station' ? 'rail' : (bld.typeId === 'bus_depot' ? 'road' : null);
      const activeSegs = wantKind ? segs.filter((s) => s && s.kind === wantKind).length : segs.length;
      const connectedVehs = wantKind ? vehs.filter((v) => v && v.kind === wantKind) : vehs;
      const tradeUnits = bld.typeId === 'market'
        ? allUnits.filter((u) => u && u.factionId === bld.factionId && u.action !== 'dead' && (u.typeId === 'trade_cart' || u.typeId === 'bullock_cart' || u.typeId === 'merchant_truck')).length
        : 0;
      const totalConnected = connectedVehs.length + tradeUnits;
      let onboard = 0;
      for (let vi = 0; vi < connectedVehs.length; vi++) {
        const v = connectedVehs[vi];
        onboard += Array.isArray(v?.passengers) ? v.passengers.length : (Number(v?.passengerCount) || 0);
      }
      const explicitRate = Number(bld.goldPerMin ?? bld.cargoRate ?? bld.transitGoldRate);
      const goldCargoRate = Number.isFinite(explicitRate) && explicitRate > 0
        ? Math.round(explicitRate)
        : (connectedVehs.length * (wantKind === 'rail' ? 18 : 10) + tradeUnits * 12 + onboard * 2);

      const routeCard = document.createElement('div');
      routeCard.className = 'civ-transit-route-summary';
      routeCard.dataset.buildingType = bld.typeId;

      const rHead = document.createElement('div');
      rHead.className = 'civ-transit-route-head';
      rHead.textContent = '🛤️ Transit Route Summary';

      const rGrid = document.createElement('div');
      rGrid.className = 'civ-transit-route-grid';
      const segStat = document.createElement('span');
      segStat.textContent = `Segments: ${activeSegs}`;
      const vehStat = document.createElement('span');
      vehStat.textContent = `Vehicles: ${totalConnected}`;
      const rateStat = document.createElement('span');
      rateStat.textContent = `Rate: +${goldCargoRate} 🪙/min`;
      rGrid.append(segStat, vehStat, rateStat);

      routeCard.append(rHead, rGrid);
      selBody.appendChild(routeCard);
    }

    if (bld.typeId === 'missile_silo') {
      const missileCd = Math.max(0, Math.ceil(Number(
        bld.missileCooldownUntilTick != null
          ? Number(bld.missileCooldownUntilTick) - curTick
          : (bld.missileCooldown ?? bld.cooldown ?? bld.cooldownTicks)
      ) || 0));
      const missileCost = def?.missileCost || { gold: 150, iron: 100 };
      const affordOk = canAfford(stockpile, missileCost);
      const target = findBestEnemyTarget(state, Number(bld.x) || 0, Number(bld.y) || 0, { preferPriorityBuilding: true });

      const siloBar = document.createElement('div');
      siloBar.className = 'civ-context-actions';
      siloBar.dataset.control = 'missile-silo-actions';

      const statusChip = document.createElement('span');
      statusChip.className = `civ-meta-tag ${missileCd > 0 ? 'civ-supply-low' : 'civ-supply-ok'}`;
      statusChip.dataset.control = 'missile-silo-status';
      statusChip.textContent = missileCd > 0
        ? `⏳ Cooldown: ${missileCd}`
        : `Ready • Cost: ${formatCostCompact(missileCost)}`;

      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'civ-mini-btn civ-context-btn';
      launchBtn.dataset.siloAction = 'launch-missile';
      launchBtn.textContent = '🚀 Launch Missile';
      launchBtn.disabled = missileCd > 0 || !target || !affordOk;
      launchBtn.title = !target
        ? 'No enemy target detected'
        : missileCd > 0
          ? `Silo reloading (${missileCd} ticks remaining)`
          : !affordOk
            ? `Requires ${formatCostCompact(missileCost)}`
            : `Strike ${target.label} at (${target.x}, ${target.y})`;
      launchBtn.addEventListener('click', () => {
        if (!target) return;
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civLaunchMissile', { siloId: bld.id, x: target.x, y: target.y });
        } else if (typeof ctx.game?.civLaunchMissile === 'function') {
          ctx.game.civLaunchMissile(bld.id, target.x, target.y);
        } else {
          return;
        }
        playCivSfx('order');
        ctx.invalidateSelection();
        ctx.refresh();
      });

      siloBar.append(statusChip, launchBtn);
      selBody.appendChild(siloBar);
    }

    if (trainable.length > 0) {
      const trainGrid = document.createElement('div');
      trainGrid.className = isCampaignSel ? 'civ-cmd-grid campaign-train-grid' : 'civ-cmd-grid';
      trainGrid.style.marginTop = isCampaignSel ? '5px' : '6px';
      const bldFactionColor = faction?.color || getFactionBadgeMeta(bld.factionId).color;
      for (let i = 0; i < trainable.length; i++) {
        const uid = trainable[i];
        const uDef = UNIT_BY_ID[uid];
        if (!uDef) continue;
        const reqEra = ERA_BY_ID[uDef.eraId]?.index ?? 0;
        const eraOk = eraIdx >= reqEra;
        const techOk = !uDef.techReq || unlockedSet.has(uDef.techReq);
        // Hide future Naval/Air units until their era/tech unlocks, keeping palette clean
        if (EXTRA_UNIT_IDS.has(uid) && !(eraOk && techOk)) continue;
        const affordOk = canAfford(stockpile, uDef.cost);

        const tBtn = document.createElement('button');
        tBtn.type = 'button';
        tBtn.className = isCampaignSel ? 'civ-cmd-btn campaign-train-card' : 'civ-cmd-btn';
        tBtn.dataset.unitId = uDef.id;
        tBtn.disabled = !(eraOk && techOk && affordOk);
        const isMounted = isUnitDefMounted(uDef);
        const isFirearms = isUnitDefFirearms(uDef);
        const reqTechDef = uDef.techReq ? TECH_BY_ID[uDef.techReq] : null;
        const reqEraName = ERA_BY_ID[uDef.eraId]?.name || uDef.eraId;
        const tagParts = [];
        if (isMounted) tagParts.push('Mounted');
        if (isFirearms) tagParts.push('Firearms');
        const tagSuffix = tagParts.length ? ` [${tagParts.join(' • ')}]` : '';

        let lockReasonShort = '';
        if (!eraOk) {
          lockReasonShort = `Req: ${reqEraName}`;
          tBtn.dataset.lockReason = 'era';
          tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} — Locked: Requires ${reqEraName}${reqTechDef ? ` & Tech: ${reqTechDef.name} attack attack` : ''}`;
        } else if (!techOk) {
          lockReasonShort = `Tech: ${reqTechDef?.name || uDef.techReq}`;
          tBtn.dataset.lockReason = 'tech';
          tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} — Locked: Research ${reqTechDef?.name || uDef.techReq}${reqTechDef?.desc ? ` (${reqTechDef.desc}) attack attack` : ''}`;
        } else if (!affordOk) {
          lockReasonShort = 'Need resources';
          tBtn.dataset.lockReason = 'cost';
          tBtn.title = `${uDef.name}${tagSuffix} — Insufficient resources (Cost: ${formatCostCompact(uDef.cost)}) — ${uDef.desc}`;
        } else {
          tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} (Pop ${uDef.popCost}${reqTechDef ? ` • Unlocked by ${reqTechDef.name}` : ''}) — ${uDef.desc}`;
        }
        tBtn.setAttribute('aria-label', tBtn.title);

        if (isCampaignSel) {
          const topRow = document.createElement('span');
          topRow.className = 'campaign-train-top';

          const uThumb = document.createElement('span');
          uThumb.className = 'campaign-train-icon';
          appendIllustratedUnitIcon(uThumb, uDef.id, uDef.name, eraIdx, bldFactionColor);

          const titleWrap = document.createElement('span');
          titleWrap.className = 'campaign-train-title-wrap';
          const nEl = document.createElement('span');
          nEl.className = 'civ-cmd-name';
          nEl.textContent = `Train ${uDef.name}`;
          titleWrap.appendChild(nEl);

          if (isMounted || isFirearms) {
            const badgeRow = document.createElement('span');
            badgeRow.className = 'campaign-train-badges';
            if (isMounted) {
              const mb = document.createElement('span');
              mb.className = 'civ-hud-badge is-mounted';
              mb.textContent = 'Mounted';
              badgeRow.appendChild(mb);
            }
            if (isFirearms) {
              const fb = document.createElement('span');
              fb.className = 'civ-hud-badge is-firearms';
              fb.textContent = 'Firearms';
              badgeRow.appendChild(fb);
            }
            titleWrap.appendChild(badgeRow);
          }

          topRow.append(uThumb, titleWrap);

          const cEl = document.createElement('span');
          cEl.className = 'civ-cmd-cost campaign-train-costs';
          appendCostChips(cEl, uDef.cost, stockpile);

          tBtn.append(topRow, cEl);
          if (lockReasonShort) {
            const reasonEl = document.createElement('span');
            reasonEl.className = !eraOk || !techOk
              ? 'campaign-train-reason is-locked'
              : 'campaign-train-reason is-unaffordable';
            reasonEl.textContent = !eraOk || !techOk ? `🔒 ${lockReasonShort}` : lockReasonShort;
            tBtn.appendChild(reasonEl);
          }
        } else {
          const headRow = document.createElement('span');
          headRow.className = 'civ-cmd-head';
          const nEl = document.createElement('span');
          nEl.className = 'civ-cmd-name';
          nEl.textContent = `Train ${uDef.name}`;
          headRow.appendChild(nEl);

          if (isMounted) {
            const mb = document.createElement('span');
            mb.className = 'civ-hud-badge is-mounted';
            mb.textContent = 'Mounted';
            headRow.appendChild(mb);
          }
          if (isFirearms) {
            const fb = document.createElement('span');
            fb.className = 'civ-hud-badge is-firearms';
            fb.textContent = 'Firearms';
            headRow.appendChild(fb);
          }

          const cEl = document.createElement('span');
          cEl.className = 'civ-cmd-cost';
          cEl.textContent = formatCostCompact(uDef.cost);
          tBtn.append(headRow, cEl);
        }

        tBtn.addEventListener('click', () => {
          const res = ctx.game?.civTrain?.(bld.id, uDef.id);
          if (res && res.ok !== false) {
            playCivSfx('select');
            ctx.invalidateSelection();
            ctx.refresh();
          }
        });
        trainGrid.appendChild(tBtn);
      }
      selBody.appendChild(trainGrid);
    } else {
      const hint = document.createElement('div');
      hint.className = 'civ-sel-hint';
      hint.textContent = def?.desc || 'Civilization structure.';
      selBody.appendChild(hint);
    }
    restoreScroll();
    return;
}
