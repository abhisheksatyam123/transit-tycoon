/**
 * Vector bridge decks for the modern road style (renderer/net/roadStyle.js modernRoads()).
 *
 * Replaces the OpenGFX pixel deck on every bridge deck tile. Each tile is drawn
 * as a smooth, anti-aliased slab exactly as wide as the road on it (roadTypes.carriageHalfWidth) plus a
 * kerb/parapet strip, with its SW & SE fascia visible. The road surface is the SVG bridge ribbon from
 * svg/infrastructure/roadArt.js (same look and lane count as the approach road). Railings, trusses,
 * cables, arches, towers and piers are per bridge family (config/transport/bridges.js ids).
 *
 * Geometry: tile-local (cu, cv) in [-0.5, 0.5]^2 with cu along +x and cv along +y. Screen point of
 * (cu, cv) at height z (levels): sx + (cu - cv) * HALF_W, baseSy + (cu + cv) * HALF_H - z * HEIGHT_STEP.
 * Deck corners use the landBridge order [N, E, S, W] so ramps slope with the same bilinear plane.
 * Along = the span axis (N|S mask 5 -> y, E|W mask 10 -> x); perp = across the deck.
 * The camera-facing faces are the perp "+" long face (SE for mask 5, SW for mask 10) and the along "+"
 * end face (SW for mask 5, SE for mask 10).
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { carriageHalfWidth, visualLanes, isPavedRoad } from '../../config/transport/roadTypes.js';
import { makeSprite } from './canvas.js';
import { deckRoadArt, roadCanvasReady, ROAD_PAD_X, ROAD_PAD_Y, ROAD_SEAM } from '../canvasArt/infrastructure/roadArt.js';
import { drawSloped } from '../terrain/slope.js';
import { deckCorners, drawDeckGroundShadow, drawRampAbutment } from './landBridge.js';

// ---------------------------------------------------------------- constants (tile units / levels)
const EXT = 0.006;          // seam overlap along the axis so neighbouring slabs leave no gap
const RAIL_HALF = 0.12;     // rail deck: one track gauge plus ballast shoulders
const ROAD_EDGE = 0.08;     // road deck: kerb + parapet strip beyond the carriageway
const PYLON = 5.5;          // suspension tower height above deck (levels)
const SAG = 0.8;            // suspension main cable height above deck at mid span (levels)
const ARCH = 4.5;           // tubular arch rise at mid span (levels)
const TRUSS_H = 2.4;        // steel truss depth above deck (levels)
const PARAPET_H = 1.0;      // concrete parapet height (levels)

/** Pier interval along the span (tiles); 0 = no piers (suspension uses towers at the ends). */
export const PIER_EVERY = Object.freeze({ timber: 1, concrete: 2, steel: 3, suspension: 0, tubular: 3, masonry: 2 });

const STYLE = Object.freeze({
  masonry: { depth: 0.85, front: '#9a9484', end: '#b0aa98', top: '#bdb7a6', pier: '#a39d8b', shade: '#7d7768', parapet: '#b4ae9c', coping: '#d2ccb9', dark: '#5e5a4e' },
  timber: { depth: 0.55, front: '#5b3a1e', end: '#7a5230', top: '#a77a4a', plank: '#b08352', line: '#4a2f17', rail: '#8a5a2c', pier: '#6b4423', dark: '#3f2814' },
  concrete: { depth: 0.8, front: '#8e969f', end: '#a9b0b8', top: '#c9ced5', pier: '#cfd5dc', shade: '#9aa3ad', parapet: '#d3d9e0', coping: '#eef1f4', dark: '#64748b' },
  steel: { depth: 0.9, front: '#2f3b4c', end: '#3b4a5e', top: '#64748b', pier: '#4b5a6c', truss: '#2b3645', hi: '#94a3b8', dark: '#1e293b' },
  suspension: { depth: 0.35, front: '#5f6b7a', end: '#748294', top: '#8b96a5', pier: '#6b7689', cable: '#e2e8f0', hanger: '#cbd5e1', tower: '#7b8798', dark: '#334155' },
  tubular: { depth: 0.6, front: '#c3c9d1', end: '#d9dee5', top: '#b9c0c9', pier: '#e2e8f0', tube: '#e8edf3', outline: '#475569', dark: '#64748b' },
});
const ASPHALT = '#3c4048';
const BALLAST = '#8f8a7e';

