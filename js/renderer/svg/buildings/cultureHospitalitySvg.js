/**
 * Pure-code isometric SVG building art for two city-builder categories:
 * - Culture & Sports (`culture`): `art_museum`, `concert_hall`, `stadium`, `cinema_plaza`
 * - Hospitality (`hospitality`): `boutique_hotel`, `grand_hotel`, `night_market`, `resort_spa`
 *
 * Every building is authored as a deterministic isometric SVG scene in sprite space
 * (origin = front-most tile centre, y up = negative) and rasterised synchronously with
 * `new Path2D(d)` into a cached sprite canvas (`makeSprite`), matching `civicSvg.js` —
 * zero raster images, zero `<img>` decoding, and zero per-frame path construction.
 *
 * Projection: `P(u, v, z) = [(u - v) * HALF_W, (u + v) * HALF_H - z]`
 * with `TILE_W = 64, TILE_H = 32` (`HALF_W = 32, HALF_H = 16`).
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';

/** Tallest sprite headroom above the back-most tile corner (matches civicSvg.js). */
export const TALL = 116;

/** Frozen ordered list of all 8 Culture & Sports and Hospitality building IDs. */
export const CULTURE_HOSPITALITY_IDS = Object.freeze([
  'art_museum',
  'concert_hall',
  'stadium',
  'cinema_plaza',
  'boutique_hotel',
  'grand_hotel',
  'night_market',
  'resort_spa',
]);

/** Frozen metadata table keyed by building ID (`{ id, name, category, w, h, desc }`). */
export const CULTURE_HOSPITALITY_META = Object.freeze({
  art_museum: Object.freeze({
    id: 'art_museum',
    name: 'Art Museum',
    category: 'culture',
    w: 2,
    h: 2,
    desc: 'Contemporary sculpted white-stone & glass skylight museum with stepped terraces, colorful entrance banners & outdoor modern sculpture plaza.',
  }),
  concert_hall: Object.freeze({
    id: 'concert_hall',
    name: 'Concert Hall',
    category: 'culture',
    w: 2,
    h: 2,
    desc: 'Sweeping curved acoustic-shell symphony & opera hall with warm golden-lit glass foyer, sculptural roof waves & stone forecourt.',
  }),
  stadium: Object.freeze({
    id: 'stadium',
    name: 'Stadium',
    category: 'culture',
    w: 3,
    h: 3,
    desc: 'Grand open-air oval sports arena with concrete exterior ribs, tiered colored seating bowl, vivid green pitch with crisp white field markings & 4 towering corner floodlight masts.',
  }),
  cinema_plaza: Object.freeze({
    id: 'cinema_plaza',
    name: 'Cinema Plaza',
    category: 'culture',
    w: 2,
    h: 1,
    desc: 'Vibrant modern multiplex cinema with glowing neon-gold & magenta marquee canopy, movie poster lightboxes & tiled plaza.',
  }),
  boutique_hotel: Object.freeze({
    id: 'boutique_hotel',
    name: 'Boutique Hotel',
    category: 'hospitality',
    w: 1,
    h: 1,
    desc: 'Charming urban corner boutique hotel with warm sandstone facade, striped balcony awnings, glowing lobby canopy & rooftop café terrace.',
  }),
  grand_hotel: Object.freeze({
    id: 'grand_hotel',
    name: 'Grand Hotel',
    category: 'hospitality',
    w: 2,
    h: 2,
    desc: 'Iconic stepped luxury grand hotel with gold-lit porte-cochère entrance, tall sunlit windows, mansard & glass crown & landscaped courtyard.',
  }),
  night_market: Object.freeze({
    id: 'night_market',
    name: 'Night Market',
    category: 'hospitality',
    w: 2,
    h: 1,
    desc: 'Bustling glowing street-food night market with colorful stall canopies, strings of warm red-and-gold paper lanterns & stone walkway.',
  }),
  resort_spa: Object.freeze({
    id: 'resort_spa',
    name: 'Resort & Spa',
    category: 'hospitality',
    w: 2,
    h: 2,
    desc: 'Tranquil luxury courtyard resort with sparkling turquoise swimming pool, white poolside cabanas, warm timber pavilions & lush palm trees.',
  }),
});

/** Architectural & accent palette harmonised with civicSvg.js and worldCityBuildingsSvg.js. */
const PAL = {
  // Paving, masonry & stone
  travertine: '#e6dfd0',
  whiteStone: '#f3f1ea',
  ivory: '#ede5d2',
  limestone: '#dcd4c2',
  granite: '#9a948a',
  sandstone: '#dfb98a',
  sandstoneWarm: '#e6c598',
  paving: '#b9b2a4',
  pavingLight: '#cfc9bc',
  pavingDark: '#878177',
  flagstone: '#4e525a',
  concrete: '#a6acb3',
  concreteLight: '#c4c9cf',
  charcoal: '#2e3542',
  slate: '#475569',
  slateDark: '#334155',
  darkMetal: '#262d36',
  bronze: '#6e5638',
  // Roofs & timber
  ceramicShell: '#f4f2eb',
  copper: '#4f8f7e',
  teak: '#96613a',
  teakDark: '#6e4528',
  wood: '#7a5234',
  // Glass & lighting
  glass: '#3b5870',
  glassRight: '#4f7391',
  glassSky: '#8cc9e4',
  glassBright: '#b5e3f7',
  glassGlint: '#d8f1fc',
  glassWarm: '#f6d27a',
  glowGold: '#fde68a',
  gold: '#e5b842',
  goldRich: '#d49d2a',
  neonGold: '#fbbf24',
  neonMagenta: '#e11d8a',
  neonCyan: '#38bdf8',
  floodlight: '#fef9c3',
  // Vivid architectural accents
  crimson: '#d93848',
  burgundy: '#8f2436',
  cobalt: '#2563eb',
  teal: '#0d9488',
  coral: '#ea580c',
  saffron: '#f59e0b',
  indigo: '#4338ca',
  violet: '#7c3aed',
  whitePure: '#fafcfe',
  // Landscape & water
  lawn: '#629846',
  pitchA: '#3d9946',
  pitchB: '#49ad52',
  poolDeep: '#0d94b0',
  poolMid: '#1ec4dc',
  poolBright: '#67e8f9',
  palmGreen: '#4b8d3c',
  palmBright: '#67ab4e',
  foliage: '#4c863b',
};

/* ============================================================================================== *
 * Isometric Projection & Geometry Primitives
 * ============================================================================================== */

/** Round SVG coordinates to 0.1px for compact, deterministic path data. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Linear interpolation helper. */
const lerp = (a, b, t) => a + (b - a) * t;

/** Project tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) {
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

/** Closed polygon path data from [x, y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  }
  return d + 'Z';
}

/** Open polyline path data from [x, y] pairs. */
function openPolyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  }
  return d;
}

/** Closed polygon path data from flat tile-space [u, v, z, ...] triples. */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) {
    pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  }
  return polyD(pts);
}

/** Push a filled polygon face with optional crisp outline. */
function face(items, flat, fill, outline = null, w = 0.85) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** Push a stroked line between two [u, v, z] tile-space points. */
function line(items, a, b, stroke, w = 1.0) {
  const p = P(a[0], a[1], a[2]);
  const q = P(b[0], b[1], b[2]);
  items.push({ d: 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]), stroke, w });
}

/** Screen-space circle as two SVG arcs (Path2D friendly). */
function circleD(cx, cy, r) {
  return `M${f1(cx - r)} ${f1(cy)}A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx + r)} ${f1(cy)}`
    + `A${f1(r)} ${f1(r)} 0 1 0 ${f1(cx - r)} ${f1(cy)}Z`;
}

/** Horizontal ellipse in a plane of constant z (u-v plane). */
function uvEllipseD(u, v, z, rx, ry = rx, n = 24) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + rx * Math.cos(t), v + ry * Math.sin(t), z));
  }
  return polyD(pts);
}

/** Rounded-rect path in local face coordinates. */
function roundRectD(x, y, w, h, rx, ry) {
  const rX = Math.min(rx, w * 0.45);
  const rY = Math.min(ry, h * 0.45);
  return `M${f1(x + rX)} ${f1(y)}H${f1(x + w - rX)}Q${f1(x + w)} ${f1(y)} ${f1(x + w)} ${f1(y + rY)}`
    + `V${f1(y + h - rY)}Q${f1(x + w)} ${f1(y + h)} ${f1(x + w - rX)} ${f1(y + h)}`
    + `H${f1(x + rX)}Q${f1(x)} ${f1(y + h)} ${f1(x)} ${f1(y + h - rY)}`
    + `V${f1(y + rY)}Q${f1(x)} ${f1(y)} ${f1(x + rX)} ${f1(y)}Z`;
}

/** Face affine matrices: left face (v = v1, x along +u) and right face (u = u1, x along +v). */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
  };
}

/** Soft ground contact shadow beneath an isometric mass. */
function contactShadow(items, u0, v0, u1, v1, z = 0.16, pad = 0.04) {
  face(items, [
    u0 - pad * 0.4, v0 + pad * 0.4, z,
    u1 + pad, v0 + pad * 0.4, z,
    u1 + pad, v1 + pad * 1.1, z,
    u0 - pad * 0.4, v1 + pad * 1.1, z,
  ], 'rgba(22,28,36,0.20)');
}

/** Deterministic seed from box geometry. */
function boxSeed(u0, v0, u1, v1, z0, z1) {
  return ((Math.round(u0 * 997) * 73856093) ^ (Math.round(v0 * 991) * 19349663)
    ^ (Math.round(u1 * 983) * 83492791) ^ (Math.round((z0 + z1) * 97) * 2654435761)) >>> 0;
}

/** Axis-aligned isometric box: left darkest (0.74), right mid (0.88), top light (1.10) + ashlar/stucco micro-texture. */
function box(items, u0, v0, u1, v1, z0, z1, color, opts = {}) {
  const edge = opts.edge === false ? null : (opts.edge || shade(color, 0.46));
  const w = opts.w ?? 0.85;
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, opts.leftK ?? 0.74), edge, w);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, opts.rightK ?? 0.88), edge, w);
  if (opts.top !== false) {
    face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, opts.topK ?? 1.10), edge, w);
  }
  const du = u1 - u0, dv = v1 - v0, dz = z1 - z0;
  if (opts.texture !== false && du >= 0.18 && dv >= 0.18 && dz >= 6) {
    const r = texRng(boxSeed(u0, v0, u1, v1, z0, z1));
    const mortarL = shade(color, 0.62);
    const fleckR = shade(color, 0.96);
    const courses = Math.min(4, Math.max(2, Math.floor(dz / 5)));
    for (let c = 0; c < courses; c++) {
      const zz = z0 + 1.5 + (dz - 2.6) * ((c + 0.5) / courses);
      const tu0 = u0 + du * (0.14 + (c % 2) * 0.22 + r() * 0.18);
      const tu1 = Math.min(u1 - 0.03, tu0 + Math.min(0.16, du * 0.22));
      if (tu1 > tu0 + 0.02) line(items, [tu0, v1 + 0.002, zz], [tu1, v1 + 0.002, zz], mortarL, 0.38);
      const tv0 = v0 + dv * (0.14 + ((c + 1) % 2) * 0.22 + r() * 0.18);
      const tv1 = Math.min(v1 - 0.03, tv0 + Math.min(0.16, dv * 0.22));
      if (tv1 > tv0 + 0.02) line(items, [u1 + 0.002, tv0, zz], [u1 + 0.002, tv1, zz], fleckR, 0.38);
    }
    if (opts.top !== false && du >= 0.32 && dv >= 0.32) {
      line(items, [(u0 + u1) * 0.5, v0 + 0.03, z1 + 0.05], [(u0 + u1) * 0.5, v1 - 0.03, z1 + 0.05], shade(color, 0.92), 0.42);
    }
  }
}

