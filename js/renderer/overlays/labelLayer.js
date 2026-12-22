/**
 * Town and station name signs (screen space, constant pixel size). Drawn after the world
 * and the floating texts; the hit list is rebuilt each frame so a click can open the matching window.
 * Object pool: no per-frame allocation beyond the reused hit records.
 */
import {
  loadLabelPrefs, formatTownPop, stationModeBadge, stationModePipColor,
  signRect, rectInView, rectsOverlap, stationSignsVisible, stationSignStyle,
  TOWN_POP_MIN_ZOOM, ENAMEL_PLAQUE,
} from '../core/labels.js';

const TOWN_FONT = '600 12px "Inter", system-ui, sans-serif';
const POP_FONT = '11px "JetBrains Mono", ui-monospace, monospace';
const STATION_FONT = '600 12px "Inter", system-ui, sans-serif';
const BADGE_FONT = '700 10px "JetBrains Mono", ui-monospace, monospace';
const SIGN_FONT = '500 11px "Inter", system-ui, sans-serif';

const PAD_X = 7, H = 20, RADIUS = 4;
/** Minimum gap (CSS px) kept between two drawn sign boxes. */
const LABEL_MARGIN = 3;
/** @type {Map<string, number>} measured text widths (bounded) */
const widthCache = new Map();