// ---------------------------------------------------------------- pure helpers (exported for tests)

/** Bridge family for a config/transport/bridges.js id; missing / unknown ids (old saves) draw as concrete. */
export function bridgeFamily(type) {
  if (!type) return 'concrete';
  if (type === 'wooden') return 'timber';
  if (/^suspension_steel/.test(type)) return 'suspension';
  if (/^tubular|maglev/.test(type)) return 'tubular';
  if (/stone|masonry|arch|viaduct|brick/.test(type) && !/steel|tubular|maglev|suspension/.test(type)) return 'masonry';
  if (/steel/.test(type) && /girder|cantilever/.test(type)) return 'steel';
  return 'concrete'; // concrete, suspension_concrete, unknown
}

/** Road deck test (same rule as landBridge.js): road bits on the deck, otherwise a rail deck. */
export function isRoadDeck(tile) {
  return tile.overBridge ? tile.overBridge === 'road' : (!tile.rail && !!tile.road);
}

/** Deck connection mask (5 = N|S, 10 = E|W, corners/junctions otherwise). */
export function deckMask(tile) {
  return (tile.overBits || (isRoadDeck(tile) ? tile.road : tile.rail) || 0) & 15;
}

/** Grid direction [dx, dy] of a straight deck (mask 5 -> [0,1], mask 10 -> [1,0]); null otherwise. */
export function straightAxis(mask) {
  if (mask === 5 || mask === 0) return [0, 1];
  if (mask === 10) return [1, 0];
  return null;
}

/** Half width (tile units) of the slab: carriageway + kerb/parapet for roads, ballast for rail. */
export function bridgeDeckHalfWidth(tile) {
  if (!isRoadDeck(tile)) return RAIL_HALF;
  return carriageHalfWidth(visualLanes(tile) || 2) + ROAD_EDGE;
}

/** True when tile k (0 = first deck tile of the span) carries a pier in this family. */
export function isPierTile(family, k) {
  const every = PIER_EVERY[family] ?? PIER_EVERY.concrete;
  return every > 0 && k % every === 0;
}

/**
 * Span containing (x, y) along the direction (dx, dy): walks neighbour tiles while bridgeDeck is set.
 * @returns {{index:number, count:number, first:[number,number], last:[number,number]}} index = position
 *   of (x,y) in the span (0 = first tile), count = number of deck tiles in the span.
 */
export function bridgeSpan(map, x, y, dx, dy) {
  const W = map.width, H = map.height ?? Math.floor(map.tiles.length / W);
  const isDeck = (i, j) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return false;
    const t = map.tiles[j * W + i];
    return !!t && t.bridgeDeck !== undefined;
  };
  let back = 0;
  while (back < 64 && isDeck(x - dx * (back + 1), y - dy * (back + 1))) back++;
  let fwd = 0;
  while (fwd < 64 && isDeck(x + dx * (fwd + 1), y + dy * (fwd + 1))) fwd++;
  return {
    index: back,
    count: back + fwd + 1,
    first: [x - dx * back, y - dy * back],
    last: [x + dx * fwd, y + dy * fwd],
  };
}

/** Suspension main cable rise above deck (levels) at span fraction t in [0,1]: pylon top at ends, sag at mid. */
export function suspensionCableRise(t, pylonLevels = PYLON, sagLevels = SAG) {
  const u = Math.min(1, Math.max(0, t));
  return sagLevels + (pylonLevels - sagLevels) * (1 - 4 * u * (1 - u));
}

/** Tubular arch rise above deck (levels) at span fraction t: parabola springing from the deck ends. */
export function archRise(t, heightLevels = ARCH) {
  const u = Math.min(1, Math.max(0, t));
  return heightLevels * 4 * u * (1 - u);
}

