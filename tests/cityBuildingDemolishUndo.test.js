import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { serviceUpkeep } from '../js/simulation/serviceUpkeep.js';
import { setSetting } from '../js/simulation/settings.js';

describe('city building demolish and undo', () => {
  test('generic demolish removes a city building over its footprint and supports dryRun', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);

    const placed = g.placeCityBuilding('hospital', 15, 19, 0);
    expect(placed.ok).toBe(true);
    expect(placed.tiles.length).toBe(9);
    expect(g.state.cityBuildings.some((b) => b.id === placed.id)).toBe(true);

    const cashBefore = g.state.company.money;
    // Dragging over multiple tiles of the same building dedupes to 1 building job with 0 cost
    const dry = g.demolish(15, 19, 17, 20, { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBe(0);
    expect(dry.tiles).toBe(1);
    expect(g.state.company.money).toBe(cashBefore);
    expect(g.state.cityBuildings.some((b) => b.id === placed.id)).toBe(true);

    // Demolishing over a subset of its footprint clears all 9 footprint tiles and state.cityBuildings
    const res = g.demolish(16, 20, 17, 20);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(0);
    expect(res.tiles).toBe(1);
    expect(res.area).toEqual({ x0: 15, y0: 19, x1: 17, y1: 21 });
    expect(g.state.company.money).toBe(cashBefore);
    expect(g.state.cityBuildings.some((b) => b.id === placed.id)).toBe(false);
    for (const { x, y } of placed.tiles) {
      expect(g.tile(x, y).building).toBe(null);
    }
  });

  test('undoLastBuild after placeCityBuilding removes cityBuildings entry and restores serviceUpkeep', () => {
    const g = flatGame();
    setSetting(g.state, 'serviceUpkeep', true);
    expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);

    const upkeepBefore = serviceUpkeep(g.state);
    expect(upkeepBefore).toBe(0);

    const first = g.placeCityBuilding('clinic', 12, 21, 0);
    expect(first.ok).toBe(true);
    const upkeepAfterFirst = serviceUpkeep(g.state);
    expect(upkeepAfterFirst).toBeGreaterThan(0);

    const cashBeforeSecond = g.state.company.money;
    const second = g.placeCityBuilding('hospital', 15, 19, 0);
    expect(second.ok).toBe(true);
    expect(g.state.cityBuildings.some((b) => b.id === second.id)).toBe(true);
    expect(serviceUpkeep(g.state)).toBeGreaterThan(upkeepAfterFirst);

    const undone = g.undoLastBuild();
    expect(undone.ok).toBe(true);
    expect(undone.refunded).toBe(second.cost);
    expect(g.state.company.money).toBe(cashBeforeSecond);
    expect(g.state.cityBuildings.some((b) => b.id === second.id)).toBe(false);
    expect(g.state.cityBuildings.some((b) => b.id === first.id)).toBe(true);
    for (const { x, y } of second.tiles) {
      expect(g.tile(x, y).building).toBe(null);
    }
    expect(serviceUpkeep(g.state)).toBe(upkeepAfterFirst);

    const undoneFirst = g.undoLastBuild();
    expect(undoneFirst.ok).toBe(true);
    expect(g.state.cityBuildings.length).toBe(0);
    expect(serviceUpkeep(g.state)).toBe(upkeepBefore);
  });
});
