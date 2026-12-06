/**
 * Multi-Tile Scaled City Building Renderer (render-only; never mutates state).
 * Renders city buildings across 4 construction stages (excavation, foundation, frame, complete)
 * with isometric footprints scaled proportionally to w x h tiles and height scaled to floors * visualScale.
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H, TILE_H } from '../iso.js';
import { CITY_BUILDING_BY_ID } from '../../config/cityBuildings.js';
import { drawStyledBuilding } from './buildingStyles.js';
import { blit } from '../sprites/canvas.js';
import { getUtilitiesServicesSprite } from '../svg/buildings/utilitiesServicesSvg.js';
import { getCultureHospitalitySprite } from '../svg/buildings/cultureHospitalitySvg.js';
import { getTechEduSprite } from '../svg/buildings/techEduSvg.js';

/** Building catalog (static import; the bundler resolves it, unlike a runtime-built import path). */
const catalogById = CITY_BUILDING_BY_ID;

/** Stage name to numeric index mapping. */
const STAGE_MAP = {
  excavation: 0,
  foundation: 1,
  frame: 2,
  complete: 3,
};

/** Pixels of vertical extrusion per floor at visualScale = 1. */
const FLOOR_HEIGHT_PX = 9;

/** Default palettes per building category when colors are omitted. */
const CATEGORY_PALETTES = {
  residential: { wall: '#d9cbb8', roof: '#9a5b44', accent: '#64748b' },
  commercial: { wall: '#94a3b8', roof: '#475569', accent: '#38bdf8' },
  office: { wall: '#9fb3c8', roof: '#334155', accent: '#60a5fa' },
  civic: { wall: '#e2dcd0', roof: '#5b7c8d', accent: '#3b82f6' },
  industrial: { wall: '#b87a5e', roof: '#52525b', accent: '#f59e0b' },
  park: { wall: '#4f9d4a', roof: '#3f8340', accent: '#d6cfc2' },
  utilities: { wall: '#cbd5e1', roof: '#1e3a5f', accent: '#38bdf8' },
  services: { wall: '#d6c7b8', roof: '#7f1d1d', accent: '#3b82f6' },
  culture: { wall: '#f1f5f9', roof: '#334155', accent: '#f59e0b' },
  hospitality: { wall: '#f5e6d3', roof: '#9a3412', accent: '#fbbf24' },
  tech_edu: { wall: '#e2e8f0', roof: '#1e293b', accent: '#06b6d4' },
};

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

/**
 * Resolve building metadata gracefully from tile.building, optional embedded spec, or CITY_BUILDING_BY_ID.
 * @param {any} b
 * @param {Record<string, any>|null} [catalog]
 * @returns {{w:number,h:number,floors:number,visualScale:number,category:string,colors:{wall:string,roof:string,accent:string},stage:number}}
 */
export function resolveCityBuildingMeta(b, catalog = null) {
  const dict = catalog || catalogById;
  const specId = b && (b.buildingId || b.specId || b.id);
  const spec = (b && b.spec) || (dict && specId ? dict[specId] : null) || null;

  const w = Math.max(1, Math.round(Number(b?.w ?? spec?.w ?? 1)) || 1);
  const h = Math.max(1, Math.round(Number(b?.h ?? spec?.h ?? 1)) || 1);

  const rawFloors = b?.floors !== undefined ? b.floors : (spec?.floors !== undefined ? spec.floors : 2);
  const floors = Math.max(0, Number.isFinite(Number(rawFloors)) ? Number(rawFloors) : 2);

  const rawScale = b?.visualScale ?? spec?.visualScale ?? 1;
  const visualScale = Number(rawScale) > 0 ? Number(rawScale) : 1;

  const category = String(b?.category || spec?.category || (floors === 0 ? 'park' : 'residential'));
  const basePalette = CATEGORY_PALETTES[category] || CATEGORY_PALETTES.residential;
  const bColors = b?.colors || {};
  const sColors = spec?.colors || {};
  const colors = {
    wall: bColors.wall || sColors.wall || basePalette.wall,
    roof: bColors.roof || sColors.roof || basePalette.roof,
    accent: bColors.accent || sColors.accent || basePalette.accent,
  };

  let stage = 3;
  if (typeof b?.stage === 'number' && Number.isFinite(b.stage)) {
    stage = Math.max(0, Math.min(3, Math.floor(b.stage)));
  } else if (typeof b?.stage === 'string' && STAGE_MAP[b.stage] !== undefined) {
    stage = STAGE_MAP[b.stage];
  }

  const style = b?.style ?? spec?.style ?? null;
  return { w, h, floors, visualScale, category, style, colors, stage };
}

