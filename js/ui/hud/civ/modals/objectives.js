/** Objectives and victory progress modal. */

import { ensureCivVictoryModule, readObjectivesSnapshot } from '../simModules.js';

export function createObjectivesModal(ctx) {

  let objectivesModalOpen = false;
  let lastObjectivesSignature = '';

  // ---- 7. Objectives & Victory Progress Modal ----
  const objectivesModal = document.createElement('div');
  objectivesModal.className = 'civ-obj-modal';
  objectivesModal.hidden = true;
  objectivesModal.setAttribute('role', 'dialog');
  objectivesModal.setAttribute('aria-modal', 'true');
  objectivesModal.setAttribute('aria-label', 'Objectives and Victory Progress');

  const objectivesDialog = document.createElement('div');
  objectivesDialog.className = 'civ-obj-dialog';

  const objectivesHeader = document.createElement('div');
  objectivesHeader.className = 'civ-tech-header';
  const objectivesTitleWrap = document.createElement('div');
  objectivesTitleWrap.className = 'civ-tech-title-wrap';
  const objectivesTitle = document.createElement('h2');
  objectivesTitle.className = 'civ-tech-title';
  objectivesTitle.textContent = '🎯 Objectives & Victory Progress';
  const objectivesSubtitle = document.createElement('div');
  objectivesSubtitle.className = 'civ-tech-subtitle';
  objectivesSubtitle.textContent = 'Live scenario milestones and victory path progress';
  objectivesTitleWrap.append(objectivesTitle, objectivesSubtitle);

  const objectivesCloseBtn = document.createElement('button');
  objectivesCloseBtn.type = 'button';
  objectivesCloseBtn.className = 'civ-rts-btn';
  objectivesCloseBtn.textContent = '✕ Close';
  objectivesCloseBtn.addEventListener('click', () => closeObjectives());
  objectivesHeader.append(objectivesTitleWrap, objectivesCloseBtn);

  const objectivesBody = document.createElement('div');
  objectivesBody.className = 'civ-obj-body';

  objectivesDialog.append(objectivesHeader, objectivesBody);
  objectivesModal.appendChild(objectivesDialog);
  objectivesModal.addEventListener('click', (e) => {
    if (e.target === objectivesModal) closeObjectives();
  });

  function renderObjectivesModal() {
    if (!objectivesModalOpen) return;
    const state = ctx.game?.state;
    const snap = readObjectivesSnapshot(state);
    const list = Array.isArray(snap?.objectives) ? snap.objectives : [];
    const sig = JSON.stringify(list);
    if (sig === lastObjectivesSignature) return;
    lastObjectivesSignature = sig;

    objectivesBody.replaceChildren();
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'civ-war-empty';
      empty.textContent = 'No active scenario objectives yet.';
      objectivesBody.appendChild(empty);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'civ-obj-list';
    for (let i = 0; i < list.length; i++) {
      const obj = list[i];
      if (!obj) continue;
      const done = Boolean(obj.done || obj.completed);
      const pct = Math.max(0, Math.min(100, Math.round(Number(obj.pct ?? (obj.target > 0 ? ((Number(obj.progress) || 0) / obj.target) * 100 : (done ? 100 : 0))) || 0)));

      const row = document.createElement('div');
      row.className = `civ-obj-row${done ? ' is-done' : ''}`;

      const head = document.createElement('div');
      head.className = 'civ-obj-row-head';

      const check = document.createElement('span');
      check.className = 'civ-obj-check';
      check.textContent = done ? '☑' : '☐';

      const title = document.createElement('span');
      title.className = 'civ-obj-title';
      title.textContent = obj.title || obj.label || obj.id || `Objective ${i + 1}`;

      const metric = document.createElement('span');
      metric.className = 'civ-obj-metric';
      if (obj.target != null && obj.progress != null) {
        metric.textContent = `${obj.progress} / ${obj.target} (${pct}%)`;
      } else {
        metric.textContent = `${pct}%`;
      }

      head.append(check, title, metric);
      row.appendChild(head);

      if (obj.description || obj.desc) {
        const desc = document.createElement('div');
        desc.className = 'civ-obj-desc';
        desc.textContent = obj.description || obj.desc;
        row.appendChild(desc);
      }

      const bar = document.createElement('div');
      bar.className = 'civ-obj-bar';
      const fill = document.createElement('div');
      fill.className = 'civ-obj-bar-fill';
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      row.appendChild(bar);

      wrap.appendChild(row);
    }
    objectivesBody.appendChild(wrap);
  }

  function openObjectives() {
    ctx.modals.closeOthers('objectives');
    objectivesModalOpen = true;
    objectivesModal.hidden = false;
    lastObjectivesSignature = '';
    ensureCivVictoryModule(() => {
      if (objectivesModalOpen) {
        lastObjectivesSignature = '';
        renderObjectivesModal();
      }
    });
    renderObjectivesModal();
  }

  function closeObjectives() {
    objectivesModalOpen = false;
    objectivesModal.hidden = true;
  }

  function toggleObjectives() {
    if (objectivesModalOpen) closeObjectives();
    else openObjectives();
  }

  return {
    el: objectivesModal,
    open: openObjectives,
    close: closeObjectives,
    toggle: toggleObjectives,
    render: renderObjectivesModal,
    isOpen: () => objectivesModalOpen,
    invalidate: () => { lastObjectivesSignature = ''; },
  };
}
