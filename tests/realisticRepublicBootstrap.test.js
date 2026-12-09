/**
 * Wave 6 Track A — Realistic Republic Bootstrap & Utility Deadlocks regression tests.
 * Verifies:
 *  1) REALISTIC_REPUBLIC_SETTINGS spawns East & West border customs_house buildings each with >= 1 adjacent 'street' road tile.
 *  2) First construction_office under noInstantConstruction + staged completes immediately (stage 3) and auto-registers; second is staged (stage 0).
 *  3) Cold-start coal_power_plant + water_pump under REALISTIC_REPUBLIC_SETTINGS breaks the mutual power/water deadlock cleanly.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { REALISTIC_REPUBLIC_SETTINGS } from '../js/simulation/settings.js';
import { getTile } from '../js/simulation/map.js';
import { linkTiles } from '../js/simulation/network.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { placeUtilityLink } from '../js/simulation/utilityLinks.js';
import { creditBuildingStorage, tickSupplyChain } from '../js/simulation/supplyChain.js';
import { recomputeWorkforce } from '../js/simulation/workforce.js';
import { powerRatio } from '../js/simulation/powerGrid.js';
import { waterRatio } from '../js/simulation/waterNetwork.js';

function makeRealisticRepublicGame(seed = 42) {
  return Game.create({
    seed,
    width: 48,
    height: 48,
    townCount: 2,
    industryCount: 4,
    settings: { ...REALISTIC_REPUBLIC_SETTINGS },
  });
}

function adjacentRoadTiles(map, building) {
  const { originX: ox, originY: oy, w, h } = building;
  const found = [];
  for (let dx = 0; dx < w; dx++) {
    for (const y of [oy - 1, oy + h]) {
      const t = getTile(map, ox + dx, y);
      if (t && t.road) found.push({ x: ox + dx, y, tile: t });
    }
  }
  for (let dy = 0; dy < h; dy++) {
    for (const x of [ox - 1, ox + w]) {
      const t = getTile(map, x, oy + dy);
      if (t && t.road) found.push({ x, y: oy + dy, tile: t });
    }
  }
  return found;
}

function flattenPatch(map, x0, y0, w, h, height = 1) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const t = getTile(map, x, y);
      if (!t) continue;
      t.terrain = 'grass';
      t.height = height;
      t.building = null;
      t.rail = 0;
      t.road = 0;
      t.object = null;
    }
  }
}

function seedSkilledResidents(state, buildings) {
  state.population = state.population || { byTown: {}, byBuilding: {} };
  if (!state.population.byBuilding) state.population.byBuilding = {};
  for (const b of buildings) {
    state.population.byBuilding[`b${b.id}`] = { workers: 200, skilled: 200 };
  }
}

function layStreetRow(map, x0, x1, y) {
  for (let x = x0; x <= x1; x++) {
    const t = getTile(map, x, y);
    t.roadType = 'street';
    t.roadLanes = 2;
    if (x > x0) linkTiles(map, 'road', x - 1, y, x, y);
  }
}

describe('Wave 6 Track A — Realistic Republic Bootstrap & Utility Deadlocks', () => {
  test('REALISTIC_REPUBLIC_SETTINGS spawns East & West border customs_house buildings with adjacent street stubs', () => {
    const g = makeRealisticRepublicGame(42);
    const houses = (g.state.cityBuildings || []).filter((b) => b && b.buildingId === 'customs_house');
    const east = houses.find((b) => b.customsBloc === 'east');
    const west = houses.find((b) => b.customsBloc === 'west');

    expect(east).toBeTruthy();
    expect(west).toBeTruthy();
    expect(east.stage).toBe(3);
    expect(west.stage).toBe(3);

    for (const house of [east, west]) {
      const adj = adjacentRoadTiles(g.state.map, house);
      expect(adj.length).toBeGreaterThanOrEqual(1);
      for (const { tile } of adj) {
        expect(tile.road).toBeGreaterThan(0);
        expect(tile.roadType).toBe('street');
        expect(tile.terrain).not.toBe('water');
        expect(tile.building).toBeFalsy();
      }
    }
  });

  test('first construction_office under noInstantConstruction auto-completes (stage 3) and registers; second is staged (stage 0)', () => {
    const g = makeRealisticRepublicGame(7);
    g.state.company.money = 10_000_000;
    flattenPatch(g.state.map, 14, 14, 20, 12, 1);
    layStreetRow(g.state.map, 15, 32, 17);

    expect(g.state.settings.noInstantConstruction).toBe(true);
    expect(g.state.construction?.offices?.length || 0).toBe(0);

    // First construction_office must bypass staged deadlock and auto-register immediately.
    const first = placeCityBuilding(g.state, g.state.company, 'construction_office', 18, 18, 0, { staged: true });
    expect(first.ok).toBe(true);
    expect(first.building.stage).toBe(3);
    expect(first.building.progress).toBe(100);
    expect(first.building.site).toBeUndefined();
    expect(g.state.construction.offices.length).toBe(1);
    expect(g.state.construction.offices[0].buildingId).toBe(first.id);

    // Second construction_office must respect staged construction under noInstantConstruction.
    const second = placeCityBuilding(g.state, g.state.company, 'construction_office', 24, 18, 0, { staged: true });
    expect(second.ok).toBe(true);
    expect(second.building.stage).toBe(0);
    expect(second.building.progress).toBe(0);
    expect(second.building.site).toBeTruthy();
    expect(g.state.construction.offices.length).toBe(1);
  });

  test('cold-start coal_power_plant + water_pump breaks mutual deadlock under REALISTIC_REPUBLIC_SETTINGS', () => {
    const g = makeRealisticRepublicGame(13);
    const state = g.state;
    state.company.money = 10_000_000;
    flattenPatch(state.map, 12, 12, 24, 16, 1);
    layStreetRow(state.map, 13, 34, 17);

    // Staff the republic with completed residential housing.
    const home1 = placeCityBuilding(state, state.company, 'midrise_apts', 16, 18, 0, { free: true });
    const home2 = placeCityBuilding(state, state.company, 'midrise_apts', 22, 16, 0, { free: true });
    expect(home1.ok).toBe(true);
    expect(home2.ok).toBe(true);

    // Place power plant, substation, water pump, and water tower within link/service range.
    const plantRes = placeCityBuilding(state, state.company, 'coal_power_plant', 18, 18, 0, { free: true });
    const subRes = placeCityBuilding(state, state.company, 'substation', 22, 18, 0, { free: true });
    const pumpRes = placeCityBuilding(state, state.company, 'water_pump', 24, 18, 0, { free: true });
    const towerRes = placeCityBuilding(state, state.company, 'water_tower', 20, 16, 0, { free: true });
    expect(plantRes.ok).toBe(true);
    expect(subRes.ok).toBe(true);
    expect(pumpRes.ok).toBe(true);
    expect(towerRes.ok).toBe(true);

    // Wave 20 physicalUtilityCorridors: connect power plant -> substation and water pump -> water tower.
    expect(placeUtilityLink(g, 'power_line', 18, 17, 22, 17).ok).toBe(true);
    expect(placeUtilityLink(g, 'water_pipe', 24, 17, 20, 17).ok).toBe(true);

    const plant = plantRes.building;
    const pump = pumpRes.building;

    // Seed coal directly into the power plant storage; start with 0 water & 0 power (cold start).
    seedSkilledResidents(state, [home1.building, home2.building]);
    creditBuildingStorage(state, plant, 'coal', 20);
    recomputeWorkforce(state);

    // Cycle 1: waterRatio is 0, powerRatio for pump is 0.
    // Power plant must cold-start at 50% efficiency (burns 1 coal instead of 2) and NOT fail with 'no water'.
    const c1 = tickSupplyChain(state, null, { force: true });
    expect(c1.ran).toBe(true);
    expect(plant.lastRan).toBe(true);
    expect(plant.storage.coal).toBe(19);
    const plantShortC1 = c1.shortages.find((s) => s.id === plant.id);
    expect(plantShortC1).toBeUndefined();

    // Cycle 2: power plant is now energizing the grid -> water pump gets power and turns on!
    const c2 = tickSupplyChain(state, null, { force: true });
    expect(c2.ran).toBe(true);
    expect(powerRatio(state, pump.id)).toBeGreaterThan(0);
    expect(pump.lastRan).toBe(true);
    expect(c2.produced.water).toBeGreaterThan(0);

    // Cycle 3: water pump is now supplying the water network -> coal power plant gets full water and runs at 100% (burns 2 coal).
    const coalBeforeC3 = plant.storage.coal;
    const c3 = tickSupplyChain(state, null, { force: true });
    expect(c3.ran).toBe(true);
    expect(waterRatio(state, plant.id)).toBeGreaterThan(0);
    expect(powerRatio(state, pump.id)).toBeGreaterThan(0);
    expect(plant.lastRan).toBe(true);
    expect(pump.lastRan).toBe(true);
    expect(coalBeforeC3 - plant.storage.coal).toBe(2);
    expect(c3.shortages.filter((s) => s.id === plant.id || s.id === pump.id).length).toBe(0);
  });

  test('non-power consumers still stall with "no water" when waterRatio is 0', () => {
    const g = makeRealisticRepublicGame(19);
    const state = g.state;
    state.company.money = 10_000_000;
    flattenPatch(state.map, 12, 12, 24, 16, 1);
    layStreetRow(state.map, 13, 34, 17);

    const home = placeCityBuilding(state, state.company, 'midrise_apts', 22, 16, 0, { free: true });
    const plantRes = placeCityBuilding(state, state.company, 'coal_power_plant', 18, 18, 0, { free: true });
    const subRes = placeCityBuilding(state, state.company, 'substation', 22, 18, 0, { free: true });
    const millRes = placeCityBuilding(state, state.company, 'brickworks', 24, 18, 0, { free: true });
    expect(home.ok).toBe(true);
    expect(plantRes.ok).toBe(true);
    expect(subRes.ok).toBe(true);
    expect(millRes.ok).toBe(true);

    seedSkilledResidents(state, [home.building]);
    creditBuildingStorage(state, plantRes.building, 'coal', 20);
    creditBuildingStorage(state, millRes.building, 'coal', 20);
    recomputeWorkforce(state);

    // Cycle 1: plant boots up. Cycle 2: mill has power, inputs, and workers, but 0 water -> 'no water'.
    tickSupplyChain(state, null, { force: true });
    const c2 = tickSupplyChain(state, null, { force: true });
    const millShort = c2.shortages.find((s) => s.id === millRes.building.id);
    expect(millShort).toBeTruthy();
    expect(millShort.reason).toBe('no water');
  });
});
