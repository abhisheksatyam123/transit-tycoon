/** Auto signals along a whole rail section (signalRun.js traceRailSection / buildSignalSection; OpenLoco CreateSignalsAuto). */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { traceRailSection, planSectionSignals } from '../js/simulation/signalRun.js';
import { straightAxis } from '../js/simulation/network.js';

const key = (p) => p.x + ',' + p.y;
const sigTiles = (g) => {
  const out = [];
  const m = g.state.map;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) if (m.tiles[y * m.width + x].signal) out.push({ x, y });
  return out;
};
const money = (g) => g.state.company.money;

describe('traceRailSection', () => {
  test('straight section: every tile, in order, both ends found from the middle', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    const tiles = traceRailSection(g.state, 30, 24);
    expect(tiles.length).toBe(21);
    const xs = tiles.map((p) => p.x);
    expect(xs.every((x, i) => i === 0 || Math.abs(x - xs[i - 1]) === 1)).toBe(true);
    expect(new Set(xs).size).toBe(21);
    expect(Math.min(...xs)).toBe(20);
    expect(Math.max(...xs)).toBe(40);
    expect(tiles.every((p) => p.y === 24)).toBe(true);
  });

  test('curved section: walks through the bend and gets both ends', () => {
    const g = flatGame(7);
    const path = [{ x: 20, y: 24 }, { x: 21, y: 24 }, { x: 22, y: 24 }, { x: 22, y: 25 }, { x: 22, y: 26 }];
    expect(g.buildRailPath(path).ok).toBe(true);
    const tiles = traceRailSection(g.state, 21, 24);
    expect(tiles.length).toBe(5);
    expect(new Set(tiles.map(key))).toEqual(new Set(path.map(key)));
    // the bend tile (22,24) is a curve, not straight: no signal may be planned on it
    const pos = planSectionSignals(g.state, tiles, 1);
    expect(pos.some((p) => p.x === 22 && p.y === 24)).toBe(false);
  });

  test('junction-bounded section: stops before the junction tile, never includes it', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    expect(g.buildRail(30, 24, 30, 18).ok).toBe(true); // branch north: (30,24) becomes a T junction
    const west = traceRailSection(g.state, 25, 24);
    expect(west.length).toBe(10);
    expect(west.some((p) => p.x === 30 && p.y === 24)).toBe(false);
    expect(Math.max(...west.map((p) => p.x))).toBe(29);
    expect(Math.min(...west.map((p) => p.x))).toBe(20);
    const east = traceRailSection(g.state, 35, 24);
    expect(Math.min(...east.map((p) => p.x))).toBe(31);
    expect(Math.max(...east.map((p) => p.x))).toBe(40);
    // clicking the junction itself is not a section
    expect(traceRailSection(g.state, 30, 24)).toEqual([]);
    // clicking off-track is not a section
    expect(traceRailSection(g.state, 30, 30)).toEqual([]);
  });
});

describe('buildSignalSection', () => {
  test('spacing respected on a straight section; no signal on the junction tile', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    expect(g.buildRail(30, 24, 30, 18).ok).toBe(true);
    const dry = g.buildSignalSection(25, 24, { spacing: 3, dryRun: true });
    expect(dry.ok).toBe(true);
    // west side 20..29 (walk order either way), spacing 3 counted from the walk start: 4 signals, 3 apart
    const xs = dry.positions.map((p) => p.x).sort((u, v) => u - v);
    expect(xs.length).toBe(4);
    expect(xs.slice(1).map((x, i) => x - xs[i])).toEqual([3, 3, 3]);
    expect(xs).toEqual([20, 23, 26, 29]);
    expect(dry.positions.every((p) => !(p.x === 30 && p.y === 24))).toBe(true);
    expect(dry.tiles).toBe(4);
  });

  test('dry run cost equals the money actually deducted; one action places them all', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    const dry = g.buildSignalSection(30, 24, { spacing: 4, dryRun: true });
    expect(dry.ok).toBe(true);
    expect(sigTiles(g).length).toBe(0); // dry run changes nothing
    const before = money(g);
    const res = g.buildSignalSection(30, 24, { spacing: 4 });
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(dry.cost);
    expect(before - money(g)).toBe(dry.cost);
    expect(sigTiles(g).length).toBe(res.tiles);
    expect(res.tiles).toBe(dry.tiles);
  });

  test('signals sit on straight tiles only and face one consistent direction for one-way type', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    const res = g.buildSignalSection(30, 24, { spacing: 2, type: 'oneway' });
    expect(res.ok).toBe(true);
    const placed = sigTiles(g);
    expect(placed.length).toBeGreaterThan(3);
    for (const p of placed) {
      const t = g.state.map.tiles[p.y * g.state.map.width + p.x];
      expect(straightAxis(t.rail)).toBe('x');
      expect(t.signal.type).toBe('oneway');
    }
    // west of the click all face the walk direction; the walk runs west->east here, so dir is 2 (east) on
    // the west half; mirrored (dir 8, west) on the east half of the walk. Each half is internally consistent.
    const dirs = new Set(placed.filter((p) => p.x < 30).map((p) => g.state.map.tiles[p.y * g.state.map.width + p.x].signal.dir));
    expect(dirs.size).toBe(1);
  });

  test('one undo removes the whole section placement', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    const before = money(g);
    const res = g.buildSignalSection(30, 24, { spacing: 4 });
    expect(res.ok).toBe(true);
    expect(sigTiles(g).length).toBeGreaterThan(0);
    g.undoLastBuild();
    expect(sigTiles(g).length).toBe(0);
    expect(money(g)).toBe(before);
  });

  test('not plain track: refused with no state change', () => {
    const g = flatGame(7);
    expect(g.buildRail(20, 24, 40, 24).ok).toBe(true);
    const r = g.buildSignalSection(30, 30, { spacing: 4 });
    expect(r.ok).toBe(false);
    expect(sigTiles(g).length).toBe(0);
  });
});
