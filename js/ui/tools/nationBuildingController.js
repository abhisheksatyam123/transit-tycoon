/**
 * Interactive map tool controller for placing Stone-Age-to-Modern-Age Nation buildings
 * on the isometric map.
 *
 * Follows the tool registry contract (`js/ui/tools/index.js`):
 *   move(tile), down(tile), up(tile), key(event), cancel()
 */
import {
  getNationPlacementPreview,
  commitNationPlacement,
} from './nationBuildTool.js';
import { NATION_BUILDING_BY_ID } from '../../simulation/nationConstruction.js';
import { playNationConstructionSfx } from '../../audio/nationSfx.js';
import { getCurrentNationEra } from '../../simulation/nationProgress.js';

/**
 * Create the interactive Nation Building placement map tool controller.
 *
 * @param {import('../app.js').App} app
 * @returns {object} Tool
 */
export function createNationBuildingTool(app) {
  /** @type {boolean|null} Pre-tool state of `overlay.deposits` when auto-enabled for extractors. */
  let prevDepositsOn = null;

  const restoreDepositsOverlay = () => {
    const overlay = app?.renderer?.overlay;
    if (!overlay) return;
    if (prevDepositsOn !== null) {
      overlay.deposits = prevDepositsOn;
      prevDepositsOn = null;
    }
    overlay.depositsFilter = null;
  };

  const syncDepositsOverlayForSelection = (buildingId = app?.selectedNationBuildingId) => {
    const overlay = app?.renderer?.overlay;
    if (!overlay) return;
    const def = buildingId ? NATION_BUILDING_BY_ID[buildingId] : null;
    const depositRequired = def?.depositRequired || null;
    if (depositRequired) {
      if (prevDepositsOn === null) {
        prevDepositsOn = Boolean(overlay.deposits);
      }
      overlay.deposits = true;
      overlay.depositsFilter = depositRequired;
    } else {
      restoreDepositsOverlay();
    }
  };

  const notify = (message, kind) => {
    if (!message) return;
    if (typeof app?.toast === 'function') {
      if (kind !== undefined) {
        app.toast(message, kind);
      } else {
        app.toast(message);
      }
    } else if (typeof app?.setStatus === 'function') {
      app.setStatus(message);
    }
  };

  let syncedDepositForBuildingId = null;

  const move = (tile) => {
    const overlay = app?.renderer?.overlay;
    if (!tile || !app?.selectedNationBuildingId || !app?.game?.state) {
      if (overlay) overlay.nationPreview = null;
      return;
    }

    if (syncedDepositForBuildingId !== app.selectedNationBuildingId) {
      syncDepositsOverlayForSelection(app.selectedNationBuildingId);
      syncedDepositForBuildingId = app.selectedNationBuildingId;
    }

    const preview = getNationPlacementPreview(
      app.game.state,
      app.selectedNationBuildingId,
      tile.x,
      tile.y,
    );

    if (overlay) {
      overlay.nationPreview = preview;
    }
  };

  const activate = () => {
    syncDepositsOverlayForSelection(app?.selectedNationBuildingId);
    syncedDepositForBuildingId = app?.selectedNationBuildingId || null;
    const hover = app?.renderer?.overlay?.hover;
    if (hover && app?.selectedNationBuildingId) {
      move(hover);
    }
  };

  const selectBuilding = (buildingId) => {
    if (app) {
      app.selectedNationBuildingId = buildingId || null;
    }
    syncDepositsOverlayForSelection(buildingId);
    syncedDepositForBuildingId = buildingId || null;
    const hover = app?.renderer?.overlay?.hover;
    if (hover && buildingId) {
      move(hover);
    } else if (app?.renderer?.overlay) {
      app.renderer.overlay.nationPreview = null;
    }
  };

  const cancel = () => {
    const overlay = app?.renderer?.overlay;
    if (overlay) {
      overlay.nationPreview = null;
    }
    restoreDepositsOverlay();
    syncedDepositForBuildingId = null;
    if (app) {
      app.selectedNationBuildingId = null;
    }
  };

  return {
    id: 'nationBuilding',
    label: 'Nation Building',
    get hint() {
      const preview = app?.renderer?.overlay?.nationPreview;
      const name = preview?.buildingDef?.name || app?.selectedNationBuildingId || 'Nation Building';
      return `${name} — Click to place construction site. Press Esc to cancel.`;
    },
    activate,
    selectBuilding,
    move,
    down(tile) {
      if (!tile || !app?.selectedNationBuildingId || !app?.game) {
        return {
          ok: false,
          site: null,
          reason: 'invalid_state',
          message: 'Cannot place building: missing target tile or selection',
        };
      }

      const target =
        typeof app.game.startNationConstruction === 'function'
          ? app.game
          : app.game.state;

      const res = commitNationPlacement(
        target,
        app.selectedNationBuildingId,
        tile.x,
        tile.y,
      );

      if (res && res.ok) {
        const eraId = getCurrentNationEra(app.game.state)?.id || 'stone';
        playNationConstructionSfx(eraId);
        notify(res.message);
        move(tile);
        app.refreshWindows?.();
      } else {
        notify(res?.message, 'error');
      }

      return res;
    },
    up() {},
    key(e) {
      if (e && e.key === 'Escape') {
        cancel();
        app?.setTool?.(null);
        return true;
      }
      return false;
    },
    cancel,
  };
}
