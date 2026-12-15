/**
 * Cartoon resource-node art for the campaign world (render-only).
 *
 * Draws the depletable `state.civResources` nodes ({ id, type, x, y, amount,
 * maxAmount }) as outlined, flat-shaded 2:1 isometric props in the Stone-Age
 * reference style, instead of the simple markers: round/pine trees and a log
 * pile for wood, a berry bush for food (shrinking and losing berries as the
 * node depletes), boulder piles for stone, flecked rocks for gold/iron, and a
 * dark pool for oil. Every prop sits on a ground shadow ellipse, scales with
 * the camera zoom, and varies deterministically from a hash of its tile/id —
 * no Math.random and no state writes. Depth sorting is the caller's job: the
 * civ world layer pushes these into the same depth-sorted draw list as
 * buildings and units.
 */

const TAU = Math.PI * 2;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** Deterministic integer seed of a resource node from its tile position and id. */
function seedOf(res) {
  const x = Math.round(Number.isFinite(res.x) ? res.x : 0);
  const y = Math.round(Number.isFinite(res.y) ? res.y : 0);
  const id = Math.round(Number.isFinite(res.id) ? res.id : 0);
  let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(id | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Deterministic hash -> [0, 1) from a seed and a per-prop salt. */
function h01(seed, salt) {
  let h = (Math.imul((seed ^ salt) | 0, 0x27d4eb2d) ^ (salt << 7)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

function ellipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

/** Flat ground shadow ellipse under a prop (centre at the tile centre). */
function groundShadow(ctx, rx, ry) {
  ellipse(ctx, 1.5, 2, rx, ry);
  ctx.fillStyle = 'rgba(20, 30, 16, 0.28)';
  ctx.fill();
}

/** Round broadleaf tree: brown trunk, three-green canopy, top-left highlight, dark outline. */
function roundTree(ctx, bx, by, s) {
  ctx.fillStyle = '#7a4a26';
  ctx.strokeStyle = '#4a2c14';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx - 1.7 * s, by);
  ctx.lineTo(bx + 1.7 * s, by);
  ctx.lineTo(bx + 1.05 * s, by - 9 * s);
  ctx.lineTo(bx - 1.05 * s, by - 9 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // canopy: main circle stroked, side lobes merge into a scalloped outline
  circle(ctx, bx, by - 13 * s, 9 * s);
  ctx.fillStyle = '#5aa02c';
  ctx.fill();
  ctx.strokeStyle = '#2f521c';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = '#5aa02c';
  circle(ctx, bx - 6 * s, by - 10 * s, 6.2 * s); ctx.fill();
  circle(ctx, bx + 6 * s, by - 10 * s, 6.2 * s); ctx.fill();
  circle(ctx, bx, by - 17 * s, 6.5 * s); ctx.fill();
  // shaded underside and sunlit top-left
  ctx.fillStyle = '#4c8f27';
  circle(ctx, bx + 3 * s, by - 9.5 * s, 4.6 * s); ctx.fill();
  ctx.fillStyle = '#6bb13a';
  circle(ctx, bx - 3 * s, by - 15.5 * s, 4.4 * s); ctx.fill();
  ctx.fillStyle = '#8fd45e';
  circle(ctx, bx - 4.2 * s, by - 16.8 * s, 2.4 * s); ctx.fill();
}

/** Dark triangular pine: stacked tiers with a lighter left edge. */
function pineTree(ctx, bx, by, s) {
  ctx.fillStyle = '#6b4020';
  ctx.fillRect(bx - 1.3 * s, by - 5 * s, 2.6 * s, 5 * s);
  const tiers = [
    [8.5, -4, -15],
    [6.5, -11, -21],
    [4.2, -18, -27],
  ];
  for (const [halfW, baseY, apexY] of tiers) {
    ctx.beginPath();
    ctx.moveTo(bx - halfW * s, by + baseY * s);
    ctx.lineTo(bx, by + apexY * s);
    ctx.lineTo(bx + halfW * s, by + baseY * s);
    ctx.closePath();
    ctx.fillStyle = '#2e6b26';
    ctx.fill();
    ctx.strokeStyle = '#1e4a1a';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(bx - 4.2 * s, by - 11 * s);
  ctx.lineTo(bx - 1 * s, by - 20 * s);
  ctx.lineTo(bx - 0.4 * s, by - 11 * s);
  ctx.closePath();
  ctx.fillStyle = '#3f8a34';
  ctx.fill();
}

/** Felled log pile: stacked horizontal logs with ringed end caps, plus a stump at low amounts. */
function logPile(ctx, bx, by, withStump) {
  const logs = [
    [11, 0, 0],
    [9.5, -5.4, -1.2],
    [7.5, -10.2, -2.4],
  ];
  for (const [halfLen, dy, dx] of logs) {
    const x0 = bx + dx - halfLen, x1 = bx + dx + halfLen, cy = by + dy;
    ctx.fillStyle = '#8a5a33';
    ctx.strokeStyle = '#54371c';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x0, cy - 2.8);
    ctx.lineTo(x1, cy - 2.8);
    ctx.lineTo(x1, cy + 2.8);
    ctx.lineTo(x0, cy + 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // cut end with growth rings on the right face
    circle(ctx, x1, cy, 2.8);
    ctx.fillStyle = '#dcb57e';
    ctx.fill();
    ctx.strokeStyle = '#8a6438';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    circle(ctx, x1, cy, 1.4);
    ctx.stroke();
  }
  if (withStump) {
    ctx.fillStyle = '#7c522c';
    ctx.strokeStyle = '#4a2c14';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx + 12, by + 1);
    ctx.lineTo(bx + 16.5, by + 1);
    ctx.lineTo(bx + 15.8, by - 4.5);
    ctx.lineTo(bx + 12.7, by - 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, bx + 14.6, by - 4.5, 2.1, 1.1);
    ctx.fillStyle = '#dcb57e';
    ctx.fill();
    ctx.strokeStyle = '#8a6438';
    ctx.stroke();
  }
}

/** Wood node: tree cluster that thins to a log pile as amount drops. */
function drawWood(ctx, pct, seed) {
  groundShadow(ctx, 21, 10.5);
  const sway = (h01(seed, 701) - 0.5) * 3;
  if (pct > 0.62) {
    pineTree(ctx, -12 + sway, -2, 0.95);
    roundTree(ctx, -1 - sway, -5, 0.9);
    roundTree(ctx, 10 + sway, 3, 1.02);
    logPile(ctx, -7, 8, false);
  } else if (pct > 0.3) {
    roundTree(ctx, -6 - sway, -3, 0.95);
    roundTree(ctx, 9 + sway, 4, 0.9);
    logPile(ctx, -4, 9, true);
  } else if (pct > 0.1) {
    roundTree(ctx, 6 + sway, 2, 0.85);
    logPile(ctx, -6, 8, true);
  } else {
    logPile(ctx, -2, 7, true);
  }
}

/** Food node: dark-green berry bush; it shrinks and loses berries as amount drops. */
function drawFood(ctx, pct, seed) {
  const s = 0.6 + 0.4 * pct;
  groundShadow(ctx, 16 * s + 3, 8 * s + 1.5);
  ctx.save();
  ctx.scale(s, s);
  // blob: main circle stroked, side/top lobes merge into a scalloped outline
  circle(ctx, 0, -8, 10);
  ctx.fillStyle = '#2f6b26';
  ctx.fill();
  ctx.strokeStyle = '#1d4520';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#2f6b26';
  circle(ctx, -8, -5, 7); ctx.fill();
  circle(ctx, 8, -5, 7); ctx.fill();
  circle(ctx, 0, -14, 7); ctx.fill();
  // sunlit top-left and shaded base
  ctx.fillStyle = '#4c8f33';
  circle(ctx, -3.5, -12, 5); ctx.fill();
  circle(ctx, -6, -9, 3); ctx.fill();
  ctx.fillStyle = '#265c1f';
  circle(ctx, 4, -3.5, 4.2); ctx.fill();
  // berries: purple/red dots with a white glint, count follows the remaining amount
  const berryCount = Math.round(15 * pct);
  const berryCols = ['#9333b8', '#d63b4f', '#7e2aa8', '#e05260'];
  for (let i = 0; i < berryCount; i++) {
    let bx = (h01(seed, 801 + i * 3) * 2 - 1) * 11.5;
    let by = -8 + (h01(seed, 802 + i * 3) * 2 - 1) * 7.5;
    const ex = bx / 13, ey = (by + 8) / 10;
    const e = ex * ex + ey * ey;
    if (e > 1) { bx /= e; by = -8 + (by + 8) / e; }
    circle(ctx, bx, by, 1.85);
    ctx.fillStyle = berryCols[i % berryCols.length];
    ctx.fill();
    circle(ctx, bx - 0.6, by - 0.6, 0.6);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();
  }
  ctx.restore();
}

/** One faceted boulder: base body, lit top facet, shaded side facet, optional mineral flecks. */
function boulder(ctx, bx, by, r, pal, seed, salt) {
  const pts = [
    [-1, 0], [-0.72, -0.55], [-0.24, -0.95], [0.46, -0.84], [0.95, -0.3], [0.68, 0.26], [0, 0.36], [-0.58, 0.3],
  ];
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    const X = bx + px * r, Y = by + py * r;
    if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
  });
  ctx.closePath();
  ctx.fillStyle = pal.base;
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = Math.max(0.9, r * 0.13);
  ctx.stroke();
  // sunlit top facet
  ctx.beginPath();
  ctx.moveTo(bx - 0.72 * r, by - 0.55 * r);
  ctx.lineTo(bx - 0.24 * r, by - 0.95 * r);
  ctx.lineTo(bx + 0.46 * r, by - 0.84 * r);
  ctx.lineTo(bx + 0.08 * r, by - 0.38 * r);
  ctx.lineTo(bx - 0.42 * r, by - 0.34 * r);
  ctx.closePath();
  ctx.fillStyle = pal.top;
  ctx.fill();
  // shaded SE facet
  ctx.beginPath();
  ctx.moveTo(bx + 0.46 * r, by - 0.84 * r);
  ctx.lineTo(bx + 0.95 * r, by - 0.3 * r);
  ctx.lineTo(bx + 0.68 * r, by + 0.26 * r);
  ctx.lineTo(bx + 0.22 * r, by - 0.12 * r);
  ctx.closePath();
  ctx.fillStyle = pal.side;
  ctx.fill();
  // mineral flecks (ore colours for gold/iron, pale chips for plain stone)
  for (let i = 0; i < pal.flecks.length * pal.fleckCount; i++) {
    const fx = bx + (h01(seed, salt + i * 7) - 0.5) * 1.2 * r;
    const fy = by - 0.15 * r - h01(seed, salt + 3 + i * 7) * 0.55 * r;
    const fr = r * (0.1 + h01(seed, salt + 5 + i * 7) * 0.1);
    ctx.beginPath();
    ctx.moveTo(fx, fy - fr);
    ctx.lineTo(fx + fr, fy + fr * 0.6);
    ctx.lineTo(fx - fr, fy + fr * 0.6);
    ctx.closePath();
    ctx.fillStyle = pal.flecks[i % pal.flecks.length];
    ctx.fill();
  }
}

const ROCK_PALETTES = {
  stone: { base: '#8d8d84', top: '#bcbab0', side: '#74746a', outline: '#4c4c44', flecks: ['#c9c7bd'], fleckCount: 2 },
  gold: { base: '#9a8a6d', top: '#c2af8a', side: '#7e6f57', outline: '#554630', flecks: ['#f2c230', '#ffe082', '#d9a41c'], fleckCount: 3 },
  iron: { base: '#8a7a68', top: '#b3a18c', side: '#6f6152', outline: '#453a2e', flecks: ['#b35a2e', '#cf7a3a', '#8a4a2a'], fleckCount: 3 },
};

/** Stone/gold/iron node: a boulder pile that shrinks to one rock as amount drops. */
function drawRockPile(ctx, pct, seed, pal) {
  const s = 0.72 + 0.28 * pct;
  groundShadow(ctx, 20 * s, 10 * s);
  const spots = [
    [-9, 2, 9],
    [8, 4, 10],
    [-1, -5, 7.5],
  ];
  const count = pct > 0.5 ? 3 : pct > 0.2 ? 2 : 1;
  const visible = count === 3 ? [0, 1, 2] : count === 2 ? [0, 1] : [1];
  for (const idx of visible) {
    const [bx, by, r] = spots[idx];
    boulder(ctx, bx, by, r * s, pal, seed, 901 + idx * 31);
  }
}

/** Oil node: dark glossy pool with a light sheen and bubbles. */
function drawOil(ctx, pct, seed) {
  const s = 0.65 + 0.35 * pct;
  const rx = 20 * s, ry = rx * 0.5;
  ellipse(ctx, 0, 0, rx, ry);
  ctx.fillStyle = '#2a2430';
  ctx.fill();
  ctx.strokeStyle = '#15101d';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ellipse(ctx, -2, -1.5, rx * 0.64, ry * 0.62);
  ctx.fillStyle = '#3b3448';
  ctx.fill();
  // glossy sheen, top-left light
  ellipse(ctx, -rx * 0.3, -ry * 0.32, rx * 0.3, ry * 0.26, -0.2);
  ctx.fillStyle = 'rgba(170, 182, 210, 0.5)';
  ctx.fill();
  // bubbles placed by node hash
  for (let i = 0; i < 2; i++) {
    const bx = (h01(seed, 1101 + i * 5) - 0.5) * rx * 1.1;
    const by = (h01(seed, 1102 + i * 5) - 0.5) * ry * 0.9;
    circle(ctx, bx, by, 1.7);
    ctx.fillStyle = '#4a4258';
    ctx.fill();
    circle(ctx, bx - 0.5, by - 0.5, 0.55);
    ctx.fillStyle = 'rgba(200, 210, 230, 0.7)';
    ctx.fill();
  }
  // small drip trail to the south-east
  ellipse(ctx, rx * 0.86, ry * 0.55, rx * 0.2, ry * 0.22);
  ctx.fillStyle = '#2a2430';
  ctx.fill();
}

/**
 * Draw one campaign resource node as cartoon art at screen point (sx, sy)
 * (the tile centre at ground level), scaled by zoom.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx screen x of the node tile centre
 * @param {number} sy screen y of the node tile centre
 * @param {number} zoom camera zoom
 * @param {{id?:number|string, type:string, x:number, y:number, amount:number, maxAmount?:number}} res
 * @param {number} [tick] game tick (unused; art is static so frames are deterministic)
 * @param {number} [nightAlpha] 0..1 night darkening applied over the prop
 */
export function drawCivResourceArt(ctx, sx, sy, zoom, res, tick = 0, nightAlpha = 0) {
  void tick;
  if (!ctx || !res || !(zoom > 0) || !Number.isFinite(sx) || !Number.isFinite(sy)) return;
  const maxAmt = Number.isFinite(res.maxAmount) && res.maxAmount > 0 ? res.maxAmount : 100;
  const amt = Number.isFinite(res.amount) ? Math.max(0, res.amount) : maxAmt;
  if (!(amt > 0)) return;
  const pct = clamp(amt / maxAmt, 0, 1);
  const seed = seedOf(res);
  const type = typeof res.type === 'string' ? res.type.toLowerCase() : 'stone';

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);
  ctx.lineJoin = 'round';
  if (type === 'wood') drawWood(ctx, pct, seed);
  else if (type === 'food') drawFood(ctx, pct, seed);
  else if (type === 'oil') drawOil(ctx, pct, seed);
  else if (type === 'gold') drawRockPile(ctx, pct, seed, ROCK_PALETTES.gold);
  else if (type === 'iron') drawRockPile(ctx, pct, seed, ROCK_PALETTES.iron);
  else drawRockPile(ctx, pct, seed, ROCK_PALETTES.stone);
  const na = Number.isFinite(nightAlpha) ? clamp(nightAlpha, 0, 1) : 0;
  if (na > 0.02) {
    ellipse(ctx, 0, -10, 27, 19);
    ctx.fillStyle = `rgba(8, 14, 40, ${(na * 0.3).toFixed(3)})`;
    ctx.fill();
  }
  ctx.restore();
}
