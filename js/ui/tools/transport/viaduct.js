/**
 * Viaduct tool (feature `viaducts`): drag a straight line along the X or Y axis to build an elevated
 * road or rail deck 1..4 levels above the highest ground under it (game.buildViaduct).
 * Keys: `[` / `]` change height 1..4 (shown in hint as "Height N"); `T` toggles road/rail; `Esc` cancels.
 */
import { costText } from '../../core/editorCost.js';
import { ghostLabel } from '../../../renderer/overlays/buildGhost.js';
import { VIADUCT_MIN_LEVELS, VIADUCT_MAX_LEVELS } from '../../../simulation/transport/build/viaduct.js';
import { AXIS_BITS } from '../../../simulation/core/constants.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { lTiles } from '../geometry.js';

/** Snap an endpoint to the dominant straight axis (X or Y) from the drag start. */
export function snapViaductEnd(x0, y0, x1, y1) {
  return Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? { x: x1, y: y0 } : { x: x0, y: y1 };
}

/** Build a ghost plan so the renderer draws the elevated bridge deck at `height`. */
function viaductPlan(tiles, layer, height) {
  if (!Array.isArray(tiles) || tiles.length < 3) return undefined;
  const axis = tiles[0].x === tiles[tiles.length - 1].x ? 'y' : 'x';
  const mask = AXIS_BITS[axis];
  const last = tiles.length - 1;
  return tiles.map((p, i) => ({
    x: p.x,
    y: p.y,
    op: 'build',
    layer,
    level: i === 0 || i === last ? 'ground' : 'bridge',
    ...(i > 0 && i < last ? { deckH: height } : {}),
    ...(layer === 'road' ? { road: mask } : { rail: mask }),
  }));
}

/**
 * @param {import('../../core/app.js').App} app
 * @returns {import('../index.js').Tool}
 */