/** Deck point at tile-local (cu, cv) for corners c = [N, E, S, W]: [dx, dy] relative to the tile centre base. */
export function bridgeDeckPoint(c, cu, cv, dz = 0) {
  const z = bilinear(c, cu + 0.5, cv + 0.5) + dz;
  return [(cu - cv) * HALF_W, (cu + cv) * HALF_H - z * HEIGHT_STEP];
}

function bilinear(c, u, v) {
  return c[0] * (1 - u) * (1 - v) + c[1] * u * (1 - v) + c[2] * u * v + c[3] * (1 - u) * v;
}

// ---------------------------------------------------------------- frame

function makeFrame(tile, sx, x, y, heights, map) {
  const c = deckCorners(tile);
  const baseSy = (x + y) * HALF_H;
  const fb = tile.terrain === 'water' ? (tile.waterH ?? 0) : (tile.height ?? 0);
  const tc = heights ? heights.tileCorners(x, y) : [fb, fb, fb, fb];
  const mask = deckMask(tile);
  const straight = straightAxis(mask);
  const family = bridgeFamily(tile.bridgeType);
  const road = isRoadDeck(tile);
  const along = straight || [0, 1];
  const perp = [along[1], along[0]];
  const f = {
    tile, sx, x, y, map, c, tc, baseSy, mask, straight, along, perp, family, road,
    style: STYLE[family], hw: bridgeDeckHalfWidth(tile), ramp: !!tile.bridgeRamp,
    deckAvg: (c[0] + c[1] + c[2] + c[3]) * 0.25,
    groundAvg: (tc[0] + tc[1] + tc[2] + tc[3]) * 0.25,
    plank: road && (tile.roadSurface === 'dirt' || (family === 'timber' && !tile.roadSurface)),
    span: null,
  };
  f.raised = f.deckAvg - f.groundAvg >= 0.25;
  f.isWater = tile.terrain === 'water';
  return f;
}

/** Point on the deck plane at along a / perp p (tile units) lifted dz levels. */
function AP(f, a, p, dz = 0) {
  const cu = f.along[0] * a + f.perp[0] * p, cv = f.along[1] * a + f.perp[1] * p;
  const [dx, dy] = bridgeDeckPoint(f.c, cu, cv, dz);
  return [f.sx + dx, f.baseSy + dy];
}

/** Ground / water point under the same (a, p) position. */
function GP(f, a, p) {
  const cu = f.along[0] * a + f.perp[0] * p, cv = f.along[1] * a + f.perp[1] * p;
  const z = bilinear(f.tc, cu + 0.5, cv + 0.5);
  return [f.sx + (cu - cv) * HALF_W, f.baseSy + (cu + cv) * HALF_H - z * HEIGHT_STEP];
}

function spanOf(f) {
  if (!f.span) {
    f.span = f.straight && f.map
      ? bridgeSpan(f.map, f.x, f.y, f.along[0], f.along[1])
      : { index: 0, count: 1, first: [f.x, f.y], last: [f.x, f.y] };
  }
  return f.span;
}

// ---------------------------------------------------------------- drawing primitives

function fillPoly(ctx, pts, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}

function strokePath(ctx, pts, colour, width) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}

function lerp2(p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }

// ---------------------------------------------------------------- road surface

const surfaceCache = new Map();

/** Cached SVG bridge road ribbon (roadSvg deckRoadArt) as an anchored sprite, or null (no Path2D / DOM). */
function roadSurface(f) {
  if (!roadCanvasReady()) return null;
  const t = f.tile;
  const lanes = visualLanes(t) || 2;
  const paved = isPavedRoad(t);
  const s = { paved, cls: t.avenue | 0, hwy: t.highway === 1, lanes, surface: f.family === 'masonry' ? 'cobble' : t.roadSurface, bridge: true }; // T49: stone-arch decks are flagstone, never asphalt
  const key = `${f.mask}|${lanes}|${paved ? 1 : 0}|${s.cls}|${s.hwy ? 1 : 0}|${s.surface || ''}`;
  if (surfaceCache.has(key)) return surfaceCache.get(key);
  let sp = null;
  try {
    const art = deckRoadArt(f.mask, s);
    if (art) {
      sp = makeSprite(2 * HALF_W + 2 * ROAD_PAD_X, 2 * HALF_H + 2 * ROAD_PAD_Y, HALF_W + ROAD_PAD_X, HALF_H + ROAD_PAD_Y, art);
      sp.seam = ROAD_SEAM;
    }
  } catch {
    sp = null;
  }
  surfaceCache.set(key, sp);
  return sp;
}

