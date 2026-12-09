/**
 * Wave 3 Track C tests: Expanded W&R:SR Secondary Material Chains
 * (gravel, wood, boards, bricks, cement, crude_oil, bitumen, asphalt, chemicals, clothes)
 * and the 8 corresponding secondary production buildings.
 */
import { describe, test, expect } from 'bun:test';
import {
  SUPPLY_RESOURCES,
  SECONDARY_SUPPLY_RESOURCES,
  ALL_SUPPLY_RESOURCES,
  SECONDARY_SUPPLY_RESOURCE_BY_ID,
  SUPPLY_RESOURCE_BY_ID,
  BUILDING_RECIPES,
} from '../js/config/supplyChain.js';
import {
  SUPPLY_AND_RESEARCH_BUILDINGS,
  SECONDARY_PRODUCTION_BUILDINGS,
  SECONDARY_PRODUCTION_BUILDING_BY_ID,
  LOGISTICS_BUILDINGS,
} from '../js/config/supplyBuildings.js';
import {
  CITY_BUILDINGS,
  CITY_BUILDING_BY_ID,
  rotatedFootprint,
} from '../js/config/cityBuildings.js';
import {
  SUPPLY_CYCLE_TICKS,
  ensureSupplyChain,
  tickSupplyChain,
  getSupplyChainSnapshot,
} from '../js/simulation/supplyChain.js';
import {
  freeStorageRoom,
  isStorageBuilding,
  tickFactoryConnections,
} from '../js/simulation/storage.js';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const EXPECTED_SECONDARY_RESOURCES = [
  { id: 'gravel', tier: 1, category: 'raw' },
  { id: 'wood', tier: 1, category: 'raw' },
  { id: 'crude_oil', tier: 1, category: 'raw' },
  { id: 'boards', tier: 2, category: 'refined' },
  { id: 'bricks', tier: 2, category: 'refined' },
  { id: 'cement', tier: 2, category: 'refined' },
  { id: 'bitumen', tier: 2, category: 'refined' },
  { id: 'asphalt', tier: 2, category: 'refined' },
  { id: 'chemicals', tier: 2, category: 'refined' },
  { id: 'clothes', tier: 3, category: 'finished' },
];

const EXPECTED_SECONDARY_BUILDINGS = [
  { id: 'gravel_quarry', w: 2, h: 2 },
  { id: 'sawmill_plant', w: 2, h: 2 },
  { id: 'brickworks', w: 2, h: 2 },
  { id: 'cement_mill', w: 3, h: 2 },
  { id: 'oil_pumpjack', w: 2, h: 2 },
  { id: 'asphalt_plant', w: 2, h: 2 },
  { id: 'chemical_plant', w: 3, h: 2 },
  { id: 'fabric_clothes_factory', w: 3, h: 2 },
];

function makeBuilding(id, buildingId, stage = 3, storage = null) {
  const b = { id, buildingId, stage };
  if (storage) b.storage = { ...storage };
  return b;
}

function makeState(buildings = [], tick = SUPPLY_CYCLE_TICKS, money = 10000, settings = null) {
  const s = {
    tick,
    company: { money },
    cityBuildings: buildings,
  };
  if (settings) s.settings = settings;
  return s;
}

describe('expanded secondary resources catalog', () => {
  test('preserves all 14 existing SUPPLY_RESOURCES IDs and order', () => {
    expect(SUPPLY_RESOURCES.length).toBe(14);
    expect(SUPPLY_RESOURCES.map((r) => r.id)).toEqual([
      'iron_ore', 'bauxite', 'coal', 'crops',
      'steel', 'aluminum', 'concrete', 'electronics', 'packaged_food',
      'vehicles', 'consumer_goods',
      'water', 'sewage', 'fuel',
    ]);
  });

  test('exports all 10 W&R:SR secondary resources with prices, icons, colors, and tiers', () => {
    expect(SECONDARY_SUPPLY_RESOURCES.length).toBe(11);
    expect(ALL_SUPPLY_RESOURCES.length).toBe(25);
    expect(new Set(ALL_SUPPLY_RESOURCES.map((r) => r.id)).size).toBe(25);

    for (const expected of EXPECTED_SECONDARY_RESOURCES) {
      const r = SUPPLY_RESOURCE_BY_ID[expected.id];
      expect(r).toBeDefined();
      expect(SECONDARY_SUPPLY_RESOURCE_BY_ID[expected.id]).toBe(r);
      expect(r.tier).toBe(expected.tier);
      expect(r.category).toBe(expected.category);
      expect(typeof r.name).toBe('string');
      expect(r.name.length).toBeGreaterThan(0);
      expect(typeof r.unitValue).toBe('number');
      expect(r.unitValue).toBeGreaterThan(0);
      expect(typeof r.unit).toBe('string');
      expect(HEX_COLOR_RE.test(r.color)).toBe(true);
      expect(typeof r.icon).toBe('string');
      expect(r.icon.length).toBeGreaterThan(0);
      expect(typeof r.storageClass).toBe('string');
    }
  });
});

