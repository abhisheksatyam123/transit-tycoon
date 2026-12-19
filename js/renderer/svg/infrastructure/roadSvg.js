/**
 * SVG-authored road art (render-only). Every road tile is described as a small SVG scene in TOP-DOWN tile
 * space (viewBox unit square scaled to 0..U, tile centre at U/2): a stack of strokes along the road
 * centreline(s) — sidewalk, paving joints, kerb, gutter, asphalt, edge/lane/centre markings — plus fill
 * paths for junction plazas, kerb corner fillets (SVG arc commands), zebra crossings and stop lines.
 * Lateral markings (edge lines, lane dashes, double yellow) are concentric "bands": a wide stroke of the
 * marking colour overdrawn by a narrower asphalt stroke, so curves, straights and junctions share one
 * crisp vector style.
 *
 * Scene items: { d: SVG path data, stroke|fill: colour, w: stroke width, dash?: [on, off], off?: dash
 * offset, cap?: 'butt'|'round' } (all lengths in SVG units). Two backends render the SAME items:
 *  - itemsToSvg(): a standalone SVG document (iso `matrix(...)` projection + diamond clipPath), for
 *    export / inspection / tests;
 *  - drawItems(): synchronous canvas rendering via `new Path2D(d)` with identical SVG stroke semantics
 *    (width, dasharray, dashoffset, linecap, linejoin). Chunk builds in groundCache are synchronous on the
 *    main thread, so this avoids async <img> decoding pop-in and per-shape image loads.
 * When Path2D is unavailable (bun tests), callers fall back to the per-pixel shader (net/roadStyle.js).
 */
import { HALF_W, HALF_H } from '../../iso.js';
import { MIN_ROAD_LANES, MAX_ROAD_LANES, carriageHalfWidth } from '../../../config/roadTypes.js';

/** SVG units per tile edge. */
export const U = 128;
/** Clip overhang beyond the tile edge (SVG units): neighbouring tiles overlap, so no AA seams. */
const OVER = 6;
/** drawSloped triangle-clip growth (world px) for SVG sprites: keeps the OVER overhang on sloped tiles. */
export const SVG_SEAM = 1.8;
/**
 * Sprite padding (world px) around the tile diamond for SVG road art. The OVER overhang above is wider than
 * the bare TILE_W x TILE_H bounding box, so sprites made without this margin cut every stroke exactly on the
 * bbox edge: adjacent tiles then met with sub-pixel anti-aliased gaps (blue pinholes in the highway median,
 * notches in the edge lines). Padding realises the designed overlap between neighbouring sprites.
 */
export const SVG_PAD_X = 4;
export const SVG_PAD_Y = 2;

/** Sidewalk outer half width: a thin grass verge hides the neighbouring ground sprites' pixel edges. */
const WALK = 0.47;

/** Palette shared by every road tile type. */
export const COLORS = {
  asphalt: '#3c4149',
  gutter: '#30343a',
  kerb: '#d9d5cb',
  walk: '#bfb9ae',
  joint: '#a59f93',
  white: '#f1f1ea',
  yellow: '#efbf3a',
  shoulder: '#8c826c',
  median: '#5f8f3c',
};

/** Lane count of a style: explicit `lanes` (1..6), else the visual default of the road class. */
export function lanesOf(s) {
  if (s.lanes) return Math.max(MIN_ROAD_LANES, Math.min(MAX_ROAD_LANES, s.lanes | 0));
  if (s.hwy) return 4;
  return (s.cls | 0) > 0 ? ((s.cls | 0) === 3 ? 4 : 6) : 2;
}

/** Sort bands widest first (stable): every band then overdraws only what lies inside it. */
const widestFirst = (b) => b.sort((p, q) => q.h - p.h);

/**
 * Stroke bands of a road class (widest first). h: half width (tile units); dash: [on, off] (tile units) with
 * phase = arc position where the first dash starts; mark: marking band (skipped in junction boxes); walk:
 * sidewalk band; median: planted median band (skipped at junction boxes); role: stable key used to match
 * bands of arms with different lane counts.
 *
 * Lanes (style.lanes, see lanesOf): the carriage half width is A = carriageHalfWidth(lanes) and dashed
 * white dividers split [medianHalf .. outerEdge] into equal-width lanes synchronized with config/roadSide.js
 * (1 lane: none; 2: centre dash; 3: dividers at +-outerEdge/3; 4-5: double yellow centre + 1 divider/side;
 * 6: planted median at the centre + 2 dividers/side).
 * @param {{paved:boolean, cls:number, hwy:boolean, lanes?:number, bridge?:boolean}} s
 * @returns {{h:number, c:string, dash?:number[], phase?:number, mark?:boolean, walk?:boolean, joints?:boolean, median?:boolean, role:string}[]}
 */
/** Dirt (packed earth with wheel ruts), gravel (crushed light stone), and cobble (stone setts) bands: no markings. */
function unsurfacedBands(s) {
  const A = carriageHalfWidth(lanesOf(s));
  if (s.surface === 'dirt') {
    return [
      { h: Math.min(0.5, A + 0.07), c: '#6f7046', role: 'verge' },
      { h: A, c: '#8b6f47', role: 'dirt' },
      { h: A * 0.25 + 0.035, c: '#68502f', role: 'rut' },
      { h: A * 0.25 - 0.035, c: '#8b6f47', role: 'dirt' },
    ];
  }
  if (s.surface === 'gravel') {
    return [
      { h: Math.min(0.5, A + 0.055), c: '#7c7b67', role: 'verge' },
      { h: A, c: '#9e9b90', role: 'gravel' },
      { h: A * 0.24 + 0.03, c: '#848176', role: 'rut' },
      { h: A * 0.24 - 0.03, c: '#9e9b90', role: 'gravel' },
    ];
  }
  const kerb = !!s.paved;
  return [
    { h: Math.min(0.5, A + (kerb ? 0.045 : 0.03)), c: kerb ? '#a8a294' : '#8c8679', role: kerb ? 'kerb' : 'edge' },
    { h: A, c: '#8c8679', role: 'cobble' },
  ];
}

