/**
 * SVG-authored station art (render-only): rail platforms, rail station canopies / station
 * houses, and bus / truck / tram stop shelters. Scenes are described as small SVG path
 * lists in sprite space (origin = tile centre, y up = negative) and rasterised synchronously
 * with `new Path2D(d)` into a sprite canvas (`sprites/canvas.js` makeSprite) — the same
 * approach as svg/roadSvg.js and svg/buildingSvg.js. No <img> decoding, no per-frame paths.
 *
 * Palette: the platform top reuses the road sidewalk colour (`ROAD.walk`), the safety line the
 * road white (`ROAD.white`) and the tactile strip the road yellow (`ROAD.yellow`), so a station
 * platform reads as part of the same vector town. Roofs are flat-shaded from the station style
 * tint (config/stationTypes.js) with the company blue as the default, matching the classic
 * canopy in sprites/buildings.js.
 *
 * Tiling: the platform ground scene is straight and symmetric along the station axis, and its
 * geometry spans the full tile (u/v -0.5..0.5), so adjacent platforms join exactly like the
 * vector road ribbons. Canopies share the same tile-spanning roof, so a multi-tile station has
 * one continuous roof per platform.
 *
 * Style switch mirrors the other vector domains: `stationStyle()` / `setStationStyle('vector'|
 * 'classic')`, persisted in localStorage key `tt.stationStyle`, default 'vector'. Without
 * Path2D (bun tests) or in classic mode every sprite builder returns null and the caller falls
 * back to the existing pixel-art renderer. Airports, docks, depots and landmarks stay classic.
 *
 * Rail station "level": the station record has no level field, so the tile's own station rail
 * bits give the running length of the station section: no bits = 1-tile halt, one bit = an end
 * tile (2+ tiles), both bits = a middle tile (3+ tiles). That picks the 1/2/3 storey station
 * house drawn on the platform start tile; every tile gets the platform canopy.
 */
import { HALF_W, HALF_H, TILE_W, TILE_H } from '../../iso.js';
import { makeSprite, spritePixelScale } from '../../sprites/canvas.js';
import { shade, COMPANY } from '../../palette.js';
import { COLORS as ROAD } from './roadSvg.js';

/** Style switch storage key (default 'vector'). */
const KEY = 'tt.stationStyle';
/** Tallest station-house sprite (3 storeys + roof above the platform). */
export const TALL = 64;
/** Classic road-stop sprite height above the tile centre (kept for identical anchors). */
const STOP_TALL = 40;

/** Palette shared with the vector town. */
const PLAT = {
  ballast: '#8d8577',
  trackbed: '#7c766c',
  sleeper: '#63432a',
  concrete: ROAD.walk,
  edge: ROAD.white,
  tactile: ROAD.yellow,
  joint: ROAD.joint,
  steel: '#4b5563',
  steelLight: '#9aa3ad',
  glass: 'rgba(176,220,242,0.48)',
  glassEdge: 'rgba(221,239,248,0.62)',
  slate: '#4d5762',
  cream: '#e0d5bd',
  brick: '#9b3d2e',
  timber: '#8a5a2b',
  timberDark: '#6b4a30',
  modern: '#c3c9cf',
  white: '#f4f4ee',
};

/** SVG coordinate rounding. */
const f1 = (n) => Math.round(n * 10) / 10;

/** Project a tile-space point (u along +x, v along +y, z up in px) to sprite px. */
function P(u, v, z = 0) { return [(u - v) * HALF_W, (u + v) * HALF_H - z]; }

/** Path data for a closed polygon given as [x,y] pairs. */
function polyD(pts) {
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return d + 'Z';
}

/** Projected closed polygon from flat [u,v,z, ...] tile-space points. */
function projD(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  return polyD(pts);
}

/** Filled (optionally outlined) tile-space polygon. */
function face(items, flat, fill, stroke = null, w = 0.8) {
  const d = projD(flat);
  if (stroke) items.push({ d, fill, stroke, w });
  else items.push({ d, fill });
}

/** Polyline (stroke only) from flat [u,v,z, ...] tile-space points. */
function line(items, flat, stroke, w, dash = null, off = 0) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push(P(flat[i], flat[i + 1], flat[i + 2]));
  let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  items.push(dash ? { d, stroke, w, dash, off, cap: 'butt' } : { d, stroke, w, cap: 'round' });
}

/** Axis mapping: canonical (a = along the track, p = across it) -> tile (u,v). */
function uv(axis, a, p) { return axis === 'y' ? [p, a] : [a, p]; }

/** Tile-space point on a station axis from canonical along/across coordinates. */
function AP(axis, a, p, z = 0) { const [u, v] = uv(axis, a, p); return [u, v, z]; }

/** Flat quad on the station axis (canonical a/p coordinates) at height z. */
function aFace(items, axis, a0, p0, a1, p1, z, fill, stroke = null, w = 0.8) {
  face(items, [...AP(axis, a0, p0, z), ...AP(axis, a1, p0, z), ...AP(axis, a1, p1, z), ...AP(axis, a0, p1, z)], fill, stroke, w);
}

/** Vertical quad on the station axis between (a0..a1) at across p. */
function pFace(items, axis, a0, a1, p, z0, z1, fill, stroke = null, w = 0.7) {
  face(items, [...AP(axis, a0, p, z0), ...AP(axis, a1, p, z0), ...AP(axis, a1, p, z1), ...AP(axis, a0, p, z1)], fill, stroke, w);
}

/** Vertical quad on the station axis between (p0..p1) at along a. */
function aEnd(items, axis, a, p0, p1, z0, z1, fill, stroke = null, w = 0.7) {
  face(items, [...AP(axis, a, p0, z0), ...AP(axis, a, p1, z0), ...AP(axis, a, p1, z1), ...AP(axis, a, p0, z1)], fill, stroke, w);
}

/** Axis-aligned box in canonical station space (only the visible sides + top, like sprites/shapes.js box). */
function box3(items, axis, a0, p0, a1, p1, z0, z1, color, topColor = null, outline = null) {
  pFace(items, axis, a0, a1, p1, z0, z1, shade(color, 0.82), outline);
  aEnd(items, axis, a1, p0, p1, z0, z1, shade(color, 0.64), outline);
  aFace(items, axis, a0, p0, a1, p1, z1, topColor || shade(color, 1.08), outline);
}

/** Gable roof whose ridge runs along the station axis. */
function gableRoof(items, axis, a0, p0, a1, p1, z, rise, color) {
  const pm = (p0 + p1) / 2;
  const edge = shade(color, 0.5);
  face(items, [...AP(axis, a0, p0, z), ...AP(axis, a1, p0, z), ...AP(axis, a1, pm, z + rise), ...AP(axis, a0, pm, z + rise)], shade(color, 1.14), edge, 0.8);
  face(items, [...AP(axis, a0, p1, z), ...AP(axis, a1, p1, z), ...AP(axis, a1, pm, z + rise), ...AP(axis, a0, pm, z + rise)], shade(color, 0.86), edge, 0.8);
  face(items, [...AP(axis, a1, p0, z), ...AP(axis, a1, p1, z), ...AP(axis, a1, pm, z + rise)], shade(color, 0.66), edge, 0.8);
}

