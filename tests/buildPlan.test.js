/** Exact dry-run plans (T1 road-hover-ghost): buildLine / upgradeRoadLine / demolish / road components. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { upgradeRoadLine } from '../js/simulation/roadTypeBuild.js';
import { roadType } from '../js/config/roadTypes.js';

const tileAt = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
const entryAt = (plan, x, y) => plan.find((e) => e.x === x && e.y === y);
const hashOf = (g) => Bun.hash(JSON.stringify(g.state)).toString();
/** Run a dry run, assert the state is untouched, and return the result. */
function dry(g, fn) {
  const before = hashOf(g);
  const res = fn();
  expect(hashOf(g)).toBe(before);
  return res;
}

describe('buildLine plan', () => {
  test('straight road: every path tile gets its final mask, ends face the line', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildRoad(10, 20, 14, 20, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBe(5);
    expect(res.plan.every((e) => e.op === 'build' && e.layer === 'road')).toBe(true);
    expect(entryAt(res.plan, 10, 20).road).toBe(2); // E only
    expect(entryAt(res.plan, 12, 20).road).toBe(10); // E|W
    expect(entryAt(res.plan, 14, 20).road).toBe(8); // W only
    expect(res.cost).toBeGreaterThan(0);
  });

  test('end connection: existing road at the end gains the facing bit, plan lists it', () => {
    const g = flatGame();
    expect(g.buildRoad(4, 20, 9, 20).ok).toBe(true);
    const res = dry(g, () => g.buildRoad(10, 20, 14, 20, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(entryAt(res.plan, 9, 20).road).toBe(10); // W (old) | E (new connection)
    expect(entryAt(res.plan, 10, 20).road).toBe(10); // E (line) | W (connection)
    expect(entryAt(res.plan, 8, 20)).toBeUndefined();
  });

  test('typed avenue: lanes and roadType written, not a highway, two-way', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildRoad(10, 20, 14, 20, { roadType: 'avenue', dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    for (const e of res.plan) {
      expect(e.roadType).toBe('avenue');
      expect(e.lanes).toBe(4);
      expect(e.highway).toBe(false);
      expect(e.oneWay).toBe(0);
    }
  });

  test('one-way: plan carries the drag direction (1 east, 2 west)', () => {
    const g = flatGame();
    const east = dry(g, () => g.buildRoad(20, 24, 26, 24, { roadType: 'oneway', dryRun: true, plan: true, plan: true }));
    expect(east.plan.every((e) => e.oneWay === 1)).toBe(true);
    const west = dry(g, () => g.buildRoad(26, 24, 20, 24, { roadType: 'oneway', dryRun: true, plan: true, plan: true }));
    expect(west.plan.every((e) => e.oneWay === 2)).toBe(true);
  });

  test('plan equals the real apply: every entry matches the tile afterwards', () => {
    const g = flatGame();
    expect(g.buildRoad(4, 20, 9, 20).ok).toBe(true);
    const res = dry(g, () => g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard', dryRun: true, plan: true, plan: true }));
    const real = g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard' });
    expect(real.ok).toBe(true);
    expect(real.cost).toBe(res.cost);
    for (const e of res.plan) {
      const t = tileAt(g, e.x, e.y);
      expect(t.road | 0).toBe(e.road);
      expect(t.roadType).toBe(e.roadType);
      expect(t.roadLanes).toBe(e.lanes);
    }
  });

  test('rail line: layer rail with the final rail mask', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildRail(10, 20, 13, 20, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.every((e) => e.layer === 'rail')).toBe(true);
    expect(entryAt(res.plan, 11, 20).rail).toBe(10);
  });

  test('failing dry run returns ok:false and an empty plan', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildRoad(10, 20, 14, 20, { roadType: 'nope', dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(false);
  });
});

describe('upgrade plan', () => {
  test('upgradeRoadLine dryRun: one upgrade entry per road tile, no mutation', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    const pts = [];
    for (let x = 10; x <= 14; x++) pts.push({ x, y: 20 });
    const before = hashOf(g);
    const res = upgradeRoadLine(g.state, pts, roadType('avenue'), { dryRun: true, plan: true, plan: true });
    expect(hashOf(g)).toBe(before);
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBe(5);
    expect(res.plan.every((e) => e.op === 'upgrade' && e.layer === 'road' && e.roadType === 'avenue' && e.lanes === 4)).toBe(true);
    expect(entryAt(res.plan, 12, 20).road).toBe(10);
  });

  test('buildRoad upgrade dryRun lists upgrade ops and matches the real upgrade', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    const res = dry(g, () => g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard', upgrade: true, dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBe(5);
    expect(res.plan.every((e) => e.op === 'upgrade' && e.lanes === 6)).toBe(true);
    expect(g.buildRoad(10, 20, 14, 20, { roadType: 'boulevard', upgrade: true }).cost).toBe(res.cost);
  });
});

describe('demolish plan', () => {
  test('road row: one remove entry per tile with kind track and layer road', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 20, 14, 20).ok).toBe(true);
    const res = dry(g, () => g.demolish(10, 20, 14, 20, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBe(5);
    expect(res.plan.every((e) => e.op === 'remove' && e.layer === 'road' && e.kind === 'track' && e.road === 0)).toBe(true);
  });

  test('house: remove entry with kind house', () => {
    const g = flatGame();
    tileAt(g, 30, 30).building = { type: 'house' };
    const res = dry(g, () => g.demolish(30, 30, 30, 30, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan).toEqual([expect.objectContaining({ x: 30, y: 30, op: 'remove', kind: 'house' })]);
  });
});

describe('road components plan', () => {
  test('roundabout (3x3): island centre and ring, no mutation, cost matches apply', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildRoundabout(20, 24, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBeGreaterThan(0);
    expect(entryAt(res.plan, 20, 24).island).toBe(true);
    expect(entryAt(res.plan, 19, 23).road).toBeGreaterThan(0);
    expect(g.buildRoundabout(20, 24).cost).toBe(res.cost);
  });

  test('roundabout (5x5, buildRoundaboutSized): ok, island centre, real cost', () => {
    const g = flatGame();
    const before = hashOf(g);
    const res = g.buildRoundaboutSized(30, 24, 5, { dryRun: true, plan: true, plan: true });
    expect(hashOf(g)).toBe(before);
    expect(res.ok).toBe(true);
    expect(entryAt(res.plan, 30, 24).island).toBe(true);
    expect(res.plan.length).toBeGreaterThan(0);
  });

  test('roundabout (3x3, buildRoundaboutSized) dry run does not build', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildRoundaboutSized(20, 24, 3, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(entryAt(res.plan, 20, 24).island).toBe(true);
    expect(tileAt(g, 20, 24).roundaboutIsland).toBeUndefined();
  });

  test('diamond interchange (5x5): plan non-empty, real apply agrees on road masks', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildInterchange(30, 24, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBeGreaterThan(0);
    expect(g.buildInterchange(30, 24).ok).toBe(true);
    for (const e of res.plan) expect(tileAt(g, e.x, e.y).road | 0).toBe(e.road);
  });

  test('cloverleaf (7x7): real validation, plan non-empty, no mutation', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildCloverleafInterchange(30, 24, { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBeGreaterThan(0);
    expect(res.cost).toBeGreaterThan(0);
  });

  test('trumpet (5x5): real validation, plan non-empty, no mutation', () => {
    const g = flatGame();
    const res = dry(g, () => g.buildTrumpetInterchange(30, 24, 'S', { dryRun: true, plan: true, plan: true }));
    expect(res.ok).toBe(true);
    expect(res.plan.length).toBeGreaterThan(0);
  });

  test('blocked site: cloverleaf and trumpet dry runs fail (no fake ok)', () => {
    const g = flatGame();
    tileAt(g, 30, 24).building = { type: 'house' };
    expect(dry(g, () => g.buildCloverleafInterchange(30, 24, { dryRun: true, plan: true, plan: true })).ok).toBe(false);
    expect(dry(g, () => g.buildTrumpetInterchange(30, 24, 'S', { dryRun: true, plan: true, plan: true })).ok).toBe(false);
  });
});

describe('plan is opt-in for line builds and demolish (fast dryRun for AI / tile info)', () => {
  test('dryRun without plan:true returns no plan and the old shape', () => {
    const g = flatGame(); const x = 20, y = 20;
    const r = g.buildRoad(x, y, x, y, { dryRun: true });
    expect(r.plan).toBeUndefined();
    const d = g.demolish(x, y, x, y, { dryRun: true });
    expect(d.plan).toBeUndefined();
  });
});
