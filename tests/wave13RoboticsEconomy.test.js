/**
 * Wave 13 Track 13A — Robotics Supply Chain, Clean Power Grid, Automation Hub & Economy Fixes tests.
 */
import { describe, test, expect } from 'bun:test';
import { CARGOS, SUPPLY_ONLY_CARGOS, CARGO_BY_ID } from '../js/config/cargos.js';
import {
  SUPPLY_AND_RESEARCH_BUILDINGS,
  AI_ROBOTICS_BUILDING_BY_ID,
} from '../js/config/supplyBuildings.js';
import { SUPPLY_RESOURCES } from '../js/config/supplyChain.js';
import {
  SUPPLY_TO_CARGO_MAP,
  CARGO_TO_SUPPLY_MAP,
  SUPPLY_TO_CARGO_MAP_EXACT,
  CARGO_TO_SUPPLY_MAP_EXACT,
  AIR_FREIGHT_RESOURCES,
  syncSupplyStations,
} from '../js/simulation/supplyFreightBridge.js';
import {
  CARGO_HULL_CLASS,
  SUPPLY_CARGO_EXTRAS,
  STRICT_SUPPLY_CARGO_EXTRAS,
  vehicleCanCarryCargo,
  effectiveCargos,
} from '../js/simulation/refit.js';
import {
  CARGO_TO_CUSTOMS_RESOURCE,
  EXPORT_PRICE_TABLE,
  IMPORT_PRICE_TABLE,
  computeCustomsPrices,
  ensureBorderCustomsHouse,
  settleVehicleExport,
} from '../js/simulation/customs.js';
import { recomputePowerGrid, powerRatio, powerStatus } from '../js/simulation/powerGrid.js';
import { hasPoweredAutomationHubNear, recomputeWorkforce } from '../js/simulation/workforce.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { getDistributionAiBonus } from '../js/simulation/distribution.js';
import { unload } from '../js/simulation/orders.js';
import { waitingAmount } from '../js/simulation/stations.js';
import { setSetting, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { flatGame } from './helpers.js';

describe('Wave 13A — Frozen Catalogs & ROBO Cargo Definition', () => {
  test('preserves frozen catalog lengths and defines ROBO in SUPPLY_ONLY_CARGOS', () => {
    expect(SUPPLY_AND_RESEARCH_BUILDINGS.length).toBe(9);
    expect(SUPPLY_RESOURCES.length).toBe(14);

    // Classic CARGOS remains untouched
    expect(CARGOS.some((c) => c.id === 'ROBO')).toBe(false);

    const robo = SUPPLY_ONLY_CARGOS.find((c) => c.id === 'ROBO');
    expect(robo).toEqual({
      id: 'ROBO',
      name: 'Robotics Units',
      color: '#06b6d4',
      basePay: 1.65,
      days1: 10,
      days2: 45,
      unit: 'units',
      supplyOnly: true,
    });
    expect(CARGO_BY_ID.ROBO).toEqual(robo);
  });

  test('automation_hub requires robotics build material and ai_data_center draws 150 MW', () => {
    expect(AI_ROBOTICS_BUILDING_BY_ID.automation_hub.buildMaterials.robotics).toBe(6);
    expect(AI_ROBOTICS_BUILDING_BY_ID.ai_data_center.powerDemand).toBe(150);
  });
});

describe('Wave 13A — Robotics Freight Bridge & Strict Refit Hull', () => {
  test('maps robotics in classic, exact, and air freight bridge tables', () => {
    expect(SUPPLY_TO_CARGO_MAP.robotics).toBe('GOOD');
    expect(CARGO_TO_SUPPLY_MAP.GOOD.includes('robotics')).toBe(true);
    expect(SUPPLY_TO_CARGO_MAP_EXACT.robotics).toBe('ROBO');
    expect(CARGO_TO_SUPPLY_MAP_EXACT.ROBO).toEqual(['robotics']);
    expect(AIR_FREIGHT_RESOURCES.includes('robotics')).toBe(true);
  });

  test('bridges ROBO from robotics_factory onto a nearby airport under physicalResources', () => {
    const state = {
      tick: 24,
      settings: { physicalResources: true },
      cityBuildings: [
        { id: 1, buildingId: 'robotics_factory', stage: 3, originX: 10, originY: 10, storage: { robotics: 12 } },
      ],
      stations: [
        { id: 100, x: 12, y: 10, kinds: { airport: true }, tiles: [{ x: 12, y: 10, kind: 'airport' }], cargo: {}, accepts: {} },
      ],
    };

    const res = syncSupplyStations(state, { force: true });
    expect(res.ran).toBe(true);
    expect(res.loaded).toBe(12);
    expect(state.cityBuildings[0].storage.robotics).toBe(0);
    expect(waitingAmount(state.stations[0], 'ROBO')).toBe(12);
  });

  test('registers ROBO as packaged hull and allows box vans/aircraft but rejects tankers/hoppers in strict mode', () => {
    expect(CARGO_HULL_CLASS.ROBO).toBe('packaged');
    expect(SUPPLY_CARGO_EXTRAS.GOOD.includes('ROBO')).toBe(true);
    expect(STRICT_SUPPLY_CARGO_EXTRAS.GOOD.includes('ROBO')).toBe(true);
    expect(STRICT_SUPPLY_CARGO_EXTRAS.FOOD.includes('ROBO')).toBe(true);

    const boxVan = { id: 'trk_box', name: 'Box Van', kind: 'truck', cargos: ['GOOD'] };
    const foodVan = { id: 'trk_food', name: 'Food Reefer', kind: 'truck', cargos: ['FOOD'] };
    const tanker = { id: 'trk_tank', name: 'Oil Tanker', kind: 'truck', cargos: ['OIL'] };
    const hopper = { id: 'trk_hopper', name: 'Coal Hopper', kind: 'truck', cargos: ['COAL'] };

    expect(vehicleCanCarryCargo(boxVan, 'ROBO', true)).toBe(true);
    expect(vehicleCanCarryCargo(foodVan, 'ROBO', true)).toBe(true);
    expect(vehicleCanCarryCargo(tanker, 'ROBO', true)).toBe(false);
    expect(vehicleCanCarryCargo(hopper, 'ROBO', true)).toBe(false);

    const strictState = { settings: { republicMode: true, physicalResources: true } };
    expect(effectiveCargos(['GOOD'], strictState).includes('ROBO')).toBe(true);
    expect(effectiveCargos(['FOOD'], strictState).includes('ROBO')).toBe(true);
    expect(effectiveCargos(['OIL'], strictState).includes('ROBO')).toBe(false);
  });
});

describe('Wave 13A — Robotics Customs & Split-Currency Export Event Clarity', () => {
  test('registers ROBO in customs tables and includes robotics in computeCustomsPrices when Age VI / robotics is active', () => {
    expect(CARGO_TO_CUSTOMS_RESOURCE.ROBO).toBe('robotics');
    expect(EXPORT_PRICE_TABLE.robotics).toBe(1.35);
    expect(IMPORT_PRICE_TABLE.robotics).toBe(1.6); // Wave 23: >= 1.15x anti-arbitrage spread over export 1.35

    // Classic 1950 non-republic state omits robotics (keeps SUPPLY_RESOURCES.length === 14)
    const classic1950 = { seed: 42, date: { year: 1950, month: 0 }, settings: { customs: true } };
    const pClassic = computeCustomsPrices(classic1950);
    expect(Object.keys(pClassic.export).length).toBe(SUPPLY_RESOURCES.length);
    expect(pClassic.export.robotics).toBeUndefined();

    // Non-republic state with Age VI tech unlocked includes robotics
    const age6State = {
      seed: 42,
      date: { year: 2025, month: 0 },
      settings: { customs: true },
      research: { unlocked: ['autonomous_robotics'] },
    };
    const pAge6 = computeCustomsPrices(age6State);
    expect(pAge6.export.robotics).toBeGreaterThan(0);
    expect(pAge6.import.robotics).toBeGreaterThan(0);

    // Republic mode always includes robotics
    const repState = { seed: 42, date: { year: 1960, month: 0 }, settings: { customs: true, republicMode: true } };
    const pRep = computeCustomsPrices(repState);
    expect(pRep.export.robotics).toBeGreaterThan(0);
    expect(pRep.import.robotics).toBeGreaterThan(0);
  });

  test('settles ROBO customs export and emits hardAmount alongside amount on split-currency delivery', () => {
    const g = flatGame(130);
    for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
    g.state.company.money = 50000;

    // Single legacy border customs house uses 60/40 mixed currency (both local and hard > 0)
    const house = ensureBorderCustomsHouse(g.state);
    expect(house).toBeTruthy();
    const st = {
      id: 900,
      name: 'Border Robotics Terminal',
      x: Math.min(g.state.map.width - 1, house.originX + 3),
      y: house.originY,
      tiles: [{ x: Math.min(g.state.map.width - 1, house.originX + 3), y: house.originY, kind: 'truck' }],
      cargo: {},
      accepts: {},
    };
    g.state.stations.push(st);

    // Direct settleVehicleExport check for ROBO
    const direct = settleVehicleExport(g.state, 'ROBO', 5, st);
    expect(direct.ok).toBe(true);
    expect(direct.units).toBe(5);
    expect(direct.local).toBeGreaterThan(0);
    expect(direct.hard).toBeGreaterThan(0);

    // Full unload/deliverLoad check for split-currency income event payload
    const v = {
      id: 77,
      kind: 'road',
      modelId: 'trk_box',
      ownerId: null,
      cargoId: 'ROBO',
      capacity: 20,
      profitThisYear: 0,
      orders: [{ stationId: st.id }],
      orderIndex: 0,
      load: { amount: 10, sourceX: 20, sourceY: 20, sinceTick: 0, fromStationId: 1 },
    };
    const events = [];
    const ctx = { state: g.state, emit(ev, payload) { events.push({ ev, payload }); } };

    const pay = unload(ctx, v, st);
    expect(pay).toBeGreaterThan(0);
    expect(v.load.amount).toBe(0);
    const inc = events.find((e) => e.ev === 'income');
    expect(inc).toBeTruthy();
    expect(inc.payload.amount).toBe(pay);
    expect(inc.payload.hardAmount).toBeGreaterThan(0);
    expect(inc.payload.localAmount).toBeGreaterThan(0);
    expect(inc.payload.localAmount + inc.payload.hardAmount).toBe(pay);
    expect(inc.payload.cargoId).toBe('ROBO');
    expect(inc.payload.units).toBe(10);
  });
});

describe('Wave 13A — Clean Power Grid (solar_plant & wind_turbine)', () => {
  test('solar_plant (200 MW) and wind_turbine (80 MW) generate fuel-free power without lastRan and power ai_data_center (150 MW)', () => {
    const state = {
      settings: { powerGrid: true, republicMode: true },
      cityBuildings: [
        { id: 1, buildingId: 'solar_plant', stage: 3, originX: 10, originY: 10 },
        { id: 2, buildingId: 'substation', stage: 3, originX: 14, originY: 10 },
        { id: 3, buildingId: 'ai_data_center', stage: 3, originX: 16, originY: 10, ownerId: null },
      ],
    };

    const pg = recomputePowerGrid(state);
    expect(pg.networks.length).toBe(1);
    expect(pg.networks[0].supply).toBe(200);
    expect(pg.networks[0].demand).toBe(150);
    expect(powerRatio(state, 3)).toBe(1);
    expect(powerStatus(state, 1)).toEqual({ kind: 'plant', ratio: 1, covered: true, generating: 200, capacity: 200 });

    // Add a wind_turbine (80 MW) -> total supply 280 MW, add second ai_data_center (total demand 300 MW -> 280/300)
    state.cityBuildings.push(
      { id: 4, buildingId: 'wind_turbine', stage: 3, originX: 12, originY: 10 },
      { id: 5, buildingId: 'ai_data_center', stage: 3, originX: 16, originY: 12, ownerId: null },
    );
    const pg2 = recomputePowerGrid(state);
    expect(pg2.networks[0].supply).toBe(280);
    expect(pg2.networks[0].demand).toBe(300);
    expect(powerRatio(state, 3)).toBeCloseTo(280 / 300, 4);
    expect(powerStatus(state, 4)).toEqual({ kind: 'plant', ratio: 1, covered: true, generating: 80, capacity: 80 });
  });

  test('clean power plants scale with staffing when workforce is enabled', () => {
    const state = {
      settings: { powerGrid: true, workforce: true },
      workforce: {
        byBuilding: {
          1: { jobs: 25, staffed: 0 },
          2: { jobs: 6, staffed: 3 },
        },
      },
      cityBuildings: [
        { id: 1, buildingId: 'solar_plant', stage: 3, originX: 10, originY: 10 },
        { id: 2, buildingId: 'wind_turbine', stage: 3, originX: 12, originY: 10 },
        { id: 3, buildingId: 'substation', stage: 3, originX: 14, originY: 10 },
        { id: 4, buildingId: 'ai_data_center', stage: 3, originX: 16, originY: 10 },
      ],
    };

    const pg = recomputePowerGrid(state);
    // solar_plant: 0 staffed -> 0 MW; wind_turbine: 50% staffed -> 40 MW
    expect(pg.networks[0].supply).toBe(40);
    expect(powerStatus(state, 1).generating).toBe(0);
    expect(powerStatus(state, 2).generating).toBe(40);
  });
});

describe('Wave 13A — Automation Hub, AI Data Center Integrity & MP Per-Owner Tech Bonuses', () => {
  test('automation_hub rejects <50% power brownout and 0-worker staffing', () => {
    const makeState = (hubPower, hubStaffed) => ({
      settings: { powerGrid: true, workforce: true },
      powerGrid: { byBuilding: { 10: hubPower } },
      workforce: { byBuilding: { 10: { jobs: 30, staffed: hubStaffed } } },
      cityBuildings: [
        { id: 1, buildingId: 'steel_mill', stage: 3, originX: 10, originY: 10, ownerId: null },
        { id: 10, buildingId: 'automation_hub', stage: 3, originX: 14, originY: 10, ownerId: null },
      ],
    });

    // 49% brownout -> rejected
    const brownout = makeState(0.49, 30);
    expect(hasPoweredAutomationHubNear(brownout, brownout.cityBuildings[0])).toBe(false);

    // 0 workers staffed -> rejected
    const unstaffed = makeState(1.0, 0);
    expect(hasPoweredAutomationHubNear(unstaffed, unstaffed.cityBuildings[0])).toBe(false);

    // 50% power + staffed -> accepted
    const ok = makeState(0.5, 10);
    expect(hasPoweredAutomationHubNear(ok, ok.cityBuildings[0])).toBe(true);

    // Recompute workforce honors the 50% / staffed check
    const wf = recomputeWorkforce(ok);
    expect(wf.byBuilding[1].jobs).toBe(Math.round(340 * 0.70));
  });

  test('getDistributionAiBonus requires powerRatio >= 0.5 for ai_data_center', () => {
    const state = {
      settings: { powerGrid: true },
      powerGrid: { byBuilding: { 10: 0.49, 11: 0.5 } },
      cityBuildings: [
        { id: 10, buildingId: 'ai_data_center', stage: 3, originX: 5, originY: 5, ownerId: null },
        { id: 11, buildingId: 'ai_data_center', stage: 3, originX: 8, originY: 5, ownerId: null },
      ],
    };

    // Only id 11 (>= 0.5) counts; id 10 (0.49) is ignored
    expect(getDistributionAiBonus(state, null)).toEqual({ count: 1, throughputMult: 1.25, radiusBonus: 4 });
  });

  test('supplyChain aligns autoBoost to industrial/logistics and applies per-owner MP tech bonuses', () => {
    const state = {
      tick: 24,
      company: { money: 50000, ledger: {} },
      rivals: [{ id: 2, money: 50000, ledger: {} }],
      settings: { physicalResources: true },
      research: {
        unlocked: ['automation_robotics'], // Host has factoryMult +0.25
        byCompany: {
          2: { unlocked: [] }, // Guest 2 has NO tech bonuses (factoryMult = 1.0)
        },
      },
      cityBuildings: [
        // Host steel_mill (base output 4): tech 1.25 -> 5
        { id: 1, buildingId: 'steel_mill', stage: 3, originX: 10, originY: 10, ownerId: null, storage: { iron_ore: 20, coal: 20 } },
        // Guest 2 steel_mill (base output 4): Guest tech 1.0 -> 4 (NOT Host's 1.25!)
        { id: 2, buildingId: 'steel_mill', stage: 3, originX: 40, originY: 10, ownerId: 2, storage: { iron_ore: 20, coal: 20 } },
      ],
    };

    // Caller passes Host's bonuses (as game.js does), Guest 2 must still resolve its own tech bonuses
    tickSupplyChain(state, { factoryMult: 1.25, miningMult: 1.25 }, { force: true });
    expect(state.cityBuildings[0].storage.steel).toBe(5);
    expect(state.cityBuildings[1].storage.steel).toBe(4);
  });
});
