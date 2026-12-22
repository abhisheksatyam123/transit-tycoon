/**
 * Procedural ship sprites: hull + superstructure per model, dock (quay), buoy and ship depot tiles.
 * Same conventions as the other sprite modules (tile space, makeSprite / SpriteCache).
 */
import { makeSprite, SpriteCache } from './canvas.js';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../core/iso.js';
import { box, quad, cylinder, poly, P } from './shapes.js';

const cache = new SpriteCache();

const HULL = { ship_oiltanker: '#1f2937', ship_ferry: '#f8fafc', ship_cargo: '#7c2d12', ship_hydrofoil: '#f8fafc', ship_panamax: '#1e3a5f', ship_caravel: '#4a2c14', ship_galleon: '#3b2410', ship_steamer: '#111827' };

/**
 * Hull and superstructure of a ship segment. The bow points along +s on the axis (u for E-W, v for N-S).
 * @param {CanvasRenderingContext2D} ctx
 * @param {'u'|'v'} axis
 * @param {number} s +1 / -1
 * @param {string} modelId
 */
function drawShip(ctx, axis, s, modelId, colour) {
  const L = 0.36, W = 0.11;
  const hull = colour || HULL[modelId] || '#7c2d12'; // colour: player colour scheme / group colour (hull)
  const toUV = (a, b) => (axis === 'u' ? [a, b] : [b, a]);
  const sbox = (a0, a1, b0, b1, z0, z1, col, top) => {
    const [u0, v0] = toUV(a0, b0);
    const [u1, v1] = toUV(a1, b1);
    box(ctx, Math.min(u0, u1), Math.min(v0, v1), Math.max(u0, u1), Math.max(v0, v1), z0, z1, col, top);
  };

  // Subtle bow & stern wake foam on the water plane
  const stern = -s * L;
  const bowBase = s * L * 0.85;
  const bowTip = s * L * 1.18;
  const [wk0u, wk0v] = toUV(stern, -W * 0.65);
  const [wk1u, wk1v] = toUV(stern - s * 0.14, -W * 1.05);
  const [wk2u, wk2v] = toUV(stern - s * 0.14, W * 1.05);
  const [wk3u, wk3v] = toUV(stern, W * 0.65);
  poly(ctx, [wk0u, wk0v, 0, wk1u, wk1v, 0, wk2u, wk2v, 0, wk3u, wk3v, 0], 'rgba(224, 242, 254, 0.42)');
  const [bw0u, bw0v] = toUV(bowBase, -W * 1.05);
  const [bw1u, bw1v] = toUV(bowTip + s * 0.05, 0);
  const [bw2u, bw2v] = toUV(bowBase, W * 1.05);
  poly(ctx, [bw0u, bw0v, 0, bw1u, bw1v, 0, bw2u, bw2v, 0], 'rgba(224, 242, 254, 0.36)');

  if (modelId === 'ship_caravel' || modelId === 'ship_galleon' || modelId === 'ship_steamer') {
    drawHistoricShip(ctx, toUV, sbox, s, modelId, colour);
    return;
  }

  // Main hull + waterline trim stripe
  const bodyA0 = s > 0 ? -L : -L * 0.85;
  const bodyA1 = s > 0 ? L * 0.85 : L;
  const deckCol = (modelId === 'ship_oiltanker') ? '#334155' : '#94a3b8';
  sbox(bodyA0, bodyA1, -W, W, 0, 3, hull, deckCol);
  sbox(bodyA0, bodyA1, -W - 0.002, W + 0.002, 0.3, 1.0, modelId === 'ship_ferry' || modelId === 'ship_hydrofoil' ? '#0284c7' : '#dc2626');

  // Tapered bow prow
  const [p0u, p0v] = toUV(bowBase, -W);
  const [p1u, p1v] = toUV(bowTip, 0);
  const [p2u, p2v] = toUV(bowBase, W);
  poly(ctx, [p0u, p0v, 0, p1u, p1v, 0, p1u, p1v, 3.2, p0u, p0v, 3.2], hull);
  poly(ctx, [p2u, p2v, 0, p1u, p1v, 0, p1u, p1v, 3.2, p2u, p2v, 3.2], hull);
  poly(ctx, [p0u, p0v, 3.2, p1u, p1v, 3.2, p2u, p2v, 3.2], deckCol);

  // Cargo / vessel-specific deck details forward of aft superstructure
  if (modelId === 'ship_cargo' || modelId === 'ship_panamax') {
    const cCols = ['#dc2626', '#2563eb', '#eab308', '#16a34a', '#ea580c'];
    const fStart = s > 0 ? -L * 0.02 : -L * 0.72;
    const fEnd = s > 0 ? L * 0.72 : L * 0.02;
    sbox(fStart, fEnd, -W * 0.86, W * 0.86, 3.0, 3.5, '#334155', '#475569');
    const step = (fEnd - fStart) / 3;
    for (let i = 0; i < 3; i++) {
      const ca0 = fStart + i * step + 0.012;
      const ca1 = fStart + (i + 1) * step - 0.012;
      sbox(ca0, ca1, -W * 0.78, -W * 0.08, 3.5, 5.4, cCols[i % cCols.length]);
      sbox(ca0, ca1, W * 0.08, W * 0.78, 3.5, 5.8, cCols[(i + 2) % cCols.length]);
    }
  } else if (modelId === 'ship_oiltanker') {
    const fStart = s > 0 ? -L * 0.05 : -L * 0.74;
    const fEnd = s > 0 ? L * 0.74 : L * 0.05;
    // Deck piping & raised central catwalk
    sbox(fStart, fEnd, -W * 0.16, W * 0.16, 3.0, 3.7, '#94a3b8', '#cbd5e1');
    sbox(fStart + 0.02, fEnd - 0.02, -W * 0.45, -W * 0.28, 3.0, 3.5, '#cbd5e1');
    sbox(fStart + 0.02, fEnd - 0.02, W * 0.28, W * 0.45, 3.0, 3.5, '#475569');
    const [mU, mV] = toUV((fStart + fEnd) * 0.5, 0);
    cylinder(ctx, mU, mV, 0.045, 3, 5, '#0f172a');
  } else if (modelId === 'ship_ferry' || modelId === 'ship_hydrofoil') {
    // Elongated passenger cabin & window band
    const pStart = s > 0 ? -L * 0.45 : -L * 0.62;
    const pEnd = s > 0 ? L * 0.62 : L * 0.45;
    sbox(pStart, pEnd, -W * 0.78, W * 0.78, 3.0, 5.6, '#f8fafc', '#e2e8f0');
    sbox(pStart + 0.03, pEnd - 0.03, -W * 0.80, W * 0.80, 3.8, 4.9, '#1e293b');
    if (modelId === 'ship_hydrofoil') {
      // Hydrofoil submerged/surface wing struts
      sbox(s * L * 0.48 - 0.02, s * L * 0.48 + 0.02, -W * 1.25, W * 1.25, 0.1, 0.8, '#0284c7');
    }
  }

  // Superstructure on the aft half (away from the bow) + bridge window band + funnel stack
  const cut = s > 0 ? [-L, -L * 0.12] : [L * 0.12, L];
  sbox(cut[0], cut[1], -W * 0.72, W * 0.72, 3, 7, '#f1f5f9', '#e2e8f0');
  sbox(cut[0] + 0.015, cut[1] - 0.015, -W * 0.74, W * 0.74, 5.3, 6.3, '#1e293b');
  const fA = (cut[0] + cut[1]) * 0.5 - s * 0.06;
  const [fU, fV] = toUV(fA, 0);
  if (typeof ctx.createLinearGradient === 'function') {
    cylinder(ctx, fU, fV, 0.038, 7, 10, '#1e293b', 0.03);
    cylinder(ctx, fU, fV, 0.036, 8.2, 9.2, '#dc2626', 0.03);
  } else {
    sbox(fA - 0.035, fA + 0.035, -0.035, 0.035, 7, 10, '#1e293b', '#334155');
    sbox(fA - 0.036, fA + 0.036, -0.036, 0.036, 8.2, 9.2, '#dc2626', '#ef4444');
  }
}

