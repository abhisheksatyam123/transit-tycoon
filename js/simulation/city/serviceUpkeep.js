/**
 * Monthly upkeep of civic city buildings (opt-in setting `serviceUpkeep`, on in the City sim play style).
 *
 * Clinics, schools, hospitals and parks raise town happiness (cityServices.js), which makes towns grow faster
 * (happinessGrowth.js). Without a running cost they would be a one-off purchase with no trade-off, so each
 * completed civic building costs SERVICE_UPKEEP_PERCENT of its build price every month (spent as 'services').
 * Zoning never places civic buildings, and scenarios place theirs for free without this setting, so in practice
 * only the player's services are charged. Off (default): 0, nothing charged, saves unchanged.
 */
import { hasServiceUpkeep } from '../core/rules.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';

/** Monthly upkeep as a percentage of the building's build price. */
export const SERVICE_UPKEEP_PERCENT = 1;

/** Monthly upkeep of one city building record (0 for non-civic or unfinished buildings). */
export function buildingUpkeep(b) {
  if (!b || b.stage !== 3) return 0;
  const spec = CITY_BUILDING_BY_ID[b.buildingId];
  if ((b.category || (spec && spec.category)) !== 'civic') return 0;
  const price = Number.isFinite(b.cost) ? b.cost : spec ? spec.cost : 0;
  return Math.round((Math.max(0, price) * SERVICE_UPKEEP_PERCENT) / 100);
}

/**
 * Total monthly service upkeep for the player (before inflation). 0 when the setting is off.
 * @param {any} state
 */
export function serviceUpkeep(state) {
  if (!hasServiceUpkeep(state)) return 0;
  let total = 0;
  for (const b of state.cityBuildings || []) total += buildingUpkeep(b);
  return total;
}