/** Horizontal cornice or trim band wrapping both visible front faces. */
function band(items, u0, v0, u1, v1, z0, z1, color) {
  const e = shade(color, 0.48);
  face(items, [u0, v1 + 0.006, z0, u1, v1 + 0.006, z0, u1, v1 + 0.006, z1, u0, v1 + 0.006, z1], shade(color, 0.78), e, 0.65);
  face(items, [u1 + 0.006, v0, z0, u1 + 0.006, v1, z0, u1 + 0.006, v1, z1, u1 + 0.006, v0, z1], shade(color, 0.92), e, 0.65);
}

/** Vertical cylinder / frustum with shaded left and sunlit right halves + optional top cap. */
function cyl(items, u, v, r0, z0, z1, color, r1 = r0, opts = {}) {
  const e = shade(color, 0.46);
  const arc = (a0, a1, rad, z) => {
    const out = [];
    for (let i = 0; i <= 8; i++) {
      const t = ((a0 + (a1 - a0) * (i / 8)) * Math.PI) / 180;
      out.push(u + rad * Math.cos(t), v + rad * Math.sin(t), z);
    }
    return out;
  };
  face(items, [...arc(-45, 45, r0, z0), ...arc(45, -45, r1, z1)], shade(color, 0.90), e, 0.7);
  face(items, [...arc(45, 135, r0, z0), ...arc(135, 45, r1, z1)], shade(color, 0.72), e, 0.7);
  if (opts.top !== false) {
    items.push({ d: uvEllipseD(u, v, z1, r1, r1, 16), fill: shade(color, 1.12), stroke: e, w: 0.7 });
  }
}

/** Classical fluted column with plinth base, tapered shaft, and capital. */
function classicalColumn(items, u, v, z0, z1, r = 0.03, color = PAL.whiteStone) {
  const bH = Math.min(1.3, (z1 - z0) * 0.12);
  const cH = Math.min(1.4, (z1 - z0) * 0.12);
  box(items, u - r * 1.35, v - r * 1.35, u + r * 1.35, v + r * 1.35, z0, z0 + bH, shade(color, 0.94), { w: 0.5 });
  cyl(items, u, v, r, z0 + bH, z1 - cH, color, r * 0.88, { top: false });
  line(items, [u + r * 0.35, v + r * 0.35, z0 + bH + 0.3], [u + r * 0.3, v + r * 0.3, z1 - cH - 0.3], PAL.whitePure, 0.55);
  box(items, u - r * 1.45, v - r * 1.45, u + r * 1.45, v + r * 1.45, z1 - cH, z1, shade(color, 1.04), { w: 0.5 });
}

/** Arched window on a left-facing wall (v = const) with sill and reflective highlight. */
function archedWindowLeft(items, uCenter, v, z0, z1, halfW, fill, trim) {
  const archBase = z1 - (z1 - z0) * 0.30;
  const pts = [P(uCenter - halfW, v, z0), P(uCenter + halfW, v, z0)];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    pts.push(P(uCenter + Math.cos(a) * halfW, v, archBase + Math.sin(a) * (z1 - archBase)));
  }
  items.push({ d: polyD(pts), fill, stroke: trim, w: 0.7 });
  line(items, [uCenter - halfW * 0.55, v + 0.002, z0 + (z1 - z0) * 0.65], [uCenter + halfW * 0.55, v + 0.002, z0 + (z1 - z0) * 0.25], PAL.glassGlint, 0.55);
}

function rectD(x, y, w, h) {
  return `M${f1(x)} ${f1(y)}h${f1(w)}v${f1(h)}h${f1(-w)}Z`;
}

/** Recessed reflective window grids on left and/or right faces with pale stone lintels, projecting sills, head-shadows, glints & optional balconies. */
function windowGrid(items, u0, v0, u1, v1, z0, z1, colsU, colsV, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || PAL.glassWarm;
  const glassL = opts.glassL || PAL.glass;
  const glassR = opts.glassR || PAL.glassRight;
  const litP = opts.litP ?? 0.28;
  const sillL = shade(opts.trim || '#e5ded0', 0.88);
  const sillR = opts.trim || '#e5ded0';
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / Math.max(1, rows);
  const wh = Math.min(opts.wh ?? 3.8, rowH * 0.60);
  const du = u1 - u0;
  const dv = v1 - v0;
  const wwU = Math.min(opts.ww ?? 0.085, ((du * 0.80) / Math.max(1, colsU)) * 0.64);
  const wwV = Math.min(opts.ww ?? 0.085, ((dv * 0.80) / Math.max(1, colsV)) * 0.64);

  for (let row = 0; row < rows; row++) {
    const zb = z0 + row * rowH + (rowH - wh) * 0.45;
    if (colsU > 0) {
      for (let c = 0; c < colsU; c++) {
        const t = (c + 0.5) / colsU;
        const lx = du * (0.09 + 0.82 * t) - wwU / 2;
        const isLit = r() < litP;
        if (opts.trim) {
          items.push({ d: roundRectD(lx - 0.008, zb - 0.40, wwU + 0.016, wh + 0.80, 0.01, 0.5), fill: opts.trim, m: M.left });
        }
        if (!opts.curtain) {
          items.push({ d: rectD(lx - 0.008, zb + wh + 0.05, wwU + 0.016, 0.5), fill: sillL, m: M.left });
          items.push({ d: rectD(lx - 0.01, zb - 1.0, wwU + 0.02, 0.45), fill: 'rgba(15, 23, 42, 0.24)', m: M.left });
          items.push({ d: rectD(lx - 0.01, zb - 0.55, wwU + 0.02, 0.55), fill: shade(sillL, 1.04), m: M.left });
        }
        items.push({ d: roundRectD(lx, zb, wwU, wh, 0.01, 0.55), fill: isLit ? lit : glassL, m: M.left });
        if (!opts.curtain) {
          items.push({ d: rectD(lx, zb + wh - 0.55, wwU, 0.55), fill: 'rgba(15, 23, 42, 0.42)', m: M.left });
        }
        if (!isLit) {
          items.push({
            d: `M${f1(lx + wwU * 0.16)} ${f1(zb + wh * 0.78)}L${f1(lx + wwU * 0.82)} ${f1(zb + wh * 0.28)}`,
            stroke: PAL.glassGlint,
            w: 0.55,
            m: M.left,
          });
        }
        if (opts.balcony) {
          items.push({
            d: `M${f1(lx - 0.01)} ${f1(zb + 1.1)}H${f1(lx + wwU + 0.01)}`,
            stroke: PAL.darkMetal,
            w: 0.65,
            m: M.left,
          });
        }
      }
    }
    if (colsV > 0) {
      for (let c = 0; c < colsV; c++) {
        const t = (c + 0.5) / colsV;
        const rx = dv * (0.09 + 0.82 * t) - wwV / 2;
        const isLit = r() < litP;
        if (opts.trim) {
          items.push({ d: roundRectD(rx - 0.008, zb - 0.40, wwV + 0.016, wh + 0.80, 0.01, 0.5), fill: opts.trim, m: M.right });
        }
        if (!opts.curtain) {
          items.push({ d: rectD(rx - 0.008, zb + wh + 0.05, wwV + 0.016, 0.5), fill: sillR, m: M.right });
          items.push({ d: rectD(rx - 0.01, zb - 1.0, wwV + 0.02, 0.45), fill: 'rgba(15, 23, 42, 0.24)', m: M.right });
          items.push({ d: rectD(rx - 0.01, zb - 0.55, wwV + 0.02, 0.55), fill: shade(sillR, 1.04), m: M.right });
        }
        items.push({ d: roundRectD(rx, zb, wwV, wh, 0.01, 0.55), fill: isLit ? lit : glassR, m: M.right });
        if (!opts.curtain) {
          items.push({ d: rectD(rx, zb + wh - 0.55, wwV, 0.55), fill: 'rgba(15, 23, 42, 0.42)', m: M.right });
        }
        if (!isLit) {
          items.push({
            d: `M${f1(rx + wwV * 0.16)} ${f1(zb + wh * 0.78)}L${f1(rx + wwV * 0.82)} ${f1(zb + wh * 0.28)}`,
            stroke: PAL.glassGlint,
            w: 0.55,
            m: M.right,
          });
        }
        if (opts.balcony) {
          items.push({
            d: `M${f1(rx - 0.01)} ${f1(zb + 1.1)}H${f1(rx + wwV + 0.01)}`,
            stroke: PAL.darkMetal,
            w: 0.65,
            m: M.right,
          });
        }
      }
    }
  }
}

/** Ground plot diamond for a [fw, fh] footprint. */
function groundPlot(items, fw, fh, fill, borderColor = null) {
  const u0 = -(fw - 1) - 0.48;
  const u1 = 0.48;
  const v0 = -(fh - 1) - 0.48;
  const v1 = 0.48;
  face(items, [u0, v0, 0, u1, v0, 0, u1, v1, 0, u0, v1, 0], fill, borderColor || shade(fill, 0.72), 0.75);
  return { u0, u1, v0, v1 };
}

/** Volumetric multi-cluster ornamental courtyard tree with bark & rim-lit foliage tiers. */
function isoTree(items, u, v, z = 0, scale = 1, color = PAL.foliage) {
  items.push({ d: uvEllipseD(u + 0.02, v + 0.02, z + 0.15, 0.10 * scale, 0.085 * scale, 14), fill: 'rgba(30,45,25,0.26)' });
  line(items, [u, v, z], [u, v, z + 6.8 * scale], '#5e432d', 1.7 * scale);
  line(items, [u - 0.008 * scale, v + 0.008 * scale, z + 0.4], [u - 0.008 * scale, v + 0.008 * scale, z + 6.0 * scale], '#3e2b1c', 0.5 * scale);
  const [tx, ty] = P(u, v, z + 9.5 * scale);
  const r = 5.4 * scale;
  const dark = shade(color, 0.46);
  items.push({ d: circleD(tx - 2.2 * scale, ty + 1.2 * scale, r * 0.68), fill: shade(color, 0.72), stroke: dark, w: 0.65 });
  items.push({ d: circleD(tx + 2.1 * scale, ty + 1.0 * scale, r * 0.66), fill: shade(color, 0.88), stroke: dark, w: 0.65 });
  items.push({ d: circleD(tx, ty - 0.6 * scale, r * 0.88), fill: color, stroke: dark, w: 0.7 });
  items.push({ d: circleD(tx + 1.3 * scale, ty - 2.1 * scale, r * 0.52), fill: shade(color, 1.15) });
  items.push({ d: circleD(tx + 1.7 * scale, ty - 2.6 * scale, r * 0.30), fill: shade(color, 1.24) });
}