/** Rounded-rect path in projected sprite space (for signs / glass panes seen head-on). */
function screenRounded(items, x, y, w, h, r, fill, stroke = null, sw = 0.7) {
  const d = `M${f1(x + r)} ${f1(y)}H${f1(x + w - r)}Q${f1(x + w)} ${f1(y)} ${f1(x + w)} ${f1(y + r)}`
    + `V${f1(y + h - r)}Q${f1(x + w)} ${f1(y + h)} ${f1(x + w - r)} ${f1(y + h)}`
    + `H${f1(x + r)}Q${f1(x)} ${f1(y + h)} ${f1(x)} ${f1(y + h - r)}`
    + `V${f1(y + r)}Q${f1(x)} ${f1(y)} ${f1(x + r)} ${f1(y)}Z`;
  items.push(stroke ? { d, fill, stroke, w: sw } : { d, fill });
}

/** Compact dark-navy departure/timetable display (#0f172a frame with amber #fbbf24 schedule bars). */
function departureBoard(items, x, y, w = 5.2, h = 2.6) {
  screenRounded(items, x - w / 2, y - h / 2, w, h, 0.4, '#0f172a', '#475569', 0.45);
  items.push({
    d: `M${f1(x - w / 2 + 0.8)} ${f1(y - 0.5)}H${f1(x + w / 2 - 0.8)}M${f1(x - w / 2 + 0.8)} ${f1(y + 0.5)}H${f1(x + w / 2 - 1.5)}`,
    stroke: '#fbbf24',
    w: 0.55,
    cap: 'butt',
  });
}

/**
 * Rail platform ground tile scene: ballast, sleepers, rails and raised concrete platforms on
 * both sides, with a white safety line and a tactile strip along the track edge.
 * @param {'x'|'y'} axis
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}}
 */
export function platformScene(axis, style = 'standard') {
  const ax = axis === 'y' ? 'y' : 'x';
  const st = style || 'standard';
  const items = [];
  // ballast: full tile (continuous with the next platform tile)
  aFace(items, ax, -0.5, -0.5, 0.5, 0.5, 0, PLAT.ballast);
  // darker track bed in the middle, so the track reads at a glance
  aFace(items, ax, -0.5, -0.2, 0.5, 0.2, 0.15, PLAT.trackbed);
  // Crushed-stone ballast stipple flecks along track bed
  for (let i = 0; i < 6; i++) {
    const ba = -0.42 + i * 0.165;
    const bp = ((i % 3) - 1) * 0.065;
    line(items, [...AP(ax, ba - 0.014, bp, 0.2), ...AP(ax, ba + 0.014, bp + 0.008, 0.2)], i % 2 ? '#686259' : '#a49d90', 0.7);
  }
  // sleepers: 4 per tile at a fixed 0.25 tile pitch -> the pattern continues across tiles
  for (const a of [-0.375, -0.125, 0.125, 0.375]) {
    aFace(items, ax, a - 0.022, -0.165, a + 0.022, 0.165, 0.45, PLAT.sleeper);
    // Sleeper wood-grain line & iron rail-clip ticks
    line(items, [...AP(ax, a, -0.14, 0.48), ...AP(ax, a, 0.14, 0.48)], '#4d321d', 0.45);
    for (const p of [-0.1, 0.1]) {
      line(items, [...AP(ax, a - 0.018, p - 0.018, 0.55), ...AP(ax, a + 0.018, p + 0.018, 0.55)], '#2c3138', 0.85);
    }
  }
  // rails: two parallel lines at +-0.1 tile from the centreline (matches sprites/transport drawRails)
  for (const p of [-0.1, 0.1]) {
    line(items, [...AP(ax, -0.5, p, 0.7), ...AP(ax, 0.5, p, 0.7)], '#3d3d3d', 1.8);
    line(items, [...AP(ax, -0.5, p, 1.0), ...AP(ax, 0.5, p, 1.0)], '#e6eaee', 0.8);
  }
  const deck = st === 'wooden' ? '#855830'
    : st === 'brick' ? '#b38b74'
    : st === 'shed' ? '#8d939a'
    : st === 'modern' ? '#9fa7b0'
    : PLAT.concrete;
  const sideTop = st === 'wooden' ? '#5e3c1f'
    : st === 'brick' ? PLAT.brick
    : st === 'shed' ? '#5a6169'
    : st === 'modern' ? '#5c6672'
    : shade(PLAT.concrete, 0.84);
  const deckH = st === 'wooden' ? 2.6 : 3;
  // platforms: raised slabs on both sides (mainland classic footprint)
  for (const s of [1, -1]) {
    const p0 = s > 0 ? 0.26 : -0.5;
    const p1 = s > 0 ? 0.5 : -0.26;
    // visible vertical side (toward the camera): near platform outer edge, far platform track edge
    pFace(items, ax, -0.5, 0.5, p1, 0, deckH, sideTop, shade(sideTop, 0.72), 0.6);
    aFace(items, ax, -0.5, p0, 0.5, p1, deckH, deck);
    if (st === 'wooden') {
      // longitudinal timber planks along the platform
      for (const lp of [0.32, 0.39, 0.45]) {
        const pp = s > 0 ? lp : -lp;
        line(items, [...AP(ax, -0.5, pp, deckH + 0.08), ...AP(ax, 0.5, pp, deckH + 0.08)], '#523419', 0.5);
      }
    } else {
      // slab joints across the platform: pitch 0.25 tile, continuous across tiles
      for (const a of [-0.375, -0.125, 0.125, 0.375]) {
        line(items, [...AP(ax, a, p0 + 0.02, deckH + 0.08), ...AP(ax, a, p1 - 0.02, deckH + 0.08)], PLAT.joint, 0.55);
      }
      // Weathered concrete deck flecks
      const midP = (p0 + p1) * 0.5;
      for (const a of [-0.25, 0.0, 0.25]) {
        line(items, [...AP(ax, a - 0.02, midP + s * 0.03, deckH + 0.09), ...AP(ax, a + 0.02, midP + s * 0.03, deckH + 0.09)], shade(deck, 0.86), 0.6);
      }
    }
    // white safety line just inside the track edge, tactile strip + bump dots behind it
    const edgeP = s > 0 ? 0.285 : -0.285;
    const tactileP = s > 0 ? 0.335 : -0.335;
    line(items, [...AP(ax, -0.5, edgeP, deckH + 0.12), ...AP(ax, 0.5, edgeP, deckH + 0.12)], PLAT.edge, 0.75);
    line(items, [...AP(ax, -0.5, tactileP, deckH + 0.1), ...AP(ax, 0.5, tactileP, deckH + 0.1)], PLAT.tactile, 1.15);
    for (const ta of [-0.36, -0.18, 0.0, 0.18, 0.36]) {
      const [dx, dy] = P(...uv(ax, ta, tactileP), deckH + 0.14);
      items.push({ d: `M${f1(dx - 0.45)} ${f1(dy)}H${f1(dx + 0.45)}`, stroke: shade(PLAT.tactile, 0.68), w: 0.7 });
    }
    // a thin dark shade line under the platform lip makes the slab read at low zoom
    line(items, [...AP(ax, -0.5, p0, deckH - 0.4), ...AP(ax, 0.5, p0, deckH - 0.4)], shade(deck, 0.55), 0.5);
    // bevelled concrete kerb apron along outer platform edge
    const kerbOut = s > 0 ? 0.48 : -0.48;
    const kerbLip = s > 0 ? 0.495 : -0.495;
    line(items, [...AP(ax, -0.5, kerbOut, deckH + 0.12), ...AP(ax, 0.5, kerbOut, deckH + 0.12)], shade(deck, 1.12), 0.85);
    line(items, [...AP(ax, -0.5, kerbLip, deckH - 0.12), ...AP(ax, 0.5, kerbLip, deckH - 0.12)], shade(deck, 0.60), 0.65);
    // deterministic platform micro-props along outer platform edge: bench, station lamp post, timetable/nameplate sign
    const outerP = s > 0 ? 0.43 : -0.43;
    // bench
    aFace(items, ax, -0.18, outerP - 0.025, 0.04, outerP + 0.025, deckH + 1.25, '#8a5a2b', '#4d321d', 0.5);
    line(items, [...AP(ax, -0.15, outerP, deckH), ...AP(ax, -0.15, outerP, deckH + 1.25)], '#334155', 0.65);
    line(items, [...AP(ax, 0.01, outerP, deckH), ...AP(ax, 0.01, outerP, deckH + 1.25)], '#334155', 0.65);
    // station lamp post
    line(items, [...AP(ax, 0.24, outerP, deckH), ...AP(ax, 0.24, outerP, deckH + 9.2)], '#334155', 0.9);
    const [lx, ly] = P(...uv(ax, 0.24, outerP), deckH + 9.4);
    items.push({ d: `M${f1(lx - 1.4)} ${f1(ly)}a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0`, fill: '#fde68a', stroke: '#1e293b', w: 0.45 });
    // timetable / nameplate sign
    line(items, [...AP(ax, -0.34, outerP, deckH), ...AP(ax, -0.34, outerP, deckH + 5.0)], '#475569', 0.75);
    const [nx, ny] = P(...uv(ax, -0.34, outerP), deckH + 5.0);
    screenRounded(items, nx - 2.4, ny - 2.3, 4.8, 2.4, 0.45, '#1e3a5f', '#e2e8f0', 0.45);
  }
  return { w: TILE_W, h: TILE_H + 8, ax: HALF_W, ay: HALF_H + 8, items };
}

