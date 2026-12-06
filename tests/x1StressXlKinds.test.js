import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { getNet } from '../js/renderer/net/index.js';

describe('stress_xl multi-modal showcase', () => {
  const g = Game.create({ scenario: 'stress_xl' });
  const s = g.state;
  const kinds = (pred) => s.vehicles.filter(pred);
  const cargosOf = (list) => new Set(list.map((v) => v.cargoId));

  test('every transport kind is present, with orders, running', () => {
    const road = kinds((v) => v.kind === 'road');
    const train = kinds((v) => v.kind === 'train');
    expect(road.filter((v) => v.cargoId === 'PASS').length).toBeGreaterThan(100);
    expect(new Set(road.filter((v) => v.cargoId === 'PASS').map((v) => v.modelId)).size).toBeGreaterThan(3);
    expect(road.some((v) => v.cargoId === 'MAIL')).toBe(true);
    for (const c of ['COAL', 'IORE', 'WOOD', 'OIL', 'GRAI', 'GOOD']) expect(cargosOf(road).has(c)).toBe(true);
    expect(train.some((v) => v.cargoId === 'PASS')).toBe(true);
    expect(train.some((v) => v.cargoId === 'COAL' || v.cargoId === 'IORE' || v.cargoId === 'GOOD')).toBe(true);
    expect(cargosOf(train).size).toBeGreaterThan(3);
    expect(kinds((v) => v.kind === 'ship').length).toBeGreaterThan(0);
    expect(kinds((v) => v.kind === 'aircraft').length).toBeGreaterThan(0);
    for (const v of s.vehicles) {
      expect(v.orders.length).toBeGreaterThanOrEqual(2);
      expect(v.state).toBe('running');
    }
    expect(s.vehicles.length).toBeGreaterThan(5500);
    expect(s.vehicles.length).toBeLessThan(9000);
  }, 240000);

  test('after 2000 ticks each kind has delivered/arrived and none is lost', () => {
    const oi = new Map(s.vehicles.map((v) => [v.id, v.orderIndex]));
    const arrived = new Set();
    for (let i = 0; i < 2000; i++) {
      g.step();
      for (const v of s.vehicles) if (oi.get(v.id) !== v.orderIndex) { arrived.add(v.id); oi.set(v.id, v.orderIndex); }
    }
    const has = (pred) => s.vehicles.some((v) => pred(v) && arrived.has(v.id));
    expect(has((v) => v.kind === 'road' && v.cargoId === 'PASS')).toBe(true);
    expect(has((v) => v.kind === 'road' && v.cargoId === 'MAIL')).toBe(true);
    for (const c of ['COAL', 'IORE', 'WOOD', 'OIL', 'GOOD']) expect(has((v) => v.kind === 'road' && v.cargoId === c)).toBe(true);
    expect(has((v) => v.kind === 'train' && v.cargoId === 'PASS')).toBe(true);
    expect(has((v) => v.kind === 'train' && v.cargoId !== 'PASS' && v.cargoId !== 'MAIL')).toBe(true);
    expect(has((v) => v.kind === 'ship')).toBe(true);
    expect(has((v) => v.kind === 'aircraft')).toBe(true);
    expect(s.vehicles.filter((v) => v.lostSince != null && v.lostSince !== false && v.lostSince >= 0).length).toBe(0);
  }, 600000);

  test('stress_xl rail edges avoid 1-tile U-turn hairpins', () => {
    const rail = getNet(s.map, 'rail');
    const W = s.map.width;
    let oneTileUTurns = 0;
    for (const e of rail.edges) {
      const tiles = Array.from(e.tiles).map((k) => ({ x: k % W, y: (k / W) | 0 }));
      const dirs = [];
      for (let i = 1; i < tiles.length; i++) dirs.push([tiles[i].x - tiles[i - 1].x, tiles[i].y - tiles[i - 1].y]);
      let run = 1, lastTurn = 0;
      for (let i = 1; i < dirs.length; i++) {
        if (dirs[i][0] === dirs[i - 1][0] && dirs[i][1] === dirs[i - 1][1]) { run++; continue; }
        const cr = dirs[i - 1][0] * dirs[i][1] - dirs[i - 1][1] * dirs[i][0];
        if (run < 2 && lastTurn && cr === lastTurn) oneTileUTurns++;
        lastTurn = cr;
        run = 1;
      }
    }
    expect(oneTileUTurns).toBe(0);
  });
});
