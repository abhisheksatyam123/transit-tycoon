/**
 * SVG-authored industry art (render-only). Every industry tile is described as a small SVG scene in
 * sprite space (origin = tile centre, y up = negative) and rasterised synchronously with `new Path2D(d)`
 * into a sprite canvas (`sprites/canvas.js` makeSprite) — the same approach as svg/roadSvg.js,
 * svg/buildingSvg.js and svg/treeSvg.js: no <img> decoding, no per-frame path building.
 *
 * Design: multi-tile industries keep the classic footprint, anchor and per-tile piece layout
 * (sprites/industries.js LAYOUT: a tile's local offset (dx,dy) picks a piece from the type's layout, so
 * the tiles still depth-sort individually). Each piece is a crisp, architecturally detailed isometric
 * silhouette — lattice headframes + truss conveyors + spoil heaps for mines, ribbed hyperbolic cooling
 * towers + collared brick chimneys for power stations, glazed northlight sawtooth roofs + stepped annex
 * wings for factories, catwalked cracking columns + dome tanks + tripod flares for refineries, detailed
 * nodding donkeys for oil wells, timber barns + dome silos for farms, hot-blast furnaces for steel mills
 * — drawn with cohesive 3-face isometric shading (lit top, mid right, dark left), subtle 0.45–0.6px
 * ink outlines, recessed multi-pane windows with glint highlights, and grounded base slabs + contact shadows.
 *
 * Style switch mirrors roads/houses/trees: `industryStyle()` (getter) / `setIndustryStyle('vector'|'classic')`,
 * persisted in localStorage key `tt.industryStyle`, default 'vector'. Note the getter takes no arguments:
 * the older `industryStyle(typeId)` in sprites/industries.js is the type-id -> classic-style normaliser.
 * Without Path2D (bun tests), in classic mode, or for a type that is not covered (toyland) the vector
 * sprite call returns null and the caller falls back to the existing pack / procedural renderer.
 * Smoke emitters are unchanged: the classic piece names are returned so renderer.js SMOKE still works.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, texRng } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';
import { periodThemeActive } from '../../periodTheme.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.industryStyle';
/** Tallest sprite needed (chimney/flare tops fit inside). */
export const TALL = 122;

/** SVG coordinate rounding. */
const f1 = (n) => Math.round(n * 10) / 10;
/** Clamp coordinate to tile interior so shadows never bleed outside the sprite bounds. */
const clampTile = (n) => Math.max(-0.49, Math.min(0.49, n));

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) { return [(u - v) * HALF_W, (u + v) * HALF_H - z]; }

/** Path data for a closed polygon given as [x,y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Path data for a polygon in tile space (flat [u,v,z, ...]). */
function tileD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** A filled face with a crisp subtle ink outline (item shape used by drawIndustryScene / industrySceneSvg). */
function face(items, flat, fill, outline = null, w = 0.52) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** A stroked tile-space line (legs, braces, wires, ribs). */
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

/** Face matrices (sprite px): left face (v = v1) and right face (u = u1), local x in tile units, y in px. */
function faceMats(u0, v0, u1, v1) {
  return {
    left: [HALF_W, HALF_H, 0, -1, (u0 - v1) * HALF_W, (u0 + v1) * HALF_H],
    right: [-HALF_W, HALF_H, 0, -1, (u1 - v0) * HALF_W, (u1 + v0) * HALF_H],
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

/** Ellipse path in a plane of constant v (u-z plane; wheels, log ends). */
function uEllipseD(u, v, z, ru, rz, n = 20) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u + ru * Math.cos(t), v, z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Log end ellipse in a plane of constant u (v-z). */
function vEllipseD(u, v, z, rv, rz, n = 16) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push(P(u, v + rv * Math.cos(t), z + rz * Math.sin(t)));
  }
  return polyD(pts);
}

/** Circle drawn in the u-z plane, radius in sprite px (wheels, flames, blades). */
function discD(u, v, z, r) {
  return uEllipseD(u, v, z, r / HALF_W, r);
}

/** Soft grounded contact shadow under a rectangular footprint (cast slightly down-left from top-right sun). */
function contactShadow(items, u0, v0, u1, v1, z = 0.08, ox = -0.04, oy = 0.05) {
  const su0 = clampTile(u0 + ox), su1 = clampTile(u1 + Math.max(0, ox) + 0.02);
  const sv0 = clampTile(v0 + Math.min(0, oy)), sv1 = clampTile(v1 + oy);
  face(items, [su0, sv0, z, su1, sv0, z, su1, sv1, z, su0, sv1, z], 'rgba(18,24,33,0.22)');
}

/** Soft elliptical contact shadow under cylindrical towers, silos, and stacks. */
function cylShadow(items, u, v, r, z = 0.08) {
  items.push({ d: uvEllipseD(clampTile(u - r * 0.14), clampTile(v + r * 0.16), z, r * 1.12, r * 1.04), fill: 'rgba(18,24,33,0.22)' });
}

/** Grounded concrete base slab / foundation plinth with expansion joints & gravel/oil weathering. */
function slab(items, u0, v0, u1, v1, h = 1.2, color = '#9a9488') {
  contactShadow(items, u0, v0, u1, v1, 0.06, -0.035, 0.04);
  const e = shade(color, 0.45);
  face(items, [u0, v1, 0.05, u1, v1, 0.05, u1, v1, h, u0, v1, h], shade(color, 0.72), e, 0.45);
  face(items, [u1, v0, 0.05, u1, v1, 0.05, u1, v1, h, u1, v0, h], shade(color, 0.88), e, 0.45);
  face(items, [u0, v0, h, u1, v0, h, u1, v1, h, u0, v1, h], shade(color, 1.08), e, 0.45);
  if ((u1 - u0) >= 0.35 && (v1 - v0) >= 0.35) {
    const jCol = shade(color, 0.82);
    line(items, [(u0 + u1) * 0.5, v0 + 0.03, h + 0.04], [(u0 + u1) * 0.5, v1 - 0.03, h + 0.04], jCol, 0.38);
    line(items, [u0 + 0.03, (v0 + v1) * 0.5, h + 0.04], [u1 - 0.03, (v0 + v1) * 0.5, h + 0.04], jCol, 0.38);
    items.push({ d: uvEllipseD(u0 + (u1 - u0) * 0.28, v0 + (v1 - v0) * 0.72, h + 0.04, 0.05, 0.035, 8), fill: 'rgba(32,28,24,0.12)' });
  }
}

/**
 * Axis-aligned isometric box with cohesive 3-face lighting (left dark, right mid, top light),
 * crisp subtle outlines (0.48–0.55px), and optional architectural detailing (plinth, corrugated ribbing,
 * masonry courses, or recessed parapet roof deck).
 */
function box(items, u0, v0, u1, v1, z0, z1, color, opts = null) {
  const o = opts || {};
  const e = shade(color, 0.38);
  const w = o.w ?? 0.52;
  if (o.shadow !== false && z0 <= 0.3) contactShadow(items, u0, v0, u1, v1, Math.max(0.06, z0), -0.035, 0.04);
  // Left face (+v, shaded)
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.72), e, w);
  // Right face (+u, mid-lit)
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.90), e, w);
  // Top face (lit)
  const topFill = o.top || shade(color, 1.14);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], topFill, e, w);

  // Darker concrete foundation skirt at bottom of wall
  if (o.plinth && z1 - z0 > 5) {
    const ph = Math.min(2.2, (z1 - z0) * 0.16);
    const pc = shade(color, 0.58);
    face(items, [u0, v1 + 0.001, z0, u1, v1 + 0.001, z0, u1, v1 + 0.001, z0 + ph, u0, v1 + 0.001, z0 + ph], shade(pc, 0.85), e, 0.38);
    face(items, [u1 + 0.001, v0, z0, u1 + 0.001, v1, z0, u1 + 0.001, v1, z0 + ph, u1 + 0.001, v0, z0 + ph], pc, e, 0.38);
  }
  // Vertical corrugated steel ribbing
  if (o.corrugated && z1 - z0 > 4) {
    const step = o.ribStep || 0.075;
    for (let u = u0 + step; u < u1 - 0.02; u += step) {
      line(items, [u, v1 + 0.002, z0 + 0.5], [u, v1 + 0.002, z1 - 0.5], shade(color, 0.54), 0.38);
    }
    for (let v = v0 + step; v < v1 - 0.02; v += step) {
      line(items, [u1 + 0.002, v, z0 + 0.5], [u1 + 0.002, v, z1 - 0.5], shade(color, 0.68), 0.38);
    }
  }
  // Horizontal brick / concrete panel courses
  if (o.courses && z1 - z0 > 6) {
    const step = o.courseStep || 4.0;
    for (let z = z0 + step; z < z1 - 1.5; z += step) {
      line(items, [u0 + 0.005, v1 + 0.002, z], [u1 - 0.005, v1 + 0.002, z], shade(color, 0.56), 0.35);
      line(items, [u1 + 0.002, v0 + 0.005, z], [u1 + 0.002, v1 - 0.005, z], shade(color, 0.72), 0.35);
    }
  }
  // Subtle recessed gravel/tar parapet roof deck with bright coping rim
  if (o.parapet && (u1 - u0) > 0.14 && (v1 - v0) > 0.14) {
    const ins = 0.032;
    const deckCol = o.deck || shade(color, 0.84);
    face(items, [u0 + ins, v0 + ins, z1 + 0.05, u1 - ins, v0 + ins, z1 + 0.05, u1 - ins, v1 - ins, z1 + 0.05, u0 + ins, v1 - ins, z1 + 0.05], deckCol, shade(color, 0.52), 0.42);
  }
}

/**
 * Pitched gable roof with standing-seam ribs, crisp ridge cap beam, and eave trim.
 * @param {'u'|'v'} ridge ridge line axis
 */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color, opts = null) {
  const o = opts || {};
  const e = shade(color, 0.34);
  const w = o.w ?? 0.52;
  const ribs = o.ribs !== false;
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    // Back slope, sunlit gable end, front visible slope
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 1.04), e, w);
    face(items, [u1, v0, z, u1, vm, z + rh, u1, v1, z], shade(color, 0.82), e, w);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.72), e, w);
    // Standing-seam roof ribbing on front slope
    if (ribs && (u1 - u0) > 0.18) {
      const n = Math.max(2, Math.floor((u1 - u0) / 0.11));
      for (let i = 1; i < n; i++) {
        const u = u0 + (u1 - u0) * (i / n);
        line(items, [u, v1, z + 0.2], [u, vm, z + rh - 0.1], shade(color, 0.52), 0.36);
      }
    }
    // Crisp ridge cap & eave trim
    line(items, [u0, vm, z + rh], [u1, vm, z + rh], shade(color, 1.24), 0.9);
    line(items, [u0, v1, z], [u1, v1, z], shade(color, 0.42), 0.65);
    // Optional gable-end louver vent
    if (o.vent && rh >= 6) {
      face(items, [u1 + 0.002, vm - 0.04, z + rh * 0.38, u1 + 0.002, vm + 0.04, z + rh * 0.38, u1 + 0.002, vm + 0.04, z + rh * 0.68, u1 + 0.002, vm - 0.04, z + rh * 0.68], '#2a343d', shade(color, 0.4), 0.4);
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
    line(items, [u1, v0, z], [u1, v1, z], shade(color, 0.45), 0.65);
  }
}

/**
 * Raised clerestory roof ventilation monitor along a hall ridge.
 */
function roofMonitor(items, u0, v0, u1, v1, z, h, wallColor, roofColor = PAL.slate, glass = '#9fc5d6') {
  box(items, u0, v0, u1, v1, z, z + h, wallColor, { shadow: false, w: 0.45 });
  // Clerestory glazing band on both visible faces
  face(items, [u0 + 0.02, v1 + 0.002, z + h * 0.22, u1 - 0.02, v1 + 0.002, z + h * 0.22, u1 - 0.02, v1 + 0.002, z + h * 0.78, u0 + 0.02, v1 + 0.002, z + h * 0.78], shade(glass, 0.78), '#2c3d4c', 0.38);
  face(items, [u1 + 0.002, v0 + 0.02, z + h * 0.22, u1 + 0.002, v1 - 0.02, z + h * 0.22, u1 + 0.002, v1 - 0.02, z + h * 0.78, u1 + 0.002, v0 + 0.02, z + h * 0.78], glass, '#2c3d4c', 0.38);
  const cols = Math.max(2, Math.floor((u1 - u0) / 0.11));
  for (let i = 1; i < cols; i++) {
    const u = u0 + (u1 - u0) * (i / cols);
    line(items, [u, v1 + 0.003, z + h * 0.22], [u, v1 + 0.003, z + h * 0.78], '#2c3d4c', 0.35);
  }
  gable(items, u0 - 0.015, v0 - 0.015, u1 + 0.015, v1 + 0.015, z + h, h * 0.55, 'u', roofColor, { ribs: false, w: 0.45 });
}

/**
 * Vertical cylinder / truncated cone with 3-tone cylindrical shading (shaded left, mid right,
 * subtle highlight strip, lit top cap) and optional horizontal weld/rib rings.
 * @param {number} r bottom radius @param {number} rt top radius
 */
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
  // Right half (+u, sunlit) then left half (+v, shaded)
  const rb = arc(-45, 45, r, z0), rt2 = arc(45, -45, rt, z1);
  face(items, [...rb, ...rt2], shade(color, 0.94), e, w);
  // Specular cylindrical highlight band on sunlit right flank
  const hb = arc(-22, 12, r * 1.003, z0 + 0.3, 4), ht = arc(12, -22, rt * 1.003, z1 - 0.3, 4);
  face(items, [...hb, ...ht], shade(color, 1.08), null);
  const lb = arc(45, 135, r, z0), lt = arc(135, 45, rt, z1);
  face(items, [...lb, ...lt], shade(color, 0.68), e, w);
  // Optional horizontal seam/weld rings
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
  if (o.cap !== false) {
    items.push({ d: uvEllipseD(u, v, z1, rt), fill: shade(color, 1.18), stroke: e, w });
  }
}