export function createViaductTool(app) {
  let levels = VIADUCT_MIN_LEVELS;
  let layer = /** @type {'rail'|'road'} */ ('rail');
  let start = /** @type {{x:number,y:number}|null} */ (null);
  let lastEnd = /** @type {{x:number,y:number}|null} */ (null);
  let lastHover = /** @type {{x:number,y:number}|null} */ (null);
  let lastKey = '';
  let lastRes = null;
  let hoverMemo = { key: '', res: null };

  const layerLabel = () => (layer === 'road' ? 'Road' : 'Rail');
  const setPreview = (p) => { if (app.renderer?.overlay) app.renderer.overlay.preview = p; };

  const hoverPreview = (t) => {
    if (!t || start) return;
    lastHover = t;
    const key = `${levels},${layer},${t.x},${t.y}`;
    if (key !== hoverMemo.key) {
      hoverMemo = { key, res: app.game.buildViaduct(t.x, t.y, t.x, t.y, { levels, layer, dryRun: true }) };
    }
    const res = hoverMemo.res;
    const ok = !!(res && res.ok);
    const label = ok
      ? ghostLabel(`Height ${levels} · ${layerLabel()}`, costText(app.game, res.cost || 0))
      : ((res && res.error) || 'Not possible');
    setPreview({
      tiles: [t],
      ok,
      label,
      ...(ok ? { cost: res.cost } : { error: res?.error, ...(res?.badTiles ? { badTiles: res.badTiles, plan: [] } : {}) }),
    });
  };

  const dragPreview = (t) => {
    if (!start || !t) return;
    lastEnd = t;
    const end = snapViaductEnd(start.x, start.y, t.x, t.y);
    const tiles = lTiles(start.x, start.y, end.x, end.y);
    const key = `${levels},${layer},${start.x},${start.y},${end.x},${end.y}`;
    if (key !== lastKey) {
      lastKey = key;
      lastRes = app.game.buildViaduct(start.x, start.y, end.x, end.y, { levels, layer, dryRun: true });
    }
    const res = lastRes;
    if (res && res.ok) {
      const label = ghostLabel(`Height ${levels} · ${layerLabel()}`, costText(app.game, res.cost || 0));
      const plan = Number.isInteger(res.height) ? viaductPlan(tiles, layer, res.height) : undefined;
      setPreview({
        tiles,
        ok: true,
        cost: res.cost || 0,
        height: res.height,
        label,
        ...(plan ? { plan } : {}),
      });
    } else {
      const error = (res && res.error) || 'Not possible';
      setPreview({
        tiles,
        ok: false,
        error,
        label: error,
        ...(res && res.badTiles ? { badTiles: res.badTiles, plan: [] } : {}),
      });
    }
  };

  const refresh = () => {
    lastKey = '';
    hoverMemo = { key: '', res: null };
    if (start && lastEnd) dragPreview(lastEnd);
    else if (lastHover || app.renderer?.overlay?.hover) hoverPreview(lastHover || app.renderer.overlay.hover);
  };

  return {
    id: 'viaduct',
    label: 'Viaduct',
    get hint() {
      const mode = layerLabel();
      return `Drag a straight line (X or Y) for a ${mode.toLowerCase()} viaduct (min 3 tiles). Height ${levels} ([ ] change 1-${VIADUCT_MAX_LEVELS}) · Layer: ${mode} (T toggles). Esc cancels.`;
    },
    key(e) {
      if (e.key === '[' || e.key === ']') {
        levels = Math.max(VIADUCT_MIN_LEVELS, Math.min(VIADUCT_MAX_LEVELS, levels + (e.key === ']' ? 1 : -1)));
        refresh();
        app.ui?.updateHint?.();
        return true;
      }
      if (e.key === 't' || e.key === 'T') {
        layer = layer === 'rail' ? 'road' : 'rail';
        refresh();
        app.ui?.updateHint?.();
        app.toast?.(`Viaduct layer: ${layerLabel()}`, 'info');
        return true;
      }
      return false;
    },
    move(t) {
      if (start) dragPreview(t);
      else hoverPreview(t);
    },
    down(t) {
      if (!t) return;
      start = { x: t.x, y: t.y };
      lastKey = '';
      dragPreview(t);
    },
    up(t) {
      if (!start) return;
      const s = start;
      start = null;
      lastEnd = null;
      lastKey = '';
      hoverMemo = { key: '', res: null };
      setPreview(null);
      const end = t ? snapViaductEnd(s.x, s.y, t.x, t.y) : s;
      const g = app.game;
      const res = layer === 'rail' && getSetting(g.state, 'stagedConstruction') === true && typeof g.queueConstructionJob === 'function'
        ? g.queueConstructionJob({
          kind: 'viaduct',
          layer: 'rail',
          x0: s.x,
          y0: s.y,
          x1: end.x,
          y1: end.y,
          opts: { levels, layer: 'rail', bridgeType: 'auto' },
        })
        : g.buildViaduct(s.x, s.y, end.x, end.y, { levels, layer, bridgeType: 'auto' });
      const area = { x0: Math.min(s.x, end.x), y0: Math.min(s.y, end.y), x1: Math.max(s.x, end.x), y1: Math.max(s.y, end.y) };
      app.exec(res, { x: end.x, y: end.y, sound: 'build', area });
      app.ui?.updateHint?.();
      if (t) hoverPreview(t);
    },
    getOptions() {
      return { levels, layer };
    },
    setOption(k, v) {
      if (k === 'levels') {
        const n = Number(v);
        if (Number.isFinite(n)) levels = Math.max(VIADUCT_MIN_LEVELS, Math.min(VIADUCT_MAX_LEVELS, Math.round(n)));
      } else if (k === 'layer' && (v === 'rail' || v === 'road')) {
        layer = v;
      }
      refresh();
      app.ui?.updateHint?.();
    },
    cancel() {
      start = null;
      lastEnd = null;
      lastHover = null;
      lastKey = '';
      lastRes = null;
      hoverMemo = { key: '', res: null };
      setPreview(null);
    },
  };
}
