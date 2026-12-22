/**
 * Procedural rail / road / level-crossing sprites keyed by connection bitmask (N=1,E=2,S=4,W=8)
 * plus a variant word (chamfer / bridge / grade-separated). Geometry is built in tile space
 * (u = +x, v = +y) and projected, so curves look right in iso.
 * Corner geometry (chamfer vs arc) lives in roadDiag.js.
 */
import { makeSprite, SpriteCache } from './canvas.js';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../core/iso.js';
import { ROAD_PAD_X, ROAD_PAD_Y } from '../canvasArt/infrastructure/roadArt.js';
import { quad, P } from './shapes.js';
import { EDGE, OPP, BITS, V_CHAMFER, V_BRIDGE, V_SEP, V_RCHAMFER, V_BARRED, CORNER, cornerLine } from './roadDiag.js';
import { drawBufferStop } from '../net/drawRail.js';

export { V_CHAMFER, V_BRIDGE, V_SEP, V_RCHAMFER, V_BARRED };

const cache = new SpriteCache();

/**
 * Centre lines for a mask in tile space. Two adjacent bits -> quarter arc, or a 45° chamfer when
 * `chamfer` is set; opposite bits -> straight; else spokes from centre.
 * @param {number} mask
 * @param {boolean} [chamfer]
 * @returns {number[][][]} array of polylines; each polyline = [[u,v],...]
 */
function trackPaths(mask, chamfer = false) {
  const bits = BITS.filter((b) => mask & b);
  if (bits.length === 0) return [];
  if (bits.length === 1) {
    const [u, v] = EDGE[bits[0]];
    return [[[u * 0.1, v * 0.1], [u, v]]];
  }
  if (bits.length === 2) {
    const [a, b] = bits;
    if (OPP[a] === b) return [[EDGE[a], EDGE[b]]];
    return [cornerLine(mask, chamfer)];
  }
  // junction: straight through-lines where present, spokes for the rest
  const out = [];
  const used = new Set();
  for (const b of bits) {
    if (used.has(b)) continue;
    if (mask & OPP[b]) {
      out.push([EDGE[b], EDGE[OPP[b]]]);
      used.add(b); used.add(OPP[b]);
    }
  }
  for (const b of bits) if (!used.has(b)) out.push([[0, 0], EDGE[b]]);
  return out;
}

/**
 * Offset a polyline sideways in tile space.
 * @param {number[][]} pts
 * @param {number} off
 * @returns {number[][]}
 */
function offsetLine(pts, off) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[Math.max(0, i - 1)], n = pts[Math.min(pts.length - 1, i + 1)];
    let tu = n[0] - p[0], tv = n[1] - p[1];
    const l = Math.hypot(tu, tv) || 1;
    tu /= l; tv /= l;
    out.push([pts[i][0] - tv * off, pts[i][1] + tu * off]);
  }
  return out;
}

/**
 * Stroke a tile-space polyline.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number[][]} pts
 * @param {number} z
 */
function strokeLine(ctx, pts, z) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = P(pts[i][0], pts[i][1], z);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/**
 * Fill a band (polyline with half-width w) in tile space.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number[][]} pts
 * @param {number} w
 * @param {number} z
 * @param {string} fill
 */
function band(ctx, pts, w, z, fill) {
  const a = offsetLine(pts, -w), b = offsetLine(pts, w).reverse();
  ctx.beginPath();
  const all = a.concat(b);
  for (let i = 0; i < all.length; i++) {
    const [x, y] = P(all[i][0], all[i][1], z);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Clip to the tile square (its diamond on screen); chamfer ends extend past it. */
function clipTile(ctx) {
  ctx.beginPath();
  const [x0, y0] = P(-0.5, -0.5, 0), [x1, y1] = P(0.5, -0.5, 0), [x2, y2] = P(0.5, 0.5, 0), [x3, y3] = P(-0.5, 0.5, 0);
  ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.clip();
}

/**
 * Sample points along a polyline every `step` tile units with tangent.
 * @param {number[][]} pts
 * @param {number} step
 * @returns {{u:number,v:number,tu:number,tv:number}[]}
 */
function samples(pts, step) {
  const out = [];
  let carry = step / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, v0] = pts[i], [u1, v1] = pts[i + 1];
    const len = Math.hypot(u1 - u0, v1 - v0);
    if (len === 0) continue;
    const tu = (u1 - u0) / len, tv = (v1 - v0) / len;
    let d = carry;
    while (d <= len) {
      out.push({ u: u0 + tu * d, v: v0 + tv * d, tu, tv });
      d += step;
    }
    carry = d - len;
  }
  return out;
}

