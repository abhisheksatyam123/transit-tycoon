/** Skirmish map preset picker modal. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { SKIRMISH_PRESETS } from '../data.js';
import { getFactionBadgeMeta } from '../format.js';

export function createSkirmishModal(ctx) {
  const { renderer } = ctx;

  let skirmishModalOpen = false;

  // ---- 6. Skirmish Map Preset Picker Modal ----
  const skirmishModal = document.createElement('div');
  skirmishModal.className = 'civ-skirmish-modal';
  skirmishModal.hidden = true;
  skirmishModal.setAttribute('role', 'dialog');
  skirmishModal.setAttribute('aria-modal', 'true');
  skirmishModal.setAttribute('aria-label', 'Skirmish Map Presets');

  const skirmishDialog = document.createElement('div');
  skirmishDialog.className = 'civ-skirmish-dialog';

  const skirmishHeader = document.createElement('div');
  skirmishHeader.className = 'civ-tech-header';
  const skirmishTitleWrap = document.createElement('div');
  skirmishTitleWrap.className = 'civ-tech-title-wrap';
  const skirmishTitle = document.createElement('h2');
  skirmishTitle.className = 'civ-tech-title';
  skirmishTitle.textContent = '🗺️ Skirmish Map Presets';
  const skirmishSubtitle = document.createElement('div');
  skirmishSubtitle.className = 'civ-tech-subtitle';
  skirmishSubtitle.textContent = 'Select a tactical battlefield layout to generate and launch immediately';
  skirmishTitleWrap.append(skirmishTitle, skirmishSubtitle);

  const skirmishCloseBtn = document.createElement('button');
  skirmishCloseBtn.type = 'button';
  skirmishCloseBtn.className = 'civ-rts-btn';
  skirmishCloseBtn.textContent = '✕ Close';
  skirmishCloseBtn.addEventListener('click', () => closeSkirmish());
  skirmishHeader.append(skirmishTitleWrap, skirmishCloseBtn);

  const skirmishBody = document.createElement('div');
  skirmishBody.className = 'civ-skirmish-body';

  skirmishDialog.append(skirmishHeader, skirmishBody);
  skirmishModal.appendChild(skirmishDialog);
  skirmishModal.addEventListener('click', (e) => {
    if (e.target === skirmishModal) closeSkirmish();
  });

  function renderSkirmishModal() {
    if (!skirmishModalOpen) return;
    const activePresetId = ctx.game?.state?.civRts?.activePreset || ctx.game?.state?.civRts?.activeSkirmishPreset || ctx.game?.state?.skirmishPresetId || ctx.game?.state?.settings?.skirmishPresetId || null;
    skirmishBody.replaceChildren();

    const grid = document.createElement('div');
    grid.className = 'civ-skirmish-grid';

    for (let i = 0; i < SKIRMISH_PRESETS.length; i++) {
      const preset = SKIRMISH_PRESETS[i];
      const isCurrent = activePresetId === preset.id;

      const card = document.createElement('div');
      card.className = `civ-skirmish-card${isCurrent ? ' is-active' : ''}`;
      card.dataset.presetId = preset.id;

      const top = document.createElement('div');
      top.className = 'civ-skirmish-card-top';
      const tag = document.createElement('span');
      tag.className = 'civ-skirmish-tag';
      tag.textContent = preset.tag;
      top.appendChild(tag);

      if (isCurrent) {
        const curBadge = document.createElement('span');
        curBadge.className = 'civ-hud-badge is-mounted';
        curBadge.textContent = 'Active';
        top.appendChild(curBadge);
      }

      const name = document.createElement('div');
      name.className = 'civ-skirmish-name';
      name.textContent = preset.name;

      const desc = document.createElement('div');
      desc.className = 'civ-skirmish-desc';
      desc.textContent = preset.desc;

      const factionRow = document.createElement('div');
      factionRow.className = 'civ-skirmish-factions';
      const factionIds = Array.isArray(preset.factions) && preset.factions.length > 0 ? preset.factions : [1, 2];
      for (let fi = 0; fi < factionIds.length; fi++) {
        const meta = getFactionBadgeMeta(factionIds[fi]);
        const fPill = document.createElement('span');
        fPill.className = 'civ-skirmish-faction-badge';
        fPill.style.borderColor = meta.color;
        fPill.style.color = meta.color;
        fPill.textContent = `${meta.badge} ${meta.name}`;
        factionRow.appendChild(fPill);
      }
      if (preset.teamsLabel) {
        const tHint = document.createElement('span');
        tHint.className = 'civ-skirmish-teams-hint';
        tHint.textContent = preset.teamsLabel;
        factionRow.appendChild(tHint);
      }

      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'civ-rts-btn civ-btn-brass civ-skirmish-launch';
      launchBtn.dataset.launchPreset = preset.id;
      launchBtn.textContent = isCurrent ? '↻ Relaunch Map' : '🚀 Launch Preset';
      launchBtn.addEventListener('click', () => {
        if (!ctx.game) return;
        if (typeof ctx.game.dispatch === 'function') {
          ctx.game.dispatch('civLoadSkirmishPreset', { presetId: preset.id });
        } else if (typeof ctx.game.civLoadSkirmishPreset === 'function') {
          ctx.game.civLoadSkirmishPreset({ presetId: preset.id });
        } else {
          return;
        }
        playCivSfx('select');
        closeSkirmish();
        ctx.invalidateSelection();
        ctx.modals.tech.invalidate();
        ctx.modals.diplomacy.invalidate();
        ctx.modals.warStats.invalidate();
        ctx.minimap?.setGame?.(ctx.game, renderer);
        ctx.refresh();
      });

      card.append(top, name, desc, factionRow, launchBtn);
      grid.appendChild(card);
    }

    skirmishBody.appendChild(grid);
  }

  function openSkirmish() {
    ctx.modals.closeOthers('skirmish');
    skirmishModalOpen = true;
    skirmishModal.hidden = false;
    renderSkirmishModal();
  }

  function closeSkirmish() {
    skirmishModalOpen = false;
    skirmishModal.hidden = true;
  }

  function toggleSkirmish() {
    if (skirmishModalOpen) closeSkirmish();
    else openSkirmish();
  }

  return {
    el: skirmishModal,
    open: openSkirmish,
    close: closeSkirmish,
    toggle: toggleSkirmish,
    render: renderSkirmishModal,
    isOpen: () => skirmishModalOpen,
  };
}
