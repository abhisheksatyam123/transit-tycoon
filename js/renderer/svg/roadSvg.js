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
import { HALF_W, HALF_H } from '../iso.js';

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

/**
 * Concentric stroke bands of a road class (widest first). h: half width (tile units); dash: [on, off]
 * (tile units) with phase = arc position where the first dash starts; mark: marking band (skipped in
 * junction boxes); walk: sidewalk band.
 * @param {{paved:boolean, cls:number, hwy:boolean, bridge?:boolean}} s
 * @returns {{h:number, c:string, dash?:number[], phase?:number, mark?:boolean, walk?:boolean, joints?:boolean}[]}
 */
export function roadBands(s) {
  if (s.bridge) {
    // bridge deck over water: exactly the land road's bands (so pieces drawn by water and land tiles match
    // edge to edge), with a dark parapet + light rim just outside the outermost band
    const inner = roadBands({ paved: s.paved, cls: s.cls, hwy: s.hwy });
    const o = inner[0].h;
    return [{ h: o + 0.03, c: '#2f3237' }, { h: o + 0.012, c: '#8a8d93' }, ...inner];
  }
  const C = COLORS;
  if (s.hwy) {
    return [
      { h: 0.5, c: C.asphalt },
      { h: 0.474, c: C.white, mark: true },
      { h: 0.456, c: C.asphalt, mark: true },
      { h: 0.279, c: C.white, dash: [0.22, 0.28], phase: 0, mark: true },
      { h: 0.261, c: C.asphalt, mark: true },
      { h: 0.085, c: C.kerb },
      { h: 0.058, c: C.median },
    ];
  }
  if (s.paved) {
    const av = (s.cls | 0) > 0;
    const A = av ? 0.3 : 0.24;
    const b = [
      { h: WALK, c: C.walk, walk: true },
      { h: WALK, c: C.joint, dash: [0.008, 0.117], phase: 0, joints: true },
      { h: A + 0.034, c: C.kerb },
      { h: A, c: C.gutter },
      { h: A - 0.012, c: C.asphalt },
    ];
    if (av) {
      b.push({ h: A / 2 + 0.007, c: C.white, dash: [0.25, 0.25], phase: 0.125, mark: true });
      b.push({ h: A / 2 - 0.007, c: C.asphalt, mark: true });
      b.push({ h: 0.024, c: C.yellow, mark: true });
      b.push({ h: 0.009, c: C.asphalt, mark: true });
    } else {
      b.push({ h: 0.009, c: C.white, dash: [0.4, 0.6], phase: 0.3, mark: true });
    }
    return b;
  }
  return [
    { h: 0.26, c: C.shoulder },
    { h: 0.215, c: C.asphalt },
    { h: 0.197, c: C.white, mark: true },
    { h: 0.185, c: C.asphalt, mark: true },
    { h: 0.009, c: C.white, dash: [0.4, 0.6], phase: 0.3, mark: true },
  ];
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
      for (const d of ds) items.push({ d, stroke: b.c, w: 2 * b.h * U, cap: 'butt', mark: !!b.mark });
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

/**
 * Junction / dead-end / corner node tile scene: arms from the centre to each connected edge midpoint
 * (round caps union into a turning disc), kerb fillets between perpendicular arms, a paved plaza on
 * town junctions, zebra crossings and stop lines on town junction arms.
 * @param {number} mask road mask N=1,E=2,S=4,W=8
 * @param {{paved:boolean, cls:number, hwy:boolean}} s
 * @returns {object[]} items
 */
export function junctionItems(mask, s, opts = {}) {
  const arms = ARMS.filter((a) => mask & a[0]);
  if (!arms.length) return [];
  if (arms.length === 2) {
    // straight or corner node tile (metro entrance, grade separation, crossing): the same ribbon bands as
    // degree-2 net tiles, along a straight line or a quadratic curve tangent to both arms at the tile edges
    const c = U / 2, R = U / 2 + 8;
    const [, ax, ay] = arms[0], [, bx, by] = arms[1];
    const p = [];
    const e1 = [c + ax * R, c + ay * R], e2 = [c + bx * R, c + by * R];
    if (ax === -bx && ay === -by) p.push(e1[0], e1[1], e2[0], e2[1]);
    else {
      const N = 16;
      for (let k = 0; k <= N; k++) {
        const t = k / N, u = 1 - t;
        // straight lead-in over the overhang, then the quadratic between the edge midpoints
        const q0 = [c + ax * c, c + ay * c], q2 = [c + bx * c, c + by * c];
        p.push(u * u * q0[0] + 2 * u * t * c + t * t * q2[0], u * u * q0[1] + 2 * u * t * c + t * t * q2[1]);
      }
      p.unshift(e1[0], e1[1]); p.push(e2[0], e2[1]);
    }
    // t0: optional global arc length (tile units) at the overhang end, so dashes line up with the road
    // ribbon in the neighbouring net tile; default keeps the old local phase (tests / standalone).
    const it = ribbonItems([{ p, t0: opts.t0 === undefined ? -(R - c) / U : opts.t0 }], s);
    return opts.noMarks ? it.filter((i) => !i.mark) : it;
  }
  const c = U / 2, R = U / 2 + 4;
  const node = arms.length > 2;
  const plaza = s.paved && node;
  let armD = '';
  for (const [, ax, ay] of arms) armD += 'M' + c + ' ' + c + 'L' + f1(c + ax * R) + ' ' + f1(c + ay * R);
  const items = [];
  const bands = roadBands(s);
  const A = bands.find((b) => b.c === COLORS.asphalt && !b.mark).h; // carriageway edge (fillet reference)
  const r = s.hwy ? 0.06 : 0.12; // kerb corner fillet radius (tile units)
  if (plaza) {
    const i0 = (0.5 - WALK) * U, i1 = U - i0, rr = 0.06 * U;
    items.push({ d: `M${i0 + rr} ${i0}H${i1 - rr}A${rr} ${rr} 0 0 1 ${i1} ${i0 + rr}V${i1 - rr}A${rr} ${rr} 0 0 1 ${i1 - rr} ${i1}`
      + `H${i0 + rr}A${rr} ${rr} 0 0 1 ${i0} ${i1 - rr}V${i0 + rr}A${rr} ${rr} 0 0 1 ${i0 + rr} ${i0}Z`, fill: COLORS.walk });
    let g = '';
    for (let k = 1; k < 8; k++) { const v = (k * U) / 8; g += `M${v} ${i0}V${i1}M${i0} ${v}H${i1}`; }
    items.push({ d: g, stroke: COLORS.joint, w: 0.9, cap: 'butt' });
  }
  for (const b of bands) {
    if (b.mark || b.joints) continue;
    if (s.hwy && node && b.h < 0.1) continue; // highway median ends before a junction box
    items.push({ d: armD, stroke: b.c, w: 2 * b.h * U, cap: 'round' });
    // concave corner fillets between perpendicular arms (radius shrinks for wider bands: concentric arcs)
    const rho = A + r - b.h;
    if (rho <= 0.004 || b.walk) continue;
    let fd = '';
    for (let i = 0; i < arms.length; i++) {
      for (let j = 0; j < arms.length; j++) {
        const a1 = arms[i], a2 = arms[j];
        if (a1[1] * a2[1] + a1[2] * a2[2] !== 0 || a1[0] >= a2[0]) continue; // perpendicular pairs, once
        const P = (s1, s2) => [c + (a1[1] * s1 + a2[1] * s2) * U, c + (a1[2] * s1 + a2[2] * s2) * U];
        const K = P(b.h, b.h), Q1 = P(b.h, A + r), Q2 = P(A + r, b.h), Cc = P(A + r, A + r);
        const cr = (Q1[0] - Cc[0]) * (Q2[1] - Cc[1]) - (Q1[1] - Cc[1]) * (Q2[0] - Cc[0]);
        fd += `M${f1(K[0])} ${f1(K[1])}L${f1(Q1[0])} ${f1(Q1[1])}A${f1(rho * U)} ${f1(rho * U)} 0 0 ${cr > 0 ? 1 : 0} ${f1(Q2[0])} ${f1(Q2[1])}Z`;
      }
    }
    if (fd) items.push({ d: fd, fill: b.c });
  }
  if (opts.noMarks) return items;
  // markings
  if (!node && !s.hwy) {
    // dead end / corner: solid centre line from the edge toward the turning area (matches straights' colour)
    const yel = s.paved && (s.cls | 0) > 0;
    let md = '';
    const through = mask === 5 || mask === 10; // straight node tile (e.g. metro entrance): edge-to-edge centre line
    for (const [, ax, ay] of arms) md += 'M' + f1(c + ax * R) + ' ' + f1(c + ay * R) + 'L' + f1(c + ax * U * (through ? 0 : 0.3)) + ' ' + f1(c + ay * U * (through ? 0 : 0.3));
    if (through && !yel) {
      const [, ax, ay] = arms[0];
      items.push({ d: 'M' + f1(c + ax * 0.2 * U) + ' ' + f1(c + ay * 0.2 * U) + 'L' + f1(c - ax * 0.2 * U) + ' ' + f1(c - ay * 0.2 * U), stroke: COLORS.white, w: 0.018 * U, cap: 'butt' });
    }
    if (yel) {
      items.push({ d: md, stroke: COLORS.yellow, w: 0.048 * U, cap: 'butt' });
      items.push({ d: md, stroke: COLORS.asphalt, w: 0.018 * U, cap: 'butt' });
    }
  }
  if (s.paved && node && !s.hwy) {
    let zd = '';
    const Z = A - 0.035;
    for (const [, ax, ay] of arms) {
      const nx = -ay, ny = ax;
      const zc = 0.405 * U;
      zd += 'M' + f1(c + ax * zc - nx * Z * U) + ' ' + f1(c + ay * zc - ny * Z * U) + 'L' + f1(c + ax * zc + nx * Z * U) + ' ' + f1(c + ay * zc + ny * Z * U);
    }
    items.push({ d: zd, stroke: COLORS.white, w: 0.11 * U, cap: 'butt', dash: [0.032 * U, 0.03 * U], off: 0 });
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
let svgOn = true;
export function svgCanvasReady() {
  return svgOn && typeof Path2D !== 'undefined';
}

/**
 * Enable/disable the SVG road art (A/B and perf comparison against the pixel shader); callers must
 * invalidate the ground cache.
 * @param {boolean} on
 */
export function setSvgRoads(on) { svgOn = !!on; junctionSprites.clear(); }

/** Scratch layer: a scene is composited onto the target in one drawImage (its own clip pass stays local). */
let scratch = null, sctx = null;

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

/** Stable cache key of a scene. */
export function itemsKey(items) {
  let k = '';
  for (const it of items) k += it.d + '|' + (it.off || 0) + ';';
  return k;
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
const styleCode = (s) => (s.hwy ? 8 : 0) + (s.paved ? 4 : 0) + Math.min(3, s.cls | 0);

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
  let key = String((mask & 15) * 16 + styleCode(s));
  // straight node tiles carry a dash phase that must match the net ribbon entering from the neighbour;
  // quantise to 0.01 tile so the sprite cache still shares identical scenes
  if (t0 !== undefined) key += '@' + (Math.round(t0 * 100) / 100);
  const stubs = [];
  if (armStyles) {
    for (const a of ARMS) {
      const ns = armStyles[a[0]];
      if (!(mask & a[0]) || !ns || styleCode(ns) === styleCode(s) || !ns.paved || ns.hwy || (s.paved && !s.hwy)) continue;
      key += ':' + a[0] + '=' + styleCode(ns);
      stubs.push(a, ns);
    }
  }
  let sp = junctionSprites.get(key);
  if (sp !== undefined) return sp;
  const items = junctionItems(mask & 15, s, { t0 });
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
  const items = junctionItems(mask & 15, s, { t0 });
  return items.length ? (ctx) => drawItems(ctx, items) : null;
}