/** Tropical isometric palm tree with curved trunk and arching fronds. */
function palmTree(items, u, v, z = 0, scale = 1, leanU = 0.04, leanV = -0.02) {
  items.push({ d: uvEllipseD(u + 0.03, v + 0.03, z + 0.15, 0.11 * scale, 0.09 * scale, 14), fill: 'rgba(25,45,35,0.24)' });
  const h = 16.5 * scale;
  const p0 = P(u, v, z);
  const p1 = P(u + leanU * 0.55 * scale, v + leanV * 0.55 * scale, z + h * 0.52);
  const p2 = P(u + leanU * scale, v + leanV * scale, z + h);
  items.push({ d: openPolyD([p0, p1, p2]), stroke: '#7d5b3b', w: 2.2 * scale });
  items.push({ d: openPolyD([p0, p1, p2]), stroke: '#a07952', w: 0.9 * scale });

  const tu = u + leanU * scale;
  const tv = v + leanV * scale;
  const tz = z + h;
  const fronds = 6;
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * Math.PI * 2 + 0.35;
    const len = 0.21 * scale;
    const mid = P(tu + Math.cos(ang) * len * 0.55, tv + Math.sin(ang) * len * 0.55, tz + 2.4 * scale);
    const tip = P(tu + Math.cos(ang) * len, tv + Math.sin(ang) * len, tz - 2.6 * scale);
    const side1 = P(tu + Math.cos(ang + 0.28) * len * 0.52, tv + Math.sin(ang + 0.28) * len * 0.52, tz + 0.9 * scale);
    const side2 = P(tu + Math.cos(ang - 0.28) * len * 0.52, tv + Math.sin(ang - 0.28) * len * 0.52, tz + 0.9 * scale);
    const col = i % 2 === 0 ? PAL.palmGreen : PAL.palmBright;
    items.push({ d: polyD([p2, side1, tip, side2]), fill: col, stroke: shade(col, 0.52), w: 0.55 });
    items.push({ d: openPolyD([p2, mid, tip]), stroke: shade(col, 1.18), w: 0.5 });
  }
}

/* ============================================================================================== *
 * 1. ART MUSEUM (culture, 2x2)
 * Contemporary sculpted white-stone & glass skylight museum with stepped terraces,
 * arched gallery clerestory, colorful entrance banners & outdoor modern sculpture plaza.
 * ============================================================================================== */
function buildArtMuseum(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.travertine, shade(PAL.travertine, 0.72));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Paving grid lines across the museum plaza
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    line(items, [U(t), V(0.04), 0.1], [U(t), V(0.96), 0.1], shade(PAL.travertine, 0.88), 0.55);
    line(items, [U(0.04), V(t), 0.1], [U(0.96), V(t), 0.1], shade(PAL.travertine, 0.88), 0.55);
  }
  contactShadow(items, U(0.06), V(0.06), U(0.94), V(0.64), 0.16, 0.04);

  // Front-right shallow reflecting pool
  face(items, [U(0.60), V(0.70), 0.2, U(0.94), V(0.70), 0.2, U(0.94), V(0.93), 0.2, U(0.60), V(0.93), 0.2], PAL.poolMid, PAL.whiteStone, 1.0);
  line(items, [U(0.65), V(0.77), 0.3], [U(0.86), V(0.77), 0.3], PAL.poolBright, 0.8);
  line(items, [U(0.69), V(0.86), 0.3], [U(0.90), V(0.86), 0.3], PAL.whitePure, 0.65);

  // Broad stepped plinth terraces & ceremonial front steps with handrails
  box(items, U(0.06), V(0.06), U(0.94), V(0.64), 0, 2.2, PAL.limestone);
  box(items, U(0.10), V(0.09), U(0.90), V(0.60), 2.2, 4.4, PAL.whiteStone);
  for (let s = 0; s < 3; s++) {
    const sv = lerp(0.60, 0.71, s / 3);
    const sz = 4.2 - s * 1.2;
    box(items, U(0.32), V(sv), U(0.58), V(sv + 0.04), 0, sz, PAL.travertine, { w: 0.6 });
  }
  line(items, [U(0.33), V(0.60), 6.2], [U(0.33), V(0.74), 2.2], PAL.bronze, 0.85);
  line(items, [U(0.57), V(0.60), 6.2], [U(0.57), V(0.74), 2.2], PAL.bronze, 0.85);

  // Back-left taller sculptural gallery wing with recessed glazed lobby & sawtooth skylights
  box(items, U(0.10), V(0.10), U(0.56), V(0.46), 4.4, 27.0, PAL.whiteStone);
  face(items, [U(0.12), V(0.465), 4.8, U(0.54), V(0.465), 4.8, U(0.54), V(0.465), 11.8, U(0.12), V(0.465), 11.8], PAL.glass, PAL.darkMetal, 0.7);
  face(items, [U(0.16), V(0.468), 5.6, U(0.50), V(0.468), 5.6, U(0.50), V(0.468), 10.6, U(0.16), V(0.468), 10.6], PAL.glassWarm);
  for (let i = 1; i <= 4; i++) {
    const mu = lerp(U(0.14), U(0.52), i / 5);
    line(items, [mu, V(0.47), 4.8], [mu, V(0.47), 11.8], PAL.darkMetal, 0.8);
  }
  // Upper sculpted white-stone cantilever overhang with ashlar stone course lines
  box(items, U(0.08), V(0.10), U(0.58), V(0.52), 12.2, 26.5, PAL.whiteStone);
  line(items, [U(0.09), V(0.524), 19.2], [U(0.57), V(0.524), 19.2], shade(PAL.travertine, 0.82), 0.55);
  band(items, U(0.08), V(0.10), U(0.58), V(0.52), 25.0, 26.5, PAL.travertine);

  // Sawtooth north-light glass skylights with specular glints
  for (let k = 0; k < 3; k++) {
    const su0 = lerp(U(0.12), U(0.54), k / 3);
    const su1 = lerp(U(0.12), U(0.54), (k + 0.92) / 3);
    const sv0 = V(0.14), sv1 = V(0.48);
    face(items, [su0, sv0, 26.5, su1, sv0, 32.5, su1, sv1, 32.5, su0, sv1, 26.5], PAL.whiteStone, shade(PAL.whiteStone, 0.55), 0.7);
    face(items, [su1, sv0, 26.5, su1, sv1, 26.5, su1, sv1, 32.5, su1, sv0, 32.5], PAL.glassSky, PAL.slate, 0.7);
    line(items, [su1 + 0.004, sv0 + 0.05, 31.2], [su1 + 0.004, sv1 - 0.08, 27.6], PAL.whitePure, 0.65);
    face(items, [su0, sv1, 26.5, su1, sv1, 26.5, su1, sv1, 32.5], shade(PAL.whiteStone, 0.78), shade(PAL.whiteStone, 0.5), 0.65);
  }

  // Stepped right-side modern glass pavilion & sculpture terrace
  box(items, U(0.56), V(0.16), U(0.90), V(0.56), 4.4, 18.2, PAL.whiteStone);
  face(items, [U(0.905), V(0.19), 5.6, U(0.905), V(0.53), 5.6, U(0.905), V(0.53), 16.4, U(0.905), V(0.19), 16.4], PAL.glassSky, PAL.slate, 0.75);
  face(items, [U(0.60), V(0.565), 5.6, U(0.88), V(0.565), 5.6, U(0.88), V(0.565), 16.4, U(0.60), V(0.565), 16.4], PAL.glassRight, PAL.slate, 0.75);
  // Diagonal sky reflection across pavilion curtain wall
  line(items, [U(0.908), V(0.22), 15.2], [U(0.908), V(0.46), 7.0], PAL.whitePure, 1.0);
  line(items, [U(0.63), V(0.568), 15.2], [U(0.82), V(0.568), 7.0], PAL.glassGlint, 0.9);
  for (let i = 1; i <= 3; i++) {
    const mv = lerp(V(0.19), V(0.53), i / 4);
    line(items, [U(0.908), mv, 5.6], [U(0.908), mv, 16.4], PAL.whitePure, 0.65);
  }
  // Rooftop glass balustrade terrace on right wing
  face(items, [U(0.58), V(0.56), 18.2, U(0.90), V(0.56), 18.2, U(0.90), V(0.56), 21.0, U(0.58), V(0.56), 21.0], 'rgba(140,201,228,0.55)', PAL.slate, 0.65);
  face(items, [U(0.90), V(0.16), 18.2, U(0.90), V(0.56), 18.2, U(0.90), V(0.56), 21.0, U(0.90), V(0.16), 21.0], 'rgba(181,227,247,0.55)', PAL.slate, 0.65);
  // Central glass skylight pyramid on right terrace
  const px0 = U(0.66), px1 = U(0.82), py0 = V(0.26), py1 = V(0.44);
  const pApex = P((px0 + px1) / 2, (py0 + py1) / 2, 24.5);
  items.push({ d: polyD([P(px0, py1, 18.2), P(px1, py1, 18.2), pApex]), fill: PAL.glassRight, stroke: PAL.whitePure, w: 0.65 });
  items.push({ d: polyD([P(px1, py0, 18.2), P(px1, py1, 18.2), pApex]), fill: PAL.glassBright, stroke: PAL.whitePure, w: 0.65 });

  // Colorful vertical exhibition banners with top mounting rods
  const bannerCols = v % 2 === 0
    ? [PAL.crimson, PAL.cobalt, PAL.saffron]
    : [PAL.teal, PAL.coral, PAL.violet];
  for (let b = 0; b < 3; b++) {
    const bu = lerp(U(0.16), U(0.48), b / 2);
    line(items, [bu - 0.04, V(0.532), 23.8], [bu + 0.04, V(0.532), 23.8], PAL.darkMetal, 0.9);
    face(items, [
      bu - 0.032, V(0.532), 14.0,
      bu + 0.032, V(0.532), 14.0,
      bu + 0.032, V(0.532), 23.6,
      bu - 0.032, V(0.532), 23.6,
    ], bannerCols[b], shade(bannerCols[b], 0.5), 0.65);
    line(items, [bu - 0.018, V(0.535), 20.5], [bu + 0.018, V(0.535), 18.0], PAL.whitePure, 0.9);
  }

  // Outdoor modern sculpture plaza (front-left courtyard)
  box(items, U(0.14), V(0.72), U(0.30), V(0.88), 0, 2.8, PAL.limestone);
  const scU = U(0.22), scV = V(0.80);
  const sBaseL = P(scU - 0.055, scV + 0.02, 2.8);
  const sBaseR = P(scU + 0.055, scV - 0.02, 2.8);
  const sTop1 = P(scU - 0.02, scV - 0.03, 13.5);
  const sTop2 = P(scU + 0.045, scV + 0.02, 11.2);
  items.push({ d: polyD([sBaseL, sTop1, sTop2, sBaseR]), fill: PAL.crimson, stroke: shade(PAL.crimson, 0.48), w: 0.75 });
  items.push({ d: polyD([P(scU - 0.02, scV + 0.04, 3.0), P(scU + 0.03, scV - 0.04, 14.8), P(scU + 0.06, scV - 0.01, 13.0)]), fill: PAL.gold, stroke: shade(PAL.gold, 0.5), w: 0.65 });
  const orb = P(scU + 0.005, scV, 11.8);
  items.push({ d: circleD(orb[0], orb[1], 2.4), fill: PAL.cobalt, stroke: PAL.whitePure, w: 0.6 });

  // Ornamental plaza trees
  isoTree(items, U(0.08), V(0.88), 0.2, 0.85, PAL.foliage);
  isoTree(items, U(0.92), V(0.10), 0.2, 0.82, PAL.palmGreen);
  void r;
}

/* ============================================================================================== *
 * 2. CONCERT HALL (culture, 2x2)
 * Sweeping curved acoustic-shell symphony & opera hall with warm golden-lit arched glass foyer,
 * sculptural roof waves & stepped stone forecourt.
 * ============================================================================================== */
