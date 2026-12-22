/**
 * Shared arbitrary-angle 3D isometric projection, back-face culling, and normal
 * shading for pure-code Path2D moving bodies (trains, buses, trams, cars, trucks,
 * ships, aircraft). Enables smooth 16-heading (22.5-degree) rotation along curved
 * roads, roundabouts, curved rails, diagonal tracks, and flight/water paths.
 *
 * Coordinate convention (matches js/renderer/net/pose.js & js/renderer/core/iso.js):
 *  - Tile-space heading angle `ang` (radians):
 *      0       -> +u (East,  dir bit 2, screen down-right)
 *      +pi/2   -> +v (South, dir bit 4, screen down-left)
 *      pi      -> -u (West,  dir bit 8, screen up-left)
 *      -pi/2   -> -v (North, dir bit 1, screen up-right)
 *  - Local vehicle frame:
 *      a = along vehicle axis (+a = forward / nose, -a = rear / tail)
 *      b = across vehicle axis (+b = starboard / right side, -b = port / left side)
 *      z = vertical height in screen pixels (+z = up)
 *  - Isometric projection:
 *      u = a * cos(ang) - b * sin(ang)
 *      v = a * sin(ang) + b * cos(ang)
 *      sx = (u - v) * HALF_W
 *      sy = (u + v) * HALF_H - z
 *  - Camera looks from (+1, +1, +z) toward the origin, so a vertical face with
 *    tile-space outward normal (nx, ny) is camera-facing iff (nx + ny) > 0.
 */
import { HALF_W, HALF_H } from '../core/iso.js';
import { shade } from '../core/palette.js';

/** Number of quantized heading bins around 360 degrees (22.5-degree steps). */
export const HEADING_STEPS = 16;
const TWO_PI = Math.PI * 2;
const INK = 'rgba(15,23,42,0.72)';

/** Round Path2D coordinate to 0.1 px. */
export const f1 = (n) => Math.round(n * 10) / 10;

/**
 * Convert a cardinal direction bit (1=N, 2=E, 4=S, 8=W) to tile-space radians.
 * @param {number} dir
 * @returns {number}
 */
export function angleFromDir(dir) {
  if (dir === 1) return -Math.PI / 2;
  if (dir === 8) return Math.PI;
  if (dir === 4) return Math.PI / 2;
  return 0;
}

/**
 * Resolve an input that may be either a cardinal direction bit (1, 2, 4, 8)
 * or an explicit angle in radians (`angleRad` takes precedence when finite).
 * @param {number} dir
 * @param {number|null|undefined} [angleRad]
 * @returns {number}
 */
export function resolveHeadingAngle(dir, angleRad) {
  if (typeof angleRad === 'number' && Number.isFinite(angleRad)) return angleRad;
  return angleFromDir(dir);
}

/**
 * Quantize any angle in radians into a deterministic heading bin `0..HEADING_STEPS-1`.
 * Bin 0 = East (0 rad), 4 = South (pi/2), 8 = West (pi), 12 = North (-pi/2).
 * @param {number} angleRad
 * @param {number} [steps=HEADING_STEPS]
 * @returns {number}
 */
