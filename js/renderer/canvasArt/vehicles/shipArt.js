/**
 * Path2D procedural ship art (render-only), the vector twin of sprites/ships.js shipSegmentSprite.
 * Same sprite box / anchor (56x56 @ 28,37) and the same hull footprint (half length 0.36, half
 * beam 0.11 tiles, bow along the travel direction), so ships sit on the water exactly as before.
 *
 * Hulls are extruded polygons with a pointed bow (only the faces turned to the viewer are drawn,
 * lit by their normal), a dark anti-fouling band at the waterline and a soft foam ring on the
 * water. Per model: passenger ferry (white, two window decks, livery funnel), oil tanker (deck
 * pipe run, aft bridge), cargo ship (hatch covers + deck crane), hydrofoil (slim, long cabin) and
 * the Panamax container vessel (coloured container stacks). Player ships take the company / group
 * colour on the hull, like the classic sprite.
 *
 * Follows the road-vehicle style switch (canvasArt/vehicleArt.js vehicleStyle, `tt.vehicleStyle`):
 * classic style or no Path2D (bun tests) → vectorShipSprite returns null and the caller keeps the
 * OpenGFX / procedural ship.
 */
import { HALF_W, HALF_H } from '../../core/iso.js';
import { makeSprite, spritePixelScale } from '../../sprites/canvas.js';
import { shade } from '../../core/palette.js';
import { ellipseD, face, vbox, drawVehicleScene, vehicleStyle, vehicleArtReady } from './vehicleArt.js';
import { angleToBin, binToAngle, isoRotPt, polyPath, verticalLight, rotPoly, rotBox } from '../isoAngle.js';

const SIZE = 56, AX = 28, AY = 37;
const L = 0.36, W = 0.11;
const HULL = { ship_oiltanker: '#1f2937', ship_ferry: '#f8fafc', ship_cargo: '#7c2d12', ship_hydrofoil: '#f8fafc', ship_panamax: '#1e3a5f' };
const GLASS = '#243244';
const BOOT = '#7f1d1d';
const CONTAINERS = ['#b91c1c', '#1d4ed8', '#ca8a04', '#15803d', '#ea580c', '#64748b'];

/** @param {number} d */
function normDir(d) { return d === 1 || d === 2 || d === 4 || d === 8 ? d : 2; }

/** Cardinal bin -> direction bit mapping (0=E, 4=S, 8=W, 12=N). */
const BIN_TO_DIR = { 0: 2, 4: 4, 8: 8, 12: 1 };

/**
 * Local ship frame: a = along the hull (+ = bow), b = across. Returns a mapper to tile (u,v).
 * When `angleRad` is finite and falls on a non-cardinal 16-angle bin (`bin % 4 !== 0`),
 * uses a true rotated isometric frame; cardinal bins keep the exact classic frame.
 * @param {number} dir
 * @param {number|null} [angleRad]
 */
function frame(dir, angleRad) {
  const hasAngle = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = hasAngle ? angleToBin(angleRad) : null;
  if (hasAngle && (bin % 4 !== 0)) {
    const ang = binToAngle(bin);
    const c = Math.cos(ang), s = Math.sin(ang);
    /** @param {number} a @param {number} b @returns {[number, number]} */
    const P = (a, b) => [a * c - b * s, a * s + b * c];
    return { rot: true, ang, bin, dir: normDir(dir), frontNear: (c + s) >= 0, P };
  }
  const d = hasAngle ? BIN_TO_DIR[bin] : normDir(dir);
  const axis = d === 2 || d === 8 ? 'u' : 'v';
  const s = d === 2 || d === 4 ? 1 : -1;
  /** @param {number} a @param {number} b @returns {[number, number]} */
  const P = (a, b) => (axis === 'u' ? [a * s, b] : [b, a * s]);
  return { rot: false, axis, s, bin, dir: d, P };
}

/**
 * Extruded polygon (local a,b outline, counter-clockwise or clockwise) from z0 to z1: visible side
 * faces back-to-front, then the top.
 * @param {object[]} items
 * @param {(a:number,b:number)=>[number,number]} P
 * @param {number[][]} outline [[a,b],...]
 * @param {number} z0 @param {number} z1 @param {string} color @param {string} [top]
 */