/** Roof / wall colours for a station style. */
function stationPalette(style, tint) {
  switch (style) {
    case 'wooden': return { wall: PLAT.timber, roof: PLAT.timberDark, fascia: tint || PLAT.timberDark, steel: PLAT.timberDark, glass: null, top: shade(PLAT.timberDark, 1.2) };
    case 'brick': return { wall: PLAT.brick, roof: PLAT.slate, fascia: tint || PLAT.brick, steel: PLAT.steel, glass: PLAT.glass, top: '#dfe3e6' };
    case 'modern': return { wall: PLAT.modern, roof: PLAT.steelLight, fascia: tint || PLAT.steelLight, steel: PLAT.steelLight, glass: PLAT.glass, top: '#e9edf0' };
    case 'shed': return { wall: '#64707d', roof: '#334155', fascia: tint || '#334155', steel: '#334155', glass: PLAT.glass, top: '#788596' };
    default: return { wall: PLAT.cream, roof: PLAT.slate, fascia: tint || COMPANY.primary, steel: PLAT.steel, glass: PLAT.glass, top: '#dfe3e6' };
  }
}

/**
 * One platform canopy (or the classic lean-to for the wooden style) on both sides of the track.
 * All geometry spans the full tile along the track, so roofs join across station tiles.
 */