/** T41: sailing ships (caravel / galleon) and steamer, drawn in axis-relative coordinates via toUV/sbox. */
function drawHistoricShip(ctx, toUV, sbox, s, modelId, colour) {
  const L = 0.36, W = 0.10;
  const sail = modelId !== 'ship_steamer';
  const crest = colour || '#dc2626';
  const a0 = s > 0 ? -L : -L * 0.85, a1 = s > 0 ? L * 0.85 : L;
  const bowBase = s * L * 0.85, bowTip = s * L * 1.15;
  const stern = -s * L;
  // wake: longer foamy V behind the stern
  for (const k of [-1, 1]) {
    const [au, av] = toUV(stern, k * W * 0.5);
    const [bu, bv] = toUV(stern - s * 0.22, k * W * 1.9);
    const [cu, cv] = toUV(stern - s * 0.22, k * W * 1.3);
    poly(ctx, [au, av, 0, bu, bv, 0, cu, cv, 0], 'rgba(255,255,255,0.6)');
  }
  const hull = sail ? (modelId === 'ship_galleon' ? '#3b2410' : '#4a2c14') : '#111827';
  sbox(a0, a1, -W, W, 0, 3, hull, sail ? '#b4793c' : '#475569'); // hull, oak planking deck
  sbox(a0, a1, -W - 0.002, W + 0.002, 0.2, 0.9, sail ? '#1c1008' : '#b91c1c'); // ink band / red oxide waterline
  sbox(a0, a1, -W - 0.002, W + 0.002, 2.4, 3.0, crest); // faction stripe
  const [p0u, p0v] = toUV(bowBase, -W), [p1u, p1v] = toUV(bowTip, 0), [p2u, p2v] = toUV(bowBase, W);
  poly(ctx, [p0u, p0v, 0, p1u, p1v, 0, p1u, p1v, 3.2, p0u, p0v, 3.2], hull);
  poly(ctx, [p2u, p2v, 0, p1u, p1v, 0, p1u, p1v, 3.2, p2u, p2v, 3.2], hull);
  poly(ctx, [p0u, p0v, 3.2, p1u, p1v, 3.2, p2u, p2v, 3.2], '#b4793c');
  if (sail) {
    // raised poop deck at the stern
    sbox(s > 0 ? -L : L * 0.55, s > 0 ? -L * 0.55 : L, -W * 0.9, W * 0.9, 3, 4.8, '#8a5a2b', '#c58a4a');
    const masts = modelId === 'ship_galleon' ? [-0.45, 0.05, 0.5] : [-0.3, 0.3];
    masts.forEach((f, i) => {
      const m = f * L * s;
      const h = modelId === 'ship_galleon' ? 21 - i * 2 : 18;
      sbox(m - 0.012, m + 0.012, -0.012, 0.012, 3, h, '#3b2410', '#5b3a1a');
      // billowing square sail across the beam (shaded belly + seam lines); lateen on the last mast
      const lateen = i === masts.length - 1 && masts.length > 1 && i > 0;
      const sw = lateen ? 0.014 : 0.03;
      for (const [z0, z1] of lateen ? [[5, h - 1]] : [[4.5, h * 0.55], [h * 0.55 + 0.4, h - 0.6]]) {
        const [q0u, q0v] = toUV(m + sw, -W * 1.5), [q1u, q1v] = toUV(m + sw, W * 1.5);
        const [bu, bv] = toUV(m + sw * 2.2, 0);
        poly(ctx, [q0u, q0v, z0, q1u, q1v, z0, q1u, q1v, z1, q0u, q0v, z1], '#f8f1dc');
        poly(ctx, [q0u, q0v, z0, bu, bv, (z0 + z1) / 2 - 0.4, q1u, q1v, z0], 'rgba(120,100,60,0.35)');
        poly(ctx, [q0u, q0v, (z0 + z1) / 2, q1u, q1v, (z0 + z1) / 2, q1u, q1v, (z0 + z1) / 2 + 0.2, q0u, q0v, (z0 + z1) / 2 + 0.2], 'rgba(90,70,40,0.5)');
      }
      // faction pennant at the masthead
      const [fu, fv] = toUV(m - s * 0.07, 0), [gu, gv] = toUV(m, 0);
      poly(ctx, [gu, gv, h, fu, fv, h - 0.5, gu, gv, h - 1.2], crest);
    });
  } else {
    // cream deckhouse + twin black/red funnels with steam puff
    const c0 = s > 0 ? -L * 0.8 : L * 0.1, c1 = s > 0 ? -L * 0.1 : L * 0.8;
    sbox(c0, c1, -W * 0.7, W * 0.7, 3, 6.2, '#f3e9cf', '#e7d9b0');
    sbox(c0 + 0.015, c1 - 0.015, -W * 0.72, W * 0.72, 4.4, 5.2, '#1e293b');
    for (const f of [0.28, 0.72]) {
      const fa = c0 + (c1 - c0) * f, [fu, fv] = toUV(fa, 0);
      sbox(fa - 0.03, fa + 0.03, -0.03, 0.03, 6.2, 11, '#0f172a', '#1e293b');
      sbox(fa - 0.031, fa + 0.031, -0.031, 0.031, 9.4, 10.2, '#dc2626', '#ef4444');
      if (f < 0.5) poly(ctx, [fu - 0.04, fv, 11, fu + 0.04, fv, 11, fu + 0.07, fv, 13.2, fu - 0.07, fv, 13.2], 'rgba(148,148,150,0.7)');
    }
    // forward cargo hatch + derrick mast
    const hA = s > 0 ? L * 0.1 : -L * 0.6, hB = s > 0 ? L * 0.6 : -L * 0.1;
    sbox(hA, hB, -W * 0.6, W * 0.6, 3, 3.8, '#1f2937', '#334155');
    const mf = s > 0 ? L * 0.35 : -L * 0.35;
    sbox(mf - 0.01, mf + 0.01, -0.01, 0.01, 3.8, 9, '#111827', '#1f2937');
  }
}