export function roadBands(s) {
  if (s.bridge) {
    // bridge deck over water/overpass: dark parapet outer wall, expansion-joint ticks, concrete coping
    // highlight, inner parapet shadow, then the land road's bands
    if (s.surface === 'cobble') {
      // T49: stone-arch deck: weathered flagstone carriageway (no asphalt / painted dashes), cut-stone parapet
      const A = carriageHalfWidth(lanesOf(s));
      return [
        { h: A + 0.07, c: '#8a8173', role: 'parapet' },
        { h: A + 0.06, c: '#6f675b', dash: [0.012, 0.238], phase: 0, joints: true, role: 'parapet-joint' },
        { h: A + 0.055, c: '#b8afa0', role: 'parapet-coping' },
        { h: A + 0.04, c: '#d2ccb9', role: 'rim' },
        { h: A + 0.028, c: '#6f675b', role: 'parapet-shadow' },
        { h: A + 0.02, c: '#b8afa0', role: 'kerb' },
        { h: A, c: '#968d7f', role: 'asphalt' }, // role kept: junction fillets look the carriageway up by it
        { h: A, c: '#6f675b', dash: [0.012, 0.113], phase: 0, joints: true, role: 'cobble-seam' },
      ];
    }
    const inner = roadBands({ paved: s.paved, cls: s.cls, hwy: s.hwy, lanes: s.lanes, surface: s.surface });
    const o = inner[0].h;
    return [
      { h: o + 0.034, c: '#2f3237', role: 'parapet' },
      { h: o + 0.028, c: '#484c52', dash: [0.012, 0.238], phase: 0, joints: true, role: 'parapet-joint' },
      { h: o + 0.025, c: '#9a9ea4', role: 'parapet-coping' },
      { h: o + 0.018, c: '#c4c7cc', role: 'rim' },
      { h: o + 0.008, c: '#35383e', role: 'parapet-shadow' },
      ...inner,
    ];
  }
  if (!s.hwy && (s.surface === 'dirt' || s.surface === 'gravel' || s.surface === 'cobble')) return unsurfacedBands(s);
  const C = COLORS;
  const n = lanesOf(s);
  const A = carriageHalfWidth(n);
  const out = [];
  const pushDivider = (o) => {
    out.push({ h: o + 0.007, c: C.white, dash: [0.25, 0.25], phase: 0, mark: true, role: 'mark' });
    out.push({ h: o - 0.007, c: C.asphalt, mark: true, role: 'mark' });
  };
  // Equal-division dashed white dividers across [medianHalf .. outerEdge], matching config/roadSide.js
  const laneMarks = (medianHalf, outerEdge) => {
    if (n === 3) {
      pushDivider(outerEdge / 3);
    } else if (n === 4 || n === 5) {
      pushDivider(medianHalf + (outerEdge - medianHalf) / 2);
    } else if (n >= 6) {
      const span = outerEdge - medianHalf;
      pushDivider(medianHalf + span / 3);
      pushDivider(medianHalf + (2 * span) / 3);
    }
  };
  if (s.hwy) {
    const O = Math.min(0.5, A + 0.09);
    const outerEdge = O - 0.026;
    const medianHalf = 0.068;
    out.push({ h: O, c: C.asphalt, role: 'asphalt' });
    out.push({ h: O - 0.055, c: '#353a42', role: 'wear' }, { h: medianHalf + 0.035, c: C.asphalt, role: 'wear-inner' });
    out.push({ h: O - 0.06, c: '#454b54', dash: [0.016, 0.094], phase: 0.02, joints: true, role: 'grain' });
    out.push({ h: outerEdge, c: C.white, mark: true, role: 'mark' }, { h: O - 0.044, c: C.asphalt, mark: true, role: 'mark' });
    laneMarks(medianHalf, outerEdge);
    out.push({ h: medianHalf, c: C.kerb, median: true, role: 'median-kerb' }, { h: 0.044, c: C.median, median: true, role: 'median-green' });
    return widestFirst(out);
  }
  if (s.paved) {
    const W = Math.min(0.5, A + 0.034 + 0.12); // sidewalk outer edge (grass verge hides ground seams)
    out.push({ h: Math.min(0.5, W + 0.008), c: '#7c7870', role: 'walk-edge' });
    out.push({ h: W, c: C.walk, walk: true, role: 'walk' });
    out.push({ h: W - 0.018, c: '#b7b1a5', dash: [0.11, 0.14], phase: 0.06, joints: true, role: 'walk-var' });
    out.push({ h: W, c: C.joint, dash: [0.008, 0.117], phase: 0, joints: true, role: 'joint' });
    out.push(
      { h: A + 0.034, c: C.kerb, role: 'kerb' },
      { h: A + 0.027, c: '#ece8df', role: 'kerb-hi' },
      { h: A + 0.004, c: '#282b31', role: 'gutter-ao' },
      { h: A, c: C.gutter, role: 'gutter' },
      { h: A - 0.012, c: C.asphalt, role: 'asphalt' },
      { h: Math.max(0.05, A * 0.74), c: '#363b43', role: 'wear' },
      { h: Math.max(0.03, A * 0.34), c: C.asphalt, role: 'wear-inner' },
      { h: Math.max(0.04, A - 0.035), c: '#454b54', dash: [0.014, 0.096], phase: 0.03, joints: true, role: 'grain' }
    );
  } else {
    out.push({ h: A + 0.045, c: C.shoulder, role: 'shoulder' }, { h: A, c: C.asphalt, role: 'asphalt' });
    out.push({ h: Math.max(0.05, A * 0.72), c: '#363b43', role: 'wear' }, { h: Math.max(0.03, A * 0.32), c: C.asphalt, role: 'wear-inner' });
    out.push({ h: Math.max(0.04, A - 0.04), c: '#454b54', dash: [0.014, 0.106], phase: 0.04, joints: true, role: 'grain' });
    out.push({ h: A - 0.018, c: C.white, mark: true, role: 'mark' }, { h: A - 0.030, c: C.asphalt, mark: true, role: 'mark' });
  }
  const outerEdge = Math.max(0.06, A - 0.012);
  const medianHalf = n >= 6 ? 0.038 : n >= 4 ? 0.024 : n === 2 ? 0.008 : 0;
  laneMarks(medianHalf, outerEdge);
  if (n === 2) out.push({ h: 0.008, c: C.white, dash: [0.4, 0.6], phase: 0.3, mark: true, role: 'mark' });
  if (n === 4 || n === 5) {
    // Crisp double yellow divider framed by dark centre asphalt so both stripes read at 1x zoom
    out.push(
      { h: 0.032, c: C.gutter, mark: true, role: 'mark' },
      { h: 0.024, c: C.yellow, mark: true, role: 'mark' },
      { h: 0.005, c: C.asphalt, mark: true, role: 'mark' }
    );
  }
  if (n >= 6) out.push({ h: 0.038, c: C.kerb, median: true, role: 'median-kerb' }, { h: 0.024, c: C.median, median: true, role: 'median-green' });
  return widestFirst(out);
}


