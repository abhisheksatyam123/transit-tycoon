/**
 * Town and station name signs (screen space, constant pixel size). Drawn after the world
 * and the floating texts; the hit list is rebuilt each frame so a click can open the matching window.
 * Object pool: no per-frame allocation beyond the reused hit records.
 */
import { loadLabelPrefs, townSignText, signRect, rectInView, rectsOverlap, stationSignsVisible, stationSignStyle, TOWN_POP_MIN_ZOOM } from '../labels.js';


const FONT = '600 12px "JetBrains Mono", ui-monospace, monospace';
const PAD_X = 6, H = 18, RADIUS = 4;
/** Minimum gap (CSS px) kept between two drawn sign boxes. */
const LABEL_MARGIN = 3;
/** @type {Map<string, number>} measured text widths (bounded) */
const widthCache = new Map();

function textWidth(ctx, text) {
  let w = widthCache.get(text);
  if (w === undefined) {
    w = ctx.measureText(text).width;
    if (widthCache.size > 2000) widthCache.clear();
    widthCache.set(text, w);
  }
  return w;
}

/**
 * Draw all visible signs and rebuild renderer.labelHits (screen rects, last drawn on top).
 * @param {CanvasRenderingContext2D} ctx context with the CSS-px transform set
 * @param {any} renderer
 * @param {{x:number,y:number,zoom:number,viewW:number,viewH:number,worldToScreen:Function}} cam
 */
export function drawLabels(ctx, renderer, cam) {
  const hits = renderer.labelHits || (renderer.labelHits = []);
  hits.length = 0;
  const prefs = loadLabelPrefs();
  const state = renderer.game.state;
  const zoom = cam.zoom;
  const showStations = prefs.stations && stationSignsVisible(zoom) && !renderer.showMetro;
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  // cull town/station/sign loops by the visible tile range before projecting positions
  const range = typeof cam.visibleTileRange === 'function' ? cam.visibleTileRange() : null;
  // generous margin: a long sign centred on a tile just outside the tile range can still reach the screen
  const vis = (x, y) => !range || (x >= range.x0 - 24 && x <= range.x1 + 24 && y >= range.y0 - 24 && y <= range.y1 + 24);
  const c = { x: 0, y: 0 };
  const center = (x, y) => (typeof renderer.tileCenterScreenInto === 'function'
    ? renderer.tileCenterScreenInto(x, y, c) : renderer.tileCenterScreen(x, y));
  /** True when `r` does not collide with any label already accepted this frame. */
  const free = (r) => {
    for (let i = 0; i < hits.length; i++) {
      if (rectsOverlap(r, hits[i], LABEL_MARGIN)) return false;
    }
    return true;
  };
  /**
   * Draw one sign unless it is off-screen or collides with a higher-priority label.
   * Priority is the call order: towns first, then map signs, then station badges.
   */
  const place = (kind, id, wx, wy, text, fill, textCol, border, lineWidth = 1) => {
    const p = cam.worldToScreen(wx, wy);
    const w = textWidth(ctx, text) + PAD_X * 2;
    const r = signRect(p.x, p.y, w, H);
    if (!rectInView(r, cam.viewW, cam.viewH, 8)) return false;
    if (!free(r)) return false;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, RADIUS);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.fillStyle = textCol;
    ctx.fillText(text, r.x + PAD_X, r.y + H / 2 + 0.5);
    hits.push({ kind, id, x: r.x, y: r.y, w: r.w, h: r.h });
    return true;
  };
  // Priority order: town names identify the place, map signs are player-authored, station badges
  // are the most numerous and therefore lowest priority. Lower-priority labels are skipped when
  // their box would overlap a label already placed this frame (deterministic, stable frame-to-frame).
  if (prefs.towns && Array.isArray(state.towns)) {
    const popOn = zoom >= TOWN_POP_MIN_ZOOM;
    for (const t of state.towns) {
      if (!vis(t.x, t.y)) continue;
      const p = center(t.x, t.y);
      place('town', t.id, p.x, p.y, townSignText(t.name, t.population, zoom), 'rgba(10,15,26,0.88)', '#f8fafc', popOn ? '#94a3b8' : '#64748b');
    }
  }
  // map signs (OpenTTD signs): player text labels, lazy state.signs (absent = none)
  const signs = state.signs;
  if (signs && signs.length) {
    for (const sg of signs) {
      if (!vis(sg.x, sg.y)) continue;
      const p = center(sg.x, sg.y);
      place('sign', sg.id, p.x, p.y, sg.text, '#fef3c7', '#1c1917', '#b45309');
    }
  }
  if (showStations && Array.isArray(state.stations)) {
    for (const st of state.stations) {
      const sx = st.signTile ? st.signTile.x : st.x;
      const sy = st.signTile ? st.signTile.y : st.y;
      if (!vis(sx, sy)) continue;
      const p = center(sx, sy);
      const sty = stationSignStyle(state, st);
      place('station', st.id, p.x, p.y, st.name, sty.fill, '#ffffff', sty.rival ? '#fde68a' : 'rgba(255,255,255,0.7)');
    }
  }
  ctx.textAlign = 'left';
}

/**
 * Topmost sign under a viewport point (CSS px), or null. Later hits are drawn on top, so scan backwards.
 * @returns {{kind:'town'|'station'|'sign'|'tileInfo', id:number|{x:number,y:number}}|null}
 */
export function labelAt(hits, px, py) {
  if (!hits) return null;
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) return { kind: h.kind, id: h.id };
  }
  return null;
}
