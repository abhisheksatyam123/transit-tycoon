/** Selection body for two or more units. */

import { UNIT_BY_ID } from '../data.js';

export function renderGroup(view) {
  const {
    selBody,
    restoreScroll,
    sel,
    state,
    faction,
    isCampaignSel,
    selectedUnits,
    appendCampaignUnitSelectionHeader,
    appendFormationAndStanceControls,
  } = view;

    const counts = new Map();
    for (let i = 0; i < selectedUnits.length; i++) {
      const u = selectedUnits[i];
      counts.set(u.typeId, (counts.get(u.typeId) || 0) + 1);
    }
    const breakdown = Array.from(counts.entries())
      .map(([tid, cnt]) => `${cnt}× ${UNIT_BY_ID[tid]?.name || tid}`)
      .join(', ');
    if (isCampaignSel) {
      appendCampaignUnitSelectionHeader(selBody, selectedUnits, state, faction);
    } else {
      const sum = document.createElement('div');
      sum.className = 'civ-sel-summary';
      sum.textContent = `Selected (${selectedUnits.length}): ${breakdown}`;
      const hint = document.createElement('div');
      hint.className = 'civ-sel-hint';
      hint.textContent = 'Right-click: Move/Gather/Attack • A: Attack-Move • S: Stop • Ctrl+1..9: Group';
      selBody.append(sum, hint);
    }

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
