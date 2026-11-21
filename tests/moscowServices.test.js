/**
 * Package 1 (Round 15) tests:
 *  - Moscow District Services & Happiness Balancer (`seedMoscowDistrictServices`)
 */
import '../js/simulation/scenarios/moscowData.js';
import { test, expect, describe } from 'bun:test';
import {
  seedMoscowDistrictServices,
  MOSCOW_SERVICE_MIN_HUB_SPACING,
  MOSCOW_SERVICE_MAX_BUILDINGS,
} from '../js/simulation/scenarios/moscowServices.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import { Game } from '../js/simulation/game.js';
import { buildScenario } from '../js/simulation/scenarios/index.js';
import { miniMoscow } from './fixtures/miniMoscow.js';

/**
 * Build a deterministic Moscow-like multi-town map with an orthogonal avenue grid
 * and populated residential districts spaced around a central Kremlin anchor.
 */
function makeMoscowLikeState(width = 120, height = 120, townDefs = null) {
  const tiles = new Array(width * height);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: 'grass', height: 1, road: 0, rail: 0, building: null };
  }

  // Lay a road grid every 8 tiles so every district has plenty of road-adjacent buildable lots
  for (let y = 4; y < height - 4; y++) {
    for (let x = 4; x < width - 4; x++) {
      if (x % 8 === 0 || y % 8 === 0) {
        tiles[y * width + x].road = 15;
      }
    }
  }

  const defaultTowns = [
    { id: 1, name: 'Kremlin / Tverskoy', x: 60, y: 60, population: 24000 },
    { id: 2, name: 'Sokolniki', x: 84, y: 40, population: 14000 },
    { id: 3, name: 'Ramenki', x: 36, y: 78, population: 16000 },
    { id: 4, name: 'Izmaylovo', x: 96, y: 64, population: 12000 },
    { id: 5, name: 'Kuntsevo', x: 24, y: 56, population: 11000 },
    { id: 6, name: 'Rostokino', x: 64, y: 24, population: 15000 },
    { id: 7, name: 'Nagorny', x: 62, y: 94, population: 13000 },
    { id: 8, name: 'Voykovsky', x: 36, y: 32, population: 10000 },
    { id: 9, name: 'Pechatniki', x: 86, y: 90, population: 9500 },
    { id: 10, name: 'Yasenevo', x: 34, y: 102, population: 8800 },
  ];

  const defs = townDefs || defaultTowns;
  const towns = defs.map((d) => {
    const houses = [];
    const offsets = [
      [-3, -2], [3, -2], [-3, 2], [3, 2],
      [-5, 0], [5, 0], [0, -5], [0, 5],
    ];
    for (const [ox, oy] of offsets) {
      const hx = d.x + ox;
      const hy = d.y + oy;
      if (hx > 2 && hx < width - 2 && hy > 2 && hy < height - 2) {
        const tile = tiles[hy * width + hx];
        if (!tile.road && !tile.building) {
          tile.building = { type: 'house', townId: d.id, pop: 40 };
          houses.push({ x: hx, y: hy });
        }
      }
    }
    return {
      id: d.id,
      name: d.name,
      x: d.x,
      y: d.y,
      population: d.population || 5000,
      houses,
    };
  });

  return {
    tick: 0,
    map: { width, height, tiles },
    towns,
    industries: [],
    cityBuildings: [],
    company: { id: 0, money: 4_000_000 },
    settings: {},
    traffic: { stats: { avgSpeedRatio: 0.8 } },
    research: { unlocked: [], educationLevel: 0 },
  };
}

