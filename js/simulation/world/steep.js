/**
 * Steep land (OpenLoco double-height slopes, SurfaceElement.h doubleHeight). With the `steepLand` feature
 * on, neighbouring tile heights may differ by 2 levels (terraform cascade, cmdTerraform.js MAX_STEP), and a
 * tile whose four corners span 2 levels is steep. Steep tiles carry no track, road, station or depot.
 * With the feature off nothing here changes behaviour (steep tiles can still come from map generation).
 * Corners follow renderer/terrain/heights.js: [N,E,S,W] = tile heights (N, E, SE, S) with edge clamping.
 */
import { featureOn } from '../../config/features.js';

export const STEEP_ERR = 'Cannot build on steep slopes';

/** Largest height difference between neighbours when steep land is on (OpenLoco double-height). */
export const STEEP_MAX_STEP = 2;
/** Largest height difference between neighbours when steep land is off (classic 1-level rule). */
export const FLAT_MAX_STEP = 1;

/**
 * Neighbour height limit in force: 2 with the steepLand feature on, 1 otherwise.
 * @returns {number}
 */
export function maxStep() {
  return featureOn('steepLand') ? STEEP_MAX_STEP : FLAT_MAX_STEP;
}

/**
 * Corner heights [N,E,S,W] of tile (x,y), clamped to the map edge (same vertex model as renderer/terrain/heights.js).
 * @param {{width:number,height:number,tiles:any[]}} map
 * @returns {number[]}
 */
export function tileCorners(map, x, y) {
  const W = map.width, H = map.height;
  const h = (cx, cy) => map.tiles[Math.min(H - 1, Math.max(0, cy)) * W + Math.min(W - 1, Math.max(0, cx))].height;
  return [h(x, y), h(x + 1, y), h(x + 1, y + 1), h(x, y + 1)];
}

/**
 * True when tile (x,y) is steep: its corners span two levels (one corner 2 above the opposite side). Pure
 * geometry; callers gate on the feature (see steepRefused).
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function isSteepTile(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const c = tileCorners(map, x, y);
  return Math.max(...c) - Math.min(...c) >= STEEP_MAX_STEP;
}

/**
 * Steep refusal for building on tiles: true when the steepLand feature is on and any of the tiles is steep.
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {{x:number,y:number}[]} tiles
 * @returns {boolean}
 */
export function steepRefused(map, tiles) {
  if (!featureOn('steepLand')) return false;
  return tiles.some((p) => isSteepTile(map, p.x, p.y));
}
