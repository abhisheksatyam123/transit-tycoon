/**
 * Wave 17 (Phase A) — WRSR Republic Parity Regression Suite
 *
 * Verifies the newly wired Republic loops across Tracks 17A–17D:
 *  - Track 17A: logging_camp + heating_plant + sewage_plant capacity, spatial heating & utility
 *    penalties in citizenNeeds, Republic mortality & <30 escape wave in population, wired civic services
 *  - Track 17B: all 25+ resources mapped in RESOURCE_STORAGE_CLASS (cement/bitumen/asphalt),
 *    typed storage enforcement in distribution & freight bridge, citizenNeeds.productivityFactor in
 *    supplyChain, strict Ruble vs. Dollar non-convertibility + inflation-compounded customs pricing,
 *    and monthly hard-debt interest in stateBudget
 *  - Track 17C: ROAD_TYPES speed caps + snowline 0.85x + heavy_blizzard 0.72x under republicMode,
 *    paid border customs_house refueling in East local / West hard currency, and
 *    REALISTIC_REPUBLIC_SETTINGS realistic transport physics flags
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { ALL_SUPPLY_RESOURCES, BUILDING_RECIPES } from '../js/config/supplyChain.js';
import { ROAD_TYPES } from '../js/config/roadTypes.js';
import { CUSTOMS_HOUSE_ID } from '../js/config/customsBuildings.js';
import { VEHICLE_FUEL_TANK } from '../js/config/fuelBuildings.js';
import {
  setSetting,
  REPUBLIC_MODE_SETTINGS,
  REALISTIC_REPUBLIC_SETTINGS,
} from '../js/simulation/settings.js';
import { recomputeWaterNetwork } from '../js/simulation/waterNetwork.js';
import {
  updateCitizenNeeds,
  BLACKOUT_PENALTY_MAX,
  WATER_SHORTAGE_PENALTY_MAX,
  SEWAGE_PENALTY_MAX,
  HEATING_PLANT_RADIUS,
} from '../js/simulation/citizenNeeds.js';
import {
  updatePopulation,
  REPUBLIC_SEVERE_ESCAPE_BELOW,
} from '../js/simulation/population.js';
import { SERVICE_RADII } from '../js/simulation/cityServices.js';
import {
  RESOURCE_STORAGE_CLASS,
  canStoreResource,
  isStorageBuilding,
} from '../js/simulation/storage.js';
import { onStationSupplyDelivery } from '../js/simulation/supplyFreightBridge.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import {
  ensureDualBlocCustoms,
  refreshCustomsPrices,
  computeCustomsPrices,
  settleImport,
  settleExport,
} from '../js/simulation/customs.js';
import {
  borrow,
  budgetMonth,
  ensureStateBudget,
  budgetInterest,
} from '../js/simulation/stateBudget.js';
import { consumeFuel, refuelVehicle, vehicleFuel } from '../js/simulation/fuel.js';
import { vehicleTick } from '../js/simulation/movement.js';

describe('Wave 17A — Survival, Utilities, Heating & Services', () => {
  test('logging_camp, heating_plant, and sewage_plant are registered with valid Republic recipes and capacity', () => {
    const logSpec = CITY_BUILDING_BY_ID.logging_camp;
    const heatSpec = CITY_BUILDING_BY_ID.heating_plant;
    const sewSpec = CITY_BUILDING_BY_ID.sewage_plant;
    expect(logSpec).toBeDefined();
    expect(heatSpec).toBeDefined();
    expect(sewSpec).toBeDefined();
    expect(BUILDING_RECIPES.logging_camp.outputs.wood).toBeGreaterThan(0);
    expect(BUILDING_RECIPES.heating_plant.inputs.coal).toBeGreaterThan(0);
    expect(heatSpec.heatingCapacity).toBeGreaterThan(0);
    expect(heatSpec.heatingRadius).toBe(HEATING_PLANT_RADIUS);

    // sewage_plant treats Republic residential sewage without needing unproduced sewage storage
    const state = {
      settings: { waterNetwork: true, republicMode: true },
      cityBuildings: [
        { id: 1, buildingId: 'midrise_apts', category: 'residential', originX: 10, originY: 10, stage: 3, pop: 500 },
        { id: 2, buildingId: 'water_pump', originX: 12, originY: 10, stage: 3, staffingRatio: 1, lastRan: true },
        { id: 4, buildingId: 'water_tower', originX: 11, originY: 10, stage: 3 },
        { id: 3, buildingId: 'sewage_plant', originX: 14, originY: 10, stage: 3, staffingRatio: 1, storage: {} },
      ],
    };
    const net = recomputeWaterNetwork(state);
    expect(net.networks[0].sewageCapacity).toBeGreaterThan(0);
    expect(net.networks[0].sewageDemand).toBeGreaterThan(0);
    expect(net.untreatedSewage).toBe(0);
  });

  test('citizenNeeds applies residential blackout, water shortage, untreated sewage, and spatial winter heating', () => {
    const state = {
      settings: { republicMode: true, citizenNeeds: true, physicalResources: true },
      date: { year: 1962, month: 0 }, // January (winter)
      towns: [],
      cityBuildings: [
        { id: 1, buildingId: 'starter_res', category: 'residential', originX: 10, originY: 10, stage: 3, pop: 600 },
        { id: 2, buildingId: 'corner_shop', category: 'commercial', originX: 11, originY: 10, stage: 3, storage: { packaged_food: 100, consumer_goods: 100, clothes: 100 } },
        // Heating plant placed OUT of radius (> 18 tiles away)
        { id: 3, buildingId: 'heating_plant', originX: 40, originY: 40, stage: 3, staffingRatio: 1, lastRan: true },
      ],
      powerGrid: { byBuilding: { 1: 0 } },
      waterNetwork: { byBuilding: { 1: 0 }, sewageDemand: 100, untreatedSewage: 100 },
    };
    const cold = updateCitizenNeeds(state);
    expect(cold.winter).toBe(true);
    expect(cold.heatingRatio).toBe(0);
    expect(cold.blackoutPenalty).toBe(BLACKOUT_PENALTY_MAX);
    expect(cold.waterShortagePenalty).toBe(WATER_SHORTAGE_PENALTY_MAX);
    expect(cold.sewagePenalty).toBe(SEWAGE_PENALTY_MAX);

    // Move heating_plant inside radius (dist 4 <= 18) and restore power/water/sewage
    state.cityBuildings[2].originX = 14;
    state.cityBuildings[2].originY = 10;
    state.powerGrid.byBuilding[1] = 1;
    state.waterNetwork = { byBuilding: { 1: 1 }, sewageDemand: 100, untreatedSewage: 0 };
    const warm = updateCitizenNeeds(state);
    expect(warm.heatingRatio).toBe(1);
    expect(warm.blackoutPenalty).toBe(0);
    expect(warm.waterShortagePenalty).toBe(0);
    expect(warm.sewagePenalty).toBe(0);
  });

  test('population applies Republic mortality (health, cold, pollution) and severe <30 happiness escapes', () => {
    const runPop = ({ happiness, healthPenalty, winterColdPenalty, pollution }) => {
      const g = flatGame(175);
      for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, v);
      g.state.towns = [{ id: 1, x: 10, y: 10, population: 10000 }];
      const sat = happiness < REPUBLIC_SEVERE_ESCAPE_BELOW ? 0 : 1;
      g.state.cityHappiness = { overall: happiness, byTown: { 1: happiness } };
      g.state.citizenNeeds = {
        byTown: { 1: { food: sat, goods: sat, clothes: sat } },
        healthPenalty,
        winterColdPenalty,
        blackoutPenalty: sat ? 0 : 20,
        waterShortagePenalty: sat ? 0 : 18,
      };
      if (pollution > 0) {
        g.state.env = { pollution: new Float32Array(g.state.map.width * g.state.map.height).fill(pollution) };
      }
      return updatePopulation(g.state);
    };
    const healthy = runPop({ happiness: 80, healthPenalty: 0, winterColdPenalty: 0, pollution: 0 });
    const crisis = runPop({ happiness: REPUBLIC_SEVERE_ESCAPE_BELOW - 15, healthPenalty: 25, winterColdPenalty: 30, pollution: 80 });
    expect(crisis.deaths).toBeGreaterThan(healthy.deaths);
    expect(crisis.departures).toBeGreaterThan(healthy.departures);
  });

  test('civic cultural/health services are wired into SERVICE_RADII', () => {
    expect(SERVICE_RADII.clinic).toBeGreaterThan(0);
    expect(SERVICE_RADII.cinema_plaza).toBeGreaterThan(0);
    expect(SERVICE_RADII.art_museum).toBeGreaterThan(0);
    expect(SERVICE_RADII.concert_hall).toBeGreaterThan(0);
    expect(SERVICE_RADII.stadium).toBeGreaterThan(0);
  });
});

describe('Wave 17B — Typed Storage, Productivity, Strict Dual Currency & Hard-Debt Interest', () => {
  test('all supply resources (including cement, bitumen, asphalt) are mapped in RESOURCE_STORAGE_CLASS', () => {
    expect(RESOURCE_STORAGE_CLASS.cement).toBe('silo');
    expect(RESOURCE_STORAGE_CLASS.bitumen).toBe('liquid');
    expect(RESOURCE_STORAGE_CLASS.asphalt).toBe('aggregate');
    for (const res of ALL_SUPPLY_RESOURCES) {
      expect(RESOURCE_STORAGE_CLASS[res.id]).toBeDefined();
    }
    expect(isStorageBuilding({ buildingId: 'aggregate_yard', stage: 3 })).toBe(true);
    expect(isStorageBuilding({ buildingId: 'open_storage', stage: 3 })).toBe(true);
  });

  test('supplyFreightBridge enforces typed storage in Republic Mode (warehouse rejects coal; aggregate_yard accepts)', () => {
    const g = flatGame(171);
    for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, v);
    const st = { id: 1, x: 20, y: 20, tiles: [{ x: 20, y: 20, kind: 'truck' }], cargo: {}, accepts: {} };
    g.state.stations.push(st);
    const wh = { id: 10, buildingId: 'warehouse', originX: 21, originY: 20, stage: 3, storage: {} };
    const agg = { id: 11, buildingId: 'aggregate_yard', originX: 20, originY: 21, stage: 3, storage: {} };
    g.state.cityBuildings = [wh, agg];

    expect(canStoreResource(wh, 'coal', g.state)).toBe(false);
    expect(canStoreResource(agg, 'coal', g.state)).toBe(true);
    onStationSupplyDelivery(g.state, st, 'COAL', 25);
    expect(wh.storage.coal || 0).toBe(0);
    expect(agg.storage.coal).toBe(25);
  });

  test('supplyChain scales Republic factory output by citizenNeeds.productivityFactor', () => {
    const makeFactoryState = (productivityFactor) => ({
      tick: 120,
      settings: { ...REPUBLIC_MODE_SETTINGS, workforce: false, powerGrid: false, waterNetwork: false },
      company: { money: 10000 },
      citizenNeeds: { productivityFactor },
      cityBuildings: [
        { id: 1, buildingId: 'logging_camp', originX: 10, originY: 10, stage: 3, storage: {} },
      ],
    });
    const high = makeFactoryState(1.0);
    const low = makeFactoryState(0.5);
    tickSupplyChain(high, { force: true });
    tickSupplyChain(low, { force: true });
    expect(high.cityBuildings[0].storage.wood).toBeGreaterThan(low.cityBuildings[0].storage.wood);
  });

  test('customs enforces strict Ruble/Dollar non-convertibility and inflation-compounded prices', () => {
    const g = flatGame(172);
    for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, v);
    g.state.company.money = 50000;
    ensureDualBlocCustoms(g.state);
    refreshCustomsPrices(g.state);
    g.state.customs.hardCurrency = 0;

    // West import fails with 0 hardCurrency despite 50,000 local Rubles
    const westFail = settleImport(g.state, 'steel', 5, { bloc: 'west' });
    expect(westFail.ok).toBe(false);
    expect(g.state.company.money).toBe(50000);

    // East import succeeds using local Rubles
    const eastOk = settleImport(g.state, 'steel', 5, { bloc: 'east' });
    expect(eastOk.ok).toBe(true);
    expect(eastOk.local).toBeGreaterThan(0);
    expect(eastOk.hard).toBe(0);

    // West export into negative local money does NOT silently convert hardCurrency to cover local debt
    g.state.company.money = -400;
    const westExp = settleExport(g.state, 'steel', 10, { bloc: 'west' });
    expect(westExp.ok).toBe(true);
    expect(g.state.company.money).toBe(-400);
    expect(g.state.customs.hardCurrency).toBe(westExp.hard);

    // Inflation compounds drifted customs prices
    const pLow = computeCustomsPrices({ ...g.state, economy: { inflation: 1.0 } });
    const pHigh = computeCustomsPrices({ ...g.state, economy: { inflation: 1.5 } });
    expect(pHigh.export.steel).toBeGreaterThan(pLow.export.steel);
  });

  test('stateBudget charges monthly interest on hardDebt', () => {
    const g = flatGame(173);
    for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, v);
    refreshCustomsPrices(g.state);
    ensureStateBudget(g.state);
    const res = borrow(g.state, 20000, 'hard');
    expect(res.ok).toBe(true);
    expect(g.state.stateBudget.hardDebt).toBe(20000);

    const hardBefore = g.state.customs.hardCurrency;
    g.state.date.month += 1;
    const snap = budgetMonth(g.state);
    const expectedHardInterest = budgetInterest(g.state, 20000);
    expect(snap.hard.interest).toBe(expectedHardInterest);
    expect(g.state.customs.hardCurrency).toBe(hardBefore - expectedHardInterest);
  });
});

describe('Wave 17C — Road/Snow Speed Caps, Paid Customs Fuel & Realistic Republic Preset', () => {
  test('movement enforces ROAD_TYPES speed caps, snowline 0.85x, and heavy_blizzard 0.72x in Republic Mode', () => {
    const runStep = ({ roadType = 'highway', snow = false, blizzard = false }) => {
      const g = flatGame(174);
      for (const [k, v] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, v);
      g.buildRoad(10, 10, 35, 10);
      const path = [];
      for (let x = 10; x <= 35; x++) {
        const t = g.tile(x, 10);
        t.roadType = roadType;
        if (snow) t.terrain = 'snow';
        path.push({ x, y: 10 });
      }
      if (blizzard) {
        g.state.cityEvents = { active: { id: 'heavy_blizzard', endsDay: 999, multipliers: { roadSpeedMul: 0.72 } } };
      }
      const v = {
        id: 1,
        kind: 'road',
        modelId: 'trk_bulk',
        roadType: 'road',
        state: 'running',
        maxSpeed: 120,
        speed: 0,
        tx: 10,
        ty: 10,
        progress: 0,
        dir: 0,
        path,
        pathIndex: 1,
        orders: [],
        orderIndex: 0,
        trail: [],
        history: [],
      };
      v.speed = 0.05;
      g.state.vehicles.push(v);
      const ctx = { state: g.state, emit() {} };
      for (let i = 0; i < 120; i++) vehicleTick(ctx, v);
      return v.speed;
    };

    const highwaySpeed = runStep({ roadType: 'highway' });
    const streetSpeed = runStep({ roadType: 'street' });
    const snowSpeed = runStep({ roadType: 'street', snow: true });
    const blizzardSpeed = runStep({ roadType: 'street', blizzard: true });

    const streetSpec = ROAD_TYPES.find((r) => r.id === 'street');
    const highwaySpec = ROAD_TYPES.find((r) => r.id === 'highway');
    expect(streetSpec.speed).toBeLessThan(highwaySpec.speed);
    expect(streetSpeed).toBeLessThan(highwaySpeed);
    expect(snowSpeed).toBeLessThan(streetSpeed);
    expect(blizzardSpeed).toBeLessThan(streetSpeed);
  });

  test('fuel charges Eastern local / Western hard currency at border customs_house and refuses when broke', () => {
    const eastState = {
      tick: 0,
      company: { money: 5000 },
      settings: { fuelSupply: true, republicMode: true, customs: true },
      vehicles: [{ id: 1, modelId: 'trk_bulk', tx: 3, ty: 4, state: 'running' }],
      cityBuildings: [{ id: 90, buildingId: CUSTOMS_HOUSE_ID, originX: 1, originY: 4, stage: 3, customsBloc: 'east', storage: {} }],
    };
    consumeFuel(eastState, 1, 5);
    expect(refuelVehicle(eastState, 1)).toBe(5);
    expect(eastState.company.money).toBeLessThan(5000);

    // Broke Eastern customs refuses free refuel
    eastState.company.money = 0;
    consumeFuel(eastState, 1, 5);
    expect(refuelVehicle(eastState, 1)).toBe(0);
    expect(vehicleFuel(eastState, 1)).toBe(VEHICLE_FUEL_TANK - 5);

    // Western customs charges hardCurrency strictly
    const westState = {
      tick: 0,
      company: { money: 50000 },
      customs: { hardCurrency: 0 },
      settings: { fuelSupply: true, republicMode: true, customs: true },
      vehicles: [{ id: 2, modelId: 'trk_bulk', tx: 3, ty: 4, state: 'running' }],
      cityBuildings: [{ id: 91, buildingId: CUSTOMS_HOUSE_ID, originX: 1, originY: 4, stage: 3, customsBloc: 'west', storage: {} }],
    };
    consumeFuel(westState, 2, 4);
    expect(refuelVehicle(westState, 2)).toBe(0);
    westState.customs.hardCurrency = 5000;
    expect(refuelVehicle(westState, 2)).toBe(4);
    expect(westState.customs.hardCurrency).toBeLessThan(5000);
    expect(westState.company.money).toBe(50000);
  });

  test('REALISTIC_REPUBLIC_SETTINGS enables all 6 realistic transport physics flags', () => {
    expect(REALISTIC_REPUBLIC_SETTINGS.trainAcceleration).toBe('realistic');
    expect(REALISTIC_REPUBLIC_SETTINGS.gradients).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.gradualLoading).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.platformLength).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.stationLengthLoadingPenalty).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.pathCosts).toBe(true);
  });
});
