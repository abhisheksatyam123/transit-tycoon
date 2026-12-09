/**
 * Pure-code isometric SVG assets for all 35 Modern Supply-Chain Industries, Mines, Farms, Fuel,
 * & Utility Buildings (render-only module).
 *
 * Every building is authored as an isometric scene in tile/sprite space (origin = tile centre,
 * HALF_W = 32, HALF_H = 16, y up = negative) and rasterised synchronously with `new Path2D(d)`
 * into an offscreen sprite canvas (`sprites/canvas.js` makeSprite) — matching `svg/industrySvg.js`.
 * No raster images, no <img> decoding, no per-frame path building.
 *
 * Visual standard: cohesive 3-face isometric lighting (lit top, mid right, dark left), subtle
 * 0.45–0.58px ink outlines, grounded base slabs + soft contact shadows, sawtooth northlight roofs
 * with mullions, standing-seam pitched roofs with ridge caps, corrugated steel wall ribbing,
 * recessed multi-pane factory windows with sky glint highlights, collared smokestacks, dome-cap
 * silos & tanks with catwalks/ladders, roll-up loading bays with canopies, and truss conveyors.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Tallest sprite headroom above the tile diamond (fits tall stacks, flare, pylons, water tower). */
export const TALL = 104;

/** SVG coordinate rounding to 0.1px for compact, deterministic path strings. */
const f1 = (n) => Math.round(n * 10) / 10;
/** Clamp tile-space coordinate so contact shadows stay cleanly inside the tile diamond. */
const clampTile = (n) => Math.max(-0.49, Math.min(0.49, n));

/** Deterministic string hash for PRNG seeding. */
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
let _fp = { fw: 1, fh: 1, zs: 1 };
function P(u, v, z = 0) {
  const uu = _fp.fw === 1 ? u : (u - 0.5) * _fp.fw + 0.5;
  const vv = _fp.fh === 1 ? v : (v - 0.5) * _fp.fh + 0.5;
  const zz = _fp.zs === 1 ? z : z * _fp.zs;
  return [(uu - vv) * HALF_W, (uu + vv) * HALF_H - zz];
}

/** Path data for a closed polygon given as [x, y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Path data for a closed polygon in tile space (flat [u, v, z, ...]). */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** Filled face with subtle crisp outline. */
function face(items, flat, fill, outline = null, w = 0.52) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** Stroked tile-space line segment (legs, braces, pipes, wires, ribs). */
function line(items, a, b, stroke, w = 0.85) {
  const p = P(a[0], a[1], a[2]), q = P(b[0], b[1], b[2]);
  items.push({ d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w });
}

/** Rounded-rect path in local face coordinates (rx in tile units, ry in px). */
function roundRectD(x, y, w, h, rx, ry) {
  const X = (n) => f1(n), Y = (n) => f1(n);
  return `M${X(x + rx)} ${Y(y)}H${X(x + w - rx)}Q${X(x + w)} ${Y(y)} ${X(x + w)} ${Y(y + ry)}`
    + `V${Y(y + h - ry)}Q${X(x + w)} ${Y(y + h)} ${X(x + w - rx)} ${Y(y + h)}`
    + `H${X(x + rx)}Q${X(x)} ${Y(y + h)} ${X(x)} ${Y(y + h - ry)}`
    + `V${Y(y + ry)}Q${X(x)} ${Y(y)} ${X(x + rx)} ${Y(y)}Z`;
}

/** Face transform matrices for left (v = v1) and right (u = u1) faces. */
function faceMats(u0, v0, u1, v1) {
  const fw = _fp.fw, fh = _fp.fh, zs = _fp.zs;
  const uu0 = fw === 1 ? u0 : (u0 - 0.5) * fw + 0.5;
  const uu1 = fw === 1 ? u1 : (u1 - 0.5) * fw + 0.5;
  const vv0 = fh === 1 ? v0 : (v0 - 0.5) * fh + 0.5;
  const vv1 = fh === 1 ? v1 : (v1 - 0.5) * fh + 0.5;
  return {
    left: [fw * HALF_W, fw * HALF_H, 0, -zs, (uu0 - vv1) * HALF_W, (uu0 + vv1) * HALF_H],
    right: [-fh * HALF_W, fh * HALF_H, 0, -zs, (uu1 - vv0) * HALF_W, (uu1 + vv0) * HALF_H],
  };
}

/** Ellipse path in a plane of constant z (u-v plane). */
function uvEllipseD(u, v, z, rx, ry = rx, n = 20) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + rx * Math.cos(t), v + ry * Math.sin(t), z));
  }
  return polyD(pts);
}

/** Ellipse path in a plane of constant v (u-z plane). */
function uEllipseD(u, v, z, ru, rz, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + ru * Math.cos(t), v, z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Circle in screen-aligned u-z plane, radius in px. */
function discD(u, v, z, r) {
  return uEllipseD(u, v, z, r / HALF_W, r);
}

/** Screen-space circle polygon centered at projected P(u, v, z). */
function screenCircleD(u, v, z, rPx, n = 22) {
  const [cx, cy] = P(u, v, z);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push([cx + rPx * Math.cos(t), cy + rPx * Math.sin(t)]);
  }
  return polyD(pts);
}

/** Standard ground diamond + inner apron pad with concrete expansion joints, gravel stipple & oil patches. */
function pad(items, ground, apron = null) {
  face(items, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], ground, shade(ground, 0.78), 0.55);
  const ap = apron || shade(ground, 1.05);
  face(items, [-0.44, -0.44, 0.05, 0.44, -0.44, 0.05, 0.44, 0.44, 0.05, -0.44, 0.44, 0.05], ap, shade(ap, 0.85), 0.42);
  const jointCol = shade(ap, 0.82);
  line(items, [-0.42, 0, 0.06], [0.42, 0, 0.06], jointCol, 0.36);
  line(items, [0, -0.42, 0.06], [0, 0.42, 0.06], jointCol, 0.36);
  // Deterministic gravel stipple & weathered yard stain
  const r = texRng(hashStr(String(ground) + '|' + String(ap)));
  for (let i = 0; i < 4; i++) {
    const gu = -0.36 + r() * 0.72;
    const gv = -0.36 + r() * 0.72;
    items.push({ d: uvEllipseD(gu, gv, 0.065, 0.016, 0.012, 8), fill: shade(ap, i % 2 ? 0.84 : 1.12) });
  }
  items.push({ d: uvEllipseD(-0.18 + r() * 0.36, 0.12 + r() * 0.2, 0.062, 0.055, 0.04, 10), fill: 'rgba(32,28,24,0.12)' });
}

/** Soft grounded contact shadow under a rectangular footprint. */
function contactShadow(items, u0, v0, u1, v1, z = 0.07, ox = -0.035, oy = 0.04) {
  const su0 = clampTile(u0 + ox), su1 = clampTile(u1 + Math.max(0, ox) + 0.02);
  const sv0 = clampTile(v0 + Math.min(0, oy)), sv1 = clampTile(v1 + oy);
  face(items, [su0, sv0, z, su1, sv0, z, su1, sv1, z, su0, sv1, z], 'rgba(18,24,33,0.22)');
}

/** Soft elliptical contact shadow under cylindrical structures. */
function cylShadow(items, u, v, r, z = 0.07) {
  items.push({ d: uvEllipseD(clampTile(u - r * 0.14), clampTile(v + r * 0.16), z, r * 1.12, r * 1.04), fill: 'rgba(18,24,33,0.22)' });
}

/**
 * Isometric box with 3-face lighting (left dark 0.72, right mid 0.90, top lit 1.14),
 * crisp 0.48–0.55px outlines, and optional architectural detailing (plinth, corrugated ribbing,
 * masonry courses, or recessed parapet roof deck).
 */
function box(items, u0, v0, u1, v1, z0, z1, color, topColor = null, w = 0.52, opts = null) {
  const o = opts || {};
  const e = shade(color, 0.38);
  if (o.shadow !== false && z0 <= 0.3) contactShadow(items, u0, v0, u1, v1, Math.max(0.06, z0));
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.72), e, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.90), e, w);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], topColor || shade(color, 1.14), e, w);

  if (o.plinth && z1 - z0 > 5) {
    const ph = Math.min(2.0, (z1 - z0) * 0.15);
    const pc = shade(color, 0.58);
    face(items, [u0, v1 + 0.001, z0, u1, v1 + 0.001, z0, u1, v1 + 0.001, z0 + ph, u0, v1 + 0.001, z0 + ph], shade(pc, 0.85), e, 0.38);
    face(items, [u1 + 0.001, v0, z0, u1 + 0.001, v1, z0, u1 + 0.001, v1, z0 + ph, u1 + 0.001, v0, z0 + ph], pc, e, 0.38);
  }
  if (o.corrugated && z1 - z0 > 4) {
    const step = o.ribStep || 0.075;
    for (let u = u0 + step; u < u1 - 0.02; u += step) {
      line(items, [u, v1 + 0.002, z0 + 0.5], [u, v1 + 0.002, z1 - 0.5], shade(color, 0.56), 0.38);
    }
    for (let v = v0 + step; v < v1 - 0.02; v += step) {
      line(items, [u1 + 0.002, v, z0 + 0.5], [u1 + 0.002, v, z1 - 0.5], shade(color, 0.70), 0.38);
    }
  }
  if (o.parapet && (u1 - u0) > 0.14 && (v1 - v0) > 0.14) {
    const ins = 0.03;
    const deckCol = o.deck || shade(topColor || color, 0.86);
    face(items, [u0 + ins, v0 + ins, z1 + 0.05, u1 - ins, v0 + ins, z1 + 0.05, u1 - ins, v1 - ins, z1 + 0.05, u0 + ins, v1 - ins, z1 + 0.05], deckCol, shade(color, 0.52), 0.42);
  }
  // Subtle deterministic soot/rust weathering streak on tall industrial walls
  if ((u1 - u0) >= 0.22 && (z1 - z0) >= 8 && o.weather !== false) {
    const r = texRng(hashStr(`${f1(u0)}|${f1(v0)}|${f1(z0)}`));
    const wu = u0 + (u1 - u0) * (0.2 + r() * 0.55);
    line(items, [wu, v1 + 0.002, z0 + 1.2], [wu, v1 + 0.002, z0 + (z1 - z0) * 0.45], 'rgba(54,36,24,0.22)', 0.55);
  }
}

/** Pitched standing-seam gable roof with ridge cap beam and optional gable louver vent. */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color, opts = null) {
  const o = opts || {};
  const e = shade(color, 0.34);
  const w = o.w ?? 0.52;
  const ribs = o.ribs !== false;
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 1.04), e, w);
    face(items, [u1, v0, z, u1, vm, z + rh, u1, v1, z], shade(color, 0.82), e, w);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.72), e, w);
    if (ribs && (u1 - u0) > 0.18) {
      const n = Math.max(2, Math.floor((u1 - u0) / 0.11));
      for (let i = 1; i < n; i++) {
        const u = u0 + (u1 - u0) * (i / n);
        line(items, [u, v1, z + 0.2], [u, vm, z + rh - 0.1], shade(color, 0.52), 0.36);
      }
    }
    line(items, [u0, vm, z + rh], [u1, vm, z + rh], shade(color, 1.24), 0.9);
    line(items, [u0, v1, z], [u1, v1, z], shade(color, 0.42), 0.65);
    if (o.vent && rh >= 5.5) {
      face(items, [u1 + 0.002, vm - 0.038, z + rh * 0.38, u1 + 0.002, vm + 0.038, z + rh * 0.38, u1 + 0.002, vm + 0.038, z + rh * 0.68, u1 + 0.002, vm - 0.038, z + rh * 0.68], '#2a343d', shade(color, 0.4), 0.4);
    }
  } else {
    const um = (u0 + u1) / 2;
    face(items, [u0, v0, z, u0, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.70), e, w);
    face(items, [u0, v1, z, um, v1, z + rh, u1, v1, z], shade(color, 0.80), e, w);
    face(items, [u1, v0, z, u1, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 1.02), e, w);
    if (ribs && (v1 - v0) > 0.18) {
      const n = Math.max(2, Math.floor((v1 - v0) / 0.11));
      for (let i = 1; i < n; i++) {
        const v = v0 + (v1 - v0) * (i / n);
        line(items, [u1, v, z + 0.2], [um, v, z + rh - 0.1], shade(color, 0.68), 0.36);
      }
    }
    line(items, [um, v0, z + rh], [um, v1, z + rh], shade(color, 1.24), 0.9);
  }
}

/** Raised clerestory ventilation monitor ridge on industrial halls. */
function roofMonitor(items, u0, v0, u1, v1, z, h, wallColor, roofColor = PAL.slate, glass = '#9fc5d6') {
  box(items, u0, v0, u1, v1, z, z + h, wallColor, null, 0.45, { shadow: false });
  face(items, [u0 + 0.02, v1 + 0.002, z + h * 0.22, u1 - 0.02, v1 + 0.002, z + h * 0.22, u1 - 0.02, v1 + 0.002, z + h * 0.78, u0 + 0.02, v1 + 0.002, z + h * 0.78], shade(glass, 0.78), '#2c3d4c', 0.38);
  face(items, [u1 + 0.002, v0 + 0.02, z + h * 0.22, u1 + 0.002, v1 - 0.02, z + h * 0.22, u1 + 0.002, v1 - 0.02, z + h * 0.78, u1 + 0.002, v0 + 0.02, z + h * 0.78], glass, '#2c3d4c', 0.38);
  gable(items, u0 - 0.015, v0 - 0.015, u1 + 0.015, v1 + 0.015, z + h, h * 0.52, 'u', roofColor, { ribs: false, w: 0.45 });
}

