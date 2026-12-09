/**
 * Play with Friends Lobby Window (Wave 7 Track D).
 *
 * - Entry view (not in a room): Player Name (persisted in localStorage), 16-color swatch picker
 *   (COMPANY_COLOURS), "Create Room", and "Join Room" (6-char room code, auto-filled from ?room=CODE).
 * - Lobby view (in a room): Large copyable Room Code + "Copy Invite Link" button, live Players list
 *   (name, color dot, Host crown badge, Ready checkmark, assigned Company slot), Host Game Settings
 *   (editable for host, read-only summary for guests), Ready toggle, Start Game (host-only), Leave Room.
 */
import { el, clear } from '../dom.js';
import { COMPANY_COLOURS, DEFAULT_PLAYER_COLOUR } from '../../simulation/companyColour.js';
import { companyById } from '../../simulation/owner.js';
import { getCurrentTechAge } from '../../simulation/techTree.js';
import { initMpVictory, getMpStandings } from '../../simulation/mpVictory.js';
import { serializeState } from '../../simulation/save.js';
import { playStyleSettings } from '../newGamePrefs.js';
import { companyValue } from '../statusbar.js';
import { money } from '../format.js';
import { buildInviteUrl, getRoomCodeFromUrl } from '../../net/protocol.js';

const STORAGE_NAME_KEY = 'tt.mp.playerName';
const STORAGE_COLOUR_KEY = 'tt.mp.playerColour';

const GAME_MODES = [
  { id: 'classic', label: 'Classic' },
  { id: 'city', label: 'City Builder' },
  { id: 'republic', label: 'Republic Mode' },
  { id: 'realistic_republic', label: 'Realistic Republic' },
  { id: 'nation', label: 'Nation Builder' },
];

const MAP_SIZES = [64, 96, 128];
const VALID_VICTORY_MODES = new Set(['sandbox', 'age5', 'age6', 'net_worth']);
const DEFAULT_VICTORY_TARGET = 5_000_000;

function victoryModeSummary(mode, target) {
  if (mode === 'age5') return 'First to Age V';
  if (mode === 'age6') return 'First to Age VI';
  if (mode === 'net_worth') return `Net Worth Race (${money(target || DEFAULT_VICTORY_TARGET)})`;
  return 'Sandbox';
}

function loadSavedName() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_NAME_KEY) : null;
    return v && v.trim() ? v.trim().slice(0, 24) : 'Player';
  } catch {
    return 'Player';
  }
}

function savePlayerName(name) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_NAME_KEY, name);
  } catch { /* ignore */ }
}

function loadSavedColour() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_COLOUR_KEY) : null;
    if (v && COMPANY_COLOURS.some((c) => c.hex === v)) return v;
  } catch { /* ignore */ }
  return DEFAULT_PLAYER_COLOUR;
}

function savePlayerColour(hex) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_COLOUR_KEY, hex);
  } catch { /* ignore */ }
}

