/**
 * Refit rules shared by the depot refit (cmdVehicle.refitVehicle) and refit depot orders (movement.js
 * depotOrderVisit). OpenTTD refit, simplified: the vehicle must be empty and carry one cargo.
 * `partialRefit` (opt-in, default off) lifts the empty-only rule for the player command and refit depot orders:
 * OpenTTD vehicle_cmd.cpp:476-477 keeps same-cargo load up to the new capacity and drops load on a cargo change.
 *
 * Stage 4 (Republic Mode / `strictCargoClasses`): enforces physical cargo-class hull specialization so
 * box vans cannot haul liquids or heavy vehicles, tankers haul liquids, bulk/hopper/dumper hulls haul
 * aggregates, flatbeds/timber/heavy hulls haul heavy/construction cargos, mixers/bulk hulls haul concrete,
 * and passenger hulls carry only passengers. Classic mode (`republicMode: false`) remains 100% unchanged.
 */
import { MODEL_BY_ID } from '../../../config/transport/vehicles.js';
import { vehiclePrice } from '../../company/prices.js';
import { spend } from '../../company/economy.js';
import { checkMoney } from '../build/trackRules.js';
import { companyOf } from '../../core/owner.js';
import { getSetting } from '../../core/settings.js';

/** Refit cost factor: share of the model's (inflated) purchase price, per refit (OpenTTD charges a % of value). */
export const REFIT_COST_FRACTION = 0.1;

/**
 * Supply-only cargos (config/industry/cargos.js SUPPLY_ONLY_CARGOS) a freight vehicle of a static cargo class also
 * carries while the `physicalResources` setting is on (classic / non-republic mode). Keyed by the static
 * cargo that defines the class: bulk hoppers (COAL / IORE) take bauxite and concrete, flat/steel wagons
 * take aluminium, and goods vans take electronics, vehicles, consumer goods and the liquid utility cargos
 * (water, sewage, fuel). The vehicle catalogue stays unchanged; the extras are derived here so classic games
 * and saves are untouched.
 */
export const SUPPLY_CARGO_EXTRAS = Object.freeze({
  IORE: Object.freeze(['BAUX', 'CONC', 'GRVL', 'CMNT']),
  COAL: Object.freeze(['BAUX', 'CONC', 'GRVL', 'CMNT']),
  STON: Object.freeze(['BAUX', 'CONC', 'GRVL', 'CMNT']),
  OIL: Object.freeze(['FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM']),
  STEL: Object.freeze(['ALUM', 'BORD', 'BRCK']),
  WOOD: Object.freeze(['ALUM', 'BORD', 'BRCK']),
  BMAT: Object.freeze(['CONC', 'BORD', 'BRCK', 'CMNT']),
  GOOD: Object.freeze(['ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL', 'CLTH', 'CHEM', 'ROBO']),
});

/**
 * Physical cargo-class hull specialization table (enforced when `republicMode` or `strictCargoClasses` is on):
 *  - bulk: COAL, IORE, GRVL, BXT, BAUX, SAND, GRAI, STON, MAIZE, COPPER_ORE -> bulk/dumper/hopper hulls
 *  - liquid: OIL, OIL_, FUEL, WATR, WATER, SWGE, CHEM, COLA, PLASTIC -> tanker hulls
 *  - heavy: STEL, ALUM, WOOD, BRCK, PREF, BMAT, VEHI -> flatbed/open/timber/heavy hulls
 *  - concrete: CONC -> mixer or bulk hulls
 *  - packaged: FOOD, GOOD, CLTH, ELEC, CGDS, MAIL, PAPR, FRUIT, RUBBER, VALU, DIAMONDS -> covered/box/reefer/van hulls
 *  - passenger: PASS -> passenger bus/coach/tram/train hulls
 */