function canopy(items, axis, style, pal, level, skipNear = false) {
  if (style === 'shed') {
    const zEave = 14 + level;
    const zCrown = 22 + level;
    // Overall train shed spanning track + both platforms with glazed lantern ridge
    for (const s of [-1, 1]) {
      for (const a of [-0.36, 0.36]) {
        line(items, [...AP(axis, a, s * 0.45, 3), ...AP(axis, a, s * 0.45, zEave)], pal.steel, 1.5);
      }
      if (!skipNear || s < 0) {
        pFace(items, axis, -0.5, 0.5, s * 0.485, zEave - 4, zEave, pal.glass, PLAT.glassEdge, 0.5);
      }
    }
    // Vaulted roof pitches rising to glazed lantern peak over the track
    face(items, [...AP(axis, -0.5, -0.49, zEave), ...AP(axis, 0.5, -0.49, zEave),
      ...AP(axis, 0.5, -0.14, zCrown), ...AP(axis, -0.5, -0.14, zCrown)], pal.top, shade(pal.roof, 0.65), 0.7);
    face(items, [...AP(axis, -0.5, -0.14, zCrown), ...AP(axis, 0.5, -0.14, zCrown),
      ...AP(axis, 0.5, 0.14, zCrown + 1.4), ...AP(axis, -0.5, 0.14, zCrown + 1.4)], PLAT.glass, PLAT.glassEdge, 0.6);
    face(items, [...AP(axis, -0.5, 0.49, zEave), ...AP(axis, 0.5, 0.49, zEave),
      ...AP(axis, 0.5, 0.14, zCrown), ...AP(axis, -0.5, 0.14, zCrown)], shade(pal.roof, 0.92), shade(pal.roof, 0.58), 0.7);
    pFace(items, axis, -0.5, 0.5, 0.49, zEave - 1.5, zEave, pal.fascia, shade(pal.fascia, 0.55), 0.65);
    // Hanging departure/timetable display under shed eave
    const [dx, dy] = P(...uv(axis, 0, skipNear ? -0.36 : 0.36), zEave - 3.0);
    departureBoard(items, dx, dy);
    return;
  }
  const zBase = style === 'modern' ? 19 : style === 'wooden' ? 13 : 13 + level;
  for (const s of [-1, 1]) {
    if (skipNear && s > 0) continue; // a station house on this tile replaces the near canopy
    const p0 = s > 0 ? 0.31 : -0.5;
    const p1 = s > 0 ? 0.5 : -0.31;
    const pc = (p0 + p1) / 2;
    if (style === 'wooden') {
      // wooden halt: a pitched lean-to shed over the outer platform, on four timber posts
      if (s < 0) continue;
      const zEave = 10, zRidge = 15, pm = 0.385;
      for (const a of [-0.4, 0.4]) {
        line(items, [...AP(axis, a, 0.29, 3), ...AP(axis, a, 0.29, zEave)], '#5b4030', 1.7);
        line(items, [...AP(axis, a, 0.47, 3), ...AP(axis, a, 0.47, zEave)], '#5b4030', 1.7);
        // diagonal brace from the inner post to the roof
        line(items, [...AP(axis, a, 0.29, zEave - 2.4), ...AP(axis, a, pm, zEave + 2.6)], '#6b4a30', 0.9);
        // end gable triangle (shed silhouette)
        face(items, [...AP(axis, a, 0.27, zEave), ...AP(axis, a, 0.5, zEave), ...AP(axis, a, pm, zRidge)],
          shade(pal.fascia, 0.58), shade(pal.fascia, 0.38), 0.7);
      }
      // shallow pitched roof: far slope (lighter top), near slope (shaded), ridge beam
      face(items, [...AP(axis, -0.5, 0.27, zEave), ...AP(axis, 0.5, 0.27, zEave),
        ...AP(axis, 0.5, pm, zRidge), ...AP(axis, -0.5, pm, zRidge)], shade(pal.fascia, 1.5), shade(pal.fascia, 0.5), 0.8);
      face(items, [...AP(axis, -0.5, 0.5, zEave), ...AP(axis, 0.5, 0.5, zEave),
        ...AP(axis, 0.5, pm, zRidge), ...AP(axis, -0.5, pm, zRidge)], shade(pal.fascia, 0.9), shade(pal.fascia, 0.45), 0.8);
      pFace(items, axis, -0.5, 0.5, 0.5, zEave - 1.6, zEave, shade(pal.fascia, 0.68), shade(pal.fascia, 0.38), 0.7);
      line(items, [...AP(axis, -0.5, pm, zRidge + 0.4), ...AP(axis, 0.5, pm, zRidge + 0.4)], '#4a3220', 1.4);
      const [dx, dy] = P(...uv(axis, 0, pm), zEave - 1.8);
      departureBoard(items, dx, dy, 4.8, 2.4);
      continue;
    }
    // posts: two slim steel columns standing on the platform
    for (const a of [-0.34, 0.34]) {
      line(items, [...AP(axis, a, pc, 3), ...AP(axis, a, pc, zBase)], pal.steel, 1.3);
    }
    // glass back wall on the outer edge (front curtain wall for modern, low glazing otherwise)
    if (pal.glass) {
      const gz0 = style === 'modern' ? 3.5 : 6;
      pFace(items, axis, -0.5, 0.5, s > 0 ? 0.485 : -0.485, gz0, zBase - 1.2, pal.glass, PLAT.glassEdge, 0.45);
    }
    // flat corrugated/ribbed roof slab with underside purlin shadows
    aFace(items, axis, -0.5, p0, 0.5, p1, zBase + 1.4, pal.top);
    for (const ra of [-0.36, -0.18, 0.0, 0.18, 0.36]) {
      line(items, [...AP(axis, ra, p0 + 0.01, zBase + 1.45), ...AP(axis, ra, p1 - 0.01, zBase + 1.45)], shade(pal.top, 0.84), 0.45);
    }
    pFace(items, axis, -0.5, 0.5, s > 0 ? p1 : p1, zBase, zBase + 1.4, pal.fascia, shade(pal.fascia, 0.55), 0.6);
    // underside purlin shadow & centre beam
    line(items, [...AP(axis, -0.5, pc, zBase + 0.2), ...AP(axis, 0.5, pc, zBase + 0.2)], shade(pal.fascia, 0.62), 0.9);
    line(items, [...AP(axis, -0.5, p0 + 0.03, zBase - 0.1), ...AP(axis, 0.5, p0 + 0.03, zBase - 0.1)], 'rgba(20,26,34,0.22)', 0.75);
    // hanging dark-navy departure/timetable display under canopy
    const [dx, dy] = P(...uv(axis, 0, pc), zBase - 1.8);
    departureBoard(items, dx, dy);
  }
  // modern concrete: a taller flat canopy with a glass hall front over both platforms
  if (style === 'modern') {
    for (const s of [-1, 1]) {
      if (skipNear && s > 0) continue;
      const p1 = s > 0 ? 0.5 : -0.5;
      pFace(items, axis, -0.5, 0.5, p1, 3, zBase + 1.4, PLAT.glass, PLAT.glassEdge, 0.45);
    }
  }
}

/**
 * The station house on a platform end tile. Level 1 = small halt kiosk, 2 = two-storey
 * village station, 3 = three-storey town station. The footprint grows with the level but stays
 * on the near platform (no overhang past the tile).
 */
