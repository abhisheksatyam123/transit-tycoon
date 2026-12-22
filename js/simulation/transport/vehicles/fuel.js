/**
 * R11 Fuel and vehicles — vehicles burn fuel taken from fuel depots & gas stations.
 * Pure and deterministic (no Math.random, no DOM, no UI/renderer imports).
 *
 * Gated by the `fuelSupply` setting. With the setting off nothing is computed, `state.fuelNetwork`
 * is never created and `vehicleFuelRatio()` returns 1, so every game behaves exactly as before.
 *
 * In Classic mode (`republicMode: false`), the network is only ACTIVE once at least one completed
 * refuel station (`fuel_depot` or `gas_station`) exists (see `fuelActive`): a state with no depot
 * stays completely inert so turning the setting on cannot gridlock a map that never opted in.
 * Under `republicMode`, liquid-fuel vehicles always burn fuel from Day 1 (even with 0 depots),
 * electric/non-liquid vehicles remain 100% exempt via `vehicleUsesLiquidFuel()`, and vehicles refuel
 * on adjacent road tiles (`REPUBLIC_STATION_REFUEL_RADIUS = 1`) of a stocked `gas_station` /
 * `fuel_depot` OR within `REPUBLIC_CUSTOMS_REFUEL_RADIUS = 6` of an active border `customs_house`.
 *
 * Wave 18: road vehicles with fuel ratio <= `LOW_FUEL_DETOUR_RATIO` (0.25) in Republic Mode detour
 * to the nearest reachable stocked `gas_station` / `fuel_depot` / `customs_house` via
 * `needsFuelDetour` and `findNearestRefuelGoals`.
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
} from '../../../config/city/fuelBuildings.js';
import { CUSTOMS_HOUSE_ID, CUSTOMS_BUILDING_BY_ID } from '../../../config/city/customsBuildings.js';
import { SUPPLY_RESOURCE_BY_ID } from '../../../config/industry/supplyChain.js';
import { MODEL_BY_ID } from '../../../config/transport/vehicles.js';
import { DIRS, TICKS_PER_DAY } from '../../core/constants.js';
import { getSetting, infiniteMoney } from '../../core/settings.js';
import { customsEnabled, customsBlocForTile, getEffectiveCustomsPrice } from '../../company/customs.js';
import { companyById } from '../../core/owner.js';
import { getTile, inBounds } from '../../world/map.js';

/** Border customs refueling proximity (Manhattan tiles) in Republic Mode. */
export const REPUBLIC_CUSTOMS_REFUEL_RADIUS = 6;

/** Physical gas station / fuel depot refueling proximity (adjacent road tile) in Republic Mode. */
export const REPUBLIC_STATION_REFUEL_RADIUS = 1;

/** Backwards-compatible alias for Republic border refueling radius. */
export const REPUBLIC_FUEL_RADIUS = REPUBLIC_CUSTOMS_REFUEL_RADIUS;

/** Fuel ratio threshold at or below which road vehicles detour to the nearest refuel station in Republic Mode. */
export const LOW_FUEL_DETOUR_RATIO = 0.25;

/** Propulsion / traction modes that do not burn liquid fuel (electric, rail-catenary, maglev, monorail, trolleybus, hydrogen, horse). */
const NON_LIQUID_TRACTIONS = new Set(['electric', 'monorail', 'maglev', 'trolleybus', 'hydrogen', 'horse']);

/**
 * Specific modern/electric model IDs whose config entries omit an explicit `traction` field
 * (electric locomotives/EMUs, maglev, electric/hydrogen buses, electric urban vans).
 */
const NON_LIQUID_MODEL_IDS = new Set([
  'eng_metro_emu',
  'eng_shinkansen',
  'eng_heavy_freight',
  'eng_maglev_x',
  'bus_lowfloor_ev',
  'bus_hydrogen',
  'trk_ev_courier',
  'bus_robo_pod',
  'trk_robo_hauler',
  'eng_ai_maglev',
  'air_cargo_drone',
  'air_evtol_taxi',
]);

