/**
 * Competitive Multiplayer Live Ranked Scoreboard Window (Wave 10 Track C).
 * Displays live ranked standings from `getMpStandings(app.game.state)` with 1s refresh,
 * Victory Mode header, Winner badge when decided, Tech Age, Net Worth, target progress bar,
 * and Jump button to center on each company's HQ / first depot / first station.
 */
import { el, clear } from '../../core/dom.js';
import { companyById } from '../../../simulation/core/owner.js';
import { DEFAULT_PLAYER_COLOUR } from '../../../simulation/company/companyColour.js';
import { getCurrentTechAge } from '../../../simulation/progression/techTree.js';
import { getMpStandings } from '../../../simulation/company/mpVictory.js';
import { localCompanyId } from '../../core/localCompany.js';
import { companyValue } from '../../hud/statusbar.js';
import { money } from '../../core/format.js';

function findCompanyJumpTarget(state, compId) {
  if (!state) return null;
  const co = companyById(state, compId ?? null);
  if (co && co.hq && Number.isFinite(co.hq.x) && Number.isFinite(co.hq.y)) {
    return { x: co.hq.x, y: co.hq.y, label: 'HQ' };
  }
  const targetOwner = compId ?? null;
  if (Array.isArray(state.depots)) {
    const dep = state.depots.find((d) => d && (d.ownerId ?? null) === targetOwner && Number.isFinite(d.x) && Number.isFinite(d.y));
    if (dep) return { x: dep.x, y: dep.y, label: 'depot' };
  }
  if (Array.isArray(state.stations)) {
    const st = state.stations.find((s) => s && (s.ownerId ?? null) === targetOwner && Number.isFinite(s.x) && Number.isFinite(s.y));
    if (st) return { x: st.x, y: st.y, label: 'station' };
  }
  return null;
}

function victoryModeLabel(victory) {
  const mode = victory?.mode || 'sandbox';
  if (mode === 'age5') return 'First to Age V';
  if (mode === 'age6') return 'First to Age VI';
  if (mode === 'net_worth') {
    const target = Number(victory?.target) || 5_000_000;
    return `Net Worth Race (${money(target)})`;
  }
  return 'Sandbox';
}

function computeProgressPct(row, victory, ageObj, netWorth, leaderWorth) {
  if (Number.isFinite(row?.progress)) {
    const raw = row.progress > 1 ? row.progress : row.progress * 100;
    return Math.min(100, Math.max(0, raw));
  }
  const mode = victory?.mode || 'sandbox';
  if (mode === 'age5' || mode === 'age6') {
    const targetAge = mode === 'age6' ? 6 : 5;
    const ageIndex = Number.isFinite(row?.ageIndex)
      ? row.ageIndex
      : (Number.isFinite(row?.ageNum) ? row.ageNum - 1 : (ageObj?.index ?? 0));
    return Math.min(100, Math.max(0, (ageIndex / Math.max(1, targetAge - 1)) * 100));
  }
  if (mode === 'net_worth') {
    const target = Number(victory?.target) || 5_000_000;
    return target > 0 ? Math.min(100, Math.max(0, (netWorth / target) * 100)) : 0;
  }
  return leaderWorth > 0 ? Math.min(100, Math.max(0, (netWorth / leaderWorth) * 100)) : 0;
}

/**
 * Open the Competitive Multiplayer Scoreboard window.
 * @param {import('../../core/app.js').App} app
 */
