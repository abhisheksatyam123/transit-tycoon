/**
 * SVG-authored isometric bridge art (render-only). Every bridge piece (deck, headA, headB, pier) for all
 * 13 OpenTTD bridge types across 6 architectural families is described as a deterministic SVG scene in sprite
 * space (origin = tile centre, y up negative) and rasterised synchronously with `new Path2D(d)` into a
 * sprite canvas (`sprites/canvas.js` makeSprite) — matching svg/buildingSvg.js and svg/industrySvg.js.
 *
 * Families & variants (all 13 ids from config/bridges.js):
 *  - wooden: wooden (planked timber deck, balustrade posts & rails, cross-braced timber trestle piers)
 *  - concrete: concrete (haunched precast box-girder deck, chamfered parapets, rounded masonry arch piers)
 *  - girder: girder_steel (industrial blue-grey), girder_steel_2 (dark steel-cyan)
 *  - suspension: suspension_concrete (warm stone), suspension_steel (crimson), suspension_steel_2 (yellow)
 *  - cantilever: cantilever_steel (slate-blue), cantilever_steel_2 (bronze-brown), cantilever_steel_3 (red)
 *  - tubular: tubular_steel (brushed silver), tubular_steel_2 (dark titanium + cyan), tubular_silicon (dome)
 *
 * Style switch mirrors buildings/industries: `bridgeStyle()` / `setBridgeStyle('vector'|'classic')`,
 * persisted in localStorage key `tt.bridgeStyle`, default 'vector'. Without Path2D (headless tests) or in
 * classic mode, `vectorBridgeSprite()` returns null so callers can fall back to classic rendering.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite } from '../../sprites/canvas.js';
import { shade } from '../../palette.js';
import { BRIDGE_TYPES } from '../../../config/bridges.js';
import { carriageHalfWidth, LANE_W, MIN_ROAD_LANES, MAX_ROAD_LANES } from '../../../config/roadTypes.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.bridgeStyle';
/** Vertical headroom above tile centre (fits suspension pylons & cantilever peaks). */
export const TALL = 72;
/** Deck top elevation in sprite pixels above tile centre z=0. */
const DECK_Z = 4;
/** Deck slab thickness in sprite pixels. */
const DECK_THICK = 3.5;

/** All 6 architectural bridge families. */
export const BRIDGE_FAMILIES = Object.freeze([
  'wooden',
  'concrete',
  'girder',
  'suspension',
  'cantilever',
  'tubular',
]);

/** Mapping from every config/bridges.js id to its family and distinct material palette. */
const SPECS = Object.freeze({
  wooden: Object.freeze({
    family: 'wooden',
    main: '#9e7246',
    accent: '#b88956',
    dark: '#694726',
    rail: '#875e37',
    trim: '#464b52',
    sleeper: '#66482c',
  }),
  concrete: Object.freeze({
    family: 'concrete',
    main: '#b8b4aa',
    accent: '#d0ccc2',
    dark: '#86827a',
    rail: '#c4c0b6',
    trim: '#9a968e',
    sleeper: '#9b9a94',
  }),
  girder_steel: Object.freeze({
    family: 'girder',
    main: '#5e768a',
    accent: '#829cb2',
    dark: '#3b4d5c',
    rail: '#6d879c',
    trim: '#a4b9ca',
    sleeper: '#6d5034',
  }),
  girder_steel_2: Object.freeze({
    family: 'girder',
    main: '#345764',
    accent: '#5ca4b5',
    dark: '#203842',
    rail: '#416c7a',
    trim: '#7ecad9',
    sleeper: '#8e9296',
  }),
  suspension_concrete: Object.freeze({
    family: 'suspension',
    main: '#c4b69c',
    accent: '#ded3be',
    dark: '#8c7f68',
    rail: '#b5a78d',
    cable: '#615f5b',
    hanger: '#8f8c86',
    sleeper: '#999790',
  }),
  suspension_steel: Object.freeze({
    family: 'suspension',
    main: '#bc4333',
    accent: '#de6554',
    dark: '#7f281d',
    rail: '#a63829',
    cable: '#522a24',
    hanger: '#9c5247',
    sleeper: '#755638',
  }),
  suspension_steel_2: Object.freeze({
    family: 'suspension',
    main: '#d49a2a',
    accent: '#f0c056',
    dark: '#8f6415',
    rail: '#ba841e',
    cable: '#594825',
    hanger: '#a88944',
    sleeper: '#755638',
  }),
  cantilever_steel: Object.freeze({
    family: 'cantilever',
    main: '#526d82',
    accent: '#7896ad',
    dark: '#334657',
    rail: '#628096',
    trim: '#95b0c4',
    sleeper: '#6e5034',
  }),
  cantilever_steel_2: Object.freeze({
    family: 'cantilever',
    main: '#855f3e',
    accent: '#ab805a',
    dark: '#573c24',
    rail: '#735032',
    trim: '#bfa082',
    sleeper: '#694b30',
  }),
  cantilever_steel_3: Object.freeze({
    family: 'cantilever',
    main: '#b83a32',
    accent: '#de5d54',
    dark: '#7a221d',
    rail: '#9e2f28',
    trim: '#e88b84',
    sleeper: '#755538',
  }),
  tubular_steel: Object.freeze({
    family: 'tubular',
    main: '#9ba8b4',
    accent: '#cbd5de',
    dark: '#64717d',
    rib: '#73828f',
    glaze: 'rgba(186,208,224,0.24)',
    glow: '#dce7f0',
    sleeper: '#94989c',
  }),
  tubular_steel_2: Object.freeze({
    family: 'tubular',
    main: '#39434d',
    accent: '#596775',
    dark: '#232a31',
    rib: '#475461',
    glaze: 'rgba(56,217,245,0.16)',
    glow: '#38d9f5',
    sleeper: '#76828d',
  }),
  tubular_silicon: Object.freeze({
    family: 'tubular',
    main: '#b4e2f7',
    accent: '#e4f7ff',
    dark: '#6ba9c9',
    rib: '#64bce6',
    glaze: 'rgba(176,234,255,0.34)',
    glow: '#e8fbff',
    sleeper: '#8fb4c7',
  }),
});

