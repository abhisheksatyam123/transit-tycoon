/**
 * Wave 11 Track 11B — Age VI Robotics Economy, Workforce Automation & Construction Robots tests.
 * Covers frozen catalog lengths, AI/Robotics building specs, robotics_factory production,
 * AI Data Center 150 MW power draw + distribution boosts, Automation Hub workforce reduction &
 * +25% factory boost, and robotic construction vehicle tech gating + zero-worker immunity + 4.0x cap.
 */
import { describe, test, expect } from 'bun:test';
import {
  SUPPLY_AND_RESEARCH_BUILDINGS,
  AI_ROBOTICS_BUILDINGS,
  AI_ROBOTICS_BUILDING_BY_ID,
} from '../js/config/supplyBuildings.js';
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID, getCityBuilding } from '../js/config/cityBuildings.js';
import {
  SUPPLY_RESOURCES,
  SECONDARY_SUPPLY_RESOURCES,
  SUPPLY_RESOURCE_BY_ID,
  BUILDING_RECIPES,
} from '../js/config/supplyChain.js';
import {
  CONSTRUCTION_VEHICLES,
  ROBOTIC_CONSTRUCTION_VEHICLES,
} from '../js/config/constructionVehicles.js';
import { RESOURCE_STORAGE_CLASS, getResourceStorageClass, canStoreResource } from '../js/simulation/storage.js';
import { recomputePowerGrid, powerRatio } from '../js/simulation/powerGrid.js';
import { recomputeWorkforce, hasPoweredAutomationHubNear } from '../js/simulation/workforce.js';
import { tickSupplyChain } from '../js/simulation/supplyChain.js';
import { tickDistribution, getDistributionAiBonus } from '../js/simulation/distribution.js';
import {
  registerConstructionOffice,
  assignMachineryToOffice,
  getOfficeMachineryEfficiency,
  computeBuildSpeedMultiplier,
  dispatchConstructionOffices,
  countOfficeRoboticUnits,
} from '../js/simulation/constructionManager.js';
import { setSetting } from '../js/simulation/settings.js';
import { flatGame } from './helpers.js';

describe('Age VI Robotics Economy — Frozen Catalogs & Building Specs', () => {
  test('preserves frozen catalog lengths for existing test contracts', () => {
    expect(SUPPLY_AND_RESEARCH_BUILDINGS.length).toBe(9);
    expect(SUPPLY_RESOURCES.length).toBe(14);
    expect(Object.keys(CONSTRUCTION_VEHICLES).length).toBe(7);
  });

  test('exports AI_ROBOTICS_BUILDINGS with exact specs and merges into CITY_BUILDINGS / getCityBuilding', () => {
    expect(AI_ROBOTICS_BUILDINGS.length).toBe(4);
    const ids = AI_ROBOTICS_BUILDINGS.map((b) => b.id);
    expect(ids).toEqual(['ai_data_center', 'robotics_factory', 'automation_hub', 'arcology_spire']);

    const dc = getCityBuilding('ai_data_center');
    expect(dc).toBeTruthy();
    expect(dc.name).toBe('AI Data Center');
    expect(dc.category).toBe('tech_edu');
    expect(dc.w).toBe(2);
    expect(dc.h).toBe(2);
    expect(dc.cost).toBe(72000);
    expect(dc.jobs).toBe(60);
    expect(dc.powerDemand).toBe(150);
    expect(dc.techRequired).toBe('neural_compute_grid');
    expect(dc.buildMaterials).toBeTruthy();

    const rf = getCityBuilding('robotics_factory');
    expect(rf).toBeTruthy();
    expect(rf.name).toBe('Robotics Factory');
    expect(rf.category).toBe('industrial');
    expect(rf.w).toBe(3);
    expect(rf.h).toBe(2);
    expect(rf.cost).toBe(68000);
    expect(rf.jobs).toBe(90);
    expect(rf.noiseDelta).toBe(12);
    expect(rf.pollutionDelta).toBe(6);
    expect(rf.techRequired).toBe('autonomous_robotics');

    const hub = getCityBuilding('automation_hub');
    expect(hub).toBeTruthy();
    expect(hub.name).toBe('Automation Hub');
    expect(hub.category).toBe('industrial');
    expect(hub.w).toBe(2);
    expect(hub.h).toBe(2);
    expect(hub.cost).toBe(58000);
    expect(hub.jobs).toBe(30);
    expect(hub.automationRadius).toBe(16);
    expect(hub.techRequired).toBe('autonomous_robotics');

    const arc = getCityBuilding('arcology_spire');
    expect(arc).toBeTruthy();
    expect(arc.name).toBe('Arcology Spire');
    expect(arc.category).toBe('residential');
    expect(arc.w).toBe(3);
    expect(arc.h).toBe(3);
    expect(arc.cost).toBe(82000);
    expect(arc.pop).toBe(950);
    expect(arc.jobs).toBe(120);
    expect(arc.noiseDelta).toBe(-4);
    expect(arc.pollutionDelta).toBe(-14);
    expect(arc.techRequired).toBe('aerial_smart_mobility');

    for (const b of AI_ROBOTICS_BUILDINGS) {
      expect(CITY_BUILDING_BY_ID[b.id]).toBe(b);
      expect(AI_ROBOTICS_BUILDING_BY_ID[b.id]).toBe(b);
      expect(CITY_BUILDINGS.includes(b)).toBe(true);
    }
  });

  test('registers robotics resource in secondary catalog and covered storage class', () => {
    const res = SECONDARY_SUPPLY_RESOURCES.find((r) => r.id === 'robotics');
    expect(res).toBeTruthy();
    expect(res.name).toBe('Robotics Units');
    expect(res.tier).toBe(3);
    expect(res.category).toBe('finished');
    expect(res.unitValue).toBe(920);
    expect(res.unit).toBe('u');
    expect(res.color).toBe('#06b6d4');
    expect(res.storageClass).toBe('covered');
    expect(SUPPLY_RESOURCE_BY_ID.robotics).toBe(res);
    expect(RESOURCE_STORAGE_CLASS.robotics).toBe('covered');
    expect(getResourceStorageClass('robotics')).toBe('covered');
    expect(canStoreResource({ buildingId: 'warehouse', storageClass: 'covered' }, 'robotics')).toBe(true);
    expect(canStoreResource({ buildingId: 'aggregate_yard', storageClass: 'aggregate' }, 'robotics')).toBe(false);
  });
});