describe('expanded secondary production buildings catalog', () => {
  test('exports all 8 secondary buildings integrated cleanly into CITY_BUILDINGS (length 78)', () => {
    expect(SUPPLY_AND_RESEARCH_BUILDINGS.length).toBe(9);
    expect(SECONDARY_PRODUCTION_BUILDINGS.length).toBe(8);
    expect(CITY_BUILDINGS.length).toBe(89);
    expect(new Set(CITY_BUILDINGS.map((b) => b.id)).size).toBe(89);

    for (const expected of EXPECTED_SECONDARY_BUILDINGS) {
      const spec = CITY_BUILDING_BY_ID[expected.id];
      expect(spec).toBeDefined();
      expect(SECONDARY_PRODUCTION_BUILDING_BY_ID[expected.id]).toBe(spec);
      expect(LOGISTICS_BUILDINGS.some((b) => b.id === expected.id)).toBe(true);
      expect(spec.category).toBe('industrial');
      expect(spec.w).toBe(expected.w);
      expect(spec.h).toBe(expected.h);
      expect(spec.rotatable).toBe(expected.w !== expected.h);
      expect(spec.cost).toBeGreaterThan(0);
      expect(spec.jobs).toBeGreaterThan(0);
      expect(spec.buildTicks).toBeGreaterThan(0);
      expect(spec.storageCap).toBeGreaterThan(0);
      expect(spec.storageClass).toBeNull();
      expect(typeof spec.outputStorageClass).toBe('string');
      expect(HEX_COLOR_RE.test(spec.colors.wall)).toBe(true);
      expect(HEX_COLOR_RE.test(spec.colors.roof)).toBe(true);
      expect(HEX_COLOR_RE.test(spec.colors.accent)).toBe(true);

      const fp0 = rotatedFootprint(spec, 10, 10, 0);
      expect(fp0.tiles.length).toBe(expected.w * expected.h);
      const fp1 = rotatedFootprint(spec, 10, 10, 1);
      expect(fp1.w).toBe(spec.rotatable ? expected.h : expected.w);
      expect(fp1.h).toBe(spec.rotatable ? expected.w : expected.h);

      // Factories must not be misclassified as dedicated storage yards, and must honor storageCap
      const inst = { id: 1, buildingId: expected.id, stage: 3, storage: {} };
      expect(isStorageBuilding(inst, { settings: { republicMode: true } })).toBe(false);
      expect(freeStorageRoom(inst, 'gravel', { settings: { republicMode: true } })).toBe(spec.storageCap);
    }
  });
});