function stationHouse(items, axis, style, pal, level) {
  const lv = Math.max(1, Math.min(3, level | 0));
  const p0 = 0.3, p1 = 0.49;
  const a0 = lv === 1 ? -0.18 : lv === 2 ? -0.24 : -0.28;
  const a1 = -a0;
  const h = lv === 1 ? 13 : lv === 2 ? 20 : 27;
  const base = 3;
  const wall = pal.wall;
  const outline = shade(wall, 0.52);
  box3(items, axis, a0, p0, a1, p1, base, base + h, wall, shade(wall, 1.04), outline);
  // Brick / clapboard wall courses across front and end facades
  for (let cz = base + 3.5; cz < base + h - 2.5; cz += 3.2) {
    line(items, [...AP(axis, a0 + 0.01, p1 + 0.001, cz), ...AP(axis, a1 - 0.01, p1 + 0.001, cz)], shade(wall, 0.68), 0.4);
    line(items, [...AP(axis, a1 + 0.001, p0 + 0.01, cz), ...AP(axis, a1 + 0.001, p1 - 0.01, cz)], shade(wall, 0.54), 0.4);
  }
  // plinth / foundation
  aFace(items, axis, a0 - 0.01, p0 - 0.01, a1 + 0.01, p1 + 0.01, base + 1.2, shade(wall, 0.7), null);
  if (style === 'modern') {
    // flat roof with a parapet + rooftop plant
    aFace(items, axis, a0 - 0.03, p0 - 0.03, a1 + 0.03, p1 + 0.03, base + h + 1.3, pal.roof, shade(pal.roof, 0.6), 0.7);
    aFace(items, axis, a0 + 0.07, p0 + 0.07, a1 - 0.07, p0 + 0.15, base + h + 2.4, shade(pal.roof, 0.8), null);
  } else if (style === 'wooden') {
    gableRoof(items, axis, a0 - 0.04, p0 - 0.04, a1 + 0.04, p1 + 0.04, base + h, 5 + lv, pal.roof);
  } else {
    gableRoof(items, axis, a0 - 0.04, p0 - 0.04, a1 + 0.04, p1 + 0.04, base + h, 5 + lv, pal.roof);
    // chimney on the taller houses
    if (lv >= 2) {
      const a = a0 + (a1 - a0) * 0.28;
      box3(items, axis, a - 0.045, p0 + 0.11, a + 0.045, p0 + 0.17, base + h + 2, base + h + 7, PLAT.brick, shade(PLAT.brick, 1.15), shade(PLAT.brick, 0.5));
    }
  }
  // front wall (facing the camera): plinth band, door and windows on the +p face
  const fp = p1 + 0.001;
  const floors = lv;
  const fh = (h - 1.5) / floors;
  for (let f = 0; f < floors; f++) {
    const z0 = base + 1.8 + f * fh;
    const z1 = z0 + Math.min(4, fh - 2.2);
    const count = lv === 1 ? 1 : 2;
    for (let k = 0; k < count; k++) {
      const span = a1 - a0;
      const aw = Math.min(0.11, span / (count * 2.6));
      const ca = a0 + span * ((k + 1) / (count + 1)) - (f === 0 && lv > 1 ? span * 0.12 : 0);
      // window / door: door on the ground floor centre, windows otherwise
      const isDoor = f === 0 && k === (lv === 1 ? 0 : 1);
      const wz0 = isDoor ? base + 0.2 : z0;
      const wz1 = isDoor ? base + 6.4 : z1;
      pFace(items, axis, ca - aw, ca + aw, fp, wz0, wz1, isDoor ? shade(wall, 0.42) : (pal.glass ? '#3a6280' : '#5b4030'), '#1e293b', 0.65);
      if (!isDoor) {
        // Window sill & sky glint
        line(items, [...AP(axis, ca - aw - 0.01, fp + 0.002, wz0 - 0.2), ...AP(axis, ca + aw + 0.01, fp + 0.002, wz0 - 0.2)], PLAT.white, 0.75);
        line(items, [...AP(axis, ca - aw * 0.6, fp + 0.002, wz0 + (wz1 - wz0) * 0.72), ...AP(axis, ca + aw * 0.5, fp + 0.002, wz0 + (wz1 - wz0) * 0.28)], '#cde8f6', 0.55);
      }
    }
  }
  // end wall window on the +a face of the larger houses
  if (lv >= 2) {
    // projected window quad on the end face (across p, at along a1)
    const pz0 = base + 5, pz1 = base + 10;
    face(items, [...AP(axis, a1 + 0.001, p0 + 0.06, pz0), ...AP(axis, a1 + 0.001, p1 - 0.06, pz0),
      ...AP(axis, a1 + 0.001, p1 - 0.06, pz1), ...AP(axis, a1 + 0.001, p0 + 0.06, pz1)],
    '#3a6280', '#1e293b', 0.65);
    line(items, [...AP(axis, a1 + 0.002, p0 + 0.05, pz0 - 0.2), ...AP(axis, a1 + 0.002, p1 - 0.05, pz0 - 0.2)], PLAT.white, 0.75);
    line(items, [...AP(axis, a1 + 0.002, p0 + 0.08, pz0 + 3.6), ...AP(axis, a1 + 0.002, p1 - 0.08, pz0 + 1.4)], '#cde8f6', 0.55);
  }
  // company-blue fascia band above the door (standard / brick), a station board for all styles
  pFace(items, axis, a0, a1, p1 + 0.002, base + h - 3.4, base + h - 1.4, pal.fascia, null);
  // Brass-rimmed circular station clock centered on upper front gable/fascia for lv >= 2 (fixed 10:10 hands)
  if (lv >= 2) {
    const [cx, cy] = P(...uv(axis, 0, p1 + 0.004), base + h - 2.2);
    items.push({
      d: `M${f1(cx - 2.1)} ${f1(cy)}a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0`,
      fill: '#f8fafc',
      stroke: '#b45309',
      w: 0.75,
    });
    items.push({
      d: `M${f1(cx - 0.9)} ${f1(cy - 0.65)}L${f1(cx)} ${f1(cy)}L${f1(cx + 1.3)} ${f1(cy - 0.75)}`,
      stroke: '#0f172a',
      w: 0.55,
      cap: 'round',
    });
  }
  // station name board on a short pole at the end of the house
  const ba = a1 + 0.06;
  line(items, [...AP(axis, ba, p1 - 0.1, base), ...AP(axis, ba, p1 - 0.1, base + 9)], PLAT.steel, 1.0);
  const [bx, by] = P(...uv(axis, ba, p1 - 0.1), 9 + base);
  screenRounded(items, bx - 3.2, by - 4.4, 6.4, 3.4, 0.8, PLAT.white, shade(pal.fascia, 0.7), 0.5);
  items.push({ d: `M${f1(bx - 2.1)} ${f1(by - 2.5)}H${f1(bx + 2.1)}M${f1(bx - 2.1)} ${f1(by - 3.4)}H${f1(bx + 1.2)}`, stroke: shade(pal.fascia, 0.55), w: 0.5 });
}

/**
 * Rail station object scene (canopies on every tile + the house on the starting end tile).
 * @param {'x'|'y'} axis
 * @param {number} level 1..3 station size (see module doc)
 * @param {string} [style] station style id
 * @param {string|null} [tint] style tint
 * @param {boolean} [start] true on the axis-negative end tile of the station
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}}
 */
export function railStationScene(axis, level, style = null, tint = null, start = false) {
  const ax = axis === 'y' ? 'y' : 'x';
  const pal = stationPalette(style || 'standard', tint);
  const items = [];
  canopy(items, ax, style || 'standard', pal, Math.max(1, Math.min(3, level | 0)), start);
  if (start) stationHouse(items, ax, style || 'standard', pal, level);
  return { w: TILE_W, h: TILE_H + TALL, ax: HALF_W, ay: HALF_H + TALL, items };
}

/** Shelter kind -> accent colour (matches the classic roadStopSprite). */
function stopAccent(kind, tint) {
  if (tint) return tint;
  return kind === 'truck' ? '#d97706' : kind === 'tram' ? '#0f766e' : COMPANY.primary;
}

/**
 * Bus / truck / tram stop scene: a small glass shelter on the roadside bay plus a sign post
 * with a pictogram. Same bay position and anchor as the classic roadStopSprite.
 * @param {'bus'|'truck'|'tram'} kind
 * @param {'x'|'y'} axis
 * @param {string} [style] station style id
 * @param {string|null} [tint]
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}}
 */