/** Road & rail surface colours harmonised with roadSvg.js. */
const SURF = Object.freeze({
  asphalt: '#3c4149',
  asphaltDark: '#2e3239',
  curb: '#d9d5cb',
  white: '#f1f1ea',
  yellow: '#efbf3a',
  ballast: '#7e7970',
  ballastDark: '#635f57',
  railSteel: '#c8d2dc',
  railDark: '#505b66',
  catenary: '#4b5561',
  wire: '#8d99a6',
  monoBeam: '#9da5ad',
  monoDark: '#677078',
  maglevBed: '#4b5968',
  maglevCoil: '#38d9f5',
});

/** SVG coordinate rounding (0.1 px precision). */
const f1 = (n) => Math.round(n * 10) / 10;

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) {
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

/**
 * Axis-aligned bridge point: s along span (-0.5..+0.5), t across width (-hw..+hw, +t faces camera), z up in px.
 * For axis 'x': span along u, width along v. For axis 'y': span along v, width along u.
 */
function Q(axis, s, t, z = 0) {
  return axis === 'y' ? P(t, s, z) : P(s, t, z);
}

/** Path data for a closed polygon given as [x,y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Open polyline path data from [x,y] pairs. */
function lineD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d;
}

/** Push a filled polygon in bridge (s, t, z) coordinates. */
function bFace(items, axis, coords, fill, stroke = null, w = 0.75) {
  const pts = [];
  for (let i = 0; i < coords.length; i += 3) pts.push(Q(axis, coords[i], coords[i + 1], coords[i + 2]));
  const it = { d: polyD(pts), fill };
  if (stroke) { it.stroke = stroke; it.w = w; }
  items.push(it);
}

/** Push a stroked segment or polyline in bridge (s, t, z) coordinates. */
function bLine(items, axis, coords, stroke, w = 1.0, dash = null, cap = 'round') {
  const pts = [];
  for (let i = 0; i < coords.length; i += 3) pts.push(Q(axis, coords[i], coords[i + 1], coords[i + 2]));
  const it = { d: lineD(pts), stroke, w };
  if (dash) it.dash = dash;
  if (cap) it.cap = cap;
  items.push(it);
}

/** Lighting multiplier for a side face (+t) and end face (+s) matching iso sun from upper-right. */
function sideShade(axis, col, factor = 1) {
  return shade(col, (axis === 'y' ? 0.88 : 0.72) * factor);
}
function endShade(axis, col, factor = 1) {
  return shade(col, (axis === 'y' ? 0.72 : 0.88) * factor);
}

/** Axis-aligned 3D box in bridge (s, t, z) coordinates (draws visible +t side, +s end, and top face). */
function bBox(items, axis, s0, s1, t0, t1, z0, z1, color, outlineFactor = 0.45) {
  const e = shade(color, outlineFactor);
  // +t side face (camera-facing)
  bFace(items, axis, [s0, t1, z0, s1, t1, z0, s1, t1, z1, s0, t1, z1], sideShade(axis, color), e, 0.7);
  // +s end face (camera-facing)
  bFace(items, axis, [s1, t0, z0, s1, t1, z0, s1, t1, z1, s1, t0, z1], endShade(axis, color), e, 0.7);
  // top face
  bFace(items, axis, [s0, t0, z1, s1, t0, z1, s1, t1, z1, s0, t1, z1], shade(color, 1.12), e, 0.7);
}

/** Sloped prism in bridge (s, t, z) where z varies linearly from (z0A..z1A) at s0 to (z0B..z1B) at s1. */
function bRampBox(items, axis, s0, s1, t0, t1, z0A, z1A, z0B, z1B, color) {
  const e = shade(color, 0.45);
  bFace(items, axis, [s0, t1, z0A, s1, t1, z0B, s1, t1, z1B, s0, t1, z1A], sideShade(axis, color), e, 0.7);
  bFace(items, axis, [s1, t0, z0B, s1, t1, z0B, s1, t1, z1B, s1, t0, z1B], endShade(axis, color), e, 0.7);
  bFace(items, axis, [s0, t0, z1A, s1, t0, z1B, s1, t1, z1B, s0, t1, z1A], shade(color, 1.12), e, 0.7);
}

/** Compute deck half-width (tile units) and road carriageway half-width from layer and opts. */
function deckDims(layer, opts) {
  if (layer === 'rail') {
    return { deckHw: 0.30, roadHw: 0.22, lanes: 0 };
  }
  const lanes = Math.max(MIN_ROAD_LANES, Math.min(MAX_ROAD_LANES, (opts && opts.lanes) | 0 || 2));
  const roadHw = Math.min(0.42, carriageHalfWidth(lanes));
  const deckHw = Math.min(0.47, Math.max(0.29, roadHw + 0.065));
  return { deckHw, roadHw, lanes };
}

/** Elevation function along s (-0.5..+0.5) for deck, headA (rises -0.5->+0.5), or headB (drops -0.5->+0.5). */
function zAt(part, s) {
  if (part === 'headA') return DECK_Z * (s + 0.5);
  if (part === 'headB') return DECK_Z * (0.5 - s);
  return DECK_Z;
}

/* ============================================================================
 *  1. DECK SURFACE RENDERERS (ROAD & RAIL)
 * ========================================================================== */