describe('expanded W&R:SR production recipes & multi-tier execution', () => {
  test('all 8 new recipes and fuel_refinery bitumen co-product exist in BUILDING_RECIPES', () => {
    expect(BUILDING_RECIPES.gravel_quarry).toEqual({ tier: 1, sector: 'mining', inputs: {}, outputs: { gravel: 6 } });
    expect(BUILDING_RECIPES.oil_pumpjack).toEqual({ tier: 1, sector: 'mining', inputs: {}, outputs: { crude_oil: 5 } });
    expect(BUILDING_RECIPES.sawmill_plant).toEqual({ tier: 2, sector: 'factory', inputs: { wood: 4 }, outputs: { boards: 4 } });
    expect(BUILDING_RECIPES.brickworks).toEqual({ tier: 2, sector: 'factory', inputs: { coal: 2 }, outputs: { bricks: 5 } });
    expect(BUILDING_RECIPES.cement_mill).toEqual({ tier: 2, sector: 'factory', inputs: { gravel: 4, coal: 2 }, outputs: { cement: 4 } });
    expect(BUILDING_RECIPES.asphalt_plant).toEqual({ tier: 2, sector: 'factory', inputs: { gravel: 4, bitumen: 2 }, outputs: { asphalt: 4 } });
    expect(BUILDING_RECIPES.chemical_plant).toEqual({ tier: 2, sector: 'factory', inputs: { crude_oil: 3, wood: 2 }, outputs: { chemicals: 3 } });
    expect(BUILDING_RECIPES.fabric_clothes_factory).toEqual({
      tier: 3,
      sector: 'factory',
      inputs: { crops: 3, chemicals: 2 },
      outputs: { clothes: 3 },
      exportValue: 960,
    });
    expect(BUILDING_RECIPES.fuel_refinery.outputs).toEqual({ fuel: 4, bitumen: 2 });
  });

  test('construction chain (gravel, bricks, cement, bitumen, asphalt, boards) executes in one cycle', () => {
    // Deliberately place downstream factories before upstream extractors to verify tier/inputTier ordering
    const state = makeState([
      makeBuilding(1, 'asphalt_plant'),
      makeBuilding(2, 'cement_mill'),
      makeBuilding(3, 'brickworks'),
      makeBuilding(4, 'sawmill_plant'),
      makeBuilding(5, 'fuel_refinery'),
      makeBuilding(6, 'gravel_quarry'),
      makeBuilding(7, 'gravel_quarry'),
      makeBuilding(8, 'coal_mine'),
      makeBuilding(9, 'coal_mine'),
    ], SUPPLY_CYCLE_TICKS, 5000);
    const sc = ensureSupplyChain(state);
    sc.stockpile.wood = 4;

    const res = tickSupplyChain(state);
    expect(res.ran).toBe(true);
    expect(res.shortages).toEqual([]);

    const snap = getSupplyChainSnapshot(state);
    // 2x gravel_quarry (+12) -> cement_mill (-4) + asphalt_plant (-4) = 4 gravel left
    // 2x coal_mine (+12) -> brickworks (-2) + cement_mill (-2) + fuel_refinery (-3) = 5 coal left
    // fuel_refinery (+4 fuel, +2 bitumen) -> asphalt_plant (-2 bitumen) = 0 bitumen left, +4 asphalt
    // sawmill_plant (-4 wood) -> +4 boards
    expect(snap.stockpile.gravel).toBe(4);
    expect(snap.stockpile.coal).toBe(5);
    expect(snap.stockpile.fuel).toBe(4);
    expect(snap.stockpile.bitumen).toBe(0);
    expect(snap.stockpile.bricks).toBe(5);
    expect(snap.stockpile.cement).toBe(4);
    expect(snap.stockpile.asphalt).toBe(4);
    expect(snap.stockpile.boards).toBe(4);
    expect(snap.stockpile.wood).toBe(0);
  });

  test('petrochemical -> clothes chain (oil_pumpjack -> chemical_plant -> fabric_clothes_factory) earns export revenue', () => {
    const state = makeState([
      makeBuilding(1, 'fabric_clothes_factory'),
      makeBuilding(2, 'chemical_plant'),
      makeBuilding(3, 'oil_pumpjack'),
      makeBuilding(4, 'grain_farm'),
    ], SUPPLY_CYCLE_TICKS, 10000);
    const sc = ensureSupplyChain(state);
    sc.stockpile.wood = 2;

    const res = tickSupplyChain(state);
    expect(res.ran).toBe(true);
    expect(res.shortages).toEqual([]);

    const snap = getSupplyChainSnapshot(state);
    // oil_pumpjack: +5 crude_oil -> chemical_plant (-3 crude_oil, -2 wood -> +3 chemicals)
    // grain_farm: +6 crops -> fabric_clothes_factory (-3 crops, -2 chemicals -> +3 clothes, +960 revenue)
    expect(snap.stockpile.crude_oil).toBe(2);
    expect(snap.stockpile.wood).toBe(0);
    expect(snap.stockpile.chemicals).toBe(1);
    expect(snap.stockpile.crops).toBe(3);
    expect(snap.stockpile.clothes).toBe(3);
    expect(snap.dailyRevenue).toBe(960);
    expect(state.company.money).toBe(10960);
  });

  test('is strictly deterministic across identical multi-cycle runs', () => {
    const run = () => {
      const s = makeState([
        makeBuilding(1, 'gravel_quarry'),
        makeBuilding(2, 'coal_mine'),
        makeBuilding(3, 'oil_pumpjack'),
        makeBuilding(4, 'grain_farm'),
        makeBuilding(5, 'fuel_refinery'),
        makeBuilding(6, 'cement_mill'),
        makeBuilding(7, 'asphalt_plant'),
        makeBuilding(8, 'brickworks'),
        makeBuilding(9, 'chemical_plant'),
        makeBuilding(10, 'fabric_clothes_factory'),
      ], 0, 20000);
      ensureSupplyChain(s).stockpile.wood = 20;

      for (let t = 1; t <= SUPPLY_CYCLE_TICKS * 4; t++) {
        s.tick = t;
        tickSupplyChain(s, { miningMult: 1.2, factoryMult: 1.1 });
      }
      return { snap: getSupplyChainSnapshot(s), money: s.company.money };
    };
    expect(run()).toEqual(run());
  });
});

