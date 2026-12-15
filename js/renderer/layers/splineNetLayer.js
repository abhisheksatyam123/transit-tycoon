/**
 * Layer 2 Free-Form Spline Road & Rail Renderer (screen-space Canvas 2D pass).
 *
 * Draws smooth cubic Bézier roads (cobble/asphalt bed, curbs, dashed centerlines),
 * railways (ballast bed, arc-length-spaced wooden/concrete sleepers, dual metallic
 * steel rails or maglev guideway), water-crossing bridge decks & piers, station/stop
 * platform canopies & night lamps, multi-car articulated spline trains, era-aware
 * 2.5D vehicles via `drawSplineVehicleModel`, and live build previews.
 */

import {
  evalCubicBezier,
  evalCubicBezierTangent,
  sampleSplineAtDistance,
} from '../../simulation/splineNet.js';
import { getDayHour } from '../../simulation/dayCycle.js';
import { tileToScreen } from '../iso.js';
import { drawSplineVehicleModel } from '../splineVehicleModels.js';

const DEFAULT_SAMPLES = 24;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Compute smooth `nightAlpha` in `[0, 1]` from `getDayHour(state)`.
 */
function computeNightAlpha(state) {
  const hour = getDayHour(state);
  if (hour >= 7.5 && hour <= 17.5) return 0;
  if (hour >= 20.5 || hour <= 4.5) return 1;
  if (hour > 17.5 && hour < 20.5) return clamp((hour - 17.5) / 3.0, 0, 1);
  return clamp((7.5 - hour) / 3.0, 0, 1);
}

/**
 * Resolve the current player/nation era index (0..7) safely from state.
 */
function resolveEraIndex(state) {
  if (Array.isArray(state?.civFactions) && state.civFactions.length > 0) {
    const player = state.civFactions.find((f) => f && f.isPlayer) || state.civFactions[0];
    if (Number.isFinite(player?.eraIndex)) return player.eraIndex;
  }
  if (Number.isFinite(state?.nation?.eraIndex)) return state.nation.eraIndex;
  if (Number.isFinite(state?.eraIndex)) return state.eraIndex;
  return 0;
}

/**
 * Safely check whether tile `(tx, ty)` is water across `state.grid` or `state.map.tiles`.
 */
function isWaterAtTile(state, tx, ty) {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return false;
  const ix = Math.round(tx);
  const iy = Math.round(ty);

  // Check `state.grid` (2D grid or flat array) if present
  const grid = state?.grid;
  if (grid) {
    if (Array.isArray(grid[iy])) {
      const cell = grid[iy][ix];
      if (cell) {
        if (cell.water || cell.isWater || cell.terrain === 'water' || cell.terrain === 'ocean') return true;
        if (Number.isFinite(cell.height) && cell.height <= 0) return true;
      }
    } else if (Array.isArray(grid.tiles) && Number.isFinite(grid.width) && grid.width > 0) {
      if (ix >= 0 && iy >= 0 && ix < grid.width && iy < (grid.height || 0)) {
        const cell = grid.tiles[iy * grid.width + ix];
        if (cell) {
          if (cell.water || cell.isWater || cell.terrain === 'water' || cell.terrain === 'ocean') return true;
          if (Number.isFinite(cell.height) && cell.height <= 0) return true;
        }
      }
    }
  }

  // Fallback to `state.map.tiles`
  const map = state?.map;
  if (map && Array.isArray(map.tiles) && map.width > 0 && map.height > 0) {
    if (ix >= 0 && iy >= 0 && ix < map.width && iy < map.height) {
      const tile = map.tiles[iy * map.width + ix];
      if (tile) {
        if (tile.water || tile.isWater || tile.terrain === 'water' || tile.terrain === 'ocean') return true;
        if (Number.isFinite(tile.height) && tile.height <= 0) return true;
      }
    }
  }

  return false;
}

/**
 * Sample terrain elevation at float tile coordinates `(tx, ty)`.
 */
function sampleElevation(state, heights, tx, ty) {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return 0;
  if (heights && typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(tx, ty);
    if (Number.isFinite(h)) return h;
  }
  const map = state?.map;
  if (!map || !map.tiles) return 0;
  const W = map.width || 0;
  const H = map.height || 0;
  if (W <= 0 || H <= 0) return 0;
  const ix = clamp(Math.round(tx), 0, W - 1);
  const iy = clamp(Math.round(ty), 0, H - 1);
  if (heights && typeof heights.centerH === 'function') {
    const h = heights.centerH(ix, iy);
    if (Number.isFinite(h)) return h;
  }
  const tile = map.tiles[iy * W + ix];
  return Number.isFinite(tile?.height) ? tile.height : 0;
}

