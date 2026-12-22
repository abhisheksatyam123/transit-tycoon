/**
 * Smart Building Placement Preview Renderer (render-only; never mutates state).
 * Renders translucent green/amber/red isometric tile diamonds, crisp outer footprint perimeter,
 * road-access indicator dots/arrows on road-adjacent tiles, and a compact world-space label pill.
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H, TILE_H } from '../core/iso.js';

const COLORS = {
  ideal: { fill: 'rgba(34,197,94,0.34)', stroke: '#22c55e', badge: '#22c55e' },
  fair: { fill: 'rgba(245,158,11,0.34)', stroke: '#f59e0b', badge: '#f59e0b' },
  invalid: { fill: 'rgba(239,68,68,0.38)', stroke: '#ef4444', badge: '#ef4444' },
};

/** Resolve visual palette key ('ideal' | 'fair' | 'invalid') from validity and suitability. */
function statusPalette(ok, suitability) {
  if (!ok) return COLORS.invalid;
  if (suitability === 'fair') return COLORS.fair;
  return COLORS.ideal;
}

/** Compute the 4 screen corners [N, E, S, W] of tile (x, y) at elevation h. */
function tileCornersScreen(x, y, h) {
  const c = tileToScreen(x, y, h);
  return {
    N: { x: c.x, y: c.y - HALF_H },
    E: { x: c.x + HALF_W, y: c.y },
    S: { x: c.x, y: c.y + HALF_H },
    W: { x: c.x - HALF_W, y: c.y },
    C: c,
  };
}

/** Check whether tile (nx, ny) on map contains a road. */
function hasRoadAt(map, nx, ny) {
  if (!map || !Array.isArray(map.tiles)) return false;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return false;
  const t = map.tiles[ny * map.width + nx];
  return !!(t && t.road);
}

/** Draw a glowing road-access dot + small directional arrow pointing from edge midpoint toward the road. */
function drawRoadIndicator(ctx, midX, midY, dirX, dirY) {
  const len = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / len;
  const uy = dirY / len;
  const px = -uy;
  const py = ux;

  // Dot on the shared edge
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(midX, midY, 4.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(midX, midY, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Small chevron/arrow pointing toward the road
  const tipX = midX + ux * 7;
  const tipY = midY + uy * 7;
  const baseX = midX + ux * 2.5;
  const baseY = midY + uy * 2.5;
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(baseX + px * 2.8, baseY + py * 2.8);
  ctx.lineTo(baseX - px * 2.8, baseY - py * 2.8);
  ctx.closePath();
  ctx.fill();
}

/** Format the world-space label pill text for the preview. */
export function formatPreviewLabel(preview, w, h) {
  const size = `${w}×${h}`;
  if (preview.ok === false) {
    const err = preview.error || preview.reason || 'Cannot build';
    return `${size} · ${err}`;
  }
  const parts = [size];
  if (preview.cost !== undefined && preview.cost !== null) {
    const num = Number(preview.cost);
    parts.push(Number.isFinite(num) ? `$${num.toLocaleString('en-US')}` : String(preview.cost));
  }
  const suit = preview.suitabilityLabel || preview.suitability || 'ideal';
  parts.push(String(suit));
  return parts.join(' · ');
}

/** Draw a compact rounded label pill centered at (cx, cy), clamped to the viewport when canvas bounds are known. */
export function drawLabelPill(ctx, cx, cy, text, accentColor, viewW = undefined, viewH = undefined) {
  ctx.font = '600 11px sans-serif';
  const measured = typeof ctx.measureText === 'function' ? ctx.measureText(text) : null;
  const tw = measured && Number.isFinite(measured.width) ? measured.width : text.length * 6.5;
  const padX = 10;
  const pillW = Math.ceil(tw + padX * 2);
  const pillH = 20;
  const tr = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const hasWorldTransform = !!(tr && (tr.a !== 1 || tr.b !== 0 || tr.c !== 0 || tr.d !== 1 || tr.e !== 0 || tr.f !== 0));
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
  const vw = Number.isFinite(viewW) ? viewW : (ctx.canvas && ctx.canvas.width ? ctx.canvas.width / (hasWorldTransform ? dpr : 1) : 0);
  const vh = Number.isFinite(viewH) ? viewH : (ctx.canvas && ctx.canvas.height ? ctx.canvas.height / (hasWorldTransform ? dpr : 1) : 0);

  let screenMode = false;
  let drawCx = cx;
  let drawCy = cy;
  if (hasWorldTransform && vw > 0 && vh > 0 && typeof ctx.setTransform === 'function') {
    drawCx = tr.a * cx + tr.c * cy + tr.e;
    drawCy = tr.b * cx + tr.d * cy + tr.f;
    drawCx /= dpr;
    drawCy /= dpr;
    screenMode = true;
  }

  let x = Math.round(drawCx - pillW / 2);
  let y = Math.round(drawCy - pillH / 2);
  if (vw > 0) x = Math.max(8, Math.min(Math.max(8, vw - pillW - 8), x));
  if (vh > 0) y = Math.max(8, Math.min(Math.max(8, vh - pillH - 8), y));
  const r = 6;

  if (typeof ctx.save === 'function') ctx.save();
  if (screenMode) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + pillW - r, y);
  ctx.lineTo(x + pillW, y + r);
  ctx.lineTo(x + pillW, y + pillH - r);
  ctx.lineTo(x + pillW - r, y + pillH);
  ctx.lineTo(x + r, y + pillH);
  ctx.lineTo(x, y + pillH - r);
  ctx.lineTo(x, y + r);
  ctx.closePath();

  ctx.fillStyle = 'rgba(15,23,42,0.88)';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  if (typeof ctx.fillRect === 'function') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(x + 1, y + 2, 3, pillH - 4);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pillW / 2 + 1, y + pillH / 2 + 0.5);
  if (typeof ctx.restore === 'function') ctx.restore();
}

