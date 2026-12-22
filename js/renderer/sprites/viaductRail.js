/**
 * Elevated dedicated viaduct renderer for high-speed rail (Monorail trk=2, Maglev trk=3).
 * Render-only: draws ground shadow ribbons, tapered reinforced-concrete piers with footings and
 * cap beams, lifted concrete box-girder decks with acoustic parapets, and track guideway surfaces
 * (concrete straddle-beam for Monorail; metallic guideway with glowing cyan/violet coils for Maglev).
 */
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { HIGH_SPEED_VIADUCT_LIFT_LEVELS } from '../terrain/heights.js';
import { getNet } from '../net/index.js';
import { netActive } from '../net/state.js';

const LIFT_PX = HIGH_SPEED_VIADUCT_LIFT_LEVELS * HEIGHT_STEP;
const PIER_STEP = 1.5;   // arc-length spacing between piers along curved spans (tiles)
const PIER_PHASE = 0.75; // initial arc-length offset so span piers don't collide with node piers

/** Direction bits N=1, E=2, S=4, W=8 -> [bit, dx, dy, cornerA, cornerB]. */
const NODE_DIRS = [
  [1, 0, -1, 0, 1],
  [2, 1, 0, 1, 2],
  [4, 0, 1, 2, 3],
  [8, -1, 0, 3, 0],
];

/** Base terrain height (levels) at float tile coordinates (without high-speed viaduct lift). */
function groundH(heights, px, py) {
  if (heights && typeof heights.surfaceH === 'function') {
    return heights.surfaceH(px, py);
  }
  return 0;
}

/** Stroke a polyline defined by screen coordinate arrays (xs, ys) with an optional constant Y shift. */
function strokePoly(ctx, xs, ys, n, yShift = 0) {
  if (n < 2) return;
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0] + yShift);
  for (let k = 1; k < n; k++) ctx.lineTo(xs[k], ys[k] + yShift);
  ctx.stroke();
}

/** Stroke an offset polyline shifted along per-vertex screen normals (nxs, nys) by `off` and `yShift`. */
function strokeOffsetPoly(ctx, xs, ys, nxs, nys, n, off, yShift = 0) {
  if (n < 2) return;
  ctx.beginPath();
  ctx.moveTo(xs[0] + nxs[0] * off, ys[0] + nys[0] * off + yShift);
  for (let k = 1; k < n; k++) {
    ctx.lineTo(xs[k] + nxs[k] * off, ys[k] + nys[k] * off + yShift);
  }
  ctx.stroke();
}

/**
 * Compute smooth per-vertex unit screen normals oriented toward the lower/front side (ny >= 0
 * when possible) so front/back parapets stay consistent along curves.
 */
function computeNormals(xs, ys, n) {
  const nxs = new Float32Array(n);
  const nys = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const k0 = k > 0 ? k - 1 : 0;
    const k1 = k + 1 < n ? k + 1 : n - 1;
    const tx = xs[k1] - xs[k0];
    const ty = ys[k1] - ys[k0];
    const tl = Math.hypot(tx, ty) || 1;
    let nx = -ty / tl;
    let ny = tx / tl;
    // Keep normal orientation continuous with previous vertex to avoid flips on curves
    if (k > 0 && nx * nxs[k - 1] + ny * nys[k - 1] < 0) {
      nx = -nx;
      ny = -ny;
    } else if (k === 0 && ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    nxs[k] = nx;
    nys[k] = ny;
  }
  return { nxs, nys };
}

/**
 * Draw one tapered reinforced-concrete viaduct support pier from deck underside down to ground.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} gx pier centre X (screen px)
 * @param {number} deckY elevated deck centreline Y (screen px)
 * @param {number} gy ground level Y (screen px)
 * @param {boolean} isMaglev
 */
