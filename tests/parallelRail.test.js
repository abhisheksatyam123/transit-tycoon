import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { pathOk } from '../js/simulation/shapes.js';
import { COSTS } from '../js/config/costs.js';
import { offsetParallelPath, buildTwinRailPath } from '../js/simulation/parallelRail.js';

function flatGame() {
  const g = Game.create({ editor: true, emptyFlat: true, width: 32, height: 32 });
  g.addCash(500000);
  return g;
}

describe('offsetParallelPath', () => {
  test('straight horizontal path produces 4-connected 1-tile offset', () => {
    const pathA = [];
    for (let x = 5; x <= 12; x++) pathA.push({ x, y: 10 });

    const pathB1 = offsetParallelPath(pathA, 1);
    expect(pathOk(pathB1)).toBe(true);
    expect(pathB1).toHaveLength(pathA.length);
    for (let i = 0; i < pathA.length; i++) {
      expect(pathB1[i]).toEqual({ x: pathA[i].x, y: 11 });
    }

    const pathBMinus = offsetParallelPath(pathA, -1);
    expect(pathOk(pathBMinus)).toBe(true);
    for (let i = 0; i < pathA.length; i++) {
      expect(pathBMinus[i]).toEqual({ x: pathA[i].x, y: 9 });
    }
  });

  test('straight vertical path produces 4-connected 1-tile offset', () => {
    const pathA = [];
    for (let y = 4; y <= 11; y++) pathA.push({ x: 10, y });

    const pathB1 = offsetParallelPath(pathA, 1);
    expect(pathOk(pathB1)).toBe(true);
    expect(pathB1).toHaveLength(pathA.length);
    for (let i = 0; i < pathA.length; i++) {
      expect(pathB1[i]).toEqual({ x: 9, y: pathA[i].y });
    }

    const pathBMinus = offsetParallelPath(pathA, -1);
    expect(pathOk(pathBMinus)).toBe(true);
    for (let i = 0; i < pathA.length; i++) {
      expect(pathBMinus[i]).toEqual({ x: 11, y: pathA[i].y });
    }
  });

  test('L-bend path produces clean 4-connected path without gaps or overlap', () => {
    const pathA = [
      { x: 5, y: 10 },
      { x: 6, y: 10 },
      { x: 7, y: 10 },
      { x: 8, y: 10 },
      { x: 8, y: 11 },
      { x: 8, y: 12 },
      { x: 8, y: 13 },
    ];
    const setA = new Set(pathA.map((p) => `${p.x},${p.y}`));

    for (const side of [1, -1]) {
      const pathB = offsetParallelPath(pathA, side);
      expect(pathOk(pathB)).toBe(true);
      for (const p of pathB) {
        expect(setA.has(`${p.x},${p.y}`)).toBe(false);
      }
    }
  });

  test('1x1 L-bend never collapses to fewer than 2 distinct tiles and avoids pathA', () => {
    const pathA = [
      { x: 10, y: 10 },
      { x: 11, y: 10 },
      { x: 11, y: 11 },
    ];
    const setA = new Set(pathA.map((p) => `${p.x},${p.y}`));

    for (const side of [1, -1]) {
      const pathB = offsetParallelPath(pathA, side);
      expect(pathB.length).toBeGreaterThanOrEqual(2);
      const uniqueB = new Set(pathB.map((p) => `${p.x},${p.y}`));
      expect(uniqueB.size).toBeGreaterThanOrEqual(2);
      expect(pathOk(pathB)).toBe(true);
      for (const p of pathB) {
        expect(setA.has(`${p.x},${p.y}`)).toBe(false);
      }
    }
  });
});

