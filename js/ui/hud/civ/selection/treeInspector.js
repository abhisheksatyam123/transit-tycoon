/** Inspector card for a selected tree grove. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { hudIcon } from '../../../hudIcons.js';
import { nearestPlayerVillager } from '../viewModels.js';

export function createTreeInspector(ctx, { selBody }) {
  const { rtsController } = ctx;

  const TREE_SPECIES_NAMES = {
    oak: 'Oak Grove',
    pine: 'Pine Stand',
    birch: 'Birch Woodland',
    mixed: 'Mixed Timber Grove',
  };
  const TREE_STAGE_TAGS = ['Stump', 'Sparse', 'Thinned', 'Lush'];

  function treeThumbSvg(species, stage) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', '44');
    svg.setAttribute('height', '44');
    const mk = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
      svg.appendChild(el);
    };
    mk('ellipse', { cx: 26, cy: 41, rx: 15, ry: 4, fill: 'rgba(30,20,10,0.35)' });
    if (stage <= 0) {
      mk('ellipse', { cx: 24, cy: 37, rx: 8, ry: 4, fill: '#7a5632', stroke: '#2e1c0d', 'stroke-width': 1.4 });
      mk('ellipse', { cx: 24, cy: 35, rx: 6, ry: 2.6, fill: '#c9a46c', stroke: '#2e1c0d', 'stroke-width': 1 });
      return svg;
    }
    mk('rect', { x: 21.5, y: 28, width: 5, height: 11, rx: 1.5, fill: '#6b4a2b', stroke: '#2e1c0d', 'stroke-width': 1.2 });
    const col = species === 'pine' ? '#3f6b46' : species === 'birch' ? '#9db45a' : species === 'mixed' ? '#5f8a4a' : '#4f8a3c';
    const r = 6 + stage * 2.2;
    if (species === 'pine') {
      mk('polygon', { points: '24,4 ' + (24 + r + 2) + ',32 ' + (24 - r - 2) + ',32', fill: col, stroke: '#2e1c0d', 'stroke-width': 1.3 });
    } else {
      mk('circle', { cx: 24, cy: 22, r: r, fill: col, stroke: '#2e1c0d', 'stroke-width': 1.3 });
      mk('circle', { cx: 21, cy: 19, r: r * 0.45, fill: 'rgba(255,255,220,0.25)' });
    }
    return svg;
  }

  function renderTreeInspector(grove, state) {
    const card = document.createElement('div');
    card.className = 'civ-tree-card';
    const thumb = document.createElement('div');
    thumb.className = 'civ-tree-thumb';
    thumb.appendChild(treeThumbSvg(grove.species, grove.stage));
    const info = document.createElement('div');
    info.className = 'civ-tree-info';
    const titleRow = document.createElement('div');
    titleRow.className = 'civ-tree-title-row';
    const title = document.createElement('div');
    title.className = 'civ-tree-title';
    title.textContent = grove.stage === 0 ? 'Felled Tree Stump' : (TREE_SPECIES_NAMES[grove.species] || 'Timber Grove');
    const tag = document.createElement('span');
    tag.className = 'civ-tree-tag stage-' + grove.stage;
    tag.textContent = TREE_STAGE_TAGS[Math.max(0, Math.min(3, grove.stage))];
    titleRow.append(title, tag);
    const wood = document.createElement('div');
    wood.className = 'civ-tree-wood';
    const ic = hudIcon('wood');
    if (ic) { ic.classList.add('civ-tree-wood-ico'); wood.appendChild(ic); }
    const txt = document.createElement('span');
    txt.textContent = Math.ceil(grove.amount) + ' / ' + grove.maxAmount + ' Wood';
    wood.appendChild(txt);
    const bar = document.createElement('div');
    bar.className = 'civ-tree-bar';
    const fill = document.createElement('div');
    fill.className = 'civ-tree-bar-fill';
    const frac = grove.maxAmount > 0 ? Math.max(0, Math.min(1, grove.amount / grove.maxAmount)) : 0;
    fill.style.width = Math.round(frac * 100) + '%';
    bar.appendChild(fill);
    const hint = document.createElement('div');
    hint.className = 'civ-sel-hint civ-tree-hint';
    hint.textContent = grove.amount > 0
      ? 'Right-click any forest tree with Villagers to harvest'
      : 'Nothing left to harvest here.';
    const actions = document.createElement('div');
    actions.className = 'civ-tree-actions';
    if (grove.amount > 0) {
      const send = document.createElement('button');
      send.type = 'button';
      send.className = 'civ-mini-btn civ-tree-send';
      send.dataset.action = 'send-villager-tree';
      send.textContent = 'Send Nearest Villager';
      send.title = 'Order the nearest idle villager to chop this grove';
      send.addEventListener('click', () => {
        const st = ctx.game?.state;
        const v = nearestPlayerVillager(st, grove.tx, grove.ty);
        if (!v) return;
        ctx.game?.civOrder?.([v.id], { type: 'gather', treeTileX: grove.tx, treeTileY: grove.ty });
        playCivSfx('order', { orderType: 'gather' });
        ctx.invalidateSelection();
      });
      actions.appendChild(send);
    }
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'civ-mini-btn civ-tree-clear';
    clear.dataset.action = 'deselect-tree';
    clear.textContent = 'Deselect';
    clear.title = 'Deselect tree (Esc)';
    clear.addEventListener('click', () => {
      rtsController?.clearSelection?.();
      ctx.invalidateSelection();
    });
    actions.appendChild(clear);
    info.append(titleRow, wood, bar, hint, actions);
    card.append(thumb, info);
    selBody.appendChild(card);
  }

  return renderTreeInspector;
}