function drawConcretePier(ctx, gx, deckY, gy, isMaglev) {
  const capTop = deckY + 1.8;
  const h = gy - capTop;
  if (h < 1.5) return;

  // Ground contact shadow beneath pier footing
  ctx.fillStyle = 'rgba(12, 16, 24, 0.30)';
  ctx.beginPath();
  ctx.ellipse(gx + 0.8, gy + 0.8, isMaglev ? 4.8 : 4.2, 2.0, 0, 0, Math.PI * 2);
  ctx.fill();

  const footH = Math.min(2.2, h * 0.28);
  const capH = Math.min(2.4, h * 0.32);
  const footTop = gy - footH;
  const shaftTop = capTop + capH;

  // Stepped concrete footing
  const fw = isMaglev ? 7.6 : 6.8;
  ctx.fillStyle = '#64748b';
  ctx.fillRect(gx - fw * 0.5, footTop, fw, footH + 0.6);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(gx - fw * 0.5, footTop, fw, 0.8);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(gx - fw * 0.5, footTop, fw, footH + 0.6);

  // Tapered reinforced-concrete pier shaft (wider at base, narrower under cap)
  if (footTop > shaftTop + 0.3) {
    const topHalf = isMaglev ? 2.2 : 1.9;
    const botHalf = isMaglev ? 2.8 : 2.4;

    // Main concrete shaft
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(gx - topHalf, shaftTop);
    ctx.lineTo(gx + topHalf, shaftTop);
    ctx.lineTo(gx + botHalf, footTop);
    ctx.lineTo(gx - botHalf, footTop);
    ctx.closePath();
    ctx.fill();

    // Sunlit left face
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(gx - topHalf, shaftTop);
    ctx.lineTo(gx - topHalf * 0.2, shaftTop);
    ctx.lineTo(gx - botHalf * 0.2, footTop);
    ctx.lineTo(gx - botHalf, footTop);
    ctx.closePath();
    ctx.fill();

    // Shaded right face
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(gx + topHalf * 0.25, shaftTop);
    ctx.lineTo(gx + topHalf, shaftTop);
    ctx.lineTo(gx + botHalf, footTop);
    ctx.lineTo(gx + botHalf * 0.25, footTop);
    ctx.closePath();
    ctx.fill();

    // Vertical formwork / chamfer grooves on tall concrete piers
    if (footTop - shaftTop >= 5.0) {
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.34)';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.moveTo(gx - topHalf * 0.2, shaftTop);
      ctx.lineTo(gx - botHalf * 0.2, footTop);
      ctx.moveTo(gx + topHalf * 0.25, shaftTop);
      ctx.lineTo(gx + botHalf * 0.25, footTop);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.26)';
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      ctx.moveTo(gx - topHalf * 0.55, shaftTop + 0.5);
      ctx.lineTo(gx - botHalf * 0.55, footTop - 0.5);
      ctx.stroke();
    }

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(gx - topHalf, shaftTop);
    ctx.lineTo(gx - botHalf, footTop);
    ctx.moveTo(gx + topHalf, shaftTop);
    ctx.lineTo(gx + botHalf, footTop);
    ctx.stroke();
  }

  // Flared concrete cap beam (hammerhead bolster under box-girder)
  const capTopW = isMaglev ? 9.4 : 8.2;
  const capBotW = isMaglev ? 5.2 : 4.4;
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(gx - capTopW * 0.5, capTop);
  ctx.lineTo(gx + capTopW * 0.5, capTop);
  ctx.lineTo(gx + capBotW * 0.5, shaftTop);
  ctx.lineTo(gx - capBotW * 0.5, shaftTop);
  ctx.closePath();
  ctx.fill();

  // Shaded right half of cap beam
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(gx, capTop);
  ctx.lineTo(gx + capTopW * 0.5, capTop);
  ctx.lineTo(gx + capBotW * 0.5, shaftTop);
  ctx.lineTo(gx, shaftTop);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(gx - capTopW * 0.5, capTop);
  ctx.lineTo(gx + capTopW * 0.5, capTop);
  ctx.lineTo(gx + capBotW * 0.5, shaftTop);
  ctx.lineTo(gx - capBotW * 0.5, shaftTop);
  ctx.closePath();
  ctx.stroke();

  // Cap-underside AO shadow beneath the flared hammerhead bolster
  if (footTop > shaftTop + 1.0) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
    ctx.fillRect(gx - capBotW * 0.46, shaftTop, capBotW * 0.92, 1.3);
  }

  // Elastomeric bearing pads under the box-girder deck
  const padOff = isMaglev ? 2.5 : 2.1;
  for (const sgn of [-1, 1]) {
    const px = gx + sgn * padOff;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(px - 0.85, capTop - 0.95, 1.7, 1.05);
    ctx.fillStyle = '#475569';
    ctx.fillRect(px - 0.85, capTop - 0.95, 1.7, 0.35);
  }
}