/** Draw road carriageway, curbs, and scaled lane markings on the deck surface. */
function drawRoadSurface(items, axis, part, dims, spec) {
  const { roadHw, lanes } = dims;
  const s0 = -0.5, s1 = 0.5;
  const zA = zAt(part, s0) + 0.15;
  const zB = zAt(part, s1) + 0.15;
  const curbW = 0.032;

  // Curbs (back & front raised edges)
  bFace(items, axis, [s0, -roadHw - curbW, zA, s1, -roadHw - curbW, zB, s1, -roadHw, zB, s0, -roadHw, zA], SURF.curb, shade(SURF.curb, 0.7), 0.5);
  bFace(items, axis, [s0, roadHw, zA, s1, roadHw, zB, s1, roadHw + curbW, zB, s0, roadHw + curbW, zA], SURF.curb, shade(SURF.curb, 0.7), 0.5);

  // Asphalt carriageway (wooden bridges get subtle timber plank deck under wheel tracks)
  const surfCol = spec.family === 'wooden' ? shade(spec.main, 0.85) : SURF.asphalt;
  bFace(items, axis, [s0, -roadHw, zA, s1, -roadHw, zB, s1, roadHw, zB, s0, roadHw, zA], surfCol, SURF.asphaltDark, 0.55);

  // Timber plank seams for wooden road bridge
  if (spec.family === 'wooden') {
    for (let i = -4; i <= 4; i++) {
      const s = i * 0.11;
      const z = zAt(part, s) + 0.2;
      bLine(items, axis, [s, -roadHw, z, s, roadHw, z], shade(spec.dark, 0.85), 0.65, null, 'butt');
    }
  }

  // Edge lines
  const edgeT = roadHw - 0.022;
  bLine(items, axis, [s0, -edgeT, zA + 0.1, s1, -edgeT, zB + 0.1], SURF.white, 0.6, null, 'butt');
  bLine(items, axis, [s0, edgeT, zA + 0.1, s1, edgeT, zB + 0.1], SURF.white, 0.6, null, 'butt');

  // Lane markings matching roadTypes / roadSvg conventions
  const laneStep = Math.min(2 * LANE_W, (roadHw * 1.75) / Math.max(1, lanes));
  if (lanes === 2) {
    bLine(items, axis, [s0 + 0.04, 0, zA + 0.15, s1 - 0.04, 0, zB + 0.15], SURF.white, 0.85, [3.2, 3.2], 'butt');
  } else if (lanes === 3) {
    for (const off of [-laneStep * 0.5, laneStep * 0.5]) {
      bLine(items, axis, [s0 + 0.04, off, zA + 0.15, s1 - 0.04, off, zB + 0.15], SURF.white, 0.75, [2.8, 3.0], 'butt');
    }
  } else if (lanes >= 4) {
    // Double yellow centre line
    const sep = 0.014;
    bLine(items, axis, [s0, -sep, zA + 0.15, s1, -sep, zB + 0.15], SURF.yellow, 0.75, null, 'butt');
    bLine(items, axis, [s0, sep, zA + 0.15, s1, sep, zB + 0.15], SURF.yellow, 0.75, null, 'butt');
    // Outer lane dividers
    const halfCount = Math.floor(lanes / 2);
    for (let k = 1; k < halfCount; k++) {
      const off = k * laneStep;
      if (off < edgeT - 0.02) {
        bLine(items, axis, [s0 + 0.04, -off, zA + 0.15, s1 - 0.04, -off, zB + 0.15], SURF.white, 0.7, [2.6, 2.8], 'butt');
        bLine(items, axis, [s0 + 0.04, off, zA + 0.15, s1 - 0.04, off, zB + 0.15], SURF.white, 0.7, [2.6, 2.8], 'butt');
      }
    }
  }
}

/** Draw rail ballast, sleepers, twin steel rails (or monorail/maglev beam) + optional catenary portal. */
function drawRailSurface(items, axis, part, dims, spec, opts) {
  const trk = (opts && opts.trk) | 0;
  const electric = !!(opts && (opts.electric || trk === 1));
  const s0 = -0.5, s1 = 0.5;
  const zA = zAt(part, s0) + 0.15;
  const zB = zAt(part, s1) + 0.15;
  const bedHw = dims.roadHw;

  if (trk === 2) {
    // Monorail: sleek central guideway beam with side power rails
    bFace(items, axis, [s0, -bedHw, zA, s1, -bedHw, zB, s1, bedHw, zB, s0, bedHw, zA], shade(spec.dark, 0.9), shade(spec.dark, 0.6), 0.5);
    bRampBox(items, axis, s0, s1, -0.075, 0.075, zA, zA + 2.8, zB, zB + 2.8, SURF.monoBeam);
    bLine(items, axis, [s0, 0.075, zA + 1.4, s1, 0.075, zB + 1.4], '#e8c454', 0.8, null, 'butt');
    bLine(items, axis, [s0, 0, zA + 2.9, s1, 0, zB + 2.9], '#e2e8f0', 0.7, null, 'butt');
    return;
  }

  if (trk === 3) {
    // Maglev: futuristic levitation trough with cyan induction strips
    bFace(items, axis, [s0, -bedHw, zA, s1, -bedHw, zB, s1, bedHw, zB, s0, bedHw, zA], SURF.maglevBed, '#28323c', 0.6);
    bRampBox(items, axis, s0, s1, -0.14, -0.09, zA, zA + 1.9, zB, zB + 1.9, '#8b9aa8');
    bRampBox(items, axis, s0, s1, 0.09, 0.14, zA, zA + 1.9, zB, zB + 1.9, '#8b9aa8');
    // Central linear-motor induction coil strip
    bFace(items, axis, [s0, -0.045, zA + 0.2, s1, -0.045, zB + 0.2, s1, 0.045, zB + 0.2, s0, 0.045, zA + 0.2], '#2c3d4f');
    bLine(items, axis, [s0, -0.03, zA + 0.4, s1, -0.03, zB + 0.4], SURF.maglevCoil, 0.9, [2.5, 1.5], 'butt');
    bLine(items, axis, [s0, 0.03, zA + 0.4, s1, 0.03, zB + 0.4], SURF.maglevCoil, 0.9, [2.5, 1.5], 'butt');
    return;
  }

  // Conventional / electrified rail: ballast bed, sleepers, twin steel rails
  bFace(items, axis, [s0, -bedHw, zA, s1, -bedHw, zB, s1, bedHw, zB, s0, bedHw, zA], SURF.ballast, SURF.ballastDark, 0.55);

  const sleeperCol = spec.sleeper || '#6d5034';
  for (let i = -4; i <= 4; i++) {
    const s = i * 0.105;
    const z = zAt(part, s) + 0.25;
    bLine(items, axis, [s, -0.15, z, s, 0.15, z], sleeperCol, 1.55, null, 'butt');
  }

  // Twin steel rails (gauge ~0.18 tile units)
  for (const rt of [-0.09, 0.09]) {
    bLine(items, axis, [s0, rt, zA + 0.5, s1, rt, zB + 0.5], SURF.railDark, 1.6, null, 'butt');
    bLine(items, axis, [s0, rt, zA + 0.8, s1, rt, zB + 0.8], SURF.railSteel, 0.95, null, 'butt');
  }

  // Overhead catenary portal if electrified (on deck tiles and head portals)
  if (electric && spec.family !== 'tubular') {
    const sm = 0;
    const zm = zAt(part, sm);
    const mastH = 14;
    const mt = bedHw + 0.03;
    // Back mast, cross-arm, front mast
    bLine(items, axis, [sm, -mt, zm, sm, -mt, zm + mastH], SURF.catenary, 1.15);
    bLine(items, axis, [sm, -mt, zm + mastH - 1.5, sm, mt, zm + mastH - 1.5], SURF.catenary, 1.0);
    bLine(items, axis, [sm, mt, zm, sm, mt, zm + mastH], SURF.catenary, 1.15);
    // Contact & messenger wires spanning the tile
    bLine(items, axis, [s0, 0, zA + mastH - 3.2, s1, 0, zB + mastH - 3.2], SURF.wire, 0.65, null, 'butt');
    bLine(items, axis, [s0, 0, zA + mastH - 1.5, s1, 0, zB + mastH - 1.5], SURF.wire, 0.55, null, 'butt');
  }
}

