/** 8-Era Industrial Tech Tree modal. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { CIV_ERAS, CIV_TECHS, canResearchCivTech } from '../../../../config/civ/civRtsEras.js';
import { BUILDINGS_BY_TECH_REQ, TECH_BY_ID, UNITS_BY_TECH_REQ } from '../data.js';
import {
  countUnlockedInEra,
  formatCostCompact,
  formatEraYear,
  isUnitDefFirearms,
  isUnitDefMounted,
} from '../format.js';

export function createTechTreeModal(ctx) {
  const { getPlayerFaction } = ctx;

  let techModalOpen = false;
  let lastTechSignature = '';

  // ---- 3. 8-Era Industrial Tech Tree Modal ----
  const techModal = document.createElement('div');
  techModal.className = 'civ-tech-modal';
  techModal.hidden = true;
  techModal.setAttribute('role', 'dialog');
  techModal.setAttribute('aria-modal', 'true');
  techModal.setAttribute('aria-label', 'Industrial Tech Tree');

  const techDialog = document.createElement('div');
  techDialog.className = 'civ-tech-dialog';

  const techHeader = document.createElement('div');
  techHeader.className = 'civ-tech-header';
  const techTitleWrap = document.createElement('div');
  techTitleWrap.className = 'civ-tech-title-wrap';
  const techTitle = document.createElement('h2');
  techTitle.className = 'civ-tech-title';
  techTitle.textContent = 'Research — Stone Age to Singularity';
  const techSubtitle = document.createElement('div');
  techSubtitle.className = 'civ-tech-subtitle';
  techTitleWrap.append(techTitle, techSubtitle);

  const techCloseBtn = document.createElement('button');
  techCloseBtn.type = 'button';
  techCloseBtn.className = 'civ-rts-btn';
  techCloseBtn.textContent = '✕ Close';
  techCloseBtn.addEventListener('click', () => closeTechTree());
  techHeader.append(techTitleWrap, techCloseBtn);

  const techBody = document.createElement('div');
  techBody.className = 'civ-tech-body';

  techDialog.append(techHeader, techBody);
  techModal.appendChild(techDialog);
  techModal.addEventListener('click', (e) => {
    if (e.target === techModal) closeTechTree();
  });

  function openTechTree() {
    ctx.modals.closeOthers('tech');
    techModalOpen = true;
    techModal.hidden = false;
    lastTechSignature = '';
    renderTechTree();
  }

  function closeTechTree() {
    techModalOpen = false;
    techModal.hidden = true;
  }

  function toggleTechTree() {
    if (techModalOpen) closeTechTree();
    else openTechTree();
  }

  function renderTechTree() {
    if (!techModalOpen) return;
    const faction = getPlayerFaction();
    const eraIdx = Number(faction?.eraIndex) || 0;
    const unlockedList = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
    const unlockedSet = new Set(unlockedList);
    const activeRes = faction?.activeResearch || null;
    const stockpile = faction?.stockpile || {};

    const progressPct = activeRes && activeRes.required > 0
      ? Math.min(100, Math.round(((Number(activeRes.progress) || 0) / activeRes.required) * 100))
      : 0;

    const sig = [
      eraIdx,
      unlockedList.length,
      activeRes ? `${activeRes.techId}:${progressPct}` : '',
      Math.floor(stockpile.science || 0),
      Math.floor(stockpile.compute || 0),
      Math.floor(stockpile.gold || 0),
    ].join('|');
    if (sig === lastTechSignature) return;
    lastTechSignature = sig;

    const curEra = CIV_ERAS[eraIdx] || CIV_ERAS[0];
    const activeTechName = activeRes?.techId ? (TECH_BY_ID[activeRes.techId]?.name || activeRes.techId) : null;
    techSubtitle.textContent = activeTechName
      ? `Current Era: ${curEra.name} • Unlocked ${unlockedSet.size}/${CIV_TECHS.length} • Researching: ${activeTechName} (${progressPct}%)`
      : `Current Era: ${curEra.name} • Unlocked ${unlockedSet.size}/${CIV_TECHS.length} • Click an available technology to begin research`;

    techBody.replaceChildren();

    for (let eIdx = 0; eIdx < CIV_ERAS.length; eIdx++) {
      const era = CIV_ERAS[eIdx];
      const eraTechs = CIV_TECHS.filter((t) => t.eraId === era.id);
      const unlockedInEra = countUnlockedInEra(unlockedSet, era.id);

      const sec = document.createElement('section');
      sec.className = 'civ-era-section';
      if (eIdx === eraIdx) sec.classList.add('is-current');
      else if (eIdx > eraIdx) sec.classList.add('is-future');

      const head = document.createElement('div');
      head.className = 'civ-era-head';

      const headLeft = document.createElement('div');
      headLeft.className = 'civ-era-head-left';
      const numEl = document.createElement('span');
      numEl.className = 'civ-era-num';
      numEl.textContent = `Era ${eIdx + 1}`;
      const nameEl = document.createElement('span');
      nameEl.className = 'civ-era-name';
      nameEl.textContent = era.name;
      const yearEl = document.createElement('span');
      yearEl.className = 'civ-era-year';
      yearEl.textContent = formatEraYear(era.startYear);
      headLeft.append(numEl, nameEl, yearEl);

      const countEl = document.createElement('span');
      countEl.className = 'civ-era-count';
      countEl.textContent = `${unlockedInEra} / ${eraTechs.length} unlocked`;
      head.append(headLeft, countEl);

      const grid = document.createElement('div');
      grid.className = 'civ-tech-grid';

      for (let ti = 0; ti < eraTechs.length; ti++) {
        const tech = eraTechs[ti];
        const isUnlocked = unlockedSet.has(tech.id);
        const isResearching = activeRes?.techId === tech.id;
        const isEligible = !isUnlocked && !isResearching && canResearchCivTech(tech.id, unlockedSet, eraIdx);
        const status = isUnlocked
          ? 'unlocked'
          : isResearching
            ? 'researching'
            : isEligible
              ? 'available'
              : 'locked';

        const card = document.createElement(status === 'available' ? 'button' : 'div');
        if (card.tagName === 'BUTTON') /** @type {HTMLButtonElement} */ (card).type = 'button';
        card.className = `civ-tech-card status-${status}`;
        card.dataset.techId = tech.id;

        const top = document.createElement('div');
        top.className = 'civ-tech-card-top';
        const catEl = document.createElement('span');
        catEl.className = 'civ-tech-cat';
        catEl.textContent = tech.category;
        const stEl = document.createElement('span');
        stEl.className = 'civ-tech-status';
        stEl.textContent = status === 'unlocked'
          ? '✓ Unlocked'
          : status === 'researching'
            ? `Researching ${progressPct}%`
            : status === 'available'
              ? 'Available'
              : 'Locked';
        top.append(catEl, stEl);

        const tName = document.createElement('div');
        tName.className = 'civ-tech-name';
        tName.textContent = tech.name;

        const tDesc = document.createElement('div');
        tDesc.className = 'civ-tech-desc';
        tDesc.textContent = tech.desc;

        const unlockedUnits = UNITS_BY_TECH_REQ.get(tech.id) || [];
        const unlockedBlds = BUILDINGS_BY_TECH_REQ.get(tech.id) || [];
        const hasMountedUnlock = unlockedUnits.some((u) => isUnitDefMounted(u))
          || /cavalry|chariot|stirrup|knight|dragoon|mounted|horse|hover/i.test(`${tech.id} ${tech.name}`);
        const hasFirearmsUnlock = unlockedUnits.some((u) => isUnitDefFirearms(u))
          || /powder|musket|rifle|sniper|firearm|gun|flintlock|breech|railgun|ballistic/i.test(`${tech.id} ${tech.name}`);

        const tooltipParts = [`${tech.name} (${era.name})`];
        if (unlockedUnits.length > 0) {
          tooltipParts.push(
            `Unlocks units: ${unlockedUnits.map((u) => {
              const t = [];
              if (isUnitDefMounted(u)) t.push('Mounted');
              if (isUnitDefFirearms(u)) t.push('Firearms');
              return t.length ? `${u.name} [${t.join('/')}]` : u.name;
            }).join(', ')}`,
          );
        }
        if (unlockedBlds.length > 0) {
          tooltipParts.push(`Unlocks buildings: ${unlockedBlds.map((b) => b.name).join(', ')}`);
        }
        if (Array.isArray(tech.prereqs) && tech.prereqs.length > 0) {
          tooltipParts.push(`Prereqs: ${tech.prereqs.map((pid) => TECH_BY_ID[pid]?.name || pid).join(', ')}`);
        }
        card.title = tooltipParts.join(' • ');

        card.append(top, tName, tDesc);

        if (hasMountedUnlock || hasFirearmsUnlock || unlockedUnits.length > 0 || unlockedBlds.length > 0) {
          const unlockWrap = document.createElement('div');
          unlockWrap.className = 'civ-tech-unlocks';

          if (hasMountedUnlock || hasFirearmsUnlock) {
            const bRow = document.createElement('div');
            bRow.className = 'civ-tech-badges';
            if (hasMountedUnlock) {
              const mb = document.createElement('span');
              mb.className = 'civ-hud-badge is-mounted';
              mb.textContent = 'Mounted';
              bRow.appendChild(mb);
            }
            if (hasFirearmsUnlock) {
              const fb = document.createElement('span');
              fb.className = 'civ-hud-badge is-firearms';
              fb.textContent = 'Firearms';
              bRow.appendChild(fb);
            }
            unlockWrap.appendChild(bRow);
          }

          const unlockNames = [
            ...unlockedUnits.map((u) => u.name),
            ...unlockedBlds.map((b) => b.name),
          ];
          if (unlockNames.length > 0) {
            const uLine = document.createElement('div');
            uLine.className = 'civ-tech-unlock-list';
            uLine.textContent = `Unlocks: ${unlockNames.join(', ')}`;
            unlockWrap.appendChild(uLine);
          }
          card.appendChild(unlockWrap);
        }

        if (status === 'researching') {
          const bar = document.createElement('div');
          bar.className = 'civ-tech-progress';
          const fill = document.createElement('div');
          fill.className = 'civ-tech-progress-fill';
          fill.style.width = `${progressPct}%`;
          bar.appendChild(fill);
          card.appendChild(bar);
        }

        if (status === 'locked' && Array.isArray(tech.prereqs) && tech.prereqs.length > 0) {
          const missing = tech.prereqs
            .filter((pid) => !unlockedSet.has(pid))
            .map((pid) => TECH_BY_ID[pid]?.name || pid);
          if (missing.length > 0) {
            const pre = document.createElement('div');
            pre.className = 'civ-tech-prereq';
            pre.textContent = `Requires: ${missing.join(', ')}`;
            card.appendChild(pre);
          }
        }

        const costRow = document.createElement('div');
        costRow.className = 'civ-tech-cost-row';
        costRow.textContent = formatCostCompact(tech.cost);
        card.appendChild(costRow);

        if (status === 'available') {
          card.addEventListener('click', () => {
            const fn = ctx.game?.civResearch;
            if (typeof fn !== 'function') return;
            const res = fn.call(ctx.game, tech.id);
            if (res && res.ok !== false) {
              playCivSfx('select');
              lastTechSignature = '';
              ctx.refresh();
            }
          });
        }

        grid.appendChild(card);
      }

      sec.append(head, grid);
      techBody.appendChild(sec);
    }
  }

  return {
    el: techModal,
    open: openTechTree,
    close: closeTechTree,
    toggle: toggleTechTree,
    render: renderTechTree,
    isOpen: () => techModalOpen,
    invalidate: () => { lastTechSignature = ''; },
  };
}