/**
 * Project a float tile coordinate `(tx, ty)` with optional extra elevation `extraZ`
 * to viewport CSS-pixel screen coordinates.
 */
function projectTile(state, camera, heights, tx, ty, extraZ = 0) {
  const h = sampleElevation(state, heights, tx, ty) + (Number.isFinite(extraZ) ? extraZ : 0);
  const wp = tileToScreen(tx, ty, h);
  return camera.worldToScreen(wp.x, wp.y);
}

/**
 * Resolve viewport dimensions from explicit `viewport` arg or `camera`.
 */
function resolveViewport(camera, viewport) {
  const w = Number.isFinite(viewport?.width)
    ? viewport.width
    : Number.isFinite(viewport?.w)
      ? viewport.w
      : Number.isFinite(camera?.viewW)
        ? camera.viewW
        : 1280;
  const h = Number.isFinite(viewport?.height)
    ? viewport.height
    : Number.isFinite(viewport?.h)
      ? viewport.h
      : Number.isFinite(camera?.viewH)
        ? camera.viewH
        : 720;
  return { w, h };
}

/**
 * Normalize a point object or [x, y] tuple into `{ x, y, z }`.
 */
function normPt(p) {
  if (!p) return null;
  if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
    return { x: p[0], y: p[1], z: Number.isFinite(p[2]) ? p[2] : 0 };
  }
  if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
    return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 0 };
  }
  return null;
}

/**
 * Extract `{ p0, p1, p2, p3 }` cubic Bézier control points from a segment record.
 */
function extractControlPoints(seg, nodesById) {
  if (!seg) return null;
  let p0 = normPt(seg.p0);
  let p1 = normPt(seg.p1 || seg.c1 || seg.cp1);
  let p2 = normPt(seg.p2 || seg.c2 || seg.cp2);
  let p3 = normPt(seg.p3);

  if ((!p0 || !p3) && Array.isArray(seg.points) && seg.points.length >= 4) {
    p0 = normPt(seg.points[0]);
    p1 = normPt(seg.points[1]);
    p2 = normPt(seg.points[2]);
    p3 = normPt(seg.points[3]);
  } else if ((!p0 || !p3) && Array.isArray(seg.pts) && seg.pts.length >= 4) {
    p0 = normPt(seg.pts[0]);
    p1 = normPt(seg.pts[1]);
    p2 = normPt(seg.pts[2]);
    p3 = normPt(seg.pts[3]);
  }

  if (!p0 && seg.fromNodeId != null && nodesById) {
    p0 = normPt(nodesById.get(seg.fromNodeId));
  }
  if (!p3 && seg.toNodeId != null && nodesById) {
    p3 = normPt(nodesById.get(seg.toNodeId));
  }
  if (!p0 && seg.from) p0 = normPt(seg.from);
  if (!p3 && seg.to) p3 = normPt(seg.to);

  if (!p0 || !p3) return null;

  if (!p1) {
    p1 = {
      x: p0.x + (p3.x - p0.x) / 3,
      y: p0.y + (p3.y - p0.y) / 3,
      z: p0.z + (p3.z - p0.z) / 3,
    };
  }
  if (!p2) {
    p2 = {
      x: p0.x + ((p3.x - p0.x) * 2) / 3,
      y: p0.y + ((p3.y - p0.y) * 2) / 3,
      z: p0.z + ((p3.z - p0.z) * 2) / 3,
    };
  }
  return { p0, p1, p2, p3 };
}

/**
 * Defensively evaluate cubic Bézier point using imported `evalCubicBezier`.
 */
function safeEvalPoint(p0, p1, p2, p3, t) {
  if (typeof evalCubicBezier === 'function') {
    try {
      const res = evalCubicBezier(p0, p1, p2, p3, t);
      if (res && Number.isFinite(res.x) && Number.isFinite(res.y)) {
        return { x: res.x, y: res.y, z: Number.isFinite(res.z) ? res.z : 0 };
      }
    } catch {
      // Fallback below
    }
  }
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  return {
    x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
    y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y,
    z: uu * u * p0.z + 3 * uu * t * p1.z + 3 * u * tt * p2.z + tt * t * p3.z,
  };
}

/**
 * Defensively evaluate cubic Bézier tangent using imported `evalCubicBezierTangent`.
 */