export const CARGO_HULL_CLASS = Object.freeze({
  // Bulk / aggregate
  COAL: 'bulk',
  IORE: 'bulk',
  GRVL: 'bulk',
  CMNT: 'bulk',
  BXT: 'bulk',
  BAUX: 'bulk',
  SAND: 'bulk',
  GRAI: 'bulk',
  STON: 'bulk',
  MAIZE: 'bulk',
  COPPER_ORE: 'bulk',
  // Liquid
  OIL: 'liquid',
  OIL_: 'liquid',
  FUEL: 'liquid',
  BITU: 'liquid',
  ASPH: 'liquid',
  WATR: 'liquid',
  WATER: 'liquid',
  SWGE: 'liquid',
  CHEM: 'liquid',
  COLA: 'liquid',
  PLASTIC: 'liquid',
  // Heavy / construction
  STEL: 'heavy',
  ALUM: 'heavy',
  WOOD: 'heavy',
  BORD: 'heavy',
  BRCK: 'heavy',
  PREF: 'heavy',
  BMAT: 'heavy',
  VEHI: 'heavy',
  // Concrete
  CONC: 'concrete',
  // Packaged / consumer
  FOOD: 'packaged',
  GOOD: 'packaged',
  CLTH: 'packaged',
  ELEC: 'packaged',
  ROBO: 'packaged',
  CGDS: 'packaged',
  MAIL: 'packaged',
  PAPR: 'packaged',
  FRUIT: 'packaged',
  RUBBER: 'packaged',
  VALU: 'packaged',
  DIAMONDS: 'packaged',
  // Passengers
  PASS: 'passenger',
});

/**
 * Strict hull-matched supply-only extras used when `republicMode` or `strictCargoClasses` is active:
 * tankers take liquid utilities (FUEL, WATR, SWGE), flatbeds/timber take ALUM and VEHI, bulk/mixers
 * take BAUX/CONC, and covered/box vans take only packaged consumer/electronics cargos (ELEC, CGDS).
 */
export const STRICT_SUPPLY_CARGO_EXTRAS = Object.freeze({
  IORE: Object.freeze(['BAUX', 'CONC', 'GRVL', 'CMNT']),
  COAL: Object.freeze(['BAUX', 'CONC', 'GRVL', 'CMNT']),
  STON: Object.freeze(['BAUX', 'CONC', 'GRVL', 'CMNT']),
  OIL: Object.freeze(['FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM']),
  OIL_: Object.freeze(['FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM']),
  WATER: Object.freeze(['FUEL', 'WATR', 'SWGE', 'BITU', 'ASPH', 'CHEM']),
  STEL: Object.freeze(['ALUM', 'VEHI', 'BORD', 'BRCK']),
  WOOD: Object.freeze(['ALUM', 'VEHI', 'BORD', 'BRCK']),
  BMAT: Object.freeze(['CONC', 'BORD', 'BRCK']),
  GOOD: Object.freeze(['ELEC', 'CGDS', 'CLTH', 'ROBO']),
  FOOD: Object.freeze(['ELEC', 'CGDS', 'CLTH', 'ROBO']),
});

/** True when strict physical cargo-class hull matching is active for this game state. */
export function strictCargoClassesEnabled(state) {
  if (!state) return false;
  if (getSetting(state, 'republicMode') === true) return true;
  return getSetting(state, 'strictCargoClasses') === true;
}

/**
 * Determine the set of physical hull classes a vehicle/wagon model provides.
 * Deterministic and pure; uses explicit `model.hullClasses` / `model.hullClass` if present,
 * otherwise infers from model kind, id, name, and static base cargos.
 *
 * @param {object|string|null} model vehicle/wagon model object or model id
 * @returns {Set<string>} set of hull classes ('bulk'|'liquid'|'heavy'|'mixer'|'packaged'|'passenger')
 */