/**
 * Render the smart building placement preview overlay.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights instance with tileH(x, y)
 * @param {{tiles:{x:number,y:number,ok?:boolean,suitability?:string,roadAccess?:boolean}[],ok:boolean,suitability?:'ideal'|'fair'|'poor'|string,w?:number,h?:number,cost?:number,error?:string,reason?:string}|null} preview
 */
export function drawPlacementPreview(ctx, game, heights, preview) {
  if (!ctx || !preview || !Array.isArray(preview.tiles) || !preview.tiles.length) return;

  const state = game && (game.state || game);
  const map = state && state.map;
  const W = map ? map.width : 0;
  const H = map ? map.height : 0;

  const hAt = (x, y) => {
    if (heights && typeof heights.tileH === 'function') return heights.tileH(x, y);
    if (map && Array.isArray(map.tiles) && x >= 0 && y >= 0 && x < W && y < H) {
      return map.tiles[y * W + x]?.height || 0;
    }
    return 0;
  };

  const overallOk = preview.ok !== false;
  const overallSuit = preview.suitability || (overallOk ? 'ideal' : 'invalid');
  const overallPal = statusPalette(overallOk, overallSuit);

  const tileSet = new Set();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let topCorner = null;

  ctx.save();

  // 0. Service/utility coverage radius preview diamond around hovered footprint
  const sr = preview.serviceRadius;
  if (sr && Number(sr.radius) > 0) {
    let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;
    for (const t of preview.tiles) {
      const tx = t.x | 0, ty = t.y | 0;
      if (tx < bMinX) bMinX = tx;
      if (tx > bMaxX) bMaxX = tx;
      if (ty < bMinY) bMinY = ty;
      if (ty > bMaxY) bMaxY = ty;
    }
    const cx = (bMinX + bMaxX) * 0.5;
    const cy = (bMinY + bMaxY) * 0.5;
    const elev = hAt(Math.round(cx), Math.round(cy));
    const R = Number(sr.radius);
    const color = sr.color || '#38bdf8';

    // Isometric diamond vertices spanning ±R tiles around footprint center
    const pN = tileToScreen(cx - R, cy - R, elev);
    const pE = tileToScreen(cx + R, cy - R, elev);
    const pS = tileToScreen(cx + R, cy + R, elev);
    const pW = tileToScreen(cx - R, cy + R, elev);

    ctx.beginPath();
    ctx.moveTo(pN.x, pN.y);
    ctx.lineTo(pE.x, pE.y);
    ctx.lineTo(pS.x, pS.y);
    ctx.lineTo(pW.x, pW.y);
    ctx.closePath();

    ctx.save();
    ctx.globalAlpha = 0.11;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.setLineDash([8, 5]);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(15,23,42,0.72)';
    ctx.lineWidth = 3.4;
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    if (sr.label) {
      drawLabelPill(ctx, pS.x, pS.y + 14, `${sr.label} · ${R}t`, color);
    }
  }

  // 1. Draw translucent isometric diamonds for each tile in preview.tiles
  for (const t of preview.tiles) {
    const x = t.x | 0;
    const y = t.y | 0;
    tileSet.add(`${x},${y}`);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    const elev = hAt(x, y);
    const c = tileCornersScreen(x, y, elev);
    if (!topCorner || c.N.y < topCorner.y) topCorner = c.N;

    const tileOk = overallOk && t.ok !== false;
    const pal = statusPalette(tileOk, t.suitability || overallSuit);

    ctx.beginPath();
    ctx.moveTo(c.N.x, c.N.y);
    ctx.lineTo(c.E.x, c.E.y);
    ctx.lineTo(c.S.x, c.S.y);
    ctx.lineTo(c.W.x, c.W.y);
    ctx.closePath();
    ctx.fillStyle = pal.fill;
    ctx.fill();
  }

  // 2. Draw crisp outer perimeter outline (dark halo + bright status border)
  const inFootprint = (x, y) => tileSet.has(`${x},${y}`);
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    for (const t of preview.tiles) {
      const x = t.x | 0;
      const y = t.y | 0;
      const c = tileCornersScreen(x, y, hAt(x, y));
      // +x shares E->S, +y shares S->W, -x shares W->N, -y shares N->E
      if (!inFootprint(x + 1, y)) { ctx.moveTo(c.E.x, c.E.y); ctx.lineTo(c.S.x, c.S.y); }
      if (!inFootprint(x, y + 1)) { ctx.moveTo(c.S.x, c.S.y); ctx.lineTo(c.W.x, c.W.y); }
      if (!inFootprint(x - 1, y)) { ctx.moveTo(c.W.x, c.W.y); ctx.lineTo(c.N.x, c.N.y); }
      if (!inFootprint(x, y - 1)) { ctx.moveTo(c.N.x, c.N.y); ctx.lineTo(c.E.x, c.E.y); }
    }
    ctx.strokeStyle = pass === 0 ? 'rgba(15,23,42,0.8)' : overallPal.stroke;
    ctx.lineWidth = pass === 0 ? 3.2 : 1.8;
    ctx.stroke();
  }

  // 3. Road-access indicator dot/arrow on tiles touching a road
  const dirs = [
    { dx: 1, dy: 0, edge: (c) => [(c.E.x + c.S.x) / 2, (c.E.y + c.S.y) / 2, HALF_W, HALF_H] },
    { dx: 0, dy: 1, edge: (c) => [(c.S.x + c.W.x) / 2, (c.S.y + c.W.y) / 2, -HALF_W, HALF_H] },
    { dx: -1, dy: 0, edge: (c) => [(c.W.x + c.N.x) / 2, (c.W.y + c.N.y) / 2, -HALF_W, -HALF_H] },
    { dx: 0, dy: -1, edge: (c) => [(c.N.x + c.E.x) / 2, (c.N.y + c.E.y) / 2, HALF_W, -HALF_H] },
  ];
  for (const t of preview.tiles) {
    const x = t.x | 0;
    const y = t.y | 0;
    const c = tileCornersScreen(x, y, hAt(x, y));
    let drewForTile = false;
    for (const d of dirs) {
      if (inFootprint(x + d.dx, y + d.dy)) continue;
      if (hasRoadAt(map, x + d.dx, y + d.dy)) {
        const [mx, my, vx, vy] = d.edge(c);
        drawRoadIndicator(ctx, mx, my, vx, vy);
        drewForTile = true;
      }
    }
    // Fallback if caller explicitly flagged t.roadAccess without map road neighbors
    if (!drewForTile && t.roadAccess === true) {
      const [mx, my, vx, vy] = dirs[0].edge(c);
      drawRoadIndicator(ctx, mx, my, vx, vy);
    }
  }

  // 4. Compact world-space label pill above the footprint
  const w = Math.max(1, preview.w || (maxX - minX + 1));
  const h = Math.max(1, preview.h || (maxY - minY + 1));
  const label = formatPreviewLabel(preview, w, h);
  const anchorX = topCorner ? topCorner.x : 0;
  const anchorY = (topCorner ? topCorner.y : 0) - Math.round(TILE_H * 0.65);
  drawLabelPill(ctx, anchorX, anchorY, label, overallPal.badge);

  ctx.restore();
}
