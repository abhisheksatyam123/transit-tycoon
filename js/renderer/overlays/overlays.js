/**
 * Overlay drawing: tile highlights (hover, selection, catchment, drag preview), cost labels,
 * floating income texts. The overlay *state* is owned by the UI and passed in each frame.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { OVERLAY } from '../core/palette.js';

/** @type {any} Heights instance used to lay overlay diamonds on the slopes (set by the renderer). */
let overlayHeights = null;

/**
 * Bind the continuous height source used by tileDiamond.
 * @param {any} heights Heights instance (or null for flat diamonds)
 */
export function setOverlayHeights(heights) {
  overlayHeights = heights;
}

/**
 * @typedef {Object} OverlayState
 * @property {{x:number,y:number}|null} hover
 * @property {boolean} [rtsEntityMode] RTS entity mode (derived by renderer): hide hover/selection tile rings, keep tracking
 * @property {boolean} [toolActive] an explicit tool/placement is armed: tile rings allowed again
 * @property {{tiles:{x:number,y:number}[], ok:boolean, label?:string}|null} preview
 * @property {{x:number,y:number}[]|null} catchment
 * @property {{x:number,y:number}[]|null} selection
 * @property {number|null} selectedVehicleId
 * @property {boolean} colorGradeEnabled
 * @property {number|null} timeOfDayOverride
 */

/**
 * Create an empty overlay state.
 * @returns {OverlayState}
 */
export function createOverlayState() {
  return {
    hover: null,
    rtsEntityMode: false,
    toolActive: false,
    preview: null,
    catchment: null,
    selection: null,
    selectedVehicleId: null,
    colorGradeEnabled: true,
    timeOfDayOverride: null,
    mapPings: [],
  };
}

/**
 * Fill + stroke a diamond at a tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {string} fill
 * @param {string} [stroke]
 * @param {number} [inset]
 */
export function tileDiamond(ctx, map, x, y, fill, stroke, inset = 0) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
  const sx = (x - y) * HALF_W, fy = (x + y) * HALF_H;
  const c = overlayHeights ? overlayHeights.tileCorners(x, y) : [0, 0, 0, 0].map(() => map.tiles[y * map.width + x].height);
  const hw = HALF_W - inset * 2, hh = HALF_H - inset;
  ctx.beginPath();
  ctx.moveTo(sx, fy - hh - c[0] * HEIGHT_STEP);
  ctx.lineTo(sx + hw, fy - c[1] * HEIGHT_STEP);
  ctx.lineTo(sx, fy + hh - c[2] * HEIGHT_STEP);
  ctx.lineTo(sx - hw, fy - c[3] * HEIGHT_STEP);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.2; ctx.stroke(); }
}

/**
 * Crisp slope-conforming hover or selection highlight ring with corner brackets (hover)
 * or warm amber breathing pulse (selection).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {{mode?:'hover'|'selection', inset?:number}} [opts]
 */
export function drawHighlightRing(ctx, map, x, y, opts = {}) {
  if (!map || x < 0 || y < 0 || x >= map.width || y >= map.height) return;
  const mode = opts.mode || 'hover';
  const inset = typeof opts.inset === 'number' ? opts.inset : (mode === 'selection' ? 1 : 0.5);
  const sx = (x - y) * HALF_W, fy = (x + y) * HALF_H;
  const c = overlayHeights
    ? overlayHeights.tileCorners(x, y)
    : [0, 0, 0, 0].map(() => (map.tiles[y * map.width + x]?.height || 0));
  const hw = HALF_W - inset * 2, hh = HALF_H - inset;
  const pts = [
    [sx, fy - hh - c[0] * HEIGHT_STEP],
    [sx + hw, fy - c[1] * HEIGHT_STEP],
    [sx, fy + hh - c[2] * HEIGHT_STEP],
    [sx - hw, fy - c[3] * HEIGHT_STEP],
  ];

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.lineTo(pts[3][0], pts[3][1]);
    ctx.closePath();
  };

  if (typeof ctx.save === 'function') ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (mode === 'selection') {
    const pulse = isReduceMotion() ? 0 : (0.5 + 0.5 * Math.sin(Date.now() * 0.005));
    // Warm amber fill
    trace();
    ctx.fillStyle = `rgba(224, 161, 43, ${(0.22 + pulse * 0.12).toFixed(3)})`;
    ctx.fill();
    // Dark casing
    trace();
    ctx.strokeStyle = 'rgba(15, 13, 11, 0.86)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    // Bright #f4ca6c inner ring
    trace();
    ctx.strokeStyle = '#f4ca6c';
    ctx.lineWidth = 1.8 + pulse * 0.6;
    ctx.stroke();
  } else {
    // Warm-ivory hover fill
    trace();
    ctx.fillStyle = 'rgba(243, 237, 224, 0.22)';
    ctx.fill();
    // Dark halo
    trace();
    ctx.strokeStyle = 'rgba(15, 13, 11, 0.78)';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    // Crisp inner ring
    trace();
    ctx.strokeStyle = 'rgba(243, 237, 224, 0.92)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // 4 amber #e0a12b corner brackets
    const arm = 0.24;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const prev = pts[(i + 3) % 4];
      const cur = pts[i];
      const next = pts[(i + 1) % 4];
      ctx.moveTo(cur[0] + (prev[0] - cur[0]) * arm, cur[1] + (prev[1] - cur[1]) * arm);
      ctx.lineTo(cur[0], cur[1]);
      ctx.lineTo(cur[0] + (next[0] - cur[0]) * arm, cur[1] + (next[1] - cur[1]) * arm);
    }
    ctx.strokeStyle = '#e0a12b';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  if (typeof ctx.restore === 'function') ctx.restore();
}

