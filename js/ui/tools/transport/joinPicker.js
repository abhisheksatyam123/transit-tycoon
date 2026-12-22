/**
 * Distant-join picker (OpenTTD station picker): Ctrl+click when placing a station on a spot with
 * no station of ours adjacent opens a small list of our stations within the spread limit plus
 * "New station". The choice is passed to the build command as opts.joinStationId.
 */
import { el } from '../../core/dom.js';
import { spreadOk } from '../../../simulation/transport/stations/stations.js';
import { getSetting } from '../../../simulation/core/settings.js';

/** True when one of the footprint tiles is 4-adjacent to a station tile of ours. */
export function adjacentOwn(state, tiles) {
  const m = state.map;
  for (const p of tiles) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = p.x + dx, y = p.y + dy;
      if (x < 0 || y < 0 || x >= m.width || y >= m.height) continue;
      const b = m.tiles[y * m.width + x].building;
      if (b && b.type === 'station') {
        const st = state.stations.find((q) => q.id === b.stationId);
        if (!st || st.ownerId == null) return true; // rival stations (ownerId) are not ours
      }
    }
  }
  return false;
}

/** Our stations (any facility, as in OpenTTD) that the footprint could join (within spread). */
export function joinChoices(state, kind, tiles) {
  const limit = getSetting(state, 'stationSpread');
  if (getSetting(state, 'distantJoinStations') === false) return []; // OpenTTD distant_join off: no picker
  return state.stations.filter((st) => st.ownerId == null && spreadOk(st, tiles, limit))
    .map((st) => ({ id: st.id, name: st.name }));
}

/**
 * Small floating list at screen point (x,y). `onPick(id|null)` runs once; null = New station.
 * Escape or a click outside dismisses it without building.
 */
/** Active picker close callback so re-opening cleans up document capture listeners. */
let activeClose = null;

export function openJoinPicker(app, { x, y, choices, onPick }) {
  if (activeClose) activeClose();
  document.querySelectorAll('.join-picker').forEach((n) => n.remove());
  let done = false;
  let armTimer = 0;
  // Always removes every listener it may have attached (the pointerdown one is armed a tick later).
  const close = () => {
    if (done) return;
    done = true;
    if (activeClose === close) activeClose = null;
    clearTimeout(armTimer);
    root.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onOutside, true);
  };
  activeClose = close;
  const pick = (id) => { if (done) return; close(); onPick(id); };
  // Escape cancels only the picker: stopPropagation keeps input.js from also cancelling the station tool or closing a window.
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const onOutside = (e) => { if (!root.contains(e.target)) close(); };
  const buttons = [];
  const btn = (label, id) => {
    const b = el('button.btn', { type: 'button', text: label, onclick: () => pick(id) });
    buttons.push(b);
    return b;
  };
  const root = el('div.join-picker', { role: 'menu', 'aria-label': 'Join station' },
    el('div.muted', { text: 'Join station' }),
    ...choices.map((c) => btn(c.name, c.id)),
    btn('New station', null));
  root.style.position = 'fixed';
  root.style.zIndex = '70';
  root.style.display = 'flex';
  root.style.flexDirection = 'column';
  root.style.gap = '4px';
  root.style.padding = '6px';
  root.style.background = 'var(--panel, #1c1a17)';
  root.style.color = 'var(--ink, #f3ede0)';
  root.style.border = '1px solid var(--border-strong, #464037)';
  root.style.borderRadius = 'var(--radius-sm, 4px)';
  root.style.boxShadow = 'var(--shadow, 0 10px 26px rgba(0, 0, 0, 0.65))';
  document.body.appendChild(root);
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1024;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 768;
  const w = root.offsetWidth || 180;
  const h = root.offsetHeight || (36 + (choices.length + 1) * 30);
  const clampedX = Math.max(8, Math.min(Math.max(8, vw - w - 8), Math.round(x || 0)));
  const clampedY = Math.max(8, Math.min(Math.max(8, vh - h - 8), Math.round(y || 0)));
  root.style.left = `${clampedX}px`;
  root.style.top = `${clampedY}px`;
  if (buttons[0] && typeof buttons[0].focus === 'function') buttons[0].focus({ preventScroll: true });
  document.addEventListener('keydown', onKey, true);
  armTimer = setTimeout(() => { if (!done) document.addEventListener('pointerdown', onOutside, true); }, 0);
  return { close };
}
