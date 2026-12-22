/**
 * Custom Architectural Style Renderer for Lively Industries & Diverse Homes.
 * Pure render-only Canvas2D module — no imports from js/ui/, never mutates state.
 *
 * Exports:
 *  - drawStyledBuilding(ctx, corners, meta, opts) -> boolean
 *  - SUPPORTED_BUILDING_STYLES
 */

/** Pixels of vertical extrusion per floor at visualScale = 1 (matches cityBuildings.js). */
const FLOOR_HEIGHT_PX = 9;

/** All 13 custom architectural styles supported by this renderer. */
export const SUPPORTED_BUILDING_STYLES = Object.freeze([
  'farm',
  'greenhouse',
  'factory_auto',
  'factory_food',
  'warehouse',
  'tech_fab',
  'workshop',
  'bakery',
  'villa',
  'duplex',
  'courtyard',
  'terraced',
  'sky_res',
  'mine_iron',
  'mine_bauxite',
  'mine_coal',
  'steel_mill',
  'smelter',
  'concrete_plant',
  'university',
  'research_lab',
  'tech_campus',
]);

/**
 * Adjust a hex color's brightness by delta (-1..+1). Falls back to input if non-hex.
 * @param {string} hex
 * @param {number} delta
 * @returns {string}
 */
function shadeHex(hex, delta) {
  if (typeof hex !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return hex || '#94a3b8';
  let h = hex.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  const adj = (c) => Math.max(0, Math.min(255, Math.round(c + 255 * delta)));
  const r = adj((n >> 16) & 255);
  const g = adj((n >> 8) & 255);
  const b = adj(n & 255);
  return `rgb(${r},${g},${b})`;
}

/** Normalize corners from either [N, E, S, W] array or { N, E, S, W } object. */
function normalizeCorners(corners) {
  if (!corners) return null;
  if (Array.isArray(corners) && corners.length >= 4) {
    const [N, E, S, W] = corners;
    if (!N || !E || !S || !W) return null;
    return { N, E, S, W };
  }
  if (corners.N && corners.E && corners.S && corners.W) {
    return { N: corners.N, E: corners.E, S: corners.S, W: corners.W };
  }
  return null;
}

/** Linear interpolation between two 2D screen points. */
function lerpPt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Bilinear interpolation inside footprint quad (u along N->E / w-axis, v along N->W / h-axis). */
function quadPt(fp, u, v, dy = 0) {
  const top = lerpPt(fp.N, fp.E, u);
  const bot = lerpPt(fp.W, fp.S, u);
  return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v - dy };
}

/** Extract an isometric sub-quad [u0..u1] x [v0..v1] elevated by dy pixels. */
function subQuad(fp, u0, v0, u1, v1, dy = 0) {
  return {
    N: quadPt(fp, u0, v0, dy),
    E: quadPt(fp, u1, v0, dy),
    S: quadPt(fp, u1, v1, dy),
    W: quadPt(fp, u0, v1, dy),
  };
}

/** Compute approximate pixel span of the footprint for proportional details. */
function footprintSpanPx(fp) {
  const wPx = Math.hypot(fp.E.x - fp.W.x, fp.E.y - fp.W.y);
  const hPx = Math.hypot(fp.S.x - fp.N.x, fp.S.y - fp.N.y);
  return { wPx, hPx, avg: (wPx + hPx) * 0.5 };
}

