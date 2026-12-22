/** Selection section of the command bar: header hotbar and the scrolling body. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { focusCameraOnTile } from '../camera.js';
import { PLAYER_FACTION_ID } from '../data.js';
import { isMilitaryUnit } from '../format.js';

export function createSelectionSection(ctx, { cgStrip }) {
  const { renderer, rtsController } = ctx;

  const selSection = document.createElement('div');
  selSection.className = 'civ-cmd-section civ-cmd-select';
  const selHeader = document.createElement('div');
  selHeader.className = 'civ-cmd-header';
  const selTitle = document.createElement('span');
  selTitle.textContent = 'Selection & Training';
  const quickHotbar = document.createElement('div');
  quickHotbar.className = 'civ-quick-hotbar';

  const allArmyBtn = document.createElement('button');
  allArmyBtn.type = 'button';
  allArmyBtn.className = 'civ-mini-btn civ-quick-btn';
  allArmyBtn.dataset.action = 'select-all-army';
  allArmyBtn.textContent = '⚔️ All Army';
  allArmyBtn.title = 'Select all living player military units';
  allArmyBtn.addEventListener('click', () => {
    const units = Array.isArray(ctx.game?.state?.civUnits) ? ctx.game.state.civUnits : [];
    const armyIds = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
      if (isMilitaryUnit(u)) armyIds.push(u.id);
    }
    if (armyIds.length === 0) return;
    rtsController?.selectUnits?.(armyIds);
    playCivSfx('select');
    ctx.invalidateSelection();
    ctx.refresh();
  });

  const idleVillBtn = document.createElement('button');
  idleVillBtn.type = 'button';
  idleVillBtn.className = 'civ-mini-btn civ-quick-btn';
  idleVillBtn.dataset.action = 'select-idle-villagers';
  idleVillBtn.textContent = '👷 Idle Villagers';
  idleVillBtn.title = 'Focus next idle villager (.)';
  idleVillBtn.addEventListener('click', () => {
    if (typeof rtsController?.focusNextIdleVillager === 'function') {
      rtsController.focusNextIdleVillager();
      playCivSfx('select');
      ctx.invalidateSelection();
      ctx.refresh();
      return;
    }
    const units = Array.isArray(ctx.game?.state?.civUnits) ? ctx.game.state.civUnits : [];
    const idleVillagers = units.filter(
      (u) => u && u.factionId === PLAYER_FACTION_ID && u.typeId === 'villager' && u.action === 'idle',
    );
    if (idleVillagers.length === 0) return;
    const target = idleVillagers[ctx.idleCycleIndex % idleVillagers.length];
    ctx.idleCycleIndex = (ctx.idleCycleIndex + 1) % idleVillagers.length;
    rtsController?.selectUnits?.([target.id]);
    focusCameraOnTile(ctx.game, renderer, target.x, target.y);
    playCivSfx('select');
    ctx.invalidateSelection();
    ctx.refresh();
  });

  quickHotbar.append(cgStrip, allArmyBtn, idleVillBtn);
  selHeader.append(selTitle, quickHotbar);

  const selBody = document.createElement('div');
  selBody.className = 'civ-sel-body';
  selSection.append(selHeader, selBody);

  return { el: selSection, body: selBody };
}