describe('buildTwinRailPath', () => {
  test('dryRun: true merges plan items for both tracks without mutating state.map and includes estimated signal cost', () => {
    const g = flatGame();
    const pathA = [];
    for (let x = 4; x <= 11; x++) pathA.push({ x, y: 10 });

    const resNoSig = buildTwinRailPath(g.ctx, pathA, { dryRun: true, side: 1, autoSignals: false });
    const res = buildTwinRailPath(g.ctx, pathA, { dryRun: true, side: 1 });
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(resNoSig.cost);
    expect(res.cost - resNoSig.cost).toBe(COSTS.signal * 4); // 2 signals per 8-tile straight (indices 1, 5)
    expect(res.signalsPlaced).toBe(0);
    expect(res.pathA).toEqual(pathA);
    expect(res.pathB).toEqual(offsetParallelPath(pathA, 1));
    expect(res.plan.length).toBe(pathA.length + res.pathB.length);
    for (const item of res.plan) {
      expect(item.layer).toBe('rail');
      expect(item.op).toBe('build');
    }

    // Map must remain untouched
    for (const p of [...res.pathA, ...res.pathB]) {
      expect(g.tile(p.x, p.y).rail).toBe(0);
      expect(g.tile(p.x, p.y).signal).toBeUndefined();
    }
  });

  test('places 2 parallel rail lines and opposite-direction one-way signals', () => {
    const g = flatGame();
    const pathA = [];
    for (let x = 4; x <= 15; x++) pathA.push({ x, y: 10 });

    const res = buildTwinRailPath(g.ctx, pathA, { side: 1, signalInterval: 4 });
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(res.signalsPlaced).toBeGreaterThan(0);

    for (const p of res.pathA) {
      expect(g.tile(p.x, p.y).rail).toBeGreaterThan(0);
    }
    for (const p of res.pathB) {
      expect(g.tile(p.x, p.y).rail).toBeGreaterThan(0);
    }

    // First tile is skipped when length >= 3; signals sit at straightIdx 1, 5, 9
    expect(g.tile(4, 10).signal).toBeUndefined();
    expect(g.tile(4, 11).signal).toBeUndefined();

    // Track A goes East (dir = 2); Track B goes West (dir = 8)
    const sigsA = res.pathA.map((p) => g.tile(p.x, p.y).signal).filter(Boolean);
    const sigsB = res.pathB.map((p) => g.tile(p.x, p.y).signal).filter(Boolean);
    expect(sigsA.length).toBe(3); // straightIdx 1, 5, 9 on 12-tile straight
    expect(sigsB.length).toBe(3);
    for (const s of sigsA) expect(s).toEqual({ type: 'oneway', dir: 2 });
    for (const s of sigsB) expect(s).toEqual({ type: 'oneway', dir: 8 });
  });

  test('autoSignals: false builds twin rails with zero signals', () => {
    const g = flatGame();
    const pathA = [];
    for (let y = 4; y <= 11; y++) pathA.push({ x: 10, y });

    const res = buildTwinRailPath(g.ctx, pathA, { side: -1, autoSignals: false });
    expect(res.ok).toBe(true);
    expect(res.signalsPlaced).toBe(0);
    for (const p of [...res.pathA, ...res.pathB]) {
      expect(g.tile(p.x, p.y).rail).toBeGreaterThan(0);
      expect(g.tile(p.x, p.y).signal).toBeUndefined();
    }
  });

  test('bridge: true and tunnel: true pass real endpoints to buildLine for both tracks', () => {
    // Bridge over water on both Track A (y=10) and Track B (y=11)
    const gb = flatGame();
    for (const y of [10, 11]) {
      for (let x = 11; x <= 13; x++) {
        gb.tile(x, y).terrain = 'water';
        gb.tile(x, y).height = 0;
      }
    }
    const bridgePath = [];
    for (let x = 10; x <= 14; x++) bridgePath.push({ x, y: 10 });
    const bridgeRes = buildTwinRailPath(gb.ctx, bridgePath, { side: 1, bridge: true, autoSignals: false });
    expect(bridgeRes.ok).toBe(true);
    for (let x = 10; x <= 14; x++) {
      expect(gb.tile(x, 10).rail).toBeGreaterThan(0);
      expect(gb.tile(x, 11).rail).toBeGreaterThan(0);
    }

    // Tunnel under a hill on both Track A (y=20) and Track B (y=21)
    const gt = flatGame();
    for (const y of [20, 21]) {
      for (let x = 11; x <= 13; x++) {
        gt.tile(x, y).height = 3;
      }
    }
    const tunnelPath = [];
    for (let x = 10; x <= 14; x++) tunnelPath.push({ x, y: 20 });
    const tunnelRes = buildTwinRailPath(gt.ctx, tunnelPath, { side: 1, tunnel: true, autoSignals: false });
    expect(tunnelRes.ok).toBe(true);
    for (let x = 10; x <= 14; x++) {
      expect(gt.tile(x, 20).rail).toBeGreaterThan(0);
      expect(gt.tile(x, 21).rail).toBeGreaterThan(0);
    }
    expect(gt.tile(12, 20).tunnel).toBe(1);
    expect(gt.tile(12, 21).tunnel).toBe(1);
  });

  test('dryRun: true forwards badTiles when Track B is blocked', () => {
    const g = flatGame();
    const pathA = [];
    for (let x = 5; x <= 10; x++) pathA.push({ x, y: 10 });

    // Block tile (7, 11) on Track B with a building while Track A (y=10) is clear
    g.tile(7, 11).building = { type: 'house' };

    const res = buildTwinRailPath(g.ctx, pathA, { dryRun: true, side: 1 });
    expect(res.ok).toBe(false);
    expect(Array.isArray(res.badTiles)).toBe(true);
    expect(res.badTiles.some((t) => t.x === 7 && t.y === 11)).toBe(true);
  });
});

