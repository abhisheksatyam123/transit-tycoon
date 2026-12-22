/**
 * Block signal tool (T3b, OpenTTD CMD_BUILD_SIGNALS): click a straight rail tile to place a two-way block
 * signal; click a tile that already has one to remove it. Hover shows the price or the refusal reason.
 *
 * Drag (OpenTTD drag signals): press on one tile, drag along a straight, diagonal or L run, release to place a
 * signal every `signalSpacing` tiles (ui/tools/transport/signalSpacing.js, default 4), using the selected kind. Ctrl+drag removes
 * the signals on the run. The preview shows the run's total cost. A run stops at junctions/stations (signalRun.js).
 * A press and release on the same tile is a plain click, unchanged. Ctrl+click (no drag) on an existing signal
 * converts it to the selected kind (OpenTTD convert flag; cost = signal build price, see convertSignal).
 */
import { createPlacementTool } from '../placement.js';
import { money } from '../../core/format.js';
import { signalDefaultDir, SIGNAL_KINDS } from '../../../simulation/transport/signals/signals.js';
import { lTiles } from '../geometry.js';
import { diagPath } from '../../../simulation/core/shapes.js';
import { getSignalSpacing } from './signalSpacing.js';
import { traceRailSection } from '../../../simulation/transport/signals/signalRun.js';

/** Ordered list of selectable signal kinds. */
export const KINDS = Object.freeze([...SIGNAL_KINDS]);

/** Human-readable labels for each signal kind. */
export const KIND_LABELS = Object.freeze({
  block: 'block',
  oneway: 'one-way',
  path: 'path',
  entry: 'entry pre-signal',
  exit: 'exit pre-signal',
  combo: 'combo pre-signal',
});

/**
 * Tiles of a signal drag from a to b: straight when aligned, a 45-degree staircase when diagonal, else L-shaped.
 * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
 * @returns {{x:number,y:number}[]}
 */
export function signalDragTiles(x0, y0, x1, y1) {
  const ax = Math.abs(x1 - x0), ay = Math.abs(y1 - y0);
  if (ax === ay) return diagPath(x0, y0, x1, y1);
  return lTiles(x0, y0, x1, y1);
}

/** Bounding box {x0,y0,x1,y1} of a result's positions (for the renderer area invalidation); null when none. */
function positionsArea(res) {
  if (!res || !res.positions || !res.positions.length) return undefined;
  const area = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of res.positions) {
    area.x0 = Math.min(area.x0, p.x); area.x1 = Math.max(area.x1, p.x);
    area.y0 = Math.min(area.y0, p.y); area.y1 = Math.max(area.y1, p.y);
  }
  return area;
}

