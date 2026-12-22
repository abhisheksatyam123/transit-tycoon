/**
 * Plant trees tool (H6). Normal mode is a square brush (Size 1..8, [ ] change it, same geometry as the
 * terraform brush: brushRect). Click plants every valid grass tile of the brush in ONE action; press and
 * drag paints the brush continuously over each new tile. Density (Full / Sparse 40%, deterministic per
 * tile) is toggled with D. Invalid tiles (water, buildings, track, roads, non-grass) are skipped by the sim.
 * Forest modes (click to scatter a group) keep their existing behaviour and do not use the brush.
 * Dry run == real cost: the preview and the commit both use the same sim plan (cmdTerraform 'plant').
 */
import { costText } from '../../core/editorCost.js';
import { brushRect } from '../geometry.js';
import { plantOptions, setPlantOptions, PLANT_MODE_LABEL, treeTypeLabels, DENSITY_FRACTION, DENSITY_LABEL, PLANT_BRUSH_MAX } from './plantOptions.js';

/** Plant options that travel with every brush command. */
function cmdOpts(po) {
  return { tree: po.tree, mode: 'normal', density: DENSITY_FRACTION[po.density] ?? 1 };
}

/** @param {import('../../core/app.js').App} app @returns {import('../index.js').Tool} */
export function createPlantTool(app) {
  let painting = false;
  let lastTile = '';
  /** @type {{ok:boolean,label:string}} */
  let last = { ok: false, label: '' };

  const po = () => plantOptions(app);
  const brushSpec = (t) => ({ rect: brushRect(t, po().size, app.game.state.map), opts: cmdOpts(po()) });

  const preview = (t) => {
    if (!t) return;
    const sp = brushSpec(t);
    const est = app.game.estimateTerraform('plant', sp.rect, sp.opts);
    if (!est.ok) last = { ok: false, label: est.error || 'Nothing to plant' };
    else last = { ok: true, label: 'Plant ' + est.tiles + ' tree' + (est.tiles === 1 ? '' : 's') + ' \u00b7 ' + costText(app.game, est.cost) + ' \u00b7 Size ' + po().size };
    const plan = app.game.planTerraform('plant', sp.rect, sp.opts);
    const tiles = plan.ok ? plan.changes.map((c) => ({ x: c.x, y: c.y })) : [];
    app.renderer.overlay.preview = { tiles, ok: last.ok, label: last.label };
  };

  const plantAt = (t) => {
    const sp = brushSpec(t);
    const res = app.game.terraform('plant', sp.rect, sp.opts);
    app.exec(res, { x: t.x, y: t.y, sound: 'build' });
    return res;
  };

  const finish = () => { painting = false; lastTile = ''; app.renderer.overlay.preview = null; };

  return {
    id: 'plant',
    label: 'Plant trees',
    get hint() {
      const p = po();
      const live = last.label ? ' Now: ' + last.label + '.' : '';
      const types = 'type: ' + treeTypeLabels(app.game.state, p.tree);
      if (p.mode !== 'normal') {
        return 'Click a tile to plant a ' + PLANT_MODE_LABEL[p.mode].toLowerCase() + ' around it (25 each; ' + types + ').' + live + ' Esc cancels.';
      }
      return 'Size ' + p.size + ' ([ ] change, max ' + PLANT_BRUSH_MAX + '). Click or drag to plant trees on grass (25 each; ' + types + '). Density: ' + DENSITY_LABEL[p.density] + ' (D toggles).' + live + ' Esc cancels.';
    },
    key(e) {
      if (e.key === '[' || e.key === ']') {
        setPlantOptions(app, { size: po().size + (e.key === ']' ? 1 : -1) });
        lastTile = '';
        if (app.renderer.overlay.hover) preview(app.renderer.overlay.hover);
        app.ui?.updateHint?.();
        return true;
      }
      if (e.key === 'd' || e.key === 'D') {
        setPlantOptions(app, { density: po().density === 'full' ? 'sparse' : 'full' });
        app.toast?.('Tree density: ' + DENSITY_LABEL[po().density], 'info');
        if (app.renderer.overlay.hover) preview(app.renderer.overlay.hover);
        app.ui?.updateHint?.();
        return true;
      }
      return false;
    },
    down(t) {
      if (po().mode !== 'normal') { // forest: one click, as before
        const res = app.game.terraform('plant', { x0: t.x, y0: t.y, x1: t.x, y1: t.y }, { tree: po().tree, mode: po().mode });
        app.exec(res, { x: t.x, y: t.y, sound: 'build' });
        app.ui?.updateHint?.();
        return;
      }
      painting = true;
      preview(t);
      lastTile = t.x + ',' + t.y;
      plantAt(t);
      app.ui?.updateHint?.();
    },
    move(t) {
      if (painting && po().mode === 'normal') {
        const k = t.x + ',' + t.y;
        if (k !== lastTile) { lastTile = k; plantAt(t); }
      }
      if (po().mode === 'normal') preview(t);
      app.ui?.updateHint?.();
    },
    up() { finish(); app.ui?.updateHint?.(); },
    cancel() { finish(); },
  };
}
