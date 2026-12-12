/**
 * Focused Workforce Economy configuration (single source of truth).
 *
 * Defines:
 * - The focused 15-resource chain (people as PASS + 14 raw/processed/finished cargos)
 * - Allowed transport modes (trucks, buses, trains only — no aircraft/ships/trams)
 * - Per-industry staffing, skilled-worker ratios, storage caps, and mining depletion rules
 * - Transport mode balance targets and KPI bands used by the headless balance harness
 */

/** Focused 15-resource set for Workforce Economy mode. */
export const WORKFORCE_CARGO_IDS = Object.freeze([
  'PASS', // Workers / commuters (aggregate pool, no individual sprites)
  // Tier 1: raw extracted
  'COAL', 'IORE', 'STON', 'WOOD', 'GRAI', 'LVST', 'OIL',
  // Tier 2: processed
  'STEL', 'BORD', 'BMAT', 'FOOD', 'FUEL',
  // Tier 3: finished
  'GOOD', 'MACH',
]);

export const WORKFORCE_CARGO_SET = new Set(WORKFORCE_CARGO_IDS);

/** Allowed vehicle kinds in Workforce Economy mode (trucks, buses, trains only). */
export const WORKFORCE_ALLOWED_VEHICLE_KINDS = Object.freeze(['truck', 'bus', 'engine', 'wagon']);
export const WORKFORCE_ALLOWED_VEHICLE_KIND_SET = new Set(WORKFORCE_ALLOWED_VEHICLE_KINDS);

/**
 * Per-industry workforce, skill, storage, and mining rules.
 * - `workers`: base monthly worker slots required for 100% staffing
 * - `skilledShare`: fraction of workers that must be skilled (0..1)
 * - `outStorageMonths`: output stockpile cap in months of nominal production (back-pressure stops output when full)
 * - `inStorageMonths`: input stockpile cap in months of nominal consumption (0 for primary extractors)
 * - `depletable`: true for mines/quarries/wells that draw down finite reserves
 * - `acceptsMachinery`: true for mines that gain +25% output and -20% worker need when supplied with MACH
 */
export const WORKFORCE_INDUSTRY_SPECS = Object.freeze({
  coal_mine:          { workers: 12, skilledShare: 0.00, inStorageMonths: 0, outStorageMonths: 3, depletable: true,  acceptsMachinery: true,  baseMonthly: 110 },
  iron_mine:          { workers: 14, skilledShare: 0.00, inStorageMonths: 0, outStorageMonths: 3, depletable: true,  acceptsMachinery: true,  baseMonthly: 100 },
  quarry:             { workers: 10, skilledShare: 0.00, inStorageMonths: 0, outStorageMonths: 3, depletable: true,  acceptsMachinery: true,  baseMonthly: 120 },
  forest:             { workers:  8, skilledShare: 0.00, inStorageMonths: 0, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 100 },
  farm:               { workers: 10, skilledShare: 0.00, inStorageMonths: 0, outStorageMonths: 2, depletable: false, acceptsMachinery: false, baseMonthly: 140 },
  oil_wells:          { workers:  8, skilledShare: 0.10, inStorageMonths: 0, outStorageMonths: 3, depletable: true,  acceptsMachinery: true,  baseMonthly:  90 },
  steel_mill:         { workers: 24, skilledShare: 0.25, inStorageMonths: 2, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 150 },
  sawmill:            { workers: 12, skilledShare: 0.10, inStorageMonths: 2, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 120 },
  building_materials: { workers: 16, skilledShare: 0.15, inStorageMonths: 2, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 140 },
  food_plant:         { workers: 14, skilledShare: 0.10, inStorageMonths: 1, outStorageMonths: 1, depletable: false, acceptsMachinery: false, baseMonthly: 150 },
  refinery:           { workers: 18, skilledShare: 0.30, inStorageMonths: 2, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 120 },
  factory:            { workers: 30, skilledShare: 0.40, inStorageMonths: 2, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 160 },
  power_station:      { workers: 10, skilledShare: 0.20, inStorageMonths: 3, outStorageMonths: 0, depletable: false, acceptsMachinery: false, baseMonthly: 200 },
  machine_works:      { workers: 26, skilledShare: 0.60, inStorageMonths: 2, outStorageMonths: 3, depletable: false, acceptsMachinery: false, baseMonthly: 100 },
});

