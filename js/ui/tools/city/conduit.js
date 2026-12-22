/**
 * Wave 20 Track C2 / Wave 21 Phase C — Explicit Factory Conduit placement & removal tool.
 * Click or drag from a completed source building to a completed destination building to build
 * a bulk conveyor belt (`conveyor`) or fluid pipeline (`pipeline`).
 * Shows an orthogonal L-path preview (green when valid, red when incompatible or out of span).
 * Keys: `X` cycles `conveyor` <-> `pipeline`; `R` toggles build / remove mode; `Esc` cancels selection.
 */
import { costText } from '../../core/editorCost.js';
import { ghostLabel } from '../../../renderer/overlays/buildGhost.js';
import {
  CONDUIT_MAX_SPAN,
  buildingBounds,
  placeFactoryConduit,
  removeFactoryConduit,
} from '../../../simulation/industry/factoryConduits.js';
import { CITY_BUILDING_BY_ID } from '../../../config/city/cityBuildings.js';
import { lTiles } from '../geometry.js';
import { play } from '../../../audio/sfx.js';

/** Find the city building whose footprint covers tile `(t.x, t.y)`, or `null`. */
export function findCityBuildingAtTile(state, tile) {
  if (!state || !Array.isArray(state.cityBuildings) || !tile) return null;
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    const bounds = buildingBounds(b);
    if (!bounds) continue;
    if (tile.x >= bounds.x1 && tile.x < bounds.x2 && tile.y >= bounds.y1 && tile.y < bounds.y2) {
      return b;
    }
  }
  return null;
}

/** Collect all footprint tiles of a building for highlight preview. */
function footprintTiles(b) {
  const bounds = buildingBounds(b);
  if (!bounds) return [];
  const out = [];
  for (let y = bounds.y1; y < bounds.y2; y++) {
    for (let x = bounds.x1; x < bounds.x2; x++) {
      out.push({ x, y });
    }
  }
  return out;
}

function buildingLabel(b) {
  if (!b) return 'Building';
  const spec = b.buildingId ? CITY_BUILDING_BY_ID[b.buildingId] : null;
  return (spec && spec.name) || b.buildingId || 'Building';
}

/**
 * Create the Factory Conduit placement & removal tool.
 * @param {import('../../core/app.js').App} app
 * @returns {import('../index.js').Tool}
 */
