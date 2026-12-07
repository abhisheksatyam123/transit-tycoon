/**
 * Phase 3A tests:
 *   - Deposit-Enforced Extractors & Material-Gated Nation Construction (`js/simulation/nationConstruction.js`)
 */
import { describe, test, expect } from 'bun:test';
import {
  NATION_ERA_BUILDINGS,
  NATION_BUILDING_BY_ID,
  initNationConstruction,
  validateNationBuildingPlacement,
  startNationConstruction,
  deliverMaterialsToSite,
  computeExtractorOutput,
  tickNationConstructionDaily,
} from '../js/simulation/nationConstruction.js';
import { DEPOSIT_BY_ID } from '../js/simulation/deposits.js';
import { NATION_TECH_BY_ID } from '../js/config/nationEras.js';
import { initNationProgress } from '../js/simulation/nationProgress.js';

/** Build a small deterministic synthetic map for testing placement & extraction. */
function makeTestMap(width = 16, height = 16) {
  const tiles = new Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      tiles[y * width + x] = {
        terrain: x === 0 ? 'water' : 'grass',
        height: x === 0 ? 0 : 1,
        deposit: null,
        building: null,
      };
    }
  }
  return { width, height, tiles };
}

/** Place a deterministic geological deposit on a test map tile. */
function setDeposit(map, x, y, type, richness) {
  map.tiles[y * map.width + x].deposit = { type, richness };
}

/** Build a fresh Nation Mode state with a test map. */
function makeNationState(map = makeTestMap()) {
  const state = { map };
  initNationProgress(state);
  initNationConstruction(state);
  return state;
}

describe('NATION_ERA_BUILDINGS catalog integrity', () => {
  test('covers all 6 eras, all 6 categories, and all required building IDs', () => {
    expect(NATION_ERA_BUILDINGS.length).toBeGreaterThanOrEqual(18);
    expect(Object.keys(NATION_BUILDING_BY_ID).length).toBe(NATION_ERA_BUILDINGS.length);

    const expectedEras = [
      'stone',
      'bronze_iron',
      'medieval_steam',
      'industrial',
      'electrical_oil',
      'modern',
    ];
    const seenEras = new Set(NATION_ERA_BUILDINGS.map((b) => b.eraId));
    for (const eraId of expectedEras) {
      expect(seenEras.has(eraId)).toBe(true);
    }

    const expectedCategories = [
      'housing',
      'extraction',
      'industry',
      'education',
      'research',
      'utilities',
    ];
    const seenCategories = new Set(NATION_ERA_BUILDINGS.map((b) => b.category));
    for (const cat of expectedCategories) {
      expect(seenCategories.has(cat)).toBe(true);
    }

    const requiredIds = [
      'timber_camp', 'flint_quarry', 'clay_pit', 'grain_farm', 'mudbrick_huts', 'elder_circle',
      'copper_mine', 'bronze_foundry', 'sawmill', 'brickworks', 'stone_granary',
      'coal_shaft', 'iron_mine', 'coal_power_plant', 'masonry_school',
      'blast_furnace', 'brick_apartments', 'technical_university', 'steel_mill', 'concrete_plant', 'vehicle_factory',
      'oil_derrick', 'oil_refinery', 'oil_power_plant', 'prefab_factory', 'consumer_goods_factory', 'prefab_panel_block', 'research_institute',
      'uranium_mine', 'electronics_fab', 'nuclear_power_plant', 'modern_highrise', 'nuclear_research_lab',
    ];
    for (const id of requiredIds) {
      expect(NATION_BUILDING_BY_ID[id]).toBeDefined();
    }
  });

  test('every building has valid schema, valid techId in NATION_TECH_BY_ID, and valid depositRequired in DEPOSIT_BY_ID', () => {
    const validEdTiers = new Set(['uneducated', 'basic', 'university']);

    for (const b of NATION_ERA_BUILDINGS) {
      expect(typeof b.id).toBe('string');
      expect(typeof b.name).toBe('string');
      expect(typeof b.eraId).toBe('string');
      expect(Array.isArray(b.footprint)).toBe(true);
      expect(b.footprint.length).toBe(2);
      expect(b.footprint[0]).toBeGreaterThanOrEqual(1);
      expect(b.footprint[1]).toBeGreaterThanOrEqual(1);
      expect(typeof b.materials).toBe('object');
      expect(Object.keys(b.materials).length).toBeGreaterThan(0);
      expect(b.buildWorkDays).toBeGreaterThan(0);
      expect(b.workers).toBeGreaterThanOrEqual(0);
      expect(validEdTiers.has(b.educationTier)).toBe(true);
      expect(typeof b.residents).toBe('number');
      expect(typeof b.educationSeats).toBe('number');
      expect(typeof b.researchPerDay).toBe('number');
      expect(typeof b.produces).toBe('object');
      expect(typeof b.consumes).toBe('object');

      if (b.eraId === 'stone') {
        expect(b.techId).toBeNull();
      } else {
        expect(typeof b.techId).toBe('string');
        expect(NATION_TECH_BY_ID[b.techId]).toBeDefined();
      }

      if (b.depositRequired !== null) {
        expect(Boolean(DEPOSIT_BY_ID[b.depositRequired]) || b.depositRequired === 'uranium').toBe(true);
      }
    }
  });
});