/* ============================================================================
 *  2. FAMILY-SPECIFIC PIER BUILDERS
 * ========================================================================== */

/** Build a family-specific bridge pier extending from zTop (default 0) down to zBot (-pierH). */
function drawFamilyPier(items, axis, spec, hw, zTop, zBot) {
  const h = Math.max(4, zTop - zBot);
  const tOut = hw - 0.04;
  const tIn = hw * 0.45;

  if (spec.family === 'wooden') {
    // Timber trestle bent: cap beam, 3 vertical timber posts, X cross-braces
    bBox(items, axis, -0.10, 0.10, -tOut - 0.03, tOut + 0.03, zTop - 2.4, zTop, spec.dark);
    for (const pt of [-tOut, 0, tOut]) {
      bBox(items, axis, -0.055, 0.055, pt - 0.04, pt + 0.04, zBot, zTop - 2.2, spec.main);
    }
    // Cross-bracing in 1 or 2 tiers
    const tiers = h > 18 ? 2 : 1;
    const step = (h - 2.4) / tiers;
    for (let k = 0; k < tiers; k++) {
      const za = zBot + k * step + 1;
      const zb = zBot + (k + 1) * step - 0.5;
      bLine(items, axis, [0, -tOut, za, 0, tOut, zb], spec.dark, 1.25);
      bLine(items, axis, [0, tOut, za, 0, -tOut, zb], spec.dark, 1.25);
      bLine(items, axis, [0, -tOut, zb, 0, tOut, zb], spec.accent, 0.9);
    }
    return;
  }

  if (spec.family === 'concrete') {
    // Rounded/chamfered masonry-concrete arch pier with flared capital and stepped footing
    bBox(items, axis, -0.14, 0.14, -tOut - 0.02, tOut + 0.02, zBot, zBot + 3.0, spec.dark);
    bBox(items, axis, -0.11, 0.11, -tOut + 0.02, tOut - 0.02, zBot + 2.8, zTop - 2.6, spec.main);
    // Flared capital / arch springer
    bBox(items, axis, -0.15, 0.15, -tOut - 0.02, tOut + 0.02, zTop - 2.8, zTop, spec.accent);
    // Decorative recessed arch panel on front face
    const midZ = (zBot + zTop) * 0.5;
    bFace(items, axis, [
      -0.06, tOut - 0.01, zBot + 3.5,
      0.06, tOut - 0.01, zBot + 3.5,
      0.06, tOut - 0.01, midZ + 2,
      0, tOut - 0.01, midZ + 4,
      -0.06, tOut - 0.01, midZ + 2,
    ], shade(spec.dark, 0.82), shade(spec.dark, 0.5), 0.6);
    return;
  }

  if (spec.family === 'girder') {
    // Riveted steel I-beam H-columns with cross-braced diaphragm & concrete plinths
    for (const pt of [-tOut + 0.02, tOut - 0.02]) {
      bBox(items, axis, -0.09, 0.09, pt - 0.07, pt + 0.07, zBot, zBot + 2.6, '#9c9a92');
      bBox(items, axis, -0.06, 0.06, pt - 0.05, pt + 0.05, zBot + 2.5, zTop, spec.main);
      bLine(items, axis, [0, pt + 0.05, zBot + 2.6, 0, pt + 0.05, zTop], spec.accent, 0.85);
    }
    bBox(items, axis, -0.07, 0.07, -tOut, tOut, zTop - 2.6, zTop, spec.dark);
    bLine(items, axis, [0, -tOut + 0.05, zBot + 3, 0, tOut - 0.05, zTop - 2.6], spec.dark, 1.2);
    bLine(items, axis, [0, tOut - 0.05, zBot + 3, 0, -tOut + 0.05, zTop - 2.6], spec.dark, 1.2);
    return;
  }

  if (spec.family === 'suspension') {
    // Monumental twin-shaft tower pedestal with cutwater footing
    bBox(items, axis, -0.17, 0.17, -tOut - 0.05, tOut + 0.05, zBot, zBot + 3.5, '#8a8780');
    for (const pt of [-tOut, tOut]) {
      bBox(items, axis, -0.11, 0.11, pt - 0.06, pt + 0.06, zBot + 3.2, zTop, spec.main);
    }
    bBox(items, axis, -0.09, 0.09, -tOut, tOut, zTop - 3.0, zTop, spec.accent);
    bBox(items, axis, -0.08, 0.08, -tOut, tOut, zBot + h * 0.45, zBot + h * 0.45 + 2.2, spec.dark);
    return;
  }

  if (spec.family === 'cantilever') {
    // Heavy battered masonry/steel pier with angled haunch brackets
    bBox(items, axis, -0.16, 0.16, -tOut - 0.04, tOut + 0.04, zBot, zBot + 3.4, '#8f8b82');
    bBox(items, axis, -0.12, 0.12, -tOut, tOut, zBot + 3.2, zTop - 3.2, spec.dark);
    bBox(items, axis, -0.18, 0.18, -tOut - 0.02, tOut + 0.02, zTop - 3.4, zTop, spec.main);
    // Steel lattice gusset lines
    bLine(items, axis, [-0.15, tOut, zTop - 3.4, -0.05, tOut, zBot + 3.4], spec.accent, 0.9);
    bLine(items, axis, [0.15, tOut, zTop - 3.4, 0.05, tOut, zBot + 3.4], spec.accent, 0.9);
    return;
  }

  // Tubular: sleek aerodynamic Y-pylon pier
  bBox(items, axis, -0.12, 0.12, -tIn, tIn, zBot, zBot + 3.0, spec.dark);
  bFace(items, axis, [
    -0.08, tIn, zBot + 2.8,
    0.08, tIn, zBot + 2.8,
    0.13, tOut, zTop,
    -0.13, tOut, zTop,
  ], sideShade(axis, spec.main), shade(spec.dark, 0.6), 0.75);
  bFace(items, axis, [
    0.08, -tIn, zBot + 2.8,
    0.08, tIn, zBot + 2.8,
    0.13, tOut, zTop,
    0.13, -tOut, zTop,
  ], endShade(axis, spec.main), shade(spec.dark, 0.6), 0.75);
  if (spec.glow) {
    bLine(items, axis, [0, tIn + 0.02, zBot + 3.2, 0, tOut, zTop - 0.5], spec.glow, 1.0);
  }
}