describe('Age VI Robotics Factory Production', () => {
  test('robotics_factory consumes steel, aluminum, electronics and outputs robotics + export revenue', () => {
    const recipe = BUILDING_RECIPES.robotics_factory;
    expect(recipe).toEqual({
      tier: 3,
      sector: 'factory',
      inputs: { steel: 2, aluminum: 2, electronics: 2 },
      outputs: { robotics: 2 },
      exportValue: 2600,
    });

    const state = {
      tick: 24,
      company: { money: 100000, ledger: {} },
      settings: {},
      supplyChain: {
        stockpile: { steel: 10, aluminum: 10, electronics: 10 },
        dailyIn: {},
        dailyOut: {},
        totalProduced: {},
        shortages: [],
        lastCycleTick: 0,
        dailyRevenue: 0,
      },
      cityBuildings: [
        { id: 1, buildingId: 'robotics_factory', stage: 3, originX: 10, originY: 10, ownerId: null },
      ],
    };

    const res = tickSupplyChain(state, null, { force: true });
    expect(res.ran).toBe(true);
    expect(res.produced.robotics).toBe(2);
    expect(res.consumed.steel).toBe(2);
    expect(res.consumed.aluminum).toBe(2);
    expect(res.consumed.electronics).toBe(2);
    expect(res.dailyRevenue).toBe(2600);
    expect(state.supplyChain.stockpile.robotics).toBe(2);
  });
});