/**
 * Draw rail turnout hardware on 3-way and 4-way rail junctions: cast-steel frog diamond plate,
 * short inner guard/check-rails, and a deterministic trackside switch-stand in the first
 * unoccupied corner quadrant derived from `mask`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask
 */
export function drawTurnoutHardware(ctx, mask) {
  ctx.save();

  // 1. Cast-steel frog diamond plate at tile centre
  const fPts = [
    P(0, -0.11, 1.15),
    P(0.11, 0, 1.15),
    P(0, 0.11, 1.15),
    P(-0.11, 0, 1.15),
  ];
  ctx.fillStyle = '#272b33';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(fPts[0][0], fPts[0][1]);
  ctx.lineTo(fPts[1][0], fPts[1][1]);
  ctx.lineTo(fPts[2][0], fPts[2][1]);
  ctx.lineTo(fPts[3][0], fPts[3][1]);
  if (typeof ctx.closePath === 'function') ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 2. Short inner guard / check-rails along connected arms
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 0.85;
  ctx.lineCap = 'butt';
  for (const b of BITS) {
    if (!(mask & b)) continue;
    const [eu, ev] = EDGE[b];
    const du = eu * 2;
    const dv = ev * 2;
    const nu = -dv;
    const nv = du;
    for (const off of [-0.068, 0.068]) {
      strokeLine(ctx, [
        [du * 0.14 + nu * off, dv * 0.14 + nv * off],
        [du * 0.34 + nu * off, dv * 0.34 + nv * off],
      ], 1.35);
    }
  }

  // 3. Deterministic trackside switch-stand in first unoccupied corner quadrant
  const QUADS = [
    [1 | 2, 0.32, -0.32],  // NE
    [2 | 4, 0.32, 0.32],   // SE
    [4 | 8, -0.32, 0.32],  // SW
    [8 | 1, -0.32, -0.32], // NW
  ];
  let chosen = QUADS[0];
  for (let i = 0; i < QUADS.length; i++) {
    if ((mask & QUADS[i][0]) !== QUADS[i][0]) {
      chosen = QUADS[i];
      break;
    }
  }
  const [sx, sy] = P(chosen[1], chosen[2], 0.5);
  // Dark iron base
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(sx - 1.5, sy - 0.8, 3.0, 1.6);
  // Vertical switch rod
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 0.4);
  ctx.lineTo(sx, sy - 6.2);
  ctx.stroke();
  // Red / white target vane
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(sx - 2.0, sy - 7.4, 2.0, 2.0);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(sx, sy - 7.4, 2.0, 2.0);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 0.5;
  ctx.strokeRect(sx - 2.0, sy - 7.4, 4.0, 2.0);

  ctx.restore();
}

/**
 * Draw rails (+ optionally ballast and sleepers) for a mask into ctx at origin.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask
 * @param {boolean} ballast
 * @param {boolean} [chamfer] rail corner drawn as a 45° chamfer
 */
