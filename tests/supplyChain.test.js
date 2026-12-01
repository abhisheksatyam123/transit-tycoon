/**
 * Round 9 Package 1 tests: Raw-Material Supply Chain & Production Engine.
 */
import { test, expect, describe } from 'bun:test';
import {
  SUPPLY_RESOURCES,
  SUPPLY_RESOURCE_BY_ID,
  BUILDING_RECIPES,
  BUILDING_MATERIAL_BONUS,
} from '../js/config/supplyChain.js';
import {
  SUPPLY_CYCLE_TICKS,
  MAX_STOCKPILE,
  ensureSupplyChain,
  tickSupplyChain,
  consumeBuildingMaterials,
  getSupplyChainSnapshot,
} from '../js/simulation/supplyChain.js';

function makeBuilding(id, buildingId, stage = 3) {
  return { id, buildingId, stage };
}

function makeState(buildings = [], tick = SUPPLY_CYCLE_TICKS, money = 10000) {
  return {
    tick,
    company: { money },
    cityBuildings: buildings,
  };
}

describe('supplyChain config catalog', () => {
  test('exports all tiered resources, recipes, and construction material bonuses', () => {
    expect(SUPPLY_RESOURCES.length).toBe(14);
    const expectedResources = [
      'iron_ore', 'bauxite', 'coal', 'crops',
      'steel', 'aluminum', 'concrete', 'electronics', 'packaged_food',
      'vehicles', 'consumer_goods',
    ];
    for (const id of expectedResources) {
      const r = SUPPLY_RESOURCE_BY_ID[id];
      expect(r).toBeTruthy();
      expect(typeof r.name).toBe('string');
      expect([1, 2, 3]).toContain(r.tier);
      expect(typeof r.unitValue).toBe('number');
    }

    const expectedRecipes = [
      'iron_mine', 'bauxite_mine', 'coal_mine', 'grain_farm', 'greenhouse_farm',
      'steel_mill', 'aluminum_smelter', 'concrete_plant', 'food_plant',
      'bakery_cafe', 'electronics_fab', 'auto_workshop', 'car_factory', 'logistics_hub',
    ];
    for (const bid of expectedRecipes) {
      const recipe = BUILDING_RECIPES[bid];
      expect(recipe).toBeTruthy();
      expect([1, 2, 3]).toContain(recipe.tier);
      expect(typeof recipe.inputs).toBe('object');
      expect(typeof recipe.outputs).toBe('object');
    }

    expect(BUILDING_MATERIAL_BONUS.residential.steel).toBeGreaterThan(0);
    expect(BUILDING_MATERIAL_BONUS.industrial.concrete).toBeGreaterThan(0);
  });
});

describe('supplyChain lazy initialization and cycle gating', () => {
  test('keeps untouched baseline state without supplyChain property', () => {
    const state = { tick: SUPPLY_CYCLE_TICKS, cityBuildings: [] };
    const res = tickSupplyChain(state);
    expect(res.ran).toBe(false);
    expect(state.supplyChain).toBeUndefined();

    const snap = getSupplyChainSnapshot(state);
    expect(snap.stockpile).toEqual({});
    expect(snap.shortages).toEqual([]);
    expect(snap.dailyRevenue).toBe(0);
    expect(state.supplyChain).toBeUndefined();
  });

  test('runs only on SUPPLY_CYCLE_TICKS multiples unless opts.force is true', () => {
    const state = makeState([makeBuilding(1, 'iron_mine', 3)], 10);
    expect(tickSupplyChain(state).ran).toBe(false);
    expect(state.supplyChain).toBeUndefined();

    const forced = tickSupplyChain(state, null, { force: true });
    expect(forced.ran).toBe(true);
    expect(state.supplyChain.stockpile.iron_ore).toBe(6);

    // Incomplete buildings (stage < 3) do not produce
    const incompleteState = makeState([makeBuilding(1, 'iron_mine', 2)], SUPPLY_CYCLE_TICKS);
    expect(tickSupplyChain(incompleteState).ran).toBe(false);
  });
});