/** Ship segment sprite area is the same as the other vehicles (SIZE 56 px at anchor centre). */
export function shipDockSprite() {
  return cache.get('dock', () => makeSprite(TILE_W, TILE_H + 40, HALF_W, HALF_H + 40, (ctx) => {
    quad(ctx, -0.5, -0.5, 0.5, 0.5, 0, '#b8b2a4', '#cfc9bb');
    box(ctx, -0.46, -0.12, 0.46, 0.12, 0, 6, '#8b6b3d', '#a88a57');
    // Plank seams across the timber quay
    ctx.strokeStyle = 'rgba(51, 35, 18, 0.35)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let t = -0.36; t <= 0.36; t += 0.12) {
      const [x0, y0] = P(t, -0.11, 6);
      const [x1, y1] = P(t, 0.11, 6);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
    // Fenders along the waterfront edge & bollards
    for (const bx of [-0.36, -0.12, 0.12, 0.36]) {
      box(ctx, bx - 0.025, 0.11, bx + 0.025, 0.145, 0.5, 5.2, '#0f172a', '#334155');
      cylinder(ctx, bx, 0.08, 0.022, 6, 8, '#1e293b', 0.018);
    }

    // 2x2x2 weathered ISO container stack on the apron
    const isoCols = ['#b91c1c', '#1d4ed8', '#ca8a04', '#15803d', '#ea580c', '#475569', '#991b1b', '#0369a1'];
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          const u0 = -0.40 + ix * 0.16, u1 = u0 + 0.14;
          const v0 = -0.42 + iy * 0.12, v1 = v0 + 0.10;
          const z0 = 0.5 + iz * 2.4, z1 = z0 + 2.3;
          box(ctx, u0, v0, u1, v1, z0, z1, isoCols[(ix * 4 + iy * 2 + iz) % isoCols.length]);
        }
      }
    }

    // A-frame STS gantry crane (#ea580c / #facc15 truss legs, machinery house, cantilevered boom, hoist + suspended 20ft container)
    const seg = (u0, v0, z0, u1, v1, z1, col, w = 1.2) => {
      const [x0, y0] = P(u0, v0, z0);
      const [x1, y1] = P(u1, v1, z1);
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    };
    const gu0 = 0.08, gu1 = 0.36, gv0 = -0.04, gv1 = 0.22, gH = 22.5;
    for (const gu of [gu0, gu1]) {
      seg(gu, gv0, 6, (gu0 + gu1) * 0.5, (gv0 + gv1) * 0.5, gH, '#ea580c', 1.4);
      seg(gu, gv1, 6, (gu0 + gu1) * 0.5, (gv0 + gv1) * 0.5, gH, '#ea580c', 1.4);
      seg(gu, gv0, 11, gu, gv1, 11, '#facc15', 0.9);
      seg(gu, gv0, 16.5, gu, gv1, 16.5, '#facc15', 0.9);
    }
    // Machinery house
    box(ctx, 0.12, -0.02, 0.32, 0.16, gH - 0.5, gH + 3.2, '#ea580c', '#facc15');
    // Cantilevered boom over water + tie-back cables
    box(ctx, 0.18, -0.14, 0.26, 0.54, gH - 0.8, gH + 0.6, '#facc15', '#fde047');
    seg(0.22, 0.07, gH + 5.0, 0.22, -0.14, gH + 0.6, '#94a3b8', 0.7);
    seg(0.22, 0.07, gH + 5.0, 0.22, 0.53, gH + 0.6, '#94a3b8', 0.7);
    // Hoist cables + suspended 20ft container
    seg(0.19, 0.40, gH - 0.8, 0.19, 0.40, 11.5, '#cbd5e1', 0.7);
    seg(0.25, 0.40, gH - 0.8, 0.25, 0.40, 11.5, '#cbd5e1', 0.7);
    box(ctx, 0.14, 0.35, 0.30, 0.45, 8.8, 11.5, '#dc2626', '#ef4444');

    // Twin quay floodlight masts
    for (const [fu, fv] of [[-0.44, 0.08], [0.42, -0.36]]) {
      seg(fu, fv, 1, fu, fv, 19.5, '#64748b', 1.1);
      box(ctx, fu - 0.03, fv - 0.02, fu + 0.03, fv + 0.02, 19.2, 20.6, '#fef08a', '#f8fafc');
    }
  }));
}

