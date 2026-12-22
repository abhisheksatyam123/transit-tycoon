/** Road building tool (L, diagonal, curve or circle; C cycles shape; X toggles convert road to tram). */
import { createLineTool } from '../lineDrag.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { campaignActive } from '../../../simulation/industry/campaignIndustries.js';
import { lTiles, rectTiles } from '../geometry.js';

/**
 * Starter 2-lane ground 'street' roads are exempt from staged construction (mirroring cmdTrack.js)
 * so Day-1 road building is never deadlocked under realisticConstruction / noInstantConstruction.
 * @param {any} opts
 * @returns {boolean}
 */
function isStarterStreetRoad(opts) {
  if (!opts) return true;
  if (opts.bridge || opts.tunnel || opts.highway || opts.paved === true) return false;
  const rt = opts.roadType;
  if (rt != null && rt !== 'street') return false;
  if (opts.lanes !== undefined && Number.isFinite(+opts.lanes) && Math.round(+opts.lanes) > 2) return false;
  return true;
}

/**
 * @param {import('../../core/app.js').App} app
 * @returns {import('../index.js').Tool}
 */
export function createRoadTool(app) {
  let convertMode = false;
  const tool = createLineTool(app, {
    id: 'road', label: 'Road', sound: 'build',
    hint: () => convertMode
      ? 'Drag a rectangle to convert road to tram track. Mode: [Convert road to tram] (X toggles).'
      : 'Drag to build road. Crossing rail makes a level crossing. Circle: drag from centre. (X converts to tram).',
    command: (g, x0, y0, x1, y1, opts) => {
      if (convertMode) return g.convertRoad(x0, y0, x1, y1, { ...opts, to: 'tram' });
      const isStraightGround = !opts?.bridge && !opts?.tunnel && !opts?.upgrade && (x0 === x1 || y0 === y1) && (x0 !== x1 || y0 !== y1);
      const roadBuildOpts = isStraightGround && opts?.autoBridge === undefined ? { ...opts, autoBridge: true } : opts;
      // U1b: campaign manual roads always stage as builder-gated jobs; no selection means builderIds [] (no progress).
      if (!roadBuildOpts?.dryRun && campaignActive(g.state)) {
        const gatedOpts = { ...roadBuildOpts, builderIds: Array.isArray(roadBuildOpts?.builderIds) ? roadBuildOpts.builderIds : [] };
        return g.queueConstructionJob({ kind: gatedOpts.bridge ? 'flyover' : gatedOpts.tunnel ? 'tunnel' : 'road', layer: 'road', x0, y0, x1, y1, opts: gatedOpts });
      }
      const exemptStarter = isStarterStreetRoad(roadBuildOpts)
        && (getSetting(g.state, 'realisticConstruction') === true || getSetting(g.state, 'noInstantConstruction') === true);
      if (!roadBuildOpts?.dryRun && getSetting(g.state, 'stagedConstruction') && !exemptStarter) {
        return g.queueConstructionJob({ kind: roadBuildOpts?.bridge ? 'flyover' : roadBuildOpts?.tunnel ? 'tunnel' : 'road', layer: 'road', x0, y0, x1, y1, opts: roadBuildOpts });
      }
      return g.buildRoad(x0, y0, x1, y1, roadBuildOpts);
    },
    direct: () => convertMode,
    layer: 'road',
    tiles: (x0, y0, x1, y1) => convertMode ? rectTiles(x0, y0, x1, y1) : lTiles(x0, y0, x1, y1),
  });
  const inner = tool.key;
  tool.key = (e) => {
    if (e.key === 'x' || e.key === 'X') {
      convertMode = !convertMode;
      tool.cancel(); // mode changed mid-drag: drop the stale start/preview so the next release is not a build
      app.ui?.updateHint?.();
      app.toast?.(`Road: ${convertMode ? 'convert road to tram' : 'build road'}`, 'info');
      return true;
    }
    return inner ? inner(e) : false;
  };
  return tool;
}
