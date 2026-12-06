/** I1: terraform clears and bills trees/houses, protects canals, skipBlocked, raise-lowest / lower-highest rule. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { COSTS } from '../js/config/costs.js';
import { constructionTotal } from '../js/simulation/prices.js';
import { estimateTerraform } from '../js/simulation/cmdTerraform.js';

const R = (x0, y0, x1 = x0, y1 = y0) => ({ x0, y0, x1, y1 });
const step = (g, n = 1) => constructionTotal(g.state, n * COSTS.terraformStep);

describe('terraform clearing', () => {
  test('forest on a changed tile is cleared and billed; dry run and estimate agree', () => {
    const g = flatGame();
    const h0 = g.tile(20, 20).height;
    g.tile(20, 20).terrain = 'forest';
    const want = constructionTotal(g.state, COSTS.terraformStep + COSTS.clearForest);
    const dry = g.terraform('raise', R(20, 20), { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBe(want);
    expect(g.tile(20, 20).terrain).toBe('forest');
    expect(estimateTerraform(g.state, 'raise', R(20, 20)).cost).toBe(want);
    const r = g.terraform('raise', R(20, 20));
    expect(r.cost).toBe(want);
    expect(g.tile(20, 20).terrain).toBe('grass');
    expect(g.tile(20, 20).height).toBe(h0 + 1);
  });

  test('town house is removed and its demolition billed', () => {
    const g = flatGame();
    g.state.towns = g.state.towns || [];
    g.tile(20, 20).building = { type: 'house', townId: 999 };
    const want = constructionTotal(g.state, COSTS.terraformStep + COSTS.demolishHouse);
    expect(estimateTerraform(g.state, 'raise', R(20, 20)).cost).toBe(want);
    const r = g.terraform('raise', R(20, 20));
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(want);
    expect(g.tile(20, 20).building).toBeFalsy();
  });

  test('company rail, station and canal tiles are refused', () => {
    const g = flatGame();
    g.tile(20, 20).rail = 5; g.tile(20, 20).owner = 'rival';
    const e = g.terraform('raise', R(20, 20));
    expect(e.ok).toBe(false);
    const g2 = flatGame();
    g2.tile(20, 20).building = { type: 'station', stationId: 1 };
    expect(g2.terraform('raise', R(20, 20)).ok).toBe(false);
    const g3 = flatGame();
    g3.tile(20, 20).terrain = 'water'; g3.tile(20, 20).canal = 1;
    const c = g3.terraform('raise', R(20, 20));
    expect(c.ok).toBe(false);
    expect(c.error).toMatch(/Canals/);
    const g4 = flatGame();
    g4.tile(20, 20).aqueduct = { id: 1, role: 'deck', level: 1, dir: 1 };
    expect(g4.terraform('raise', R(20, 20)).error).toMatch(/Canals/);
  });
});

describe('skipBlocked', () => {
  test('default refuses; skipBlocked raises the rest, bills only changed tiles, reports skipped', () => {
    const mk = () => { const g = flatGame(); g.tile(20, 20).building = { type: 'station', stationId: 1 }; return g; };
    const g = mk();
    expect(g.terraform('raise', R(20, 20, 20, 22)).ok).toBe(false);
    const g2 = mk();
    const h0 = g2.tile(20, 21).height;
    const dry = g2.terraform('raise', R(20, 20, 20, 22), { skipBlocked: true, dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.skipped).toBe(1);
    expect(dry.tiles).toBe(2);
    expect(dry.cost).toBe(step(g2, 2));
    const r = g2.terraform('raise', R(20, 20, 20, 22), { skipBlocked: true });
    expect(r.cost).toBe(dry.cost);
    expect(r.skipped).toBe(1);
    expect(g2.tile(20, 20).height).toBe(h0);
    expect(g2.tile(20, 21).height).toBe(h0 + 1);
    expect(g2.tile(20, 22).height).toBe(h0 + 1);
  });
});

describe('area rule', () => {
  test('raise over a rectangle lifts only the lowest tiles', () => {
    const g = flatGame();
    const b = g.tile(20, 20).height;
    g.tile(21, 20).height = b + 1;
    const r = g.terraform('raise', R(20, 20, 21, 20));
    expect(r.ok).toBe(true);
    expect(g.tile(20, 20).height).toBe(b + 1);
    expect(g.tile(21, 20).height).toBe(b + 1);
  });
  test('lower over a rectangle sinks only the highest tiles', () => {
    const g = flatGame();
    const b = g.tile(20, 20).height + 2;
    g.tile(20, 20).height = b - 1; g.tile(21, 20).height = b;
    // ground around is 2 lower than b: use a plateau to keep the 1-level rule
    for (const [x, y] of [[19, 19], [19, 20], [19, 21], [20, 19], [20, 21], [21, 19], [21, 21], [22, 19], [22, 20], [22, 21]]) g.tile(x, y).height = b - 1;
    const r = g.terraform('lower', R(20, 20, 21, 20));
    expect(r.ok).toBe(true);
    expect(g.tile(21, 20).height).toBe(b - 1);
    expect(g.tile(20, 20).height).toBe(b - 1);
  });
});