function modelUsesLiquidFuel(model, modelId) {
  if (model) {
    if (model.electric === true || model.autonomous === true) return false;
    if (model.traction && NON_LIQUID_TRACTIONS.has(model.traction)) return false;
    if (model.railType === 2 || model.railType === 3) return false;
    if (model.kind === 'tram' || model.kind === 'trolleybus' || model.kind === 'metro') return false;
    if (NON_LIQUID_MODEL_IDS.has(model.id)) return false;
    return true;
  }
  if (typeof modelId === 'string') {
    if (NON_LIQUID_MODEL_IDS.has(modelId)) return false;
    if (/^(tram_|trolley|metro_)|(_ev$|_electric$|_maglev|_mono)/i.test(modelId)) return false;
  }
  return true;
}

/**
 * True when a vehicle burns liquid fuel (diesel, steam, petrol, avgas, bunker fuel).
 * Returns false for electric locomotives, metro EMUs, monorail, maglev, trams, trolleybuses,
 * electric buses/vans, and hydrogen fuel-cell buses — they consume 0 liquid fuel and never
 * stall or seek a `fuel_depot`. Synthetic vehicles without a modelId default to true.
 */
export function vehicleUsesLiquidFuel(vehicle) {
  if (!vehicle || typeof vehicle !== 'object') return true;
  if (vehicle.electric === true || vehicle.autonomous === true) return false;
  if (vehicle.traction && NON_LIQUID_TRACTIONS.has(vehicle.traction)) return false;
  if (vehicle.roadType === 'tram' || vehicle.roadType === 'trolleybus') return false;
  if (
    vehicle.kind === 'tram' ||
    vehicle.kind === 'trolleybus' ||
    vehicle.kind === 'metro' ||
    vehicle.kind === 'monorail' ||
    vehicle.kind === 'maglev'
  ) {
    return false;
  }
  const leadModel = vehicle.modelId ? MODEL_BY_ID[vehicle.modelId] : null;
  if (Array.isArray(vehicle.engines) && vehicle.engines.length > 0) {
    if (modelUsesLiquidFuel(leadModel, vehicle.modelId)) return true;
    for (let i = 0; i < vehicle.engines.length; i++) {
      const id = vehicle.engines[i];
      if (modelUsesLiquidFuel(MODEL_BY_ID[id], id)) return true;
    }
    return false;
  }
  return modelUsesLiquidFuel(leadModel, vehicle.modelId);
}

/** Find a vehicle record in `state.vehicles` by id, or null. */
function findVehicle(state, vehicleId) {
  const vehicles = Array.isArray(state && state.vehicles) ? state.vehicles : [];
  for (let i = 0; i < vehicles.length; i++) {
    if (vehicles[i] && vehicles[i].id === vehicleId) return vehicles[i];
  }
  return null;
}

/** True when the fuel supply is enabled for this state (mirrors waterEnabled/powerGridEnabled). */
export function fuelEnabled(state) {
  return !!getSetting(state, 'fuelSupply');
}

function isRepublicMode(state) {
  return !!getSetting(state, 'republicMode');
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
 * Completed refuel stations (`gas_station` and `fuel_depot`, excluding `fuel_refinery`)
 * in ascending (id, array index) order.
 * @returns {{b:object, spec:object, x:number, y:number, id:number, order:number}[]}
 */
function depotEntries(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3) continue;
    const spec = FUEL_BUILDING_BY_ID[b.buildingId];
    if (!spec || spec.refuelStation !== true) continue;
    const o = originOf(b);
    if (!o) continue;
    out.push({ b, spec, x: o.x, y: o.y, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
  }
  out.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return out;
}

/**
 * Completed active border `customs_house` buildings in ascending (id, array index) order.
 * Used as refueling points in Republic Mode.
 */
function customsRefuelEntries(state) {
  const buildings = Array.isArray(state && state.cityBuildings) ? state.cityBuildings : [];
  const customsSpec = CUSTOMS_BUILDING_BY_ID[CUSTOMS_HOUSE_ID] || null;
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== CUSTOMS_HOUSE_ID) continue;
    const o = originOf(b);
    if (!o) continue;
    out.push({
      b,
      spec: customsSpec,
      x: o.x,
      y: o.y,
      id: typeof b.id === 'number' ? b.id : Infinity,
      order: i,
      isCustoms: true,
    });
  }
  out.sort((a, b) => (a.id - b.id) || (a.order - b.order));
  return out;
}