describe('initNationConstruction idempotency', () => {
  test('seeds starter stockpile and preserves existing data on repeat calls', () => {
    const state = { map: makeTestMap() };
    initNationConstruction(state);

    expect(state.nationStockpile).toEqual({ timber: 30, stone: 20, clay: 15, food: 120 });
    expect(state.nationBuildings).toEqual([]);
    expect(state.nationConstructionSites).toEqual([]);
    expect(state.nextNationBuildingId).toBe(1);

    state.nationStockpile.timber = 99;
    state.nextNationBuildingId = 7;
    initNationConstruction(state);

    expect(state.nationStockpile.timber).toBe(99);
    expect(state.nextNationBuildingId).toBe(7);
  });
});

describe('Deposit-enforced extractor placement & richness scaling', () => {
  test('rejects extractors on empty tiles, wrong deposits, water, and out-of-bounds', () => {
    const map = makeTestMap();
    setDeposit(map, 4, 4, 'clay', 80);
    setDeposit(map, 6, 6, 'stone', 60);
    const state = makeNationState(map);

    // Empty tile
    const emptyRes = validateNationBuildingPlacement(state, 'timber_camp', 3, 3);
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.reason).toBe('missing_deposit');

    // Wrong deposit tile (timber_camp on clay)
    const wrongRes = validateNationBuildingPlacement(state, 'timber_camp', 4, 4);
    expect(wrongRes.ok).toBe(false);
    expect(wrongRes.reason).toBe('wrong_deposit');

    // flint_quarry (not in deposits.js EXTRACTOR_TO_DEPOSIT) still strictly requires stone
    const flintEmpty = validateNationBuildingPlacement(state, 'flint_quarry', 3, 3);
    expect(flintEmpty.ok).toBe(false);
    expect(flintEmpty.reason).toBe('missing_deposit');

    const flintWrong = validateNationBuildingPlacement(state, 'flint_quarry', 4, 4);
    expect(flintWrong.ok).toBe(false);
    expect(flintWrong.reason).toBe('wrong_deposit');

    // Water tile
    const waterRes = validateNationBuildingPlacement(state, 'mudbrick_huts', 0, 5);
    expect(waterRes.ok).toBe(false);
    expect(waterRes.reason).toBe('water_tile');

    // Out of bounds
    const oobRes = validateNationBuildingPlacement(state, 'mudbrick_huts', 20, 20);
    expect(oobRes.ok).toBe(false);
    expect(oobRes.reason).toBe('out_of_bounds');
  });

  test('accepts extractors on matching deposits and scales output deterministically by richness', () => {
    const map = makeTestMap();
    setDeposit(map, 5, 5, 'timber', 80);
    setDeposit(map, 6, 6, 'stone', 40);
    const state = makeNationState(map);

    const timberCheck = validateNationBuildingPlacement(state, 'timber_camp', 5, 5);
    expect(timberCheck.ok).toBe(true);
    expect(timberCheck.depositRichness).toBe(0.8);
    expect(timberCheck.yieldMultiplier).toBe(0.8);

    const stoneCheck = validateNationBuildingPlacement(state, 'flint_quarry', 6, 6);
    expect(stoneCheck.ok).toBe(true);
    expect(stoneCheck.depositRichness).toBe(0.4);
    expect(stoneCheck.yieldMultiplier).toBe(0.4);

    // Richness scaling via computeExtractorOutput (both normalized 0.2..1.0 and raw 20..100)
    const timberDef = NATION_BUILDING_BY_ID.timber_camp;
    expect(computeExtractorOutput(timberDef, 0.8, 1, 1)).toEqual({ timber: 4.8 });
    expect(computeExtractorOutput(timberDef, 80, 1, 1)).toEqual({ timber: 4.8 });
    expect(computeExtractorOutput(timberDef, 0.5, 0.5, 1.2)).toEqual({ timber: 1.8 });
    // Clamps richness floor at 0.2
    expect(computeExtractorOutput(timberDef, 0.05, 1, 1)).toEqual({ timber: 1.2 });
  });

  test('prevents overlapping footprints with existing sites and completed buildings', () => {
    const map = makeTestMap();
    setDeposit(map, 5, 5, 'timber', 90);
    const state = makeNationState(map);

    const first = startNationConstruction(state, 'timber_camp', 5, 5);
    expect(first.ok).toBe(true);

    const dup = validateNationBuildingPlacement(state, 'mudbrick_huts', 5, 5);
    expect(dup.ok).toBe(false);
    expect(dup.reason).toBe('tile_occupied');
  });
});