const f1 = (v) => (Math.round(v * 10) / 10).toString();

/** Polyline [x0,y0,x1,y1,...] (SVG units) -> path data. */
export function polyD(p) {
  let d = 'M' + f1(p[0]) + ' ' + f1(p[1]);
  for (let k = 2; k < p.length; k += 2) d += 'L' + f1(p[k]) + ' ' + f1(p[k + 1]);
  return d;
}

const mod = (a, m) => ((a % m) + m) % m;

/**
 * Ribbon scene for degree-2 tiles: every band stroked along every polyline (band-major, so overlapping
 * ribbons union cleanly).
 * @param {{p:number[], t0:number}[]} polys tile-local polylines (SVG units) with arc length (tile units) at p[0]
 * @param {{paved:boolean, cls:number, hwy:boolean}} s
 * @returns {object[]} items
 */
export function ribbonItems(polys, s) {
  const items = [];
  const ds = polys.map((q) => polyD(q.p));
  for (const b of roadBands(s)) {
    if (!b.dash) {
      // q.round: span ends at a free dead end (net/index.js freeA/freeB): body bands get round caps there
      ds.forEach((d, k) => items.push({ d, stroke: b.c, w: 2 * b.h * U, cap: polys[k].round && !b.mark ? 'round' : 'butt', mark: !!b.mark }));
      continue;
    }
    const per = (b.dash[0] + b.dash[1]) * U;
    polys.forEach((q, k) => {
      items.push({ d: ds[k], stroke: b.c, w: 2 * b.h * U, cap: 'butt', mark: !!b.mark, dash: [b.dash[0] * U, b.dash[1] * U],
        off: Math.round(mod((q.t0 - (b.phase || 0)) * U, per) * 10) / 10 });
    });
  }
  return items;
}

/** Arm unit vectors (tile space, y down) for road mask bits N=1, E=2, S=4, W=8. */
const ARMS = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]];

/** Polyline (flat SVG units) of the two-arm node path: arm a edge -> arm b edge. Curves keep the midpoint at index. */
function twoArmPath(a, b) {
  const c = U / 2, R = U / 2 + 8;
  const [, ax, ay] = a, [, bx, by] = b;
  const p = [];
  const e1 = [c + ax * R, c + ay * R], e2 = [c + bx * R, c + by * R];
  if (ax === -bx && ay === -by) return { p: [e1[0], e1[1], e2[0], e2[1]], mid: -1 };
  const N = 16;
  for (let k = 0; k <= N; k++) {
    const t = k / N, u = 1 - t;
    // straight lead-in over the overhang, then the quadratic between the edge midpoints
    const q0 = [c + ax * c, c + ay * c], q2 = [c + bx * c, c + by * c];
    p.push(u * u * q0[0] + 2 * u * t * c + t * t * q2[0], u * u * q0[1] + 2 * u * t * c + t * t * q2[1]);
  }
  p.unshift(e1[0], e1[1]); p.push(e2[0], e2[1]);
  return { p, mid: (N / 2 + 1) * 2 };
}

/** Length (tile units) of a flat polyline (SVG units). */
function arcTiles(p) {
  let L = 0;
  for (let k = 2; k < p.length; k += 2) L += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  return L / U;
}

/** Lane-matched, non-marking bands of a style (junction / taper strokes). */
const bodyBands = (s, lanes, node) => roadBands({ ...s, lanes }).filter((b) => !b.mark && !b.joints && !(node && b.median));

/**
 * Taper for a straight node between a narrow and a wide arm (both halves drawn from the tile centre out):
 * the narrow arm's bands run from its edge to the centre, the wide arm's from the centre to its edge, and
 * between them every non-marking band is a filled trapezoid from the narrow half width (at the narrow tile
 * edge) to the wide half width (at the centre). Medians (wide only) taper to a point. Markings come after
 * the carriageway fills (their inner asphalt bands would otherwise hide a median), medians last.
 */