/**
 * Draw the lifted concrete box-girder deck, acoustic parapets, and track guideway along a
 * screen-space polyline (xs, deckYs) with normals (nxs, nys).
 */
function drawDeckAndGuideway(ctx, xs, deckYs, nxs, nys, n, trk) {
  const isMaglev = trk === 3;
  const deckW = isMaglev ? 12.4 : 10.6;
  const parapetOff = isMaglev ? 5.4 : 4.6;

  // 1. Box-girder underside / shaded soffit fascia
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = deckW - 1.0;
  strokePoly(ctx, xs, deckYs, n, 2.8);

  // 2. Box-girder concrete side fascia
  ctx.strokeStyle = '#7c8b9c';
  ctx.lineWidth = deckW - 0.3;
  strokePoly(ctx, xs, deckYs, n, 1.4);

  // 3. Top concrete deck slab
  ctx.strokeStyle = isMaglev ? '#cbd5e1' : '#d6dce3';
  ctx.lineWidth = deckW;
  strokePoly(ctx, xs, deckYs, n, 0);

  // 4. Acoustic concrete parapets along both deck edges
  for (const side of [-1, 1]) {
    const off = side * parapetOff;
    ctx.strokeStyle = side > 0 ? '#64748b' : '#94a3b8';
    ctx.lineWidth = 1.9;
    strokeOffsetPoly(ctx, xs, deckYs, nxs, nys, n, off, -0.4);
    ctx.strokeStyle = side > 0 ? '#f1f5f9' : '#e2e8f0';
    ctx.lineWidth = 1.05;
    strokeOffsetPoly(ctx, xs, deckYs, nxs, nys, n, off, -1.2);
  }

  // 5. Track guideway surface on top of the elevated deck
  if (isMaglev) {
    // Sleek dark-metallic U-channel guideway cradle
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 7.2;
    strokePoly(ctx, xs, deckYs, n, -0.7);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 5.2;
    strokePoly(ctx, xs, deckYs, n, -0.9);

    // Subtle electric-cyan ambient glow along stator walls
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.lineWidth = 2.0;
    strokeOffsetPoly(ctx, xs, deckYs, nxs, nys, n, -2.2, -1.1);
    strokeOffsetPoly(ctx, xs, deckYs, nxs, nys, n, 2.2, -1.1);

    // Crisp electric-cyan levitation coils along both sides
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 0.95;
    strokeOffsetPoly(ctx, xs, deckYs, nxs, nys, n, -2.2, -1.2);
    strokeOffsetPoly(ctx, xs, deckYs, nxs, nys, n, 2.2, -1.2);

    // Neural-violet linear-motor propulsion coils along the centreline
    ctx.save();
    ctx.strokeStyle = '#8b5cf6';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([2.8, 2.6]);
    strokePoly(ctx, xs, deckYs, n, -1.1);
    ctx.restore();
  } else {
    // Monorail: clean concrete straddle-beam on top of the viaduct deck
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4.2;
    strokePoly(ctx, xs, deckYs, n, -0.5);

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3.2;
    strokePoly(ctx, xs, deckYs, n, -1.3);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.4;
    strokePoly(ctx, xs, deckYs, n, -2.0);
  }

  // 6. Periodic expansion-joint / segment ticks on deck fascia, acoustic parapets, and monorail straddle-beam
  let acc = 0;
  let nextJoint = 11;
  for (let k = 1; k < n; k++) {
    acc += Math.hypot(xs[k] - xs[k - 1], deckYs[k] - deckYs[k - 1]);
    if (acc < nextJoint) continue;
    nextJoint = acc + 12;
    const x = xs[k];
    const y = deckYs[k];
    const nx = nxs[k];
    const ny = nys[k];
    // Deck fascia joint tick
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.36)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x + nx * (deckW * 0.36), y + ny * (deckW * 0.36) + 0.4);
    ctx.lineTo(x + nx * (deckW * 0.48), y + ny * (deckW * 0.48) + 2.8);
    ctx.stroke();
    // Acoustic parapet segment ticks
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.42)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      const px = x + nx * side * parapetOff;
      const py = y + ny * side * parapetOff;
      ctx.moveTo(px, py - 1.5);
      ctx.lineTo(px, py + 0.2);
    }
    ctx.stroke();
    // Monorail straddle-beam segment ticks
    if (!isMaglev) {
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(x - nx * 1.6, y - ny * 1.6 - 1.3);
      ctx.lineTo(x + nx * 1.6, y + ny * 1.6 - 1.3);
      ctx.stroke();
    }
  }
}