describe('Tech-gated placement in Nation Mode', () => {
  test('rejects locked buildings before tech unlock and accepts after tech unlock', () => {
    const map = makeTestMap();
    setDeposit(map, 7, 7, 'copper', 75);
    setDeposit(map, 8, 8, 'coal', 90);
    const state = makeNationState(map);

    // Locked initially in Stone Age
    const copperBefore = validateNationBuildingPlacement(state, 'copper_mine', 7, 7);
    expect(copperBefore.ok).toBe(false);
    expect(copperBefore.reason).toBe('tech_locked');

    const coalBefore = validateNationBuildingPlacement(state, 'coal_shaft', 8, 8);
    expect(coalBefore.ok).toBe(false);
    expect(coalBefore.reason).toBe('tech_locked');

    // Unlock bronze_smelting -> copper_mine becomes valid, coal_shaft stays locked
    state.nation.unlocked.push('bronze_smelting');
    const copperAfter = validateNationBuildingPlacement(state, 'copper_mine', 7, 7);
    expect(copperAfter.ok).toBe(true);
    expect(copperAfter.depositRichness).toBe(0.75);

    expect(validateNationBuildingPlacement(state, 'coal_shaft', 8, 8).ok).toBe(false);

    // Unlock coal_mining_steam -> coal_shaft becomes valid on coal deposit
    state.nation.unlocked.push('coal_mining_steam');
    const coalAfter = validateNationBuildingPlacement(state, 'coal_shaft', 8, 8);
    expect(coalAfter.ok).toBe(true);
    expect(coalAfter.depositRichness).toBe(0.9);
  });
});

describe('Physical material-gated construction lifecycle', () => {
  test('makes 0 progress without materials, progresses proportionally on delivery, and completes when supplied', () => {
    const map = makeTestMap();
    const state = makeNationState(map);

    // Start mudbrick_huts (requires { timber: 6, clay: 8 }, buildWorkDays: 2) without pulling from stockpile
    const start = startNationConstruction(state, 'mudbrick_huts', 4, 4, { pullFromStockpile: false });
    expect(start.ok).toBe(true);
    const site = start.site;
    expect(site.status).toBe('awaiting_materials');
    expect(site.progress).toBe(0);
    expect(site.workDone).toBe(0);

    // Tick 3 days with 0 materials -> MUST remain at 0 progress
    for (let d = 0; d < 3; d++) {
      tickNationConstructionDaily(state, { pullFromStockpile: false });
    }
    expect(site.workDone).toBe(0);
    expect(site.progress).toBe(0);
    expect(site.status).toBe('awaiting_materials');
    expect(state.nationBuildings.length).toBe(0);

    // Deliver all timber (6/6) but 0 clay -> min ratio is still 0 => 0 progress
    const delTimber = deliverMaterialsToSite(state, site.id, 'timber', 10);
    expect(delTimber).toEqual({ delivered: 6, remaining: 0 });
    tickNationConstructionDaily(state, { pullFromStockpile: false });
    expect(site.progress).toBe(0);
    expect(site.workDone).toBe(0);

    // Deliver half clay (4/8) -> min ratio is 0.5 => progress strictly capped at 0.5
    const delClayHalf = deliverMaterialsToSite(state, site.id, 'clay', 4);
    expect(delClayHalf).toEqual({ delivered: 4, remaining: 4 });
    tickNationConstructionDaily(state, { pullFromStockpile: false });
    tickNationConstructionDaily(state, { pullFromStockpile: false });
    expect(site.progress).toBe(0.5);
    expect(site.workDone).toBe(1);
    expect(state.nationBuildings.length).toBe(0);

    // Deliver remaining clay (4/8) -> next daily tick completes the site (workDone 1 -> 2, progress 1)
    const delClayRest = deliverMaterialsToSite(state, site.id, 'clay', 4);
    expect(delClayRest).toEqual({ delivered: 4, remaining: 0 });

    const tickRes = tickNationConstructionDaily(state, { pullFromStockpile: false });
    expect(tickRes.completed.length).toBe(1);
    expect(tickRes.completed[0].buildingId).toBe('mudbrick_huts');
    expect(state.nationConstructionSites.length).toBe(0);
    expect(state.nationBuildings.length).toBe(1);
    expect(state.nationBuildings[0].id).toBe(site.id);
  });
});