function drawSlab(ctx, f) {
  const st = f.style, d = st.depth, hw = f.hw;
  if (f.straight) {
    const a0 = -0.5 - EXT, a1 = 0.5 + EXT;
    // long front face (perp +) and the along-+ end face: the two camera-facing fascias (SE + SW)
    fillPoly(ctx, [AP(f, a0, hw), AP(f, a1, hw), AP(f, a1, hw, -d), AP(f, a0, hw, -d)], st.front);
    fillPoly(ctx, [AP(f, a1, -hw), AP(f, a1, hw), AP(f, a1, hw, -d), AP(f, a1, -hw, -d)], st.end);
    if (f.family === 'steel') {
      // I-girder: mid-depth flange line and stiffener / rivet ticks on the front face
      strokePath(ctx, [AP(f, a0, hw, -d / 2), AP(f, a1, hw, -d / 2)], st.hi, 0.6);
      for (let k = 0; k <= 4; k++) {
        const a = -0.5 + k * 0.25;
        strokePath(ctx, [AP(f, a, hw, -0.1), AP(f, a, hw, -d + 0.1)], st.hi, 0.5);
      }
    }
    if (f.family === 'masonry') {
      // cut-stone arch soffits under the deck: dark voussoir openings + course joints
      for (const a of [-0.25, 0.25]) {
        fillPoly(ctx, [AP(f, a - 0.17, hw, -d * 0.2), AP(f, a - 0.1, hw, -d * 0.7), AP(f, a + 0.1, hw, -d * 0.7), AP(f, a + 0.17, hw, -d * 0.2)], st.dark);
        strokePath(ctx, [AP(f, a - 0.17, hw, -d * 0.2), AP(f, a, hw, -d * 0.02), AP(f, a + 0.17, hw, -d * 0.2)], st.coping, 0.8);
      }
      strokePath(ctx, [AP(f, a0, hw, -d * 0.1), AP(f, a1, hw, -d * 0.1)], st.shade, 0.6);
    }
    // thin light edge along the top of the front fascia
    strokePath(ctx, [AP(f, a0, hw), AP(f, a1, hw)], 'rgba(255,255,255,0.28)', 0.7);
    fillPoly(ctx, [AP(f, a0, -hw), AP(f, a1, -hw), AP(f, a1, hw), AP(f, a0, hw)], f.plank ? st.plank : st.top);
  } else {
    // junction / corner deck: plate over the tile with the same two camera-facing fascias
    const N = [-0.5, -0.5], E = [0.5, -0.5], S = [0.5, 0.5], W = [-0.5, 0.5];
    const P = (q, dz = 0) => { const [dx, dy] = bridgeDeckPoint(f.c, q[0], q[1], dz); return [f.sx + dx, f.baseSy + dy]; };
    fillPoly(ctx, [P(E, -d), P(S, -d), P(S), P(E)], st.end);
    fillPoly(ctx, [P(W, -d), P(S, -d), P(S), P(W)], st.front);
    fillPoly(ctx, [P(N), P(E), P(S), P(W)], st.top);
  }
}