/**
 * Draw one smooth curved high-speed viaduct rail edge (Monorail trk=2 or Maglev trk=3).
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {{pts:Float32Array, len:Float32Array, trk?:number}} edge smooth rail edge from net/index.js
 * @param {{surfaceH?:(fx:number,fy:number)=>number}|null} heights Heights instance
 * @param {number} [trk] track type (2=Monorail, 3=Maglev; defaults to edge.trk)
 */
export function drawHighSpeedViaductEdge(ctx, edge, heights, trk, view = null) {
  if (!edge || !edge.pts || edge.pts.length < 4) return;
  const trackType = trk !== undefined ? trk : (edge.trk | 0);
  if (trackType !== 2 && trackType !== 3) return;
  const isMaglev = trackType === 3;

  const P = edge.pts;
  const L = edge.len;
  const n = P.length >> 1;

  const xs = new Float32Array(n);
  const groundYs = new Float32Array(n);
  const deckYs = new Float32Array(n);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let k = 0; k < n; k++) {
    const px = P[2 * k];
    const py = P[2 * k + 1];
    const gh = groundH(heights, px, py);
    const sx = (px - py) * HALF_W;
    const gy = (px + py) * HALF_H - gh * HEIGHT_STEP;
    const dy = gy - LIFT_PX;
    xs[k] = sx;
    groundYs[k] = gy;
    deckYs[k] = dy;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (dy < minY) minY = dy;
    if (gy > maxY) maxY = gy;
  }
  if (view) {
    const pad = 48;
    if (maxX < view.x0 - pad || minX > view.x1 + pad || maxY < view.y0 - pad || minY > view.y1 + pad) return;
  }

  const { nxs, nys } = computeNormals(xs, deckYs, n);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Ground shadow ribbon on terrain below
  ctx.strokeStyle = 'rgba(12, 16, 24, 0.28)';
  ctx.lineWidth = isMaglev ? 13 : 11;
  ctx.beginPath();
  ctx.moveTo(xs[0] + 1.5, groundYs[0] + 1.5);
  for (let k = 1; k < n; k++) ctx.lineTo(xs[k] + 1.5, groundYs[k] + 1.5);
  ctx.stroke();

  // 2. Tapered reinforced-concrete support piers spaced smoothly along the span (~every 1.5 tiles)
  const totalLen = L && L.length === n ? L[n - 1] : 0;
  if (totalLen > 0.35) {
    const piers = [];
    let seg = 0;
    for (let s = PIER_PHASE; s < totalLen - 0.25; s += PIER_STEP) {
      while (seg + 1 < n - 1 && L[seg + 1] < s) seg++;
      const sl = L[seg + 1] - L[seg];
      const t = sl > 1e-6 ? Math.max(0, Math.min(1, (s - L[seg]) / sl)) : 0;
      const gx = xs[seg] + (xs[seg + 1] - xs[seg]) * t;
      const gy = groundYs[seg] + (groundYs[seg + 1] - groundYs[seg]) * t;
      const dy = deckYs[seg] + (deckYs[seg + 1] - deckYs[seg]) * t;
      piers.push({ gx, gy, dy });
    }
    // Sort back-to-front by screen ground Y so nearer piers overlap farther ones on S-curves
    if (piers.length > 1) piers.sort((a, b) => a.gy - b.gy);
    for (let i = 0; i < piers.length; i++) {
      const p = piers[i];
      drawConcretePier(ctx, p.gx, p.dy, p.gy, isMaglev);
    }
  }

  // 3 & 4. Elevated concrete box-girder deck + acoustic parapets + track guideway
  drawDeckAndGuideway(ctx, xs, deckYs, nxs, nys, n, trackType);

  ctx.restore();
}