/** Vertical cylinder / truncated cone with 3-tone shading, specular highlight, and optional weld rings. */
function cyl(items, u, v, r, z0, z1, color, rt = r, opts = null) {
  const o = opts || {};
  const e = shade(color, 0.38);
  const w = o.w ?? 0.5;
  if (o.shadow !== false && z0 <= 0.6) cylShadow(items, u, v, r, Math.max(0.06, z0));
  const arc = (a0, a1, radius, z, steps = 8) => {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = (a0 + (a1 - a0) * (i / steps)) * Math.PI / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  const rb = arc(-45, 45, r, z0), rt2 = arc(45, -45, rt, z1);
  face(items, [...rb, ...rt2], shade(color, 0.94), e, w);
  const hb = arc(-22, 12, r * 1.003, z0 + 0.3, 4), ht = arc(12, -22, rt * 1.003, z1 - 0.3, 4);
  face(items, [...hb, ...ht], shade(color, 1.08), null);
  const lb = arc(45, 135, r, z0), lt = arc(135, 45, rt, z1);
  face(items, [...lb, ...lt], shade(color, 0.68), e, w);
  if (o.rings && o.rings > 0) {
    for (let i = 1; i <= o.rings; i++) {
      const k = i / (o.rings + 1);
      const rz = z0 + (z1 - z0) * k;
      const rr = r + (rt - r) * k;
      const pts = [];
      for (let j = 0; j <= 10; j++) {
        const t = (-45 + 180 * (j / 10)) * Math.PI / 180;
        pts.push(P(u + rr * Math.cos(t), v + rr * Math.sin(t), rz));
      }
      let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
      for (let j = 1; j < pts.length; j++) d += 'L' + f1(pts[j][0]) + ' ' + f1(pts[j][1]);
      items.push({ d, stroke: shade(color, 0.48), w: 0.4 });
    }
  }
  const tallIndustrial = (z1 - z0) >= 10 && r >= 0.08 && o.cap !== false;
  const showWeather = o.weather !== undefined ? o.weather : tallIndustrial;
  const showGuardrail = o.guardrail !== undefined ? o.guardrail : tallIndustrial;
  const showLadder = o.ladder !== undefined ? o.ladder : tallIndustrial;
  if (showWeather) {
    // Subtle vertical rust/oil drip streaks on front-facing cylinder arc
    for (const [deg, frac, col] of [[-12, 0.62, 'rgba(92,52,28,0.28)'], [32, 0.48, 'rgba(15,23,42,0.22)'], [84, 0.55, 'rgba(68,42,24,0.25)']]) {
      const th = deg * Math.PI / 180;
      const zBot = z1 - (z1 - z0) * frac;
      const rTop = rt * 1.004;
      const rMid = (r + (rt - r) * (1 - frac)) * 1.004;
      const pTop = P(u + rTop * Math.cos(th), v + rTop * Math.sin(th), z1 - 0.35);
      const pBot = P(u + rMid * Math.cos(th), v + rMid * Math.sin(th), zBot);
      items.push({ d: `M${f1(pTop[0])} ${f1(pTop[1])}L${f1(pBot[0])} ${f1(pBot[1])}`, stroke: col, w: 0.75 });
    }
  }
  if (o.cap !== false) {
    items.push({ d: uvEllipseD(u, v, z1, rt), fill: shade(color, 1.18), stroke: e, w });
  }
  if (showGuardrail && o.cap !== false) {
    // Top safety guardrail ring + perimeter stanchions
    const railZ = z1 + 1.5;
    const gr = rt * 0.96;
    items.push({ d: uvEllipseD(u, v, railZ, gr), stroke: '#475569', w: 0.55 });
    for (const deg of [-35, 10, 55, 100, 140]) {
      const th = deg * Math.PI / 180;
      const p0 = P(u + gr * Math.cos(th), v + gr * Math.sin(th), z1);
      const p1 = P(u + gr * Math.cos(th), v + gr * Math.sin(th), railZ);
      items.push({ d: `M${f1(p0[0])} ${f1(p0[1])}L${f1(p1[0])} ${f1(p1[1])}`, stroke: '#334155', w: 0.45 });
    }
  }
  if (showLadder) {
    // Side caged service ladder on front-right flank
    const thA = 16 * Math.PI / 180, thB = 26 * Math.PI / 180;
    const lr0 = r * 1.05, lr1 = rt * 1.05;
    const a0 = P(u + lr0 * Math.cos(thA), v + lr0 * Math.sin(thA), z0 + 0.4);
    const a1 = P(u + lr1 * Math.cos(thA), v + lr1 * Math.sin(thA), z1 + 0.6);
    const b0 = P(u + lr0 * Math.cos(thB), v + lr0 * Math.sin(thB), z0 + 0.4);
    const b1 = P(u + lr1 * Math.cos(thB), v + lr1 * Math.sin(thB), z1 + 0.6);
    items.push({ d: `M${f1(a0[0])} ${f1(a0[1])}L${f1(a1[0])} ${f1(a1[1])}`, stroke: '#334155', w: 0.45 });
    items.push({ d: `M${f1(b0[0])} ${f1(b0[1])}L${f1(b1[0])} ${f1(b1[1])}`, stroke: '#334155', w: 0.45 });
    const hSpan = z1 - z0;
    const rungs = Math.max(3, Math.min(9, Math.round(hSpan / 3.2)));
    for (let i = 1; i <= rungs; i++) {
      const k = i / (rungs + 1);
      const rz = z0 + 0.4 + (hSpan + 0.2) * k;
      const rr = lr0 + (lr1 - lr0) * k;
      const r0 = P(u + rr * Math.cos(thA), v + rr * Math.sin(thA), rz);
      const r1 = P(u + rr * Math.cos(thB), v + rr * Math.sin(thB), rz);
      items.push({ d: `M${f1(r0[0])} ${f1(r0[1])}L${f1(r1[0])} ${f1(r1[1])}`, stroke: '#64748b', w: 0.35 });
      if (k >= 0.35 && i % 2 === 0) {
        const cage = P(u + (rr * 1.08) * Math.cos((thA + thB) / 2), v + (rr * 1.08) * Math.sin((thA + thB) / 2), rz);
        items.push({ d: `M${f1(r0[0])} ${f1(r0[1])}Q${f1(cage[0])} ${f1(cage[1])} ${f1(r1[0])} ${f1(r1[1])}`, stroke: '#475569', w: 0.32 });
      }
    }
  }
}

/** Horizontal ring band on a cylinder (rim, walkway, hazard collar). */
function cylBand(items, u, v, r, z, color, w = 0.48) {
  items.push({ d: uvEllipseD(u, v, z, r), fill: shade(color, 1.06), stroke: shade(color, 0.40), w });
}

/** Painted stripe band around the visible front arc of a cylinder (no top cap). */
function cylStripe(items, u, v, r0, z0, z1, color, r1 = r0) {
  const e = shade(color, 0.42);
  const arc = (a0, a1, radius, z) => {
    const out = [];
    for (let i = 0; i <= 6; i++) {
      const t = (a0 + (a1 - a0) * (i / 6)) * Math.PI / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  face(items, [...arc(-45, 45, r0, z0), ...arc(45, -45, r1, z1)], shade(color, 0.96), e, 0.45);
  face(items, [...arc(45, 135, r0, z0), ...arc(135, 45, r1, z1)], shade(color, 0.72), e, 0.45);
}

/** Conical/domed cap on top of silos and storage tanks with radial seam lines. */
function domeCap(items, u, v, r, z, h, color) {
  cyl(items, u, v, r, z, z + h * 0.72, color, r * 0.44, { shadow: false, cap: false, w: 0.45 });
  cyl(items, u, v, r * 0.44, z + h * 0.72, z + h, shade(color, 1.06), r * 0.14, { shadow: false, w: 0.42 });
  for (const ang of [-20, 30, 85, 125]) {
    const t = ang * Math.PI / 180;
    line(items, [u + r * Math.cos(t), v + r * Math.sin(t), z], [u + r * 0.14 * Math.cos(t), v + r * 0.14 * Math.sin(t), z + h], shade(color, 0.52), 0.35);
  }
}

/** Subdivided faceted mound of bulk material (ore, coal, aggregate) with base rubble scatter. */
function mound(items, r, u, v, rad, h, color) {
  const e = shade(color, 0.42);
  const jx = (r() - 0.5) * rad * 0.22;
  const jy = (r() - 0.5) * rad * 0.16;
  const hh = h * (0.88 + 0.24 * r());
  const cu = u + jx, cv = v + jy;
  const L = [u - rad, v], R = [u + rad, v], F = [u, v + rad * 0.82], B = [u, v - rad * 0.82];
  const LF = [u - rad * 0.68, v + rad * 0.56], RF = [u + rad * 0.68, v + rad * 0.56];
  items.push({ d: uvEllipseD(clampTile(u - rad * 0.08), clampTile(v + rad * 0.1), 0.25, rad * 1.10, rad * 0.86), fill: 'rgba(18,24,33,0.22)' });
  face(items, [B[0], B[1], 0.3, R[0], R[1], 0.3, cu, cv, hh], shade(color, 0.62), e, 0.48);
  face(items, [B[0], B[1], 0.3, L[0], L[1], 0.3, cu, cv, hh], shade(color, 0.52), e, 0.48);
  face(items, [L[0], L[1], 0.3, LF[0], LF[1], 0.3, cu, cv, hh], shade(color, 0.72), e, 0.46);
  face(items, [LF[0], LF[1], 0.3, F[0], F[1], 0.3, cu, cv, hh], shade(color, 0.86), e, 0.46);
  face(items, [F[0], F[1], 0.3, RF[0], RF[1], 0.3, cu, cv, hh], shade(color, 1.04), e, 0.46);
  face(items, [RF[0], RF[1], 0.3, R[0], R[1], 0.3, cu, cv, hh], shade(color, 1.14), e, 0.46);
  line(items, [F[0] * 0.35 + cu * 0.65, F[1] * 0.35 + cv * 0.65, hh * 0.65], [cu, cv, hh], shade(color, 1.22), 0.45);
  for (let i = 0; i < 5; i++) {
    const a = (0.25 + i * 0.62 + r() * 0.25) % Math.PI;
    const lu = clampTile(u + Math.cos(a) * rad * (0.86 + r() * 0.14)), lv = clampTile(v + Math.sin(a) * rad * (0.64 + r() * 0.12));
    const lr = rad * (0.11 + r() * 0.08);
    items.push({ d: uvEllipseD(lu, lv, 0.3, lr, lr * 0.7), fill: shade(color, i % 2 ? 1.14 : 0.90), stroke: e, w: 0.40 });
  }
}

/** Recessed multi-pane factory window grid with dark frames, muntin bars, and sky glint highlights. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, cols, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || '#f2c66d';
  const litCore = '#fde68a';
  const dark = opts.dark || '#2a3a4a';
  const darkR = opts.darkR || '#374e63';
  const frameCol = '#1c2630';
  const glint = opts.glint || '#9ec5d8';
  const ww = opts.ww || 0.070;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / rows;
  const wh = Math.min(opts.wh || 3.4, rowH * 0.58);
  const doLeft = opts.left !== false;
  const doRight = opts.right !== false;
  const drawPane = (x, y, mat, isLit, baseDark) => {
    items.push({ d: roundRectD(x - 0.005, y - 0.3, ww + 0.01, wh + 0.6, 0.007, 0.3), fill: frameCol, m: mat });
    items.push({ d: roundRectD(x, y, ww, wh, 0.005, 0.25), fill: isLit ? lit : baseDark, m: mat });
    if (isLit) {
      items.push({ d: roundRectD(x + ww * 0.16, y + wh * 0.2, ww * 0.68, wh * 0.55, 0.004, 0.18), fill: litCore, m: mat });
    } else {
      items.push({ d: `M${f1(x + ww * 0.1)} ${f1(y + wh * 0.78)}L${f1(x + ww * 0.55)} ${f1(y + wh * 0.78)}L${f1(x + ww * 0.35)} ${f1(y + wh * 0.42)}L${f1(x + ww * 0.1)} ${f1(y + wh * 0.42)}Z`, fill: glint, m: mat });
    }
    items.push({ d: `M${f1(x + ww * 0.5)} ${f1(y)}L${f1(x + ww * 0.5)} ${f1(y + wh)}`, stroke: frameCol, w: 0.32, m: mat });
    items.push({ d: `M${f1(x)} ${f1(y + wh * 0.5)}L${f1(x + ww)} ${f1(y + wh * 0.5)}`, stroke: frameCol, w: 0.32, m: mat });
  };
  for (let row = 0; row < rows; row++) {
    const zb = z0 + 1.0 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const t = (c + 0.5) / cols;
      const litHere = r() < (opts.litChance ?? 0.22);
      if (doLeft) drawPane((u1 - u0) * (0.09 + 0.82 * t) - ww / 2, zb, M.left, litHere, dark);
      if (doRight) drawPane((v1 - v0) * (0.09 + 0.82 * t) - ww / 2, zb, M.right, litHere, darkR);
    }
  }
}

/** Northlight sawtooth factory roof with glazed clerestory mullions, standing seams, and front gables. */
function sawtooth(items, u0, v0, u1, v1, z, teeth, rise, roofColor, glass = '#c5e2ee') {
  const du = (u1 - u0) / teeth;
  const e = shade(roofColor, 0.34);
  for (let i = 0; i < teeth; i++) {
    const a = u0 + i * du;
    const b = a + du;
    face(items, [a, v0, z, a, v1, z, a, v1, z + rise, a, v0, z + rise], glass, shade(glass, 0.48), 0.48);
    for (let k = 1; k <= 3; k++) {
      const vm = v0 + (v1 - v0) * (k / 4);
      line(items, [a, vm, z], [a, vm, z + rise], '#475a6b', 0.36);
    }
    face(items, [b, v0, z, b, v1, z, a, v1, z + rise, a, v0, z + rise], shade(roofColor, i % 2 ? 0.94 : 0.86), e, 0.5);
    for (let k = 1; k <= 2; k++) {
      const vm = v0 + (v1 - v0) * (k / 3);
      line(items, [a, vm, z + rise - 0.2], [b, vm, z + 0.2], shade(roofColor, 0.6), 0.35);
    }
    face(items, [a, v1, z, b, v1, z, a, v1, z + rise], shade(roofColor, 0.66), e, 0.48);
    line(items, [a, v0, z + rise], [a, v1, z + rise], shade(roofColor, 1.24), 0.7);
  }
  line(items, [u0, v1, z], [u1, v1, z], shade(roofColor, 0.42), 0.7);
}

/** Inclined truss belt conveyor with trestle legs, side channel, material ribbon, and head pulley. */
function conveyor(items, A, B, beltColor, legs = [0.3, 0.65]) {
  for (const t of legs) {
    const u = A[0] + (B[0] - A[0]) * t;
    const v = A[1] + (B[1] - A[1]) * t;
    const z = A[2] + (B[2] - A[2]) * t;
    line(items, [u - 0.03, v - 0.02, 0.1], [u, v, z - 1.0], '#475569', 0.9);
    line(items, [u + 0.03, v + 0.02, 0.1], [u, v, z - 1.0], '#475569', 0.9);
  }
  line(items, [A[0], A[1], A[2] - 1.1], [B[0], B[1], B[2] - 1.1], '#333b42', 1.3);
  line(items, A, B, '#3a424a', 3.2);
  line(items, [A[0], A[1], A[2] + 0.9], [B[0], B[1], B[2] + 0.9], beltColor, 1.35);
  items.push({ d: discD(B[0], B[1], B[2], 2.5), fill: PAL.steel, stroke: '#2c333a', w: 0.6 });
}

/** Corrugated roll-up bay door on left (v = fixed) or right (u = fixed) face. */
function rollDoor(items, side, fixed, a0, a1, z0, z1, doorColor = '#b7bec6', openFrac = 0) {
  const dark = '#1e252c';
  const outline = '#333c46';
  const zSplit = z0 + (z1 - z0) * openFrac;
  if (side === 'left') {
    if (openFrac > 0) face(items, [a0, fixed, z0, a1, fixed, z0, a1, fixed, zSplit, a0, fixed, zSplit], dark, outline, 0.45);
    if (openFrac < 1) {
      face(items, [a0, fixed, zSplit, a1, fixed, zSplit, a1, fixed, z1, a0, fixed, z1], shade(doorColor, 0.80), outline, 0.48);
      for (let z = zSplit + 1.8; z < z1 - 0.3; z += 1.8) line(items, [a0 + 0.004, fixed, z], [a1 - 0.004, fixed, z], shade(doorColor, 0.52), 0.38);
    }
  } else {
    if (openFrac > 0) face(items, [fixed, a0, z0, fixed, a1, z0, fixed, a1, zSplit, fixed, a0, zSplit], dark, outline, 0.45);
    if (openFrac < 1) {
      face(items, [fixed, a0, zSplit, fixed, a1, zSplit, fixed, a1, z1, fixed, a0, z1], shade(doorColor, 0.94), outline, 0.48);
      for (let z = zSplit + 1.8; z < z1 - 0.3; z += 1.8) line(items, [fixed, a0 + 0.004, z], [fixed, a1 - 0.004, z], shade(doorColor, 0.60), 0.38);
    }
  }
}

/** Tiny isometric car for auto workshop lift & car factory staging lot. */
function miniCar(items, u, v, z, color, axis = 'u') {
  if (axis === 'u') {
    box(items, u - 0.08, v - 0.042, u + 0.08, v + 0.042, z, z + 2.6, color, null, 0.45, { shadow: false });
    box(items, u - 0.045, v - 0.036, u + 0.04, v + 0.036, z + 2.6, z + 4.4, '#d9eef7', shade(color, 1.15), 0.42, { shadow: false });
  } else {
    box(items, u - 0.042, v - 0.08, u + 0.042, v + 0.08, z, z + 2.6, color, null, 0.45, { shadow: false });
    box(items, u - 0.036, v - 0.045, u + 0.036, v + 0.04, z + 2.6, z + 4.4, '#d9eef7', shade(color, 1.15), 0.42, { shadow: false });
  }
}

/** Shared architectural palette harmonised with industrySvg.js. */
const PAL = {
  concrete: '#b5afa4',
  concreteLight: '#d2cdc2',
  concreteDark: '#8b867d',
  asphalt: '#686d73',
  steel: '#8f9aa4',
  steelLight: '#bac4cc',
  steelDark: '#5b656e',
  slate: '#47525e',
  brick: '#a85f49',
  barnRed: '#b23228',
  white: '#f2f3ef',
  cream: '#e6e2d6',
  glass: '#bfe1ee',
  glassDark: '#364d61',
  cyan: '#22d3ee',
  cyanGlow: '#67e8f9',
  skyBlue: '#38bdf8',
  waterBlue: '#2980b9',
  turquoise: '#2dd4bf',
  orange: '#ea7528',
  hazardRed: '#dc2626',
  yellow: '#eab308',
  ironOre: '#8c3b27',
  ironOreLight: '#b5543a',
  bauxite: '#c46f32',
  bauxiteLight: '#df9452',
  coal: '#343536',
  coalLight: '#525457',
  wheat: '#d9b44a',
  cropGreen: '#3f9142',
  flame: '#f97316',
  flameCore: '#fde047',
  slag: '#ef4444',
};

/**
 * Per-building isometric SVG scene builders (all 35 Supply-Chain, Storage, Construction & Utility buildings).
 * @type {Record<string, (items:object[], r:()=>number, variant:number)=>void>}
 */
const BUILDERS = {
  // ============================================================================
  // MANUFACTURING & LOGISTICS (9)
  // ============================================================================

  /** Garage bays + hydraulic car lift + rooftop wrench/tool sign. */
  auto_workshop(items, r, variant) {
    pad(items, '#777c82', '#898e94');
    // Yellow bay apron guide lines
    line(items, [-0.34, 0.22, 0.1], [-0.34, 0.42, 0.1], PAL.yellow, 0.65);
    line(items, [-0.10, 0.22, 0.1], [-0.10, 0.42, 0.1], PAL.yellow, 0.65);
    line(items, [0.14, 0.22, 0.1], [0.14, 0.42, 0.1], PAL.yellow, 0.65);
    // Main corrugated workshop building with recessed parapet roof
    box(items, -0.42, -0.40, 0.20, 0.14, 0.05, 16.5, '#cfd4d8', '#b7bec4', 0.52, { corrugated: true, parapet: true, plinth: true });
    // Corporate blue fascia stripe
    face(items, [-0.42, 0.141, 13.8, 0.20, 0.141, 13.8, 0.20, 0.141, 16.2, -0.42, 0.141, 16.2], '#2563eb', '#1e40af', 0.48);
    face(items, [0.201, -0.40, 13.8, 0.201, 0.14, 13.8, 0.201, 0.14, 16.2, 0.201, -0.40, 16.2], '#3b82f6', '#1e40af', 0.48);
    // Two corrugated garage bays on left face + safety bollards
    rollDoor(items, 'left', 0.142, -0.36, -0.14, 0.2, 11.5, '#cbd5e1', 0.72);
    rollDoor(items, 'left', 0.142, -0.06, 0.14, 0.2, 11.5, '#cbd5e1', 0.35);
    line(items, [-0.38, 0.17, 0.1], [-0.38, 0.17, 2.5], PAL.yellow, 1.0);
    line(items, [0.16, 0.17, 0.1], [0.16, 0.17, 2.5], PAL.yellow, 1.0);
    // Office door + glazed reception window with glint on right face
    face(items, [0.202, -0.30, 0.2, 0.202, -0.18, 0.2, 0.202, -0.18, 9.5, 0.202, -0.30, 9.5], '#243442', '#1e293b', 0.48);
    face(items, [0.202, -0.12, 4.5, 0.202, 0.08, 4.5, 0.202, 0.08, 10.5, 0.202, -0.12, 10.5], PAL.glass, '#334155', 0.5);
    line(items, [0.203, -0.02, 4.5], [0.203, -0.02, 10.5], '#334155', 0.4);
    // Rooftop HVAC unit + braced wrench sign board
    box(items, -0.34, -0.32, -0.14, -0.16, 16.5, 19.5, '#94a3b8', null, 0.45, { shadow: false });
    line(items, [-0.26, 0.04, 16.5], [-0.26, 0.04, 21], PAL.steelDark, 1.1);
    line(items, [0.06, 0.04, 16.5], [0.06, 0.04, 21], PAL.steelDark, 1.1);
    face(items, [-0.30, 0.04, 20, 0.10, 0.04, 20, 0.10, 0.04, 29, -0.30, 0.04, 29], '#1d4ed8', '#0f172a', 0.65);
    face(items, [-0.27, 0.045, 21, 0.07, 0.045, 21, 0.07, 0.045, 28, -0.27, 0.045, 28], PAL.yellow, '#b45309', 0.48);
    line(items, [-0.20, 0.05, 22.8], [0.0, 0.05, 26.2], '#334155', 1.9);
    items.push({ d: discD(-0.20, 0.05, 22.8, 1.7), fill: '#334155' });
    items.push({ d: discD(0.0, 0.05, 26.2, 1.9), fill: '#334155' });
    // Outdoor hydraulic two-post car lift in front-right yard with elevated car
    const carCols = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b'];
    const liftCarCol = carCols[(variant + 1) % carCols.length];
    box(items, 0.18, 0.12, 0.42, 0.36, 0.05, 1.0, '#94a3b8', null, 0.45);
    line(items, [0.22, 0.14, 1.0], [0.22, 0.14, 13.5], '#dc2626', 1.7);
    line(items, [0.38, 0.30, 1.0], [0.38, 0.30, 13.5], '#dc2626', 1.7);
    line(items, [0.22, 0.14, 13.5], [0.38, 0.30, 13.5], '#b91c1c', 1.1);
    face(items, [0.21, 0.16, 5.8, 0.39, 0.16, 5.8, 0.39, 0.30, 5.8, 0.21, 0.30, 5.8], '#475569', '#1e293b', 0.48);
    miniCar(items, 0.30, 0.23, 6.0, liftCarCol, 'u');
    // Tire stack & red tool chest
    cyl(items, -0.36, 0.32, 0.045, 0.1, 3.8, '#262626', 0.045, { rings: 2 });
    box(items, -0.24, 0.28, -0.14, 0.36, 0.1, 4.2, '#dc2626', null, 0.45);
  },

  /** Sawtooth assembly hall + finished car staging lot + collared smokestack. */
  car_factory(items, r, variant) {
    pad(items, '#878b8e', '#9ca0a4');
    // Tall striped smokestack with concrete plinth, collar & ladder
    box(items, -0.43, -0.43, -0.25, -0.25, 0.05, 3.5, '#7e8388', null, 0.45);
    cyl(items, -0.34, -0.34, 0.09, 0.2, 55, '#a05a46', 0.064, { rings: 2, shadow: false });
    cylStripe(items, -0.34, -0.34, 0.072, 44, 49, PAL.white, 0.069);
    cylStripe(items, -0.34, -0.34, 0.069, 49, 54, PAL.hazardRed, 0.065);
    cylBand(items, -0.34, -0.34, 0.072, 55, '#5b656e', 0.48);
    items.push({ d: uvEllipseD(-0.34, -0.34, 55.1, 0.048), fill: '#26292d' });
    line(items, [-0.25, -0.34, 3.5], [-0.27, -0.34, 52], '#4b5563', 0.6);
    // Main corrugated sawtooth assembly hall
    box(items, -0.42, -0.28, 0.34, 0.10, 0.05, 18.5, '#6e7e8e', null, 0.52, { corrugated: true, plinth: true });
    windowGrid(items, -0.42, -0.28, 0.34, 0.10, 5, 16.5, 5, 2, r, { litChance: 0.35, dark: '#283848', darkR: '#374c61' });
    sawtooth(items, -0.43, -0.29, 0.35, 0.11, 18.5, 3, 8.2, PAL.slate, '#cde4ee');
    // Assembly exit roll-up door + cantilevered rain canopy
    rollDoor(items, 'left', 0.102, 0.08, 0.26, 0.2, 10, '#cbd5e1', 0.55);
    face(items, [0.05, 0.10, 10.6, 0.29, 0.10, 10.6, 0.29, 0.17, 9.6, 0.05, 0.17, 9.6], PAL.slate, '#1e293b', 0.48);
    // Finished car staging lot in foreground with painted stalls
    face(items, [-0.42, 0.16, 0.12, 0.42, 0.16, 0.12, 0.42, 0.44, 0.12, -0.42, 0.44, 0.12], '#5e646b', '#444950', 0.5);
    for (let i = 0; i <= 4; i++) {
      const u = -0.36 + i * 0.18;
      line(items, [u, 0.20, 0.18], [u, 0.40, 0.18], '#e2e8f0', 0.5);
    }
    const palette = ['#dc2626', '#2563eb', '#f8fafc', '#eab308', '#16a34a'];
    for (let i = 0; i < 4; i++) {
      const u = -0.27 + i * 0.18;
      miniCar(items, u, 0.30, 0.25, palette[(i + variant) % palette.length], 'v');
    }
  },

  /** Clean orange-and-white processing hall + stainless dome silos + loading bay. */
  food_plant(items, r) {
    pad(items, '#c8c3b8', '#dcd8ce');
    // Twin stainless steel ingredient silos with weld rings, dome caps & ladders
    cyl(items, -0.32, -0.24, 0.12, 0.2, 34, '#cfd6dc', 0.115, { rings: 3 });
    domeCap(items, -0.32, -0.24, 0.115, 34, 4.5, '#dce2e8');
    cyl(items, -0.10, -0.32, 0.105, 0.2, 30, '#c3cbd2', 0.10, { rings: 2 });
    domeCap(items, -0.10, -0.32, 0.10, 30, 3.8, '#d4dce2');
    // Connecting stainless transfer pipe & rooftop catwalk
    line(items, [-0.32, -0.24, 28], [-0.10, -0.32, 28], '#64748b', 1.4);
    line(items, [-0.32, -0.24, 30.5], [-0.10, -0.32, 30.5], '#94a3b8', 0.65);
    line(items, [-0.10, -0.32, 22], [0.04, -0.14, 18], '#94a3b8', 1.6);
    // Clean white processing hall with parapet rim & plinth
    box(items, -0.28, -0.14, 0.34, 0.24, 0.05, 18.5, PAL.white, '#e9ebe6', 0.52, { parapet: true, plinth: true });
    // Signature vibrant orange sanitary fascia band
    face(items, [-0.28, 0.241, 13.8, 0.34, 0.241, 13.8, 0.34, 0.241, 17.5, -0.28, 0.241, 17.5], shade(PAL.orange, 0.85), shade(PAL.orange, 0.42), 0.48);
    face(items, [0.341, -0.14, 13.8, 0.341, 0.24, 13.8, 0.341, 0.24, 17.5, 0.341, -0.14, 17.5], PAL.orange, shade(PAL.orange, 0.42), 0.48);
    // Recessed hygienic strip windows
    windowGrid(items, -0.28, -0.14, 0.34, 0.24, 5, 12.2, 4, 1, r, { litChance: 0.4, dark: '#3c586b', darkR: '#4d6f85', wh: 3.4 });
    // Rooftop refrigeration chillers & vent stack
    box(items, -0.16, -0.06, 0.06, 0.12, 18.5, 22.5, '#cbd5e1', null, 0.45, { shadow: false });
    cyl(items, 0.18, 0.04, 0.06, 18.5, 23.5, '#b8c2cc', 0.055, { shadow: false });
    // Loading bay with orange canopy + bollards + shipping crates
    rollDoor(items, 'left', 0.242, 0.02, 0.24, 0.2, 10.5, '#e2e8f0', 0.4);
    face(items, [-0.02, 0.24, 11.2, 0.28, 0.24, 11.2, 0.28, 0.36, 9.6, -0.02, 0.36, 9.6], PAL.orange, shade(PAL.orange, 0.42), 0.5);
    box(items, -0.24, 0.30, -0.12, 0.40, 0.1, 4.2, '#e2b06b', null, 0.45);
    box(items, -0.10, 0.32, 0.0, 0.40, 0.1, 3.4, '#d99a4e', null, 0.45);
  },

  /** Twin arched glazed glasshouses with visible green crop rows inside. */
  greenhouse_farm(items, r) {
    pad(items, '#658f43', '#759f50');
    // Irrigation tank with dome cap at back corner
    cyl(items, 0.32, -0.34, 0.08, 0.1, 11, '#8fb8c9', 0.075, { rings: 2 });
    domeCap(items, 0.32, -0.34, 0.075, 11, 2.2, '#a8cede');
    const drawHouse = (v0, v1) => {
      const u0 = -0.40, u1 = 0.28, vm = (v0 + v1) / 2;
      const baseH = 3.2, archH = 10.5;
      contactShadow(items, u0, v0, u1, v1, 0.08, -0.03, 0.03);
      face(items, [u0 + 0.02, v0 + 0.02, 0.15, u1 - 0.02, v0 + 0.02, 0.15, u1 - 0.02, v1 - 0.02, 0.15, u0 + 0.02, v1 - 0.02, 0.15], '#5c4938');
      for (let row = 0; row < 3; row++) {
        const rv = v0 + 0.055 + row * ((v1 - v0 - 0.11) / 2);
        box(items, u0 + 0.05, rv - 0.024, u1 - 0.05, rv + 0.024, 0.2, 3.6 + (row % 2) * 0.7, PAL.cropGreen, '#56b859', 0.4, { shadow: false });
        for (let k = 0; k < 5; k++) {
          const ku = u0 + 0.09 + k * 0.12 + (r() - 0.5) * 0.02;
          items.push({ d: uvEllipseD(ku, rv, 4.2, 0.032, 0.022), fill: k % 2 ? '#62c466' : '#3a8c3d' });
        }
      }
      face(items, [u0, v1, 0.1, u1, v1, 0.1, u1, v1, baseH, u0, v1, baseH], '#d7ddd8', '#7a8a82', 0.48);
      face(items, [u1, v0, 0.1, u1, v1, 0.1, u1, v1, baseH, u1, v0, baseH], '#e6ece7', '#7a8a82', 0.48);
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI, a1 = ((s + 1) / segs) * Math.PI;
        const va = vm - Math.cos(a0) * ((v1 - v0) / 2), za = baseH + Math.sin(a0) * archH;
        const vb = vm - Math.cos(a1) * ((v1 - v0) / 2), zb = baseH + Math.sin(a1) * archH;
        const glassCol = s < 2 ? '#d8f1f8' : s === 2 ? '#effafe' : '#b7dfec';
        face(items, [u0, va, za, u1, va, za, u1, vb, zb, u0, vb, zb], glassCol, '#5b7e8f', 0.48);
      }
      for (let i = 0; i <= 4; i++) {
        const ru = u0 + (u1 - u0) * (i / 4);
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI, a1 = ((s + 1) / segs) * Math.PI;
          const va = vm - Math.cos(a0) * ((v1 - v0) / 2), za = baseH + Math.sin(a0) * archH;
          const vb = vm - Math.cos(a1) * ((v1 - v0) / 2), zb = baseH + Math.sin(a1) * archH;
          line(items, [ru, va, za], [ru, vb, zb], '#527382', i === 4 ? 0.8 : 0.5);
        }
      }
      const endPts = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI;
        endPts.push(u1, vm - Math.cos(a) * ((v1 - v0) / 2), baseH + Math.sin(a) * archH);
      }
      endPts.push(u1, v1, baseH, u1, v0, baseH);
      face(items, endPts, '#cdebf5', '#527382', 0.52);
      face(items, [u1 + 0.002, vm - 0.04, 0.2, u1 + 0.002, vm + 0.04, 0.2, u1 + 0.002, vm + 0.04, 7.5, u1 + 0.002, vm - 0.04, 7.5], '#4b9c4e', '#4c6d7a', 0.5);
    };
    drawHouse(-0.36, -0.04);
    drawHouse(0.06, 0.38);
  },

  /** Classic red barn + twin silver dome grain silos + golden wheat field. */
  grain_farm(items, r) {
    pad(items, '#7fa048', '#8eb054');
    // Golden wheat field on right half
    face(items, [0.04, -0.44, 0.12, 0.46, -0.44, 0.12, 0.46, 0.44, 0.12, 0.04, 0.44, 0.12], PAL.wheat, '#a0802c', 0.5);
    for (let u = 0.09; u <= 0.42; u += 0.08) line(items, [u, -0.40, 0.2], [u, 0.40, 0.2], '#b59438', 0.7);
    for (let i = 0; i < 14; i++) {
      const wu = 0.08 + r() * 0.34, wv = -0.38 + r() * 0.76;
      line(items, [wu, wv, 0.2], [wu, wv, 3.0], '#f0cf65', 0.7);
    }
    for (let i = 0; i <= 3; i++) line(items, [0.06 + i * 0.13, 0.44, 0.1], [0.06 + i * 0.13, 0.44, 3.2], '#7c5c38', 0.7);
    line(items, [0.06, 0.44, 2.4], [0.45, 0.44, 2.4], '#9c784c', 0.6);
    // Twin silver galvanized grain silos with dome caps & weld rings
    cyl(items, -0.34, -0.30, 0.12, 0.2, 34, '#cbd2d9', 0.115, { rings: 3 });
    domeCap(items, -0.34, -0.30, 0.115, 34, 5.2, '#dce2e8');
    cyl(items, -0.12, -0.34, 0.105, 0.2, 28, '#bcc5ce', 0.10, { rings: 2 });
    domeCap(items, -0.12, -0.34, 0.10, 28, 4.4, '#d2dae2');
    line(items, [-0.34, -0.30, 28], [-0.12, -0.34, 28], '#64748b', 1.1);
    // Classic red timber-ribbed barn with cupola & X-braced door
    box(items, -0.42, -0.10, -0.02, 0.34, 0.05, 14, PAL.barnRed, null, 0.52, { corrugated: true, ribStep: 0.08 });
    face(items, [-0.42, 0.341, 0.05, -0.02, 0.341, 0.05, -0.02, 0.341, 1.4, -0.42, 0.341, 1.4], PAL.white);
    face(items, [-0.30, 0.342, 0.2, -0.12, 0.342, 0.2, -0.12, 0.342, 9.2, -0.30, 0.342, 9.2], shade(PAL.barnRed, 0.62), PAL.white, 0.65);
    line(items, [-0.30, 0.343, 0.2], [-0.12, 0.343, 9.2], PAL.white, 0.7);
    line(items, [-0.30, 0.343, 9.2], [-0.12, 0.343, 0.2], PAL.white, 0.7);
    face(items, [-0.019, 0.06, 9.5, -0.019, 0.18, 9.5, -0.019, 0.18, 13.0, -0.019, 0.06, 13.0], '#3a221c', PAL.white, 0.55);
    gable(items, -0.45, -0.13, 0.01, 0.37, 14, 9.5, 'u', PAL.slate);
    // Barn roof cupola
    box(items, -0.27, 0.06, -0.17, 0.16, 22.5, 25.5, '#eceae2', null, 0.42, { shadow: false });
    gable(items, -0.29, 0.04, -0.15, 0.18, 25.5, 2.4, 'u', PAL.slate, { ribs: false, w: 0.42 });
    // Hay bales
    items.push({ d: uvEllipseD(-0.36, 0.40, 1.8, 0.05, 0.04), fill: '#e0bc56', stroke: '#9e7e2a', w: 0.48 });
    items.push({ d: uvEllipseD(-0.26, 0.41, 1.8, 0.05, 0.04), fill: '#d4ae48', stroke: '#9e7e2a', w: 0.48 });
  },

  /** Large distribution hall with multi-bay truck docks, corrugated containers & yard markings. */
  logistics_hub(items, r, variant) {
    pad(items, '#6c7278', '#787f86');
    // Yellow yard lane & dock markings
    line(items, [-0.42, 0.16, 0.1], [0.42, 0.16, 0.1], PAL.yellow, 0.7);
    for (let i = 0; i < 4; i++) {
      const u = -0.32 + i * 0.20;
      line(items, [u, 0.06, 0.1], [u, 0.22, 0.1], '#f8fafc', 0.55);
    }
    // Large modern distribution hall with parapet roof & corrugated siding
    box(items, -0.44, -0.42, 0.38, 0.04, 0.05, 17.5, '#dce2e8', '#c6ced6', 0.52, { corrugated: true, parapet: true, plinth: true });
    face(items, [-0.44, 0.041, 14.5, 0.38, 0.041, 14.5, 0.38, 0.041, 17.0, -0.44, 0.041, 17.0], '#0284c7', '#075985', 0.48);
    face(items, [0.381, -0.42, 14.5, 0.381, 0.04, 14.5, 0.381, 0.04, 17.0, 0.381, -0.42, 17.0], '#0ea5e9', '#075985', 0.48);
    // 4 multi-bay truck docks with roll-up doors & safety bumpers
    for (let i = 0; i < 4; i++) {
      const u0 = -0.38 + i * 0.19;
      rollDoor(items, 'left', 0.042, u0, u0 + 0.13, 1.0, 9.5, '#94a3b8', i % 2 === 0 ? 0.6 : 0.0);
    }
    // Cantilevered steel dock canopy with tie rods
    face(items, [-0.42, 0.04, 10.6, 0.36, 0.04, 10.6, 0.36, 0.13, 9.6, -0.42, 0.13, 9.6], '#475569', '#1e293b', 0.52);
    for (const u of [-0.36, -0.10, 0.14, 0.34]) line(items, [u, 0.04, 13.0], [u, 0.12, 9.8], '#64748b', 0.45);
    // Rooftop HVAC units & skylights
    box(items, -0.26, -0.30, -0.06, -0.14, 17.5, 21, '#94a3b8', null, 0.45, { shadow: false });
    box(items, 0.08, -0.30, 0.24, -0.14, 17.5, 21, '#94a3b8', null, 0.45, { shadow: false });
    // Corrugated intermodal shipping container stacks in yard
    const cCols = ['#dc2626', '#1d4ed8', '#ea580c', '#15803d', '#0891b2'];
    box(items, -0.40, 0.24, -0.12, 0.38, 0.1, 6.2, cCols[variant % cCols.length], null, 0.45, { corrugated: true, ribStep: 0.05 });
    box(items, -0.40, 0.24, -0.12, 0.38, 6.2, 12.2, cCols[(variant + 1) % cCols.length], null, 0.45, { corrugated: true, ribStep: 0.05, shadow: false });
    box(items, -0.06, 0.26, 0.22, 0.40, 0.1, 6.2, cCols[(variant + 2) % cCols.length], null, 0.45, { corrugated: true, ribStep: 0.05 });
    // Parked white delivery trailer at right dock
    box(items, 0.24, 0.14, 0.38, 0.38, 1.2, 8.0, PAL.white, '#e2e8f0', 0.5);
    box(items, 0.25, 0.38, 0.37, 0.45, 0.8, 6.5, '#0284c7', null, 0.48, { shadow: false });
  },

  /** Ultra-clean white-and-cyan semiconductor fab with rooftop HEPA ducts & glowing blue cleanroom band. */
  electronics_fab(items, r) {
    pad(items, '#b8c3cc', '#cbd5de');
    line(items, [-0.44, 0.44, 0.1], [0.44, 0.44, 0.1], '#38bdf8', 0.7);
    line(items, [0.44, -0.44, 0.1], [0.44, 0.44, 0.1], '#38bdf8', 0.7);
    // Ultra-clean white fab main block with parapet rim & plinth
    box(items, -0.40, -0.36, 0.36, 0.32, 0.05, 21.5, '#f4f7fa', '#e5ecf2', 0.52, { parapet: true, plinth: true });
    // Glowing cyan cleanroom curtain-wall band wrapping both visible faces
    face(items, [-0.40, 0.321, 9.5, 0.36, 0.321, 9.5, 0.36, 0.321, 15.2, -0.40, 0.321, 15.2], '#0891b2', '#0e7490', 0.5);
    face(items, [-0.38, 0.322, 10.6, 0.34, 0.322, 10.6, 0.34, 0.322, 14.0, -0.38, 0.322, 14.0], PAL.cyanGlow);
    face(items, [0.361, -0.36, 9.5, 0.361, 0.32, 9.5, 0.361, 0.32, 15.2, 0.361, -0.36, 15.2], PAL.cyan, '#0e7490', 0.5);
    face(items, [0.362, -0.34, 10.6, 0.362, 0.30, 10.6, 0.362, 0.30, 14.0, 0.362, -0.34, 14.0], '#a5f3fc');
    for (let i = 1; i <= 4; i++) {
      const u = -0.40 + i * 0.152;
      line(items, [u, 0.323, 9.5], [u, 0.323, 15.2], '#0e7490', 0.5);
      const v = -0.36 + i * 0.136;
      line(items, [0.363, v, 9.5], [0.363, v, 15.2], '#0e7490', 0.5);
    }
    // Rooftop HEPA air-handling units & silver ductwork
    box(items, -0.34, -0.28, -0.06, -0.04, 21.5, 27.5, '#d5dee6', '#eef4f8', 0.48, { shadow: false });
    box(items, 0.04, -0.28, 0.28, -0.06, 21.5, 26.5, '#cbd6e0', '#e8f0f6', 0.48, { shadow: false });
    box(items, -0.30, 0.04, 0.24, 0.14, 21.5, 25, '#b8c7d4', null, 0.45, { shadow: false });
    box(items, -0.06, -0.20, 0.04, 0.18, 21.5, 25, '#b8c7d4', null, 0.45, { shadow: false });
    // Twin clean-gas scrubber cylinders with dome caps
    cyl(items, -0.26, 0.20, 0.055, 21.5, 31, '#dbe6ee', 0.05, { rings: 2, shadow: false });
    cyl(items, -0.14, 0.20, 0.055, 21.5, 29, '#dbe6ee', 0.05, { rings: 2, shadow: false });
    // Glass airlock entrance canopy
    box(items, 0.06, 0.32, 0.28, 0.42, 0.1, 7.2, '#bae6fd', '#e0f2fe', 0.48);
  },

  /** Corrugated steel storage depot with standing-seam roof, roll-up dock doors & pallet yard. */
  warehouse(items, r) {
    pad(items, '#96928a', '#a9a59c');
    // Corrugated steel depot body with plinth
    box(items, -0.42, -0.36, 0.34, 0.12, 0.05, 15.5, '#8c96a0', null, 0.52, { corrugated: true, plinth: true });
    // Standing-seam pitched steel gable roof + ridge cap + vent
    gable(items, -0.44, -0.38, 0.36, 0.14, 15.5, 6.8, 'u', '#5c6670', { vent: true });
    // Raised concrete loading dock apron & 3 roll-up doors + cantilevered steel canopy
    box(items, -0.40, 0.12, 0.32, 0.19, 0.05, 2.0, PAL.concrete, null, 0.45);
    for (let i = 0; i < 3; i++) {
      const u0 = -0.34 + i * 0.22;
      rollDoor(items, 'left', 0.122, u0, u0 + 0.15, 2.0, 10.5, '#cbd5e1', i === 1 ? 0.65 : 0.0);
    }
    face(items, [-0.38, 0.12, 11.2, 0.30, 0.12, 11.2, 0.30, 0.20, 10.2, -0.38, 0.20, 10.2], '#475569', '#1e293b', 0.48);
    // Pallet yard in foreground with stacked crates
    const pallets = [[-0.36, 0.26], [-0.16, 0.28], [0.04, 0.28]];
    for (let i = 0; i < pallets.length; i++) {
      const [pu, pv] = pallets[i];
      box(items, pu, pv, pu + 0.14, pv + 0.12, 0.1, 1.2, '#a9763f', null, 0.45);
      box(items, pu + 0.01, pv + 0.01, pu + 0.13, pv + 0.11, 1.2, 5.2 + (i % 2) * 2.2, i % 2 ? '#d4a36a' : '#c48f52', null, 0.45, { shadow: false });
    }
    // Detailed yellow forklift in front-right yard
    box(items, 0.24, 0.26, 0.34, 0.36, 0.4, 4.2, PAL.yellow, null, 0.48);
    line(items, [0.22, 0.28, 0.4], [0.22, 0.28, 7.8], '#334155', 1.0);
    line(items, [0.22, 0.34, 0.4], [0.22, 0.34, 7.8], '#334155', 1.0);
    line(items, [0.22, 0.28, 1.2], [0.16, 0.28, 1.2], '#475569', 0.9);
  },

  /** Dispatch center with wrap-around glass control room & delivery bay. */
  distribution_office(items, r) {
    pad(items, '#9fa5ab', '#b3b9bf');
    // Lower concrete & brick dispatch base
    box(items, -0.38, -0.36, 0.28, 0.14, 0.05, 10, '#c6bfb2', null, 0.52, { plinth: true });
    rollDoor(items, 'left', 0.142, -0.30, -0.06, 0.2, 8.2, '#cbd5e1', 0.55);
    // Cantilevered glass control room on upper floor with parapet
    box(items, -0.40, -0.38, 0.30, 0.16, 10, 19.5, '#5e6b78', '#8b97a4', 0.52, { parapet: true, shadow: false });
    face(items, [-0.40, 0.161, 11.2, 0.30, 0.161, 11.2, 0.30, 0.161, 17.8, -0.40, 0.161, 17.8], '#38bdf8', '#1e3a5f', 0.5);
    face(items, [0.301, -0.38, 11.2, 0.301, 0.16, 11.2, 0.301, 0.16, 17.8, 0.301, -0.38, 17.8], '#7dd3fc', '#1e3a5f', 0.5);
    for (let i = 1; i <= 3; i++) {
      line(items, [-0.40 + i * 0.175, 0.162, 11.2], [-0.40 + i * 0.175, 0.162, 17.8], '#1e3a5f', 0.5);
      line(items, [0.302, -0.38 + i * 0.135, 11.2], [0.302, -0.38 + i * 0.135, 17.8], '#1e3a5f', 0.5);
    }
    // Rooftop communications mast, cross-bracing & dish
    line(items, [-0.20, -0.20, 19.5], [-0.20, -0.20, 33], '#475569', 1.2);
    line(items, [-0.25, -0.20, 19.5], [-0.20, -0.20, 27], '#64748b', 0.65);
    items.push({ d: discD(-0.20, -0.20, 29.5, 3.2), fill: '#e2e8f0', stroke: '#475569', w: 0.58 });
    // Covered delivery bay canopy on front-right
    face(items, [0.02, 0.14, 9.5, 0.36, 0.14, 9.5, 0.36, 0.36, 8.8, 0.02, 0.36, 8.8], '#3b82f6', '#1e3a8a', 0.52);
    line(items, [0.34, 0.34, 0.1], [0.34, 0.34, 8.8], '#475569', 1.0);
    // White delivery van parked at bay
    box(items, 0.10, 0.22, 0.30, 0.34, 0.6, 5.4, PAL.white, '#f8fafc', 0.48);
    box(items, 0.24, 0.23, 0.30, 0.33, 2.8, 5.0, '#7dd3fc', null, 0.42, { shadow: false });
    box(items, -0.34, 0.26, -0.22, 0.36, 0.1, 3.6, '#d4a36a', null, 0.45);
    box(items, -0.20, 0.28, -0.10, 0.36, 0.1, 2.8, '#c48f52', null, 0.45);
  },

  // ============================================================================
  // HEAVY EXTRACTION & SMELTING (6)
  // ============================================================================

  /** Rust-red open pit/ore pile + X-braced steel headframe + truss conveyor. */
  iron_mine(items, r) {
    pad(items, '#8a6c5a', '#7c5d4c');
    // Rust-red open ore pit & heaped iron ore on right/front
    face(items, [-0.04, -0.14, 0.1, 0.42, -0.14, 0.1, 0.42, 0.38, 0.1, -0.04, 0.38, 0.1], '#6b3222', '#4d2216', 0.5);
    mound(items, r, 0.20, 0.18, 0.20, 11, PAL.ironOre);
    mound(items, r, 0.04, 0.30, 0.12, 6, PAL.ironOreLight);
    // Corrugated hoist house at base of headframe
    box(items, -0.42, -0.14, -0.12, 0.14, 0.05, 11.5, '#7c6b60', null, 0.52, { corrugated: true, plinth: true });
    windowGrid(items, -0.42, -0.14, -0.12, 0.14, 4, 10, 2, 1, r, { litChance: 0.4, right: false });
    gable(items, -0.44, -0.16, -0.10, 0.16, 11.5, 5.2, 'u', PAL.slate);
    // Full X-braced 4-leg steel lattice headframe tower
    const apex = [-0.22, -0.24, 48];
    const legs = [[-0.36, -0.38], [-0.08, -0.38], [-0.08, -0.10], [-0.36, -0.10]];
    for (const [lu, lv] of legs) line(items, [lu, lv, 1], apex, '#3d444b', 1.5);
    for (let t = 0; t < 3; t++) {
      const k0 = t / 3.4, k1 = (t + 1) / 3.4;
      const z0 = 1 + 47 * k0, z1 = 1 + 47 * k1;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        const ax0 = a[0] + (apex[0] - a[0]) * k0, ay0 = a[1] + (apex[1] - a[1]) * k0;
        const bx0 = b[0] + (apex[0] - b[0]) * k0, by0 = b[1] + (apex[1] - b[1]) * k0;
        const ax1 = a[0] + (apex[0] - a[0]) * k1, ay1 = a[1] + (apex[1] - a[1]) * k1;
        const bx1 = b[0] + (apex[0] - b[0]) * k1, by1 = b[1] + (apex[1] - b[1]) * k1;
        line(items, [ax1, ay1, z1], [bx1, by1, z1], '#525c66', 0.75);
        if (e === 1 || e === 2) {
          line(items, [ax0, ay0, z0], [bx1, by1, z1], '#64707c', 0.48);
          line(items, [bx0, by0, z0], [ax1, ay1, z1], '#64707c', 0.48);
        }
      }
    }
    // Spoked head sheave pulley wheel
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3.2, 5.6), fill: PAL.steel, stroke: '#2c333a', w: 0.8 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3.2, 1.5), fill: '#2c333a' });
    line(items, [apex[0] - 5 / HALF_W, apex[1], apex[2] + 3.2], [apex[0] + 5 / HALF_W, apex[1], apex[2] + 3.2], '#3f474e', 0.55);
    // Truss inclined ore belt conveyor to the pile
    conveyor(items, [-0.14, -0.10, 8], [0.20, 0.16, 16], PAL.ironOreLight, [0.45]);
  },

  /** Ochre terraced quarry + corrugated crusher shed + truss conveyor + ore mound. */
  bauxite_mine(items, r) {
    pad(items, '#a87c52', '#9c6e44');
    const levels = [
      { b: 0.42, z: 0.2, col: '#c48347' },
      { b: 0.30, z: -2.8, col: '#b06d33' },
      { b: 0.18, z: -5.8, col: '#945724' },
    ];
    for (let i = 0; i < levels.length; i++) {
      const lv = levels[i];
      if (i > 0) {
        const prev = levels[i - 1];
        face(items, [-lv.b, -lv.b, prev.z, lv.b, -lv.b, prev.z, lv.b, -lv.b, lv.z, -lv.b, -lv.b, lv.z], shade(lv.col, 0.85), shade(lv.col, 0.48), 0.5);
        face(items, [-lv.b, -lv.b, prev.z, -lv.b, lv.b, prev.z, -lv.b, lv.b, lv.z, -lv.b, -lv.b, lv.z], shade(lv.col, 0.72), shade(lv.col, 0.44), 0.5);
      }
      face(items, [-lv.b, -lv.b, lv.z, lv.b, -lv.b, lv.z, lv.b, lv.b, lv.z, -lv.b, lv.b, lv.z], lv.col, shade(lv.col, 0.58), 0.5);
    }
    // Corrugated crusher shed perched on back-left rim
    box(items, -0.44, -0.42, -0.10, -0.12, 0.2, 14.5, '#8d8478', null, 0.52, { corrugated: true, plinth: true });
    gable(items, -0.46, -0.44, -0.08, -0.10, 14.5, 6, 'u', PAL.slate);
    // Steel feed hopper on top of crusher
    box(items, -0.34, -0.34, -0.20, -0.20, 18.5, 22.5, '#6c757e', null, 0.45, { shadow: false });
    // Truss conveyor discharging onto bright ochre bauxite ore mound
    conveyor(items, [-0.14, -0.14, 9], [0.22, 0.22, 14.5], PAL.bauxiteLight, [0.55]);
    mound(items, r, 0.22, 0.24, 0.19, 10, PAL.bauxite);
    mound(items, r, -0.02, 0.32, 0.11, 5.5, PAL.bauxiteLight);
  },

  /** Dark charcoal heap + X-braced winding tower + braced coal hopper. */
  coal_mine(items, r) {
    pad(items, '#6c6862', '#5e5a54');
    // Corrugated winding house in back-left
    box(items, -0.42, -0.14, -0.14, 0.10, 0.05, 11.5, '#68625c', null, 0.52, { corrugated: true, plinth: true });
    gable(items, -0.44, -0.16, -0.12, 0.12, 11.5, 4.5, 'u', PAL.slate);
    // X-braced 4-leg steel headframe
    const apex = [-0.22, -0.24, 50];
    const legs = [[-0.36, -0.38], [-0.08, -0.38], [-0.08, -0.10], [-0.36, -0.10]];
    for (const [lu, lv] of legs) line(items, [lu, lv, 1], apex, '#3a3f44', 1.55);
    for (let t = 0; t < 3; t++) {
      const k0 = t / 3.4, k1 = (t + 1) / 3.4;
      const z0 = 1 + 49 * k0, z1 = 1 + 49 * k1;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        const ax0 = a[0] + (apex[0] - a[0]) * k0, ay0 = a[1] + (apex[1] - a[1]) * k0;
        const bx0 = b[0] + (apex[0] - b[0]) * k0, by0 = b[1] + (apex[1] - b[1]) * k0;
        const ax1 = a[0] + (apex[0] - a[0]) * k1, ay1 = a[1] + (apex[1] - a[1]) * k1;
        const bx1 = b[0] + (apex[0] - b[0]) * k1, by1 = b[1] + (apex[1] - b[1]) * k1;
        line(items, [ax1, ay1, z1], [bx1, by1, z1], '#52585e', 0.75);
        if (e === 1 || e === 2) line(items, [ax0, ay0, z0], [bx1, by1, z1], '#64707c', 0.48);
      }
    }
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3.2, 5.6), fill: '#88929b', stroke: '#2c3136', w: 0.8 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3.2, 1.5), fill: '#2c3136' });
    // Elevated braced steel coal hopper bunker on stilts (back-right)
    for (const [su, sv] of [[0.10, -0.30], [0.36, -0.30], [0.10, -0.06], [0.36, -0.06]]) {
      line(items, [su, sv, 0.1], [su, sv, 10], '#475058', 1.3);
    }
    line(items, [0.10, -0.06, 1], [0.36, -0.06, 9.5], '#5c6670', 0.65);
    line(items, [0.36, -0.06, 1], [0.10, -0.06, 9.5], '#5c6670', 0.65);
    box(items, 0.08, -0.32, 0.38, -0.04, 10, 21.5, '#5b636b', null, 0.5, { corrugated: true, shadow: false });
    face(items, [0.10, -0.30, 21.6, 0.36, -0.30, 21.6, 0.36, -0.06, 21.6, 0.10, -0.06, 21.6], PAL.coal);
    // Truss conveyor from winding house to coal bunker
    conveyor(items, [-0.14, -0.14, 9], [0.14, -0.18, 22], PAL.coalLight, []);
    // Large dark charcoal coal heaps in foreground
    mound(items, r, -0.12, 0.24, 0.22, 11, PAL.coal);
    mound(items, r, 0.22, 0.22, 0.17, 8, PAL.coalLight);
  },

  /** Heavy blast furnace + red-hot slag glow + twin tall collared chimneys. */
  steel_mill(items, r) {
    pad(items, '#73706c', '#63605c');
    // Twin tall tapered striped chimneys with top collars & soot rims
    cyl(items, -0.34, -0.30, 0.09, 0.2, 66, '#7a5448', 0.058, { rings: 3 });
    cylStripe(items, -0.34, -0.30, 0.068, 54, 60, '#e5e7eb', 0.062);
    cylBand(items, -0.34, -0.30, 0.068, 66, '#9a948a', 0.48);
    items.push({ d: uvEllipseD(-0.34, -0.30, 66.1, 0.044), fill: '#26282b' });
    cyl(items, 0.30, -0.32, 0.085, 0.2, 60, '#7a5448', 0.054, { rings: 3 });
    cylStripe(items, 0.30, -0.32, 0.063, 49, 54, '#e5e7eb', 0.058);
    cylBand(items, 0.30, -0.32, 0.064, 60, '#9a948a', 0.48);
    items.push({ d: uvEllipseD(0.30, -0.32, 60.1, 0.04), fill: '#26282b' });
    // Heavy corrugated furnace plinth
    box(items, -0.36, -0.24, 0.32, 0.26, 0.05, 7.5, '#4e5358', null, 0.52, { corrugated: true });
    // Central blast furnace stack + bustle pipe + dome hot-blast stove
    cyl(items, -0.06, -0.02, 0.21, 7.5, 38, '#66574f', 0.15, { rings: 3, shadow: false });
    cyl(items, -0.06, -0.02, 0.14, 38, 53, '#474b4f', 0.085, { rings: 2, shadow: false });
    cylBand(items, -0.06, -0.02, 0.22, 16, '#8b867e', 0.5);
    cylBand(items, -0.06, -0.02, 0.16, 26, '#8b867e', 0.48);
    cylBand(items, -0.06, -0.02, 0.10, 53, '#8b867e', 0.48);
    cyl(items, 0.22, -0.04, 0.095, 7.5, 32, '#7d7a74', 0.085, { rings: 2, shadow: false });
    domeCap(items, 0.22, -0.04, 0.085, 32, 3.5, '#918e87');
    line(items, [0.22, -0.04, 30], [-0.06, -0.02, 32], '#3f454a', 2.0);
    // Red-hot molten slag tap hole + glowing slag runner trough
    face(items, [-0.18, 0.262, 2.2, 0.06, 0.262, 2.2, 0.06, 0.262, 6.2, -0.18, 0.262, 6.2], PAL.slag, '#991b1b', 0.5);
    face(items, [-0.14, 0.263, 3.0, 0.02, 0.263, 3.0, 0.02, 0.263, 5.2, -0.14, 0.263, 5.2], PAL.flameCore);
    face(items, [-0.22, 0.28, 0.2, 0.12, 0.28, 0.2, 0.22, 0.42, 0.2, -0.12, 0.42, 0.2], PAL.flame, PAL.slag, 0.55);
    face(items, [-0.14, 0.31, 0.25, 0.08, 0.31, 0.25, 0.14, 0.39, 0.25, -0.08, 0.39, 0.25], PAL.flameCore);
  },

  /** Long corrugated potline hall + clerestory roof monitor + silvery ingots + twin fume scrubbers. */
  aluminum_smelter(items, r) {
    pad(items, '#9a9e9f', '#abb0b2');
    // Long corrugated potline electrolysis hall
    box(items, -0.44, -0.36, 0.38, 0.04, 0.05, 15.5, '#7e8b96', null, 0.52, { corrugated: true, plinth: true });
    windowGrid(items, -0.44, -0.36, 0.38, 0.04, 4, 13.5, 6, 1, r, { litChance: 0.3, dark: '#283642', darkR: '#374a5a', wh: 2.8 });
    gable(items, -0.45, -0.37, 0.39, 0.05, 15.5, 4.8, 'u', '#56626e');
    // Full-length raised clerestory roof ventilation monitor
    roofMonitor(items, -0.38, -0.22, 0.32, -0.10, 19.2, 4.0, '#9aa6b2', '#64748b');
    // Twin cylindrical fume scrubber towers with dome caps & insulated exhaust ducts
    cyl(items, -0.34, 0.22, 0.095, 0.2, 32, '#a7b4c0', 0.085, { rings: 2 });
    domeCap(items, -0.34, 0.22, 0.085, 32, 3.2, '#bac6d2');
    cylBand(items, -0.34, 0.22, 0.098, 24, '#64748b', 0.45);
    cyl(items, -0.14, 0.24, 0.085, 0.2, 27, '#99a8b5', 0.075, { rings: 2 });
    domeCap(items, -0.14, 0.24, 0.075, 27, 2.8, '#aebcc9');
    line(items, [-0.34, 0.22, 26], [-0.26, 0.04, 14], '#5c6b78', 1.8);
    line(items, [-0.14, 0.24, 22], [-0.10, 0.04, 14], '#5c6b78', 1.8);
    // Gleaming silvery aluminum ingot stacks in front-right yard
    for (let s = 0; s < 2; s++) {
      const u0 = 0.04 + s * 0.20;
      for (let k = 0; k < 3; k++) {
        box(items, u0, 0.18, u0 + 0.15, 0.36, 0.2 + k * 2.2, 2.2 + k * 2.2, k % 2 ? '#e2e8f0' : '#cbd5e1', '#f8fafc', 0.45, { shadow: k === 0 });
      }
    }
  },

  /** Braced batching tower + twin dome cement silos + aggregate bunkers + truss conveyor. */
  concrete_plant(items, r) {
    pad(items, '#a8a298', '#b8b2a8');
    // Twin tall cement silos with dome caps, seam bands & exterior ladders
    cyl(items, -0.34, -0.28, 0.11, 0.2, 44, '#d2d0ca', 0.105, { rings: 3 });
    domeCap(items, -0.34, -0.28, 0.105, 44, 3.8, '#e2e0da');
    cylBand(items, -0.34, -0.28, 0.115, 34, '#8e8c86', 0.45);
    cyl(items, -0.34, -0.02, 0.10, 0.2, 38, '#c6c4be', 0.095, { rings: 3 });
    domeCap(items, -0.34, -0.02, 0.095, 38, 3.4, '#d8d6d0');
    cylBand(items, -0.34, -0.02, 0.105, 28, '#8e8c86', 0.45);
    // Central elevated batching tower with braced steel legs & drive-through mixer bay
    for (const [su, sv] of [[-0.14, -0.18], [0.14, -0.18], [-0.14, 0.12], [0.14, 0.12]]) {
      line(items, [su, sv, 0.1], [su, sv, 12], '#4b5563', 1.5);
    }
    line(items, [-0.14, 0.12, 1], [0.14, 0.12, 11.5], '#64748b', 0.6);
    box(items, -0.16, -0.20, 0.16, 0.14, 12, 32.5, '#b0aca2', '#d0ccc2', 0.52, { corrugated: true, parapet: true, shadow: false });
    // Glazed mixer control cabin window with mullions
    face(items, [-0.12, 0.141, 21, 0.12, 0.141, 21, 0.12, 0.141, 27, -0.12, 0.141, 27], PAL.glass, '#374151', 0.5);
    line(items, [0, 0.142, 21], [0, 0.142, 27], '#374151', 0.45);
    // Screw augers from silos to batching tower
    line(items, [-0.34, -0.28, 36], [-0.12, -0.12, 29], '#5b656e', 1.6);
    line(items, [-0.34, -0.02, 32], [-0.12, 0.02, 26], '#5b656e', 1.6);
    // Stepped aggregate storage bins with sand/gravel mounds (front-right)
    const aggCols = ['#d4b47c', '#9e9a92', '#7c7872'];
    for (let i = 0; i < 3; i++) {
      const v0 = -0.16 + i * 0.19;
      box(items, 0.20, v0, 0.42, v0 + 0.15, 0.1, 5.5, '#8f8b82', null, 0.45);
      mound(items, r, 0.31, v0 + 0.075, 0.075, 8.2, aggCols[i]);
    }
    // Truss aggregate conveyor feeding batching tower
    conveyor(items, [0.24, 0.20, 6], [0.08, 0.04, 30], '#9e9a92', []);
  },

  // ============================================================================
  // ENERGY, WATER & FUEL UTILITIES (7)
  // ============================================================================

  /** Ribbed hyperbolic cooling tower + turbine hall with roof monitor + tall striped stack. */
  power_plant(items, r) {
    pad(items, '#96948c', '#a6a49c');
    // Tall red-and-white striped exhaust stack with collar & soot rim
    cyl(items, 0.28, -0.30, 0.10, 0.2, 70, '#c8c4bc', 0.064, { rings: 3 });
    cylStripe(items, 0.28, -0.30, 0.078, 44, 52, PAL.hazardRed, 0.074);
    cylStripe(items, 0.28, -0.30, 0.074, 52, 60, PAL.white, 0.070);
    cylStripe(items, 0.28, -0.30, 0.070, 60, 68, PAL.hazardRed, 0.066);
    cylBand(items, 0.28, -0.30, 0.072, 70, '#5b656e', 0.48);
    items.push({ d: uvEllipseD(0.28, -0.30, 70.1, 0.046), fill: '#26282b' });
    // Hyperbolic cooling tower with V-strut air-intake base & inner dark throat
    cylShadow(items, -0.16, -0.14, 0.29, 0.08);
    cyl(items, -0.16, -0.14, 0.29, 0.2, 3.0, '#aba79e', 0.28, { shadow: false, w: 0.48 });
    cyl(items, -0.16, -0.14, 0.27, 4.5, 24, '#cfcbc2', 0.185, { rings: 2, shadow: false });
    cyl(items, -0.16, -0.14, 0.185, 24, 44, '#cfcbc2', 0.22, { rings: 1, shadow: false });
    cylBand(items, -0.16, -0.14, 0.225, 44.5, '#e6e2da', 0.5);
    items.push({ d: uvEllipseD(-0.16, -0.14, 44.6, 0.17), fill: '#4b4f54' });
    line(items, [-0.36, -0.14, 0.4], [-0.28, -0.14, 10], '#8a867e', 0.85);
    line(items, [0.04, -0.14, 0.4], [-0.04, -0.14, 10], '#8a867e', 0.85);
    // Corrugated turbine hall in foreground with clerestory roof monitor
    box(items, -0.34, 0.12, 0.34, 0.38, 0.05, 15.5, '#7c8792', null, 0.52, { corrugated: true, parapet: true, plinth: true });
    windowGrid(items, -0.34, 0.12, 0.34, 0.38, 4.5, 13.5, 4, 1, r, { litChance: 0.4, dark: '#283848', darkR: '#384e63' });
    roofMonitor(items, -0.28, 0.18, 0.04, 0.32, 15.5, 3.5, '#8c97a2', PAL.slate);
    // Insulated steam pipe linking turbine hall to cooling tower
    line(items, [-0.12, 0.12, 10], [-0.12, -0.02, 10], PAL.steelDark, 2.2);
    // High-voltage step-up bushings on turbine roof
    for (let i = 0; i < 3; i++) {
      line(items, [0.10 + i * 0.09, 0.24, 15.5], [0.10 + i * 0.09, 0.24, 22], '#d97706', 1.3);
      items.push({ d: discD(0.10 + i * 0.09, 0.24, 20.5, 1.2), fill: '#f59e0b' });
    }
  },

  /** Fenced transformer yard + X-braced high-voltage steel pylons + ceramic insulators. */
  substation(items, r) {
    pad(items, '#8f9290', '#a3a6a2');
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, -0.44, 0.1], [t, -0.44, 5.5], '#64748b', 0.65);
      line(items, [-0.44, t, 0.1], [-0.44, t, 5.5], '#64748b', 0.65);
    }
    line(items, [-0.44, -0.44, 5.2], [0.44, -0.44, 5.2], '#94a3b8', 0.55);
    line(items, [-0.44, -0.44, 5.2], [-0.44, 0.44, 5.2], '#94a3b8', 0.55);
    const drawPylon = (pu, pv) => {
      line(items, [pu - 0.06, pv - 0.06, 0.2], [pu, pv, 41], '#4b5563', 1.25);
      line(items, [pu + 0.06, pv - 0.06, 0.2], [pu, pv, 41], '#4b5563', 1.25);
      line(items, [pu - 0.06, pv + 0.06, 0.2], [pu, pv, 41], '#4b5563', 1.25);
      line(items, [pu + 0.06, pv + 0.06, 0.2], [pu, pv, 41], '#4b5563', 1.25);
      // Lattice girts
      line(items, [pu - 0.04, pv + 0.04, 14], [pu + 0.04, pv + 0.04, 14], '#64748b', 0.6);
      line(items, [pu - 0.025, pv + 0.025, 24], [pu + 0.025, pv + 0.025, 24], '#64748b', 0.6);
      line(items, [pu - 0.14, pv, 30], [pu + 0.14, pv, 30], '#475569', 1.2);
      line(items, [pu - 0.10, pv, 36], [pu + 0.10, pv, 36], '#475569', 1.1);
      for (const du of [-0.12, 0.12]) {
        line(items, [pu + du, pv, 30], [pu + du, pv, 26.5], '#cbd5e1', 1.5);
        items.push({ d: discD(pu + du, pv, 27.5, 1.3), fill: '#0ea5e9', stroke: '#0369a1', w: 0.45 });
      }
    };
    drawPylon(-0.26, -0.26);
    drawPylon(0.26, -0.26);
    // Curved sagged overhead busbar jumpers (replacing straight lines)
    const sagWire = (a, b, sagZ, col = '#1e293b', w = 0.72) => {
      const p0 = P(a[0], a[1], a[2]);
      const p1 = P(b[0], b[1], b[2]);
      const pm = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - sagZ);
      items.push({ d: `M${f1(p0[0])} ${f1(p0[1])}Q${f1(pm[0])} ${f1(pm[1])} ${f1(p1[0])} ${f1(p1[1])}`, stroke: col, w });
    };
    sagWire([-0.14, -0.26, 26.5], [0.14, -0.26, 26.5], 2.8, '#1e293b', 0.78);
    sagWire([-0.38, -0.26, 26.5], [0.38, -0.26, 26.5], 3.4, '#334155', 0.68);
    sagWire([-0.26, -0.26, 36.0], [0.26, -0.26, 36.0], 2.4, '#1e293b', 0.70);
    const drawXfmr = (u, v) => {
      box(items, u - 0.11, v - 0.09, u + 0.11, v + 0.09, 0.1, 10, '#6b7c8a', null, 0.48, { corrugated: true, ribStep: 0.045 });
      for (let i = -1; i <= 1; i++) {
        const bu = u + i * 0.06;
        line(items, [bu, v, 10], [bu, v, 16.0], '#cbd5e1', 1.45);
        // 2-disc ceramic bushings on each transformer stalk
        items.push({ d: discD(bu, v, 12.8, 1.35), fill: '#b45309', stroke: '#7c2d12', w: 0.35 });
        items.push({ d: discD(bu, v, 14.6, 1.2), fill: '#c2410c', stroke: '#7c2d12', w: 0.35 });
      }
    };
    drawXfmr(-0.16, 0.06);
    drawXfmr(0.20, 0.10);
    // Sagged drop jumpers from pylon insulators down to transformer bushings
    sagWire([-0.14, -0.26, 26.5], [-0.16, 0.06, 16.0], 2.2, '#1e293b', 0.62);
    sagWire([0.14, -0.26, 26.5], [0.20, 0.10, 16.0], 2.2, '#1e293b', 0.62);
    box(items, -0.38, 0.20, -0.14, 0.36, 0.1, 8.2, '#cbd2d6', null, 0.48, { parapet: true });
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, 0.44, 0.1], [t, 0.44, 5.5], '#64748b', 0.65);
      line(items, [0.44, t, 0.1], [0.44, t, 5.5], '#64748b', 0.65);
    }
    line(items, [-0.44, 0.44, 5.2], [0.44, 0.44, 5.2], '#94a3b8', 0.6);
    line(items, [0.44, -0.44, 5.2], [0.44, 0.44, 5.2], '#94a3b8', 0.6);
  },

  /** Riverfront pumphouse + standing-seam roof + blue intake pipes + red valve wheel. */
  water_pump(items, r) {
    pad(items, '#8fa69d', '#9fb4ab');
    // Blue riverfront intake channel along front-left edge with concrete headwall
    face(items, [-0.46, 0.20, 0.1, 0.46, 0.20, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#2b7cb3', '#1d5680', 0.5);
    line(items, [-0.34, 0.32, 0.2], [0.16, 0.32, 0.2], '#7dd3fc', 0.75);
    line(items, [-0.14, 0.40, 0.2], [0.32, 0.40, 0.2], '#7dd3fc', 0.65);
    // Brick & concrete pumphouse with standing-seam roof & recessed windows
    box(items, -0.36, -0.36, 0.24, 0.12, 0.05, 15.5, '#b08f78', null, 0.52, { plinth: true });
    windowGrid(items, -0.36, -0.36, 0.24, 0.12, 4.5, 13.5, 3, 1, r, { litChance: 0.35, dark: '#284154', darkR: '#36546b' });
    gable(items, -0.40, -0.40, 0.28, 0.16, 15.5, 7.5, 'u', PAL.slate, { vent: true });
    // Heavy flanged blue intake pipes plunging into water channel
    for (const u of [-0.22, 0.02]) {
      line(items, [u, 0.12, 6], [u, 0.32, 6], '#0284c7', 3.2);
      line(items, [u, 0.32, 6], [u, 0.32, 0.2], '#0369a1', 3.2);
      items.push({ d: uvEllipseD(u, 0.32, 0.2, 0.06, 0.04), fill: '#bae6fd', stroke: '#0369a1', w: 0.5 });
    }
    // Pressure surge tank with dome cap + discharge manifold + red valve wheel
    cyl(items, 0.32, -0.12, 0.085, 0.2, 13, '#38bdf8', 0.08, { rings: 2 });
    domeCap(items, 0.32, -0.12, 0.08, 13, 2.5, '#7dd3fc');
    line(items, [0.24, 0.02, 5], [0.42, 0.02, 5], '#0284c7', 2.6);
    line(items, [0.34, 0.08, 5], [0.34, 0.08, 11.2], '#475569', 1.1);
    items.push({ d: discD(0.34, 0.08, 11.2, 3.6), fill: '#dc2626', stroke: '#7f1d1d', w: 0.65 });
    items.push({ d: discD(0.34, 0.08, 11.2, 1.2), fill: '#fca5a5' });
  },

  /** Elevated sky-blue cylindrical tank on cross-braced steel lattice legs with balcony catwalk. */
  water_tower(items, r) {
    pad(items, '#8fa690', '#a6b5a6');
    box(items, -0.34, -0.34, 0.34, 0.34, 0.05, 2.0, PAL.concrete, null, 0.5);
    const legs = [[-0.26, -0.26], [0.26, -0.26], [0.26, 0.26], [-0.26, 0.26]];
    const topZ = 34;
    for (const [lu, lv] of legs) line(items, [lu, lv, 2], [lu * 0.68, lv * 0.68, topZ], '#475569', 1.55);
    cyl(items, 0, 0, 0.05, 2, topZ, '#64748b', 0.05, { shadow: false });
    for (let t = 0; t < 2; t++) {
      const k0 = t / 2, k1 = (t + 1) / 2;
      const z0 = 2 + (topZ - 2) * k0, z1 = 2 + (topZ - 2) * k1;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        const s0 = 1 - k0 * 0.32, s1 = 1 - k1 * 0.32;
        line(items, [a[0] * s1, a[1] * s1, z1], [b[0] * s1, b[1] * s1, z1], '#52606d', 0.85);
        line(items, [a[0] * s0, a[1] * s0, z0], [b[0] * s1, b[1] * s1, z1], '#64748b', 0.58);
        line(items, [b[0] * s0, b[1] * s0, z0], [a[0] * s1, a[1] * s1, z1], '#64748b', 0.58);
      }
    }
    // Walkway balcony + elevated sky-blue cylindrical tank + dome conical roof
    cylBand(items, 0, 0, 0.32, topZ + 0.6, '#94a3b8', 0.5);
    cyl(items, 0, 0, 0.29, topZ + 0.6, topZ + 17.5, PAL.skyBlue, 0.28, { rings: 2, shadow: false });
    cylStripe(items, 0, 0, 0.286, topZ + 6.5, topZ + 10.5, PAL.white, 0.284);
    domeCap(items, 0, 0, 0.285, topZ + 17.5, 6.2, '#0284c7');
    line(items, [0, 0, topZ + 23.7], [0, 0, topZ + 29.5], '#475569', 0.95);
  },

  /** Twin circular turquoise clarifier basins + dome digester + treatment control building. */
  sewage_plant(items, r) {
    pad(items, '#8f9c96', '#a3afa9');
    box(items, -0.40, -0.40, 0.22, -0.10, 0.05, 14.5, '#c4cac6', null, 0.52, { parapet: true, plinth: true });
    windowGrid(items, -0.40, -0.40, 0.22, -0.10, 4.5, 12.5, 3, 1, r, { litChance: 0.3, dark: '#27454c', darkR: '#345c66' });
    // Cylindrical anaerobic digester with dome cap & gas vent
    cyl(items, 0.32, -0.26, 0.11, 0.2, 14, '#a6b0ac', 0.105, { rings: 2 });
    domeCap(items, 0.32, -0.26, 0.105, 14, 4.5, '#8b9994');
    // Twin circular turquoise clarifier basins with steel truss scraper bridges
    const drawBasin = (bu, bv) => {
      cyl(items, bu, bv, 0.20, 0.1, 4.5, '#b6beb9', 0.20);
      items.push({ d: uvEllipseD(bu, bv, 4.5, 0.175), fill: PAL.turquoise, stroke: '#0f766e', w: 0.5 });
      items.push({ d: uvEllipseD(bu, bv, 4.6, 0.10), fill: '#5eead4', stroke: '#14b8a6', w: 0.45 });
      line(items, [bu - 0.18, bv, 5.2], [bu + 0.18, bv, 5.2], '#475569', 1.5);
      line(items, [bu - 0.18, bv, 6.4], [bu + 0.18, bv, 6.4], '#64748b', 0.6);
      items.push({ d: uvEllipseD(bu, bv, 5.4, 0.03), fill: '#64748b', stroke: '#1e293b', w: 0.48 });
    };
    drawBasin(-0.19, 0.18);
    drawBasin(0.21, 0.18);
    line(items, [-0.08, -0.10, 4], [-0.08, 0.08, 4], '#475569', 1.5);
  },

  /** White dome-cap fuel storage tanks with red hazard stripe + tanker bay. */
  fuel_depot(items, r) {
    pad(items, '#8f918d', '#a2a4a0');
    // Concrete containment bund wall
    box(items, -0.44, -0.44, 0.44, 0.06, 0.05, 2.2, '#b6b4ac', null, 0.48);
    const fuelTank = (u, v, rad, h) => {
      cyl(items, u, v, rad, 2.2, h, PAL.white, rad * 0.98, { rings: 2, shadow: false });
      cylStripe(items, u, v, rad * 0.99, h * 0.55, h * 0.72, PAL.hazardRed, rad * 0.985);
      cylBand(items, u, v, rad * 0.99, h, '#cbd5e1', 0.45);
      domeCap(items, u, v, rad * 0.96, h, Math.max(2.2, rad * 15), '#e8ecef');
      line(items, [u - rad, v, 2.2], [u - rad, v, h + 1.2], '#64748b', 0.7);
    };
    fuelTank(-0.22, -0.22, 0.17, 23);
    fuelTank(0.18, -0.22, 0.16, 20);
    fuelTank(-0.24, 0.22, 0.13, 17);
    line(items, [-0.22, -0.22, 3], [0.18, -0.22, 3], '#475569', 1.5);
    line(items, [-0.22, -0.22, 3], [-0.24, 0.22, 3], '#475569', 1.5);
    // Covered tanker loading bay in front-right
    box(items, 0.04, 0.12, 0.42, 0.40, 0.05, 1.0, '#787e85', null, 0.45);
    for (const [pu, pv] of [[0.06, 0.14], [0.40, 0.14], [0.06, 0.38], [0.40, 0.38]]) {
      line(items, [pu, pv, 1.0], [pu, pv, 12], '#475569', 1.15);
    }
    box(items, 0.04, 0.12, 0.42, 0.40, 12, 14.2, PAL.white, '#e2e8f0', 0.48, { shadow: false });
    face(items, [0.04, 0.401, 12.2, 0.42, 0.401, 12.2, 0.42, 0.401, 13.8, 0.04, 0.401, 13.8], PAL.hazardRed);
    box(items, 0.12, 0.22, 0.32, 0.32, 1.4, 6.2, '#e2e8f0', '#f8fafc', 0.48, { shadow: false });
    box(items, 0.32, 0.23, 0.38, 0.31, 1.2, 5.4, PAL.hazardRed, null, 0.45, { shadow: false });
  },

  /** Catwalked distillation/cracking column + spherical LPG tank + flare stack + pipe rack. */
  fuel_refinery(items, r) {
    pad(items, '#83878a', '#959a9d');
    box(items, -0.42, -0.40, 0.40, 0.04, 0.05, 2.5, '#7c8185', null, 0.48);
    // Tall catalytic cracking column with dome cap & multi-level catwalk railings
    cyl(items, -0.22, -0.18, 0.11, 2.5, 58, '#c0c7ce', 0.095, { rings: 4, shadow: false });
    domeCap(items, -0.22, -0.18, 0.095, 58, 3.8, '#d2d8de');
    for (let z = 14; z <= 50; z += 12) {
      cylBand(items, -0.22, -0.18, 0.125, z, '#7e8891', 0.45);
      line(items, [-0.34, -0.18, z + 2.2], [-0.10, -0.18, z + 2.2], '#475569', 0.65);
    }
    // Secondary fractionator column with dome cap
    cyl(items, 0.02, -0.24, 0.08, 2.5, 44, '#aeb7c0', 0.072, { rings: 3, shadow: false });
    domeCap(items, 0.02, -0.24, 0.072, 44, 3.0, '#c2cbd4');
    cylBand(items, 0.02, -0.24, 0.088, 30, '#7e8891', 0.45);
    line(items, [-0.22, -0.18, 42], [0.02, -0.24, 42], '#475569', 1.5);
    // Tall flare stack with tripod braces & layered flame
    cyl(items, 0.30, -0.28, 0.032, 2.5, 62, '#525b64', 0.024, { shadow: false });
    cylBand(items, 0.30, -0.28, 0.038, 61, '#94a3b8', 0.42);
    for (const [lu, lv] of [[0.18, -0.20], [0.40, -0.20], [0.30, -0.14]]) {
      line(items, [lu, lv, 2.5], [0.30, -0.28, 40], '#475569', 0.8);
    }
    items.push({ d: uEllipseD(0.30, -0.28, 66, 2.8 / HALF_W, 5.2), fill: PAL.flame, stroke: '#c2410c', w: 0.5 });
    items.push({ d: uEllipseD(0.30, -0.28, 65, 1.3 / HALF_W, 2.6), fill: PAL.flameCore });
    // Overhead steel pipe rack across front-left
    for (const pu of [-0.36, -0.18, 0.0]) {
      line(items, [pu, 0.18, 0.1], [pu, 0.18, 10], '#475569', 1.15);
      line(items, [pu, 0.34, 0.1], [pu, 0.34, 10], '#475569', 1.15);
      line(items, [pu, 0.18, 9.5], [pu, 0.34, 9.5], '#475569', 0.95);
    }
    line(items, [-0.38, 0.22, 10.2], [0.04, 0.22, 10.2], '#cbd5e1', 1.55);
    line(items, [-0.38, 0.27, 10.2], [0.04, 0.27, 10.2], '#94a3b8', 1.55);
    line(items, [-0.38, 0.32, 10.2], [0.04, 0.32, 10.2], '#eab308', 1.35);
    // Iconic white spherical LPG Horton tank on braced steel legs with contact shadow
    const su = 0.22, sv = 0.22, sz = 14;
    cylShadow(items, su, sv, 0.16, 0.08);
    for (const [du, dv] of [[-0.10, -0.08], [0.10, -0.08], [-0.10, 0.08], [0.10, 0.08]]) {
      line(items, [su + du, sv + dv, 0.1], [su + du * 0.7, sv + dv * 0.7, sz - 2], '#475569', 1.25);
    }
    items.push({ d: screenCircleD(su, sv, sz, 9.5), fill: '#e8ecef', stroke: '#525d68', w: 0.65 });
    items.push({ d: screenCircleD(su - 0.05, sv - 0.05, sz + 2.2, 4.2), fill: '#ffffff' });
    items.push({ d: uvEllipseD(su, sv, sz, 0.16, 0.16), stroke: '#94a3b8', w: 0.55 });
  },
  // ============================================================================
  // CONSTRUCTION & BULK STORAGE (5)
  // ============================================================================

  /** Site dispatch office + yellow yard crane + concrete staging pad with materials. */
  construction_office(items, r, variant) {
    pad(items, '#9a978f', '#b2afa6');
    // Yellow safety apron markings along front-left yard
    line(items, [-0.40, 0.14, 0.1], [0.40, 0.14, 0.1], PAL.yellow, 0.7);
    line(items, [-0.40, 0.40, 0.1], [0.06, 0.40, 0.1], PAL.yellow, 0.65);
    // Modular site dispatch office cabin (back-left)
    box(items, -0.42, -0.38, 0.08, 0.04, 0.05, 14.5, '#e2ddd2', '#c8c4ba', 0.52, { corrugated: true, parapet: true, plinth: true });
    // High-visibility construction orange fascia stripe
    face(items, [-0.42, 0.041, 11.8, 0.08, 0.041, 11.8, 0.08, 0.041, 14.2, -0.42, 0.041, 14.2], shade(PAL.orange, 0.85), shade(PAL.orange, 0.42), 0.48);
    face(items, [0.081, -0.38, 11.8, 0.081, 0.04, 11.8, 0.081, 0.04, 14.2, 0.081, -0.38, 14.2], PAL.orange, shade(PAL.orange, 0.42), 0.48);
    windowGrid(items, -0.42, -0.38, 0.08, 0.04, 3.8, 11.0, 3, 1, r, { litChance: 0.45, dark: '#293b4d', darkR: '#374f66', wh: 3.6 });
    // Rooftop HVAC unit & radio antenna
    box(items, -0.32, -0.28, -0.14, -0.12, 14.5, 17.5, '#94a3b8', null, 0.45, { shadow: false });
    line(items, [-0.04, -0.26, 14.5], [-0.04, -0.26, 25], '#475569', 0.9);
    // Concrete crane plinth & yellow lattice yard crane (back-right)
    box(items, 0.14, -0.36, 0.38, -0.12, 0.05, 2.2, PAL.concreteDark, null, 0.48);
    const cu = 0.26, cv = -0.24;
    for (const [du, dv] of [[-0.06, -0.06], [0.06, -0.06], [0.06, 0.06], [-0.06, 0.06]]) {
      line(items, [cu + du, cv + dv, 2.2], [cu + du * 0.55, cv + dv * 0.55, 39], '#ca8a04', 1.15);
    }
    for (let z = 9; z <= 33; z += 8) {
      line(items, [cu - 0.04, cv + 0.04, z], [cu + 0.04, cv + 0.04, z], '#eab308', 0.7);
      line(items, [cu + 0.04, cv - 0.04, z], [cu + 0.04, cv + 0.04, z], '#facc15', 0.7);
    }
    // Crane cab + angled jib boom + counterweight + hoist cable
    box(items, cu - 0.05, cv - 0.05, cu + 0.05, cv + 0.05, 36, 40.5, PAL.yellow, '#fde047', 0.45, { shadow: false });
    line(items, [cu, cv, 40.5], [cu, cv, 46], '#a16207', 1.1);
    line(items, [cu + 0.14, cv - 0.10, 40], [cu - 0.30, cv + 0.24, 42], PAL.yellow, 2.0);
    line(items, [cu, cv, 46], [cu - 0.30, cv + 0.24, 42], '#475569', 0.65);
    line(items, [cu, cv, 46], [cu + 0.14, cv - 0.10, 40], '#475569', 0.65);
    box(items, cu + 0.09, cv - 0.14, cu + 0.18, cv - 0.06, 37.5, 41, '#475569', null, 0.42, { shadow: false });
    line(items, [cu - 0.22, cv + 0.18, 41.5], [cu - 0.22, cv + 0.18, 26], '#334155', 0.7);
    items.push({ d: discD(cu - 0.22, cv + 0.18, 25.5, 1.5), fill: PAL.orange, stroke: '#7c2d12', w: 0.45 });
    // Foreground equipment yard: stacked lumber, concrete blocks & site dump truck
    const eqCols = ['#eab308', '#ea580c', '#2563eb', '#16a34a'];
    box(items, -0.38, 0.20, -0.14, 0.34, 0.1, 3.6, '#c89658', '#ddb178', 0.45);
    box(items, -0.36, 0.22, -0.16, 0.32, 3.6, 6.4, '#b88346', '#d4a36a', 0.42, { shadow: false });
    box(items, -0.06, 0.22, 0.08, 0.34, 0.1, 4.2, PAL.concrete, PAL.concreteLight, 0.45);
    // Compact site utility truck / loader in front-right
    box(items, 0.16, 0.18, 0.36, 0.30, 0.6, 5.2, eqCols[variant % eqCols.length], null, 0.48);
    box(items, 0.28, 0.19, 0.36, 0.29, 5.2, 8.0, '#bae6fd', '#e0f2fe', 0.42, { shadow: false });
  },

  /** Reinforced concrete bunker walls + coal/gravel/sand mounds + elevated hopper chute. */
  aggregate_yard(items, r) {
    pad(items, '#8c8880', '#9e9a92');
    // Rear continuous retaining wall + 3 concrete bunker dividers
    box(items, -0.44, -0.42, 0.38, -0.36, 0.05, 7.5, PAL.concrete, PAL.concreteLight, 0.48);
    for (const u of [-0.44, -0.18, 0.08, 0.34]) {
      box(items, u, -0.36, u + 0.04, 0.04, 0.05, 7.2, PAL.concreteDark, PAL.concrete, 0.45);
    }
    // Bulk material mounds inside the 3 concrete bays (coal, crushed gravel, coarse sand)
    mound(items, r, -0.30, -0.16, 0.12, 9.5, PAL.coal);
    mound(items, r, -0.04, -0.16, 0.12, 10.5, '#8c9096');
    mound(items, r, 0.22, -0.16, 0.12, 9.0, '#c8b07e');
    // Secondary foreground gravel pile
    mound(items, r, -0.24, 0.24, 0.16, 8.5, '#7e8389');
    // Elevated steel aggregate hopper chute on braced legs (front-right)
    for (const [su, sv] of [[0.10, 0.08], [0.36, 0.08], [0.10, 0.32], [0.36, 0.32]]) {
      line(items, [su, sv, 0.1], [su, sv, 10.5], '#475569', 1.35);
    }
    line(items, [0.10, 0.32, 1.0], [0.36, 0.32, 10.0], '#64748b', 0.65);
    line(items, [0.36, 0.32, 1.0], [0.10, 0.32, 10.0], '#64748b', 0.65);
    // Tapered bottom discharge chute cone + upper hopper bin
    cyl(items, 0.23, 0.20, 0.06, 6.2, 10.5, '#525d68', 0.12, { shadow: false, cap: false, w: 0.45 });
    box(items, 0.08, 0.06, 0.38, 0.34, 10.5, 19.5, '#6b7785', '#8793a0', 0.5, { corrugated: true, shadow: false });
    face(items, [0.10, 0.08, 19.6, 0.36, 0.08, 19.6, 0.36, 0.32, 19.6, 0.10, 0.32, 19.6], '#94989e', '#525860', 0.45);
    // Inclined truss conveyor feeding gravel bunker to loading hopper
    conveyor(items, [-0.04, -0.10, 7.5], [0.20, 0.16, 20.5], '#a3a8ae', [0.5]);
  },

  /** Paved heavy storage yard + stacked steel beams & lumber + rail-mounted portal gantry. */
  open_storage(items, r, variant) {
    pad(items, '#8e9296', '#a3a7ab');
    // Painted yellow bay outlines & steel gantry rails
    line(items, [-0.42, -0.34, 0.12], [0.42, -0.34, 0.12], '#475569', 1.2);
    line(items, [-0.42, 0.36, 0.12], [0.42, 0.36, 0.12], '#475569', 1.2);
    line(items, [-0.38, 0.06, 0.1], [0.38, 0.06, 0.1], PAL.yellow, 0.6);
    // Small tally gatehouse at back-left
    box(items, -0.44, -0.44, -0.26, -0.24, 0.05, 9.5, '#cbd2d9', '#94a3b8', 0.48, { parapet: true });
    windowGrid(items, -0.44, -0.44, -0.26, -0.24, 3.0, 8.0, 1, 1, r, { litChance: 0.5, wh: 3.0 });
    // Stacked structural steel I-beams (back-center)
    for (let k = 0; k < 3; k++) {
      box(items, -0.20, -0.26, 0.14, -0.14, 0.3 + k * 2.1, 2.0 + k * 2.1, k % 2 ? '#64748b' : '#7c8b9c', '#94a3b8', 0.42, { shadow: k === 0 });
    }
    // Stacked sawn lumber packs (front-left)
    for (let k = 0; k < 3; k++) {
      box(items, -0.38, 0.12, -0.06, 0.28, 0.3 + k * 2.2, 2.2 + k * 2.2, k % 2 ? '#d4a36a' : '#c08b4e', '#e6bd8a', 0.42, { shadow: k === 0 });
    }
    // Banded steel/timber crates (front-right)
    const crateCols = ['#b45309', '#1d4ed8', '#15803d', '#9a3412'];
    box(items, 0.08, 0.12, 0.34, 0.28, 0.2, 6.2, crateCols[variant % crateCols.length], null, 0.45, { corrugated: true, ribStep: 0.06 });
    box(items, 0.18, -0.24, 0.38, -0.04, 0.2, 5.2, '#9ca3af', '#cbd5e1', 0.45);
    // Rail-mounted yellow portal gantry crane straddling the yard
    const gu = 0.02;
    for (const gv of [-0.34, 0.36]) {
      line(items, [gu - 0.09, gv, 0.2], [gu, gv, 25], '#d97706', 1.65);
      line(items, [gu + 0.09, gv, 0.2], [gu, gv, 25], '#eab308', 1.65);
      line(items, [gu - 0.055, gv, 11], [gu + 0.055, gv, 11], '#b45309', 0.85);
    }
    // Horizontal overhead box girder + trolley + hoist hook
    box(items, gu - 0.045, -0.38, gu + 0.045, 0.40, 24.5, 28.0, PAL.yellow, '#fde047', 0.48, { shadow: false });
    box(items, gu - 0.06, -0.06, gu + 0.06, 0.08, 22.0, 25.0, '#334155', '#475569', 0.45, { shadow: false });
    line(items, [gu, 0.01, 22.0], [gu, 0.01, 13.5], '#1e293b', 0.8);
    items.push({ d: discD(gu, 0.01, 13.0, 1.5), fill: PAL.orange, stroke: '#7c2d12', w: 0.45 });
  },

  /** Twin cylindrical dome-capped liquid tanks + concrete containment bund + piping manifold. */
  liquid_tank_farm(items, r) {
    pad(items, '#8a8e90', '#9da2a5');
    // Concrete containment bund wall & recessed floor
    box(items, -0.44, -0.42, 0.44, 0.14, 0.05, 3.0, '#b5b3ab', '#8b8e92', 0.48, { parapet: true, deck: '#6e7378' });
    // Twin large dome-capped cylindrical tanks
    const drawTank = (u, v, rad, h, stripeCol) => {
      cyl(items, u, v, rad, 3.0, h, '#e2e7ec', rad * 0.985, { rings: 3, shadow: false });
      cylStripe(items, u, v, rad * 0.992, h * 0.56, h * 0.72, stripeCol, rad * 0.988);
      cylBand(items, u, v, rad * 0.99, h, '#cbd5e1', 0.45);
      domeCap(items, u, v, rad * 0.96, h, 4.6, '#eef2f6');
      line(items, [u - rad, v, 3.0], [u - rad, v, h + 1.5], '#64748b', 0.75);
    };
    drawTank(-0.19, -0.15, 0.185, 25.5, '#0284c7');
    drawTank(0.19, -0.15, 0.185, 23.5, '#0d9488');
    // Elevated steel catwalk linking the two tank crowns
    line(items, [-0.19, -0.15, 26.5], [0.19, -0.15, 24.5], '#475569', 1.4);
    line(items, [-0.19, -0.15, 28.5], [0.19, -0.15, 26.5], '#94a3b8', 0.65);
    // Foreground piping manifold rack & pump skid
    for (const pu of [-0.32, -0.08, 0.14]) {
      line(items, [pu, 0.22, 0.1], [pu, 0.22, 6.2], '#475569', 1.0);
      line(items, [pu, 0.34, 0.1], [pu, 0.34, 6.2], '#475569', 1.0);
      line(items, [pu, 0.22, 5.8], [pu, 0.34, 5.8], '#475569', 0.8);
    }
    line(items, [-0.36, 0.25, 6.4], [0.22, 0.25, 6.4], '#cbd5e1', 1.6);
    line(items, [-0.36, 0.31, 6.4], [0.22, 0.31, 6.4], '#0284c7', 1.6);
    line(items, [-0.19, 0.04, 6.4], [-0.19, 0.25, 6.4], '#cbd5e1', 1.5);
    line(items, [0.19, 0.04, 6.4], [0.19, 0.25, 6.4], '#0284c7', 1.5);
    // Red valve wheels on manifold + pump house at front-right
    items.push({ d: discD(-0.18, 0.28, 8.8, 2.2), fill: PAL.hazardRed, stroke: '#7f1d1d', w: 0.55 });
    items.push({ d: discD(0.04, 0.28, 8.8, 2.2), fill: PAL.hazardRed, stroke: '#7f1d1d', w: 0.55 });
    box(items, 0.22, 0.18, 0.42, 0.38, 0.1, 7.8, '#94a3b8', '#cbd5e1', 0.48, { parapet: true });
  },

  /** Twin tall concrete grain silos + elevator headhouse + gravity loading chute. */
  grain_silo(items, r) {
    pad(items, '#9e9a8e', '#b4b0a4');
    // Concrete base plinth under silos
    box(items, -0.42, -0.40, 0.28, -0.02, 0.05, 2.4, PAL.concreteDark, PAL.concrete, 0.48);
    // Twin tall slip-formed concrete grain silos with dome caps & weld rings
    cyl(items, -0.24, -0.20, 0.16, 2.4, 48, '#d8d4c8', 0.155, { rings: 4, shadow: false });
    domeCap(items, -0.24, -0.20, 0.155, 48, 4.8, '#e6e2d8');
    cyl(items, 0.09, -0.22, 0.16, 2.4, 48, '#ccc8bc', 0.155, { rings: 4, shadow: false });
    domeCap(items, 0.09, -0.22, 0.155, 48, 4.8, '#dcd8ce');
    // Corrugated steel elevator headhouse bridging the silo tops
    box(items, -0.28, -0.27, 0.13, -0.15, 50.5, 60.5, '#94a3b8', '#cbd5e1', 0.48, { corrugated: true, shadow: false });
    gable(items, -0.30, -0.29, 0.15, -0.13, 60.5, 4.2, 'u', PAL.slate, { ribs: false, w: 0.45 });
    // Vertical bucket-elevator leg shaft & safety ladder
    box(items, -0.11, -0.06, -0.04, 0.01, 2.4, 52, '#7b8794', null, 0.45, { shadow: false });
    line(items, [-0.40, -0.20, 2.4], [-0.40, -0.20, 48], '#475569', 0.8);
    // Grain intake dump shed at front-left
    box(items, -0.40, 0.10, -0.12, 0.34, 0.05, 8.5, '#b8b2a6', null, 0.48, { corrugated: true });
    gable(items, -0.42, 0.08, -0.10, 0.36, 8.5, 3.6, 'u', PAL.slate, { ribs: false });
    // Covered truck/rail loading bay + inclined gravity loading chute (front-right)
    for (const [pu, pv] of [[0.14, 0.06], [0.40, 0.06], [0.14, 0.36], [0.40, 0.36]]) {
      line(items, [pu, pv, 0.1], [pu, pv, 12.5], '#475569', 1.15);
    }
    box(items, 0.12, 0.04, 0.42, 0.38, 12.5, 14.5, '#cbd5e1', '#e2e8f0', 0.48, { shadow: false });
    // Diagonal grain chute pipe descending from right silo to loading canopy
    line(items, [0.14, -0.08, 30], [0.27, 0.18, 14.5], '#64748b', 2.4);
    line(items, [0.27, 0.18, 14.5], [0.27, 0.18, 8.5], '#475569', 2.0);
    items.push({ d: uvEllipseD(0.27, 0.18, 0.25, 0.09, 0.06), fill: PAL.wheat, stroke: '#9e7e2a', w: 0.45 });
  },

  // ============================================================================
  // RAW EXTRACTION & BUILDING MATERIALS (6)
  // ============================================================================

  /** Terraced limestone/granite rock pit + crusher house + inclined gravel conveyor. */
  gravel_quarry(items, r) {
    pad(items, '#8e8b84', '#9e9b93');
    // Stepped terraced rock quarry pit benches
    const benches = [
      { b: 0.42, z: 0.2, col: '#aba89f' },
      { b: 0.29, z: -2.6, col: '#908d86' },
      { b: 0.17, z: -5.2, col: '#72706b' },
    ];
    for (let i = 0; i < benches.length; i++) {
      const lv = benches[i];
      if (i > 0) {
        const prev = benches[i - 1];
        face(items, [-lv.b, -lv.b, prev.z, lv.b, -lv.b, prev.z, lv.b, -lv.b, lv.z, -lv.b, -lv.b, lv.z], shade(lv.col, 0.86), shade(lv.col, 0.48), 0.5);
        face(items, [-lv.b, -lv.b, prev.z, -lv.b, lv.b, prev.z, -lv.b, lv.b, lv.z, -lv.b, -lv.b, lv.z], shade(lv.col, 0.72), shade(lv.col, 0.44), 0.5);
      }
      face(items, [-lv.b, -lv.b, lv.z, lv.b, -lv.b, lv.z, lv.b, lv.b, lv.z, -lv.b, lv.b, lv.z], lv.col, shade(lv.col, 0.58), 0.5);
    }
    // Corrugated steel rock-crusher house on back-left rim
    box(items, -0.44, -0.42, -0.12, -0.12, 0.2, 15.0, '#7c858e', null, 0.52, { corrugated: true, plinth: true });
    gable(items, -0.46, -0.44, -0.10, -0.10, 15.0, 5.5, 'u', PAL.slate);
    // Steel jaw-crusher feed hopper on top
    box(items, -0.36, -0.34, -0.20, -0.20, 18.5, 23.0, '#5c6670', '#87929e', 0.45, { shadow: false });
    // Inclined truss conveyor discharging onto grey crushed-gravel stockpile
    conveyor(items, [-0.14, -0.14, 9.5], [0.22, 0.20, 16.5], '#b8bcc2', [0.5]);
    mound(items, r, 0.22, 0.24, 0.19, 10.5, '#92969c');
    mound(items, r, -0.04, 0.30, 0.12, 6.0, '#b0b3b8');
  },

  /** Pitched timber sawmill hall + raw log stacks + galvanized sawdust cyclone. */
  sawmill_plant(items, r) {
    pad(items, '#9c8566', '#b09876');
    // Galvanized sawdust cyclone separator on braced steel legs (back-right)
    for (const [su, sv] of [[0.24, -0.30], [0.36, -0.30], [0.24, -0.16], [0.36, -0.16]]) {
      line(items, [su, sv, 0.1], [su, sv, 12], '#475569', 1.1);
    }
    cyl(items, 0.30, -0.23, 0.035, 10, 18, '#b8c2cc', 0.095, { shadow: false, cap: false });
    cyl(items, 0.30, -0.23, 0.095, 18, 29, '#cbd5e1', 0.092, { rings: 2, shadow: false });
    domeCap(items, 0.30, -0.23, 0.092, 29, 3.2, '#e2e8f0');
    // Overhead sawdust extraction duct from mill roof to cyclone
    line(items, [0.06, -0.16, 17], [0.30, -0.23, 25], '#94a3b8', 2.0);
    // Pitched timber-clad sawmill hall
    box(items, -0.42, -0.34, 0.16, 0.08, 0.05, 14.5, '#9c6644', null, 0.52, { corrugated: true, ribStep: 0.07, plinth: true });
    windowGrid(items, -0.42, -0.34, 0.16, 0.08, 4.2, 12.2, 4, 1, r, { litChance: 0.4, dark: '#36261c', darkR: '#4a3426', wh: 3.2 });
    gable(items, -0.45, -0.37, 0.19, 0.11, 14.5, 7.8, 'u', '#42594a', { vent: true });
    // Open log-infeed roll bay on left face
    rollDoor(items, 'left', 0.082, -0.34, -0.14, 0.2, 9.5, '#c29b70', 0.85);
    // Raw felled log stacks in foreground-left
    for (let k = 0; k < 3; k++) {
      const z0 = 0.2 + k * 2.1;
      box(items, -0.40, 0.18, -0.08, 0.36, z0, z0 + 1.9, '#6b4423', '#7f522b', 0.42, { shadow: k === 0 });
      face(items, [-0.079, 0.19, z0 + 0.2, -0.079, 0.35, z0 + 0.2, -0.079, 0.35, z0 + 1.7, -0.079, 0.19, z0 + 1.7], '#dfb984', '#5c3a1e', 0.4);
    }
    // Neatly stacked fresh-cut lumber packs in foreground-right
    for (let k = 0; k < 3; k++) {
      const z0 = 0.2 + k * 2.0;
      box(items, 0.06, 0.16, 0.38, 0.34, z0, z0 + 1.8, k % 2 ? '#e3bd7d' : '#d4a65e', '#f2d49b', 0.42, { shadow: k === 0 });
    }
  },

  /** Red-brick kiln hall + tall collared brick chimney + fired brick stacks. */
  brickworks(items, r) {
    pad(items, '#9e8373', '#b09686');
    // Tall tapered red-brick kiln chimney with stone plinth, iron bands & collar
    box(items, -0.43, -0.41, -0.25, -0.23, 0.05, 3.8, '#7d4436', null, 0.48);
    cyl(items, -0.34, -0.32, 0.095, 3.8, 63, '#a44d39', 0.058, { rings: 4, shadow: false });
    cylBand(items, -0.34, -0.32, 0.068, 63, '#c89b84', 0.5);
    items.push({ d: uvEllipseD(-0.34, -0.32, 63.1, 0.044), fill: '#262423' });
    // Main red-brick Hoffmann kiln hall with clerestory roof monitor
    box(items, -0.32, -0.22, 0.36, 0.14, 0.05, 15.0, '#b0533c', null, 0.52, { plinth: true });
    gable(items, -0.35, -0.25, 0.39, 0.17, 15.0, 6.2, 'u', PAL.slate);
    roofMonitor(items, -0.24, -0.10, 0.28, 0.02, 20.0, 3.6, '#9c4632', '#3f4852', '#f59e0b');
    // Glowing arched kiln firebox doors along front-left wall
    for (let i = 0; i < 3; i++) {
      const u0 = -0.24 + i * 0.20;
      face(items, [u0, 0.141, 0.2, u0 + 0.11, 0.141, 0.2, u0 + 0.11, 0.141, 7.2, u0, 0.141, 7.2], '#2b1b17', '#4a251b', 0.48);
      face(items, [u0 + 0.02, 0.142, 0.8, u0 + 0.09, 0.142, 0.8, u0 + 0.09, 0.142, 5.2, u0 + 0.02, 0.142, 5.2], PAL.flame);
      face(items, [u0 + 0.035, 0.143, 1.5, u0 + 0.075, 0.143, 1.5, u0 + 0.075, 0.143, 3.8, u0 + 0.035, 0.143, 3.8], PAL.flameCore);
    }
    // Banded fired-brick stacks & raw clay pile in foreground yard
    for (let i = 0; i < 3; i++) {
      const pu = -0.36 + i * 0.20;
      box(items, pu, 0.24, pu + 0.15, 0.38, 0.1, 4.8 + (i % 2) * 1.8, i % 2 ? '#b85038' : '#a4432d', '#cc6247', 0.45);
    }
    mound(items, r, 0.28, 0.30, 0.12, 5.8, '#8f5b42');
  },

  /** Inclined rotary kiln tube + vertical cement silos + baghouse dust collector. */
  cement_mill(items, r) {
    pad(items, '#a4a29b', '#b6b4ad');
    // Twin tall vertical cement silos (back-left)
    cyl(items, -0.34, -0.28, 0.11, 0.2, 46, '#d4d2cc', 0.105, { rings: 3 });
    domeCap(items, -0.34, -0.28, 0.105, 46, 3.8, '#e4e2dc');
    cyl(items, -0.12, -0.34, 0.10, 0.2, 42, '#c8c6c0', 0.095, { rings: 3 });
    domeCap(items, -0.12, -0.34, 0.095, 42, 3.4, '#dad8d2');
    line(items, [-0.34, -0.28, 45], [-0.12, -0.34, 41], '#64748b', 1.2);
    // Baghouse dust collector on steel stilts + clean exhaust stack (back-right)
    for (const [su, sv] of [[0.14, -0.34], [0.38, -0.34], [0.14, -0.14], [0.38, -0.14]]) {
      line(items, [su, sv, 0.1], [su, sv, 7.5], '#475569', 1.2);
    }
    box(items, 0.12, -0.36, 0.40, -0.12, 7.5, 22.5, '#9ea7b0', '#c2cbd4', 0.5, { corrugated: true, parapet: true, shadow: false });
    cyl(items, 0.32, -0.24, 0.045, 22.5, 39, '#b6bec6', 0.04, { shadow: false });
    // Preheater feed tower at upper kiln end (mid-left)
    box(items, -0.40, -0.06, -0.20, 0.16, 0.05, 24.5, '#b6b3ab', '#d0cdc5', 0.5, { corrugated: true, parapet: true });
    // 3 concrete saddle piers supporting the rotary kiln tube
    for (const ku of [-0.14, 0.04, 0.22]) {
      box(items, ku - 0.035, 0.08, ku + 0.035, 0.24, 0.1, 7.5, PAL.concreteDark, PAL.concrete, 0.45);
    }
    // Inclined rotary cement kiln tube with dark shell, lit highlight & steel riding tires
    line(items, [-0.24, 0.16, 13.5], [0.32, 0.16, 9.5], '#3f454c', 8.2);
    line(items, [-0.24, 0.16, 13.5], [0.32, 0.16, 9.5], '#7e868f', 6.4);
    line(items, [-0.24, 0.16, 14.8], [0.32, 0.16, 10.8], '#b8c0c8', 2.0);
    for (const [tu, tz] of [[-0.14, 12.8], [0.04, 11.5], [0.22, 10.2]]) {
      items.push({ d: discD(tu, 0.16, tz, 4.4), fill: 'none', stroke: '#334155', w: 1.3 });
    }
    // Clinker burner hood at lower right discharge end with subtle orange kiln glow
    box(items, 0.26, 0.06, 0.42, 0.28, 0.1, 14.5, '#687078', '#8b949e', 0.5, { plinth: true });
    face(items, [0.29, 0.281, 4.0, 0.39, 0.281, 4.0, 0.39, 0.281, 8.2, 0.29, 0.281, 8.2], PAL.flame, '#9a3412', 0.45);
  },

  /** Nodding horsehead oil pumpjack + concrete wellhead pad + cylindrical crude holding tank. */
  oil_pumpjack(items, r) {
    pad(items, '#8f8572', '#a39884');
    // Gravel perimeter & concrete wellhead pad
    box(items, -0.34, -0.20, 0.26, 0.20, 0.05, 1.8, PAL.concrete, PAL.concreteLight, 0.48);
    // Cylindrical crude oil storage tank at back-right with yellow band & dome cap
    cyl(items, 0.28, -0.26, 0.135, 0.2, 18, '#3f464e', 0.13, { rings: 2 });
    cylStripe(items, 0.28, -0.26, 0.132, 10.5, 13.5, PAL.yellow, 0.131);
    domeCap(items, 0.28, -0.26, 0.13, 18, 3.0, '#525b66');
    // Flowline pipe from wellhead to crude holding tank
    line(items, [-0.24, 0.04, 3.2], [0.22, -0.20, 3.2], '#475569', 1.6);
    // Wellhead Christmas-tree valve assembly (front-left)
    cyl(items, -0.24, 0.04, 0.045, 1.8, 7.5, '#dc2626', 0.04, { shadow: false });
    line(items, [-0.24, 0.04, 7.5], [-0.24, 0.04, 28], '#1e293b', 0.9);
    // Steel A-frame Samson post rising to walking-beam pivot
    const piv = [0.0, 0.0, 26];
    for (const [lu, lv] of [[-0.08, -0.10], [0.08, -0.10], [-0.08, 0.10], [0.08, 0.10]]) {
      line(items, [lu, lv, 1.8], piv, '#334155', 1.45);
    }
    line(items, [-0.05, 0.07, 13], [0.05, 0.07, 13], '#475569', 0.9);
    // Drive motor housing & rotary crank counterweight (right side)
    box(items, 0.08, -0.08, 0.22, 0.08, 1.8, 7.5, '#475569', '#64748b', 0.48, { shadow: false });
    items.push({ d: discD(0.18, 0.02, 9.5, 5.2), fill: '#1e293b', stroke: PAL.yellow, w: 0.9 });
    // Pitman arm connecting crank to tail of walking beam
    line(items, [0.18, 0.02, 9.5], [0.20, -0.02, 21.5], '#eab308', 1.5);
    // Tilted steel walking beam
    line(items, [-0.24, 0.04, 30.5], [0.22, -0.02, 21.5], '#1e293b', 3.4);
    line(items, [-0.24, 0.04, 31.2], [0.22, -0.02, 22.2], PAL.yellow, 1.4);
    // Iconic curved horsehead arc at left tip
    face(items, [
      -0.28, 0.04, 33.5,
      -0.20, 0.04, 31.5,
      -0.21, 0.04, 25.5,
      -0.26, 0.04, 24.5,
      -0.29, 0.04, 29.0,
    ], '#1e293b', PAL.yellow, 0.75);
    // Safety fence posts around front perimeter
    for (let i = 0; i <= 3; i++) {
      line(items, [-0.36 + i * 0.24, 0.36, 0.1], [-0.36 + i * 0.24, 0.36, 4.2], PAL.yellow, 0.75);
    }
    line(items, [-0.36, 0.36, 3.6], [0.36, 0.36, 3.6], '#64748b', 0.6);
  },

  /** Cold-feed aggregate hoppers + rotary dryer drum + hot-mix silo + heated bitumen tank. */
  asphalt_plant(items, r) {
    pad(items, '#686c72', '#7b8087');
    // 3 stepped cold-feed aggregate hoppers (back-left)
    const binCols = ['#8c9096', '#b0a894', '#70747a'];
    for (let i = 0; i < 3; i++) {
      const v0 = -0.38 + i * 0.15;
      box(items, -0.42, v0, -0.22, v0 + 0.12, 0.1, 7.5, '#64748b', null, 0.45);
      mound(items, r, -0.32, v0 + 0.06, 0.06, 9.8, binCols[i]);
    }
    // Exhaust baghouse & stack behind hot-mix tower
    box(items, -0.14, -0.40, 0.08, -0.22, 0.1, 16.5, '#5b6570', '#7c8794', 0.48, { corrugated: true });
    cyl(items, -0.04, -0.32, 0.045, 16.5, 44, '#475569', 0.038, { shadow: false });
    cylBand(items, -0.04, -0.32, 0.045, 44, '#94a3b8', 0.42);
    // Insulated vertical hot-mix asphalt storage silo on drive-through legs (center-right)
    for (const [su, sv] of [[0.06, -0.28], [0.28, -0.28], [0.06, -0.06], [0.28, -0.06]]) {
      line(items, [su, sv, 0.1], [su, sv, 10.5], '#334155', 1.4);
    }
    cyl(items, 0.17, -0.17, 0.11, 10.5, 40, '#aeb6bf', 0.105, { rings: 3, shadow: false });
    cylStripe(items, 0.17, -0.17, 0.108, 28, 33, PAL.orange, 0.107);
    domeCap(items, 0.17, -0.17, 0.105, 40, 3.6, '#cbd5e1');
    // Rotary dryer/mixing drum linking hoppers to hot-mix tower
    line(items, [-0.22, -0.02, 7.2], [0.06, -0.14, 10.2], '#2c333a', 6.8);
    line(items, [-0.22, -0.02, 7.2], [0.06, -0.14, 10.2], '#5c6670', 5.0);
    // Inclined drag-slat elevator conveyor from mixing drum to top of hot-mix silo
    conveyor(items, [-0.04, -0.06, 9.5], [0.16, -0.16, 40.5], '#33383d', []);
    // Heated horizontal/cylindrical bitumen tank wrapped in silver cladding (front-right)
    box(items, 0.04, 0.14, 0.40, 0.36, 0.1, 2.0, PAL.concreteDark, null, 0.45);
    line(items, [0.10, 0.25, 6.2], [0.36, 0.25, 6.2], '#475569', 8.0);
    line(items, [0.10, 0.25, 6.2], [0.36, 0.25, 6.2], '#cbd5e1', 6.4);
    line(items, [0.10, 0.25, 7.4], [0.36, 0.25, 7.4], '#f1f5f9', 1.8);
    items.push({ d: discD(0.36, 0.25, 6.2, 3.6), fill: '#94a3b8', stroke: '#334155', w: 0.55 });
    // Thermal heater unit & insulated bitumen feed line
    box(items, -0.34, 0.20, -0.14, 0.36, 0.1, 6.5, '#d97706', '#f59e0b', 0.48);
    line(items, [0.12, 0.22, 8.5], [0.12, -0.06, 12], PAL.orange, 1.4);
  },

  // ============================================================================
  // HEAVY CHEMICAL & TEXTILE MANUFACTURING (2)
  // ============================================================================

  /** Twin distillation towers + spherical pressure vessels + color-coded overhead pipe rack. */
  chemical_plant(items, r) {
    pad(items, '#8c9298', '#a0a6ac');
    // Process concrete plinth
    box(items, -0.42, -0.40, 0.38, 0.06, 0.05, 2.2, '#7d838a', null, 0.48);
    // Primary stainless distillation tower with catwalk rings & teal hazard band
    cyl(items, -0.26, -0.22, 0.095, 2.2, 58, '#c8d0d8', 0.085, { rings: 4, shadow: false });
    cylStripe(items, -0.26, -0.22, 0.092, 34, 40, '#0d9488', 0.090);
    domeCap(items, -0.26, -0.22, 0.085, 58, 3.6, '#dde4eb');
    for (let z = 16; z <= 48; z += 16) {
      cylBand(items, -0.26, -0.22, 0.115, z, '#64748b', 0.45);
    }
    // Secondary reactor/stripper column + overhead vapor bridge
    cyl(items, -0.04, -0.28, 0.078, 2.2, 46, '#b4bec8', 0.072, { rings: 3, shadow: false });
    cylStripe(items, -0.04, -0.28, 0.075, 26, 31, PAL.yellow, 0.074);
    domeCap(items, -0.04, -0.28, 0.072, 46, 3.0, '#cad3dc');
    line(items, [-0.26, -0.22, 48], [-0.04, -0.28, 44], '#475569', 1.6);
    // Twin spherical chemical pressure vessels (Horton spheres) on braced steel legs
    const drawSphere = (su, sv, sz, rPx, tint) => {
      cylShadow(items, su, sv, 0.14, 0.08);
      for (const [du, dv] of [[-0.08, -0.07], [0.08, -0.07], [-0.08, 0.07], [0.08, 0.07]]) {
        line(items, [su + du, sv + dv, 0.2], [su + du * 0.7, sv + dv * 0.7, sz - 2], '#475569', 1.15);
      }
      items.push({ d: screenCircleD(su, sv, sz, rPx), fill: tint, stroke: '#475569', w: 0.6 });
      items.push({ d: screenCircleD(su - 0.04, sv - 0.04, sz + 2.0, rPx * 0.42), fill: '#ffffff' });
      items.push({ d: uvEllipseD(su, sv, sz, rPx / HALF_W, rPx / HALF_W), stroke: '#94a3b8', w: 0.48 });
    };
    drawSphere(0.24, -0.18, 15.5, 8.6, '#e6f4f1');
    drawSphere(0.24, 0.18, 13.5, 7.6, '#e8eef4');
    // Process control house (front-left)
    box(items, -0.40, 0.16, -0.16, 0.38, 0.1, 9.5, '#e2e8f0', '#f1f5f9', 0.48, { parapet: true });
    windowGrid(items, -0.40, 0.16, -0.16, 0.38, 3.0, 8.0, 2, 1, r, { litChance: 0.5, wh: 2.8 });
    // Overhead steel pipe rack with color-coded chemical lines
    for (const pu of [-0.10, 0.06]) {
      line(items, [pu, 0.14, 0.1], [pu, 0.14, 11], '#475569', 1.1);
      line(items, [pu, 0.32, 0.1], [pu, 0.32, 11], '#475569', 1.1);
      line(items, [pu, 0.14, 10.5], [pu, 0.32, 10.5], '#475569', 0.9);
    }
    line(items, [-0.18, 0.18, 11.2], [0.18, 0.18, 11.2], '#14b8a6', 1.55);
    line(items, [-0.18, 0.24, 11.2], [0.18, 0.24, 11.2], '#eab308', 1.45);
    line(items, [-0.18, 0.30, 11.2], [0.18, 0.30, 11.2], '#cbd5e1', 1.45);
  },

  /** Sawtooth-roof brick textile mill + glazed northlight skylights + loading dock & fabric bales. */
  fabric_clothes_factory(items, r, variant) {
    pad(items, '#9c968e', '#b0aaa2');
    // Heritage corner stair/water tower at back-left
    box(items, -0.42, -0.36, -0.22, -0.16, 0.05, 30.5, '#a85a44', '#8b7e74', 0.52, { parapet: true, plinth: true });
    face(items, [-0.42, -0.159, 27.5, -0.22, -0.159, 27.5, -0.22, -0.159, 29.8, -0.42, -0.159, 29.8], '#d6cfc4', '#5c4b42', 0.45);
    face(items, [-0.36, -0.159, 20.5, -0.28, -0.159, 20.5, -0.28, -0.159, 25.5, -0.36, -0.159, 25.5], PAL.glass, '#2c3d4c', 0.45);
    line(items, [-0.32, -0.158, 20.5], [-0.32, -0.158, 25.5], '#2c3d4c', 0.35);
    // Main brick textile weaving & garment hall
    box(items, -0.40, -0.32, 0.36, 0.14, 0.05, 17.5, '#b56850', null, 0.52, { plinth: true });
    windowGrid(items, -0.40, -0.32, 0.36, 0.14, 4.5, 15.5, 5, 2, r, { litChance: 0.45, dark: '#2d3f52', darkR: '#3e566e' });
    // Signature 4-bay glazed northlight sawtooth skylight roof
    sawtooth(items, -0.41, -0.33, 0.37, 0.15, 17.5, 4, 7.6, '#505c68', '#d0ecf7');
    // Raised concrete loading dock + twin roll-up bay doors + steel canopy
    box(items, -0.32, 0.14, 0.28, 0.21, 0.05, 2.0, PAL.concrete, null, 0.45);
    rollDoor(items, 'left', 0.142, -0.26, -0.06, 2.0, 10.2, '#cbd5e1', 0.6);
    rollDoor(items, 'left', 0.142, 0.02, 0.22, 2.0, 10.2, '#cbd5e1', 0.15);
    face(items, [-0.30, 0.14, 10.8, 0.26, 0.14, 10.8, 0.26, 0.22, 9.8, -0.30, 0.22, 9.8], '#3b4a58', '#1e293b', 0.48);
    // Colorful wrapped fabric bolt / garment bales stacked in foreground yard
    const baleCols = ['#2563eb', '#db2777', '#d97706', '#059669', '#7c3aed'];
    for (let i = 0; i < 4; i++) {
      const bu = -0.34 + i * 0.19;
      box(items, bu, 0.28, bu + 0.13, 0.40, 0.1, 4.4 + (i % 2) * 1.6, baleCols[(i + variant) % baleCols.length], null, 0.45);
    }
  },

  /** Age VI Robotics Factory (3x2 multi-tile): curved titanium clean-room hall with glass atrium + articulated robot arms. */
  robotics_factory(items, r, variant, fw = 1, fh = 1) {
    const U = (n) => (n - 0.5) * fw + 0.5;
    const V = (n) => (n - 0.5) * fh + 0.5;
    const zs = 1 + (Math.max(fw, fh) - 1) * 0.42;
    const Z = (z) => z * zs;
    const multi = fw > 1 || fh > 1;
    if (multi) {
      face(items, [U(-0.48), V(-0.48), 0, U(0.48), V(-0.48), 0, U(0.48), V(0.48), 0, U(-0.48), V(0.48), 0], '#273244', '#334155', 0.55);
      face(items, [U(-0.44), V(-0.38), 0.05, U(0.38), V(-0.38), 0.05, U(0.38), V(0.28), 0.05, U(-0.44), V(0.28), 0.05], 'rgba(18,24,33,0.22)');
    } else {
      pad(items, '#273244', '#334155');
      contactShadow(items, -0.40, -0.36, 0.36, 0.24, 0.08);
    }
    // Electric-cyan perimeter safety trim
    line(items, [U(-0.42), V(0.42), 0.12], [U(0.42), V(0.42), 0.12], '#06b6d4', multi ? 1.2 : 0.9);
    line(items, [U(0.42), V(-0.42), 0.12], [U(0.42), V(0.42), 0.12], '#06b6d4', multi ? 1.2 : 0.9);
    // Main brushed-titanium clean-room hall
    box(items, U(-0.40), V(-0.36), U(0.34), V(0.16), 0.1, Z(18.0), '#cbd5e1', '#e2e8f0', 0.55, { plinth: true });
    // Stepped curved-profile titanium roof vault ribs
    box(items, U(-0.37), V(-0.32), U(0.31), V(0.12), Z(18.0), Z(21.8), '#94a3b8', '#cbd5e1', 0.48);
    box(items, U(-0.32), V(-0.26), U(0.26), V(0.06), Z(21.8), Z(24.4), '#e2e8f0', '#f8fafc', 0.45);
    // Cyan & neural-violet clean-room telemetry strips
    face(items, [U(-0.40), V(0.162), Z(14.4), U(0.34), V(0.162), Z(14.4), U(0.34), V(0.162), Z(16.0), U(-0.40), V(0.162), Z(16.0)], '#06b6d4', '#0891b2', 0.35);
    face(items, [U(0.342), V(-0.36), Z(14.4), U(0.342), V(0.16), Z(14.4), U(0.342), V(0.16), Z(16.0), U(0.342), V(-0.36), Z(16.0)], '#8b5cf6', '#6d28d9', 0.35);
    // Panoramic front glass atrium showing articulated robot arms inside
    face(items, [U(-0.30), V(0.164), Z(2.2), U(0.24), V(0.164), Z(2.2), U(0.24), V(0.164), Z(13.4), U(-0.30), V(0.164), Z(13.4)], '#0f172a', '#22d3ee', 0.55);
    // Articulated industrial robot arms visible in the glass bay & forecourt
    const armCols = ['#f59e0b', '#22d3ee'];
    const nArms = multi ? 3 : 2;
    for (let i = 0; i < nArms; i++) {
      const au = multi ? (-0.22 + i * 0.19) : (-0.16 + i * 0.24);
      const acol = armCols[(i + variant) % armCols.length];
      line(items, [U(au), V(0.168), Z(3.0)], [U(au - 0.05), V(0.168), Z(8.8)], acol, multi ? 1.8 : 1.5);
      line(items, [U(au - 0.05), V(0.168), Z(8.8)], [U(au + 0.07), V(0.168), Z(11.2)], acol, multi ? 1.5 : 1.25);
      line(items, [U(au + 0.07), V(0.168), Z(11.2)], [U(au + 0.10), V(0.168), Z(9.4)], '#e2e8f0', 1.0);
    }
    // Forecourt autonomous assembly gantry + loading bay
    box(items, U(-0.28), V(0.24), U(0.12), V(0.38), 0.1, Z(2.4), '#475569', '#64748b', 0.45);
    line(items, [U(-0.14), V(0.31), Z(2.4)], [U(-0.08), V(0.31), Z(9.5)], '#f59e0b', multi ? 1.9 : 1.6);
    line(items, [U(-0.08), V(0.31), Z(9.5)], [U(0.06), V(0.31), Z(7.6)], '#22d3ee', multi ? 1.5 : 1.3);
    // Rooftop clean-room HEPA filtration cylinders
    const rScale = Math.min(fw, fh);
    cyl(items, U(-0.20), V(-0.10), 0.07 * rScale, Z(24.4), Z(29.0), '#64748b', 0.065 * rScale);
    cyl(items, U(0.14), V(-0.10), 0.07 * rScale, Z(24.4), Z(29.0), '#64748b', 0.065 * rScale);
    void r;
  },

  /** Age VI Automation Hub (2x2 multi-tile): compact titanium neural-control hub with drone pad + cyan ring. */
  automation_hub(items, r, variant, fw = 1, fh = 1) {
    const U = (n) => (n - 0.5) * fw + 0.5;
    const V = (n) => (n - 0.5) * fh + 0.5;
    const zs = 1 + (Math.max(fw, fh) - 1) * 0.42;
    const Z = (z) => z * zs;
    const multi = fw > 1 || fh > 1;
    if (multi) {
      face(items, [U(-0.48), V(-0.48), 0, U(0.48), V(-0.48), 0, U(0.48), V(0.48), 0, U(-0.48), V(0.48), 0], '#1e293b', '#273244', 0.55);
      face(items, [U(-0.40), V(-0.38), 0.05, U(0.38), V(-0.38), 0.05, U(0.38), V(0.40), 0.05, U(-0.40), V(0.40), 0.05], 'rgba(18,24,33,0.22)');
    } else {
      pad(items, '#1e293b', '#273244');
      contactShadow(items, -0.36, -0.36, 0.36, 0.36, 0.08);
    }
    // Stepped titanium neural control core
    box(items, U(-0.36), V(-0.36), U(0.34), V(0.34), 0.1, Z(14.5), '#334155', '#475569', 0.55, { plinth: true });
    box(items, U(-0.28), V(-0.28), U(0.26), V(0.26), Z(14.5), Z(22.0), '#cbd5e1', '#e2e8f0', 0.52);
    // Glowing cyan & neural-violet telemetry bands
    face(items, [U(-0.36), V(0.342), Z(8.0), U(0.34), V(0.342), Z(8.0), U(0.34), V(0.342), Z(10.0), U(-0.36), V(0.342), Z(10.0)], '#06b6d4', '#0891b2', 0.35);
    face(items, [U(0.342), V(-0.36), Z(8.0), U(0.342), V(0.34), Z(8.0), U(0.342), V(0.34), Z(10.0), U(0.342), V(-0.36), Z(10.0)], '#8b5cf6', '#6d28d9', 0.35);
    windowGrid(items, U(-0.28), V(-0.28), U(0.26), V(0.26), Z(15.8), Z(20.6), multi ? 5 : 3, multi ? 2 : 1, r, { litChance: 0.7, dark: '#0f172a', darkR: '#1e293b', lit: '#22d3ee' });
    // Rooftop autonomous drone landing pad + glowing cyan ring
    face(items, [U(-0.24), V(-0.24), Z(22.1), U(0.22), V(-0.24), Z(22.1), U(0.22), V(0.22), Z(22.1), U(-0.24), V(0.22), Z(22.1)], '#141821', '#475569', 0.5);
    items.push({ d: uvEllipseD(U(-0.01), V(-0.01), Z(22.2), 0.16 * fw, 0.16 * fh, 20), fill: '#0f172a', stroke: '#22d3ee', w: multi ? 1.5 : 1.25 });
    items.push({ d: uvEllipseD(U(-0.01), V(-0.01), Z(22.3), 0.08 * fw, 0.08 * fh, 16), fill: 'none', stroke: '#8b5cf6', w: multi ? 1.0 : 0.85 });
    // Parked quad-drone silhouette on pad
    line(items, [U(-0.07), V(-0.07), Z(23.0)], [U(0.05), V(0.05), Z(23.0)], '#cbd5e1', multi ? 1.4 : 1.1);
    line(items, [U(-0.07), V(0.05), Z(23.0)], [U(0.05), V(-0.07), Z(23.0)], '#cbd5e1', multi ? 1.4 : 1.1);
    items.push({ d: uvEllipseD(U(-0.01), V(-0.01), Z(23.2), 0.032 * fw, 0.032 * fh, 10), fill: '#22d3ee' });
    // Corner neural comms mast
    const mu = variant % 2 === 0 ? -0.30 : 0.28;
    line(items, [U(mu), V(-0.30), Z(14.5)], [U(mu), V(-0.30), Z(32.0)], '#94a3b8', multi ? 1.3 : 1.1);
    items.push({ d: screenCircleD(U(mu), V(-0.30), Z(32.5), multi ? 2.0 : 1.5, 10), fill: '#22d3ee' });
  },

  /** Age VI Arcology Spire (3x3 multi-tile): sculptural terraced eco-arcology skyscraper with sky-gardens + solar crown. */
  arcology_spire(items, r, variant, fw = 1, fh = 1) {
    const U = (n) => (n - 0.5) * fw + 0.5;
    const V = (n) => (n - 0.5) * fh + 0.5;
    const zs = 1 + (Math.max(fw, fh) - 1) * 0.42;
    const Z = (z) => z * zs;
    const multi = fw > 1 || fh > 1;
    if (multi) {
      face(items, [U(-0.48), V(-0.48), 0, U(0.48), V(-0.48), 0, U(0.48), V(0.48), 0, U(-0.48), V(0.48), 0], '#2d4a3e', '#3b5c4d', 0.55);
      face(items, [U(-0.42), V(-0.42), 0.08, U(0.42), V(-0.42), 0.08, U(0.42), V(0.42), 0.08, U(-0.42), V(0.42), 0.08], '#1e293b', '#06b6d4', 0.65);
      face(items, [U(-0.40), V(-0.38), 0.1, U(0.40), V(-0.38), 0.1, U(0.40), V(0.42), 0.1, U(-0.40), V(0.42), 0.1], 'rgba(18,24,33,0.22)');
    } else {
      pad(items, '#2d4a3e', '#3b5c4d');
      face(items, [-0.42, -0.42, 0.08, 0.42, -0.42, 0.08, 0.42, 0.42, 0.08, -0.42, 0.42, 0.08], '#1e293b', '#06b6d4', 0.55);
      contactShadow(items, -0.38, -0.38, 0.38, 0.38, 0.1);
    }

    // Tier 1: Wide terraced titanium-glass podium
    box(items, U(-0.38), V(-0.38), U(0.38), V(0.38), 0.1, Z(22.0), '#334155', '#475569', 0.52, { plinth: true });
    windowGrid(items, U(-0.38), V(-0.38), U(0.38), V(0.38), Z(3.0), Z(20.5), multi ? 8 : 5, multi ? 4 : 3, r, { litChance: 0.45, dark: '#0f172a', darkR: '#1e3a5f', lit: '#67e8f9' });
    // Sky-garden terrace 1 (lush emerald greenery)
    face(items, [U(-0.36), V(-0.36), Z(22.1), U(0.36), V(-0.36), Z(22.1), U(0.36), V(0.36), Z(22.1), U(-0.36), V(0.36), Z(22.1)], '#22c55e', '#15803d', 0.5);

    // Tier 2: Sculptural mid-tower setback with cyan vertical ribs
    box(items, U(-0.29), V(-0.29), U(0.29), V(0.29), Z(22.1), Z(50.0), '#cbd5e1', '#e2e8f0', 0.52);
    windowGrid(items, U(-0.29), V(-0.29), U(0.29), V(0.29), Z(24.0), Z(48.0), multi ? 6 : 4, multi ? 6 : 4, r, { litChance: 0.4, dark: '#1e293b', darkR: '#0f172a', lit: '#bae6fd' });
    line(items, [U(-0.29), V(0.293), Z(22.5)], [U(-0.29), V(0.293), Z(50.0)], '#06b6d4', multi ? 1.6 : 1.2);
    line(items, [U(0.293), V(0.293), Z(22.5)], [U(0.293), V(0.293), Z(50.0)], '#22d3ee', multi ? 1.8 : 1.3);
    line(items, [U(0.293), V(-0.29), Z(22.5)], [U(0.293), V(-0.29), Z(50.0)], '#8b5cf6', multi ? 1.5 : 1.1);
    // Sky-garden terrace 2
    face(items, [U(-0.27), V(-0.27), Z(50.1), U(0.27), V(-0.27), Z(50.1), U(0.27), V(0.27), Z(50.1), U(-0.27), V(0.27), Z(50.1)], '#16a34a', '#14532d', 0.5);

    // Tier 3: Upper tapered spire + solar crown
    box(items, U(-0.19), V(-0.19), U(0.19), V(0.19), Z(50.1), Z(74.0), '#1e293b', '#334155', 0.52);
    windowGrid(items, U(-0.19), V(-0.19), U(0.19), V(0.19), Z(52.0), Z(72.0), multi ? 5 : 3, multi ? 5 : 4, r, { litChance: 0.55, dark: '#0f172a', darkR: '#164e63', lit: '#22d3ee' });
    // Glowing cyan/violet neural crown ring
    face(items, [U(-0.192), V(0.192), Z(71.0), U(0.192), V(0.192), Z(71.0), U(0.192), V(0.192), Z(73.2), U(-0.192), V(0.192), Z(73.2)], '#06b6d4', '#22d3ee', 0.4);
    face(items, [U(0.192), V(-0.192), Z(71.0), U(0.192), V(0.192), Z(71.0), U(0.192), V(0.192), Z(73.2), U(0.192), V(-0.192), Z(73.2)], '#8b5cf6', '#a78bfa', 0.4);
    // Solar collector crown + spire pinnacle
    box(items, U(-0.13), V(-0.13), U(0.13), V(0.13), Z(74.0), Z(80.5), '#0ea5e9', '#38bdf8', 0.48);
    line(items, [U(0), V(0), Z(80.5)], [U(0), V(0), Z(95.0)], '#cbd5e1', multi ? 1.8 : 1.3);
    items.push({ d: screenCircleD(U(0), V(0), Z(95.5), multi ? 2.4 : 1.8, 12), fill: '#22d3ee' });
    void variant;
  },

  /** Wave 21 Rail Construction Office (3x2): rail yard shed, gantry crane, stacked rail/sleeper rack, dual track bays, amber #f59e0b trim. */
  rail_construction_office(items, r, variant, fw = 1, fh = 1) {
    const U = (n) => (n - 0.5) * fw + 0.5;
    const V = (n) => (n - 0.5) * fh + 0.5;
    const zs = 1 + (Math.max(fw, fh) - 1) * 0.32;
    const Z = (z) => z * zs;
    const multi = fw > 1 || fh > 1;
    const AMBER = '#f59e0b';
    const AMBER_DARK = '#b45309';

    // Compacted gravel/ballast rail yard pad + concrete shed apron
    if (multi) {
      face(items, [U(-0.48), V(-0.48), 0, U(0.48), V(-0.48), 0, U(0.48), V(0.48), 0, U(-0.48), V(0.48), 0], '#5a6068', '#3f464e', 0.6);
      face(items, [U(-0.44), V(-0.42), 0.1, U(0.44), V(-0.42), 0.1, U(0.44), V(0.42), 0.1, U(-0.44), V(0.42), 0.1], '#717880', '#4d545c', 0.45);
    } else {
      pad(items, '#5a6068', '#717880');
    }

    // Dual parallel rail spur track bays running along u-axis into the shed
    const trackVs = [-0.22, 0.04];
    const sleeperCount = multi ? 11 : 6;
    for (const tv of trackVs) {
      // Ballast bed strip
      face(items, [U(-0.44), V(tv - 0.075), 0.16, U(0.46), V(tv - 0.075), 0.16, U(0.46), V(tv + 0.075), 0.16, U(-0.44), V(tv + 0.075), 0.16], '#4d4a46', '#36332f', 0.38);
      // Timber/concrete sleepers
      for (let i = 0; i < sleeperCount; i++) {
        const su = -0.40 + (0.82 * i) / (sleeperCount - 1);
        line(items, [U(su), V(tv - 0.055), 0.24], [U(su), V(tv + 0.055), 0.24], '#5c4028', multi ? 1.5 : 1.0);
      }
      // Twin steel running rails
      line(items, [U(-0.43), V(tv - 0.032), 0.34], [U(0.46), V(tv - 0.032), 0.34], '#cbd5e1', multi ? 1.25 : 0.85);
      line(items, [U(-0.43), V(tv + 0.032), 0.34], [U(0.46), V(tv + 0.032), 0.34], '#cbd5e1', multi ? 1.25 : 0.85);
    }

    // Main corrugated rail yard shed (back-left half spanning both track bays)
    box(items, U(-0.42), V(-0.38), U(0.06), V(0.18), 0.15, Z(18.5), '#475569', '#334155', 0.55, { corrugated: true, plinth: true });
    // Signature amber #f59e0b fascia trim wrapping both visible walls
    face(items, [U(-0.42), V(0.182), Z(15.2), U(0.06), V(0.182), Z(15.2), U(0.06), V(0.182), Z(17.8), U(-0.42), V(0.182), Z(17.8)], AMBER, AMBER_DARK, 0.48);
    face(items, [U(0.062), V(-0.38), Z(15.2), U(0.062), V(0.18), Z(15.2), U(0.062), V(0.18), Z(17.8), U(0.062), V(-0.38), Z(17.8)], AMBER, AMBER_DARK, 0.48);
    // Pitched industrial roof + clerestory monitor ridge
    gable(items, U(-0.43), V(-0.39), U(0.07), V(0.19), Z(18.5), Z(6.2), 'u', '#1e293b', { vent: true });
    roofMonitor(items, U(-0.34), V(-0.18), U(-0.02), V(-0.02), Z(23.5), Z(3.0), '#64748b', '#334155', '#bae6fd');

    // Dual rail bay roll-up doors on right wall (aligned with the two track bays)
    rollDoor(items, 'right', U(0.063), V(-0.30), V(-0.14), 0.4, Z(12.8), '#94a3b8', 0.72);
    rollDoor(items, 'right', U(0.063), V(-0.04), V(0.12), 0.4, Z(12.8), '#94a3b8', 0.42);
    // Amber portal safety striping around bay openings
    line(items, [U(0.065), V(-0.31), Z(13.2)], [U(0.065), V(0.13), Z(13.2)], AMBER, multi ? 1.8 : 1.2);
    // Dispatch office window strip on left wall
    windowGrid(items, U(-0.40), V(-0.36), U(0.04), V(0.18), Z(5.5), Z(13.5), 4, 1, r, { litChance: 0.45, right: false, dark: '#1e293b' });

    // Overhead yellow/amber gantry crane straddling the front-right rail yard
    const gu0 = 0.14, gu1 = 0.36;
    const gv0 = -0.34, gv1 = 0.18;
    const gTop = Z(22.5);
    const gMid = Z(11.0);
    // 4 A-frame steel legs with cross-bracing
    const legCols = [
      [gu0, gv0], [gu1, gv0],
      [gu0, gv1], [gu1, gv1],
    ];
    for (const [lu, lv] of legCols) {
      box(items, U(lu - 0.018), V(lv - 0.018), U(lu + 0.018), V(lv + 0.018), 0.2, Z(2.0), '#334155', null, 0.4, { shadow: false });
      line(items, [U(lu), V(lv), Z(2.0)], [U(lu), V(lv), gTop], AMBER_DARK, multi ? 2.6 : 1.9);
      line(items, [U(lu), V(lv), Z(2.0)], [U(lu), V(lv), gTop], AMBER, multi ? 1.5 : 1.1);
    }
    // Diagonal bracing on gantry end frames
    line(items, [U(gu0), V(gv0), gMid], [U(gu1), V(gv0), gTop], AMBER_DARK, multi ? 1.1 : 0.8);
    line(items, [U(gu0), V(gv1), gMid], [U(gu1), V(gv1), gTop], AMBER_DARK, multi ? 1.1 : 0.8);
    // Twin overhead crane bridge girders spanning across both tracks
    box(items, U(gu0 - 0.02), V(gv0 - 0.02), U(gu0 + 0.025), V(gv1 + 0.02), gTop - Z(2.4), gTop, AMBER, '#fbbf24', 0.48, { shadow: false });
    box(items, U(gu1 - 0.025), V(gv0 - 0.02), U(gu1 + 0.02), V(gv1 + 0.02), gTop - Z(2.4), gTop, AMBER, '#fbbf24', 0.48, { shadow: false });
    // Crane hoist trolley + suspended rail spreader beam
    const tvMid = -0.08 + ((variant % 2) * 0.08);
    box(items, U(gu0 + 0.01), V(tvMid - 0.05), U(gu1 - 0.01), V(tvMid + 0.05), gTop - Z(3.6), gTop + Z(1.2), '#1e293b', '#334155', 0.45, { shadow: false });
    line(items, [U((gu0 + gu1) * 0.5), V(tvMid - 0.02), gTop - Z(3.6)], [U((gu0 + gu1) * 0.5), V(tvMid - 0.02), Z(11.0)], '#cbd5e1', 0.85);
    line(items, [U((gu0 + gu1) * 0.5), V(tvMid + 0.02), gTop - Z(3.6)], [U((gu0 + gu1) * 0.5), V(tvMid + 0.02), Z(11.0)], '#cbd5e1', 0.85);
    box(items, U(gu0 + 0.02), V(tvMid - 0.06), U(gu1 - 0.02), V(tvMid + 0.06), Z(9.8), Z(11.2), AMBER, '#fbbf24', 0.42, { shadow: false });

    // Stacked rail & sleeper storage rack along front yard apron (v = 0.25..0.40)
    // Sleeper crib stacks (front-left)
    box(items, U(-0.38), V(0.25), U(-0.16), V(0.38), 0.15, Z(3.2), '#785334', '#926742', 0.45);
    box(items, U(-0.37), V(0.26), U(-0.17), V(0.37), Z(3.2), Z(6.0), '#69472b', '#875e3b', 0.45, { shadow: false });
    for (let i = 0; i < 4; i++) {
      const su = -0.35 + i * 0.05;
      line(items, [U(su), V(0.26), Z(6.1)], [U(su), V(0.37), Z(6.1)], '#4a301b', 0.7);
    }
    // Stacked steel rail rack (front-center/right) on dark steel A-frames
    box(items, U(-0.08), V(0.26), U(0.30), V(0.38), 0.15, Z(1.8), '#334155', '#475569', 0.45);
    for (let layer = 0; layer < 3; layer++) {
      const rz = Z(2.4 + layer * 1.6);
      line(items, [U(-0.06), V(0.29), rz], [U(0.28), V(0.29), rz], '#cbd5e1', multi ? 1.5 : 1.0);
      line(items, [U(-0.06), V(0.34), rz], [U(0.28), V(0.34), rz], '#94a3b8', multi ? 1.5 : 1.0);
    }
    // Amber safety bollards flanking yard entrance
    for (const bu of [-0.40, 0.36]) {
      cyl(items, U(bu), V(0.40), 0.016 * Math.min(fw, fh), 0.2, Z(3.6), AMBER, 0.014 * Math.min(fw, fh), { shadow: false, w: 0.4 });
    }
    void r;
  },
};

