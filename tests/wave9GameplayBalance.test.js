/**
 * Wave 9 Track A — Gameplay Economy, Fuel, Heating/Waste Balance & Five-Year Plan Fixes.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting, DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import {
  REPUBLIC_FUEL_RADIUS,
  refuelVehicleNearTile,
  recomputeFuelNetwork,
  consumeFuel,
  vehicleFuel,
  vehicleFuelRatio,
} from '../js/simulation/fuel.js';
import { FUEL_DEPOT_ID, VEHICLE_FUEL_TANK } from '../js/config/fuelBuildings.js';
import { CUSTOMS_HOUSE_ID } from '../js/config/customsBuildings.js';
import {
  HEATING_PLANT_CAPACITY,
  WASTE_PENALTY_THRESHOLD,
  WASTE_PENALTY_MAX,
  updateCitizenNeeds,
  creditShop,
} from '../js/simulation/citizenNeeds.js';
import { tickWasteNetwork } from '../js/simulation/wasteNetwork.js';
import {
  MACHINERY_ASSIGN_COST,
  registerConstructionOffice,
  assignMachineryToOffice,
} from '../js/simulation/constructionManager.js';
import {
  REPUBLIC_FIVE_YEAR_GOALS,
  researchStarted,
  utilityCoverageCount,
  industrialOutputTotal,
} from '../js/simulation/randomGoals.js';
import { TECH_BY_ID } from '../js/config/techTree.js';
import { initNationPopulation, tickNationCitizensDaily } from '../js/simulation/nationCitizens.js';

describe('Wave 9 Track A: Republic Fuel Radius, Footprint Refuel & 20% Limp-Home Crawl', () => {
  test('REPUBLIC_FUEL_RADIUS is 6 and refuelVehicleNearTile measures from nearest footprint tile', () => {
    expect(REPUBLIC_FUEL_RADIUS).toBe(6);

    // 3x2 customs_house at (10, 10) covers x=10..12, y=10..11.
    // Tile (18, 11) is Manhattan distance 6 from right-bottom corner (12, 11),
    // whereas from top-left origin (10, 10) it would be 9 (> 6).
    const state = {
      tick: 0,
      company: { money: 100000 },
      settings: { fuelSupply: true, republicMode: true },
      vehicles: [{ id: 1, modelId: 'trk_bulk', kind: 'road', tx: 40, ty: 40, state: 'running' }],
      cityBuildings: [
        { id: 101, buildingId: CUSTOMS_HOUSE_ID, originX: 10, originY: 10, stage: 3 },
      ],
    };

    recomputeFuelNetwork(state);
    consumeFuel(state, 1, 7);
    expect(vehicleFuel(state, 1)).toBe(3);

    // Distance 7 from right edge (19, 11) -> out of range (0 fuel)
    expect(refuelVehicleNearTile(state, state.vehicles[0], 19, 11)).toBe(0);
    expect(vehicleFuel(state, 1)).toBe(3);

    // Distance 6 from right edge (18, 11) -> refuels immediately to full tank
    expect(refuelVehicleNearTile(state, state.vehicles[0], 18, 11)).toBe(7);
    expect(vehicleFuel(state, 1)).toBe(VEHICLE_FUEL_TANK);

    // 2x2 fuel_depot at (20, 20) covers x=20..21, y=20..21.
    // Under Wave 18 Republic Mode, physical fuel stations require adjacent road tile (radius 1 -> (22, 21)).
    state.cityBuildings = [
      { id: 102, buildingId: FUEL_DEPOT_ID, originX: 20, originY: 20, stage: 3, storage: { fuel: 50 } },
    ];
    consumeFuel(state, 1, 6);
    expect(refuelVehicleNearTile(state, state.vehicles[0], 23, 21)).toBe(0);
    expect(refuelVehicleNearTile(state, state.vehicles[0], 22, 21)).toBe(6);
    expect(vehicleFuel(state, 1)).toBe(VEHICLE_FUEL_TANK);
    expect(state.cityBuildings[0].storage.fuel).toBe(44);
  });

  test('out-of-fuel vehicle in Republic Mode enters 20% limp-home crawl instead of permanent freeze', () => {
    const g = flatGame(17);
    setSetting(g.state, 'fuelSupply', true);
    setSetting(g.state, 'republicMode', true);
    expect(g.buildRoad(10, 30, 50, 30).ok).toBe(true);
    const sa = g.buildRoadStop(12, 30, 'bus');
    const sb = g.buildRoadStop(48, 30, 'bus');
    const dep = g.buildDepot(25, 31, 'road', 1);
    expect(sa.ok && sb.ok && dep.ok).toBe(true);

    const buy = g.buyVehicle(dep.depotId, { modelId: g.listModels('bus')[0].id });
    expect(buy.ok).toBe(true);
    const v = buy.vehicle;
    expect(g.setOrders(v.id, [{ stationId: sa.stationId, full: false }, { stationId: sb.stationId, full: false }]).ok).toBe(true);
    expect(g.startVehicle(v.id).ok).toBe(true);

    for (let i = 0; i < 400 && v.state !== 'running'; i++) g.step();
    expect(v.state).toBe('running');

    // Drain fuel tank completely
    consumeFuel(g.state, v.id, VEHICLE_FUEL_TANK);
    expect(vehicleFuelRatio(g.state, v.id)).toBe(0);

    const startTx = v.tx;
    const startPathIdx = v.pathIndex;
    const startProgress = v.progress;
    const limpCap = v.maxSpeed * 0.2;
    let maxObservedSpeed = 0;

    for (let i = 0; i < 80; i++) {
      g.step();
      if (v.state === 'running' && v.speed > maxObservedSpeed) {
        maxObservedSpeed = v.speed;
      }
    }

    // Vehicle kept moving (not bricked/frozen) and stayed capped at 20% limp-home speed
    const moved = v.tx !== startTx || v.pathIndex !== startPathIdx || v.progress !== startProgress;
    expect(moved).toBe(true);
    expect(maxObservedSpeed).toBeGreaterThan(0);
    expect(maxObservedSpeed).toBeLessThanOrEqual(limpCap + 1e-9);
  });
});

describe('Wave 9 Track A: Heating, Waste Exemption, Threshold & Machinery Cost', () => {
  test('Day-1 border customs_house generates 0 municipal waste', () => {
    const state = {
      settings: { republicMode: true },
      cityBuildings: [
        { id: 1, buildingId: CUSTOMS_HOUSE_ID, originX: 1, originY: 20, stage: 3 },
        { id: 2, buildingId: CUSTOMS_HOUSE_ID, originX: 60, originY: 20, stage: 3 },
      ],
    };
    const wn = tickWasteNetwork(state);
    expect(wn.generated).toBe(0);
    expect(wn.wasteRatio).toBe(1);
    expect(wn.overflow).toBe(false);
  });

  test('citizenNeeds applies wastePenalty only when generated > 25 and uses HEATING_PLANT_CAPACITY = 1500', () => {
    expect(HEATING_PLANT_CAPACITY).toBe(1500);
    expect(WASTE_PENALTY_THRESHOLD).toBe(25);

    const state = {
      settings: { republicMode: true, citizenNeeds: true, physicalResources: true },
      date: { year: 1960, month: 0 }, // January (winter)
      towns: [],
      cityBuildings: [
        { id: 1, buildingId: 'starter_res', category: 'residential', originX: 10, originY: 10, stage: 3, pop: 1500 },
        { id: 2, buildingId: 'corner_shop', category: 'commercial', originX: 11, originY: 10, stage: 3, storage: {} },
        { id: 3, buildingId: 'coal_power_plant', originX: 15, originY: 10, stage: 3, staffingRatio: 1, lastRan: true },
      ],
      wasteNetwork: { generated: 25, capacity: 0, processed: 0, uncollectedWaste: 25, wasteRatio: 0, centers: 0, overflow: true },
    };
    creditShop(state, state.cityBuildings[1], 'packaged_food', 100);
    creditShop(state, state.cityBuildings[1], 'consumer_goods', 100);
    creditShop(state, state.cityBuildings[1], 'clothes', 100);

    const recLowWaste = updateCitizenNeeds(state);
    expect(recLowWaste.winter).toBe(true);
    expect(recLowWaste.heatingRatio).toBe(1); // 1500 CHP capacity heats 1500 starter residents cleanly
    expect(recLowWaste.winterColdPenalty).toBe(0);
    expect(recLowWaste.wastePenalty).toBe(0); // generated === 25 does not trigger penalty

    // Once generated > 25, uncollected waste penalty applies
    state.wasteNetwork = { generated: 30, capacity: 0, processed: 0, uncollectedWaste: 30, wasteRatio: 0, centers: 0, overflow: true };
    const recHighWaste = updateCitizenNeeds(state);
    expect(recHighWaste.wastePenalty).toBe(WASTE_PENALTY_MAX);
  });

  test('assignMachineryToOffice charges $5,000 unless { free: true } and checks company funds', () => {
    expect(MACHINERY_ASSIGN_COST).toBe(5000);
    const state = {
      company: { money: 7000 },
      settings: { ...DEFAULT_SETTINGS },
    };

    // Starter office auto-equipment via registerConstructionOffice is free
    const reg = registerConstructionOffice(state, { x: 10, y: 10, vehicles: ['excavator'] });
    expect(reg.ok).toBe(true);
    expect(state.company.money).toBe(7000);

    // Explicit free assignment charges $0
    const freeRes = assignMachineryToOffice(state, reg.office.id, 'paver', { free: true });
    expect(freeRes.ok).toBe(true);
    expect(freeRes.cost).toBe(0);
    expect(state.company.money).toBe(7000);

    // Normal player assignment charges $5,000
    const paidRes = assignMachineryToOffice(state, reg.office.id, 'crane');
    expect(paidRes.ok).toBe(true);
    expect(paidRes.cost).toBe(5000);
    expect(state.company.money).toBe(2000);

    // Second assignment fails cleanly with insufficient funds ($2,000 < $5,000)
    const failRes = assignMachineryToOffice(state, reg.office.id, 'roller');
    expect(failRes.ok).toBe(false);
    expect(state.company.money).toBe(2000);
  });
});

describe('Wave 9 Track A: Five-Year Plan Fixes & Tech Tree Electrification Metadata', () => {
  test('REPUBLIC_FIVE_YEAR_GOALS orders rep_utilities before rep_research', () => {
    const ids = REPUBLIC_FIVE_YEAR_GOALS.map((g) => g.id);
    expect(ids.indexOf('rep_utilities')).toBeLessThan(ids.indexOf('rep_research'));
    expect(ids[0]).toBe('rep_utilities');
    expect(ids[1]).toBe('rep_research');
  });

  test('researchStarted recognizes activeTechId (and legacy active)', () => {
    expect(researchStarted({ research: { activeTechId: 'urban_planning', unlocked: [] }, cityBuildings: [] })).toBe(true);
    expect(researchStarted({ research: { active: 'urban_planning', unlocked: [] }, cityBuildings: [] })).toBe(true);
    expect(researchStarted({ research: { activeTechId: null, unlocked: [] }, cityBuildings: [] })).toBe(false);
  });

  test('industrialOutputTotal counts GOOD and CGDS in addition to STEL, VEHI, ELEC', () => {
    const s = { company: { cargoDelivered: { STEL: 100, GOOD: 150, CGDS: 120, VEHI: 80, ELEC: 50 } } };
    expect(industrialOutputTotal(s)).toBe(500);
  });

  test('utilityCoverageCount requires actual power/water generators, not substations or water towers', () => {
    const distributorsOnly = {
      cityBuildings: [
        { id: 1, buildingId: 'substation', stage: 3 },
        { id: 2, buildingId: 'water_tower', stage: 3 },
        { id: 3, buildingId: 'sewage_plant', stage: 3 },
      ],
    };
    expect(utilityCoverageCount(distributorsOnly)).toBe(0);

    const withCoalAndPump = {
      cityBuildings: [
        { id: 1, buildingId: 'coal_power_plant', stage: 3 },
        { id: 2, buildingId: 'water_pump', stage: 3 },
      ],
    };
    expect(utilityCoverageCount(withCoalAndPump)).toBe(2);

    const withSolar = {
      cityBuildings: [{ id: 1, buildingId: 'solar_plant', stage: 3 }],
    };
    expect(utilityCoverageCount(withSolar)).toBe(1);

    const withGas = {
      cityBuildings: [{ id: 1, buildingId: 'gas_power_plant', stage: 3 }],
    };
    expect(utilityCoverageCount(withGas)).toBe(1);
  });

  test('Tier 2/3 electrification metadata matches Smart Traffic Control and Semiconductors', () => {
    expect(TECH_BY_ID.smart_traffic_control.unlocksTransport).toEqual([
      'Electrified Rail & Catenary',
      'Highways',
      'Modern Trams',
    ]);
    expect(TECH_BY_ID.semiconductors.unlocksTransport).toEqual([
      'Monorail',
      'High-Speed Rail',
      'International Airports',
      'Widebody Jets',
      'Tubular Steel Bridges',
    ]);
  });
});

describe('Wave 9 Track A: Nation Builder Stone Age Happiness/Health Floor', () => {
  test('Era 0 floors happiness and health at 25 with food surplus and 0 huts', () => {
    const state = {
      nation: { era: 'stone_age' },
      nationStockpile: { food: 10000 },
      nationBuildings: [],
    };
    initNationPopulation(state);

    for (let d = 0; d < 120; d++) {
      tickNationCitizensDaily(state);
    }

    expect(state.nationPop.foodSecurity).toBe(1);
    expect(state.nationPop.happiness).toBeGreaterThanOrEqual(25);
    expect(state.nationPop.health).toBeGreaterThanOrEqual(25);
  });

  test('Post-Stone Age (Era >= 1) can still drop below 25 without shelter/food', () => {
    const state = {
      nation: { era: 'bronze_iron' },
      nationStockpile: { food: 0 },
      nationBuildings: [],
    };
    initNationPopulation(state);

    for (let d = 0; d < 40; d++) {
      tickNationCitizensDaily(state);
    }

    expect(state.nationPop.happiness).toBeLessThan(25);
    expect(state.nationPop.health).toBeLessThan(25);
  });
});
