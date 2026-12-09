/**
 * Renderer for player valley & RCT-style curved/elevated/ramped bridges.
 * Supports straight decks, curved 90-degree bridge decks, sloped ramps,
 * overpass decks (overBits), parapets, and support piers down to terrain/water.
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../iso.js';
import { railSprite, roadSprite } from './transport.js';
import { drawSloped, smoothSlopes } from '../slope.js';

/**
 * Terrain height (levels) at tile-local (u, v) in [0, 1]^2 from corners [hN, hE, hS, hW],
 * matching Heights.surfaceH (smooth bilinear when smoothSlopes(), else 2 triangles along N-S).
 */
export function groundHAt(c, u, v) {
  const [hN, hE, hS, hW] = c;
  if (smoothSlopes()) {
    return hN * (1 - u) * (1 - v) + hE * u * (1 - v) + hS * u * v + hW * (1 - u) * v;
  }
  if (u >= v) return hN + (hE - hN) * u + (hS - hE) * v;
  return hN + (hS - hW) * u + (hW - hN) * v;
}

/** Corner heights [hN, hE, hS, hW] for a flat or RCT-ramped bridge deck. */
export function deckCorners(tile) {
  if (tile.bridgeRamp) {
    const { dir, fromH, toH } = tile.bridgeRamp;
    // dir 0=N (S->N), 1=E (W->E), 2=S (N->S), 3=W (E->W)
    if (dir === 0) return [toH, toH, fromH, fromH];
    if (dir === 1) return [fromH, toH, toH, fromH];
    if (dir === 2) return [fromH, fromH, toH, toH];
    return [toH, fromH, fromH, toH];
  }
  const h = tile.bridgeDeck;
  return [h, h, h, h];
}

/**
 * Pier rectangles (screen px) from the deck underside (deckSy) down to the ground (groundY, scalar or
 * [groundYL, groundYR], + 4 px embed) at the two front edges of the tile.
 * Pure: used by drawLandBridgeDeck for every elevated non-ramp deck (straight and curved).
 * Returns [] when the deck is not above the ground.
 */
export function landBridgePiers(sx, deckSy, groundY, isSteel = false) {
  const w = isSteel ? 3.5 : 4.5;
  const off = 10;
  // top = the deck underside at that x (the slab edge at |dx| plus the 4 px fascia), so a pier never overlaps the slab
  const y0 = deckSy + HALF_H * (1 - off / HALF_W) + 4;
  const [gL, gR] = Array.isArray(groundY) ? groundY : [groundY, groundY];
  const out = [];
  for (const [px, gy] of [[sx - off, gL], [sx + off, gR]]) {
    const y1 = gy + HALF_H * (1 - off / HALF_W) + 4; // ground edge at that x (+ embed)
    if (y1 > y0 + 2) out.push({ x: px - w / 2, w, y0, y1 });
  }
  return out;
}

/** Pier rectangles for a tile using its actual corner heights under each pier (empty for ramps/ground). */
export function landBridgeTilePiers(tile, sx, heights, x, y) {
  if (tile.bridgeDeck === undefined || tile.bridgeRamp) return [];
  const c = deckCorners(tile);
  const h = (c[0] + c[1] + c[2] + c[3]) / 4;
  const fallbackH = tile.terrain === 'water' ? (tile.waterH ?? 0) : tile.height;
  const tc = heights ? heights.tileCorners(x, y) : [fallbackH, fallbackH, fallbackH, fallbackH];
  const baseSy = (x + y) * HALF_H;
  const deckSy = baseSy - h * HEIGHT_STEP;
  const offFrac = 10 / HALF_W;
  const groundYL = baseSy - groundHAt(tc, 1 - offFrac, 1) * HEIGHT_STEP;
  const groundYR = baseSy - groundHAt(tc, 1, 1 - offFrac) * HEIGHT_STEP;
  const isSteel = !!(tile.bridgeType && /girder|steel|suspension|cantilever|tubular/.test(tile.bridgeType));
  return landBridgePiers(sx, deckSy, [groundYL, groundYR], isSteel);
}