/** Ring band around a cylinder (chimney collar, tank rim, catwalk deck). */
function cylBand(items, u, v, r, z, color, w = 0.5) {
  const e = shade(color, 0.40);
  items.push({ d: uvEllipseD(u, v, z, r), fill: shade(color, 1.06), stroke: e, w });
}

/** Painted stripe/collar band around the visible front arc of a cylinder. */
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

/** Conical/domed cap on top of a storage silo or industrial tank, with radial seam lines & vent hatch. */
function domeCap(items, u, v, r, z, h, color) {
  cyl(items, u, v, r, z, z + h * 0.75, color, r * 0.45, { shadow: false, cap: false, w: 0.45 });
  cyl(items, u, v, r * 0.45, z + h * 0.75, z + h, shade(color, 1.06), r * 0.14, { shadow: false, w: 0.42 });
  // Radial seam lines on visible front slope
  for (const ang of [-20, 30, 85, 125]) {
    const t = ang * Math.PI / 180;
    line(items, [u + r * Math.cos(t), v + r * Math.sin(t), z], [u + r * 0.14 * Math.cos(t), v + r * 0.14 * Math.sin(t), z + h], shade(color, 0.52), 0.35);
  }
}

/** Tapered industrial smokestack with concrete plinth, top collar bands, soot rim, and climbing ladder. */
function smokestack(items, u, v, rBot, rTop, z0, z1, color, opts = null) {
  const o = opts || {};
  const h = z1 - z0;
  if (z0 <= 0.6) {
    cylShadow(items, u, v, rBot * 1.18, 0.08);
    // Octagonal / square concrete plinth at base
    box(items, u - rBot * 1.15, v - rBot * 1.15, u + rBot * 1.15, v + rBot * 1.15, z0, z0 + Math.min(4.5, h * 0.1), '#8c887f', { shadow: false, w: 0.48 });
  }
  cyl(items, u, v, rBot, z0, z1, color, rTop, { shadow: false, rings: o.rings ?? 2, w: 0.5 });
  // Decorative top collar / aviation stripes
  const bandCol = o.bandColor || '#e8e4dc';
  const rBand0 = rBot + (rTop - rBot) * 0.84;
  const rBand1 = rBot + (rTop - rBot) * 0.93;
  cylStripe(items, u, v, rBand0 * 1.02, z0 + h * 0.84, z0 + h * 0.93, bandCol, rBand1 * 1.02);
  // Moulded top corbel collar + dark soot-lined flue mouth
  cylBand(items, u, v, rTop * 1.16, z1 - 0.6, shade(color, 0.85), 0.48);
  cylBand(items, u, v, rTop * 1.12, z1 + 0.6, '#b9b2a6', 0.48);
  items.push({ d: uvEllipseD(u, v, z1 + 0.7, rTop * 0.74), fill: '#282a2d' });
  // Exterior steel maintenance ladder with safety rungs
  if (o.ladder !== false && h > 22) {
    const lx0 = u + rBot * 1.05, lx1 = u + rTop * 1.05;
    line(items, [lx0, v, z0 + 1], [lx1, v, z1 - 2], '#4b5563', 0.65);
    for (let k = 0.2; k <= 0.85; k += 0.18) {
      const lx = lx0 + (lx1 - lx0) * k;
      const lz = z0 + h * k;
      line(items, [lx - 0.018, v, lz], [lx + 0.012, v, lz], '#64748b', 0.45);
    }
  }
}