/**
 * Project the 4 isometric footprint corners [N, E, S, W] spanning (ox, oy) to (ox + w - 1, oy + h - 1).
 * @param {number} ox
 * @param {number} oy
 * @param {number} w
 * @param {number} h
 * @param {number} elev
 * @param {number} [inset=0]
 * @returns {{N:{x:number,y:number},E:{x:number,y:number},S:{x:number,y:number},W:{x:number,y:number}}}
 */
export function projectFootprint(ox, oy, w, h, elev, inset = 0) {
  const insX = Math.min(inset, w * 0.35);
  const insY = Math.min(inset, h * 0.35);
  const N = tileToScreen(ox - 0.5 + insX, oy - 0.5 + insY, elev);
  const E = tileToScreen(ox + w - 0.5 - insX, oy - 0.5 + insY, elev);
  const S = tileToScreen(ox + w - 0.5 - insX, oy + h - 0.5 - insY, elev);
  const W = tileToScreen(ox - 0.5 + insX, oy + h - 0.5 - insY, elev);
  return { N, E, S, W };
}

/** Linear interpolation between two 2D screen points. */
function lerpPt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Bilinear interpolation inside a footprint quad (u along N->E / w-axis, v along N->W / h-axis). */
function quadPt(fp, u, v, dy = 0) {
  const top = lerpPt(fp.N, fp.E, u);
  const bot = lerpPt(fp.W, fp.S, u);
  return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v - dy };
}

/** Draw a closed polygon from an array of {x,y} points. */
function fillStrokePoly(ctx, pts, fill, stroke = null, lineWidth = 1) {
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

/** Draw a single yellow/black corner safety post at screen point (x, y). */
function drawSafetyPost(ctx, x, y) {
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x - 1.5, y - 8, 3, 8);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(x - 1.5, y - 8, 3, 2.5);
  ctx.fillRect(x - 1.5, y - 3.5, 3, 2);
}

/** Stage 0: Graded earth pad, excavated pit outline, yellow/black corner safety posts. */
function drawStageExcavation(ctx, ox, oy, meta, elev) {
  const pad = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.04);
  fillStrokePoly(ctx, [pad.N, pad.E, pad.S, pad.W], '#8b6f4e', '#5c4630', 1);

  // Recessed excavation pit
  const pit = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.2);
  const depth = Math.min(7, 3 + Math.max(meta.w, meta.h));
  const pitN = { x: pit.N.x, y: pit.N.y + depth };
  const pitE = { x: pit.E.x, y: pit.E.y + depth };
  const pitS = { x: pit.S.x, y: pit.S.y + depth };
  const pitW = { x: pit.W.x, y: pit.W.y + depth };

  // Pit floor
  fillStrokePoly(ctx, [pit.N, pit.E, pit.S, pit.W], '#5e452b', '#3f2e1c', 1);
  // Inner recessed back walls (N->E and N->W visible inside pit)
  fillStrokePoly(ctx, [pit.N, pit.E, pitE, pitN], '#4d3822');
  fillStrokePoly(ctx, [pit.N, pit.W, pitW, pitN], '#3d2c1a');

  // Dashed caution perimeter around pit
  ctx.save();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(pad.N.x, pad.N.y - 4);
  ctx.lineTo(pad.E.x, pad.E.y - 4);
  ctx.lineTo(pad.S.x, pad.S.y - 4);
  ctx.lineTo(pad.W.x, pad.W.y - 4);
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Corner safety posts
  drawSafetyPost(ctx, pad.N.x, pad.N.y);
  drawSafetyPost(ctx, pad.E.x, pad.E.y);
  drawSafetyPost(ctx, pad.W.x, pad.W.y);
  drawSafetyPost(ctx, pad.S.x, pad.S.y);
}