/** Draw translucent cast-shadow diamond projected onto terrain corners tc. */
export function drawDeckGroundShadow(ctx, sx, baseSy, tc) {
  if (!ctx || !tc) return;
  const gN = [sx,          baseSy - HALF_H - tc[0] * HEIGHT_STEP];
  const gE = [sx + HALF_W, baseSy          - tc[1] * HEIGHT_STEP];
  const gS = [sx,          baseSy + HALF_H - tc[2] * HEIGHT_STEP];
  const gW = [sx - HALF_W, baseSy          - tc[3] * HEIGHT_STEP];

  ctx.fillStyle = 'rgba(12, 18, 28, 0.22)';
  ctx.beginPath();
  ctx.moveTo(gN[0], gN[1]);
  ctx.lineTo(gE[0], gE[1]);
  ctx.lineTo(gS[0], gS[1]);
  ctx.lineTo(gW[0], gW[1]);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();
}

/**
 * Draw solid sloped masonry/concrete retaining embankment side-walls along visible front
 * edges (SW & SE) of a bridge ramp down to terrain corners tc, with horizontal stone course
 * ticks and a ground-contact AO shadow line.
 */
export function drawRampAbutment(ctx, sx, baseSy, c, tc, isSteel) {
  if (!ctx || !c || !tc) return;
  const ptE = [sx + HALF_W, baseSy          - c[1] * HEIGHT_STEP];
  const ptS = [sx,          baseSy + HALF_H - c[2] * HEIGHT_STEP];
  const ptW = [sx - HALF_W, baseSy          - c[3] * HEIGHT_STEP];

  const gE = [sx + HALF_W, baseSy          - tc[1] * HEIGHT_STEP];
  const gS = [sx,          baseSy + HALF_H - tc[2] * HEIGHT_STEP];
  const gW = [sx - HALF_W, baseSy          - tc[3] * HEIGHT_STEP];

  const hasSW = c[3] > tc[3] + 0.02 || c[2] > tc[2] + 0.02;
  const hasSE = c[2] > tc[2] + 0.02 || c[1] > tc[1] + 0.02;

  const drawWallFace = (topA, topB, botA, botB, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(topA[0], topA[1]);
    ctx.lineTo(topB[0], topB[1]);
    ctx.lineTo(botB[0], botB[1]);
    ctx.lineTo(botA[0], botA[1]);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();

    // Horizontal stone course ticks interpolated between deck edge and terrain base
    const maxDrop = Math.max(botA[1] - topA[1], botB[1] - topB[1]);
    if (maxDrop >= 3.5) {
      const steps = Math.max(2, Math.floor(maxDrop / 4.0));
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.38)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      for (let i = 1; i < steps; i++) {
        const f = i / steps;
        const x0 = topA[0] + (botA[0] - topA[0]) * f;
        const y0 = topA[1] + (botA[1] - topA[1]) * f;
        const x1 = topB[0] + (botB[0] - topB[0]) * f;
        const y1 = topB[1] + (botB[1] - topB[1]) * f;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }

    // Ground-contact AO shadow line along base
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(botA[0], botA[1]);
    ctx.lineTo(botB[0], botB[1]);
    ctx.stroke();
  };

  if (hasSW) drawWallFace(ptW, ptS, gW, gS, isSteel ? '#475569' : '#94a3b8');
  if (hasSE) drawWallFace(ptS, ptE, gS, gE, isSteel ? '#334155' : '#64748b');
}

