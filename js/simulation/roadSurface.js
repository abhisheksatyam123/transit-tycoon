/**
 * Road surfaces (pure, no DOM). A road tile carries `tile.roadSurface` = 'dirt' | 'cobble' | 'asphalt'.
 * Missing/invalid means 'asphalt' (old saves and classic games), so no migration is needed.
 * Nation Mode picks the best surface researched: internal_combustion -> asphalt, masonry_roads -> cobble, else dirt.
 * Non-Nation games always build asphalt and never write the field.
 */
import { isNationMode } from './nationProgress.js';
import { researchUnlocked } from './unlocks.js';

export const ROAD_SURFACES = Object.freeze([
  Object.freeze({ id: 'dirt', name: 'Raw dirt road', speedCapKmh: 25, costMult: 0.4, buildDays: 2, materials: Object.freeze({}) }),
  Object.freeze({ id: 'gravel', name: 'Gravel road', speedCapKmh: 50, costMult: 0.65, buildDays: 5, materials: Object.freeze({ STON: 2 }) }),
  Object.freeze({ id: 'cobble', name: 'Cobbled road', speedCapKmh: 45, costMult: 0.8, buildDays: 6, materials: Object.freeze({ STON: 3 }) }),
  Object.freeze({ id: 'asphalt', name: 'Asphalt road', speedCapKmh: null, costMult: 1, buildDays: 10, materials: Object.freeze({ STON: 2, OIL: 1 }) }),
]);

const BY_ID = new Map(ROAD_SURFACES.map((s) => [s.id, s]));
const RANK = Object.freeze({ dirt: 0, gravel: 1, cobble: 1, asphalt: 2 });

/** Surface spec by id, or undefined when unknown. */
export function roadSurface(id) {
  return BY_ID.get(id);
}

/** Rank of a surface id (dirt 0, cobble 1, asphalt 2); unknown ids rank as asphalt. */
export function surfaceRank(id) {
  return Object.prototype.hasOwnProperty.call(RANK, id) ? RANK[id] : RANK.asphalt;
}

/** Surface of a road tile: tile.roadSurface when valid, else 'asphalt'; null when the tile has no road. */
export function roadSurfaceOf(tile) {
  if (!tile || !tile.road) return null;
  return BY_ID.has(tile.roadSurface) ? tile.roadSurface : 'asphalt';
}

/**
 * Best surface a player can build now: the highest-ranked `surface:*` registry entry that is
 * unlocked. Non-Nation games: asphalt (surfaces never had calendar or Age gates).
 */
export function bestRoadSurface(state) {
  if (!isNationMode(state)) return 'asphalt';
  for (const id of ['asphalt', 'cobble', 'dirt']) {
    if (researchUnlocked(state, 'surface', id)) return id;
  }
  return 'dirt';
}

/** Speed cap in km/h of a road tile's surface, or Infinity (no cap / no road / no field). */
export function roadSurfaceSpeedCap(tile) {
  const id = roadSurfaceOf(tile);
  const spec = id ? BY_ID.get(id) : null;
  return spec && typeof spec.speedCapKmh === 'number' ? spec.speedCapKmh : Infinity;
}

/** Build-cost multiplier of a surface id (1 for unknown). */
export function roadSurfaceCostMult(id) {
  const spec = BY_ID.get(id);
  return spec ? spec.costMult : 1;
}

/** UI label of the surface the player builds now, e.g. 'Dirt track (max 25 km/h)'. */
export function roadSurfaceLabel(state) {
  const spec = BY_ID.get(bestRoadSurface(state));
  return spec.speedCapKmh == null ? spec.name : `${spec.name} (max ${spec.speedCapKmh} km/h)`;
}

/**
 * Town-laid roads in Nation Mode get the best researched surface on tiles that have no surface yet
 * (never downgrades). No-op outside Nation Mode so classic saves/tests are unchanged.
 * @param {object} state
 * @param {{x:number,y:number}[]} points
 */
export function stampTownRoadSurface(state, points) {
  if (!isNationMode(state) || !Array.isArray(points)) return;
  const best = bestRoadSurface(state);
  const { map } = state;
  for (const p of points) {
    const t = map.tiles[p.y * map.width + p.x];
    if (!t || !t.road) continue;
    if (typeof t.roadSurface !== 'string' || surfaceRank(best) > surfaceRank(t.roadSurface)) t.roadSurface = best;
  }
}
