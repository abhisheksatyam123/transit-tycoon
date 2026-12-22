/**
 * Free-Form Spline Road & Rail Interactive Builder Tool.
 *
 * Collects continuous float world-tile control points, updates the renderer's
 * live `overlay.splinePreview` curve, snaps endpoints to nearby spline nodes,
 * and builds smooth cubic Bézier chains via `game.buildSplineTrack` or
 * `buildSplineChain`.
 */

import {
  initSplineNet,
  buildSplineChain,
  findNearestSplineNode,
} from '../../simulation/transport/spline/splineNet.js';

const SNAP_RADIUS_TILES = 0.85;
const MIN_POINT_DIST = 0.2;

/**
 * Create a free-form spline road/rail build tool controller.
 *
 * @param {{
 *   game?: object,
 *   renderer?: { overlay?: object },
 *   onBuilt?: (result: any, meta: { kind: 'road'|'rail', elevated: boolean, points: Array<{x:number,y:number,z?:number}> }) => void,
 * }} [deps]
 */
export function createSplineBuildTool({ game, renderer, onBuilt } = {}) {
  /** @type {null | 'road' | 'rail'} */
  let armedKind = null;
  /** @type {Array<{ x: number, y: number, z: number, snappedNodeId?: string | number }>} */
  let points = [];
  /** @type {{ x: number, y: number, z: number, snappedNodeId?: string | number } | null} */
  let cursor = null;
  let elevatedMode = false;
  let bridgeMode = false;

  function ensureOverlay() {
    if (!renderer) return null;
    if (!renderer.overlay || typeof renderer.overlay !== 'object') {
      renderer.overlay = {};
    }
    return renderer.overlay;
  }

  function clearPreview() {
    const ov = ensureOverlay();
    if (ov) ov.splinePreview = null;
  }

  function syncPreview() {
    const ov = ensureOverlay();
    if (!ov) return;
    if (!armedKind) {
      ov.splinePreview = null;
      return;
    }

    const previewPoints = points.slice();
    if (cursor) {
      const last = previewPoints[previewPoints.length - 1];
      if (!last || Math.hypot(cursor.x - last.x, cursor.y - last.y) >= MIN_POINT_DIST) {
        previewPoints.push(cursor);
      }
    }

    if (previewPoints.length === 0) {
      ov.splinePreview = null;
      return;
    }

    ov.splinePreview = {
      kind: armedKind,
      elevated: Boolean(elevatedMode || bridgeMode),
      isBridge: bridgeMode,
      valid: true,
      points: previewPoints,
    };
  }

  /**
   * Snap a float world coordinate `(wx, wy)` to the nearest existing spline node
   * within `SNAP_RADIUS_TILES` when available.
   */
  function snapCoordinate(wx, wy, elevated) {
    const z = elevated ? 1 : 0;
    const state = game?.state;
    if (state?.splineNet && typeof findNearestSplineNode === 'function') {
      try {
        const nearest = findNearestSplineNode(state, wx, wy, SNAP_RADIUS_TILES);
        if (nearest && Number.isFinite(nearest.x) && Number.isFinite(nearest.y)) {
          return {
            x: nearest.x,
            y: nearest.y,
            z: Number.isFinite(nearest.z) ? nearest.z : z,
            snappedNodeId: nearest.id,
          };
        }
      } catch {
        // Ignore snap lookup errors and use raw float coordinate
      }
    }
    return { x: wx, y: wy, z };
  }

  /**
   * Commit a polyline of 2+ control points to the simulation.
   */
  function commitPoints(pts, elevated) {
    if (!armedKind || !Array.isArray(pts) || pts.length < 2) return null;

    const kind = armedKind;
    const isElevated = Boolean(elevated || bridgeMode);
    const opts = { kind, elevated: isElevated, ...(bridgeMode ? { isBridge: true } : {}) };
    const cleanPoints = pts.map((p) => ({
      x: p.x,
      y: p.y,
      z: Number.isFinite(p.z) ? p.z : opts.elevated ? 1 : 0,
    }));

    let result = null;
    if (bridgeMode && typeof game?.buildUnifiedBridgeSegment === 'function') {
      result = game.buildUnifiedBridgeSegment(cleanPoints[0], cleanPoints[cleanPoints.length - 1], opts);
    } else if (!bridgeMode && kind === 'road' && typeof game?.buildUnifiedSplineRoad === 'function') {
      result = game.buildUnifiedSplineRoad(cleanPoints, opts);
    } else if (!bridgeMode && kind === 'rail' && typeof game?.buildUnifiedSplineRail === 'function') {
      result = game.buildUnifiedSplineRail(cleanPoints, opts);
    } else if (typeof game?.buildSplineTrack === 'function') {
      result = game.buildSplineTrack(cleanPoints, opts);
    } else if (game?.state && typeof buildSplineChain === 'function') {
      if (!game.state.splineNet && typeof initSplineNet === 'function') {
        initSplineNet(game.state);
      }
      result = buildSplineChain(game.state, cleanPoints, opts);
    }

    if (typeof onBuilt === 'function') {
      onBuilt(result, { kind, elevated: opts.elevated, isBridge: bridgeMode, points: cleanPoints });
    }
    return result;
  }

  /**
   * Arm the spline builder for `'road'` or `'rail'`.
   * @param {'road' | 'rail'} [kind='road']
   */
  function arm(kind = 'road', opts = {}) {
    armedKind = kind === 'rail' ? 'rail' : 'road';
    points = [];
    cursor = null;
    bridgeMode = Boolean(opts?.isBridge);
    elevatedMode = Boolean(opts?.elevated || bridgeMode);
    if (game?.state && !game.state.splineNet && typeof initSplineNet === 'function') {
      try {
        initSplineNet(game.state);
      } catch {
        // Defensive: splineNet may already be initialized by simulation
      }
    }
    clearPreview();
  }

  /**
   * Disarm the tool and clear any live spline preview.
   */
  function disarm() {
    armedKind = null;
    points = [];
    cursor = null;
    elevatedMode = false;
    bridgeMode = false;
    clearPreview();
  }

  /**
   * Whether the spline builder tool is currently armed.
   * @returns {boolean}
   */
  function isArmed() {
    return armedKind !== null;
  }

  /**
   * Update live hover preview as the pointer moves over float tile coords `(wx, wy)`.
   * @param {number} wx
   * @param {number} wy
   * @param {{ shiftKey?: boolean }} [opts]
   */
  function onPointerMove(wx, wy, opts = {}) {
    if (!armedKind || !Number.isFinite(wx) || !Number.isFinite(wy)) return;
    if (typeof opts?.shiftKey === 'boolean') {
      elevatedMode = Boolean(opts.shiftKey || bridgeMode);
    }
    cursor = snapCoordinate(wx, wy, elevatedMode);
    syncPreview();
  }

  /**
   * Place a control point on click. On the second (and subsequent) click,
   * commits the spline span immediately while anchoring the last endpoint so
   * continuous curves can be chained until `onRightClick()` / `finish()`.
   *
   * Pass `{ multiPoint: true }` to accumulate 3+ control points before calling `finish()`.
   *
   * @param {number} wx
   * @param {number} wy
   * @param {{ shiftKey?: boolean, multiPoint?: boolean }} [opts]
   */
  function onClick(wx, wy, opts = {}) {
    if (!armedKind || !Number.isFinite(wx) || !Number.isFinite(wy)) return null;
    const isElevated = Boolean(opts?.shiftKey || bridgeMode);
    elevatedMode = isElevated;

    const pt = snapCoordinate(wx, wy, isElevated);
    const prev = points[points.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < MIN_POINT_DIST) {
      return null;
    }

    points.push(pt);
    cursor = pt;

    if (points.length >= 2 && !opts?.multiPoint) {
      const built = commitPoints(points, isElevated);
      // Keep the last placed point as the anchor for smooth continuous chaining
      points = [pt];
      syncPreview();
      return built;
    }

    syncPreview();
    return null;
  }

  /**
   * Finish the active spline chain: commits any uncommitted 2+ point chain,
   * resets collected points, and clears the live preview.
   */
  function finish() {
    if (!armedKind) return null;
    let result = null;
    if (points.length >= 2) {
      result = commitPoints(points, elevatedMode);
    }
    points = [];
    cursor = null;
    clearPreview();
    return result;
  }

  /**
   * Right-click handler: finishes/cancels the current chain if points are active,
   * otherwise disarms the tool.
   */
  function onRightClick() {
    if (!armedKind) return null;
    if (points.length >= 2) {
      return finish();
    }
    if (points.length > 0) {
      points = [];
      cursor = null;
      clearPreview();
      return null;
    }
    disarm();
    return null;
  }

  /**
   * Bind the spline build tool to a new Game instance and disarm any active build state.
   * @param {object|null} nextGame
   */
  function setGame(nextGame) {
    game = nextGame || null;
    disarm();
  }

  return {
    arm,
    disarm,
    isArmed,
    setGame,
    getKind: () => armedKind,
    isBridge: () => bridgeMode,
    getPoints: () => points.slice(),
    onPointerMove,
    onClick,
    onRightClick,
    finish,
  };
}