/* ============================================================================
 *  3. FAMILY-SPECIFIC SUPERSTRUCTURES (BACK & FRONT SIDES + OVERHEAD)
 * ========================================================================== */

/** Draw one side's railing/truss/pylon/cantilever structure at lateral offset `sideT`. */
function drawFamilySide(items, axis, part, spec, sideT, isFront) {
  const s0 = -0.5, s1 = 0.5;
  const zA = zAt(part, s0);
  const zB = zAt(part, s1);
  const isHead = part === 'headA' || part === 'headB';
  const railShade = isFront ? spec.main : shade(spec.main, 0.76);
  const accShade = isFront ? spec.accent : shade(spec.accent, 0.78);
  const darkShade = isFront ? spec.dark : shade(spec.dark, 0.74);

  if (spec.family === 'wooden') {
    const rh = isHead ? 4.2 : 5.2;
    // Vertical timber posts
    const posts = [-0.46, -0.16, 0.16, 0.46];
    for (const ps of posts) {
      const pz = zAt(part, ps);
      bLine(items, axis, [ps, sideT, pz - 0.4, ps, sideT, pz + rh], darkShade, 1.55);
      bLine(items, axis, [ps, sideT, pz, ps, sideT, pz + rh], railShade, 0.9);
    }
    // Top and mid horizontal timber rails
    bLine(items, axis, [s0, sideT, zA + rh, s1, sideT, zB + rh], accShade, 1.45);
    bLine(items, axis, [s0, sideT, zA + rh * 0.52, s1, sideT, zB + rh * 0.52], railShade, 1.05);
    // Diagonal timber knee-braces on deck spans
    if (!isHead) {
      bLine(items, axis, [-0.46, sideT, zA, -0.16, sideT, zA + rh], darkShade, 0.85);
      bLine(items, axis, [0.46, sideT, zB, 0.16, sideT, zB + rh], darkShade, 0.85);
    }
    return;
  }

  if (spec.family === 'concrete') {
    const ph = isHead ? 4.2 : 5.4;
    const thick = 0.032;
    const t0 = sideT < 0 ? sideT - thick : sideT;
    const t1 = sideT < 0 ? sideT : sideT + thick;
    // Solid chamfered parapet wall
    bRampBox(items, axis, s0, s1, t0, t1, zA - 0.2, zA + ph, zB - 0.2, zB + ph, railShade);
    // Coping cap highlight
    bLine(items, axis, [s0, (t0 + t1) * 0.5, zA + ph + 0.2, s1, (t0 + t1) * 0.5, zB + ph + 0.2], accShade, 1.0);
    // Expansion joint seams
    for (const js of [-0.25, 0.0, 0.25]) {
      const jz = zAt(part, js);
      bLine(items, axis, [js, t1, jz, js, t1, jz + ph], darkShade, 0.65);
    }
    return;
  }

  if (spec.family === 'girder') {
    const gh = isHead ? 6.0 : 10.5;
    // Lower riveted plate girder web
    const webH = gh * 0.42;
    bFace(items, axis, [
      s0, sideT, zA - 0.5,
      s1, sideT, zB - 0.5,
      s1, sideT, zB + webH,
      s0, sideT, zA + webH,
    ], sideShade(axis, railShade), darkShade, 0.75);
    // Top chord & bottom flange
    bLine(items, axis, [s0, sideT, zA + gh, s1, sideT, zB + gh], accShade, 1.7);
    bLine(items, axis, [s0, sideT, zA + webH, s1, sideT, zB + webH], darkShade, 1.1);
    // Warren-truss diagonal bracing + vertical stiffeners
    const bays = 4;
    for (let i = 0; i < bays; i++) {
      const sa = s0 + (i / bays);
      const sb = s0 + ((i + 1) / bays);
      const sm = (sa + sb) * 0.5;
      const za = zAt(part, sa), zb = zAt(part, sb), zm = zAt(part, sm);
      bLine(items, axis, [sa, sideT, za, sm, sideT, zm + gh], railShade, 1.15);
      bLine(items, axis, [sm, sideT, zm + gh, sb, sideT, zb], railShade, 1.15);
      bLine(items, axis, [sa, sideT, za - 0.5, sa, sideT, za + gh], darkShade, 0.95);
    }
    bLine(items, axis, [s1, sideT, zB - 0.5, s1, sideT, zB + gh], darkShade, 0.95);
    return;
  }

  if (spec.family === 'suspension') {
    const rh = 4.2;
    // Stiffened deck railing
    bLine(items, axis, [s0, sideT, zA + rh, s1, sideT, zB + rh], railShade, 1.25);
    bLine(items, axis, [s0, sideT, zA + rh * 0.5, s1, sideT, zB + rh * 0.5], darkShade, 0.8);

    if (isHead) {
      // Anchorage block at ground end + descending main cable
      const anchorS = part === 'headA' ? -0.36 : 0.36;
      const anchorZ = zAt(part, anchorS);
      bBox(items, axis, anchorS - 0.12, anchorS + 0.12, sideT - 0.04, sideT + 0.04, anchorZ - 1, anchorZ + 9, railShade);
      const zCableStart = part === 'headA' ? anchorZ + 8 : zA + 18;
      const zCableEnd = part === 'headA' ? zB + 18 : anchorZ + 8;
      bLine(items, axis, [s0, sideT, zCableStart, s1, sideT, zCableEnd], spec.cable, 1.65);
      return;
    }

    // Tall H-frame suspension pylon column at centre (s = 0)
    const pylonH = 44;
    const colW = 0.055;
    bBox(items, axis, -colW, colW, sideT - 0.032, sideT + 0.032, zA - 2, zA + pylonH, railShade);
    // Pylon stepped cap
    bBox(items, axis, -colW - 0.015, colW + 0.015, sideT - 0.04, sideT + 0.04, zA + pylonH, zA + pylonH + 2.4, accShade);

    // Sweeping parabolic main cable on both halves of the span + vertical hangers
    const cablePts = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const s = -0.5 + (i / steps);
      const u = Math.abs(s) * 2; // 0 at pylon, 1 at tile edge
      // Graceful catenary/parabola dropping from pylon saddle (pylonH) down to z + 15 at edges
      const cz = zA + 15 + (pylonH - 15) * (1 - u) * (1 - u);
      cablePts.push(s, sideT, cz);
      if (i > 0 && i < steps && i !== steps / 2) {
        bLine(items, axis, [s, sideT, zA + rh, s, sideT, cz], spec.hanger, 0.72);
      }
    }
    bLine(items, axis, cablePts, spec.cable, 1.85);
    return;
  }

  if (spec.family === 'cantilever') {
    const peakH = isHead ? 12 : 30;
    const edgeH = isHead ? 5 : 10;
    // Lower chord
    bLine(items, axis, [s0, sideT, zA + 1, s1, sideT, zB + 1], darkShade, 1.5);
    // Iconic triangular/diamond cantilever top chords peaking at s = 0
    const zPeak = zAt(part, 0) + peakH;
    const zLeft = zA + edgeH;
    const zRight = zB + edgeH;
    bLine(items, axis, [s0, sideT, zLeft, 0, sideT, zPeak, s1, sideT, zRight], accShade, 2.0);
    // Mid horizontal tie chord
    bLine(items, axis, [s0, sideT, zA + edgeH * 0.85, s1, sideT, zB + edgeH * 0.85], railShade, 1.15);

    // Vertical posts & X-lattice diagonal web bracing
    const nodes = [-0.5, -0.25, 0, 0.25, 0.5];
    const topZ = (s) => zAt(part, s) + edgeH + (peakH - edgeH) * (1 - Math.abs(s) * 2);
    for (let i = 0; i < nodes.length; i++) {
      const ns = nodes[i];
      const nz = zAt(part, ns);
      bLine(items, axis, [ns, sideT, nz, ns, sideT, topZ(ns)], darkShade, 1.15);
      if (i < nodes.length - 1) {
        const ns2 = nodes[i + 1];
        const nz2 = zAt(part, ns2);
        bLine(items, axis, [ns, sideT, nz, ns2, sideT, topZ(ns2)], railShade, 0.95);
        bLine(items, axis, [ns, sideT, topZ(ns), ns2, sideT, nz2], railShade, 0.95);
      }
    }
    return;
  }

  // Tubular: lower side skirt fairing (arches are drawn in drawTubularDome)
  const skirtH = 5.2;
  bFace(items, axis, [
    s0, sideT, zA - 1,
    s1, sideT, zB - 1,
    s1, sideT, zB + skirtH,
    s0, sideT, zA + skirtH,
  ], sideShade(axis, railShade), darkShade, 0.7);
  if (spec.glow) {
    bLine(items, axis, [s0, sideT, zA + skirtH * 0.55, s1, sideT, zB + skirtH * 0.55], spec.glow, 1.15);
  }
}