/** Multi-tile isometric footprints [w, h] for multi-tile supply/construction/Age VI buildings rendered on the map. */
export const SUPPLY_IND_FOOTPRINTS = Object.freeze({
  car_factory: Object.freeze([3, 2]),
  food_plant: Object.freeze([2, 2]),
  greenhouse_farm: Object.freeze([2, 1]),
  grain_farm: Object.freeze([3, 3]),
  logistics_hub: Object.freeze([3, 2]),
  electronics_fab: Object.freeze([2, 2]),
  warehouse: Object.freeze([2, 2]),
  distribution_office: Object.freeze([2, 1]),
  iron_mine: Object.freeze([2, 2]),
  bauxite_mine: Object.freeze([2, 2]),
  coal_mine: Object.freeze([2, 2]),
  steel_mill: Object.freeze([3, 2]),
  aluminum_smelter: Object.freeze([3, 2]),
  concrete_plant: Object.freeze([2, 2]),
  power_plant: Object.freeze([2, 2]),
  water_pump: Object.freeze([2, 2]),
  sewage_plant: Object.freeze([2, 2]),
  fuel_depot: Object.freeze([2, 2]),
  fuel_refinery: Object.freeze([3, 3]),
  construction_office: Object.freeze([2, 2]),
  aggregate_yard: Object.freeze([2, 2]),
  open_storage: Object.freeze([2, 2]),
  liquid_tank_farm: Object.freeze([2, 2]),
  grain_silo: Object.freeze([2, 2]),
  gravel_quarry: Object.freeze([2, 2]),
  sawmill_plant: Object.freeze([2, 2]),
  brickworks: Object.freeze([2, 2]),
  cement_mill: Object.freeze([3, 2]),
  oil_pumpjack: Object.freeze([2, 2]),
  asphalt_plant: Object.freeze([2, 2]),
  chemical_plant: Object.freeze([3, 2]),
  fabric_clothes_factory: Object.freeze([3, 2]),
  robotics_factory: Object.freeze([3, 2]),
  automation_hub: Object.freeze([2, 2]),
  arcology_spire: Object.freeze([3, 3]),
  rail_construction_office: Object.freeze([3, 2]),
});