function prism(items, P, outline, z0, z1, color, top) {
  const pts = outline.map(([a, b]) => P(a, b));
  let cx = 0, cy = 0;
  for (const [u, v] of pts) { cx += u; cy += v; }
  cx /= pts.length; cy /= pts.length;
  const sides = [];
  for (let i = 0; i < pts.length; i++) {
    const [u0, v0] = pts[i], [u1, v1] = pts[(i + 1) % pts.length];
    let nu = v1 - v0, nv = -(u1 - u0);
    const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
    if (nu * (mu - cx) + nv * (mv - cy) < 0) { nu = -nu; nv = -nv; } // outward
    const len = Math.hypot(nu, nv) || 1;
    nu /= len; nv /= len;
    if (nu + nv <= 1e-6) continue; // faces away from the viewer
    // +v face 0.82, +u face 0.66 (vbox lighting), blended by the normal
    const lit = 0.66 + (0.82 - 0.66) * (nv * nv);
    sides.push({ depth: mu + mv, pts: [u0, v0, z0, u1, v1, z0, u1, v1, z1, u0, v0, z1], fill: shade(color, lit) });
  }
  sides.sort((p, q) => p.depth - q.depth);
  const edge = shade(color, 0.5);
  for (const f of sides) face(items, f.pts, f.fill, edge, 0.5);
  const topPts = [];
  for (const [u, v] of pts) topPts.push(u, v, z1);
  face(items, topPts, top || shade(color, 1.1), edge, 0.5);
}

/** Box in the local frame (a0..a1 along, b0..b1 across). */
function lbox(items, f, a0, a1, b0, b1, z0, z1, color, top, edge) {
  if (f.rot) {
    rotBox(items, f.ang, a0, a1, b0, b1, z0, z1, color, top, edge || shade(color, 0.5), 0.5);
    return;
  }
  const [ua, va] = f.P(a0, b0), [ub, vb] = f.P(a1, b1);
  const axis = 'u';
  vbox(items, axis, Math.min(ua, ub), Math.max(ua, ub), Math.min(va, vb), Math.max(va, vb), z0, z1, color, top, edge);
}

/** Hull outline with a pointed bow (local frame). */
function hullOutline(len, beam, bowStart = 0.55, sternRound = 0.92) {
  return [
    [-len, -beam * 0.86], [-len * sternRound, -beam], [len * bowStart, -beam], [len * 0.86, -beam * 0.55], [len, 0],
    [len * 0.86, beam * 0.55], [len * bowStart, beam], [-len * sternRound, beam], [-len, beam * 0.86],
  ];
}

/** Rotated wake and foam ring aligned to the ship's heading angle `ang`. */
function rotWake(items, ang, len, beam) {
  // Trailing V-wake foam behind the stern
  const wakePts = [
    isoRotPt(-len * 0.85, -beam * 0.9, -0.4, ang),
    isoRotPt(-len * 1.28, -beam * 1.45, -0.4, ang),
    isoRotPt(-len * 1.12, 0, -0.4, ang),
    isoRotPt(-len * 1.28, beam * 1.45, -0.4, ang),
    isoRotPt(-len * 0.85, beam * 0.9, -0.4, ang),
  ];
  items.push({ d: polyPath(wakePts), fill: 'rgba(235,247,252,0.24)', stroke: null, w: 0 });
  // Outer foam halo around the rotated hull
  const foamPts = hullOutline(len * 1.12, beam * 1.38).map(([a, b]) => isoRotPt(a, b, -0.5, ang));
  items.push({ d: polyPath(foamPts), fill: 'rgba(235,247,252,0.28)', stroke: null, w: 0 });
  // Inner water shadow under the rotated hull
  const shadPts = hullOutline(len * 1.03, beam * 1.12).map(([a, b]) => isoRotPt(a, b, -0.6, ang));
  items.push({ d: polyPath(shadPts), fill: 'rgba(12,30,48,0.22)', stroke: null, w: 0 });
}

