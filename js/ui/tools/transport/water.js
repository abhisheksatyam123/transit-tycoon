/**
 * Raise / lower water tools (feature `waterLevels`). Click a tile:
 *  - Raise water: floods the connected land below height+1 around the tile (game.water 'raise').
 *  - Lower water: drains the connected lake above the tile's height (game.water 'lower').
 * Refusals (infrastructure in the flood, area over WATER_MAX_AREA, no money) show as toasts via app.exec.
 */
import { WATER_MAX_AREA } from '../../../simulation/world/cmdWater.js';
import { MAX_HEIGHT } from '../../../simulation/world/cmdTerraform.js';
import { costText } from '../../core/editorCost.js';

/**
 * @param {import('../../core/app.js').App} app
 * @param {'raise'|'lower'} op
 * @returns {import('../index.js').Tool}
 */
export function createWaterTool(app, op) {
  const label = op === 'raise' ? 'Raise water' : 'Lower water';
  const levelAt = (t) => {
    const map = app.game.state.map;
    const h = map.tiles[t.y * map.width + t.x].height | 0;
    return op === 'raise' ? Math.min(MAX_HEIGHT, h + 1) : h;
  };
  return {
    id: op === 'raise' ? 'waterRaise' : 'waterLower',
    label,
    hint: label + ': click a tile. Raise floods the basin below the next height (max ' + WATER_MAX_AREA + ' tiles); lower drains lakes above this tile height. Esc cancels.',
    move(t) {
      if (!t || !app.renderer?.overlay || typeof app.game?.water !== 'function') return;
      const level = levelAt(t);
      const rect = { x0: t.x, y0: t.y, x1: t.x, y1: t.y };
      const res = app.game.water(op, level, rect, { dryRun: true });
      const ok = !!(res && res.ok);
      app.renderer.overlay.preview = {
        tiles: [{ x: t.x, y: t.y }],
        ok,
        label: ok ? `${costText(app.game, res.cost || 0)} · ${res.tiles || 1} tile${res.tiles === 1 ? '' : 's'}` : ((res && res.error) || 'Not possible'),
      };
    },
    down() {},
    up(t) {
      const level = levelAt(t);
      const rect = { x0: t.x, y0: t.y, x1: t.x, y1: t.y };
      app.exec(app.game.water(op, level, rect), { x: t.x, y: t.y, sound: 'build' });
      app.ui?.updateHint?.();
    },
    cancel() {
      if (app.renderer?.overlay) app.renderer.overlay.preview = null;
    },
    leave() {
      this.cancel();
    },
  };
}