const NATIVE_MULTI_BUILDERS = new Set([
  'robotics_factory',
  'automation_hub',
  'arcology_spire',
  'rail_construction_office',
]);

/** Ordered list of all 38 covered Modern Supply-Chain, Storage, Construction, Utility & Age VI building IDs. */
/** Deterministic smoke/steam stack anchors (normalized builder tile space) for supply-chain industry buildings. */
export const SUPPLY_SMOKE_ANCHORS = Object.freeze({
  steel_mill: Object.freeze([
    Object.freeze({ u: -0.34, v: -0.30, z: 66.2, kind: 'dark', size: 3.4 }),
    Object.freeze({ u: 0.30, v: -0.32, z: 60.2, kind: 'dark', size: 3.1 }),
  ]),
  aluminum_smelter: Object.freeze([
    Object.freeze({ u: -0.34, v: 0.22, z: 35.2, kind: 'steam', size: 3.0 }),
    Object.freeze({ u: -0.14, v: 0.24, z: 30.0, kind: 'steam', size: 2.7 }),
  ]),
  smelter: Object.freeze([
    Object.freeze({ u: -0.34, v: 0.22, z: 35.2, kind: 'steam', size: 3.0 }),
    Object.freeze({ u: -0.14, v: 0.24, z: 30.0, kind: 'steam', size: 2.7 }),
  ]),
  car_factory: Object.freeze([
    Object.freeze({ u: -0.34, v: -0.34, z: 55.2, kind: 'smoke', size: 3.0 }),
  ]),
  food_plant: Object.freeze([
    Object.freeze({ u: 0.18, v: 0.04, z: 23.6, kind: 'steam', size: 2.4 }),
  ]),
  logistics_hub: Object.freeze([
    Object.freeze({ u: -0.26, v: 0.20, z: 31.2, kind: 'steam', size: 2.2 }),
    Object.freeze({ u: -0.14, v: 0.20, z: 29.2, kind: 'steam', size: 2.0 }),
  ]),
  power_plant: Object.freeze([
    Object.freeze({ u: 0.28, v: -0.30, z: 70.2, kind: 'dark', size: 3.2 }),
    Object.freeze({ u: -0.16, v: -0.14, z: 44.8, kind: 'steam', size: 3.8 }),
  ]),
  brickworks: Object.freeze([
    Object.freeze({ u: -0.34, v: -0.32, z: 63.2, kind: 'dark', size: 3.1 }),
  ]),
  asphalt_plant: Object.freeze([
    Object.freeze({ u: -0.04, v: -0.32, z: 44.2, kind: 'dark', size: 2.7 }),
  ]),
  fuel_refinery: Object.freeze([
    Object.freeze({ u: 0.30, v: -0.28, z: 66.2, kind: 'dark', size: 3.0 }),
  ]),
  chemical_plant: Object.freeze([
    Object.freeze({ u: -0.26, v: -0.22, z: 61.6, kind: 'steam', size: 2.9 }),
  ]),
});

