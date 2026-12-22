/**
 * Draws flat (height-0) tile sprites onto sloped tile surfaces. A tile's surface is two planar
 * triangles split along the screen-vertical N–S diagonal (see heights.js). Each triangle is
 * clipped and receives an affine transform so the sprite follows its plane. Planar tiles
 * (hN+hS == hE+hW) need neither clipping nor splitting.
 */
import { HALF_W, HALF_H, HEIGHT_STEP as S } from '../core/iso.js';
import { blit } from '../sprites/canvas.js';
import { groundArtReady } from '../canvasArt/infrastructure/groundArt.js';

const EPS = 1e-6;
/** outward expansion of clip polygons (hides seams between triangles) */
const SEAM = 0.6;
/** perpendicular screen distance (px) between the tile-edge lines u=0 and u=1 (and v=0..1) */
const EDGE_SPAN = (2 * HALF_W * HALF_H) / Math.hypot(HALF_W, HALF_H);

/**
 * Smooth (bilinear) slope surfaces: on with the vector ground, whose fill shows no N–S fold, so flat
 * sprites (roads, rails, platforms) follow one smooth surface instead of two folded planes (the
 * fold put a visible kink in every road crossing a one-corner slope). Classic ground keeps the fold.
 * @returns {boolean}
 */
export function smoothSlopes() {
  return groundArtReady();
}

/**
 * Grid size for the bilinear warp: the max deviation of the piecewise-affine warp from the exact
 * surface is S*|k|/(4n^2) px (k = hN-hE+hS-hW twist), kept <= 0.5 px (~0.55 px in the outer cells,
 * which reach `seam` px past the tile edge).
 * @param {number} k twist in levels
 * @returns {number}
 */
export function bilinearGrid(k) {
  return Math.max(2, Math.min(6, Math.ceil(Math.sqrt((Math.abs(k) * S) / 2))));
}

/**
 * Affine map of a flat sprite onto plane h(u,v)=h0+a*u+b*v (see module doc).
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} sprite
 * @param {number} sx flat tile centre x
 * @param {number} sy flat tile centre y
 * @param {number} h0 plane height at tile centre
 * @param {number} a
 * @param {number} b
 */
function drawPlane(ctx, sprite, sx, sy, h0, a, b) {
  const c = (-S * (a - b)) / (2 * HALF_W);
  const d = 1 - (S * (a + b)) / (2 * HALF_H);
  const e = -S * h0;
  ctx.transform(1, c, 0, d, sx, sy + e);
  blit(ctx, sprite, 0, 0);
}

/**
 * Clip the context to a triangle given in screen points, grown by SEAM px from its centroid.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number}[]} p three points
 */
function clipTri(ctx, p, seam = SEAM) {
  const gx = (p[0].x + p[1].x + p[2].x) / 3, gy = (p[0].y + p[1].y + p[2].y) / 3;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const dx = p[i].x - gx, dy = p[i].y - gy;
    const l = Math.hypot(dx, dy) || 1;
    const px = p[i].x + (dx / l) * seam, py = p[i].y + (dy / l) * seam;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.clip();
}

/**
 * Draw a flat tile sprite on a sloped tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} sprite sprite whose anchor is the tile centre
 * @param {number} sx flat (height 0) screen x of tile centre
 * @param {number} sy flat (height 0) screen y of tile centre
 * @param {number[]} c corner heights [hN,hE,hS,hW] in levels
 * @param {number} [seam] triangle clip growth (px); default sprite.seam (sprites with a deliberate overhang
 *   beyond the diamond, e.g. SVG road art, set it so the overhang survives the clip) or SEAM
 * @param {boolean} [smooth] non-planar tiles: bilinear surface (default with vector ground) instead of two planes
 */