export function drawRails(ctx, mask, ballast, chamfer = false, noStop = false) {
  const paths = trackPaths(mask, chamfer);
  if (chamfer) { ctx.save(); clipTile(ctx); }
  if (ballast) {
    for (const p of paths) band(ctx, p, 0.26, 0, 'rgba(42, 38, 34, 0.42)');
    for (const p of paths) band(ctx, p, 0.23, 0.1, '#686259');
    for (const p of paths) band(ctx, p, 0.20, 0.22, '#847d72');
    for (const p of paths) band(ctx, p, 0.17, 0.35, '#9f988c');
    for (const p of paths) band(ctx, p, 0.06, 0.38, 'rgba(48, 44, 38, 0.22)');
  }
  ctx.lineCap = 'butt';
  for (const p of paths) {
    for (const s of samples(p, 0.11)) {
      const a = P(s.u + s.tv * 0.19, s.v - s.tu * 0.19, 0.6), b = P(s.u - s.tv * 0.19, s.v + s.tu * 0.19, 0.6);
      ctx.strokeStyle = '#5b3a20'; ctx.lineWidth = 2.3;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.strokeStyle = '#7a502d'; ctx.lineWidth = 0.85;
      ctx.beginPath(); ctx.moveTo(a[0], a[1] - 0.35); ctx.lineTo(b[0], b[1] - 0.35); ctx.stroke();
      // Iron tie-plates under each rail seat
      ctx.strokeStyle = '#2c313a'; ctx.lineWidth = 2.5;
      for (const roff of [-0.1, 0.1]) {
        const p0 = P(s.u - s.tv * (roff - 0.028), s.v + s.tu * (roff - 0.028), 0.72);
        const p1 = P(s.u - s.tv * (roff + 0.028), s.v + s.tu * (roff + 0.028), 0.72);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
    }
  }
  ctx.lineCap = 'round';
  for (const off of [-0.1, 0.1]) {
    for (const p of paths) {
      const l = offsetLine(p, off);
      ctx.strokeStyle = '#2b2f36'; ctx.lineWidth = 1.45; strokeLine(ctx, l, 1);
      ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 0.75; strokeLine(ctx, l, 1.45);
    }
  }
  if (chamfer) ctx.restore();
  const popcount = ((mask & 1) ? 1 : 0) + ((mask & 2) ? 1 : 0) + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0);
  if (popcount >= 3) {
    drawTurnoutHardware(ctx, mask);
  }
  if (!noStop && paths.length === 1 && (mask & (mask - 1)) === 0) {
    // multi-part 3D buffer stop at dead end
    const [u, v] = EDGE[mask];
    const bu = u * 0.08, bv = v * 0.08;
    const cPt = P(bu, bv, 0.8);
    const outPt = P(bu - u * 0.16, bv - v * 0.16, 0.8);
    drawBufferStop(ctx, cPt[0], cPt[1], outPt[0] - cPt[0], outPt[1] - cPt[1], false);
  }
}

/**
 * Road cross-section per class: 0 local street, 1 avenue dual carriageway (median), 2 wide 4-lane
 * (double yellow centre), 3 standard road (current look).
 */
const ROAD_CLS = {
  0: { W: 0.22, asphalt: '#666a71', pave: '#b3aea5' },
  1: { W: 0.44, asphalt: '#4b4f55', pave: '#a7a39a' },
  2: { W: 0.36, asphalt: '#4a4e54', pave: '#a7a39a' },
  3: { W: 0.3, asphalt: '#4b4f55', pave: '#a7a39a' },
};

/** Overhang past tile edges so neighbouring road tiles overlap instead of leaving hairline seams. */
const OVER = 0.04;

/**
 * Draw a 45° chamfer road segment (a straight diagonal band through two edge midpoints).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask corner mask
 * @param {boolean} markings
 * @param {number} cls
 */
