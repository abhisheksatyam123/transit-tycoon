/**
 * Wave 1 Track A — Utilities Enforcement tests:
 *  1. Power Grid: Republic Mode expanded consumer scope + per-substation load clamping
 *     while Classic Mode stays 100% byte-identical.
 *  2. Water & Sewage: Republic Mode residential per-capita demand + 0.8x actual-consumption
 *     sewage loop + `untreatedSewage` exposure while Classic Mode stays unchanged.
 *  3. Fuel Network: Republic Mode always-on Day-1 burn (electric exemption intact) +
 *     6-tile proximity refueling at stocked `fuel_depot`s or active border `customs_house`.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import {
  recomputePowerGrid,
  powerRatio,
  powerStatus,
  SUBSTATION_CAPACITY,
} from '../js/simulation/powerGrid.js';
import {
  recomputeWaterNetwork,
  waterRatio,
  WATER_DEMAND_PER_JOB,
} from '../js/simulation/waterNetwork.js';
import {
  fuelActive,
  recomputeFuelNetwork,
  vehicleFuel,
  vehicleFuelRatio,
  consumeFuel,
  refuelVehicle,
  tickFuel,
  REPUBLIC_FUEL_RADIUS,
} from '../js/simulation/fuel.js';
import {
  POWER_PLANT_ID,
  POWER_PLANT_CAPACITY,
  SUBSTATION_ID,
  WATER_PUMP_ID,
  WATER_TOWER_ID,
  SEWAGE_PLANT_ID,
  WATER_PUMP_CAPACITY,
  SEWAGE_PLANT_CAPACITY,
} from '../js/config/supplyBuildings.js';
import {
  FUEL_DEPOT_ID,
  FUEL_PER_TRIP,
  FUEL_RADIUS,
  VEHICLE_FUEL_TANK,
} from '../js/config/fuelBuildings.js';
import { CUSTOMS_HOUSE_ID } from '../js/config/customsBuildings.js';
import { TICKS_PER_DAY } from '../js/simulation/constants.js';

function makePowerState(buildings, { republicMode = true } = {}) {
  return {
    settings: { powerGrid: true, republicMode },
    cityBuildings: buildings,
  };
}

function makeWaterState(buildings, { republicMode = true } = {}) {
  return {
    settings: { waterNetwork: true, republicMode },
    cityBuildings: buildings,
  };
}

function makeFuelState({ tick = 0, vehicles = [], buildings = [], republicMode = true, money = 10000 } = {}) {
  return {
    tick,
    company: { money },
    settings: { fuelSupply: true, republicMode },
    vehicles,
    cityBuildings: buildings,
  };
}

describe('Track A1 — Power Grid enforcement (Republic vs Classic)', () => {
  test('Classic Mode keeps extractors, pumps, research, shops, and housing unpowered-exempt and omits Republic fields', () => {
    const state = makePowerState(
      [
        { id: 1, buildingId: 'iron_mine', originX: 10, originY: 10, stage: 3 },
        { id: 2, buildingId: 'bauxite_mine', originX: 12, originY: 10, stage: 3 },
        { id: 3, buildingId: 'coal_mine', originX: 14, originY: 10, stage: 3 },
        { id: 4, buildingId: WATER_PUMP_ID, originX: 16, originY: 10, stage: 3 },
        { id: 5, buildingId: 'university', originX: 18, originY: 10, stage: 3 },
        { id: 6, buildingId: 'corner_shop', originX: 20, originY: 10, stage: 3 },
        { id: 7, buildingId: 'midrise_apts', originX: 22, originY: 10, stage: 3 },
        { id: 8, buildingId: 'steel_mill', originX: 24, originY: 10, stage: 3 },
      ],
      { republicMode: false },
    );

    const pg = recomputePowerGrid(state);
    expect(pg).toEqual({ networks: [], byBuilding: { 8: 0 }, unpowered: 1 });
    expect(pg.substationLoad).toBeUndefined();
    expect(pg.overloadedSubstations).toBeUndefined();
    for (const id of [1, 2, 3, 4, 5, 6, 7]) {
      expect(powerRatio(state, id)).toBe(1);
      expect(powerStatus(state, id).kind).toBe('none');
    }
    expect(powerRatio(state, 8)).toBe(0);
  });

  test('Republic Mode wires Tier-1 extractors, water pumps, research, commercial, and residential consumers with exact MW demand', () => {
    const buildings = [
      { id: 100, buildingId: POWER_PLANT_ID, originX: 10, originY: 10, stage: 3, lastRan: true },
      { id: 101, buildingId: POWER_PLANT_ID, originX: 14, originY: 10, stage: 3, lastRan: true },
      { id: 102, buildingId: POWER_PLANT_ID, originX: 18, originY: 10, stage: 3, lastRan: true },
      { id: 103, buildingId: POWER_PLANT_ID, originX: 22, originY: 10, stage: 3, lastRan: true },
      // Substation with high custom cap so we test pure consumer demand without overload clamping
      { id: 200, buildingId: SUBSTATION_ID, originX: 20, originY: 15, stage: 3, powerCapacity: 2000 },
      { id: 1, buildingId: 'iron_mine', originX: 20, originY: 16, stage: 3 },       // 110 jobs
      { id: 2, buildingId: 'bauxite_mine', originX: 21, originY: 16, stage: 3 },    // 115 jobs
      { id: 3, buildingId: 'coal_mine', originX: 22, originY: 16, stage: 3 },       // 120 jobs
      { id: 4, buildingId: WATER_PUMP_ID, originX: 20, originY: 17, stage: 3 },     // 20 jobs
      { id: 5, buildingId: 'university', originX: 21, originY: 17, stage: 3 },      // 220 jobs
      { id: 6, buildingId: 'research_lab', originX: 22, originY: 17, stage: 3 },    // 180 jobs
      { id: 7, buildingId: 'school', originX: 19, originY: 16, stage: 3 },          // 65 jobs
      { id: 8, buildingId: 'tech_campus', originX: 18, originY: 16, stage: 3 },     // 420 jobs
      { id: 9, buildingId: 'corner_shop', originX: 19, originY: 15, stage: 3 },     // 24 jobs
      { id: 10, buildingId: 'cottage', originX: 20, originY: 14, stage: 3 },        // pop 18 -> ceil(4.5)=5
      { id: 11, buildingId: 'midrise_apts', originX: 21, originY: 14, stage: 3 },   // pop 140 -> ceil(35)=35
      // Out-of-range mine should be unpowered (ratio 0)
      { id: 12, buildingId: 'coal_mine', originX: 80, originY: 80, stage: 3 },
    ];
    const state = makePowerState(buildings, { republicMode: true });
    const pg = recomputePowerGrid(state);

    const expectedDemand = 110 + 115 + 120 + 20 + 220 + 180 + 65 + 420 + 24 + 5 + 35; // 1314
    expect(pg.networks).toHaveLength(1);
    expect(pg.networks[0].supply).toBe(4 * POWER_PLANT_CAPACITY); // 1600
    expect(pg.networks[0].demand).toBe(expectedDemand);
    expect(pg.networks[0].ratio).toBe(1);
    expect(pg.substationLoad[200]).toBeCloseTo(expectedDemand / 2000, 10);
    expect(pg.overloadedSubstations).toEqual([]);

    for (let id = 1; id <= 11; id++) {
      expect(powerRatio(state, id)).toBe(1);
      expect(powerStatus(state, id).kind).toBe('consumer');
      expect(powerStatus(state, id).covered).toBe(true);
    }
    expect(powerRatio(state, 12)).toBe(0);
    expect(powerStatus(state, 12)).toEqual({
      kind: 'consumer',
      ratio: 0,
      covered: false,
      generating: 0,
      capacity: 0,
    });
    expect(pg.unpowered).toBe(1);
  });

  test('Republic Mode clamps downstream powerRatio on overloaded substations and reports overloadedSubstations', () => {
    // 2 running plants = 800 MW supply >= 680 + 120 = 800 MW total demand -> net.ratio === 1.
    // Substation 10 serves 2 steel mills (680 MW > 400 MW cap -> load 1.7 -> clamped to 400/680).
    // Substation 11 serves 1 coal mine (120 MW <= 400 MW cap -> load 0.3 -> ratio stays 1).
    const state = makePowerState(
      [
        { id: 1, buildingId: POWER_PLANT_ID, originX: 10, originY: 10, stage: 3, lastRan: true },
        { id: 2, buildingId: POWER_PLANT_ID, originX: 14, originY: 10, stage: 3, lastRan: true },
        { id: 10, buildingId: SUBSTATION_ID, originX: 16, originY: 12, stage: 3 },
        { id: 11, buildingId: SUBSTATION_ID, originX: 30, originY: 12, stage: 3 },
        { id: 20, buildingId: 'steel_mill', originX: 15, originY: 12, stage: 3 }, // 340 MW -> sub 10
        { id: 21, buildingId: 'steel_mill', originX: 17, originY: 12, stage: 3 }, // 340 MW -> sub 10
        { id: 22, buildingId: 'coal_mine', originX: 30, originY: 13, stage: 3 },  // 120 MW -> sub 11
      ],
      { republicMode: true },
    );

    const pg = recomputePowerGrid(state);
    expect(pg.networks).toHaveLength(1);
    expect(pg.networks[0].ratio).toBe(1);
    expect(pg.substationLoad[10]).toBeCloseTo(680 / SUBSTATION_CAPACITY, 10);
    expect(pg.substationLoad[11]).toBeCloseTo(120 / SUBSTATION_CAPACITY, 10);
    expect(pg.overloadedSubstations).toEqual([10]);
    expect(powerRatio(state, 20)).toBeCloseTo(SUBSTATION_CAPACITY / 680, 10);
    expect(powerRatio(state, 21)).toBeCloseTo(SUBSTATION_CAPACITY / 680, 10);
    expect(powerRatio(state, 22)).toBe(1);
  });
});

describe('Track A2 — Water & Sewage enforcement (Republic vs Classic)', () => {
  test('Classic Mode keeps residential water demand at 0 and omits untreatedSewage', () => {
    const state = makeWaterState(
      [
        { id: 1, buildingId: WATER_PUMP_ID, originX: 10, originY: 10, stage: 3, lastRan: true },
        { id: 2, buildingId: WATER_TOWER_ID, originX: 16, originY: 10, stage: 3 },
        { id: 3, buildingId: 'midrise_apts', originX: 17, originY: 10, stage: 3 }, // pop 140, jobs 0
      ],
      { republicMode: false },
    );
    const wn = recomputeWaterNetwork(state);
    expect(wn.networks[0].demand).toBe(0);
    expect(wn.networks[0].sewageDemand).toBe(0);
    expect(wn.untreatedSewage).toBeUndefined();
    expect(waterRatio(state, 3)).toBe(1);
  });

  test('Republic Mode charges residential per-capita water demand (ceil(pop * 0.2) + jobs * WATER_DEMAND_PER_JOB)', () => {
    const state = makeWaterState(
      [
        { id: 1, buildingId: WATER_PUMP_ID, originX: 10, originY: 10, stage: 3, lastRan: true },
        { id: 2, buildingId: WATER_TOWER_ID, originX: 16, originY: 10, stage: 3 },
        { id: 3, buildingId: 'cottage', originX: 16, originY: 11, stage: 3 },         // pop 18 -> ceil(3.6)=4
        { id: 4, buildingId: 'midrise_apts', originX: 17, originY: 10, stage: 3 },    // pop 140 -> 28
        { id: 5, buildingId: 'sky_residences', originX: 15, originY: 10, stage: 3 },  // pop 540 (108) + jobs 40 = 148
        { id: 6, buildingId: 'corner_shop', originX: 16, originY: 9, stage: 3 },      // jobs 24 -> 24
      ],
      { republicMode: true },
    );
    const wn = recomputeWaterNetwork(state);
    const expectedDemand = 4 + 28 + (40 * WATER_DEMAND_PER_JOB + Math.ceil(540 * 0.2)) + 24; // 204
    expect(wn.networks[0].demand).toBe(expectedDemand);
    expect(wn.networks[0].ratio).toBe(1);
    // 0.8 * 204 = 163.2 sewage demand, 0 sewage plant capacity -> ratio 0, untreated 163.2
    expect(wn.networks[0].sewageDemand).toBe(163.2);
    expect(wn.networks[0].sewageRatio).toBe(0);
    expect(wn.untreatedSewage).toBe(163.2);
  });

  test('Republic Mode sewageDemand scales by 0.8 * actualWaterConsumed and sewage plants treat it', () => {
    // Demand = 340 + 340 + 148 = 828 > pump capacity 600 -> actualWaterConsumed = 600 -> sewageDemand = 480
    const stateNoPlant = makeWaterState(
      [
        { id: 1, buildingId: WATER_PUMP_ID, originX: 10, originY: 10, stage: 3, lastRan: true },
        { id: 2, buildingId: WATER_TOWER_ID, originX: 16, originY: 10, stage: 3 },
        { id: 3, buildingId: 'steel_mill', originX: 15, originY: 10, stage: 3 },
        { id: 4, buildingId: 'steel_mill', originX: 17, originY: 10, stage: 3 },
        { id: 5, buildingId: 'sky_residences', originX: 16, originY: 11, stage: 3 },
      ],
      { republicMode: true },
    );
    const wn1 = recomputeWaterNetwork(stateNoPlant);
    expect(wn1.networks[0].supply).toBe(WATER_PUMP_CAPACITY);
    expect(wn1.networks[0].demand).toBe(828);
    expect(wn1.networks[0].sewageDemand).toBe(480); // 0.8 * 600
    expect(wn1.networks[0].sewageRatio).toBe(0);
    expect(wn1.untreatedSewage).toBe(480);

    // Add a running sewage plant (600 capacity >= 480 sewageDemand) -> sewageRatio 1, untreatedSewage 0
    stateNoPlant.cityBuildings.push({
      id: 6,
      buildingId: SEWAGE_PLANT_ID,
      originX: 20,
      originY: 10,
      stage: 3,
      lastRan: true,
    });
    const wn2 = recomputeWaterNetwork(stateNoPlant);
    expect(wn2.networks[0].sewageCapacity).toBe(SEWAGE_PLANT_CAPACITY);
    expect(wn2.networks[0].sewageDemand).toBe(480);
    expect(wn2.networks[0].sewageRatio).toBe(1);
    expect(wn2.untreatedSewage).toBe(0);

    // Partial treatment: 2 pumps (1200 supply) + 1000 demand -> actualWaterConsumed 1000 -> sewageDemand 800 vs 600 cap
    const statePartial = makeWaterState(
      [
        { id: 1, buildingId: WATER_PUMP_ID, originX: 10, originY: 10, stage: 3, lastRan: true },
        { id: 2, buildingId: WATER_PUMP_ID, originX: 12, originY: 10, stage: 3, lastRan: true },
        { id: 3, buildingId: WATER_TOWER_ID, originX: 16, originY: 10, stage: 3 },
        { id: 4, buildingId: SEWAGE_PLANT_ID, originX: 20, originY: 10, stage: 3, lastRan: true },
        { id: 5, buildingId: 'steel_mill', originX: 15, originY: 10, stage: 3, jobs: 1000 },
      ],
      { republicMode: true },
    );
    const wn3 = recomputeWaterNetwork(statePartial);
    expect(wn3.networks[0].sewageDemand).toBe(800);
    expect(wn3.networks[0].sewageRatio).toBeCloseTo(600 / 800, 10);
    expect(wn3.untreatedSewage).toBe(200);
  });
});

describe('Track A3 — Fuel Network enforcement (Republic vs Classic)', () => {
  test('Republic Mode burns liquid fuel from Day 1 with 0 depots while keeping electric vehicles 100% exempt', () => {
    const s = makeFuelState({
      republicMode: true,
      vehicles: [
        { id: 1, modelId: 'eng_thunder', kind: 'train', tx: 10, ty: 10, state: 'running' },
        { id: 2, modelId: 'eng_volt', kind: 'train', tx: 10, ty: 10, state: 'running' },
        { id: 3, modelId: 'bus_lowfloor_ev', kind: 'road', roadType: 'bus', tx: 10, ty: 10, state: 'running' },
        { id: 4, modelId: 'tram_electric', kind: 'road', roadType: 'tram', tx: 10, ty: 10, state: 'running' },
      ],
      buildings: [],
    });

    expect(fuelActive(s)).toBe(true);
    const day1 = tickFuel(s, { force: true });
    s.tick += TICKS_PER_DAY;
    expect(day1.ran).toBe(true);
    expect(day1.burned).toBe(FUEL_PER_TRIP);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK - FUEL_PER_TRIP);
    expect(vehicleFuelRatio(s, 1)).toBeCloseTo((VEHICLE_FUEL_TANK - FUEL_PER_TRIP) / VEHICLE_FUEL_TANK, 10);

    // Drain remaining 9 days -> diesel locomotive hits 0 and stalls; electrics untouched
    for (let d = 0; d < VEHICLE_FUEL_TANK; d++) {
      tickFuel(s, { force: true });
      s.tick += TICKS_PER_DAY;
    }
    expect(vehicleFuel(s, 1)).toBe(0);
    expect(vehicleFuelRatio(s, 1)).toBe(0);
    for (const evId of [2, 3, 4]) {
      expect(s.fuelNetwork.byVehicle[evId]).toBeUndefined();
      expect(vehicleFuel(s, evId)).toBe(VEHICLE_FUEL_TANK);
      expect(vehicleFuelRatio(s, evId)).toBe(1);
    }
  });

  test('Republic Mode enforces 6-tile refueling proximity (vs 12 tiles in Classic Mode)', () => {
    expect(REPUBLIC_FUEL_RADIUS).toBe(6);
    expect(FUEL_RADIUS).toBe(12);

    // Distance 7: out of range in Republic Mode, in range in Classic Mode
    const repFar = makeFuelState({
      republicMode: true,
      vehicles: [{ id: 1, modelId: 'bus_city', tx: 10, ty: 10, state: 'running' }],
      buildings: [{ id: 50, buildingId: FUEL_DEPOT_ID, originX: 17, originY: 10, stage: 3, storage: { fuel: 50 } }],
    });
    consumeFuel(repFar, 1, 5);
    expect(recomputeFuelNetwork(repFar).byVehicle[1].inRange).toBe(false);
    expect(refuelVehicle(repFar, 1)).toBe(0);
    expect(vehicleFuel(repFar, 1)).toBe(5);

    // Distance 1 (adjacent road tile, Wave 18 REPUBLIC_STATION_REFUEL_RADIUS = 1): in range in Republic Mode -> refuels and decrements depot storage
    const repNear = makeFuelState({
      republicMode: true,
      vehicles: [{ id: 1, modelId: 'bus_city', tx: 10, ty: 10, state: 'running' }],
      buildings: [{ id: 50, buildingId: FUEL_DEPOT_ID, originX: 11, originY: 10, stage: 3, storage: { fuel: 50 } }],
    });
    consumeFuel(repNear, 1, 5);
    expect(recomputeFuelNetwork(repNear).byVehicle[1].inRange).toBe(true);
    expect(refuelVehicle(repNear, 1)).toBe(5);
    expect(vehicleFuel(repNear, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(repNear.cityBuildings[0].storage.fuel).toBe(45);

    // Classic Mode at distance 10 (<= 12): still refuels
    const classicMid = makeFuelState({
      republicMode: false,
      vehicles: [{ id: 1, modelId: 'bus_city', tx: 10, ty: 10, state: 'running' }],
      buildings: [{ id: 50, buildingId: FUEL_DEPOT_ID, originX: 20, originY: 10, stage: 3, storage: { fuel: 50 } }],
    });
    consumeFuel(classicMid, 1, 5);
    expect(recomputeFuelNetwork(classicMid).byVehicle[1].inRange).toBe(true);
    expect(refuelVehicle(classicMid, 1)).toBe(5);
  });

  test('Republic Mode allows refueling at an active border customs_house within <= 6 tiles (and ignores unfinished or distant ones)', () => {
    const s = makeFuelState({
      republicMode: true,
      vehicles: [
        { id: 1, modelId: 'trk_bulk', tx: 6, ty: 4, state: 'running' },   // dist 6 to customs 90
        { id: 2, modelId: 'trk_bulk', tx: 9, ty: 4, state: 'running' },   // dist > 6 to customs 90 (out of range)
        { id: 3, modelId: 'trk_bulk', tx: 30, ty: 30, state: 'running' }, // dist 1 to unfinished customs 91
      ],
      buildings: [
        { id: 90, buildingId: CUSTOMS_HOUSE_ID, originX: 0, originY: 4, stage: 3, storage: {} },
        { id: 91, buildingId: CUSTOMS_HOUSE_ID, originX: 31, originY: 30, stage: 2, storage: {} },
      ],
    });

    const r = tickFuel(s, { force: true });
    expect(r.burned).toBe(3 * FUEL_PER_TRIP);
    expect(r.refuelled).toBe(FUEL_PER_TRIP); // only vehicle 1 refuelled at active customs_house 90
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(s.fuelNetwork.byVehicle[1].depotId).toBe(90);
    expect(vehicleFuel(s, 2)).toBe(VEHICLE_FUEL_TANK - FUEL_PER_TRIP);
    expect(vehicleFuel(s, 3)).toBe(VEHICLE_FUEL_TANK - FUEL_PER_TRIP);
    expect(s.company.money).toBeLessThan(10000); // paid border customs refuel in Republic Mode

    // Classic Mode does NOT refuel at customs_house when there are 0 fuel_depots
    const classic = makeFuelState({
      republicMode: false,
      vehicles: [{ id: 1, modelId: 'trk_bulk', tx: 1, ty: 4, state: 'running' }],
      buildings: [{ id: 90, buildingId: CUSTOMS_HOUSE_ID, originX: 0, originY: 4, stage: 3, storage: {} }],
    });
    expect(fuelActive(classic)).toBe(false);
    expect(tickFuel(classic, { force: true }).burned).toBe(0);
  });

  test('Republic Mode skips an empty fuel_depot to refuel at a nearby stocked depot or customs_house within 6 tiles', () => {
    const s = makeFuelState({
      republicMode: true,
      vehicles: [{ id: 1, modelId: 'bus_city', tx: 10, ty: 10, state: 'running' }],
      buildings: [
        { id: 10, buildingId: FUEL_DEPOT_ID, originX: 11, originY: 10, stage: 3, storage: { fuel: 0 } }, // dist 1, empty
        { id: 20, buildingId: CUSTOMS_HOUSE_ID, originX: 13, originY: 10, stage: 3, storage: {} },       // dist 3, active
      ],
    });
    consumeFuel(s, 1, 6);
    expect(refuelVehicle(s, 1)).toBe(6);
    expect(vehicleFuel(s, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(s.fuelNetwork.byVehicle[1].depotId).toBe(20);
  });
});

describe('Track A4 — Determinism across Republic Mode utility networks', () => {
  test('identical Republic Mode setups produce identical powerGrid, waterNetwork, and fuelNetwork snapshots', () => {
    const run = () => {
      const g = flatGame(77);
      g.state.towns = [];
      g.buildRoad(6, 22, 48, 22);
      setSetting(g.state, 'republicMode', true);
      setSetting(g.state, 'powerGrid', true);
      setSetting(g.state, 'waterNetwork', true);
      setSetting(g.state, 'fuelSupply', true);
      const plant = placeCityBuilding(g.state, g.state.company, POWER_PLANT_ID, 8, 19, 0, { free: true }).building;
      plant.lastRan = true;
      placeCityBuilding(g.state, g.state.company, SUBSTATION_ID, 18, 21, 0, { free: true });
      const pump = placeCityBuilding(g.state, g.state.company, WATER_PUMP_ID, 12, 20, 0, { free: true }).building;
      pump.lastRan = true;
      placeCityBuilding(g.state, g.state.company, WATER_TOWER_ID, 20, 21, 0, { free: true });
      placeCityBuilding(g.state, g.state.company, 'iron_mine', 16, 20, 0, { free: true });
      placeCityBuilding(g.state, g.state.company, 'midrise_apts', 21, 21, 0, { free: true });
      g.state.vehicles = [{ id: 1, modelId: 'bus_city', tx: 10, ty: 22, state: 'running' }];
      recomputePowerGrid(g.state);
      recomputeWaterNetwork(g.state);
      tickFuel(g.state, { force: true });
      return JSON.stringify([g.state.powerGrid, g.state.waterNetwork, g.state.fuelNetwork]);
    };
    expect(run()).toBe(run());
  });
});