describe('AI Data Center — 150 MW Power Demand & Distribution Boost', () => {
  test('draws 150 MW power demand on the power grid', () => {
    const state = {
      settings: { powerGrid: true, republicMode: true },
      cityBuildings: [
        { id: 1, buildingId: 'coal_power_plant', stage: 3, originX: 10, originY: 10, lastRan: true },
        { id: 2, buildingId: 'substation', stage: 3, originX: 14, originY: 10 },
        { id: 3, buildingId: 'ai_data_center', stage: 3, originX: 16, originY: 10, ownerId: null },
      ],
    };

    const pg = recomputePowerGrid(state);
    expect(pg).toBeTruthy();
    expect(pg.networks.length).toBe(1);
    expect(pg.networks[0].supply).toBe(400);
    expect(pg.networks[0].demand).toBe(150);
    expect(powerRatio(state, 3)).toBe(1);

    // Two AI Data Centers demand 300 MW <= 400 MW plant supply (ratio 1); three demand 450 MW -> brownout 400 / 450
    state.cityBuildings.push({ id: 4, buildingId: 'ai_data_center', stage: 3, originX: 15, originY: 12, ownerId: null });
    const pg2 = recomputePowerGrid(state);
    expect(pg2.networks[0].demand).toBe(300);
    expect(powerRatio(state, 3)).toBe(1);
    state.cityBuildings.push({ id: 5, buildingId: 'ai_data_center', stage: 3, originX: 14, originY: 12, ownerId: null });
    const pg3 = recomputePowerGrid(state);
    expect(pg3.networks[0].demand).toBe(450);
    expect(powerRatio(state, 3)).toBeCloseTo(400 / 450, 4);
  });

  test('grants +25% throughput (cap +75%) and +4 tile radius (cap +12) per operational powered AI Data Center', () => {
    const baseState = {
      tick: 24,
      settings: { distributionOffices: true, physicalResources: true, powerGrid: true },
      powerGrid: {
        byBuilding: { 10: 1, 11: 1, 12: 1, 13: 1, 14: 0 },
      },
      cityBuildings: [
        // Distribution Office at (10, 10)
        { id: 1, buildingId: 'distribution_office', stage: 3, originX: 10, originY: 10, ownerId: null },
        // Producer at (26, 10) -> Manhattan distance 16 (> base 12, reachable with 1 AI Data Center: 12 + 4 = 16)
        { id: 2, buildingId: 'iron_mine', stage: 3, originX: 26, originY: 10, ownerId: null, storage: { iron_ore: 100 } },
        // Consumer at (10, 14) -> Manhattan distance 4
        { id: 3, buildingId: 'steel_mill', stage: 3, originX: 10, originY: 14, ownerId: null, storage: {} },
      ],
    };

    // Without AI Data Center: distance 16 > 12 -> 0 moved
    expect(getDistributionAiBonus(baseState, null)).toEqual({ count: 0, throughputMult: 1, radiusBonus: 0 });
    const res0 = tickDistribution(baseState, { force: true });
    expect(res0.totalMoved).toBe(0);

    // Add 1 powered AI Data Center (same owner) -> radius 16, throughput 40 * 1.25 = 50
    baseState.cityBuildings.push(
      { id: 10, buildingId: 'ai_data_center', stage: 3, originX: 5, originY: 5, ownerId: null },
    );
    // Unpowered AI Data Center and rival AI Data Center should not count
    baseState.cityBuildings.push(
      { id: 14, buildingId: 'ai_data_center', stage: 3, originX: 6, originY: 5, ownerId: null },
      { id: 15, buildingId: 'ai_data_center', stage: 3, originX: 7, originY: 5, ownerId: 99 },
    );
    expect(getDistributionAiBonus(baseState, null)).toEqual({ count: 1, throughputMult: 1.25, radiusBonus: 4 });
    const res1 = tickDistribution(baseState, { force: true });
    expect(res1.totalMoved).toBe(50);

    // Add 3 more powered AI Data Centers (total 4) -> capped at +75% throughput (70) and +12 radius (24)
    baseState.cityBuildings.push(
      { id: 11, buildingId: 'ai_data_center', stage: 3, originX: 5, originY: 6, ownerId: null },
      { id: 12, buildingId: 'ai_data_center', stage: 3, originX: 5, originY: 7, ownerId: null },
      { id: 13, buildingId: 'ai_data_center', stage: 3, originX: 5, originY: 8, ownerId: null },
    );
    expect(getDistributionAiBonus(baseState, null)).toEqual({ count: 4, throughputMult: 1.75, radiusBonus: 12 });

    // Place a mine at Manhattan distance 24 (10 + 24 = 34) with 100 iron_ore, reset mill storage
    baseState.cityBuildings[1].storage.iron_ore = 0;
    baseState.cityBuildings[2].storage.iron_ore = 0;
    baseState.cityBuildings.push(
      { id: 20, buildingId: 'iron_mine', stage: 3, originX: 34, originY: 10, ownerId: null, storage: { iron_ore: 100 } },
    );
    const res4 = tickDistribution(baseState, { force: true });
    expect(res4.totalMoved).toBe(70);
  });
});