describe('Republic Mode placement, typed storage, and direct factory connections', () => {
  test('new secondary buildings place cleanly and transfer via tickFactoryConnections() and typed storage', () => {
    const g = flatGame(42);
    g.state.towns = [];
    expect(g.buildRoad(4, 22, 56, 22).ok).toBe(true);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'republicMode', true);

    const place = (id, x, y) => {
      const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0, { ignoreDeposits: true });
      expect(r.ok).toBe(true);
      return r.building;
    };

    // Chain 1: gravel_quarry (10,20, 2x2) -> aggregate_yard (12,20, 2x2) -> cement_mill (14,20, 3x2) <- coal_mine (17,20, 2x2)
    const quarry = place('gravel_quarry', 10, 20);
    const aggYard = place('aggregate_yard', 12, 20);
    const cementMill = place('cement_mill', 14, 20);
    const coalMine = place('coal_mine', 17, 20);

    // Chain 2: oil_pumpjack (22,20, 2x2) -> liquid_tank_farm (24,20, 2x2) -> chemical_plant (26,20, 3x2) -> fabric_clothes_factory (29,20, 3x2) -> warehouse (32,20, 2x2)
    const pumpjack = place('oil_pumpjack', 22, 20);
    const tankFarm = place('liquid_tank_farm', 24, 20);
    const chemPlant = place('chemical_plant', 26, 20);
    const clothesFac = place('fabric_clothes_factory', 29, 20);
    const wh = place('warehouse', 32, 20);
    chemPlant.storage = { wood: 10 };
    clothesFac.storage = { crops: 10 };

    // Cycle 1: extractors produce -> tickFactoryConnections pipes gravel, coal, crude_oil straight into mills/plants
    tickSupplyChain(g.state, null, { force: true });
    expect(quarry.storage.gravel).toBe(0);
    expect(aggYard.storage.gravel || 0).toBe(0);
    expect(cementMill.storage.gravel).toBe(6);
    expect(coalMine.storage.coal).toBe(0);
    expect(cementMill.storage.coal).toBe(6);

    expect(pumpjack.storage.crude_oil).toBe(0);
    expect(tankFarm.storage.crude_oil || 0).toBe(0);
    expect(chemPlant.storage.crude_oil).toBe(5);

    // Cycle 2: cement_mill produces cement; chemical_plant produces chemicals -> piped to fabric_clothes_factory
    const r2 = tickSupplyChain(g.state, null, { force: true });
    expect(r2.produced.cement).toBe(4);
    expect(cementMill.storage.cement).toBe(4);
    expect(r2.produced.chemicals).toBe(3);
    expect(chemPlant.storage.chemicals).toBe(0);
    expect(clothesFac.storage.chemicals).toBe(3);

    // Cycle 3: fabric_clothes_factory produces clothes -> piped into adjacent covered warehouse
    const r3 = tickSupplyChain(g.state, null, { force: true });
    expect(r3.produced.clothes).toBe(3);
    expect(clothesFac.storage.clothes).toBe(0);
    expect(wh.storage.clothes).toBe(3);
  });

  test('sawmill_plant and brickworks push boards & bricks into adjacent open_storage', () => {
    const state = {
      settings: { republicMode: true, physicalResources: true },
      cityBuildings: [
        { id: 1, buildingId: 'sawmill_plant', originX: 10, originY: 20, w: 2, h: 2, stage: 3, storage: { boards: 4 } },
        { id: 2, buildingId: 'open_storage', originX: 12, originY: 20, w: 2, h: 2, stage: 3, storage: {} },
        { id: 3, buildingId: 'brickworks', originX: 14, originY: 20, w: 2, h: 2, stage: 3, storage: { bricks: 5 } },
      ],
    };

    const res = tickFactoryConnections(state);
    expect(res.transferred).toBe(9);
    expect(state.cityBuildings[1].storage.boards).toBe(4);
    expect(state.cityBuildings[1].storage.bricks).toBe(5);
  });
});
