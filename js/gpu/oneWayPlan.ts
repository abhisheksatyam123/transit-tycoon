/** One-way road arrows on the GPU (pure placement; mirrors renderer/layers/oneway.js drawOneWayArrow + the tile test in renderer.js). */
import type { TileLike } from './types.js';

export interface ArrowPlan { x: number; y: number; /** travel angle in tile space (atan2(dy, dx)): 0 = +x, PI/2 = +y */ ang: number }
export const ARROW_LEN = 0.78;

/** oneWay 1 = +axis (east on x-straights, south on y-straights), 2 = -axis; axis from the road bits (E|W = x, N|S = y). */
export function arrowAngle(oneWay: number, road: number): number {
  const xAxis = (road & 10) !== 0 && (road & 5) === 0;
  const s = oneWay === 1 ? 1 : -1;
  return xAxis ? (s > 0 ? 0 : Math.PI) : (s > 0 ? Math.PI / 2 : -Math.PI / 2);
}

/** All arrows on tiles of `range` (inclusive tile rect) that have tile.oneWay and no building. Returns the count written to `out`. */
export function collectArrows(tiles: TileLike[], W: number, H: number, range: { x0: number; y0: number; x1: number; y1: number }, out: ArrowPlan[]): number {
  let n = 0;
  const x0 = Math.max(0, range.x0), x1 = Math.min(W - 1, range.x1), y0 = Math.max(0, range.y0), y1 = Math.min(H - 1, range.y1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const t = tiles[y * W + x];
    if (!t || !t.oneWay || t.building) continue;
    const a = out[n] || (out[n] = { x: 0, y: 0, ang: 0 });
    a.x = x; a.y = y; a.ang = arrowAngle(t.oneWay, t.road | 0); n++;
  }
  return n;
}

/** flat arrow (shaft + head) lying in the XZ plane pointing +x, centred on the origin; y up normals. Triangles only. */
export function arrowMesh(): { position: Float32Array; normal: Float32Array; color: Float32Array; vertexCount: number } {
  const L = ARROW_LEN / 2, sw = 0.035, hw = 0.13, hl = 0.3;
  const hx = L - hl;
  // CCW seen from +y (three: front face = counter-clockwise when viewed from the normal side)
  const tris: number[][] = [
    [-L, -sw, hx, -sw, hx, sw], [-L, -sw, hx, sw, -L, sw],
    [hx, -hw, L, 0, hx, hw],
  ];
  const pos: number[] = [];
  for (const t of tris) for (let i = 0; i < 3; i++) pos.push(t[i * 2], 0, -t[i * 2 + 1]); // z = -v keeps +y facing up
  const vc = pos.length / 3;
  const normal = new Float32Array(vc * 3), color = new Float32Array(vc * 3).fill(1);
  for (let i = 0; i < vc; i++) normal[i * 3 + 1] = 1;
  return { position: new Float32Array(pos), normal, color, vertexCount: vc };
}