/** Manhattan distance from (x, y) to the nearest footprint tile of a building entry. */
function distanceToEntryFootprint(entry, x, y) {
  const b = entry && entry.b;
  if (b && Array.isArray(b.tiles) && b.tiles.length > 0) {
    let minD = Infinity;
    for (let i = 0; i < b.tiles.length; i++) {
      const t = b.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      const d = Math.abs(t.x - x) + Math.abs(t.y - y);
      if (d < minD) minD = d;
    }
    if (Number.isFinite(minD)) return minD;
  }
  const hasExplicitW = b && typeof b.w === 'number' && b.w > 0;
  const hasExplicitH = b && typeof b.h === 'number' && b.h > 0;
  let w = hasExplicitW ? b.w : (entry.spec && entry.spec.w > 0 ? entry.spec.w : 1);
  let h = hasExplicitH ? b.h : (entry.spec && entry.spec.h > 0 ? entry.spec.h : 1);
  if (!hasExplicitW && !hasExplicitH && b && (b.rotation === 1 || b.rotation === 3)) {
    const tmp = w;
    w = h;
    h = tmp;
  }
  const xMax = entry.x + Math.max(1, w) - 1;
  const yMax = entry.y + Math.max(1, h) - 1;
  const dx = x < entry.x ? entry.x - x : (x > xMax ? x - xMax : 0);
  const dy = y < entry.y ? entry.y - y : (y > yMax ? y - yMax : 0);
  return dx + dy;
}

/** Footprint tiles of a building entry. */
function footprintTilesOfEntry(entry) {
  const b = entry && entry.b;
  if (b && Array.isArray(b.tiles) && b.tiles.length > 0) return b.tiles;
  const hasExplicitW = b && typeof b.w === 'number' && b.w > 0;
  const hasExplicitH = b && typeof b.h === 'number' && b.h > 0;
  let w = hasExplicitW ? b.w : (entry.spec && entry.spec.w > 0 ? entry.spec.w : 1);
  let h = hasExplicitH ? b.h : (entry.spec && entry.spec.h > 0 ? entry.spec.h : 1);
  if (!hasExplicitW && !hasExplicitH && b && (b.rotation === 1 || b.rotation === 3)) {
    const tmp = w;
    w = h;
    h = tmp;
  }
  const tiles = [];
  for (let dy = 0; dy < Math.max(1, h); dy++) {
    for (let dx = 0; dx < Math.max(1, w); dx++) {
      tiles.push({ x: entry.x + dx, y: entry.y + dy });
    }
  }
  return tiles;
}

/**
 * Nearest eligible refueling point within its allowed radius of (x, y); ties by id then order.
 * In Republic Mode: stations (`gas_station`/`fuel_depot`) require adjacent road tiles
 * (`REPUBLIC_STATION_REFUEL_RADIUS = 1`) while border `customs_house` keeps
 * `REPUBLIC_CUSTOMS_REFUEL_RADIUS = 6`.
 */
