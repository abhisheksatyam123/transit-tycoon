/**
 * R11 Fuel and vehicles — vehicles burn fuel taken from fuel depots.
 * Pure and deterministic (no Math.random, no DOM, no UI/renderer imports).
 *
 * Gated by the `fuelSupply` setting. With the setting off nothing is computed, `state.fuelNetwork`
 * is never created and `vehicleFuelRatio()` returns 1, so every game behaves exactly as before.
 *
 * The network is only ACTIVE once at least one completed `fuel_depot` exists (see `fuelActive`):
 * a state with no depot at all (every map today — no building produces or stocks fuel yet) stays
 * completely inert, so turning the setting on cannot gridlock a map that never opted in by
 * building a depot. Once a depot exists, vehicles start with a full `VEHICLE_FUEL_TANK` and run out
 * after `VEHICLE_FUEL_TANK / FUEL_PER_TRIP` days unless the depot is kept stocked.
 *
 * A depot stores fuel in its own `building.storage.fuel` (the same per-building storage the rest of
 * the supply chain uses); `creditDepotFuel` fills it up to `FUEL_DEPOT_CAPACITY`. A vehicle can
 * refuel when the Manhattan distance from the depot origin to its current tile (`v.tx`, `v.ty`) is
 * at most `FUEL_RADIUS`; the nearest such depot with fuel wins (ties by depot id, then array order).
 *
 * `state.fuelNetwork` is created lazily only while the setting is on:
 *   { depots: [{ id, x, y, stored, capacity }],
 *     byVehicle: { [vehicleId]: { tank, depotId, inRange } },
 *     lastBurnTick: number|null, burned: number }
 * `depots` is a plain snapshot (no object references) so the state stays JSON-serializable.
 */
import {
  FUEL_BUILDING_BY_ID,
  FUEL_DEPOT_CAPACITY,
  FUEL_PER_TRIP,
  FUEL_RADIUS,
  VEHICLE_FUEL_TANK,
} from '../config/fuelBuildings.js';
import { TICKS_PER_DAY } from './constants.js';
import { getSetting } from './settings.js';

