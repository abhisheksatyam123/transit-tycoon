/** Control group pills (Ctrl+1..5) in the selection header. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { PLAYER_FACTION_ID } from '../data.js';

export function createControlGroups(ctx) {
  const { rtsController } = ctx;

  const cgStrip = document.createElement('div');
  cgStrip.className = 'civ-cg-strip';
  const cgButtons = new Map();

  /** Read-only; writes go through `game.civSetControlGroup`. */
  function getControlGroupsStore(state) {
    return state?.civRts?.controlGroups || null;
  }

  function assignControlGroup(groupNum) {
    const state = ctx.game?.state;
    if (!state) return;
    const sel = rtsController?.getSelection?.();
    const ids = Array.isArray(sel?.selectedUnitIds) ? sel.selectedUnitIds : [];
    const units = Array.isArray(state.civUnits) ? state.civUnits : [];
    const aliveSet = new Set(
      units.filter((u) => u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead').map((u) => u.id)
    );
    const cleanIds = ids.filter((id) => aliveSet.has(id));
    if (cleanIds.length === 0) return;
    ctx.game.civSetControlGroup(groupNum, cleanIds);
    playCivSfx('select');
    updateControlGroupStrip(state);
  }

  function recallControlGroup(groupNum) {
    const state = ctx.game?.state;
    if (!state) return;
    const store = getControlGroupsStore(state);
    const rawIds = Array.isArray(store?.[String(groupNum)]) ? store[String(groupNum)] : [];
    const units = Array.isArray(state.civUnits) ? state.civUnits : [];
    const aliveSet = new Set(
      units.filter((u) => u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead').map((u) => u.id)
    );
    const aliveIds = rawIds.filter((id) => aliveSet.has(id));
    if (store && aliveIds.length !== rawIds.length) ctx.game.civSetControlGroup(groupNum, aliveIds);
    if (aliveIds.length === 0) return;
    rtsController?.selectUnits?.(aliveIds);
    playCivSfx('select');
    ctx.invalidateSelection();
    ctx.refresh();
  }

  function updateControlGroupStrip(state) {
    const store = getControlGroupsStore(state);
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    const aliveSet = new Set(
      units.filter((u) => u && u.factionId === PLAYER_FACTION_ID && u.action !== 'dead').map((u) => u.id)
    );
    for (let g = 1; g <= 5; g++) {
      const entry = cgButtons.get(g);
      if (!entry) continue;
      const rawIds = Array.isArray(store?.[String(g)]) ? store[String(g)] : [];
      const count = rawIds.filter((id) => aliveSet.has(id)).length;
      entry.btn.textContent = count > 0 ? `${g}·${count}` : String(g);
      entry.btn.classList.toggle('has-units', count > 0);
      entry.btn.title = count > 0
        ? `Group ${g} (${count} units) — Click or press ${g} to select, Ctrl+${g} or + to assign`
        : `Group ${g} (empty) — Ctrl+Click or + to assign selected units`;
    }
  }

  for (let g = 1; g <= 5; g++) {
    const pill = document.createElement('div');
    pill.className = 'civ-cg-pill';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'civ-mini-btn civ-cg-btn';
    btn.dataset.controlGroup = String(g);
    btn.textContent = String(g);
    btn.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey) assignControlGroup(g);
      else recallControlGroup(g);
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'civ-mini-btn civ-cg-add';
    addBtn.dataset.assignGroup = String(g);
    addBtn.textContent = '+';
    addBtn.title = `Assign selected units to Group ${g} (Ctrl+${g})`;
    addBtn.addEventListener('click', () => assignControlGroup(g));

    pill.append(btn, addBtn);
    cgStrip.appendChild(pill);
    cgButtons.set(g, { pill, btn, addBtn });
  }

  return { el: cgStrip, update: updateControlGroupStrip };
}