export function drawSloped(ctx, sprite, sx, sy, c, seam = sprite.seam ?? SEAM, smooth = smoothSlopes()) {
  const [hN, hE, hS, hW] = c;
  if (hN === hE && hE === hS && hS === hW) {
    blit(ctx, sprite, sx, sy - S * hN);
    return;
  }
  // corner plane coefficients: h(u,v) = h0 + a*u + b*v
  const aA = hE - hN, bA = hS - hE; // triangle N,E,S
  if (Math.abs(hN + hS - hE - hW) < EPS) {
    ctx.save();
    drawPlane(ctx, sprite, sx, sy, (hN + hS) / 2, aA, bA);
    ctx.restore();
    return;
  }
  if (smooth) {
    drawBilinear(ctx, sprite, sx, sy, c, seam);
    return;
  }
  const aB = hS - hW, bB = hW - hN; // triangle N,S,W
  const pN = { x: sx, y: sy - HALF_H - S * hN };
  const pE = { x: sx + HALF_W, y: sy - S * hE };
  const pS = { x: sx, y: sy + HALF_H - S * hS };
  const pW = { x: sx - HALF_W, y: sy - S * hW };
  ctx.save();
  clipTri(ctx, [pN, pE, pS], seam);
  drawPlane(ctx, sprite, sx, sy, hN + 0.5 * (aA + bA), aA, bA);
  ctx.restore();
  ctx.save();
  clipTri(ctx, [pN, pS, pW], seam);
  drawPlane(ctx, sprite, sx, sy, hN + 0.5 * (aB + bB), aB, bB);
  ctx.restore();
}

/**
 * Bilinear surface height of a tile at u (N->E) and v (N->W), both 0..1 across the tile.
 * @param {number[]} c [hN,hE,hS,hW]
 * @param {number} u
 * @param {number} v
 * @returns {number}
 */
export function bilinearH(c, u, v) {
  return c[0] * (1 - u) * (1 - v) + c[1] * u * (1 - v) + c[2] * u * v + c[3] * (1 - u) * v;
}

/**
 * Draw a flat sprite on a non-planar tile following the bilinear surface through its 4 corners.
 * Along any line u=const or v=const the surface is linear, so axis-aligned roads/rails stay straight
 * (no kink at the N–S diagonal). The tile is cut into an n x n grid of cells, each split along its
 * N–S diagonal into two triangles with an exact affine map at their vertices. The outer cells reach
 * `seam` px past the tile edges so a sprite's deliberate overhang survives.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} sprite
 * @param {number} sx flat tile centre x
 * @param {number} sy flat tile centre y
 * @param {number[]} c corner heights [hN,hE,hS,hW]
 * @param {number} [seam] outer clip growth (px)
 * @returns {number} triangles drawn
 */
export function drawBilinear(ctx, sprite, sx, sy, c, seam = sprite.seam ?? SEAM) {
  const n = bilinearGrid(c[0] - c[1] + c[2] - c[3]);
  const ext = seam / EDGE_SPAN;
  const inner = Math.min(SEAM, seam);
  const m = n + 1;
  // grid vertices: flat screen offset (X,Y) from the tile centre and height offset O = -S*h
  const X = new Float64Array(m * m), Y = new Float64Array(m * m), O = new Float64Array(m * m);
  for (let j = 0; j <= n; j++) {
    const v = j === 0 ? -ext : j === n ? 1 + ext : j / n;
    for (let i = 0; i <= n; i++) {
      const u = i === 0 ? -ext : i === n ? 1 + ext : i / n;
      const k = j * m + i;
      X[k] = HALF_W * (u - v);
      Y[k] = HALF_H * (u + v - 1);
      O[k] = -S * bilinearH(c, u, v);
    }
  }
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  let drawn = 0;
  const tri = (a, b, d) => {
    // affine o = al*X + be*Y + ga through the three vertices
    const x1 = X[b] - X[a], y1 = Y[b] - Y[a], o1 = O[b] - O[a];
    const x2 = X[d] - X[a], y2 = Y[d] - Y[a], o2 = O[d] - O[a];
    const det = x1 * y2 - x2 * y1;
    if (Math.abs(det) < EPS) return;
    const al = (o1 * y2 - o2 * y1) / det, be = (x1 * o2 - x2 * o1) / det;
    const ga = O[a] - al * X[a] - be * Y[a];
    const ids = [a, b, d];
    for (let q = 0; q < 3; q++) {
      pts[q].x = sx + X[ids[q]];
      pts[q].y = sy + Y[ids[q]] + O[ids[q]];
    }
    ctx.save();
    clipTri(ctx, pts, inner);
    ctx.transform(1, al, 0, 1 + be, sx, sy + ga);
    blit(ctx, sprite, 0, 0);
    ctx.restore();
    drawn++;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k00 = j * m + i, k10 = k00 + 1, k01 = k00 + m, k11 = k01 + 1;
      // split along the cell's N–S diagonal (k00 top, k11 bottom): triangles (N,E,S) and (N,S,W)
      tri(k00, k10, k11);
      tri(k00, k11, k01);
    }
  }
  return drawn;
}
