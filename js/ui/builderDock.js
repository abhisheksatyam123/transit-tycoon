/**
 * Builder-window mutual-exclusion & top-left docking coordination for App.setTool().
 */
import { logger } from './logger.js';

/** Tool id -> docked builder window id. */
export const BUILDER_WINDOW_BY_TOOL = Object.freeze({
  road: 'roadBuilder',
  rail: 'railBuilder',
  cityBuilding: 'buildingCatalog',
  nationBuilding: 'nationBuildPalette',
});

const ALL_BUILDER_WINDOWS = Object.values(BUILDER_WINDOW_BY_TOOL);

function logOpenFailure(winId, err) {
  if (!logger.warn('app', `Failed to open builder window ${winId}`, err)) {
    console.warn(`Failed to open builder window ${winId}`, err);
  }
}

/**
 * Synchronize plant-trees and builder windows with the newly active tool id:
 * - Opens/closes `plantTrees` while the `plant` tool is active.
 * - Keeps at most one builder window open, unshaded and docked top-left.
 * - Auto-shades open builder windows when returning to `query` or idle (`null`).
 * @param {any} app
 * @param {string|null} activeToolId
 */
export function syncBuilderDock(app, activeToolId) {
  // Plant trees: the build-trees picker (type + mode) is open while that tool is active (OpenTTD BuildTreesWindow)
  if (activeToolId === 'plant') {
    const opened = app.open('plantTrees');
    if (opened && typeof opened.then === 'function') {
      opened
        .then(() => {
          if (app.tool?.id !== 'plant' && app.wm?.windows?.has('plantTrees')) {
            app.wm.close('plantTrees');
          }
        })
        .catch((err) => logOpenFailure('plantTrees', err));
    }
  } else if (app.wm?.windows?.has('plantTrees')) {
    app.wm.close('plantTrees');
  }

  const closeIfOpen = (wid) => {
    if (app.wm?.isOpen ? app.wm.isOpen(wid) : app.wm?.windows?.has(wid)) {
      app.wm?.close?.(wid);
    }
  };

  const ensureBuilder = (winId, expectedToolId) => {
    const dock = (w) => {
      if (!w) return;
      if ((app.tool?.id ?? null) !== expectedToolId) {
        app.wm?.close?.(winId);
        return;
      }
      if (w.shaded) w.setShaded?.(false);
      app.wm?.anchorWindow?.(w, 'top-left');
      app.wm?.focus?.(w);
    };
    const existing = app.wm?.windows?.get(winId) || null;
    if (existing) {
      dock(existing);
      return;
    }
    const opened = app.open(winId);
    if (opened && typeof opened.then === 'function') {
      opened
        .then((w) => dock(w || app.wm?.windows?.get(winId) || null))
        .catch((err) => logOpenFailure(winId, err));
    } else {
      dock(opened || app.wm?.windows?.get(winId) || null);
    }
  };

  const targetWinId = activeToolId ? BUILDER_WINDOW_BY_TOOL[activeToolId] : null;
  if (targetWinId) {
    for (let i = 0; i < ALL_BUILDER_WINDOWS.length; i++) {
      const wid = ALL_BUILDER_WINDOWS[i];
      if (wid !== targetWinId) closeIfOpen(wid);
    }
    ensureBuilder(targetWinId, activeToolId);
  } else if (activeToolId === 'query' || activeToolId === null) {
    for (let i = 0; i < ALL_BUILDER_WINDOWS.length; i++) {
      const bw = app.wm?.windows?.get(ALL_BUILDER_WINDOWS[i]);
      if (bw && !bw.shaded) bw.setShaded?.(true);
    }
  }
}