/** Draw a concrete foundation slab with side thickness. */
function drawFoundationSlab(ctx, ox, oy, meta, elev, slabH = 4) {
  const lot = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.03);
  fillStrokePoly(ctx, [lot.N, lot.E, lot.S, lot.W], '#7c6a56', '#5a4c3d', 0.8);

  const base = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.1);
  const top = {
    N: { x: base.N.x, y: base.N.y - slabH },
    E: { x: base.E.x, y: base.E.y - slabH },
    S: { x: base.S.x, y: base.S.y - slabH },
    W: { x: base.W.x, y: base.W.y - slabH },
  };
  // Left & right slab rims
  fillStrokePoly(ctx, [base.W, base.S, top.S, top.W], '#8b95a1', '#64748b', 0.8);
  fillStrokePoly(ctx, [base.S, base.E, top.E, top.S], '#a3adb8', '#64748b', 0.8);
  // Concrete top
  fillStrokePoly(ctx, [top.N, top.E, top.S, top.W], '#cbd5e1', '#64748b', 0.9);
  return { base, top };
}

/** Stage 1: Concrete foundation slab scaled to w x h, rebar grid lines, construction barrier. */
function drawStageFoundation(ctx, ox, oy, meta, elev) {
  const { base, top } = drawFoundationSlab(ctx, ox, oy, meta, elev, 4);

  // Rebar grid lines across top slab
  const cols = Math.max(2, meta.w * 3);
  const rows = Math.max(2, meta.h * 3);
  ctx.strokeStyle = '#6b4f3b';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let i = 1; i < cols; i++) {
    const t = i / cols;
    const p0 = lerpPt(top.N, top.E, t);
    const p1 = lerpPt(top.W, top.S, t);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  for (let j = 1; j < rows; j++) {
    const t = j / rows;
    const p0 = lerpPt(top.N, top.W, t);
    const p1 = lerpPt(top.E, top.S, t);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  ctx.stroke();

  // Construction barrier along front-facing W->S and S->E edges
  const drawBarrierEdge = (pA, pB, segs) => {
    for (let i = 0; i < segs; i++) {
      const a = lerpPt(pA, pB, i / segs);
      const b = lerpPt(pA, pB, (i + 1) / segs);
      ctx.strokeStyle = i % 2 === 0 ? '#f97316' : '#f8fafc';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 2);
      ctx.lineTo(b.x, b.y - 2);
      ctx.stroke();
    }
  };
  drawBarrierEdge(base.W, base.S, Math.max(2, meta.w * 2));
  drawBarrierEdge(base.S, base.E, Math.max(2, meta.h * 2));
}

/** Draw an animated rotating yellow tower crane mounted at top center of the frame. */
function drawTowerCrane(ctx, cx, cy, tick, span) {
  const mastH = Math.max(18, Math.min(34, 16 + span * 5));
  const jibLen = Math.max(16, Math.min(38, 12 + span * 8));
  const counterLen = jibLen * 0.36;
  const angle = ((tick || 0) * 0.045) % (Math.PI * 2);

  // Isometric horizontal jib vector
  const jx = Math.cos(angle) * jibLen;
  const jy = Math.sin(angle) * jibLen * 0.5;
  const topY = cy - mastH;

  // Yellow lattice mast
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, topY);
  ctx.stroke();

  // Mast dark outline/rungs
  ctx.strokeStyle = '#854d0e';
  ctx.lineWidth = 0.8;
  for (let y = cy - 4; y > topY + 2; y -= 5) {
    ctx.beginPath();
    ctx.moveTo(cx - 2, y);
    ctx.lineTo(cx + 2, y);
    ctx.stroke();
  }

  // Operator cab
  ctx.fillStyle = '#facc15';
  ctx.fillRect(cx - 3, topY + 1, 6, 4);

  // Rotating jib + counter-jib
  const tipX = cx + jx;
  const tipY = topY + jy;
  const backX = cx - (jx / jibLen) * counterLen;
  const backY = topY - (jy / jibLen) * counterLen;

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(backX, backY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  // Apex tie-back cables
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(cx, topY - 6);
  ctx.lineTo(tipX, tipY);
  ctx.moveTo(cx, topY - 6);
  ctx.lineTo(backX, backY);
  ctx.stroke();

  // Counterweight block
  ctx.fillStyle = '#475569';
  ctx.fillRect(backX - 2.5, backY - 1.5, 5, 3.5);

  // Dangling hoist cable + hook
  const hookX = cx + jx * 0.72;
  const hookY = topY + jy * 0.72;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(hookX, hookY);
  ctx.lineTo(hookX, hookY + 11);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(hookX - 1.5, hookY + 10, 3, 2.5);
}