function safeEvalTangent(p0, p1, p2, p3, t) {
  if (typeof evalCubicBezierTangent === 'function') {
    try {
      const res = evalCubicBezierTangent(p0, p1, p2, p3, t);
      if (res && Number.isFinite(res.dx) && Number.isFinite(res.dy)) {
        return { x: res.dx, y: res.dy };
      }
      if (res && Number.isFinite(res.x) && Number.isFinite(res.y)) {
        return { x: res.x, y: res.y };
      }
    } catch {
      // Fallback below
    }
  }
  const u = 1 - t;
  return {
    x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
  };
}

/**
 * Sample a cubic Bézier segment into projected screen-space points, normals,
 * water-crossing flags, and bounding box.
 */
function sampleProjectedSegment(state, camera, heights, ctrl, elevated, samples = DEFAULT_SAMPLES) {
  const { p0, p1, p2, p3 } = ctrl;
  const pts = [];
  const waterFlags = [];
  let crossesWater = false;

  // First pass: check water crossing so bridge deck elevates cleanly over water
  const worldSamples = new Array(samples + 1);
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const wp = safeEvalPoint(p0, p1, p2, p3, t);
    const overWater = isWaterAtTile(state, wp.x, wp.y);
    if (overWater) crossesWater = true;
    waterFlags.push(overWater);
    worldSamples[i] = { wp, t, overWater };
  }

  const isBridge = elevated || crossesWater;
  const groundPts = isBridge ? [] : null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i <= samples; i++) {
    const { wp, t, overWater } = worldSamples[i];
    const tang = safeEvalTangent(p0, p1, p2, p3, t);
    const bridgeArch = crossesWater && !elevated ? Math.sin(Math.PI * t) * 0.95 + (overWater ? 0.45 : 0) : 0;
    const elevOffset = elevated ? 1.5 : bridgeArch;
    const zTotal = (wp.z || 0) + elevOffset;
    const sp = projectTile(state, camera, heights, wp.x, wp.y, zTotal);

    const stx = tang.x - tang.y;
    const sty = (tang.x + tang.y) * 0.5;
    const tLen = Math.hypot(stx, sty) || 1;
    const tx = stx / tLen;
    const ty = sty / tLen;

    pts.push({
      x: sp.x,
      y: sp.y,
      tx,
      ty,
      nx: -ty,
      ny: tx,
      overWater,
    });

    if (sp.x < minX) minX = sp.x;
    if (sp.x > maxX) maxX = sp.x;
    if (sp.y < minY) minY = sp.y;
    if (sp.y > maxY) maxY = sp.y;

    if (groundPts) {
      const gp = projectTile(state, camera, heights, wp.x, wp.y, 0);
      groundPts.push(gp);
      if (gp.y > maxY) maxY = gp.y;
    }
  }

  return { pts, groundPts, waterFlags, crossesWater, isBridge, minX, maxX, minY, maxY };
}

/**
 * Trace a polyline path from an array of `{ x, y }` screen points.
 */
function tracePolyline(ctx, pts) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
}

/**
 * Trace an offset rail/edge polyline using per-vertex screen normals.
 */
function traceOffsetPolyline(ctx, pts, offset) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x + pts[0].nx * offset, pts[0].y + pts[0].ny * offset);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x + pts[i].nx * offset, pts[i].y + pts[i].ny * offset);
  }
}

/**
 * Draw bridge deck shadow, piers, water ripples, and side parapets for elevated / water-crossing spans.
 */
