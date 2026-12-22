/**
 * Wave 20 Track C1 / Wave 21 Phase C — Utility Corridor Line Tool (power lines, water pipes, heating pipes).
 * Wraps `createLineTool` with:
 *  - `X` cycling `power_line` -> `water_pipe` -> `heating_pipe`
 *  - `R` toggling removal mode (rebound from `D` so WASD camera pan is never hijacked)
 */
import { createLineTool } from '../lineDrag.js';
import { lTiles } from '../geometry.js';
import { placeUtilityLink, removeUtilityLink } from '../../../simulation/city/utilities/utilityLinks.js';

export const UTILITY_LINK_TOOL_KINDS = Object.freeze(['power_line', 'water_pipe', 'heating_pipe']);

const KIND_LABELS = Object.freeze({
  power_line: 'Power Line',
  water_pipe: 'Water Pipe',
  heating_pipe: 'Heating Pipe',
});

const KIND_SOUNDS = Object.freeze({
  power_line: 'utility_power',
  water_pipe: 'utility_pipe',
  heating_pipe: 'utility_heat',
});

/**
 * Create the drag-to-build / remove utility corridor tool.
 * @param {import('../../core/app.js').App} app
 * @returns {import('../index.js').Tool}
 */
export function createUtilityLinkTool(app) {
  let kindIndex = 0;
  let removeMode = false;

  const currentKind = () => UTILITY_LINK_TOOL_KINDS[kindIndex];
  const currentLabel = () => KIND_LABELS[currentKind()] || currentKind();

  const syncUi = () => {
    app.ui?.updateHint?.();
    app.toolActionBar?.update?.();
  };

  const setKind = (nextKind) => {
    const idx = UTILITY_LINK_TOOL_KINDS.indexOf(nextKind);
    if (idx < 0) return false;
    kindIndex = idx;
    tool.cancel();
    syncUi();
    return true;
  };

  const setRemoveMode = (next) => {
    removeMode = Boolean(next);
    tool.cancel();
    syncUi();
    return removeMode;
  };

  const tool = createLineTool(app, {
    id: 'utility_link',
    label: 'Utility Corridor',
    sound: () => (removeMode ? 'demolish' : (KIND_SOUNDS[currentKind()] || 'build')),
    direct: () => true,
    hint: () => removeMode
      ? `Utility Corridor [REMOVE ${currentLabel()}]: click or drag over a corridor tile to remove it. (Tab / [ ] / X cycles type, R toggles remove).`
      : `Utility Corridor [${currentLabel()}]: drag an orthogonal corridor between utility nodes. (Tab / [ ] / X cycles Power/Water/Heating, R toggles remove).`,
    command: (g, x0, y0, x1, y1, opts) => {
      const kind = currentKind();
      if (removeMode) {
        if (typeof g?.removeUtilityLink === 'function') {
          return g.removeUtilityLink(x0, y0, kind, opts);
        }
        return removeUtilityLink({ state: g?.state }, x0, y0, kind, opts);
      }
      if (typeof g?.placeUtilityLink === 'function') {
        return g.placeUtilityLink(kind, x0, y0, x1, y1, opts);
      }
      return placeUtilityLink({ state: g?.state }, kind, x0, y0, x1, y1, opts);
    },
    tiles: (x0, y0, x1, y1) => (removeMode ? [{ x: x0, y: y0 }] : lTiles(x0, y0, x1, y1)),
  });

  const innerKey = tool.key;
  tool.key = (e) => {
    if (e && (e.key === 'x' || e.key === 'X' || e.key === 'Tab' || e.key === '[' || e.key === ']')) {
      const delta = e.key === '[' ? -1 : 1;
      kindIndex = (kindIndex + delta + UTILITY_LINK_TOOL_KINDS.length) % UTILITY_LINK_TOOL_KINDS.length;
      tool.cancel();
      syncUi();
      app.toast?.(`Utility Corridor: ${currentLabel()}`, 'info');
      return true;
    }
    if (e && (e.key === 'r' || e.key === 'R')) {
      removeMode = !removeMode;
      tool.cancel();
      syncUi();
      app.toast?.(`Utility Corridor: ${removeMode ? 'remove' : 'build'} ${currentLabel()}`, 'info');
      return true;
    }
    return innerKey ? innerKey(e) : false;
  };

  tool.setKind = setKind;
  tool.setRemoveMode = setRemoveMode;
  tool.getOptions = () => ({ kind: currentKind(), removeMode });
  tool.setOption = (k, v) => {
    if (k === 'kind') setKind(v);
    else if (k === 'removeMode') setRemoveMode(v);
  };

  Object.defineProperty(tool, 'kind', {
    get: currentKind,
    set: (v) => { setKind(v); },
    enumerable: true,
  });
  Object.defineProperty(tool, 'removeMode', {
    get: () => removeMode,
    set: (v) => { setRemoveMode(v); },
    enumerable: true,
  });

  return tool;
}
