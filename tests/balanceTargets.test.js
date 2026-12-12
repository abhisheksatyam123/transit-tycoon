import { describe, test, expect } from 'bun:test';
import {
  WORKFORCE_CARGO_IDS,
  WORKFORCE_ALLOWED_VEHICLE_KINDS,
  WORKFORCE_INDUSTRY_SPECS,
  WORKFORCE_RULES,
  isVehicleKindAllowedInWorkforceMode,
} from '../js/config/workforceEconomy.js';
import { CARGO_BY_ID } from '../js/config/cargos.js';
import {
  WORKFORCE_MODE_SETTINGS,
  isWorkforceEconomy,
  shouldHidePeopleSprites,
} from '../js/simulation/settings.js';
import {
  initIndustryReserves,
  mineRichnessFactor,
  depleteIndustryReserves,
  surveyDepositsAround,
  computeIndustryStaffing,
  recordIndustryCommuters,
  industryMachineryBonuses,
  industryPowerBonus,
  industryOutputStorageCap,
  industryWorkforceMultiplier,
  truckLongHaulMultiplier,
  truckGradientCapacityFactor,
  computeRouteThroughput,
} from '../js/simulation/resourceFlow.js';
import {
  drawStationLife,
  drawSidewalkPedestrians,
  setHidePeopleSprites,
  isHidePeopleSprites,
} from '../js/renderer/layers/streetLife.js';
import { SCENARIOS } from '../js/simulation/scenarios/index.js';
import { Game } from '../js/simulation/game.js';
import { runBalanceSimulation } from '../tools/balanceSim.js';

function makeMockCtx() {
  const ops = [];
  return {
    ops,
    save() {},
    restore() {},
    beginPath() {},
    arc(...a) { ops.push(['arc', ...a]); },
    ellipse(...a) { ops.push(['ellipse', ...a]); },
    fill() {},
    fillRect(...a) { ops.push(['fillRect', ...a]); },
    fillText(...a) { ops.push(['fillText', ...a]); },
  };
}

