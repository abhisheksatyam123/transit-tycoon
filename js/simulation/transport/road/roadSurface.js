/**
 * Road surfaces (pure, no DOM). A road tile may carry `tile.roadSurface` =
 * 'dirt' | 'cobble' | 'asphalt'. Missing/invalid means 'asphalt' (old saves and
 * default games), so no migration is needed. Tiles without the field are never
 * capped; a stamped surface caps road-vehicle speed (simulation/transport/vehicles/movement.js).
 */

import { campaignCivEraIndex } from '../../civ/economy/campaignCiv.js';

export const ROAD_SURFACES = Object.freeze([
  Object.freeze({ id: 'dirt', name: 'Raw dirt road', speedCapKmh: 25, costMult: 0.4, buildDays: 2, materials: Object.freeze({}) }),
  Object.freeze({ id: 'gravel', name: 'Gravel road', speedCapKmh: 50, costMult: 0.65, buildDays: 5, materials: Object.freeze({ STON: 2 }) }),
  Object.freeze({ id: 'cobble', name: 'Cobbled road', speedCapKmh: 45, costMult: 0.8, buildDays: 6, materials: Object.freeze({ STON: 3 }) }),
  Object.freeze({ id: 'asphalt', name: 'Asphalt road', speedCapKmh: null, costMult: 1, buildDays: 10, materials: Object.freeze({ STON: 2, OIL: 1 }) }),
]);

const BY_ID = new Map(ROAD_SURFACES.map((s) => [s.id, s]));

/** Surface spec by id, or undefined when unknown. */
export function roadSurface(id) {
  return BY_ID.get(id);
}

/** Surface of a road tile: tile.roadSurface when valid, else 'asphalt'; null when the tile has no road. */
export function roadSurfaceOf(tile) {
  if (!tile || !tile.road) return null;
  return BY_ID.has(tile.roadSurface) ? tile.roadSurface : 'asphalt';
}

/** Speed cap in km/h of a road tile's surface, or Infinity (no cap / no road / no field). */
export function roadSurfaceSpeedCap(tile) {
  const id = roadSurfaceOf(tile);
  const spec = id ? BY_ID.get(id) : null;
  return spec && typeof spec.speedCapKmh === 'number' ? spec.speedCapKmh : Infinity;
}

/**
 * Surface a NEW road tile gets when the tool names none: campaign (10k History) games follow the player's civ era
 * (<=1 dirt trail, 2-4 cobble, >=5 asphalt); non-campaign games return undefined (no field = classic asphalt).
 */
export function defaultRoadSurfaceFor(state) {
  if (!state || !state.history10k || !state.history10k.enabled) return undefined;
  const e = campaignCivEraIndex(state) || 0;
  return e <= 1 ? 'dirt' : e <= 4 ? 'cobble' : 'asphalt';
}
