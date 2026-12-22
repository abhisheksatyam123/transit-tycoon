/**
 * "Level the ground" for a shaped road drag (Circle / Curve, Road Builder > Draw > Ground). A road tile's surface
 * is set by its four corner vertices, and vertex (x,y) is tile (x,y)'s height (renderer/terrain/heights.js), so a road
 * tile is flat when tiles (x,y), (x+1,y), (x,y+1), (x+1,y+1) share one height. Pinning those tiles for every
 * path tile to one height (the median, least earth moved) makes the whole road flat: a circle on a hill then
 * draws as a true ellipse instead of following every slope. The terraform cascade (simulation/world/cmdTerraform.js level with
 * opts.tiles) keeps every other tile within one level of its neighbours.
 */

import { pickLevelHeight } from '../../world/levelFootprint.js';

/**
 * Tiles to pin and the target height for levelling under `path`, or null when the path is empty.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {{x:number,y:number}[]} path
 * @returns {{tiles:{x:number,y:number}[], height:number, rect:{x0:number,y0:number,x1:number,y1:number}}|null}
 */
export function levelSpec(map, path) {
  if (!map || !Array.isArray(path) || !path.length) return null;
  const W = map.width, H = map.height;
  const seen = new Set(), tiles = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of path) {
    if (!p) continue;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const x = p.x + dx, y = p.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue; // corners past the map edge clamp to the edge tile
      const i = y * W + x;
      if (seen.has(i)) continue;
      seen.add(i);
      tiles.push({ x, y });
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (!tiles.length) return null;
  // fixed tiles (shore, buildings) sharing one height win, so a circle beside a lake can still be levelled
  const height = pickLevelHeight(map, tiles, { honourFixed: true });
  return { tiles, height, rect: { x0, y0, x1, y1 } };
}

/** Union of two {x0,y0,x1,y1} areas (either may be null). */
export function unionArea(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}