describe('Extractor & industry daily production loop', () => {
  test('extractors add richness-scaled raw materials and industries refine inputs in nationStockpile', () => {
    const map = makeTestMap();
    setDeposit(map, 5, 5, 'copper', 80); // richness 0.8 => copper_mine produces 5 * 0.8 = 4 copper_ore/day
    const state = makeNationState(map);
    state.nation.unlocked.push('bronze_smelting');

    // Give ample stockpile to construct both copper_mine and bronze_foundry automatically
    state.nationStockpile = { timber: 50, stone: 50, clay: 30, food: 120, copper_ore: 0, bronze: 0 };

    const mineStart = startNationConstruction(state, 'copper_mine', 5, 5);
    expect(mineStart.ok).toBe(true);
    const foundryStart = startNationConstruction(state, 'bronze_foundry', 7, 5);
    expect(foundryStart.ok).toBe(true);

    // Both take 4 buildWorkDays -> tick 4 days to complete both
    let lastTick = null;
    for (let d = 0; d < 4; d++) {
      lastTick = tickNationConstructionDaily(state);
    }

    expect(state.nationConstructionSites.length).toBe(0);
    expect(state.nationBuildings.length).toBe(2);
    // On day 4, both complete and immediately run daily production:
    // copper_mine yields 4 copper_ore, bronze_foundry consumes 4 copper_ore + 2 timber -> 3 bronze
    expect(lastTick.produced.copper_ore).toBe(4);
    expect(lastTick.consumed.copper_ore).toBe(4);
    expect(lastTick.consumed.timber).toBe(2);
    expect(lastTick.produced.bronze).toBe(3);
    expect(state.nationStockpile.bronze).toBe(3);

    // One more day produces another 3 bronze
    const day5 = tickNationConstructionDaily(state);
    expect(day5.produced.copper_ore).toBe(4);
    expect(day5.produced.bronze).toBe(3);
    expect(state.nationStockpile.bronze).toBe(6);
  });

  test('industry does not produce when required inputs are missing from stockpile', () => {
    const map = makeTestMap();
    const state = makeNationState(map);
    state.nation.unlocked.push('bronze_smelting');
    state.nationStockpile = { timber: 0, copper_ore: 0, bronze: 0 };
    state.nationBuildings.push({
      id: 'nb_1',
      buildingId: 'bronze_foundry',
      x: 4,
      y: 4,
      footprint: [2, 1],
      eraId: 'bronze_iron',
      category: 'industry',
      depositRichness: null,
      yieldMultiplier: 1,
      stage: 3,
    });

    const tick = tickNationConstructionDaily(state);
    expect(tick.produced).toEqual({});
    expect(tick.consumed).toEqual({});
    expect(state.nationStockpile.bronze).toBe(0);
  });
});