describe('Automation Hub — Workforce Reduction & +25% Production Boost', () => {
  test('reduces industrial/logistics job requirements by 30% within Manhattan 16 when powered', () => {
    const state = {
      settings: { workforce: true, powerGrid: true },
      powerGrid: { byBuilding: { 10: 1, 11: 0 } },
      towns: [],
      cityBuildings: [
        // Steel mill near powered hub (distance 8 <= 16): base jobs 340 -> round(340 * 0.70) = 238
        { id: 1, buildingId: 'steel_mill', stage: 3, originX: 10, originY: 10, ownerId: null },
        // Steel mill far from powered hub (distance 20 > 16): base jobs 340
        { id: 2, buildingId: 'steel_mill', stage: 3, originX: 38, originY: 10, ownerId: null },
        // Powered automation hub at (18, 10)
        { id: 10, buildingId: 'automation_hub', stage: 3, originX: 18, originY: 10, ownerId: null },
        // Unpowered automation hub right next to steel mill #2 at (39, 10)
        { id: 11, buildingId: 'automation_hub', stage: 3, originX: 39, originY: 10, ownerId: null },
      ],
    };

    expect(hasPoweredAutomationHubNear(state, state.cityBuildings[0])).toBe(true);
    expect(hasPoweredAutomationHubNear(state, state.cityBuildings[1])).toBe(false);

    const wf = recomputeWorkforce(state);
    expect(wf.byBuilding[1].jobs).toBe(Math.round(340 * 0.70));
    expect(wf.byBuilding[2].jobs).toBe(340);
  });

  test('grants +25% production boost additive with tech factoryMult/miningMult in supplyChain', () => {
    const makeState = (withHub) => ({
      tick: 24,
      company: { money: 50000, ledger: {} },
      settings: {},
      supplyChain: {
        stockpile: { iron_ore: 50, coal: 50 },
        dailyIn: {},
        dailyOut: {},
        totalProduced: {},
        shortages: [],
        lastCycleTick: 0,
        dailyRevenue: 0,
      },
      cityBuildings: [
        // Steel mill: base output steel = 4
        { id: 1, buildingId: 'steel_mill', stage: 3, originX: 10, originY: 10, ownerId: null },
        ...(withHub ? [{ id: 2, buildingId: 'automation_hub', stage: 3, originX: 20, originY: 10, ownerId: null }] : []),
      ],
    });

    // With tech factoryMult = 1.25:
    // Without hub: round(4 * 1.25) = 5
    // With hub (additive +0.25 -> 1.50): round(4 * 1.50) = 6
    const noHub = tickSupplyChain(makeState(false), { factoryMult: 1.25 }, { force: true });
    const withHub = tickSupplyChain(makeState(true), { factoryMult: 1.25 }, { force: true });
    expect(noHub.produced.steel).toBe(5);
    expect(withHub.produced.steel).toBe(6);
  });
});