/** Draw an architectural masonry or steel pier with stepped footing, shaft relief, cap, and base shadow. */
function drawArchitecturalPier(ctx, p, isSteel, isWater) {
  const pw = p.w;
  const ph = p.y1 - p.y0;
  const cx = p.x + pw / 2;

  // Water or ground contact shadow at the pier base
  if (isWater) {
    ctx.fillStyle = 'rgba(12, 28, 44, 0.36)';
    ctx.fillRect(p.x - 2.5, p.y1 - 1, pw + 5, 2.5);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(p.x - 3.5, p.y1 + 1.5);
    ctx.lineTo(p.x + pw + 3.5, p.y1 + 1.5);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.fillRect(p.x - 1.5, p.y1 - 0.5, pw + 4.5, 2.5);
  }

  // Stepped footing at base
  const footH = Math.min(3.5, ph * 0.35);
  if (ph >= 5) {
    ctx.fillStyle = isSteel ? '#475569' : '#64748b';
    ctx.fillRect(p.x - 2, p.y1 - footH * 0.55, pw + 4, footH * 0.55 + 0.5);
    ctx.fillStyle = isSteel ? '#64748b' : '#94a3b8';
    ctx.fillRect(p.x - 1, p.y1 - footH, pw + 2, footH * 0.5);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(p.x - 2, p.y1 - footH * 0.55, pw + 4, footH * 0.55 + 0.5);
  }

  // Pier shaft (between cap and footing)
  const capH = Math.min(2.5, ph * 0.3);
  const shaftTop = p.y0 + capH;
  const shaftBot = p.y1 - (ph >= 5 ? footH : 0);
  const shaftH = Math.max(1, shaftBot - shaftTop);

  if (isSteel) {
    // Steel trestle/bent column with lit left flange and dark shaded web
    ctx.fillStyle = '#475569';
    ctx.fillRect(p.x, shaftTop, pw, shaftH);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(p.x, shaftTop, 1.1, shaftH);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(p.x + pw - 1.1, shaftTop, 1.1, shaftH);
    // X-bracing diagonals & gusset/rivet plates on taller steel piers
    if (shaftH >= 8) {
      let prevY = shaftTop + 1;
      for (let y = shaftTop + 6; y < shaftBot - 1; y += 7) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(p.x + 0.5, prevY);
        ctx.lineTo(p.x + pw - 0.5, y);
        ctx.moveTo(p.x + pw - 0.5, prevY);
        ctx.lineTo(p.x + 0.5, y);
        ctx.stroke();
        ctx.fillStyle = '#334155';
        ctx.fillRect(p.x - 0.3, y, pw + 0.6, 1.1);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(p.x + 0.2, y + 0.2, 0.55, 0.55);
        ctx.fillRect(p.x + pw - 0.75, y + 0.2, 0.55, 0.55);
        prevY = y + 1.0;
      }
    }
  } else {
    // Architectural masonry pier with sunlit left face, shaded right face, and ashlar courses
    const mw = pw + 0.8;
    const mx = cx - mw / 2;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(mx, shaftTop, mw, shaftH);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(mx, shaftTop, 1.3, shaftH);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(mx + mw - 1.5, shaftTop, 1.5, shaftH);
    // Subtle recessed central arch niche on tall masonry piers
    if (shaftH >= 12) {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.24)';
      ctx.fillRect(cx - 0.8, shaftTop + 2.5, 1.6, shaftH - 4.5);
    }
    // Horizontal masonry course lines & alternating vertical ashlar joints
    ctx.fillStyle = 'rgba(51, 65, 85, 0.42)';
    let prevCourseY = shaftTop;
    let rowIdx = 0;
    for (let y = shaftTop + 4; y < shaftBot - 1; y += 4.5) {
      ctx.fillRect(mx, y, mw, 0.7);
      const jx = rowIdx % 2 === 0 ? mx + mw * 0.35 : mx + mw * 0.62;
      ctx.fillRect(jx, prevCourseY, 0.6, y - prevCourseY);
      prevCourseY = y + 0.7;
      rowIdx++;
    }
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(mx, shaftTop, mw, shaftH);
  }

  // Cap-underside AO shadow beneath pier capital
  if (shaftH >= 2) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
    ctx.fillRect(p.x - 0.6, shaftTop, pw + 1.2, 1.3);
  }

  // Stone / steel pier cap (bearing bolster / corbelled capital)
  ctx.fillStyle = isSteel ? '#64748b' : '#cbd5e1';
  ctx.fillRect(p.x - 1.5, p.y0, pw + 3, capH);
  ctx.fillStyle = isSteel ? '#94a3b8' : '#e7dfd1';
  ctx.fillRect(p.x - 1.5, p.y0, pw + 3, 0.8);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.7;
  ctx.strokeRect(p.x - 1.5, p.y0, pw + 3, capH);
}

