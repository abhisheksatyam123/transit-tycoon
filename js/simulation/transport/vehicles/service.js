/**
 * Service intervals (OpenTTD vehicle service interval / CMD_CHANGE_SERVICE_INT, simplified).
 * Per vehicle (stored only when set, so old saves are unchanged):
 *   serviceIntervalDays  days between services (absent = off)
 *   lastServiceDay       absolute day number of the last service (dayNumber in simulation/core/date.js)
 *   serviceDue           interval elapsed; the vehicle heads to the nearest depot once it is running
 *                        (i.e. after its current stop)
 *   serviceTrip          the current depot trip is a service trip: the vehicle is serviced and leaves
 *                        again at once, without stopping in the depot (orders continue)
 *   services             number of services done (diagnostics)
 * Only active when breakdowns are enabled. Trip routing (startServiceTrip) lives in movement.js.
 *
 * Wave 18 (Republic Mode): servicing deducts `steel` (and `electronics` for electric/autonomous/modern
 * >= 1985 vehicles) plus cash from the nearest staffed `repair_workshop` within 16 tiles proportional
 * to `v.wear`. Without a stocked workshop in range, repair is capped at a 25% emergency field-patch
 * so saves never deadlock. Classic Mode remains 100% unchanged.
 */
import { dayNumber } from '../../core/date.js';
import { getSetting, infiniteMoney } from '../../core/settings.js';
import { MODEL_BY_ID } from '../../../config/transport/vehicles.js';
import { REPAIR_WORKSHOP_ID, SERVICE_BUILDING_BY_ID } from '../../../config/city/serviceBuildings.js';
import { workforceEnabled, staffingRatio } from '../../industry/workforce.js';
import { companyById } from '../../core/owner.js';
import { spend } from '../../company/economy.js';
import { manhattan } from '../../core/state.js';

export const MAX_SERVICE_INTERVAL = 730;

/** Manhattan radius (tiles) around a depot within which a Repair Workshop supplies spare parts. */
export const REPAIR_WORKSHOP_RADIUS = 16;

/** Maximum repair share applied during an emergency field-patch when no stocked workshop is in range. */
export const FIELD_PATCH_MAX_RESTORE = 0.25;

/** Modern vehicle intro year threshold requiring `electronics` spare parts in Republic Mode. */
const MODERN_ELECTRONICS_YEAR = 1985;

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

/**
 * Wave 18 (Republic Mode): compute spare parts (`steel`, `electronics`) and `cash` needed to
 * fully repair vehicle `v` based on its accumulated `v.wear` (0..100).
 *
 * @param {object} v vehicle
 * @returns {{steel:number, electronics:number, cash:number}}
 */
export function computeRepairPartsCost(v) {
  if (!v || typeof v !== 'object') return { steel: 0, electronics: 0, cash: 0 };
  const wear = Math.max(0, Math.min(100, Number.isFinite(v.wear) ? v.wear : 0));
  if (!(wear > 0)) return { steel: 0, electronics: 0, cash: 0 };

  const frac = wear / 100;
  const steel = Math.max(1, Math.ceil(frac * 4));
  const model = v.modelId ? MODEL_BY_ID[v.modelId] : null;
  const needsElectronics = !!(
    v.electric === true ||
    v.autonomous === true ||
    v.traction === 'electric' ||
    v.traction === 'maglev' ||
    v.traction === 'monorail' ||
    (model && (
      model.electric === true ||
      model.autonomous === true ||
      model.traction === 'electric' ||
      model.traction === 'maglev' ||
      model.traction === 'monorail' ||
      (Number.isFinite(model.introYear) && model.introYear >= MODERN_ELECTRONICS_YEAR)
    ))
  );
  const electronics = needsElectronics ? Math.max(1, Math.ceil(frac * 2)) : 0;
  const baseVal = Number.isFinite(v.cost) && v.cost > 0
    ? v.cost
    : (Number.isFinite(v.value) && v.value > 0 ? v.value : 4000);
  const cash = Math.max(50, Math.round(frac * Math.max(400, baseVal * 0.05)));
  return { steel, electronics, cash };
}

/**
 * Wave 18 (Republic Mode): find the nearest completed, staffed `repair_workshop` within
 * `REPAIR_WORKSHOP_RADIUS` (16) Manhattan tiles of `(tx, ty)`. Deterministic tie-break by id/order.
 *
 * @param {object} state game state
 * @param {number} tx depot tile x
 * @param {number} ty depot tile y
 * @returns {object|null} workshop building record or null
 */
