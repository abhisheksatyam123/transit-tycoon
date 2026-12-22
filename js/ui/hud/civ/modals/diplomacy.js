/** Diplomacy, tribute and victory-paths modal. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { CIV_ERAS } from '../../../../config/civ/civRtsEras.js';
import { PLAYER_FACTION_ID } from '../data.js';
import { capitalize, getFactionBadgeMeta } from '../format.js';
import { computeVictoryPaths, readDiplomacyRelation } from '../viewModels.js';

export function createDiplomacyModal(ctx) {
  const { getPlayerFaction } = ctx;

  let diploModalOpen = false;
  let lastDiploSignature = '';

  // ---- 4. Diplomacy & Victory Modal ----
  const diploModal = document.createElement('div');
  diploModal.className = 'civ-diplo-modal';
  diploModal.hidden = true;
  diploModal.setAttribute('role', 'dialog');
  diploModal.setAttribute('aria-modal', 'true');
  diploModal.setAttribute('aria-label', 'Diplomacy and Victory');

  const diploDialog = document.createElement('div');
  diploDialog.className = 'civ-diplo-dialog';

  const diploHeader = document.createElement('div');
  diploHeader.className = 'civ-tech-header';
  const diploTitleWrap = document.createElement('div');
  diploTitleWrap.className = 'civ-tech-title-wrap';
  const diploTitle = document.createElement('h2');
  diploTitle.className = 'civ-tech-title';
  diploTitle.textContent = 'Diplomacy & Victory Paths';
  const diploSubtitle = document.createElement('div');
  diploSubtitle.className = 'civ-tech-subtitle';
  diploSubtitle.textContent = 'Manage rival treaties, trade pacts, and track the 5 paths to victory';
  diploTitleWrap.append(diploTitle, diploSubtitle);

  const diploCloseBtn = document.createElement('button');
  diploCloseBtn.type = 'button';
  diploCloseBtn.className = 'civ-rts-btn';
  diploCloseBtn.textContent = '✕ Close';
  diploCloseBtn.addEventListener('click', () => closeDiplomacy());
  diploHeader.append(diploTitleWrap, diploCloseBtn);

  const diploBody = document.createElement('div');
  diploBody.className = 'civ-diplo-body';

  diploDialog.append(diploHeader, diploBody);
  diploModal.appendChild(diploDialog);
  diploModal.addEventListener('click', (e) => {
    if (e.target === diploModal) closeDiplomacy();
  });

  function openDiplomacy() {
    ctx.modals.closeOthers('diplomacy');
    diploModalOpen = true;
    diploModal.hidden = false;
    lastDiploSignature = '';
    renderDiplomacyModal();
  }

  function closeDiplomacy() {
    diploModalOpen = false;
    diploModal.hidden = true;
  }

  function toggleDiplomacy() {
    if (diploModalOpen) closeDiplomacy();
    else openDiplomacy();
  }

  function renderDiplomacyModal() {
    if (!diploModalOpen) return;
    const state = ctx.game?.state;
    const faction = getPlayerFaction();
    const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
    const rivals = factions.filter((f) => f && f.id !== PLAYER_FACTION_ID && !f.isPlayer);
    const victory = computeVictoryPaths(state, faction);

    const pStock = faction?.stockpile || {};
    const rivalSig = rivals
      .map((r) => {
        const rel = readDiplomacyRelation(state, r);
        return `${r.id}:${r.eraIndex ?? 0}:${rel.status}:${rel.score}:${rel.tradePact ? 1 : 0}`;
      })
      .join(',') + `|${Math.floor(pStock.gold || 0)}:${Math.floor(pStock.food || 0)}:${Math.floor(pStock.wood || 0)}`;
    const vicSig = `${victory.winnerId ?? ''}|${victory.paths.map((p) => `${p.id}:${p.pct}`).join(',')}`;
    const sig = `${vicSig}||${rivalSig}`;
    if (sig === lastDiploSignature) return;
    lastDiploSignature = sig;

    diploBody.replaceChildren();

    // Winner celebration banner
    if (victory.winnerId != null) {
      const banner = document.createElement('div');
      banner.className = 'civ-victory-banner';
      const vLabel = victory.victoryType ? ` via ${capitalize(String(victory.victoryType))} Victory` : '';
      banner.textContent = `🏆 ${victory.winnerName} has achieved Victory${vLabel}!`;
      diploBody.appendChild(banner);
    }

    // 4 Victory Paths section
    const vicSec = document.createElement('section');
    const vicHeading = document.createElement('h3');
    vicHeading.className = 'civ-section-title';
    vicHeading.textContent = 'Victory Progress (5 Paths)';
    const vicGrid = document.createElement('div');
    vicGrid.className = 'civ-victory-grid';

    for (let i = 0; i < victory.paths.length; i++) {
      const p = victory.paths[i];
      const card = document.createElement('div');
      card.className = 'civ-victory-card';
      card.dataset.victoryPath = p.id;

      const top = document.createElement('div');
      top.className = 'civ-victory-card-top';
      const nm = document.createElement('span');
      nm.textContent = p.name;
      const pctEl = document.createElement('span');
      pctEl.className = 'civ-victory-pct';
      pctEl.textContent = `${p.pct}%`;
      top.append(nm, pctEl);

      const bar = document.createElement('div');
      bar.className = 'civ-victory-bar';
      const fill = document.createElement('div');
      fill.className = `civ-victory-fill${p.pct >= 100 ? ' done' : ''}`;
      fill.style.width = `${p.pct}%`;
      bar.appendChild(fill);

      const sub = document.createElement('div');
      sub.className = 'civ-victory-sub';
      sub.textContent = p.sub;

      card.append(top, bar, sub);
      vicGrid.appendChild(card);
    }
    vicSec.append(vicHeading, vicGrid);
    diploBody.appendChild(vicSec);

    // Rival Civilizations Diplomacy section
    const dipSec = document.createElement('section');
    const dipHeading = document.createElement('h3');
    dipHeading.className = 'civ-section-title';
    dipHeading.textContent = 'Rival Civilizations & Treaties';
    const dipList = document.createElement('div');
    dipList.className = 'civ-diplo-list';

    if (rivals.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'civ-sel-hint';
      empty.textContent = 'No rival civilizations detected on this map.';
      dipList.appendChild(empty);
    } else {
      for (let i = 0; i < rivals.length; i++) {
        const rival = rivals[i];
        const rel = readDiplomacyRelation(state, rival);
        const rEra = CIV_ERAS[Number(rival.eraIndex) || 0] || CIV_ERAS[0];

        const card = document.createElement('div');
        card.className = 'civ-diplo-card';
        card.dataset.factionId = String(rival.id);

        const info = document.createElement('div');
        info.className = 'civ-diplo-info';
        const swatch = document.createElement('span');
        swatch.className = 'civ-diplo-swatch';
        swatch.style.background = getFactionBadgeMeta(rival.id, rival.color).color;
        const nameWrap = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'civ-diplo-name';
        nameEl.textContent = rival.name || `Rival #${rival.id}`;
        const eraEl = document.createElement('div');
        eraEl.className = 'civ-diplo-era';
        eraEl.textContent = rEra.name;
        nameWrap.append(nameEl, eraEl);
        info.append(swatch, nameWrap);

        const badges = document.createElement('div');
        badges.className = 'civ-diplo-badges';
        const stateBadge = document.createElement('span');
        stateBadge.className = `civ-diplo-state state-${rel.status}`;
        stateBadge.textContent = rel.status === 'alliance' ? 'Ally' : capitalize(rel.status);
        badges.appendChild(stateBadge);

        const scoreBadge = document.createElement('span');
        scoreBadge.className = `civ-diplo-score ${rel.score > 0 ? 'is-pos' : rel.score < 0 ? 'is-neg' : ''}`;
        scoreBadge.textContent = `Rel: ${rel.score > 0 ? '+' : ''}${rel.score}`;
        badges.appendChild(scoreBadge);

        if (rel.tradePact) {
          const tradeBadge = document.createElement('span');
          tradeBadge.className = 'civ-trade-badge';
          tradeBadge.textContent = '🤝 Trade Pact';
          badges.appendChild(tradeBadge);
        }

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'civ-diplo-actions-wrap';

        const actions = document.createElement('div');
        actions.className = 'civ-diplo-actions';

        const makeActionBtn = (label, onClick, disabled = false, dataset = null) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'civ-rts-btn';
          btn.textContent = label;
          btn.disabled = disabled;
          if (dataset) Object.assign(btn.dataset, dataset);
          btn.addEventListener('click', () => {
            onClick();
            playCivSfx('select');
            lastDiploSignature = '';
            ctx.refresh();
          });
          return btn;
        };

        const canDispatch = typeof ctx.game?.dispatch === 'function';
        const canSetDiplo = canDispatch || typeof ctx.game?.civSetDiplomacy === 'function';
        const canToggleTrade = typeof ctx.game?.civToggleTradePact === 'function';
        const canSendTribute = canDispatch || typeof ctx.game?.civSendTribute === 'function';

        const setDiploState = (nextState) => {
          if (canDispatch) {
            ctx.game.dispatch('civSetDiplomacy', {
              factionA: PLAYER_FACTION_ID,
              factionB: rival.id,
              factionId: PLAYER_FACTION_ID,
              targetFactionId: rival.id,
              stance: nextState,
              state: nextState,
            });
          } else {
            ctx.game?.civSetDiplomacy?.(PLAYER_FACTION_ID, rival.id, nextState);
          }
        };

        const sendTribute = (resource, amount = 100) => {
          if (canDispatch) {
            ctx.game.dispatch('civSendTribute', {
              fromFactionId: PLAYER_FACTION_ID,
              toFactionId: rival.id,
              resource,
              amount,
            });
          } else {
            ctx.game?.civSendTribute?.(PLAYER_FACTION_ID, rival.id, resource, amount);
          }
        };

        actions.append(
          makeActionBtn('Declare War', () => setDiploState('war'), !canSetDiplo || rel.status === 'war', { diploAction: 'war' }),
          makeActionBtn('Make Peace', () => setDiploState('peace'), !canSetDiplo || rel.status === 'peace', { diploAction: 'peace' }),
          makeActionBtn('Ally', () => setDiploState('alliance'), !canSetDiplo || rel.status === 'alliance', { diploAction: 'ally' }),
          makeActionBtn(
            rel.tradePact ? 'End Trade Pact' : 'Toggle Trade Pact',
            () => ctx.game?.civToggleTradePact?.(PLAYER_FACTION_ID, rival.id),
            !canToggleTrade || rel.status === 'war',
          ),
        );

        const tributeRow = document.createElement('div');
        tributeRow.className = 'civ-tribute-row';
        const tLabel = document.createElement('span');
        tLabel.className = 'civ-tribute-label';
        tLabel.textContent = 'Tribute:';
        tributeRow.appendChild(tLabel);

        const tributeDefs = [
          ['gold', '🪙 Send 100 Gold'],
          ['food', '🌾 Send 100 Food'],
          ['wood', '🪵 Send 100 Wood'],
        ];
        for (const [resId, lbl] of tributeDefs) {
          const hasEnough = (Number(pStock[resId]) || 0) >= 100;
          tributeRow.appendChild(
            makeActionBtn(lbl, () => sendTribute(resId, 100), !canSendTribute || !hasEnough, { tributeResource: resId }),
          );
        }

        actionsWrap.append(actions, tributeRow);
        card.append(info, badges, actionsWrap);
        dipList.appendChild(card);
      }
    }

    dipSec.append(dipHeading, dipList);
    diploBody.appendChild(dipSec);
  }

  return {
    el: diploModal,
    open: openDiplomacy,
    close: closeDiplomacy,
    toggle: toggleDiplomacy,
    render: renderDiplomacyModal,
    isOpen: () => diploModalOpen,
    invalidate: () => { lastDiploSignature = ''; },
  };
}