export const SUPPLY_IND_SVG_IDS = Object.freeze(
  Object.keys(BUILDERS).filter((id) => id !== 'rail_construction_office'),
);

/**
 * Build the deterministic 1x1-bounded isometric SVG scene for a supply-chain industry or utility building
 * (used by catalog thumbnails and unit tests).
 * @param {string} buildingId one of {@link SUPPLY_IND_SVG_IDS}
 * @param {number} [variant=0] 0..3 deterministic detail variant
 * @returns {{id:string,variant:number,w:number,h:number,ax:number,ay:number,items:object[]}|null}
 */
export function supplyIndScene(buildingId, variant = 0) {
  if (typeof buildingId !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, buildingId)) return null;
  const v = Math.abs(variant | 0) % 4;
  const r = texRng((hashStr(buildingId) ^ Math.imul(v + 1, 2654435761)) >>> 0);
  const items = [];
  BUILDERS[buildingId](items, r, v, 1, 1);
  return { id: buildingId, variant: v, w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/**
 * Build the true multi-tile front-tile-anchored isometric SVG scene for world rendering
 * (returns a 1x1 scene for 1x1 buildings, and a full (fw x fh) front-tile-anchored scene
 * for multi-tile Age VI buildings like robotics_factory, automation_hub, arcology_spire).
 * @param {string} buildingId
 * @param {number} [variant=0]
 */
export function supplyIndMultiScene(buildingId, variant = 0) {
  if (typeof buildingId !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, buildingId)) return null;
  const fp = Object.prototype.hasOwnProperty.call(SUPPLY_IND_FOOTPRINTS, buildingId)
    ? SUPPLY_IND_FOOTPRINTS[buildingId]
    : null;
  if (!fp) return supplyIndScene(buildingId, variant);
  const [fw, fh] = fp;
  const v = Math.abs(variant | 0) % 4;
  const r = texRng((hashStr(buildingId) ^ Math.imul(v + 1, 2654435761)) >>> 0);
  const items = [];
  const zs = 1 + (Math.max(fw, fh) - 1) * 0.42;
  const useScale = !NATIVE_MULTI_BUILDERS.has(buildingId) && (fw > 1 || fh > 1);
  if (useScale) _fp = { fw, fh, zs };
  try {
    BUILDERS[buildingId](items, r, v, fw, fh);
  } finally {
    _fp = { fw: 1, fh: 1, zs: 1 };
  }
  const tall = Math.max(TALL, Math.ceil(TALL * zs));
  const w = (fw + fh) * HALF_W;
  const h = (fw + fh) * HALF_H + tall;
  const ax = fw * HALF_W;
  const ay = (fw + fh - 1) * HALF_H + tall;
  return { id: buildingId, variant: v, fw, fh, w, h, ax, ay, frontAnchored: true, items };
}