/** Foam ring on the water and the hull with a dark waterline band. */
function hull(items, f, color, deck, len = L, beam = W, h = 3) {
  if (f.rot) {
    rotWake(items, f.ang, len, beam);
  } else {
    const rx = (len + beam) * HALF_W, ry = (len + beam) * HALF_H;
    items.push({ d: ellipseD(0, 0.6, rx * 1.02, ry * 0.9), fill: 'rgba(235,247,252,0.28)' });
    items.push({ d: ellipseD(0, 0.6, rx * 0.86, ry * 0.7), fill: 'rgba(12,30,48,0.22)' });
  }
  prism(items, f.P, hullOutline(len, beam), 0, 1.0, BOOT, BOOT);
  prism(items, f.P, hullOutline(len, beam), 1.0, h, color, deck);
}

/** Thin side panel along the visible long side (local a range) of a block of half-width b. */
function sideBand(items, f, a0, a1, b, z0, z1, color) {
  if (f.rot) {
    const c = Math.cos(f.ang), s = Math.sin(f.ang);
    const bb = b + 0.002;
    const edge = shade(color, 0.5);
    if (c - s > 1e-6) {
      rotPoly(items, f.ang, [[a0, bb, z0], [a1, bb, z0], [a1, bb, z1], [a0, bb, z1]], shade(color, verticalLight(-s, c)), edge, 0.35);
    }
    if (s - c > 1e-6) {
      rotPoly(items, f.ang, [[a1, -bb, z0], [a0, -bb, z0], [a0, -bb, z1], [a1, -bb, z1]], shade(color, verticalLight(s, -c)), edge, 0.35);
    }
    return;
  }
  // the visible long side is +v for axis u and +u for axis v, i.e. local +b in both frames
  const [u0, v0] = f.P(a0, b + 0.002), [u1, v1] = f.P(a1, b + 0.002);
  face(items, [u0, v0, z0, u1, v1, z0, u1, v1, z1, u0, v0, z1], shade(color, f.axis === 'u' ? 0.82 : 0.66), shade(color, 0.5), 0.35);
}

/** Bridge / accommodation block with a window band and a funnel. */
function bridge(items, f, a0, a1, b, z0, z1, funnel) {
  lbox(items, f, a0, a1, -b, b, z0, z1, '#f1f5f9', '#e2e8f0');
  sideBand(items, f, a0 + 0.01, a1 - 0.01, b, z1 - 1.8, z1 - 0.7, GLASS);
  const fa = a0 + (a1 - a0) * 0.3;
  lbox(items, f, fa - 0.03, fa + 0.03, -0.03, 0.03, z1, z1 + 3.2, funnel, shade(funnel, 1.15));
  lbox(items, f, fa - 0.03, fa + 0.03, -0.03, 0.03, z1 + 3.2, z1 + 3.8, '#111827');
}

/** Execute `[aCenter, drawFn]` tasks back-to-front along the hull axis when rotated. */
function drawAlongHull(f, tasks) {
  if (f.rot) {
    const sgn = f.frontNear ? 1 : -1;
    tasks.sort((x, y) => (x[0] - y[0]) * sgn);
  }
  for (const t of tasks) t[1]();
}

/**
 * Ship scene in sprite space (origin = tile centre).
 * @param {string} modelId
 * @param {number} dir travel direction bit
 * @param {string} [colour] hull colour override (player / group colour)
 * @param {number|null} [angleRad] optional tile-space heading angle (radians, 16-bin smooth rotation)
 */