function drawChamferRoad(ctx, mask, markings, cls) {
  const base = ROAD_CLS[cls] || ROAD_CLS[3];
  const W = base.W;
  const asphalt = base.asphalt;
  const pave = base.pave;
  const pts = cornerLine(mask, true);
  ctx.save();
  clipTile(ctx);
  band(ctx, pts, W + 0.05, 0.2, pave);
  band(ctx, pts, W, 0.4, asphalt);
  if (cls === 1) {
    band(ctx, pts, 0.06, 0.45, '#5f9a4b');
    band(ctx, pts, 0.035, 0.5, '#7cae63');
  } else if (markings) {
    ctx.lineWidth = cls === 2 ? 0.6 : 0.9;
    ctx.strokeStyle = cls === 2 ? '#f2d24b' : '#f2d24b';
    if (cls === 2) {
      for (const o of [-0.03, 0.03]) strokeLine(ctx, offsetLine(pts, o), 0.6);
    } else {
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 3]);
      strokeLine(ctx, pts, 0.6);
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

/**
 * Bridge deck extras over water: shadow on the water, railings with posts (pillars).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask
 * @param {number} W
 * @param {boolean} chamfer
 */
function drawBridgeRails(ctx, mask, W, chamfer) {
  const paths = trackPaths(mask, chamfer);
  for (const p of paths) band(ctx, p, W + 0.12, 0, 'rgba(12,28,44,0.35)');
  for (const p of paths) {
    for (const off of [-(W + 0.05), W + 0.05]) {
      const l = offsetLine(p, off);
      ctx.strokeStyle = '#2c3038'; ctx.lineWidth = 1.2; strokeLine(ctx, l, 0.5);
      ctx.strokeStyle = '#e4dfd2'; ctx.lineWidth = 1; strokeLine(ctx, l, 2.4);
      ctx.strokeStyle = '#b7b0a0'; ctx.lineWidth = 0.8;
      for (const s of samples(l, 0.22)) {
        const [x0, y0] = P(s.u, s.v, 0), [x1, y1] = P(s.u, s.v, 2.4);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    }
  }
}

/**
 * Grade-separated deck: low parapet along both edges, no posts (road passes over rails).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask
 * @param {number} W
 * @param {boolean} chamfer
 */
function drawParapet(ctx, mask, W, chamfer) {
  for (const p of trackPaths(mask, chamfer)) {
    for (const off of [-(W + 0.03), W + 0.03]) {
      const l = offsetLine(p, off);
      ctx.strokeStyle = '#2b2f36'; ctx.lineWidth = 1.4; strokeLine(ctx, l, 0.3);
      ctx.strokeStyle = '#a9afb8'; ctx.lineWidth = 1.2; strokeLine(ctx, l, 1.1);
    }
  }
}

/**
 * Draw road surface for a mask into ctx at origin.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask
 * @param {boolean} [markings]
 * @param {number} [cls] road class 0..3
 * @param {number} [v] variant bits (V_CHAMFER, V_BRIDGE, V_SEP)
 */
export function drawRoad(ctx, mask, markings = true, cls = 3, v = 0) {
  const base = ROAD_CLS[cls] || ROAD_CLS[3];
  const W = base.W;
  const asphalt = base.asphalt;
  const pave = base.pave;
  const chamfer = (v & V_CHAMFER) !== 0;
  if (chamfer) {
    drawChamferRoad(ctx, mask, markings, cls);
  } else if (CORNER[mask] !== undefined && cls !== 2) {
    drawArcRoad(ctx, mask, markings, cls, W, asphalt, pave);
  } else {
    drawSquareRoad(ctx, mask, markings, cls, W, asphalt, pave);
  }
  if (v & V_BRIDGE) drawBridgeRails(ctx, mask, W, chamfer);
  if (v & V_SEP) drawParapet(ctx, mask, W, chamfer);
}

/**
 * Isolated 90 degree turn drawn as a smooth quarter-circle road (radius 0.5 centre line, contract
 * geometry), with kerb-lit pavement edges and a dashed centre line.
 */
function drawArcRoad(ctx, mask, markings, cls, W, asphalt, pave) {
  const pts = cornerLine(mask, false);
  ctx.save();
  clipTile(ctx);
  band(ctx, pts, W + 0.05, 0.2, pave);
  band(ctx, pts, W, 0.4, asphalt);
  if (cls === 1) {
    band(ctx, pts, 0.06, 0.45, '#5f9a4b');
  } else if (markings) {
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 0.8;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 3]);
    strokeLine(ctx, pts, 0.6);
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  }
  ctx.restore();
}