function taperItems(s, a, b, la, lb, t0) {
  const c = U / 2, R = 0.5 + 8 / U; // tile units
  const [, ax, ay] = a;
  const P = (sv, tv) => [c + (ax * sv - ay * tv) * U, c + (ay * sv + ax * tv) * U];
  // forward polylines: arm a edge -> centre (s from +R to 0), centre -> arm b edge (s from 0 to -R)
  const pa = [...P(R, 0), ...P(0, 0)], pb = [...P(0, 0), ...P(-R, 0)];
  const aNarrow = la < lb;
  const N = { p: aNarrow ? pa : pb, t0: aNarrow ? t0 : t0 + R }, W = { p: aNarrow ? pb : pa, t0: aNarrow ? t0 + R : t0 };
  const sE = aNarrow ? 0.5 : -0.5; // narrow tile edge
  const bN = bodyBands(s, Math.min(la, lb), false), bW = bodyBands(s, Math.max(la, lb), false);
  const byRole = new Map(bN.map((q) => [q.role, q]));
  const dN = polyD(N.p), dW = polyD(W.p);
  const out = [];
  const fill = (wide, n) => {
    const hn = n ? n.h : 0, hw = wide.h;
    const pt = (sv, tv) => P(sv, tv).map(f1);
    const [x0, y0] = pt(sE, hn), [x1, y1] = pt(sE, -hn), [x2, y2] = pt(0, -hw), [x3, y3] = pt(0, hw);
    out.push({ d: `M${x0} ${y0}L${x1} ${y1}L${x2} ${y2}L${x3} ${y3}Z`, fill: wide.c });
  };
  const stripe = (wide) => {
    const n = byRole.get(wide.role);
    if (n) out.push({ d: dN, stroke: n.c, w: 2 * n.h * U, cap: 'butt' });
    out.push({ d: dW, stroke: wide.c, w: 2 * wide.h * U, cap: 'butt' });
    fill(wide, n);
  };
  for (const q of bW) if (!q.median) stripe(q);
  // markings of each half with its own arm's lanes (dash phase from the global arc position)
  out.push(...ribbonItems([{ p: pa, t0 }], { ...s, lanes: la }).filter((i) => i.mark));
  out.push(...ribbonItems([{ p: pb, t0: t0 + R }], { ...s, lanes: lb }).filter((i) => i.mark));
  for (const q of bW) if (q.median) stripe(q);
  return out;
}

/**
 * Junction / dead-end / corner node tile scene: arms from the centre to each connected edge midpoint
 * (round caps union into a turning disc), kerb fillets between perpendicular arms, a paved plaza on
 * town junctions, zebra crossings and stop lines on town junction arms.
 * Arm widths: each arm carries min(node lanes, neighbour lanes) from opts.armStyles (bit -> neighbour style).
 * @param {number} mask road mask N=1,E=2,S=4,W=8
 * @param {{paved:boolean, cls:number, hwy:boolean, lanes?:number}} s
 * @param {{t0?:number, noMarks?:boolean, armStyles?:Object<number,object>}} [opts]
 * @returns {object[]} items
 */