export function shipScene(modelId, dir, colour, angleRad) {
  const f = frame(dir, angleRad);
  const items = [];
  const custom = !!colour && /^#[0-9a-fA-F]{6}$/.test(colour);
  const col = custom ? colour : HULL[modelId] || '#7c2d12';
  const deck = '#9ca3af';
  if (modelId === 'ship_ferry') {
    hull(items, f, col, '#cbd5e1');
    lbox(items, f, -L * 0.9, L * 0.45, -W * 0.78, W * 0.78, 3, 6, '#f8fafc', '#e5e7eb');
    sideBand(items, f, -L * 0.86, L * 0.4, W * 0.78, 4.0, 5.2, GLASS);
    lbox(items, f, -L * 0.7, L * 0.2, -W * 0.62, W * 0.62, 6, 8.6, '#f1f5f9', '#e2e8f0');
    sideBand(items, f, -L * 0.66, L * 0.16, W * 0.62, 6.8, 7.9, GLASS);
    sideBand(items, f, -L, L * 0.5, W, 2.0, 2.6, custom ? shade(col, 0.7) : '#1d4ed8');
    lbox(items, f, -L * 0.42, -L * 0.28, -0.03, 0.03, 8.6, 11.6, custom ? shade(col, 0.85) : '#1d4ed8', '#111827');
  } else if (modelId === 'ship_oiltanker') {
    hull(items, f, col, '#6b7280');
    drawAlongHull(f, [
      [L * 0.1, () => {
        lbox(items, f, -L * 0.5, L * 0.7, -0.012, 0.012, 3, 3.8, '#a16207');
        for (const a of [-L * 0.3, 0, L * 0.3]) lbox(items, f, a - 0.02, a + 0.02, -W * 0.6, W * 0.6, 3, 3.6, '#4b5563');
      }],
      [-L * 0.775, () => bridge(items, f, -L * 0.95, -L * 0.6, W * 0.72, 3, 8.4, '#b91c1c')],
    ]);
  } else if (modelId === 'ship_hydrofoil') {
    hull(items, f, col, '#e2e8f0', L, W * 0.8, 2.6);
    lbox(items, f, -L * 0.78, L * 0.5, -W * 0.6, W * 0.6, 2.6, 5.6, '#f8fafc', '#cbd5e1');
    sideBand(items, f, -L * 0.74, L * 0.42, W * 0.6, 3.6, 4.9, GLASS);
    sideBand(items, f, -L, L * 0.6, W * 0.8, 1.2, 1.9, custom ? shade(col, 0.7) : '#0ea5e9');
  } else if (modelId === 'ship_panamax') {
    hull(items, f, col, '#475569');
    const tasks = [
      [-L * 0.815, () => bridge(items, f, -L * 0.95, -L * 0.68, W * 0.86, 3, 10.5, '#f8fafc')],
    ];
    for (let i = 0; i < 4; i++) {
      const a0 = -L * 0.6 + i * L * 0.34, a1 = a0 + L * 0.3;
      tasks.push([(a0 + a1) * 0.5, () => {
        for (let j = 0; j < 2; j++) {
          const c = CONTAINERS[(i * 2 + j) % CONTAINERS.length];
          lbox(items, f, a0, a1, -W * 0.78, W * 0.78, 3 + j * 2.4, 5.4 + j * 2.4, c, shade(c, 1.15));
        }
      }]);
    }
    drawAlongHull(f, tasks);
  } else { // ship_cargo and unknown models
    hull(items, f, col, '#78716c');
    const tasks = [
      ...[-L * 0.25, L * 0.1, L * 0.42].map((a) => [a, () => lbox(items, f, a - 0.05, a + 0.05, -W * 0.7, W * 0.7, 3, 4.2, '#334155', '#475569')]),
      [0, () => lbox(items, f, -0.01, 0.01, -0.01, 0.01, 3, 9.5, '#ca8a04')],
      [-L * 0.75, () => bridge(items, f, -L * 0.95, -L * 0.55, W * 0.8, 3, 8.6, '#111827')],
    ];
    drawAlongHull(f, tasks);
  }
  const scene = { kind: 'ship', model: modelId, dir: f.dir, w: SIZE, h: SIZE, ax: AX, ay: AY, items };
  if (f.bin !== null) {
    scene.bin = f.bin;
    if (f.rot) scene.angleRad = f.ang;
  }
  return scene;
}

const sprites = new Map();

/**
 * Cached vector ship sprite, or null when the caller must keep the classic / OpenGFX ship.
 * @param {string} modelId
 * @param {number} dir
 * @param {string} [colour]
 * @param {number|null} [angleRad] optional tile-space heading angle (radians, 16-bin smooth rotation)
 */
export function vectorShipSprite(modelId, dir, colour, angleRad) {
  if (vehicleStyle() !== 'vector' || !vehicleArtReady()) return null;
  // T45: sailing ships / steamer have no Path2D art; fall through to the procedural historic hull (sprites/ships.js)
  if (modelId === 'ship_caravel' || modelId === 'ship_galleon' || modelId === 'ship_steamer') return null;
  const hasAngle = typeof angleRad === 'number' && Number.isFinite(angleRad);
  const bin = hasAngle ? angleToBin(angleRad) : null;
  const scale = spritePixelScale() > 2.2 ? 4 : 2;
  const dirKey = hasAngle && (bin % 4 !== 0)
    ? `a${bin}`
    : String(hasAngle ? BIN_TO_DIR[bin] : normDir(dir));
  const key = `${modelId}:${dirKey}:${colour || ''}:${scale}`;
  let sp = sprites.get(key);
  if (!sp) {
    const scene = shipScene(modelId, dir, colour, angleRad);
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawVehicleScene(ctx, scene), scale);
    sprites.set(key, sp);
  }
  return sp;
}