/** Draw subtle wheel-track wear & dark gutter shadow so roads read with real depth. */
function drawAsphaltDetails(ctx, spokes, W) {
  const wear = 'rgba(15,23,42,0.22)';
  const gutter = 'rgba(10,14,22,0.42)';
  for (const b of spokes) {
    const [u, v] = EDGE[b];
    // Dark gutter lines recessed along both curbs
    ctx.strokeStyle = gutter;
    ctx.lineWidth = 1.1;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    for (const o of [-(W - 0.015), W - 0.015]) {
      const pts = u === 0 ? [[o, 0], [o, v]] : [[0, o], [u, o]];
      strokeLine(ctx, pts, 0.44);
    }
    // Subtle dual tire-wear tracks in each lane
    ctx.strokeStyle = wear;
    ctx.lineWidth = 1.6;
    for (const o of [-W * 0.48, W * 0.48]) {
      const pts = u === 0 ? [[o, 0], [o, v]] : [[0, o], [u, o]];
      strokeLine(ctx, pts, 0.46);
    }
  }
}

/** Square-cornered road (straights, junctions, isolated turns). */
function drawSquareRoad(ctx, mask, markings, cls, W, asphalt, pave) {
  const spokes = BITS.filter((b) => mask & b);
  const E = OVER;
  // clean narrow raised footpath apron along road shoulders
  const SW = Math.min(0.49, W + 0.085);
  quad(ctx, -SW, -SW, SW, SW, 0.38, pave);
  for (const b of spokes) {
    const [u, v] = EDGE[b];
    if (u === 0) quad(ctx, -SW, Math.min(0, v) - (v ? E : 0), SW, Math.max(0, v) + (v ? E : 0), 0.38, pave);
    else quad(ctx, Math.min(0, u) - (u ? E : 0), -SW, Math.max(0, u) + (u ? E : 0), SW, 0.38, pave);
  }
  // crisp recessed curb shadow line
  const CB = W + 0.018;
  quad(ctx, -CB, -CB, CB, CB, 0.28, 'rgba(15,23,42,0.48)');
  for (const b of spokes) {
    const [u, v] = EDGE[b];
    if (u === 0) quad(ctx, -CB, Math.min(0, v) - (v ? E : 0), CB, Math.max(0, v) + (v ? E : 0), 0.28, 'rgba(15,23,42,0.48)');
    else quad(ctx, Math.min(0, u) - (u ? E : 0), -CB, Math.max(0, u) + (u ? E : 0), CB, 0.28, 'rgba(15,23,42,0.48)');
  }
  // recessed road asphalt (sits lower than raised footpath)
  quad(ctx, -W, -W, W, W, 0.20, asphalt);
  for (const b of spokes) {
    const [u, v] = EDGE[b];
    if (u === 0) quad(ctx, -W, Math.min(0, v) - (v ? E : 0), W, Math.max(0, v) + (v ? E : 0), 0.20, asphalt);
    else quad(ctx, Math.min(0, u) - (u ? E : 0), -W, Math.max(0, u) + (u ? E : 0), W, 0.20, asphalt);
  }
  drawAsphaltDetails(ctx, spokes, W);
  const straight = spokes.length === 2 && OPP[spokes[0]] === spokes[1];
  if (cls === 1) {
    // dual carriageway: median along every straight spoke, lane dashes on each side
    if (straight) {
      const b = spokes[0];
      const [u, v] = EDGE[b];
      const med = u === 0 ? [-0.06, Math.min(0, v), 0.06, Math.max(0, v)] : [Math.min(0, u), -0.06, Math.max(0, u), 0.06];
      quad(ctx, med[0], med[1], med[2], med[3], 0.45, '#5f9a4b');
      quad(ctx, med[0] + 0.005, med[1] + 0.005, med[2] - 0.005, med[3] - 0.005, 0.5, '#7cae63');
    }
    if (!markings) return;
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 0.5;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([2, 2]);
    for (const b of spokes) {
      const [u, v] = EDGE[b];
      for (const o of [-0.2, 0.2]) {
        const pts = u === 0 ? [[o, 0], [o, v]] : [[0, o], [u, o]];
        strokeLine(ctx, pts, 0.6);
      }
    }
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    return;
  }
  if (!markings) return;
  if (cls === 2) {
    // double yellow centre line
    ctx.strokeStyle = '#f2d24b';
    ctx.lineWidth = 0.6;
    for (const b of spokes) {
      const [u, v] = EDGE[b];
      for (const o of [-0.03, 0.03]) {
        const pts = u === 0 ? [[o, 0], [o, v]] : [[0, o], [u, o]];
        strokeLine(ctx, pts, 0.6);
      }
    }
    return;
  }
  ctx.strokeStyle = straight ? '#f2d24b' : '#e5e7eb';
  ctx.lineWidth = 0.9;
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 3]);
  for (const b of spokes) {
    const [u, v] = EDGE[b];
    strokeLine(ctx, [[u * (straight ? 0 : 0.32), v * (straight ? 0 : 0.32)], [u, v]], 0.6);
  }
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  if (spokes.length >= 3) {
    // zebra crossing hint at junction
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    const [x, y] = P(0, 0, 0.6);
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
}