function buildConcertHall(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.pavingLight, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Radiating travertine forecourt stripes & contact shadow
  face(items, [U(0.04), V(0.04), 0.15, U(0.96), V(0.04), 0.15, U(0.96), V(0.96), 0.15, U(0.04), V(0.96), 0.15], PAL.travertine);
  for (let i = 1; i <= 4; i++) {
    const t = lerp(0.14, 0.86, i / 5);
    line(items, [U(t), V(0.68), 0.22], [U(t), V(0.95), 0.22], shade(PAL.travertine, 0.82), 0.7);
  }
  contactShadow(items, U(0.08), V(0.08), U(0.92), V(0.68), 0.18, 0.045);

  // Grand stepped stone podium & front entrance steps with brass handrails
  box(items, U(0.08), V(0.08), U(0.92), V(0.68), 0, 2.8, PAL.granite);
  box(items, U(0.12), V(0.12), U(0.88), V(0.64), 2.8, 5.2, PAL.travertine);
  for (let s = 0; s < 3; s++) {
    const sv = lerp(0.64, 0.77, s / 3);
    box(items, U(0.24), V(sv), U(0.76), V(sv + 0.045), 0, 4.8 - s * 1.4, PAL.ivory, { w: 0.6 });
  }
  line(items, [U(0.25), V(0.64), 6.8], [U(0.25), V(0.78), 2.0], PAL.gold, 0.9);
  line(items, [U(0.75), V(0.64), 6.8], [U(0.75), V(0.78), 2.0], PAL.gold, 0.9);

  // Warm golden-lit glazed foyer base with arched window bays & chandelier glow dots
  box(items, U(0.14), V(0.14), U(0.86), V(0.60), 5.2, 16.5, PAL.glassWarm, {
    leftK: 0.92, rightK: 1.04, topK: 0.85, edge: PAL.bronze, w: 0.8,
  });
  for (let i = 0; i < 4; i++) {
    const au = lerp(U(0.23), U(0.77), i / 3);
    archedWindowLeft(items, au, V(0.604), 5.6, 15.6, 0.075, PAL.glowGold, PAL.bronze);
    const ch = P(au, V(0.606), 13.0);
    items.push({ d: circleD(ch[0], ch[1], 1.25), fill: PAL.whitePure });
  }
  for (let i = 1; i <= 5; i++) {
    const mv = lerp(V(0.15), V(0.59), i / 6);
    line(items, [U(0.865), mv, 5.2], [U(0.865), mv, 16.5], PAL.bronze, 0.85);
  }
  band(items, U(0.14), V(0.14), U(0.86), V(0.60), 10.6, 11.4, PAL.bronze);

  // Sweeping curved acoustic-shell roof waves (3 layered sculptural vaulted shells)
  const shellColor = v % 2 === 0 ? PAL.ceramicShell : '#eef0f2';
  const shells = [
    { uA: U(0.10), uB: U(0.58), vA: V(0.08), vB: V(0.46), zBase: 15.5, peak: 46.0, lean: -0.05 },
    { uA: U(0.32), uB: U(0.86), vA: V(0.14), vB: V(0.54), zBase: 15.0, peak: 39.5, lean: 0.02 },
    { uA: U(0.18), uB: U(0.76), vA: V(0.36), vB: V(0.68), zBase: 13.8, peak: 29.0, lean: 0.05 },
  ];

  for (const sh of shells) {
    const steps = 10;
    const backPts = [];
    const frontPts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const arch = Math.sin(t * Math.PI);
      const uVal = lerp(sh.uA, sh.uB, t);
      const zBack = sh.zBase + (sh.peak - sh.zBase) * Math.pow(arch, 0.78);
      const zFront = sh.zBase + (sh.peak * 0.84 - sh.zBase) * Math.pow(arch, 0.82);
      backPts.push(P(uVal + sh.lean * arch, sh.vA, zBack));
      frontPts.push(P(uVal, sh.vB, zFront));
    }

    for (let i = 0; i < steps; i++) {
      const k = 0.86 + 0.24 * Math.sin(((i + 0.5) / steps) * Math.PI);
      items.push({
        d: polyD([backPts[i], backPts[i + 1], frontPts[i + 1], frontPts[i]]),
        fill: shade(shellColor, k),
        stroke: shade(shellColor, 0.54),
        w: 0.65,
      });
      // Radial acoustic panel seam across mid-chord of shell
      const m0 = [lerp(backPts[i][0], frontPts[i][0], 0.5), lerp(backPts[i][1], frontPts[i][1], 0.5)];
      const m1 = [lerp(backPts[i + 1][0], frontPts[i + 1][0], 0.5), lerp(backPts[i + 1][1], frontPts[i + 1][1], 0.5)];
      items.push({ d: openPolyD([m0, m1]), stroke: shade(shellColor, 0.64), w: 0.45 });
    }

    // Glowing golden acoustic clerestory glass arch filling front mouth of each shell
    const archPoly = [...frontPts, P(sh.uB, sh.vB, sh.zBase), P(sh.uA, sh.vB, sh.zBase)];
    items.push({ d: polyD(archPoly), fill: PAL.glowGold, stroke: PAL.bronze, w: 0.8 });
    const midU = (sh.uA + sh.uB) / 2;
    const baseMid = P(midU, sh.vB, sh.zBase);
    for (let i = 2; i <= steps - 2; i += 2) {
      items.push({ d: openPolyD([baseMid, frontPts[i]]), stroke: PAL.bronze, w: 0.65 });
    }
    items.push({ d: openPolyD(frontPts), stroke: PAL.whitePure, w: 1.5 });
  }

  // Forecourt warm lamp bollards with soft glow halos
  for (const [lu, lv] of [[U(0.18), V(0.84)], [U(0.82), V(0.84)], [U(0.24), V(0.74)], [U(0.76), V(0.74)]]) {
    line(items, [lu, lv, 0.2], [lu, lv, 6.2], PAL.darkMetal, 1.3);
    const gp = P(lu, lv, 6.8);
    items.push({ d: circleD(gp[0], gp[1], 3.0), fill: 'rgba(253,230,138,0.28)' });
    items.push({ d: circleD(gp[0], gp[1], 1.7), fill: PAL.glowGold, stroke: PAL.goldRich, w: 0.5 });
  }
  isoTree(items, U(0.08), V(0.88), 0.2, 0.85, PAL.foliage);
  isoTree(items, U(0.92), V(0.88), 0.2, 0.85, PAL.foliage);
  void r;
}

/* ============================================================================================== *
 * 3. STADIUM (culture, 3x3)
 * Grand open-air oval sports arena with concrete exterior ribs, arched entrance portals,
 * tiered colored seating bowl, vivid green pitch & 4 cross-braced corner floodlight masts.
 * ============================================================================================== */
