/** Match-end victory summary modal; opens itself once when a match ends. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { formatVictoryDuration } from '../format.js';
import { ensureCivVictoryModule, readVictorySummarySnapshot } from '../simModules.js';

export function createVictorySummaryModal(ctx) {

  let victorySummaryModalOpen = false;
  let lastVictorySummarySignature = '';
  let victorySummaryAutoOpened = false;

  // ---- 8. Victory Summary Modal ----
  const victorySummaryModal = document.createElement('div');
  victorySummaryModal.className = 'civ-summary-modal';
  victorySummaryModal.hidden = true;
  victorySummaryModal.setAttribute('role', 'dialog');
  victorySummaryModal.setAttribute('aria-modal', 'true');
  victorySummaryModal.setAttribute('aria-label', 'Victory Summary');

  const victorySummaryDialog = document.createElement('div');
  victorySummaryDialog.className = 'civ-summary-dialog';

  const victorySummaryHeader = document.createElement('div');
  victorySummaryHeader.className = 'civ-tech-header';
  const victorySummaryTitleWrap = document.createElement('div');
  victorySummaryTitleWrap.className = 'civ-tech-title-wrap';
  const victorySummaryTitle = document.createElement('h2');
  victorySummaryTitle.className = 'civ-tech-title';
  victorySummaryTitle.textContent = '🏆 Victory Summary';
  const victorySummarySubtitle = document.createElement('div');
  victorySummarySubtitle.className = 'civ-tech-subtitle';
  victorySummarySubtitle.textContent = 'Match outcome, duration, and per-faction battle performance';
  victorySummaryTitleWrap.append(victorySummaryTitle, victorySummarySubtitle);

  const victorySummaryCloseBtn = document.createElement('button');
  victorySummaryCloseBtn.type = 'button';
  victorySummaryCloseBtn.className = 'civ-rts-btn';
  victorySummaryCloseBtn.textContent = '✕ Close';
  victorySummaryCloseBtn.addEventListener('click', () => closeVictorySummary());
  victorySummaryHeader.append(victorySummaryTitleWrap, victorySummaryCloseBtn);

  const victorySummaryBody = document.createElement('div');
  victorySummaryBody.className = 'civ-summary-body';

  victorySummaryDialog.append(victorySummaryHeader, victorySummaryBody);
  victorySummaryModal.appendChild(victorySummaryDialog);
  victorySummaryModal.addEventListener('click', (e) => {
    if (e.target === victorySummaryModal) closeVictorySummary();
  });

  function renderVictorySummaryModal() {
    if (!victorySummaryModalOpen) return;
    const state = ctx.game?.state;
    const sum = readVictorySummarySnapshot(state);
    const sig = JSON.stringify(sum);
    if (sig === lastVictorySummarySignature) return;
    lastVictorySummarySignature = sig;

    victorySummaryBody.replaceChildren();

    const banner = document.createElement('div');
    banner.className = `civ-summary-banner${sum.over ? ' is-over' : ''}`;

    const winnerRow = document.createElement('div');
    winnerRow.className = 'civ-summary-winner';
    const dot = document.createElement('span');
    dot.className = 'civ-war-dot';
    dot.style.background = sum.winnerColor || '#fde047';
    const winnerText = document.createElement('span');
    winnerText.textContent = sum.over
      ? `Winner: ${sum.winnerName || 'Unknown'}`
      : 'Match In Progress';
    winnerRow.append(dot, winnerText);

    const metaRow = document.createElement('div');
    metaRow.className = 'civ-summary-meta';
    const pathLabel = sum.victoryPath || sum.victoryType || (sum.over ? 'Victory' : 'Undecided');
    const durLabel = sum.durationLabel || sum.durationText || formatVictoryDuration(sum.tick, sum.durationSeconds);
    metaRow.textContent = `Path: ${String(pathLabel).toUpperCase()} • Duration: ${durLabel}`;

    banner.append(winnerRow, metaRow);
    if (sum.summary) {
      const note = document.createElement('div');
      note.className = 'civ-summary-note';
      note.textContent = sum.summary;
      banner.appendChild(note);
    }
    victorySummaryBody.appendChild(banner);

    const factions = Array.isArray(sum.factions) ? sum.factions : [];
    if (factions.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'civ-summary-grid';

      for (let i = 0; i < factions.length; i++) {
        const f = factions[i];
        if (!f) continue;
        const card = document.createElement('div');
        card.className = `civ-summary-card${sum.over && f.factionId === sum.winnerFactionId ? ' is-winner' : ''}`;

        const cardHead = document.createElement('div');
        cardHead.className = 'civ-war-card-head';
        const fDot = document.createElement('span');
        fDot.className = 'civ-war-dot';
        fDot.style.background = f.color || '#94a3b8';
        const fName = document.createElement('span');
        fName.className = 'civ-war-faction-name';
        fName.textContent = f.name || `Faction #${f.factionId}`;
        const fKd = document.createElement('span');
        fKd.className = 'civ-war-kd';
        const kdVal = f.kd != null ? f.kd : (Number(f.deaths) > 0 ? (Number(f.kills) / Number(f.deaths)).toFixed(2) : `${Number(f.kills) || 0}.00`);
        fKd.textContent = `K/D ${kdVal}`;
        cardHead.append(fDot, fName, fKd);

        const stats = document.createElement('div');
        stats.className = 'civ-war-stats-grid';
        const items = [
          ['Kills', String(Number(f.kills) || 0)],
          ['Deaths', String(Number(f.deaths) || 0)],
          ['Damage', String(Math.round(Number(f.damageDealt) || 0))],
          ['Heals', String(Math.round(Number(f.healingDone) || 0))],
          ['Interceptions', String(Number(f.interceptions ?? f.attritionBlocked) || 0)],
          ['Captures', String(Number(f.captures ?? f.buildingsCaptured) || 0)],
        ];
        for (let k = 0; k < items.length; k++) {
          const statEl = document.createElement('div');
          statEl.className = 'civ-war-stat';
          const lbl = document.createElement('span');
          lbl.className = 'civ-war-stat-lbl';
          lbl.textContent = items[k][0];
          const val = document.createElement('span');
          val.className = 'civ-war-stat-val';
          val.textContent = items[k][1];
          statEl.append(lbl, val);
          stats.appendChild(statEl);
        }

        card.append(cardHead, stats);
        grid.appendChild(card);
      }

      victorySummaryBody.appendChild(grid);
    }

    const footer = document.createElement('div');
    footer.className = 'civ-summary-footer';
    const newSkirmishBtn = document.createElement('button');
    newSkirmishBtn.type = 'button';
    newSkirmishBtn.className = 'civ-rts-btn civ-btn-era';
    newSkirmishBtn.dataset.action = 'new-skirmish';
    newSkirmishBtn.textContent = '🗺️ New Skirmish';
    newSkirmishBtn.addEventListener('click', () => {
      playCivSfx('select');
      closeVictorySummary();
      ctx.modals.skirmish.open();
    });
    footer.appendChild(newSkirmishBtn);
    victorySummaryBody.appendChild(footer);
  }

  function openVictorySummary() {
    ctx.modals.closeOthers('victory');
    victorySummaryModalOpen = true;
    victorySummaryModal.hidden = false;
    lastVictorySummarySignature = '';
    ensureCivVictoryModule(() => {
      if (victorySummaryModalOpen) {
        lastVictorySummarySignature = '';
        renderVictorySummaryModal();
      }
    });
    renderVictorySummaryModal();
  }

  function closeVictorySummary() {
    victorySummaryModalOpen = false;
    victorySummaryModal.hidden = true;
  }

  function toggleVictorySummary() {
    if (victorySummaryModalOpen) closeVictorySummary();
    else openVictorySummary();
  }

  /** Called every HUD update: opens the summary once when the match ends. */
  function autoOpen(state) {
    // 8. Auto-open Victory Summary once when match ends, and render open modals
    ensureCivVictoryModule();
    const victorySnap = readVictorySummarySnapshot(state);
    const isMatchOver = Boolean(victorySnap?.over || state?.civVictory);
    // Battle Lab (?battle=): the banner shows the result; keep the battlefield visible (summary still opens on demand)
    if (isMatchOver && !victorySummaryAutoOpened && !state?.civRts?.battleLab) {
      victorySummaryAutoOpened = true;
      openVictorySummary();
    } else if (!isMatchOver && victorySummaryAutoOpened) {
      victorySummaryAutoOpened = false;
    }
  }

  return {
    el: victorySummaryModal,
    open: openVictorySummary,
    close: closeVictorySummary,
    toggle: toggleVictorySummary,
    render: renderVictorySummaryModal,
    isOpen: () => victorySummaryModalOpen,
    invalidate: () => { lastVictorySummarySignature = ''; },
    autoOpen,
    resetAutoOpen: () => { victorySummaryAutoOpened = false; },
  };
}
