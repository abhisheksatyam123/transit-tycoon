/**
 * Static per-tile transport decorations painted into the GPU renderer's cached object chunks:
 * aqueduct decks, one-way road arrows, overhead wires (rail catenary, tram wires), street and
 * trackside lamp posts, parked cars and the freight on truck stops.
 * Curved catenary along smooth rail spans is painted next to these, tile by tile (catenary.js drawCatenaryPiece).
 */
import { drawAqueductDeck } from '../sprites/aqueduct.js';
import { drawOneWayArrow } from './oneway.js';
import { drawCatenary, drawTramWires } from './catenary.js';
import { drawParallelLightPole } from '../city/lightPoles.js';
import { drawCurbsideParkedCars, drawStationLife } from '../city/streetLife.js';
import { periodThemeActive } from '../effects/periodTheme.js';

function isTruckStop(t) {
  return t.building?.type === 'station' && t.building.kind === 'truck';
}

/** True when drawTrackDecor paints something on this tile. */
export function hasTrackDecor(t) {
  return !!(t.aqueduct && t.aqueduct.role === 'deck')
    || (!t.building && !!(t.oneWay || (t.elec && t.rail)))
    || (!!t.tram && !t.rail && (!t.building || (t.building.type === 'station' && t.building.kind === 'tram')))
    || isTruckStop(t)
    || !!t.trk
    || (!periodThemeActive() && !!(t.road || t.rail || t.overBridge));
}

/**
 * @param {CanvasRenderingContext2D} ctx world-space context
 * @param {object} t tile at (x, y)
 * @param {object} map
 * @param {import('../terrain/heights.js').Heights} heights
 * @param {number} sx tile centre (iso, terrain height applied)
 * @param {number} sy
 * @param {number} alpha overhead-wire alpha (transparency.js catenaryAlpha)
 * @param {boolean} [detail] false when zoomed far out: no parked cars or freight
 * @param {number} [emissive] night lamp strength 0..1
 */
export function drawTrackDecor(ctx, t, map, heights, x, y, sx, sy, alpha, detail = true, emissive = 0) {
  if (!hasTrackDecor(t)) return;
  if (t.aqueduct) drawAqueductDeck(ctx, t, sx, sy, heights, x, y);
  if (t.oneWay && !t.building) drawOneWayArrow(ctx, sx, sy, t.oneWay, t.road | 0);
  if (alpha > 0) {
    if (t.elec && t.rail && !t.building) {
      const east = x + 1 < map.width ? map.tiles[y * map.width + x + 1] : null;
      const south = y + 1 < map.height ? map.tiles[(y + 1) * map.width + x] : null;
      drawCatenary(ctx, t, east, south, sx, sy, alpha, map, x, y, heights);
    }
    if (t.tram && !t.rail && (!t.building || (t.building.type === 'station' && t.building.kind === 'tram'))) {
      drawTramWires(ctx, t, sx, sy, heights.tileCorners(x, y), alpha);
    }
  }
  // street furniture of the modern eras
  if (periodThemeActive()) return;
  if ((t.road || t.rail || t.overBridge) && !t.building) drawParallelLightPole(ctx, t, map, x, y, sx, sy, heights, emissive);
  if (!detail) return;
  if (isTruckStop(t)) drawStationLife(ctx, t, x, y, sx, sy);
  if (t.road && !t.building && t.bridgeDeck === undefined && !t.tunnel) drawCurbsideParkedCars(ctx, t, x, y, sx, sy, 1, map, emissive);
}