/** Draw an architectural masonry arch or steel arch rib spanning between two piers. */
function drawPierSpanArch(ctx, pL, pR, isSteel) {
  const x0 = pL.x + pL.w;
  const x1 = pR.x;
  if (x1 - x0 < 6) return;
  const yTop = Math.max(pL.y0, pR.y0) - 0.5;
  const avail = Math.min(pL.y1, pR.y1) - yTop;
  if (avail < 12) return;
  const archDrop = Math.min(7.5, avail * 0.35);
  const cx = (x0 + x1) / 2;

  if (isSteel) {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0, yTop + archDrop);
    ctx.quadraticCurveTo(cx, yTop - 1, x1, yTop + archDrop);
    ctx.stroke();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x0, yTop + archDrop - 0.6);
    ctx.quadraticCurveTo(cx, yTop - 1.5, x1, yTop + archDrop - 0.6);
    ctx.stroke();
  } else {
    // Spandrel infill + stone voussoir arch ring
    ctx.fillStyle = 'rgba(71, 85, 105, 0.42)';
    ctx.beginPath();
    ctx.moveTo(x0, yTop);
    ctx.lineTo(x1, yTop);
    ctx.lineTo(x1, yTop + archDrop);
    ctx.quadraticCurveTo(cx, yTop - 0.5, x0, yTop + archDrop);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, yTop + archDrop);
    ctx.quadraticCurveTo(cx, yTop - 0.5, x1, yTop + archDrop);
    ctx.stroke();

    // Radial voussoir & central keystone ticks along masonry arch
    const cyCtrl = yTop - 0.5;
    const yEnd = yTop + archDrop;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const t of [0.18, 0.34, 0.5, 0.66, 0.82]) {
      const omt = 1 - t;
      const px = omt * omt * x0 + 2 * omt * t * cx + t * t * x1;
      const py = omt * omt * yEnd + 2 * omt * t * cyCtrl + t * t * yEnd;
      const tx = 2 * omt * (cx - x0) + 2 * t * (x1 - cx);
      const ty = 2 * omt * (cyCtrl - yEnd) + 2 * t * (yEnd - cyCtrl);
      const tl = Math.hypot(tx, ty) || 1;
      const nx = -ty / tl;
      const ny = tx / tl;
      const tickLen = t === 0.5 ? 1.8 : 1.2;
      ctx.moveTo(px - nx * tickLen * 0.5, py - ny * tickLen * 0.5);
      ctx.lineTo(px + nx * tickLen, py + ny * tickLen);
    }
    ctx.stroke();
    // Highlighted central keystone
    const kx = 0.25 * x0 + 0.5 * cx + 0.25 * x1;
    const ky = 0.25 * yEnd + 0.5 * cyCtrl + 0.25 * yEnd;
    ctx.fillStyle = '#e7dfd1';
    ctx.fillRect(kx - 0.9, ky - 1.1, 1.8, 2.0);
  }
}

/** Draw crisp parapet railing along one deck edge [a, b]. */
function drawDeckParapetEdge(ctx, a, b, isSteel, isFront) {
  const h = isSteel ? 4.2 : 3.2;
  if (isSteel) {
    // Stanchion posts
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - h);
      ctx.stroke();
    }
    // Mid rail
    ctx.strokeStyle = isFront ? '#64748b' : '#475569';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - h * 0.52);
    ctx.lineTo(b[0], b[1] - h * 0.52);
    ctx.stroke();
    // Crisp metallic top rail + inner-shadow kerb line
    ctx.strokeStyle = isFront ? '#e2e8f0' : '#94a3b8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - h);
    ctx.lineTo(b[0], b[1] - h);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - 0.4);
    ctx.lineTo(b[0], b[1] - 0.4);
    ctx.stroke();
    // Bolted splice-plate ticks along steel parapet rails
    for (const t of [0.25, 0.75]) {
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px - 0.9, py - h - 0.3, 1.8, 1.5);
      ctx.fillRect(px - 0.8, py - h * 0.52 - 0.5, 1.6, 1.1);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(px - 0.3, py - h + 0.1, 0.6, 0.6);
    }
  } else {
    // Solid masonry parapet wall with warm stone coping rail
    ctx.fillStyle = isFront ? 'rgba(100, 116, 139, 0.9)' : 'rgba(71, 85, 105, 0.85)';
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(b[0], b[1] - h);
    ctx.lineTo(a[0], a[1] - h);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();

    // Pilaster ticks
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.8;
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - h);
      ctx.stroke();
    }

    // Warm stone coping highlight + parapet inner-shadow line
    ctx.strokeStyle = isFront ? '#e7dfd1' : '#cbd5e1';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - h);
    ctx.lineTo(b[0], b[1] - h);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1] - h + 1.0);
    ctx.lineTo(b[0], b[1] - h + 1.0);
    ctx.moveTo(a[0], a[1] - 0.4);
    ctx.lineTo(b[0], b[1] - 0.4);
    ctx.stroke();

    // 1px drainage scupper notches along masonry parapet base
    ctx.fillStyle = '#0f172a';
    for (const t of [0.25, 0.75]) {
      const px = a[0] + (b[0] - a[0]) * t;
      const py = a[1] + (b[1] - a[1]) * t;
      ctx.fillRect(px - 0.8, py - 1.0, 1.6, 1.0);
    }
  }
}

