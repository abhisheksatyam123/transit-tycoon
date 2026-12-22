/**
 * Yearly vehicle bookkeeping (profit rollover, new-model news). Daily/monthly logic (ageing, reliability,
 * breakdowns, running costs, value decay) lives in simulation/transport/vehicles/vehicleUpkeep.js + simulation/transport/vehicles/vehicleManager.js.
 */
import { ALL_VEHICLE_MODELS } from '../../../config/transport/vehicles.js';
import { notify } from '../../core/news.js';
import { getSetting } from '../../core/settings.js';
import { effectiveMaxAge } from './vehicles.js'; // re-exported for callers (extendVehicleLife)
import { isTechDrivenAges, isTransportUnlocked } from '../../progression/techTree.js';


export { effectiveMaxAge };

/**
 * Yearly: profit rollover, depreciation, new model news for `year`.
 */
export function vehiclesYearly(ctx, year) {
  for (const v of ctx.state.vehicles) {
    v.profitLastYear = v.profitThisYear;
    v.profitThisYear = 0;
    v.profitMonthMark = 0;
    delete v.transferCredits; // lazy: absent when no transfer credit was earned this year
  }
  // era news (OpenLoco/OpenTTD new-vehicle news): fires once, when the model's intro year starts. Starting a
  // game never fires it (the yearly hook runs on the year change only), so a 1920 start gets no burst.
  if (!isTechDrivenAges(ctx.state)) {
    for (const m of ALL_VEHICLE_MODELS) {
      if (m.introYear === year && !m.optIn && m.news !== false && !getSetting(ctx.state, 'enginePreview') && isTransportUnlocked(ctx.state, m)) {
        notify(ctx, `New vehicle available: ${m.name} (${m.speed} km/h) — open Autoreplace to upgrade.`, 'good', undefined, undefined, 'newVehicle');
      }
    }
  }
}