describe('vertical supply chain production', () => {
  test('full automotive vertical chain executes in a single cycle (Tier 1 -> Tier 2 -> Tier 3)', () => {
    // Deliberately place Tier 3 first and Tier 1 last to verify tier ordering
    const state = makeState([
      makeBuilding(1, 'car_factory', 3),
      makeBuilding(2, 'electronics_fab', 3),
      makeBuilding(3, 'steel_mill', 3),
      makeBuilding(4, 'aluminum_smelter', 3),
      makeBuilding(5, 'iron_mine', 3),
      makeBuilding(6, 'bauxite_mine', 3),
      makeBuilding(7, 'coal_mine', 3),
    ], SUPPLY_CYCLE_TICKS, 50000);

    const res = tickSupplyChain(state);
    expect(res.ran).toBe(true);
    expect(res.shortages).toEqual([]);

    const snap = getSupplyChainSnapshot(state);
    // Tier 1: iron_ore +6, bauxite +5, coal +6
    // Tier 2:
    //   steel_mill: -4 iron_ore, -2 coal -> +4 steel
    //   aluminum_smelter: -4 bauxite, -2 coal -> +4 aluminum
    //   electronics_fab: -2 aluminum -> +3 electronics
    // Tier 3:
    //   car_factory: -3 steel, -2 aluminum, -1 electronics -> +3 vehicles, +2100 export revenue
    expect(snap.stockpile.iron_ore).toBe(2);
    expect(snap.stockpile.bauxite).toBe(1);
    expect(snap.stockpile.coal).toBe(2);
    expect(snap.stockpile.steel).toBe(1);
    expect(snap.stockpile.aluminum).toBe(0);
    expect(snap.stockpile.electronics).toBe(2);
    expect(snap.stockpile.vehicles).toBe(3);

    expect(snap.dailyRevenue).toBe(2100);
    expect(state.company.money).toBe(52100);
    expect(snap.totalProduced.vehicles).toBe(3);
    expect(snap.netFlow.steel).toBe(1);
    expect(snap.netFlow.aluminum).toBe(0);
  });

  test('food and consumer goods chain produces packaged_food, consumer_goods, and export revenue', () => {
    const state = makeState([
      makeBuilding(1, 'logistics_hub', 3),
      makeBuilding(2, 'food_plant', 3),
      makeBuilding(3, 'grain_farm', 3),
    ], SUPPLY_CYCLE_TICKS, 1000);

    tickSupplyChain(state);
    const snap = getSupplyChainSnapshot(state);
    // grain_farm: +6 crops -> food_plant: -4 crops, +4 packaged_food -> logistics_hub: -2 packaged_food, +2 consumer_goods, +580
    expect(snap.stockpile.crops).toBe(2);
    expect(snap.stockpile.packaged_food).toBe(2);
    expect(snap.stockpile.consumer_goods).toBe(2);
    expect(snap.dailyRevenue).toBe(580);
    expect(state.company.money).toBe(1580);
  });

  test('caps resource stockpile at MAX_STOCKPILE (500)', () => {
    const state = makeState([makeBuilding(1, 'iron_mine', 3)], SUPPLY_CYCLE_TICKS);
    const sc = ensureSupplyChain(state);
    sc.stockpile.iron_ore = MAX_STOCKPILE - 2;

    tickSupplyChain(state);
    expect(sc.stockpile.iron_ore).toBe(MAX_STOCKPILE);
  });
});

