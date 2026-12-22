/** War analytics and battle telemetry modal. */

import { WAR_UNIT_CLASSES } from '../data.js';
import { getFactionBadgeMeta } from '../format.js';
import { ensureWarStatsModule, readWarStatsFallback, warStatsMod } from '../simModules.js';

export function createWarStatsModal(ctx) {

  let warStatsModalOpen = false;
  let lastWarStatsSignature = '';

  // ---- 5. War Analytics & Battle Telemetry Modal ----
  const warStatsModal = document.createElement('div');
  warStatsModal.className = 'civ-war-modal';
  warStatsModal.hidden = true;
  warStatsModal.setAttribute('role', 'dialog');
  warStatsModal.setAttribute('aria-modal', 'true');
  warStatsModal.setAttribute('aria-label', 'War Analytics and Battle Telemetry');

  const warStatsDialog = document.createElement('div');
  warStatsDialog.className = 'civ-war-dialog';

  const warStatsHeader = document.createElement('div');
  warStatsHeader.className = 'civ-tech-header';
  const warStatsTitleWrap = document.createElement('div');
  warStatsTitleWrap.className = 'civ-tech-title-wrap';
  const warStatsTitle = document.createElement('h2');
  warStatsTitle.className = 'civ-tech-title';
  warStatsTitle.textContent = '📊 War Analytics & Battle Telemetry';
  const warStatsSubtitle = document.createElement('div');
  warStatsSubtitle.className = 'civ-tech-subtitle';
  warStatsSubtitle.textContent = 'Live per-faction combat metrics, logistics protection, and kills by unit class';
  warStatsTitleWrap.append(warStatsTitle, warStatsSubtitle);

  const warStatsCloseBtn = document.createElement('button');
  warStatsCloseBtn.type = 'button';
  warStatsCloseBtn.className = 'civ-rts-btn';
  warStatsCloseBtn.textContent = '✕ Close';
  warStatsCloseBtn.addEventListener('click', () => closeWarStats());
  warStatsHeader.append(warStatsTitleWrap, warStatsCloseBtn);

  const warStatsBody = document.createElement('div');
  warStatsBody.className = 'civ-war-body';

  warStatsDialog.append(warStatsHeader, warStatsBody);
  warStatsModal.appendChild(warStatsDialog);
  warStatsModal.addEventListener('click', (e) => {
    if (e.target === warStatsModal) closeWarStats();
  });

  function openWarStats() {
    ctx.modals.closeOthers('warStats');
    warStatsModalOpen = true;
    warStatsModal.hidden = false;
    lastWarStatsSignature = '';
    ensureWarStatsModule(() => {
      if (warStatsModalOpen) {
        lastWarStatsSignature = '';
        renderWarStatsModal();
      }
    });
    renderWarStatsModal();
  }

  function closeWarStats() {
    warStatsModalOpen = false;
    warStatsModal.hidden = true;
  }

  function toggleWarStats() {
    if (warStatsModalOpen) closeWarStats();
    else openWarStats();
  }

  function renderWarStatsModal() {
    if (!warStatsModalOpen) return;
    const state = ctx.game?.state;
    const snapshot = typeof warStatsMod?.getWarStatsSnapshot === 'function'
      ? warStatsMod.getWarStatsSnapshot(state)
      : readWarStatsFallback(state);
    const factions = Array.isArray(snapshot?.factions) ? snapshot.factions : [];

    const sig = factions.map((f) => {
      const clsSig = WAR_UNIT_CLASSES.map((c) => Number(f.killsByClass?.[c.id]) || 0).join(',');
      return `${f.factionId}:${f.kills}:${f.deaths}:${Math.round(f.damageDealt)}:${Math.round(f.healingDone)}:${Math.round(f.attritionBlocked)}:${f.buildingsCaptured}:${clsSig}`;
    }).join('|');
    if (sig === lastWarStatsSignature) return;
    lastWarStatsSignature = sig;

    warStatsBody.replaceChildren();

    const hasAnyActivity = factions.some((f) => (
      (Number(f.kills) || 0) > 0
      || (Number(f.deaths) || 0) > 0
      || (Number(f.damageDealt) || 0) > 0
      || (Number(f.healingDone) || 0) > 0
      || (Number(f.attritionBlocked) || 0) > 0
      || (Number(f.buildingsCaptured) || 0) > 0
    ));

    if (!hasAnyActivity) {
      const empty = document.createElement('div');
      empty.className = 'civ-war-empty';
      empty.textContent = 'No battle telemetry recorded yet. Engage enemy forces or launch ⚔️ 500v500 War to track live combat stats.';
      warStatsBody.appendChild(empty);
      return;
    }

    // 1. Per-Faction Battle Summary Cards
    const facSec = document.createElement('section');
    const facHeading = document.createElement('h3');
    facHeading.className = 'civ-section-title';
    facHeading.textContent = 'Faction Battle Summary';
    const facGrid = document.createElement('div');
    facGrid.className = 'civ-war-factions-grid';

    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      const kills = Math.round(Number(f.kills) || 0);
      const deaths = Math.round(Number(f.deaths) || 0);
      const kd = deaths > 0 ? (kills / deaths).toFixed(2) : (kills > 0 ? `${kills}.00` : '0.00');

      const card = document.createElement('div');
      card.className = 'civ-war-faction-card';
      card.dataset.factionId = String(f.factionId);

      const head = document.createElement('div');
      head.className = 'civ-war-faction-head';
      const titleLeft = document.createElement('div');
      titleLeft.className = 'civ-diplo-info';
      const swatch = document.createElement('span');
      swatch.className = 'civ-diplo-swatch';
      swatch.style.background = getFactionBadgeMeta(f.factionId, f.color).color;
      const nameEl = document.createElement('span');
      nameEl.className = 'civ-diplo-name';
      nameEl.textContent = f.name || `Faction #${f.factionId}`;
      titleLeft.append(swatch, nameEl);

      const kdBadge = document.createElement('span');
      kdBadge.className = 'civ-war-kd-badge';
      kdBadge.textContent = `K/D ${kd}`;
      head.append(titleLeft, kdBadge);

      const metrics = document.createElement('div');
      metrics.className = 'civ-war-metrics-grid';
      const metricDefs = [
        ['Kills', kills.toLocaleString()],
        ['Deaths', deaths.toLocaleString()],
        ['Damage Dealt', Math.round(Number(f.damageDealt) || 0).toLocaleString()],
        ['Healing Done', Math.round(Number(f.healingDone) || 0).toLocaleString()],
        ['Attrition Blocked', Math.round(Number(f.attritionBlocked) || 0).toLocaleString()],
        ['Cities Captured', Math.round(Number(f.buildingsCaptured) || 0).toLocaleString()],
      ];
      for (let m = 0; m < metricDefs.length; m++) {
        const [lbl, val] = metricDefs[m];
        const cell = document.createElement('div');
        cell.className = 'civ-war-metric';
        const lEl = document.createElement('span');
        lEl.className = 'civ-war-metric-k';
        lEl.textContent = lbl;
        const vEl = document.createElement('span');
        vEl.className = 'civ-war-metric-v';
        vEl.textContent = val;
        cell.append(lEl, vEl);
        metrics.appendChild(cell);
      }

      card.append(head, metrics);
      facGrid.appendChild(card);
    }

    facSec.append(facHeading, facGrid);
    warStatsBody.appendChild(facSec);

    // 2. Kills by Unit Class Breakdown
    const clsSec = document.createElement('section');
    const clsHeading = document.createElement('h3');
    clsHeading.className = 'civ-section-title';
    clsHeading.textContent = 'Kills by Unit Class';
    const clsList = document.createElement('div');
    clsList.className = 'civ-war-class-list';

    let maxClassKills = 1;
    for (let c = 0; c < WAR_UNIT_CLASSES.length; c++) {
      const cid = WAR_UNIT_CLASSES[c].id;
      let sum = 0;
      for (let i = 0; i < factions.length; i++) {
        sum += Number(factions[i].killsByClass?.[cid]) || 0;
      }
      if (sum > maxClassKills) maxClassKills = sum;
    }

    for (let c = 0; c < WAR_UNIT_CLASSES.length; c++) {
      const cls = WAR_UNIT_CLASSES[c];
      const row = document.createElement('div');
      row.className = 'civ-war-class-row';
      row.dataset.unitClass = cls.id;

      let totalForClass = 0;
      const perFactionCounts = factions.map((f) => {
        const cnt = Math.round(Number(f.killsByClass?.[cls.id]) || 0);
        totalForClass += cnt;
        return { faction: f, count: cnt };
      });

      const top = document.createElement('div');
      top.className = 'civ-war-class-top';
      const lbl = document.createElement('span');
      lbl.className = 'civ-war-class-name';
      lbl.textContent = cls.label;

      const right = document.createElement('div');
      right.className = 'civ-war-class-counts';
      for (let i = 0; i < perFactionCounts.length; i++) {
        const { faction, count } = perFactionCounts[i];
        const pill = document.createElement('span');
        pill.className = 'civ-war-class-pill';
        pill.style.borderColor = faction.color || '#94a3b8';
        pill.textContent = `${faction.name || `F${faction.factionId}`}: ${count}`;
        right.appendChild(pill);
      }
      const totEl = document.createElement('span');
      totEl.className = 'civ-war-class-total';
      totEl.textContent = `${totalForClass} total`;
      right.appendChild(totEl);
      top.append(lbl, right);

      const bar = document.createElement('div');
      bar.className = 'civ-war-class-bar';
      for (let i = 0; i < perFactionCounts.length; i++) {
        const { faction, count } = perFactionCounts[i];
        if (count <= 0) continue;
        const seg = document.createElement('div');
        seg.className = 'civ-war-class-fill';
        seg.style.width = `${((count / maxClassKills) * 100).toFixed(1)}%`;
        seg.style.background = faction.color || '#e0a12b';
        bar.appendChild(seg);
      }

      row.append(top, bar);
      clsList.appendChild(row);
    }

    clsSec.append(clsHeading, clsList);
    warStatsBody.appendChild(clsSec);
  }

  return {
    el: warStatsModal,
    open: openWarStats,
    close: closeWarStats,
    toggle: toggleWarStats,
    render: renderWarStatsModal,
    isOpen: () => warStatsModalOpen,
    invalidate: () => { lastWarStatsSignature = ''; },
  };
}