function buildStadium(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 3, 3, PAL.paving, shade(PAL.paving, 0.70));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;

  face(items, [U(0.03), V(0.03), 0.15, U(0.97), V(0.03), 0.15, U(0.97), V(0.97), 0.15, U(0.03), V(0.97), 0.15], PAL.pavingLight);

  const rxOut = 1.24;
  const ryOut = 1.08;
  const segs = 28;
  const zWall = 23.0;

  // Ground contact shadow under bowl
  items.push({ d: uvEllipseD(cu + 0.04, cv + 0.04, 0.2, rxOut * 1.02, ryOut * 1.02, segs), fill: 'rgba(28,34,42,0.24)' });

  // Exterior facade facets with illuminated concourse gates & concrete structural ribs
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    if (Math.cos(am) + Math.sin(am) < -0.15) continue;
    const p0b = P(cu + rxOut * Math.cos(a0), cv + ryOut * Math.sin(a0), 0.3);
    const p1b = P(cu + rxOut * Math.cos(a1), cv + ryOut * Math.sin(a1), 0.3);
    const p1t = P(cu + rxOut * 1.04 * Math.cos(a1), cv + ryOut * 1.04 * Math.sin(a1), zWall);
    const p0t = P(cu + rxOut * 1.04 * Math.cos(a0), cv + ryOut * 1.04 * Math.sin(a0), zWall);
    const light = 0.72 + 0.24 * Math.max(0, Math.cos(am - 0.15));
    items.push({
      d: polyD([p0b, p1b, p1t, p0t]),
      fill: shade(PAL.concreteLight, light),
      stroke: shade(PAL.concrete, 0.55),
      w: 0.65,
    });
    // Mid-level glazed concourse ribbon
    const m0 = P(cu + rxOut * 1.015 * Math.cos(a0), cv + ryOut * 1.015 * Math.sin(a0), 9.5);
    const m1 = P(cu + rxOut * 1.015 * Math.cos(a1), cv + ryOut * 1.015 * Math.sin(a1), 9.5);
    const m2 = P(cu + rxOut * 1.025 * Math.cos(a1), cv + ryOut * 1.025 * Math.sin(a1), 13.5);
    const m3 = P(cu + rxOut * 1.025 * Math.cos(a0), cv + ryOut * 1.025 * Math.sin(a0), 13.5);
    items.push({ d: polyD([m0, m1, m2, m3]), fill: i % 3 === 0 ? PAL.glassWarm : PAL.slate });

    // Lower concourse gate opening on alternating bays
    if (i % 2 === 0) {
      const g0 = P(cu + rxOut * 1.005 * Math.cos(lerp(a0, a1, 0.2)), cv + ryOut * 1.005 * Math.sin(lerp(a0, a1, 0.2)), 0.4);
      const g1 = P(cu + rxOut * 1.005 * Math.cos(lerp(a0, a1, 0.8)), cv + ryOut * 1.005 * Math.sin(lerp(a0, a1, 0.8)), 0.4);
      const g2 = P(cu + rxOut * 1.008 * Math.cos(lerp(a0, a1, 0.8)), cv + ryOut * 1.008 * Math.sin(lerp(a0, a1, 0.8)), 6.2);
      const g3 = P(cu + rxOut * 1.008 * Math.cos(lerp(a0, a1, 0.2)), cv + ryOut * 1.008 * Math.sin(lerp(a0, a1, 0.2)), 6.2);
      items.push({ d: polyD([g0, g1, g2, g3]), fill: PAL.charcoal });
    }

    const rb0 = P(cu + rxOut * 1.04 * Math.cos(a0), cv + ryOut * 1.04 * Math.sin(a0), 0.3);
    const rt0 = P(cu + rxOut * 1.09 * Math.cos(a0), cv + ryOut * 1.09 * Math.sin(a0), zWall + 1.4);
    items.push({ d: openPolyD([rb0, rt0]), stroke: PAL.whiteStone, w: 1.6 });
  }

  // Upper concrete rim ring + crisp white cantilevered tension canopy lip
  items.push({ d: uvEllipseD(cu, cv, zWall, rxOut * 1.05, ryOut * 1.05, segs), fill: PAL.concreteLight, stroke: shade(PAL.concrete, 0.48), w: 0.9 });
  items.push({ d: uvEllipseD(cu, cv, zWall + 1.4, rxOut * 0.99, ryOut * 0.99, segs), fill: PAL.whiteStone, stroke: PAL.slate, w: 0.75 });

  // Tiered colored seating bowl stepping inward and downward
  const tiers = [
    { scale: 0.92, z: 21.8, fill: v % 2 === 0 ? PAL.cobalt : PAL.teal },
    { scale: 0.82, z: 16.2, fill: PAL.crimson },
    { scale: 0.71, z: 10.6, fill: PAL.saffron },
    { scale: 0.61, z: 5.4, fill: PAL.concrete },
  ];
  for (let ti = 0; ti < tiers.length; ti++) {
    const tier = tiers[ti];
    items.push({
      d: uvEllipseD(cu, cv, tier.z, rxOut * tier.scale, ryOut * tier.scale, segs),
      fill: tier.fill,
      stroke: shade(tier.fill, 0.55),
      w: 0.75,
    });
    // Stepped seating row striations within each bowl tier
    if (ti < tiers.length - 1) {
      const next = tiers[ti + 1];
      const midScale = (tier.scale + next.scale) * 0.5;
      const midZ = (tier.z + next.z) * 0.5;
      items.push({
        d: uvEllipseD(cu, cv, midZ, rxOut * midScale, ryOut * midScale, segs),
        fill: 'none',
        stroke: shade(tier.fill, 0.70),
        w: 0.45,
      });
    }
  }
  // Radial seating aisle stairs across the bowl
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    line(
      items,
      [cu + rxOut * 0.62 * Math.cos(ang), cv + ryOut * 0.62 * Math.sin(ang), 6.0],
      [cu + rxOut * 0.92 * Math.cos(ang), cv + ryOut * 0.92 * Math.sin(ang), 21.8],
      'rgba(245,245,240,0.52)',
      0.75,
    );
  }

  // Vivid green sports pitch with alternating mowing stripes, crisp field markings & goals
  const pU0 = cu - 0.58, pU1 = cu + 0.58;
  const pV0 = cv - 0.42, pV1 = cv + 0.42;
  const pz = 5.8;
  face(items, [pU0, pV0, pz, pU1, pV0, pz, pU1, pV1, pz, pU0, pV1, pz], PAL.pitchA, PAL.whitePure, 0.95);
  const stripes = 6;
  for (let s = 0; s < stripes; s += 2) {
    const su0 = lerp(pU0, pU1, s / stripes);
    const su1 = lerp(pU0, pU1, (s + 1) / stripes);
    face(items, [su0, pV0 + 0.01, pz + 0.08, su1, pV0 + 0.01, pz + 0.08, su1, pV1 - 0.01, pz + 0.08, su0, pV1 - 0.01, pz + 0.08], PAL.pitchB);
  }
  face(items, [pU0 + 0.03, pV0 + 0.03, pz + 0.15, pU1 - 0.03, pV0 + 0.03, pz + 0.15, pU1 - 0.03, pV1 - 0.03, pz + 0.15, pU0 + 0.03, pV1 - 0.03, pz + 0.15], 'none', PAL.whitePure, 0.85);
  line(items, [cu, pV0 + 0.03, pz + 0.18], [cu, pV1 - 0.03, pz + 0.18], PAL.whitePure, 0.85);
  items.push({ d: uvEllipseD(cu, cv, pz + 0.18, 0.15, 0.15, 18), stroke: PAL.whitePure, w: 0.8 });
  face(items, [pU0 + 0.03, cv - 0.19, pz + 0.18, pU0 + 0.21, cv - 0.19, pz + 0.18, pU0 + 0.21, cv + 0.19, pz + 0.18, pU0 + 0.03, cv + 0.19, pz + 0.18], 'none', PAL.whitePure, 0.75);
  face(items, [pU1 - 0.21, cv - 0.19, pz + 0.18, pU1 - 0.03, cv - 0.19, pz + 0.18, pU1 - 0.03, cv + 0.19, pz + 0.18, pU1 - 0.21, cv + 0.19, pz + 0.18], 'none', PAL.whitePure, 0.75);
  // Crisp white goal frames at both ends
  line(items, [pU0 + 0.02, cv - 0.08, pz + 0.2], [pU0 + 0.02, cv - 0.08, pz + 2.8], PAL.whitePure, 0.85);
  line(items, [pU0 + 0.02, cv + 0.08, pz + 0.2], [pU0 + 0.02, cv + 0.08, pz + 2.8], PAL.whitePure, 0.85);
  line(items, [pU0 + 0.02, cv - 0.08, pz + 2.8], [pU0 + 0.02, cv + 0.08, pz + 2.8], PAL.whitePure, 0.85);
  line(items, [pU1 - 0.02, cv - 0.08, pz + 0.2], [pU1 - 0.02, cv - 0.08, pz + 2.8], PAL.whitePure, 0.85);
  line(items, [pU1 - 0.02, cv + 0.08, pz + 0.2], [pU1 - 0.02, cv + 0.08, pz + 2.8], PAL.whitePure, 0.85);
  line(items, [pU1 - 0.02, cv - 0.08, pz + 2.8], [pU1 - 0.02, cv + 0.08, pz + 2.8], PAL.whitePure, 0.85);

  // Back-rim stadium scoreboard gantry
  box(items, cu - 0.34, cv - ryOut * 0.96, cu + 0.34, cv - ryOut * 0.86, zWall, zWall + 11.5, PAL.charcoal);
  face(items, [cu - 0.30, cv - ryOut * 0.85, zWall + 2.0, cu + 0.30, cv - ryOut * 0.85, zWall + 2.0, cu + 0.30, cv - ryOut * 0.85, zWall + 9.8, cu - 0.30, cv - ryOut * 0.85, zWall + 9.8], '#111827', PAL.neonCyan, 0.7);
  line(items, [cu - 0.22, cv - ryOut * 0.84, zWall + 6.5], [cu - 0.04, cv - ryOut * 0.84, zWall + 6.5], PAL.neonGold, 1.8);
  line(items, [cu + 0.04, cv - ryOut * 0.84, zWall + 6.5], [cu + 0.22, cv - ryOut * 0.84, zWall + 6.5], PAL.crimson, 1.8);

  // 4 towering corner floodlight masts with lattice bracing & glowing lamp halos
  const mastCorners = [
    [cu - 0.98, cv - 0.86],
    [cu + 0.98, cv - 0.86],
    [cu - 0.98, cv + 0.86],
    [cu + 0.98, cv + 0.86],
  ];
  for (const [mu, mv] of mastCorners) {
    const zBase = 16.0;
    const zTop = 58.0;
    line(items, [mu - 0.03, mv, zBase], [mu, mv, zTop], PAL.darkMetal, 1.4);
    line(items, [mu + 0.03, mv, zBase], [mu, mv, zTop], PAL.darkMetal, 1.4);
    line(items, [mu, mv, zBase], [mu, mv, zTop], PAL.concreteLight, 0.8);
    const [hx, hy] = P(mu, mv, zTop);
    items.push({ d: circleD(hx, hy, 7.6), fill: 'rgba(254,249,195,0.22)' });
    items.push({
      d: polyD([[hx - 6.5, hy - 3.8], [hx + 6.5, hy - 3.8], [hx + 5.5, hy + 2.2], [hx - 5.5, hy + 2.2]]),
      fill: PAL.charcoal,
      stroke: PAL.concreteLight,
      w: 0.7,
    });
    for (let b = -1; b <= 1; b++) {
      items.push({ d: circleD(hx + b * 3.4, hy - 1.2, 1.35), fill: PAL.floodlight });
      items.push({ d: circleD(hx + b * 3.4, hy + 0.8, 1.15), fill: PAL.whitePure });
    }
  }
  void r;
}

/* ============================================================================================== *
 * 4. CINEMA PLAZA (culture, 2x1)
 * Vibrant modern multiplex cinema with glowing neon-gold & magenta marquee canopy,
 * arched upper clerestory, movie poster lightboxes, red carpet stanchions & tiled plaza.
 * ============================================================================================== */
function buildCinemaPlaza(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 1, PAL.charcoal, shade(PAL.charcoal, 0.6));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Checkered modern tiled plaza apron & contact shadow
  face(items, [U(0.03), V(0.04), 0.15, U(0.97), V(0.04), 0.15, U(0.97), V(0.96), 0.15, U(0.03), V(0.96), 0.15], PAL.pavingLight);
  for (let i = 0; i < 6; i++) {
    const tu0 = lerp(U(0.06), U(0.94), i / 6);
    const tu1 = lerp(U(0.06), U(0.94), (i + 1) / 6);
    if (i % 2 === 0) {
      face(items, [tu0, V(0.70), 0.22, tu1, V(0.70), 0.22, tu1, V(0.93), 0.22, tu0, V(0.93), 0.22], PAL.pavingDark);
    }
  }
  contactShadow(items, U(0.07), V(0.08), U(0.93), V(0.66), 0.20, 0.04);

  // Red carpet strip & brass velvet-rope stanchions leading to cinema doors
  face(items, [U(0.38), V(0.64), 0.28, U(0.60), V(0.64), 0.28, U(0.60), V(0.95), 0.28, U(0.38), V(0.95), 0.28], PAL.crimson, PAL.gold, 0.7);
  for (const su of [U(0.37), U(0.61)]) {
    line(items, [su, V(0.78), 0.3], [su, V(0.78), 3.4], PAL.gold, 0.9);
    line(items, [su, V(0.92), 0.3], [su, V(0.92), 3.4], PAL.gold, 0.9);
    line(items, [su, V(0.78), 2.8], [su, V(0.92), 2.8], PAL.burgundy, 0.9);
  }

  // Main sleek multiplex auditorium block
  const bodyCol = v % 2 === 0 ? PAL.charcoal : '#323a4d';
  box(items, U(0.07), V(0.08), U(0.93), V(0.66), 0, 26.5, bodyCol);
  // Decorative vertical golden acoustic fins & arched upper Art Deco windows
  for (let i = 0; i < 7; i++) {
    const fu = lerp(U(0.12), U(0.88), i / 6);
    line(items, [fu, V(0.665), 14.5], [fu, V(0.665), 25.5], PAL.gold, 1.1);
  }
  for (const au of [U(0.31), U(0.50), U(0.69)]) {
    archedWindowLeft(items, au, V(0.666), 15.6, 22.2, 0.055, PAL.glassWarm, PAL.gold);
  }
  band(items, U(0.07), V(0.08), U(0.93), V(0.66), 24.4, 25.8, PAL.neonMagenta);
  band(items, U(0.07), V(0.08), U(0.93), V(0.66), 23.2, 24.1, PAL.neonGold);

  // Rooftop projection penthouse & HVAC
  box(items, U(0.22), V(0.16), U(0.76), V(0.52), 26.5, 32.0, PAL.slate);
  band(items, U(0.22), V(0.16), U(0.76), V(0.52), 30.8, 31.8, PAL.neonCyan);

  // Glowing glass lobby doors at center
  face(items, [U(0.38), V(0.666), 0.4, U(0.60), V(0.666), 0.4, U(0.60), V(0.666), 9.4, U(0.38), V(0.666), 9.4], PAL.glowGold, PAL.darkMetal, 0.8);
  line(items, [U(0.49), V(0.668), 0.4], [U(0.49), V(0.668), 9.4], PAL.darkMetal, 0.9);

  // Movie poster lightboxes with glass glint
  const posters = [
    { uA: U(0.11), uB: U(0.21), col1: PAL.neonCyan, col2: PAL.crimson },
    { uA: U(0.24), uB: U(0.34), col1: PAL.saffron, col2: PAL.indigo },
    { uA: U(0.64), uB: U(0.74), col1: PAL.neonMagenta, col2: PAL.neonGold },
    { uA: U(0.77), uB: U(0.87), col1: PAL.teal, col2: PAL.coral },
  ];
  for (const ps of posters) {
    face(items, [ps.uA, V(0.667), 2.0, ps.uB, V(0.667), 2.0, ps.uB, V(0.667), 8.2, ps.uA, V(0.667), 8.2], PAL.whitePure, PAL.darkMetal, 0.6);
    face(items, [ps.uA + 0.012, V(0.670), 2.7, ps.uB - 0.012, V(0.670), 2.7, ps.uB - 0.012, V(0.670), 7.5, ps.uA + 0.012, V(0.670), 7.5], ps.col1);
    face(items, [ps.uA + 0.012, V(0.672), 2.7, ps.uB - 0.012, V(0.672), 2.7, ps.uB - 0.012, V(0.672), 4.8, ps.uA + 0.012, V(0.672), 4.8], ps.col2);
    line(items, [ps.uA + 0.02, V(0.674), 7.0], [ps.uB - 0.02, V(0.674), 5.2], PAL.whitePure, 0.55);
  }

  // Projecting glowing neon-gold & magenta marquee canopy
  box(items, U(0.24), V(0.66), U(0.74), V(0.86), 9.8, 13.8, PAL.charcoal);
  band(items, U(0.24), V(0.66), U(0.74), V(0.86), 12.6, 13.7, PAL.neonMagenta);
  band(items, U(0.24), V(0.66), U(0.74), V(0.86), 10.0, 11.1, PAL.neonGold);
  for (let i = 0; i < 7; i++) {
    const bu = lerp(U(0.27), U(0.71), i / 6);
    const bp = P(bu, V(0.868), 11.8);
    items.push({ d: circleD(bp[0], bp[1], 1.7), fill: 'rgba(254,249,195,0.28)' });
    items.push({ d: circleD(bp[0], bp[1], 1.05), fill: PAL.floodlight });
  }

  // Tall glowing vertical blade sign tower on the left corner
  box(items, U(0.08), V(0.64), U(0.18), V(0.74), 11.0, 38.5, PAL.neonMagenta, { leftK: 0.88, rightK: 1.0, topK: 1.1 });
  for (let b = 0; b < 5; b++) {
    const zb = 14.5 + b * 4.6;
    line(items, [U(0.10), V(0.746), zb], [U(0.16), V(0.746), zb], PAL.neonGold, 2.0);
  }
  void r;
}