/**
 * Serialize a supply-chain industry scene into a valid standalone SVG document string.
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}|null} scene
 * @returns {string}
 */
export function supplyIndSceneSvg(scene) {
  if (!scene || !Array.isArray(scene.items)) return '';
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round" stroke-linecap="round"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D + canvas backend is available (browser). */
export function supplyIndSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a supply-chain industry scene onto a canvas context synchronously via Path2D.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}|null} scene
 * @returns {boolean}
 */
export function drawSupplyIndScene(ctx, scene) {
  if (!supplyIndSvgReady() || !scene || !Array.isArray(scene.items)) return false;
  const paths = new Map();
  let lastM = null;
  ctx.save();
  for (const it of scene.items) {
    if (it.m !== lastM) {
      ctx.restore();
      ctx.save();
      if (it.m) ctx.transform(it.m[0], it.m[1], it.m[2], it.m[3], it.m[4], it.m[5]);
      lastM = it.m;
    }
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.w || 1; ctx.stroke(p); }
  }
  ctx.restore();
  return true;
}

/** Sprite cache keyed by "buildingId:variant". */
const sprites = new Map();

/**
 * Cached vector sprite for a supply-chain industry or utility building, or null if unsupported/headless.
 * @param {string} buildingId
 * @param {number} [variant=0]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorSupplyIndSprite(buildingId, variant = 0, opts = null) {
  if (!supplyIndSvgReady() || typeof buildingId !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, buildingId)) {
    return null;
  }
  const v = Math.abs(variant | 0) % 4;
  const useMulti = Boolean(opts && opts.multi) || NATIVE_MULTI_BUILDERS.has(buildingId);
  const key = buildingId + ':' + v + (useMulti ? ':m' : '');
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = useMulti ? supplyIndMultiScene(buildingId, v) : supplyIndScene(buildingId, v);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawSupplyIndScene(ctx, scene));
    if (scene.frontAnchored) sp.frontAnchored = true;
    sprites.set(key, sp);
  }
  return sp;
}

/** Alias for {@link vectorSupplyIndSprite} matching category sprite-getter naming. */
export const getSupplyIndSprite = vectorSupplyIndSprite;

/** Clear the cached vector sprites. */
export function clearSupplyIndSprites() { sprites.clear(); }
