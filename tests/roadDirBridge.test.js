/**
 * Road Builder UX (T2): one-way direction choice (opts.oneWayDir 'reverse'), bridge error tiles (badTiles),
 * bridge plan tiles (level 'bridge', deckH, bridgeType) and the pure bridge-ghost helpers.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { planLandBridge } from '../js/simulation/landBridges.js';
import { oneWayDirs } from '../js/simulation/roadTypeBuild.js';
import { bridgeTypesAvailable } from '../js/config/bridges.js';
import { planItems, isBridgeItem, bridgeDeckLevels, bridgeTypeName } from '../js/renderer/layers/buildGhost.js';

/** Flat game with a valley (tiles x0..x1 on row y at height h) between two heads at height headH. */
function valley(x0, x1, y, h = 1, headH = 3) {
  const g = flatGame();
  for (let x = 0; x < g.state.map.width; x++) for (let row = 0; row < g.state.map.height; row++) g.tile(x, row).height = headH;
  for (let x = x0; x <= x1; x++) g.tile(x, y).height = h;
  return g;
}
const hashOf = (g) => JSON.stringify(g.state.map.tiles.slice(0, 2000));

describe('one-way direction (oneWayDir)', () => {
  test('oneWayDirs: default forward, reverse flips 1<->2', () => {
    const pts = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }];
    const fwd = oneWayDirs(pts, 10);
    const rev = oneWayDirs(pts, 10, true);
    expect(fwd.get(1 * 10 + 2)).toBe(1);
    expect(rev.get(1 * 10 + 2)).toBe(2);
    expect(oneWayDirs(pts, 10, false).get(1 * 10 + 3)).toBe(1);
  });

  test('build: reverse flips oneWay of every line tile; forward (absent or explicit) unchanged', () => {
    const a = flatGame(), b = flatGame(), c = flatGame();
    expect(a.buildRoad(10, 20, 14, 20, { roadType: 'oneway' }).ok).toBe(true);
    expect(b.buildRoad(10, 20, 14, 20, { roadType: 'oneway', oneWayDir: 'forward' }).ok).toBe(true);
    expect(c.buildRoad(10, 20, 14, 20, { roadType: 'oneway', oneWayDir: 'reverse' }).ok).toBe(true);
    for (let x = 11; x <= 13; x++) {
      expect(a.tile(x, 20).oneWay).toBe(1);
      expect(c.tile(x, 20).oneWay).toBe(2);
    }
    expect(JSON.stringify(a.tile(12, 20))).toBe(JSON.stringify(b.tile(12, 20)));
  });

  test('build reverse on a westward drag: reverse of the drag direction', () => {
    const g = flatGame();
    expect(g.buildRoad(14, 20, 10, 20, { roadType: 'oneway', oneWayDir: 'reverse' }).ok).toBe(true);
    expect(g.tile(12, 20).oneWay).toBe(1); // drag goes -x (2), reversed to +x (1)
  });

  test('upgrade: reverse flips the one-way of existing road', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'street' }).ok).toBe(true);
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'oneway', upgrade: true, oneWayDir: 'reverse' }).ok).toBe(true);
    expect(g.tile(12, 20).oneWay).toBe(2);
    const h = flatGame();
    h.buildRoad(10, 20, 14, 20, { roadType: 'street' });
    expect(h.buildRoad(10, 20, 14, 20, { roadType: 'oneway', upgrade: true }).ok).toBe(true);
    expect(h.tile(12, 20).oneWay).toBe(1);
  });

  test('dry run plan shows the flipped value (sandbox runs the real apply)', () => {
    const g = flatGame();
    const before = hashOf(g);
    const res = g.buildRoad(10, 20, 14, 20, { dryRun: true, plan: true, roadType: 'oneway', oneWayDir: 'reverse' });
    expect(hashOf(g)).toBe(before);
    expect(res.ok).toBe(true);
    const e = res.plan.find((p) => p.x === 12 && p.y === 20);
    expect(e.oneWay).toBe(2);
    const fwd = g.buildRoad(10, 20, 14, 20, { dryRun: true, plan: true, roadType: 'oneway' });
    expect(fwd.plan.find((p) => p.x === 12 && p.y === 20).oneWay).toBe(1);
  });

  test('dry run plan of an upgrade shows the flipped value', () => {
    const g = flatGame();
    g.buildRoad(10, 20, 14, 20, { roadType: 'street' });
    const res = g.buildRoad(10, 20, 14, 20, { dryRun: true, plan: true, roadType: 'oneway', upgrade: true, oneWayDir: 'reverse' });
    expect(res.ok).toBe(true);
    expect(res.plan.find((p) => p.x === 12 && p.y === 20).oneWay).toBe(2);
  });
});