export function junctionItems(mask, s, opts = {}) {
  const arms = ARMS.filter((a) => mask & a[0]);
  if (!arms.length) return [];
  const own = lanesOf(s);
  const armLanes = (a) => {
    const ns = opts.armStyles && opts.armStyles[a[0]];
    return ns ? Math.min(own, lanesOf(ns)) : own;
  };
  if (arms.length === 2) {
    // straight or corner node tile (metro entrance, grade separation, crossing): the same ribbon bands as
    // degree-2 net tiles, along a straight line or a quadratic curve tangent to both arms at the tile edges
    const la = armLanes(arms[0]), lb = armLanes(arms[1]);
    const c = U / 2, R = U / 2 + 8;
    // t0: optional global arc length (tile units) at the overhang end, so dashes line up with the road
    // ribbon in the neighbouring net tile; default keeps the old local phase (tests / standalone).
    const t0 = opts.t0 === undefined ? -(R - c) / U : opts.t0;
    const keep = (it) => (opts.noMarks ? it.filter((i) => !i.mark) : it);
    const path = twoArmPath(arms[0], arms[1]);
    if (la === lb) return keep(ribbonItems([{ p: path.p, t0 }], { ...s, lanes: la }));
    const [, ax, ay] = arms[0], [, bx, by] = arms[1];
    if (ax === -bx && ay === -by) return keep(taperItems(s, arms[0], arms[1], la, lb, t0));
    // curved node with unequal arms: each half of the curve keeps its own arm's lanes (abrupt at the centre)
    const h1 = path.p.slice(0, path.mid + 2), h2 = path.p.slice(path.mid);
    const it1 = ribbonItems([{ p: h1, t0 }], { ...s, lanes: la });
    const it2 = ribbonItems([{ p: h2, t0: t0 + arcTiles(h1) }], { ...s, lanes: lb });
    return keep([...it1, ...it2]);
  }
  const c = U / 2, R = U / 2 + 4;
  const node = arms.length > 2;
  const unsurf = s.surface === 'dirt' || s.surface === 'gravel' || s.surface === 'cobble';
  const plaza = s.paved && node && !unsurf;
  const r = s.hwy ? 0.06 : 0.12; // kerb corner fillet radius (tile units)
  // per arm: its own lane count, bands and carriageway edge (asphalt band half width)
  const per = arms.map((a) => {
    const L = armLanes(a);
    const bands = bodyBands(s, L, node);
    return { a, L, bands, A: (bands.find((b) => b.role === 'asphalt') || bands.find((b) => b.role === 'dirt' || b.role === 'gravel' || b.role === 'cobble')).h };
  });
  const items = [];
  let W = 0; // sidewalk outer half width of the widest arm: plaza size
  for (const p of per) for (const b of p.bands) if (b.walk) W = Math.max(W, b.h);
  if (plaza) {
    const i0 = (0.5 - W) * U, i1 = U - i0, rr = 0.06 * U;
    items.push({ d: `M${i0 + rr} ${i0}H${i1 - rr}A${rr} ${rr} 0 0 1 ${i1} ${i0 + rr}V${i1 - rr}A${rr} ${rr} 0 0 1 ${i1 - rr} ${i1}`
      + `H${i0 + rr}A${rr} ${rr} 0 0 1 ${i0} ${i1 - rr}V${i0 + rr}A${rr} ${rr} 0 0 1 ${i0 + rr} ${i0}Z`, fill: COLORS.walk });
    // weathered sidewalk paver tone variation + expansion-joint micro-marks
    const step = U / 8;
    let pvA = '', pvB = '';
    for (let gy = 0; gy < 8; gy++) {
      for (let gx = 0; gx < 8; gx++) {
        const px0 = gx * step, py0 = gy * step;
        if (px0 < i0 || px0 + step > i1 || py0 < i0 || py0 + step > i1) continue;
        const h = ((gx * 73856093) ^ (gy * 19349663)) >>> 0;
        if ((h % 5) === 0) pvA += `M${f1(px0 + 0.5)} ${f1(py0 + 0.5)}h${f1(step - 1)}v${f1(step - 1)}h${f1(-(step - 1))}Z`;
        else if ((h % 5) === 2) pvB += `M${f1(px0 + 0.5)} ${f1(py0 + 0.5)}h${f1(step - 1)}v${f1(step - 1)}h${f1(-(step - 1))}Z`;
      }
    }
    if (pvA) items.push({ d: pvA, fill: '#b5afa3' });
    if (pvB) items.push({ d: pvB, fill: '#c6c0b5' });
    let g = '';
    for (let k = 1; k < 8; k++) { const v = (k * U) / 8; g += `M${v} ${i0}V${i1}M${i0} ${v}H${i1}`; }
    items.push({ d: g, stroke: COLORS.joint, w: 0.9, cap: 'butt' });
    items.push({ d: `M${f1(i0 + 4)} ${f1(i0 + 4)}L${f1(i0 + 11)} ${f1(i0 + 9)}M${f1(i1 - 5)} ${f1(i1 - 4)}L${f1(i1 - 12)} ${f1(i1 - 8)}`, stroke: '#958f83', w: 0.7, cap: 'butt' });
  }
  // fillet of one perpendicular arm pair for one band role (concentric with the carriageway corner)
  const fillet = (a1, p1, a2, p2, role) => {
    const b1 = p1.bands.find((q) => q.role === role), b2 = p2.bands.find((q) => q.role === role);
    if (!b1 || !b2 || b1.walk) return '';
    const h1 = b1.h, h2 = b2.h, A1 = p1.A, A2 = p2.A;
    const rho1 = A1 + r - h1, rho2 = A2 + r - h2;
    if (Math.min(rho1, rho2) <= 0.004) return '';
    const P = (s1, s2) => [c + (a1[1] * s1 + a2[1] * s2) * U, c + (a1[2] * s1 + a2[2] * s2) * U];
    const K = P(h2, h1), Q1 = P(h2, A1 + r), Q2 = P(A2 + r, h1), Cc = P(A2 + r, A1 + r);
    const cr = (Q1[0] - Cc[0]) * (Q2[1] - Cc[1]) - (Q1[1] - Cc[1]) * (Q2[0] - Cc[0]);
    const arc = Math.abs(rho1 - rho2) < 1e-9
      ? `A${f1(rho1 * U)} ${f1(rho1 * U)} 0 0 ${cr > 0 ? 1 : 0} ${f1(Q2[0])} ${f1(Q2[1])}`
      : `Q${f1(Cc[0])} ${f1(Cc[1])} ${f1(Q2[0])} ${f1(Q2[1])}`; // unequal arms: quadratic through the corner
    return `M${f1(K[0])} ${f1(K[1])}L${f1(Q1[0])} ${f1(Q1[1])}${arc}Z`;
  };
  // band-major, widest first (roles in the widest arm's order); each arm strokes its own width
  const widest = per.reduce((x, y) => (y.bands[0].h > x.bands[0].h ? y : x));
  for (const band of widest.bands) {
    const role = band.role;
    for (const p of per) {
      const bp = p.bands.find((q) => q.role === role);
      if (!bp) continue;
      const [, ax, ay] = p.a;
      items.push({ d: 'M' + c + ' ' + c + 'L' + f1(c + ax * R) + ' ' + f1(c + ay * R), stroke: bp.c, w: 2 * bp.h * U, cap: 'round' });
    }
    // concave corner fillets between perpendicular arms (radius shrinks for wider bands: concentric arcs)
    let fd = '';
    for (let i = 0; i < per.length; i++) {
      for (let j = 0; j < per.length; j++) {
        const a1 = per[i].a, a2 = per[j].a;
        if (a1[1] * a2[1] + a1[2] * a2[2] !== 0 || a1[0] >= a2[0]) continue; // perpendicular pairs, once
        fd += fillet(a1, per[i], a2, per[j], role);
      }
    }
    if (fd) items.push({ d: fd, fill: band.c });
  }
  if (opts.noMarks) return items;
  // markings
  if (arms.length === 1 && s.paved && !s.hwy) {
    const [, ax, ay] = arms[0];
    const nx = -ay, ny = ax;
    const A = per[0].A;
    // Stone kerb turning collar around the closed end of a paved dead-end stub
    const kr = (A + 0.024) * U;
    const collarD = `M${f1(c + nx * kr)} ${f1(c + ny * kr)}A${f1(kr)} ${f1(kr)} 0 0 1 ${f1(c - nx * kr)} ${f1(c - ny * kr)}`;
    items.push({ d: collarD, stroke: COLORS.kerb, w: 0.036 * U, cap: 'round' });
    items.push({ d: collarD, stroke: '#ece8df', w: 0.016 * U, cap: 'round' });
    // Twin red/white reflective end-of-road bollards
    const bd = (A + 0.055) * U;
    const brOut = 0.018 * U;
    const brIn = 0.009 * U;
    let bolRed = '', bolWhite = '';
    for (const sg of [-1, 1]) {
      const bx = c - ax * bd + nx * sg * 0.08 * U;
      const by = c - ay * bd + ny * sg * 0.08 * U;
      bolRed += `M${f1(bx - brOut)} ${f1(by)}A${f1(brOut)} ${f1(brOut)} 0 1 0 ${f1(bx + brOut)} ${f1(by)}A${f1(brOut)} ${f1(brOut)} 0 1 0 ${f1(bx - brOut)} ${f1(by)}Z`;
      bolWhite += `M${f1(bx - brIn)} ${f1(by)}A${f1(brIn)} ${f1(brIn)} 0 1 0 ${f1(bx + brIn)} ${f1(by)}A${f1(brIn)} ${f1(brIn)} 0 1 0 ${f1(bx - brIn)} ${f1(by)}Z`;
    }
    items.push({ d: bolRed, fill: '#ef4444' });
    items.push({ d: bolWhite, fill: '#f8fafc' });
  }
  if (!node && !s.hwy && per[0].L >= 4 && s.paved) {
    // dead end, 4+ lanes: solid double yellow centre from the edge toward the turning area
    let md = '';
    for (const [, ax, ay] of arms) md += 'M' + f1(c + ax * R) + ' ' + f1(c + ay * R) + 'L' + f1(c + ax * U * 0.3) + ' ' + f1(c + ay * U * 0.3);
    items.push({ d: md, stroke: COLORS.yellow, w: 0.048 * U, cap: 'butt' });
    items.push({ d: md, stroke: COLORS.asphalt, w: 0.018 * U, cap: 'butt' });
  }
  if (s.paved && node && !s.hwy) {
    // subtle intersection center wear diamond
    const wr = 0.13 * U;
    items.push({
      d: `M${f1(c)} ${f1(c - wr)}L${f1(c + wr)} ${f1(c)}L${f1(c)} ${f1(c + wr)}L${f1(c - wr)} ${f1(c)}Z`,
      fill: '#353a42',
    });
    // deterministic cast-iron manhole cover (#2a2e35 fill + #4e545e ring)
    const mx = c + 0.06 * U;
    const my = c - 0.04 * U;
    const mr = 0.026 * U;
    const mhD = `M${f1(mx - mr)} ${f1(my)}A${f1(mr)} ${f1(mr)} 0 1 0 ${f1(mx + mr)} ${f1(my)}A${f1(mr)} ${f1(mr)} 0 1 0 ${f1(mx - mr)} ${f1(my)}Z`;
    items.push({ d: mhD, fill: '#2a2e35' });
    items.push({ d: mhD, stroke: '#4e545e', w: 0.008 * U, cap: 'butt' });
    // corner storm-drain gutter grates (#262a30 with 2 hairline grate bars)
    let grateFill = '';
    let grateBars = '';
    const gw = 0.015 * U;
    const gh = 0.011 * U;
    for (let i = 0; i < per.length; i++) {
      for (let j = 0; j < per.length; j++) {
        const a1 = per[i].a, a2 = per[j].a;
        if (a1[1] * a2[1] + a1[2] * a2[2] !== 0 || a1[0] >= a2[0]) continue;
        const gx = c + (a1[1] * (per[j].A + 0.006) + a2[1] * (per[i].A + 0.006)) * U;
        const gy = c + (a1[2] * (per[j].A + 0.006) + a2[2] * (per[i].A + 0.006)) * U;
        grateFill += `M${f1(gx - gw)} ${f1(gy - gh)}H${f1(gx + gw)}V${f1(gy + gh)}H${f1(gx - gw)}Z`;
        grateBars += `M${f1(gx - gw * 0.45)} ${f1(gy - gh)}V${f1(gy + gh)}M${f1(gx + gw * 0.45)} ${f1(gy - gh)}V${f1(gy + gh)}`;
      }
    }
    if (grateFill) {
      items.push({ d: grateFill, fill: '#262a30' });
      items.push({ d: grateBars, stroke: '#525864', w: 0.0045 * U, cap: 'butt' });
    }
    // extend 4+ lane avenue double-yellow centerlines up to the stop bar (0.31 * U)
    let md = '';
    let chevD = '';
    for (const p of per) {
      if (p.L < 4) continue;
      const [, ax, ay] = p.a;
      const nx = -ay, ny = ax;
      md += 'M' + f1(c + ax * R) + ' ' + f1(c + ay * R) + 'L' + f1(c + ax * (0.31 * U)) + ' ' + f1(c + ay * (0.31 * U));
      // subtle white straight-ahead lane chevrons on approach side of stop bars
      const tip = 0.225 * U;
      const tail = 0.275 * U;
      const wing = 0.024 * U;
      for (const sg of [-1, 1]) {
        const lo = sg * (p.A * 0.52) * U;
        const tx = c + ax * tip + nx * lo;
        const ty = c + ay * tip + ny * lo;
        const b1x = c + ax * tail + nx * (lo - wing);
        const b1y = c + ay * tail + ny * (lo - wing);
        const b2x = c + ax * tail + nx * (lo + wing);
        const b2y = c + ay * tail + ny * (lo + wing);
        chevD += `M${f1(b1x)} ${f1(b1y)}L${f1(tx)} ${f1(ty)}L${f1(b2x)} ${f1(b2y)}`;
      }
    }
    if (md) {
      items.push({ d: md, stroke: COLORS.yellow, w: 0.048 * U, cap: 'butt' });
      items.push({ d: md, stroke: COLORS.asphalt, w: 0.018 * U, cap: 'butt' });
    }
    if (chevD) {
      items.push({ d: chevD, stroke: COLORS.white, w: 0.011 * U, cap: 'butt' });
    }
    // solid white stop bars behind each zebra crossing (sc = 0.315 * U) + crisp zebra crossings (zc = 0.39 * U) with #32363d backing band
    let sd = '';
    let zd = '';
    for (const p of per) {
      const [, ax, ay] = p.a, nx = -ay, ny = ax, Z = p.A - 0.035;
      const sc = 0.315 * U;
      const zc = 0.39 * U;
      sd += 'M' + f1(c + ax * sc - nx * Z * U) + ' ' + f1(c + ay * sc - ny * Z * U) + 'L' + f1(c + ax * sc + nx * Z * U) + ' ' + f1(c + ay * sc + ny * Z * U);
      zd += 'M' + f1(c + ax * zc - nx * Z * U) + ' ' + f1(c + ay * zc - ny * Z * U) + 'L' + f1(c + ax * zc + nx * Z * U) + ' ' + f1(c + ay * zc + ny * Z * U);
    }
    items.push({ d: sd, stroke: COLORS.white, w: 0.022 * U, cap: 'butt' });
    items.push({ d: zd, stroke: '#32363d', w: 0.132 * U, cap: 'butt' });
    items.push({ d: zd, stroke: COLORS.white, w: 0.125 * U, cap: 'butt', dash: [0.032 * U, 0.03 * U], off: 0 });
  }
  if (unsurf) { // dirt/cobble junctions carry no painted lines, zebras or stop bars
    return items.filter((it) => it.stroke !== COLORS.white && it.stroke !== COLORS.yellow && it.stroke !== '#32363d' && it.stroke !== '#ececec');
  }
  return items;
}

