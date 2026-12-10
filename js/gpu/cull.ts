/** CPU frustum culling of per-frame instances (vehicles): canvas iso screen rect test on tile coordinates (pure). */
import { HALF_W, HALF_H } from '../renderer/iso.js';

export interface IsoView { x0: number; y0: number; x1: number; y1: number }
/**
 * True when a ground point (tile x, y) can be inside `view` (canvas iso px, e.g. camera.worldRect()). Height is unknown here, so the
 * vertical test is generous: `padUp` px above (tall things / aircraft altitude) and `padDown` below.
 */
export function inIsoView(x: number, y: number, v: IsoView, padX = 96, padUp = 340, padDown = 96): boolean {
  const sx = (x - y) * HALF_W, sy = (x + y) * HALF_H;
  return !(sx < v.x0 - padX || sx > v.x1 + padX || sy < v.y0 - padDown || sy > v.y1 + padUp);
}
