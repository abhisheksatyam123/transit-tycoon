/** Campaign selection header: title, portraits, task line and unit command buttons. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import {
  GENERAL_AURA_RADIUS,
  GENERAL_DAMAGE_DEALT_MULT,
  GENERAL_DAMAGE_TAKEN_MULT,
  SHAMAN_HEALING_PULSE,
  getUnitDamageType,
} from '../../../../config/civ/civUnits.js';
import { BASE_TPS } from '../../../core/loop.js';
import { makeCampaignCommandButton } from '../commandButton.js';
import { BUILDING_BY_ID, PLAYER_FACTION_ID, RES_ICON_BY_ID, UNIT_BY_ID } from '../data.js';
import { capitalize, formatUnitAction, getFactionBadgeMeta } from '../format.js';
import { appendIllustratedUnitIcon } from '../portraits.js';

export function createCampaignUnitHeader(ctx, { orders, setCampaignBuildTab }) {
  const { rtsController } = ctx;

  const { arm: armCampaignOrder, issue: issueCampaignCivOrder } = orders;

  /**
   * Campaign bottom-centre selection header for selected units: title,
   * portrait tiles, "Task: ..." line and the command buttons. Every button
   * is wired to the same order functions the RTS selection controls use
   * (`ctx.game.civOrder(...)` for move/gather/build/return_home, and
   * `civSetRally` for a building gathering point) — buttons whose target
   * does not exist right now are disabled with an explanatory tooltip
   * rather than faked. Only rendered in campaign mode.
   */
  function appendCampaignUnitSelectionHeader(parent, selectedUnits, state, faction) {
    if (!Array.isArray(selectedUnits) || selectedUnits.length === 0) return;
    const isSingleSel = selectedUnits.length === 1;
    const wrap = document.createElement('div');
    wrap.className = `campaign-sel-unit-head ${isSingleSel ? 'campaign-sel-single' : 'campaign-sel-multi'}`;

    const allVillagers = selectedUnits.every((u) => u.typeId === 'villager' || u.typeId === 'citizen');
    const firstUnit = selectedUnits[0];
    const firstDef = UNIT_BY_ID[firstUnit?.typeId];
    const firstDefName = firstDef?.name || String(firstUnit?.typeId || '?');

    // --- Reference selection-card derivations (from the unit's actual
    // task/tool/target/cargo fields; nothing is invented beyond the
    // villager default role below) ---
    const targetResourceFor = (u) => {
      if (!u || u.targetResourceId == null || !Array.isArray(state?.civResources)) return null;
      return state.civResources.find((r) => r && r.id === u.targetResourceId) || null;
    };
    const cargoTypeKeyFor = (u) => {
      if (!u) return null;
      if (u.carryType) return String(u.carryType).toLowerCase();
      const res = targetResourceFor(u);
      if (res?.type) return String(res.type).toLowerCase();
      if (u.action === 'forage') return 'food';
      if (u.action === 'chop') return 'wood';
      if (u.action === 'mine') return 'stone';
      return null;
    };
    const cargoLabelFor = (typeKey, res) => {
      if (res?.kind === 'carcass') return 'Food';
      switch (typeKey) {
        case 'food': case 'berry': case 'berries': return 'Berries';
        case 'wood': return 'Wood';
        case 'stone': return 'Stone';
        case 'gold': return 'Gold';
        case 'iron': return 'Iron';
        case 'oil': return 'Oil';
        default: return typeKey ? capitalize(typeKey) : 'Resources';
      }
    };
    const cargoIconFor = (typeKey) => {
      if (typeKey === 'food' || typeKey === 'berry' || typeKey === 'berries') return '🫐';
      return (typeKey && RES_ICON_BY_ID[typeKey]) || '🎒';
    };
    const sourceNameFor = (typeKey, res) => {
      if (res?.kind === 'carcass') return 'Deer Carcass';
      switch (typeKey || res?.type) {
        case 'food': return 'Berry Bush';
        case 'wood': return 'Wood';
        case 'stone': return 'Stone';
        case 'gold': return 'Gold Ore';
        case 'iron': return 'Iron Ore';
        case 'oil': return 'Oil';
        default: return typeKey ? capitalize(String(typeKey)) : 'Resource';
      }
    };
    const roleForUnit = (u, uDef) => {
      if (!u) return '';
      const explicit = u.job || u.task || u.profession;
      if (typeof explicit === 'string' && explicit.trim()) return capitalize(explicit.trim());
      const res = targetResourceFor(u);
      const tk = cargoTypeKeyFor(u);
      const explicitCarry = u.carryType ? String(u.carryType).toLowerCase() : null;
      if (u.targetDeerId != null || u.action === 'hunt') return 'Hunter';
      if (u.action === 'forage') return 'Forager';
      if (u.action === 'chop') return 'Woodcutter';
      if (u.action === 'mine') return 'Miner';
      // Explicit carried cargo outranks a (possibly stale) target node.
      if (explicitCarry === 'food' || explicitCarry === 'berry' || explicitCarry === 'berries') return 'Forager';
      if (explicitCarry === 'wood') return 'Woodcutter';
      if (explicitCarry === 'stone' || explicitCarry === 'gold' || explicitCarry === 'iron') return 'Miner';
      if (res?.kind === 'carcass' || (res && res.type === 'food')) return 'Forager';
      if (res?.type === 'wood') return 'Woodcutter';
      if (res?.type === 'stone' || res?.type === 'gold' || res?.type === 'iron') return 'Miner';
      if (u.action === 'build' || u.targetBuildingId != null) return 'Builder';
      if (tk === 'food' || tk === 'berry' || tk === 'berries') return 'Forager';
      if (tk === null && u.carryAmt > 0) return 'Forager';
      // Stone Age villagers default to foraging in the reference screens.
      if (u.typeId === 'villager' || u.typeId === 'citizen' || u.role === 'civilian' || uDef?.role === 'civilian') return 'Forager';
      return '';
    };
    const taskTextForUnit = (u) => {
      if (!u) return 'Idle';
      const res = targetResourceFor(u);
      const tk = cargoTypeKeyFor(u);
      if (u.targetDeerId != null || u.action === 'hunt') return 'Hunting (Deer)';
      if (u.action === 'haul') return `Hauling (${cargoLabelFor(tk, res)})`;
      if (res) return `Gathering (${sourceNameFor(tk, res)})`;
      if (u.action === 'forage') return 'Gathering (Berry Bush)';
      if (u.action === 'chop') return 'Gathering (Wood)';
      if (u.action === 'mine') return `Gathering (${sourceNameFor(tk, null)})`;
      if (u.targetBuildingId != null || u.action === 'build') {
        const bld = Array.isArray(state?.civBuildings)
          ? state.civBuildings.find((b) => b && b.id === u.targetBuildingId) || null
          : null;
        const bName = bld ? (BUILDING_BY_ID[bld.typeId]?.name || bld.typeId) : null;
        return bName ? `Building (${bName})` : 'Building';
      }
      if (Number(u.carryAmt) > 0 && u.action !== 'walk') {
        return `Hauling (${cargoLabelFor(tk, res)})`;
      }
      return formatUnitAction(u);
    };
    const title = document.createElement('div');
    title.className = 'campaign-sel-title campaign-sel-name';
    // Single selection: the unit NAME in caps plus its role from its
    // current task/tool (e.g. "VILLAGER (Forager)"); a group keeps the
    // team/count summary plus compact type breakdown.
    const singleRole = isSingleSel ? roleForUnit(firstUnit, firstDef) : '';
    let multiSummary = '';
    if (!isSingleSel) {
      const counts = new Map();
      for (let i = 0; i < selectedUnits.length; i++) {
        const su = selectedUnits[i];
        counts.set(su.typeId, (counts.get(su.typeId) || 0) + 1);
      }
      multiSummary = Array.from(counts.entries())
        .map(([tid, cnt]) => `${cnt}× ${UNIT_BY_ID[tid]?.name || tid}`)
        .join(', ');
    }
    const baseMultiTitle = allVillagers
      ? `Forager Team · ${selectedUnits.length}`
      : `Selected: ${selectedUnits.length} unit${selectedUnits.length === 1 ? '' : 's'}`;
    title.textContent = isSingleSel
      ? `${firstDefName.toUpperCase()}${singleRole ? ` (${singleRole})` : ''}`
      : baseMultiTitle;
    if (!isSingleSel && multiSummary) {
      const subSpan = document.createElement('span');
      subSpan.className = 'campaign-sel-breakdown';
      subSpan.textContent = ` · ${multiSummary}`;
      title.appendChild(subSpan);
    }
    title.title = isSingleSel
      ? `${firstDefName} #${firstUnit.id}`
      : `${baseMultiTitle}: ${multiSummary} — Right-click: Move/Gather/Attack · A: Attack-Move · S: Stop · Ctrl+1..9: Group`;
    wrap.appendChild(title);

    // Portrait tiles: illustrated unit sprite inside a framed badge.
    const portraits = document.createElement('div');
    portraits.className = 'campaign-sel-portraits';
    const shown = selectedUnits.slice(0, 14);
    const factionEraIdx = Number(faction?.eraIndex) || 0;
    for (let i = 0; i < shown.length; i++) {
      const u = shown[i];
      const uDef = UNIT_BY_ID[u.typeId];
      const defName = uDef?.name || String(u.typeId || '?');
      const uFaction = (Array.isArray(state?.civFactions) ? state.civFactions : []).find((f) => f && f.id === u.factionId) || null;
      const color = uFaction?.color || getFactionBadgeMeta(u.factionId).color;
      const uEra = Number.isFinite(Number(uFaction?.eraIndex)) ? Number(uFaction.eraIndex) : factionEraIdx;
      const maxHp = Number(u.maxHp ?? uDef?.hp) || 0;
      const curHp = maxHp > 0 ? Math.max(0, Math.round(Number(u.hp ?? maxHp))) : 0;
      const tile = document.createElement('div');
      tile.className = 'campaign-unit-portrait campaign-sel-portrait-square';
      tile.style.borderColor = color;
      tile.dataset.unitType = u.typeId;
      const tipText = `${defName} #${u.id}${maxHp > 0 ? ` — HP ${curHp}/${maxHp} attack attack` : ''}`;
      tile.title = tipText;
      tile.setAttribute('aria-label', tipText);
      appendIllustratedUnitIcon(tile, u.typeId, defName, uEra, color);
      if (!isSingleSel && maxHp > 0) {
        const pip = document.createElement('span');
        pip.className = 'campaign-portrait-hp';
        const pipFill = document.createElement('span');
        pipFill.className = 'campaign-portrait-hp-fill';
        pipFill.style.width = `${Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100)).toFixed(0)}%`;
        pip.appendChild(pipFill);
        tile.appendChild(pip);
      }
      portraits.appendChild(tile);
    }
    if (selectedUnits.length > shown.length) {
      const more = document.createElement('div');
      more.className = 'campaign-unit-portrait campaign-unit-portrait-more';
      more.title = `${selectedUnits.length - shown.length} more selected`;
      more.textContent = `+${selectedUnits.length - shown.length}`;
      portraits.appendChild(more);
    }
    wrap.appendChild(portraits);

    // Single-unit detail lines (campaign bottom-bar selection card):
    // the green HP bar sits under the square portrait, the info column
    // carries a red-heart "cur/max" line, the carried-inventory line when
    // the unit actually carries something, and an attack/armor/range
    // stats row. Group selections keep just title/portraits/task.
    if (isSingleSel && firstUnit) {
      const maxHpSel = Number(firstUnit.maxHp ?? firstDef?.hp) || 0;
      if (maxHpSel > 0) {
        const curHpSel = Math.max(0, Math.round(Number(firstUnit.hp ?? maxHpSel)));
        const hpBarSel = document.createElement('div');
        hpBarSel.className = 'civ-hp-bar campaign-sel-hp-bar';
        const hpFillSel = document.createElement('div');
        hpFillSel.className = 'civ-hp-fill';
        hpFillSel.style.width = `${Math.max(0, Math.min(100, (curHpSel / Math.max(1, maxHpSel)) * 100)).toFixed(1)}%`;
        hpBarSel.appendChild(hpFillSel);
        portraits.appendChild(hpBarSel);
        const hpRow = document.createElement('div');
        hpRow.className = 'campaign-sel-hp-row';
        const hpHeartSel = document.createElement('span');
        hpHeartSel.className = 'campaign-sel-hp-heart';
        hpHeartSel.textContent = '❤';
        const hpTextSel = document.createElement('span');
        hpTextSel.className = 'campaign-sel-hp-text';
        hpTextSel.textContent = `${curHpSel}/${maxHpSel}`;
        hpRow.append(hpHeartSel, hpTextSel);
        wrap.appendChild(hpRow);
      }

      const carryAmtSel = Math.floor(Number(firstUnit.carryAmt) || 0);
      const carryTypeSel = cargoTypeKeyFor(firstUnit);
      if (carryAmtSel > 0 || firstUnit.carryType || carryTypeSel) {
        const carryCapSel = Number(firstUnit.carryCap ?? firstDef?.carryCap) || 10;
        const invLine = document.createElement('div');
        invLine.className = 'campaign-sel-inventory';
        invLine.textContent = `${cargoIconFor(carryTypeSel)} ${carryAmtSel}/${carryCapSel} ${cargoLabelFor(carryTypeSel, targetResourceFor(firstUnit))}`;
        wrap.appendChild(invLine);
      }

      const atkSel = Number(firstUnit.attack ?? firstDef?.attack);
      const armSel = Number(firstUnit.armor ?? firstDef?.armor);
      const rngSel = Number(firstUnit.range ?? firstDef?.range);
      const dmgTypeRaw = getUnitDamageType(firstDef);
      const dmgTypeSel = dmgTypeRaw ? dmgTypeRaw[0].toUpperCase() + dmgTypeRaw.slice(1) : '';
      if (Number.isFinite(atkSel) || Number.isFinite(armSel) || Number.isFinite(rngSel) || dmgTypeSel) {
        const fmtStat = (/** @type {number} */ v) => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '—');
        const statsLine = document.createElement('div');
        statsLine.className = 'campaign-sel-stats';
        statsLine.title = 'Attack / Armor / Range';
        statsLine.textContent = `⚔ ${fmtStat(atkSel)} · 🛡 ${fmtStat(armSel)} · ➶ ${fmtStat(rngSel)}${dmgTypeSel ? ` · ${dmgTypeSel} attack attack` : ''}`;
        wrap.appendChild(statsLine);
      }
      // Support effects from shared config constants (single source).
      const selTypeId = String(firstUnit.typeId ?? firstDef?.id ?? '');
      let auraTextSel = '';
      if (selTypeId === 'shaman' && SHAMAN_HEALING_PULSE) {
        const hpPerSec = Math.round((SHAMAN_HEALING_PULSE.healAmountPerInterval * BASE_TPS / SHAMAN_HEALING_PULSE.healIntervalTicks) * 10) / 10;
        auraTextSel = `✚ Regen: +${hpPerSec} HP/s · ${SHAMAN_HEALING_PULSE.healRadius} tiles`;
      } else if (selTypeId === 'chieftain') {
        auraTextSel = `⚑ ${GENERAL_AURA_RADIUS} tiles · +${Math.round((GENERAL_DAMAGE_DEALT_MULT - 1) * 100)}% attack · −${Math.round((1 - GENERAL_DAMAGE_TAKEN_MULT) * 100)}% damage taken`;
      }
      if (auraTextSel) {
        const auraLine = document.createElement('div');
        auraLine.className = 'campaign-sel-stats';
        auraLine.title = selTypeId === 'shaman' ? 'Nearby wounded allies slowly regain health' : 'Nearby allies fight stronger';
        auraLine.textContent = auraTextSel;
        wrap.appendChild(auraLine);
      }
    }

    const taskLine = document.createElement('div');
    taskLine.className = 'campaign-sel-task';
    taskLine.textContent = `Task: ${taskTextForUnit(selectedUnits[0])}`;
    wrap.appendChild(taskLine);

    const hasOrderHandler = typeof ctx.game?.civOrder === 'function' || typeof ctx.game?.dispatch === 'function';
    if (hasOrderHandler) {
      const ids = selectedUnits.map((u) => u.id).filter((id) => Number.isFinite(Number(id)));
      const anchor = selectedUnits[0];
      const playerFid = faction?.id ?? PLAYER_FACTION_ID;
      const distTo = (x, y) => Math.hypot((Number(x) || 0) - (Number(anchor?.x) || 0), (Number(y) || 0) - (Number(anchor?.y) || 0));

      // Nearest live resource node to the first selected unit (same
      // search the right-click gather order performs around the click).
      let nearestRes = null;
      let nearestResDist = Infinity;
      const resList = Array.isArray(state?.civResources) ? state.civResources : [];
      for (let i = 0; i < resList.length; i++) {
        const r = resList[i];
        if (!r || (Number.isFinite(r.amount) && r.amount <= 0)) continue;
        const d = distTo(r.x, r.y);
        if (d < nearestResDist) { nearestResDist = d; nearestRes = r; }
      }

      // Reference 4x2 command grid targets, all computed from live state:
      // the nearest damaged own building (Repair), and the nearest own
      // drop-off for the carried cargo type (Deposit). Buttons whose
      // target does not exist right now stay disabled with a tooltip.
      const bldList = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      const buildingCentre = (b) => ({
        x: (Number(b?.x) || 0) + ((Number(b?.w) || 2) * 0.5),
        y: (Number(b?.y) || 0) + ((Number(b?.h) || 2) * 0.5),
      });
      let nearestDamaged = null;
      let nearestDamagedDist = Infinity;
      for (let i = 0; i < bldList.length; i++) {
        const b = bldList[i];
        if (!b || b.factionId !== playerFid || !b.completed || (b.hp !== undefined && b.hp <= 0)) continue;
        const bMaxHp = Number(b.maxHp ?? BUILDING_BY_ID[b.typeId]?.hp) || 0;
        if (!(bMaxHp > 0) || !(Number(b.hp ?? bMaxHp) < bMaxHp)) continue;
        const c = buildingCentre(b);
        const d = distTo(c.x, c.y);
        if (d < nearestDamagedDist) { nearestDamagedDist = d; nearestDamaged = b; }
      }
      const cargoCarrier = selectedUnits.find((u) => (Number(u?.carryAmt) > 0) || u?.carryType) || anchor;
      const cargoTypeForDeposit = cargoTypeKeyFor(cargoCarrier);
      const hasCargo = selectedUnits.some((u) => (Number(u?.carryAmt) > 0) || !!u?.carryType);
      let nearestDropoff = null;
      {
        let bestTier = Infinity;
        let bestDist = Infinity;
        for (let i = 0; i < bldList.length; i++) {
          const b = bldList[i];
          if (!b || b.factionId !== playerFid || !b.completed || (b.hp !== undefined && b.hp <= 0)) continue;
          const drops = BUILDING_BY_ID[b.typeId]?.dropoffResources;
          const accepts = Array.isArray(drops)
            ? (cargoTypeForDeposit && (drops.includes(cargoTypeForDeposit) || drops.includes('all'))
              ? 0
              : drops.length > 0 ? 1 : 2)
            : 2;
          const c = buildingCentre(b);
          const d = distTo(c.x, c.y);
          if (accepts < bestTier || (accepts === bestTier && d < bestDist)) {
            bestTier = accepts;
            bestDist = d;
            nearestDropoff = b;
          }
        }
      }
      const dropoffCentre = nearestDropoff ? buildingCentre(nearestDropoff) : null;
      const dropoffName = nearestDropoff
        ? (BUILDING_BY_ID[nearestDropoff.typeId]?.name || nearestDropoff.typeId)
        : null;

      const cmdRow = document.createElement('div');
      cmdRow.className = 'campaign-sel-commands campaign-cmd-grid';

      // Row 1: Move, Stop, Attack, Repair.
      cmdRow.appendChild(makeCampaignCommandButton('move', 'Move', 'Move — then click a destination on the map', () => {
        armCampaignOrder({ kind: 'move', unitIds: ids.slice() });
      }));

      cmdRow.appendChild(makeCampaignCommandButton('stop', 'Stop', 'Stop — halt and stand idle', () => {
        if (issueCampaignCivOrder(ids, { type: 'stop' })) ctx.refresh();
      }));

      // Attack arms an attack-move: through the RTS controller when the
      // controller itself holds this selection (its right-click then
      // issues the order), and always through the map-click catcher so
      // externally-set campaign selections work the same way.
      const attackBtn = makeCampaignCommandButton(
        'attack',
        'Attack',
        'Attack-Move — then click a destination on the map',
        () => {
          const ctrlIds = Array.isArray(rtsController?.getSelection?.()?.selectedUnitIds)
            ? rtsController.getSelection().selectedUnitIds
            : [];
          const ctrlHoldsSel = ids.length > 0 && ids.every((id) => ctrlIds.includes(id));
          if (ctrlHoldsSel && typeof rtsController?.setAttackMoveArmed === 'function') {
            try {
              orders.setControllerAttackMoveArmed(Boolean(rtsController.setAttackMoveArmed(true)));
            } catch (_) {
              orders.setControllerAttackMoveArmed(false);
            }
          }
          armCampaignOrder({ kind: 'attack-move', unitIds: ids.slice() });
          ctx.refresh();
        },
      );
      attackBtn.classList.toggle(
        'active',
        orders.getArmed()?.kind === 'attack-move' || Boolean(rtsController?.getSelection?.()?.attackMoveArmed),
      );
      cmdRow.appendChild(attackBtn);

      // Repair: enabled only when a damaged own building exists; sends
      // the selected villagers to it with the build order (the existing
      // order a villager uses to work on a friendly building).
      const repairBtn = makeCampaignCommandButton(
        'repair',
        'Repair',
        nearestDamaged
          ? `Repair the nearest damaged ${BUILDING_BY_ID[nearestDamaged.typeId]?.name || nearestDamaged.typeId}`
          : 'Repair — no damaged own building',
        () => {
          if (!nearestDamaged) return;
          if (issueCampaignCivOrder(ids, { type: 'build', buildingId: nearestDamaged.id })) ctx.refresh();
        },
      );
      repairBtn.disabled = !nearestDamaged;
      cmdRow.appendChild(repairBtn);

      // Row 2: Economic, Military, Gather, Deposit. Economic/Military
      // open the build menu tab of that kind (workshops / defense — the
      // same tab handler the build-menu category tabs use).
      cmdRow.appendChild(makeCampaignCommandButton('build-economic', 'Economic', 'Economic — show Workshops in the build menu', () => {
        setCampaignBuildTab('workshops');
      }));
      cmdRow.appendChild(makeCampaignCommandButton('build-military', 'Military', 'Military — show Defense in the build menu', () => {
        setCampaignBuildTab('defense');
      }));

      const gatherBtn = makeCampaignCommandButton(
        'gather',
        'Gather',
        nearestRes ? `Gather the nearest ${nearestRes.type || nearestRes.resourceType || 'resource'} node` : 'No resource node found to gather',
        () => {
          if (!nearestRes) return;
          if (issueCampaignCivOrder(ids, { type: 'gather', resourceId: nearestRes.id })) ctx.refresh();
        },
      );
      gatherBtn.disabled = !nearestRes;
      cmdRow.appendChild(gatherBtn);

      // Deposit returns the carried cargo to the nearest own drop-off
      // that accepts it (civOrder return_home aimed at that building).
      const depositBtn = makeCampaignCommandButton(
        'deposit',
        'Deposit',
        !hasCargo
          ? 'Deposit — no cargo to return'
          : dropoffCentre
            ? `Deposit cargo at the nearest drop-off (${dropoffName})`
            : 'Deposit — no drop-off building found',
        () => {
          if (!hasCargo || !dropoffCentre) return;
          if (issueCampaignCivOrder(ids, { type: 'return_home', x: dropoffCentre.x, y: dropoffCentre.y })) ctx.refresh();
        },
      );
      depositBtn.disabled = !hasCargo || !dropoffCentre;
      cmdRow.appendChild(depositBtn);

      // Unload only exists for a selected transport ship: reuse the
      // inspector's disembark dispatch (civDisembarkTransport). Villagers
      // and land units get exactly the eight reference commands above.
      if (isSingleSel && firstUnit?.typeId === 'transport_ship') {
        const passengerCount = Array.isArray(firstUnit.passengers)
          ? firstUnit.passengers.length
          : (Number(firstUnit.passengerCount) || 0);
        const unloadBtn = makeCampaignCommandButton(
          'unload',
          'Unload',
          passengerCount > 0 ? 'Unload all passengers onto nearby shore' : 'No passengers to unload',
          () => {
            if (typeof ctx.game?.dispatch === 'function') {
              ctx.game.dispatch('civDisembarkTransport', { transportId: firstUnit.id, x: firstUnit.x, y: firstUnit.y });
            } else if (typeof ctx.game?.civDisembarkTransport === 'function') {
              ctx.game.civDisembarkTransport({ transportId: firstUnit.id, x: firstUnit.x, y: firstUnit.y });
            } else {
              return;
            }
            playCivSfx('order');
            ctx.invalidateSelection();
            ctx.refresh();
          },
        );
        unloadBtn.disabled = passengerCount <= 0;
        cmdRow.appendChild(unloadBtn);
      }

      wrap.appendChild(cmdRow);
    }

    parent.appendChild(wrap);
  }

  return appendCampaignUnitSelectionHeader;
}