/** Cached membership grid for the catchment list (rebuilt only when the array identity changes). */
let catchGrid = null, catchSrc = null, catchW = 0, catchH = 0;

export function resetOverlayCache() {
  catchGrid = null;
  catchSrc = null;
  catchW = 0;
  catchH = 0;
}

function catchmentGrid(map, list) {
  if (catchSrc === list && catchW === map.width && catchH === map.height && catchGrid) return catchGrid;
  catchSrc = list; catchW = map.width; catchH = map.height;
  catchGrid = new Uint8Array(map.width * map.height);
  for (const t of list) if (t.x >= 0 && t.y >= 0 && t.x < map.width && t.y < map.height) catchGrid[t.y * map.width + t.x] = 1;
  return catchGrid;
}

/**
 * Catchment area: translucent fill on every tile, plus a solid dark backing and crisp dashed
 * white outline on the outer border only (edges between in-catchment and out-of-catchment tiles).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {{x:number,y:number}[]} list
 */
export function drawCatchment(ctx, map, list) {
  for (const t of list) tileDiamond(ctx, map, t.x, t.y, OVERLAY.catchment, null, 1);
  const g = catchmentGrid(map, list), W = map.width, H = map.height;
  const edge = (x, y, nx, ny) => nx < 0 || ny < 0 || nx >= W || ny >= H || !g[ny * W + nx];
  const hh = HALF_H, hw = HALF_W;

  if (typeof ctx.save === 'function') ctx.save();
  // Each pass strokes all boundary edges once (solid dark backing first, dashed white perimeter on top).
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    for (const t of list) {
      const x = t.x, y = t.y;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const sx = (x - y) * hw, fy = (x + y) * hh;
      const c = overlayHeights ? overlayHeights.tileCorners(x, y) : [0, 0, 0, 0].map(() => map.tiles[y * W + x].height);
      const X0 = sx, Y0 = fy - hh - c[0] * HEIGHT_STEP; // top
      const X1 = sx + hw, Y1 = fy - c[1] * HEIGHT_STEP; // right
      const X2 = sx, Y2 = fy + hh - c[2] * HEIGHT_STEP; // bottom
      const X3 = sx - hw, Y3 = fy - c[3] * HEIGHT_STEP; // left
      // neighbour +x shares right-bottom edge; +y shares bottom-left; -x left-top; -y top-right
      if (edge(x, y, x + 1, y)) { ctx.moveTo(X1, Y1); ctx.lineTo(X2, Y2); }
      if (edge(x, y, x, y + 1)) { ctx.moveTo(X2, Y2); ctx.lineTo(X3, Y3); }
      if (edge(x, y, x - 1, y)) { ctx.moveTo(X3, Y3); ctx.lineTo(X0, Y0); }
      if (edge(x, y, x, y - 1)) { ctx.moveTo(X0, Y0); ctx.lineTo(X1, Y1); }
    }
    if (pass === 0) {
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.strokeStyle = OVERLAY.catchmentEdgeDark;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
    } else {
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([7, 4]);
      ctx.strokeStyle = OVERLAY.catchmentEdge;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'butt';
    }
    ctx.stroke();
  }
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  if (typeof ctx.restore === 'function') ctx.restore();
}

/**
 * Overlays drawn under objects (catchment, selection).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {OverlayState} o
 */