/** Subdivided faceted mound of bulk material (coal / ore / stone) with base rubble scatter. */
function mound(items, r, u, v, rad, h, color) {
  const e = shade(color, 0.42);
  const jx = (r() - 0.5) * rad * 0.24, jy = (r() - 0.5) * rad * 0.16, hh = h * (0.86 + 0.28 * r());
  const cu = u + jx, cv = v + jy;
  const L = [u - rad, v], R = [u + rad, v], F = [u, v + rad * 0.82], B = [u, v - rad * 0.82];
  const LF = [u - rad * 0.68, v + rad * 0.56], RF = [u + rad * 0.68, v + rad * 0.56];
  const pk = [cu, cv, hh];
  items.push({ d: uvEllipseD(clampTile(u - rad * 0.08), clampTile(v + rad * 0.1), 0.25, rad * 1.10, rad * 0.86), fill: 'rgba(18,24,33,0.22)' });
  face(items, [B[0], B[1], 0.3, R[0], R[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.62), e, 0.48);
  face(items, [B[0], B[1], 0.3, L[0], L[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.52), e, 0.48);
  face(items, [L[0], L[1], 0.3, LF[0], LF[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.72), e, 0.46);
  face(items, [LF[0], LF[1], 0.3, F[0], F[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.86), e, 0.46);
  face(items, [F[0], F[1], 0.3, RF[0], RF[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 1.04), e, 0.46);
  face(items, [RF[0], RF[1], 0.3, R[0], R[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 1.14), e, 0.46);
  // Ridged highlight on sunlit crest
  line(items, [F[0] * 0.35 + pk[0] * 0.65, F[1] * 0.35 + pk[1] * 0.65, pk[2] * 0.65], pk, shade(color, 1.22), 0.45);
  for (let i = 0; i < 5; i++) {
    const a = (0.25 + i * 0.62 + r() * 0.25) % Math.PI;
    const lu = clampTile(u + Math.cos(a) * rad * (0.86 + r() * 0.14)), lv = clampTile(v + Math.sin(a) * rad * (0.64 + r() * 0.12));
    const lr = rad * (0.12 + r() * 0.08);
    items.push({ d: uvEllipseD(lu, lv, 0.3, lr, lr * 0.7), fill: shade(color, i % 2 ? 1.14 : 0.90), stroke: shade(color, 0.42), w: 0.40 });
  }
}

/**
 * Recessed multi-pane factory window grid on visible faces of a box:
 * dark recessed steel frames, deep glass or warm factory glow, muntin crossbars, and sky glint highlights.
 */
function windowGrid(items, u0, v0, u1, v1, z0, z1, cols, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || '#f2c66d';
  const litCore = '#fde68a';
  const dark = opts.dark || '#2a3947';
  const darkR = opts.darkR || '#374c5f';
  const frameCol = opts.frame || '#1e2832';
  const glint = opts.glint || '#9ec5d8';
  const ww = opts.ww || 0.078;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / rows;
  const wh = Math.min(opts.wh || 3.6, rowH * 0.58);
  const doLeft = opts.left !== false;
  const doRight = opts.right !== false;
  const drawPane = (x, y, mat, isLit, baseDark) => {
    // Dark recessed steel frame
    items.push({ d: roundRectD(x - 0.006, y - 0.35, ww + 0.012, wh + 0.7, 0.008, 0.35), fill: frameCol, m: mat });
    // Glass pane
    items.push({ d: roundRectD(x, y, ww, wh, 0.006, 0.25), fill: isLit ? lit : baseDark, m: mat });
    if (isLit) {
      items.push({ d: roundRectD(x + ww * 0.16, y + wh * 0.2, ww * 0.68, wh * 0.55, 0.004, 0.18), fill: litCore, m: mat });
    } else {
      // Crisp upper-left sky glint strip
      items.push({ d: `M${f1(x + ww * 0.1)} ${f1(y + wh * 0.78)}L${f1(x + ww * 0.55)} ${f1(y + wh * 0.78)}L${f1(x + ww * 0.35)} ${f1(y + wh * 0.42)}L${f1(x + ww * 0.1)} ${f1(y + wh * 0.42)}Z`, fill: glint, m: mat });
    }
    // Industrial muntin bars (center vertical + horizontal)
    items.push({ d: `M${f1(x + ww * 0.5)} ${f1(y)}L${f1(x + ww * 0.5)} ${f1(y + wh)}`, stroke: frameCol, w: 0.32, m: mat });
    items.push({ d: `M${f1(x)} ${f1(y + wh * 0.5)}L${f1(x + ww)} ${f1(y + wh * 0.5)}`, stroke: frameCol, w: 0.32, m: mat });
  };
  for (let row = 0; row < rows; row++) {
    const zb = z0 + 1.0 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const t = (c + 0.5) / cols;
      const litHere = r() < (opts.litChance ?? 0.18);
      if (doLeft) drawPane((u1 - u0) * (0.09 + 0.82 * t) - ww / 2, zb, M.left, litHere, dark);
      if (doRight) drawPane((v1 - v0) * (0.09 + 0.82 * t) - ww / 2, zb, M.right, litHere, darkR);
    }
  }
}

/**
 * Corrugated roll-up loading bay door with recessed dark interior, slat lines,
 * concrete dock apron, and optional cantilevered steel rain canopy.
 */
function loadingBay(items, side, fixed, a0, a1, z0, z1, opts = {}) {
  const doorCol = opts.color || '#aeb7c0';
  const openFrac = opts.open ?? 0.35;
  const canopy = opts.canopy !== false;
  const zSplit = z0 + (z1 - z0) * openFrac;
  const out = '#2b333b';
  if (side === 'left') {
    // Concrete dock apron + yellow safety bollards
    if (opts.apron !== false) {
      face(items, [a0 - 0.03, fixed, 0.08, a1 + 0.03, fixed, 0.08, a1 + 0.03, fixed + 0.08, 0.08, a0 - 0.03, fixed + 0.08, 0.08], '#9e9990', '#6b6760', 0.42);
      line(items, [a0 - 0.02, fixed + 0.04, 0.1], [a0 - 0.02, fixed + 0.04, 2.6], '#eab308', 1.1);
      line(items, [a1 + 0.02, fixed + 0.04, 0.1], [a1 + 0.02, fixed + 0.04, 2.6], '#eab308', 1.1);
    }
    if (openFrac > 0) face(items, [a0, fixed + 0.002, z0, a1, fixed + 0.002, z0, a1, fixed + 0.002, zSplit, a0, fixed + 0.002, zSplit], '#1f262d', out, 0.45);
    if (openFrac < 1) {
      face(items, [a0, fixed + 0.002, zSplit, a1, fixed + 0.002, zSplit, a1, fixed + 0.002, z1, a0, fixed + 0.002, z1], shade(doorCol, 0.78), out, 0.48);
      for (let z = zSplit + 1.8; z < z1 - 0.4; z += 1.8) line(items, [a0 + 0.005, fixed + 0.003, z], [a1 - 0.005, fixed + 0.003, z], shade(doorCol, 0.50), 0.38);
    }
    if (canopy) {
      const cz = z1 + 0.6;
      face(items, [a0 - 0.03, fixed, cz, a1 + 0.03, fixed, cz, a1 + 0.03, fixed + 0.09, cz - 1.2, a0 - 0.03, fixed + 0.09, cz - 1.2], PAL.slate, shade(PAL.slate, 0.36), 0.48);
      line(items, [a0 - 0.02, fixed, cz + 2.2], [a0 - 0.02, fixed + 0.08, cz - 1.0], '#475569', 0.45);
      line(items, [a1 + 0.02, fixed, cz + 2.2], [a1 + 0.02, fixed + 0.08, cz - 1.0], '#475569', 0.45);
    }
  } else {
    if (opts.apron !== false) {
      face(items, [fixed, a0 - 0.03, 0.08, fixed + 0.08, a0 - 0.03, 0.08, fixed + 0.08, a1 + 0.03, 0.08, fixed, a1 + 0.03, 0.08], '#a9a49b', '#6b6760', 0.42);
    }
    if (openFrac > 0) face(items, [fixed + 0.002, a0, z0, fixed + 0.002, a1, z0, fixed + 0.002, a1, zSplit, fixed + 0.002, a0, zSplit], '#232c35', out, 0.45);
    if (openFrac < 1) {
      face(items, [fixed + 0.002, a0, zSplit, fixed + 0.002, a1, zSplit, fixed + 0.002, a1, z1, fixed + 0.002, a0, z1], shade(doorCol, 0.92), out, 0.48);
      for (let z = zSplit + 1.8; z < z1 - 0.4; z += 1.8) line(items, [fixed + 0.003, a0 + 0.005, z], [fixed + 0.003, a1 - 0.005, z], shade(doorCol, 0.58), 0.38);
    }
    if (canopy) {
      const cz = z1 + 0.6;
      face(items, [fixed, a0 - 0.03, cz, fixed, a1 + 0.03, cz, fixed + 0.09, a1 + 0.03, cz - 1.2, fixed + 0.09, a0 - 0.03, cz - 1.2], shade(PAL.slate, 1.15), shade(PAL.slate, 0.36), 0.48);
    }
  }
}

/**
 * True northlight sawtooth factory roof:
 * angled clerestory skylights with steel mullions & sky glints, standing-seam sloped roof bays,
 * crisp triangular front gables on v1, and eave gutter flashing.
 */
function sawtooth(items, u0, v0, u1, v1, z, teeth, rise, roofColor, glass = '#b9d8e4') {
  const du = (u1 - u0) / teeth;
  const e = shade(roofColor, 0.34);
  for (let i = 0; i < teeth; i++) {
    const a = u0 + i * du;
    const b = a + du;
    // Glazed vertical/slightly angled clerestory face
    face(items, [a, v0, z, a, v1, z, a, v1, z + rise, a, v0, z + rise], glass, shade(glass, 0.48), 0.48);
    // Clerestory mullions along v
    for (let k = 1; k <= 3; k++) {
      const vm = v0 + (v1 - v0) * (k / 4);
      line(items, [a, vm, z], [a, vm, z + rise], '#475a6b', 0.38);
    }
    // Sloped corrugated roof back
    face(items, [b, v0, z, b, v1, z, a, v1, z + rise, a, v0, z + rise], shade(roofColor, i % 2 ? 0.94 : 0.86), e, 0.5);
    // Standing-seam roof ribs down the slope
    for (let k = 1; k <= 3; k++) {
      const vm = v0 + (v1 - v0) * (k / 4);
      line(items, [a, vm, z + rise - 0.2], [b, vm, z + 0.2], shade(roofColor, 0.6), 0.35);
    }
    // Visible front triangular end-gable on v1 (shaded left face)
    face(items, [a, v1, z, b, v1, z, a, v1, z + rise], shade(roofColor, 0.66), e, 0.48);
    // Bright skylight ridge flashing
    line(items, [a, v0, z + rise], [a, v1, z + rise], shade(roofColor, 1.25), 0.7);
  }
  // Eave gutter trim along front edge
  line(items, [u0, v1, z], [u1, v1, z], shade(roofColor, 0.42), 0.75);
}

/** Inclined truss belt conveyor with trestle legs, side channel, material ribbon, and head pulley. */
function conveyor(items, A, B, beltColor = '#9aa3ad', opts = {}) {
  const legs = opts.legs || [0.25, 0.55, 0.82];
  for (const t of legs) {
    const u = A[0] + (B[0] - A[0]) * t;
    const v = A[1] + (B[1] - A[1]) * t;
    const z = A[2] + (B[2] - A[2]) * t;
    line(items, [u - 0.035, v - 0.02, 0.1], [u, v, z - 1.0], '#4b5563', 0.9);
    line(items, [u + 0.035, v + 0.02, 0.1], [u, v, z - 1.0], '#4b5563', 0.9);
    line(items, [u - 0.02, v - 0.01, z * 0.45], [u + 0.02, v + 0.01, z * 0.45], '#64748b', 0.55);
  }
  // Steel truss girder + dark belt frame + top material ribbon
  line(items, [A[0], A[1], A[2] - 1.2], [B[0], B[1], B[2] - 1.2], '#333b42', 1.4);
  line(items, A, B, '#3a424a', 3.4);
  line(items, [A[0], A[1], A[2] + 0.9], [B[0], B[1], B[2] + 0.9], beltColor, 1.4);
  // Head pulley drum & discharge hood
  items.push({ d: discD(B[0], B[1], B[2], 2.8), fill: PAL.steel, stroke: '#2c333a', w: 0.65 });
  items.push({ d: discD(B[0], B[1], B[2], 0.9), fill: '#2c333a' });
}

/** Overhead steel gantry crane spanning a yard with A-frame legs, cross-girder, and yellow trolley. */
function gantryCrane(items, u0, u1, v0, v1, zH, color = '#d97706') {
  const dark = shade(color, 0.52);
  // A-frame end legs on u0 and u1
  for (const u of [u0, u1]) {
    line(items, [u, v0 - 0.04, 0.1], [u, v0, zH], dark, 1.3);
    line(items, [u, v0 + 0.04, 0.1], [u, v0, zH], dark, 1.3);
    line(items, [u, v1 - 0.04, 0.1], [u, v1, zH], dark, 1.3);
    line(items, [u, v1 + 0.04, 0.1], [u, v1, zH], dark, 1.3);
    line(items, [u, v0, zH], [u, v1, zH], color, 2.0);
    line(items, [u, v0, zH - 1.4], [u, v1, zH - 1.4], dark, 0.9);
  }
  // Runway rails + bridge girder + yellow hoist trolley
  line(items, [u0, v0, zH], [u1, v0, zH], dark, 1.1);
  line(items, [u0, v1, zH], [u1, v1, zH], dark, 1.1);
  const um = (u0 + u1) * 0.52;
  line(items, [um, v0, zH + 0.6], [um, v1, zH + 0.6], color, 2.4);
  const vm = (v0 + v1) * 0.48;
  box(items, um - 0.04, vm - 0.04, um + 0.04, vm + 0.04, zH - 2.2, zH + 1.0, '#eab308', { shadow: false, w: 0.42 });
  line(items, [um, vm, zH - 2.2], [um, vm, zH - 6.5], '#334155', 0.65);
}

/** A cylindrical storage tank with contact shadow, weld rings, dome cap, rooftop safety guardrails, caged ladder, and weathering. */
function tank(items, u, v, r0, h, color, opts = {}) {
  cyl(items, u, v, r0, 0.3, h, color, r0 * 0.98, { rings: opts.rings ?? 2, w: 0.48 });
  if (opts.stripe) cylStripe(items, u, v, r0 * 0.99, h * 0.56, h * 0.72, opts.stripe, r0 * 0.985);
  // Subtle rust/oil-drip weathering streaks down shell
  for (const ang of [15, 72, 118]) {
    const t = ang * Math.PI / 180;
    const wu = u + r0 * 0.99 * Math.cos(t);
    const wv = v + r0 * 0.99 * Math.sin(t);
    line(items, [wu, wv, h - 1.0], [wu, wv, Math.max(1.5, h * 0.32)], 'rgba(92, 53, 28, 0.28)', 0.75);
  }
  cylBand(items, u, v, r0 * 0.99, h, shade(color, 0.92), 0.45);
  if (opts.dome !== false) {
    domeCap(items, u, v, r0 * 0.96, h, Math.max(2.2, r0 * 14), shade(color, 1.04));
  }
  // Rooftop safety guardrails (stanchions + perimeter top rail)
  const railAngles = [-35, 10, 55, 100, 140];
  for (let i = 0; i < railAngles.length; i++) {
    const t = railAngles[i] * Math.PI / 180;
    const su = u + r0 * 0.92 * Math.cos(t);
    const sv = v + r0 * 0.92 * Math.sin(t);
    line(items, [su, sv, h], [su, sv, h + 2.1], '#64748b', 0.45);
    if (i > 0) {
      const pt = railAngles[i - 1] * Math.PI / 180;
      line(items, [u + r0 * 0.92 * Math.cos(pt), v + r0 * 0.92 * Math.sin(pt), h + 2.0], [su, sv, h + 2.0], '#64748b', 0.5);
    }
  }
  // Caged vertical access ladder
  line(items, [u - r0, v, 0.4], [u - r0, v, h + 2.0], '#4b5563', 0.7);
  line(items, [u - r0, v, h + 2.0], [u - r0 * 0.45, v, h + 2.4], '#4b5563', 0.6);
  for (let z = 3; z < h; z += 3.0) {
    line(items, [u - r0 - 0.015, v, z], [u - r0 + 0.01, v, z], '#64748b', 0.42);
    if (z >= 5) {
      line(items, [u - r0 - 0.025, v - 0.02, z], [u - r0 - 0.025, v + 0.02, z], '#475569', 0.45);
    }
  }
}

/** Small deciduous/pine tree in the SVG look (forest industry pieces). */
function treeSvg(items, r, u, v, s, conifer) {
  const shadeCol = shade('#3f7f37', 0.64 + r() * 0.24);
  items.push({ d: uvEllipseD(clampTile(u - 0.02), clampTile(v + 0.02), 0.15, (5.5 * s) / HALF_W, (4.5 * s) / HALF_W), fill: 'rgba(18,24,33,0.18)' });
  line(items, [u, v, 0.1], [u, v, 5 * s], '#5d4a30', 0.95);
  if (conifer) {
    for (let i = 0; i < 3; i++) {
      const z = (6 + i * 4) * s, rad = (7 - i * 1.8) * s;
      const rr = (rad * 0.5) / HALF_W;
      items.push({ d: uvEllipseD(u, v, z, rr, rr), fill: i % 2 ? shadeCol : shade(shadeCol, 1.14), stroke: shade(shadeCol, 0.52), w: 0.48 });
    }
  } else {
    items.push({ d: uvEllipseD(u, v, 8 * s, (6 * s) / HALF_W, (5 * s) / HALF_W), fill: shadeCol, stroke: shade(shadeCol, 0.52), w: 0.52 });
    items.push({ d: uEllipseD(u - (2 * s) / HALF_W, v, 10 * s, (4 * s) / HALF_W, 4 * s), fill: shade(shadeCol, 1.18) });
  }
}

/** A log lying in the tile plane (axis 'u' or 'v'), with a light cut end and annual ring. */
function logBeam(items, u, v, len, rad, z, axis, color = '#8a5a2b') {
  const hl = len / 2;
  if (axis === 'u') {
    box(items, u - hl, v - rad, u + hl, v + rad, z, z + rad * 1.7, color, { shadow: false, w: 0.45 });
    items.push({ d: vEllipseD(u + hl, v, z + rad * 0.85, rad, rad * 0.85), fill: shade('#d9b382', 1.04), stroke: shade(color, 0.45), w: 0.48 });
    items.push({ d: vEllipseD(u + hl, v, z + rad * 0.85, rad * 0.52, rad * 0.46), stroke: shade(color, 0.65), w: 0.42 });
  } else {
    box(items, u - rad, v - hl, u + rad, v + hl, z, z + rad * 1.7, color, { shadow: false, w: 0.45 });
    items.push({ d: uEllipseD(u, v + hl, z + rad * 0.85, rad, rad * 0.85), fill: shade('#d9b382', 1.04), stroke: shade(color, 0.45), w: 0.48 });
    items.push({ d: uEllipseD(u, v + hl, z + rad * 0.85, rad * 0.52, rad * 0.46), stroke: shade(color, 0.65), w: 0.42 });
  }
}

/**
 * Shared industrial palette (muted, close to roadSvg.COLORS and buildingSvg WALLS): warm brick, weathered
 * concrete, blue-grey steel, dark slate roofs, timber, glass and the bulk-material earth tones.
 */
export const PAL = {
  concrete: '#b3ada1',
  concreteDark: '#8f8a7f',
  steel: '#8d97a0',
  steelDark: '#6c757e',
  brick: '#a9664f',
  brickWarm: '#b57258',
  slate: '#4d5762',
  slateLight: '#5c6670',
  timber: '#8a5a2b',
  timberLight: '#a9763f',
  glass: '#cfe0e4',
  glassDark: '#3d4d5c',
  lit: '#f0c579',
  rust: '#8a4c3a',
  wood: '#d4a86a',
  coal: '#3a3a38',
  coalLight: '#55534f',
  iron: '#7a3b26',
  ironLight: '#a3553a',
  copper: '#9a5b34',
  copperLight: '#bd7a4b',
  stone: '#a8a29e',
  stoneDark: '#78716c',
  white: '#f1f1ea',
  flame: '#f59e0b',
  flameLight: '#fde68a',
  water: '#6f9fb5',
  snow: '#eef3f7',
};

/** Ground tint per vector style (concrete pads; grass for the field-like industries). */
export const GROUND = {
  coal: '#7b746a', power: '#9a978f', forest: '#5d8a42', sawmill: '#a08a63',
  oil: '#b0a684', refinery: '#9a978f', farm: '#7fa24e', factory: '#a09a90',
  iron: '#8d7a68', steel: '#8c8983', bank: '#a9a59a', quarry: '#9c968a',
  paper: '#c2bcae', printing: '#9a8fb0', building: '#b0a898', food: '#cfae62',
  waterSupply: '#8fb0a8', waterTower: '#a8b8b8', plantation: '#6f9448',
  orchard: '#789c4a', maize: '#a9a458', copper: '#8d7a68', diamond: '#8f9a9e',
  lumber: '#9c875f',
};

/**
 * Vector style keys covered by this module. Toyland styles (candy, sweet, toffee, sugarmine, plastic,
 * cola, fizzy, bubble, battery, toyfactory, toyshop) are deliberately absent: they keep the classic art.
 */
export const COVERED = new Set([
  'coal', 'power', 'forest', 'sawmill', 'oil', 'refinery', 'farm', 'factory', 'iron', 'steel',
  'bank', 'quarry', 'paper', 'printing', 'building', 'food',
  'waterSupply', 'waterTower', 'plantation', 'orchard', 'maize', 'copper', 'diamond', 'lumber',
]);

/** Tropic / arctic-chain type ids that need a dedicated vector style (their classic style maps to factory/farm). */
const TYPE_STYLE = {
  water_supply: 'waterSupply',
  water_tower: 'waterTower',
  rubber_plantation: 'plantation',
  fruit_plantation: 'orchard',
  maize_farm: 'maize',
  copper_mine: 'copper',
  diamond_mine: 'diamond',
  lumber_mill: 'lumber',
  bank_tropic: 'bank',
  factory_tropic: 'factory',
  food_plant_tropic: 'food',
};

/** Classic type-id -> style normaliser, reused so temperate/extras map identically. */
const CLASSIC = {
  coal: 'coal', power: 'power', sawmill: 'sawmill', forest: 'forest', refinery: 'refinery', oil: 'oil',
  farm: 'farm', iron: 'iron', steel: 'steel', factory: 'factory', bank: 'bank', quarry: 'quarry',
  paper: 'paper', printing: 'printing', building: 'building', food: 'food',
};

/**
 * Vector style key for an industry type id, or null when this module does not cover the type.
 * @param {string} typeId
 * @returns {string|null}
 */
export function industryVectorStyle(typeId) {
  const s = String(typeId || '').toLowerCase();
  if (TYPE_STYLE[s]) return TYPE_STYLE[s];
  const st = classicStyleKey(s);
  return st && COVERED.has(st) ? st : null;
}

/** Mirror of sprites/industries.js industryStyle() keyword rules (kept in sync; only style keys matter here). */
function classicStyleKey(s) {
  if (s.includes('candy') || s.includes('sweet') || s.includes('toffee') || s.includes('sugar')) return null;
  if (s.includes('plastic') || s.includes('cola') || s.includes('fizzy') || s.includes('bubble') || s.includes('battery')) return null;
  if (s.includes('toy')) return null;
  if (s.includes('coal')) return CLASSIC.coal;
  if (s.includes('power')) return CLASSIC.power;
  if (s.includes('saw')) return CLASSIC.sawmill;
  if (s.includes('forest') || s.includes('wood')) return CLASSIC.forest;
  if (s.includes('refin')) return CLASSIC.refinery;
  if (s.includes('oil')) return CLASSIC.oil;
  if (s.includes('farm')) return CLASSIC.farm;
  if (s.includes('iron') || s.includes('ore')) return CLASSIC.iron;
  if (s.includes('steel')) return CLASSIC.steel;
  if (s.includes('factory')) return CLASSIC.factory;
  if (s.includes('bank')) return CLASSIC.bank;
  if (s.includes('quarry')) return CLASSIC.quarry;
  if (s.includes('paper')) return CLASSIC.paper;
  if (s.includes('printing')) return CLASSIC.printing;
  if (s.includes('building')) return CLASSIC.building;
  if (s.includes('food')) return CLASSIC.food;
  return null;
}

/**
 * Piece layouts per vector style (indexed by local tile index, wrapping) — the classic layouts, extended
 * with the tropic-chain pieces. Kept identical to sprites/industries.js for the shared styles so the
 * multi-tile silhouette reads the same as before.
 */
const LAYOUT = {
  coal: ['headframe', 'heap', 'shed', 'heap'],
  power: ['chimney', 'hall', 'cooling', 'coalyard'],
  forest: ['trees', 'trees', 'logs', 'trees'],
  sawmill: ['sawhall', 'logs', 'planks', 'shed'],
  oil: ['pump', 'pump', 'tank', 'pump'],
  refinery: ['column', 'tanks', 'tanks', 'flare'],
  farm: ['barn', 'field', 'field', 'silo', 'field', 'field'],
  factory: ['factory', 'chimney', 'factory', 'yard'],
  iron: ['headframe', 'oreheap', 'shed', 'oreheap'],
  steel: ['blast', 'hall', 'chimney', 'oreyard'],
  bank: ['bankFront', 'bankSide'],
  quarry: ['pit', 'heap', 'pit', 'oreyard'],
  paper: ['chimney', 'hall', 'logs', 'chimney'],
  printing: ['shed', 'hall', 'shed', 'planks'],
  building: ['kiln', 'heap', 'kiln', 'shed'],
  food: ['silo', 'barn', 'silo', 'hall'],
  waterSupply: ['pumpHouse', 'waterTank', 'waterTank', 'pipeYard'],
  waterTower: ['towerTank'],
  plantation: ['rubber', 'rubber', 'rubber', 'rubber'],
  orchard: ['orchard', 'orchard', 'orchard', 'orchard'],
  maize: ['maize', 'maize', 'maize', 'maize'],
  copper: ['headframe', 'oreheap', 'shed', 'oreheap'],
  diamond: ['headframe', 'oreheap', 'shed', 'oreheap'],
  lumber: ['sawhall', 'logs', 'planks', 'logs'],
};

/**
 * Piece name for a tile at local offset (dx,dy) in a w-wide footprint.
 * @param {string} style vector style from {@link industryVectorStyle}
 * @param {number} dx @param {number} dy @param {number} w
 * @returns {string}
 */
export function industryVectorPiece(style, dx, dy, w) {
  const layout = LAYOUT[style] || LAYOUT.factory;
  const i = dy * Math.max(1, w) + dx;
  return layout[((i % layout.length) + layout.length) % layout.length];
}

/** @type {Record<string,(items:object[], r:()=>number, style:string)=>void>} */
const PIECES = {
  headframe(items, r, style) {
    const wall = style === 'copper' || style === 'iron' ? '#8a5a42' : style === 'diamond' ? '#7a8a94' : '#7b7064';
    // Grounded concrete shaft collar & engine house foundation
    slab(items, -0.40, -0.32, 0.36, 0.42, 1.4, '#8b857b');
    // Hoist / winding engine house with pitched corrugated roof & recessed factory windows
    box(items, -0.38, 0.08, 0.04, 0.38, 1.4, 13, wall, { corrugated: true, plinth: true, shadow: false });
    windowGrid(items, -0.38, 0.08, 0.04, 0.38, 4.5, 11.5, 2, 1, r, { litChance: 0.42 });
    gable(items, -0.40, 0.06, 0.06, 0.40, 13, 5.5, 'u', PAL.slate, { vent: true });
    // Brick boiler stack on engine house with collar band
    smokestack(items, -0.32, 0.32, 0.048, 0.036, 13, 28, PAL.brickWarm, { ladder: false, rings: 1 });
    // Mine shaft collar house at base of tower
    box(items, -0.26, -0.22, 0.06, 0.06, 1.4, 7.5, '#5b6269', { corrugated: true, shadow: false });
    // Full 4-leg X-braced steel lattice headframe tower
    const apex = [-0.10, -0.08, 46];
    const legs = [[-0.28, -0.26], [0.08, -0.26], [0.08, 0.10], [-0.28, 0.10]];
    for (const [u, v] of legs) line(items, [u, v, 2], apex, '#3d444b', 1.55);
    // Horizontal girts & diagonal X-bracing across 3 tiers
    for (let t = 0; t < 3; t++) {
      const k0 = t / 3.4, k1 = (t + 1) / 3.4;
      const z0 = 2 + 44 * k0, z1 = 2 + 44 * k1;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        const ax0 = a[0] + (apex[0] - a[0]) * k0, ay0 = a[1] + (apex[1] - a[1]) * k0;
        const bx0 = b[0] + (apex[0] - b[0]) * k0, by0 = b[1] + (apex[1] - b[1]) * k0;
        const ax1 = a[0] + (apex[0] - a[0]) * k1, ay1 = a[1] + (apex[1] - a[1]) * k1;
        const bx1 = b[0] + (apex[0] - b[0]) * k1, by1 = b[1] + (apex[1] - b[1]) * k1;
        line(items, [ax1, ay1, z1], [bx1, by1, z1], '#525c66', 0.75);
        if (e === 1 || e === 2) {
          line(items, [ax0, ay0, z0], [bx1, by1, z1], '#64707c', 0.5);
          line(items, [bx0, by0, z0], [ax1, ay1, z1], '#64707c', 0.5);
        }
      }
    }
    // Crown gantry frame & dual-rim spoked sheave pulley wheel
    box(items, apex[0] - 0.06, apex[1] - 0.05, apex[0] + 0.06, apex[1] + 0.05, apex[2] - 1, apex[2] + 1.5, '#525c66', { shadow: false, w: 0.45 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 4, 6.2), fill: PAL.steel, stroke: '#2c333a', w: 0.85 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 4, 4.2), fill: 'none', stroke: '#4b5563', w: 0.55 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 4, 1.5), fill: '#2c333a' });
    for (let s = 0; s < 4; s++) {
      const th = (s / 4) * Math.PI;
      const du = (5.6 * Math.cos(th)) / HALF_W, dz = 5.6 * Math.sin(th);
      line(items, [apex[0] - du, apex[1], apex[2] + 4 - dz], [apex[0] + du, apex[1], apex[2] + 4 + dz], '#3f474e', 0.55);
    }
    // Hoist cables from winding house to sheave & inclined ore skip chute
    line(items, [-0.18, 0.22, 16], [apex[0] - 0.04, apex[1], apex[2] + 5], '#2c333a', 0.7);
    line(items, [0.30, 0.24, 1.5], [apex[0] + 0.04, apex[1] + 0.02, 34], '#3f474e', 1.2);
    line(items, [0.24, 0.20, 1.5], [apex[0] + 0.01, apex[1], 29], '#525c66', 0.8);
  },

  heap(items, r, style) {
    const bulk = style === 'quarry' || style === 'building' ? PAL.stone : style === 'iron' ? PAL.iron : style === 'copper' ? PAL.copper : style === 'diamond' ? '#7f8f96' : PAL.coal;
    const bulkLight = style === 'quarry' || style === 'building' ? '#c2bcb0' : style === 'iron' ? PAL.ironLight : style === 'copper' ? PAL.copperLight : style === 'diamond' ? '#a8b6ba' : PAL.coalLight;
    // Low concrete retaining bunker curb behind piles
    box(items, -0.44, -0.42, 0.34, -0.34, 0.1, 3.2, '#8b867d', { shadow: false, w: 0.45 });
    mound(items, r, -0.14, 0.10, 0.25, 10, bulk);
    mound(items, r, 0.20, 0.18, 0.17, 6.5, bulkLight);
    // Truss belt conveyor discharging onto the main pile
    conveyor(items, [-0.42, -0.32, 3.2], [-0.05, 0.04, 14], bulkLight);
  },

  shed(items, r, style) {
    const wall = style === 'sawmill' ? '#a0794c' : style === 'printing' ? '#9589ab' : '#969188';
    const roof = style === 'sawmill' ? '#6d3e2d' : PAL.slate;
    slab(items, -0.40, -0.36, 0.38, 0.38, 1.1, '#9a958b');
    // Main corrugated industrial workshop/warehouse
    box(items, -0.36, -0.32, 0.34, 0.28, 1.1, 14, wall, { corrugated: true, plinth: true, shadow: false });
    windowGrid(items, -0.36, -0.32, 0.34, 0.28, 5, 12.2, 2, 1, r, { litChance: 0.32, right: true, left: false });
    // Roll-up loading bay on front-left wall with canopy & safety bollards
    loadingBay(items, 'left', 0.28, -0.18, 0.16, 1.2, 10, { open: 0.4, canopy: true });
    // Pitched standing-seam roof with ridge cap & gable vent
    gable(items, -0.39, -0.35, 0.37, 0.31, 14, 7.5, 'u', roof, { vent: true });
    // Rooftop exhaust turbine + stacked shipping crates on front apron
    cyl(items, -0.16, -0.02, 0.04, 20.5, 24.5, '#6c757e', 0.035, { shadow: false });
    box(items, 0.22, 0.29, 0.34, 0.38, 1.1, 4.4, '#c48f52', { shadow: false, w: 0.42 });
    box(items, -0.34, 0.30, -0.24, 0.38, 1.1, 3.8, '#b57b42', { shadow: false, w: 0.42 });
  },

  chimney(items, r, style) {
    const wall = style === 'paper' ? '#c4beb0' : PAL.brick;
    slab(items, -0.42, -0.38, 0.34, 0.36, 1.2, '#8e8a80');
    // Brick boiler house with pitched roof, clerestory vent & recessed industrial windows
    box(items, -0.38, -0.34, 0.14, 0.18, 1.2, 16, wall, { courses: true, plinth: true, shadow: false });
    windowGrid(items, -0.38, -0.34, 0.14, 0.18, 4.5, 14, 2, 1, r, { litChance: 0.28 });
    gable(items, -0.40, -0.36, 0.16, 0.20, 16, 6, 'u', PAL.slate, { vent: true });
    // Insulated steam pipe from boiler house into smokestack
    line(items, [0.02, 0.04, 11], [0.10, 0.06, 11], '#64748b', 2.4);
    // Tall tapered brick smokestack with octagonal plinth, collar bands & ladder (classic height ~66px)
    smokestack(items, 0.06, 0.06, 0.165, 0.112, 1.2, 66, PAL.brickWarm, { bandColor: '#eae6de', rings: 3 });
  },

  hall(items, r, style) {
    if (style === 'bank') return PIECES.bankFront(items, r, style);
    const wall = style === 'steel' ? '#6b7580' : style === 'paper' ? '#c9c3b5' : style === 'printing' ? '#958aa8' : '#9c8f7d';
    slab(items, -0.44, -0.40, 0.42, 0.40, 1.2, '#8d887e');
    // Main industrial mill hall with corrugated walls & concrete plinth
    box(items, -0.40, -0.36, 0.36, 0.32, 1.2, 22, wall, { corrugated: true, plinth: true, shadow: false });
    windowGrid(items, -0.40, -0.36, 0.36, 0.32, 4.5, 20, 4, 2, r, { litChance: 0.24 });
    // Pitched corrugated roof with full-length raised clerestory roof monitor
    gable(items, -0.42, -0.38, 0.38, 0.34, 22, 8, 'u', PAL.slate, { vent: true });
    roofMonitor(items, -0.32, -0.10, 0.28, 0.06, 28, 4.5, shade(wall, 1.05), PAL.slateLight);
    // Tall corrugated freight door on right wall + concrete apron
    loadingBay(items, 'right', 0.36, -0.14, 0.16, 1.2, 14, { open: 0.25, canopy: true });
    // Side transformer/duct annex on front-left corner
    box(items, -0.36, 0.32, -0.14, 0.40, 1.2, 7.5, '#7c858e', { shadow: false, w: 0.45 });
  },

  cooling(items, r, style) {
    // Contact shadow + circular water catchment basin wall
    cylShadow(items, 0, 0.02, 0.43, 0.08);
    cyl(items, 0, 0.02, 0.43, 0.2, 3.2, '#a9a59c', 0.42, { shadow: false, w: 0.5 });
    // Diagonal concrete V-columns around air-intake base
    for (let i = 0; i < 6; i++) {
      const a0 = (-35 + i * 32) * Math.PI / 180;
      const a1 = (-20 + i * 32) * Math.PI / 180;
      line(items, [0.41 * Math.cos(a0), 0.02 + 0.41 * Math.sin(a0), 3.0], [0.38 * Math.cos(a1), 0.02 + 0.38 * Math.sin(a1), 7.5], '#6b6760', 1.1);
    }
    // Hyperbolic concrete shell: lower taper + pinched waist + flared upper crown
    cyl(items, 0, 0.02, 0.39, 6.0, 25, '#cfcbc3', 0.28, { shadow: false, rings: 2, w: 0.5 });
    cyl(items, 0, 0.02, 0.28, 25, 43, '#cfcbc3', 0.33, { shadow: false, rings: 1, w: 0.5 });
    // Stiffening rim collar & dark shadowed inner throat
    cylBand(items, 0, 0.02, 0.34, 43.2, '#e4e0d8', 0.55);
    items.push({ d: uvEllipseD(0, 0.02, 43.3, 0.27), fill: '#4e5256', stroke: '#8f8a7f', w: 0.45 });
    // Vertical concrete formwork ribs & exterior maintenance ladder
    for (const ang of [-15, 35, 95]) {
      const t = ang * Math.PI / 180;
      line(items, [0.38 * Math.cos(t), 0.02 + 0.38 * Math.sin(t), 7], [0.28 * Math.cos(t), 0.02 + 0.28 * Math.sin(t), 25], '#9c988e', 0.42);
      line(items, [0.28 * Math.cos(t), 0.02 + 0.28 * Math.sin(t), 25], [0.33 * Math.cos(t), 0.02 + 0.33 * Math.sin(t), 42.5], '#9c988e', 0.42);
    }
    // Insulated steam feed pipe manifold
    line(items, [0.42, -0.26, 2.2], [0.28, 0.02, 2.2], PAL.steelDark, 2.2);
    line(items, [0.42, -0.26, 2.2], [0.42, -0.26, 0.2], PAL.steelDark, 1.8);
  },

  coalyard(items, r, style) {
    face(items, [-0.47, -0.47, 0.1, 0.47, -0.47, 0.1, 0.47, 0.47, 0.1, -0.47, 0.47, 0.1], '#6b665d', '#524e47', 0.5);
    // Retaining bunker walls along back edges
    box(items, -0.45, -0.45, 0.44, -0.39, 0.1, 3.5, '#8c887e', { shadow: false, w: 0.45 });
    mound(items, r, -0.14, 0.14, 0.25, 9, PAL.coal);
    mound(items, r, 0.22, -0.06, 0.18, 10.5, PAL.coalLight);
    // Steel truss coal conveyor + transfer hopper
    conveyor(items, [-0.42, -0.32, 3.0], [0.26, 0.24, 15], '#4b4d50');
    box(items, 0.20, 0.18, 0.34, 0.32, 6, 13, '#5c646d', { shadow: false, w: 0.45 });
    for (const [su, sv] of [[0.21, 0.19], [0.33, 0.19], [0.21, 0.31], [0.33, 0.31]]) line(items, [su, sv, 0.1], [su, sv, 6], '#3f474e', 0.9);
  },

  trees(items, r) {
    const pts = [];
    for (let i = 0; i < 7; i++) pts.push([(r() - 0.5) * 0.78, (r() - 0.5) * 0.78, 0.65 + r() * 0.5, r() < 0.5]);
    pts.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [u, v, s, conifer] of pts) treeSvg(items, r, u, v, s, conifer);
  },

  logs(items, r) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f8266', '#6e644d', 0.5);
    // Concrete timber sleepers beneath log deck
    for (const u of [-0.30, 0.14]) box(items, u, -0.30, u + 0.05, 0.22, 0.1, 1.0, '#9a9488', { shadow: false, w: 0.4 });
    logBeam(items, -0.1, -0.18, 0.62, 0.055, 1.0, 'u');
    logBeam(items, -0.06, -0.03, 0.62, 0.055, 1.0, 'u');
    logBeam(items, 0.02, 0.13, 0.66, 0.06, 1.0, 'u');
    logBeam(items, -0.14, -0.11, 0.6, 0.05, 8.2, 'u');
    logBeam(items, -0.08, 0.06, 0.64, 0.055, 8.2, 'u');
    logBeam(items, 0.16, 0.3, 0.5, 0.05, 1.0, 'v');
  },

  sawhall(items, r) {
    slab(items, -0.44, -0.38, 0.40, 0.38, 1.2, '#9a8e7a');
    // Timber-clad main sawmill hall with corrugated pitched roof
    box(items, -0.40, -0.32, 0.28, 0.30, 1.2, 17, '#a0784a', { corrugated: true, plinth: true, shadow: false });
    windowGrid(items, -0.40, -0.32, 0.28, 0.30, 4.5, 15, 3, 1, r, { litChance: 0.36, dark: '#362719', darkR: '#473421' });
    gable(items, -0.44, -0.36, 0.32, 0.34, 17, 9, 'u', '#6e3b2a', { vent: true });
    // Iconic toothed circular saw blade emblem on front wall
    items.push({ d: discD(0.02, 0.302, 8.8, 6.8), fill: '#c8d0d8', stroke: '#3a424a', w: 0.75 });
    items.push({ d: discD(0.02, 0.302, 8.8, 1.6), fill: '#3a424a' });
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2;
      line(items, [0.02, 0.302, 8.8], [0.02 + (6.6 * Math.cos(t)) / HALF_W, 0.302, 8.8 + 6.6 * Math.sin(t)], '#5b636a', 0.45);
    }
    // Cyclone sawdust collector tower + exhaust duct + golden sawdust pile
    cyl(items, 0.32, -0.18, 0.07, 10, 26, '#7e8892', 0.065, { shadow: false });
    cyl(items, 0.32, -0.18, 0.065, 26, 30, '#8e98a2', 0.025, { shadow: false });
    line(items, [0.22, -0.18, 16], [0.32, -0.18, 22], '#525c66', 1.6);
    for (const [su, sv] of [[0.27, -0.23], [0.37, -0.23], [0.27, -0.13], [0.37, -0.13]]) line(items, [su, sv, 1.2], [su, sv, 10], '#475569', 0.8);
    mound(items, r, 0.28, 0.24, 0.13, 4.5, '#d4b370');
  },

  planks(items, r) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f8266', '#6e644d', 0.5);
    for (let s = 0; s < 2; s++) {
      const u0 = -0.34 + s * 0.36;
      contactShadow(items, u0, -0.22, u0 + 0.28, 0.20, 0.12, -0.03, 0.03);
      for (let k = 0; k < 4; k++) {
        box(items, u0, -0.22, u0 + 0.28, 0.2, 0.2 + k * 2.2, 0.2 + k * 2.2 + 2.0, k % 2 ? PAL.wood : shade(PAL.wood, 0.88), { shadow: false, w: 0.42 });
      }
      // Steel strapping bands around lumber bundle
      line(items, [u0 + 0.07, 0.202, 0.2], [u0 + 0.07, 0.202, 9.0], '#3f474e', 0.55);
      line(items, [u0 + 0.21, 0.202, 0.2], [u0 + 0.21, 0.202, 9.0], '#3f474e', 0.55);
    }
    // Leaning boards + small yellow yard gantry frame
    for (let i = 0; i < 3; i++) line(items, [-0.38 + i * 0.06, 0.3, 0.1], [-0.3 + i * 0.06, 0.18, 12], shade(PAL.wood, 1.06), 2.0);
    gantryCrane(items, -0.38, 0.36, -0.28, 0.24, 16, '#c27824');
  },

  pump(items, r, style) {
    face(items, [-0.42, -0.42, 0.1, 0.42, -0.42, 0.1, 0.42, 0.42, 0.1, -0.42, 0.42, 0.1], '#7d7466', '#61594e', 0.5);
    const tilt = (r() - 0.5) * 5;
    slab(items, -0.34, -0.20, 0.34, 0.18, 1.8, PAL.concrete);
    // Motor housing on right side of pad
    box(items, 0.12, -0.10, 0.28, 0.10, 1.8, 7.5, '#525c66', { shadow: false, w: 0.45 });
    // Braced steel Samson post (A-frame)
    line(items, [-0.14, 0.12, 1.8], [0, 0.02, 22], '#373f47', 2.0);
    line(items, [0.14, 0.12, 1.8], [0, 0.02, 22], '#373f47', 2.0);
    line(items, [0, -0.14, 1.8], [0, 0.02, 22], '#4b5563', 1.4);
    line(items, [-0.07, 0.07, 12], [0.07, 0.07, 12], '#525c66', 0.9);
    // Walking beam + arched horsehead
    line(items, [-0.22, 0.02, 22 - tilt], [0.22, 0.02, 22 + tilt], '#d97706', 3.0);
    line(items, [-0.22, 0.02, 22 - tilt - 1.5], [-0.22, 0.02, 22 - tilt + 7.5], '#d97706', 3.2);
    line(items, [-0.22, 0.02, 22 - tilt + 7.5], [-0.28, 0.02, 22 - tilt + 3.5], '#b45309', 2.2);
    // Bridle cable down to wellhead stuffing box
    line(items, [-0.26, 0.02, 22 - tilt + 3.5], [-0.26, 0.02, 1.8], '#2c333a', 0.7);
    // Counterweight crank & pitman arm
    items.push({ d: discD(0.22, 0.02, 11, 4.5), fill: '#4b5563', stroke: '#1f2937', w: 0.75 });
    line(items, [0.22, 0.02, 22 + tilt], [0.22, 0.02, 11], '#26303a', 1.2);
    // Well-head flowline manifold & red shutoff valve
    line(items, [-0.30, 0.26, 1.4], [0.32, 0.26, 1.4], PAL.steelDark, 2.0);
    line(items, [0.32, 0.26, 1.4], [0.32, 0.38, 1.4], PAL.steelDark, 2.0);
    items.push({ d: discD(0.18, 0.26, 4.0, 2.2), fill: '#dc2626', stroke: '#7f1d1d', w: 0.55 });
    line(items, [0.18, 0.26, 1.4], [0.18, 0.26, 4.0], '#475569', 0.8);
  },

  tank(items, r, style) {
    // Concrete containment bund wall
    slab(items, -0.45, -0.45, 0.45, 0.45, 1.6, '#9c968a');
    face(items, [-0.41, -0.41, 1.65, 0.41, -0.41, 1.65, 0.41, 0.41, 1.65, -0.41, 0.41, 1.65], '#8a847a', '#6b665d', 0.45);
    tank(items, -0.10, 0.02, 0.28, 18, '#dcd9d2', { stripe: '#b45309', rings: 2 });
    tank(items, 0.27, 0.24, 0.11, 10, '#cecac2', { rings: 1 });
    line(items, [-0.10, 0.02, 2.4], [0.27, 0.24, 2.4], PAL.steelDark, 1.6);
    line(items, [0.27, 0.24, 2.4], [0.42, 0.24, 2.4], PAL.steelDark, 1.4);
    // Pipe flange collars (#334155)
    for (const [fu, fv] of [[0.09, 0.13], [0.34, 0.24]]) {
      line(items, [fu, fv - 0.02, 1.9], [fu, fv + 0.02, 2.9], '#334155', 1.4);
    }
  },

  tanks(items, r, style) {
    slab(items, -0.45, -0.45, 0.45, 0.45, 1.4, '#9c968a');
    face(items, [-0.41, -0.41, 1.45, 0.41, -0.41, 1.45, 0.41, 0.41, 1.45, -0.41, 0.41, 1.45], '#8a847a', '#6b665d', 0.45);
    tank(items, -0.20, -0.18, 0.18, 15, '#e4e1da', { stripe: '#c2410c', rings: 2 });
    tank(items, 0.16, -0.14, 0.16, 13, '#d8d4cc', { rings: 1 });
    tank(items, -0.12, 0.20, 0.15, 13, '#d8d4cc', { rings: 1 });
    tank(items, 0.20, 0.22, 0.135, 17, '#cfcbc2', { stripe: '#2563eb', rings: 2 });
    // Overhead pipe bridge & ground manifold with pipe flange collars (#334155)
    line(items, [-0.20, -0.18, 14], [0.16, -0.14, 12.5], '#64748b', 1.2);
    line(items, [-0.20, -0.18, 2.2], [-0.12, 0.20, 2.2], PAL.steelDark, 1.2);
    line(items, [0.16, -0.14, 2.2], [0.20, 0.22, 2.2], PAL.steelDark, 1.2);
    for (const [fu, fv, fz] of [[-0.02, -0.16, 13.2], [-0.16, 0.01, 2.2], [0.18, 0.04, 2.2]]) {
      line(items, [fu - 0.015, fv, fz - 0.5], [fu + 0.015, fv, fz + 0.5], '#334155', 1.35);
    }
  },

  column(items, r, style) {
    slab(items, -0.44, -0.44, 0.44, 0.44, 2.4, '#80827d');
    // Main catalytic cracking / distillation column with multi-level catwalk platforms
    cyl(items, -0.14, -0.08, 0.115, 2.4, 55, '#bec3c9', 0.098, { rings: 4, shadow: false });
    // Rust/oil-drip weathering streaks on column shell
    line(items, [-0.04, -0.04, 52], [-0.03, -0.04, 28], 'rgba(92, 53, 28, 0.28)', 0.75);
    line(items, [-0.14, 0.03, 46], [-0.14, 0.03, 18], 'rgba(92, 53, 28, 0.28)', 0.75);
    domeCap(items, -0.14, -0.08, 0.098, 55, 4, '#cfd4da');
    for (let z = 12; z <= 48; z += 12) {
      cylBand(items, -0.14, -0.08, 0.135, z, '#8c949c', 0.48);
      line(items, [-0.27, -0.08, z + 2.4], [-0.01, -0.08, z + 2.4], '#525c66', 0.65);
      line(items, [-0.27, -0.08, z], [-0.27, -0.08, z + 2.4], '#525c66', 0.6);
      line(items, [-0.01, -0.08, z], [-0.01, -0.08, z + 2.4], '#525c66', 0.6);
    }
    // Caged vertical access ladder up main column
    line(items, [-0.26, -0.08, 3], [-0.24, -0.08, 55], '#4b5563', 0.7);
    for (let z = 6; z <= 52; z += 3.5) {
      line(items, [-0.27, -0.10, z], [-0.23, -0.06, z], '#64748b', 0.45);
    }
    // Secondary fractionator column + overhead vapor line
    cyl(items, 0.18, 0.08, 0.085, 2.4, 42, '#aeb4bc', 0.075, { rings: 3, shadow: false });
    domeCap(items, 0.18, 0.08, 0.075, 42, 3, '#bec4cc');
    cylBand(items, 0.18, 0.08, 0.10, 28, '#8c949c', 0.45);
    line(items, [-0.14, -0.08, 44], [0.18, 0.08, 42], '#4b5563', 1.6);
    // Pipe flange collars (#334155)
    line(items, [0.02, 0.0, 42.2], [0.02, 0.0, 43.8], '#334155', 1.4);
    // Horizontal shell-and-tube condenser drum + elevated steel pipe rack
    box(items, 0.14, -0.26, 0.34, -0.10, 2.4, 9.5, '#959fa8', { corrugated: true, shadow: false, w: 0.48 });
    for (const pu of [-0.36, -0.12, 0.14]) line(items, [pu, 0.30, 2.4], [pu, 0.30, 10], '#475569', 1.0);
    line(items, [-0.38, 0.30, 9.8], [0.28, 0.30, 9.8], '#cbd5e1', 1.5);
    line(items, [-0.38, 0.30, 8.2], [0.28, 0.30, 8.2], '#eab308', 1.2);
    for (const fu of [-0.24, 0.02, 0.22]) {
      line(items, [fu, 0.30, 7.6], [fu, 0.30, 10.4], '#334155', 1.3);
    }
  },

  flare(items, r, style) {
    slab(items, -0.44, -0.44, 0.44, 0.44, 1.2, '#8a8d88');
    // Knockout drum & control shed
    box(items, -0.36, -0.28, -0.04, 0.06, 1.2, 10, '#7c828a', { corrugated: true, shadow: false });
    gable(items, -0.38, -0.30, -0.02, 0.08, 10, 4.5, 'u', PAL.slate);
    // Horizontal gas separator drum
    cyl(items, -0.22, 0.24, 0.065, 1.2, 8.5, '#a8b0b8', 0.065, { shadow: false });
    line(items, [-0.16, 0.24, 5], [0.06, 0.06, 5], '#4b5563', 1.6);
    // Tall steel flare derrick with tripod lattice braces & wind-shield tip (~50px flame)
    cyl(items, 0.06, 0.06, 0.038, 1.2, 47, '#525960', 0.028, { shadow: false });
    cylBand(items, 0.06, 0.06, 0.044, 46, '#94a3b8', 0.45);
    const legs = [[-0.14, 0.14], [0.26, 0.14], [0.06, 0.26]];
    for (const [u, v] of legs) {
      line(items, [u, v, 1.2], [0.06, 0.06, 36], '#475569', 0.9);
      line(items, [(u + 0.06) / 2, (v + 0.06) / 2, 18], [0.06, 0.06, 18], '#64748b', 0.55);
    }
    // Layered flare flame
    items.push({ d: uEllipseD(0.06, 0.06, 50.5, 2.8 / HALF_W, 5.6), fill: PAL.flame, stroke: '#c2410c', w: 0.5 });
    items.push({ d: uEllipseD(0.06, 0.06, 49.5, 1.3 / HALF_W, 2.8), fill: PAL.flameLight });
  },

  oreheap(items, r, style) {
    const dark = style === 'copper' ? PAL.copper : style === 'diamond' ? '#7a8a92' : PAL.iron;
    const light = style === 'copper' ? PAL.copperLight : style === 'diamond' ? '#b9c6c9' : PAL.ironLight;
    box(items, -0.44, -0.42, 0.34, -0.34, 0.1, 3.0, '#847e75', { shadow: false, w: 0.45 });
    mound(items, r, -0.12, 0.08, 0.26, 11.5, dark);
    mound(items, r, 0.24, 0.20, 0.16, 7.2, light);
    for (let i = 0; i < 3; i++) {
      const [u, v] = [-0.30 + r() * 0.58, -0.26 + r() * 0.56];
      items.push({ d: uvEllipseD(u, v, 1.2, 0.036, 0.028), fill: light, stroke: shade(dark, 0.55), w: 0.45 });
    }
    conveyor(items, [-0.38, -0.32, 3.0], [0.16, 0.04, 13], light);
  },

  yard(items, r, style) {
    face(items, [-0.47, -0.47, 0.1, 0.47, -0.47, 0.1, 0.47, 0.47, 0.1, -0.47, 0.47, 0.1], '#787771', '#5f5e58', 0.5);
    // Yellow safety lane markings
    line(items, [-0.42, 0.14, 0.15], [0.42, 0.14, 0.15], '#eab308', 0.65);
    // Corrugated intermodal shipping containers
    const cols = ['#b45309', '#1d4ed8', '#15803d', '#b91c1c', '#b08d4a'];
    for (let i = 0; i < 4; i++) {
      const u = -0.36 + (i % 2) * 0.36, v = -0.32 + Math.floor(i / 2) * 0.24;
      box(items, u, v, u + 0.28, v + 0.15, 0.15, 6.2 + (i % 2) * 2.0, cols[i], { corrugated: true, ribStep: 0.055, w: 0.45 });
    }
    // Overhead yellow gantry crane spanning container yard
    gantryCrane(items, -0.38, 0.34, -0.34, 0.08, 16.5, '#d97706');
    // Stacked steel pipes in front-right
    for (let i = 0; i < 3; i++) logBeam(items, 0.08, 0.34 - i * 0.055, 0.42, 0.028, 0.6 + i * 1.1, 'u', '#8d97a0');
  },

  blast(items, r, style) {
    slab(items, -0.44, -0.44, 0.44, 0.44, 2.0, '#6c6f73');
    // Cast-house base plinth with slag runner
    box(items, -0.40, -0.38, 0.38, 0.36, 2.0, 7.5, '#54595e', { corrugated: true, shadow: false });
    // Central blast furnace shaft + tapered top stack + bleeder valves
    cyl(items, -0.06, 0.04, 0.23, 7.5, 39, '#6b5b52', 0.165, { rings: 3, shadow: false });
    cylBand(items, -0.06, 0.04, 0.245, 16, '#8f8a7f', 0.5); // bustle pipe ring
    cyl(items, -0.06, 0.04, 0.155, 39, 57, '#4c4f52', 0.09, { rings: 2, shadow: false });
    cylBand(items, -0.06, 0.04, 0.11, 57.5, '#9a958b', 0.5);
    line(items, [-0.10, 0.04, 57.5], [-0.10, 0.04, 63], '#475569', 1.0);
    line(items, [-0.02, 0.04, 57.5], [-0.02, 0.04, 63], '#475569', 1.0);
    // Twin Cowper hot-blast stoves with dome caps
    cyl(items, 0.26, -0.20, 0.095, 7.5, 34, '#8a857c', 0.088, { rings: 2, shadow: false });
    domeCap(items, 0.26, -0.20, 0.088, 34, 3.5, '#9b968d');
    cyl(items, 0.24, 0.24, 0.082, 7.5, 29, '#827d75', 0.076, { rings: 2, shadow: false });
    domeCap(items, 0.24, 0.24, 0.076, 29, 3.0, '#949087');
    // Hot-blast main & downcomer pipes
    line(items, [0.26, -0.20, 34], [-0.06, 0.04, 34], '#3f474e', 2.2);
    line(items, [0.24, 0.24, 28], [0.26, -0.20, 28], '#3f474e', 1.6);
    // Glowing molten iron tap hole + slag trough
    face(items, [-0.16, 0.362, 2.5, 0.04, 0.362, 2.5, 0.04, 0.362, 6.8, -0.16, 0.362, 6.8], '#ef4444', '#991b1b', 0.5);
    face(items, [-0.12, 0.363, 3.2, 0.0, 0.363, 3.2, 0.0, 0.363, 5.8, -0.12, 0.363, 5.8], '#fde68a');
    face(items, [-0.18, 0.37, 2.1, 0.08, 0.37, 2.1, 0.14, 0.44, 2.1, -0.10, 0.44, 2.1], PAL.flame, '#b45309', 0.45);
    // Inclined charging skip bridge
    line(items, [-0.42, -0.34, 18], [-0.08, 0.02, 47], '#475569', 2.2);
    line(items, [-0.42, -0.34, 20], [-0.08, 0.02, 49], '#64748b', 0.8);
  },

  pit(items, r, style) {
    const rim = '#b4aea2';
    const levels = [
      { b: 0.46, z: 0, col: rim },
      { b: 0.34, z: -3.5, col: '#a39d90' },
      { b: 0.22, z: -7, col: '#8c867a' },
      { b: 0.1, z: -10.5, col: '#615c53' },
    ];
    const top = (b, z, col, stroke) => face(items, [-b, -b, z, b, -b, z, b, b, z, -b, b, z], col, stroke || shade(col, 0.62), 0.5);
    face(items, [-0.46, 0.46, 0, 0.46, 0.46, 0, 0.46, 0.46, 4.5, -0.46, 0.46, 4.5], shade(rim, 0.74), shade(rim, 0.48), 0.5);
    face(items, [0.46, -0.46, 0, 0.46, 0.46, 0, 0.46, 0.46, 4.5, 0.46, -0.46, 4.5], shade(rim, 0.88), shade(rim, 0.52), 0.5);
    top(levels[0].b, levels[0].z, levels[0].col);
    for (let i = 1; i < levels.length; i++) {
      const p0 = levels[i - 1], p1 = levels[i];
      const wc = shade(p1.col, 0.9);
      face(items, [-p1.b, -p1.b, p0.z, p1.b, -p1.b, p0.z, p1.b, -p1.b, p1.z, -p1.b, -p1.b, p1.z], wc, shade(wc, 0.58), 0.5);
      face(items, [-p1.b, -p1.b, p0.z, -p1.b, p1.b, p0.z, -p1.b, p1.b, p1.z, -p1.b, -p1.b, p1.z], shade(wc, 0.76), shade(wc, 0.52), 0.5);
      if (i === 1) {
        face(items, [-p1.b, -p1.b + 0.01, p0.z - 2, p1.b, -p1.b + 0.01, p0.z - 2, p1.b, -p1.b + 0.01, p0.z - 3.2, -p1.b, -p1.b + 0.01, p0.z - 3.2], shade(wc, 1.18), null);
      }
      top(p1.b, p1.z, p1.col);
    }
    // Gravel haul ramp switchbacking down into the pit
    face(items, [-0.44, 0.24, 4.4, -0.3, 0.12, 4.4, -0.13, 0.02, -6.4, -0.27, 0.14, -6.4], '#c0b6a4', '#857d6e', 0.5);
    line(items, [-0.44, 0.24, 4.4], [-0.27, 0.14, -6.4], '#dcd2be', 0.65);
    // Shot rock boulders along rim
    for (let i = 0; i < 5; i++) {
      const a = (0.5 + i * 1.15 + r() * 0.4) % (Math.PI * 2);
      const bu = Math.cos(a) * 0.38, bv = Math.sin(a) * 0.38;
      items.push({ d: uvEllipseD(bu, bv, 5.2, 0.055, 0.042), fill: i % 2 ? '#c9c3b4' : '#a49d8e', stroke: '#756f63', w: 0.45 });
    }
    // Corrugated crusher hut + hopper + discharge belt on back rim
    box(items, -0.44, -0.44, -0.22, -0.22, 4.5, 13.5, '#8f887a', { corrugated: true, shadow: false });
    gable(items, -0.46, -0.46, -0.20, -0.20, 13.5, 4.5, 'u', PAL.slate);
    box(items, -0.38, -0.38, -0.26, -0.26, 16, 19.5, '#64707c', { shadow: false, w: 0.42 });
    // Tiny yellow quarry excavator on middle bench
    box(items, 0.04, 0.04, 0.16, 0.14, -3.4, -0.2, '#eab308', { shadow: false, w: 0.42 });
    line(items, [0.10, 0.09, -0.2], [0.22, 0.02, 2.4], '#ca8a04', 1.2);
  },

  kiln(items, r, style) {
    slab(items, -0.45, -0.45, 0.45, 0.45, 1.0, '#aba394');
    // Rotary kiln: inclined steel drum on 3 concrete piers with riding tyres & drive gear
    const A = [-0.34, -0.06, 8.5], B = [0.30, -0.06, 13.8];
    for (const t of [0.24, 0.52, 0.8]) {
      const u = A[0] + (B[0] - A[0]) * t, v = A[1] + (B[1] - A[1]) * t, z = A[2] + (B[2] - A[2]) * t;
      box(items, u - 0.055, v - 0.055, u + 0.055, v + 0.055, 1.0, z - 3.2, '#7c766c', { shadow: false, w: 0.45 });
    }
    line(items, A, B, '#4e4a44', 9.6);
    line(items, A, B, '#c2bcb0', 6.8);
    line(items, [A[0], A[1], A[2] + 2.5], [B[0], B[1], B[2] + 2.5], '#e6e1d6', 2.0);
    // Steel riding tyres (support rings) along drum
    for (const t of [0.28, 0.54, 0.78]) {
      const u = A[0] + (B[0] - A[0]) * t, v = A[1] + (B[1] - A[1]) * t, z = A[2] + (B[2] - A[2]) * t;
      items.push({ d: uEllipseD(u, v, z, 3.8 / HALF_W, 3.8), stroke: '#5c5850', w: 1.1 });
    }
    items.push({ d: uEllipseD(B[0], B[1], B[2], 3.5 / HALF_W, 3.5), fill: '#8c867b', stroke: '#4c4741', w: 0.65 });
    items.push({ d: uEllipseD(B[0], B[1], B[2], 2.0 / HALF_W, 2.0), fill: '#3f3b36' });
    // Preheater feed tower at low end + burner hood flame at discharge end
    box(items, -0.46, -0.26, -0.26, -0.02, 1.0, 15, '#968f82', { corrugated: true, shadow: false });
    gable(items, -0.48, -0.28, -0.24, 0.0, 15, 4.5, 'u', PAL.slate);
    face(items, [B[0] + 0.04, B[1] - 0.03, B[2] - 1.2, B[0] + 0.11, B[1] - 0.06, B[2] + 1.6, B[0] + 0.04, B[1] - 0.09, B[2] + 0.4], PAL.flame, null);
    items.push({ d: uvEllipseD(B[0] + 0.12, B[1] - 0.06, B[2] + 1.4, 0.026, 0.02), fill: PAL.flameLight });
    // Brick pallets & collared exhaust stack
    for (let i = 0; i < 2; i++) box(items, 0.14 + i * 0.15, 0.28, 0.26 + i * 0.15, 0.40, 1.0, 3.8 + i, '#b57258', { shadow: false, w: 0.42 });
    smokestack(items, 0.30, -0.30, 0.065, 0.048, 1.0, 29, '#8a857c', { ladder: false, rings: 1 });
  },

  oreyard(items, r, style) {
    face(items, [-0.47, -0.47, 0.1, 0.47, -0.47, 0.1, 0.47, 0.47, 0.1, -0.47, 0.47, 0.1], '#6a625a', '#524c46', 0.5);
    box(items, -0.45, -0.45, 0.44, -0.39, 0.1, 3.0, '#7d776f', { shadow: false, w: 0.45 });
    mound(items, r, -0.12, 0.06, 0.25, 9.5, PAL.iron);
    mound(items, r, 0.24, -0.06, 0.17, 8, PAL.ironLight);
    // Overhead steel gantry crane over ore yard
    gantryCrane(items, -0.38, 0.36, -0.32, 0.22, 18, '#b45309');
    // Narrow-gauge ore railway with sleepers & hopper cars
    line(items, [-0.44, 0.32, 0.2], [0.42, 0.32, 0.2], '#3f444a', 0.9);
    line(items, [-0.44, 0.38, 0.2], [0.42, 0.38, 0.2], '#3f444a', 0.9);
    for (let i = 0; i < 3; i++) {
      const u = -0.36 + i * 0.24;
      box(items, u, 0.28, u + 0.17, 0.40, 1.2, 5.2, i % 2 ? '#8a4c3a' : '#64707c', { shadow: false, w: 0.45 });
      face(items, [u + 0.02, 0.30, 5.25, u + 0.15, 0.30, 5.25, u + 0.15, 0.38, 5.25, u + 0.02, 0.38, 5.25], PAL.iron);
    }
  },

  barn(items, r, style) {
    slab(items, -0.38, -0.28, 0.30, 0.28, 1.0, '#968f83');
    box(items, -0.34, -0.24, 0.26, 0.24, 1.0, 14.5, periodThemeActive() ? '#8a6a45' : '#a93226', periodThemeActive() ? { shadow: false } : { corrugated: true, ribStep: 0.085, shadow: false });
    // Crisp white timber trim & X-braced sliding barn door
    face(items, [-0.34, 0.241, 1.0, 0.26, 0.241, 1.0, 0.26, 0.241, 2.4, -0.34, 0.241, 2.4], PAL.white);
    face(items, [-0.11, 0.242, 1.0, 0.14, 0.242, 1.0, 0.14, 0.242, 9.6, -0.11, 0.242, 9.6], shade(periodThemeActive() ? '#8a6a45' : '#a93226', 0.62), PAL.white, 0.65);
    line(items, [-0.11, 0.243, 1.0], [0.14, 0.243, 9.6], PAL.white, 0.7);
    line(items, [-0.11, 0.243, 9.6], [0.14, 0.243, 1.0], PAL.white, 0.7);
    // Hayloft window on right gable
    face(items, [0.261, -0.06, 9.0, 0.261, 0.06, 9.0, 0.261, 0.06, 13.0, 0.261, -0.06, 13.0], '#38201a', PAL.white, 0.55);
    gable(items, -0.38, -0.28, 0.30, 0.28, 14.5, 10, 'u', periodThemeActive() ? '#7a6a48' : PAL.slate);
    // Rooftop ventilation cupola
    box(items, -0.10, -0.06, 0.02, 0.06, 23.5, 26.8, '#e8e4dc', { shadow: false, w: 0.42 });
    gable(items, -0.12, -0.08, 0.04, 0.08, 26.8, 2.6, 'u', PAL.slate, { ribs: false, w: 0.42 });
    // Golden hay bales beside barn
    for (let i = 0; i < 2; i++) {
      const u = 0.29 + i * 0.10;
      items.push({ d: uvEllipseD(u, 0.10, 2.0, 0.058, 0.048), fill: '#d9b25a', stroke: '#9c7d32', w: 0.45 });
      items.push({ d: uvEllipseD(u, 0.10, 4.0, 0.058, 0.048), fill: '#e6c56e', stroke: '#9c7d32', w: 0.45 });
    }
  },

  field(items, r, style) {
    const wheat = style !== 'maize';
    const soil = wheat ? '#c9a94a' : '#7f9a46';
    face(items, [-0.44, -0.44, 0.2, 0.44, -0.44, 0.2, 0.44, 0.44, 0.2, -0.44, 0.44, 0.2], soil, shade(soil, 0.76), 0.5);
    for (let i = -0.36; i <= 0.37; i += 0.09) {
      line(items, [i, -0.4, 0.35], [i, 0.4, 0.35], wheat ? '#a8873a' : '#5f7d34', 0.75);
    }
    if (wheat) {
      for (let i = 0; i < 14; i++) {
        const u = -0.38 + r() * 0.76, v = -0.38 + r() * 0.76;
        line(items, [u, v, 0.3], [u, v, 2.6], '#e2be62', 0.65);
      }
    } else {
      for (let i = 0; i < 12; i++) {
        const u = -0.38 + r() * 0.76, v = -0.38 + r() * 0.76;
        line(items, [u, v, 0.3], [u, v, 3.4], '#4f8a2f', 0.75);
      }
    }
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, 0.44, 0.2], [t, 0.44, 3], '#8a6b45', 0.65);
      line(items, [0.44, t, 0.2], [0.44, t, 3], '#8a6b45', 0.65);
    }
    line(items, [-0.44, 0.44, 2.4], [0.44, 0.44, 2.4], '#a8875c', 0.55);
    line(items, [0.44, -0.44, 2.4], [0.44, 0.44, 2.4], '#a8875c', 0.55);
  },

  silo(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#7fa24e', '#63823c', 0.5);
    // Twin galvanized grain silos with dome caps, seam bands, ladder & overhead auger
    const pd = periodThemeActive();
    tank(items, -0.14, -0.08, 0.145, pd ? 22 : 29, pd ? '#b09a74' : '#cdd3d8', { rings: pd ? 1 : 3 });
    tank(items, 0.16, 0.12, 0.115, pd ? 17 : 23, pd ? '#a48e68' : '#bec5cc', { rings: pd ? 1 : 2 });
    if (!pd) line(items, [-0.14, -0.08, 27], [0.16, 0.12, 22], '#64748b', 1.3);
    // Feed shed beside silos
    box(items, -0.44, 0.16, -0.26, 0.34, 0.1, 8.5, pd ? '#8a7656' : '#9b8c7a', pd ? {} : { corrugated: true });
    gable(items, -0.46, 0.14, -0.24, 0.36, 8.5, 4, 'u', pd ? '#7a6a48' : PAL.slate);
    // Grazing cattle
    for (let i = 0; i < 3; i++) {
      const u = -0.24 + i * 0.14, v = 0.34;
      box(items, u, v, u + 0.068, v + 0.035, 0.2, 2.5, '#fafafa', { shadow: false, w: 0.4 });
      box(items, u + 0.064, v, u + 0.092, v + 0.03, 0.2, 2.0, '#2a2a28', { shadow: false, w: 0.4 });
    }
  },

  factory(items, r, style) {
    // Grounded concrete industrial slab
    slab(items, -0.45, -0.42, 0.44, 0.42, 1.2, '#9a948a');
    // Main brick & steel factory hall (stepped multi-wing layout)
    box(items, -0.42, -0.38, 0.18, 0.26, 1.2, 20, '#966b5c', { courses: true, plinth: true, shadow: false });
    windowGrid(items, -0.42, -0.38, 0.18, 0.26, 4.5, 18.2, 4, 2, r, { litChance: 0.26, lit: '#f5cf86' });
    // True glazed northlight sawtooth roof with mullions & front triangular gables
    sawtooth(items, -0.43, -0.39, 0.19, 0.27, 20, 3, 8.2, PAL.slate, '#c8e0ea');
    // Stepped lower concrete/steel dispatch & office wing on right
    box(items, 0.18, -0.26, 0.40, 0.32, 1.2, 13.5, '#b0a99e', { parapet: true, plinth: true, shadow: false });
    windowGrid(items, 0.18, -0.26, 0.40, 0.32, 5.5, 12, 2, 1, r, { litChance: 0.38, left: false, right: true });
    // Loading dock bays with roll-up shutters, safety bollards & steel canopies
    loadingBay(items, 'left', 0.26, -0.32, -0.08, 1.2, 9.5, { open: 0.45, canopy: true });
    loadingBay(items, 'left', 0.32, 0.22, 0.36, 1.2, 8.5, { open: 0.0, canopy: true });
    // Rooftop exhaust vents & ductwork on lower wing
    cyl(items, -0.26, -0.06, 0.042, 28, 32.5, '#6c757e', 0.036, { shadow: false });
    cyl(items, -0.02, -0.06, 0.042, 28, 32.5, '#6c757e', 0.036, { shadow: false });
    box(items, 0.23, -0.14, 0.35, 0.08, 13.5, 16.5, '#8c96a0', { shadow: false, w: 0.42 });
  },

  bankFront(items, r, style) {
    slab(items, -0.43, -0.43, 0.41, 0.45, 1.0, '#b9b09c');
    box(items, -0.40, -0.40, 0.38, 0.36, 1.0, 20.5, '#d8cfbc', { courses: true, parapet: true, shadow: false });
    // Recessed classical portico with 4 fluted columns & pediment
    face(items, [-0.28, 0.361, 1.0, 0.18, 0.361, 1.0, 0.18, 0.361, 19, -0.28, 0.361, 19], '#c7bda6', '#9a8f7a', 0.5);
    for (let i = 0; i < 4; i++) {
      const u = -0.24 + i * 0.12;
      box(items, u, 0.34, u + 0.055, 0.40, 1.0, 15.5, '#e8dfd0', { shadow: false, w: 0.42 });
      box(items, u - 0.01, 0.33, u + 0.065, 0.41, 15.5, 16.7, '#f2ead8', { shadow: false, w: 0.42 });
    }
    face(items, [-0.30, 0.32, 16.8, 0.20, 0.32, 16.8, 0.20, 0.41, 16.8, -0.30, 0.41, 16.8], '#e8dfd0', '#9a8f7a', 0.48);
    gable(items, -0.33, 0.29, 0.23, 0.41, 16.8, 6, 'v', '#c9bfa8', { ribs: false });
    // Bronze doors + stone steps
    face(items, [-0.10, 0.362, 1.0, 0.06, 0.362, 1.0, 0.06, 0.362, 11.5, -0.10, 0.362, 11.5], '#4a3a2f', '#2a211b', 0.5);
    face(items, [-0.34, 0.36, 0.1, 0.24, 0.36, 0.1, 0.24, 0.46, 0.1, -0.34, 0.46, 0.1], '#c2b8a2', '#9a8f7a', 0.48);
    // Roof balustrade piers
    for (let i = 0; i < 3; i++) box(items, -0.36 + i * 0.26, -0.36, -0.24 + i * 0.26, -0.20, 20.5, 22.5, '#cfc5b0', { shadow: false, w: 0.42 });
  },

  bankSide(items, r, style) {
    slab(items, -0.43, -0.43, 0.39, 0.39, 1.0, '#b9b09c');
    box(items, -0.40, -0.40, 0.36, 0.36, 1.0, 16.5, '#d3cab6', { courses: true, shadow: false });
    for (let i = 0; i < 3; i++) {
      const u = -0.30 + i * 0.20;
      face(items, [u, 0.362, 3.5, u + 0.10, 0.362, 3.5, u + 0.10, 0.362, 13, u, 0.362, 13], '#2d3d4b', '#877d69', 0.48);
      items.push({ d: uEllipseD(u + 0.05, 0.362, 13, 3.1 / HALF_W, 2.2), fill: '#2d3d4b', stroke: '#877d69', w: 0.45 });
      const v = -0.30 + i * 0.20;
      face(items, [0.361, v, 3.5, 0.361, v + 0.10, 3.5, 0.361, v + 0.10, 13, 0.361, v, 13], '#3d5163', '#877d69', 0.48);
    }
    gable(items, -0.43, -0.43, 0.39, 0.39, 16.5, 7, 'u', '#c9bfa8', { ribs: false });
    box(items, -0.10, -0.06, 0.10, 0.10, 20.5, 23.5, '#d3cab6', { shadow: false, w: 0.45 });
    gable(items, -0.13, -0.09, 0.13, 0.13, 23.5, 3.4, 'v', '#b9ae97', { ribs: false, w: 0.45 });
  },

  rubber(items, r, style) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const u = -0.28 + col * 0.34 + (row % 2) * 0.06;
        const v = -0.3 + row * 0.3;
        items.push({ d: uvEllipseD(u - 0.02, v + 0.02, 0.15, 0.09, 0.08), fill: 'rgba(18,24,33,0.16)' });
        line(items, [u, v, 0.1], [u, v, 8], '#6b5238', 1.1);
        items.push({ d: uvEllipseD(u, v, 10, 0.1, 0.095), fill: '#4f8a45', stroke: '#356030', w: 0.52 });
        items.push({ d: uvEllipseD(u - 0.02, v - 0.02, 11.5, 0.055, 0.05), fill: '#6aa35c' });
        items.push({ d: uvEllipseD(u + 0.06, v, 1.4, 0.022, 0.018), fill: '#e7e2d6', stroke: '#8f8a7f', w: 0.4 });
      }
    }
    for (let i = 0; i < 5; i++) {
      const t = -0.42 + i * 0.21;
      items.push({ d: uvEllipseD(t, 0.44, 1.2, 0.05, 0.04), fill: '#5f8f3c', stroke: '#46702c', w: 0.4 });
    }
  },

  orchard(items, r, style) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const u = -0.26 + col * 0.34 + (row % 2) * 0.05;
        const v = -0.3 + row * 0.3;
        items.push({ d: uvEllipseD(u - 0.02, v + 0.02, 0.15, 0.09, 0.08), fill: 'rgba(18,24,33,0.16)' });
        line(items, [u, v, 0.1], [u, v, 7], '#6b5238', 1.0);
        items.push({ d: uvEllipseD(u, v, 9, 0.105, 0.1), fill: '#6f9f48', stroke: '#4c772f', w: 0.52 });
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + row;
          items.push({ d: uvEllipseD(u + Math.cos(a) * 0.05, v + Math.sin(a) * 0.05, 10.2, 0.018, 0.018), fill: '#d96b3a' });
        }
      }
    }
    for (let i = 0; i < 4; i++) items.push({ d: uvEllipseD(-0.4 + i * 0.16, 0.44, 1.2, 0.04, 0.03), fill: '#5f8f3c' });
  },

  maize(items, r, style) {
    face(items, [-0.44, -0.44, 0.2, 0.44, -0.44, 0.2, 0.44, 0.44, 0.2, -0.44, 0.44, 0.2], '#8a9a44', '#6f7d36', 0.5);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const u = -0.32 + col * 0.21 + (row % 2) * 0.04;
        const v = -0.32 + row * 0.21;
        line(items, [u, v, 0.3], [u, v, 7 + (col % 2) * 2], '#4f8a2f', 1.0);
        line(items, [u, v, 4], [u - 0.035, v, 6], '#6aa146', 0.65);
        line(items, [u, v, 5], [u + 0.035, v, 7], '#6aa146', 0.65);
        items.push({ d: uvEllipseD(u, v, 8.5 + (col % 2) * 2, 0.02, 0.026), fill: '#d9b25a', stroke: '#a8873a', w: 0.4 });
      }
    }
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, 0.44, 0.2], [t, 0.44, 3], '#8a6b45', 0.65);
    }
    line(items, [-0.44, 0.44, 2.4], [0.44, 0.44, 2.4], '#a8875c', 0.55);
  },

  pumpHouse(items, r, style) {
    slab(items, -0.38, -0.34, 0.36, 0.34, 1.1, '#92a39e');
    box(items, -0.32, -0.28, 0.30, 0.26, 1.1, 13.5, '#9b8c7a', { courses: true, plinth: true, shadow: false });
    windowGrid(items, -0.32, -0.28, 0.30, 0.26, 4, 11.5, 2, 1, r, { litChance: 0.4 });
    gable(items, -0.36, -0.32, 0.34, 0.30, 13.5, 7, 'u', PAL.slate, { vent: true });
    // Flanged suction & discharge pipes + red gate valve wheel
    line(items, [-0.34, 0.40, 1.8], [-0.34, 0.05, 1.8], PAL.steelDark, 2.8);
    items.push({ d: uvEllipseD(-0.34, 0.40, 1.8, 0.055, 0.045), fill: '#7c858e', stroke: '#3f474e', w: 0.55 });
    items.push({ d: uvEllipseD(-0.34, 0.40, 1.8, 0.028, 0.022), fill: '#2c333a' });
    line(items, [-0.34, 0.05, 1.8], [0.24, 0.05, 1.8], PAL.steelDark, 2.4);
    line(items, [0.34, 0.05, 1.8], [0.34, 0.05, 6.2], '#475569', 0.9);
    items.push({ d: discD(0.34, 0.05, 6.2, 2.6), fill: '#dc2626', stroke: '#7f1d1d', w: 0.55 });
  },

  waterTank(items, r, style) {
    // Squat concrete service reservoir with contact shadow, rib rings, walkway rail & water basin
    cyl(items, 0, 0, 0.30, 0.3, 15, '#b8c4c4', 0.28, { rings: 2 });
    items.push({ d: uvEllipseD(0, 0, 15, 0.28), fill: '#93b2b4', stroke: '#526b6d', w: 0.55 });
    items.push({ d: uvEllipseD(0, 0, 15.1, 0.21), fill: '#6f9fb5', stroke: '#4c7284', w: 0.48 });
    // Perimeter railing & access ladder
    line(items, [-0.28, 0.02, 15], [-0.28, 0.02, 19], '#526b6d', 0.7);
    line(items, [0.26, 0.02, 15], [0.26, 0.02, 19], '#526b6d', 0.7);
    line(items, [-0.28, 0.02, 19], [0.26, 0.02, 19], '#526b6d', 0.6);
    line(items, [-0.31, 0.02, 0.3], [-0.29, 0.02, 15], '#475569', 0.7);
    line(items, [-0.36, 0.28, 1.4], [-0.20, 0.02, 1.4], PAL.steelDark, 1.8);
  },

  pipeYard(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f9092', '#6f7075', 0.5);
    for (let i = 0; i < 3; i++) logBeam(items, -0.16, -0.2 + i * 0.1, 0.7, 0.045, 0.8, 'u', '#8d97a0');
    for (let i = 0; i < 2; i++) logBeam(items, -0.1, 0.16 + i * 0.1, 0.6, 0.04, 0.8 + i * 1.6, 'u', '#7c858e');
    // Spoked red valve wheel on riser
    items.push({ d: discD(0.34, 0.02, 6.5, 4), fill: '#c0392b', stroke: '#6b1f16', w: 0.65 });
    items.push({ d: discD(0.34, 0.02, 6.5, 1.2), fill: '#f8b4ac' });
    line(items, [0.34, 0.02, 0.1], [0.34, 0.02, 6.5], '#4c545c', 1.2);
  },

  towerTank(items, r, style) {
    slab(items, -0.34, -0.34, 0.34, 0.34, 1.6, '#9ca8a8');
    const legs = [[-0.26, -0.26], [0.26, -0.26], [0.26, 0.26], [-0.26, 0.26]];
    for (const [u, v] of legs) line(items, [u, v, 1.6], [u * 0.62, v * 0.62, 23], '#4f626a', 1.35);
    // Central vertical riser pipe
    cyl(items, 0, 0, 0.045, 1.6, 23, '#64748b', 0.045, { shadow: false });
    // Horizontal girts & diagonal X-bracing
    for (let t = 0; t < 2; t++) {
      const k0 = t / 2, k1 = (t + 1) / 2;
      const z0 = 1.6 + 21.4 * k0, z1 = 1.6 + 21.4 * k1;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        const s0 = 1 - k0 * 0.38, s1 = 1 - k1 * 0.38;
        line(items, [a[0] * s1, a[1] * s1, z1], [b[0] * s1, b[1] * s1, z1], '#4c5a60', 0.75);
        line(items, [a[0] * s0, a[1] * s0, z0], [b[0] * s1, b[1] * s1, z1], '#64748b', 0.5);
      }
    }
    // Elevated cylindrical tank with walkway balcony, band & conical dome roof
    cylBand(items, 0, 0, 0.30, 23.2, '#8f9ea0', 0.48);
    cyl(items, 0, 0, 0.275, 23.2, 35.5, '#b8c4c4', 0.26, { rings: 2, shadow: false });
    domeCap(items, 0, 0, 0.265, 35.5, 4.8, '#6f9fb5');
    line(items, [0, 0, 40.3], [0, 0, 44.5], '#4c5a60', 0.85);
    // Climbing ladder up front-left leg
    line(items, [-0.27, -0.27, 1.6], [-0.16, -0.16, 23.2], '#c9cfd2', 0.75);
    for (let z = 4; z < 22; z += 3) line(items, [-0.27 + z * 0.005, -0.27 + z * 0.005, z], [-0.22 + z * 0.005, -0.22 + z * 0.005, z], '#aab2b6', 0.45);
    line(items, [0.26, 0.26, 1.6], [0.44, 0.44, 1.6], PAL.steelDark, 1.6);
  },
};