describe('Robotic Construction Vehicles — Tech Gating, Zero-Worker Immunity & 4.0x Cap', () => {
  test('exports ROBOTIC_CONSTRUCTION_VEHICLES with exact specs', () => {
    expect(ROBOTIC_CONSTRUCTION_VEHICLES.robo_paver).toMatchObject({
      id: 'robo_paver',
      name: 'Autonomous Laser Paver',
      efficiency: 0.90,
      autonomous: true,
      cost: 12000,
      techRequired: 'autonomous_robotics',
    });
    expect(ROBOTIC_CONSTRUCTION_VEHICLES.robo_crane).toMatchObject({
      id: 'robo_crane',
      name: 'Autonomous Swarm Crane',
      efficiency: 1.05,
      autonomous: true,
      cost: 15000,
      techRequired: 'autonomous_robotics',
    });
    expect(ROBOTIC_CONSTRUCTION_VEHICLES.robo_assembler).toMatchObject({
      id: 'robo_assembler',
      name: 'Robotic 3D-Print Assembler',
      efficiency: 1.15,
      autonomous: true,
      cost: 18000,
      techRequired: 'autonomous_robotics',
    });
  });

  test('enforces autonomous_robotics tech gating under techTreeGating and techDrivenAges', () => {
    const g = flatGame(7);
    setSetting(g.state, 'techTreeGating', true);
    const reg = registerConstructionOffice(g.state, { x: 10, y: 10, requireRoad: false });
    expect(reg.ok).toBe(true);

    // Locked before researching autonomous_robotics
    const blocked = assignMachineryToOffice(g.state, reg.office.id, 'robo_crane', { free: true });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('autonomous_robotics');

    // Unlock autonomous_robotics -> succeeds
    g.state.research = { unlocked: ['autonomous_robotics'], points: 0, totalEarned: 0, activeTechId: null };
    const allowed = assignMachineryToOffice(g.state, reg.office.id, 'robo_crane', { free: true });
    expect(allowed.ok).toBe(true);
    expect(countOfficeRoboticUnits(reg.office)).toBe(1);
  });

  test('raises machinery efficiency cap from 2.5 to 4.0 when autonomous robotic units are present', () => {
    const g = flatGame(8);
    const conv = registerConstructionOffice(g.state, {
      x: 10, y: 10, requireRoad: false,
      vehicles: ['crane', 'crane', 'crane', 'crane', 'crane', 'crane'], // 6 * 0.55 = 3.30 -> capped at 2.5
    });
    expect(getOfficeMachineryEfficiency(conv.office)).toBe(2.5);

    const robo = registerConstructionOffice(g.state, {
      x: 12, y: 10, requireRoad: false,
      vehicles: ['robo_assembler', 'robo_assembler', 'robo_assembler', 'robo_assembler'], // 4 * 1.15 = 4.60 -> capped at 4.0
    });
    expect(getOfficeMachineryEfficiency(robo.office)).toBe(4.0);
  });

  test('provides zero-human-worker immunity via virtual robotic crew floor while still requiring materials', () => {
    // Direct computeBuildSpeedMultiplier checks
    const humanStall = computeBuildSpeedMultiplier({ machineryEfficiency: 1.5, workers: 0, materialFraction: 1, roboCount: 0 });
    expect(humanStall).toEqual({ speed: 0, stallReason: 'out_of_workers' });

    const roboRuns = computeBuildSpeedMultiplier({ machineryEfficiency: 4.0, workers: 0, requiredWorkers: 8, materialFraction: 1, roboCount: 2 });
    // effectiveWorkers = max(0, 2 * 6) = 12 -> workerFactor = min(1.5, 12/8) = 1.5; machineryFactor = 4.0 -> speed = 6.0
    expect(roboRuns.stallReason).toBeNull();
    expect(roboRuns.speed).toBe(6);

    const roboNoMat = computeBuildSpeedMultiplier({ machineryEfficiency: 4.0, workers: 0, materialFraction: 0, roboCount: 2 });
    expect(roboNoMat).toEqual({ speed: 0, stallReason: 'out_of_materials' });

    // End-to-end dispatchConstructionOffices with 0 human workers + robotic units
    const g = flatGame(9);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'materialConstruction', true);
    setSetting(g.state, 'strictPhysicalConstruction', true);

    const officeRes = registerConstructionOffice(g.state, {
      x: 10, y: 10,
      requireRoad: false,
      workersAvailable: 0,
      vehicles: ['robo_assembler', 'robo_crane'],
      materialStock: { steel: 20, concrete: 20 },
    });
    expect(officeRes.ok).toBe(true);

    if (!Array.isArray(g.state.cityBuildings)) g.state.cityBuildings = [];
    g.state.cityBuildings.push({
      id: 99,
      buildingId: 'robotics_factory',
      stage: 1,
      originX: 12,
      originY: 10,
      site: {
        required: { steel: 10, concrete: 10 },
        delivered: { steel: 0, concrete: 0 },
        laborRequired: 40,
        laborDelivered: 0,
        phase: 'groundworks',
        requireLabor: true,
      },
    });

    const summary = dispatchConstructionOffices(g.state);
    expect(summary.materialsDelivered).toBeGreaterThan(0);
    expect(summary.dispatchedSites).toBe(1);
    expect(summary.stalledSites).toBe(0);
    expect(g.state.cityBuildings[g.state.cityBuildings.length - 1].site.stallReason).toBeNull();
    expect(g.state.cityBuildings[g.state.cityBuildings.length - 1].site.workersOnSite).toBe(12);
  });
});
