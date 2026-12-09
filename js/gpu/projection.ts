/**
 * Orthographic camera that reproduces js/renderer/iso.js + camera.js exactly.
 *
 * Canvas projection: sx = (x - y) * HALF_W, sy = (x + y) * HALF_H - h * HEIGHT_STEP; screen = (world - cam) * zoom + view/2.
 * Real 3D equivalent: world X = tile x, Z = tile y, Y = h * VSCALE; camera yaw 45 deg, elevation 30 deg
 * (sin 30 = 1/2 gives the 2:1 diamond), K px per world unit = HALF_W * sqrt(2), VSCALE = HEIGHT_STEP / (K cos 30).
 */
import type { OrthographicCamera } from 'three';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../renderer/iso.js';

export const ELEV = Math.PI / 6;
/** CSS px per world unit at zoom 1 (screen x of tile (1,0) minus (0,0) is HALF_W = K / sqrt2). */
export const K = HALF_W * Math.SQRT2;
/** world Y per height level */
export const VSCALE = HEIGHT_STEP / (K * Math.cos(ELEV));
const DIST = 1500;
const OFF = (DIST * Math.cos(ELEV)) / Math.SQRT2;

/** Position a camera so tile (x,y,h)/world-screen point (camX,camY)+zoom matches the canvas renderer. */
export function configureCamera(cam: OrthographicCamera, camX: number, camY: number, zoom: number, viewW: number, viewH: number): void {
  // ground (h = 0) point under the screen centre: x - y = camX/HALF_W, x + y = camY/HALF_H
  const a = camX / HALF_W, b = camY / HALF_H;
  const tx = (a + b) / 2, tz = (b - a) / 2;
  cam.position.set(tx + OFF, DIST * Math.sin(ELEV), tz + OFF);
  cam.up.set(0, 1, 0);
  cam.lookAt(tx, 0, tz);
  const hw = viewW / 2 / zoom / K, hh = viewH / 2 / zoom / K;
  cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh;
  cam.near = 1; cam.far = DIST * 2.2;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
}

/** Unit vector from the scene toward the camera. Moving a point along it changes depth only, never its screen position. */
export const TOWARD_CAMERA: [number, number, number] = [Math.cos(ELEV) / Math.SQRT2, Math.sin(ELEV), Math.cos(ELEV) / Math.SQRT2];

/** (tile x, tile y, height level) -> three world position. */
export function tileToWorld(x: number, y: number, h: number): [number, number, number] {
  return [x, h * VSCALE, y];
}

/** Project a world point through the camera to CSS px in the viewport (what the 2D overlay uses). */
export function worldToViewport(cam: OrthographicCamera, p: [number, number, number], viewW: number, viewH: number): { x: number; y: number } {
  const e = cam.projectionMatrix.elements, m = cam.matrixWorldInverse.elements;
  const vx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const vy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const nx = e[0] * vx + e[12], ny = e[5] * vy + e[13];
  return { x: (nx * 0.5 + 0.5) * viewW, y: (1 - (ny * 0.5 + 0.5)) * viewH };
}
