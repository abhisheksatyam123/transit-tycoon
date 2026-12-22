/**
 * In-Game Multiplayer Chat & Activity Log Window (Wave 7 Track D).
 * Scrollable message list with player company colour badges, system events
 * (player joined/left, pause/speed changes, resync notices), and Enter-to-send input.
 */
import { el, clear } from '../../core/dom.js';
import { DEFAULT_PLAYER_COLOUR } from '../../../simulation/company/companyColour.js';

function formatTime(ts) {
  const d = new Date(ts || Date.now());
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Open the Multiplayer Chat & Activity Log window.
 * @param {import('../../core/app.js').App} app
 */
export function openMpChat(app) {
  if (app.wm.windows.has('mpChat')) {
    const existing = app.wm.windows.get('mpChat');
    if (existing.shaded && typeof existing.setShaded === 'function') existing.setShaded(false);
    app.wm.focus(existing);
    app.mp?.clearUnreadChat?.();
    return existing;
  }

  let unsub = null;

  return app.wm.open('mpChat', {
    title: 'Multiplayer Chat',
    width: 340,
    anchor: 'bottom-left',
    className: 'mp-chat-win',
    onClose() {
      if (typeof unsub === 'function') unsub();
    },
    build(body) {
      const listEl = el('div.mp-chat-list', { role: 'log', 'aria-live': 'polite' });
      const inputEl = /** @type {HTMLInputElement} */ (el('input.input.mp-chat-input', {
        type: 'text',
        maxLength: 300,
        placeholder: 'Message players… (Enter to send)',
        'aria-label': 'Chat message',
      }));

      const send = () => {
        const text = inputEl.value.trim();
        if (!text) return;
        if (!app.mp?.isConnectedToRoom?.()) {
          app.toast('Not connected to a multiplayer room', 'error');
          return;
        }
        app.mp.sendChat(text);
        inputEl.value = '';
        inputEl.focus();
      };

      inputEl.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          send();
        }
      });

      const sendBtn = el('button.btn.sm.primary', {
        type: 'button',
        text: 'Send',
        onclick: send,
      });

      const pingBtn = el('button.btn.sm', {
        type: 'button',
        text: 'Ping View',
        title: 'Ping your current map view centre (or Alt+Click anywhere on the map)',
        onclick: () => {
          if (!app.mp?.isConnectedToRoom?.()) {
            app.toast('Not connected to a multiplayer room', 'error');
            return;
          }
          const center = app.renderer?.camera?.centerTile?.();
          if (!center) {
            app.toast('Camera position unavailable', 'warn');
            return;
          }
          app.mp.sendMapPing?.(center.x, center.y, 'Look here!');
        },
      });

      const wrap = el('div.mp-chat', null,
        listEl,
        el('div.mp-chat-compose', null, inputEl, pingBtn, sendBtn),
      );
      body.appendChild(wrap);

      let lastRenderedCount = -1;
      let lastRenderedId = -1;

      const render = () => {
        const mp = app.mp;
        mp?.clearUnreadChat?.();
        const entries = mp?.getChatLog?.() || [];
        const newestId = entries.length ? entries[entries.length - 1].id : 0;
        if (entries.length === lastRenderedCount && newestId === lastRenderedId) return;
        lastRenderedCount = entries.length;
        lastRenderedId = newestId;

        const nearBottom = (listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight) < 36;

        clear(listEl);
        if (!entries.length) {
          listEl.appendChild(el('div.mp-chat-empty.muted.small', { text: 'No messages yet. Say hello!' }));
          return;
        }

        for (const item of entries) {
          if (item.kind === 'system') {
            listEl.appendChild(el('div.mp-chat-row.is-system', null,
              el('span.mp-chat-time.mono', { text: formatTime(item.ts) }),
              el('span.mp-chat-sys-text', { text: item.text }),
            ));
          } else if (item.kind === 'map_ping') {
            const px = Math.round(Number(item.x) || 0);
            const py = Math.round(Number(item.y) || 0);
            const coordBtn = el('button.btn.sm.mono', {
              type: 'button',
              text: `(${px}, ${py})`,
              title: `Center camera on (${px}, ${py})`,
              style: { marginLeft: '4px', padding: '1px 6px', fontSize: '11px' },
              onclick: () => app.centerOn?.(px, py),
            });
            listEl.appendChild(el('div.mp-chat-row.is-ping', null,
              el('span.mp-chat-time.mono', { text: formatTime(item.ts) }),
              el('span.mp-chat-badge', { style: { background: item.colour || DEFAULT_PLAYER_COLOUR } }),
              el('span.mp-chat-sender', { text: `${item.sender || 'Player'}:` }),
              el('span.mp-chat-text', { text: item.text || 'Look here!' }),
              coordBtn,
            ));
          } else {
            listEl.appendChild(el('div.mp-chat-row', null,
              el('span.mp-chat-time.mono', { text: formatTime(item.ts) }),
              el('span.mp-chat-badge', { style: { background: item.colour || DEFAULT_PLAYER_COLOUR } }),
              el('span.mp-chat-sender', { text: `${item.sender || 'Player'}:` }),
              el('span.mp-chat-text', { text: item.text }),
            ));
          }
        }

        if (nearBottom || entries.length <= 2) {
          listEl.scrollTop = listEl.scrollHeight;
        }
      };

      unsub = app.mp?.subscribe ? app.mp.subscribe(render) : null;
      render();
      return () => {};
    },
  });
}