/** Draw a closed polygon from an array of {x,y} points. */
function fillStrokePoly(ctx, pts, fill, stroke = null, lineWidth = 1) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/** Draw a polyline or line segment. */
function strokeLine(ctx, a, b, stroke, lineWidth = 1) {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Draw an extruded isometric box over sub-footprint [u0..u1] x [v0..v1] from z0 to z1. */
function drawIsoBox(ctx, fp, u0, v0, u1, v1, z0, z1, wallColor, roofColor, strokeColor = null, lineWidth = 0.9) {
  const b = subQuad(fp, u0, v0, u1, v1, z0);
  const t = subQuad(fp, u0, v0, u1, v1, z1);
  const leftCol = shadeHex(wallColor, -0.18);
  const rightCol = shadeHex(wallColor, 0.06);
  const edge = strokeColor || shadeHex(wallColor, -0.34);

  fillStrokePoly(ctx, [b.W, b.S, t.S, t.W], leftCol, edge, lineWidth);
  fillStrokePoly(ctx, [b.S, b.E, t.E, t.S], rightCol, edge, lineWidth);
  const wallH = Math.abs(b.S.y - t.S.y);
  if (wallH >= 7 && (u1 - u0) >= 0.18 && (v1 - v0) >= 0.18) {
    const courseCol = shadeHex(wallColor, -0.25);
    const courses = Math.min(4, Math.max(2, Math.floor(wallH / 5)));
    for (let c = 0; c < courses; c++) {
      const vt = (c + 0.5) / courses;
      const a0 = ((c % 2) * 0.24) + 0.14;
      const a1 = Math.min(0.88, a0 + 0.28);
      strokeLine(ctx, lerpPt(lerpPt(b.W, t.W, vt), lerpPt(b.S, t.S, vt), a0), lerpPt(lerpPt(b.W, t.W, vt), lerpPt(b.S, t.S, vt), a1), courseCol, 0.5);
      strokeLine(ctx, lerpPt(lerpPt(b.S, t.S, vt), lerpPt(b.E, t.E, vt), a0), lerpPt(lerpPt(b.S, t.S, vt), lerpPt(b.E, t.E, vt), a1), courseCol, 0.5);
    }
  }
  if (roofColor) {
    fillStrokePoly(ctx, [t.N, t.E, t.S, t.W], roofColor, shadeHex(roofColor, -0.26), lineWidth);
    if ((u1 - u0) >= 0.25 && (v1 - v0) >= 0.25) {
      strokeLine(ctx, lerpPt(t.N, t.W, 0.5), lerpPt(t.E, t.S, 0.5), shadeHex(roofColor, -0.14), 0.55);
    }
  }
  return { base: b, top: t };
}

/** Draw an isometric recessed window grid with frames, sills, and sky glints on one facade quadrilateral. */
function drawFacadeWindows(ctx, botA, botB, topA, topB, cols, rows, windowColor, sillColor = '#e2e8f0') {
  if (cols <= 0 || rows <= 0) return;
  for (let r = 0; r < rows; r++) {
    const v0 = (r + 0.24) / (rows + 0.25);
    const v1 = (r + 0.78) / (rows + 0.25);
    for (let c = 0; c < cols; c++) {
      const u0 = (c + 0.22) / cols;
      const u1 = (c + 0.78) / cols;
      const b0 = lerpPt(botA, botB, u0);
      const b1 = lerpPt(botA, botB, u1);
      const t0 = lerpPt(topA, topB, u0);
      const t1 = lerpPt(topA, topB, u1);
      const p00 = lerpPt(b0, t0, v0);
      const p10 = lerpPt(b1, t1, v0);
      const p11 = lerpPt(b1, t1, v1);
      const p01 = lerpPt(b0, t0, v1);
      // Recessed window pane + dark frame
      ctx.fillStyle = windowColor;
      ctx.strokeStyle = 'rgba(15,23,42,0.40)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(p10.x, p10.y);
      ctx.lineTo(p11.x, p11.y);
      ctx.lineTo(p01.x, p01.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Sky glint highlight across upper-left corner
      const g10 = lerpPt(p00, p10, 0.52);
      const g01 = lerpPt(p00, p01, 0.52);
      ctx.fillStyle = 'rgba(224,242,254,0.34)';
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(g10.x, g10.y);
      ctx.lineTo(g01.x, g01.y);
      ctx.closePath();
      ctx.fill();
      // Projecting sill line
      strokeLine(ctx, p00, p10, sillColor, 0.75);
    }
  }
}

/** Draw an isometric ellipse as a 12-segment polygon (works in all Canvas2D mocks without ctx.ellipse). */
function ellipsePts(cx, cy, rx, ry, startAngle = 0, endAngle = Math.PI * 2, segs = 12) {
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + (endAngle - startAngle) * (i / segs);
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

/** Draw a 3D isometric cylinder (for silos & smokestacks). */
function drawCylinder(ctx, baseCenter, rx, height, bodyColor, topColor, strokeColor = null, domed = false) {
  const ry = Math.max(1.5, rx * 0.5);
  const cx = baseCenter.x;
  const by = baseCenter.y;
  const ty = by - height;
  const edge = strokeColor || shadeHex(bodyColor, -0.35);

  // Cylinder body silhouette (lower arc + vertical sides + upper arc)
  const lowerArc = ellipsePts(cx, by, rx, ry, 0, Math.PI, 8);
  const bodyPts = [
    { x: cx + rx, y: ty },
    ...lowerArc,
    { x: cx - rx, y: ty },
  ];
  fillStrokePoly(ctx, bodyPts, bodyColor, edge, 0.85);

  // Shaded left vertical band + bright highlight band for cylindrical depth
  const shadeW = rx * 0.55;
  ctx.fillStyle = shadeHex(bodyColor, -0.18);
  ctx.fillRect(cx - rx + 0.6, ty + ry * 0.2, shadeW, Math.max(1, height - ry * 0.1));
  ctx.fillStyle = shadeHex(bodyColor, 0.16);
  ctx.fillRect(cx + rx * 0.1, ty + ry * 0.2, rx * 0.32, Math.max(1, height - ry * 0.1));

  // Top cap or dome
  if (domed) {
    const domePts = [
      ...ellipsePts(cx, ty, rx, ry, 0, Math.PI, 8),
      ...ellipsePts(cx, ty, rx, rx * 0.72, Math.PI, Math.PI * 2, 8),
    ];
    fillStrokePoly(ctx, domePts, topColor || shadeHex(bodyColor, 0.12), edge, 0.85);
  } else {
    const capPts = ellipsePts(cx, ty, rx, ry, 0, Math.PI * 2, 12);
    fillStrokePoly(ctx, capPts, topColor || shadeHex(bodyColor, -0.12), edge, 0.8);
  }
  return { x: cx, y: ty };
}

/** Draw deterministic animated rising smoke/steam puffs driven by tick. */
function drawSmokePuffs(ctx, originX, originY, tick, seed = 0, count = 4, cfg = {}) {
  const t = Number.isFinite(Number(tick)) ? Number(tick) : 0;
  const speed = cfg.speed ?? 0.025;
  const riseH = cfg.riseH ?? 24;
  const driftX = cfg.driftX ?? 10;
  const baseR = cfg.baseR ?? 2.2;
  const growR = cfg.growR ?? 3.8;
  const rgb = cfg.rgb || '226,232,240';
  const maxAlpha = cfg.maxAlpha ?? 0.68;

  for (let i = 0; i < count; i++) {
    const raw = (t * speed + seed * 0.37 + i / count) % 1;
    const phase = raw < 0 ? raw + 1 : raw;
    const px = originX + phase * driftX + Math.sin(t * 0.09 + i * 1.9 + seed) * 1.8;
    const py = originY - 2.5 - phase * riseH;
    const r = baseR + phase * growR;
    const alpha = Math.max(0.1, (1 - phase) * maxAlpha);
    ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw a volumetric multi-cluster isometric tree at screen coordinate (x, y). */
function drawTinyTree(ctx, x, y, scale = 0.85) {
  const s = scale;
  ctx.fillStyle = 'rgba(15,23,42,0.20)';
  ctx.beginPath();
  ctx.arc(x + 1.5 * s, y + 0.3 * s, 3.9 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6b4423';
  ctx.fillRect(x - 0.9 * s, y - 4.8 * s, 1.8 * s, 4.8 * s);
  ctx.fillStyle = '#245928';
  ctx.beginPath();
  ctx.arc(x - 1.9 * s, y - 5.6 * s, 2.8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2f7033';
  ctx.beginPath();
  ctx.arc(x + 1.8 * s, y - 5.8 * s, 2.6 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3f8c43';
  ctx.beginPath();
  ctx.arc(x, y - 6.9 * s, 3.7 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5bb95e';
  ctx.beginPath();
  ctx.arc(x + 0.9 * s, y - 8.3 * s, 2.4 * s, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draw an isometric pitched-gable house/barn over [u0..u1] x [v0..v1].
 * ridgeAxis: 'u' (ridge runs along u-axis, gable faces SE/NW) or 'v' (ridge runs along v-axis, gable faces SW/NE).
 */
function drawPitchedHouse(ctx, fp, u0, v0, u1, v1, z0, wallH, ridgeH, ridgeAxis, wallColor, roofColor, strokeColor = null) {
  const b = subQuad(fp, u0, v0, u1, v1, z0);
  const e = subQuad(fp, u0, v0, u1, v1, z0 + wallH);
  const leftWall = shadeHex(wallColor, -0.18);
  const rightWall = shadeHex(wallColor, 0.06);
  const edge = strokeColor || shadeHex(wallColor, -0.35);
  const roofEdge = shadeHex(roofColor, -0.3);

  // Lower rectangular walls
  fillStrokePoly(ctx, [b.W, b.S, e.S, e.W], leftWall, edge, 0.9);
  fillStrokePoly(ctx, [b.S, b.E, e.E, e.S], rightWall, edge, 0.9);

  const zPeak = z0 + wallH + ridgeH;
  if (ridgeAxis === 'u') {
    const vMid = (v0 + v1) * 0.5;
    const pBack = quadPt(fp, u0, vMid, zPeak);
    const pFront = quadPt(fp, u1, vMid, zPeak);
    // Back roof slope (visible behind ridge)
    fillStrokePoly(ctx, [e.N, e.E, pFront, pBack], shadeHex(roofColor, 0.1), roofEdge, 0.85);
    // Front-right gable triangle (S -> E -> pFront)
    fillStrokePoly(ctx, [e.S, e.E, pFront], rightWall, edge, 0.85);
    // Front-left roof slope (W -> S -> pFront -> pBack) + shingle courses & ridge cap
    fillStrokePoly(ctx, [e.W, e.S, pFront, pBack], shadeHex(roofColor, -0.08), roofEdge, 0.95);
    const shCol = shadeHex(roofColor, -0.22);
    for (const f of [0.35, 0.68]) {
      strokeLine(ctx, lerpPt(e.W, pBack, f), lerpPt(e.S, pFront, f), shCol, 0.55);
    }
    strokeLine(ctx, pBack, pFront, shadeHex(roofColor, 0.16), 1.1);
    return { base: b, eave: e, peakA: pBack, peakB: pFront };
  }

  // ridgeAxis === 'v': ridge runs along v-axis
  const uMid = (u0 + u1) * 0.5;
  const pBack = quadPt(fp, uMid, v0, zPeak);
  const pFront = quadPt(fp, uMid, v1, zPeak);
  // Back-left slope
  fillStrokePoly(ctx, [e.N, e.W, pFront, pBack], shadeHex(roofColor, -0.12), roofEdge, 0.85);
  // Front-left gable triangle (W -> S -> pFront)
  fillStrokePoly(ctx, [e.W, e.S, pFront], leftWall, edge, 0.85);
  // Front-right roof slope (S -> E -> pBack -> pFront) + shingle courses & ridge cap
  fillStrokePoly(ctx, [e.S, e.E, pBack, pFront], shadeHex(roofColor, 0.08), roofEdge, 0.95);
  const shCol = shadeHex(roofColor, -0.16);
  for (const f of [0.35, 0.68]) {
    strokeLine(ctx, lerpPt(e.E, pBack, f), lerpPt(e.S, pFront, f), shCol, 0.55);
  }
  strokeLine(ctx, pBack, pFront, shadeHex(roofColor, 0.18), 1.1);
  return { base: b, eave: e, peakA: pBack, peakB: pFront };
}

/** Resolve vertical height in pixels from opts.baseH or meta.floors * visualScale. */
function resolveHeight(meta, opts, fallbackFloors = 2) {
  if (opts && Number.isFinite(Number(opts.baseH)) && Number(opts.baseH) > 0) {
    return Number(opts.baseH);
  }
  const floors = Number.isFinite(Number(meta?.floors)) && Number(meta.floors) > 0 ? Number(meta.floors) : fallbackFloors;
  const scale = Number.isFinite(Number(meta?.visualScale)) && Number(meta.visualScale) > 0 ? Number(meta.visualScale) : 1;
  return Math.max(10, Math.round(floors * FLOOR_HEIGHT_PX * scale));
}

/** Extract safe colors with fallbacks. */
function resolveColors(meta, defaults) {
  const c = (meta && meta.colors) || {};
  return {
    wall: c.wall || defaults.wall,
    roof: c.roof || defaults.roof,
    accent: c.accent || defaults.accent,
  };
}

// ============================================================================
// 1. FARM: Golden plowed crop furrows, fenced pasture, red barn, cylindrical grain silo
// ============================================================================
function drawStyleFarm(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 1.5);
  const span = footprintSpanPx(fp);

  // Outer dirt/earth border
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#9a7b4f', '#6e5635', 0.9);

  // Golden plowed crop field covering front/right region (v: 0.46..0.95)
  const crop = subQuad(fp, 0.06, 0.46, 0.94, 0.94);
  fillStrokePoly(ctx, [crop.N, crop.E, crop.S, crop.W], '#d9a441', '#9c7124', 0.75);
  const furrowCount = Math.max(4, Math.min(10, Math.round((meta?.w || 2) * 3)));
  for (let i = 0; i < furrowCount; i++) {
    const t0 = (i + 0.15) / furrowCount;
    const t1 = (i + 0.65) / furrowCount;
    const fPts = [
      quadPt(crop, 0.04, t0),
      quadPt(crop, 0.96, t0),
      quadPt(crop, 0.96, t1),
      quadPt(crop, 0.04, t1),
    ];
    fillStrokePoly(ctx, fPts, i % 2 === 0 ? '#eab308' : '#ca8a04');
  }

  // Fenced green pasture on back-right quadrant (u: 0.60..0.94, v: 0.06..0.44)
  const pasture = subQuad(fp, 0.60, 0.06, 0.94, 0.44);
  fillStrokePoly(ctx, [pasture.N, pasture.E, pasture.S, pasture.W], '#65a34e', '#4d7c3b', 0.75);
  // Wooden pasture fence perimeter
  const fenceH = 3.5;
  const fTop = subQuad(fp, 0.60, 0.06, 0.94, 0.44, fenceH);
  strokeLine(ctx, fTop.N, fTop.E, '#8c5a32', 1.1);
  strokeLine(ctx, fTop.E, fTop.S, '#8c5a32', 1.1);
  strokeLine(ctx, fTop.S, fTop.W, '#8c5a32', 1.1);
  strokeLine(ctx, fTop.W, fTop.N, '#8c5a32', 1.1);
  for (const corner of ['N', 'E', 'S', 'W']) {
    strokeLine(ctx, pasture[corner], fTop[corner], '#6b4222', 1.3);
  }

  // Classic red pitched-roof barn on back-left quadrant (u: 0.08..0.46, v: 0.08..0.44)
  const barnWallH = Math.max(8, Math.min(16, baseH * 0.65));
  const barnRidgeH = Math.max(5, barnWallH * 0.55);
  const barn = drawPitchedHouse(ctx, fp, 0.08, 0.08, 0.46, 0.44, 0, barnWallH, barnRidgeH, 'u', '#b91c1c', '#475569', '#7f1d1d');

  // White X-braced barn door on front-right gable face (S -> E)
  const d0 = lerpPt(barn.base.S, barn.base.E, 0.25);
  const d1 = lerpPt(barn.base.S, barn.base.E, 0.75);
  const dt0 = lerpPt(barn.eave.S, barn.eave.E, 0.25);
  const dt1 = lerpPt(barn.eave.S, barn.eave.E, 0.75);
  const doorTop0 = lerpPt(d0, dt0, 0.72);
  const doorTop1 = lerpPt(d1, dt1, 0.72);
  fillStrokePoly(ctx, [d0, d1, doorTop1, doorTop0], '#991b1b', '#f8fafc', 0.9);
  strokeLine(ctx, d0, doorTop1, '#f8fafc', 0.8);
  strokeLine(ctx, d1, doorTop0, '#f8fafc', 0.8);

  // Cylindrical silver/cream grain silo beside barn
  const siloBase = quadPt(fp, 0.53, 0.22, 0);
  const siloRx = Math.max(3.5, Math.min(7.5, span.avg * 0.065));
  const siloH = Math.max(14, barnWallH + barnRidgeH + 4);
  drawCylinder(ctx, siloBase, siloRx, siloH, '#e5e0d5', '#cbd5e1', '#64748b', true);
}

// ============================================================================
// 2. GREENHOUSE: Low masonry base, visible green crop rows inside, arched sky-blue glass roof ribs
// ============================================================================
function drawStyleGreenhouse(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 1.5);
  const colors = resolveColors(meta, { wall: '#c7b8a1', roof: '#7dd3fc', accent: '#22c55e' });

  // Gravel yard pad
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#b5ada0', '#78716c', 0.8);

  // Low masonry perimeter base
  const wallH = Math.max(4.5, Math.min(9, baseH * 0.35));
  const archH = Math.max(8, Math.min(18, baseH * 0.72));
  const u0 = 0.09, v0 = 0.12, u1 = 0.91, v1 = 0.88;
  drawIsoBox(ctx, fp, u0, v0, u1, v1, 0, wallH, colors.wall, '#7a6348', '#78716c', 0.85);

  // Visible lush green crop rows inside on the raised interior bed
  const rowCount = Math.max(3, Math.min(6, (meta?.h || 1) * 3));
  for (let r = 0; r < rowCount; r++) {
    const rv0 = v0 + 0.06 + (r / rowCount) * (v1 - v0 - 0.12);
    const rv1 = rv0 + (v1 - v0 - 0.12) / rowCount * 0.58;
    const rowPts = [
      quadPt(fp, u0 + 0.05, rv0, wallH + 0.5),
      quadPt(fp, u1 - 0.05, rv0, wallH + 0.5),
      quadPt(fp, u1 - 0.05, rv1, wallH + 0.5),
      quadPt(fp, u0 + 0.05, rv1, wallH + 0.5),
    ];
    fillStrokePoly(ctx, rowPts, r % 2 === 0 ? '#22c55e' : '#16a34a', '#15803d', 0.5);
  }

  // Translucent sky-blue arched glass roof shell
  const archSegs = 6;
  const archProfile = (uPos) => {
    const pts = [];
    for (let i = 0; i <= archSegs; i++) {
      const f = i / archSegs;
      const vPos = v0 + (v1 - v0) * f;
      const z = wallH + Math.sin(f * Math.PI) * archH;
      pts.push(quadPt(fp, uPos, vPos, z));
    }
    return pts;
  };

  const backArch = archProfile(u0);
  const frontArch = archProfile(u1);

  // Glass barrel vault panels (back-to-front strips)
  for (let i = 0; i < archSegs; i++) {
    const quad = [backArch[i], backArch[i + 1], frontArch[i + 1], frontArch[i]];
    const alpha = i >= archSegs / 2 ? '0.46' : '0.36';
    fillStrokePoly(ctx, quad, `rgba(125,211,252,${alpha})`, 'rgba(56,189,248,0.65)', 0.65);
  }

  // Front arched glass gable wall (at u = u1)
  fillStrokePoly(ctx, frontArch, 'rgba(186,230,253,0.48)', '#0284c7', 0.9);

  // Structural arched glass roof ribs along u-axis
  const ribCount = Math.max(3, Math.min(7, (meta?.w || 2) * 2 + 1));
  for (let r = 0; r < ribCount; r++) {
    const uPos = u0 + (u1 - u0) * (r / (ribCount - 1));
    const ribPts = archProfile(uPos);
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(ribPts[0].x, ribPts[0].y);
    for (let i = 1; i < ribPts.length; i++) ctx.lineTo(ribPts[i].x, ribPts[i].y);
    ctx.stroke();
  }
  // Top ridge purlin
  strokeLine(ctx, quadPt(fp, u0, (v0 + v1) * 0.5, wallH + archH), quadPt(fp, u1, (v0 + v1) * 0.5, wallH + archH), '#f0f9ff', 1.1);
}

// ============================================================================
// 3. FACTORY_AUTO: Sawtooth skylight roof ridges, dual tall smokestacks + smoke, parked cars
// ============================================================================
function drawStyleFactoryAuto(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 2.5);
  const colors = resolveColors(meta, { wall: '#94a3b8', roof: '#475569', accent: '#38bdf8' });
  const span = footprintSpanPx(fp);
  const tick = opts?.tick || 0;

  // Concrete industrial yard pad
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#7c8591', '#475569', 0.9);

  // Main wide industrial hall occupying u: 0.06..0.72, v: 0.10..0.90
  const hallH = Math.max(12, Math.min(24, baseH * 0.78));
  const u0 = 0.06, v0 = 0.10, u1 = 0.72, v1 = 0.90;
  const hall = drawIsoBox(ctx, fp, u0, v0, u1, v1, 0, hallH, colors.wall, null, '#334155', 0.95);

  // Factory clerestory windows on front-left facade
  drawFacadeWindows(ctx, hall.base.W, hall.base.S, hall.top.W, hall.top.S, 4, 2, '#1e293b');

  // Sawtooth skylight roof ridges (3 bays along u-axis)
  const bays = 3;
  const sawH = Math.max(5, Math.min(9, hallH * 0.38));
  for (let i = 0; i < bays; i++) {
    const bu0 = u0 + ((u1 - u0) * i) / bays;
    const bu1 = u0 + ((u1 - u0) * (i + 1)) / bays;
    const peakU = bu0 + (bu1 - bu0) * 0.28;
    const pN = quadPt(fp, peakU, v0, hallH + sawH);
    const pW = quadPt(fp, peakU, v1, hallH + sawH);
    const bN0 = quadPt(fp, bu0, v0, hallH);
    const bW0 = quadPt(fp, bu0, v1, hallH);
    const bN1 = quadPt(fp, bu1, v0, hallH);
    const bW1 = quadPt(fp, bu1, v1, hallH);

    // Sloped metal roof back
    fillStrokePoly(ctx, [pN, bN1, bW1, pW], shadeHex(colors.roof, -0.05), '#334155', 0.8);
    // Steep skylight glass face
    fillStrokePoly(ctx, [bN0, pN, pW, bW0], '#7dd3fc', '#0284c7', 0.75);
    // Front sawtooth gable triangle on SW face (v = v1)
    fillStrokePoly(ctx, [bW0, bW1, pW], shadeHex(colors.wall, -0.18), '#334155', 0.75);
  }

  // Dual tall smokestacks at back corner with animated rising smoke puffs
  const stackRx = Math.max(2.2, Math.min(4.2, span.avg * 0.032));
  const stackH = hallH + sawH + 14;
  const stack1Base = quadPt(fp, 0.16, 0.16, 0);
  const stack2Base = quadPt(fp, 0.30, 0.16, 0);
  const top1 = drawCylinder(ctx, stack1Base, stackRx, stackH, '#64748b', '#1e293b', '#334155', false);
  const top2 = drawCylinder(ctx, stack2Base, stackRx, stackH - 2, '#64748b', '#1e293b', '#334155', false);
  // Red/white safety stripes near stack tops
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(top1.x - stackRx + 0.4, top1.y + 2, stackRx * 2 - 0.8, 2.5);
  ctx.fillRect(top2.x - stackRx + 0.4, top2.y + 2, stackRx * 2 - 0.8, 2.5);

  drawSmokePuffs(ctx, top1.x, top1.y, tick, 0.1, 4, { riseH: 22, driftX: 11, rgb: '203,213,225', maxAlpha: 0.72 });
  drawSmokePuffs(ctx, top2.x, top2.y, tick, 0.55, 4, { riseH: 20, driftX: 10, rgb: '203,213,225', maxAlpha: 0.68 });

  // Side staging lane with colorful parked car silhouettes (u: 0.75..0.95, v: 0.12..0.88)
  const lane = subQuad(fp, 0.75, 0.12, 0.95, 0.88);
  fillStrokePoly(ctx, [lane.N, lane.E, lane.S, lane.W], '#475569', '#334155', 0.7);
  const carColors = ['#ef4444', '#3b82f6', '#facc15', '#f8fafc'];
  for (let i = 0; i < carColors.length; i++) {
    const cv0 = 0.16 + i * 0.175;
    const cv1 = cv0 + 0.12;
    drawIsoBox(ctx, fp, 0.79, cv0, 0.92, cv1, 0, 2.8, carColors[i], shadeHex(carColors[i], 0.14), '#1e293b', 0.6);
    // Tiny dark car windshield cabin
    drawIsoBox(ctx, fp, 0.82, cv0 + 0.02, 0.89, cv1 - 0.02, 2.8, 4.4, '#1e293b', '#38bdf8', '#0f172a', 0.5);
  }
}

// ============================================================================
// 4. FACTORY_FOOD: Clean white/cream plant, twin stainless silos, blue refrigerated bays, gentle steam
// ============================================================================
function drawStyleFactoryFood(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 2);
  const span = footprintSpanPx(fp);
  const tick = opts?.tick || 0;

  // Clean concrete apron
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#cbd5e1', '#64748b', 0.85);

  // Main clean white/cream processing plant (u: 0.08..0.68, v: 0.10..0.88)
  const plantH = Math.max(12, Math.min(22, baseH * 0.78));
  const plant = drawIsoBox(ctx, fp, 0.08, 0.10, 0.68, 0.88, 0, plantH, '#f8fafc', '#e2e8f0', '#64748b', 0.9);

  // Hygienic blue trim band near roofline
  const trimBot = subQuad(fp, 0.08, 0.10, 0.68, 0.88, plantH - 2.6);
  fillStrokePoly(ctx, [trimBot.W, trimBot.S, plant.top.S, plant.top.W], '#0284c7');
  fillStrokePoly(ctx, [trimBot.S, trimBot.E, plant.top.E, plant.top.S], '#0ea5e9');

  // Blue refrigerated loading bay doors along SW-facing front wall (W -> S)
  const bayCount = 3;
  for (let i = 0; i < bayCount; i++) {
    const t0 = 0.12 + i * 0.28;
    const t1 = t0 + 0.20;
    const b0 = lerpPt(plant.base.W, plant.base.S, t0);
    const b1 = lerpPt(plant.base.W, plant.base.S, t1);
    const top0 = lerpPt(b0, lerpPt(plant.top.W, plant.top.S, t0), 0.55);
    const top1 = lerpPt(b1, lerpPt(plant.top.W, plant.top.S, t1), 0.55);
    fillStrokePoly(ctx, [b0, b1, top1, top0], '#0369a1', '#0f172a', 0.8);
    // Bright blue insulated seal strip
    strokeLine(ctx, top0, top1, '#38bdf8', 1.2);
  }

  // Twin cylindrical stainless-steel silos on right side
  const siloRx = Math.max(3.6, Math.min(7, span.avg * 0.06));
  const siloH = plantH + 7;
  const s1 = quadPt(fp, 0.80, 0.26, 0);
  const s2 = quadPt(fp, 0.80, 0.56, 0);
  drawCylinder(ctx, s1, siloRx, siloH, '#cbd5e1', '#f1f5f9', '#475569', true);
  drawCylinder(ctx, s2, siloRx, siloH, '#cbd5e1', '#f1f5f9', '#475569', true);

  // Small stainless rooftop vent emitting gentle white steam puffs
  const ventBase = quadPt(fp, 0.34, 0.34, plantH);
  const ventTop = drawCylinder(ctx, ventBase, Math.max(1.8, siloRx * 0.45), 6, '#94a3b8', '#e2e8f0', '#475569', false);
  drawSmokePuffs(ctx, ventTop.x, ventTop.y, tick, 0.25, 3, {
    speed: 0.02,
    riseH: 15,
    driftX: 6,
    baseR: 1.8,
    growR: 2.8,
    rgb: '248,250,252',
    maxAlpha: 0.62,
  });
}

// ============================================================================
// 5. WAREHOUSE: Corrugated logistics depot, wide flat roof, skylights, dark truck loading docks
// ============================================================================
function drawStyleWarehouse(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 2);
  const colors = resolveColors(meta, { wall: '#a8a29e', roof: '#64748b', accent: '#f59e0b' });

  // Concrete truck apron
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#6b7280', '#374151', 0.85);

  // Wide low-slung depot box
  const depotH = Math.max(10, Math.min(18, baseH * 0.68));
  const box = drawIsoBox(ctx, fp, 0.07, 0.08, 0.93, 0.84, 0, depotH, colors.wall, colors.roof, '#334155', 0.95);

  // Corrugated vertical ribs on SE wall (S -> E)
  const ribs = 7;
  for (let i = 1; i < ribs; i++) {
    const t = i / ribs;
    strokeLine(ctx, lerpPt(box.base.S, box.base.E, t), lerpPt(box.top.S, box.top.E, t), shadeHex(colors.wall, -0.22), 0.65);
  }

  // Row of dark truck loading docks along SW front wall (W -> S)
  const dockCount = Math.max(3, Math.min(6, (meta?.w || 2) * 2));
  for (let i = 0; i < dockCount; i++) {
    const t0 = (i + 0.16) / dockCount;
    const t1 = (i + 0.82) / dockCount;
    const b0 = lerpPt(box.base.W, box.base.S, t0);
    const b1 = lerpPt(box.base.W, box.base.S, t1);
    const top0 = lerpPt(b0, lerpPt(box.top.W, box.top.S, t0), 0.56);
    const top1 = lerpPt(b1, lerpPt(box.top.W, box.top.S, t1), 0.56);
    fillStrokePoly(ctx, [b0, b1, top1, top0], '#0f172a', '#334155', 0.7);
    // Yellow dock safety stripe above bay
    strokeLine(ctx, top0, top1, colors.accent || '#f59e0b', 1.2);
  }

  // Rooftop skylights across the wide flat roof
  const skyCols = 3;
  const skyRows = 2;
  for (let r = 0; r < skyRows; r++) {
    for (let c = 0; c < skyCols; c++) {
      const su0 = 0.16 + c * 0.24;
      const su1 = su0 + 0.16;
      const sv0 = 0.20 + r * 0.32;
      const sv1 = sv0 + 0.18;
      const sq = subQuad(fp, su0, sv0, su1, sv1, depotH + 0.6);
      fillStrokePoly(ctx, [sq.N, sq.E, sq.S, sq.W], '#bae6fd', '#334155', 0.65);
    }
  }
}

// ============================================================================
// 6. TECH_FAB: Sleek teal/blue glass cleanroom complex, rooftop solar arrays, white cooling units
// ============================================================================
function drawStyleTechFab(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 3);
  const colors = resolveColors(meta, { wall: '#0f766e', roof: '#e2e8f0', accent: '#38bdf8' });

  // Modern architectural stone plaza pad
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#cbd5e1', '#64748b', 0.85);

  // Main sleek teal/blue glass cleanroom block
  const fabH = Math.max(14, Math.min(28, baseH * 0.85));
  const box = drawIsoBox(ctx, fp, 0.08, 0.08, 0.92, 0.92, 0, fabH, colors.wall, colors.roof, '#0f172a', 0.95);

  // Bright cyan horizontal glass ribbon bands on both visible facades
  const bands = Math.max(2, Math.min(4, Math.round(fabH / 6)));
  drawFacadeWindows(ctx, box.base.W, box.base.S, box.top.W, box.top.S, 5, bands, '#22d3ee');
  drawFacadeWindows(ctx, box.base.S, box.base.E, box.top.S, box.top.E, 5, bands, '#67e8f9');

  // Rooftop solar panel arrays on back-left half (u: 0.14..0.52, v: 0.16..0.82)
  const panelRows = 3;
  for (let r = 0; r < panelRows; r++) {
    const pv0 = 0.16 + r * 0.22;
    const pv1 = pv0 + 0.15;
    const pBack = subQuad(fp, 0.14, pv0, 0.52, pv1, fabH + 2.4);
    const pFront = subQuad(fp, 0.14, pv0, 0.52, pv1, fabH + 0.6);
    fillStrokePoly(ctx, [pBack.N, pBack.E, pFront.S, pFront.W], '#1e3a8a', '#93c5fd', 0.7);
    // Solar cell divider lines
    strokeLine(ctx, lerpPt(pBack.N, pBack.E, 0.5), lerpPt(pFront.W, pFront.S, 0.5), '#60a5fa', 0.6);
  }

  // White cleanroom cooling / HVAC units on right half of roof
  drawIsoBox(ctx, fp, 0.60, 0.18, 0.82, 0.44, fabH, fabH + 4.8, '#f8fafc', '#ffffff', '#64748b', 0.75);
  drawIsoBox(ctx, fp, 0.60, 0.52, 0.82, 0.78, fabH, fabH + 4.8, '#f8fafc', '#ffffff', '#64748b', 0.75);
  // Dark cooling fan circles on top of cooling units
  const f1 = quadPt(fp, 0.71, 0.31, fabH + 4.9);
  const f2 = quadPt(fp, 0.71, 0.65, fabH + 4.9);
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(f1.x, f1.y, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(f2.x, f2.y, 2.2, 0, Math.PI * 2);
  ctx.fill();
}

// ============================================================================
// 7. WORKSHOP: Compact 1x1 street-level garage with dark open garage bay & roof vents
// ============================================================================
function drawStyleWorkshop(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 1.5);
  const colors = resolveColors(meta, { wall: '#a38970', roof: '#52525b', accent: '#f59e0b' });

  // Paved shop apron
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#78716c', '#44403c', 0.8);

  const shopH = Math.max(10, Math.min(16, baseH * 0.85));
  const box = drawIsoBox(ctx, fp, 0.10, 0.10, 0.90, 0.90, 0, shopH, colors.wall, colors.roof, '#27272a', 0.9);

  // Wide dark open garage bay on SW front facade (W -> S)
  const b0 = lerpPt(box.base.W, box.base.S, 0.16);
  const b1 = lerpPt(box.base.W, box.base.S, 0.84);
  const t0 = lerpPt(b0, lerpPt(box.top.W, box.top.S, 0.16), 0.70);
  const t1 = lerpPt(b1, lerpPt(box.top.W, box.top.S, 0.84), 0.70);
  fillStrokePoly(ctx, [b0, b1, t1, t0], '#0f172a', colors.accent || '#f59e0b', 1.0);
  // Partially raised roll-up shutter at top of bay
  const s0 = lerpPt(t0, b0, 0.25);
  const s1 = lerpPt(t1, b1, 0.25);
  fillStrokePoly(ctx, [t0, t1, s1, s0], '#475569', '#1e293b', 0.6);

  // Side window on SE wall
  drawFacadeWindows(ctx, box.base.S, box.base.E, box.top.S, box.top.E, 2, 1, '#93c5fd');

  // Twin metallic roof vents
  drawCylinder(ctx, quadPt(fp, 0.34, 0.38, shopH), 2.3, 3.6, '#94a3b8', '#e2e8f0', '#334155', false);
  drawCylinder(ctx, quadPt(fp, 0.62, 0.56, shopH), 2.1, 3.2, '#94a3b8', '#e2e8f0', '#334155', false);
}

// ============================================================================
// 8. BAKERY: Compact 1x1 shop with striped warm terracotta awning & tiny chimney puff
// ============================================================================
function drawStyleBakery(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 1.5);
  const colors = resolveColors(meta, { wall: '#f3e5d0', roof: '#9a4a35', accent: '#ea580c' });
  const tick = opts?.tick || 0;

  // Cobblestone sidewalk pad
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#a8a29e', '#57534e', 0.8);

  const shopH = Math.max(10, Math.min(16, baseH * 0.85));
  const box = drawIsoBox(ctx, fp, 0.12, 0.12, 0.88, 0.88, 0, shopH, colors.wall, colors.roof, '#5c3a28', 0.9);

  // Warm glowing display window on SW front wall
  drawFacadeWindows(ctx, box.base.W, box.base.S, box.top.W, box.top.S, 2, 1, '#fde68a');
  // Side door/window on SE wall
  drawFacadeWindows(ctx, box.base.S, box.base.E, box.top.S, box.top.E, 1, 1, '#fed7aa');

  // Striped warm terracotta & cream storefront awning projecting from SW wall (v = 0.88 -> 0.99)
  const stripes = 6;
  const awningTopZ = shopH * 0.68;
  const awningBotZ = shopH * 0.48;
  for (let i = 0; i < stripes; i++) {
    const au0 = 0.14 + (0.72 * i) / stripes;
    const au1 = 0.14 + (0.72 * (i + 1)) / stripes;
    const pts = [
      quadPt(fp, au0, 0.88, awningTopZ),
      quadPt(fp, au1, 0.88, awningTopZ),
      quadPt(fp, au1, 0.99, awningBotZ),
      quadPt(fp, au0, 0.99, awningBotZ),
    ];
    fillStrokePoly(ctx, pts, i % 2 === 0 ? '#c2410c' : '#fef3c7', '#7c2d12', 0.55);
  }

  // Tiny brick chimney + gentle warm baking puff
  const chim = drawIsoBox(ctx, fp, 0.24, 0.24, 0.38, 0.38, shopH, shopH + 5.5, '#9a3412', '#451a03', '#431407', 0.7);
  const chimCenter = lerpPt(chim.top.N, chim.top.S, 0.5);
  drawSmokePuffs(ctx, chimCenter.x, chimCenter.y, tick, 0.4, 3, {
    speed: 0.024,
    riseH: 13,
    driftX: 5,
    baseR: 1.4,
    growR: 2.2,
    rgb: '254,243,199',
    maxAlpha: 0.65,
  });
}

// ============================================================================
// 9. VILLA: Single pitched gable roof home with green lawn border
// ============================================================================
function drawStyleVilla(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 1.5);
  const colors = resolveColors(meta, { wall: '#f1e4d1', roof: '#b4533c', accent: '#38bdf8' });

  // Lush green lawn border across the lot
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#5fa84c', '#3d7a32', 0.9);

  // Stone front walkway leading to the front door
  const walk = [
    quadPt(fp, 0.44, 0.78),
    quadPt(fp, 0.56, 0.78),
    quadPt(fp, 0.56, 0.98),
    quadPt(fp, 0.44, 0.98),
  ];
  fillStrokePoly(ctx, walk, '#d6d3d1');

  // Single pitched gable house inset inside the lawn
  const wallH = Math.max(8, Math.min(15, baseH * 0.65));
  const ridgeH = Math.max(5, wallH * 0.55);
  const house = drawPitchedHouse(ctx, fp, 0.18, 0.18, 0.82, 0.80, 0, wallH, ridgeH, 'u', colors.wall, colors.roof);

  // Cozy windows & front door
  drawFacadeWindows(ctx, house.base.W, house.base.S, house.eave.W, house.eave.S, 2, 1, colors.accent);
  drawFacadeWindows(ctx, house.base.S, house.base.E, house.eave.S, house.eave.E, 2, 1, colors.accent);

  // Small garden shrub in front corner of lawn
  const bush = quadPt(fp, 0.84, 0.86, 0);
  drawTinyTree(ctx, bush.x, bush.y, 0.55);
}

// ============================================================================
// 10. DUPLEX: Twin side-by-side pitched gables on a shared lot
// ============================================================================
function drawStyleDuplex(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 2);
  const colors = resolveColors(meta, { wall: '#e7d8c5', roof: '#7c4a3a', accent: '#60a5fa' });

  // Lawn border
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#65a34e', '#3f7634', 0.85);

  const wallH = Math.max(9, Math.min(16, baseH * 0.65));
  const ridgeH = Math.max(5, wallH * 0.52);

  // Back/left unit (u: 0.10..0.50, v: 0.14..0.86) and right unit (u: 0.50..0.90, v: 0.14..0.86)
  // Ridge runs along 'v' so twin side-by-side gables face the SW street front!
  const unitA = drawPitchedHouse(ctx, fp, 0.10, 0.14, 0.50, 0.86, 0, wallH, ridgeH, 'v', colors.wall, colors.roof);
  const unitB = drawPitchedHouse(
    ctx,
    fp,
    0.50,
    0.14,
    0.90,
    0.86,
    0,
    wallH,
    ridgeH,
    'v',
    shadeHex(colors.wall, -0.05),
    shadeHex(colors.roof, -0.06),
  );

  // Windows on each twin unit
  drawFacadeWindows(ctx, unitA.base.W, unitA.base.S, unitA.eave.W, unitA.eave.S, 2, 1, colors.accent);
  drawFacadeWindows(ctx, unitB.base.W, unitB.base.S, unitB.eave.W, unitB.eave.S, 2, 1, colors.accent);
  drawFacadeWindows(ctx, unitB.base.S, unitB.base.E, unitB.eave.S, unitB.eave.E, 2, 1, colors.accent);
}

// ============================================================================
// 11. COURTYARD: U-shaped / perimeter multi-story block framing a bright green inner courtyard with tiny trees
// ============================================================================
function drawStyleCourtyard(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 4);
  const colors = resolveColors(meta, { wall: '#dfd3c3', roof: '#64748b', accent: '#38bdf8' });

  // Outer sidewalk pad
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#94a3b8', '#475569', 0.85);

  // Bright green inner courtyard lawn visible inside the U-shaped perimeter
  const lawn = subQuad(fp, 0.24, 0.24, 0.90, 0.90);
  fillStrokePoly(ctx, [lawn.N, lawn.E, lawn.S, lawn.W], '#4ade80', '#16a34a', 0.75);

  const blockH = Math.max(16, Math.min(34, baseH * 0.88));
  const winRows = Math.max(2, Math.min(5, Math.round(blockH / 7)));

  // Back wings first (painter's order: smallest u+v first)
  // 1. North-East back wing (u: 0.08..0.92, v: 0.08..0.32)
  const wingNE = drawIsoBox(ctx, fp, 0.08, 0.08, 0.92, 0.32, 0, blockH, colors.wall, colors.roof);
  drawFacadeWindows(ctx, wingNE.base.W, wingNE.base.S, wingNE.top.W, wingNE.top.S, 4, winRows, colors.accent);
  drawFacadeWindows(ctx, wingNE.base.S, wingNE.base.E, wingNE.top.S, wingNE.top.E, 2, winRows, colors.accent);

  // 2. North-West left wing (u: 0.08..0.32, v: 0.32..0.92)
  const wingNW = drawIsoBox(ctx, fp, 0.08, 0.32, 0.32, 0.92, 0, blockH, colors.wall, colors.roof);
  drawFacadeWindows(ctx, wingNW.base.W, wingNW.base.S, wingNW.top.W, wingNW.top.S, 2, winRows, colors.accent);
  drawFacadeWindows(ctx, wingNW.base.S, wingNW.base.E, wingNW.top.S, wingNW.top.E, 3, winRows, colors.accent);

  // 3. Courtyard tiny trees (in front of back wings, inside the green court)
  const t1 = quadPt(fp, 0.48, 0.48);
  const t2 = quadPt(fp, 0.62, 0.56);
  const t3 = quadPt(fp, 0.48, 0.70);
  drawTinyTree(ctx, t1.x, t1.y, 0.72);
  drawTinyTree(ctx, t2.x, t2.y, 0.68);
  drawTinyTree(ctx, t3.x, t3.y, 0.75);

  // 4. South-East wing (u: 0.68..0.92, v: 0.32..0.84) completing the U-shape while keeping the courtyard open toward S
  const wingSE = drawIsoBox(ctx, fp, 0.68, 0.32, 0.92, 0.84, 0, blockH * 0.92, colors.wall, colors.roof);
  drawFacadeWindows(ctx, wingSE.base.W, wingSE.base.S, wingSE.top.W, wingSE.top.S, 2, winRows, colors.accent);
  drawFacadeWindows(ctx, wingSE.base.S, wingSE.base.E, wingSE.top.S, wingSE.top.E, 3, winRows, colors.accent);
}

// ============================================================================
// 12. TERRACED: Stepped modern condo tiers with green balcony strips
// ============================================================================
function drawStyleTerraced(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 5);
  const colors = resolveColors(meta, { wall: '#e2e8f0', roof: '#475569', accent: '#38bdf8' });

  // Sidewalk pad
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#94a3b8', '#64748b', 0.85);

  const totalH = Math.max(20, Math.min(48, baseH));
  const tiers = [
    { u0: 0.08, v0: 0.08, u1: 0.92, v1: 0.92, z0: 0, z1: totalH * 0.40, cols: 4, rows: 2 },
    { u0: 0.17, v0: 0.17, u1: 0.83, v1: 0.83, z0: totalH * 0.40, z1: totalH * 0.74, cols: 3, rows: 2 },
    { u0: 0.28, v0: 0.28, u1: 0.72, v1: 0.72, z0: totalH * 0.74, z1: totalH, cols: 2, rows: 1 },
  ];

  for (let i = 0; i < tiers.length; i++) {
    const tr = tiers[i];
    const isTop = i === tiers.length - 1;
    // Lower/mid tier roofs feature lush green balcony/terrace strips around the next stepped tier
    const roofCol = isTop ? colors.roof : '#22c55e';
    const box = drawIsoBox(ctx, fp, tr.u0, tr.v0, tr.u1, tr.v1, tr.z0, tr.z1, colors.wall, roofCol, '#334155', 0.9);
    drawFacadeWindows(ctx, box.base.W, box.base.S, box.top.W, box.top.S, tr.cols, tr.rows, shadeHex(colors.accent, -0.1));
    drawFacadeWindows(ctx, box.base.S, box.base.E, box.top.S, box.top.E, tr.cols, tr.rows, colors.accent);

    // Green planter railing strip along exposed front terrace edge
    if (!isTop) {
      const stripBot = subQuad(fp, tr.u0, tr.v0, tr.u1, tr.v1, tr.z1 - 1.6);
      fillStrokePoly(ctx, [stripBot.W, stripBot.S, box.top.S, box.top.W], '#16a34a');
      fillStrokePoly(ctx, [stripBot.S, stripBot.E, box.top.E, box.top.S], '#22c55e');
    }
  }
}