/** True when the fuel supply is enabled for this state (mirrors waterEnabled/powerGridEnabled). */
export function fuelEnabled(state) {
  return !!getSetting(state, 'fuelSupply');
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function originOf(building) {
  if (!building) return null;
  const x = typeof building.originX === 'number' ? building.originX : (typeof building.x === 'number' ? building.x : null);
  const y = typeof building.originY === 'number' ? building.originY : (typeof building.y === 'number' ? building.y : null);
  return x === null || y === null ? null : { x, y };
}

/** Vehicle's current tile (movement.js keeps `tx`/`ty` up to date). */
function vehiclePos(v) {
  if (!v || typeof v.tx !== 'number' || typeof v.ty !== 'number') return null;
  return { x: v.tx, y: v.ty };
}

/** Capacity of a depot: its spec `storageCap` (FUEL_DEPOT_CAPACITY) or the constant. */
function capacityOf(spec) {
  const c = spec && spec.storageCap;
  return Number.isFinite(c) && c > 0 ? c : FUEL_DEPOT_CAPACITY;
}

/** Fuel units a depot currently holds (0 without storage; never more than its capacity). */
function storedFuel(building) {
  const storage = building && building.storage;
  if (!storage || typeof storage !== 'object') return 0;
  const qty = storage.fuel;
  if (typeof qty !== 'number' || !(qty > 0)) return 0;
  return Math.min(qty, capacityOf(FUEL_BUILDING_BY_ID[building.buildingId]));
}

/**
 * Completed fuel depots in ascending (id, array index) order.
 * @returns {{b:object, spec:object, x:number, y:number, id:number, order:number}[]}
 */
function depotEntries(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = FUEL_BUILDING_BY_ID[b.buildingId];
    if (!spec) continue;
    const o = originOf(b);
    if (!o) continue;
    out.push({ b, spec, x: o.x, y: o.y, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
  }
  out.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return out;
}

/** Nearest depot entry within `FUEL_RADIUS` of (x, y); ties by id then order. */
function nearestDepot(depots, x, y) {
  let best = null;
  let bestIndex = -1;
  let bestDist = Infinity;
  for (let i = 0; i < depots.length; i++) {
    const d = depots[i];
    const dist = Math.abs(d.x - x) + Math.abs(d.y - y);
    if (dist > FUEL_RADIUS) continue;
    if (
      best === null ||
      dist < bestDist ||
      (dist === bestDist && (d.id < best.id || (d.id === best.id && d.order < best.order)))
    ) {
      best = d;
      bestIndex = i;
      bestDist = dist;
    }
  }
  return bestIndex >= 0 ? { depot: best, index: bestIndex, distance: bestDist } : null;
}

/** True when the fuel network is in force: setting on AND at least one completed depot. */
export function fuelActive(state) {
  if (!fuelEnabled(state)) return false;
  const fn = state && state.fuelNetwork;
  if (fn && Array.isArray(fn.depots)) return fn.depots.length > 0;
  return depotEntries(state).length > 0;
}

/** Tank of a vehicle (full when it has no record yet; clamped to the tank size). */
export function vehicleFuel(state, vehicleId) {
  const fn = state && state.fuelNetwork;
  const entry = fn && fn.byVehicle ? fn.byVehicle[vehicleId] : null;
  const tank = entry ? entry.tank : null;
  return Number.isFinite(tank) ? clamp(tank, 0, VEHICLE_FUEL_TANK) : VEHICLE_FUEL_TANK;
}

/** The state's fuel network, recomputed on first use while the setting is on. */
function networkOf(state) {
  if (!state || !fuelEnabled(state)) return null;
  const fn = state.fuelNetwork;
  if (fn && typeof fn === 'object' && Array.isArray(fn.depots) && fn.byVehicle) return fn;
  return recomputeFuelNetwork(state);
}

/**
 * Recompute `state.fuelNetwork` from the current depots and vehicles.
 * Tanks are carried over from the previous record (a new vehicle starts full).
 * No-op returning null when the setting is off or `state` is missing.
 *
 * @param {object} state game state
 * @returns {object|null} the new `state.fuelNetwork` record
 */
export function recomputeFuelNetwork(state) {
  if (!state || !fuelEnabled(state)) return null;

  const prev = state.fuelNetwork && typeof state.fuelNetwork === 'object' ? state.fuelNetwork : null;
  const entries = depotEntries(state);
  const depots = entries.map((d) => ({
    id: d.id,
    x: d.x,
    y: d.y,
    stored: storedFuel(d.b),
    capacity: capacityOf(d.spec),
  }));

  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  const byVehicle = {};
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.id == null) continue;
    const pos = vehiclePos(v);
    const hit = pos ? nearestDepot(entries, pos.x, pos.y) : null;
    byVehicle[v.id] = {
      tank: vehicleFuel(state, v.id),
      depotId: hit ? hit.depot.id : null,
      inRange: !!hit,
    };
  }

  state.fuelNetwork = {
    depots,
    byVehicle,
    lastBurnTick: prev && Number.isFinite(prev.lastBurnTick) ? prev.lastBurnTick : null,
    burned: prev && Number.isFinite(prev.burned) ? prev.burned : 0,
  };
  return state.fuelNetwork;
}

/**
 * Fuel ratio of a vehicle, 0..1 (tank / VEHICLE_FUEL_TANK).
 * 1 when the setting is off or the network is inert (no depot), 0 when the tank is empty.
 *
 * @param {object} state game state
 * @param {number} vehicleId vehicle id
 * @returns {number} 0..1
 */
export function vehicleFuelRatio(state, vehicleId) {
  if (!fuelEnabled(state)) return 1;
  const fn = networkOf(state);
  if (!fn || fn.depots.length === 0) return 1;
  return clamp(vehicleFuel(state, vehicleId) / VEHICLE_FUEL_TANK, 0, 1);
}

/**
 * Burn up to `amount` fuel from a vehicle's tank; returns the units actually burned
 * (0 when the tank is already empty, so an idle vehicle never accumulates a debt).
 */
export function consumeFuel(state, vehicleId, amount) {
  const burn = Number(amount);
  if (!Number.isFinite(burn) || burn <= 0) return 0;
  const fn = networkOf(state);
  if (!fn) return 0;
  const entry = fn.byVehicle[vehicleId] || (fn.byVehicle[vehicleId] = { tank: VEHICLE_FUEL_TANK, depotId: null, inRange: false });
  const tank = vehicleFuel(state, vehicleId);
  const spent = Math.min(tank, burn);
  entry.tank = tank - spent;
  return spent;
}

