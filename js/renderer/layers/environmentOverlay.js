/**
 * Environment Heatmap map overlay (render-only; never mutates simulation state).
 * Renders translucent isometric tile heatmaps for road noise (amber/red),
 * industrial pollution (olive/purple), or combined mode ('both'|'noise'|'pollution')
 * with viewport culling. No imports from js/ui/.
 */
import { tileToScreen, TILE_W, TILE_H } from '../iso.js';
import { computeEnvironmentMap } from '../../simulation/environment.js';

const MIN_VISIBLE_VALUE = 5;

/** Linear interpolation between two channel values. */
function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

/**
 * Compute translucent RGBA fill color for a tile's noise & pollution values.
 * @param {number} noise 0..100
 * @param {number} pollution 0..100
 * @param {'both'|'noise'|'pollution'} mode
 * @param {number} opacity scale factor (0..1)
 * @returns {string|null}
 */
function environmentFillColor(noise, pollution, mode, opacity) {
  if (mode === 'noise') {
    if (noise < MIN_VISIBLE_VALUE) return null;
    const t = Math.min(1, noise / 100);
    // Amber (245, 158, 11) -> Red (239, 68, 68)
    const r = lerp(245, 239, t);
    const g = lerp(158, 68, t);
    const b = lerp(11, 68, t);
    const a = ((0.14 + t * 0.40) * opacity).toFixed(3);
    return `rgba(${r},${g},${b},${a})`;
  }

  if (mode === 'pollution') {
    if (pollution < MIN_VISIBLE_VALUE) return null;
    const t = Math.min(1, pollution / 100);
    // Olive (132, 169, 44) -> Purple (147, 51, 234)
    const r = lerp(132, 147, t);
    const g = lerp(169, 51, t);
    const b = lerp(44, 234, t);
    const a = ((0.14 + t * 0.42) * opacity).toFixed(3);
    return `rgba(${r},${g},${b},${a})`;
  }

  // Combined ('both') mode
  const peak = Math.max(noise, pollution);
  if (peak < MIN_VISIBLE_VALUE) return null;
  const tn = Math.min(1, noise / 100);
  const tp = Math.min(1, pollution / 100);
  const total = tn + tp || 1;
  const wn = tn / total;
  const wp = tp / total;

  const nr = lerp(245, 239, tn), ng = lerp(158, 68, tn), nb = lerp(11, 68, tn);
  const pr = lerp(132, 147, tp), pg = lerp(169, 51, tp), pb = lerp(44, 234, tp);

  const r = Math.round(nr * wn + pr * wp);
  const g = Math.round(ng * wn + pg * wp);
  const b = Math.round(nb * wn + pb * wp);
  const a = ((0.14 + Math.min(1, peak / 100) * 0.42) * opacity).toFixed(3);
  return `rgba(${r},${g},${b},${a})`;
}

/** Draw a filled isometric diamond at tile (x, y) and height h. */
function drawHeatDiamond(ctx, x, y, h, fill) {
  const p = tileToScreen(x, y, h);
  const hw = TILE_W / 2;
  const hh = TILE_H / 2;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x + hw, p.y + hh);
  ctx.lineTo(p.x, p.y + TILE_H);
  ctx.lineTo(p.x - hw, p.y + hh);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/**
 * Render the translucent isometric road noise & industrial pollution heatmap overlay.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} state game state (or `{ state }` game wrapper)
 * @param {object|null} cam Camera instance with `visibleTileRange()` (optional if `opts.range` is given)
 * @param {{enabled?:boolean,mode?:'both'|'noise'|'pollution',opacity?:number,envMap?:object,carCounts?:any,heights?:any,range?:{x0:number,x1:number,y0:number,y1:number}}} [opts={}]
 */
export function drawEnvironmentOverlay(ctx, state, cam, opts = {}) {
  if (!ctx || opts.enabled === false) return;
  const simState = state && state.map ? state : (state && state.state);
  if (!simState || !simState.map) return;

  const map = simState.map;
  const W = map.width;
  const H = map.height;
  const mode = opts.mode || 'both';
  const opacity = opts.opacity != null ? opts.opacity : 1;
  const env = opts.envMap || computeEnvironmentMap(simState, opts.carCounts || null);
  if (!env || env.width !== W || env.height !== H) return;

  const range = opts.range || (cam && typeof cam.visibleTileRange === 'function'
    ? cam.visibleTileRange()
    : { x0: 0, y0: 0, x1: W - 1, y1: H - 1 });

  const x0 = Math.max(0, range.x0);
  const x1 = Math.min(W - 1, range.x1);
  const y0 = Math.max(0, range.y0);
  const y1 = Math.min(H - 1, range.y1);

  const heights = opts.heights;
  const hAt = (x, y) => (heights && typeof heights.tileH === 'function'
    ? heights.tileH(x, y)
    : (map.tiles[y * W + x]?.height || 0));

  ctx.save();
  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const idx = row + x;
      const fill = environmentFillColor(env.noise[idx], env.pollution[idx], mode, opacity);
      if (!fill) continue;
      drawHeatDiamond(ctx, x, y, hAt(x, y), fill);
    }
  }
  ctx.restore();
}

/** Cycle environment overlay mode: off -> 'both' -> 'noise' -> 'pollution' -> off. */
export function toggleEnvironmentOverlay(renderer) {
  if (!renderer) return false;
  if (!renderer.overlay) renderer.overlay = {};
  const cur = renderer.overlay.environment || false;
  const next = !cur ? 'both' : cur === 'both' ? 'noise' : cur === 'noise' ? 'pollution' : false;
  renderer.overlay.environment = next;
  return next;
}
