/**
 * Terraform tool: raise / lower / level / hill / dig land (C cycles the mode).
 * Size 1: drag a rectangle. Size 2..8 ([ and ] change it) in Raise/Lower: a square brush; click = one step,
 * press and drag up/down = one raise/lower step per 16 px. Hill/Dig mountain brush (radius = size, max 5).
 * Drag a rectangle; the preview highlights the tiles that will change and shows the estimated cost
 * (red + reason when invalid or unaffordable). Commits on release via game.terraform.
 */
import { costText } from '../core/editorCost.js';
import { rectTiles, brushRect } from './geometry.js';
import { loadBrushSize, saveBrushSize, clampBrush, dragSteps, brushLabel } from './terraformPrefs.js';
import { companyById } from '../../simulation/core/owner.js';

const TERRA_MODES = ['raise', 'lower', 'level', 'hill', 'dig'];
const MODE_LABEL = { raise: 'Raise', lower: 'Lower', level: 'Level', hill: 'Hill', dig: 'Dig' };

/**
 * @param {import('../core/app.js').App} app
 * @returns {import('./index.js').Tool}
 */
export function createTerraformTool(app) {
  let mode = 'raise';
  let size = loadBrushSize();
  let start = null;
  let pressY = 0, applied = 0;
  let lastKey = '';
  /** @type {{ok:boolean,label:string}} */
  let last = { ok: false, label: '' };
  const isBrush = () => size > 1 && (mode === 'raise' || mode === 'lower');
  /** rect + opts for operation `op` with the pointer at `end` */
  const spec = (op, end) => {
    if (op === 'hill' || op === 'dig') {
      return { rect: { x0: end.x, y0: end.y, x1: end.x, y1: end.y }, opts: { radius: Math.min(size, 5) } };
    }
    if (isBrush()) return { rect: brushRect(end, size, app.game.state.map), opts: { skipBlocked: true } };
    const s = start || end;
    return { rect: { x0: s.x, y0: s.y, x1: end.x, y1: end.y }, opts: undefined };
  };

  const preview = (end) => {
    if (!end) return;
    const op = mode;
    const sp = spec(op, end);
    const st = app.game && app.game.state;
    const comp = st ? (companyById(st, null) || st.company) : null;
    const f = st && st.economy && Array.isArray(st.economy.factors) ? st.economy.factors[0] : 1;
    const pct = st && st.settings && st.settings.constructionCostPercent !== undefined ? st.settings.constructionCostPercent : 100;
    const econ = `${st && st.editor ? 1 : 0},${comp ? Math.floor(comp.money) : 0},${f},${pct}`;
    const key = op + ',' + size + ',' + (start ? start.x + ',' + start.y : '-') + ',' + end.x + ',' + end.y + ',' + econ;
    if (key !== lastKey) {
      lastKey = key;
      const est = app.game.estimateTerraform(op, sp.rect, sp.opts);
      if (op === 'raise' || op === 'lower') {
        const r = op === 'raise' ? est : app.game.estimateTerraform('raise', spec('raise', end).rect, spec('raise', end).opts);
        const l = op === 'lower' ? est : app.game.estimateTerraform('lower', spec('lower', end).rect, spec('lower', end).opts);
        last = { ok: est.ok, label: brushLabel(r, l, size, (c) => costText(app.game, c)) };
      } else if (!est.ok) {
        last = { ok: false, label: est.error + (est.cost ? ' (' + costText(app.game, est.cost) + ')' : '') };
      } else {
        last = { ok: true, label: costText(app.game, est.cost) + ' \u00b7 ' + est.tiles + ' tile' + (est.tiles === 1 ? '' : 's') };
      }
      app.ui?.updateHint?.();
    }
    const plan = app.game.planTerraform(op, sp.rect, sp.opts);
    const tiles = plan.ok ? plan.changes.map((c) => ({ x: c.x, y: c.y })) : rectTiles(sp.rect.x0, sp.rect.y0, sp.rect.x1, sp.rect.y1);
    app.renderer.overlay.preview = { tiles, ok: last.ok, label: last.label };
  };

  const finish = () => { start = null; pressY = 0; lastKey = ''; last = { ok: false, label: '' }; applied = 0; if (app.renderer?.overlay) app.renderer.overlay.preview = null; };

  return {
    id: 'terraform',
    label: 'Terraform',
    get hint() {
      const modes = TERRA_MODES.map((k) => (k === mode ? '[' + MODE_LABEL[k] + ']' : MODE_LABEL[k])).join(' | ');
      const live = last.label ? ' Now: ' + last.label + '.' : '';
      const what = mode === 'level' ? 'Drag from the tile whose height you want; the rectangle is levelled to it.'
        : mode === 'hill' || mode === 'dig' ? 'Click to ' + (mode === 'hill' ? 'raise a hill' : 'dig a pit') + ' of radius ' + Math.min(size, 5) + ' (Size sets it, max 5).'
        : size > 1 ? 'Click for one step, or press and drag up = raise / down = lower (one step per 16 px).'
        : 'Click a tile or drag a rectangle; each tile moves one level.';
      return 'Mode: ' + modes + ' (C cycles). Size ' + size + ' ([ ] change). ' + what + ' Neighbours adjust; no change next to water, buildings or track.' + live;
    },
    key(e) {
      if (e.key === '[' || e.key === ']') {
        size = clampBrush(size + (e.key === ']' ? 1 : -1));
        saveBrushSize(size);
        lastKey = '';
        app.renderer.overlay.hover && preview(app.renderer.overlay.hover);
        app.ui?.updateHint?.();
        return true;
      }
      if (e.key !== 'c' && e.key !== 'C') return false;
      mode = TERRA_MODES[(TERRA_MODES.indexOf(mode) + 1) % TERRA_MODES.length];
      lastKey = '';
      const h = start || app.renderer.overlay.hover;
      if (h) preview(h);
      app.ui?.updateHint?.();
      app.toast?.('Terraform: ' + MODE_LABEL[mode], 'info');
      return true;
    },
    down(t) {
      start = { x: t.x, y: t.y };
      pressY = t.sy ?? 0;
      applied = 0;
      lastKey = '';
      preview(t);
    },
    move(t) {
      if ((start && !isBrush()) || !start) preview(t);
    },
    /** pointer moved with the button held (screen point p): vertical drag repeat for the brush */
    drag(p) {
      if (!start || !isBrush() || typeof p.y !== 'number') return;
      const target = dragSteps(pressY, p.y);
      while (applied !== target) {
        const up = target > applied;
        const sp = spec(up ? 'raise' : 'lower', start);
        const res = app.game.terraform(up ? 'raise' : 'lower', sp.rect, sp.opts);
        app.exec(res, { x: start.x, y: start.y, sound: 'build' });
        if (!res.ok) { applied = target; break; }
        applied += up ? 1 : -1;
      }
      lastKey = '';
      preview(start);
    },
    up(t) {
      if (!start) return;
      const s = start, did = applied;
      const brush = isBrush();
      finish();
      if (brush && did !== 0) { app.ui?.updateHint?.(); return; }
      const op = mode;
      const sp = brush || op === 'hill' || op === 'dig' ? spec(op, s) : { rect: { x0: s.x, y0: s.y, x1: t.x, y1: t.y }, opts: undefined };
      const res = app.game.terraform(op, sp.rect, sp.opts);
      app.exec(res, { x: t.x, y: t.y, sound: 'build' });
      app.ui?.updateHint?.();
    },
    cancel() { finish(); },
    leave() { finish(); },
  };
}