/**
 * Back pass of a land bridge deck: cast shadow, piers/ramp abutment, deck slab, back parapet, and road/rail surface.
 * Invoke BEFORE vehicles on diagonal d so vehicles ride on top of the deck and behind front parapets.
 */
export function drawLandBridgeBack(ctx, tile, sx, groundSy, heights, map, x, y) {
  if (tile.bridgeDeck === undefined) return;
  const c = deckCorners(tile);
  const baseSy = (x + y) * HALF_H;

  const onRoad = tile.overBridge ? tile.overBridge === 'road' : (!tile.rail && !!tile.road);
  const deckBits = tile.overBits || (onRoad ? tile.road : tile.rail) || 0;
  const isSteel = !!(tile.bridgeType && /girder|steel|suspension|cantilever|tubular/.test(tile.bridgeType));
  const isWater = tile.terrain === 'water';

  const fallbackH = tile.terrain === 'water' ? (tile.waterH ?? 0) : (tile.height ?? 0);
  const tc = heights ? heights.tileCorners(x, y) : [fallbackH, fallbackH, fallbackH, fallbackH];
  const deckAvg = (c[0] + c[1] + c[2] + c[3]) * 0.25;
  const groundAvg = (tc[0] + tc[1] + tc[2] + tc[3]) * 0.25;

  ctx.save();

  // 0. Translucent cast-shadow diamond projected onto terrain corners when deck sits >= 0.25 levels above ground
  if (deckAvg - groundAvg >= 0.25) {
    drawDeckGroundShadow(ctx, sx, baseSy, tc);
  }

  // 1. Architectural masonry / steel piers (non-ramp) OR sloped retaining embankment side-walls (ramps)
  if (tile.bridgeRamp) {
    drawRampAbutment(ctx, sx, baseSy, c, tc, isSteel);
  } else {
    const piers = landBridgeTilePiers(tile, sx, heights, x, y);
    if (piers.length === 2) {
      drawPierSpanArch(ctx, piers[0], piers[1], isSteel);
    }
    for (const p of piers) {
      drawArchitecturalPier(ctx, p, isSteel, isWater);
    }
  }

  // 2. Deck slab (supports flat AND sloped ramp corners [hN, hE, hS, hW])
  const ptN = [sx,          baseSy - HALF_H - c[0] * HEIGHT_STEP];
  const ptE = [sx + HALF_W, baseSy          - c[1] * HEIGHT_STEP];
  const ptS = [sx,          baseSy + HALF_H - c[2] * HEIGHT_STEP];
  const ptW = [sx - HALF_W, baseSy          - c[3] * HEIGHT_STEP];

  // Side girder thickness (south-west & south-east fascia faces for 3D depth)
  const thick = 4;
  ctx.fillStyle = isSteel ? '#334155' : '#64748b';
  ctx.beginPath();
  ctx.moveTo(ptW[0], ptW[1]);
  ctx.lineTo(ptS[0], ptS[1]);
  ctx.lineTo(ptS[0], ptS[1] + thick);
  ctx.lineTo(ptW[0], ptW[1] + thick);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();

  ctx.fillStyle = isSteel ? '#1e293b' : '#475569';
  ctx.beginPath();
  ctx.moveTo(ptS[0], ptS[1]);
  ctx.lineTo(ptE[0], ptE[1]);
  ctx.lineTo(ptE[0], ptE[1] + thick);
  ctx.lineTo(ptS[0], ptS[1] + thick);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();

  // Warm fascia edge highlights & crisp bottom soffit shadow
  ctx.strokeStyle = isSteel ? '#cbd5e1' : '#e7dfd1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ptW[0], ptW[1] + 0.5);
  ctx.lineTo(ptS[0], ptS[1] + 0.5);
  ctx.stroke();

  ctx.strokeStyle = isSteel ? '#94a3b8' : '#c7bfb1';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(ptS[0], ptS[1] + 0.5);
  ctx.lineTo(ptE[0], ptE[1] + 0.5);
  ctx.stroke();

  // Vertical web stiffener ribs on steel deck fascias / stone course ticks on masonry fascias
  if (isSteel) {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (const [f0, f1] of [[ptW, ptS], [ptS, ptE]]) {
      for (const t of [0.2, 0.4, 0.6, 0.8]) {
        const fx = f0[0] + (f1[0] - f0[0]) * t;
        const fy = f0[1] + (f1[1] - f0[1]) * t;
        ctx.moveTo(fx, fy + 0.6);
        ctx.lineTo(fx, fy + thick - 0.3);
      }
    }
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.40)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(ptW[0], ptW[1] + thick * 0.5);
    ctx.lineTo(ptS[0], ptS[1] + thick * 0.5);
    ctx.lineTo(ptE[0], ptE[1] + thick * 0.5);
    for (const [f0, f1] of [[ptW, ptS], [ptS, ptE]]) {
      for (const t of [0.25, 0.55, 0.85]) {
        const fx = f0[0] + (f1[0] - f0[0]) * t;
        const fy = f0[1] + (f1[1] - f0[1]) * t;
        ctx.moveTo(fx, fy + 0.5);
        ctx.lineTo(fx, fy + thick * 0.5);
      }
    }
    ctx.stroke();
  }

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(ptW[0], ptW[1] + thick);
  ctx.lineTo(ptS[0], ptS[1] + thick);
  ctx.lineTo(ptE[0], ptE[1] + thick);
  ctx.stroke();

  // Top deck surface
  ctx.fillStyle = isSteel ? '#475569' : '#64748b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ptN[0], ptN[1]);
  ctx.lineTo(ptE[0], ptE[1]);
  ctx.lineTo(ptS[0], ptS[1]);
  ctx.lineTo(ptW[0], ptW[1]);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Back parapet railings (NW = bit 8, NE = bit 1) behind road/rail surface
  if (!(deckBits & 8)) drawDeckParapetEdge(ctx, ptN, ptW, isSteel, false);
  if (!(deckBits & 1)) drawDeckParapetEdge(ctx, ptN, ptE, isSteel, false);

  // 3. Road or Rail surface draped cleanly on the flat or sloped deck
  const s = onRoad ? roadSprite(deckBits, (tile.roadLanes || tile.lanes) >= 4 ? 2 : 3, 0) : railSprite(deckBits);
  if (s) {
    drawSloped(ctx, s, sx, baseSy, c);
  }

  ctx.restore();
}

