/** Road Builder P1 sim: buildRoad opts.roadType (typed tiles, one-way direction, never-downgrade), opts.upgrade, undo, save. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { findPath } from '../js/simulation/pathfinder.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { captureTileRegion, recordBuildUndo, undoLastBuild } from '../js/simulation/buildUndo.js';
import { roadTypeOf } from '../js/config/roadTypes.js';

const tileAt = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
const rowCoords = (x0, x1, y) => { const out = []; for (let x = x0; x <= x1; x++) out.push({ x, y }); return out; };

describe('roadType build (fresh lines)', () => {
  test('every tile of the line gets the type, lanes and no highway flag', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard' }).ok).toBe(true);
    for (let x = 10; x <= 14; x++) {
      const t = tileAt(g, x, 20);
      expect(t.roadType).toBe('boulevard');
      expect(t.roadLanes).toBe(6);
      expect(t.highway).toBeUndefined();
      expect(roadTypeOf(t)).toBe('boulevard');
    }
  });

  test('highway type sets tile.highway = 1; opts.lanes is ignored when roadType is given', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'highway', lanes: 6 }).ok).toBe(true);
    expect(tileAt(g, 12, 20).roadType).toBe('highway');
    expect(tileAt(g, 12, 20).roadLanes).toBe(4);
    expect(tileAt(g, 12, 20).highway).toBe(1);
  });

  test('unknown road type is refused', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'nope' }).ok).toBe(false);
    expect(tileAt(g, 12, 20).road || 0).toBe(0);
  });

  test('one-way: eastward drag sets oneWay 1 on every tile, westward drag sets 2', () => {
    const g = flatGame();
    expect(g.buildRoad(20, 24, 26, 24, { roadType: 'oneway' }).ok).toBe(true);
    for (let x = 20; x <= 26; x++) expect(tileAt(g, x, 24).oneWay).toBe(1);
    expect(g.buildRoad(20, 30, 26, 30, { roadType: 'oneway' }).ok).toBe(true);
    for (let x = 20; x <= 26; x++) expect(tileAt(g, x, 30).oneWay).toBe(1); // drag direction
    const h = flatGame();
    expect(h.buildRoad(26, 24, 20, 24, { roadType: 'oneway' }).ok).toBe(true);
    for (let x = 20; x <= 26; x++) expect(tileAt(h, x, 24).oneWay).toBe(2);
    expect(tileAt(h, 22, 24).roadType).toBe('oneway');
  });

  test('one-way: southward drag sets oneWay 1 on a y-axis line, northward 2', () => {
    const g = flatGame();
    expect(g.buildRoad(30, 16, 30, 22, { roadType: 'oneway' }).ok).toBe(true);
    expect(tileAt(g, 30, 18).oneWay).toBe(1);
    const h = flatGame();
    expect(h.buildRoad(30, 22, 30, 16, { roadType: 'oneway' }).ok).toBe(true);
    expect(tileAt(h, 30, 18).oneWay).toBe(2);
  });

  test('one-way L shape: each leg takes the direction of its drag, the corner has no one-way', () => {
    const g = flatGame();
    expect(g.buildRoad(40, 16, 44, 20, { roadType: 'oneway' }).ok).toBe(true); // x leg, then y leg
    expect(tileAt(g, 42, 16).oneWay).toBe(1);
    expect(tileAt(g, 44, 18).oneWay).toBe(1);
    expect(tileAt(g, 44, 16).oneWay).toBeUndefined(); // corner is not straight
  });

  test('pathfinder respects one-way: east path found, west path refused', () => {
    const g = flatGame();
    expect(g.buildRoad(20, 24, 26, 24, { roadType: 'oneway' }).ok).toBe(true);
    expect(findPath(g.state.map, { x: 20, y: 24 }, [{ x: 26, y: 24 }], 'road')).not.toBeNull();
    expect(findPath(g.state.map, { x: 26, y: 24 }, [{ x: 20, y: 24 }], 'road')).toBeNull();
  });

  test('one-way flag is dropped at a junction crossing the line', () => {
    const g = flatGame();
    expect(g.buildRoad(20, 24, 26, 24, { roadType: 'oneway' }).ok).toBe(true);
    expect(g.buildRoad(23, 20, 23, 28, { roadType: 'street' }).ok).toBe(true);
    expect(tileAt(g, 23, 24).oneWay).toBeUndefined();
    expect(tileAt(g, 22, 24).oneWay).toBe(1);
  });

  test('costs per type are ordered street < avenue < boulevard', () => {
    const cost = (roadType) => flatGame().buildRoad(10, 20, 14, 20, { roadType, dryRun: true }).cost;
    const street = cost('street'), avenue = cost('avenue'), boulevard = cost('boulevard');
    expect(street).toBeLessThan(avenue);
    expect(avenue).toBeLessThan(boulevard);
  });
});

describe('roadType build (non-upgrade never downgrades)', () => {
  test('a street crossing an existing boulevard keeps the boulevard at the junction', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard' }).ok).toBe(true);
    expect(g.buildRoad(12, 16, 12, 24, { roadType: 'street' }).ok).toBe(true);
    expect(tileAt(g, 12, 20).roadType).toBe('boulevard');
    expect(tileAt(g, 12, 20).roadLanes).toBe(6);
    expect(tileAt(g, 12, 18).roadType).toBe('street');
    expect(tileAt(g, 12, 18).roadLanes).toBe(2);
  });

  test('a wider road crossing a street widens the existing tile', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'street' }).ok).toBe(true);
    expect(g.buildRoad(12, 16, 12, 24, { roadType: 'avenue' }).ok).toBe(true);
    expect(tileAt(g, 12, 20).roadType).toBe('avenue');
    expect(tileAt(g, 12, 20).roadLanes).toBe(4);
  });

  test('absent roadType: legacy build writes no roadType property', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    for (let x = 10; x <= 14; x++) {
      expect('roadType' in tileAt(g, x, 20)).toBe(false);
      expect('oneWay' in tileAt(g, x, 20)).toBe(false);
    }
  });

  test('dryRun with roadType does not mutate the map or money', () => {
    const g = flatGame();
    const money = g.state.company.money;
    const res = g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard', dryRun: true });
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(g.state.company.money).toBe(money);
    for (let x = 10; x <= 14; x++) expect(tileAt(g, x, 20).road || 0).toBe(0);
  });
});

describe('roadType upgrade (opts.upgrade)', () => {
  test('boulevard -> street converts in place, downgrade costs a flat 15 per tile', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard' }).ok).toBe(true);
    const money = g.state.company.money;
    const res = g.buildRoad(10, 20, 14, 20, { roadType: 'street', upgrade: true });
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(5 * 15);
    expect(g.state.company.money).toBe(money - 5 * 15);
    for (let x = 10; x <= 14; x++) {
      expect(tileAt(g, x, 20).roadType).toBe('street');
      expect(tileAt(g, x, 20).roadLanes).toBe(2);
    }
  });

  test('street -> avenue upgrade charges the avenue cost per tile', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'street' }).ok).toBe(true);
    const res = g.buildRoad(10, 20, 14, 20, { roadType: 'avenue', upgrade: true, dryRun: true });
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(5 * 90);
    expect(tileAt(g, 12, 20).roadType).toBe('street');
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'avenue', upgrade: true }).ok).toBe(true);
    expect(tileAt(g, 12, 20).roadType).toBe('avenue');
  });

  test('upgrade only touches existing road: tiles without road are not created', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 12, 20, { roadType: 'street' }).ok).toBe(true);
    const res = g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard', upgrade: true });
    expect(res.ok).toBe(true);
    expect(res.tiles).toBe(3);
    expect(tileAt(g, 13, 20).road || 0).toBe(0);
    expect(tileAt(g, 14, 20).road || 0).toBe(0);
  });

  test('upgrade on tiles without road errors and changes nothing', () => {
    const g = flatGame();
    const money = g.state.company.money;
    const res = g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard', upgrade: true });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('No road to upgrade');
    expect(g.state.company.money).toBe(money);
    expect(tileAt(g, 12, 20).road || 0).toBe(0);
  });

  test('upgrade dryRun does not mutate', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard' }).ok).toBe(true);
    const money = g.state.company.money;
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'street', upgrade: true, dryRun: true }).ok).toBe(true);
    expect(tileAt(g, 12, 20).roadType).toBe('boulevard');
    expect(g.state.company.money).toBe(money);
  });

  test('highway -> avenue drops the highway flag', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'highway' }).ok).toBe(true);
    expect(tileAt(g, 12, 20).highway).toBe(1);
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'avenue', upgrade: true }).ok).toBe(true);
    expect(tileAt(g, 12, 20).roadType).toBe('avenue');
    expect(tileAt(g, 12, 20).highway).toBeUndefined();
  });

  test('upgrade to one-way sets the drag direction; upgrading away deletes oneWay', () => {
    const g = flatGame();
    expect(g.buildRoad(20, 24, 26, 24, { roadType: 'street' }).ok).toBe(true);
    expect(g.buildRoad(26, 24, 20, 24, { roadType: 'oneway', upgrade: true }).ok).toBe(true);
    expect(tileAt(g, 22, 24).oneWay).toBe(2);
    expect(tileAt(g, 22, 24).roadType).toBe('oneway');
    expect(g.buildRoad(20, 24, 26, 24, { roadType: 'street', upgrade: true }).ok).toBe(true);
    expect(tileAt(g, 22, 24).oneWay).toBeUndefined();
    expect(tileAt(g, 22, 24).roadType).toBe('street');
  });
});

describe('roadType undo and save', () => {
  test('undo restores roadType, roadLanes, highway and oneWay', () => {
    const g = flatGame();
    const coords = rowCoords(20, 26, 24);
    const snap = captureTileRegion(g.state, coords);
    const money = g.state.company.money;
    const cashBefore = g.state.company.money;
    const res = g.buildRoad(20, 24, 26, 24, { roadType: 'oneway' });
    expect(res.ok).toBe(true);
    recordBuildUndo(g.state, g.state.company, 'Road test', snap, cashBefore);
    expect(tileAt(g, 22, 24).roadType).toBe('oneway');
    const undone = undoLastBuild(g.state, g.state.company);
    expect(undone.ok).toBe(true);
    for (let x = 20; x <= 26; x++) {
      const t = tileAt(g, x, 24);
      expect(t.roadType).toBeUndefined();
      expect(t.oneWay).toBeUndefined();
      expect(t.roadLanes).toBeUndefined();
      expect(t.road || 0).toBe(0);
    }
    expect(g.state.company.money).toBe(money);
  });

  test('save/load round-trip keeps roadType, roadLanes, highway and oneWay', () => {
    const g = flatGame();
    expect(g.buildRoad(20, 24, 26, 24, { roadType: 'oneway' }).ok).toBe(true);
    expect(g.buildRoad(30, 20, 34, 20, { roadType: 'highway' }).ok).toBe(true);
    const s2 = parseState(serializeState(g.state));
    const at = (x, y) => s2.map.tiles[y * s2.map.width + x];
    expect(at(22, 24).roadType).toBe('oneway');
    expect(at(22, 24).oneWay).toBe(1);
    expect(at(22, 24).roadLanes).toBe(2);
    expect(at(32, 20).roadType).toBe('highway');
    expect(at(32, 20).highway).toBe(1);
    expect(at(32, 20).roadLanes).toBe(4);
  });
});