/** Clear the ship sprite cache (tests / palette change). */
export function clearShipSprites() { sprites.clear(); }

// ---------------------------------------------------------------------------------------------
// Water infrastructure: dock (quay), ship depot (boathouse) and buoy — vector twins of
// sprites/ships.js shipDockSprite / shipDepotSprite / buoySprite (same sprite boxes / anchors).
// ---------------------------------------------------------------------------------------------

const TILE_BOX = { w: 2 * HALF_W, h: 2 * HALF_H + 40, ax: HALF_W, ay: HALF_H + 40 };

/** Gable roof over u0..u1 x v0..v1 at eave z with ridge height rh; ridge along 'u' or 'v'. */
function gable(items, u0, u1, v0, v1, z, rh, ridge, color) {
  const e = shade(color, 0.5);
  if (ridge === 'u') {
    const vm = (v0 + v1) / 2;
    face(items, [u0, v0, z, u1, v0, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 1.12), e);
    face(items, [u0, v1, z, u1, v1, z, u1, vm, z + rh, u0, vm, z + rh], shade(color, 0.86), e);
    face(items, [u1, v0, z, u1, v1, z, u1, vm, z + rh], shade(color, 0.64), e);
  } else {
    const um = (u0 + u1) / 2;
    face(items, [u0, v0, z, u0, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 1.12), e);
    face(items, [u1, v0, z, u1, v1, z, um, v1, z + rh, um, v0, z + rh], shade(color, 0.7), e);
    face(items, [u0, v1, z, u1, v1, z, um, v1, z + rh], shade(color, 0.84), e);
  }
}

/**
 * Dock (quay) scene. `water` is the side of the tile that faces the water: 'N' (v-), 'S' (v+),
 * 'W' (u-), 'E' (u+); the pier deck, bollards and fenders run along that edge, the harbour
 * office sits on the land side.
 * @param {'N'|'S'|'E'|'W'} [water]
 */
