/** Live inspector for exactly one selected unit, with its contextual actions. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { PLAYER_FACTION_ID, RES_ICON_BY_ID, UNIT_BY_ID } from '../data.js';
import {
  capitalize,
  formatUnitAction,
  isMilitaryUnit,
  isUnitDefFirearms,
  isUnitDefMounted,
  isUnitLowSupply,
} from '../format.js';
import { findBestEnemyTarget } from '../viewModels.js';

export function renderUnit(ctx, view) {
  const {
    selBody,
    restoreScroll,
    sel,
    state,
    faction,
    isCampaignSel,
    allUnits,
    curTick,
    selectedUnits,
    singleUnit,
    appendCampaignUnitSelectionHeader,
    appendFormationAndStanceControls,
  } = view;

    const uDef = UNIT_BY_ID[singleUnit.typeId];
    const maxHp = Number(singleUnit.maxHp ?? uDef?.hp) || 50;
    const curHp = Math.max(0, Math.round(Number(singleUnit.hp ?? maxHp)));
    const hpPct = Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100));

    if (isCampaignSel) appendCampaignUnitSelectionHeader(selBody, selectedUnits, state, faction);

    const insp = document.createElement('div');
    insp.className = 'civ-inspector';

    const topRow = document.createElement('div');
    topRow.className = 'civ-inspector-top';
    const nameEl = document.createElement('div');
    nameEl.className = 'civ-sel-summary';
    nameEl.textContent = `${uDef ? uDef.name : singleUnit.typeId} #${singleUnit.id} — HP ${curHp}/${maxHp}`;
    topRow.appendChild(nameEl);
    insp.appendChild(topRow);

    const hpBar = document.createElement('div');
    hpBar.className = 'civ-hp-bar';
    const hpFill = document.createElement('div');
    hpFill.className = 'civ-hp-fill';
    hpFill.style.width = `${hpPct.toFixed(1)}%`;
    hpBar.appendChild(hpFill);
    insp.appendChild(hpBar);

    const actEl = document.createElement('div');
    actEl.className = 'civ-inspector-action';
    actEl.textContent = `Status: ${formatUnitAction(singleUnit)}`;
    insp.appendChild(actEl);

    const metaRow = document.createElement('div');
    metaRow.className = 'civ-inspector-meta';

    // Home Hut tag
    const homeTag = document.createElement('span');
    homeTag.className = 'civ-meta-tag';
    homeTag.textContent = singleUnit.homeBuildingId != null
      ? `🏠 Home #${singleUnit.homeBuildingId}`
      : '🏠 No Home Hut';
    metaRow.appendChild(homeTag);

    // Supply Status tag
    const lowSupply = isUnitLowSupply(singleUnit);
    const supTag = document.createElement('span');
    supTag.className = `civ-meta-tag ${lowSupply ? 'civ-supply-low' : 'civ-supply-ok'}`;
    supTag.textContent = lowSupply ? '⚠ Low Supply' : '✓ Supplied';
    metaRow.appendChild(supTag);

    // Carry load tag
    const carryAmt = Math.floor(Number(singleUnit.carryAmt) || 0);
    if (carryAmt > 0 || !isMilitaryUnit(singleUnit)) {
      const carryCap = Number(uDef?.carryCap) || 10;
      const cIcon = singleUnit.carryType ? (RES_ICON_BY_ID[singleUnit.carryType] || '') : '🎒';
      const cType = singleUnit.carryType ? ` ${capitalize(String(singleUnit.carryType))}` : '';
      const carryTag = document.createElement('span');
      carryTag.className = 'civ-meta-tag';
      carryTag.textContent = `${cIcon} Carry: ${carryAmt}/${carryCap}${cType}`;
      metaRow.appendChild(carryTag);
    }

    if (isUnitDefMounted(uDef)) {
      const mTag = document.createElement('span');
      mTag.className = 'civ-hud-badge is-mounted';
      mTag.textContent = 'Mounted';
      metaRow.appendChild(mTag);
    }
    if (isUnitDefFirearms(uDef)) {
      const fTag = document.createElement('span');
      fTag.className = 'civ-hud-badge is-firearms';
      fTag.textContent = 'Firearms';
      metaRow.appendChild(fTag);
    }

    if (singleUnit.typeId === 'transport_ship') {
      const pCount = Array.isArray(singleUnit.passengers)
        ? singleUnit.passengers.length
        : (Number(singleUnit.passengerCount) || 0);
      const pCap = Number(singleUnit.passengerCap ?? uDef?.passengerCap) || 6;
      const pTag = document.createElement('span');
      pTag.className = 'civ-meta-tag';
      pTag.dataset.control = 'transport-passengers';
      pTag.textContent = `⛵ Passengers: ${pCount}/${pCap}`;
      metaRow.appendChild(pTag);
    }

    insp.appendChild(metaRow);

    // Contextual Spy Actions: Sabotage, Bribe, Steal Tech
    if (singleUnit.typeId === 'spy') {
      const allBlds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      let nearestEnemyBld = null;
      let bestBldDist = Infinity;
      for (let i = 0; i < allBlds.length; i++) {
        const b = allBlds[i];
        if (!b || b.factionId === PLAYER_FACTION_ID || (b.hp !== undefined && b.hp <= 0)) continue;
        const d = Math.hypot((b.x || 0) - (singleUnit.x || 0), (b.y || 0) - (singleUnit.y || 0));
        if (d < bestBldDist) { bestBldDist = d; nearestEnemyBld = b; }
      }
      let nearestEnemyUnit = null;
      let bestUnitDist = Infinity;
      for (let i = 0; i < allUnits.length; i++) {
        const u = allUnits[i];
        if (!u || u.factionId === PLAYER_FACTION_ID || u.action === 'dead') continue;
        const d = Math.hypot((u.x || 0) - (singleUnit.x || 0), (u.y || 0) - (singleUnit.y || 0));
        if (d < bestUnitDist) { bestUnitDist = d; nearestEnemyUnit = u; }
      }
      const rivalFactions = Array.isArray(state?.civFactions)
        ? state.civFactions.filter((f) => f && f.id !== PLAYER_FACTION_ID && !f.isPlayer)
        : [];
      const targetFactionId = nearestEnemyBld?.factionId ?? nearestEnemyUnit?.factionId ?? rivalFactions[0]?.id ?? null;

      const spyBar = document.createElement('div');
      spyBar.className = 'civ-context-actions';
      spyBar.dataset.control = 'spy-actions';

      const dispatchSpy = (action) => {
        const targetId =
          action === 'sabotage'
            ? (nearestEnemyBld?.id ?? targetFactionId)
            : action === 'bribe'
              ? (nearestEnemyUnit?.id ?? targetFactionId)
              : targetFactionId;
        const payload = {
          spyId: singleUnit.id,
          action,
          targetId,
          targetBuildingId: nearestEnemyBld?.id ?? null,
          targetUnitId: nearestEnemyUnit?.id ?? null,
          targetFactionId,
        };
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civSpyAction', payload);
        } else if (typeof ctx.game?.civSpyAction === 'function') {
          ctx.game.civSpyAction(payload);
        } else {
          return;
        }
        playCivSfx('order');
        ctx.invalidateSelection();
        ctx.refresh();
      };

      const spyDefs = [
        ['sabotage', '💣 Sabotage', !nearestEnemyBld && targetFactionId == null, 'Sabotage nearest enemy building'],
        ['bribe', '💰 Bribe', !nearestEnemyUnit && targetFactionId == null, 'Bribe nearest enemy unit'],
        ['steal_tech', '🧪 Steal Tech', targetFactionId == null, 'Steal technology from rival faction'],
      ];
      for (const [act, label, disabled, tip] of spyDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'civ-mini-btn civ-context-btn';
        btn.dataset.spyAction = act;
        btn.textContent = label;
        btn.title = tip;
        btn.disabled = disabled;
        btn.addEventListener('click', () => dispatchSpy(act));
        spyBar.appendChild(btn);
      }
      insp.appendChild(spyBar);
    }

    // Contextual Transport Ship Actions: Embark Nearby & Disembark
    if (singleUnit.typeId === 'transport_ship') {
      const pCount = Array.isArray(singleUnit.passengers)
        ? singleUnit.passengers.length
        : (Number(singleUnit.passengerCount) || 0);
      const pCap = Number(singleUnit.passengerCap ?? uDef?.passengerCap) || 6;

      let nearestFriendly = null;
      let bestFriendDist = Infinity;
      for (let i = 0; i < allUnits.length; i++) {
        const u = allUnits[i];
        if (!u || u.id === singleUnit.id || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
        const uTypeDef = UNIT_BY_ID[u.typeId];
        if (uTypeDef?.isNaval || uTypeDef?.isAir) continue;
        const d = Math.hypot((u.x || 0) - (singleUnit.x || 0), (u.y || 0) - (singleUnit.y || 0));
        if (d < bestFriendDist) { bestFriendDist = d; nearestFriendly = u; }
      }

      const shipBar = document.createElement('div');
      shipBar.className = 'civ-context-actions';
      shipBar.dataset.control = 'transport-actions';

      const embarkBtn = document.createElement('button');
      embarkBtn.type = 'button';
      embarkBtn.className = 'civ-mini-btn civ-context-btn';
      embarkBtn.dataset.transportAction = 'embark';
      embarkBtn.textContent = '⬆️ Embark Nearby';
      embarkBtn.title = 'Load nearest friendly land unit onto this transport ship';
      embarkBtn.disabled = pCount >= pCap || !nearestFriendly;
      embarkBtn.addEventListener('click', () => {
        if (!nearestFriendly) return;
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civEmbarkUnit', { transportId: singleUnit.id, unitId: nearestFriendly.id });
        } else if (typeof ctx.game?.civEmbarkUnit === 'function') {
          ctx.game.civEmbarkUnit({ transportId: singleUnit.id, unitId: nearestFriendly.id });
        } else {
          return;
        }
        playCivSfx('order');
        ctx.invalidateSelection();
        ctx.refresh();
      });

      const disembarkBtn = document.createElement('button');
      disembarkBtn.type = 'button';
      disembarkBtn.className = 'civ-mini-btn civ-context-btn';
      disembarkBtn.dataset.transportAction = 'disembark';
      disembarkBtn.textContent = '⬇️ Disembark';
      disembarkBtn.title = 'Unload all passengers onto nearby shore';
      disembarkBtn.disabled = pCount <= 0;
      disembarkBtn.addEventListener('click', () => {
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civDisembarkTransport', { transportId: singleUnit.id, x: singleUnit.x, y: singleUnit.y });
        } else if (typeof ctx.game?.civDisembarkTransport === 'function') {
          ctx.game.civDisembarkTransport({ transportId: singleUnit.id, x: singleUnit.x, y: singleUnit.y });
        } else {
          return;
        }
        playCivSfx('order');
        ctx.invalidateSelection();
        ctx.refresh();
      });

      shipBar.append(embarkBtn, disembarkBtn);
      insp.appendChild(shipBar);
    }

    // Contextual Aircraft Carrier Action: Launch Air Sortie
    if (singleUnit.typeId === 'aircraft_carrier') {
      const sortieCd = Math.max(0, Math.ceil(Number(
        singleUnit.sortieCooldownUntilTick != null
          ? Number(singleUnit.sortieCooldownUntilTick) - curTick
          : (singleUnit.sortieCooldown ?? singleUnit.cooldown ?? singleUnit.cooldownTicks)
      ) || 0));
      const target = findBestEnemyTarget(state, Number(singleUnit.x) || 0, Number(singleUnit.y) || 0);

      const carrierBar = document.createElement('div');
      carrierBar.className = 'civ-context-actions';
      carrierBar.dataset.control = 'carrier-actions';

      const cdChip = document.createElement('span');
      cdChip.className = `civ-meta-tag ${sortieCd > 0 ? 'civ-supply-low' : 'civ-supply-ok'}`;
      cdChip.dataset.control = 'carrier-sortie-status';
      cdChip.textContent = sortieCd > 0 ? `⏳ Sortie CD: ${sortieCd}` : '✈️ Air Wing Ready';

      const sortieBtn = document.createElement('button');
      sortieBtn.type = 'button';
      sortieBtn.className = 'civ-mini-btn civ-context-btn';
      sortieBtn.dataset.carrierAction = 'air-sortie';
      sortieBtn.textContent = '✈️ Launch Air Sortie';
      sortieBtn.disabled = sortieCd > 0 || !target;
      sortieBtn.title = !target
        ? 'No enemy target detected'
        : sortieCd > 0
          ? `Air wing rearming (${sortieCd} ticks remaining)`
          : `Launch air sortie against ${target.label} at (${target.x}, ${target.y})`;
      sortieBtn.addEventListener('click', () => {
        if (!target) return;
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civCarrierSortie', { carrierId: singleUnit.id, x: target.x, y: target.y });
        } else if (typeof ctx.game?.civCarrierSortie === 'function') {
          ctx.game.civCarrierSortie(singleUnit.id, target.x, target.y);
        } else {
          return;
        }
        playCivSfx('order');
        ctx.invalidateSelection();
        ctx.refresh();
      });

      carrierBar.append(cdChip, sortieBtn);
      insp.appendChild(carrierBar);
    }

    selBody.appendChild(insp);

    if (sel.attackMoveArmed) {
      const am = document.createElement('div');
      am.className = 'civ-attack-move-badge';
      am.textContent = '⚔️ Attack-Move Armed — Click destination (Esc to cancel)';
      selBody.appendChild(am);
    }

    appendFormationAndStanceControls(selBody, selectedUnits);
    restoreScroll();
    return;
}