/** Buoy (waypoint) on water: a red and white marker. */
export function buoySprite() {
  return cache.get('buoy', () => makeSprite(TILE_W, TILE_H + 20, HALF_W, HALF_H + 20, (ctx) => {
    // Water ripple around buoy base
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.5)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(0, 1, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    cylinder(ctx, 0, 0, 0.1, 0, 10, '#dc2626', 0.07);
    cylinder(ctx, 0, 0, 0.1, 4, 6, '#f8fafc', 0.07);
    // Beacon cap
    cylinder(ctx, 0, 0, 0.04, 10, 12.2, '#1e293b', 0.035);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(0, -12.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }));
}

/** Ship depot on water: a small dock shed. */
export function shipDepotSprite() {
  return cache.get('shipdepot', () => makeSprite(TILE_W, TILE_H + 40, HALF_W, HALF_H + 40, (ctx) => {
    // Timber pilings under dock corners
    for (const [pu, pv] of [[-0.36, 0.36], [0.36, 0.36], [0.36, -0.36]]) {
      cylinder(ctx, pu, pv, 0.03, -2, 2, '#5c3d24', 0.028);
    }
    box(ctx, -0.38, -0.38, 0.38, 0.38, 0, 2, '#8b5e3c', '#a16b43');
    box(ctx, -0.3, -0.3, 0.3, 0.3, 2, 12, '#1e3a5f', '#2b4c7a');
    // Slipway opening on front face
    box(ctx, -0.14, 0.28, 0.14, 0.31, 2, 8.5, '#0f172a', '#1e293b');
    // Pitched roof ridge
    const [r0x, r0y] = P(-0.32, 0, 15.5);
    const [r1x, r1y] = P(0.32, 0, 15.5);
    const [sw0x, sw0y] = P(-0.32, 0.32, 12);
    const [sw1x, sw1y] = P(0.32, 0.32, 12);
    const [ne0x, ne0y] = P(-0.32, -0.32, 12);
    const [ne1x, ne1y] = P(0.32, -0.32, 12);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(sw0x, sw0y); ctx.lineTo(sw1x, sw1y); ctx.lineTo(r1x, r1y); ctx.lineTo(r0x, r0y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(ne0x, ne0y); ctx.lineTo(ne1x, ne1y); ctx.lineTo(r1x, r1y); ctx.lineTo(r0x, r0y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(r0x, r0y); ctx.lineTo(r1x, r1y);
    ctx.stroke();
  }));
}

/** Ship vehicle segment sprite (56 px box, anchor at the centre like the other vehicle sprites). */
export function shipSegmentSprite(modelId, dir, colour) {
  const d = dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
  const c = colour || '';
  return cache.get(`seg:${modelId}:${d}:${c}`, () => makeSprite(56, 56, 28, 37, (ctx) => {
    const axis = d === 2 || d === 8 ? 'u' : 'v';
    const s = d === 2 || d === 4 ? 1 : -1;
    drawShip(ctx, axis, s, modelId, c || undefined);
  }));
}