/** Overhead cross-bracing between back (-hw) and front (+hw) structures for suspension, cantilever & tubular. */
function drawOverheadStructure(items, axis, part, spec, hw) {
  const isHead = part === 'headA' || part === 'headB';

  if (spec.family === 'suspension' && !isHead) {
    // H-frame horizontal portal cross-struts connecting the two pylon towers
    const z0 = DECK_Z;
    bBox(items, axis, -0.04, 0.04, -hw, hw, z0 + 21, z0 + 24.5, spec.main);
    bBox(items, axis, -0.04, 0.04, -hw, hw, z0 + 38, z0 + 41.5, spec.accent);
    // Subtle X-brace between upper and lower portal struts
    bLine(items, axis, [0, -hw + 0.04, z0 + 24.5, 0, hw - 0.04, z0 + 38], spec.dark, 0.95);
    bLine(items, axis, [0, hw - 0.04, z0 + 24.5, 0, -hw + 0.04, z0 + 38], spec.dark, 0.95);
    return;
  }

  if (spec.family === 'cantilever') {
    const peakH = isHead ? 12 : 30;
    const edgeH = isHead ? 5 : 10;
    const topZ = (s) => zAt(part, s) + edgeH + (peakH - edgeH) * (1 - Math.abs(s) * 2);
    // Transverse overhead portal struts at peak and quarter points
    for (const s of isHead ? [0] : [-0.25, 0, 0.25]) {
      const z = topZ(s);
      bLine(items, axis, [s, -hw, z, s, hw, z], spec.accent, 1.5);
    }
    if (!isHead) {
      // Overhead X wind-bracing between quarter points
      bLine(items, axis, [-0.25, -hw, topZ(-0.25), 0, hw, topZ(0)], spec.dark, 0.85);
      bLine(items, axis, [-0.25, hw, topZ(-0.25), 0, -hw, topZ(0)], spec.dark, 0.85);
      bLine(items, axis, [0, -hw, topZ(0), 0.25, hw, topZ(0.25)], spec.dark, 0.85);
      bLine(items, axis, [0, hw, topZ(0), 0.25, -hw, topZ(0.25)], spec.dark, 0.85);
    }
    return;
  }

  if (spec.family === 'tubular') {
    const domeH = isHead ? 15 : 21;
    const s0 = -0.5, s1 = 0.5;
    const zA = zAt(part, s0), zB = zAt(part, s1);

    // Translucent curved dome shell (layered front/top glaze strips for crystalline volume)
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const a0 = Math.PI * (k / segs);
      const a1 = Math.PI * ((k + 1) / segs);
      const t0 = -Math.cos(a0) * hw, h0 = Math.sin(a0) * domeH;
      const t1 = -Math.cos(a1) * hw, h1 = Math.sin(a1) * domeH;
      bFace(items, axis, [
        s0, t0, zA + h0,
        s1, t0, zB + h0,
        s1, t1, zB + h1,
        s0, t1, zA + h1,
      ], spec.glaze);
    }

    // Longitudinal crown spine & upper stringers
    bLine(items, axis, [s0, 0, zA + domeH, s1, 0, zB + domeH], spec.accent, 1.7);
    bLine(items, axis, [s0, -hw * 0.65, zA + domeH * 0.76, s1, -hw * 0.65, zB + domeH * 0.76], spec.rib, 1.0);
    bLine(items, axis, [s0, hw * 0.65, zA + domeH * 0.76, s1, hw * 0.65, zB + domeH * 0.76], spec.rib, 1.0);

    // Semicircular structural arch ribs
    const ribS = isHead ? [-0.25, 0.15, 0.45] : [-0.45, -0.15, 0.15, 0.45];
    for (const rs of ribS) {
      const rz = zAt(part, rs);
      const arcPts = [];
      for (let i = 0; i <= 10; i++) {
        const ang = Math.PI * (i / 10);
        arcPts.push(rs, -Math.cos(ang) * hw, rz + Math.sin(ang) * domeH);
      }
      bLine(items, axis, arcPts, spec.rib, 1.85);
      // Glowing cyan/crystalline highlight strip on tubular_steel_2 & tubular_silicon
      if (spec.glow) {
        const glowPts = [];
        for (let i = 2; i <= 8; i++) {
          const ang = Math.PI * (i / 10);
          glowPts.push(rs, -Math.cos(ang) * hw, rz + Math.sin(ang) * domeH + 0.35);
        }
        bLine(items, axis, glowPts, spec.glow, 0.95);
      }
    }
  }
}

