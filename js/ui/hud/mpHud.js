/**
 * Thin Multiplayer Top-Bar HUD Pill & Controller Facade.
 *
 * - Delegates headless session/lockstep state machine and command interception to
 *   `../../net/mpSession.js`.
 * - Preserves all exported symbols (`MP_INTERCEPT_COMMANDS`, `defaultWsUrl`,
 *   `installMultiplayerInterceptor`, `createMultiplayerController`, `createMpHud`)
 *   for backward compatibility with existing callers and tests.
 */
import { buildInviteUrl } from '../../net/mpProtocol.js';
import {
  MP_INTERCEPT_COMMANDS,
  defaultWsUrl,
  installMultiplayerInterceptor,
  createMultiplayerSession,
} from '../../net/mpSession.js';
import { DRY_RUN_SUPPORTED_COMMANDS } from '../../simulation/core/commandBus.js';
import { companyById } from '../../simulation/core/owner.js';
import { DEFAULT_PLAYER_COLOUR } from '../../simulation/company/companyColour.js';
import { getCurrentTechAge } from '../../simulation/progression/techTree.js';
import { play } from '../../audio/sfx.js';
import { el, setText } from '../core/dom.js';
import { money } from '../core/format.js';

export {
  MP_INTERCEPT_COMMANDS,
  DRY_RUN_SUPPORTED_COMMANDS,
  defaultWsUrl,
  installMultiplayerInterceptor,
};

/**
 * Create the Multiplayer Session Controller and bind UI audio/currency hooks.
 * @param {import('../core/app.js').App} app
 * @param {object} [opts]
 */
export function createMultiplayerController(app, opts = {}) {
  return createMultiplayerSession(app, {
    playSfx: play,
    formatMoney: money,
    ...opts,
  });
}

/** Copy text to clipboard with execCommand fallback. */
async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Mount the compact top-bar Multiplayer HUD pill inside `container` (typically `#viewport`).
 * Visible only when connected to a room.
 * @param {import('../core/app.js').App} app
 * @param {HTMLElement} container
 */
