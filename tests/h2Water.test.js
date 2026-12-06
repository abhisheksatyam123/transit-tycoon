/**
 * H2: raise / lower water (cmdWater.js). A 5x5 basin with a height-3 rim on height-1 flat land:
 * raising to level 2 floods exactly the 8 interior tiles below 2 (the height-2 tile is land, the rim holds).
 */
import { test, expect, describe, beforeAll, afterAll } from 'bun:test';
import { flatGame } from './helpers.js';
import { currentFeatures, setFeatures } from '../js/config/features.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { estimateWater, WATER_MAX_AREA } from '../js/simulation/cmdWater.js';

const R = (x0, y0, x1 = x0, y1 = y0) => ({ x0, y0, x1, y1 });
const RIM = { x0: 20, y0: 20, x1: 24, y1: 24 };

let saved;
beforeAll(() => { saved = currentFeatures(); setFeatures({ waterLevels: true }); });
afterAll(() => setFeatures(saved));

/** Basin at 20..24: rim height 3, interior height 1, centre (22,22) height 2 (dry land). */
function basin() {
  const g = flatGame();
  for (let y = RIM.y0; y <= RIM.y1; y++) for (let x = RIM.x0; x <= RIM.x1; x++) {
    const rim = x === 20 || x === 24 || y === 20 || y === 24;
    g.tile(x, y).height = rim ? 3 : 1;
  }
  g.tile(22, 22).height = 2;
  return g;
}
const lakeTiles = (g) => {
  const out = [];
  for (let y = RIM.y0; y <= RIM.y1; y++) for (let x = RIM.x0; x <= RIM.x1; x++) if (g.tile(x, y).terrain === 'water') out.push(`,`);
  return out.sort();
};

describe('raise water: floods the basin below the level', () => {
  test('raise to 2 floods exactly the 8 interior tiles below 2', () => {
    const g = basin();
    const r = g.water('raise', 2, R(21, 21));
    expect(r.ok).toBe(true);
    expect(r.tiles).toBe(8);
    expect(lakeTiles(g).length).toBe(8);
    expect(g.tile(22, 22).terrain).not.toBe('water'); // height 2 stays dry
    expect(g.tile(20, 20).terrain).not.toBe('water'); // rim stays dry
    expect(g.tile(21, 21).waterH).toBe(2);
    expect(g.tile(21, 21).height).toBe(1); // land height kept under the lake
  });

  test('dry run returns the same cost and tile count and does not mutate', () => {
    const g = basin();
    const est = estimateWater(g.state, 'raise', 2, R(21, 21));
    const dry = g.water('raise', 2, R(21, 21), { dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.cost).toBe(est.cost);
    expect(dry.tiles).toBe(est.tiles);
    expect(lakeTiles(g).length).toBe(0);
    const real = g.water('raise', 2, R(21, 21));
    expect(real.cost).toBe(dry.cost);
  });

  test('refuses when the flood would reach company rail', () => {
    const g = basin();
    g.tile(22, 21).rail = 1;
    const before = JSON.stringify(g.state.map.tiles);
    const r = g.water('raise', 2, R(21, 21));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(g.state.map.tiles)).toBe(before);
  });

  test('refuses a flood larger than WATER_MAX_AREA (open flat land, no rim)', () => {
    const g = flatGame(); // open height-1 land: raising to 2 would flood the whole field
    const before = JSON.stringify(g.state.map.tiles);
    const r = g.water('raise', 2, R(10, 20));
    expect(r.ok).toBe(false);
    expect(WATER_MAX_AREA).toBe(400);
    expect(JSON.stringify(g.state.map.tiles)).toBe(before);
  });

  test('a flood starting on sea water is refused (nothing to flood)', () => {
    const g = basin();
    g.tile(10, 10).terrain = 'water';
    expect(g.water('raise', 2, R(10, 10)).ok).toBe(false);
  });
});

describe('lower water: drains the lake', () => {
  test('lowering to 1 drains every lake tile above height 1 back to land', () => {
    const g = basin();
    g.water('raise', 2, R(21, 21));
    const r = g.water('lower', 1, R(21, 21));
    expect(r.ok).toBe(true);
    expect(r.tiles).toBe(8);
    expect(lakeTiles(g).length).toBe(0);
    expect(g.tile(21, 21).waterH).toBeUndefined();
    expect(g.tile(21, 21).height).toBe(1);
  });

  test('lowering to 0 drains lakes down to sea level', () => {
    const g = basin();
    g.water('raise', 2, R(21, 21));
    const r = g.water('lower', 0, R(21, 21));
    // height-1 lake tiles are above 0, so they drain to land (drain = height >= level)
    expect(r.ok).toBe(true);
    expect(lakeTiles(g).length).toBe(0);
  });

  test('sea water cannot be drained (no lake here)', () => {
    const g = basin();
    g.tile(10, 10).terrain = 'water';
    expect(g.water('lower', 1, R(10, 10)).ok).toBe(false);
  });
});

describe('feature flag and saves', () => {
  test('refused while the waterLevels feature is off', () => {
    const before = currentFeatures();
    setFeatures({ waterLevels: false });
    try {
      const g = basin();
      const r = g.water('raise', 2, R(21, 21));
      expect(r.ok).toBe(false);
      expect(lakeTiles(g).length).toBe(0);
    } finally {
      setFeatures(before);
    }
  });

  test('save/load keeps waterH; a dry tile keeps no waterH key (old saves unchanged)', () => {
    const g = basin();
    g.water('raise', 2, R(21, 21));
    const loaded = parseState(serializeState(g.state));
    const st = loaded.state ?? loaded;
    const t = st.map.tiles[21 * st.map.width + 21];
    expect(t.waterH).toBe(2);
    expect(t.terrain).toBe('water');
    expect('waterH' in st.map.tiles[20 * st.map.width + 20]).toBe(false);
  });
});