/** @param {import('../../core/app.js').App} app */
export function createSignalTool(app) {
  /** Kind used for the next placement (T3c): block (two-way), oneway, path, or pre-signals. */
  let kind = KINDS[0];
  let start = null;
  let lastKey = '';
  let ctrlPreview = false; // Ctrl held during the drag: preview removal

  const getKind = () => kind;
  const setKind = (nextKind) => {
    if (!KINDS.includes(nextKind)) return false;
    kind = nextKind;
    lastKey = '';
    if (app && app.ui && typeof app.ui.updateHint === 'function') app.ui.updateHint();
    return true;
  };

  const base = createPlacementTool(app, {
    id: 'signal',
    label: 'Signal',
    hint: () => {
      const label = KIND_LABELS[kind] || kind;
      const cost = money(app.game.buildSignal(0, 0, { dryRun: true }).cost || 0);
      return `Signal [${label}] — press Shift+S, Tab, or [ ] to cycle kind (${KINDS.map((k) => KIND_LABELS[k] || k).join(', ')}). Click straight rail to place (${cost}); drag every ${getSignalSpacing()} tiles (Ctrl+drag removes); click one-way/path to flip or remove; Ctrl+click to convert or auto-signal section. Esc cancels.`;
    },
    command: (game, x, y, opts) => {
      const t = game.state.map.tiles[y * game.state.map.width + x];
      if (!t.signal) return game.buildSignal(x, y, { ...opts, type: kind });
      // one-way/path signal at its default direction: the first click reverses it, the next click removes it
      if (typeof t.signal === 'object' && t.signal.dir === signalDefaultDir(game.state, x, y)) return game.flipSignal(x, y, opts);
      return game.removeSignal(x, y, opts);
    },
    footprint: (x, y) => [{ x, y }],
    key: (e) => {
      if (!e) return false;
      const isShiftS = (e.key === 'S' && e.shiftKey !== false) || (e.shiftKey === true && e.key === 's');
      if (e.key === '[') {
        kind = KINDS[(KINDS.indexOf(kind) - 1 + KINDS.length) % KINDS.length];
        lastKey = '';
        if (app && app.ui && typeof app.ui.updateHint === 'function') app.ui.updateHint();
        return true;
      }
      if (e.key === ']' || e.key === 'Tab' || isShiftS) {
        kind = KINDS[(KINDS.indexOf(kind) + 1) % KINDS.length];
        lastKey = '';
        if (app && app.ui && typeof app.ui.updateHint === 'function') app.ui.updateHint();
        return true;
      }
      return false;
    },
  });

  /** Preview the drag run: tiles + dry-run cost (or refusal). */
  const preview = (end) => {
    ctrlPreview = !!end.ctrl; // input.js passes Ctrl with every hover/move; it drives the removal preview
    const tiles = signalDragTiles(start.x, start.y, end.x, end.y);
    const key = `${start.x},${start.y},${end.x},${end.y},${getSignalSpacing()},${kind},${ctrlPreview}`;
    if (key !== lastKey) {
      lastKey = key;
      const res = app.game.buildSignalRun(tiles, { spacing: getSignalSpacing(), remove: ctrlPreview, type: kind, dryRun: true });
      const label = res.ok ? `${res.tiles} signal${res.tiles === 1 ? '' : 's'} · ${money(res.cost || 0)}` : res.error;
      app.renderer.overlay.preview = { tiles, ok: !!res.ok, label };
    }
  };

  /** Ctrl+hover on plain track: dry-run the whole section and preview its tiles, cost and count. */
  const sectionPreview = (t) => {
    const key = `S${t.x},${t.y},${getSignalSpacing()},${kind}`;
    if (key === lastKey) return;
    lastKey = key;
    const tiles = traceRailSection(app.game.state, t.x, t.y);
    const res = app.game.buildSignalSection(t.x, t.y, { spacing: getSignalSpacing(), type: kind, dryRun: true });
    const label = res.ok ? `${res.tiles} signal${res.tiles === 1 ? '' : 's'} · ${money(res.cost || 0)} (section)` : res.error;
    app.renderer.overlay.preview = { tiles, ok: !!res.ok, label };
  };

  return {
    id: base.id,
    label: base.label,
    KINDS,
    getKind,
    setKind,
    get kind() { return kind; },
    set kind(v) { setKind(v); },
    get hint() { return base.hint; },
    key: base.key,
    move(t) {
      if (start) preview(t);
      else if (t.ctrl && !app.game.state.map.tiles[t.y * app.game.state.map.width + t.x].signal) sectionPreview(t);
      else base.move(t);
    },
    down(t) {
      start = { x: t.x, y: t.y };
      lastKey = '';
    },
    up(t) {
      if (!start) { base.up(t); return; }
      const s = start;
      start = null;
      lastKey = '';
      app.renderer.overlay.preview = null;
      // a press and release on the same tile is a plain click (unchanged behaviour)
      if (s.x === t.x && s.y === t.y) {
        // Ctrl+click on an existing signal converts it to the selected kind (OpenTTD convert flag)
        const tile = app.game.state.map.tiles[t.y * app.game.state.map.width + t.x];
        if (t.ctrl && tile.signal) {
          const res = app.game.convertSignal(t.x, t.y, kind);
          app.exec(res, { x: t.x, y: t.y, sound: 'build' });
          return;
        }
        // Ctrl+click on plain track: auto signals along the whole section (one action, one cost)
        if (t.ctrl) {
          const res = app.game.buildSignalSection(t.x, t.y, { spacing: getSignalSpacing(), type: kind });
          app.exec(res, { x: t.x, y: t.y, sound: 'build', area: positionsArea(res) });
          return;
        }
        base.up(t);
        return;
      }
      const tiles = signalDragTiles(s.x, s.y, t.x, t.y);
      const res = app.game.buildSignalRun(tiles, { spacing: getSignalSpacing(), remove: !!t.ctrl, type: kind });
      let area = { x0: t.x, y0: t.y, x1: t.x, y1: t.y };
      if (tiles && tiles.length) {
        area = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (const p of tiles) { area.x0 = Math.min(area.x0, p.x); area.x1 = Math.max(area.x1, p.x); area.y0 = Math.min(area.y0, p.y); area.y1 = Math.max(area.y1, p.y); }
      }
      app.exec(res, { x: t.x, y: t.y, sound: t.ctrl ? 'demolish' : 'build', area });
    },
    cancel() {
      start = null;
      lastKey = '';
      base.cancel();
    },
  };
}