/** Draw an industry scene onto a sprite context (origin = tile centre). Returns false without Path2D. */
export function drawIndustryScene(ctx, scene) {
  if (!industrySvgReady()) return false;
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

/** Whether the synchronous Path2D backend is available (browser). */
export function industrySvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** @returns {'vector'|'classic'} */
export function industryStyle() { return style; }

/**
 * Switch the industry art style. The sprite cache is cleared so the next frame repaints.
 * @param {'vector'|'classic'} s
 */
export function setIndustryStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  sprites.clear();
}

/** Persisted style: 'vector' by default, 'classic' only when the user opted out. */
let style = 'vector';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/**
 * Build the SVG scene of one industry tile.
 * @param {string} styleKey vector style from {@link industryVectorStyle}
 * @param {string} piece from {@link industryVectorPiece}
 * @param {number} variant 0..3 (deterministic heap/tree jitter)
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}} deterministic scene
 */
export function industryScene(styleKey, piece, variant) {
  const v = Math.abs(variant | 0) % 4;
  const r = texRng(v * 13 + piece.length * 101 + styleKey.length * 7);
  const g = GROUND[styleKey] || '#9a978f';
  const items = [];
  // Ground pad for the tile (items[0].fill MUST equal GROUND[styleKey])
  face(items, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], g, shade(g, 0.82), 0.55);
  // Subtle concrete apron inset so the pad does not look like flat empty ground
  face(items, [-0.43, -0.43, 0.04, 0.43, -0.43, 0.04, 0.43, 0.43, 0.04, -0.43, 0.43, 0.04], shade(g, 1.04), shade(g, 0.88), 0.4);
  (PIECES[piece] || PIECES.shed)(items, r, styleKey);
  return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/**
 * Standalone SVG document of an industry scene (inspection / tests), sprite space with y down.
 * @param {object} scene
 * @returns {string}
 */