describe('seedMoscowDistrictServices', () => {
  test('places a balanced mix of civic services and lifts city happiness to >= 55', () => {
    const state = makeMoscowLikeState();
    const kremlin = { x: 60, y: 60 };
    const before = computeCityHappiness(state);

    expect(before.overall).toBeLessThan(45);
    expect(before.health).toBe(0);
    expect(before.education).toBe(0);
    expect(before.recreation).toBe(0);

    const log = [];
    const result = seedMoscowDistrictServices(state, kremlin, log);
    const after = computeCityHappiness(state);

    expect(result.placed).toBeGreaterThanOrEqual(20);
    expect(result.placed).toBeLessThanOrEqual(MOSCOW_SERVICE_MAX_BUILDINGS);

    const sumByType =
      result.byType.clinic +
      result.byType.hospital +
      result.byType.school +
      result.byType.pocket_park +
      result.byType.civic_park;
    expect(sumByType).toBe(result.placed);

    // Balanced mix across all five civic building types
    expect(result.byType.clinic).toBeGreaterThan(0);
    expect(result.byType.hospital).toBeGreaterThan(0);
    expect(result.byType.school).toBeGreaterThan(0);
    expect(result.byType.pocket_park).toBeGreaterThan(0);
    expect(result.byType.civic_park).toBeGreaterThan(0);

    // Significant happiness improvement into healthy Content baseline (>= 55)
    expect(after.overall).toBeGreaterThanOrEqual(55);
    expect(after.overall).toBeGreaterThan(before.overall + 18);
    expect(after.health).toBeGreaterThan(40);
    expect(after.education).toBeGreaterThan(25);
    expect(after.recreation).toBeGreaterThan(40);

    // Seeded buildings are free, immediately completed (stage 3), and logged
    expect(state.cityBuildings.length).toBe(result.placed);
    expect(state.cityBuildings.every((b) => b.stage === 3 && b.cost === 0)).toBe(true);
    expect(state.company.money).toBe(4_000_000);
    expect(log.length).toBe(1);
    expect(log[0]).toContain('district services');
  });

  test('is 100% deterministic across repeated runs on identical states', () => {
    const stateA = makeMoscowLikeState();
    const stateB = makeMoscowLikeState();
    const kremlin = { x: 60, y: 60 };

    const resA = seedMoscowDistrictServices(stateA, kremlin, []);
    const resB = seedMoscowDistrictServices(stateB, kremlin, []);

    expect(resA).toEqual(resB);
    expect(stateA.cityBuildings.map((b) => [b.buildingId, b.originX, b.originY, b.w, b.h, b.stage]))
      .toEqual(stateB.cityBuildings.map((b) => [b.buildingId, b.originX, b.originY, b.w, b.h, b.stage]));
    expect(computeCityHappiness(stateA)).toEqual(computeCityHappiness(stateB));
  });

  test('enforces >= 18-tile hub spacing and caps total seeded buildings at <= 40', () => {
    // 25 towns on a 160x160 grid spaced 24 tiles apart, plus 3 duplicate close neighbors (< 18 tiles)
    const defs = [];
    let id = 1;
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        defs.push({ id: id++, name: `District ${id}`, x: 20 + gx * 28, y: 20 + gy * 28, population: 8000 });
      }
    }
    // Add close neighbors well inside the 18-tile spacing threshold
    defs.push({ id: id++, name: 'Close Neighbor A', x: 24, y: 24, population: 6000 });
    defs.push({ id: id++, name: 'Close Neighbor B', x: 52, y: 22, population: 6000 });

    const state = makeMoscowLikeState(160, 160, defs);
    const res = seedMoscowDistrictServices(state, { x: 76, y: 76 }, []);

    expect(MOSCOW_SERVICE_MIN_HUB_SPACING).toBe(18);
    expect(res.placed).toBeGreaterThanOrEqual(30);
    expect(res.placed).toBeLessThanOrEqual(40);
    expect(res.placed).toBe(MOSCOW_SERVICE_MAX_BUILDINGS);

    // Separate test: two towns only 6 tiles apart yield only one hub's services (<= 3 buildings)
    const closeState = makeMoscowLikeState(60, 60, [
      { id: 1, name: 'Alpha', x: 30, y: 30, population: 10000 },
      { id: 2, name: 'Beta', x: 36, y: 30, population: 9000 },
    ]);
    const closeRes = seedMoscowDistrictServices(closeState, { x: 30, y: 30 }, []);
    expect(closeRes.placed).toBe(3);
  });

  test('integrates cleanly with miniMoscow scenario and boosts happiness', () => {
    const game = Game.create({ seed: 3, width: 40, height: 40 });
    buildScenario('moscow', game, miniMoscow());
    const { state } = game;
    const before = computeCityHappiness(state);
    const kremlin = state.scenarioMeta?.focus || { x: 20, y: 18 };

    const res = seedMoscowDistrictServices(state, kremlin, []);
    const after = computeCityHappiness(state);

    expect(res.placed).toBeGreaterThan(0);
    expect(res.placed).toBeLessThanOrEqual(40);
    expect(after.overall).toBeGreaterThan(before.overall);
  });

  test('handles empty or missing towns gracefully without throwing', () => {
    const resNull = seedMoscowDistrictServices(null, null, []);
    expect(resNull).toEqual({
      placed: 0,
      byType: { clinic: 0, hospital: 0, school: 0, pocket_park: 0, civic_park: 0 },
    });

    const emptyState = makeMoscowLikeState(32, 32, []);
    const resEmpty = seedMoscowDistrictServices(emptyState, { x: 16, y: 16 }, []);
    expect(resEmpty.placed).toBe(0);
  });
});
