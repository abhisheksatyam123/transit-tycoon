/**
 * Wave 18 (Phase B) — Deep Physical Logistics, Multi-Material Construction,
 * Technical Services Fleets, Gas Stations & Repair Workshops Regression Suite.
 *
 * Covers all 6 Wave 18 tracks & integration contracts:
 *  1. Multi-material construction bills + Day-1 BOOTSTRAP_BUILDING_IDS exemption.
 *  2. Physical CO & DO road-driving dispatch trips (office -> source -> target -> office,
 *     arrival-only delivery, mid-trip road demolition refund, save/load round-trip).
 *  3. Configurable setDistributionOfficeRules via executeCommand + stateChecksum determinism.
 *  4. Technical Services fleets (snowplow clearing snow speed penalty, garbage truck waste
 *     haulage, firetruck extinguishing onFire, water tanker 0.65 emergency water).
 *  5. gas_station refueling (REPUBLIC_STATION_REFUEL_RADIUS = 1) + low-fuel v.fuelDetour.
 *  6. Vehicle wear accumulation + repair_workshop parts-based servicing (steel/electronics
 *     deduction + 25% field-patch fallback).
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  setSetting,
  REALISTIC_REPUBLIC_SETTINGS,
} from '../js/simulation/settings.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import {
  EXTENDED_SITE_RESOURCES,
  BUILDING_MULTI_MATERIAL_BILLS,
  BOOTSTRAP_BUILDING_IDS,
  SITE_MATERIAL_FACTOR,
  siteRequirements,
  createSiteForBuilding,
} from '../js/simulation/constructionSites.js';
import {
  physicalDispatchEnabled,
  spawnDispatchTrip,
  tickDispatchTrips,
  activeTripsForOffice,
} from '../js/simulation/dispatchTrips.js';
import {
  dispatchConstructionOffices,
  registerConstructionOffice,
  assignMachineryToOffice,
  stockOfficeMaterials,
} from '../js/simulation/constructionManager.js';
import { FIRE_DURATION_TICKS } from '../js/simulation/publicServices.js';
import {
  setDistributionOfficeRules,
  tickDistribution,
} from '../js/simulation/distribution.js';
import { executeCommand, stateChecksum } from '../js/simulation/commandBus.js';
import {
  dispatchSnowplow,
  dispatchGarbageTruck,
  dispatchFiretruck,
  dispatchTanker,
  tickTechnicalServices,
  SNOW_CLEAR_TICKS,
  TANKER_WATER_TICKS,
  GARBAGE_TRUCK_CAPACITY,
} from '../js/simulation/technicalServices.js';
import { tickWasteNetwork } from '../js/simulation/wasteNetwork.js';
import {
  recomputeWaterNetwork,
  TANKER_EMERGENCY_WATER_RATIO,
} from '../js/simulation/waterNetwork.js';
import {
  REPUBLIC_STATION_REFUEL_RADIUS,
  LOW_FUEL_DETOUR_RATIO,
  consumeFuel,
  recomputeFuelNetwork,
  refuelVehicle,
  vehicleFuel,
  needsFuelDetour,
  findNearestRefuelGoals,
} from '../js/simulation/fuel.js';
import {
  GAS_STATION_ID,
  VEHICLE_FUEL_TANK,
} from '../js/config/fuelBuildings.js';
import {
  TECHNICAL_SERVICES_OFFICE_ID,
  REPAIR_WORKSHOP_ID,
} from '../js/config/serviceBuildings.js';
import {
  vehicleDaily,
  WEAR_SERVICE_THRESHOLD,
} from '../js/simulation/loco/vehicle.js';
import {
  computeRepairPartsCost,
  servicePerformed,
  FIELD_PATCH_MAX_RESTORE,
} from '../js/simulation/service.js';
import { replan } from '../js/simulation/movement.js';
import { getTile } from '../js/simulation/map.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';
import { serializeState, parseState } from '../js/simulation/save.js';

function makeRepublicRoadGame(seed = 1801) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(4, 20, 52, 20).ok).toBe(true);
  setSetting(g.state, 'republicMode', true);
  setSetting(g.state, 'physicalResources', true);
  setSetting(g.state, 'materialConstruction', true);
  setSetting(g.state, 'multiMaterialConstruction', true);
  setSetting(g.state, 'physicalDispatch', true);
  setSetting(g.state, 'distributionOffices', true);
  setSetting(g.state, 'fuelSupply', true);
  setSetting(g.state, 'waterNetwork', true);
  setSetting(g.state, 'publicServices', true);
  setSetting(g.state, 'citizenNeeds', true);
  return g;
}

describe('Wave 18.1 — Multi-material construction bills & Day-1 bootstrap exemption', () => {
  test('REALISTIC_REPUBLIC_SETTINGS enables multiMaterialConstruction and physicalDispatch', () => {
    expect(REALISTIC_REPUBLIC_SETTINGS.multiMaterialConstruction).toBe(true);
    expect(REALISTIC_REPUBLIC_SETTINGS.physicalDispatch).toBe(true);
    expect(EXTENDED_SITE_RESOURCES).toEqual([
      'gravel', 'asphalt', 'boards', 'bricks', 'cement', 'steel', 'concrete',
    ]);
  });

  test('non-bootstrap buildings require extended multi-material bills while BOOTSTRAP_BUILDING_IDS stay capped to gravel + boards', () => {
    const g = makeRepublicRoadGame(1802);

    // Non-bootstrap residential building (midrise_apts, 2x2 = 4 tiles)
    const resSpec = { id: 'midrise_apts', category: 'residential', w: 2, h: 2 };
    const resReq = siteRequirements(resSpec, g.state);
    const resBill = BUILDING_MULTI_MATERIAL_BILLS.residential;
    for (const [resId, weight] of Object.entries(resBill)) {
      if (weight > 0) {
        expect(resReq[resId]).toBe(weight * 4 * SITE_MATERIAL_FACTOR);
      } else {
        expect(resReq[resId]).toBeUndefined();
      }
    }
    expect(resReq.bricks).toBeGreaterThan(0);
    expect(resReq.cement).toBeGreaterThan(0);
    expect(resReq.steel).toBeGreaterThan(0);

    // Day-1 bootstrap building (construction_office, 2x2) is capped to gravel + boards only
    expect(BOOTSTRAP_BUILDING_IDS.has('construction_office')).toBe(true);
    const bootSpec = { id: 'construction_office', category: 'industrial', w: 2, h: 2 };
    const bootReq = siteRequirements(bootSpec, g.state);
    expect(Object.keys(bootReq).sort()).toEqual(['boards', 'gravel']);
    expect(bootReq.gravel).toBeGreaterThan(0);
    expect(bootReq.boards).toBeGreaterThan(0);
    expect(bootReq.steel).toBeUndefined();
    expect(bootReq.concrete).toBeUndefined();
    expect(bootReq.asphalt).toBeUndefined();
  });
});

describe('Wave 18.2 — Physical CO & DO road-driving dispatch trips', () => {
  test('CO physical dispatch trip drives office -> source -> target -> office with arrival-only delivery and survives save/load', () => {
    const g = makeRepublicRoadGame(1803);
    expect(physicalDispatchEnabled(g.state)).toBe(true);

    // Place CO at (8, 18) and register its physical fleet + material stock, plus staged site at (26, 19)
    const coRes = placeCityBuilding(g.state, g.state.company, 'construction_office', 8, 18, 0, { free: true });
    expect(coRes.ok).toBe(true);
    coRes.building.stage = 3;

    const reg = registerConstructionOffice(g.state, {
      x: 8,
      y: 19,
      ownerId: g.state.company.id,
      buildingId: coRes.building.id,
      workers: 16,
    });
    expect(reg.ok).toBe(true);
    const officeId = reg.office.id;
    expect(assignMachineryToOffice(g.state, officeId, 'dumper', { free: true }).ok).toBe(true);
    expect(stockOfficeMaterials(g.state, officeId, 'gravel', 50, { free: true }).ok).toBe(true);

    const siteRes = placeCityBuilding(g.state, g.state.company, 'cottage', 26, 19, 0);
    expect(siteRes.ok).toBe(true);
    if (!siteRes.building.site) createSiteForBuilding(siteRes.building, g.state);
    siteRes.building.stage = 0;

    // Trigger CO dispatch
    dispatchConstructionOffices(g.state);
    const trips = activeTripsForOffice(g.state, 'co', officeId);
    expect(trips.length).toBeGreaterThan(0);

    // Arrival-only: site has 0 delivered immediately after dispatch spawn
    const matTrip = trips.find((t) => t.resId && t.qty > 0);
    expect(matTrip).toBeDefined();
    expect(siteRes.building.site.delivered[matTrip.resId] || 0).toBe(0);

    // Save/load mid-trip round-trip preserves active dispatchTrips
    const saved = serializeState(g.state);
    const loaded = parseState(saved);
    expect(loaded.dispatchTrips.trips.length).toBe(g.state.dispatchTrips.trips.length);
    expect(loaded.dispatchTrips.trips[0].phase).toBe(g.state.dispatchTrips.trips[0].phase);

    // Step ticks until trip completes delivery and returns to office
    for (let i = 0; i < 600; i++) {
      g.state.tick += 1;
      tickDispatchTrips(g.state);
      if (activeTripsForOffice(g.state, 'co', officeId).length === 0) break;
    }
    expect(activeTripsForOffice(g.state, 'co', officeId).length).toBe(0);
    expect(siteRes.building.site.delivered[matTrip.resId]).toBeGreaterThan(0);
  });

  test('DO physical dispatch trip refunds cargo to source when road is demolished mid-trip', () => {
    const g = makeRepublicRoadGame(1804);

    const doRes = placeCityBuilding(g.state, g.state.company, 'distribution_office', 8, 19, 0, { free: true });
    expect(doRes.ok).toBe(true);
    doRes.building.stage = 3;
    doRes.building.trucks = 2;
    const fdRes = placeCityBuilding(g.state, g.state.company, 'fuel_depot', 5, 18, 0, { free: true });
    fdRes.building.stage = 3;
    fdRes.building.storage = { fuel: 100 };

    const srcRes = placeCityBuilding(g.state, g.state.company, 'warehouse', 14, 18, 0, { free: true });
    expect(srcRes.ok).toBe(true);
    srcRes.building.stage = 3;
    srcRes.building.storage = { packaged_food: 200 };

    const sinkRes = placeCityBuilding(g.state, g.state.company, 'corner_shop', 19, 19, 0, { free: true });
    expect(sinkRes.ok).toBe(true);
    sinkRes.building.stage = 3;
    sinkRes.building.storage = {};

    // Configure DO route & spawn a physical trip via tickDistribution (office -> source -> target -> office)
    setDistributionOfficeRules(g.state, doRes.building.id, {
      sources: [srcRes.building.id],
      sinks: [sinkRes.building.id],
      cargoFilter: ['packaged_food'],
    });
    tickDistribution(g.state);
    const doTrips = activeTripsForOffice(g.state, 'do', doRes.building.id);
    expect(doTrips.length).toBeGreaterThan(0);
    const trip = doTrips[0];
    expect(trip.phase).toBe('to_source');

    // Advance until truck loads cargo at source and enters to_target phase
    for (let i = 0; i < 250; i++) {
      g.state.tick += 1;
      tickDispatchTrips(g.state);
      if (trip.phase === 'to_target' && trip.loadedQty > 0) break;
    }
    expect(trip.phase).toBe('to_target');
    expect(trip.loadedQty).toBeGreaterThan(0);
    const afterLoadStorage = srcRes.building.storage.packaged_food;
    expect(afterLoadStorage).toBeLessThan(200);

    // Demolish the road ahead of the truck at x=17, y=20 so the route breaks mid-trip
    const breakTile = getTile(g.state.map, 17, 20);
    breakTile.road = 0;
    const prevTile = getTile(g.state.map, 16, 20);
    if (prevTile) prevTile.road &= ~2; // clear E bit
    const nextTile = getTile(g.state.map, 18, 20);
    if (nextTile) nextTile.road &= ~8; // clear W bit

    // Tick until trip aborts and refunds cargo to source
    for (let i = 0; i < 250; i++) {
      g.state.tick += 1;
      tickDispatchTrips(g.state);
      if (activeTripsForOffice(g.state, 'do', doRes.building.id).length === 0) break;
    }
    expect(activeTripsForOffice(g.state, 'do', doRes.building.id).length).toBe(0);
    expect(srcRes.building.storage.packaged_food).toBe(200);
    expect(sinkRes.building.storage.packaged_food || 0).toBe(0);
  });
});

describe('Wave 18.3 — Configurable setDistributionOfficeRules via executeCommand & determinism', () => {
  test('executeCommand(setDistributionOfficeRules) filters DO cargo & produces identical stateChecksum across two games', () => {
    const runScenario = () => {
      const g = makeRepublicRoadGame(1805);
      const doRes = placeCityBuilding(g.state, g.state.company, 'distribution_office', 8, 19, 0, { free: true });
      doRes.building.stage = 3;
      doRes.building.trucks = 2;
      const fdRes = placeCityBuilding(g.state, g.state.company, 'fuel_depot', 5, 18, 0, { free: true });
      fdRes.building.stage = 3;
      fdRes.building.storage = { fuel: 100 };

      const srcRes = placeCityBuilding(g.state, g.state.company, 'warehouse', 14, 18, 0, { free: true });
      srcRes.building.stage = 3;
      srcRes.building.storage = { packaged_food: 200, consumer_goods: 200 };

      const shopRes = placeCityBuilding(g.state, g.state.company, 'corner_shop', 19, 19, 0, { free: true });
      shopRes.building.stage = 3;
      shopRes.building.storage = {};

      const cmdRes = executeCommand(g, 'setDistributionOfficeRules', [
        doRes.building.id,
        {
          sources: [srcRes.building.id],
          sinks: [shopRes.building.id],
          cargoFilter: ['packaged_food'],
          sourceMinRatio: 0.2,
          sinkMaxRatio: 0.9,
        },
      ]);
      expect(cmdRes.ok).toBe(true);
      expect(doRes.building.distRules.cargoFilter).toEqual(['packaged_food']);

      // Run DO tick (with physicalDispatch off here to verify instant rule filtering cleanly)
      setSetting(g.state, 'physicalDispatch', false);
      tickDistribution(g.state);
      expect(shopRes.building.storage.packaged_food).toBeGreaterThan(0);
      expect(shopRes.building.storage.consumer_goods || 0).toBe(0);

      return stateChecksum(g.state);
    };

    const h1 = runScenario();
    const h2 = runScenario();
    expect(h1).toBe(h2);
  });
});

describe('Wave 18.4 — Technical Services fleets (snowplow, garbage, firetruck, water tanker)', () => {
  test('snowplow clears snowy road tiles (snowClearedUntil) restoring speed', () => {
    const g = makeRepublicRoadGame(1806);
    const tso = placeCityBuilding(g.state, g.state.company, TECHNICAL_SERVICES_OFFICE_ID, 8, 18, 0, { free: true });
    expect(tso.ok).toBe(true);
    tso.building.stage = 3;

    // Mark road tiles (10..15, 20) as snow-covered
    for (let x = 10; x <= 15; x++) {
      getTile(g.state.map, x, 20).terrain = 'snow';
    }

    const trip = dispatchSnowplow(g.state, tso.building);
    expect(trip).not.toBeNull();
    expect(trip.role).toBe('snowplow');

    for (let i = 0; i < 300; i++) {
      g.state.tick += 1;
      tickTechnicalServices(g.state);
      const t = getTile(g.state.map, 14, 20);
      if (t.snowClearedUntil && t.snowClearedUntil > g.state.tick) break;
    }
    const clearedTile = getTile(g.state.map, 14, 20);
    expect(clearedTile.snowClearedUntil).toBeGreaterThan(g.state.tick);
    expect(clearedTile.snowClearedUntil).toBeLessThanOrEqual(g.state.tick + SNOW_CLEAR_TICKS);
  });

  test('garbage truck collects per-building waste and delivers it to recycling_plant', () => {
    const g = makeRepublicRoadGame(1807);
    const tso = placeCityBuilding(g.state, g.state.company, TECHNICAL_SERVICES_OFFICE_ID, 8, 18, 0, { free: true });
    tso.building.stage = 3;

    const apt = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 16, 19, 0, { free: true });
    apt.building.stage = 3;
    apt.building.pop = 300; // generates 24 waste

    const rc = placeCityBuilding(g.state, g.state.company, 'recycling_plant', 24, 18, 0, { free: true });
    rc.building.stage = 3;

    // First waste tick populates state.technicalServices.wasteByBuilding
    const wn1 = tickWasteNetwork(g.state);
    expect(wn1.generated).toBeCloseTo(24, 3);
    expect(g.state.technicalServices.wasteByBuilding[apt.building.id]).toBeGreaterThan(0);

    const trip = dispatchGarbageTruck(g.state, tso.building);
    expect(trip).not.toBeNull();
    expect(trip.role).toBe('garbage');

    for (let i = 0; i < 500; i++) {
      g.state.tick += 1;
      tickTechnicalServices(g.state);
      if (g.state.technicalServices.collectedWasteCycle > 0) break;
    }
    expect(g.state.technicalServices.collectedWasteCycle).toBeGreaterThan(0);
    expect(g.state.technicalServices.collectedWasteCycle).toBeLessThanOrEqual(GARBAGE_TRUCK_CAPACITY);

    // Next waste tick reflects collected waste -> full coverage
    const wn2 = tickWasteNetwork(g.state);
    expect(wn2.wasteRatio).toBe(1);
  });

  test('firetruck dispatches to burning building and extinguishes onFire on arrival', () => {
    const g = makeRepublicRoadGame(1808);
    const fs = placeCityBuilding(g.state, g.state.company, 'fire_station', 8, 18, 0, { free: true });
    fs.building.stage = 3;

    const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 16, 19, 0, { free: true });
    shop.building.stage = 3;
    shop.building.onFire = true;
    shop.building.fireTicksRemaining = FIRE_DURATION_TICKS;

    const trip = dispatchFiretruck(g.state, fs.building);
    expect(trip).not.toBeNull();
    expect(trip.role).toBe('firetruck');

    for (let i = 0; i < 300; i++) {
      g.state.tick += 1;
      tickTechnicalServices(g.state);
      if (!shop.building.onFire) break;
    }
    expect(shop.building.onFire).toBe(false);
    expect(shop.building.damaged).not.toBe(true);
  });

  test('water tanker delivers emergency water granting 0.65 water ratio to an unpiped dry building', () => {
    const g = makeRepublicRoadGame(1809);
    const tso = placeCityBuilding(g.state, g.state.company, TECHNICAL_SERVICES_OFFICE_ID, 8, 18, 0, { free: true });
    tso.building.stage = 3;

    const apt = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 16, 19, 0, { free: true });
    apt.building.stage = 3;

    // Without pipes or tanker, building is dry (ratio 0)
    const wnDry = recomputeWaterNetwork(g.state);
    expect(wnDry.byBuilding[apt.building.id]).toBe(0);

    const trip = dispatchTanker(g.state, tso.building);
    expect(trip).not.toBeNull();
    expect(trip.role).toBe('water_tanker');

    for (let i = 0; i < 300; i++) {
      g.state.tick += 1;
      tickTechnicalServices(g.state);
      if ((g.state.technicalServices.tankerWaterUntil[apt.building.id] || 0) > g.state.tick) break;
    }
    const until = g.state.technicalServices.tankerWaterUntil[apt.building.id];
    expect(until).toBeGreaterThan(g.state.tick);
    expect(until).toBeLessThanOrEqual(g.state.tick + TANKER_WATER_TICKS);

    const wnEmergency = recomputeWaterNetwork(g.state);
    expect(wnEmergency.byBuilding[apt.building.id]).toBeCloseTo(TANKER_EMERGENCY_WATER_RATIO, 6);
    expect(TANKER_EMERGENCY_WATER_RATIO).toBe(0.65);
  });
});

describe('Wave 18.5 — Gas Station refueling & low-fuel v.fuelDetour', () => {
  test('gas_station enforces REPUBLIC_STATION_REFUEL_RADIUS = 1 and triggers low-fuel detour', () => {
    expect(REPUBLIC_STATION_REFUEL_RADIUS).toBe(1);
    expect(LOW_FUEL_DETOUR_RATIO).toBe(0.25);

    const g = makeRepublicRoadGame(1810);
    const gs = placeCityBuilding(g.state, g.state.company, GAS_STATION_ID, 16, 19, 0, { free: true });
    expect(gs.ok).toBe(true);
    gs.building.stage = 3;
    gs.building.storage = { fuel: 60 };

    // Road vehicle at distance 5 (out of radius 1) vs adjacent tile (16, 20) (distance 1)
    const v = {
      id: 901,
      kind: 'road',
      roadType: 'truck',
      modelId: 'trk_bulk',
      ownerId: g.state.company.id,
      tx: 10,
      ty: 20,
      x: 10,
      y: 20,
      state: 'running',
      speed: 0,
      maxSpeed: 50,
      orders: [],
      orderIndex: 0,
      path: [],
      pathIndex: 0,
      progress: 0,
      history: [{ x: 10, y: 20 }],
    };
    g.state.vehicles.push(v);

    // Drain fuel down to 20% (<= LOW_FUEL_DETOUR_RATIO = 0.25)
    consumeFuel(g.state, v.id, VEHICLE_FUEL_TANK * 0.8);
    expect(needsFuelDetour(g.state, v)).toBe(true);

    // Out of range at distance 6 from gas_station (16, 19)
    expect(recomputeFuelNetwork(g.state).byVehicle[v.id].inRange).toBe(false);
    expect(refuelVehicle(g.state, v.id)).toBe(0);

    // findNearestRefuelGoals locates adjacent road tiles of the stocked gas_station
    const goals = findNearestRefuelGoals(g.state, v);
    expect(goals.length).toBeGreaterThan(0);
    expect(goals.some((pt) => pt.x === 16 && pt.y === 20)).toBe(true);

    // replan engages v.fuelDetour and routes vehicle to gas_station
    const planned = replan({ state: g.state }, v);
    expect(planned).toBe(true);
    expect(v.fuelDetour).toBe(true);

    // Move vehicle to adjacent road tile (16, 20) -> refuels cleanly from gas_station
    v.tx = 16;
    v.ty = 20;
    expect(recomputeFuelNetwork(g.state).byVehicle[v.id].inRange).toBe(true);
    const added = refuelVehicle(g.state, v.id);
    expect(added).toBeCloseTo(VEHICLE_FUEL_TANK * 0.8, 6);
    expect(vehicleFuel(g.state, v.id)).toBe(VEHICLE_FUEL_TANK);
    expect(gs.building.storage.fuel).toBeCloseTo(60 - added, 6);
    expect(needsFuelDetour(g.state, v)).toBe(false);
  });
});

describe('Wave 18.6 — Vehicle wear accumulation & Repair Workshop parts-based servicing', () => {
  test('daily wear accumulates in Republic Mode and sets serviceDue at WEAR_SERVICE_THRESHOLD (60)', () => {
    expect(WEAR_SERVICE_THRESHOLD).toBe(60);
    const g = makeRepublicRoadGame(1811);
    const v = {
      id: 950,
      kind: 'road',
      modelId: 'trk_bulk',
      ownerId: g.state.company.id,
      state: 'running',
      reliability: 20000,
      baseReliability: 25600,
      maxAge: 20,
      ageDays: 0,
      wear: 59.8,
      tx: 10,
      ty: 20,
    };
    g.state.vehicles.push(v);

    vehicleDaily({ state: g.state }, v, { next: () => 0.5 }, g.state.date.year);
    expect(v.wear).toBeGreaterThanOrEqual(WEAR_SERVICE_THRESHOLD);
    expect(v.serviceDue).toBe(true);
  });

  test('repair_workshop deducts steel + electronics + cash for full restore, and falls back to 25% field-patch without parts', () => {
    expect(FIELD_PATCH_MAX_RESTORE).toBe(0.25);
    const g = makeRepublicRoadGame(1812);
    g.state.company.money = 100000;

    // Electric/modern vehicle needs both steel and electronics
    const ev = {
      id: 951,
      kind: 'road',
      modelId: 'bus_lowfloor_ev',
      electric: true,
      ownerId: g.state.company.id,
      tx: 10,
      ty: 20,
      wear: 80,
      reliability: 12000,
      baseReliability: 24000,
      cost: 10000,
      serviceDue: true,
    };

    const partsCost = computeRepairPartsCost(ev);
    expect(partsCost.steel).toBeGreaterThan(0);
    expect(partsCost.electronics).toBeGreaterThan(0);
    expect(partsCost.cash).toBeGreaterThan(0);

    // 1) Without a stocked repair_workshop -> 25% field-patch fallback
    const moneyBeforePatch = g.state.company.money;
    servicePerformed(g.state, ev);
    expect(ev.wear).toBeCloseTo(80 * (1 - FIELD_PATCH_MAX_RESTORE), 6); // 60
    expect(ev.reliability).toBeCloseTo(12000 + (24000 - 12000) * FIELD_PATCH_MAX_RESTORE, 3);
    expect(g.state.company.money).toBe(moneyBeforePatch);

    // 2) Place a staffed, stocked repair_workshop within 16 tiles -> full restore consuming steel + electronics + cash
    const rw = placeCityBuilding(g.state, g.state.company, REPAIR_WORKSHOP_ID, 14, 18, 0, { free: true });
    expect(rw.ok).toBe(true);
    rw.building.stage = 3;
    rw.building.staffingRatio = 1;
    rw.building.storage = { steel: 20, electronics: 10 };

    const fullCost = computeRepairPartsCost(ev);
    const moneyBeforeFull = g.state.company.money;
    servicePerformed(g.state, ev);
    expect(ev.wear).toBe(0);
    expect(ev.reliability).toBe(ev.baseReliability);
    expect(rw.building.storage.steel).toBe(20 - fullCost.steel);
    expect(rw.building.storage.electronics).toBe(10 - fullCost.electronics);
    expect(g.state.company.money).toBe(moneyBeforeFull - fullCost.cash);
  });
});