/**
 * Front pass of a land bridge deck: front parapet railings / truss chords only.
 * Invoke AFTER vehicles on diagonal d so front parapets cleanly overlap vehicle lower hulls.
 */
export function drawLandBridgeFront(ctx, tile, sx, groundSy, heights, map, x, y) {
  if (tile.bridgeDeck === undefined) return;
  const c = deckCorners(tile);
  const baseSy = (x + y) * HALF_H;

  const onRoad = tile.overBridge ? tile.overBridge === 'road' : (!tile.rail && !!tile.road);
  const deckBits = tile.overBits || (onRoad ? tile.road : tile.rail) || 0;
  const hasSW = !(deckBits & 4);
  const hasSE = !(deckBits & 2);
  if (!hasSW && !hasSE) return;

  const isSteel = !!(tile.bridgeType && /girder|steel|suspension|cantilever|tubular/.test(tile.bridgeType));
  const ptE = [sx + HALF_W, baseSy          - c[1] * HEIGHT_STEP];
  const ptS = [sx,          baseSy + HALF_H - c[2] * HEIGHT_STEP];
  const ptW = [sx - HALF_W, baseSy          - c[3] * HEIGHT_STEP];

  ctx.save();
  // Front parapet railings (SW = bit 4, SE = bit 2) in front of road/rail surface and vehicles
  if (hasSW) drawDeckParapetEdge(ctx, ptW, ptS, isSteel, true);
  if (hasSE) drawDeckParapetEdge(ctx, ptS, ptE, isSteel, true);
  ctx.restore();
}

/** Backward-compatible wrapper drawing both back and front passes of a land bridge deck. */
export function drawLandBridgeDeck(ctx, tile, sx, groundSy, heights, map, x, y) {
  if (tile.bridgeDeck === undefined) return;
  drawLandBridgeBack(ctx, tile, sx, groundSy, heights, map, x, y);
  drawLandBridgeFront(ctx, tile, sx, groundSy, heights, map, x, y);
}