function drawBridgeSupport(ctx, sampled, zoom, deckWidth) {
  const { pts, groundPts, crossesWater } = sampled;
  if (!groundPts || groundPts.length !== pts.length) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Soft shadow on water/ground beneath bridge deck
  tracePolyline(ctx, groundPts);
  ctx.strokeStyle = crossesWater ? 'rgba(15, 23, 42, 0.36)' : 'rgba(15, 23, 42, 0.28)';
  ctx.lineWidth = deckWidth * 1.18;
  ctx.stroke();

  // Piers at regular intervals
  const pierCount = Math.max(3, Math.floor(pts.length / 6));
  const pierW = Math.max(2.2, 3.6 * zoom);

  for (let p = 1; p < pierCount; p++) {
    const idx = Math.floor((pts.length - 1) * (p / pierCount));
    const top = pts[idx];
    const bot = groundPts[idx];
    if (!top || !bot) continue;

    // Pier column
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = pierW;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y + 2 * zoom);
    ctx.lineTo(bot.x, bot.y);
    ctx.stroke();

    // Pier cap highlight
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(1, pierW * 0.45);
    ctx.beginPath();
    ctx.moveTo(top.x - 0.6 * zoom, top.y + 2 * zoom);
    ctx.lineTo(bot.x - 0.6 * zoom, bot.y);
    ctx.stroke();

    // Subtle water wake ring when pier stands in water
    if (top.overWater) {
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
      ctx.lineWidth = Math.max(0.8, 1.1 * zoom);
      ctx.beginPath();
      ctx.ellipse(bot.x, bot.y, 4.2 * zoom, 2.0 * zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Structural bridge girder / deck backing
  tracePolyline(ctx, pts);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = deckWidth + clamp(4.2 * zoom, 1.8, 7.5);
  ctx.stroke();

  // Twin side bridge guardrails / parapets
  const railOff = deckWidth * 0.5 + clamp(1.4 * zoom, 0.8, 2.8);
  for (const side of [-1, 1]) {
    traceOffsetPolyline(ctx, pts, side * railOff);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = clamp(1.3 * zoom, 0.7, 2.4);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw a free-form road segment with era-appropriate cobble/asphalt bed, curbs,
 * dashed centerline, and bridge support when elevated or crossing water.
 */
function drawRoadSegment(ctx, sampled, zoom, elevated, eraIndex) {
  const { pts, isBridge } = sampled;
  const roadW = clamp(12.2 * zoom, 3.4, 26);
  const isEarlyEra = eraIndex <= 3;

  if (isBridge) {
    drawBridgeSupport(ctx, sampled, zoom, roadW);
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Outer curbs / stone edging
  tracePolyline(ctx, pts);
  ctx.strokeStyle = isEarlyEra ? '#a8a29e' : '#94a3b8';
  ctx.lineWidth = roadW + clamp(2.6 * zoom, 1.0, 4.8);
  ctx.stroke();

  // Main roadbed (cobble in early eras, crisp dark asphalt in modern eras)
  tracePolyline(ctx, pts);
  ctx.strokeStyle = isEarlyEra ? '#78716c' : '#1f2937';
  ctx.lineWidth = roadW;
  ctx.stroke();

  // Subtle surface crown highlight
  tracePolyline(ctx, pts);
  ctx.strokeStyle = isEarlyEra ? 'rgba(231, 229, 228, 0.18)' : 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = roadW * 0.62;
  ctx.stroke();

  // Dashed lane markings sampled smoothly along the curve
  tracePolyline(ctx, pts);
  ctx.strokeStyle = isEarlyEra ? '#e7e5e4' : elevated ? '#f8fafc' : '#facc15';
  ctx.lineWidth = clamp(1.35 * zoom, 0.8, 2.6);
  ctx.setLineDash([Math.max(3, 6.5 * zoom), Math.max(2.5, 5.5 * zoom)]);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

/**
 * Draw a free-form railway segment with ballast bed, arc-length-spaced wooden/concrete
 * ties (sleepers), dual metallic steel rails (or cyan maglev guideway in Era 7), and bridge deck.
 */
function drawRailSegment(ctx, sampled, zoom, elevated, eraIndex) {
  const { pts, isBridge } = sampled;
  const ballastW = clamp(12.8 * zoom, 3.6, 28);
  const railGaugeHalf = clamp(2.9 * zoom, 0.9, 6.4);
  const sleeperHalf = clamp(4.8 * zoom, 1.5, 10.6);
  const isMaglevEra = eraIndex >= 7;
  const isModernTies = eraIndex >= 5;

  if (isBridge) {
    drawBridgeSupport(ctx, sampled, zoom, ballastW);
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Crushed stone ballast bed (or sleek concrete viaduct bed for maglev)
  tracePolyline(ctx, pts);
  ctx.strokeStyle = isMaglevEra ? '#334155' : isBridge ? '#475569' : '#6b655e';
  ctx.lineWidth = ballastW;
  ctx.stroke();

  // Evenly arc-length-spaced wooden or concrete ties (sleepers)
  const sleeperStep = Math.max(3.2, 4.6 * zoom);
  let carry = 0;
  ctx.strokeStyle = isMaglevEra ? '#64748b' : isModernTies || isBridge ? '#cbd5e1' : '#78350f';
  ctx.lineWidth = clamp(1.65 * zoom, 0.8, 3.4);
  ctx.lineCap = 'butt';
  ctx.beginPath();

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 0.001) continue;
    let d = carry;
    while (d <= segLen) {
      const f = d / segLen;
      const sx = a.x + (b.x - a.x) * f;
      const sy = a.y + (b.y - a.y) * f;
      const nx = a.nx + (b.nx - a.nx) * f;
      const ny = a.ny + (b.ny - a.ny) * f;
      const nLen = Math.hypot(nx, ny) || 1;
      const ux = (nx / nLen) * sleeperHalf;
      const uy = (ny / nLen) * sleeperHalf;
      ctx.moveTo(sx - ux, sy - uy);
      ctx.lineTo(sx + ux, sy + uy);
      d += sleeperStep;
    }
    carry = d - segLen;
  }
  ctx.stroke();

  // Twin parallel metallic rails (or glowing maglev electromagnetic strips in Era 7)
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const off = side * railGaugeHalf;
    traceOffsetPolyline(ctx, pts, off);
    ctx.strokeStyle = isMaglevEra ? '#0e7490' : '#334155';
    ctx.lineWidth = clamp(2.2 * zoom, 0.9, 4.4);
    ctx.stroke();

    traceOffsetPolyline(ctx, pts, off);
    ctx.strokeStyle = isMaglevEra ? '#67e8f9' : '#e2e8f0';
    ctx.lineWidth = clamp(1.15 * zoom, 0.6, 2.3);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw station/stop platform canopy & warm night lamps at a spline hub/stop node.
 */
function drawStationCanopy(ctx, sx, sy, zoom, kind, nightAlpha) {
  const isRail = kind === 'rail';
  const pw = clamp((isRail ? 18 : 13) * zoom, 6, 36);
  const ph = pw * 0.48;
  const canopyH = clamp((isRail ? 7.5 : 5.5) * zoom, 3, 16);

  ctx.save();
  ctx.translate(sx, sy - clamp(6.5 * zoom, 3, 14));

  // Platform concrete deck
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = clamp(1.0 * zoom, 0.6, 2.0);
  ctx.beginPath();
  ctx.ellipse(0, 0, pw * 0.55, ph * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Canopy support pillars
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = clamp(1.4 * zoom, 0.8, 2.6);
  ctx.beginPath();
  ctx.moveTo(-pw * 0.3, 0);
  ctx.lineTo(-pw * 0.3, -canopyH);
  ctx.moveTo(pw * 0.3, 0);
  ctx.lineTo(pw * 0.3, -canopyH);
  ctx.stroke();

  // Translucent station roof canopy
  ctx.fillStyle = isRail ? 'rgba(30, 64, 175, 0.86)' : 'rgba(15, 118, 110, 0.86)';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = clamp(1.0 * zoom, 0.6, 1.8);
  ctx.beginPath();
  ctx.moveTo(-pw * 0.48, -canopyH + ph * 0.12);
  ctx.lineTo(0, -canopyH - ph * 0.36);
  ctx.lineTo(pw * 0.48, -canopyH + ph * 0.12);
  ctx.lineTo(0, -canopyH + ph * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Platform night lamps & warm light pools
  if (nightAlpha > 0.15) {
    const intensity = clamp((nightAlpha - 0.15) / 0.85, 0, 1);
    const poolR = clamp(15 * zoom, 6, 32);
    const grad = ctx.createRadialGradient(0, -canopyH * 0.25, 1, 0, 0, poolR);
    grad.addColorStop(0, `rgba(253, 224, 71, ${(0.52 * intensity).toFixed(3)})`);
    grad.addColorStop(0.6, `rgba(251, 191, 36, ${(0.2 * intensity).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, poolR, 0, Math.PI * 2);
    ctx.fill();

    // Lamp bulbs under canopy eaves
    ctx.fillStyle = `rgba(255, 251, 235, ${(0.95 * intensity).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(-pw * 0.24, -canopyH + 1.2 * zoom, Math.max(1.0, 1.3 * zoom), 0, Math.PI * 2);
    ctx.arc(pw * 0.24, -canopyH + 1.2 * zoom, Math.max(1.0, 1.3 * zoom), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw rounded junction aprons and station/stop canopies at spline nodes.
 */
function drawSplineNodes(
  ctx,
  state,
  camera,
  heights,
  nodes,
  degreeByNode,
  kindByNode,
  stopNodeIds,
  nightAlpha,
  viewW,
  viewH,
) {
  if (!Array.isArray(nodes) || !nodes.length) return;
  const zoom = camera.zoom || 1;
  const margin = 56 * zoom;

  ctx.save();
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node || !Number.isFinite(node.x) || !Number.isFinite(node.y)) continue;
    const deg = Number.isFinite(node.degree)
      ? node.degree
      : Array.isArray(node.segIds)
        ? node.segIds.length
        : Array.isArray(node.segmentIds)
          ? node.segmentIds.length
          : degreeByNode.get(node.id) || 0;

    const isStop = Boolean(
      node.isStation ||
        node.isStop ||
        node.isHub ||
        node.stationId != null ||
        stopNodeIds.has(node.id),
    );

    if (deg < 2 && !node.isJunction && !isStop) continue;

    const sp = projectTile(state, camera, heights, node.x, node.y, node.z || 0);
    if (sp.x < -margin || sp.x > viewW + margin || sp.y < -margin || sp.y > viewH + margin) {
      continue;
    }

    const kind = node.kind || kindByNode.get(node.id) || 'road';

    if (deg >= 2 || node.isJunction) {
      const rx = clamp(8.2 * zoom, 2.5, 18);
      const ry = rx * 0.52;

      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, rx, ry, 0, 0, Math.PI * 2);
      if (kind === 'rail') {
        ctx.fillStyle = '#6b655e';
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = clamp(1.1 * zoom, 0.7, 2.2);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#1f2937';
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = clamp(1.3 * zoom, 0.8, 2.5);
        ctx.stroke();
      }
    }

    if (isStop || deg >= 3) {
      drawStationCanopy(ctx, sp.x, sp.y, zoom, kind, nightAlpha);
    }
  }
  ctx.restore();
}

/**
 * Convert world tangent angle (radians) to isometric screen rotation angle.
 */
function worldAngleToScreenAngle(angle) {
  const wx = Math.cos(angle);
  const wy = Math.sin(angle);
  const sx = wx - wy;
  const sy = (wx + wy) * 0.5;
  return Math.atan2(sy, sx);
}

/**
 * Resolve multi-car poses for a spline vehicle, supporting:
 *  1. `v.carPoses` computed by `splineVehicles.js`
 *  2. Legacy array `v.cars` of `{ x, y, z, angle }` objects
 *  3. Fallback cubic Bézier sampling behind `v.t` / `v.distOnHop` when `v.cars > 1`
 */
function resolveVehicleCarPoses(v, nodesById, segsById) {
  if (Array.isArray(v.carPoses) && v.carPoses.length > 0) {
    return v.carPoses;
  }
  if (Array.isArray(v.cars) && v.cars.length > 0) {
    return v.cars;
  }

  const carCount = Number.isFinite(v.cars) ? Math.max(1, Math.round(v.cars)) : 1;
  if (carCount > 1 && v.segmentId != null && segsById.has(v.segmentId) && Number.isFinite(v.t)) {
    const seg = segsById.get(v.segmentId);
    const len = Number.isFinite(seg.length) && seg.length > 0 ? seg.length : 10;
    const spacing = Number.isFinite(v.carSpacing) ? v.carSpacing : 1.15;
    const leadDist = clamp(v.t, 0, 1) * len;
    const poses = [];
    for (let c = 0; c < carCount; c++) {
      const d = Math.max(0, leadDist - c * spacing);
      poses.push(sampleSplineAtDistance(seg, nodesById, d, Boolean(v.reversed)));
    }
    return poses;
  }

  if (Number.isFinite(v.x) && Number.isFinite(v.y)) {
    return [{ x: v.x, y: v.y, z: v.z || 0, angle: Number.isFinite(v.angle) ? v.angle : 0 }];
  }
  return [];
}

/**
 * Draw all spline vehicles (era-aware 2.5D road vehicles & multi-car articulated trains).
 */
function drawSplineVehicles(
  ctx,
  state,
  camera,
  heights,
  vehicles,
  nodesById,
  segsById,
  eraIndex,
  nightAlpha,
  timeSec,
  viewW,
  viewH,
) {
  if (!Array.isArray(vehicles) || !vehicles.length) return;
  const zoom = camera.zoom || 1;
  const margin = 84 * zoom;

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v) continue;

    const isRail = v.kind === 'rail' || v.kind === 'train' || v.type === 'train';
    const teamColor = v.color || (isRail ? '#dc2626' : '#f59e0b');
    const poses = resolveVehicleCarPoses(v, nodesById, segsById);
    if (!poses.length) continue;

    // Project all car poses first so couplers render cleanly between cars
    const projected = [];
    for (let c = 0; c < poses.length; c++) {
      const car = poses[c];
      if (!car || !Number.isFinite(car.x) || !Number.isFinite(car.y)) continue;
      const sp = projectTile(state, camera, heights, car.x, car.y, car.z || v.z || 0);
      const sAngle = Number.isFinite(car.angle)
        ? worldAngleToScreenAngle(car.angle)
        : Number.isFinite(v.angle)
          ? worldAngleToScreenAngle(v.angle)
          : 0;
      projected.push({ sp, sAngle, color: car.color || teamColor, index: c });
    }

    // Draw articulated coupler bars between consecutive cars
    if (projected.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = clamp(2.1 * zoom, 1.0, 3.6);
      for (let c = 1; c < projected.length; c++) {
        const a = projected[c - 1].sp;
        const b = projected[c].sp;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw trailing carriages back-to-front, lead engine/locomotive on top
    for (let c = projected.length - 1; c >= 0; c--) {
      const item = projected[c];
      if (
        item.sp.x < -margin ||
        item.sp.x > viewW + margin ||
        item.sp.y < -margin ||
        item.sp.y > viewH + margin
      ) {
        continue;
      }

      drawSplineVehicleModel(ctx, v, {
        x: item.sp.x,
        y: item.sp.y,
        angle: item.sAngle,
        scale: zoom,
        eraIndex,
        nightAlpha,
        timeSec,
        teamColor: item.color,
        isLead: item.index === 0,
        isCarriage: isRail && item.index > 0,
      });
    }
  }
}

/**
 * Build smooth cubic Bézier spans through a list of float preview control points.
 */
function buildPreviewSpans(points) {
  const spans = [];
  if (!Array.isArray(points) || points.length < 2) return spans;
  for (let i = 0; i < points.length - 1; i++) {
    const pPrev = normPt(points[Math.max(0, i - 1)]);
    const p0 = normPt(points[i]);
    const p3 = normPt(points[i + 1]);
    const pNext = normPt(points[Math.min(points.length - 1, i + 2)]);
    if (!p0 || !p3) continue;

    const t0x = (p3.x - (pPrev ? pPrev.x : p0.x)) / 6;
    const t0y = (p3.y - (pPrev ? pPrev.y : p0.y)) / 6;
    const t1x = ((pNext ? pNext.x : p3.x) - p0.x) / 6;
    const t1y = ((pNext ? pNext.y : p3.y) - p0.y) / 6;

    const p1 = { x: p0.x + t0x, y: p0.y + t0y, z: p0.z + (p3.z - p0.z) / 3 };
    const p2 = { x: p3.x - t1x, y: p3.y - t1y, z: p0.z + ((p3.z - p0.z) * 2) / 3 };
    spans.push({ p0, p1, p2, p3 });
  }
  return spans;
}

/**
 * Draw the glowing cyan/gold curved ghost preview with control nodes when building a spline.
 */
function drawSplinePreview(ctx, state, camera, heights, preview) {
  if (!preview) return;
  const zoom = camera.zoom || 1;
  const elevated = Boolean(preview.elevated);
  const valid = preview.valid !== false;
  const isRail = preview.kind === 'rail';

  const glowCol = !valid ? '#f87171' : elevated ? '#facc15' : '#22d3ee';
  const coreCol = !valid ? '#fecaca' : isRail ? '#fef08a' : '#e0f2fe';

  const spans =
    Array.isArray(preview.segments) && preview.segments.length > 0
      ? preview.segments.map((s) => extractControlPoints(s, null)).filter(Boolean)
      : buildPreviewSpans(preview.points);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < spans.length; i++) {
    const sampled = sampleProjectedSegment(state, camera, heights, spans[i], elevated, 20);
    if (!sampled.pts.length) continue;

    if (sampled.isBridge) {
      drawBridgeSupport(ctx, sampled, zoom, clamp(10 * zoom, 3, 20));
    }

    tracePolyline(ctx, sampled.pts);
    ctx.strokeStyle = glowCol;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = clamp(12 * zoom, 4, 24);
    ctx.stroke();

    tracePolyline(ctx, sampled.pts);
    ctx.strokeStyle = coreCol;
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = clamp(2.4 * zoom, 1.3, 4.5);
    ctx.setLineDash([Math.max(4, 7 * zoom), Math.max(3, 5 * zoom)]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const pts = Array.isArray(preview.points) ? preview.points : [];
  ctx.globalAlpha = 0.95;
  for (let i = 0; i < pts.length; i++) {
    const pt = normPt(pts[i]);
    if (!pt) continue;
    const sp = projectTile(state, camera, heights, pt.x, pt.y, (pt.z || 0) + (elevated ? 1.5 : 0));
    const isLast = i === pts.length - 1;
    const r = clamp((isLast ? 5.2 : 4.2) * zoom, 2.8, 9);

    ctx.beginPath();
    ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
    ctx.fillStyle = isLast ? glowCol : '#0f172a';
    ctx.fill();
    ctx.strokeStyle = glowCol;
    ctx.lineWidth = clamp(1.8 * zoom, 1.2, 3);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw the free-form spline road/rail network, water bridges, station canopies,
 * articulated 2.5D spline vehicles, and live build curve preview in screen space.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} state - Game simulation state (`state.splineNet`)
 * @param {object} camera - Camera (`worldToScreen`, `zoom`, `viewW`, `viewH`)
 * @param {{ width?: number, height?: number, w?: number, h?: number, heights?: object }|null} [viewport]
 * @param {object|null} [overlayState=null] - Renderer overlay state (`overlayState.splinePreview`)
 */
export function drawSplineNetLayer(ctx, state, camera, viewport = null, overlayState = null) {
  if (!ctx || !camera) return;

  const splineNet = state?.splineNet;
  const segments = Array.isArray(splineNet?.segments) ? splineNet.segments : [];
  const preview = overlayState?.splinePreview || null;

  if (segments.length === 0 && !preview) return;

  const zoom = camera.zoom || 1;
  const { w: viewW, h: viewH } = resolveViewport(camera, viewport);
  const heights = viewport?.heights || overlayState?.heights || null;
  const margin = 80 * zoom;

  const eraIndex = resolveEraIndex(state);
  const nightAlpha = computeNightAlpha(state);
  const timeSec = (Number.isFinite(state?.tick) ? state.tick : 0) * 0.05;

  const nodes = Array.isArray(splineNet?.nodes) ? splineNet.nodes : [];
  const nodesById = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n && n.id != null) nodesById.set(n.id, n);
  }

  const segsById = new Map();
  const degreeByNode = new Map();
  const kindByNode = new Map();

  // Collect route stop nodes from active spline vehicles so termini get canopies/lamps
  const stopNodeIds = new Set();
  const vehicles = Array.isArray(splineNet?.vehicles) ? splineNet.vehicles : [];
  for (let i = 0; i < vehicles.length; i++) {
    const r = vehicles[i]?.routeNodeIds;
    if (Array.isArray(r)) {
      for (let j = 0; j < r.length; j++) stopNodeIds.add(r[j]);
    }
  }

  const groundRenderList = [];
  const elevatedRenderList = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg) continue;
    if (seg.id != null) segsById.set(seg.id, seg);

    if (seg.fromNodeId != null) {
      degreeByNode.set(seg.fromNodeId, (degreeByNode.get(seg.fromNodeId) || 0) + 1);
      if (!kindByNode.has(seg.fromNodeId)) kindByNode.set(seg.fromNodeId, seg.kind || 'road');
    }
    if (seg.toNodeId != null) {
      degreeByNode.set(seg.toNodeId, (degreeByNode.get(seg.toNodeId) || 0) + 1);
      if (!kindByNode.has(seg.toNodeId)) kindByNode.set(seg.toNodeId, seg.kind || 'road');
    }

    const ctrl = extractControlPoints(seg, nodesById);
    if (!ctrl) continue;

    const elevated = Boolean(seg.elevated || seg.isBridge);
    const sampled = sampleProjectedSegment(state, camera, heights, ctrl, elevated, DEFAULT_SAMPLES);
    if (
      sampled.maxX < -margin ||
      sampled.minX > viewW + margin ||
      sampled.maxY < -margin ||
      sampled.minY > viewH + margin
    ) {
      continue;
    }

    const entry = { seg, sampled, elevated };
    if (elevated || sampled.crossesWater) elevatedRenderList.push(entry);
    else groundRenderList.push(entry);
  }

  // 1. Ground spline roads & railways
  for (let i = 0; i < groundRenderList.length; i++) {
    const { seg, sampled } = groundRenderList[i];
    if (seg.kind === 'rail') drawRailSegment(ctx, sampled, zoom, false, eraIndex);
    else drawRoadSegment(ctx, sampled, zoom, false, eraIndex);
  }

  // 2. Junction aprons & station/stop canopies + night lamps
  drawSplineNodes(
    ctx,
    state,
    camera,
    heights,
    nodes,
    degreeByNode,
    kindByNode,
    stopNodeIds,
    nightAlpha,
    viewW,
    viewH,
  );

  // 3. Elevated overpass & water-crossing bridge segments
  for (let i = 0; i < elevatedRenderList.length; i++) {
    const { seg, sampled, elevated } = elevatedRenderList[i];
    if (seg.kind === 'rail') drawRailSegment(ctx, sampled, zoom, elevated, eraIndex);
    else drawRoadSegment(ctx, sampled, zoom, elevated, eraIndex);
  }

  // 4. Era-aware 2.5D spline vehicles & articulated multi-car trains
  drawSplineVehicles(
    ctx,
    state,
    camera,
    heights,
    vehicles,
    nodesById,
    segsById,
    eraIndex,
    nightAlpha,
    timeSec,
    viewW,
    viewH,
  );

  // 5. Live curve preview when building
  if (preview) {
    drawSplinePreview(ctx, state, camera, heights, preview);
  }
}
