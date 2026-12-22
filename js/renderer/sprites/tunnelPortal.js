/**
 * Player rail & road tunnel portal: 3D masonry/concrete headwall with top coping stone ledge,
 * block seams, angled retaining wingwalls with soft ground-contact AO shadow, alternating stone
 * voussoirs + raised keystone at the arch crown, 2-step recessed tunnel barrel, and yellow/black
 * hazard lintel strip for road tunnels.
 * Drawn over the portal's surface track (layers/transport.js). Procedural, cached per (axis, side, kind).
 */
import { makeSprite, SpriteCache } from './canvas.js';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../core/iso.js';
import { P } from './shapes.js';

const cache = new SpriteCache();

/**
 * Portal sprite for a tunnel whose underground run lies toward `side` ('+' = increasing coordinate
 * along the axis, '-' = decreasing) on the given axis ('x' = E|W track, 'y' = N|S track),
 * for `kind` ('rail' or 'road').
 * @param {'x'|'y'} axis
 * @param {'+'|'-'} side
 * @param {'rail'|'road'} [kind='rail']
 */
export function tunnelPortalSprite(axis, side, kind = 'rail') {
  const portalKind = kind === 'road' ? 'road' : 'rail';
  return cache.get(`tp:${axis}:${side}:${portalKind}`, () => makeSprite(TILE_W, TILE_H + 16, HALF_W, HALF_H + 16, (ctx) => {
    const f = side === '+' ? 0.5 : -0.5;
    const outDir = side === '+' ? -1 : 1; // direction outward toward surface approach
    const inDir = -outDir;
    const pt = (along, w, z) => (axis === 'x' ? P(along, w, z) : P(w, along, z));
    const poly = (pts, fill, stroke = null, lw = 0.8) => {
      if (!pts.length) return;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    };

    // 1. Soft ground-contact AO shadow under headwall and wingwalls
    poly([
      pt(f + outDir * 0.24, -0.44, 0),
      pt(f + outDir * 0.24, 0.44, 0),
      pt(f + inDir * 0.04, 0.40, 0),
      pt(f + inDir * 0.04, -0.40, 0),
    ], 'rgba(15,23,42,0.28)');

    // 2. Angled retaining wingwalls (left and right flanks)
    for (const sg of [-1, 1]) {
      const wIn = sg * 0.31;
      const wOut = sg * 0.44;
      const aOut = f + outDir * 0.20;
      poly([
        pt(f, wIn, 0),
        pt(aOut, wOut, 0),
        pt(aOut, wOut, 2.2),
        pt(f, wIn, 8.8),
      ], '#78716c', '#44403c', 0.75);
      // Wingwall top coping cap
      poly([
        pt(f, wIn, 8.8),
        pt(aOut, wOut, 2.2),
        pt(aOut, wOut + sg * 0.03, 2.8),
        pt(f, wIn + sg * 0.03, 9.4),
      ], '#d6d3d1', '#57534e', 0.65);
    }

    // 3. Isometric concrete/ashlar headwall
    const hw = 0.32;
    const hz = 9.4;
    poly([
      pt(f, -hw, 0),
      pt(f, hw, 0),
      pt(f, hw, hz),
      pt(f, -hw, hz),
    ], '#a8a29e', '#44403c', 0.85);

    // Ashlar block seams on headwall
    ctx.strokeStyle = 'rgba(68,64,60,0.48)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (const sz of [3.2, 6.2]) {
      const [x0, y0] = pt(f, -hw, sz);
      const [x1, y1] = pt(f, hw, sz);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    for (const sw of [-0.24, 0.24]) {
      const [x0, y0] = pt(f, sw, 0);
      const [x1, y1] = pt(f, sw, 6.2);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();

    // 4. Top coping stone ledge
    const cw = 0.35;
    poly([
      pt(f + outDir * 0.03, -cw, hz),
      pt(f + outDir * 0.03, cw, hz),
      pt(f + outDir * 0.03, cw, hz + 1.4),
      pt(f + outDir * 0.03, -cw, hz + 1.4),
    ], '#d6d3d1', '#57534e', 0.75);
    poly([
      pt(f + outDir * 0.03, -cw, hz + 1.4),
      pt(f + outDir * 0.03, cw, hz + 1.4),
      pt(f + inDir * 0.04, cw, hz + 1.4),
      pt(f + inDir * 0.04, -cw, hz + 1.4),
    ], '#e7e5e4', '#57534e', 0.65);

    // 5. 2-step recessed tunnel barrel (#292524 -> #0c0a09)
    const outerHalf = 0.205;
    const outerTop = 6.6;
    const archPts = (along, half, topH, baseZ = 1.5) => {
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const a = Math.PI * k / 8;
        pts.push(pt(along, half * Math.cos(a), baseZ + topH * Math.sin(a) * 0.62));
      }
      pts.push(pt(along, -half, 0), pt(along, half, 0));
      return pts;
    };
    poly(archPts(f, outerHalf, outerTop), '#292524', '#1c1917', 0.7);
    poly(archPts(f + inDir * 0.04, 0.155, 5.2, 1.1), '#0c0a09');

    // 6. Alternating stone voussoirs + raised keystone at the arch crown
    for (let k = 0; k < 8; k++) {
      const a0 = Math.PI * k / 8;
      const a1 = Math.PI * (k + 1) / 8;
      const isKey = k === 3 || k === 4;
      const rIn = outerHalf;
      const rOut = isKey ? outerHalf + 0.055 : outerHalf + 0.04;
      const zIn = outerTop;
      const zOut = isKey ? outerTop + 1.8 : outerTop + 1.25;
      const vCol = isKey ? '#e7e5e4' : (k % 2 === 0 ? '#d6d3d1' : '#a8a29e');
      poly([
        pt(f, rIn * Math.cos(a0), 1.5 + zIn * Math.sin(a0) * 0.62),
        pt(f, rIn * Math.cos(a1), 1.5 + zIn * Math.sin(a1) * 0.62),
        pt(f, rOut * Math.cos(a1), 1.5 + zOut * Math.sin(a1) * 0.62),
        pt(f, rOut * Math.cos(a0), 1.5 + zOut * Math.sin(a0) * 0.62),
      ], vCol, '#57534e', 0.55);
    }

    // 7. Yellow/black hazard lintel strip for road tunnels
    if (portalKind === 'road') {
      const segs = 6;
      const w0 = -0.24, w1 = 0.24;
      for (let i = 0; i < segs; i++) {
        const wa = w0 + ((w1 - w0) * i) / segs;
        const wb = w0 + ((w1 - w0) * (i + 1)) / segs;
        poly([
          pt(f + outDir * 0.01, wa, 7.4),
          pt(f + outDir * 0.01, wb, 7.4),
          pt(f + outDir * 0.01, wb, 8.3),
          pt(f + outDir * 0.01, wa, 8.3),
        ], i % 2 === 0 ? '#facc15' : '#1c1917', '#1c1917', 0.4);
      }
    }
  }));
}
