/**
 * Wave 1 Track B tests:
 *   - Typed Storage Enforcement (`js/simulation/storage.js`, `js/config/supplyBuildings.js`)
 *   - Direct Edge-Adjacent Factory Connections (`tickFactoryConnections`, `tickSupplyChain`)
 *   - Deposit-Gated Republic Extraction & Deposit Richness Output Scaling (`cityBuildings.js`, `supplyChain.js`)
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  TYPED_STORAGE_BUILDINGS,
  TYPED_STORAGE_BUILDING_BY_ID,
  LOGISTICS_BUILDINGS,
  WAREHOUSE_CAP,
} from '../js/config/supplyBuildings.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import {
  STORAGE_CAP,
  RESOURCE_STORAGE_CLASS,
  canStoreResource,
  totalStored,
  freeStorageRoom,
  areBuildingsEdgeAdjacent,
  tickFactoryConnections,
} from '../js/simulation/storage.js';
import {
  tickSupplyChain,
  creditBuildingStorage,
} from '../js/simulation/supplyChain.js';
import {
  validateBuildingPlacement,
  placeCityBuilding,
} from '../js/simulation/cityBuildings.js';
import { generateDeposits } from '../js/simulation/deposits.js';

function setupMap({ republic = true, physical = true, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(4, 22, 56, 22).ok).toBe(true);
  if (physical) setSetting(g.state, 'physicalResources', true);
  if (republic) setSetting(g.state, 'republicMode', true);
  return g;
}

function place(g, id, x, y, opts = {}) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0, opts);
  expect(r.ok).toBe(true);
  return r.building;
}

describe('typed storage classes & building catalog', () => {
  test('RESOURCE_STORAGE_CLASS maps all 5 classes and required resources', () => {
    for (const r of ['coal', 'iron_ore', 'bauxite', 'gravel']) {
      expect(RESOURCE_STORAGE_CLASS[r]).toBe('aggregate');
    }
    for (const r of ['steel', 'aluminum', 'concrete', 'vehicles', 'wood', 'boards', 'bricks']) {
      expect(RESOURCE_STORAGE_CLASS[r]).toBe('open');
    }
    for (const r of ['electronics', 'packaged_food', 'consumer_goods', 'clothes']) {
      expect(RESOURCE_STORAGE_CLASS[r]).toBe('covered');
    }
    for (const r of ['fuel', 'water', 'sewage', 'crude_oil', 'chemicals']) {
      expect(RESOURCE_STORAGE_CLASS[r]).toBe('liquid');
    }
    for (const r of ['crops', 'grain']) {
      expect(RESOURCE_STORAGE_CLASS[r]).toBe('silo');
    }
  });

  test('4 typed storage buildings exist in TYPED_STORAGE_BUILDINGS, LOGISTICS_BUILDINGS, and CITY_BUILDING_BY_ID', () => {
    const expected = [
      { id: 'aggregate_yard', storageClass: 'aggregate' },
      { id: 'open_storage', storageClass: 'open' },
      { id: 'liquid_tank_farm', storageClass: 'liquid' },
      { id: 'grain_silo', storageClass: 'silo' },
    ];
    expect(TYPED_STORAGE_BUILDINGS.length).toBe(4);
    for (const item of expected) {
      const spec = CITY_BUILDING_BY_ID[item.id];
      expect(spec).toBeDefined();
      expect(TYPED_STORAGE_BUILDING_BY_ID[item.id]).toBe(spec);
      expect(LOGISTICS_BUILDINGS.some((b) => b.id === item.id)).toBe(true);
      expect(spec.storageClass).toBe(item.storageClass);
      expect(spec.storageCap).toBeGreaterThan(0);
      expect(spec.w).toBeGreaterThan(0);
      expect(spec.h).toBeGreaterThan(0);
      expect(spec.cost).toBeGreaterThan(0);
    }
  });

  test('warehouse is backward-compatible off republicMode and covered+shared cap on republicMode', () => {
    const offState = { settings: { republicMode: false } };
    const onState = { settings: { republicMode: true } };
    const wh = { id: 1, buildingId: 'warehouse', storage: {} };

    // Republic mode off: accepts any class and uses per-resource cap
    expect(canStoreResource(wh, 'coal', offState)).toBe(true);
    expect(canStoreResource(wh, 'electronics', offState)).toBe(true);
    expect(creditBuildingStorage(offState, wh, 'coal', 300)).toBe(300);
    expect(freeStorageRoom(wh, 'electronics', offState)).toBe(WAREHOUSE_CAP);

    // Republic mode on: covered class only + shared totalStorageCap
    const whRep = { id: 2, buildingId: 'warehouse', storage: {} };
    expect(canStoreResource(whRep, 'coal', onState)).toBe(false);
    expect(canStoreResource(whRep, 'steel', onState)).toBe(false);
    expect(canStoreResource(whRep, 'electronics', onState)).toBe(true);
    expect(canStoreResource(whRep, 'packaged_food', onState)).toBe(true);

    expect(creditBuildingStorage(onState, whRep, 'coal', 50)).toBe(0);
    expect(creditBuildingStorage(onState, whRep, 'electronics', 250)).toBe(250);
    expect(totalStored(whRep)).toBe(250);
    expect(freeStorageRoom(whRep, 'packaged_food', onState)).toBe(WAREHOUSE_CAP - 250);
    expect(creditBuildingStorage(onState, whRep, 'packaged_food', 200)).toBe(150);
    expect(totalStored(whRep)).toBe(WAREHOUSE_CAP);
    expect(freeStorageRoom(whRep, 'consumer_goods', onState)).toBe(0);
  });

  test('typed storage buildings enforce matching storageClass and shared cap', () => {
    const state = { settings: { republicMode: true } };
    const yard = { id: 1, buildingId: 'aggregate_yard', storage: {} };
    const open = { id: 2, buildingId: 'open_storage', storage: {} };
    const tank = { id: 3, buildingId: 'liquid_tank_farm', storage: {} };
    const silo = { id: 4, buildingId: 'grain_silo', storage: {} };

    expect(canStoreResource(yard, 'iron_ore', state)).toBe(true);
    expect(canStoreResource(yard, 'coal', state)).toBe(true);
    expect(canStoreResource(yard, 'steel', state)).toBe(false);

    expect(canStoreResource(open, 'steel', state)).toBe(true);
    expect(canStoreResource(open, 'concrete', state)).toBe(true);
    expect(canStoreResource(open, 'electronics', state)).toBe(false);

    expect(canStoreResource(tank, 'fuel', state)).toBe(true);
    expect(canStoreResource(tank, 'water', state)).toBe(true);
    expect(canStoreResource(tank, 'crops', state)).toBe(false);

    expect(canStoreResource(silo, 'crops', state)).toBe(true);
    expect(canStoreResource(silo, 'grain', state)).toBe(true);
    expect(canStoreResource(silo, 'coal', state)).toBe(false);

    // Shared tonnage cap on aggregate_yard (600)
    expect(creditBuildingStorage(state, yard, 'coal', 400)).toBe(400);
    expect(creditBuildingStorage(state, yard, 'iron_ore', 300)).toBe(200);
    expect(totalStored(yard)).toBe(600);
    expect(freeStorageRoom(yard, 'bauxite', state)).toBe(0);
  });
});

describe('direct edge-adjacent factory connections', () => {
  test('areBuildingsEdgeAdjacent detects orthogonal edge touch (gap = 0) and rejects gaps & corners', () => {
    const a = { id: 1, originX: 10, originY: 10, w: 2, h: 2 };
    const eastTouch = { id: 2, originX: 12, originY: 10, w: 2, h: 2 };
    const southTouch = { id: 3, originX: 10, originY: 12, w: 2, h: 2 };
    const partialOverlapTouch = { id: 4, originX: 12, originY: 11, w: 2, h: 2 };
    const cornerOnly = { id: 5, originX: 12, originY: 12, w: 2, h: 2 };
    const oneTileGap = { id: 6, originX: 13, originY: 10, w: 2, h: 2 };

    expect(areBuildingsEdgeAdjacent(a, eastTouch)).toBe(true);
    expect(areBuildingsEdgeAdjacent(a, southTouch)).toBe(true);
    expect(areBuildingsEdgeAdjacent(a, partialOverlapTouch)).toBe(true);
    expect(areBuildingsEdgeAdjacent(a, cornerOnly)).toBe(false);
    expect(areBuildingsEdgeAdjacent(a, oneTileGap)).toBe(false);
  });

  test('producer feeds edge-adjacent consuming factory directly in Republic Mode without Distribution Office', () => {
    const g = setupMap({ republic: true, physical: true });
    // iron_mine (2x2 at 10,20) edge-adjacent to steel_mill (3x2 at 12,20), coal_mine (2x2 at 15,20)
    const ironMine = place(g, 'iron_mine', 10, 20);
    const mill = place(g, 'steel_mill', 12, 20);
    const coalMine = place(g, 'coal_mine', 15, 20);

    // Cycle 1: mines produce iron_ore & coal -> tickFactoryConnections moves them directly into steel_mill
    tickSupplyChain(g.state, null, { force: true });
    expect(ironMine.storage.iron_ore).toBe(0);
    expect(coalMine.storage.coal).toBe(0);
    expect(mill.storage.iron_ore).toBe(6);
    expect(mill.storage.coal).toBe(6);

    // Cycle 2: steel_mill now runs from directly connected inputs and produces steel!
    const r2 = tickSupplyChain(g.state, null, { force: true });
    expect(r2.produced.steel).toBe(4);
    expect(mill.storage.steel).toBe(4);
  });

  test('producer -> matching typed storage -> adjacent consumer chain works, wrong-class storage rejects', () => {
    const g = setupMap({ republic: true, physical: true });
    // iron_mine (10,20, 2x2) -> aggregate_yard (12,20, 2x2) -> steel_mill (14,20, 3x2)
    // warehouse (8,20, 2x2) is also adjacent to iron_mine but is 'covered', so must reject iron_ore
    const wh = place(g, 'warehouse', 8, 20);
    const ironMine = place(g, 'iron_mine', 10, 20);
    const yard = place(g, 'aggregate_yard', 12, 20);
    const mill = place(g, 'steel_mill', 14, 20);

    tickSupplyChain(g.state, null, { force: true });
    expect(wh.storage?.iron_ore || 0).toBe(0);
    expect(ironMine.storage.iron_ore).toBe(0);
    // Moved mine -> aggregate_yard -> steel_mill in the same connection tick!
    expect(mill.storage.iron_ore).toBe(6);
    expect(yard.storage.iron_ore).toBe(0);

    // Fill mill to cap so next cycle buffers in aggregate_yard instead of backpressuring the mine
    creditBuildingStorage(g.state, mill, 'iron_ore', STORAGE_CAP);
    expect(totalStored(mill)).toBe(STORAGE_CAP);

    tickSupplyChain(g.state, null, { force: true });
    expect(ironMine.storage.iron_ore).toBe(0);
    expect(yard.storage.iron_ore).toBe(6);
  });

  test('non-adjacent buildings (1-tile gap) and incomplete buildings (stage < 3) do NOT transfer', () => {
    const g = setupMap({ republic: true, physical: true });
    const ironMine = place(g, 'iron_mine', 10, 20);
    // 1-tile gap at x=12
    const farYard = place(g, 'aggregate_yard', 13, 20);
    // Adjacent on the left at x=8, but under construction (stage 0)
    const stagedYard = place(g, 'aggregate_yard', 8, 20, { staged: true });
    expect(stagedYard.stage).toBe(0);

    tickSupplyChain(g.state, null, { force: true });
    expect(ironMine.storage.iron_ore).toBe(6);
    expect(farYard.storage?.iron_ore || 0).toBe(0);
    expect(stagedYard.storage?.iron_ore || 0).toBe(0);
  });

  test('transfers execute deterministically in ascending building ID order regardless of array order', () => {
    const makeState = (reverse) => {
      const producer = { id: 10, buildingId: 'iron_mine', originX: 12, originY: 20, w: 2, h: 2, stage: 3, storage: { iron_ore: 120 } };
      const consumerLowId = { id: 2, buildingId: 'steel_mill', originX: 9, originY: 20, w: 3, h: 2, stage: 3, storage: {} };
      const consumerHighId = { id: 20, buildingId: 'steel_mill', originX: 14, originY: 20, w: 3, h: 2, stage: 3, storage: {} };
      const list = reverse ? [consumerHighId, producer, consumerLowId] : [consumerLowId, producer, consumerHighId];
      return { settings: { republicMode: true, physicalResources: true }, cityBuildings: list, consumerLowId, consumerHighId, producer };
    };

    const s1 = makeState(false);
    const s2 = makeState(true);
    const res1 = tickFactoryConnections(s1);
    const res2 = tickFactoryConnections(s2);

    expect(res1.transferred).toBe(120);
    expect(res2.transferred).toBe(120);
    // Lower ID consumer (id 2) fills to STORAGE_CAP (100) first; higher ID (id 20) gets remainder (20)
    expect(s1.consumerLowId.storage.iron_ore).toBe(100);
    expect(s1.consumerHighId.storage.iron_ore).toBe(20);
    expect(s2.consumerLowId.storage.iron_ore).toBe(100);
    expect(s2.consumerHighId.storage.iron_ore).toBe(20);
    expect(res1.moves).toEqual(res2.moves);
  });

  test('republicMode output backpressure enforces shared total tonnage cap', () => {
    const g = setupMap({ republic: true, physical: true });
    const mill = place(g, 'steel_mill', 12, 20);
    // Total stored = 100 (STORAGE_CAP) across iron_ore + coal + steel -> 0 free room
    mill.storage = { iron_ore: 4, coal: 2, steel: 94 };
    expect(totalStored(mill)).toBe(STORAGE_CAP);

    const r = tickSupplyChain(g.state, null, { force: true });
    expect(r.produced.steel).toBeUndefined();
    expect(mill.bottleneck).toBe('storage_full');
    const sh = g.state.supplyChain.shortages.find((s) => s.id === mill.id);
    expect(sh).toBeDefined();
    expect(sh.reason).toBe('storage full');
  });
});

describe('deposit-gated Republic extraction & depositRichness scaling', () => {
  test('republicMode refuses iron_mine, bauxite_mine, coal_mine, grain_farm on bare ground when deposits exist', () => {
    const g = setupMap({ republic: true, physical: true });
    // Mark map as having deposits (bare ground everywhere initially)
    g.state.map.deposits = true;

    for (const [id, y] of [['iron_mine', 20], ['bauxite_mine', 20], ['coal_mine', 20], ['grain_farm', 19]]) {
      const v = validateBuildingPlacement(g.state, id, 10, y, 0);
      expect(v.ok).toBe(false);
      expect(typeof v.error).toBe('string');
      expect(v.error.toLowerCase()).toContain('deposit');

      const placed = placeCityBuilding(g.state, g.state.company, id, 10, y, 0);
      expect(placed.ok).toBe(false);
    }

    // ignoreDeposits bypasses the gate
    const bypass = validateBuildingPlacement(g.state, 'iron_mine', 10, 20, 0, { ignoreDeposits: true });
    expect(bypass.ok).toBe(true);

    // Non-extractor buildings (e.g. steel_mill, aggregate_yard) still place on bare ground
    expect(validateBuildingPlacement(g.state, 'steel_mill', 10, 20, 0).ok).toBe(true);
    expect(validateBuildingPlacement(g.state, 'aggregate_yard', 10, 20, 0).ok).toBe(true);
  });

  test('placing extractor on matching deposit succeeds and persists building.depositRichness', () => {
    const g = setupMap({ republic: true, physical: true });
    const W = g.state.map.width;
    // Plant an iron deposit (richness 75) at (10, 20) and a fertile deposit (richness 50) at (20, 20)
    g.state.map.tiles[20 * W + 10].deposit = { type: 'iron', richness: 75 };
    g.state.map.tiles[20 * W + 20].deposit = { type: 'fertile', richness: 50 };

    // Wrong extractor on iron deposit is refused
    const wrong = validateBuildingPlacement(g.state, 'coal_mine', 10, 20, 0);
    expect(wrong.ok).toBe(false);

    // Matching extractors succeed and persist depositRichness
    const mine = place(g, 'iron_mine', 10, 20);
    expect(mine.depositRichness).toBe(75);

    const farm = place(g, 'grain_farm', 20, 19);
    expect(farm.depositRichness).toBe(50);

    // Works with full generateDeposits() map too
    const g2 = setupMap({ republic: true, physical: true, seed: 99 });
    generateDeposits(g2.state.map, 99);
    // Find a bare tile near road y=22
    let bareX = -1;
    for (let x = 6; x <= 50; x++) {
      const t0 = g2.state.map.tiles[20 * W + x];
      const t1 = g2.state.map.tiles[20 * W + x + 1];
      const t2 = g2.state.map.tiles[21 * W + x];
      const t3 = g2.state.map.tiles[21 * W + x + 1];
      if (!t0.deposit && !t1.deposit && !t2.deposit && !t3.deposit) {
        bareX = x;
        break;
      }
    }
    if (bareX !== -1) {
      expect(validateBuildingPlacement(g2.state, 'iron_mine', bareX, 20, 0).ok).toBe(false);
    }
  });

  test('non-republic mode allows placing extractors on bare ground even when deposits exist', () => {
    const g = setupMap({ republic: false, physical: true });
    g.state.map.deposits = true;
    const mine = place(g, 'iron_mine', 10, 20);
    expect(mine.depositRichness).toBeUndefined();
  });

  test('Tier-1 extractor output scales by clamp(depositRichness / 100, 0.2, 1.0)', () => {
    const g = setupMap({ republic: true, physical: true });
    const m100 = place(g, 'iron_mine', 10, 20, { ignoreDeposits: true });
    const m50 = place(g, 'iron_mine', 14, 20, { ignoreDeposits: true });
    const m20 = place(g, 'iron_mine', 18, 20, { ignoreDeposits: true });
    const m0 = place(g, 'iron_mine', 22, 20, { ignoreDeposits: true });
    const m150 = place(g, 'iron_mine', 26, 20, { ignoreDeposits: true });

    m100.depositRichness = 100; // 6 * 1.0 = 6
    m50.depositRichness = 50;   // 6 * 0.5 = 3
    m20.depositRichness = 20;   // round(6 * 0.2) = 1
    m0.depositRichness = 0;     // clamped to 0.2 -> 1
    m150.depositRichness = 150; // clamped to 1.0 -> 6

    const r = tickSupplyChain(g.state, null, { force: true });
    expect(m100.storage.iron_ore).toBe(6);
    expect(m50.storage.iron_ore).toBe(3);
    expect(m20.storage.iron_ore).toBe(1);
    expect(m0.storage.iron_ore).toBe(1);
    expect(m150.storage.iron_ore).toBe(6);
    expect(r.produced.iron_ore).toBe(17);
  });
});
