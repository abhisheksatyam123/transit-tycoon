/**
 * Static per-tile transport decorations painted into the GPU renderer's cached object chunks:
 * aqueduct decks, one-way road arrows and overhead wires (rail catenary, tram wires).
 * Curved catenary along smooth rail spans is drawn by the overlay pass (baseOverlayRenderer.js).
 */
import { drawAqueductDeck } from '../sprites/aqueduct.js';
import { drawOneWayArrow } from './oneway.js';
import { drawCatenary, drawTramWires } from './catenary.js';

/** True when drawTrackDecor paints something on this tile. */
export function hasTrackDecor(t) {
  return !!(t.aqueduct && t.aqueduct.role === 'deck')
    || (!t.building && !!(t.oneWay || (t.elec && t.rail)))
    || (!!t.tram && !t.rail && (!t.building || (t.building.type === 'station' && t.building.kind === 'tram')));
}

/**
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {object} t tile at (x, y)
 * @param {object} map
 * @param {import('../heights.js').Heights} heights
 * @param {number} sx tile centre (iso, terrain height applied)
 * @param {number} sy
 * @param {number} alpha overhead-wire alpha (transparency.js catenaryAlpha)
 */
export function drawTrackDecor(ctx, t, map, heights, x, y, sx, sy, alpha) {
  if (!hasTrackDecor(t)) return;
  if (t.aqueduct) drawAqueductDeck(ctx, t, sx, sy, heights, x, y);
  if (t.oneWay && !t.building) drawOneWayArrow(ctx, sx, sy, t.oneWay, t.road | 0);
  if (alpha <= 0) return;
  if (t.elec && t.rail && !t.building) {
    const east = x + 1 < map.width ? map.tiles[y * map.width + x + 1] : null;
    const south = y + 1 < map.height ? map.tiles[(y + 1) * map.width + x] : null;
    drawCatenary(ctx, t, east, south, sx, sy, alpha, map, x, y, heights);
  }
  if (t.tram && !t.rail && (!t.building || (t.building.type === 'station' && t.building.kind === 'tram'))) {
    drawTramWires(ctx, t, sx, sy, heights.tileCorners(x, y), alpha);
  }
}
