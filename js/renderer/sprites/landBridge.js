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

export function drawLandBridgeDeck(ctx, tile, sx, groundSy, heights, map, x, y) {
  if (tile.bridgeDeck === undefined) return;
  const c = deckCorners(tile);
  const baseSy = (x + y) * HALF_H;

  const onRoad = tile.overBridge ? tile.overBridge === 'road' : (!tile.rail && !!tile.road);
  const deckBits = tile.overBits || (onRoad ? tile.road : tile.rail);
  const isSteel = tile.bridgeType && /girder|steel|suspension|cantilever|tubular/.test(tile.bridgeType);

  ctx.save();

  // 1. Concrete / steel piers down to terrain or water (non-ramp elevated decks only)
  const piers = landBridgeTilePiers(tile, sx, heights, x, y);
  if (piers.length) {
    ctx.fillStyle = isSteel ? '#475569' : '#94a3b8';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    for (const p of piers) {
      ctx.fillRect(p.x, p.y0, p.w, p.y1 - p.y0);
      ctx.strokeRect(p.x, p.y0, p.w, p.y1 - p.y0);
    }
  }

  // 2. Deck slab (supports flat AND sloped ramp corners [hN, hE, hS, hW])
  const ptN = [sx,          baseSy - HALF_H - c[0] * HEIGHT_STEP];
  const ptE = [sx + HALF_W, baseSy          - c[1] * HEIGHT_STEP];
  const ptS = [sx,          baseSy + HALF_H - c[2] * HEIGHT_STEP];
  const ptW = [sx - HALF_W, baseSy          - c[3] * HEIGHT_STEP];

  // Side girder thickness (south-east & south-west fascia faces for 3D depth)
  const thick = 4;
  ctx.fillStyle = isSteel ? '#334155' : '#64748b';
  ctx.beginPath();
  ctx.moveTo(ptW[0], ptW[1]);
  ctx.lineTo(ptS[0], ptS[1]);
  ctx.lineTo(ptS[0], ptS[1] + thick);
  ctx.lineTo(ptW[0], ptW[1] + thick);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = isSteel ? '#1e293b' : '#475569';
  ctx.beginPath();
  ctx.moveTo(ptS[0], ptS[1]);
  ctx.lineTo(ptE[0], ptE[1]);
  ctx.lineTo(ptE[0], ptE[1] + thick);
  ctx.lineTo(ptS[0], ptS[1] + thick);
  ctx.closePath();
  ctx.fill();

  // Top deck surface
  ctx.fillStyle = isSteel ? '#475569' : '#64748b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ptN[0], ptN[1]);
  ctx.lineTo(ptE[0], ptE[1]);
  ctx.lineTo(ptS[0], ptS[1]);
  ctx.lineTo(ptW[0], ptW[1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 3. Road or Rail surface draped cleanly on the flat or sloped deck
  const s = onRoad ? roadSprite(deckBits, (tile.roadLanes || tile.lanes) >= 4 ? 3 : 2, 0) : railSprite(deckBits);
  if (s) {
    drawSloped(ctx, s, sx, baseSy, c);
  }

  ctx.restore();
}