export function angleToBin(angleRad, steps = HEADING_STEPS) {
  const a = Number.isFinite(angleRad) ? angleRad : 0;
  const norm = ((a % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.round((norm / TWO_PI) * steps) % steps;
}

/**
 * Canonical angle (radians) for a quantized heading bin.
 * @param {number} bin
 * @param {number} [steps=HEADING_STEPS]
 * @returns {number}
 */
export function binToAngle(bin, steps = HEADING_STEPS) {
  const b = ((Math.round(bin) % steps) + steps) % steps;
  return (b / steps) * TWO_PI;
}

/**
 * Project a local vehicle point (a=forward, b=right, z=up px) rotated by `ang`
 * into isometric sprite-space pixels [sx, sy].
 * @param {number} a
 * @param {number} b
 * @param {number} z
 * @param {number} ang
 * @returns {[number, number]}
 */
export function isoRotPt(a, b, z, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const u = a * c - b * s;
  const v = a * s + b * c;
  return [(u - v) * HALF_W, (u + v) * HALF_H - z];
}

/**
 * Build a closed Path2D path string from an array of [sx, sy] points.
 * @param {[number, number][]} pts
 * @returns {string}
 */
export function polyPath(pts) {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) d += `L${f1(pts[i][0])} ${f1(pts[i][1])}`;
  return d + 'Z';
}

/**
 * Smooth directional lighting factor for a vertical face with unit tile-space
 * outward normal (nx, ny). Matches the classic isometric convention:
 *  - +v face (0, 1) -> ~0.85 (mid-bright left-facing wall)
 *  - +u face (1, 0) -> ~0.68 (darker right-facing wall)
 * @param {number} nx
 * @param {number} ny
 * @returns {number}
 */
export function verticalLight(nx, ny) {
  // Light vector in tile space biased toward (-0.45, +0.89) so +v is brighter than +u
  const dot = nx * -0.32 + ny * 0.68;
  return Math.max(0.58, Math.min(0.96, 0.76 + dot * 0.18));
}

/**
 * Project a 3D local polygon [[a, b, z], ...] at heading `ang` and push to `items`.
 * @param {any[]} items
 * @param {number} ang
 * @param {[number, number, number][]} pts3d
 * @param {string} fill
 * @param {string|null} [stroke=INK]
 * @param {number} [w=0.55]
 */
export function rotPoly(items, ang, pts3d, fill, stroke = INK, w = 0.55) {
  const pts = pts3d.map(([a, b, z]) => isoRotPt(a, b, z, ang));
  items.push({ d: polyPath(pts), fill, stroke, w });
}

/**
 * Push an extruded 3D box in local vehicle coordinates [a0..a1] x [b0..b1] x [z0..z1]
 * rotated by arbitrary tile-space angle `ang`, with exact back-face culling and
 * smooth directional shading on all camera-facing vertical walls + top roof face.
 * @param {any[]} items
 * @param {number} ang
 * @param {number} a0 rear along-axis
 * @param {number} a1 front along-axis
 * @param {number} b0 port (left) across-axis
 * @param {number} b1 starboard (right) across-axis
 * @param {number} z0 bottom height (px)
 * @param {number} z1 top height (px)
 * @param {string} color base wall color
 * @param {string} [top] optional roof color override
 * @param {string|null} [stroke=INK]
 * @param {number} [w=0.55]
 */
export function rotBox(items, ang, a0, a1, b0, b1, z0, z1, color, top, stroke = INK, w = 0.55) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const faces = [
    // Front (+a): outward normal (c, s)
    { nx: c, ny: s, pts: [[a1, b0, z0], [a1, b1, z0], [a1, b1, z1], [a1, b0, z1]] },
    // Rear (-a): outward normal (-c, -s)
    { nx: -c, ny: -s, pts: [[a0, b1, z0], [a0, b0, z0], [a0, b0, z1], [a0, b1, z1]] },
    // Starboard (+b): outward normal (-s, c)
    { nx: -s, ny: c, pts: [[a0, b1, z0], [a1, b1, z0], [a1, b1, z1], [a0, b1, z1]] },
    // Port (-b): outward normal (s, -c)
    { nx: s, ny: -c, pts: [[a1, b0, z0], [a0, b0, z0], [a0, b0, z1], [a1, b0, z1]] },
  ];
  for (const f of faces) {
    // Camera looks from (+1, +1) -> visible iff nx + ny > 1e-6
    if (f.nx + f.ny <= 1e-6) continue;
    rotPoly(items, ang, f.pts, shade(color, verticalLight(f.nx, f.ny)), stroke, w);
  }
  // Roof face (always visible from isometric camera above)
  rotPoly(items, ang, [[a0, b0, z1], [a1, b0, z1], [a1, b1, z1], [a0, b1, z1]], top || shade(color, 1.1), stroke, w);
}

/**
 * Push a rotated rounded ground shadow polygon at z = 0.
 * @param {any[]} items
 * @param {number} ang
 * @param {number} halfLen
 * @param {number} halfWid
 * @param {string} [fill='rgba(15,23,42,0.26)']
 */
export function rotShadow(items, ang, halfLen, halfWid, fill = 'rgba(15,23,42,0.26)') {
  const pts = [];
  const N = 12;
  for (let i = 0; i < N; i++) {
    const th = (i / N) * TWO_PI;
    pts.push(isoRotPt(Math.cos(th) * halfLen, Math.sin(th) * halfWid, 0, ang));
  }
  items.push({ d: polyPath(pts), fill, stroke: null, w: 0 });
}

/**
 * Push a lamp / grille / windshield quad on the front (+a) or rear (-a) end face
 * only when that end face is visible to the isometric camera.
 * @param {any[]} items
 * @param {number} ang
 * @param {boolean} isFront true = front (+a), false = rear (-a)
 * @param {number} endA along-axis coordinate of the end face
 * @param {number} b0
 * @param {number} b1
 * @param {number} z0
 * @param {number} z1
 * @param {string} fill
 * @param {string|null} [stroke=null]
 */
export function rotEndPatch(items, ang, isFront, endA, b0, b1, z0, z1, fill, stroke = null) {
  const sgn = isFront ? 1 : -1;
  const vis = sgn * (Math.cos(ang) + Math.sin(ang));
  if (vis <= 1e-6) return;
  rotPoly(items, ang, [[endA, b0, z0], [endA, b1, z0], [endA, b1, z1], [endA, b0, z1]], fill, stroke, 0.35);
}

/**
 * Push a window / livery band quad on the camera-facing side(s) (+b starboard and/or -b port)
 * of a vehicle body.
 * @param {any[]} items
 * @param {number} ang
 * @param {number} a0
 * @param {number} a1
 * @param {number} halfW
 * @param {number} z0
 * @param {number} z1
 * @param {string} fill
 * @param {string|null} [stroke=null]
 */
export function rotSidePatch(items, ang, a0, a1, halfW, z0, z1, fill, stroke = null) {
  const c = Math.cos(ang), s = Math.sin(ang);
  // Starboard (+b): normal (-s, c), visible when c - s > 0
  if (c - s > 1e-6) {
    rotPoly(items, ang, [[a0, halfW, z0], [a1, halfW, z0], [a1, halfW, z1], [a0, halfW, z1]], fill, stroke, 0.3);
  }
  // Port (-b): normal (s, -c), visible when s - c > 0
  if (s - c > 1e-6) {
    rotPoly(items, ang, [[a1, -halfW, z0], [a0, -halfW, z0], [a0, -halfW, z1], [a1, -halfW, z1]], fill, stroke, 0.3);
  }
}
