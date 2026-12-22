/** Rail building tool (L, diagonal, curve or circle; C cycles shape). */
import { createLineTool } from '../lineDrag.js';
import { getSetting } from '../../../simulation/core/settings.js';
import { lTiles } from '../geometry.js';

/**
 * @param {import('../../core/app.js').App} app
 * @returns {import('../index.js').Tool}
 */
export function createRailTool(app) {
  return createLineTool(app, {
    id: 'rail', label: 'Rail', sound: 'build',
    hint: 'Drag to lay track. Right-drag pans. Esc cancels. Circle: drag from centre. ; cycles the track type (Rail / Electric / Monorail / Maglev).',
    command: (g, x0, y0, x1, y1, opts) => {
      const isStraightGround = !opts?.bridge && !opts?.tunnel && (x0 === x1 || y0 === y1) && (x0 !== x1 || y0 !== y1);
      const railBuildOpts = isStraightGround && opts?.autoBridge === undefined ? { ...opts, autoBridge: true } : opts;
      return !railBuildOpts?.dryRun && getSetting(g.state, 'stagedConstruction')
        ? g.queueConstructionJob({ kind: railBuildOpts?.bridge ? 'flyover' : railBuildOpts?.tunnel ? 'tunnel' : 'rail', layer: 'rail', x0, y0, x1, y1, opts: railBuildOpts })
        : g.buildRail(x0, y0, x1, y1, railBuildOpts);
    },
    layer: 'rail',
    tiles: lTiles,
  });
}