export function modelHullClasses(model) {
  const m = typeof model === 'string' ? MODEL_BY_ID[model] : model;
  const classes = new Set();
  if (!m || m.kind === 'engine') return classes;

  if (Array.isArray(m.hullClasses) && m.hullClasses.length > 0) {
    for (const c of m.hullClasses) if (typeof c === 'string') classes.add(c);
    return classes;
  }
  if (typeof m.hullClass === 'string' && m.hullClass) {
    classes.add(m.hullClass);
    return classes;
  }

  const id = String(m.id || '').toLowerCase();
  const name = String(m.name || '').toLowerCase();
  const cargos = Array.isArray(m.cargos) ? m.cargos : [];

  // Passenger hulls (buses, trams, coaches, ferries, airliners)
  if (
    m.kind === 'bus' ||
    m.kind === 'tram' ||
    cargos.includes('PASS') ||
    /(?:coach|ferry|hydrofoil|_pass$)/.test(id) ||
    /(?:coach|ferry|passenger|tram|omnibus|\bbus\b)/.test(name)
  ) {
    classes.add('passenger');
  }

  // Concrete mixer hulls
  if (/(?:mixer|concrete)/.test(id) || /(?:mixer|concrete)/.test(name)) {
    classes.add('mixer');
  }

  // Tanker (liquid) hulls
  if (
    /(?:tank|water|cola|plastic)/.test(id) ||
    /(?:tanker|tank wagon)/.test(name) ||
    cargos.some((c) => CARGO_HULL_CLASS[c] === 'liquid')
  ) {
    classes.add('liquid');
  }

  // Bulk / dumper / hopper hulls
  const BULK_TRIGGERS = new Set(['COAL', 'IORE', 'GRVL', 'CMNT', 'BXT', 'BAUX', 'SAND', 'STON', 'COPPER_ORE']);
  if (
    /(?:hopper|bulk|dumper|tipper|stone|coal|copper|mining)/.test(id) ||
    /(?:hopper|bulk|dumper|tipper)/.test(name) ||
    cargos.some((c) => BULK_TRIGGERS.has(c))
  ) {
    classes.add('bulk');
  }

  // Heavy / construction / flatbed / open / timber hulls (exclude mining dumpers whose name starts with "Heavy")
  const HEAVY_TRIGGERS = new Set(['STEL', 'WOOD', 'BORD', 'ALUM', 'BRCK', 'PREF', 'VEHI']);
  if (
    /(?:flat|open|timber|_log$|_steel|trk_heavy)/.test(id) ||
    /(?:flatbed|flat wagon|timber|steel hauler|heavy hauler|log truck)/.test(name) ||
    cargos.some((c) => HEAVY_TRIGGERS.has(c))
  ) {
    classes.add('heavy');
  }

  // Covered / box / reefer / van / container hulls
  if (
    /(?:box|van|reefer|covered|goods|mail|courier|container|crate|food|panamax|_cargo$)/.test(id) ||
    /(?:box van|reefer|covered|goods|mail|courier|container|food|cargo ship)/.test(name) ||
    m.kind === 'aircraft' ||
    cargos.some((c) => CARGO_HULL_CLASS[c] === 'packaged')
  ) {
    classes.add('packaged');
  }

  // Fallback for any custom/synthetic model whose cargos map cleanly in CARGO_HULL_CLASS
  if (classes.size === 0) {
    for (const c of cargos) {
      const cls = CARGO_HULL_CLASS[c];
      if (cls === 'concrete') classes.add('mixer');
      else if (cls) classes.add(cls);
    }
  }

  return classes;
}

/**
 * Check whether a vehicle/wagon model can carry `cargoId`.
 * - When `strict` is true (Republic Mode / `strictCargoClasses`): enforces physical cargo-class hull matching
 *   via `CARGO_HULL_CLASS` and `modelHullClasses`.
 * - When `strict` is false (classic mode): allows static model cargos plus `SUPPLY_CARGO_EXTRAS`.
 *
 * @param {object|string|null} model vehicle/wagon model object or model id
 * @param {string} cargoId cargo id (e.g. 'COAL', 'FUEL', 'CONC')
 * @param {boolean} [strict=false] enforce physical hull class matching
 * @returns {boolean}
 */
export function vehicleCanCarryCargo(model, cargoId, strict = false) {
  const m = typeof model === 'string' ? MODEL_BY_ID[model] : model;
  if (!m || !cargoId || m.kind === 'engine') return false;
  const base = Array.isArray(m.cargos) ? m.cargos : [];
  if (!strict) {
    return supplyCargoExtras(base).includes(cargoId);
  }
  const reqClass = CARGO_HULL_CLASS[cargoId];
  if (!reqClass) return base.includes(cargoId);
  const hulls = modelHullClasses(m);
  if (reqClass === 'concrete') {
    return hulls.has('mixer') || hulls.has('bulk');
  }
  return hulls.has(reqClass);
}