describe('bridge error tiles (badTiles)', () => {
  test('land bridge blocked by track: badTiles = the blocking tile', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(32, 20).rail = 1;
    const res = g.buildRail(30, 20, 34, 20, { bridge: true });
    expect(res.ok).toBe(false);
    expect(res.badTiles).toEqual([{ x: 32, y: 20 }]);
    const plan = planLandBridge(g.state.map, [30, 31, 32, 33, 34].map((x) => ({ x, y: 20 })));
    expect(plan.ok).toBe(false);
    expect(plan.badTiles).toEqual([{ x: 32, y: 20 }]);
  });

  test('height mismatch of 2 levels: smart auto-leveling grades heads to level bridge', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(34, 20).height = 5;
    const res = g.buildRail(30, 20, 34, 20, { bridge: true });
    expect(res.ok).toBe(true);
    expect(g.tile(30, 20).height).toBe(3);
    expect(g.tile(34, 20).height).toBe(3);
  });

  test('height mismatch of 1 level: succeeds and levels the higher head', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(34, 20).height = 4;
    const res = g.buildRail(30, 20, 34, 20, { bridge: true });
    expect(res.ok).toBe(true);
    expect(g.tile(34, 20).height).toBe(3);
    expect(g.tile(30, 20).height).toBe(3);
  });

  test('too long: tiles beyond the max', () => {
    const g = valley(31, 33, 20, 1, 3);
    const pts = [30, 31, 32, 33, 34].map((x) => ({ x, y: 20 }));
    const plan = planLandBridge(g.state.map, pts, 'rail', 3);
    expect(plan.ok).toBe(false);
    expect(plan.badTiles).toEqual([{ x: 33, y: 20 }, { x: 34, y: 20 }]);
  });

  test('valley floor at height limit: the offending deck tile is reported in badTiles', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(32, 20).height = 15;
    const res = g.buildRail(30, 20, 34, 20, { bridge: true });
    expect(res.ok).toBe(false);
    expect(res.badTiles).toEqual([{ x: 32, y: 20 }]);
  });

  test('water bridge: head on water and height mismatch carry badTiles', () => {
    const g = valley(31, 33, 20, 1, 3);
    for (let x = 31; x <= 33; x++) g.tile(x, 20).terrain = 'water';
    expect(g.buildRoad(30, 20, 34, 20).ok).toBe(true); // a valid water bridge (equal heads)
    const h = valley(31, 33, 20, 1, 3);
    h.tile(30, 20).terrain = 'water';
    const headWater = h.buildRoad(30, 20, 34, 20);
    expect(headWater.ok).toBe(false);
    expect(headWater.badTiles).toEqual([{ x: 30, y: 20 }]);
    const k = valley(31, 33, 20, 1, 3);
    for (let x = 31; x <= 33; x++) k.tile(x, 20).terrain = 'water';
    k.tile(34, 20).height = 4;
    const mism = k.buildRoad(30, 20, 34, 20);
    expect(mism.ok).toBe(true);
    expect(k.tile(30, 20).height).toBe(4);
    expect(k.tile(34, 20).height).toBe(4);
  });

  test('badTiles survive the dry-run plan path', () => {
    const g = valley(31, 33, 20, 1, 3);
    g.tile(32, 20).rail = 1;
    const res = g.buildRail(30, 20, 34, 20, { dryRun: true, plan: true, bridge: true });
    expect(res.ok).toBe(false);
    expect(res.badTiles).toEqual([{ x: 32, y: 20 }]);
    expect(res.plan).toEqual([]);
  });
});