/**
 * Draw a high-speed viaduct node tile (junction, switch, dead end, trk transition, or non-net tile)
 * lifted by the exact same `HIGH_SPEED_VIADUCT_LIFT_LEVELS * HEIGHT_STEP` so curved spans and
 * node tiles meet seamlessly with zero vertical seam.
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {any} tile tile object (uses tile.trk, tile.rail, tile.height)
 * @param {{tileCorners?:(x:number,y:number)=>number[], _sx?:number, _sy?:number}|number[]|null} heights
 * @param {number} [bits] rail connection bitmask (defaults to tile.rail | 0)
 */
export function drawHighSpeedViaductNode(ctx, x, y, tile, heights, bits) {
  if (!tile) return;
  const mask = bits !== undefined ? (bits | 0) : (tile.rail | 0);
  if (!mask) return;
  const trk = tile.trk === 3 ? 3 : 2;
  const isMaglev = trk === 3;

  const sx = heights && heights._sx !== undefined ? heights._sx : (x - y) * HALF_W;
  const sy = heights && heights._sy !== undefined ? heights._sy : (x + y) * HALF_H;
  const fallbackH = tile.height || 0;
  const c = heights && typeof heights.tileCorners === 'function'
    ? heights.tileCorners(x, y)
    : (Array.isArray(heights) ? heights : [fallbackH, fallbackH, fallbackH, fallbackH]);

  const hc = (c[0] + c[1] + c[2] + c[3]) * 0.25 * HEIGHT_STEP;
  const gcY = sy - hc;
  const dcY = gcY - LIFT_PX;

  // Collect connected arms from tile centre to each connected tile-edge midpoint
  const arms = [];
  for (let i = 0; i < NODE_DIRS.length; i++) {
    const [bit, dx, dy, ca, cb] = NODE_DIRS[i];
    if (!(mask & bit)) continue;
    const he = (c[ca] + c[cb]) * 0.5 * HEIGHT_STEP;
    const ex = sx + (dx - dy) * HALF_W * 0.5;
    const eyGround = sy + (dx + dy) * HALF_H * 0.5 - he;
    const eyDeck = eyGround - LIFT_PX;
    arms.push({ ex, eyGround, eyDeck });
  }
  if (!arms.length) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Ground shadow ribbon under node and arms
  ctx.strokeStyle = 'rgba(12, 16, 24, 0.28)';
  ctx.lineWidth = isMaglev ? 13 : 11;
  ctx.beginPath();
  for (let i = 0; i < arms.length; i++) {
    ctx.moveTo(sx + 1.5, gcY + 1.5);
    ctx.lineTo(arms[i].ex + 1.5, arms[i].eyGround + 1.5);
  }
  ctx.stroke();

  // 2. Tapered reinforced-concrete support pier directly under node centre
  drawConcretePier(ctx, sx, dcY, gcY, isMaglev);

  // 3. Elevated box-girder deck across all arms
  const deckW = isMaglev ? 12.4 : 10.6;
  const parapetOff = isMaglev ? 5.4 : 4.6;

  // Underside soffit fascia
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = deckW - 1.0;
  ctx.beginPath();
  for (let i = 0; i < arms.length; i++) {
    ctx.moveTo(sx, dcY + 2.8);
    ctx.lineTo(arms[i].ex, arms[i].eyDeck + 2.8);
  }
  ctx.stroke();

  // Concrete side fascia
  ctx.strokeStyle = '#7c8b9c';
  ctx.lineWidth = deckW - 0.3;
  ctx.beginPath();
  for (let i = 0; i < arms.length; i++) {
    ctx.moveTo(sx, dcY + 1.4);
    ctx.lineTo(arms[i].ex, arms[i].eyDeck + 1.4);
  }
  ctx.stroke();

  // Top concrete deck slab
  ctx.strokeStyle = isMaglev ? '#cbd5e1' : '#d6dce3';
  ctx.lineWidth = deckW;
  ctx.beginPath();
  for (let i = 0; i < arms.length; i++) {
    ctx.moveTo(sx, dcY);
    ctx.lineTo(arms[i].ex, arms[i].eyDeck);
  }
  ctx.stroke();

  // Acoustic parapet edge rails along each arm
  for (let i = 0; i < arms.length; i++) {
    const a = arms[i];
    const tx = a.ex - sx;
    const ty = a.eyDeck - dcY;
    const tl = Math.hypot(tx, ty) || 1;
    let nx = -ty / tl;
    let ny = tx / tl;
    if (ny < 0) { nx = -nx; ny = -ny; }
    for (const side of [-1, 1]) {
      const ox = nx * side * parapetOff;
      const oy = ny * side * parapetOff;
      ctx.strokeStyle = side > 0 ? '#64748b' : '#94a3b8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(sx + ox * 0.65, dcY + oy * 0.65 - 0.4);
      ctx.lineTo(a.ex + ox, a.eyDeck + oy - 0.4);
      ctx.stroke();
      ctx.strokeStyle = side > 0 ? '#f1f5f9' : '#e2e8f0';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(sx + ox * 0.65, dcY + oy * 0.65 - 1.2);
      ctx.lineTo(a.ex + ox, a.eyDeck + oy - 1.2);
      ctx.stroke();
    }
  }

  // 4. Track guideway surface on top of node deck
  if (isMaglev) {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 7.2;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      ctx.moveTo(sx, dcY - 0.7);
      ctx.lineTo(arms[i].ex, arms[i].eyDeck - 0.7);
    }
    ctx.stroke();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      ctx.moveTo(sx, dcY - 0.9);
      ctx.lineTo(arms[i].ex, arms[i].eyDeck - 0.9);
    }
    ctx.stroke();

    // Glowing electric-cyan levitation coils along each arm
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      const tx = a.ex - sx;
      const ty = a.eyDeck - dcY;
      const tl = Math.hypot(tx, ty) || 1;
      const nx = -ty / tl;
      const ny = tx / tl;
      for (const side of [-2.2, 2.2]) {
        const ox = nx * side;
        const oy = ny * side;
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(sx + ox * 0.5, dcY + oy * 0.5 - 1.1);
        ctx.lineTo(a.ex + ox, a.eyDeck + oy - 1.1);
        ctx.stroke();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.moveTo(sx + ox * 0.5, dcY + oy * 0.5 - 1.2);
        ctx.lineTo(a.ex + ox, a.eyDeck + oy - 1.2);
        ctx.stroke();
      }
    }

    // Neural-violet central linear-motor propulsion coils
    ctx.save();
    ctx.strokeStyle = '#8b5cf6';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([2.8, 2.6]);
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      ctx.moveTo(sx, dcY - 1.1);
      ctx.lineTo(arms[i].ex, arms[i].eyDeck - 1.1);
    }
    ctx.stroke();
    ctx.restore();
  } else {
    // Monorail concrete straddle-beam
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      ctx.moveTo(sx, dcY - 0.5);
      ctx.lineTo(arms[i].ex, arms[i].eyDeck - 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      ctx.moveTo(sx, dcY - 1.3);
      ctx.lineTo(arms[i].ex, arms[i].eyDeck - 1.3);
    }
    ctx.stroke();

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < arms.length; i++) {
      ctx.moveTo(sx, dcY - 2.0);
      ctx.lineTo(arms[i].ex, arms[i].eyDeck - 2.0);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw all visible curved high-speed viaduct edges (Monorail trk=2, Maglev trk=3).
 * Called once per frame from `renderer.js` right before the diagonal vehicle/object loop.
 */
export function drawHighSpeedViaducts(ctx, map, range, heights, r) {
  if (!map || !netActive()) return;
  const net = getNet(map, 'rail');
  if (!net || !net.edges || !net.edges.length) return;

  const W = map.width;
  const H = map.height;
  const x0 = Math.max(0, (range.x0 | 0) - 1);
  const x1 = Math.min(W - 1, (range.x1 | 0) + 1);
  const y0 = Math.max(0, (range.y0 | 0) - 1);
  const y1 = Math.min(H - 1, (range.y1 | 0) + 1);

  const edgeIds = new Set();
  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const list = net.byTile[row + x];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const ei = list[i].e;
        const e = net.edges[ei];
        if (e && (e.trk === 2 || e.trk === 3)) edgeIds.add(ei);
      }
    }
  }
  if (!edgeIds.size) return;

  const sorted = [];
  for (const ei of edgeIds) {
    const e = net.edges[ei];
    const P = e.pts;
    if (!P || P.length < 4) continue;
    const mid = (P.length >> 2) * 2;
    sorted.push({ e, depth: P[mid] + P[mid + 1] });
  }
  if (sorted.length > 1) sorted.sort((a, b) => a.depth - b.depth);

  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i].e;
    drawHighSpeedViaductEdge(ctx, e, heights, e.trk, r || null);
  }
}