/* ============================================================================
 *  4. DECK SLAB & HEAD ABUTMENT BUILDERS
 * ========================================================================== */

/** Draw the structural bridge deck slab / underside girder / haunched arch soffit. */
function drawDeckSlab(items, axis, part, spec, hw) {
  const s0 = -0.5, s1 = 0.5;
  const zA = zAt(part, s0);
  const zB = zAt(part, s1);

  if (part === 'headA' || part === 'headB') {
    // Solid sloped abutment wedge from ground z=0 up to deck height
    const zBotA = 0, zBotB = 0;
    const zTopA = zA, zTopB = zB;
    const abutCol = spec.family === 'wooden' ? spec.dark : spec.main;
    bFace(items, axis, [
      s0, hw, zBotA,
      s1, hw, zBotB,
      s1, hw, zTopB,
      s0, hw, zTopA,
    ], sideShade(axis, abutCol), shade(abutCol, 0.45), 0.75);
    // High end face
    const highS = part === 'headA' ? s1 : s0;
    bFace(items, axis, [
      highS, -hw, 0,
      highS, hw, 0,
      highS, hw, DECK_Z,
      highS, -hw, DECK_Z,
    ], endShade(axis, abutCol), shade(abutCol, 0.45), 0.7);
    // Top deck surface backing
    bFace(items, axis, [
      s0, -hw, zTopA,
      s1, -hw, zTopB,
      s1, hw, zTopB,
      s0, hw, zTopA,
    ], shade(spec.accent, 1.05), shade(spec.dark, 0.5), 0.7);
    return;
  }

  // Standard elevated deck slab
  if (spec.family === 'concrete') {
    // Haunched box-girder underside with shallow concrete arch curve
    bFace(items, axis, [
      s0, hw, zA - DECK_THICK - 2.2,
      -0.2, hw, zA - DECK_THICK + 0.4,
      0.2, hw, zA - DECK_THICK + 0.4,
      s1, hw, zB - DECK_THICK - 2.2,
      s1, hw, zB,
      s0, hw, zA,
    ], sideShade(axis, spec.main), shade(spec.dark, 0.5), 0.75);
    bFace(items, axis, [
      s0, -hw, zA, s1, -hw, zB, s1, hw, zB, s0, hw, zA,
    ], shade(spec.accent, 1.06), shade(spec.dark, 0.5), 0.7);
    return;
  }

  if (spec.family === 'tubular') {
    // Aerodynamic tapered belly fairing
    bFace(items, axis, [
      s0, hw, zA - 2.8,
      s1, hw, zB - 2.8,
      s1, hw, zB,
      s0, hw, zA,
    ], sideShade(axis, spec.dark), shade(spec.dark, 0.45), 0.7);
    bFace(items, axis, [
      s0, -hw, zA, s1, -hw, zB, s1, hw, zB, s0, hw, zA,
    ], shade(spec.main, 1.08), shade(spec.dark, 0.5), 0.7);
    return;
  }

  // Wooden / girder / suspension / cantilever deck fascia box
  bBox(items, axis, s0, s1, -hw, hw, zA - DECK_THICK, zA, spec.main);
  if (spec.family === 'wooden') {
    // Timber under-stringer beam accent
    bLine(items, axis, [s0, hw, zA - DECK_THICK * 0.5, s1, hw, zB - DECK_THICK * 0.5], spec.dark, 1.05);
  }
}

/* ============================================================================
 *  5. PUBLIC API: FAMILIES, SCENE BUILDER, SVG EXPORT, CANVAS DRAW, CACHE
 * ========================================================================== */

/** Set of all 13 valid bridge ids from config/bridges.js. */
const VALID_IDS = new Set(BRIDGE_TYPES.map((b) => b.id));

/**
 * Architectural family name for a bridge id, or null for unknown ids.
 * @param {string} bridgeId
 * @returns {'wooden'|'concrete'|'girder'|'suspension'|'cantilever'|'tubular'|null}
 */
export function bridgeFamilyOf(bridgeId) {
  if (typeof bridgeId !== 'string' || !VALID_IDS.has(bridgeId)) return null;
  return SPECS[bridgeId] ? SPECS[bridgeId].family : null;
}

/**
 * Build a deterministic isometric SVG scene for one bridge piece.
 * @param {string} bridgeId one of the 13 config/bridges.js ids
 * @param {'x'|'y'} [axis='x'] span axis
 * @param {'road'|'rail'} [layer='road'] carried transport layer
 * @param {'deck'|'headA'|'headB'|'pier'} [part='deck'] bridge piece
 * @param {{lanes?:number, electric?:boolean, trk?:number, pierH?:number}} [opts]
 * @returns {{w:number,h:number,ax:number,ay:number,bridgeId:string,family:string,axis:string,layer:string,part:string,items:object[]}}
 */