export function stopScene(kind, axis, style = null, tint = null) {
  const ax = axis === 'y' ? 'y' : 'x';
  const items = [];
  const accent = stopAccent(kind, tint);
  const st = style || 'standard';
  // roadside bay (canonical p positive is the outer sidewalk edge)
  const a0 = -0.3, a1 = 0.3, p0 = 0.32, p1 = 0.48;
  const roofZ = st === 'covered' ? 12 : st === 'modern' ? 16 : 11;
  // subtle ground-contact shadow strip under shelter
  aFace(items, ax, a0 - 0.04, p0 - 0.02, a1 + 0.05, p1 + 0.05, 0.15, 'rgba(15, 23, 42, 0.22)');
  // low kerb pad under the shelter so it sits on the pavement
  aFace(items, ax, a0 - 0.03, p0 - 0.03, a1 + 0.03, p1 + 0.03, 0.6, shade(ROAD.walk, 1.05), shade(ROAD.walk, 0.8), 0.6);
  // road-edge bay markings & curbside micro-props
  if (kind === 'truck') {
    // yellow/black hazard loading-bay stripes along bay apron
    for (let hi = 0; hi < 6; hi++) {
      const ha = -0.32 + hi * 0.125;
      line(items, [...AP(ax, ha, 0.25, 0.25), ...AP(ax, ha + 0.06, 0.29, 0.25)], hi % 2 === 0 ? '#facc15' : '#1e293b', 1.35);
    }
    // stacked timber pallets beside the loading bay
    box3(items, ax, -0.44, 0.35, -0.35, 0.45, 0.6, 1.7, '#b4834e', '#d4a36a', '#5c3d1e');
    box3(items, ax, -0.43, 0.36, -0.36, 0.44, 1.7, 2.7, '#a3713e', '#c9965c', '#5c3d1e');
  } else {
    // yellow road-edge bay markings + curbside bollard/bin for bus/tram
    line(items, [...AP(ax, -0.34, 0.27, 0.22), ...AP(ax, 0.34, 0.27, 0.22)], ROAD.yellow, 1.15, [2.5, 1.5]);
    box3(items, ax, -0.41, 0.35, -0.35, 0.41, 0.6, 3.2, '#334155', '#64748b', '#0f172a');
    line(items, [...AP(ax, -0.41, 0.38, 2.9), ...AP(ax, -0.35, 0.38, 2.9)], '#facc15', 0.85);
  }
  if (st === 'covered') {
    // covered truck stop: a closed grey barn over the bay
    box3(items, ax, a0, p0, a1, p1, 0.6, 9, '#8b8f96', shade('#8b8f96', 1.08), shade('#8b8f96', 0.55));
    gableRoof(items, ax, a0 - 0.03, p0 - 0.03, a1 + 0.03, p1 + 0.03, 9, 5, accent);
  } else if (st === 'modern') {
    // modern bus station: tall glass hall with a flat accent canopy
    box3(items, ax, a0, p0, a1, p1, 0.6, roofZ, '#d7e6ee', '#eef4f7', shade('#8fa6b4', 0.9));
    pFace(items, ax, a0 + 0.02, a1 - 0.02, p1 + 0.001, 1.2, roofZ - 1, PLAT.glass, PLAT.glassEdge, 0.45);
    aFace(items, ax, a0 - 0.03, p0 - 0.03, a1 + 0.03, p1 + 0.03, roofZ + 1.2, accent, shade(accent, 0.6), 0.7);
  } else if (st === 'shelter') {
    // open bus shelter: four posts and a low olive roof, no back wall
    for (const a of [a0 + 0.03, a1 - 0.03]) {
      for (const p of [p0 + 0.03, p1 - 0.03]) line(items, [...AP(ax, a, p, 0.6), ...AP(ax, a, p, 10)], PLAT.steel, 1.2);
    }
    aFace(items, ax, a0 - 0.02, p0 - 0.02, a1 + 0.02, p1 + 0.02, 10.6, shade(accent, 1.15), shade(accent, 0.55), 0.7);
  } else {
    // standard: glass back wall, two posts, tinted roof and a small bench
    for (const a of [a0 + 0.03, a1 - 0.03]) {
      line(items, [...AP(ax, a, p1 - 0.02, 0.6), ...AP(ax, a, p1 - 0.02, roofZ)], PLAT.steel, 1.2);
    }
    pFace(items, ax, a0 + 0.02, a1 - 0.02, p1 - 0.002, 1.0, roofZ - 1.4, PLAT.glass, PLAT.glassEdge, 0.45);
    // thin glass side panel (reads as a real shelter from the side)
    aEnd(items, ax, a1 - 0.01, p0 + 0.04, p1 - 0.04, 1.0, roofZ - 2, 'rgba(186,230,253,0.24)', PLAT.glassEdge, 0.4);
    // bench
    aFace(items, ax, a0 + 0.06, p0 + 0.06, a1 - 0.06, p0 + 0.11, 3.2, '#9a7b5a', shade('#9a7b5a', 0.55), 0.5);
    aFace(items, ax, a0 - 0.02, p0 - 0.02, a1 + 0.02, p1 + 0.02, roofZ + 1.1, shade(accent, 1.1), shade(accent, 0.55), 0.7);
  }
  // compact dark-navy departure/timetable display mounted on shelter
  const [dbx, dby] = P(...uv(ax, 0, p1 - 0.02), Math.min(roofZ - 2.2, 8.2));
  departureBoard(items, dbx, dby, 4.8, 2.4);
  // sign post at the near end of the bay with a kind pictogram
  const sa = a1 + 0.08, sp2 = p1 - 0.08;
  line(items, [...AP(ax, sa, sp2, 0.5), ...AP(ax, sa, sp2, st === 'covered' ? 15 : 17)], PLAT.steelLight, 1.0);
  const [sx, sy] = P(...uv(ax, sa, sp2), st === 'covered' ? 15 : 17);
  screenRounded(items, sx - 3.4, sy - 4.6, 6.8, 4.6, 1.1, accent, shade(accent, 0.55), 0.55);
  // pictogram: bus body + wheels / truck cab+box / tram body + pantograph
  const white = PLAT.white;
  if (kind === 'truck') {
    items.push({ d: `M${f1(sx - 2.2)} ${f1(sy - 3.1)}h2.3v1.3h-2.3Z`, fill: white });
    items.push({ d: `M${f1(sx + 0.2)} ${f1(sy - 3.1)}h2.1v1.3h-2.1Z`, fill: white });
  } else if (kind === 'tram') {
    items.push({ d: `M${f1(sx - 2.1)} ${f1(sy - 3.2)}h4.2v1.3h-4.2Z`, fill: white });
    items.push({ d: `M${f1(sx - 1.4)} ${f1(sy - 4)}L${f1(sx)} ${f1(sy - 3.2)}L${f1(sx + 1.4)} ${f1(sy - 4)}`, stroke: white, w: 0.45 });
  } else {
    items.push({ d: `M${f1(sx - 2.2)} ${f1(sy - 3.3)}h4.4v1.5h-4.4Z`, fill: white });
    items.push({ d: `M${f1(sx - 1.5)} ${f1(sy - 1.8)}m0.6 0a0.6 0.6 0 1 0-1.2 0a0.6 0.6 0 1 0 1.2 0`, fill: white });
    items.push({ d: `M${f1(sx + 1.5)} ${f1(sy - 1.8)}m0.6 0a0.6 0.6 0 1 0-1.2 0a0.6 0.6 0 1 0 1.2 0`, fill: white });
  }
  return { w: TILE_W, h: TILE_H + STOP_TALL, ax: HALF_W, ay: HALF_H + STOP_TALL, items };
}