export function dockScene(water = 'S') {
  const items = [];
  // concrete quay slab
  vbox(items, 'u', -0.5, 0.5, -0.5, 0.5, 0, 1.6, '#b8b2a4', '#cfc9bb', '#6b665c');
  // frame: a = along the quay edge, b = towards the water (+)
  const alongU = water === 'N' || water === 'S';
  const sgn = water === 'S' || water === 'E' ? 1 : -1;
  const P = (a, b) => (alongU ? [a, sgn * b] : [sgn * b, a]);
  const box = (a0, a1, b0, b1, z0, z1, col, top) => {
    const [ua, va] = P(a0, b0), [ub, vb] = P(a1, b1);
    vbox(items, 'u', Math.min(ua, ub), Math.max(ua, ub), Math.min(va, vb), Math.max(va, vb), z0, z1, col, top);
  };
  // timber pier deck along the water edge, dark fenders, bollards
  box(-0.48, 0.48, 0.2, 0.48, 1.6, 2.6, '#8b6b3d', '#a88a57');
  for (let i = 0; i < 6; i++) { const a = -0.42 + i * 0.168; box(a - 0.008, a + 0.008, 0.2, 0.48, 2.6, 2.75, '#6b4f2a'); }
  box(-0.48, 0.48, 0.48, 0.5, 0.2, 2.6, '#1f2937', '#374151');
  for (const a of [-0.34, 0, 0.34]) box(a - 0.025, a + 0.025, 0.4, 0.45, 2.6, 4.6, '#111827', '#374151');
  // harbour office with a gable roof on the land side, cargo crates next to it
  const [ou0, ov0] = P(-0.36, -0.42), [ou1, ov1] = P(-0.02, -0.08);
  const u0 = Math.min(ou0, ou1), u1 = Math.max(ou0, ou1), v0 = Math.min(ov0, ov1), v1 = Math.max(ov0, ov1);
  vbox(items, 'u', u0, u1, v0, v1, 1.6, 8.6, '#e7dcc6', '#efe6d3');
  gable(items, u0 - 0.02, u1 + 0.02, v0 - 0.02, v1 + 0.02, 8.6, 4.2, alongU ? 'u' : 'v', '#1e3a5f');
  const seg = (a0, b0, z0, a1, b1, z1, stroke, w = 1.0) => {
    const [u0, v0] = P(a0, b0), [u1, v1] = P(a1, b1);
    const x0 = Math.round((u0 - v0) * HALF_W * 10) / 10;
    const y0 = Math.round(((u0 + v0) * HALF_H - z0) * 10) / 10;
    const x1 = Math.round((u1 - v1) * HALF_W * 10) / 10;
    const y1 = Math.round(((u1 + v1) * HALF_H - z1) * 10) / 10;
    items.push({ d: `M${x0} ${y0}L${x1} ${y1}`, stroke, w });
  };

  // 2x2x2 weathered ISO container stack on the apron
  const isoCols = ['#b91c1c', '#1d4ed8', '#ca8a04', '#15803d', '#ea580c', '#475569', '#991b1b', '#0369a1'];
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let iz = 0; iz < 2; iz++) {
        const ca0 = 0.03 + ix * 0.17, ca1 = ca0 + 0.15;
        const cb0 = -0.42 + iy * 0.13, cb1 = cb0 + 0.11;
        const cz0 = 1.6 + iz * 2.4, cz1 = cz0 + 2.3;
        const c = isoCols[(ix * 4 + iy * 2 + iz) % isoCols.length];
        box(ca0, ca1, cb0, cb1, cz0, cz1, c, shade(c, 1.12));
      }
    }
  }

  // A-frame STS gantry crane (#ea580c / #facc15 truss legs, machinery house, cantilevered boom, hoist + suspended 20ft container)
  const ga0 = 0.06, ga1 = 0.38, gb0 = -0.04, gb1 = 0.24, gH = 22.5;
  for (const ga of [ga0, ga1]) {
    seg(ga, gb0, 2.6, (ga0 + ga1) * 0.5, (gb0 + gb1) * 0.5, gH, '#ea580c', 1.4);
    seg(ga, gb1, 2.6, (ga0 + ga1) * 0.5, (gb0 + gb1) * 0.5, gH, '#ea580c', 1.4);
    seg(ga, gb0, 9.0, ga, gb1, 9.0, '#facc15', 0.9);
    seg(ga, gb0, 15.5, ga, gb1, 15.5, '#facc15', 0.9);
  }
  seg(ga0, gb0, 14.0, ga1, gb1, 14.0, '#ea580c', 0.9);
  seg(ga0, gb1, 14.0, ga1, gb0, 14.0, '#ea580c', 0.9);
  // Machinery house on gantry crown
  box(0.11, 0.33, -0.03, 0.17, gH - 0.5, gH + 3.2, '#ea580c', '#facc15');
  // Cantilevered boom extending over water + tie-back cables
  box(0.18, 0.26, -0.14, 0.56, gH - 0.8, gH + 0.6, '#facc15', '#fde047');
  seg(0.22, 0.07, gH + 5.5, 0.22, -0.14, gH + 0.6, '#94a3b8', 0.7);
  seg(0.22, 0.07, gH + 5.5, 0.22, 0.55, gH + 0.6, '#94a3b8', 0.7);
  // Hoist cables + suspended 20ft container over water edge
  seg(0.18, 0.42, gH - 0.8, 0.18, 0.42, 11.5, '#cbd5e1', 0.65);
  seg(0.26, 0.42, gH - 0.8, 0.26, 0.42, 11.5, '#cbd5e1', 0.65);
  box(0.14, 0.30, 0.37, 0.47, 8.8, 11.5, '#dc2626', '#ef4444');

  // Twin quay floodlight masts
  for (const [fa, fb] of [[-0.42, 0.08], [0.44, -0.38]]) {
    seg(fa, fb, 1.6, fa, fb, 19.5, '#64748b', 1.1);
    box(fa - 0.03, fa + 0.03, fb - 0.02, fb + 0.02, 19.2, 20.6, '#fef08a', '#f8fafc');
  }

  return { kind: 'dock', water, ...TILE_BOX, items };
}