/** Stage 2: Multi-story steel beam skeleton, horizontal floor decks, and animated rotating yellow tower crane. */
function drawStageFrame(ctx, ox, oy, meta, elev, tick) {
  const { top } = drawFoundationSlab(ctx, ox, oy, meta, elev, 4);
  const frameFloors = Math.max(1, Math.round(meta.floors));
  const totalH = Math.max(12, Math.round(frameFloors * FLOOR_HEIGHT_PX * meta.visualScale));
  const deckCount = Math.min(10, Math.max(1, frameFloors));
  const stepH = totalH / deckCount;

  // Draw horizontal floor decks back-to-front / bottom-to-top
  for (let f = 1; f <= deckCount; f++) {
    const dy = f * stepH;
    const dN = { x: top.N.x, y: top.N.y - dy };
    const dE = { x: top.E.x, y: top.E.y - dy };
    const dS = { x: top.S.x, y: top.S.y - dy };
    const dW = { x: top.W.x, y: top.W.y - dy };
    fillStrokePoly(ctx, [dN, dE, dS, dW], 'rgba(148,163,184,0.42)', '#475569', 1);
  }

  // Vertical steel columns along perimeter
  const xSteps = Math.max(1, meta.w);
  const ySteps = Math.max(1, meta.h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  // Back edges (N->E and N->W)
  for (let i = 0; i <= xSteps; i++) {
    const p = lerpPt(top.N, top.E, i / xSteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  for (let j = 1; j <= ySteps; j++) {
    const p = lerpPt(top.N, top.W, j / ySteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  // Front edges (W->S and S->E)
  for (let i = 1; i <= xSteps; i++) {
    const p = lerpPt(top.W, top.S, i / xSteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  for (let j = 1; j < ySteps; j++) {
    const p = lerpPt(top.E, top.S, j / ySteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  ctx.stroke();

  // Diagonal cross-bracing on front faces
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(top.W.x, top.W.y);
  ctx.lineTo(top.S.x, top.S.y - totalH);
  ctx.moveTo(top.S.x, top.S.y);
  ctx.lineTo(top.E.x, top.E.y - totalH);
  ctx.stroke();

  // Animated yellow tower crane on top center
  const center = quadPt(top, 0.5, 0.5, totalH);
  drawTowerCrane(ctx, center.x, center.y, tick, Math.max(meta.w, meta.h));
}

/** Draw a simple isometric tree at screen coordinate (x, y). */
function drawParkTree(ctx, x, y, scale = 1) {
  const s = scale;
  // Ground shadow
  ctx.fillStyle = 'rgba(15,23,42,0.22)';
  ctx.beginPath();
  ctx.arc(x + 2 * s, y, 4.5 * s, 0, Math.PI * 2);
  ctx.fill();
  // Trunk
  ctx.fillStyle = '#6b4423';
  ctx.fillRect(x - 1 * s, y - 5 * s, 2 * s, 5 * s);
  // Shaded lower canopy
  ctx.fillStyle = '#2d6a31';
  ctx.beginPath();
  ctx.arc(x, y - 7 * s, 5 * s, 0, Math.PI * 2);
  ctx.fill();
  // Lit upper canopy
  ctx.fillStyle = '#4caf50';
  ctx.beginPath();
  ctx.arc(x - 1 * s, y - 9 * s, 3.8 * s, 0, Math.PI * 2);
  ctx.fill();
}

/** Stage 3 (floors === 0): Landscaped green plaza with trees, paths, and central accent. */
function drawCompletePark(ctx, ox, oy, meta, elev) {
  const pad = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.03);
  // Stone border curb + grass turf
  fillStrokePoly(ctx, [pad.N, pad.E, pad.S, pad.W], '#b8b2a6', '#78716c', 1);
  const turf = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.09);
  fillStrokePoly(ctx, [turf.N, turf.E, turf.S, turf.W], meta.colors.wall || '#4f9d4a', '#3a7a36', 0.8);

  // Crisscrossed stone pathways
  const pathColor = meta.colors.accent || '#d6cfc2';
  const band = 0.14;
  fillStrokePoly(ctx, [
    quadPt(turf, 0.5 - band, 0),
    quadPt(turf, 0.5 + band, 0),
    quadPt(turf, 0.5 + band, 1),
    quadPt(turf, 0.5 - band, 1),
  ], pathColor);
  fillStrokePoly(ctx, [
    quadPt(turf, 0, 0.5 - band),
    quadPt(turf, 1, 0.5 - band),
    quadPt(turf, 1, 0.5 + band),
    quadPt(turf, 0, 0.5 + band),
  ], pathColor);

  // Central plaza circle / fountain basin
  const center = quadPt(turf, 0.5, 0.5);
  const r = Math.min(12, 4 + Math.min(meta.w, meta.h) * 2.5);
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(center.x, center.y, r * 0.65, 0, Math.PI * 2);
  ctx.fill();

  // Distribute trees in the 4 quadrants (more trees for larger footprints)
  const treeCoords = [];
  const stepU = 1 / (meta.w + 1);
  const stepV = 1 / (meta.h + 1);
  for (let i = 1; i <= meta.w; i++) {
    for (let j = 1; j <= meta.h; j++) {
      const u = i * stepU;
      const v = j * stepV;
      if (Math.abs(u - 0.5) < 0.16 && Math.abs(v - 0.5) < 0.16) continue;
      treeCoords.push({ u, v });
    }
  }
  if (!treeCoords.length) {
    treeCoords.push({ u: 0.24, v: 0.24 }, { u: 0.76, v: 0.24 }, { u: 0.24, v: 0.76 }, { u: 0.76, v: 0.76 });
  }
  // Sort back-to-front by u+v
  treeCoords.sort((a, b) => (a.u + a.v) - (b.u + b.v));
  const treeScale = Math.min(1.25, 0.8 + meta.visualScale * 0.2);
  for (const tc of treeCoords) {
    const pt = quadPt(turf, tc.u, tc.v);
    drawParkTree(ctx, pt.x, pt.y, treeScale);
  }
}

/** Draw an isometric window grid on one facade quadrilateral. */
function drawFacadeWindows(ctx, botA, botB, topA, topB, cols, rows, windowColor) {
  if (cols <= 0 || rows <= 0) return;
  ctx.fillStyle = windowColor;
  for (let r = 0; r < rows; r++) {
    const v0 = (r + 0.25) / (rows + 0.25);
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
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(p10.x, p10.y);
      ctx.lineTo(p11.x, p11.y);
      ctx.lineTo(p01.x, p01.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** Stage 3 (floors > 0): Isometric 3D extruded building with shaded facades, parapet, and window grid. */
function drawCompleteBuilding(ctx, ox, oy, meta, elev, tick = 0, b = null) {
  if (meta.style) {
    const fp = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.06);
    const newCatId = b && (b.buildingId || b.specId || b.id);
    const catSpr = newCatId && (getUtilitiesServicesSprite(newCatId) || getCultureHospitalitySprite(newCatId) || getTechEduSprite(newCatId));
    if (catSpr) {
      const cx = (fp.N.x + fp.S.x) / 2;
      const cy = (fp.N.y + fp.S.y) / 2;
      blit(ctx, catSpr, cx, cy);
      return true;
    }
    if (drawStyledBuilding(ctx, [fp.N, fp.E, fp.S, fp.W], meta, { tick, baseH: elev })) return;
  }
  // Sidewalk / lot base pad
  const lot = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.02);
  fillStrokePoly(ctx, [lot.N, lot.E, lot.S, lot.W], '#94a3b8', '#64748b', 0.8);

  const base = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.1);
  const pxH = Math.max(10, Math.round(meta.floors * FLOOR_HEIGHT_PX * meta.visualScale));
  const roof = {
    N: { x: base.N.x, y: base.N.y - pxH },
    E: { x: base.E.x, y: base.E.y - pxH },
    S: { x: base.S.x, y: base.S.y - pxH },
    W: { x: base.W.x, y: base.W.y - pxH },
  };

  const leftWall = shadeHex(meta.colors.wall, -0.18);
  const rightWall = shadeHex(meta.colors.wall, 0.06);
  const strokeCol = shadeHex(meta.colors.wall, -0.35);

  // Left (SW-facing: W -> S) shaded facade
  fillStrokePoly(ctx, [base.W, base.S, roof.S, roof.W], leftWall, strokeCol, 1);
  // Right (SE-facing: S -> E) lit facade
  fillStrokePoly(ctx, [base.S, base.E, roof.E, roof.S], rightWall, strokeCol, 1);

  // Window grids scaled to footprint width/depth and floor count
  const winRows = Math.min(14, Math.max(1, Math.round(meta.floors)));
  const leftCols = Math.min(10, Math.max(2, meta.w * 2));
  const rightCols = Math.min(10, Math.max(2, meta.h * 2));
  drawFacadeWindows(ctx, base.W, base.S, roof.W, roof.S, leftCols, winRows, shadeHex(meta.colors.accent, -0.12));
  drawFacadeWindows(ctx, base.S, base.E, roof.S, roof.E, rightCols, winRows, meta.colors.accent);

  // Roof face + parapet rim
  const parapetH = Math.min(4, Math.max(2, Math.round(meta.visualScale * 2.5)));
  const parapetTop = {
    N: { x: roof.N.x, y: roof.N.y - parapetH },
    E: { x: roof.E.x, y: roof.E.y - parapetH },
    S: { x: roof.S.x, y: roof.S.y - parapetH },
    W: { x: roof.W.x, y: roof.W.y - parapetH },
  };
  fillStrokePoly(ctx, [roof.W, roof.S, parapetTop.S, parapetTop.W], shadeHex(meta.colors.roof, -0.15));
  fillStrokePoly(ctx, [roof.S, roof.E, parapetTop.E, parapetTop.S], shadeHex(meta.colors.roof, 0.05));
  fillStrokePoly(ctx, [parapetTop.N, parapetTop.E, parapetTop.S, parapetTop.W], meta.colors.roof, shadeHex(meta.colors.roof, -0.28), 1);

  // Inset inner roof terrace
  const innerRoof = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.18);
  const irPts = [
    { x: innerRoof.N.x, y: innerRoof.N.y - pxH - parapetH + 1 },
    { x: innerRoof.E.x, y: innerRoof.E.y - pxH - parapetH + 1 },
    { x: innerRoof.S.x, y: innerRoof.S.y - pxH - parapetH + 1 },
    { x: innerRoof.W.x, y: innerRoof.W.y - pxH - parapetH + 1 },
  ];
  fillStrokePoly(ctx, irPts, shadeHex(meta.colors.roof, -0.08), shadeHex(meta.colors.roof, -0.22), 0.7);

  // Rooftop mechanical penthouse for taller buildings (4+ floors)
  if (meta.floors >= 4) {
    const phBase = projectFootprint(ox, oy, meta.w, meta.h, elev, Math.min(meta.w, meta.h) * 0.32);
    const phH = Math.min(8, 3 + Math.floor(meta.floors / 3));
    const lift = pxH + parapetH - 1;
    const pB = {
      N: { x: phBase.N.x, y: phBase.N.y - lift },
      E: { x: phBase.E.x, y: phBase.E.y - lift },
      S: { x: phBase.S.x, y: phBase.S.y - lift },
      W: { x: phBase.W.x, y: phBase.W.y - lift },
    };
    const pT = {
      N: { x: pB.N.x, y: pB.N.y - phH },
      E: { x: pB.E.x, y: pB.E.y - phH },
      S: { x: pB.S.x, y: pB.S.y - phH },
      W: { x: pB.W.x, y: pB.W.y - phH },
    };
    fillStrokePoly(ctx, [pB.W, pB.S, pT.S, pT.W], shadeHex(meta.colors.roof, -0.2));
    fillStrokePoly(ctx, [pB.S, pB.E, pT.E, pT.S], shadeHex(meta.colors.roof, -0.05));
    fillStrokePoly(ctx, [pT.N, pT.E, pT.S, pT.W], shadeHex(meta.colors.roof, 0.08), shadeHex(meta.colors.roof, -0.25), 0.7);
  }
}

/**
 * Draw all visible multi-tile city buildings across construction stages 0..3.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights instance with tileH(x, y)
 * @param {{x0:number,x1:number,y0:number,y1:number}} [range]
 */
export function drawCityBuildings(ctx, game, heights, range) {
  if (!ctx || !game) return;
  const state = game.state || game;
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles)) return;

  const W = map.width;
  const H = map.height;
  const r = range || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };

  // Pad scan window slightly so multi-tile buildings anchored just outside range still draw if visible
  const x0 = Math.max(0, (r.x0 | 0) - 4);
  const y0 = Math.max(0, (r.y0 | 0) - 4);
  const x1 = Math.min(W - 1, (r.x1 | 0) + 1);
  const y1 = Math.min(H - 1, (r.y1 | 0) + 1);

  const catalog = game.cityBuildingById || state.cityBuildingById || catalogById;
  const anchors = [];

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      const b = tile && tile.building;
      if (!b || b.type !== 'city' || b.anchor !== true) continue;
      const ox = b.originX !== undefined ? b.originX : x;
      const oy = b.originY !== undefined ? b.originY : y;
      const meta = resolveCityBuildingMeta(b, catalog);
      // Viewport intersection check against unpadded range
      if (ox + meta.w - 1 < r.x0 || ox > r.x1 || oy + meta.h - 1 < r.y0 || oy > r.y1) continue;
      anchors.push({ ox, oy, meta, tile, b });
    }
  }

  if (!anchors.length) return;

  // Painter's order: sort back-to-front by front-most corner diagonal
  anchors.sort((a, b) => ((a.ox + a.meta.w - 1) + (a.oy + a.meta.h - 1)) - ((b.ox + b.meta.w - 1) + (b.oy + b.meta.h - 1)));

  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(W - 1, x | 0));
    const iy = Math.max(0, Math.min(H - 1, y | 0));
    return heights && typeof heights.tileH === 'function'
      ? heights.tileH(ix, iy)
      : (map.tiles[iy * W + ix]?.height || 0);
  };

  const tick = Number(state.tick) || 0;

  ctx.save();
  for (const item of anchors) {
    const { ox, oy, meta, b } = item;
    const elev = hAt(ox, oy);
    if (meta.stage === 0) {
      drawStageExcavation(ctx, ox, oy, meta, elev);
    } else if (meta.stage === 1) {
      drawStageFoundation(ctx, ox, oy, meta, elev);
    } else if (meta.stage === 2) {
      drawStageFrame(ctx, ox, oy, meta, elev, tick);
    } else if (meta.floors === 0) {
      drawCompletePark(ctx, ox, oy, meta, elev);
    } else {
      drawCompleteBuilding(ctx, ox, oy, meta, elev, tick, b);
    }
  }
  ctx.restore();
}