/* ============================================================================================== *
 * 5. BOUTIQUE HOTEL (hospitality, 1x1)
 * Charming urban corner boutique hotel with warm sandstone facade, Juliet balconies,
 * striped balcony awnings, glowing lobby canopy & rooftop café terrace.
 * ============================================================================================== */
function buildBoutiqueHotel(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 1, 1, PAL.pavingLight, shade(PAL.paving, 0.72));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  contactShadow(items, U(0.10), V(0.10), U(0.86), V(0.86), 0.14, 0.04);

  // Warm sandstone 4-story corner building
  const wallCol = v % 2 === 0 ? PAL.sandstone : PAL.sandstoneWarm;
  box(items, U(0.10), V(0.10), U(0.86), V(0.86), 0, 4.0, PAL.limestone);
  box(items, U(0.11), V(0.11), U(0.85), V(0.85), 4.0, 34.0, wallCol);
  band(items, U(0.11), V(0.11), U(0.85), V(0.85), 11.0, 12.2, PAL.ivory);
  band(items, U(0.11), V(0.11), U(0.85), V(0.85), 32.5, 34.2, PAL.ivory);

  // Tall sunlit hotel windows with wrought-iron Juliet balconies
  windowGrid(items, U(0.11), V(0.11), U(0.85), V(0.85), 13.0, 31.8, 3, 3, 3, r, {
    litP: 0.42, lit: PAL.glowGold, trim: PAL.ivory, wh: 4.1, ww: 0.11, balcony: true,
  });

  // Charming striped balcony awnings (burgundy/teal & cream) on left and right facades
  const stripeA = v % 2 === 0 ? PAL.burgundy : PAL.teal;
  const stripeB = PAL.ivory;
  for (const floorZ of [18.4, 24.6]) {
    for (let s = 0; s < 5; s++) {
      const au0 = lerp(U(0.16), U(0.80), s / 5);
      const au1 = lerp(U(0.16), U(0.80), (s + 1) / 5);
      face(items, [au0, V(0.85), floorZ + 1.6, au1, V(0.85), floorZ + 1.6, au1, V(0.94), floorZ, au0, V(0.94), floorZ], s % 2 === 0 ? stripeA : stripeB, shade(stripeA, 0.5), 0.45);
    }
    for (let s = 0; s < 5; s++) {
      const av0 = lerp(V(0.16), V(0.80), s / 5);
      const av1 = lerp(V(0.16), V(0.80), (s + 1) / 5);
      face(items, [U(0.85), av0, floorZ + 1.6, U(0.85), av1, floorZ + 1.6, U(0.94), av1, floorZ, U(0.94), av0, floorZ], s % 2 === 0 ? stripeA : stripeB, shade(stripeA, 0.5), 0.45);
    }
  }

  // Glowing ground-floor lobby entrance, brass posts & projecting canopy
  face(items, [U(0.32), V(0.856), 0.6, U(0.66), V(0.856), 0.6, U(0.66), V(0.856), 8.2, U(0.32), V(0.856), 8.2], PAL.glowGold, PAL.bronze, 0.8);
  face(items, [U(0.856), V(0.28), 1.8, U(0.856), V(0.72), 1.8, U(0.856), V(0.72), 8.2, U(0.856), V(0.28), 8.2], PAL.glassWarm, PAL.bronze, 0.75);
  line(items, [U(0.28), V(0.95), 0.2], [U(0.28), V(0.95), 8.5], PAL.gold, 1.1);
  line(items, [U(0.70), V(0.95), 0.2], [U(0.70), V(0.95), 8.5], PAL.gold, 1.1);
  box(items, U(0.26), V(0.85), U(0.72), V(0.97), 8.4, 10.2, stripeA);
  band(items, U(0.26), V(0.85), U(0.72), V(0.97), 8.4, 9.0, PAL.gold);

  // Rooftop café terrace: warm timber deck, parapet walls, parasols & planter greenery
  face(items, [U(0.14), V(0.14), 34.2, U(0.82), V(0.14), 34.2, U(0.82), V(0.82), 34.2, U(0.14), V(0.82), 34.2], PAL.teak, PAL.teakDark, 0.7);
  face(items, [U(0.11), V(0.85), 34.0, U(0.85), V(0.85), 34.0, U(0.85), V(0.85), 36.6, U(0.11), V(0.85), 36.6], shade(wallCol, 0.78), shade(wallCol, 0.48), 0.7);
  face(items, [U(0.85), V(0.11), 34.0, U(0.85), V(0.85), 34.0, U(0.85), V(0.85), 36.6, U(0.85), V(0.11), 36.6], shade(wallCol, 0.90), shade(wallCol, 0.48), 0.7);

  for (const [pu, pv, col] of [[U(0.36), V(0.42), PAL.crimson], [U(0.64), V(0.62), PAL.teal]]) {
    line(items, [pu, pv, 34.3], [pu, pv, 41.0], PAL.darkMetal, 1.1);
    items.push({ d: uvEllipseD(pu, pv, 41.2, 0.14, 0.14, 12), fill: col, stroke: PAL.ivory, w: 0.75 });
    const topP = P(pu, pv, 43.2);
    items.push({ d: circleD(topP[0], topP[1], 1.1), fill: PAL.ivory });
  }
  box(items, U(0.16), V(0.68), U(0.32), V(0.80), 34.2, 36.2, PAL.foliage);
}

/* ============================================================================================== *
 * 6. GRAND HOTEL (hospitality, 2x2)
 * Iconic stepped luxury grand hotel with fluted porte-cochère entrance, setback terraces &
 * Juliet balconies, tall sunlit windows, mansard & glass crown & landscaped courtyard.
 * ============================================================================================== */
function buildGrandHotel(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.pavingLight, shade(PAL.paving, 0.68));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Landscaped front courtyard: lush manicured lawn parterres + circular carriage court
  face(items, [U(0.04), V(0.64), 0.18, U(0.96), V(0.64), 0.18, U(0.96), V(0.96), 0.18, U(0.04), V(0.96), 0.18], PAL.lawn, shade(PAL.lawn, 0.68), 0.65);
  items.push({ d: uvEllipseD(U(0.50), V(0.80), 0.25, 0.44, 0.26, 20), fill: PAL.travertine, stroke: PAL.limestone, w: 0.75 });
  items.push({ d: uvEllipseD(U(0.50), V(0.82), 0.35, 0.16, 0.12, 16), fill: PAL.poolMid, stroke: PAL.ivory, w: 0.9 });
  cyl(items, U(0.50), V(0.82), 0.045, 0.4, 4.2, PAL.ivory, 0.03);
  items.push({ d: uvEllipseD(U(0.50), V(0.82), 4.3, 0.07, 0.055, 12), fill: PAL.poolBright });
  contactShadow(items, U(0.08), V(0.08), U(0.92), V(0.62), 0.20, 0.045);

  const stone = v % 2 === 0 ? PAL.ivory : PAL.travertine;
  const mansard = v % 2 === 0 ? PAL.slate : PAL.copper;

  // Tier 1: Grand luxury lower podium & side wings
  box(items, U(0.08), V(0.08), U(0.92), V(0.62), 0, 5.0, PAL.granite);
  box(items, U(0.10), V(0.10), U(0.90), V(0.60), 5.0, 26.0, stone);
  band(items, U(0.10), V(0.10), U(0.90), V(0.60), 13.2, 14.4, PAL.gold);
  band(items, U(0.10), V(0.10), U(0.90), V(0.60), 24.6, 26.2, PAL.whiteStone);
  windowGrid(items, U(0.10), V(0.10), U(0.90), V(0.60), 6.2, 24.0, 7, 4, 3, r, {
    litP: 0.48, lit: PAL.glowGold, trim: PAL.whiteStone, wh: 4.0, ww: 0.075, balcony: true,
  });
  // Setback terrace balustrade & planters atop Tier 1 wings
  face(items, [U(0.10), V(0.60), 26.2, U(0.90), V(0.60), 26.2, U(0.90), V(0.60), 28.2, U(0.10), V(0.60), 28.2], 'none', PAL.whiteStone, 0.85);
  box(items, U(0.12), V(0.46), U(0.18), V(0.56), 26.2, 28.4, PAL.foliage, { w: 0.5 });
  box(items, U(0.82), V(0.46), U(0.88), V(0.56), 26.2, 28.4, PAL.foliage, { w: 0.5 });

  // Tier 2: Stepped upper hotel tower
  box(items, U(0.20), V(0.16), U(0.80), V(0.54), 26.0, 44.5, stone);
  band(items, U(0.20), V(0.16), U(0.80), V(0.54), 43.0, 44.8, PAL.gold);
  windowGrid(items, U(0.20), V(0.16), U(0.80), V(0.54), 27.6, 42.6, 5, 3, 3, r, {
    litP: 0.52, lit: PAL.glowGold, trim: PAL.whiteStone, wh: 3.8, ww: 0.078, balcony: true,
  });

  // Steep mansard roof with standing seams & gilded cresting
  const mU0 = U(0.19), mU1 = U(0.81), mV0 = V(0.15), mV1 = V(0.55);
  const tU0 = U(0.27), tU1 = U(0.73), tV0 = V(0.22), tV1 = V(0.48);
  const mz0 = 44.5, mz1 = 55.0;
  face(items, [mU0, mV1, mz0, mU1, mV1, mz0, tU1, tV1, mz1, tU0, tV1, mz1], shade(mansard, 0.78), shade(mansard, 0.45), 0.8);
  face(items, [mU1, mV0, mz0, mU1, mV1, mz0, tU1, tV1, mz1, tU1, tV0, mz1], shade(mansard, 0.94), shade(mansard, 0.45), 0.8);
  face(items, [tU0, tV0, mz1, tU1, tV0, mz1, tU1, tV1, mz1, tU0, tV1, mz1], shade(mansard, 1.08), PAL.gold, 0.9);
  for (let s = 1; s <= 4; s++) {
    const f = s / 5;
    line(items, [lerp(mU0, mU1, f), mV1, mz0], [lerp(tU0, tU1, f), tV1, mz1], shade(mansard, 1.12), 0.55);
  }
  for (let d = 0; d < 3; d++) {
    const du = lerp(U(0.32), U(0.68), d / 2);
    face(items, [du - 0.03, V(0.525), 46.8, du + 0.03, V(0.525), 46.8, du + 0.03, V(0.525), 51.6, du - 0.03, V(0.525), 51.6], PAL.glowGold, PAL.whiteStone, 0.7);
  }

  // Luminous faceted glass crown conservatory & gilded spire
  box(items, U(0.36), V(0.27), U(0.64), V(0.43), 55.0, 62.5, PAL.glassBright, {
    leftK: 0.86, rightK: 1.0, topK: 1.12, edge: PAL.gold, w: 0.8,
  });
  for (let m = 1; m <= 3; m++) {
    const mu = lerp(U(0.36), U(0.64), m / 4);
    line(items, [mu, V(0.433), 55.0], [mu, V(0.433), 62.5], PAL.gold, 0.6);
  }
  const apex = P(U(0.50), V(0.35), 71.0);
  items.push({ d: polyD([P(U(0.36), V(0.43), 62.5), P(U(0.64), V(0.43), 62.5), apex]), fill: PAL.glassSky, stroke: PAL.gold, w: 0.75 });
  items.push({ d: polyD([P(U(0.64), V(0.27), 62.5), P(U(0.64), V(0.43), 62.5), apex]), fill: PAL.glassBright, stroke: PAL.gold, w: 0.75 });
  line(items, [U(0.50), V(0.35), 71.0], [U(0.50), V(0.35), 76.5], PAL.gold, 1.4);

  // Gold-lit porte-cochère entrance canopy & fluted classical columns
  box(items, U(0.36), V(0.60), U(0.64), V(0.74), 9.6, 12.6, stone);
  band(items, U(0.36), V(0.60), U(0.64), V(0.74), 9.6, 10.6, PAL.gold);
  face(items, [U(0.40), V(0.605), 0.6, U(0.60), V(0.605), 0.6, U(0.60), V(0.605), 9.4, U(0.40), V(0.605), 9.4], PAL.glowGold, PAL.goldRich, 0.8);
  for (const cu of [U(0.38), U(0.62)]) {
    classicalColumn(items, cu, V(0.72), 0.3, 9.6, 0.026, PAL.whiteStone);
  }
  face(items, [U(0.45), V(0.60), 0.3, U(0.55), V(0.60), 0.3, U(0.55), V(0.73), 0.3, U(0.45), V(0.73), 0.3], PAL.crimson);

  // Sculpted courtyard trees & warm bollard lamps
  for (const lu of [U(0.24), U(0.76)]) {
    line(items, [lu, V(0.86), 0.2], [lu, V(0.86), 5.8], PAL.darkMetal, 1.1);
    const gp = P(lu, V(0.86), 6.2);
    items.push({ d: circleD(gp[0], gp[1], 1.5), fill: PAL.glowGold, stroke: PAL.goldRich, w: 0.45 });
  }
  isoTree(items, U(0.11), V(0.84), 0.2, 0.9, PAL.foliage);
  isoTree(items, U(0.89), V(0.84), 0.2, 0.9, PAL.foliage);
}