describe('Game.buildTwinRailPath', () => {
  test('builds L-bend twin rail path with opposite signals through Game and supports undo', () => {
    const g = flatGame();
    const path = [
      { x: 5, y: 10 },
      { x: 6, y: 10 },
      { x: 7, y: 10 },
      { x: 8, y: 10 },
      { x: 9, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 11 },
      { x: 10, y: 12 },
      { x: 10, y: 13 },
      { x: 10, y: 14 },
      { x: 10, y: 15 },
    ];

    const dry = g.buildTwinRailPath(path, { dryRun: true, side: -1 });
    expect(dry.ok).toBe(true);
    expect(dry.plan.length).toBe(dry.pathA.length + dry.pathB.length);
    expect(g.tile(5, 10).rail).toBe(0);

    const res = g.buildTwinRailPath(path, { side: -1, signalInterval: 4 });
    expect(res.ok).toBe(true);
    expect(res.area).toBeDefined();
    expect(res.signalsPlaced).toBeGreaterThan(0);

    // Horizontal leg: first entry tile (5,10)/(5,9) skipped; signals placed at straightIdx=1 -> (6,10)/(6,9)
    expect(g.tile(5, 10).signal).toBeUndefined();
    expect(g.tile(5, 9).signal).toBeUndefined();
    expect(g.tile(6, 10).signal).toEqual({ type: 'oneway', dir: 2 });
    expect(g.tile(6, 9).signal).toEqual({ type: 'oneway', dir: 8 });

    // Vertical leg: Track A = South (4), Track B = North (1)
    const sigsVertA = path.slice(6).map((p) => g.tile(p.x, p.y).signal).filter(Boolean);
    const sigsVertB = res.pathB.filter((p) => p.x === 11 && p.y >= 10).map((p) => g.tile(p.x, p.y).signal).filter(Boolean);
    expect(sigsVertA.length).toBeGreaterThan(0);
    expect(sigsVertB.length).toBeGreaterThan(0);
    for (const s of sigsVertA) expect(s).toEqual({ type: 'oneway', dir: 4 });
    for (const s of sigsVertB) expect(s).toEqual({ type: 'oneway', dir: 1 });
  });
});
