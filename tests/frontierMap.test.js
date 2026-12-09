// T5: Nation Stone Age frontier map looks like untouched nature (forest, rivers, lakes; few deposits).
import { describe, test, expect } from 'bun:test';
import { Game, MAPGEN_DEFAULTS } from '../js/simulation/game.js';

function inlandWater(map) {
  const W = map.width, H = map.height, tiles = map.tiles;
  const seen = new Uint8Array(W * H);
  let inland = 0;
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || tiles[i].terrain !== 'water') continue;
    const q = [i]; seen[i] = 1; let edge = false, n = 0;
    while (q.length) {
      const c = q.pop(); n++;
      const x = c % W, y = (c / W) | 0;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!seen[j] && tiles[j].terrain === 'water') { seen[j] = 1; q.push(j); }
      }
    }
    if (!edge) inland += n;
  }
  return inland;
}

function frontierStats(seed, size) {
  const g = Game.create({ seed, width: size, height: size, nationMode: true, frontier: true });
  const map = g.state.map;
  const tiles = map.tiles;
  const land = tiles.filter((t) => t.terrain !== 'water').length;
  const forest = tiles.filter((t) => t.terrain === 'forest').length;
  const deposits = tiles.filter((t) => t.deposit);
  const types = new Set(deposits.map((t) => t.deposit.type));
  const start = g.state.nation.startTile;
  return {
    land,
    forestPct: forest / land,
    depositPct: deposits.length / land,
    types,
    inland: inlandWater(map),
    riverTiles: tiles.filter((t) => t.river).length,
    start,
    startTerrain: start ? tiles[start.y * map.width + start.x].terrain : null,
    g,
  };
}

describe('Nation frontier map (T5)', () => {
  for (const seed of [12, 7]) {
    for (const size of [64, 256]) {
      test(`seed  x: forest, water, sparse deposits`, () => {
        const s = frontierStats(seed, size);
        expect(s.forestPct).toBeGreaterThanOrEqual(0.08);
        expect(s.inland).toBeGreaterThan(0);
        expect(s.depositPct).toBeLessThanOrEqual(0.06);
        for (const t of ['timber', 'stone', 'clay', 'fertile']) expect(s.types.has(t)).toBe(true);
        expect(s.start).toBeTruthy();
        expect(s.startTerrain).not.toBe('water');
      });
    }
  }

  test('Nation start tile has a stone-age cluster nearby on 64x64', () => {
    const s = frontierStats(12, 64);
    const tiles = s.g.state.map.tiles;
    let near = false;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const d = tiles[y * 64 + x].deposit;
      if (d && (d.type === 'timber' || d.type === 'stone') && Math.abs(x - s.start.x) + Math.abs(y - s.start.y) <= 12) near = true;
    }
    expect(near).toBe(true);
  });

  test('classic games keep rivers/lakes off by default', () => {
    expect(MAPGEN_DEFAULTS.rivers).toBe('none');
    expect(MAPGEN_DEFAULTS.lakes).toBe('off');
    const g = Game.create({ seed: 12, width: 64, height: 64 });
    expect(g.state.map.tiles.filter((t) => t.river).length).toBe(0);
    expect(g.state.mapgen).toBeUndefined();
  });
});