function drawDeckTop(ctx, f) {
  if (!f.straight) {
    if (f.road) {
      const sp = roadSurface(f);
      if (sp) drawSloped(ctx, sp, f.sx, f.baseSy, f.c);
    }
    return;
  }
  if (f.plank) {
    // timber planks across the axis, no painted lines
    for (let k = 1; k < 8; k++) {
      const a = -0.5 + k / 8;
      strokePath(ctx, [AP(f, a, -f.hw), AP(f, a, f.hw)], f.style.line, 0.6);
    }
    return;
  }
  if (f.road) {
    const sp = roadSurface(f);
    if (sp) { drawSloped(ctx, sp, f.sx, f.baseSy, f.c); return; }
    // no Path2D (tests / very old browsers): plain asphalt with a centre line
    strokePath(ctx, [AP(f, -0.5, 0), AP(f, 0.5, 0)], 'rgba(236,235,230,0.8)', 0.6);
    return;
  }
  // rail: ballast, sleepers and two rails on top of the slab
  fillPoly(ctx, [AP(f, -0.5 - EXT, -RAIL_HALF), AP(f, 0.5 + EXT, -RAIL_HALF), AP(f, 0.5 + EXT, RAIL_HALF), AP(f, -0.5 - EXT, RAIL_HALF)], BALLAST);
  for (const a of [-0.4, -0.2, 0, 0.2, 0.4]) strokePath(ctx, [AP(f, a, -RAIL_HALF * 1.05), AP(f, a, RAIL_HALF * 1.05)], '#5b4636', 1.5);
  for (const q of [-0.045, 0.045]) strokePath(ctx, [AP(f, -0.5 - EXT, q), AP(f, 0.5 + EXT, q)], '#c0c8d0', 1.1);
}

// ---------------------------------------------------------------- railings / structure per side

/** Side structure: side = -1 (far, back pass) or +1 (near, front pass). */
function drawSide(ctx, f, side) {
  if (!f.straight) return; // corners / junctions: no railings or trusses (road art only)
  const st = f.style, hw = f.hw, p = side * (hw - 0.012), a0 = -0.5 - EXT, a1 = 0.5 + EXT;
  const span = spanOf(f);
  if (f.family === 'timber' && f.road) {
    // post-and-rail timber fence along the deck edge
    for (let k = 0; k < 4; k++) {
      const a = -0.5 + k * 0.25;
      strokePath(ctx, [AP(f, a, p), AP(f, a, p, 1.1)], st.rail, 1.3);
    }
    strokePath(ctx, [AP(f, a0, p, 1.1), AP(f, a1, p, 1.1)], st.rail, 1.0);
    strokePath(ctx, [AP(f, a0, p, 0.55), AP(f, a1, p, 0.55)], st.rail, 0.9);
  } else if ((f.family === 'concrete' || f.family === 'masonry') && f.road) {
    // solid low concrete parapet with a light coping
    const inner = p - side * 0.03;
    fillPoly(ctx, [AP(f, a0, p), AP(f, a1, p), AP(f, a1, p, PARAPET_H), AP(f, a0, p, PARAPET_H)], st.parapet);
    fillPoly(ctx, [AP(f, a0, p, PARAPET_H), AP(f, a1, p, PARAPET_H), AP(f, a1, inner, PARAPET_H), AP(f, a0, inner, PARAPET_H)], st.coping);
  } else if (f.family === 'steel') {
    // Warren truss: top chord, bottom chord on the deck edge, zig-zag diagonals between them
    const nodes = [];
    for (let k = 0; k <= 4; k++) nodes.push(AP(f, -0.5 + k * 0.25, p, k % 2 === 0 ? 0 : TRUSS_H));
    strokePath(ctx, nodes, st.truss, 1.1);
    strokePath(ctx, [AP(f, a0, p, TRUSS_H), AP(f, a1, p, TRUSS_H)], st.truss, 1.8);
    strokePath(ctx, [AP(f, a0, p), AP(f, a1, p)], st.truss, 1.4);
    for (const a of [-0.5, 0, 0.5]) strokePath(ctx, [AP(f, a, p), AP(f, a, p, TRUSS_H)], st.truss, 0.9);
  } else if (f.family === 'suspension' && span.count >= 2) {
    // main cable sagging between the towers; vertical hangers per tile
    const cabP = side * (hw * 0.9);
    const N = span.count, k = span.index;
    const t = (a) => (k + a) / (N - 1);
    const cable = [-0.5, 0.5].map((a) => AP(f, a, cabP, suspensionCableRise(t(a))));
    strokePath(ctx, cable, st.cable, 1.3);
    for (const a of [-0.25, 0.25]) {
      strokePath(ctx, [AP(f, a, cabP), AP(f, a, cabP, suspensionCableRise(t(a)))], st.hanger, 0.6);
    }
  } else if (f.family === 'tubular' && span.count >= 2) {
    // steel arch tube over each side, parabolic over the span, with struts to the deck
    const pa = side * (hw - 0.02), N = span.count, k = span.index;
    const t = (a) => (k + a) / (N - 1);
    const arc = [-0.5, -0.25, 0, 0.25, 0.5].map((a) => AP(f, a, pa, archRise(t(a))));
    strokePath(ctx, arc, st.outline, 3.2);
    strokePath(ctx, arc, st.tube, 2.0);
    const rise = archRise(t(0));
    if (rise > 0.5) strokePath(ctx, [AP(f, 0, pa), AP(f, 0, pa, rise)], st.hanger, 0.9);
  }
}