// ============================================================================
// 13. SKY_RES: Twin high-rise residential towers connected mid-height by a bright glass skybridge
// ============================================================================
function drawStyleSkyRes(ctx, fp, meta, opts) {
  const baseH = resolveHeight(meta, opts, 8);
  const colors = resolveColors(meta, { wall: '#cbd5e1', roof: '#334155', accent: '#38bdf8' });

  // Modern podium plaza base
  fillStrokePoly(ctx, [fp.N, fp.E, fp.S, fp.W], '#94a3b8', '#475569', 0.85);
  const podiumH = 5;
  drawIsoBox(ctx, fp, 0.06, 0.06, 0.94, 0.94, 0, podiumH, '#64748b', '#94a3b8', '#334155', 0.85);

  const towerH = Math.max(32, Math.min(72, baseH));
  const winRows = Math.max(4, Math.min(10, Math.round(towerH / 7)));

  // Twin towers positioned symmetrically along W-E screen axis so neither occludes the other
  // Right tower (near E): u: 0.56..0.88, v: 0.10..0.44
  const rightTower = drawIsoBox(ctx, fp, 0.56, 0.10, 0.88, 0.44, podiumH, podiumH + towerH, colors.wall, colors.roof);
  drawFacadeWindows(ctx, rightTower.base.W, rightTower.base.S, rightTower.top.W, rightTower.top.S, 3, winRows, shadeHex(colors.accent, -0.12));
  drawFacadeWindows(ctx, rightTower.base.S, rightTower.base.E, rightTower.top.S, rightTower.top.E, 3, winRows, colors.accent);

  // Left tower (near W): u: 0.10..0.44, v: 0.56..0.88
  const leftTower = drawIsoBox(ctx, fp, 0.10, 0.56, 0.44, 0.88, podiumH, podiumH + towerH * 0.96, colors.wall, colors.roof);
  drawFacadeWindows(ctx, leftTower.base.W, leftTower.base.S, leftTower.top.W, leftTower.top.S, 3, winRows, shadeHex(colors.accent, -0.12));
  drawFacadeWindows(ctx, leftTower.base.S, leftTower.base.E, leftTower.top.S, leftTower.top.E, 3, winRows, colors.accent);

  // Bright glass skybridge connecting the two towers mid-height
  const bridgeZ0 = podiumH + towerH * 0.48;
  const bridgeZ1 = podiumH + towerH * 0.62;
  const bL0 = quadPt(fp, 0.40, 0.60, bridgeZ0);
  const bL1 = quadPt(fp, 0.40, 0.60, bridgeZ1);
  const bR0 = quadPt(fp, 0.60, 0.40, bridgeZ0);
  const bR1 = quadPt(fp, 0.60, 0.40, bridgeZ1);
  const bBackL1 = quadPt(fp, 0.34, 0.54, bridgeZ1);
  const bBackR1 = quadPt(fp, 0.54, 0.34, bridgeZ1);

  // Skybridge roof deck
  fillStrokePoly(ctx, [bBackL1, bBackR1, bR1, bL1], '#e0f2fe', '#0284c7', 0.85);
  // Skybridge bright glass front wall
  fillStrokePoly(ctx, [bL0, bR0, bR1, bL1], 'rgba(56,189,248,0.82)', '#0369a1', 1.0);
  // Structural glass mullions across skybridge
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    strokeLine(ctx, lerpPt(bL0, bR0, t), lerpPt(bL1, bR1, t), '#e0f2fe', 0.8);
  }
}