/**
 * Rail sprite (ballast, sleepers, rails).
 * @param {number} mask
 * @param {boolean} [chamfer]
 * @returns {import('./canvas.js').Sprite}
 */
export function railSprite(mask, chamfer = false) {
  return cache.get(`r:${mask}:${chamfer ? 1 : 0}`, () => makeSprite(TILE_W, TILE_H + 4, HALF_W, HALF_H + 4, (ctx) => drawRails(ctx, mask, true, chamfer)));
}

/**
 * Road sprite.
 * @param {number} mask
 * @param {number} [cls]
 * @param {number} [v] variant bits
 * @returns {import('./canvas.js').Sprite}
 */
export function earthRoadSprite(mask, surface, v = 0) {
  return cache.get('e:' + surface + ':' + mask + ':' + v, () => makeSprite(TILE_W, TILE_H + 4, HALF_W, HALF_H + 4, (ctx) => drawEarthRoad(ctx, mask, surface, v)));
}

const EARTH = {
  dirt: { verge: '#6f7046', body: '#9a7a4e', rut: 'rgba(92,66,38,0.55)', W: 0.2 },
  gravel: { verge: '#7c7b67', body: '#a39f92', rut: 'rgba(110,106,96,0.5)', W: 0.2 },
  cobble: { verge: '#8a8576', body: '#a9a291', rut: 'rgba(110,104,92,0.55)', W: 0.21 },
};

