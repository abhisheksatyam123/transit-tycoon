/** Query tool: click a tile to inspect it (opens station/depot/town/industry/city-building windows directly). */
import { openCityBuildingInspector } from '../windows/city/buildingInspector.js';

/**
 * @param {import('../core/app.js').App} app
 * @returns {import('./index.js').Tool}
 */
export function createQueryTool(app) {
  return {
    id: 'query',
    label: 'Query',
    hint: 'Click a tile to inspect it.',
    move(t) { app.renderer.overlay.preview = null; void t; },
    down() {},
    up(t) {
      const m = app.game?.state?.map;
      const tile = m && t ? m.tiles[t.y * m.width + t.x] : null;
      if (tile && tile.building && tile.building.type === 'city') {
        openCityBuildingInspector(app, t.x, t.y);
        return;
      }
      app.inspectTile(t.x, t.y, true);
    },
    cancel() {},
  };
}