/**
 * Ship depot (boathouse) on water: timber pontoon, shed with a gable roof and a dark slip opening.
 * @param {number} [dir] direction bit of the depot exit (1 N, 2 E, 4 S, 8 W)
 */
export function shipDepotScene(dir = 4) {
  const items = [];
  const d = normDir(dir);
  items.push({ d: ellipseD(0, 0.5, HALF_W * 0.9, HALF_H * 0.9), fill: 'rgba(235,247,252,0.22)' });
  vbox(items, 'u', -0.4, 0.4, -0.4, 0.4, 0, 2, '#8b5e3c', '#a16b43', '#4a3020');
  const ridge = d === 2 || d === 8 ? 'u' : 'v';
  vbox(items, 'u', -0.32, 0.32, -0.32, 0.32, 2, 10, '#5b7a99', '#6b8db0', '#2b3b4c');
  // slip door on the visible face toward the exit side (+u face for E, +v face for S; others on the far side)
  if (d === 2) face(items, [0.322, -0.18, 2, 0.322, 0.18, 2, 0.322, 0.18, 8, 0.322, -0.18, 8], '#0f172a', '#0b1220', 0.4);
  else if (d === 4) face(items, [-0.18, 0.322, 2, 0.18, 0.322, 2, 0.18, 0.322, 8, -0.18, 0.322, 8], '#0f172a', '#0b1220', 0.4);
  else face(items, ridge === 'u'
    ? [-0.2, 0.322, 5, 0.2, 0.322, 5, 0.2, 0.322, 7, -0.2, 0.322, 7]
    : [0.322, -0.2, 5, 0.322, 0.2, 5, 0.322, 0.2, 7, 0.322, -0.2, 7], '#243244', '#0e1722', 0.4); // windows
  gable(items, -0.36, 0.36, -0.36, 0.36, 10, 5, ridge, '#7f1d1d');
  return { kind: 'shipdepot', dir: d, ...TILE_BOX, items };
}

/** Buoy: red float with a white band, a cone top mark and a light ripple ring. */
export function buoyScene() {
  const items = [];
  items.push({ d: ellipseD(0, 0, 9, 4.5), fill: 'rgba(235,247,252,0.35)' });
  items.push({ d: ellipseD(0, 0, 5.5, 2.8), fill: 'rgba(12,30,48,0.25)' });
  const ring = (z, r, col) => items.push({ d: ellipseD(0, -z, r, r * 0.5), fill: col, stroke: shade(col, 0.5), w: 0.4 });
  // float body as a stack of rings (reads as a cylinder), white band in the middle
  for (let z = 0; z <= 6; z += 0.5) ring(z, 3.6, z >= 2.5 && z < 4 ? '#f8fafc' : '#dc2626');
  items.push({ d: 'M-1.2 -6.5L1.2 -6.5L0.6 -11L-0.6 -11Z', fill: '#374151', stroke: '#111827', w: 0.4 });
  items.push({ d: 'M-2.4 -11L2.4 -11L0 -14.5Z', fill: '#dc2626', stroke: '#7f1d1d', w: 0.4 });
  return { kind: 'buoy', ...TILE_BOX, items };
}

const infra = new Map();

/** Cached vector sprite for a water-infrastructure scene, or null (classic style / no Path2D). */
function infraSprite(key, build) {
  if (vehicleStyle() !== 'vector' || !vehicleArtReady()) return null;
  const scale = spritePixelScale() > 2.2 ? 4 : 2;
  const k = `${key}:${scale}`;
  let sp = infra.get(k);
  if (!sp) {
    const scene = build();
    sp = makeSprite(scene.w, scene.h, scene.ax, scene.ay, (ctx) => drawVehicleScene(ctx, scene), scale);
    infra.set(k, sp);
  }
  return sp;
}

/** @param {'N'|'S'|'E'|'W'} water */
export function vectorDockSprite(water) { return infraSprite(`dock:${water}`, () => dockScene(water)); }
/** @param {number} dir */
export function vectorShipDepotSprite(dir) { return infraSprite(`depot:${normDir(dir)}`, () => shipDepotScene(dir)); }
export function vectorBuoySprite() { return infraSprite('buoy', () => buoyScene()); }
