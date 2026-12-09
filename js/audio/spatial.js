/**
 * Zoom-aware localized spatial audio math (pure, DOM-free, zero renderer imports).
 *
 * Computes viewport-culling, smooth edge roll-off, zoom-sharpened radial center attenuation,
 * zoom presence boost, and stereo pan from either world-screen pixels `{ wx, wy }` or
 * isometric tile coordinates `{ x, y, h }`.
 */

const HALF_W = 32;
const HALF_H = 16;
const HEIGHT_STEP = 8;

const MIN_AUDIBLE_GAIN = 0.025;
const MAX_GAIN = 1.12;
const MAX_PAN = 0.85;

/** @type {{ x: number, y: number, zoom: number, viewW: number, viewH: number } | null} */
let audioCamera = null;

/**
 * Clamp `v` into `[min, max]`.
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Linear interpolation between `a` and `b`.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Store the active audio listener camera snapshot `{ x, y, zoom, viewW, viewH }`.
 * Pass `null` to clear the active camera (reverts spatialized callers to unculled center).
 * @param {{ x?: number, y?: number, zoom?: number, viewW?: number, viewH?: number } | null} cam
 */
export function setAudioCamera(cam) {
  if (!cam || typeof cam !== 'object') {
    audioCamera = null;
    return;
  }
  const x = Number(cam.x);
  const y = Number(cam.y);
  const zoom = Number(cam.zoom);
  const viewW = Number(cam.viewW);
  const viewH = Number(cam.viewH);
  audioCamera = {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1,
    viewW: Number.isFinite(viewW) && viewW > 0 ? viewW : 800,
    viewH: Number.isFinite(viewH) && viewH > 0 ? viewH : 600,
  };
}

/**
 * Return the current audio camera snapshot, or `null` if unset.
 * @returns {{ x: number, y: number, zoom: number, viewW: number, viewH: number } | null}
 */
export function getAudioCamera() {
  return audioCamera;
}

/**
 * Project isometric tile coordinates `(tx, ty, h)` into world-screen pixels.
 * Matches the 2:1 diamond isometric projection (`HALF_W=32, HALF_H=16, HEIGHT_STEP=8`).
 * @param {number} tx
 * @param {number} ty
 * @param {number} [h=0]
 * @returns {{ wx: number, wy: number }}
 */
export function projectTileToWorld(tx, ty, h = 0) {
  const elev = Number.isFinite(h) ? h : 0;
  return {
    wx: (tx - ty) * HALF_W,
    wy: (tx + ty) * HALF_H - elev * HEIGHT_STEP,
  };
}

/**
 * Compute zoom-tightened viewport edge margin `m(z)`.
 * Zoomed out (`z <= 0.8`) allows a wider 0.25 margin; zooming in tightens toward 0.08.
 * @param {number} z
 * @returns {number}
 */
export function viewportMarginForZoom(z) {
  return z <= 0.8 ? 0.25 : clamp(0.18 - 0.04 * (z - 1.2), 0.08, 0.18);
}

/**
 * Compute localized spatial audio parameters `{ audible, gain, pan }` for a world source.
 *
 * Accepts either world-screen pixel coordinates `{ wx, wy }` or tile coordinates `{ x, y, h }`.
 * Optional `opts.minGain` (or `source.minGain`) sets a gain floor so player-initiated edits
 * remain audible even near or beyond viewport edges.
 *
 * @param {{ wx?: number, wy?: number, x?: number, y?: number, h?: number, minGain?: number, margin?: number } | null} source
 * @param {{ x: number, y: number, zoom: number, viewW: number, viewH: number } | null} [cam]
 * @param {{ minGain?: number, margin?: number }} [opts]
 * @returns {{ audible: boolean, gain: number, pan: number }}
 */
export function computeSpatial(source, cam = getAudioCamera(), opts = {}) {
  if (!source || typeof source !== 'object') {
    return { audible: false, gain: 0, pan: 0 };
  }
  if (!cam || typeof cam !== 'object') {
    return { audible: true, gain: 1, pan: 0 };
  }

  let wx;
  let wy;
  if (typeof source.wx === 'number' && typeof source.wy === 'number' && Number.isFinite(source.wx) && Number.isFinite(source.wy)) {
    wx = source.wx;
    wy = source.wy;
  } else if (typeof source.x === 'number' && typeof source.y === 'number' && Number.isFinite(source.x) && Number.isFinite(source.y)) {
    const p = projectTileToWorld(source.x, source.y, typeof source.h === 'number' ? source.h : 0);
    wx = p.wx;
    wy = p.wy;
  } else {
    return { audible: false, gain: 0, pan: 0 };
  }

  const z = Number.isFinite(cam.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  const W = Number.isFinite(cam.viewW) && cam.viewW > 0 ? cam.viewW : 800;
  const H = Number.isFinite(cam.viewH) && cam.viewH > 0 ? cam.viewH : 600;
  const cx = Number.isFinite(cam.x) ? cam.x : 0;
  const cy = Number.isFinite(cam.y) ? cam.y : 0;

  const nx = (2 * (wx - cx) * z) / W;
  const ny = (2 * (wy - cy) * z) / H;

  const rawMinGain = opts && opts.minGain !== undefined ? opts.minGain : source.minGain;
  const minGain = Number.isFinite(Number(rawMinGain)) ? Math.max(0, Number(rawMinGain)) : 0;

  const rawMargin = opts && opts.margin !== undefined ? opts.margin : source.margin;
  const m = Number.isFinite(Number(rawMargin)) && Number(rawMargin) > 0
    ? Number(rawMargin)
    : viewportMarginForZoom(z);

  const over = Math.max(0, Math.abs(nx) - 1, Math.abs(ny) - 1);
  const pan = clamp(nx * MAX_PAN, -MAX_PAN, MAX_PAN);

  if (over >= m) {
    if (minGain > 0) {
      const floorGain = clamp(minGain, 0, MAX_GAIN);
      if (floorGain < MIN_AUDIBLE_GAIN) {
        return { audible: false, gain: 0, pan: 0 };
      }
      return { audible: true, gain: floorGain, pan };
    }
    return { audible: false, gain: 0, pan: 0 };
  }

  const t = clamp(1 - over / m, 0, 1);
  const gEdge = t * t * (3 - 2 * t);

  const k = lerp(0.45, 1.35, clamp((z - 0.8) / 2.2, 0, 1));
  const gRadial = 1 / (1 + k * (nx * nx + ny * ny));

  const gZoom = clamp(0.48 + 0.52 * clamp((z - 0.5) / 2.0, 0, 1), 0.48, MAX_GAIN);

  const gain = clamp(Math.max(minGain, gEdge * gRadial * gZoom), 0, MAX_GAIN);
  if (gain < MIN_AUDIBLE_GAIN) {
    return { audible: false, gain: 0, pan: 0 };
  }

  return { audible: true, gain, pan };
}