export function openMpScoreboard(app) {
  if (app.wm.windows.has('mpScoreboard')) {
    const existing = app.wm.windows.get('mpScoreboard');
    if (existing.shaded && typeof existing.setShaded === 'function') existing.setShaded(false);
    app.wm.focus(existing);
    return existing;
  }

  let unsub = null;
  let timer = null;

  return app.wm.open('mpScoreboard', {
    title: 'Competitive Scoreboard',
    width: 540,
    anchor: 'top-right',
    className: 'mp-scoreboard-win',
    onClose() {
      if (typeof unsub === 'function') unsub();
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
    },
    build(body) {
      const root = el('div.mp-scoreboard.mp-sb');
      body.appendChild(root);

      const render = () => {
        const state = app.game?.state;
        clear(root);
        if (!state) {
          root.appendChild(el('div.muted.small', { text: 'No active game.' }));
          return;
        }

        const victory = state.mpVictory || null;
        const winner = victory?.winner || null;
        const modeText = victoryModeLabel(victory);
        const myCompId = localCompanyId(app);
        const isAge6Mode = victory?.mode === 'age6';

        const header = el(`div.mp-room-header.mp-sb-header${isAge6Mode ? '.is-age6' : ''}`, null,
          el('div.mp-sb-mode-block', null,
            el('span.mp-room-label', { text: 'VICTORY MODE' }),
            el('strong.mp-sb-mode-title', { text: modeText }),
          ),
          winner
            ? el('span.mp-badge.mp-sb-winner-pill', null,
              el('span', { text: '🏆 Winner:' }),
              el('span.mp-player-dot', { style: { background: winner.colour || DEFAULT_PLAYER_COLOUR } }),
              el('span', { text: winner.name || 'Company' }),
            )
            : el('span.mp-sb-status-pill', {
              text: victory?.mode && victory.mode !== 'sandbox' ? 'Race in progress' : 'Open-ended play',
            }),
        );
        root.appendChild(header);

        const rawStandings = typeof app.game?.getMpStandings === 'function'
          ? app.game.getMpStandings()
          : getMpStandings(state);
        const standings = Array.isArray(rawStandings) ? rawStandings : [];

        if (!standings.length) {
          root.appendChild(el('div.muted.small', { text: 'No companies in standings yet.' }));
          return;
        }

        const leaderWorth = standings.reduce((best, r) => {
          const cid = r?.companyId ?? null;
          const nw = Number.isFinite(r?.netWorth) ? r.netWorth : (Number.isFinite(r?.value) ? r.value : companyValue(state, cid));
          return Math.max(best, nw);
        }, 0);

        const list = el('div.mp-players-list.mp-sb-list');

        for (let i = 0; i < standings.length; i++) {
          const r = standings[i];
          if (!r) continue;
          const rank = Number.isFinite(r.rank) ? r.rank : (i + 1);
          const compId = r.companyId ?? null;
          const isYou = compId === myCompId;
          const co = companyById(state, compId);
          const colour = r.colour || co?.colour || DEFAULT_PLAYER_COLOUR;
          const name = r.name || co?.name || (compId == null ? (state.company?.name || 'Player') : `Company #${compId}`);
          const ageObj = getCurrentTechAge(state, compId);
          const ageLabel = r.ageLabel || (ageObj ? `Age ${ageObj.roman} · ${ageObj.shortName || ageObj.name}` : 'Age I');
          const isAge6 = ageObj?.index === 5 || ageObj?.id === 'ai_robotics_age';
          const netWorth = Number.isFinite(r.netWorth) ? r.netWorth : (Number.isFinite(r.value) ? r.value : companyValue(state, compId));
          const pct = computeProgressPct(r, victory, ageObj, netWorth, leaderWorth);
          const isRowWinner = !!(winner && (winner.companyId ?? null) === compId);
          const jumpTarget = findCompanyJumpTarget(state, compId);
          const rankTier = rank === 1 ? '.is-rank-1' : rank === 2 ? '.is-rank-2' : rank === 3 ? '.is-rank-3' : '';

          const barFill = el(`div.mp-sb-bar-fill${isRowWinner ? '.is-winner' : ''}`, {
            style: {
              width: `${pct.toFixed(1)}%`,
              '--mp-bar-color': colour,
            },
          });
          const barTrack = el('div.mp-sb-bar-track', {
            title: `${Math.round(pct)}% of target`,
          }, barFill);

          const jumpBtn = el('button.btn.sm', {
            type: 'button',
            text: 'Jump',
            disabled: !jumpTarget,
            title: jumpTarget ? `Center on ${name}'s ${jumpTarget.label} (${jumpTarget.x}, ${jumpTarget.y})` : 'No HQ, depot, or station built yet',
            onclick: () => {
              if (jumpTarget) app.centerOn?.(jumpTarget.x, jumpTarget.y);
            },
          });

          list.appendChild(el(`div.mp-player-row.mp-sb-card${isYou ? '.is-me' : ''}${isRowWinner ? '.is-winner' : ''}${rankTier}`, null,
            el('div.mp-sb-card-top', null,
              el(`span.mono.mp-sb-rank${rankTier}`, { text: `#${rank}` }),
              el('span.mp-player-dot', { style: { background: colour } }),
              el(`span.mp-player-name.mp-sb-name${isYou || rank === 1 ? '.is-lead' : ''}`, {
                text: `${name}${isYou ? ' (you)' : ''}${isRowWinner ? ' 🏆' : ''}`,
              }),
              el(`span.mp-badge${isAge6 ? '.mp-badge-age6' : ''}`, { text: ageLabel, title: ageObj?.name || 'Current Tech Age' }),
              el('span.mono.mp-sb-worth', { text: money(netWorth), title: 'Live Net Worth' }),
              jumpBtn,
            ),
            el('div.mp-sb-card-progress', null,
              barTrack,
              el('span.mono.muted.mp-sb-pct', { text: `${Math.round(pct)}%` }),
            ),
          ));
        }

        root.appendChild(list);
      };

      let lastRefreshAt = 0;
      unsub = app.mp?.subscribe ? app.mp.subscribe(render) : null;
      timer = setInterval(() => {
        lastRefreshAt = Date.now();
        render();
      }, 1000);
      render();
      lastRefreshAt = Date.now();

      return () => {
        const now = Date.now();
        if (now - lastRefreshAt >= 1000) {
          lastRefreshAt = now;
          render();
        }
      };
    },
  });
}