/** Append supply-only extras from `table` to `cargos` deterministically, preserving identity when unchanged. */
function appendExtras(cargos, table) {
  if (!Array.isArray(cargos)) return cargos;
  const out = cargos.slice();
  const seen = new Set(out);
  for (const c of cargos) {
    const extra = table[c];
    if (!extra) continue;
    for (const e of extra) {
      if (seen.has(e)) continue;
      seen.add(e);
      out.push(e);
    }
  }
  return out.length === cargos.length ? cargos : out;
}

/**
 * A copy of `cargos` with the supply-only cargos its classes add (deduplicated, base order first, then
 * extras in a deterministic per-class order). Returns `cargos` itself when there is nothing to add, so a
 * list without a mapped class keeps its exact array identity.
 * @param {string[]} cargos static model cargo ids
 * @returns {string[]}
 */
export function supplyCargoExtras(cargos) {
  return appendExtras(cargos, SUPPLY_CARGO_EXTRAS);
}

/**
 * Cargo list a model/vehicle effectively supports. With `state` given and the `physicalResources` setting
 * on (or `republicMode` / `strictCargoClasses`), the supply-only cargos of its classes are appended;
 * in strict mode only hull-matched extras are added (`STRICT_SUPPLY_CARGO_EXTRAS`). Otherwise the static
 * list is returned unchanged (same array object), so setting-off games, saves and UI lists are byte-identical.
 * @param {string[]} cargos
 * @param {object|null} state
 * @returns {string[]}
 */
export function effectiveCargos(cargos, state = null) {
  if (!cargos || !state) return cargos;
  const strict = strictCargoClassesEnabled(state);
  const phys = !!getSetting(state, 'physicalResources');
  if (!phys && !strict) return cargos;
  return strict ? appendExtras(cargos, STRICT_SUPPLY_CARGO_EXTRAS) : supplyCargoExtras(cargos);
}

/**
 * Cargo a vehicle may be refitted to: a road vehicle / aircraft model's `cargos`, or a train's wagon model's
 * `cargos` (all wagons of a train carry one cargo). Null when the vehicle has no cargo model. With `state`
 * and `physicalResources` on, the supply-only cargos of the model's classes are included. Under `republicMode`
 * or `strictCargoClasses`, the result is filtered to cargos physically compatible with the carrier's hull.
 */
export function refitCargos(v, state = null) {
  const m = MODEL_BY_ID[v.modelId];
  if (!m) return null;
  const carrier = m.kind === 'engine'
    ? (v.wagonModelId ? MODEL_BY_ID[v.wagonModelId] : null)
    : m;
  if (!carrier) return [];
  const raw = effectiveCargos(carrier.cargos || [], state);
  if (!strictCargoClassesEnabled(state)) return raw;
  return raw.filter((cid) => vehicleCanCarryCargo(carrier, cid, true));
}

/**
 * Drop all cargo aboard (OpenTTD refit_cap = 0 on a cargo type change, vehicle_cmd.cpp:476-477): the cargo is
 * lost, nothing is paid for it. No money or profit field is touched.
 */
function dropLoad(load) {
  load.amount = 0;
  load.fromStationId = null;
  delete load.feeder;
  delete load.dests;
}

/**
 * Keep at most `keep` units aboard (same-cargo refit to a smaller capacity): the excess is lost, and cargodist
 * destinations are pruned to the kept units so the packet stays consistent. The feeder share (cargo picked up
 * elsewhere) is prorated to the kept units, like cutLoad in simulation/transport/orders/orders.js; the excess share is lost with the cargo.
 */
export function truncateLoad(load, keep) {
  if (!load || !(load.amount > keep)) return;
  const original = load.amount;
  load.amount = keep;
  if (load.feeder) {
    const keptFeeder = Math.round((load.feeder * keep) / original);
    if (keptFeeder > 0) load.feeder = keptFeeder;
    else delete load.feeder;
  }
  if (!load.dests) return;
  let left = keep;
  for (const k of Object.keys(load.dests)) {
    const take = Math.min(load.dests[k] || 0, left);
    left -= take;
    if (take > 0) load.dests[k] = take;
    else delete load.dests[k];
  }
  if (!Object.keys(load.dests).length) delete load.dests;
}