describe('shortage detection, tech multipliers, materials bonus, and determinism', () => {
  test('records shortage when car_factory lacks aluminum', () => {
    const state = makeState([
      makeBuilding(1, 'car_factory', 3),
    ], SUPPLY_CYCLE_TICKS, 10000);
    const sc = ensureSupplyChain(state);
    sc.stockpile.steel = 3;
    sc.stockpile.electronics = 1;
    // aluminum intentionally omitted (0 < 2)

    const res = tickSupplyChain(state);
    expect(res.ran).toBe(true);
    expect(res.shortages.length).toBe(1);
    expect(res.shortages[0].buildingId).toBe('car_factory');
    expect(res.shortages[0].missing).toEqual(['aluminum']);
    expect(res.dailyRevenue).toBe(0);
    expect(state.company.money).toBe(10000);
    // Existing inputs must remain unconsumed when a shortage prevents production
    expect(sc.stockpile.steel).toBe(3);
    expect(sc.stockpile.electronics).toBe(1);
  });

  test('applies miningMult, farmMult, and factoryMult tech bonuses', () => {
    const state = makeState([
      makeBuilding(1, 'iron_mine', 3),
      makeBuilding(2, 'coal_mine', 3),
      makeBuilding(3, 'grain_farm', 3),
      makeBuilding(4, 'steel_mill', 3),
      makeBuilding(5, 'auto_workshop', 3),
    ], SUPPLY_CYCLE_TICKS, 0);

    tickSupplyChain(state, { miningMult: 1.5, farmMult: 2.0, factoryMult: 1.5 });
    const snap = getSupplyChainSnapshot(state);
    // iron_mine: 6 * 1.5 = 9; coal_mine: 6 * 1.5 = 9; grain_farm: 6 * 2.0 = 12
    // steel_mill: -4 iron_ore, -2 coal -> 4 * 1.5 = 6 steel
    // auto_workshop: -1 steel -> round(1 * 1.5) = 2 vehicles, exportValue = round(650 * 1.5) = 975
    expect(snap.dailyIn.iron_ore).toBe(9);
    expect(snap.dailyIn.coal).toBe(9);
    expect(snap.dailyIn.crops).toBe(12);
    expect(snap.dailyIn.steel).toBe(6);
    expect(snap.dailyIn.vehicles).toBe(2);
    expect(snap.dailyRevenue).toBe(975);
    expect(state.company.money).toBe(975);
  });

  test('consumeBuildingMaterials accelerates construction when steel and concrete are available', () => {
    const state = makeState([], SUPPLY_CYCLE_TICKS);
    // Before supplyChain exists
    expect(consumeBuildingMaterials(state, 2, 2)).toEqual({ used: false, speedMultiplier: 1.0 });
    expect(state.supplyChain).toBeUndefined();

    const sc = ensureSupplyChain(state);
    sc.stockpile.steel = 3;
    sc.stockpile.concrete = 2;

    // Insufficient concrete -> no consumption
    expect(consumeBuildingMaterials(state, 2, 5)).toEqual({ used: false, speedMultiplier: 1.0 });
    expect(sc.stockpile.steel).toBe(3);
    expect(sc.stockpile.concrete).toBe(2);

    // Sufficient steel & concrete -> consumed, 1.35x speed
    expect(consumeBuildingMaterials(state, 2, 2)).toEqual({ used: true, speedMultiplier: 1.35 });
    expect(sc.stockpile.steel).toBe(1);
    expect(sc.stockpile.concrete).toBe(0);
    expect(sc.dailyOut.steel).toBe(2);
    expect(sc.dailyOut.concrete).toBe(2);
  });

  test('is strictly deterministic across identical multi-cycle runs', () => {
    const runSim = () => {
      const s = makeState([
        makeBuilding(1, 'iron_mine', 3),
        makeBuilding(2, 'bauxite_mine', 3),
        makeBuilding(3, 'coal_mine', 3),
        makeBuilding(4, 'steel_mill', 3),
        makeBuilding(5, 'aluminum_smelter', 3),
        makeBuilding(6, 'electronics_fab', 3),
        makeBuilding(7, 'car_factory', 3),
      ], 0, 25000);

      for (let t = 1; t <= SUPPLY_CYCLE_TICKS * 5; t++) {
        s.tick = t;
        tickSupplyChain(s, { miningMult: 1.25, factoryMult: 1.2 });
      }
      return { snap: getSupplyChainSnapshot(s), money: s.company.money };
    };

    const a = runSim();
    const b = runSim();
    expect(a).toEqual(b);
  });
});