/** Iso projection of tile space (0..U, centre U/2) onto a sprite context whose origin is the tile centre. */
export const ISO = [HALF_W / U, HALF_H / U, -HALF_W / U, HALF_H / U, 0, -HALF_H];

/**
 * Standalone SVG document of a tile scene: 2*TILE_W x 2*TILE_H pixels, iso-projected and clipped to the
 * tile diamond (with a small overhang).
 * @param {object[]} items
 * @returns {string}
 */
export function itemsToSvg(items) {
  const m = [ISO[0], ISO[1], ISO[2], ISO[3], HALF_W, 0].join(' ');
  let body = '';
  for (const it of items) {
    if (it.fill) { body += `<path d="${it.d}" fill="${it.fill}"/>`; continue; }
    body += `<path d="${it.d}" fill="none" stroke="${it.stroke}" stroke-width="${f1(it.w)}" stroke-linecap="${it.cap || 'butt'}" stroke-linejoin="round"`
      + (it.dash ? ` stroke-dasharray="${it.dash.map(f1).join(' ')}" stroke-dashoffset="${f1(it.off || 0)}"` : '') + '/>';
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${4 * HALF_W}" height="${4 * HALF_H}" viewBox="0 0 ${2 * HALF_W} ${2 * HALF_H}">`
    + `<defs><clipPath id="tile"><rect x="${-OVER}" y="${-OVER}" width="${U + 2 * OVER}" height="${U + 2 * OVER}"/></clipPath></defs>`
    + `<g transform="matrix(${m})" clip-path="url(#tile)">${body}</g></svg>`;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function svgCanvasReady() {
  return typeof Path2D !== 'undefined';
}

/** Scratch layer: a scene is composited onto the target in one drawImage (its own clip pass stays local). */
let scratch = null, sctx = null;
/** Drop the cached junction sprites and the scratch layer (tests). */
export function clearRoadSprites() { junctionSprites.clear(); scratch = null; sctx = null; }

/**
 * Render a tile scene into a sprite context (origin = tile centre, logical world px), via Path2D.
 * The scene is drawn on a scratch layer, clipped there once (destination-in, like the SVG clipPath on the
 * group), then composited, so content already in the target (rails under a deck) is untouched.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object[]} items
 */
export function drawItems(ctx, items) {
  const cv = ctx.canvas;
  if (!scratch) { scratch = document.createElement('canvas'); sctx = /** @type {CanvasRenderingContext2D} */ (scratch.getContext('2d')); }
  if (scratch.width !== cv.width || scratch.height !== cv.height) { scratch.width = cv.width; scratch.height = cv.height; }
  const g = sctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, scratch.width, scratch.height);
  g.setTransform(ctx.getTransform());
  g.transform(ISO[0], ISO[1], ISO[2], ISO[3], ISO[4], ISO[5]);
  g.lineJoin = 'round';
  const paths = new Map();
  for (const it of items) {
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { g.fillStyle = it.fill; g.fill(p); continue; }
    g.strokeStyle = it.stroke;
    g.lineWidth = it.w;
    g.lineCap = it.cap || 'butt';
    g.setLineDash(it.dash || []);
    g.lineDashOffset = it.off || 0;
    g.stroke(p);
  }
  // clip ONCE after all layers: a per-layer clip gives every stacked band the same partial edge coverage,
  // so lower bands (kerb, white lines) bled through as light seams under the next tile's edge
  g.setLineDash([]);
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = '#000';
  g.fillRect(-OVER, -OVER, U + 2 * OVER, U + 2 * OVER);
  g.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();
}

/** Junction sprite cache: finite set (16 masks x style). */
const junctionSprites = new Map();

/**
 * SVG-authored junction / dead-end sprite (cached) for drawSloped, or null without Path2D.
 * @param {number} mask road mask
 * @param {{paved:boolean, cls:number, hwy:boolean}} s
 * @param {(w:number,h:number,ax:number,ay:number,draw:(ctx:CanvasRenderingContext2D)=>void)=>any} makeSprite
 * @returns {any|null}
 */
const styleCode = (s) => `${(s.hwy ? 8 : 0) + (s.paved ? 4 : 0) + Math.min(3, s.cls | 0)}.${lanesOf(s)}${s.surface === 'dirt' ? 'd' : s.surface === 'gravel' ? 'g' : s.surface === 'cobble' ? 'c' : ''}`;

/**
 * Arm stubs for junction arms whose neighbouring road has another style (e.g. an avenue with sidewalks
 * entering a highway junction): that road's sidewalk + kerb run into the junction and end in a round nose,
 * its carriageway continues to the centre, then the junction's own surface takes over.
 * @param {number[]} arm [bit, ax, ay]
 * @param {{paved:boolean, cls:number, hwy:boolean}} ns neighbour style
 * @returns {object[]}
 */
function armStub(arm, ns) {
  const c = U / 2, [, ax, ay] = arm, nx = -ay, ny = ax;
  const bands = roadBands(ns);
  const walk = bands.find((q) => q.walk), kerb = bands.find((q) => q.c === COLORS.kerb);
  if (!walk || !kerb) return [];
  const A = kerb.h - 0.034; // carriageway half width (see roadBands)
  const R = U / 2 + 8, end = 0.5 - 0.22; // stub reaches 0.22 tile into the junction
  const seg = (off) => 'M' + f1(c + ax * R + nx * off * U) + ' ' + f1(c + ay * R + ny * off * U)
    + 'L' + f1(c + ax * end * U + nx * off * U) + ' ' + f1(c + ay * end * U + ny * off * U);
  const out = [];
  for (const sg of [-1, 1]) {
    const wo = (kerb.h + walk.h) / 2, wh = (walk.h - kerb.h) / 2;
    out.push({ d: seg(sg * wo), stroke: COLORS.walk, w: 2 * wh * U, cap: 'round' });
    out.push({ d: seg(sg * (A + 0.017)), stroke: COLORS.kerb, w: 0.034 * U, cap: 'round' });
  }
  return out;
}

export function svgJunctionSprite(mask, s, makeSprite, armStyles = null, t0 = undefined) {
  if (!svgCanvasReady()) return null;
  const own = lanesOf(s);
  let key = (mask & 15) + '|' + styleCode(s);
  if (s.bridge) key += '|bridge'; // parapeted water junction: must not share the land sprite
  // straight node tiles carry a dash phase that must match the net ribbon entering from the neighbour;
  // quantise to 0.01 tile so the sprite cache still shares identical scenes
  if (t0 !== undefined) key += '@' + (Math.round(t0 * 100) / 100);
  const stubs = [];
  if (armStyles) {
    for (const a of ARMS) {
      const ns = armStyles[a[0]];
      if (!(mask & a[0]) || !ns) continue;
      // arms of a neighbour with fewer lanes narrow the junction arm (see junctionItems)
      const L = Math.min(own, lanesOf(ns));
      if (L !== own) key += ':' + a[0] + '=L' + L;
      if (styleCode(ns) === styleCode(s) || !ns.paved || ns.hwy || (s.paved && !s.hwy)) continue;
      key += ':' + a[0] + '=' + styleCode(ns);
      stubs.push(a, ns);
    }
  }
  let sp = junctionSprites.get(key);
  if (sp !== undefined) return sp;
  const items = junctionItems(mask & 15, s, { t0, armStyles });
  // stubs on top: the paved neighbour's kerbs/sidewalks run 0.2 tile into the junction and end in a
  // round nose, its carriageway fills between them (then the junction surface takes over)
  for (let k = 0; k < stubs.length; k += 2) items.push(...armStub(stubs[k], stubs[k + 1]));
  sp = items.length ? makeSprite(2 * HALF_W + 2 * SVG_PAD_X, 2 * HALF_H + 2 * SVG_PAD_Y, HALF_W + SVG_PAD_X, HALF_H + SVG_PAD_Y, (ctx) => drawItems(ctx, items)) : null;
  if (sp) sp.seam = SVG_SEAM;
  junctionSprites.set(key, sp);
  return sp;
}

/**
 * Road-surface painter for level crossings (rails and barriers are drawn on top by the caller).
 * @param {number} mask road mask
 * @param {{paved:boolean, cls:number, hwy:boolean}} s
 * @returns {((ctx:CanvasRenderingContext2D)=>void)|null}
 */
export function svgCrossingRoadArt(mask, s) {
  if (!svgCanvasReady()) return null;
  const items = junctionItems(mask & 15, s, { noMarks: true });
  if (items.length) {
    const c = U / 2;
    const A = carriageHalfWidth(lanesOf(s));
    const Z = Math.max(0.05, A - 0.025);
    const stopOff = 0.22 * U;
    const tickEnd = 0.36 * U;
    let sd = '';
    let yd = '';
    for (const [bit, ax, ay] of ARMS) {
      if (!(mask & bit)) continue;
      const nx = -ay, ny = ax;
      sd += 'M' + f1(c + ax * stopOff - nx * Z * U) + ' ' + f1(c + ay * stopOff - ny * Z * U)
        + 'L' + f1(c + ax * stopOff + nx * Z * U) + ' ' + f1(c + ay * stopOff + ny * Z * U);
      for (const sg of [-1, 1]) {
        const edge = sg * (Z + 0.012) * U;
        yd += 'M' + f1(c + ax * stopOff + nx * edge) + ' ' + f1(c + ay * stopOff + ny * edge)
          + 'L' + f1(c + ax * tickEnd + nx * edge) + ' ' + f1(c + ay * tickEnd + ny * edge);
      }
    }
    if (sd) items.push({ d: sd, stroke: COLORS.white, w: 0.022 * U, cap: 'butt' });
    if (yd) items.push({ d: yd, stroke: COLORS.yellow, w: 0.018 * U, cap: 'butt' });
  }
  return items.length ? (ctx) => drawItems(ctx, items) : null;
}

/**
 * Raised road-deck painter for grade separations (road over rail): bridge-style SVG bands.
 * @param {number} mask road mask
 * @param {{paved:boolean, cls:number, hwy:boolean}} s
 * @returns {((ctx:CanvasRenderingContext2D)=>void)|null}
 */
export function svgDeckRoadArt(mask, s, t0 = undefined) {
  if (!svgCanvasReady()) return null;
  const items = junctionItems(mask & 15, { ...s, bridge: true }, { t0 });
  return items.length ? (ctx) => drawItems(ctx, items) : null;
}
