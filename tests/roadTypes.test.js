/**
 * T3 road type picker: ROAD_TYPES helpers (config/roadTypes.js), buildLine opts.lanes (cmdTrack.js) writes
 * tile.roadLanes, never downgrades existing road, costs 45 per added lane (laneControl LANE_ADD_COST).
 */
import { test, expect, describe } from 'bun:test';
import { ROAD_TYPES, ROAD_TYPE_IDS, roadType, visualLanes, MIN_ROAD_LANES, MAX_ROAD_LANES } from '../js/config/roadTypes.js';
import { flatGame } from './helpers.js';

describe('road type helpers', () => {
  test('ROAD_TYPES lists Street 2 / One-way 2 / Avenue 4 / Boulevard 6 / Highway 4 in order', () => {
    expect(ROAD_TYPES.map((t) => t.id)).toEqual(['street', 'oneway', 'avenue', 'boulevard', 'highway']);
    expect(ROAD_TYPES.map((t) => t.lanes)).toEqual([2, 2, 4, 6, 4]);
    expect(ROAD_TYPES.find((t) => t.id === 'highway').highway).toBe(true);
    expect(ROAD_TYPE_IDS).toEqual(ROAD_TYPES.map((t) => t.id));
    expect(roadType('boulevard').name).toBe('Boulevard');
    expect(roadType('nope')).toBeUndefined();
    expect(MIN_ROAD_LANES).toBe(1);
    expect(MAX_ROAD_LANES).toBe(6);
  });

  test('visualLanes reads tile.roadLanes when set', () => {
    expect(visualLanes({ road: 2, roadLanes: 6 })).toBe(6);
  });
});

describe('buildRoad opts.lanes', () => {
  test('lanes 4 writes roadLanes 4 on every tile of the line', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { lanes: 4 }).ok).toBe(true);
    for (let x = 10; x <= 14; x++) expect(g.tile(x, 20).roadLanes).toBe(4);
  });

  test('a 2-lane road crossing an existing 6-lane road does not downgrade the crossing tile', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { lanes: 6 }).ok).toBe(true);
    expect(g.buildRoad(12, 16, 12, 24, { lanes: 2 }).ok).toBe(true);
    expect(g.tile(12, 20).roadLanes).toBe(6); // junction keeps the wider road
    expect(g.tile(12, 18).roadLanes).toBe(2); // fresh tile of the narrow road
  });

  test('no opts.lanes => no roadLanes property written (legacy behaviour)', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    for (let x = 10; x <= 14; x++) expect('roadLanes' in g.tile(x, 20)).toBe(false);
  });

  test('lanes are clamped to 1..6', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 11, 20, { lanes: 99 }).ok).toBe(true);
    expect(g.tile(10, 20).roadLanes).toBe(6);
  });

  test('a wider road costs more than the plain road, and the extra is 45 per lane over 2', () => {
    const plain = flatGame().buildRoad(10, 20, 14, 20, { dryRun: true });
    const avenue = flatGame().buildRoad(10, 20, 14, 20, { dryRun: true, lanes: 4 });
    expect(plain.ok).toBe(true);
    expect(avenue.ok).toBe(true);
    expect(avenue.cost).toBeGreaterThan(plain.cost);
    // 5 fresh tiles x 2 extra lanes x 45 (constructionTotal is identity at the default price level)
    expect(avenue.cost - plain.cost).toBe(5 * 2 * 45);
  });

  test('dryRun does not mutate the map or the company money', () => {
    const g = flatGame();
    const money = g.state.company.money;
    const res = g.buildRoad(10, 20, 14, 20, { dryRun: true, lanes: 6 });
    expect(res.ok).toBe(true);
    expect(g.state.company.money).toBe(money);
    for (let x = 10; x <= 14; x++) {
      expect(g.tile(x, 20).road || 0).toBe(0);
      expect('roadLanes' in g.tile(x, 20)).toBe(false);
    }
  });
});