describe('bridge plan tiles', () => {
  test('a valid land bridge plans deck tiles at level bridge with deckH = head height', () => {
    const g = valley(31, 33, 20, 1, 3);
    const res = g.buildRail(30, 20, 34, 20, { dryRun: true, plan: true, bridge: true });
    expect(res.ok).toBe(true);
    const deck = res.plan.filter((p) => p.x >= 31 && p.x <= 33 && p.y === 20);
    expect(deck.length).toBe(3);
    for (const p of deck) {
      expect(p.level).toBe('bridge');
      expect(p.deckH).toBe(3);
    }
    const items = planItems(res.plan, g.state.map);
    expect(items.every((it) => it.level === 'bridge' || it.level === null)).toBe(true);
    expect(isBridgeItem(items.find((it) => it.x === 32), g.state.map)).toBe(true);
  });

  test('a typed bridge reports its bridgeType id', () => {
    const g = valley(31, 33, 20, 1, 3);
    const id = bridgeTypesAvailable(g.state.date.year)[0].id;
    const res = g.buildRail(30, 20, 34, 20, { dryRun: true, bridge: true, bridgeType: id });
    expect(res.ok).toBe(true);
    expect(res.bridgeType).toBe(id);
    const built = g.buildRail(30, 20, 34, 20, { bridge: true, bridgeType: id });
    expect(built.bridgeType).toBe(id);
  });

  test('deck levels: a water bridge takes the head height, not the water', () => {
    const g = valley(31, 33, 20, 1, 3);
    for (let x = 31; x <= 33; x++) g.tile(x, 20).terrain = 'water';
    const res = g.buildRoad(30, 20, 34, 20, { dryRun: true, plan: true });
    expect(res.ok).toBe(true);
    const items = planItems(res.plan, g.state.map);
    const lv = bridgeDeckLevels(items, g.state.map);
    expect(lv.get('32,20')).toBe(3);
    expect(isBridgeItem(items.find((it) => it.x === 32 && it.y === 20), g.state.map)).toBe(true);
    expect(isBridgeItem(items.find((it) => it.x === 30 && it.y === 20), g.state.map)).toBe(false);
  });
});

describe('bridge ghost helpers (pure)', () => {
  test('bridgeDeckLevels uses deckH when given, and removals are never bridges', () => {
    const map = { width: 10, height: 10, tiles: Array.from({ length: 100 }, () => ({ height: 2, terrain: 'grass' })) };
    const items = planItems([{ x: 1, y: 1, op: 'build', layer: 'rail', level: 'bridge', deckH: 5 }], map);
    expect(bridgeDeckLevels(items, map).get('1,1')).toBe(5);
    const rm = planItems([{ x: 1, y: 1, op: 'remove', layer: 'rail', level: 'bridge' }], map);
    expect(isBridgeItem(rm[0], map)).toBe(false);
  });

  test('planItems keeps level only for bridge/tunnel', () => {
    const items = planItems([{ x: 0, y: 0, layer: 'rail', level: 'tunnel' }, { x: 1, y: 0, layer: 'rail', level: 'x' }], null);
    expect(items[0].level).toBe('tunnel');
    expect(items[1].level).toBe(null);
  });

  test('bridgeTypeName: name of a known id, empty otherwise', () => {
    const id = bridgeTypesAvailable(2000)[0].id;
    expect(bridgeTypeName({ bridgeType: id })).toBe(bridgeTypesAvailable(2000)[0].name);
    expect(bridgeTypeName({ bridgeType: 'nope' })).toBe('');
    expect(bridgeTypeName({})).toBe('');
  });
});