describe('Workforce Economy Mode — Resources, People, Mining & Balance', () => {
  test('focused 15-resource chain exists in CARGO_BY_ID and restricts vehicles to trucks, buses, trains', () => {
    expect(WORKFORCE_CARGO_IDS.length).toBe(15);
    for (const id of WORKFORCE_CARGO_IDS) {
      expect(CARGO_BY_ID[id]).toBeDefined();
    }
    expect(WORKFORCE_ALLOWED_VEHICLE_KINDS).toEqual(['truck', 'bus', 'engine', 'wagon']);
    expect(isVehicleKindAllowedInWorkforceMode('truck')).toBe(true);
    expect(isVehicleKindAllowedInWorkforceMode('bus')).toBe(true);
    expect(isVehicleKindAllowedInWorkforceMode('engine')).toBe(true);
    expect(isVehicleKindAllowedInWorkforceMode('wagon')).toBe(true);
    expect(isVehicleKindAllowedInWorkforceMode('aircraft')).toBe(false);
    expect(isVehicleKindAllowedInWorkforceMode('ship')).toBe(false);
    expect(isVehicleKindAllowedInWorkforceMode('tram')).toBe(false);
  });

  test('WORKFORCE_MODE_SETTINGS enables workforce economy and suppresses individual people sprites', () => {
    const wfState = { settings: { ...WORKFORCE_MODE_SETTINGS } };
    const classicState = { settings: {} };
    expect(isWorkforceEconomy(wfState)).toBe(true);
    expect(shouldHidePeopleSprites(wfState)).toBe(true);
    expect(isWorkforceEconomy(classicState)).toBe(false);
    expect(shouldHidePeopleSprites(classicState)).toBe(false);
  });

  test('streetLife suppresses individual pedestrian and platform-commuter sprites when hidePeople is enabled', () => {
    setHidePeopleSprites(true);
    expect(isHidePeopleSprites()).toBe(true);
    try {
      const pedCtx = makeMockCtx();
      drawSidewalkPedestrians(pedCtx, { road: 1, hasSidewalk: true }, 4, 4, 100, 100, 10, 1.0, null);
      expect(pedCtx.ops.length).toBe(0);

      // Passenger station draws a numeric badge instead of individual person sprites
      const stCtx = makeMockCtx();
      drawStationLife(stCtx, { station: { stationType: 'bus', waiting: { PASS: 42 } } }, 4, 4, 100, 100, 10, 1.0);
      expect(stCtx.ops.some((op) => op[0] === 'arc')).toBe(false);
      expect(stCtx.ops.some((op) => op[0] === 'fillText' && op[1] === '42')).toBe(true);

      // Truck freight stop still renders cargo crates/pallets
      const truckCtx = makeMockCtx();
      drawStationLife(truckCtx, { station: { stationType: 'truck' } }, 4, 4, 100, 100, 10, 1.0);
      expect(truckCtx.ops.some((op) => op[0] === 'fillRect')).toBe(true);
    } finally {
      setHidePeopleSprites(false);
    }
  });

  test('commuter shift rotation staffs remote mines and shuts down sites below 25% staffing', () => {
    const state = {
      settings: { ...WORKFORCE_MODE_SETTINGS, populationDynamics: false },
      towns: [],
      industries: [{ id: 1, typeId: 'coal_mine', x: 30, y: 30, w: 3, h: 3 }],
    };
    const mine = state.industries[0];
    // 0 workers -> shut down
    const s0 = computeIndustryStaffing(state, mine);
    expect(s0.shutdown).toBe(true);
    expect(s0.effectiveRatio).toBe(0);

    // Deliver 48 commuter seats (12 workers * 4 shifts/mo) via station covering the mine
    const station = { id: 10, tiles: [{ x: 31, y: 31, kind: 'bus', radius: 3 }] };
    const credited = recordIndustryCommuters(state, station, 48);
    expect(credited).toBe(48);
    const s1 = computeIndustryStaffing(state, mine);
    expect(s1.shutdown).toBe(false);
    expect(s1.commuters).toBe(12);
    expect(s1.effectiveRatio).toBe(1);
  });

  test('mining depletion follows 0.4 + 0.6*(remaining/initial), supports survey, machinery, and power bonuses', () => {
    const mine = { id: 1, typeId: 'coal_mine', x: 10, y: 10, w: 3, h: 3, deliveredThisMonth: { MACH: 10 } };
    const pwr = { id: 2, typeId: 'power_station', x: 20, y: 10, w: 3, h: 3, deliveredThisMonth: { COAL: 50 } };
    const state = {
      settings: { ...WORKFORCE_MODE_SETTINGS },
      industries: [mine, pwr],
      map: null,
    };
    const res = initIndustryReserves(mine, state);
    expect(res.initial).toBeGreaterThan(15000);
    expect(mineRichnessFactor(mine)).toBeCloseTo(1.0, 5);

    depleteIndustryReserves(mine, res.initial / 2);
    expect(mineRichnessFactor(mine)).toBeCloseTo(0.7, 2);

    depleteIndustryReserves(mine, res.remaining);
    expect(mineRichnessFactor(mine)).toBe(0);

    const mach = industryMachineryBonuses(mine);
    expect(mach.outputMult).toBeCloseTo(1 + WORKFORCE_RULES.machineryOutputBonus, 5);
    expect(mach.workerMult).toBeCloseTo(1 - WORKFORCE_RULES.machineryWorkerReduction, 5);
    expect(industryPowerBonus(state, mine)).toBeCloseTo(1 + WORKFORCE_RULES.powerOutputBonus, 5);

    const survey = surveyDepositsAround(state, 11, 11, 8);
    expect(survey.mines.length).toBe(1);
    expect(mine.reserves.surveyed).toBe(true);
  });

  test('output storage cap creates back-pressure when full', () => {
    const mine = {
      id: 1,
      typeId: 'coal_mine',
      x: 10,
      y: 10,
      w: 3,
      h: 3,
      commuterSeatsThisMonth: 100,
      outputStorage: { COAL: 0 },
    };
    const state = {
      settings: { ...WORKFORCE_MODE_SETTINGS, industryDepletion: false, populationDynamics: false },
      towns: [],
      industries: [mine],
    };
    const cap = industryOutputStorageCap(mine);
    expect(cap).toBe(WORKFORCE_INDUSTRY_SPECS.coal_mine.outStorageMonths * WORKFORCE_INDUSTRY_SPECS.coal_mine.baseMonthly);
    expect(industryWorkforceMultiplier(state, mine, 'COAL')).toBeGreaterThan(0);

    mine.outputStorage.COAL = cap;
    expect(industryWorkforceMultiplier(state, mine, 'COAL')).toBe(0);
    expect(mine.backpressured).toBe(true);
  });

  test('transport mode economics: trucks win short-haul, trains win long-haul (>25 tiles), gradient & shift penalties apply', () => {
    expect(truckLongHaulMultiplier(10)).toBe(1);
    expect(truckLongHaulMultiplier(40)).toBeGreaterThan(1.5);
    expect(truckGradientCapacityFactor(0)).toBe(1);
    expect(truckGradientCapacityFactor(20)).toBeCloseTo(0.98, 5);

    const t10Truck = computeRouteThroughput('truck', 10);
    const t40Truck = computeRouteThroughput('truck', 40);
    const t40Train = computeRouteThroughput('train', 40);

    expect(t10Truck.unitsPerMonth).toBeGreaterThan(150);
    expect(t40Train.unitsPerMonth).toBeGreaterThan(550);
    // Train is cheaper per tonne than truck at 40 tiles
    expect(t40Train.costPerUnit).toBeLessThan(t40Truck.costPerUnit);
  });

  test('5 Workforce Economy scenarios are registered and boot cleanly', () => {
    const ids = ['coal_valley', 'iron_frontier', 'boomtown', 'exhausted_hills', 'workforce_republic'];
    for (const id of ids) {
      const sc = SCENARIOS.find((s) => s.id === id);
      expect(sc).toBeDefined();
      expect(sc.defaults.settings.economyMode).toBe('workforce');
      expect(sc.defaults.settings.hideIndividualPeople).toBe(true);
    }
    const g = Game.create({ scenario: 'coal_valley' });
    expect(isWorkforceEconomy(g.state)).toBe(true);
    expect(shouldHidePeopleSprites(g.state)).toBe(true);
  });

  test('headless 25-year balance harness stays within KPI bands', () => {
    const res = runBalanceSimulation();
    expect(res.minesStaffedPerBus).toBeGreaterThanOrEqual(3);
    expect(res.mineLifetimeYears).toBeGreaterThanOrEqual(res.bands.mineLifetimeYears[0]);
    expect(res.mineLifetimeYears).toBeLessThanOrEqual(res.bands.mineLifetimeYears[1]);
    expect(res.monthsToStall).toBeGreaterThanOrEqual(3);
    expect(res.monthsToStall).toBeLessThanOrEqual(5);
    expect(res.idleShareWellServed).toBeLessThanOrEqual(res.bands.maxIdleBackpressureShare);
    expect(res.kpis.trainVsTruckCostRatio40).toBeGreaterThan(1.8);
  });
});