export function createConduitTool(app) {
  let kind = /** @type {'conveyor'|'pipeline'} */ ('conveyor');
  let removeMode = false;
  let fromBuilding = /** @type {object|null} */ (null);
  let lastHover = /** @type {{x:number,y:number}|null} */ (null);
  let draggedAway = false;

  const kindLabel = () => (kind === 'pipeline' ? 'Pipeline' : 'Conveyor');
  const setPreview = (p) => { if (app.renderer?.overlay) app.renderer.overlay.preview = p; };
  const getState = () => app.game?.state || null;
  const syncUi = () => {
    app.ui?.updateHint?.();
    app.toolActionBar?.update?.();
  };

  const runPlace = (fromId, toId, opts) => {
    if (typeof app.game?.placeFactoryConduit === 'function') {
      return app.game.placeFactoryConduit(kind, fromId, toId, opts);
    }
    return placeFactoryConduit({ state: getState() }, kind, fromId, toId, opts);
  };

  const runRemove = (pos, opts) => {
    if (typeof app.game?.removeFactoryConduit === 'function') {
      return opts !== undefined
        ? app.game.removeFactoryConduit(pos, opts)
        : app.game.removeFactoryConduit(pos);
    }
    return removeFactoryConduit({ state: getState() }, pos, opts);
  };

  const updateHoverPreview = (t) => {
    if (!t) {
      setPreview(null);
      return;
    }
    if (removeMode) {
      const res = runRemove({ x: t.x, y: t.y }, { dryRun: true });
      const ok = !!(res && res.ok);
      setPreview({
        tiles: ok && Array.isArray(res.removed?.tiles) && res.removed.tiles.length > 0 ? res.removed.tiles : [t],
        ok,
        label: ok ? 'Click to remove factory conduit' : 'Remove Conduit: click a conduit tile',
      });
      return;
    }
    const state = getState();
    const b = findCityBuildingAtTile(state, t);
    if (!b) {
      setPreview({
        tiles: [t],
        ok: false,
        label: `${kindLabel()}: click or drag from a source building`,
      });
      return;
    }
    const ok = b.stage === 3;
    setPreview({
      tiles: footprintTiles(b),
      ok,
      label: ok
        ? `${kindLabel()}: start from ${buildingLabel(b)}`
        : `${buildingLabel(b)} is not completed`,
    });
  };

  const updatePathPreview = (t) => {
    if (!fromBuilding || !t) return;
    const state = getState();
    const toBuilding = findCityBuildingAtTile(state, t);

    if (toBuilding && toBuilding.id !== fromBuilding.id) {
      const res = runPlace(fromBuilding.id, toBuilding.id, { dryRun: true });
      const tiles = Array.isArray(res?.tiles) && res.tiles.length > 0
        ? res.tiles
        : lTiles(
          fromBuilding.originX ?? fromBuilding.x ?? t.x,
          fromBuilding.originY ?? fromBuilding.y ?? t.y,
          t.x,
          t.y,
        );
      if (res && res.ok) {
        setPreview({
          tiles,
          ok: true,
          cost: res.cost || 0,
          kind,
          label: ghostLabel(
            `${kindLabel()} (${res.span || Math.max(1, tiles.length - 1)}t)`,
            costText(app.game, res.cost || 0),
          ),
        });
      } else {
        const error = (res && res.error) || 'Incompatible conduit';
        setPreview({
          tiles,
          ok: false,
          kind,
          error,
          label: error,
        });
      }
      return;
    }

    const bounds = buildingBounds(fromBuilding);
    const sx = bounds ? bounds.x1 : t.x;
    const sy = bounds ? bounds.y1 : t.y;
    const tiles = lTiles(sx, sy, t.x, t.y);
    const span = Math.max(0, tiles.length - 1);
    const label = span > CONDUIT_MAX_SPAN
      ? `Span (${span}) exceeds max (${CONDUIT_MAX_SPAN} tiles)`
      : `${kindLabel()}: drag or click destination building`;
    setPreview({
      tiles,
      ok: false,
      kind,
      label,
    });
  };

  const commitTo = (toBuilding, tile) => {
    const src = fromBuilding;
    fromBuilding = null;
    draggedAway = false;
    setPreview(null);
    if (!src || !toBuilding || src.id === toBuilding.id) return;
    const res = runPlace(src.id, toBuilding.id, {});
    if (typeof app.exec === 'function') {
      app.exec(res, { x: tile.x, y: tile.y, sound: 'conduit_build' });
    }
    syncUi();
    if (tile) updateHoverPreview(tile);
  };

  const refresh = () => {
    if (!removeMode && fromBuilding && lastHover) updatePathPreview(lastHover);
    else if (lastHover || app.renderer?.overlay?.hover) updateHoverPreview(lastHover || app.renderer.overlay.hover);
  };

  const setKind = (v) => {
    if (v !== 'conveyor' && v !== 'pipeline') return false;
    kind = v;
    refresh();
    syncUi();
    return true;
  };

  const setRemoveMode = (v) => {
    removeMode = Boolean(v);
    if (removeMode) {
      fromBuilding = null;
      draggedAway = false;
    }
    refresh();
    syncUi();
    return removeMode;
  };

  return {
    id: 'conduit',
    label: 'Factory Conduit',
    get kind() {
      return kind;
    },
    set kind(v) {
      setKind(v);
    },
    get removeMode() {
      return removeMode;
    },
    set removeMode(v) {
      setRemoveMode(v);
    },
    setKind,
    setRemoveMode,
    get hint() {
      if (removeMode) {
        return 'Factory Conduit [REMOVE]: click a conduit tile to remove it. (Tab / [ ] / X cycles Conveyor/Pipeline, R toggles build/remove). Esc cancels.';
      }
      const mode = kind === 'pipeline' ? 'Fluid Pipeline' : 'Bulk Conveyor';
      return `Click or drag from source building to destination (max ${CONDUIT_MAX_SPAN} tiles). Mode: ${mode} (Tab / [ ] / X cycles Conveyor/Pipeline, R toggles remove). Esc cancels.`;
    },
    key(e) {
      if (e && (e.key === 'x' || e.key === 'X' || e.key === 'Tab' || e.key === '[' || e.key === ']')) {
        kind = kind === 'conveyor' ? 'pipeline' : 'conveyor';
        play('click');
        refresh();
        syncUi();
        app.toast?.(`Conduit mode: ${kindLabel()}`, 'info');
        return true;
      }
      if (e && (e.key === 'r' || e.key === 'R')) {
        removeMode = !removeMode;
        if (removeMode) {
          fromBuilding = null;
          draggedAway = false;
        }
        play('click');
        refresh();
        syncUi();
        app.toast?.(`Factory Conduit: ${removeMode ? 'remove' : 'build'} ${kindLabel()}`, 'info');
        return true;
      }
      if (e && e.key === 'Escape' && fromBuilding) {
        fromBuilding = null;
        draggedAway = false;
        setPreview(null);
        if (lastHover) updateHoverPreview(lastHover);
        return true;
      }
      return false;
    },
    move(t) {
      lastHover = t;
      if (!t) return;
      if (!removeMode && fromBuilding) {
        const b = findCityBuildingAtTile(getState(), t);
        if (!b || b.id !== fromBuilding.id) draggedAway = true;
        updatePathPreview(t);
      } else {
        updateHoverPreview(t);
      }
    },
    down(t) {
      if (!t) return;
      lastHover = t;
      if (removeMode) {
        const res = runRemove({ x: t.x, y: t.y });
        if (typeof app.exec === 'function') {
          app.exec(res, { x: t.x, y: t.y, sound: 'demolish' });
        }
        syncUi();
        updateHoverPreview(t);
        return;
      }
      const b = findCityBuildingAtTile(getState(), t);
      if (!fromBuilding) {
        if (b) {
          fromBuilding = b;
          draggedAway = false;
          play('click');
          updatePathPreview(t);
        } else {
          updateHoverPreview(t);
        }
        return;
      }
      // Second click (click-click placement)
      if (b && b.id !== fromBuilding.id) {
        commitTo(b, t);
      } else if (b && b.id === fromBuilding.id) {
        // Clicked source again: keep selected
        draggedAway = false;
        updatePathPreview(t);
      } else {
        fromBuilding = null;
        draggedAway = false;
        updateHoverPreview(t);
      }
    },
    up(t) {
      if (removeMode || !fromBuilding || !t) return;
      if (!draggedAway) return; // Simple click on source: wait for click on destination
      const b = findCityBuildingAtTile(getState(), t);
      if (b && b.id !== fromBuilding.id) {
        commitTo(b, t);
      } else {
        fromBuilding = null;
        draggedAway = false;
        updateHoverPreview(t);
      }
    },
    getOptions() {
      return { kind, removeMode };
    },
    setOption(k, v) {
      if (k === 'kind') setKind(v);
      else if (k === 'removeMode') setRemoveMode(v);
    },
    cancel() {
      fromBuilding = null;
      lastHover = null;
      draggedAway = false;
      setPreview(null);
    },
  };
}