/** Core balancing constants for workforce, mining, and transport modes. */
export const WORKFORCE_RULES = Object.freeze({
  /** Max Manhattan distance (tiles) workers can walk to an industry/workplace in workforce mode. */
  walkRadius: 6,
  /** Weekly shift rotation: round trips per month required per remote worker. */
  commuterShiftsPerMonth: 4,
  /** Below this staffing ratio, a workplace shuts down (0% output). */
  minStaffingShutdown: 0.25,
  /** Depletion formula: richnessFactor = depletionFloor + depletionSpan * (remaining / initial). */
  depletionFloor: 0.4,
  depletionSpan: 0.6,
  /** Initial reserves per deposit tile = richness * reservePerRichness (targets 15-25 game years per mine). */
  reservePerRichness: 150,
  /** Default footprint tiles contributing to a mine's reserves when no deposit tiles exist. */
  defaultMineReserveTiles: 9,
  /** Default deposit richness when placed on non-deposit ground in scenarios. */
  defaultMineRichness: 80,
  /** Machinery delivery (monthly MACH) required for full automation bonus. */
  machineryFullMonthly: 10,
  /** Output multiplier bonus at full machinery delivery (+25%). */
  machineryOutputBonus: 0.25,
  /** Worker requirement reduction at full machinery delivery (-20%). */
  machineryWorkerReduction: 0.20,
  /** Power station range (tiles) and output bonus (+15%). */
  powerBonusRadius: 24,
  powerOutputBonus: 0.15,
  /** Distance threshold (tiles) beyond which trucks incur long-haul driver-shift running cost surcharge. */
  truckLongHaulTiles: 15,
  /** Extra running cost multiplier per tile beyond truckLongHaulTiles (e.g. +2.5% per extra tile). */
  truckLongHaulSurchargePerTile: 0.025,
  /** Truck effective capacity loss per 10% road gradient (1%). */
  truckGradientPenaltyPer10Pct: 0.01,
  /** Town monthly demand per 100 residents. */
  townDemandPer100: Object.freeze({ FOOD: 15, GOOD: 9, BMAT: 3 }),
});

/** Reference vehicle archetypes used for transport mode comparison and balance verification. */
export const TRANSPORT_ARCHETYPES = Object.freeze({
  truck: { capacity: 20, speedTilesPerDay: 8, loadDays: 0.5, purchaseCost: 8000, runningPerMonth: 400, trackCostPerTile: 0 },
  bus:   { capacity: 35, speedTilesPerDay: 8, loadDays: 0.3, purchaseCost: 7000, runningPerMonth: 350, trackCostPerTile: 0 },
  train: { capacity: 180, passengerCapacity: 240, speedTilesPerDay: 14, loadDays: 1.5, purchaseCost: 60000, runningPerMonth: 3000, trackCostPerTile: 500 },
});

/** KPI bands verified by tools/balanceSim.js and tests/balanceTargets.test.js. */
export const WORKFORCE_KPI_BANDS = Object.freeze({
  busPaybackYears: [1.5, 3.5],
  coalTruckPaybackYears: [0.8, 2.5],
  freightTrainPaybackYears: [3.5, 6.5],
  trainProfitAdvantageVsTruckAt40Tiles: 2.0,
  mineLifetimeYears: [15, 25],
  maxIdleBackpressureShare: 0.10,
});

/** Return the workforce spec for an industry type id, or null if not part of the workforce chain. */
export function workforceIndustrySpec(typeId) {
  return WORKFORCE_INDUSTRY_SPECS[typeId] || null;
}

/** True if a vehicle kind is allowed when Workforce Economy mode is active. */
export function isVehicleKindAllowedInWorkforceMode(kind) {
  return WORKFORCE_ALLOWED_VEHICLE_KIND_SET.has(kind);
}
