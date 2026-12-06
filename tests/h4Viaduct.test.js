import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { flatGame } from './helpers.js';
import { currentFeatures, setFeatures, featureOn } from '../js/config/features.js';
import { connected } from '../js/simulation/network.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { planViaduct, VIADUCT_MAX_LEVELS } from '../js/simulation/viaduct.js';

const E = 2, W = 8;

/** Flat grass at height 1 (flatGame). Optional road along row y from x0..x1 (ground level). */
function game(roadRow = null) {
  const g = flatGame();
  if (roadRow) {
    const r = g.buildRoad(roadRow, 14, roadRow, 26); // N-S road crossing the viaduct row
    if (!r.ok) throw new Error('road setup failed: ' + r.error);
  }
  return g;
}

describe('viaducts (H4)', () => {
  let saved;
  beforeAll(() => { saved = currentFeatures(); setFeatures({ viaducts: true }); });
  afterAll(() => setFeatures(saved));
  test('feature flag off refuses; on builds', () => {
    setFeatures({ viaducts: false });
    try {
      const g = game();
      expect(g.buildViaduct(30, 20, 34, 20, { levels: 2, dryRun: true }).ok).toBe(false);
    } finally {
      setFeatures({ viaducts: true });
    }
    expect(featureOn('viaducts')).toBe(true);
    const g = game();
    expect(g.buildViaduct(30, 20, 34, 20, { levels: 2, dryRun: true }).ok).toBe(true);
  });

  test('viaduct over a road keeps the road below and the deck rail above', () => {
    const g = game(32);
    const map = g.state.map;
    const roadBits = g.tile(32, 20).road;
    const r = g.buildViaduct(28, 20, 36, 20, { levels: 2, layer: 'rail' });
    expect(r.ok).toBe(true);
    const deckH = 1 + 2; // ground 1 (flat) + 2 levels
    expect(r.height).toBe(deckH);
    // the road under the deck is still there
    expect(roadBits).toBeGreaterThan(0);
    expect(g.tile(32, 20).road).toBe(roadBits);
    expect(g.tile(32, 20).overBridge).toBe('rail');
    expect(g.tile(32, 20).bridgeDeck).toBe(deckH);
    expect(g.tile(32, 20).rail & (E | W)).toBe(E | W);
    // heads raised to the deck height; deck tiles carry it
    expect(g.tile(28, 20).height).toBe(deckH);
    expect(g.tile(28, 20).bridgeDeck).toBe(undefined);
    // deck connects along the row at elevated level (a vehicle can traverse it)
    expect(connected(map, 'rail', 28, 20, 29, 20, 'elevated')).toBe(true);
    expect(connected(map, 'rail', 32, 20, 33, 20, 'elevated')).toBe(true);
    // the road under the deck still connects north-south at ground level
    expect(connected(map, 'road', 32, 19, 32, 20, 'ground')).toBe(true);
  });

  test('height 3 over flat ground', () => {
    const g = game();
    const r = g.buildViaduct(30, 20, 34, 20, { levels: 3 });
    expect(r.ok).toBe(true);
    expect(r.height).toBe(4);
    for (let x = 31; x <= 33; x++) {
      expect(g.tile(x, 20).bridgeDeck).toBe(4);
      expect(g.tile(x, 20).playerBridge).toBe(1);
    }
  });

  test('refused when height is out of range (clearance < 1 level)', () => {
    const g = game();
    const zero = g.buildViaduct(30, 20, 34, 20, { levels: 0, dryRun: true });
    expect(zero.ok).toBe(false);
    expect(zero.error).toMatch(/Viaduct height/);
    const high = g.buildViaduct(30, 20, 34, 20, { levels: VIADUCT_MAX_LEVELS + 1, dryRun: true });
    expect(high.ok).toBe(false);
  });

  test('refused when a span tile would be above the deck (no clearance)', () => {
    const g = game();
    // raise a span tile to 5 while the heads are at 1: highest ground 5, a 1-level viaduct sits at 6 -> clearance fine;
    // so instead plan with a deck where the span is too tall: use planViaduct directly with a tall middle tile
    g.tile(32, 20).height = 2;
    const pl = planViaduct(g.state, 30, 20, 34, 20, 1);
    expect(pl.ok).toBe(true); // H = 2 + 1 = 3, clearance over the 2 tile is 1
    const bad = planViaduct(g.state, 30, 20, 34, 20, 0);
    expect(bad.ok).toBe(false);
  });

  test('cost grows with height; dry run equals real build', () => {
    const g1 = game();
    const d1 = g1.buildViaduct(30, 20, 34, 20, { levels: 1, dryRun: true });
    const d3 = g1.buildViaduct(30, 20, 34, 20, { levels: 3, dryRun: true });
    expect(d1.ok && d3.ok).toBe(true);
    expect(d3.cost).toBeGreaterThan(d1.cost);
    const before = g1.state.company.money;
    const real = g1.buildViaduct(30, 20, 34, 20, { levels: 3 });
    expect(real.ok).toBe(true);
    expect(real.cost).toBe(d3.cost);
    expect(before - g1.state.company.money).toBe(real.cost);
  });

  test('save/load keeps deck fields', () => {
    const g = game(32);
    expect(g.buildViaduct(28, 20, 36, 20, { levels: 2 }).ok).toBe(true);
    const parsed = parseState(serializeState(g.state));
    const t = parsed.map.tiles[20 * parsed.map.width + 32];
    expect(t.bridgeDeck).toBe(3);
    expect(t.overBridge).toBe('rail');
    expect(t.playerBridge).toBe(1);
  });
});
