/** Inspector card for a selected resource node. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { nearestPlayerVillager } from '../viewModels.js';

export function createResourceInspector(ctx, { selBody }) {
  const { rtsController } = ctx;

  const RES_NODE_NAMES = { food: 'Berry Bush', berry: 'Berry Bush', berries: 'Berry Bush', wood: 'Timber', stone: 'Stone Outcrop', gold: 'Gold Vein', iron: 'Iron Deposit', coal: 'Coal Seam', oil: 'Oil Deposit' };
  const RES_NODE_UNITS = { food: 'Food', berry: 'Food', berries: 'Food', wood: 'Wood', stone: 'Stone', gold: 'Gold', iron: 'Iron', coal: 'Coal', oil: 'Oil' };

  /** Resource-object inspector (berry bush, stone outcrop, ore...): remaining amount, gatherers, one-tap assign. */
  function renderResourceInspector(node, state) {
    const card = document.createElement('div');
    card.className = 'civ-tree-card civ-res-card';
    const info = document.createElement('div');
    info.className = 'civ-tree-info';
    const key = String(node.type || node.resourceType || 'food');
    const title = document.createElement('div');
    title.className = 'civ-tree-title';
    title.textContent = RES_NODE_NAMES[key] || (key.charAt(0).toUpperCase() + key.slice(1) + ' Node');
    const amt = document.createElement('div');
    amt.className = 'civ-tree-wood civ-res-amount';
    const max = Number.isFinite(node.maxAmount) ? node.maxAmount : node.amount;
    amt.textContent = Math.ceil(node.amount) + ' / ' + Math.ceil(max) + ' ' + (RES_NODE_UNITS[key] || key);
    const gatherers = (Array.isArray(state?.civUnits) ? state.civUnits : []).filter((u) => u && u.action !== 'dead' && (u.targetResourceId === node.id || u.resourceId === node.id || u.gatherTargetId === node.id)).length;
    const gat = document.createElement('div');
    gat.className = 'civ-sel-hint civ-res-gatherers';
    gat.textContent = 'Gatherers: ' + gatherers;
    const actions = document.createElement('div');
    actions.className = 'civ-tree-actions';
    const send = document.createElement('button');
    send.type = 'button';
    send.className = 'civ-mini-btn civ-tree-send';
    send.dataset.action = 'send-villager-resource';
    send.textContent = 'Assign Nearest Villager';
    send.addEventListener('click', () => {
      const v = nearestPlayerVillager(ctx.game?.state, node.x, node.y);
      if (!v) return;
      ctx.game?.civOrder?.([v.id], { type: 'gather', resourceId: node.id });
      playCivSfx('order', { orderType: 'gather' });
      ctx.invalidateSelection();
    });
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'civ-mini-btn civ-tree-clear';
    clear.dataset.action = 'deselect-resource';
    clear.textContent = 'Deselect';
    clear.addEventListener('click', () => { rtsController?.clearSelection?.(); ctx.invalidateSelection(); });
    actions.append(send, clear);
    info.append(title, amt, gat, actions);
    card.appendChild(info);
    selBody.appendChild(card);
  }

  return renderResourceInspector;
}
