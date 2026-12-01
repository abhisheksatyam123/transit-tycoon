/**
 * Undo refunds exactly the build's own cost (Traficity rec #14; task 2026-12-01-undo-ctrlz-refund).
 * Before the fix, undo refunded `cashBefore - cashNow`: every purchase made after the build was refunded too
 * (build $450, spend $50,000, undo -> +$50,450) and income earned after the build reduced the refund.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { ROAD_TYPES } from '../js/config/roadTypes.js';
import { undoLastBuild, recordBuildUndo, captureTileRegion } from '../js/simulation/buildUndo.js';

/** Run `build`, then change cash by `between` (spend < 0, income > 0), undo; return the numbers. */
function roundTrip(g, build, between, setup) {
  if (setup) expect(setup(g).ok).toBe(true);
  const c = g.state.company;
  const m0 = c.money;
  const res = build(g);
  expect(res.ok).toBe(true);
  const cost = m0 - c.money;
  expect(cost).toBeGreaterThan(0);
  c.money += between;
  const before = c.money;
  const u = g.undoLastBuild();
  expect(u.ok).toBe(true);
  return { cost, refunded: u.refunded, delta: c.money - before };
}

const CASES = [
  ...ROAD_TYPES.map((t) => [`buildRoad ${t.id}`, (g) => g.buildRoad(10, 20, 16, 20, { roadType: t.id, lanes: t.lanes, highway: t.highway })]),
  ['buildRoadPath', (g) => g.buildRoadPath([{ x: 10, y: 20 }, { x: 11, y: 20 }, { x: 11, y: 21 }, { x: 12, y: 21 }])],
  ['road type upgrade', (g) => g.buildRoad(10, 20, 16, 20, { roadType: 'boulevard', lanes: 6, upgrade: true }), (g) => g.buildRoad(10, 20, 16, 20)],
  ['lane drag', (g) => g.adjustRoadLanes(10, 20, 16, 20, 1), (g) => g.buildRoad(10, 20, 16, 20)],
  ['roundabout 3x3', (g) => g.buildRoundabout(20, 20)],
  ['diamond interchange', (g) => g.buildInterchange(20, 20)],
];

describe('undo refunds exactly the build cost', () => {
  for (const [name, build, setup] of CASES) {
    test(`${name}: a later purchase is not refunded`, () => {
      const r = roundTrip(flatGame(), build, -50000, setup);
      expect(r.refunded).toBe(r.cost);
      expect(r.delta).toBe(r.cost);
    });
    test(`${name}: later income does not shrink the refund`, () => {
      const r = roundTrip(flatGame(), build, 80000, setup);
      expect(r.refunded).toBe(r.cost);
      expect(r.delta).toBe(r.cost);
    });
  }

  test('road tunnel through a hill: refund equals the tunnel cost', () => {
    const g = flatGame();
    const m = g.state.map, W = m.width;
    for (let y = 18; y <= 22; y++) for (let x = 10; x <= 20; x++) { const t = m.tiles[y * W + x]; t.terrain = 'grass'; t.height = 2; t.building = null; t.object = null; }
    for (let y = 18; y <= 22; y++) for (let x = 12; x <= 17; x++) m.tiles[y * W + x].height = 5;
    const r = roundTrip(g, (gg) => gg.buildRoadTunnel(11, 20, 18, 20), -30000);
    expect(r.refunded).toBe(r.cost);
  });

  test('entries saved without cashAfter keep the old net-cash refund', () => {
    const g = flatGame();
    const c = g.state.company;
    const snap = captureTileRegion(g.state, [{ x: 1, y: 1 }]);
    const e = recordBuildUndo(g.state, c, 'legacy', snap, c.money + 300);
    delete e.cashAfter;
    const before = c.money;
    expect(undoLastBuild(g.state, c).refunded).toBe(300);
    expect(c.money).toBe(before + 300);
  });
});