export function createMpHud(app, container) {
  const dotEl = el('span.mp-hud-dot', { 'aria-hidden': 'true' });
  const codeText = el('span.mono');
  const codeBtn = el('button.mp-hud-code', {
    type: 'button',
    title: 'Click to copy multiplayer invite link',
    onclick: async () => {
      const code = app.mp?.getRoomCode?.();
      if (!code) return;
      const url = buildInviteUrl(code);
      const ok = await copyText(url);
      app.toast(ok ? `Invite link copied (${code})` : `Room code: ${code}`, 'good');
    },
  }, dotEl, codeText);

  const playersEl = el('button.mp-hud-meta', {
    type: 'button',
    title: 'Open Play with Friends lobby',
    onclick: () => app.open('mpLobby'),
  });
  const pingEl = el('span.mp-hud-ping.mono', { title: 'Round-trip latency to multiplayer server' });

  const scoreBtn = el('button.mp-hud-btn', {
    type: 'button',
    title: 'Open competitive scoreboard',
    text: 'Score',
    hidden: true,
    onclick: () => {
      if (app.wm?.windows?.has('mpScoreboard')) app.wm.close('mpScoreboard');
      else app.open('mpScoreboard');
    },
  });

  const badgeEl = el('span.mp-hud-badge', { hidden: true });
  const chatBtn = el('button.mp-hud-btn', {
    type: 'button',
    title: 'Open multiplayer chat & activity log',
    onclick: () => {
      if (app.wm?.windows?.has('mpChat')) app.wm.close('mpChat');
      else app.open('mpChat');
    },
  }, el('span', { text: 'Chat' }), badgeEl);

  const leaveBtn = el('button.mp-hud-btn.mp-hud-leave', {
    type: 'button',
    title: 'Leave multiplayer room',
    text: 'Leave',
    onclick: () => app.mp?.leaveRoom?.(),
  });

  const root = el('div#mp-hud', {
    role: 'region',
    'aria-label': 'Multiplayer status',
    hidden: true,
  }, codeBtn, playersEl, pingEl, scoreBtn, chatBtn, leaveBtn);

  container.appendChild(root);

  let victoryBannerEl = null;
  let dismissedVictoryKey = null;

  const hideVictoryBanner = () => {
    if (victoryBannerEl) {
      victoryBannerEl.remove();
      victoryBannerEl = null;
    }
  };

  const showVictoryBanner = (winner) => {
    hideVictoryBanner();
    if (!winner) return;
    const vKey = `${winner.companyId ?? 'host'}:${winner.tick ?? ''}:${winner.mode ?? ''}`;
    const isDismissed = typeof app.mp?.isVictoryBannerDismissed === 'function'
      ? app.mp.isVictoryBannerDismissed()
      : (dismissedVictoryKey === vKey);
    if (isDismissed) return;
    const wName = winner.name || 'Company';
    const wColour = winner.colour || DEFAULT_PLAYER_COLOUR;
    const reason = winner.reason || '';

    const continueBtn = el('button.btn.sm.primary', {
      type: 'button',
      text: 'Continue in Sandbox',
      onclick: () => {
        dismissedVictoryKey = vKey;
        app.mp?.dismissVictoryBanner?.();
        hideVictoryBanner();
      },
    });
    const leaveNowBtn = el('button.btn.sm.danger', {
      type: 'button',
      text: 'Leave Room',
      onclick: () => {
        hideVictoryBanner();
        app.mp?.leaveRoom?.();
      },
    });

    const isAge6Victory = !!(winner.mode === 'age6' || app.game?.state?.mpVictory?.mode === 'age6');
    victoryBannerEl = el(`div.mp-victory-banner${isAge6Victory ? '.is-age6' : ''}`, {
      role: 'status',
      'aria-live': 'polite',
      style: {
        position: 'absolute',
        top: '52px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: '20',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '10px 14px',
        borderRadius: '6px',
        background: 'var(--panel, #1c1a17)',
        border: '1px solid var(--accent, #e0a12b)',
        borderTop: '3px solid var(--accent, #e0a12b)',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.72)',
        color: 'var(--ink, #f3ede0)',
        maxWidth: 'min(92vw, 620px)',
        flexWrap: 'wrap',
      },
    },
      el('span', { text: '🏆', style: { fontSize: '20px', lineHeight: '1' } }),
      el('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', flex: '1 1 200px' } },
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '800', fontSize: '13.5px' } },
          el('span.mp-player-dot', { style: { background: wColour } }),
          el('span', { text: `${wName} wins the match!` }),
        ),
        reason ? el('span.muted.small', { text: reason }) : null,
      ),
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, continueBtn, leaveNowBtn),
    );
    container.appendChild(victoryBannerEl);
  };

  const update = () => {
    const mp = app.mp;
    if (!mp || !mp.isConnectedToRoom()) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    const st = mp.getState();
    const code = mp.getRoomCode() || '------';
    setText(codeText, code);

    const co = app.game?.state ? companyById(app.game.state, app.localCompanyId ?? null) : null;
    const players = Array.isArray(st.players) ? st.players : [];
    const me = players.find((p) => p && (p.peerId === st.peerId || p.id === st.peerId));
    const colour = co?.colour || me?.colour || DEFAULT_PLAYER_COLOUR;
    dotEl.style.background = colour;

    const count = players.length || 1;
    setText(playersEl, `${count}P${mp.isHost() ? ' · Host' : ''}`);

    const rttVal = Number.isFinite(st.rttMs) ? st.rttMs : (Number.isFinite(st.rtt) ? st.rtt : st.pingMs);
    const rtt = Number.isFinite(rttVal) ? Math.round(rttVal) : null;
    if (rtt != null) {
      setText(pingEl, `${rtt} ms`);
      pingEl.classList.toggle('is-good', rtt < 80);
      pingEl.classList.toggle('is-warn', rtt >= 80 && rtt <= 180);
      pingEl.classList.toggle('is-bad', rtt > 180);
      pingEl.hidden = false;
    } else {
      pingEl.hidden = true;
    }

    const cfg = st.config || {};
    const isCompetitive = (cfg.playMode ?? cfg.teamMode ?? st.playMode) === 'competitive' || !!app.game?.state?.mpVictory;
    scoreBtn.hidden = !(mp.isActiveGame() && isCompetitive);

    const curAge = app.game?.state ? getCurrentTechAge(app.game.state, app.localCompanyId ?? null) : null;
    const isAge6 = !!(curAge && (curAge.index === 5 || curAge.roman === 'VI' || curAge.id === 'ai_robotics_age'));
    root.classList.toggle('is-age6', isAge6);

    const unread = mp.getUnreadChat();
    badgeEl.hidden = unread <= 0;
    if (unread > 0) setText(badgeEl, unread > 99 ? '99+' : String(unread));
  };

  const unsub = app.mp?.subscribe ? app.mp.subscribe(update) : null;
  update();

  return {
    el: root,
    update,
    showVictoryBanner,
    hideVictoryBanner,
    destroy() {
      hideVictoryBanner();
      if (typeof unsub === 'function') unsub();
      root.remove();
    },
  };
}