/** Unpaved / stone road tile (no kerbs, no lane markings): used for node tiles and bends in the period theme. */
export function drawEarthRoad(ctx, mask, surface, v = 0) {
  const a = EARTH[surface] || EARTH.dirt;
  const W = a.W, E = OVER;
  const chamfer = (v & V_CHAMFER) !== 0;
  if (chamfer || CORNER[mask] !== undefined) {
    const pts = cornerLine(mask, chamfer);
    ctx.save();
    clipTile(ctx);
    band(ctx, pts, W + 0.05, 0.2, a.verge);
    band(ctx, pts, W, 0.3, a.body);
    band(ctx, pts, 0.02, 0.32, a.rut);
    ctx.restore();
    return;
  }
  const spokes = BITS.filter((b) => mask & b);
  const arm = (w, z, fill) => {
    quad(ctx, -w, -w, w, w, z, fill);
    for (const b of spokes) {
      const [u, vv] = EDGE[b];
      if (u === 0) quad(ctx, -w, Math.min(0, vv) - (vv ? E : 0), w, Math.max(0, vv) + (vv ? E : 0), z, fill);
      else quad(ctx, Math.min(0, u) - (u ? E : 0), -w, Math.max(0, u) + (u ? E : 0), w, z, fill);
    }
  };
  arm(W + 0.05, 0.2, a.verge);
  arm(W, 0.3, a.body);
  for (const b of spokes) { // two faint wheel ruts per arm (solid, not dashes)
    const [u, vv] = EDGE[b];
    for (const o of [-0.08, 0.08]) {
      if (u === 0) quad(ctx, o - 0.012, Math.min(0, vv), o + 0.012, Math.max(0, vv), 0.32, a.rut);
      else quad(ctx, Math.min(0, u), o - 0.012, Math.max(0, u), o + 0.012, 0.32, a.rut);
    }
  }
}

export function roadSprite(mask, cls = 3, v = 0) {
  return cache.get('d:' + mask + ':' + cls + ':' + v, () => makeSprite(TILE_W, TILE_H + 4, HALF_W, HALF_H + 4, (ctx) => drawRoad(ctx, mask, true, cls, v)));
}

/**
 * Level crossing: road with rails embedded and barrier posts. Grade-separated (V_SEP) draws the
 * road deck over the rails with a parapet instead; tunnels never reach here (rails are dropped).
 * @param {number} roadMask
 * @param {number} railMask
 * @param {number} [cls]
 * @param {number} [v] variant bits (V_CHAMFER road, V_RCHAMFER rail, V_BRIDGE, V_SEP)
 * @returns {import('./canvas.js').Sprite}
 */