describe('Power grid enforcement, manufacturing & uranium deposit enforcement', () => {
  test('throttles unpowered vehicle_factory and runs at full output when powered by coal_power_plant', () => {
    const map = makeTestMap();
    const state = makeNationState(map);
    state.nation.unlocked.push('coal_mining_steam', 'bessemer_steel');
    state.nationStockpile = { steel: 40, coal: 40, vehicles: 0, electricity: 0 };

    // Place a completed vehicle_factory (powerMW: -6, consumes { steel: 4, coal: 2 }, produces { vehicles: 3 })
    state.nationBuildings.push({
      id: 'vf_1',
      buildingId: 'vehicle_factory',
      x: 2,
      y: 2,
      footprint: [3, 2],
      eraId: 'industrial',
      category: 'industry',
      depositRichness: null,
      yieldMultiplier: 1,
      stage: 3,
    });

    // Unpowered: ratio === 0 => produces 0 vehicles
    const unpoweredTick = tickNationConstructionDaily(state);
    expect(state.nationPower).toEqual({ generatedMW: 0, demandMW: 6, ratio: 0 });
    expect(unpoweredTick.produced.vehicles).toBeUndefined();
    expect(state.nationStockpile.vehicles).toBe(0);

    // Add a completed coal_power_plant (powerMW: 45, consumes { coal: 4 }, produces { electricity: 45 })
    state.nationBuildings.push({
      id: 'cpp_1',
      buildingId: 'coal_power_plant',
      x: 6,
      y: 2,
      footprint: [3, 2],
      eraId: 'medieval_steam',
      category: 'utilities',
      depositRichness: null,
      yieldMultiplier: 1,
      stage: 3,
    });

    const poweredTick = tickNationConstructionDaily(state);
    expect(state.nationPower).toEqual({ generatedMW: 45, demandMW: 6, ratio: 1 });
    expect(poweredTick.produced.electricity).toBe(45);
    expect(poweredTick.produced.vehicles).toBe(3);
    expect(state.nationStockpile.vehicles).toBe(3);
  });

  test('nuclear_power_plant powers electronics_fab and consumer_goods_factory produces consumer_goods', () => {
    const map = makeTestMap();
    const state = makeNationState(map);
    state.nation.unlocked.push('electrification', 'semiconductor_fab', 'computing_networks');
    state.nationStockpile = {
      uranium_ore: 10,
      copper_ore: 20,
      fuel: 20,
      timber: 20,
      steel: 20,
      electronics: 0,
      consumer_goods: 0,
      electricity: 0,
    };

    state.nationBuildings.push(
      {
        id: 'npp_1',
        buildingId: 'nuclear_power_plant',
        x: 2,
        y: 2,
        footprint: [3, 3],
        eraId: 'modern',
        category: 'utilities',
        depositRichness: null,
        yieldMultiplier: 1,
        stage: 3,
      },
      {
        id: 'ef_1',
        buildingId: 'electronics_fab',
        x: 6,
        y: 2,
        footprint: [2, 2],
        eraId: 'modern',
        category: 'industry',
        depositRichness: null,
        yieldMultiplier: 1,
        stage: 3,
      },
      {
        id: 'cgf_1',
        buildingId: 'consumer_goods_factory',
        x: 9,
        y: 2,
        footprint: [2, 2],
        eraId: 'electrical_oil',
        category: 'industry',
        depositRichness: null,
        yieldMultiplier: 1,
        stage: 3,
      },
    );

    const tick = tickNationConstructionDaily(state);
    expect(state.nationPower).toEqual({ generatedMW: 250, demandMW: 18, ratio: 1 });
    expect(tick.produced.electricity).toBe(250);
    expect(tick.produced.electronics).toBe(5);
    expect(tick.produced.consumer_goods).toBe(6);
    expect(state.nationStockpile.electronics).toBe(5);
    expect(state.nationStockpile.consumer_goods).toBe(6);
  });

  test('uranium_mine enforces uranium deposits and rejects bauxite or empty tiles', () => {
    const map = makeTestMap();
    setDeposit(map, 4, 4, 'bauxite', 80);
    setDeposit(map, 8, 8, 'uranium', 75);
    const state = makeNationState(map);
    state.nation.unlocked.push('semiconductor_fab');

    expect(NATION_BUILDING_BY_ID.uranium_mine.footprint).toEqual([2, 2]);
    expect(NATION_BUILDING_BY_ID.uranium_mine.depositRequired).toBe('uranium');

    const emptyRes = validateNationBuildingPlacement(state, 'uranium_mine', 1, 1);
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.reason).toBe('missing_deposit');

    const bauxiteRes = validateNationBuildingPlacement(state, 'uranium_mine', 4, 4);
    expect(bauxiteRes.ok).toBe(false);
    expect(bauxiteRes.reason).toBe('wrong_deposit');

    const uraniumRes = validateNationBuildingPlacement(state, 'uranium_mine', 8, 8);
    expect(uraniumRes.ok).toBe(true);
    expect(uraniumRes.depositRichness).toBe(0.75);
  });
});