// ---------------------------------------------------------------- supports

function drawPier(ctx, f) {
  const st = f.style, d = st.depth, fam = f.family;
  const [tx, ty] = AP(f, 0, 0, -d);
  const [gx, gy] = GP(f, 0, 0);
  if (gy <= ty + 3) return; // not enough room below the deck
  const q = f.hw * 0.85;
  if (f.isWater && typeof ctx.ellipse === 'function') {
    // cast deck shadow on the water under the span
    ctx.fillStyle = 'rgba(8,20,34,0.28)';
    ctx.beginPath();
    ctx.ellipse(gx + 2, gy + 2, 11, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (fam === 'timber') {
    // trestle bent: two posts under the deck edges with X-bracing, every tile
    const tl = AP(f, 0, -q, -d), tr = AP(f, 0, q, -d);
    const gl = GP(f, 0, -q), gr = GP(f, 0, q);
    strokePath(ctx, [tl, gl], st.pier, 2.0);
    strokePath(ctx, [tr, gr], st.pier, 2.0);
    const ml = lerp2(tl, gl, 0.5), mr = lerp2(tr, gr, 0.5);
    strokePath(ctx, [tl, mr], st.dark, 1.0);
    strokePath(ctx, [tr, ml], st.dark, 1.0);
    fillPoly(ctx, [AP(f, -0.05, -q, -d), AP(f, 0.05, q, -d), AP(f, 0.05, q, -d - 0.35), AP(f, -0.05, -q, -d - 0.35)], st.pier);
  } else {
    const w = fam === 'steel' ? 3.6 : fam === 'tubular' ? 3.2 : fam === 'masonry' ? 7.0 : 5.0;
    const hw2 = w / 2;
    // cutwater / cap beam across the deck, then the shaft from the underside to the ground
    fillPoly(ctx, [AP(f, 0, -q, -d), AP(f, 0, q, -d), AP(f, 0, q, -d - 0.45), AP(f, 0, -q, -d - 0.45)], st.pier);
    const bw = fam === 'tubular' ? hw2 * 1.5 : fam === 'masonry' ? hw2 * 1.15 : hw2; // tapered pylon / battered pier
    fillPoly(ctx, [[tx - hw2, ty], [tx + hw2, ty], [gx + bw, gy], [gx - bw, gy]], st.pier);
    if (fam === 'masonry') {
      for (let k = 1; k < 4; k++) { const y = ty + (gy - ty) * k / 4; strokePath(ctx, [[tx - hw2, y], [tx + hw2, y]], st.shade, 0.6); }
    } else if (fam === 'tubular') {
      strokePath(ctx, [[tx, ty], [gx, gy]], '#22d3ee', 0.9); // luminous guide seam
    } else if (fam === 'steel') {
      strokePath(ctx, [[tx - hw2, ty], [gx + hw2, gy]], st.hi, 0.6);
      strokePath(ctx, [[tx + hw2, ty], [gx - hw2, gy]], st.hi, 0.6);
    }
    strokePath(ctx, [[tx + hw2 * 0.4, ty], [gx + hw2 * 0.4, gy]], st.dark, 0.8);
    if (fam === 'steel') {
      fillPoly(ctx, [[gx - 3.6, gy], [gx + 3.6, gy], [gx + 3.6, gy - 1.5], [gx - 3.6, gy - 1.5]], st.dark);
    } else if (fam === 'concrete') {
      if (typeof ctx.ellipse === 'function') {
        ctx.fillStyle = st.pier;
        ctx.beginPath();
        ctx.ellipse(gx, gy - 1, hw2 + 1.2, 1.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (f.isWater) {
    // cutwater at the waterline and soft ripples either side
    fillPoly(ctx, [[gx - 3, gy], [gx + 3, gy], [gx, gy + 3]], '#1e293b');
    strokePath(ctx, [[gx - 6, gy + 1.5], [gx - 3, gy + 1.5]], 'rgba(255,255,255,0.4)', 0.7);
    strokePath(ctx, [[gx + 3, gy + 1.5], [gx + 6, gy + 1.5]], 'rgba(255,255,255,0.4)', 0.7);
  }
}

function drawTower(ctx, f) {
  const st = f.style, hw = f.hw, top = PYLON;
  for (const s of [-1, 1]) {
    const pTop = s * hw * 0.9;
    strokePath(ctx, [GP(f, 0, s * hw), AP(f, 0, pTop, top)], st.tower, 2.2);
  }
  strokePath(ctx, [AP(f, 0, -hw * 0.9, top * 0.55), AP(f, 0, hw * 0.9, top * 0.55)], st.tower, 1.4);
  strokePath(ctx, [AP(f, 0, -hw * 0.9, top), AP(f, 0, hw * 0.9, top)], st.dark, 1.6);
}

function drawSupports(ctx, f) {
  const span = spanOf(f);
  if (f.family === 'suspension') {
    if (f.straight && span.count >= 2 && (span.index === 0 || span.index === span.count - 1)) drawTower(ctx, f);
    return;
  }
  if (f.raised && !f.ramp && isPierTile(f.family, span.index)) drawPier(ctx, f);
}

// ---------------------------------------------------------------- public passes

/**
 * Back pass (before vehicles): ground shadow, supports, abutments, slab + road surface, far-side structure.
 * Same arguments as landBridge.drawLandBridgeBack (sy is unused: the tile base is recomputed from x, y).
 */
export function drawBridgeVectorBack(ctx, tile, sx, sy, heights, map, x, y) {
  if (!ctx || !tile || tile.bridgeDeck === undefined) return;
  const f = makeFrame(tile, sx, x, y, heights, map);
  ctx.save();
  if (f.raised) drawDeckGroundShadow(ctx, f.sx, f.baseSy, f.tc);
  if (f.ramp) {
    drawRampAbutment(ctx, f.sx, f.baseSy, f.c, f.tc, f.family !== 'timber' && f.family !== 'concrete');
  } else {
    drawSupports(ctx, f);
  }
  drawSlab(ctx, f);
  drawDeckTop(ctx, f);
  drawSide(ctx, f, -1);
  ctx.restore();
}

/**
 * Front pass (after vehicles): near-side railing / truss / cables / arches so they sit in front of traffic.
 * Same arguments as landBridge.drawLandBridgeFront.
 */
export function drawBridgeVectorFront(ctx, tile, sx, sy, heights, map, x, y) {
  if (!ctx || !tile || tile.bridgeDeck === undefined) return;
  const f = makeFrame(tile, sx, x, y, heights, map);
  ctx.save();
  drawSide(ctx, f, 1);
  ctx.restore();
}

/**
 * Draw a whole deck tile (back + front pass) into an object-chunk canvas whose origin is world space.
 * Period theme (medieval etc.): untyped road decks draw as timber beams/planks on trestle piers.
 * No-op for tiles without a deck. Returns true when something was drawn.
 */
export function drawBridgeVectorTile(ctx, tile, sx, sy, heights, map, x, y, period = false) {
  if (!ctx || !tile || tile.bridgeDeck === undefined) return false;
  // Era theme is a visual override: old saves / auto-generated spans may carry an explicit modern
  // bridgeType. Pre-industrial road decks must still render as continuous timber, not asphalt slabs.
  const t = (period && isRoadDeck(tile)) ? { ...tile, bridgeType: 'wooden', roadSurface: 'dirt' } : tile;
  drawBridgeVectorBack(ctx, t, sx, sy, heights, map, x, y);
  drawBridgeVectorFront(ctx, t, sx, sy, heights, map, x, y);
  return true;
}