function nearestDepot(depots, x, y, republic = false) {
  let best = null;
  let bestIndex = -1;
  let bestDist = Infinity;
  for (let i = 0; i < depots.length; i++) {
    const d = depots[i];
    const dist = distanceToEntryFootprint(d, x, y);
    const maxRadius = republic
      ? (d.isCustoms ? REPUBLIC_CUSTOMS_REFUEL_RADIUS : REPUBLIC_STATION_REFUEL_RADIUS)
      : FUEL_RADIUS;
    if (dist > maxRadius) continue;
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

/** True when the fuel network is in force: setting on AND (republicMode OR at least one completed depot). */
export function fuelActive(state) {
  if (!fuelEnabled(state)) return false;
  if (isRepublicMode(state)) return true;
  const fn = state && state.fuelNetwork;
  if (fn && Array.isArray(fn.depots)) return fn.depots.length > 0;
  return depotEntries(state).length > 0;
}

/** Tank of a vehicle (full when it has no record yet or does not use liquid fuel; clamped to the tank size). */
export function vehicleFuel(state, vehicleId) {
  const v = findVehicle(state, vehicleId);
  if (v && !vehicleUsesLiquidFuel(v)) return VEHICLE_FUEL_TANK;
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

  const republic = isRepublicMode(state);
  const prev = state.fuelNetwork && typeof state.fuelNetwork === 'object' ? state.fuelNetwork : null;
  const entries = depotEntries(state);
  const depots = entries.map((d) => ({
    id: d.id,
    x: d.x,
    y: d.y,
    stored: storedFuel(d.b),
    capacity: capacityOf(d.spec),
  }));
  const refuelPoints = republic ? [...entries, ...customsRefuelEntries(state)] : entries;

  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  const byVehicle = {};
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.id == null || !vehicleUsesLiquidFuel(v)) continue;
    const pos = vehiclePos(v);
    const hit = pos ? nearestDepot(refuelPoints, pos.x, pos.y, republic) : null;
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
 * 1 when the setting is off or (in Classic mode) the network is inert (no depot), 0 when the tank is empty.
 *
 * @param {object} state game state
 * @param {number} vehicleId vehicle id
 * @returns {number} 0..1
 */
export function vehicleFuelRatio(state, vehicleId) {
  if (!fuelEnabled(state)) return 1;
  const v = findVehicle(state, vehicleId);
  if (v && !vehicleUsesLiquidFuel(v)) return 1;
  const fn = networkOf(state);
  if (!fn) return 1;
  if (!isRepublicMode(state) && fn.depots.length === 0) return 1;
  return clamp(vehicleFuel(state, vehicleId) / VEHICLE_FUEL_TANK, 0, 1);
}

/**
 * Wave 18 (Republic Mode): true when a road vehicle burning liquid fuel should detour to the
 * nearest reachable refuel point (`gas_station`, `fuel_depot`, or border `customs_house`).
 * Always false in Classic Mode.
 *
 * @param {object} state game state
 * @param {object} v vehicle
 * @returns {boolean}
 */
export function needsFuelDetour(state, v) {
  if (!state || !v || v.kind !== 'road') return false;
  if (!fuelEnabled(state) || !isRepublicMode(state)) return false;
  if (!vehicleUsesLiquidFuel(v)) return false;
  if (v.goingToDepot != null) return false;
  return vehicleFuelRatio(state, v.id) <= LOW_FUEL_DETOUR_RATIO;
}

/**
 * Wave 18 (Republic Mode): road goal tiles adjacent to stocked `gas_station` / `fuel_depot`
 * buildings and active border `customs_house` buildings, sorted deterministically by Manhattan
 * distance from vehicle `v`.
 *
 * @param {object} state game state
 * @param {object} v vehicle
 * @returns {{x:number, y:number}[]}
 */
export function findNearestRefuelGoals(state, v) {
  if (!state || !v || !state.map || !state.map.tiles) return [];
  if (!fuelEnabled(state) || !isRepublicMode(state)) return [];
  const map = state.map;
  const vx = typeof v.tx === 'number' ? v.tx : 0;
  const vy = typeof v.ty === 'number' ? v.ty : 0;

  const stockedStations = depotEntries(state).filter((d) => storedFuel(d.b) > 0);
  const customs = customsRefuelEntries(state);
  const sources = [...stockedStations, ...customs];
  if (!sources.length) return [];

  const seen = new Set();
  const goals = [];
  const addGoalIfRoad = (x, y) => {
    if (!inBounds(map, x, y)) return;
    const key = y * map.width + x;
    if (seen.has(key)) return;
    const t = getTile(map, x, y);
    if (!t || !(t.road > 0)) return;
    seen.add(key);
    goals.push({ x, y, d: Math.abs(x - vx) + Math.abs(y - vy) });
  };

  for (let i = 0; i < sources.length; i++) {
    const fp = footprintTilesOfEntry(sources[i]);
    for (let j = 0; j < fp.length; j++) {
      const { x, y } = fp[j];
      addGoalIfRoad(x, y);
      for (let di = 0; di < DIRS.length; di++) {
        addGoalIfRoad(x + DIRS[di].dx, y + DIRS[di].dy);
      }
    }
  }

  goals.sort((a, b) => (a.d - b.d) || (a.y - b.y) || (a.x - b.x));
  return goals.map(({ x, y }) => ({ x, y }));
}

/**
 * Burn up to `amount` fuel from a vehicle's tank; returns the units actually burned
 * (0 when the tank is already empty, so an idle vehicle never accumulates a debt).
 */
export function consumeFuel(state, vehicleId, amount) {
  const burn = Number(amount);
  if (!Number.isFinite(burn) || burn <= 0) return 0;
  const v = findVehicle(state, vehicleId);
  if (v && !vehicleUsesLiquidFuel(v)) return 0;
  const fn = networkOf(state);
  if (!fn) return 0;
  const entry = fn.byVehicle[vehicleId] || (fn.byVehicle[vehicleId] = { tank: VEHICLE_FUEL_TANK, depotId: null, inRange: false });
  const tank = vehicleFuel(state, vehicleId);
  const spent = Math.min(tank, burn);
  entry.tank = tank - spent;
  return spent;
}

/** Resolve the customs bloc ('east' | 'west') for a border `customs_house` entry. */
function resolveCustomsBloc(state, entry) {
  const b = entry && entry.b;
  if (b && (b.customsBloc === 'east' || b.customsBloc === 'west')) return b.customsBloc;
  if (state && state.map && entry) {
    const inferred = customsBlocForTile(state.map, entry.x, entry.y);
    if (inferred === 'east' || inferred === 'west') return inferred;
  }
  return 'east';
}

/** Unit import price for `fuel` at a customs bloc, falling back to `SUPPLY_RESOURCE_BY_ID.fuel.unitValue`. */
function customsFuelUnitPrice(state, bloc) {
  if (customsEnabled(state)) {
    const live = getEffectiveCustomsPrice(state, 'fuel', 'import', bloc);
    if (Number.isFinite(live) && live > 0) return live;
  }
  const spec = SUPPLY_RESOURCE_BY_ID.fuel;
  return spec && Number.isFinite(spec.unitValue) && spec.unitValue > 0 ? spec.unitValue : 80;
}

/**
 * Charge the vehicle's owner/company for fuel dispensed at a border `customs_house` in Republic Mode.
 * Eastern customs charges local currency (`company.money`); Western customs charges hard currency
 * (`state.customs.hardCurrency`). Refuses refuel (returns 0) when insufficient funds exist in that currency.
 *
 * @returns {number} fuel units actually paid for and dispensed
 */
function chargeCustomsFuel(state, target, customsEntry, want) {
  if (!(want > 0)) return 0;
  if (infiniteMoney(state)) return want;
  const bloc = resolveCustomsBloc(state, customsEntry);
  const unitPrice = customsFuelUnitPrice(state, bloc);
  if (!(unitPrice > 0)) return want;
  const fullCost = Math.round(want * unitPrice);

  let taken = 0;
  let cost = 0;

  if (bloc === 'west') {
    const rec = state && state.customs && typeof state.customs === 'object' ? state.customs : null;
    const hardAvail = rec && Number.isFinite(rec.hardCurrency) ? Math.max(0, rec.hardCurrency) : 0;
    if (hardAvail >= fullCost) {
      taken = want;
      cost = fullCost;
    } else {
      const affordable = Math.floor(hardAvail / unitPrice);
      if (affordable <= 0) return 0;
      taken = Math.min(want, affordable);
      cost = Math.round(taken * unitPrice);
    }
    if (cost > hardAvail || !(taken > 0)) return 0;
    rec.hardCurrency = hardAvail - cost;
    if (rec.imports && typeof rec.imports === 'object') rec.imports.fuel = (rec.imports.fuel || 0) + taken;
    if (rec.monthImports && typeof rec.monthImports === 'object') rec.monthImports.fuel = (rec.monthImports.fuel || 0) + taken;
    if (Number.isFinite(rec.monthImportCost)) rec.monthImportCost += cost;
    if (Number.isFinite(rec.monthImportHard)) rec.monthImportHard += cost;
    if (rec.byBloc && rec.byBloc.west) {
      if (rec.byBloc.west.imports) rec.byBloc.west.imports.fuel = (rec.byBloc.west.imports.fuel || 0) + taken;
      if (Number.isFinite(rec.byBloc.west.importCost)) rec.byBloc.west.importCost += cost;
    }
  } else {
    const ownerId = target && target.ownerId != null ? target.ownerId : null;
    const company = companyById(state, ownerId) || state.company;
    const localAvail = company && Number.isFinite(company.money) ? Math.max(0, company.money) : 0;
    if (localAvail >= fullCost) {
      taken = want;
      cost = fullCost;
    } else {
      const affordable = Math.floor(localAvail / unitPrice);
      if (affordable <= 0) return 0;
      taken = Math.min(want, affordable);
      cost = Math.round(taken * unitPrice);
    }
    if (cost > localAvail || !(taken > 0)) return 0;
    company.money -= cost;
    const rec = state && state.customs && typeof state.customs === 'object' ? state.customs : null;
    if (rec) {
      if (rec.imports && typeof rec.imports === 'object') rec.imports.fuel = (rec.imports.fuel || 0) + taken;
      if (rec.monthImports && typeof rec.monthImports === 'object') rec.monthImports.fuel = (rec.monthImports.fuel || 0) + taken;
      if (Number.isFinite(rec.monthImportCost)) rec.monthImportCost += cost;
      if (rec.byBloc && rec.byBloc.east) {
        if (rec.byBloc.east.imports) rec.byBloc.east.imports.fuel = (rec.byBloc.east.imports.fuel || 0) + taken;
        if (Number.isFinite(rec.byBloc.east.importCost)) rec.byBloc.east.importCost += cost;
      }
    }
  }

  return taken;
}

/**
 * Refuel a liquid-fuel vehicle immediately if `(tx, ty)` (or the vehicle's current tile)
 * is within refueling range of a stocked `gas_station` / `fuel_depot` or active border `customs_house`.
 * Safe to invoke on station arrival/load/unload (`simulation/transport/orders/orders.js`), fuel detour arrival (`movement.js`),
 * as well as daily `tickFuel`.
 *
 * @param {object} state game state
 * @param {object|number|string} vehicle vehicle record or vehicle id
 * @param {number} [tx] reference tile x (defaults to vehicle.tx)
 * @param {number} [ty] reference tile y (defaults to vehicle.ty)
 * @returns {number} fuel units actually taken
 */
export function refuelVehicleNearTile(state, vehicle, tx, ty) {
  if (!state || !fuelEnabled(state)) return 0;
  const isObj = vehicle && typeof vehicle === 'object';
  const vehicleId = isObj ? vehicle.id : vehicle;
  if (vehicleId == null) return 0;
  const target = isObj ? vehicle : findVehicle(state, vehicleId);
  if (target && !vehicleUsesLiquidFuel(target)) return 0;
  const republic = isRepublicMode(state);
  const fn = networkOf(state);
  if (!fn) return 0;
  if (!republic && fn.depots.length === 0) return 0;
  const tank = vehicleFuel(state, vehicleId);
  const want = VEHICLE_FUEL_TANK - tank;
  if (!(want > 0)) return 0;

  let px = typeof tx === 'number' && Number.isFinite(tx) ? tx : null;
  let py = typeof ty === 'number' && Number.isFinite(ty) ? ty : null;
  if (px === null || py === null) {
    const pos = vehiclePos(target);
    if (!pos) return 0;
    px = pos.x;
    py = pos.y;
  }

  let hit;
  if (republic) {
    const stockedDepots = depotEntries(state).filter((d) => storedFuel(d.b) > 0);
    const refuelPoints = [...stockedDepots, ...customsRefuelEntries(state)];
    hit = nearestDepot(refuelPoints, px, py, true);
  } else {
    const entries = depotEntries(state);
    hit = nearestDepot(entries, px, py, false);
  }
  if (!hit) return 0;

  let taken;
  if (hit.depot.isCustoms) {
    taken = republic ? chargeCustomsFuel(state, target, hit.depot, want) : want;
    if (!(taken > 0)) return 0;
  } else {
    const building = hit.depot.b;
    const avail = storedFuel(building);
    if (!(avail > 0)) return 0;
    taken = Math.min(want, avail);
    building.storage.fuel = avail - taken;
    if (Array.isArray(fn.depots)) {
      const depotRec = fn.depots.find((d) => d && d.id === hit.depot.id);
      if (depotRec) depotRec.stored = building.storage.fuel;
    }
  }

  const entry = fn.byVehicle[vehicleId] ||
    (fn.byVehicle[vehicleId] = { tank: VEHICLE_FUEL_TANK, depotId: null, inRange: false });
  entry.tank = tank + taken;
  entry.depotId = hit.depot.id;
  entry.inRange = true;
  return taken;
}

export function refuelVehicle(state, vehicleId) {
  if (!fuelEnabled(state)) return 0;
  const target = findVehicle(state, vehicleId);
  if (!target) return 0;
  return refuelVehicleNearTile(state, target, target.tx, target.ty);
}

/**
 * Add up to `qty` fuel to a depot or gas station's storage, capped at its capacity.
 * The delivery target for the freight bridge (a depot has no recipe, so it is not a recipe consumer).
 *
 * @returns {number} units actually stored
 */
export function creditDepotFuel(state, building, qty) {
  const add = Number(qty);
  if (!building || !Number.isFinite(add) || add <= 0) return 0;
  const spec = FUEL_BUILDING_BY_ID[building.buildingId];
  if (!spec || spec.refuelStation !== true) return 0;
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

  const republic = isRepublicMode(state);
  const fn = recomputeFuelNetwork(state);
  // In Classic mode, no depot = inert network (no burning, no tanks).
  // In Republic mode, liquid-fuel vehicles always burn fuel from Day 1.
  if (!republic && fn.depots.length === 0) {
    fn.lastBurnTick = tick;
    return { ran: true, burned: 0, refuelled: 0, empty: 0 };
  }
  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  let burned = 0;

  // Burn only while a liquid-fuel vehicle would otherwise move: electric vehicles and parked/loading/depot vehicles wait for free.
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.id == null || v.state !== 'running' || !vehicleUsesLiquidFuel(v)) continue;
    const spent = consumeFuel(state, v.id, FUEL_PER_TRIP);
    burned += spent;
  }

  // Refuel after the burn so a vehicle that used its last unit today is topped up again: only an
  // EMPTY, undelivered depot (or out-of-range border customs house) strands it.
  let refuelled = 0;
  let empty = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.id == null || !vehicleUsesLiquidFuel(v)) continue;
    const entry = fn.byVehicle[v.id];
    if (entry && entry.inRange) {
      refuelled += refuelVehicle(state, v.id);
    }
    if (vehicleFuel(state, v.id) <= 0) empty++;
  }

  fn.lastBurnTick = tick;
  fn.burned += burned;
  return { ran: true, burned, refuelled, empty };
}