async function copyInvite(text) {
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

function defaultHostConfig() {
  return {
    playMode: 'coop',
    gameMode: 'city',
    victoryMode: 'sandbox',
    victoryTarget: DEFAULT_VICTORY_TARGET,
    techDrivenAges: true,
    hostOnlySpeed: false,
    mapSize: 96,
    seed: Math.floor(Math.random() * 1e6) || 1,
    startYear: 1950,
  };
}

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

function gameModeLabel(id) {
  const m = GAME_MODES.find((x) => x.id === id);
  return m ? m.label : 'City Builder';
}

/**
 * Open the Play with Friends lobby window.
 * @param {import('../app.js').App} app
 * @param {{roomCode?: string}|string} [arg]
 */
export function openMpLobby(app, arg) {
  if (app.wm.windows.has('mpLobby')) app.wm.close('mpLobby');

  const initialCode = (
    (typeof arg === 'string' ? arg : arg?.roomCode) ||
    (typeof getRoomCodeFromUrl === 'function' ? getRoomCodeFromUrl() : null) ||
    ''
  ).trim().toUpperCase().slice(0, 6);

  let playerName = loadSavedName();
  let playerColour = loadSavedColour();
  let joinCode = initialCode;
  let localHostCfg = defaultHostConfig();
  let copiedTimer = null;
  let copiedFlag = false;
  let starting = false;
  let unsub = null;

  return app.wm.open('mpLobby', {
    title: 'Play with Friends',
    width: 490,
    className: 'mp-lobby-win',
    onClose() {
      if (copiedTimer) clearTimeout(copiedTimer);
      if (typeof unsub === 'function') unsub();
    },
    build(body) {
      const root = el('div.mp-lobby');
      body.appendChild(root);

      const getMergedConfig = (roomState) => {
        const remote = (roomState && roomState.config && typeof roomState.config === 'object') ? roomState.config : {};
        const rawVictory = remote.victoryMode ?? localHostCfg.victoryMode ?? 'sandbox';
        const victoryMode = VALID_VICTORY_MODES.has(rawVictory) ? rawVictory : 'sandbox';
        const rawTarget = Number(remote.victoryTarget ?? localHostCfg.victoryTarget ?? DEFAULT_VICTORY_TARGET);
        const victoryTarget = Number.isFinite(rawTarget) && rawTarget > 0 ? Math.floor(rawTarget) : DEFAULT_VICTORY_TARGET;
        return {
          ...localHostCfg,
          ...remote,
          playMode: remote.playMode ?? remote.teamMode ?? localHostCfg.playMode ?? 'coop',
          victoryMode,
          victoryTarget,
          techDrivenAges: remote.techDrivenAges !== undefined ? !!remote.techDrivenAges : localHostCfg.techDrivenAges,
          hostOnlySpeed: remote.hostOnlySpeed !== undefined ? !!remote.hostOnlySpeed : !!localHostCfg.hostOnlySpeed,
        };
      };

      const renderEntry = () => {
        const mp = app.mp;
        const errText = mp?.getLastError?.() || '';
        const busy = !!mp?.isConnecting?.();

        const nameInput = /** @type {HTMLInputElement} */ (el('input.input', {
          type: 'text',
          maxLength: 24,
          placeholder: 'Your display name',
          value: playerName,
          'aria-label': 'Player name',
          oninput: (e) => {
            playerName = e.target.value;
            savePlayerName(playerName.trim() || 'Player');
          },
        }));

        const swatchWrap = el('div.mp-swatches', { role: 'radiogroup', 'aria-label': 'Company colour' });
        for (const c of COMPANY_COLOURS) {
          const active = c.hex === playerColour;
          const sw = el(`button.mp-swatch${active ? '.is-selected' : ''}`, {
            type: 'button',
            title: c.name,
            'aria-label': c.name,
            'aria-checked': String(active),
            role: 'radio',
            style: { background: c.hex },
            onclick: () => {
              playerColour = c.hex;
              savePlayerColour(c.hex);
              for (const node of swatchWrap.children) {
                const match = node.dataset.hex === c.hex;
                node.classList.toggle('is-selected', match);
                node.setAttribute('aria-checked', String(match));
              }
            },
          });
          sw.dataset.hex = c.hex;
          swatchWrap.appendChild(sw);
        }

        const createBtn = el('button.btn.primary.mp-create-btn', {
          type: 'button',
          disabled: busy,
          text: busy ? 'Connecting…' : 'Create Room',
          onclick: async () => {
            const name = (nameInput.value || '').trim() || 'Player';
            playerName = name;
            savePlayerName(name);
            try {
              await mp.createRoom({ name, playerName: name, colour: playerColour, config: { ...localHostCfg } });
            } catch { /* error surfaced via mp.getLastError() */ }
          },
        });

        const codeInput = /** @type {HTMLInputElement} */ (el('input.input.mono.mp-code-input', {
          type: 'text',
          maxLength: 6,
          placeholder: 'ABC123',
          value: joinCode,
          'aria-label': 'Room code',
          oninput: (e) => {
            const clean = String(e.target.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
            e.target.value = clean;
            joinCode = clean;
          },
          onkeydown: (e) => {
            if (e.key === 'Enter') joinBtn.click();
          },
        }));

        const joinBtn = el('button.btn.mp-join-btn', {
          type: 'button',
          disabled: busy,
          text: 'Join Room',
          onclick: async () => {
            const code = (codeInput.value || '').trim().toUpperCase();
            if (code.length < 4) {
              app.toast('Enter a valid 6-character room code', 'error');
              codeInput.focus();
              return;
            }
            const name = (nameInput.value || '').trim() || 'Player';
            playerName = name;
            savePlayerName(name);
            try {
              await mp.joinRoom(code, { name, playerName: name, colour: playerColour });
            } catch { /* error surfaced via mp.getLastError() */ }
          },
        });

        clear(root);
        root.appendChild(el('div.mp-section', null,
          el('div.mp-section-title', { text: 'Player Profile' }),
          el('label.field', null, el('span.field-label', { text: 'Name' }), nameInput),
          el('div.field', null, el('span.field-label', { text: 'Colour' }), swatchWrap),
        ));

        root.appendChild(el('div.mp-entry-grid', null,
          el('div.mp-card', null,
            el('div.mp-card-title', { text: 'Host a New Room' }),
            el('p.muted.small', { text: 'Create a private room, pick game settings, and share the invite link with friends.' }),
            createBtn,
          ),
          el('div.mp-card', null,
            el('div.mp-card-title', { text: 'Join with Code' }),
            el('p.muted.small', { text: 'Enter a 6-character room code or open an invite link.' }),
            el('div.mp-join-row', null, codeInput, joinBtn),
          ),
        ));

        if (errText) {
          root.appendChild(el('div.mp-error-banner', { role: 'alert', text: errText }));
        }
      };

      const handleStartGame = async (st, cfg) => {
        if (starting) return;
        const mp = app.mp;
        if (!mp || !mp.isHost()) return;
        starting = true;
        render();

        try {
          const mode = cfg.gameMode || 'city';
          const styleSettings = playStyleSettings(mode);
          const settings = {
            ...styleSettings,
            techTreeGating: !!cfg.techDrivenAges,
            techDrivenAges: !!cfg.techDrivenAges,
          };
          const mapSize = MAP_SIZES.includes(Number(cfg.mapSize)) ? Number(cfg.mapSize) : 96;
          const seed = Number.isFinite(Number(cfg.seed)) && Number(cfg.seed) > 0
            ? Math.floor(Number(cfg.seed))
            : (Math.floor(Math.random() * 1e6) || 1);
          const startYear = Number.isFinite(Number(cfg.startYear))
            ? Math.max(1850, Math.min(2050, Math.floor(Number(cfg.startYear))))
            : 1950;

          const gameOpts = {
            seed,
            width: mapSize,
            height: mapSize,
            startYear,
            settings,
          };
          if (mode === 'nation') {
            gameOpts.nationMode = true;
            gameOpts.frontier = true;
          }

          const game = app.GameClass.create(gameOpts);
          const players = Array.isArray(st.players) ? st.players : [];
          const hostPeerId = st.hostId || st.peerId;
          const hostPlayer = players.find((p) => p && (p.peerId === hostPeerId || p.id === hostPeerId));

          if (hostPlayer?.colour && typeof game.setCompanyColour === 'function') {
            game.setCompanyColour(hostPlayer.colour);
          }
          if (hostPlayer && (hostPlayer.playerName || hostPlayer.name) && typeof game.renameCompany === 'function') {
            const hName = hostPlayer.playerName || hostPlayer.name;
            game.renameCompany(`${hName} Transit`);
          }

          /** @type {Record<string, number|null>} */
          const assignments = {};
          const competitive = (cfg.playMode || cfg.teamMode) === 'competitive';

          for (const p of players) {
            if (!p) continue;
            const pid = p.peerId || p.id;
            if (!pid) continue;
            if (!competitive || pid === hostPeerId) {
              assignments[pid] = null; // Host company (or shared Co-op company)
            } else {
              const pName = `${p.playerName || p.name || 'Player'} Transit`;
              const pColour = p.colour || DEFAULT_PLAYER_COLOUR;
              let compId = null;
              if (typeof game.createHumanCompany === 'function') {
                const res = game.createHumanCompany(pName, pColour);
                compId = res?.companyId ?? res?.id ?? res?.company?.id ?? null;
              }
              assignments[pid] = compId;
            }
          }

          if (competitive) {
            initMpVictory(game.state, {
              mode: cfg.victoryMode || 'sandbox',
              target: cfg.victoryTarget || DEFAULT_VICTORY_TARGET,
            });
          }

          const snapshot = serializeState(game.state, { pack: true });
          await mp.startGame(snapshot, assignments);
        } catch (err) {
          const msg = err && err.message ? err.message : String(err);
          app.toast(`Could not start multiplayer game: ${msg}`, 'error');
        } finally {
          starting = false;
          render();
        }
      };

      const renderLobby = () => {
        const mp = app.mp;
        const st = mp.getState();
        const code = mp.getRoomCode() || '------';
        const host = mp.isHost();
        const cfg = getMergedConfig(st);
        const players = Array.isArray(st.players) ? st.players : [];
        const hostPeerId = st.hostId || (host ? st.peerId : null);
        const me = players.find((p) => p && (p.peerId === st.peerId || p.id === st.peerId));
        const errText = mp.getLastError();

        const inviteBtn = el(`button.btn.sm.mp-copy-btn${copiedFlag ? '.mp-copied' : ''}`, {
          type: 'button',
          text: copiedFlag ? '✓ Link Copied!' : 'Copy Invite Link',
          onclick: async () => {
            const url = buildInviteUrl(code);
            const ok = await copyInvite(url);
            if (ok) {
              copiedFlag = true;
              if (copiedTimer) clearTimeout(copiedTimer);
              copiedTimer = setTimeout(() => { copiedFlag = false; render(); }, 2000);
              render();
            } else {
              app.toast(`Invite link: ${url}`, 'info');
            }
          },
        });

        const roomHeader = el('div.mp-room-header', null,
          el('div.mp-room-code-block', null,
            el('span.mp-room-label', { text: 'ROOM CODE' }),
            el('span.mp-room-code.mono', { text: code, title: 'Share this code with friends' }),
          ),
          el('div.mp-room-actions', null, inviteBtn),
        );

        const leaveBtn = el('button.btn.danger', {
          type: 'button',
          text: 'Leave Room',
          onclick: () => mp.leaveRoom(),
        });

        // In-Game Players Roster view when a multiplayer session is active
        if (mp.isActiveGame?.()) {
          const gameState = app.game?.state || null;
          const rosterList = el('div.mp-players-list');
          const standings = gameState ? (typeof app.game?.getMpStandings === 'function' ? app.game.getMpStandings() : getMpStandings(gameState)) : [];
          const rankByComp = new Map();
          if (Array.isArray(standings)) {
            for (let idx = 0; idx < standings.length; idx++) {
              const entry = standings[idx];
              if (!entry) continue;
              rankByComp.set(entry.companyId ?? null, Number.isFinite(entry.rank) ? entry.rank : (idx + 1));
            }
          }
          const sortedPlayers = players
            .map((p, origIdx) => ({ p, origIdx, rank: p ? (rankByComp.get(p.companyId ?? null) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER }))
            .sort((a, b) => (a.rank - b.rank) || (a.origIdx - b.origIdx))
            .map((x) => x.p);

          for (const p of sortedPlayers) {
            if (!p) continue;
            const pid = p.peerId || p.id;
            const isMe = pid === st.peerId;
            const isRowHost = pid === hostPeerId || !!p.isHost;
            const name = p.playerName || p.name || 'Player';
            const compId = p.companyId ?? null;
            const pAge = gameState ? getCurrentTechAge(gameState, compId) : null;
            const ageLabel = pAge ? `Age ${pAge.roman} · ${pAge.shortName || pAge.name}` : 'Age I';
            const co = gameState ? companyById(gameState, compId) : null;
            const colour = co?.colour || p.colour || DEFAULT_PLAYER_COLOUR;
            const compName = co?.name || (compId == null ? (gameState?.company?.name || 'Shared Company') : `Company #${compId}`);
            const worth = gameState ? companyValue(gameState, compId) : 0;
            const jumpTarget = findCompanyJumpTarget(gameState, compId);

            const jumpBtn = el('button.btn.sm', {
              type: 'button',
              text: 'Jump',
              disabled: !jumpTarget,
              title: jumpTarget ? `Jump to ${compName}'s ${jumpTarget.label} (${jumpTarget.x}, ${jumpTarget.y})` : 'No HQ or depot built yet',
              onclick: () => {
                if (jumpTarget) app.centerOn?.(jumpTarget.x, jumpTarget.y);
              },
            });

            const rank = rankByComp.get(compId);
            const rankClass = rank === 1 ? '.is-rank-1' : rank === 2 ? '.is-rank-2' : rank === 3 ? '.is-rank-3' : '';
            rosterList.appendChild(el(`div.mp-player-row.mp-roster-row${isMe ? '.is-me' : ''}`, null,
              rank != null ? el(`span.mono.mp-rank-pill${rankClass}`, { text: `#${rank}` }) : null,
              el('span.mp-player-dot', { style: { background: colour } }),
              el('span.mp-player-name', { text: isMe ? `${name} (You)` : name }),
              isRowHost ? el('span.mp-badge.mp-badge-host', { text: '👑 Host' }) : null,
              el('span.mp-badge.mp-badge-slot', { text: compName }),
              el(`span.mp-badge${(pAge?.index === 5 || pAge?.id === 'ai_robotics_age') ? '.mp-badge-age6' : ''}`, { text: ageLabel, title: pAge?.name || 'Current Tech Age' }),
              el('span.mono.mp-player-worth', { text: money(worth), title: 'Live Net Worth' }),
              jumpBtn,
            ));
          }

          const chatBtn = el('button.btn', {
            type: 'button',
            text: 'Open Chat',
            onclick: () => app.open?.('mpChat'),
          });

          clear(root);
          root.appendChild(roomHeader);
          root.appendChild(el('div.mp-section', null,
            el('div.mp-section-title', { text: `In-Game Players Roster (${players.length})` }),
            rosterList,
          ));
          if (errText) root.appendChild(el('div.mp-error-banner', { role: 'alert', text: errText }));
          root.appendChild(el('div.mp-footer', null,
            leaveBtn,
            el('div.mp-footer-right', null, chatBtn),
          ));
          return;
        }

        const isCompetitive = (cfg.playMode || cfg.teamMode) === 'competitive';

        // Players list
        const playersList = el('div.mp-players-list');
        let compSlot = 1;
        for (const p of players) {
          if (!p) continue;
          const pid = p.peerId || p.id;
          const isMe = pid === st.peerId;
          const isRowHost = pid === hostPeerId || !!p.isHost;
          const name = p.playerName || p.name || 'Player';
          const colour = p.colour || DEFAULT_PLAYER_COLOUR;
          const ready = !!p.ready || isRowHost;
          const slotLabel = isCompetitive
            ? `Company #${compSlot++}`
            : 'Shared Company';

          playersList.appendChild(el(`div.mp-player-row${isMe ? '.is-me' : ''}`, null,
            el('span.mp-player-dot', { style: { background: colour } }),
            el('span.mp-player-name', { text: isMe ? `${name} (You)` : name }),
            isRowHost ? el('span.mp-badge.mp-badge-host', { text: '👑 Host' }) : null,
            el('span.mp-badge.mp-badge-slot', { text: slotLabel }),
            el(`span.mp-badge${ready ? '.mp-badge-ready' : '.mp-badge-wait'}`, {
              text: ready ? '✓ Ready' : 'Not ready',
            }),
          ));
        }

        // Settings section
        const settingsSection = el('div.mp-section', null,
          el('div.mp-section-title', { text: host ? 'Host Game Settings' : 'Game Settings (Host Controlled)' }),
        );

        if (host) {
          const emitCfg = (patch) => {
            localHostCfg = { ...cfg, ...patch };
            mp.updateConfig(patch);
          };

          const teamSel = /** @type {HTMLSelectElement} */ (el('select.input', {
            'aria-label': 'Team mode',
            onchange: (e) => emitCfg({ playMode: e.target.value }),
          },
            el('option', { value: 'coop', text: 'Co-op (Shared Company)', selected: !isCompetitive }),
            el('option', { value: 'competitive', text: 'Competitive (Separate Companies)', selected: isCompetitive }),
          ));

          const modeSel = /** @type {HTMLSelectElement} */ (el('select.input', {
            'aria-label': 'Game mode',
            onchange: (e) => emitCfg({ gameMode: e.target.value }),
          }, ...GAME_MODES.map((m) => el('option', { value: m.id, text: m.label, selected: cfg.gameMode === m.id }))));

          const victorySel = isCompetitive ? /** @type {HTMLSelectElement} */ (el('select.input', {
            'aria-label': 'Victory mode',
            onchange: (e) => emitCfg({ victoryMode: e.target.value }),
          },
            el('option', { value: 'sandbox', text: 'Sandbox', selected: cfg.victoryMode === 'sandbox' }),
            el('option', { value: 'age5', text: 'First to Age V', selected: cfg.victoryMode === 'age5' }),
            el('option', { value: 'age6', text: 'First to Age VI (AI & Robotics)', selected: cfg.victoryMode === 'age6' }),
            el('option', { value: 'net_worth', text: 'Net Worth Race', selected: cfg.victoryMode === 'net_worth' }),
          )) : null;

          const victoryTargetInput = (isCompetitive && cfg.victoryMode === 'net_worth') ? /** @type {HTMLInputElement} */ (el('input.input.mono', {
            type: 'number',
            min: '100000',
            step: '500000',
            value: String(cfg.victoryTarget ?? DEFAULT_VICTORY_TARGET),
            'aria-label': 'Net worth target',
            onchange: (e) => emitCfg({ victoryTarget: Math.max(100_000, Math.floor(Number(e.target.value) || DEFAULT_VICTORY_TARGET)) }),
          })) : null;

          const techChk = /** @type {HTMLInputElement} */ (el('input', {
            type: 'checkbox',
            checked: !!cfg.techDrivenAges,
            onchange: (e) => emitCfg({ techDrivenAges: !!e.target.checked }),
          }));

          const hostSpeedChk = /** @type {HTMLInputElement} */ (el('input', {
            type: 'checkbox',
            checked: !!cfg.hostOnlySpeed,
            onchange: (e) => emitCfg({ hostOnlySpeed: !!e.target.checked }),
          }));

          const sizeSel = /** @type {HTMLSelectElement} */ (el('select.input', {
            'aria-label': 'Map size',
            onchange: (e) => emitCfg({ mapSize: Number(e.target.value) }),
          }, ...MAP_SIZES.map((sz) => el('option', { value: String(sz), text: `${sz} × ${sz}`, selected: Number(cfg.mapSize) === sz }))));

          const seedInput = /** @type {HTMLInputElement} */ (el('input.input.mono', {
            type: 'number',
            value: String(cfg.seed ?? 1),
            'aria-label': 'Map seed',
            onchange: (e) => emitCfg({ seed: Math.max(1, Math.floor(Number(e.target.value) || 1)) }),
          }));
          const diceBtn = el('button.btn.sm', {
            type: 'button',
            text: '🎲',
            title: 'Randomize seed',
            onclick: () => {
              const s = Math.floor(Math.random() * 1e6) || 1;
              seedInput.value = String(s);
              emitCfg({ seed: s });
            },
          });

          const yearInput = /** @type {HTMLInputElement} */ (el('input.input.mono', {
            type: 'number',
            min: '1850',
            max: '2050',
            value: String(cfg.startYear ?? 1950),
            'aria-label': 'Start year',
            onchange: (e) => emitCfg({ startYear: Math.max(1850, Math.min(2050, Math.floor(Number(e.target.value) || 1950))) }),
          }));

          settingsSection.appendChild(el('div.mp-settings-grid', null,
            el('label.field', null, el('span.field-label', { text: 'Team Mode' }), teamSel),
            el('label.field', null, el('span.field-label', { text: 'Game Mode' }), modeSel),
            victorySel ? el('label.field', null, el('span.field-label', { text: 'Victory Mode' }), victorySel) : null,
            victoryTargetInput ? el('label.field', null, el('span.field-label', { text: 'Target Net Worth ($)' }), victoryTargetInput) : null,
            el('label.field', null, el('span.field-label', { text: 'Map Size' }), sizeSel),
            el('label.field', null, el('span.field-label', { text: 'Start Year' }), yearInput),
            el('div.field', null, el('span.field-label', { text: 'Seed' }), el('span.inline', null, seedInput, diceBtn)),
            el('label.mp-check-row', null, techChk, el('span', { text: 'Tech-Driven Ages & Unlocks (driven by Tech Tree)' })),
            el('label.mp-check-row', null, hostSpeedChk, el('span', { text: 'Host-only speed/pause' })),
          ));
        } else {
          settingsSection.appendChild(el('div.mp-settings-summary', null,
            el('div.mp-sum-item', null, el('span.muted', { text: 'Team Mode' }), el('strong', { text: isCompetitive ? 'Competitive (Separate)' : 'Co-op (Shared)' })),
            el('div.mp-sum-item', null, el('span.muted', { text: 'Game Mode' }), el('strong', { text: gameModeLabel(cfg.gameMode) })),
            isCompetitive ? el('div.mp-sum-item', null, el('span.muted', { text: 'Victory Mode' }), el('strong', { text: victoryModeSummary(cfg.victoryMode, cfg.victoryTarget) })) : null,
            el('div.mp-sum-item', null, el('span.muted', { text: 'Map Size' }), el('strong.mono', { text: `${cfg.mapSize || 96} × ${cfg.mapSize || 96}` })),
            el('div.mp-sum-item', null, el('span.muted', { text: 'Start Year' }), el('strong.mono', { text: String(cfg.startYear || 1950) })),
            el('div.mp-sum-item', null, el('span.muted', { text: 'Seed' }), el('strong.mono', { text: String(cfg.seed || 'Random') })),
            el('div.mp-sum-item', null, el('span.muted', { text: 'Tech-Driven Ages' }), el('strong', { text: cfg.techDrivenAges ? 'On (Tech Tree)' : 'Off' })),
            el('div.mp-sum-item', null, el('span.muted', { text: 'Host-only speed/pause' }), el('strong', { text: cfg.hostOnlySpeed ? 'On' : 'Off' })),
          ));
        }

        // Footer actions
        const isReady = !!me?.ready;
        const readyBtn = el(`button.btn${isReady ? '.mp-ready-on' : ''}`, {
          type: 'button',
          text: isReady ? '✓ Ready' : 'Mark Ready',
          onclick: () => mp.updatePlayer({ ready: !isReady }),
        });

        const totalPlayers = players.filter(Boolean).length;
        const readyCount = players.filter((p) => p && (!!p.ready || (p.peerId || p.id) === hostPeerId || !!p.isHost)).length;
        const startLabel = starting
          ? 'Starting World…'
          : (totalPlayers > 1 && readyCount < totalPlayers ? `Start Game · Ready (${readyCount}/${totalPlayers})` : 'Start Game');
        const startBtn = host ? el('button.btn.primary', {
          type: 'button',
          disabled: starting,
          text: startLabel,
          title: totalPlayers > 1 && readyCount < totalPlayers
            ? `${readyCount} of ${totalPlayers} players marked ready (host can start anytime)`
            : 'Start the multiplayer game',
          onclick: () => handleStartGame(st, cfg),
        }) : null;

        clear(root);
        root.appendChild(roomHeader);
        root.appendChild(el('div.mp-section', null,
          el('div.mp-section-title', { text: `Players (${players.length})` }),
          playersList,
        ));
        root.appendChild(settingsSection);
        if (errText) root.appendChild(el('div.mp-error-banner', { role: 'alert', text: errText }));
        root.appendChild(el('div.mp-footer', null,
          leaveBtn,
          el('div.mp-footer-right', null, !host ? readyBtn : null, startBtn),
        ));
      };

      const render = () => {
        if (app.mp?.isConnectedToRoom?.()) renderLobby();
        else renderEntry();
      };

      let lastRosterRefreshAt = 0;
      unsub = app.mp?.subscribe ? app.mp.subscribe(render) : null;
      render();
      return () => {
        if (app.mp?.isActiveGame?.()) {
          const now = Date.now();
          if (now - lastRosterRefreshAt >= 1000) {
            lastRosterRefreshAt = now;
            renderLobby();
          }
        }
      };
    },
  });
}