function textWidth(ctx, font, text) {
  const key = font + '|' + text;
  let w = widthCache.get(key);
  if (w === undefined) {
    ctx.font = font;
    w = ctx.measureText(text).width;
    if (widthCache.size > 2000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w;
}

/**
 * Trace a rounded plaque pill + centered 6x3px downward pointer notch as a single seamless closed path
 * so no horizontal border seam cuts across the notch base.
 */
function traceSeamlessPlaquePath(ctx, x, y, w, h, rad, hasQuad) {
  const r = Math.min(rad, w / 2, h / 2);
  const nx = x + w / 2;
  const ny = y + h;
  const notchHalf = Math.min(3, Math.max(0, w / 2 - r));

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  if (hasQuad) ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  else ctx.lineTo(x + w, y + r);

  ctx.lineTo(x + w, y + h - r);
  if (hasQuad) ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  else ctx.lineTo(x + w - r, y + h);

  // Seamless downward pointer notch along the bottom edge
  if (notchHalf > 0) {
    ctx.lineTo(nx + notchHalf, ny);
    ctx.lineTo(nx, ny + 3);
    ctx.lineTo(nx - notchHalf, ny);
  }

  ctx.lineTo(x + r, y + h);
  if (hasQuad) ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  else ctx.lineTo(x, y + h - r);

  ctx.lineTo(x, y + r);
  if (hasQuad) ctx.quadraticCurveTo(x, y, x + r, y);
  else ctx.lineTo(x + r, y);

  if (typeof ctx.closePath === 'function') ctx.closePath();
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
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const range = typeof cam.visibleTileRange === 'function' ? cam.visibleTileRange() : null;
  const vis = (x, y) => !range || (x >= range.x0 - 24 && x <= range.x1 + 24 && y >= range.y0 - 24 && y <= range.y1 + 24);
  const c = { x: 0, y: 0 };
  const center = (x, y) => (typeof renderer.tileCenterScreenInto === 'function'
    ? renderer.tileCenterScreenInto(x, y, c) : renderer.tileCenterScreen(x, y));

  const free = (r) => {
    // Floaters reserve space but should not become clickable map signs.
    if (renderer.resourceLabels?.some((pill) => rectsOverlap(r, pill, LABEL_MARGIN))) return false;
    for (let i = 0; i < hits.length; i++) {
      if (rectsOverlap(r, hits[i], LABEL_MARGIN)) return false;
    }
    return true;
  };

  const hasPath = typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function';
  const hasQuad = typeof ctx.quadraticCurveTo === 'function';
  const hasFillRect = typeof ctx.fillRect === 'function';

  /**
   * Draw one sign pill unless it is off-screen or collides with a higher-priority label.
   * Priority is the call order: towns first, then station badges, then map signs.
   */
  const place = (kind, id, wx, wy, opts) => {
    const {
      text, fill, textCol, border, lineWidth = 1,
      popText = null, accentCol = null, modeBadge = null, modePipCol = null,
    } = opts;
    const mainFont = kind === 'town' ? TOWN_FONT : kind === 'sign' ? SIGN_FONT : STATION_FONT;
    const nameW = textWidth(ctx, mainFont, text);
    const badgeW = modeBadge ? 15 : 0;
    const badgeGap = modeBadge ? 5 : 0;
    const popW = popText ? textWidth(ctx, POP_FONT, popText) + 10 : 0;
    const popGap = popText ? 6 : 0;
    const leftAccent = accentCol ? 3 : 0;
    const w = Math.ceil(PAD_X * 2 + leftAccent + badgeW + badgeGap + nameW + popGap + popW);

    const p = cam.worldToScreen(wx, wy);
    const r = signRect(p.x, p.y, w, H);
    if (!rectInView(r, cam.viewW, cam.viewH, 8)) return false;
    if (!free(r)) return false;

    // Soft drop shadow on unified plaque body + downward pointer notch
    ctx.shadowColor = 'rgba(0,0,0,0.46)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;

    if (hasPath) {
      traceSeamlessPlaquePath(ctx, r.x, r.y, r.w, r.h, RADIUS, hasQuad);
    } else {
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, RADIUS);
    }
    ctx.fillStyle = fill;
    ctx.fill();

    // Reset shadow before single continuous hairline stroke & inner details
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = border;
    ctx.stroke();

    if (hasPath && kind === 'sign') {
      // Small signpost tick below the notch
      const nx = r.x + r.w / 2;
      const ny = r.y + r.h;
      ctx.beginPath();
      ctx.moveTo(nx, ny + 3);
      ctx.lineTo(nx, ny + 6);
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    let cursorX = r.x + PAD_X;
    const midY = r.y + r.h / 2 + 0.5;

    if (kind === 'town' && accentCol && hasFillRect) {
      // 2.5px left accent bar (gold >= 2000, sky-blue < 2000)
      ctx.fillStyle = accentCol;
      ctx.fillRect(r.x + 1, r.y + 2, 2.5, r.h - 4);
      cursorX += leftAccent;
    }

    if (kind === 'station') {
      // Subtle warm 1px top inner specular highlight
      if (hasPath) {
        ctx.beginPath();
        ctx.moveTo(r.x + 3, r.y + 1);
        ctx.lineTo(r.x + r.w - 3, r.y + 1);
        ctx.strokeStyle = 'rgba(243,234,216,0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (modeBadge) {
        if (hasFillRect) {
          // Compact recessed mode pip tinted with the Railhead Dispatch v2 mode colour
          ctx.fillStyle = modePipCol || ENAMEL_PLAQUE.modePip.rail;
          ctx.fillRect(cursorX, r.y + 3, badgeW, r.h - 6);
        }
        ctx.font = BADGE_FONT;
        ctx.fillStyle = '#1e1b17';
        ctx.textAlign = 'center';
        ctx.fillText(modeBadge, cursorX + badgeW / 2, midY);
        ctx.textAlign = 'left';
        cursorX += badgeW + badgeGap;
      }
    }

    ctx.font = mainFont;
    ctx.fillStyle = textCol;
    ctx.fillText(text, cursorX, midY);

    if (kind === 'town' && popText) {
      const chipX = cursorX + nameW + popGap;
      if (hasFillRect) {
        // Recessed dark-well population chip
        ctx.fillStyle = ENAMEL_PLAQUE.popWell;
        ctx.fillRect(chipX, r.y + 2.5, popW, r.h - 5);
      }
      ctx.font = POP_FONT;
      ctx.fillStyle = ENAMEL_PLAQUE.popInk;
      ctx.fillText(popText, chipX + 5, midY);
    }

    hits.push({ kind, id, x: r.x, y: r.y, w: r.w, h: r.h });
    return true;
  };

  // Priority order: town names identify the place, station badges identify transit stops, and
  // map signs are player-authored landmarks.
  if (prefs.towns && Array.isArray(state.towns)) {
    const popOn = zoom >= TOWN_POP_MIN_ZOOM;
    for (const t of state.towns) {
      if (!vis(t.x, t.y)) continue;
      const p = center(t.x, t.y);
      const pop = t.population || 0;
      place('town', t.id, p.x, p.y, {
        text: t.name,
        fill: ENAMEL_PLAQUE.fill,
        textCol: ENAMEL_PLAQUE.titleInk,
        border: ENAMEL_PLAQUE.townBorder,
        lineWidth: 1,
        popText: popOn ? formatTownPop(pop) : null,
        accentCol: pop >= 2000 ? '#f59e0b' : '#38bdf8',
      });
    }
  }
  if (showStations && Array.isArray(state.stations)) {
    for (const st of state.stations) {
      const sx = st.signTile ? st.signTile.x : st.x;
      const sy = st.signTile ? st.signTile.y : st.y;
      if (!vis(sx, sy)) continue;
      const p = center(sx, sy);
      const sty = stationSignStyle(state, st);
      place('station', st.id, p.x, p.y, {
        text: st.name,
        fill: sty.fill,
        textCol: ENAMEL_PLAQUE.titleInk,
        border: sty.border,
        lineWidth: 1,
        modeBadge: stationModeBadge(st),
        modePipCol: stationModePipColor(st),
      });
    }
  }
  const signs = state.signs;
  if (prefs.signs !== false && signs && signs.length) {
    for (const sg of signs) {
      if (!vis(sg.x, sg.y)) continue;
      const p = center(sg.x, sg.y);
      place('sign', sg.id, p.x, p.y, {
        text: sg.text,
        fill: '#fef3c7',
        textCol: '#1c1917',
        border: '#b45309',
      });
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