export function findWorkshopForDepot(state, tx, ty) {
  if (!state || !Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const useWf = workforceEnabled(state) && !!state.workforce;
  const defaultSpec = SERVICE_BUILDING_BY_ID[REPAIR_WORKSHOP_ID] || null;
  const defaultRadius = defaultSpec && Number.isFinite(defaultSpec.repairRadius)
    ? defaultSpec.repairRadius
    : REPAIR_WORKSHOP_RADIUS;

  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== REPAIR_WORKSHOP_ID) continue;
    const o = originOf(b);
    if (!o) continue;
    const radius = Number.isFinite(b.repairRadius) && b.repairRadius > 0 ? b.repairRadius : defaultRadius;
    const d = manhattan(tx, ty, o.x, o.y);
    if (d > radius) continue;

    if (useWf) {
      const staff = typeof b.staffingRatio === 'number'
        ? b.staffingRatio
        : staffingRatio(state, b.id);
      if (!(staff > 0)) continue;
    }

    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (
      best === null ||
      d < bestDist ||
      (d === bestDist && (id < bestId || (id === bestId && i < bestOrder)))
    ) {
      best = b;
      bestDist = d;
      bestId = id;
      bestOrder = i;
    }
  }

  return best;
}

/** Due for service now (interval elapsed or flagged): the test for a 'service only if needed' depot order. */
export function serviceDueNow(state, v) {
  if (v.serviceDue) return true;
  return !!v.serviceIntervalDays && dayNumber(state.date) - (v.lastServiceDay ?? 0) >= v.serviceIntervalDays;
}

/** Restore reliability after a service (movement.js calls this on arrival at the depot). */
export function servicePerformed(state, v) {
  if (getSetting(state, 'republicMode') === true) {
    const targetRel = v.baseReliability ?? v.reliability;
    const wear = Math.max(0, Math.min(100, Number.isFinite(v.wear) ? v.wear : 0));
    const parts = computeRepairPartsCost(v);
    const workshop = findWorkshopForDepot(state, v.tx, v.ty);
    const st = workshop && workshop.storage && typeof workshop.storage === 'object' ? workshop.storage : null;
    const haveSteel = st && Number.isFinite(st.steel) ? st.steel : 0;
    const haveElec = st && Number.isFinite(st.electronics) ? st.electronics : 0;
    const needsParts = parts.steel > 0 || parts.electronics > 0;
    const hasParts = !needsParts || (!!workshop && haveSteel >= parts.steel && haveElec >= parts.electronics);

    if (hasParts) {
      if (needsParts && st) {
        if (parts.steel > 0) st.steel = Math.max(0, round3(haveSteel - parts.steel));
        if (parts.electronics > 0) st.electronics = Math.max(0, round3(haveElec - parts.electronics));
      }
      if (parts.cash > 0 && !infiniteMoney(state)) {
        const company = companyById(state, v.ownerId ?? null) || state.company;
        if (company) {
          if (company.ledger && company.ledger.current) spend(company, 'running', parts.cash);
          else if (Number.isFinite(company.money)) company.money -= parts.cash;
        }
      }
      v.reliability = targetRel;
      v.wear = 0;
      if (v.lastRepairFieldPatch) delete v.lastRepairFieldPatch;
    } else {
      // Emergency field-patch capped at 25% so saves never deadlock when parts/workshops are absent.
      const relGap = Math.max(0, targetRel - v.reliability);
      v.reliability = Math.min(targetRel, v.reliability + relGap * FIELD_PATCH_MAX_RESTORE);
      v.wear = Math.max(0, round3(wear * (1 - FIELD_PATCH_MAX_RESTORE)));
      v.lastRepairFieldPatch = true;
    }

    v.breakdownTicks = 0;
    v.breakdownPending = false;
    v.timeoutToBreakdown = null; // re-armed by the next daily tick
    v.lastServiceDay = dayNumber(state.date);
    v.services = (v.services || 0) + 1;
    delete v.serviceDue;
    delete v.serviceTrip;
    return;
  }

  v.reliability = v.baseReliability ?? v.reliability;
  v.breakdownTicks = 0;
  v.breakdownPending = false;
  v.timeoutToBreakdown = null; // re-armed by the next daily tick
  v.lastServiceDay = dayNumber(state.date);
  v.services = (v.services || 0) + 1;
  delete v.serviceDue;
  delete v.serviceTrip;
}

/** Default interval for a new vehicle (setting serviceIntervalDays; 0 = off = field absent). */
export function defaultServiceFields(state) {
  const days = getSetting(state, 'serviceIntervalDays') || 0;
  return days > 0 ? { serviceIntervalDays: days, lastServiceDay: dayNumber(state.date) } : {};
}

/** Set a vehicle's interval (0 turns servicing off). Returns the normalised value. */
export function applyServiceInterval(state, v, days) {
  if (!days) {
    delete v.serviceIntervalDays; delete v.lastServiceDay; delete v.serviceDue; delete v.serviceTrip;
    return 0;
  }
  v.serviceIntervalDays = days;
  if (v.lastServiceDay == null) v.lastServiceDay = dayNumber(state.date);
  return days;
}