/**
 * Refit a single-cargo vehicle to another cargo its model supports. Does not check where the vehicle
 * is (callers do: the depot refit requires a stop in a depot, a refit order runs inside the depot visit).
 * Costs REFIT_COST_FRACTION of the model's inflated purchase price (times wagons for trains, plus the engine);
 * a same-cargo refit (capacity change) is free, as OpenTTD charges a refit only on a cargo type change.
 * `opts.partial` (the `partialRefit` setting, resolved by the caller) allows a loaded vehicle: same cargo keeps
 * the load truncated to the new capacity, another cargo drops it (OpenTTD vehicle_cmd.cpp:476-477).
 * @returns {{ok:true,cost:number,cargoId:string,capacity:number}|{ok:false,error:string}}
 */
export function refitCore(ctx, v, cargoId, opts = {}) {
  const { state } = ctx;
  const model = MODEL_BY_ID[v.modelId];
  const supported = refitCargos(v, state);
  if (!model || !supported) return { ok: false, error: 'Vehicle cannot be refitted' };
  if (!supported.length) return { ok: false, error: 'Vehicle has no cargo to refit' };
  const strict = strictCargoClassesEnabled(state);
  const carrier = model.kind === 'engine'
    ? (v.wagonModelId ? MODEL_BY_ID[v.wagonModelId] : null)
    : model;
  if (strict && carrier && !vehicleCanCarryCargo(carrier, cargoId, true)) {
    return { ok: false, error: `Cannot carry ${cargoId}: incompatible hull class` };
  }
  if (!supported.includes(cargoId)) return { ok: false, error: `Cannot carry ${cargoId}` };
  const partial = opts.partial === true;
  const sameCargo = cargoId === v.cargoId;
  if (sameCargo && !partial) return { ok: false, error: 'Vehicle already carries that cargo' };
  if (v.consist) return { ok: false, error: 'Mixed consist: wagons carry their own cargo' };
  if (!partial && (v.load ? v.load.amount || 0 : 0) > 0) return { ok: false, error: 'Unload the vehicle before refitting' };
  let capacity = v.capacity;
  let base = model.cost;
  // modelRefitCost (opt-in, default off): per-part cost. A part with its own model.refitCost pays that permille of
  // its purchase price. A cargo-carrying part without refitCost falls back to the flat REFIT_COST_FRACTION (10%).
  // The locomotive without refitCost contributes 0. Off = flat 10% of the whole vehicle.
  const perModel = getSetting(state, 'modelRefitCost') === true;
  const part = (m, carries) => {
    if (m.refitCost != null) return Math.round((m.cost * m.refitCost) / 1000);
    return carries ? Math.round(m.cost * REFIT_COST_FRACTION) : 0;
  };
  let cost;
  if (model.kind === 'engine') {
    const w = MODEL_BY_ID[v.wagonModelId];
    capacity = w.capacity * (v.wagons || 0);
    base += w.cost * (v.wagons || 0);
  }
  if (perModel) {
    let parts = part(model, model.kind !== 'engine');
    if (model.kind === 'engine') parts += part(MODEL_BY_ID[v.wagonModelId], true) * (v.wagons || 0);
    cost = sameCargo ? 0 : vehiclePrice(state, parts);
  } else {
    cost = sameCargo ? 0 : vehiclePrice(state, Math.round(base * REFIT_COST_FRACTION));
  }
  if (opts.dryRun) return { ok: true, cost, cargoId, capacity };
  const money = checkMoney(state, cost);
  if (money) return money;
  spend(companyOf(state, v), 'vehicles', cost);
  if (partial && v.load) {
    if (sameCargo) truncateLoad(v.load, capacity);
    else dropLoad(v.load);
  }
  v.cargoId = cargoId;
  v.capacity = capacity;
  return { ok: true, cost, cargoId, capacity };
}
