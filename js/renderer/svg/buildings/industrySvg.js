/**
 * SVG-authored industry art (render-only). Every industry tile is described as a small SVG scene in
 * sprite space (origin = tile centre, y up = negative) and rasterised synchronously with `new Path2D(d)`
 * into a sprite canvas (`sprites/canvas.js` makeSprite) — the same approach as svg/roadSvg.js,
 * svg/buildingSvg.js and svg/treeSvg.js: no <img> decoding, no per-frame path building.
 *
 * Design: multi-tile industries keep the classic footprint, anchor and per-tile piece layout
 * (sprites/industries.js LAYOUT: a tile's local offset (dx,dy) picks a piece from the type's layout, so
 * the tiles still depth-sort individually). Each piece is a recognisable silhouette — headframe + spoil
 * heap for mines, cooling tower + chimney for the power station, sawtooth roofs for the factory, storage
 * tanks + cracking column + flare for the refinery, nodding donkeys for oil wells, barn/silo + crop rows
 * for the farm, blast furnace for the steel mill — drawn as flat-shaded faces (left dark, right mid, top
 * light), crisp 1px darker outlines and a palette harmonised with the road/house/tree art.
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

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.industryStyle';
/** Tallest sprite needed (chimney/flare tops fit inside). */
export const TALL = 122;

/** SVG coordinate rounding. */
const f1 = (n) => Math.round(n * 10) / 10;
/** Deterministic integer hash -> index. */
function mix(v, n) { return ((v % n) + n) % n; }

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

/** A filled face with a crisp outline (item shape used by drawIndustryScene / industrySceneSvg). */
function face(items, flat, fill, outline = null, w = 0.8) {
  const d = tileD(flat);
  if (outline) items.push({ d, fill, stroke: outline, w });
  else items.push({ d, fill });
}

/** A stroked tile-space line (legs, braces, wires). */
function line(items, a, b, stroke, w = 1.1) {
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

/** Circle drawn in the u-z plane, radius in sprite px (wheels, flames, blades). */
function discD(u, v, z, r) {
  return uEllipseD(u, v, z, r / HALF_W, r);
}

/** Axis-aligned box: left face dark, right face mid, top light, crisp outlines (house convention). */
function box(items, u0, v0, u1, v1, z0, z1, color) {
  const e = shade(color, 0.42);
  face(items, [u0, v1, z0, u1, v1, z0, u1, v1, z1, u0, v1, z1], shade(color, 0.72), e);
  face(items, [u1, v0, z0, u1, v1, z0, u1, v1, z1, u1, v0, z1], shade(color, 0.88), e);
  face(items, [u0, v0, z1, u1, v0, z1, u1, v1, z1, u0, v1, z1], shade(color, 1.14), e);
}

/**
 * Gable roof over a box footprint.
 * @param {'u'|'v'} ridge ridge line axis
 */
function gable(items, u0, v0, u1, v1, z, rh, ridge, color) {
  const e = shade(color, 0.36);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    // hidden (back) slope first, then the visible front slope, then the sunlit gable end
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.98), e);
    face(items, [u1, v0, z, u1, vm, z + rh, u1, v1, z], shade(color, 0.82), e);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.7), e);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [u0, v0, z, u0, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.7), e);
    face(items, [u0, v1, z, um, v1, z + rh, u1, v1, z], shade(color, 0.8), e);
    face(items, [u1, v0, z, u1, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.96), e);
  }
}

/**
 * Vertical cylinder / truncated cone, split into a dark left half and a mid right half + light top.
 * @param {number} r bottom radius @param {number} rt top radius
 */
function cyl(items, u, v, r, z0, z1, color, rt = r) {
  const e = shade(color, 0.4);
  const arc = (a0, a1, radius, z) => {
    const out = [];
    for (let i = 0; i <= 8; i++) {
      const t = (a0 + (a1 - a0) * (i / 8)) * Math.PI / 180;
      out.push(u + radius * Math.cos(t), v + radius * Math.sin(t), z);
    }
    return out;
  };
  // right half (faces +u, lit) then left half (faces -v/+v, shaded); top cap on top
  const rb = arc(-45, 45, r, z0), rt2 = arc(45, -45, rt, z1);
  face(items, [...rb, ...rt2], shade(color, 0.9), e);
  const lb = arc(45, 135, r, z0), lt = arc(135, 45, rt, z1);
  face(items, [...lb, ...lt], shade(color, 0.68), e);
  items.push({ d: uvEllipseD(u, v, z1, rt), fill: shade(color, 1.2), stroke: e, w: 0.8 });
}

/** Ring band around a cylinder (chimney cap, tank rim). */
function cylBand(items, u, v, r, z, color) {
  const e = shade(color, 0.42);
  items.push({ d: uvEllipseD(u, v, z, r), fill: shade(color, 1.05), stroke: e, w: 0.8 });
}