export function drawUnderlays(ctx, map, o) {
  if (o.catchment) drawCatchment(ctx, map, o.catchment);
  else if (catchSrc) resetOverlayCache();
  if (o.selection && !o.rtsEntityMode) for (const t of o.selection) drawHighlightRing(ctx, map, t.x, t.y, { mode: 'selection' });
}

/**
 * Prune expired multiplayer map pings and draw active pulsing beacons in world isometric space.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {Array<{x:number,y:number,colour?:string,color?:string,sender?:string,text?:string,createdAt?:number,expiresAt?:number}>} pings
 */
function drawMapPings(ctx, map, pings) {
  if (!Array.isArray(pings) || !pings.length) return;
  const now = Date.now();
  let write = 0;
  for (let i = 0; i < pings.length; i++) {
    const p = pings[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (Number.isFinite(p.expiresAt) && now > p.expiresAt) continue;
    pings[write++] = p;
  }
  pings.length = write;
  if (!write) return;

  const W = map && map.width ? map.width : 0;
  const H = map && map.height ? map.height : 0;
  const tiles = map && map.tiles ? map.tiles : null;

  ctx.save();
  for (let i = 0; i < pings.length; i++) {
    const p = pings[i];
    const tx = p.x;
    const ty = p.y;
    let elev = 0;
    if (overlayHeights && typeof overlayHeights.surfaceH === 'function') {
      elev = overlayHeights.surfaceH(tx, ty);
    } else if (tiles && W > 0 && H > 0) {
      const ix = Math.max(0, Math.min(W - 1, Math.round(tx)));
      const iy = Math.max(0, Math.min(H - 1, Math.round(ty)));
      elev = tiles[iy * W + ix]?.height || 0;
    }
    const sx = (tx - ty) * HALF_W;
    const sy = (tx + ty) * HALF_H - elev * HEIGHT_STEP;
    const colour = p.colour || p.color || '#38bdf8';
    const createdAt = Number.isFinite(p.createdAt) ? p.createdAt : now;
    const remain = Number.isFinite(p.expiresAt) ? p.expiresAt - now : 10000;
    const fade = remain < 800 ? Math.max(0, remain / 800) : 1;

    const reduceMotion = isReduceMotion();
    // 1. Expanding pulsing concentric isometric rings (or steady static ring under reduceMotion)
    if (reduceMotion) {
      ctx.globalAlpha = 0.72 * fade;
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 22, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const period = 1400;
      const elapsed = Math.max(0, now - createdAt);
      const basePhase = (elapsed % period) / period;
      for (let ring = 0; ring < 2; ring++) {
        const phase = (basePhase + ring * 0.5) % 1;
        const rx = 8 + phase * 42;
        const ry = rx * 0.5;
        ctx.globalAlpha = (1 - phase) * 0.85 * fade;
        ctx.strokeStyle = colour;
        ctx.lineWidth = 2.4 - phase * 1.1;
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Ground anchor dot
    ctx.globalAlpha = 0.9 * fade;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(sx, sy, 4.5, 2.25, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Crisp vertical pin marker
    const bob = reduceMotion ? 0 : Math.sin(now * 0.006 + i) * 2.5;
    const headY = sy - 28 + bob;
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(10,15,26,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, headY + 5);
    ctx.stroke();

    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, headY + 5);
    ctx.stroke();

    ctx.fillStyle = 'rgba(10,15,26,0.9)';
    ctx.beginPath();
    ctx.arc(sx, headY, 6.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(sx, headY, 5.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, headY, 2, 0, Math.PI * 2);
    ctx.fill();

    // 3. Railhead warm obsidian label pill with 1px top inner highlight
    const sender = p.sender ? String(p.sender) : 'Ping';
    const label = `${sender}${p.text ? ': ' + p.text : ''}`;
    ctx.font = '600 11px "Inter", system-ui, sans-serif';
    const tw = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 6.5;
    const pillW = Math.ceil(tw + 14);
    const pillH = 19;
    const pillX = Math.round(sx - pillW / 2);
    const pillY = Math.round(headY - 26);

    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(pillX, pillY, pillW, pillH, 5);
    } else {
      ctx.rect(pillX, pillY, pillW, pillH);
    }
    ctx.fillStyle = 'rgba(24, 22, 19, 0.94)';
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = 'rgba(243, 237, 224, 0.14)';
      ctx.fillRect(pillX + 2, pillY + 1, pillW - 4, 1);
    }

    ctx.fillStyle = '#f3ede0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, pillY + pillH / 2 + 0.5);
  }
  ctx.restore();
}

/**
 * Overlays drawn above objects (hover, drag preview).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} map
 * @param {OverlayState} o
 */
export function drawOverlays(ctx, map, o) {
  if (o.preview) {
    const fill = o.preview.ok ? OVERLAY.valid : OVERLAY.invalid;
    const stroke = o.preview.ok ? OVERLAY.validStroke : OVERLAY.invalidStroke;
    for (const t of o.preview.tiles) tileDiamond(ctx, map, t.x, t.y, fill, stroke, 1);
  }
  if (o.hover && !(o.rtsEntityMode && !o.toolActive && !o.preview)) drawHighlightRing(ctx, map, o.hover.x, o.hover.y, { mode: 'hover' });
  if (o.mapPings && o.mapPings.length) drawMapPings(ctx, map, o.mapPings);
}

/**
 * Screen-space label (e.g. estimated cost) near a point.
 * @param {CanvasRenderingContext2D} ctx screen-space context (CSS px transform)
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @param {boolean} ok
 */
export function drawLabel(ctx, x, y, text, ok, viewW = undefined, viewH = undefined) {
  ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
  const tw = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * 7;
  const w = Math.ceil(tw + 16);
  const h = 22;
  const tr = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const dpr = tr && tr.a > 0 ? tr.a : 1;
  const vw = Number.isFinite(viewW) ? viewW : (ctx.canvas && ctx.canvas.width ? ctx.canvas.width / dpr : 0);
  const vh = Number.isFinite(viewH) ? viewH : (ctx.canvas && ctx.canvas.height ? ctx.canvas.height / dpr : 0);

  let px = x + 14;
  let py = y - 26;
  if (vw > 0) px = Math.max(8, Math.min(Math.max(8, vw - w - 8), px));
  if (vh > 0) py = Math.max(8, Math.min(Math.max(8, vh - h - 8), py));

  const statusCol = ok ? '#22c55e' : '#ef4444';
  if (typeof ctx.save === 'function') ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  ctx.fillStyle = 'rgba(24, 22, 19, 0.94)';
  ctx.strokeStyle = statusCol;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(px, py, w, h, 4);
  else ctx.rect(px, py, w, h);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.stroke();

  if (typeof ctx.fillRect === 'function') {
    // 1px top inner highlight
    ctx.fillStyle = 'rgba(243, 237, 224, 0.14)';
    ctx.fillRect(px + 2, py + 1, w - 4, 1);
    // Left status accent bar
    ctx.fillStyle = statusCol;
    ctx.fillRect(px + 1, py + 2, 3, h - 4);
  }

  ctx.fillStyle = '#f3ede0';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, px + 9, py + h / 2 + 0.5);
  if (typeof ctx.restore === 'function') ctx.restore();
}

/**
 * Floating text items (income popups) in world-screen coordinates.
 */
export class FloatingTexts {
  constructor() {
    /** @type {{wx:number,wy:number,text:string,color:string,age:number}[]} */
    this.items = [];
  }
  /**
   * @param {number} wx
   * @param {number} wy
   * @param {string} text
   * @param {string} color
   */
  add(wx, wy, text, color) {
    if (this.items.length > 40) this.items.shift();
    this.items.push({ wx, wy, text, color, age: 0 });
  }
  /**
   * Advance and draw in screen space (CSS px context, call after all world geometry so texts are never occluded).
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} dt seconds
   * @param {{x:number,y:number,zoom:number,viewW:number,viewH:number}} cam camera (same fields as Camera)
   * @param {boolean} [hidden] transparency 'text' class on: age the popups but draw nothing (OpenTTD TransparencyOption::Text)
   */
  draw(ctx, dt, cam, hidden = false) {
    if (!this.items.length) return;
    ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    const zoom = cam.zoom;
    let w = 0;
    for (const it of this.items) {
      it.age += dt;
      if (it.age >= 2.2) continue;
      const a = it.age < 1.6 ? 1 : 1 - (it.age - 1.6) / 0.6;
      const wy = it.wy - 30 - it.age * 22;
      const sx = (it.wx - cam.x) * zoom + cam.viewW / 2;
      const sy = (wy - cam.y) * zoom + cam.viewH / 2;
      this.items[w++] = it;
      if (hidden) continue;
      ctx.globalAlpha = a;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(it.text, sx, sy);
      ctx.fillStyle = it.color;
      ctx.fillText(it.text, sx, sy);
    }
    this.items.length = w;
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }
}