export function industrySceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Sprite cache keyed by "style:piece:variant". */
const sprites = new Map();

/**
 * Vector industry tile sprite, or null when the caller must use the classic renderer
 * (classic style, no Path2D/document, or type not covered).
 * @param {string} styleKey vector style from {@link industryVectorStyle}
 * @param {string} piece from {@link industryVectorPiece}
 * @param {number} variant 0..3
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorIndustrySprite(styleKey, piece, variant) {
  if (style !== 'vector' || !industrySvgReady() || !COVERED.has(styleKey)) return null;
  const v = Math.abs(variant | 0) % 4;
  const key = styleKey + ':' + piece + ':' + v + (periodThemeActive() ? ':p' : '');
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = industryScene(styleKey, piece, v);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawIndustryScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/**
 * Resolve and draw one industry tile in vector style.
 * @param {string} typeId industry type id (e.g. 'coal_mine')
 * @param {number} dx local offset in the footprint @param {number} dy @param {number} w footprint width
 * @param {number} variant sprite variant for deterministic detail jitter
 * @returns {{sprite:import('../../sprites/canvas.js').Sprite, piece:string}|null} null = use the classic renderer
 */
export function vectorIndustryTile(typeId, dx, dy, w, variant) {
  if (style !== 'vector' || !industrySvgReady()) return null;
  const key = industryVectorStyle(typeId);
  if (!key) return null;
  const piece = industryVectorPiece(key, dx, dy, w);
  const sprite = vectorIndustrySprite(key, piece, variant);
  return sprite ? { sprite, piece } : null;
}

/** Clear the sprite cache (tests / after a palette change). */
export function clearIndustrySprites() { sprites.clear(); }