/* ============================================================================================== *
 * 7. NIGHT MARKET (hospitality, 2x1)
 * Bustling glowing street-food night market with colorful stall canopies,
 * strings of warm red-and-gold paper lanterns, ornate pailou gate & stone walkway.
 * ============================================================================================== */
function buildNightMarket(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 1, PAL.flagstone, shade(PAL.flagstone, 0.65));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  // Central wet-sheen stone walkway with paving joints & warm lantern-glow puddles
  face(items, [U(0.03), V(0.34), 0.18, U(0.97), V(0.34), 0.18, U(0.97), V(0.68), 0.18, U(0.03), V(0.68), 0.18], '#5e636d', '#3e424a', 0.7);
  for (let i = 1; i <= 7; i++) {
    const tu = lerp(U(0.08), U(0.92), i / 8);
    line(items, [tu, V(0.35), 0.20], [tu, V(0.67), 0.20], '#4d525c', 0.5);
  }
  for (let i = 0; i < 6; i++) {
    const gu = lerp(U(0.14), U(0.86), i / 5);
    items.push({ d: uvEllipseD(gu, V(0.51), 0.25, 0.10, 0.06, 12), fill: 'rgba(253,224,138,0.22)' });
  }

  // Back row of 3 colorful street-food stalls
  const backStalls = [
    { uA: U(0.14), uB: U(0.38), canopy: PAL.crimson, accent: PAL.saffron },
    { uA: U(0.41), uB: U(0.65), canopy: PAL.teal, accent: PAL.glowGold },
    { uA: U(0.68), uB: U(0.92), canopy: PAL.saffron, accent: PAL.crimson },
  ];
  for (const st of backStalls) {
    box(items, st.uA + 0.02, V(0.08), st.uB - 0.02, V(0.30), 0.2, 5.4, PAL.teak);
    face(items, [st.uA + 0.04, V(0.304), 5.4, st.uB - 0.04, V(0.304), 5.4, st.uB - 0.04, V(0.304), 11.2, st.uA + 0.04, V(0.304), 11.2], PAL.glowGold, PAL.teakDark, 0.6);
    line(items, [st.uA + 0.03, V(0.31), 0.2], [st.uA + 0.03, V(0.31), 12.2], PAL.teakDark, 1.2);
    line(items, [st.uB - 0.03, V(0.31), 0.2], [st.uB - 0.03, V(0.31), 12.2], PAL.teakDark, 1.2);
    // Hanging glowing menu placard
    const midU = (st.uA + st.uB) * 0.5;
    face(items, [midU - 0.045, V(0.312), 8.2, midU + 0.045, V(0.312), 8.2, midU + 0.045, V(0.312), 10.6, midU - 0.045, V(0.312), 10.6], PAL.whitePure, st.canopy, 0.55);
    face(items, [st.uA, V(0.06), 14.5, st.uB, V(0.06), 14.5, st.uB, V(0.35), 11.4, st.uA, V(0.35), 11.4], st.canopy, shade(st.canopy, 0.45), 0.75);
    const muA = lerp(st.uA, st.uB, 0.34);
    const muB = lerp(st.uA, st.uB, 0.66);
    face(items, [muA, V(0.065), 14.55, muB, V(0.065), 14.55, muB, V(0.345), 11.45, muA, V(0.345), 11.45], st.accent);
  }

  // Front row of 2 lively food stalls
  const frontStalls = [
    { uA: U(0.24), uB: U(0.52), canopy: v % 2 === 0 ? PAL.coral : PAL.indigo, accent: PAL.glowGold },
    { uA: U(0.58), uB: U(0.86), canopy: v % 2 === 0 ? PAL.indigo : PAL.crimson, accent: PAL.neonGold },
  ];
  for (const st of frontStalls) {
    box(items, st.uA + 0.02, V(0.70), st.uB - 0.02, V(0.92), 0.2, 5.2, PAL.teakDark);
    face(items, [st.uA + 0.04, V(0.924), 5.2, st.uB - 0.04, V(0.924), 5.2, st.uB - 0.04, V(0.924), 10.6, st.uA + 0.04, V(0.924), 10.6], PAL.glassWarm, PAL.teakDark, 0.6);
    line(items, [st.uA + 0.03, V(0.92), 0.2], [st.uA + 0.03, V(0.92), 11.6], PAL.teakDark, 1.2);
    line(items, [st.uB - 0.03, V(0.92), 0.2], [st.uB - 0.03, V(0.92), 11.6], PAL.teakDark, 1.2);
    face(items, [st.uA, V(0.67), 13.8, st.uB, V(0.67), 13.8, st.uB, V(0.95), 11.0, st.uA, V(0.95), 11.0], st.canopy, shade(st.canopy, 0.45), 0.75);
    const muA = lerp(st.uA, st.uB, 0.36);
    const muB = lerp(st.uA, st.uB, 0.64);
    face(items, [muA, V(0.675), 13.85, muB, V(0.675), 13.85, muB, V(0.945), 11.05, muA, V(0.945), 11.05], st.accent);
  }

  // Traditional double-eave lacquered crimson & gold entrance archway gate
  line(items, [U(0.08), V(0.30), 0.2], [U(0.08), V(0.30), 21.5], PAL.crimson, 2.5);
  line(items, [U(0.08), V(0.72), 0.2], [U(0.08), V(0.72), 21.5], PAL.crimson, 2.5);
  box(items, U(0.05), V(0.24), U(0.11), V(0.78), 19.5, 22.8, PAL.crimson);
  band(items, U(0.05), V(0.24), U(0.11), V(0.78), 20.6, 21.8, PAL.gold);
  box(items, U(0.06), V(0.34), U(0.10), V(0.68), 22.8, 25.0, PAL.gold);

  // Overhead zig-zagging strings of warm red-and-gold paper lanterns with tassels
  const lanternStrings = [
    [[U(0.12), V(0.30), 17.5], [U(0.36), V(0.72), 17.0]],
    [[U(0.36), V(0.72), 17.0], [U(0.62), V(0.30), 17.5]],
    [[U(0.62), V(0.30), 17.5], [U(0.88), V(0.72), 17.0]],
  ];
  let lanternIdx = 0;
  for (const [a, b] of lanternStrings) {
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const sag = Math.sin(t * Math.PI) * 2.2;
      pts.push(P(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t) - sag));
    }
    items.push({ d: openPolyD(pts), stroke: PAL.darkMetal, w: 0.75 });
    for (let k = 1; k <= 4; k++) {
      const t = k / 5;
      const sag = Math.sin(t * Math.PI) * 2.2;
      const lu = lerp(a[0], b[0], t), lv = lerp(a[1], b[1], t), lz = lerp(a[2], b[2], t) - sag - 1.4;
      const lp = P(lu, lv, lz);
      const isRed = lanternIdx++ % 2 === 0;
      items.push({ d: circleD(lp[0], lp[1], 2.7), fill: isRed ? 'rgba(239,68,68,0.28)' : 'rgba(251,191,36,0.32)' });
      items.push({ d: circleD(lp[0], lp[1], 1.7), fill: isRed ? PAL.crimson : PAL.neonGold, stroke: PAL.goldRich, w: 0.45 });
      line(items, [lu, lv, lz - 1.6], [lu, lv, lz - 3.0], PAL.gold, 0.55);
    }
  }
  void r;
}

/* ============================================================================================== *
 * 8. RESORT & SPA (hospitality, 2x2)
 * Tranquil luxury courtyard resort with sparkling turquoise swimming pool, chrome pool ladder,
 * white poolside cabanas, warm timber pavilions & lush palm trees.
 * ============================================================================================== */