export function crossingSprite(roadMask, railMask, cls = 3, v = 0, roadArt = null, artKey = '') {
  return cache.get(`x:${roadMask}:${railMask}:${cls}:${v}:${artKey}`, () => makeSprite(TILE_W + 2 * ROAD_PAD_X, TILE_H + 16 + ROAD_PAD_Y, HALF_W + ROAD_PAD_X, HALF_H + 16, (ctx) => {
    const sep = (v & V_SEP) !== 0;
    if (sep) {
      drawRails(ctx, railMask, false, (v & V_RCHAMFER) !== 0);
      drawRoad(ctx, roadMask, false, cls, v);
      return;
    }
    // roadArt: optional road surface painter (origin = tile centre), e.g. the SVG road art (svg/roadArt.js)
    if (roadArt) roadArt(ctx);
    else drawRoad(ctx, roadMask, false, cls, v & ~(V_BRIDGE | V_BARRED));
    const railChamfer = (v & V_RCHAMFER) !== 0;
    const roadChamfer = (v & V_CHAMFER) !== 0;
    // White transverse STOP road bars on both approaches
    for (const rdp of trackPaths(roadMask, roadChamfer)) {
      if (rdp.length < 2) continue;
      const pA = rdp[0], pB = rdp[rdp.length - 1];
      const tdu = pB[0] - pA[0], tdv = pB[1] - pA[1];
      const tln = Math.hypot(tdu, tdv) || 1;
      const nru = -tdv / tln, nrv = tdu / tln;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.6;
      for (const f of [0.22, 0.78]) {
        const bu = pA[0] + tdu * f, bv = pA[1] + tdv * f;
        const s0 = P(bu - nru * 0.12, bv - nrv * 0.12, 0.48);
        const s1 = P(bu + nru * 0.12, bv + nrv * 0.12, 0.48);
        ctx.beginPath(); ctx.moveTo(s0[0], s0[1]); ctx.lineTo(s1[0], s1[1]); ctx.stroke();
      }
    }
    // Timber / rubber flangeway deck planks
    for (const rp of trackPaths(railMask, railChamfer)) {
      band(ctx, rp, 0.16, 0.52, '#5c4a38');
      band(ctx, rp, 0.08, 0.56, '#3b2f23');
      ctx.strokeStyle = '#3b2f23';
      ctx.lineWidth = 0.75;
      for (const s of samples(rp, 0.10)) {
        const p0 = P(s.u + s.tv * 0.15, s.v - s.tu * 0.15, 0.58);
        const p1 = P(s.u - s.tv * 0.15, s.v + s.tu * 0.15, 0.58);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
    }
    drawRails(ctx, railMask, false, railChamfer);
    const alongU = (railMask & 10) !== 0;
    const posts = alongU ? [[-0.36, -0.36], [0.36, 0.36]] : [[0.36, -0.36], [-0.36, 0.36]];
    const barred = (v & V_BARRED) !== 0;
    for (let pi = 0; pi < posts.length; pi++) {
      const [u, pv] = posts[pi];
      const [x, y] = P(u, pv, 0);
      // Ground contact shadow & concrete footing pad
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(x - 1.5, y - 0.5, 4, 1.8);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(x - 2.2, y - 1.0, 4.4, 2.2);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 0.6;
      ctx.strokeRect(x - 2.2, y - 1.0, 4.4, 2.2);
      // Post mast with red/white hazard bands
      ctx.fillStyle = '#f8fafc'; ctx.fillRect(x - 0.9, y - 12, 1.8, 12);
      ctx.fillStyle = '#dc2626'; ctx.fillRect(x - 0.9, y - 7.5, 1.8, 2); ctx.fillRect(x - 0.9, y - 3.5, 1.8, 2);
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 0.5;
      ctx.strokeRect(x - 0.9, y - 12, 1.8, 12);

      // Crisp crossbuck X-sign at top of mast
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.moveTo(x - 2.6, y - 14.2); ctx.lineTo(x + 2.6, y - 10.8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 2.6, y - 14.2); ctx.lineTo(x - 2.6, y - 10.8); ctx.stroke();
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.moveTo(x - 2.5, y - 14.1); ctx.lineTo(x + 2.5, y - 10.9); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 2.5, y - 14.1); ctx.lineTo(x - 2.5, y - 10.9); ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(x - 0.5, y - 13.0, 1, 1);

      // Signal crossarm & alternating twin vermilion warning flashers
      const armY = y - 9.4;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x - 3.6, armY - 0.6, 7.2, 1.2);
      const lamps = [x - 2.3, x + 2.3];
      for (let li = 0; li < lamps.length; li++) {
        const lx = lamps[li];
        const isLit = barred && li === (pi % 2);
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(lx, armY, 1.65, 0, Math.PI * 2); ctx.fill();
        if (isLit) {
          ctx.fillStyle = 'rgba(255, 59, 31, 0.42)';
          ctx.beginPath(); ctx.arc(lx, armY, 3.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ff3b1f';
          ctx.beginPath(); ctx.arc(lx, armY, 1.35, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffd4c8';
          ctx.beginPath(); ctx.arc(lx - 0.25, armY - 0.25, 0.55, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = barred ? '#6b1d1d' : '#451a1a';
          ctx.beginPath(); ctx.arc(lx, armY, 1.15, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (barred) {
        // closed barrier arm: from the post lowered across the road towards the other side (striped)
        const [ex, ey] = P(-u * 0.9, -pv * 0.9, 0);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)'; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(x, y - 6.0); ctx.lineTo(ex, ey - 2.2); ctx.stroke();
        ctx.lineWidth = 1.8; ctx.strokeStyle = '#f8fafc';
        ctx.beginPath(); ctx.moveTo(x, y - 7.5); ctx.lineTo(ex, ey - 3.8); ctx.stroke();
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 3]);
        ctx.strokeStyle = '#ef4444';
        ctx.beginPath(); ctx.moveTo(x, y - 7.5); ctx.lineTo(ex, ey - 3.8); ctx.stroke();
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 1.2, y - 8.2, 2.4, 1.6);
      }
    }
  }));
}