/**
 * Fill a vehicle's tank from the nearest depot in range that still holds fuel.
 * Never over-draws a depot (its storage stops at 0).
 *
 * @returns {number} fuel units actually taken
 */
export function refuelVehicle(state, vehicleId) {
  if (!fuelEnabled(state)) return 0;
  const fn = networkOf(state);
  if (!fn || fn.depots.length === 0) return 0;
  const tank = vehicleFuel(state, vehicleId);
  const want = VEHICLE_FUEL_TANK - tank;
  if (!(want > 0)) return 0;

  // Prefer the depot indexed for the vehicle, but re-derive it when the vehicle moved since the
  // last recompute (refuelVehicle is also called directly by tests/UI).
  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  let target = null;
  for (let i = 0; i < vehicles.length; i++) {
    if (vehicles[i] && vehicles[i].id === vehicleId) { target = vehicles[i]; break; }
  }
  const pos = vehiclePos(target);
  const entries = depotEntries(state);
  const hit = pos ? nearestDepot(entries, pos.x, pos.y) : null;
  if (!hit) return 0;

  const building = hit.depot.b;
  const avail = storedFuel(building);
  if (!(avail > 0)) return 0;
  const taken = Math.min(want, avail);
  building.storage.fuel = avail - taken;

  const entry = fn.byVehicle[vehicleId] ||
    (fn.byVehicle[vehicleId] = { tank: VEHICLE_FUEL_TANK, depotId: null, inRange: false });
  entry.tank = tank + taken;
  entry.depotId = hit.depot.id;
  entry.inRange = true;
  return taken;
}

/**
 * Add up to `qty` fuel to a depot's storage, capped at its capacity.
 * The delivery target for the freight bridge (a depot has no recipe, so it is not a recipe consumer).
 *
 * @returns {number} units actually stored
 */
export function creditDepotFuel(state, building, qty) {
  const add = Number(qty);
  if (!building || !Number.isFinite(add) || add <= 0) return 0;
  const spec = FUEL_BUILDING_BY_ID[building.buildingId];
  if (!spec) return 0;
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  const prev = storedFuel(building);
  const next = Math.min(capacityOf(spec), prev + add);
  building.storage.fuel = next;
  return next - prev;
}

/**
 * Advance fuel one game day: recompute the network, burn `FUEL_PER_TRIP` from every vehicle that is
 * driving (`state === 'running'`), then top up every in-range vehicle from the depots.
 * Runs at most once per `TICKS_PER_DAY` (safe to call every tick); `opts.force` bypasses the gate
 * for tests.
 *
 * Bookkeeping only, O(vehicles + depots), deterministic (array order, integer arithmetic).
 *
 * @param {object} state game state
 * @param {{force?:boolean}|null} [opts]
 * @returns {{ran:boolean, burned:number, refuelled:number, empty:number}}
 */
export function tickFuel(state, opts = null) {
  const off = { ran: false, burned: 0, refuelled: 0, empty: 0 };
  if (!state || !fuelEnabled(state)) return off;
  const force = !!(opts && opts.force);
  const tick = typeof state.tick === 'number' ? state.tick : 0;
  const prev = state.fuelNetwork;
  if (!force && prev && Number.isFinite(prev.lastBurnTick) && tick - prev.lastBurnTick < TICKS_PER_DAY) {
    return off;
  }

  const fn = recomputeFuelNetwork(state);
  // No depot = the network is inert: no burning, no tanks, no cost beyond this once-a-day scan.
  if (fn.depots.length === 0) {
    fn.lastBurnTick = tick;
    return { ran: true, burned: 0, refuelled: 0, empty: 0 };
  }
  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  let burned = 0;

  // Burn only while a vehicle would otherwise move: a vehicle parked/loading/depot waits for free.
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.id == null || v.state !== 'running') continue;
    const spent = consumeFuel(state, v.id, FUEL_PER_TRIP);
    burned += spent;
  }

  // Refuel after the burn so a vehicle that used its last unit today is topped up again: only an
  // EMPTY, undelivered depot strands it.
  let refuelled = 0;
  let empty = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.id == null) continue;
    if (vehicleFuel(state, v.id) <= 0) empty++;
    const entry = fn.byVehicle[v.id];
    if (!entry || !entry.inRange) continue; // no depot in range: nothing to draw
    refuelled += refuelVehicle(state, v.id);
  }

  fn.lastBurnTick = tick;
  fn.burned += burned;
  return { ran: true, burned, refuelled, empty };
}