/** Mound of bulk material (coal / ore / stone). */
function mound(items, r, u, v, rad, h, color) {
  const e = shade(color, 0.46);
  // deterministic jitter per variant so heaps of the same type are not identical
  const jx = (r() - 0.5) * rad * 0.26, jy = (r() - 0.5) * rad * 0.18, hh = h * (0.86 + 0.3 * r());
  const cu = u + jx, cv = v + jy;
  const L = [u - rad, v], R = [u + rad, v], F = [u, v + rad * 0.82], B = [u, v - rad * 0.82];
  const pk = [cu, cv, hh];
  // contact shadow on the pad
  items.push({ d: uvEllipseD(u, v + rad * 0.06, 0.35, rad * 1.02, rad * 0.78), fill: shade(color, 0.42) });
  // cone facets: back pair, then the two camera-facing slopes, lightest on the sunlit right
  face(items, [B[0], B[1], 0.3, R[0], R[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.62), e, 0.6);
  face(items, [B[0], B[1], 0.3, L[0], L[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.52), e, 0.6);
  face(items, [L[0], L[1], 0.3, F[0], F[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 0.8), e, 0.6);
  face(items, [F[0], F[1], 0.3, R[0], R[1], 0.3, pk[0], pk[1], pk[2]], shade(color, 1.06), e, 0.6);
  // broken lumps at the foot of the pile
  for (let i = 0; i < 3; i++) {
    const a = (0.35 + i * 0.9 + r() * 0.3) % Math.PI;
    const lu = u + Math.cos(a) * rad * 0.95, lv = v + Math.sin(a) * rad * 0.7;
    const lr = rad * (0.16 + r() * 0.08);
    items.push({ d: uvEllipseD(lu, lv, 0.3, lr, lr * 0.7), fill: shade(color, i % 2 ? 1.12 : 0.95), stroke: shade(color, 0.44), w: 0.5 });
  }
}

/** Window grid on the two visible faces of a box (rounded rects via face matrices). */
function windowGrid(items, u0, v0, u1, v1, z0, z1, cols, rows, r, opts = {}) {
  const M = faceMats(u0, v0, u1, v1);
  const lit = opts.lit || '#f0c579';
  const dark = opts.dark || '#3d4d5c';
  const darkR = opts.darkR || '#4d6072';
  const ww = opts.ww || 0.075;
  const usable = Math.max(3, z1 - z0);
  const rowH = usable / rows;
  const wh = Math.min(opts.wh || 3.4, rowH * 0.55);
  for (let row = 0; row < rows; row++) {
    const zb = z0 + 1.2 + row * rowH;
    for (let c = 0; c < cols; c++) {
      const t = (c + 0.5) / cols;
      const litHere = r() < (opts.litChance ?? 0.14);
      items.push({
        d: roundRectD((u1 - u0) * (0.1 + 0.8 * t) - ww / 2, zb, ww, wh, 0.012, 0.6),
        fill: litHere ? lit : dark, m: M.left,
      });
      items.push({
        d: roundRectD((v1 - v0) * (0.1 + 0.8 * t) - ww / 2, zb, ww, wh, 0.012, 0.6),
        fill: litHere ? lit : darkR, m: M.right,
      });
    }
  }
}

/** Sawtooth (northlight) roof over a hall: alternating glazed vertical faces and slopes. */
function sawtooth(items, u0, v0, u1, v1, z, teeth, rise, roofColor, glass = '#cfe0e4') {
  const du = (u1 - u0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = u0 + i * du;
    face(items, [a, v0, z, a, v1, z, a, v1, z + rise, a, v0, z + rise], glass, shade(glass, 0.55), 0.7);
    face(items, [a + du, v0, z, a + du, v1, z, a, v1, z + rise, a, v0, z + rise], shade(roofColor, i % 2 ? 0.72 : 0.66), shade(roofColor, 0.36), 0.8);
    face(items, [a, v0, z + rise, a + du, v0, z + rise, a + du, v0, z, a, v0, z], shade(roofColor, 0.98));
  }
}

/** A round storage tank with ladder and rim. */
function tank(items, u, v, r0, h, color) {
  cyl(items, u, v, r0, 0.4, h, color, r0 * 0.96);
  cylBand(items, u, v, r0 * 0.96, h, shade(color, 0.92));
  line(items, [u - r0, v, 0.6], [u - r0, v, h], '#5c6670', 0.8);
  line(items, [u - r0, v, h], [u - r0 * 0.5, v, h + 1.4], '#5c6670', 0.8);
}

/** Small deciduous/pine tree in the SVG look (forest industry pieces). */
function treeSvg(items, r, u, v, s, conifer) {
  const shadeCol = shade('#3f7f37', 0.62 + r() * 0.25);
  line(items, [u, v, 0], [u, v, 5 * s], '#5d4a30', 0.9);
  if (conifer) {
    for (let i = 0; i < 3; i++) {
      const z = (6 + i * 4) * s, rad = (7 - i * 1.8) * s;
      const rr = (rad * 0.5) / HALF_W; // rad is in sprite px, uvEllipseD takes tile units
      items.push({ d: uvEllipseD(u, v, z, rr, rr), fill: i % 2 ? shadeCol : shade(shadeCol, 1.12), stroke: shade(shadeCol, 0.6), w: 0.6 });
    }
  } else {
    items.push({ d: uvEllipseD(u, v, 8 * s, (6 * s) / HALF_W, (5 * s) / HALF_W), fill: shadeCol, stroke: shade(shadeCol, 0.58), w: 0.7 });
    items.push({ d: uEllipseD(u - (2 * s) / HALF_W, v, 10 * s, (4 * s) / HALF_W, 4 * s), fill: shade(shadeCol, 1.16) });
  }
}

/** A log lying in the tile plane (axis 'u' or 'v'), with a light cut end facing the camera. */
function logBeam(items, u, v, len, rad, z, axis, color = '#8a5a2b') {
  const hl = len / 2;
  if (axis === 'u') {
    box(items, u - hl, v - rad, u + hl, v + rad, z, z + rad * 1.7, color);
    items.push({ d: vEllipseD(u + hl, v, z + rad * 0.85, rad, rad * 0.85), fill: shade('#d9b382', 1.02), stroke: shade(color, 0.5), w: 0.6 });
    items.push({ d: vEllipseD(u + hl, v, z + rad * 0.85, rad * 0.55, rad * 0.48), stroke: shade(color, 0.7), w: 0.5 });
  } else {
    box(items, u - rad, v - hl, u + rad, v + hl, z, z + rad * 1.7, color);
    items.push({ d: uEllipseD(u, v + hl, z + rad * 0.85, rad, rad * 0.85), fill: shade('#d9b382', 1.02), stroke: shade(color, 0.5), w: 0.6 });
    items.push({ d: uEllipseD(u, v + hl, z + rad * 0.85, rad * 0.55, rad * 0.48), stroke: shade(color, 0.7), w: 0.5 });
  }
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
  // reuse the classic normaliser's keyword rules without importing them: normalise via the same table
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
    const wood = style === 'copper' || style === 'iron' ? '#8a5a40' : '#7d7062';
    box(items, -0.36, 0.08, 0.02, 0.4, 0, 12, wood);
    windowGrid(items, -0.36, 0.08, 0.02, 0.4, 4, 10, 2, 1, r, { litChance: 0.4 });
    // brick winding-house chimney
    cyl(items, -0.3, 0.34, 0.05, 12, 24, PAL.brickWarm);
    const apex = [-0.16, 0.22, 46];
    const legs = [[-0.3, 0.04], [-0.02, 0.04], [-0.3, 0.4], [-0.02, 0.4]];
    for (const [u, v] of legs) line(items, [u, v, 2], apex, '#4c4c48', 1.7);
    for (let i = 1; i <= 3; i++) {
      const k = i / 4;
      const cu = [-0.3 + (apex[0] + 0.3) * k, -0.02 + (apex[0] + 0.02) * k];
      const cv = [0.04 + (apex[1] - 0.04) * k, 0.4 + (apex[1] - 0.4) * k];
      line(items, [cu[0], cv[0], 2 + 44 * k], [cu[1], cv[0], 2 + 44 * k], '#5a5a55', 1);
      line(items, [cu[0], cv[1], 2 + 44 * k], [cu[1], cv[1], 2 + 44 * k], '#5a5a55', 1);
      line(items, [cu[0], cv[0], 2 + 44 * k], [cu[0], cv[1], 2 + 44 * k], '#5a5a55', 1);
    }
    // sheave wheel (head pulley) and its frame
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3, 6), fill: PAL.steel, stroke: '#3f474e', w: 1 });
    items.push({ d: discD(apex[0], apex[1], apex[2] + 3, 1.6), fill: '#3f474e' });
    line(items, [apex[0] - 6 / HALF_W, apex[1], apex[2] + 3], [apex[0] + 6 / HALF_W, apex[1], apex[2] + 3], '#3f474e', 1);
    // inclined skip track
    line(items, [0.24, 0.34, 1], [-0.14, 0.23, 40], '#3f474e', 1.1);
    line(items, [0.18, 0.3, 1], [-0.12, 0.2, 34], '#3f474e', 0.8);
  },

  heap(items, r, style) {
    const bulk = style === 'quarry' || style === 'building' ? PAL.stone : style === 'iron' ? PAL.iron : style === 'copper' ? PAL.copper : style === 'diamond' ? '#7f8f96' : PAL.coal;
    const bulkLight = style === 'quarry' || style === 'building' ? '#c2bcb0' : style === 'iron' ? PAL.ironLight : style === 'copper' ? PAL.copperLight : style === 'diamond' ? '#a8b6ba' : PAL.coalLight;
    mound(items, r, -0.16, 0.08, 0.24, 9, bulk);
    mound(items, r, 0.2, 0.18, 0.16, 6, bulkLight);
    // inclined belt conveyor discharging onto the pile: truss legs, dark belt, pale belt surface,
    // head pulley at the top so the silhouette reads as machinery rather than a post
    const A = [-0.42, -0.34], B = [-0.06, 0.02];
    for (const t of [0.22, 0.5, 0.78]) {
      const u = A[0] + (B[0] - A[0]) * t, v = A[1] + (B[1] - A[1]) * t, z = 2 + 11 * t;
      line(items, [u, v, 0], [u, v, z - 1.2], PAL.steelDark, 1.2);
      line(items, [u - 0.04, v - 0.03, 0], [u, v, z - 1.2], PAL.steelDark, 0.7);
      line(items, [u + 0.04, v + 0.03, 0], [u, v, z - 1.2], PAL.steelDark, 0.7);
    }
    line(items, [A[0], A[1], 2], [B[0], B[1], 13], '#3f474e', 3.6);
    line(items, [A[0], A[1], 3.1], [B[0], B[1], 14.1], '#b9c0c6', 1.4);
    items.push({ d: discD(B[0], B[1], 13, 3.1), fill: PAL.steel, stroke: '#3f474e', w: 0.8 });
    items.push({ d: discD(B[0], B[1], 13, 1), fill: '#3f474e' });
  },

  shed(items, r, style) {
    const wall = style === 'sawmill' ? '#a0794c' : style === 'printing' ? '#9a8fb0' : PAL.concreteDark;
    box(items, -0.34, -0.3, 0.32, 0.3, 0, 13, wall);
    windowGrid(items, -0.34, -0.3, 0.32, 0.3, 4, 11, 2, 1, r, { litChance: 0.3, dark: '#39434c' });
    // loading door on the left face + small canopy
    face(items, [-0.12, 0.301, 0, 0.16, 0.301, 0, 0.16, 0.301, 8, -0.12, 0.301, 8], shade(wall, 0.55), shade(wall, 0.36), 0.6);
    face(items, [-0.16, 0.3, 8, 0.2, 0.3, 8, 0.2, 0.36, 9, -0.16, 0.36, 9], PAL.slate, shade(PAL.slate, 0.4));
    gable(items, -0.4, -0.34, 0.38, 0.34, 13, 8, 'u', PAL.slate);
  },

  chimney(items, r, style) {
    box(items, -0.38, -0.34, 0.12, 0.16, 0, 15, style === 'paper' ? '#c2bcae' : PAL.brick);
    windowGrid(items, -0.38, -0.34, 0.12, 0.16, 4, 13, 2, 1, r, { litChance: 0.2 });
    // tapered brick stack with a pale band near the top (classic smoke height ~66px)
    cyl(items, 0.04, 0.04, 0.17, 0.3, 64, PAL.brickWarm, 0.12);
    cyl(items, 0.04, 0.04, 0.126, 59, 64, '#e8e4dc', 0.124);
    cylBand(items, 0.04, 0.04, 0.13, 66, '#b9b2a6');
    line(items, [0.2, 0.04, 0.5], [0.13, 0.04, 62], '#5c6670', 0.8);
  },

  hall(items, r, style) {
    if (style === 'bank') return PIECES.bankFront(items, r, style);
    const wall = style === 'steel' ? '#6c757e' : style === 'paper' ? '#c9c3b5' : '#9b8c7a';
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 22, wall);
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 3, 20, 4, 2, r, { litChance: 0.22 });
    for (let i = 0; i < 3; i++) {
      const u0 = -0.4 + i * 0.26;
      gable(items, u0, -0.38, u0 + 0.24, 0.38, 22, 7, 'v', PAL.slate);
    }
    // tall sliding door
    face(items, [0.36, -0.16, 0, 0.36, 0.16, 0, 0.36, 0.16, 14, 0.36, -0.16, 14], shade(wall, 0.6), shade(wall, 0.42), 0.6);
    for (let z = 2; z < 14; z += 3) line(items, [0.36, -0.16, z], [0.36, 0.16, z], shade(wall, 0.45), 0.5);
  },

  cooling(items, r, style) {
    // hyperbolic cooling tower: wide base, pinched waist, flared rim
    cyl(items, 0, 0.02, 0.42, 0.5, 24, '#cfcbc3', 0.3);
    cyl(items, 0, 0.02, 0.3, 24, 42, '#cfcbc3', 0.34);
    cylBand(items, 0, 0.02, 0.34, 43, '#e4e0d8');
    line(items, [-0.34, 0.02, 0.6], [-0.25, 0.02, 22], '#8f8a7f', 0.8);
    // base ring wall + feed pipe
    items.push({ d: uvEllipseD(0, 0.02, 1.2, 0.42), fill: '#b8b4aa', stroke: '#8f8a7f', w: 0.7 });
    line(items, [0.3, -0.3, 1], [0.12, 0.02, 1], PAL.steelDark, 1.4);
  },

  coalyard(items, r, style) {
    face(items, [-0.47, -0.47, 0.1, 0.47, -0.47, 0.1, 0.47, 0.47, 0.1, -0.47, 0.47, 0.1], '#6b665d', '#565149', 0.6);
    mound(items, r, -0.14, 0.12, 0.26, 8, PAL.coal);
    mound(items, r, 0.22, -0.06, 0.18, 10, PAL.coalLight);
    // belt conveyor
    line(items, [-0.42, -0.34, 2], [0.3, 0.26, 14], PAL.steelDark, 2.4);
    line(items, [-0.42, -0.34, 2], [0.3, 0.26, 14], '#aab2b8', 0.9);
    line(items, [0.3, 0.26, 14], [0.3, 0.26, 4], PAL.steelDark, 1.2);
  },

  trees(items, r) {
    const pts = [];
    for (let i = 0; i < 7; i++) pts.push([(r() - 0.5) * 0.8, (r() - 0.5) * 0.8, 0.65 + r() * 0.5, r() < 0.5]);
    pts.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [u, v, s, conifer] of pts) treeSvg(items, r, u, v, s, conifer);
  },

  logs(items, r) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f8266', '#756a52', 0.6);
    logBeam(items, -0.1, -0.18, 0.62, 0.055, 1, 'u');
    logBeam(items, -0.06, -0.03, 0.62, 0.055, 1, 'u');
    logBeam(items, 0.02, 0.13, 0.66, 0.06, 1, 'u');
    logBeam(items, -0.14, -0.11, 0.6, 0.05, 8, 'u');
    logBeam(items, -0.08, 0.06, 0.64, 0.055, 8, 'u');
    logBeam(items, 0.16, 0.3, 0.5, 0.05, 1, 'v');
  },

  sawhall(items, r) {
    box(items, -0.4, -0.32, 0.34, 0.32, 0, 17, '#a0794c');
    windowGrid(items, -0.4, -0.32, 0.34, 0.32, 3, 15, 3, 1, r, { litChance: 0.35, dark: '#3a2a1a', darkR: '#4a3620' });
    gable(items, -0.44, -0.36, 0.38, 0.36, 17, 9, 'u', '#6e3b2a');
    // circular saw blade on the front face
    const bc = PAL.steel;
    items.push({ d: discD(0.08, 0.321, 8.5, 7), fill: bc, stroke: '#3f474e', w: 0.9 });
    items.push({ d: discD(0.08, 0.321, 8.5, 1.4), fill: '#3f474e' });
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2;
      line(items, [0.08, 0.321, 8.5], [0.08 + (7 * Math.cos(t)) / HALF_W, 0.321, 8.5 + 7 * Math.sin(t)], '#5b636a', 0.5);
    }
    // sawdust stack + little chimney
    cyl(items, 0.22, -0.2, 0.06, 17, 32, '#555', 0.05);
    mound(items, r, 0.24, 0.22, 0.12, 4, '#cdae72');
  },

  planks(items, r) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f8266', '#756a52', 0.6);
    for (let s = 0; s < 2; s++) {
      const u0 = -0.34 + s * 0.36;
      for (let k = 0; k < 4; k++) {
        box(items, u0, -0.22, u0 + 0.28, 0.2, k * 2.2, k * 2.2 + 2.1, k % 2 ? PAL.wood : shade(PAL.wood, 0.9));
      }
    }
    // a few boards leaning on the stack
    for (let i = 0; i < 3; i++) line(items, [-0.38 + i * 0.06, 0.3, 0], [-0.3 + i * 0.06, 0.18, 12], shade(PAL.wood, 1.05), 2.2);
  },

  pump(items, r, style) {
    face(items, [-0.4, -0.4, 0.1, 0.4, -0.4, 0.1, 0.4, 0.4, 0.1, -0.4, 0.4, 0.1], '#7d7466', '#665e52', 0.6);
    const tilt = (r() - 0.5) * 5;
    // concrete pad + A-frame
    box(items, -0.32, -0.18, 0.32, 0.16, 0.1, 2, PAL.concrete);
    line(items, [-0.14, 0.12, 2], [0, 0.02, 21], '#3f474e', 2.2);
    line(items, [0.14, 0.12, 2], [0, 0.02, 21], '#3f474e', 2.2);
    line(items, [0, -0.12, 2], [0, 0.02, 21], '#4c545c', 1.4);
    // walking beam
    line(items, [-0.2, 0.02, 21 - tilt], [0.2, 0.02, 21 + tilt], '#d97706', 3.2);
    line(items, [-0.2, 0.02, 21 - tilt], [-0.2, 0.02, 21 - tilt + 7], '#d97706', 3);
    line(items, [-0.2, 0.02, 21 - tilt + 7], [-0.26, 0.02, 21 - tilt + 4], '#b45309', 2.2);
    // counterweight crank
    items.push({ d: discD(0.2, 0.02, 21 + tilt, 4.4), fill: '#4b5563', stroke: '#26303a', w: 0.8 });
    line(items, [0.2, 0.02, 21 + tilt], [0.2, 0.02, 12], '#26303a', 1.2);
    // well-head pipe manifold
    line(items, [-0.3, 0.26, 1], [0.3, 0.26, 1], PAL.steelDark, 2);
    line(items, [0.3, 0.26, 1], [0.3, 0.38, 1], PAL.steelDark, 2);
    items.push({ d: uvEllipseD(0.3, 0.38, 1, 0.04), fill: '#4c545c' });
  },

  tank(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#a49c8c', '#8a8274', 0.6);
    tank(items, -0.1, 0.02, 0.29, 17, '#d6d3cc');
    tank(items, 0.28, 0.24, 0.11, 9, '#c9c5bd');
    line(items, [-0.1, 0.02, 1], [0.28, 0.24, 1], PAL.steelDark, 1.4);
  },

  tanks(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#a49c8c', '#8a8274', 0.6);
    tank(items, -0.2, -0.18, 0.19, 14, '#e2dfd8');
    tank(items, 0.16, -0.12, 0.17, 12, '#d6d2ca');
    tank(items, -0.12, 0.2, 0.16, 12, '#d6d2ca');
    tank(items, 0.2, 0.22, 0.14, 16, '#ccc8bf');
    line(items, [-0.2, -0.18, 1], [-0.12, 0.2, 1], PAL.steelDark, 1);
    line(items, [0.16, -0.12, 1], [0.2, 0.22, 1], PAL.steelDark, 1);
  },

  column(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f918c', '#777a75', 0.6);
    box(items, -0.4, -0.4, 0.4, 0.4, 0, 3, '#7c7c76');
    // main distillation column with rings and platforms
    cyl(items, -0.13, -0.06, 0.11, 3, 54, '#b8bcc2', 0.1);
    for (let z = 10; z < 52; z += 10) {
      cylBand(items, -0.13, -0.06, 0.112, z, '#9aa0a6');
      line(items, [-0.24, -0.06, z + 0.4], [-0.02, -0.06, z + 0.4], '#6c757e', 0.8);
    }
    // second smaller column + condenser drum
    cyl(items, 0.18, 0.1, 0.085, 3, 42, '#a8adb4', 0.075);
    cylBand(items, 0.18, 0.1, 0.086, 30, '#9aa0a6');
    box(items, 0.16, -0.24, 0.32, -0.08, 3, 9, '#9aa3ad');
    // pipework
    line(items, [-0.13, -0.06, 3], [-0.13, -0.06, 1], PAL.steelDark, 1.6);
    line(items, [-0.13, -0.06, 3], [0.18, 0.1, 3], PAL.steelDark, 1.4);
    line(items, [0.18, 0.1, 42], [0.18, 0.1, 3], PAL.steelDark, 1);
  },

  flare(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f918c', '#777a75', 0.6);
    box(items, -0.34, -0.26, -0.02, 0.04, 0, 9, '#7a7f86');
    gable(items, -0.36, -0.28, 0, 0.06, 9, 4, 'u', PAL.slate);
    // flare stack with tripod braces and a static flame at the classic smoke height (~50px)
    cyl(items, 0.06, 0.06, 0.035, 0, 47, '#5b6168', 0.028);
    for (const [u, v] of [[-0.12, 0.12], [0.24, 0.12], [0.06, 0.24]]) line(items, [u, v, 1], [0.06, 0.06, 34], '#4c545c', 0.9);
    items.push({ d: uEllipseD(0.06, 0.06, 50, 2.6 / HALF_W, 5.4), fill: PAL.flame, stroke: '#c2410c', w: 0.6 });
    items.push({ d: uEllipseD(0.06, 0.06, 49, 1.2 / HALF_W, 2.6), fill: PAL.flameLight });
  },

  oreheap(items, r, style) {
    const dark = style === 'copper' ? PAL.copper : style === 'diamond' ? '#7f8f96' : PAL.iron;
    const light = style === 'copper' ? PAL.copperLight : style === 'diamond' ? '#b9c6c9' : PAL.ironLight;
    mound(items, r, -0.12, 0.06, 0.26, 11, dark);
    mound(items, r, 0.24, 0.2, 0.16, 7, light);
    for (let i = 0; i < 3; i++) {
      const [u, v] = [-0.32 + r() * 0.6, -0.32 + r() * 0.6];
      items.push({ d: uvEllipseD(u, v, 1.4, 0.035, 0.03), fill: light, stroke: shade(dark, 0.6), w: 0.5 });
    }
    line(items, [-0.34, -0.3, 2], [0.18, 0.02, 11], PAL.steelDark, 1.8);
  },

  yard(items, r, style) {
    face(items, [-0.47, -0.47, 0.1, 0.47, -0.47, 0.1, 0.47, 0.47, 0.1, -0.47, 0.47, 0.1], '#7f7d76', '#6a6862', 0.6);
    const cols = ['#b45309', '#1d4ed8', '#15803d', '#b91c1c', '#b08d4a'];
    for (let i = 0; i < 5; i++) {
      const u = -0.34 + (i % 3) * 0.24, v = -0.28 + Math.floor(i / 3) * 0.28;
      box(items, u, v, u + 0.16, v + 0.16, 0.1, 6 + (i % 3) * 2, cols[i]);
    }
    // stacked pipes
    for (let i = 0; i < 3; i++) logBeam(items, 0.08, 0.3 - i * 0.06, 0.4, 0.03, 1 + i * 1.2, 'u', '#8d97a0');
  },

  blast(items, r, style) {
    box(items, -0.4, -0.4, 0.4, 0.4, 0, 6, '#54595e');
    // furnace body + tapered stack
    cyl(items, -0.04, 0.06, 0.24, 6, 40, '#6b5b52', 0.17);
    cyl(items, -0.04, 0.06, 0.16, 40, 57, '#4c4f52', 0.09);
    cylBand(items, -0.04, 0.06, 0.1, 58, '#8f8a7f');
    // hot blast stoves
    cyl(items, 0.26, -0.2, 0.1, 6, 34, '#8a857c', 0.085);
    cyl(items, 0.24, 0.28, 0.085, 6, 28, '#8a857c', 0.075);
    items.push({ d: uvEllipseD(0.26, -0.2, 35, 0.085), fill: '#9b968d', stroke: '#5b5750', w: 0.6 });
    // stove tops feeding the furnace
    line(items, [0.26, -0.2, 34], [-0.04, 0.06, 34], '#4c545c', 2);
    line(items, [0.24, 0.28, 28], [0.26, -0.2, 28], '#4c545c', 1.6);
    // glowing tap hole + slag notch
    face(items, [-0.13, 0.301, 9, 0.02, 0.301, 9, 0.02, 0.301, 13, -0.13, 0.301, 13], PAL.flame, '#b45309', 0.6);
    face(items, [0.14, 0.301, 6, 0.25, 0.301, 6, 0.25, 0.301, 8, 0.14, 0.301, 8], '#fde68a');
    // charging bridge
    line(items, [-0.4, -0.3, 46], [-0.06, 0.04, 46], '#4c545c', 1.6);
  },

  pit(items, r, style) {
    // open-cast quarry: raised rocky rim, three concentric terraces stepping down to a dark floor.
    // Each level draws its top diamond, then the far (+camera-facing) inner walls of the next drop.
    const rim = '#b4aea2';
    const levels = [
      { b: 0.46, z: 0, col: rim },
      { b: 0.34, z: -3.5, col: '#a39d90' },
      { b: 0.22, z: -7, col: '#8c867a' },
      { b: 0.1, z: -10.5, col: '#615c53' },
    ];
    const top = (b, z, col, stroke) => face(items, [-b, -b, z, b, -b, z, b, b, z, -b, b, z], col, stroke || shade(col, 0.66), 0.7);
    // outer face of the raised rim so the plateau reads as a cut, not a painted plate
    face(items, [-0.46, 0.46, 0, 0.46, 0.46, 0, 0.46, 0.46, 4.5, -0.46, 0.46, 4.5], shade(rim, 0.74), shade(rim, 0.5), 0.6);
    face(items, [0.46, -0.46, 0, 0.46, 0.46, 0, 0.46, 0.46, 4.5, 0.46, -0.46, 4.5], shade(rim, 0.86), shade(rim, 0.55), 0.6);
    top(levels[0].b, levels[0].z, levels[0].col);
    for (let i = 1; i < levels.length; i++) {
      const p0 = levels[i - 1], p1 = levels[i];
      const wc = shade(p1.col, 0.9);
      // far inner walls (at -v and -u) drop from the previous level to this one
      face(items, [-p1.b, -p1.b, p0.z, p1.b, -p1.b, p0.z, p1.b, -p1.b, p1.z, -p1.b, -p1.b, p1.z], wc, shade(wc, 0.6), 0.6);
      face(items, [-p1.b, -p1.b, p0.z, -p1.b, p1.b, p0.z, -p1.b, p1.b, p1.z, -p1.b, -p1.b, p1.z], shade(wc, 0.78), shade(wc, 0.54), 0.6);
      // strata band on the taller upper wall
      if (i === 1) {
        face(items, [-p1.b, -p1.b + 0.01, p0.z - 2, p1.b, -p1.b + 0.01, p0.z - 2, p1.b, -p1.b + 0.01, p0.z - 3.2, -p1.b, -p1.b + 0.01, p0.z - 3.2], shade(wc, 1.16), null);
      }
      top(p1.b, p1.z, p1.col);
    }
    // gravel haul ramp switchbacking down the left wall onto the floor
    face(items, [-0.44, 0.24, 4.4, -0.3, 0.12, 4.4, -0.13, 0.02, -6.4, -0.27, 0.14, -6.4], '#c0b6a4', '#8f8776', 0.6);
    line(items, [-0.44, 0.24, 4.4], [-0.27, 0.14, -6.4], '#d3c9b6', 0.7);
    // shot rock along the rim + a choke-fed crusher hut on the back corner
    for (let i = 0; i < 5; i++) {
      const a = (0.5 + i * 1.15 + r() * 0.4) % (Math.PI * 2);
      const bu = Math.cos(a) * 0.38, bv = Math.sin(a) * 0.38;
      items.push({ d: uvEllipseD(bu, bv, 5.4, 0.055, 0.042), fill: i % 2 ? '#c9c3b4' : '#a49d8e', stroke: '#7b7568', w: 0.5 });
    }
    box(items, -0.44, -0.44, -0.24, -0.24, 4.5, 13, '#8f887a');
    gable(items, -0.46, -0.46, -0.22, -0.22, 13, 4, 'u', PAL.slate);
    face(items, [-0.44, -0.235, 7, -0.26, -0.235, 7, -0.26, -0.235, 11.5, -0.44, -0.235, 11.5], '#3d4d5c', '#2b363f', 0.5);
  },

  kiln(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#b0a898', '#948d7e', 0.6);
    // rotary kiln: a slanted steel tube on piers, feed house at the low end, burner flame at the high end
    const A = [-0.36, -0.06, 8.2], B = [0.3, -0.06, 13.4];
    for (const t of [0.24, 0.52, 0.8]) {
      const u = A[0] + (B[0] - A[0]) * t, v = A[1] + (B[1] - A[1]) * t, z = A[2] + (B[2] - A[2]) * t;
      box(items, u - 0.05, v - 0.05, u + 0.05, v + 0.05, 0.1, z - 3.4, '#7c766c');
    }
    // tube: dark silhouette, mid body, sunlit crown, then shell bands and the discharge end cap
    line(items, A, B, '#615c54', 9.6);
    line(items, A, B, '#c4beb2', 6.8);
    line(items, [A[0], A[1], A[2] + 2.6], [B[0], B[1], B[2] + 2.6], '#e6e1d6', 2.2);
    for (const t of [0.32, 0.56, 0.78]) {
      const u = A[0] + (B[0] - A[0]) * t, v = A[1] + (B[1] - A[1]) * t, z = A[2] + (B[2] - A[2]) * t;
      items.push({ d: uEllipseD(u, v, z, 3.5 / HALF_W, 3.5), stroke: '#7a746a', w: 1 });
    }
    items.push({ d: uEllipseD(B[0], B[1], B[2], 3.5 / HALF_W, 3.5), fill: '#8c867b', stroke: '#57524b', w: 0.7 });
    items.push({ d: uEllipseD(B[0], B[1], B[2], 2.1 / HALF_W, 2.1), fill: '#4c4741' });
    // feed hopper at the low end + burner flame
    box(items, -0.5, -0.24, -0.3, -0.04, 4, 12.5, '#9a9386');
    gable(items, -0.52, -0.26, -0.28, -0.02, 12.5, 4, 'u', PAL.slate);
    face(items, [B[0] + 0.04, B[1] - 0.03, B[2] - 1.2, B[0] + 0.1, B[1] - 0.06, B[2] + 1.4, B[0] + 0.04, B[1] - 0.09, B[2] + 0.4], PAL.flame, null);
    items.push({ d: uvEllipseD(B[0] + 0.12, B[1] - 0.06, B[2] + 1.4, 0.025, 0.02), fill: PAL.flameLight });
    // brick pallets + exhaust stack
    for (let i = 0; i < 2; i++) box(items, 0.16 + i * 0.15, 0.3, 0.28 + i * 0.15, 0.42, 0.1, 3 + i, '#b57258');
    cyl(items, 0.32, -0.32, 0.06, 0, 26, '#8a857c', 0.05);
  },

  oreyard(items, r, style) {
    face(items, [-0.47, -0.47, 0.1, 0.47, -0.47, 0.1, 0.47, 0.47, 0.1, -0.47, 0.47, 0.1], '#6a625a', '#56504a', 0.6);
    mound(items, r, -0.1, 0.1, 0.26, 9, PAL.iron);
    mound(items, r, 0.24, -0.04, 0.17, 8, PAL.ironLight);
    // ore wagons on a short track
    for (let i = 0; i < 3; i++) {
      box(items, -0.36 + i * 0.2, 0.28, -0.2 + i * 0.2, 0.4, 1 + i * 0.2, 5, i % 2 ? '#8a4c3a' : '#6c757e');
    }
    line(items, [-0.44, 0.34, 0], [0.4, 0.34, 0], '#4c4c48', 1.2);
  },

  barn(items, r, style) {
    box(items, -0.34, -0.24, 0.26, 0.24, 0, 14, '#a93226');
    // white trim and a big barn door with an X
    face(items, [-0.34, 0.241, 0, 0.26, 0.241, 0, 0.26, 0.241, 1.6, -0.34, 0.241, 1.6], PAL.white);
    face(items, [-0.1, 0.242, 0, 0.14, 0.242, 0, 0.14, 0.242, 9, -0.1, 0.242, 9], shade('#a93226', 0.62), PAL.white, 0.7);
    line(items, [-0.1, 0.243, 0], [0.14, 0.243, 9], PAL.white, 0.8);
    line(items, [-0.1, 0.243, 9], [0.14, 0.243, 0], PAL.white, 0.8);
    gable(items, -0.38, -0.28, 0.3, 0.28, 14, 10, 'u', PAL.slate);
    // hay bales beside the barn
    for (let i = 0; i < 2; i++) {
      const u = 0.28 + i * 0.1;
      items.push({ d: uvEllipseD(u, 0.1, 2.2, 0.06, 0.05), fill: '#d9b25a', stroke: '#a8873a', w: 0.5 });
      items.push({ d: uvEllipseD(u, 0.1, 4.2, 0.06, 0.05), fill: '#e2c06a', stroke: '#a8873a', w: 0.5 });
    }
  },

  field(items, r, style) {
    const wheat = style !== 'maize';
    const soil = wheat ? '#c9a94a' : '#7f9a46';
    face(items, [-0.44, -0.44, 0.2, 0.44, -0.44, 0.2, 0.44, 0.44, 0.2, -0.44, 0.44, 0.2], soil, shade(soil, 0.78), 0.6);
    for (let i = -0.36; i <= 0.37; i += 0.09) {
      const z = 0.35;
      line(items, [i, -0.4, z], [i, 0.4, z], wheat ? '#a8873a' : '#5f7d34', 0.8);
    }
    if (wheat) {
      for (let i = 0; i < 14; i++) {
        const u = -0.38 + r() * 0.76, v = -0.38 + r() * 0.76;
        line(items, [u, v, 0.3], [u, v, 2.6], '#d9b25a', 0.7);
      }
    } else {
      for (let i = 0; i < 12; i++) {
        const u = -0.38 + r() * 0.76, v = -0.38 + r() * 0.76;
        line(items, [u, v, 0.3], [u, v, 3.4], '#4f8a2f', 0.8);
      }
    }
    // low rail fence along the two front edges
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, 0.44, 0.2], [t, 0.44, 3], '#8a6b45', 0.7);
      line(items, [0.44, t, 0.2], [0.44, t, 3], '#8a6b45', 0.7);
    }
    line(items, [-0.44, 0.44, 2.4], [0.44, 0.44, 2.4], '#a8875c', 0.6);
    line(items, [0.44, -0.44, 2.4], [0.44, 0.44, 2.4], '#a8875c', 0.6);
  },

  silo(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#7fa24e', '#688a3f', 0.6);
    cyl(items, -0.14, -0.06, 0.15, 0.3, 30, '#c7ccd1', 0.14);
    items.push({ d: uvEllipseD(-0.14, -0.06, 30, 0.14), fill: '#b8bec4', stroke: '#8b9196', w: 0.7 });
    cyl(items, 0.16, 0.14, 0.12, 0.3, 24, '#b8bec4', 0.11);
    items.push({ d: uvEllipseD(0.16, 0.14, 24, 0.11), fill: '#aab0b6', stroke: '#82888d', w: 0.7 });
    line(items, [-0.14, -0.06, 2], [-0.14, -0.06, 28], '#8b9196', 0.7);
    // cows grazing (tiny white/dark blocks)
    for (let i = 0; i < 3; i++) {
      const u = -0.3 + i * 0.13, v = 0.32;
      box(items, u, v, u + 0.07, v + 0.035, 0.2, 2.6, '#fafafa');
      box(items, u + 0.065, v, u + 0.095, v + 0.03, 0.2, 2, '#2a2a28');
    }
    box(items, -0.44, 0.16, -0.28, 0.34, 0, 8, '#9b8c7a');
    gable(items, -0.46, 0.14, -0.26, 0.36, 8, 4, 'u', PAL.slate);
  },

  factory(items, r, style) {
    box(items, -0.4, -0.36, 0.36, 0.36, 0, 20, '#8d6e63');
    windowGrid(items, -0.4, -0.36, 0.36, 0.36, 3, 18, 5, 2, r, { litChance: 0.2, lit: '#f5cf86' });
    sawtooth(items, -0.42, -0.38, 0.38, 0.38, 20, 3, 8, PAL.slate, '#d7e3e6');
    // loading doors
    for (const v of [-0.2, 0.18]) face(items, [-0.4, v, 0, -0.4, v + 0.16, 0, -0.4, v + 0.16, 11, -0.4, v, 11], '#6b5346', '#4a3a2f', 0.6);
    // rooftop vents
    for (const u of [-0.2, 0.12]) {
      cyl(items, u, 0, 0.05, 28, 32, '#6c757e', 0.04);
    }
  },

  bankFront(items, r, style) {
    box(items, -0.4, -0.4, 0.38, 0.38, 0, 20, '#d8cfbc');
    // flanking stone walls + recessed portico
    face(items, [-0.28, 0.381, 0, 0.18, 0.381, 0, 0.18, 0.381, 19, -0.28, 0.381, 19], '#cfc5b0', '#a99e88', 0.7);
    for (let i = 0; i < 4; i++) {
      const u = -0.24 + i * 0.12;
      box(items, u, 0.36, u + 0.06, 0.42, 0, 15, '#e6ddc9');
      box(items, u - 0.01, 0.35, u + 0.07, 0.43, 15, 16.2, '#efe7d4');
    }
    face(items, [-0.3, 0.34, 16.4, 0.2, 0.34, 16.4, 0.2, 0.42, 16.4, -0.3, 0.42, 16.4], '#e6ddc9', '#a99e88', 0.6);
    gable(items, -0.34, 0.3, 0.24, 0.42, 16.4, 6, 'v', '#c9bfa8');
    // door + steps
    face(items, [-0.1, 0.382, 0, 0.06, 0.382, 0, 0.06, 0.382, 11, -0.1, 0.382, 11], '#4a3a2f', '#2f2620', 0.6);
    face(items, [-0.34, 0.24, 0, 0.24, 0.24, 0, 0.24, 0.5, 0.9, -0.34, 0.5, 0.9], '#c2b8a2', '#a99e88', 0.6);
    // roof balustrade
    face(items, [-0.4, -0.4, 20, 0.38, -0.4, 20, 0.38, 0.38, 20, -0.4, 0.38, 20], '#c9bfa8', '#a99e88', 0.6);
    for (let i = 0; i < 3; i++) box(items, -0.36 + i * 0.26, -0.36, -0.24 + i * 0.26, -0.2, 20, 22, '#cfc5b0');
  },

  bankSide(items, r, style) {
    box(items, -0.4, -0.4, 0.36, 0.36, 0, 16, '#d3cab6');
    face(items, [-0.4, 0.361, 0, 0.36, 0.361, 0, 0.36, 0.361, 1.4, -0.4, 0.361, 1.4], '#c2b8a2', '#a99e88', 0.6);
    // tall arched windows on both visible faces
    for (let i = 0; i < 3; i++) {
      const u = -0.3 + i * 0.2;
      face(items, [u, 0.362, 3, u + 0.1, 0.362, 3, u + 0.1, 0.362, 13, u, 0.362, 13], '#3d4d5c', '#8f8570', 0.6);
      items.push({ d: uEllipseD(u + 0.05, 0.362, 13, 3.1 / HALF_W, 2.2), fill: '#3d4d5c', stroke: '#8f8570', w: 0.5 });
      const v = -0.3 + i * 0.2;
      face(items, [0.361, v, 3, 0.361, v + 0.1, 3, 0.361, v + 0.1, 13, 0.361, v, 13], '#4d6072', '#8f8570', 0.6);
    }
    gable(items, -0.43, -0.43, 0.39, 0.39, 16, 7, 'u', '#c9bfa8');
    // dormer
    box(items, -0.1, -0.06, 0.1, 0.1, 20, 23, '#d3cab6');
    gable(items, -0.13, -0.09, 0.13, 0.13, 23, 3.4, 'v', '#b9ae97');
  },

  rubber(items, r, style) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const u = -0.28 + col * 0.34 + (row % 2) * 0.06;
        const v = -0.3 + row * 0.3;
        line(items, [u, v, 0], [u, v, 8], '#6b5238', 1.1);
        items.push({ d: uvEllipseD(u, v, 10, 0.1, 0.095), fill: '#4f8a45', stroke: '#356030', w: 0.7 });
        items.push({ d: uvEllipseD(u - 0.02, v - 0.02, 11.5, 0.055, 0.05), fill: '#6aa35c' });
        // tapping cup at the trunk
        items.push({ d: uvEllipseD(u + 0.06, v, 1.4, 0.022, 0.018), fill: '#e7e2d6', stroke: '#8f8a7f', w: 0.4 });
      }
    }
    // border hedge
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
        line(items, [u, v, 0], [u, v, 7], '#6b5238', 1);
        items.push({ d: uvEllipseD(u, v, 9, 0.105, 0.1), fill: '#6f9f48', stroke: '#4c772f', w: 0.7 });
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + row;
          items.push({ d: uvEllipseD(u + Math.cos(a) * 0.05, v + Math.sin(a) * 0.05, 10.2, 0.018, 0.018), fill: '#d96b3a' });
        }
      }
    }
    // grass verge and a beehive
    for (let i = 0; i < 4; i++) items.push({ d: uvEllipseD(-0.4 + i * 0.16, 0.44, 1.2, 0.04, 0.03), fill: '#5f8f3c' });
  },

  maize(items, r, style) {
    face(items, [-0.44, -0.44, 0.2, 0.44, -0.44, 0.2, 0.44, 0.44, 0.2, -0.44, 0.44, 0.2], '#8a9a44', '#6f7d36', 0.6);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const u = -0.32 + col * 0.21 + (row % 2) * 0.04;
        const v = -0.32 + row * 0.21;
        line(items, [u, v, 0.3], [u, v, 7 + (col % 2) * 2], '#4f8a2f', 1.1);
        line(items, [u, v, 4], [u - 0.035, v, 6], '#6aa146', 0.7);
        line(items, [u, v, 5], [u + 0.035, v, 7], '#6aa146', 0.7);
        items.push({ d: uvEllipseD(u, v, 8.5 + (col % 2) * 2, 0.02, 0.026), fill: '#d9b25a', stroke: '#a8873a', w: 0.4 });
      }
    }
    for (let i = 0; i <= 4; i++) {
      const t = -0.44 + i * 0.22;
      line(items, [t, 0.44, 0.2], [t, 0.44, 3], '#8a6b45', 0.7);
    }
    line(items, [-0.44, 0.44, 2.4], [0.44, 0.44, 2.4], '#a8875c', 0.6);
  },

  pumpHouse(items, r, style) {
    box(items, -0.32, -0.28, 0.3, 0.28, 0, 13, '#9b8c7a');
    windowGrid(items, -0.32, -0.28, 0.3, 0.28, 3, 11, 2, 1, r, { litChance: 0.4 });
    gable(items, -0.36, -0.32, 0.34, 0.32, 13, 7, 'u', PAL.slate);
    // big suction pipe into the pump house
    line(items, [-0.34, 0.4, 1.4], [-0.34, 0.05, 1.4], PAL.steelDark, 3);
    items.push({ d: uvEllipseD(-0.34, 0.4, 1.4, 0.055, 0.045), fill: '#7c858e', stroke: '#3f474e', w: 0.6 });
    items.push({ d: uvEllipseD(-0.34, 0.4, 1.4, 0.03, 0.024), fill: '#3f474e' });
    line(items, [-0.34, 0.05, 1.4], [0.2, 0.05, 1.4], PAL.steelDark, 2.4);
  },

  waterTank(items, r, style) {
    // squat concrete service reservoir with a walkway rail
    cyl(items, 0, 0, 0.3, 0.3, 15, '#b8c4c4', 0.27);
    items.push({ d: uvEllipseD(0, 0, 15, 0.27), fill: '#93b2b4', stroke: '#5f7a7c', w: 0.8 });
    items.push({ d: uvEllipseD(0, 0, 15, 0.2), fill: '#6f9fb5', stroke: '#527b8d', w: 0.6 });
    line(items, [-0.3, 0.02, 15], [-0.3, 0.02, 19], '#5f7a7c', 0.8);
    line(items, [0.26, 0.02, 15], [0.26, 0.02, 19], '#5f7a7c', 0.8);
    line(items, [-0.3, 0.02, 19], [0.26, 0.02, 19], '#5f7a7c', 0.7);
    line(items, [-0.34, 0.28, 1], [-0.2, 0.02, 1], PAL.steelDark, 1.6);
  },

  pipeYard(items, r, style) {
    face(items, [-0.46, -0.46, 0.1, 0.46, -0.46, 0.1, 0.46, 0.46, 0.1, -0.46, 0.46, 0.1], '#8f9092', '#74757a', 0.6);
    for (let i = 0; i < 3; i++) logBeam(items, -0.16, -0.2 + i * 0.1, 0.7, 0.045, 1, 'u', '#8d97a0');
    for (let i = 0; i < 2; i++) logBeam(items, -0.1, 0.16 + i * 0.1, 0.6, 0.04, 1 + i * 1.6, 'u', '#7c858e');
    // valve wheel
    items.push({ d: discD(0.34, 0.02, 6, 4), fill: '#c0392b', stroke: '#6b1f16', w: 0.7 });
    line(items, [0.34, 0.02, 0], [0.34, 0.02, 6], '#4c545c', 1.2);
  },

  towerTank(items, r, style) {
    const legs = [[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]];
    for (const [u, v] of legs) line(items, [u, v, 0], [u * 0.6, v * 0.6, 23], '#5f727a', 1.3);
    for (let i = 1; i <= 2; i++) {
      const k = i / 3;
      for (let e = 0; e < 4; e++) {
        const a = legs[e], b = legs[(e + 1) % 4];
        line(items, [a[0] * (1 - k * 0.4), a[1] * (1 - k * 0.4), 23 * k], [b[0] * (1 - k * 0.4), b[1] * (1 - k * 0.4), 23 * k], '#4c5a60', 0.7);
      }
    }
    cyl(items, 0, 0, 0.28, 23, 35, '#b8c4c4', 0.26);
    cylBand(items, 0, 0, 0.27, 24, '#9aa8aa');
    cyl(items, 0, 0, 0.26, 35, 39, '#6f9fb5', 0.03);
    line(items, [0, 0, 39], [0, 0, 43], '#4c5a60', 0.9);
    // ladder up one leg
    line(items, [-0.29, -0.29, 0], [-0.17, -0.17, 23], '#c9cfd2', 0.8);
    for (let z = 3; z < 22; z += 3) line(items, [-0.29 + z * 0.005, -0.29 + z * 0.005, z], [-0.23 + z * 0.005, -0.23 + z * 0.005, z], '#aab2b6', 0.5);
    // outlet pipe
    line(items, [0.28, 0.28, 1], [0.44, 0.44, 1], PAL.steelDark, 1.6);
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
  // ground pad for the tile (each tile of a multi-tile industry has one, like the classic renderer)
  face(items, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], g, shade(g, 0.84), 0.7);
  // subtle concrete apron inset so the pad does not look like flat empty ground
  face(items, [-0.42, -0.42, 0.05, 0.42, -0.42, 0.05, 0.42, 0.42, 0.05, -0.42, 0.42, 0.05], shade(g, 1.04));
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
  const key = styleKey + ':' + piece + ':' + v;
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