export function bridgeScene(bridgeId, axis = 'x', layer = 'road', part = 'deck', opts = {}) {
  const id = (typeof bridgeId === 'string' && SPECS[bridgeId]) ? bridgeId : 'wooden';
  const ax = axis === 'y' ? 'y' : 'x';
  const lay = layer === 'rail' ? 'rail' : 'road';
  const prt = (part === 'headA' || part === 'headB' || part === 'pier') ? part : 'deck';
  const o = opts || {};
  const spec = SPECS[id];
  const dims = deckDims(lay, o);
  const hw = dims.deckHw;
  const pierH = Math.max(0, Number.isFinite(o.pierH) ? o.pierH : (prt === 'pier' ? 16 : 0));

  const items = [];

  if (prt === 'pier') {
    const ph = pierH || 16;
    drawFamilyPier(items, ax, spec, hw, 0, -ph);
    const extraDown = Math.ceil(ph) + 8;
    return {
      w: TILE_W,
      h: TILE_H + TALL + extraDown,
      ax: HALF_W,
      ay: HALF_H + TALL,
      bridgeId: id,
      family: spec.family,
      axis: ax,
      layer: lay,
      part: prt,
      items,
    };
  }

  // 1. Optional supporting pier beneath deck
  if (prt === 'deck' && pierH > 0) {
    drawFamilyPier(items, ax, spec, hw, DECK_Z - DECK_THICK, DECK_Z - DECK_THICK - pierH);
  }

  // 2. Back superstructure (far side, t = -hw)
  drawFamilySide(items, ax, prt, spec, -hw, false);

  // 3. Structural deck slab / abutment wedge
  drawDeckSlab(items, ax, prt, spec, hw);

  // 4. Road or rail surface on top of deck
  if (lay === 'rail') {
    drawRailSurface(items, ax, prt, dims, spec, o);
  } else {
    drawRoadSurface(items, ax, prt, dims, spec);
  }

  // 5. Overhead structure (suspension cross-struts, cantilever portals, tubular dome)
  drawOverheadStructure(items, ax, prt, spec, hw);

  // 6. Front superstructure (camera-facing side, t = +hw)
  drawFamilySide(items, ax, prt, spec, hw, true);

  const extraDown = pierH > 0 ? Math.ceil(pierH) + 8 : 8;
  return {
    w: TILE_W,
    h: TILE_H + TALL + extraDown,
    ax: HALF_W,
    ay: HALF_H + TALL,
    bridgeId: id,
    family: spec.family,
    axis: ax,
    layer: lay,
    part: prt,
    items,
  };
}

/**
 * Export a bridge scene as a standalone SVG document (inspection, export, or tests).
 * @param {{w:number,h:number,ax:number,ay:number,items:object[]}} scene
 * @returns {string}
 */
export function bridgeSceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const m = it.m ? ` transform="matrix(${it.m.map(f1).join(' ')})"` : '';
    const stroke = it.stroke
      ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"`
        + (it.cap ? ` stroke-linecap="${it.cap}"` : '')
        + (it.dash ? ` stroke-dasharray="${it.dash.map(f1).join(' ')}"` : '')
      : '';
    const op = it.opacity != null ? ` opacity="${f1(it.opacity)}"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${op}${m}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/**
 * Draw a bridge scene onto a sprite canvas context (origin = tile centre).
 * Returns false when Path2D is unavailable.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{items:object[]}} scene
 * @returns {boolean}
 */
export function drawBridgeScene(ctx, scene) {
  if (!bridgeSvgReady()) return false;
  const paths = new Map();
  let lastM = null;
  ctx.save();
  ctx.lineJoin = 'round';
  for (const it of scene.items) {
    if (it.m !== lastM) {
      ctx.restore();
      ctx.save();
      ctx.lineJoin = 'round';
      if (it.m) ctx.transform(it.m[0], it.m[1], it.m[2], it.m[3], it.m[4], it.m[5]);
      lastM = it.m;
    }
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    const prevAlpha = ctx.globalAlpha;
    if (it.opacity != null) ctx.globalAlpha = it.opacity;
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) {
      ctx.strokeStyle = it.stroke;
      ctx.lineWidth = it.w || 1;
      ctx.lineCap = it.cap || 'round';
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash(it.dash || []);
      ctx.stroke(p);
    }
    if (it.opacity != null) ctx.globalAlpha = prevAlpha;
  }
  ctx.restore();
  return true;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function bridgeSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** Persisted style: 'vector' by default, 'classic' only when the user opted out. */
let style = 'vector';
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic';
} catch { /* private mode */ }

/** @returns {'vector'|'classic'} */
export function bridgeStyle() { return style; }

/**
 * Switch the bridge art style. Clears the sprite cache so the next frame repaints.
 * @param {'vector'|'classic'} s
 */
export function setBridgeStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  sprites.clear();
}

/** Sprite cache keyed by normalised bridge parameters. */
const sprites = new Map();

/**
 * Cached vector bridge sprite, or null when in classic mode, Path2D is unavailable, or id is unknown.
 * @param {string} bridgeId
 * @param {'x'|'y'} [axis='x']
 * @param {'road'|'rail'} [layer='road']
 * @param {'deck'|'headA'|'headB'|'pier'} [part='deck']
 * @param {{lanes?:number, electric?:boolean, trk?:number, pierH?:number}} [opts]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorBridgeSprite(bridgeId, axis = 'x', layer = 'road', part = 'deck', opts = {}) {
  if (style !== 'vector' || !bridgeSvgReady() || !bridgeFamilyOf(bridgeId)) return null;
  const ax = axis === 'y' ? 'y' : 'x';
  const lay = layer === 'rail' ? 'rail' : 'road';
  const prt = (part === 'headA' || part === 'headB' || part === 'pier') ? part : 'deck';
  const o = opts || {};
  const lanes = lay === 'road' ? Math.max(MIN_ROAD_LANES, Math.min(MAX_ROAD_LANES, (o.lanes | 0) || 2)) : 0;
  const electric = lay === 'rail' && (o.electric || (o.trk | 0) === 1) ? 1 : 0;
  const trk = lay === 'rail' ? (o.trk | 0) : 0;
  const pierH = Math.max(0, Number.isFinite(o.pierH) ? Math.round(o.pierH) : (prt === 'pier' ? 16 : 0));
  const key = `${bridgeId}:${ax}:${lay}:${prt}:${lanes}:${electric}:${trk}:${pierH}`;
  let sp = sprites.get(key);
  if (sp === undefined) {
    const scene = bridgeScene(bridgeId, ax, lay, prt, { lanes, electric: !!electric, trk, pierH });
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawBridgeScene(ctx, scene));
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the bridge sprite cache (tests / style switch). */
export function clearBridgeSprites() { sprites.clear(); }