function buildResortSpa(items, v, r) {
  const { u0, u1, v0, v1 } = groundPlot(items, 2, 2, PAL.sandstoneWarm, shade(PAL.sandstone, 0.72));
  const U = (t) => lerp(u0, u1, t);
  const V = (t) => lerp(v0, v1, t);

  face(items, [U(0.03), V(0.03), 0.15, U(0.97), V(0.03), 0.15, U(0.97), V(0.97), 0.15, U(0.03), V(0.97), 0.15], PAL.lawn);
  face(items, [U(0.08), V(0.08), 0.25, U(0.92), V(0.08), 0.25, U(0.92), V(0.92), 0.25, U(0.08), V(0.92), 0.25], PAL.travertine, PAL.whiteStone, 0.8);
  for (let i = 1; i <= 4; i++) {
    const t = lerp(0.12, 0.88, i / 5);
    line(items, [U(t), V(0.10), 0.27], [U(t), V(0.90), 0.27], shade(PAL.travertine, 0.90), 0.5);
  }
  contactShadow(items, U(0.10), V(0.10), U(0.56), V(0.40), 0.28, 0.04);
  contactShadow(items, U(0.62), V(0.12), U(0.90), V(0.44), 0.28, 0.035);

  // Sparkling turquoise swimming pool with crisp white coping & chrome ladder
  const pu0 = U(0.28), pu1 = U(0.76), pv0 = V(0.46), pv1 = V(0.84);
  face(items, [pu0 - 0.03, pv0 - 0.03, 0.32, pu1 + 0.03, pv0 - 0.03, 0.32, pu1 + 0.03, pv1 + 0.03, 0.32, pu0 - 0.03, pv1 + 0.03, 0.32], PAL.whiteStone, shade(PAL.travertine, 0.72), 0.7);
  face(items, [pu0, pv0, 0.38, pu1, pv0, 0.38, pu1, pv1, 0.38, pu0, pv1, 0.38], PAL.poolDeep);
  face(items, [pu0 + 0.04, pv0 + 0.04, 0.42, pu1 - 0.03, pv0 + 0.04, 0.42, pu1 - 0.03, pv1 - 0.03, 0.42, pu0 + 0.04, pv1 - 0.03, 0.42], PAL.poolMid);
  face(items, [pu0 + 0.10, pv0 + 0.08, 0.46, pu1 - 0.10, pv0 + 0.08, 0.46, pu1 - 0.14, pv1 - 0.10, 0.46, pu0 + 0.08, pv1 - 0.10, 0.46], PAL.poolBright);
  line(items, [pu0 + 0.12, pv0 + 0.14, 0.52], [pu0 + 0.30, pv0 + 0.14, 0.52], PAL.whitePure, 0.85);
  line(items, [pu0 + 0.22, pv0 + 0.26, 0.52], [pu1 - 0.10, pv0 + 0.26, 0.52], PAL.whitePure, 0.85);
  // Chrome pool handrail ladder
  line(items, [pu0 + 0.04, pv0 + 0.02, 0.5], [pu0 + 0.04, pv0 + 0.02, 2.8], PAL.whitePure, 0.85);
  line(items, [pu0 + 0.10, pv0 + 0.02, 0.5], [pu0 + 0.10, pv0 + 0.02, 2.8], PAL.whitePure, 0.85);

  // Back-left warm timber spa pavilion with stone plinth & overhanging hipped roof
  box(items, U(0.09), V(0.09), U(0.57), V(0.41), 0.25, 1.8, PAL.limestone, { w: 0.6 });
  box(items, U(0.10), V(0.10), U(0.56), V(0.40), 1.8, 13.5, PAL.teak);
  face(items, [U(0.14), V(0.404), 2.0, U(0.52), V(0.404), 2.0, U(0.52), V(0.404), 11.2, U(0.14), V(0.404), 11.2], PAL.glassWarm, PAL.teakDark, 0.75);
  line(items, [U(0.18), V(0.406), 10.2], [U(0.32), V(0.406), 3.4], PAL.whitePure, 0.8);
  for (let i = 1; i <= 3; i++) {
    const mu = lerp(U(0.14), U(0.52), i / 4);
    line(items, [mu, V(0.408), 2.0], [mu, V(0.408), 11.2], PAL.teakDark, 0.85);
  }
  const r1U0 = U(0.06), r1U1 = U(0.60), r1V0 = V(0.06), r1V1 = V(0.44);
  const r1RidgeL = P(U(0.20), V(0.25), 22.5);
  const r1RidgeR = P(U(0.46), V(0.25), 22.5);
  const roofCol = v % 2 === 0 ? PAL.teakDark : '#5c3c28';
  items.push({ d: polyD([P(r1U0, r1V1, 13.2), P(r1U1, r1V1, 13.2), r1RidgeR, r1RidgeL]), fill: shade(roofCol, 0.86), stroke: shade(roofCol, 0.45), w: 0.8 });
  items.push({ d: polyD([P(r1U1, r1V0, 13.2), P(r1U1, r1V1, 13.2), r1RidgeR]), fill: shade(roofCol, 1.04), stroke: shade(roofCol, 0.45), w: 0.8 });
  items.push({ d: polyD([P(r1U0, r1V0, 13.2), P(r1U1, r1V0, 13.2), r1RidgeR, r1RidgeL]), fill: shade(roofCol, 1.16), stroke: shade(roofCol, 0.45), w: 0.8 });

  // Back-right guest-suite timber pavilion
  box(items, U(0.61), V(0.11), U(0.91), V(0.45), 0.25, 1.6, PAL.limestone, { w: 0.6 });
  box(items, U(0.62), V(0.12), U(0.90), V(0.44), 1.6, 12.2, PAL.teak);
  face(items, [U(0.66), V(0.444), 1.8, U(0.86), V(0.444), 1.8, U(0.86), V(0.444), 10.0, U(0.66), V(0.444), 10.0], PAL.glowGold, PAL.teakDark, 0.7);
  const r2Apex = P(U(0.76), V(0.28), 20.5);
  items.push({ d: polyD([P(U(0.58), V(0.47), 12.0), P(U(0.93), V(0.47), 12.0), r2Apex]), fill: shade(roofCol, 0.84), stroke: shade(roofCol, 0.45), w: 0.8 });
  items.push({ d: polyD([P(U(0.93), V(0.09), 12.0), P(U(0.93), V(0.47), 12.0), r2Apex]), fill: shade(roofCol, 1.04), stroke: shade(roofCol, 0.45), w: 0.8 });
  items.push({ d: polyD([P(U(0.58), V(0.09), 12.0), P(U(0.93), V(0.09), 12.0), r2Apex]), fill: shade(roofCol, 1.18), stroke: shade(roofCol, 0.45), w: 0.8 });

  // 2 breezy white poolside cabanas with draped linen canopies & turquoise loungers
  const cabanas = [
    { uA: U(0.11), uB: U(0.24), vA: V(0.54), vB: V(0.70) },
    { uA: U(0.79), uB: U(0.91), vA: V(0.56), vB: V(0.72) },
  ];
  for (const cb of cabanas) {
    box(items, cb.uA + 0.02, cb.vA + 0.02, cb.uB - 0.02, cb.vB - 0.02, 0.3, 2.0, PAL.poolBright, { w: 0.55 });
    for (const [cu, cv] of [[cb.uA, cb.vA], [cb.uB, cb.vA], [cb.uA, cb.vB], [cb.uB, cb.vB]]) {
      line(items, [cu, cv, 0.3], [cu, cv, 8.8], PAL.teak, 1.1);
    }
    // Draped corner linen curtains
    face(items, [cb.uA, cb.vB, 3.0, cb.uA + 0.03, cb.vB, 3.0, cb.uA + 0.03, cb.vB, 8.6, cb.uA, cb.vB, 8.6], PAL.whitePure);
    face(items, [cb.uB - 0.03, cb.vB, 3.0, cb.uB, cb.vB, 3.0, cb.uB, cb.vB, 8.6, cb.uB - 0.03, cb.vB, 8.6], PAL.whitePure);
    const cApex = P((cb.uA + cb.uB) / 2, (cb.vA + cb.vB) / 2, 11.4);
    items.push({ d: polyD([P(cb.uA, cb.vB, 8.6), P(cb.uB, cb.vB, 8.6), cApex]), fill: shade(PAL.whitePure, 0.90), stroke: PAL.limestone, w: 0.65 });
    items.push({ d: polyD([P(cb.uB, cb.vA, 8.6), P(cb.uB, cb.vB, 8.6), cApex]), fill: PAL.whitePure, stroke: PAL.limestone, w: 0.65 });
    items.push({ d: polyD([P(cb.uA, cb.vA, 8.6), P(cb.uB, cb.vA, 8.6), cApex]), fill: PAL.whitePure, stroke: PAL.limestone, w: 0.65 });
  }

  // Lush tropical palm trees framing the resort courtyard
  palmTree(items, U(0.08), V(0.86), 0.25, 0.96, 0.05, -0.04);
  palmTree(items, U(0.90), V(0.86), 0.25, 0.92, -0.04, -0.04);
  palmTree(items, U(0.58), V(0.10), 0.25, 0.88, 0.03, 0.03);
  palmTree(items, U(0.92), V(0.12), 0.25, 0.85, -0.03, 0.02);
  void r;
}

/** Map of building ID -> scene builder function. */
const BUILDERS = {
  art_museum: buildArtMuseum,
  concert_hall: buildConcertHall,
  stadium: buildStadium,
  cinema_plaza: buildCinemaPlaza,
  boutique_hotel: buildBoutiqueHotel,
  grand_hotel: buildGrandHotel,
  night_market: buildNightMarket,
  resort_spa: buildResortSpa,
};

/* ============================================================================================== *
 * Public Scene, SVG Export, Drawing & Sprite Cache API
 * ============================================================================================== */

/**
 * Build the deterministic isometric SVG scene for a Culture & Sports or Hospitality building.
 * @param {string} id one of CULTURE_HOSPITALITY_IDS
 * @param {number} [variant=0] deterministic variant seed (0..7)
 * @returns {{id:string,name:string,category:string,w:number,h:number,ax:number,ay:number,items:object[],paths:object[]}|null}
 */
export function cultureHospitalitySvgScene(id, variant = 0) {
  const fn = BUILDERS[id];
  const meta = CULTURE_HOSPITALITY_META[id];
  if (!fn || !meta) return null;
  const fw = meta.w;
  const fh = meta.h;
  const v = Math.abs(variant | 0) % 8;
  const idx = CULTURE_HOSPITALITY_IDS.indexOf(id);
  const r = texRng(5200 + idx * 149 + v * 31);
  const items = [];
  fn(items, v, r);
  const w = (fw + fh) * HALF_W;
  const h = (fw + fh) * HALF_H + TALL;
  const ax = fw * HALF_W;
  const ay = (fw + fh - 1) * HALF_H + TALL;
  return {
    id: meta.id,
    name: meta.name,
    category: meta.category,
    w,
    h,
    ax,
    ay,
    items,
    paths: items,
  };
}

/**
 * Render a Culture & Sports or Hospitality building into a standalone zero-raster SVG string.
 * Returns `''` for unknown IDs or invalid input.
 * @param {string|object|null} id building ID (or scene object)
 * @param {number} [variant=0]
 * @returns {string}
 */
export function cultureHospitalitySvgString(id, variant = 0) {
  const scene = typeof id === 'string' ? cultureHospitalitySvgScene(id, variant) : id;
  if (!scene || !Array.isArray(scene.items)) return '';
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round" stroke-linecap="round"`
      : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D + canvas backend is available. */
function svgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/**
 * Draw a building scene onto a sprite 2D context (origin = anchor) using synchronous Path2D.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}|null} scene
 * @returns {boolean}
 */
function drawScene(ctx, scene) {
  if (!svgReady() || !scene) return false;
  const paths = new Map();
  let lastM = null;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const it of scene.items) {
    if (it.m !== lastM) {
      ctx.restore();
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (it.m) ctx.transform(it.m[0], it.m[1], it.m[2], it.m[3], it.m[4], it.m[5]);
      lastM = it.m;
    }
    let p = paths.get(it.d);
    if (!p) {
      p = new Path2D(it.d);
      paths.set(it.d, p);
    }
    if (it.fill && it.fill !== 'none') {
      ctx.fillStyle = it.fill;
      ctx.fill(p);
    }
    if (it.stroke) {
      ctx.strokeStyle = it.stroke;
      ctx.lineWidth = it.w || 1;
      ctx.stroke(p);
    }
  }
  ctx.restore();
  return true;
}

/** Sprite cache keyed by "id|variant". */
const sprites = new Map();

/**
 * Build or fetch the cached synchronous vector sprite for a Culture/Hospitality building.
 * Returns null when Path2D/document is unavailable or id is unknown.
 * @param {string} id
 * @param {number} [variant=0]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function getCultureHospitalitySprite(id, variant = 0) {
  if (!svgReady() || !BUILDERS[id]) return null;
  const v = Math.abs(variant | 0) % 8;
  const key = `${id}|${v}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = cultureHospitalitySvgScene(id, v);
    if (!scene) return null;
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the cached Culture/Hospitality building sprites. */
export function clearCultureHospitalitySprites() {
  sprites.clear();
}

// Keep TILE_W / TILE_H referenced to confirm isometric grid alignment (64x32).
export const ISO_TILE_SIZE = Object.freeze({ w: TILE_W, h: TILE_H });