/** Draw a station scene onto a sprite context (origin = tile centre). Returns false without Path2D. */
export function drawStationScene(ctx, scene) {
  if (!stationSvgReady()) return false;
  const paths = new Map();
  ctx.save();
  for (const it of scene.items) {
    let p = paths.get(it.d);
    if (!p) { p = new Path2D(it.d); paths.set(it.d, p); }
    if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
    if (it.stroke) {
      ctx.strokeStyle = it.stroke;
      ctx.lineWidth = it.w || 1;
      ctx.lineJoin = 'round';
      ctx.lineCap = it.cap || 'round';
      if (it.dash) {
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash(it.dash);
        ctx.lineDashOffset = it.off || 0;
      }
      ctx.stroke(p);
      if (it.dash) {
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
    }
  }
  ctx.restore();
  return true;
}

/**
 * Standalone SVG document of a station scene (inspection / tests), sprite space with y down.
 * @param {object} scene
 * @returns {string}
 */
export function stationSceneSvg(scene) {
  let body = '';
  for (const it of scene.items) {
    const stroke = it.stroke ? ` stroke="${it.stroke}" stroke-width="${f1(it.w || 1)}" stroke-linejoin="round"` : '';
    const dash = it.dash ? ` stroke-dasharray="${it.dash.map(f1).join(' ')}" stroke-dashoffset="${f1(it.off || 0)}"` : '';
    body += `<path d="${it.d}" fill="${it.fill || 'none'}"${stroke}${dash}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.w}" height="${scene.h}"`
    + ` viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}">${body}</svg>`;
}

/** Whether the synchronous Path2D backend is available (browser). */
export function stationSvgReady() {
  return typeof Path2D !== 'undefined' && typeof document !== 'undefined';
}

/** @returns {'vector'|'classic'} */
export function stationStyle() { return style; }

/**
 * Switch the station art style. The sprite caches are cleared so the next frame repaints.
 * @param {'vector'|'classic'} s
 */
export function setStationStyle(s) {
  style = s === 'classic' ? 'classic' : 'vector';
  try { localStorage.setItem(KEY, style); } catch { /* private mode */ }
  clearStationSprites();
}

/** Persisted style: 'vector' by default, 'classic' only when the user opted out. */
let style = 'vector';
try { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'classic') style = 'classic'; } catch { /* private mode */ }

/** True when the vector backend should draw stations (style 'vector' + Path2D available). */
export function stationVectorActive() { return style === 'vector' && stationSvgReady(); }

/** Sprite scale: 2x normally, 4x when zoomed past 2x (thin platform lines stay crisp). */
function spriteScale() { return spritePixelScale() > 2.2 ? 4 : 2; }

/** Platform / canopy / stop sprite caches (keyed by scene inputs + scale). */
const platformSprites = new Map();
const railSprites = new Map();
const stopSprites = new Map();
const depotSprites = new Map();

/**
 * Vector rail-platform ground tile, or null when the caller must use the classic renderer.
 * @param {'x'|'y'} axis
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorPlatformSprite(axis, style = 'standard') {
  if (!stationVectorActive()) return null;
  const ax = axis === 'y' ? 'y' : 'x';
  const st = style || 'standard';
  const scale = spriteScale();
  const key = ax + ':' + st + ':' + scale;
  let sp = platformSprites.get(key);
  if (sp === undefined) {
    const scene = platformScene(ax, st);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawStationScene(ctx, scene), scale);
    platformSprites.set(key, sp);
  }
  return sp;
}

/**
 * Station size from the tile's station rail bits: 1 = one tile, 2 = end tile of a longer
 * station, 3 = middle tile of a 3+ tile station (see module doc).
 * @param {any} tile
 * @param {'x'|'y'} axis
 * @returns {number}
 */
export function railStationLevel(tile, axis) {
  const bits = tile && typeof tile.rail === 'number' ? tile.rail | 0 : 0;
  if (!bits) return 1;
  return (bits & (bits - 1)) ? 3 : 2;
}

/** True on the axis-negative end tile where the station house is drawn. */
export function railStationStart(tile, axis) {
  const bits = tile && typeof tile.rail === 'number' ? tile.rail | 0 : 0;
  if (!bits) return true;
  const neg = axis === 'y' ? 1 : 8;
  return !(bits & neg);
}

/**
 * Vector rail station object sprite (canopy, plus the station house on the start tile).
 * @param {any} tile station tile (rail bits give the size / start)
 * @param {any} b tile.building
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorRailStationSprite(tile, b, tint = null) {
  if (!stationVectorActive()) return null;
  const axis = b && b.axis === 'y' ? 'y' : 'x';
  const level = railStationLevel(tile, axis);
  const start = railStationStart(tile, axis) ? 1 : 0;
  const styleId = b && b.style ? b.style : '';
  tint = tint || '';
  const scale = spriteScale();
  const key = axis + ':' + level + ':' + start + ':' + styleId + ':' + tint + ':' + scale;
  let sp = railSprites.get(key);
  if (sp === undefined) {
    const scene = railStationScene(axis, level, styleId || null, tint || null, !!start);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawStationScene(ctx, scene), scale);
    railSprites.set(key, sp);
  }
  return sp;
}

/**
 * Vector bus / truck / tram stop shelter sprite.
 * @param {any} b tile.building
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorStopSprite(b, tint = null) {
  if (!stationVectorActive()) return null;
  const kind = b.kind === 'truck' ? 'truck' : b.kind === 'tram' ? 'tram' : 'bus';
  const axis = b.axis === 'y' ? 'y' : 'x';
  const styleId = b.style || '';
  tint = tint || '';
  const scale = spriteScale();
  const key = kind + ':' + axis + ':' + styleId + ':' + tint + ':' + scale;
  let sp = stopSprites.get(key);
  if (sp === undefined) {
    const scene = stopScene(kind, axis, styleId || null, tint || null);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawStationScene(ctx, scene), scale);
    stopSprites.set(key, sp);
  }
  return sp;
}

/**
 * Vector rail / road depot scene: ballast or concrete yard pad, expansion joints, oil/soot
 * threshold stains, yellow/black safety bollards, corrugated steel (rail) or brick/concrete (road)
 * shed, roof skylights/vents, COMPANY.primary fascia trim, recessed #111827 interior bay,
 * roll-up door lintels, and side yard office annex / water-pipe detail.
 * @param {'rail'|'road'} kind
 * @param {number} [dir] 1=N, 2=E, 4=S, 8=W
 * @returns {{w:number,h:number,ax:number,ay:number,items:object[]}}
 */
export function depotScene(kind = 'rail', dir = 4) {
  const k = kind === 'road' ? 'road' : 'rail';
  const d = (dir === 1 || dir === 2 || dir === 4 || dir === 8) ? dir : 4;
  const ax = (d === 2 || d === 8) ? 'x' : 'y';
  const frontDoor = d === 2 || d === 4;
  const items = [];

  // 1. Yard pad [-0.48..0.48] + concrete apron + expansion joints
  const padBg = k === 'rail' ? PLAT.ballast : ROAD.asphalt;
  const padEdge = k === 'rail' ? '#686259' : '#33373d';
  aFace(items, ax, -0.48, -0.48, 0.48, 0.48, 0, padBg, padEdge, 0.7);
  aFace(items, ax, -0.44, -0.44, 0.44, 0.44, 0.12, k === 'rail' ? '#8c867c' : '#9ca3af', '#5c626b', 0.55);
  for (const j of [-0.22, 0, 0.22]) {
    line(items, [...AP(ax, j, -0.42, 0.18), ...AP(ax, j, 0.42, 0.18)], '#6b7280', 0.45);
  }
  for (const p of [-0.22, 0.22]) {
    line(items, [...AP(ax, -0.42, p, 0.18), ...AP(ax, 0.42, p, 0.18)], '#6b7280', 0.45);
  }

  // Approach track or road markings + oil/soot threshold stains
  const doorA = frontDoor ? 0.36 : -0.36;
  const exitA = frontDoor ? 0.5 : -0.5;
  if (k === 'rail') {
    for (const sa of (frontDoor ? [0.22, 0.36, 0.46] : [-0.22, -0.36, -0.46])) {
      aFace(items, ax, sa - 0.02, -0.15, sa + 0.02, 0.15, 0.3, PLAT.sleeper);
    }
    for (const rp of [-0.1, 0.1]) {
      line(items, [...AP(ax, 0, rp, 0.45), ...AP(ax, exitA, rp, 0.45)], '#3d3d3d', 1.6);
      line(items, [...AP(ax, 0, rp, 0.65), ...AP(ax, exitA, rp, 0.65)], '#e2e8f0', 0.75);
    }
  } else {
    aFace(items, ax, frontDoor ? 0.1 : -0.5, -0.18, frontDoor ? 0.5 : -0.1, 0.18, 0.22, ROAD.asphalt);
    line(items, [...AP(ax, frontDoor ? 0.34 : -0.34, -0.16, 0.28), ...AP(ax, frontDoor ? 0.34 : -0.34, 0.16, 0.28)], '#facc15', 0.9);
  }
  // Oil/soot threshold stain
  const [stX, stY] = P(...uv(ax, doorA, 0), 0.3);
  items.push({ d: `M${f1(stX - 4.5)} ${f1(stY)}a4.5 2.1 0 1 0 9 0a4.5 2.1 0 1 0 -9 0`, fill: 'rgba(15, 23, 42, 0.28)' });

  // Directional contact shadow around shed
  aFace(items, ax, -0.39, -0.32, 0.36, 0.35, 0.15, 'rgba(15, 23, 42, 0.22)');

  // 2. Side yard office annex & water-pipe detail
  box3(items, ax, -0.26, -0.43, 0.10, -0.30, 0.15, 8.5, k === 'rail' ? '#7b848f' : '#cbd5e1', '#94a3b8', '#334155');
  line(items, [...AP(ax, -0.22, -0.432, 4.2), ...AP(ax, 0.06, -0.432, 4.2)], '#38bdf8', 0.85);
  line(items, [...AP(ax, 0.06, -0.432, 0.2), ...AP(ax, 0.06, -0.432, 4.2)], '#64748b', 0.9);

  // 3. Main shed: corrugated steel (rail) vs brick/concrete (road)
  const wallCol = k === 'rail' ? '#64748b' : '#9b5642';
  const topCol = k === 'rail' ? '#94a3b8' : '#b87662';
  const outCol = k === 'rail' ? '#1e293b' : '#4a251b';
  box3(items, ax, -0.34, -0.30, 0.34, 0.30, 0.15, 17, wallCol, topCol, outCol);

  if (k === 'rail') {
    for (const ca of [-0.24, -0.12, 0.0, 0.12, 0.24]) {
      line(items, [...AP(ax, ca, 0.302, 1.0), ...AP(ax, ca, 0.302, 15.0)], '#475569', 0.6);
    }
  } else {
    for (const cz of [4.5, 9.0, 13.5]) {
      line(items, [...AP(ax, -0.34, 0.302, cz), ...AP(ax, 0.34, 0.302, cz)], '#7c3f2e', 0.55);
    }
  }

  // COMPANY.primary fascia trim
  pFace(items, ax, -0.342, 0.342, 0.304, 15.2, 17.0, COMPANY.primary, shade(COMPANY.primary, 0.6), 0.5);
  aEnd(items, ax, 0.344, -0.302, 0.302, 15.2, 17.0, shade(COMPANY.primary, 0.88), shade(COMPANY.primary, 0.55), 0.5);

  // 4. Recessed #111827 interior bay + roll-up door lintels + yellow/black safety bollards
  if (frontDoor) {
    aEnd(items, ax, 0.342, -0.20, 0.20, 0.2, 12.6, '#111827', '#1e293b', 0.7);
    aEnd(items, ax, 0.345, -0.21, 0.21, 10.6, 12.8, '#cbd5e1', '#475569', 0.55);
    line(items, [...AP(ax, 0.346, -0.19, 11.4), ...AP(ax, 0.346, 0.19, 11.4)], '#64748b', 0.5);
    line(items, [...AP(ax, 0.346, -0.19, 12.1), ...AP(ax, 0.346, 0.19, 12.1)], '#64748b', 0.5);
  } else {
    // Rear wall clerestory windows + company sign plate
    aEnd(items, ax, 0.342, -0.22, 0.22, 7.0, 11.2, COMPANY.secondary, '#1e293b', 0.55);
    aEnd(items, ax, 0.344, -0.18, 0.18, 12.2, 14.2, '#111827', '#475569', 0.5);
  }
  // Yellow/black safety bollards flanking bay
  for (const bp of [-0.24, 0.24]) {
    line(items, [...AP(ax, 0.39, bp, 0.15), ...AP(ax, 0.39, bp, 3.0)], '#facc15', 1.5);
    line(items, [...AP(ax, 0.39, bp, 2.2), ...AP(ax, 0.39, bp, 3.0)], '#111827', 1.5);
  }

  // 5. Gable roof + skylights + roof vents
  gableRoof(items, ax, -0.38, -0.34, 0.38, 0.34, 17, 9, k === 'rail' ? '#3f4a56' : '#334155');
  // Skylights on visible slope
  for (const sa of [-0.18, 0.08]) {
    face(items, [
      ...AP(ax, sa, 0.08, 23.8),
      ...AP(ax, sa + 0.12, 0.08, 23.8),
      ...AP(ax, sa + 0.12, 0.24, 19.6),
      ...AP(ax, sa, 0.24, 19.6),
    ], '#bae6fd', '#334155', 0.55);
  }
  // Roof vents along ridge
  for (const va of [-0.16, 0.16]) {
    box3(items, ax, va - 0.03, -0.03, va + 0.03, 0.03, 25.8, 28.0, '#94a3b8', '#cbd5e1', '#475569');
  }

  return { w: TILE_W, h: TILE_H + 50, ax: HALF_W, ay: HALF_H + 50, items };
}

/**
 * Vector rail or road depot sprite, or null when vector stations are inactive.
 * @param {'rail'|'road'} kind
 * @param {number} [dir]
 * @returns {import('../../sprites/canvas.js').Sprite|null}
 */
export function vectorDepotSprite(kind = 'rail', dir = 4) {
  if (!stationVectorActive()) return null;
  const k = kind === 'road' ? 'road' : 'rail';
  const d = (dir === 1 || dir === 2 || dir === 4 || dir === 8) ? dir : 4;
  const scale = spriteScale();
  const key = `${k}:${d}:${scale}`;
  let sp = depotSprites.get(key);
  if (sp === undefined) {
    const scene = depotScene(k, d);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawStationScene(ctx, scene), scale);
    depotSprites.set(key, sp);
  }
  return sp;
}

/** Clear the sprite caches (tests / after a palette change). */
export function clearStationSprites() {
  platformSprites.clear();
  railSprites.clear();
  stopSprites.clear();
  depotSprites.clear();
}