/** Style dispatch table. */
const STYLE_RENDERERS = {
  farm: drawStyleFarm,
  greenhouse: drawStyleGreenhouse,
  factory_auto: drawStyleFactoryAuto,
  factory_food: drawStyleFactoryFood,
  warehouse: drawStyleWarehouse,
  tech_fab: drawStyleTechFab,
  workshop: drawStyleWorkshop,
  distribution_office: drawStyleWorkshop, // R4.1 logistics office (reuses the workshop look)
  coal_power_plant: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#f59e0b'), // R9 power plant
  substation: drawStyleWorkshop, // R9 substation (reuses the workshop look)
  water_pump: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#0ea5e9'), // R10 water pump
  water_tower: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#38bdf8'), // R10 water tower
  sewage_plant: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#22d3ee'), // R10 sewage plant
  police_station: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#2563eb'), // R8 police (blue)
  fire_station: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#dc2626'), // R8 fire (red)
  fuel_depot: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#f59e0b'), // R11 fuel depot (amber)
  fuel_refinery: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#a16207'), // R11 fuel refinery
  customs_house: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#0ea5e9'), // R12 customs house
  bakery: drawStyleBakery,
  villa: drawStyleVilla,
  duplex: drawStyleDuplex,
  courtyard: drawStyleCourtyard,
  terraced: drawStyleTerraced,
  sky_res: drawStyleSkyRes,
  mine_iron: (ctx, fp, meta) => drawStyleMine(ctx, fp, meta, '#b91c1c'),
  mine_bauxite: (ctx, fp, meta) => drawStyleMine(ctx, fp, meta, '#d97706'),
  mine_coal: (ctx, fp, meta) => drawStyleMine(ctx, fp, meta, '#1f2937'),
  steel_mill: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#f97316'),
  smelter: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#38bdf8'),
  concrete_plant: (ctx, fp, meta, opts) => drawStyleHeavyPlant(ctx, fp, meta, opts, '#cbd5e1'),
  university: (ctx, fp, meta) => drawStyleEducationCampus(ctx, fp, meta, 'university'),
  research_lab: (ctx, fp, meta) => drawStyleEducationCampus(ctx, fp, meta, 'research_lab'),
  tech_campus: (ctx, fp, meta) => drawStyleEducationCampus(ctx, fp, meta, 'tech_campus'),
};
function drawStyleMine(ctx, fp, meta, oreColor) {
  const { N, E, S, W } = fp;
  ctx.fillStyle = '#78716c';
  ctx.beginPath(); ctx.moveTo(N.x, N.y); ctx.lineTo(E.x, E.y); ctx.lineTo(S.x, S.y); ctx.lineTo(W.x, W.y); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#44403c'; ctx.lineWidth = 1; ctx.stroke();
  const cx = (N.x + S.x) / 2, cy = (N.y + S.y) / 2;
  ctx.fillStyle = '#292524';
  ctx.beginPath(); ctx.ellipse(cx - 8, cy + 2, 13, 6.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = oreColor;
  ctx.beginPath(); ctx.moveTo(cx + 2, cy + 5); ctx.lineTo(cx + 12, cy - 7); ctx.lineTo(cx + 22, cy + 5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy + 1); ctx.lineTo(cx - 8, cy - 18); ctx.lineTo(cx - 4, cy + 1);
  ctx.moveTo(cx - 10, cy - 9); ctx.lineTo(cx - 6, cy - 9);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath(); ctx.arc(cx - 8, cy - 17, 2.2, 0, Math.PI * 2); ctx.fill();
}

function drawStyleHeavyPlant(ctx, fp, meta, opts, glowColor) {
  const { N, E, S, W } = fp;
  const cx = (N.x + S.x) / 2, cy = (N.y + S.y) / 2;
  const hPx = Math.max(18, (meta.floors || 2) * 10 * (meta.visualScale || 1.2));
  ctx.fillStyle = meta.colors?.wall || '#475569';
  ctx.beginPath(); ctx.moveTo(W.x, W.y); ctx.lineTo(S.x, S.y); ctx.lineTo(S.x, S.y - hPx); ctx.lineTo(W.x, W.y - hPx); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#334155';
  ctx.beginPath(); ctx.moveTo(S.x, S.y); ctx.lineTo(E.x, E.y); ctx.lineTo(E.x, E.y - hPx); ctx.lineTo(S.x, S.y - hPx); ctx.closePath(); ctx.fill();
  ctx.fillStyle = meta.colors?.roof || '#1e293b';
  ctx.beginPath(); ctx.moveTo(N.x, N.y - hPx); ctx.lineTo(E.x, E.y - hPx); ctx.lineTo(S.x, S.y - hPx); ctx.lineTo(W.x, W.y - hPx); ctx.closePath(); ctx.fill();
  ctx.fillStyle = glowColor;
  ctx.fillRect(cx - 10, cy - hPx * 0.45, 8, 3);
  for (let i = 0; i < 2; i++) {
    const sx = cx - 8 + i * 14, sy = cy - hPx - 14;
    ctx.fillStyle = '#64748b';
    ctx.fillRect(sx - 2, sy, 4, 16);
    const phase = ((opts?.tick || 0) * 0.14 + i * 3.1) % 12;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.beginPath(); ctx.arc(sx + phase * 0.6, sy - 3 - phase * 1.1, 3 + phase * 0.25, 0, Math.PI * 2); ctx.fill();
  }
}

function drawStyleEducationCampus(ctx, fp, meta, variant) {
  const { N, E, S, W } = fp;
  const cx = (N.x + S.x) / 2, cy = (N.y + S.y) / 2;
  ctx.fillStyle = '#4d7c0f';
  ctx.beginPath(); ctx.moveTo(N.x, N.y); ctx.lineTo(E.x, E.y); ctx.lineTo(S.x, S.y); ctx.lineTo(W.x, W.y); ctx.closePath(); ctx.fill();
  const hPx = Math.max(16, (meta.floors || 3) * 7.5 * (meta.visualScale || 1.15));
  const inset = 0.22;
  const pt = (p) => ({ x: cx + (p.x - cx) * (1 - inset), y: cy + (p.y - cy) * (1 - inset) });
  const iN = pt(N), iE = pt(E), iS = pt(S), iW = pt(W);
  ctx.fillStyle = meta.colors?.wall || (variant === 'university' ? '#b45309' : '#e2e8f0');
  ctx.beginPath(); ctx.moveTo(iW.x, iW.y); ctx.lineTo(iS.x, iS.y); ctx.lineTo(iS.x, iS.y - hPx); ctx.lineTo(iW.x, iW.y - hPx); ctx.closePath(); ctx.fill();
  ctx.fillStyle = variant === 'university' ? '#92400e' : '#cbd5e1';
  ctx.beginPath(); ctx.moveTo(iS.x, iS.y); ctx.lineTo(iE.x, iE.y); ctx.lineTo(iE.x, iE.y - hPx); ctx.lineTo(iS.x, iS.y - hPx); ctx.closePath(); ctx.fill();
  ctx.fillStyle = meta.colors?.roof || (variant === 'university' ? '#7c2d12' : '#0284c7');
  ctx.beginPath(); ctx.moveTo(iN.x, iN.y - hPx); ctx.lineTo(iE.x, iE.y - hPx); ctx.lineTo(iS.x, iS.y - hPx); ctx.lineTo(iW.x, iW.y - hPx); ctx.closePath(); ctx.fill();
  if (variant === 'university') {
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(cx - 3, cy - hPx - 14, 6, 12);
    ctx.fillStyle = '#d97706';
    ctx.beginPath(); ctx.moveTo(cx - 4, cy - hPx - 14); ctx.lineTo(cx, cy - hPx - 20); ctx.lineTo(cx + 4, cy - hPx - 14); ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(cx, cy - hPx - 3, variant === 'tech_campus' ? 8 : 6, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1; ctx.stroke();
  }
}


/**
 * Draw a custom architectural building style onto a Canvas2D context.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{x:number,y:number}>|{N:{x:number,y:number},E:{x:number,y:number},S:{x:number,y:number},W:{x:number,y:number}}} corners Projected isometric base polygon [N, E, S, W]
 * @param {{w?:number,h?:number,floors?:number,visualScale?:number,style?:string,category?:string,colors?:{wall?:string,roof?:string,accent?:string}}} meta
 * @param {{tick?:number,baseH?:number}} [opts]
 * @returns {boolean} true if a custom architectural style was drawn, false to fall back to default renderer
 */
export function drawStyledBuilding(ctx, corners, meta, opts = {}) {
  if (!ctx || !meta || typeof meta.style !== 'string') return false;
  const renderer = STYLE_RENDERERS[meta.style];
  if (!renderer) return false;
  const fp = normalizeCorners(corners);
  if (!fp) return false;

  ctx.save();
  try {
    renderer(ctx, fp, meta, opts || {});
  } finally {
    ctx.restore();
  }
  return true;
}
