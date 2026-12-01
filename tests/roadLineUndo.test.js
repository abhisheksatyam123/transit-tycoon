import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';

describe('road line builds are undoable', () => {
  test('buildRoad line is recorded and undo removes it and restores cash', () => {
    const g = flatGame();
    const cashBefore = g.state.company.money;
    const res = g.buildRoad(10, 22, 30, 22);
    expect(res.ok).toBe(true);
    expect(g.state.company.money).toBeLessThan(cashBefore);
    expect(g.tile(20, 22).road).toBeTruthy();

    const undone = g.undoLastBuild();
    expect(undone.ok).toBe(true);
    for (let x = 10; x <= 30; x++) expect(g.tile(x, 22).road).toBeFalsy();
    expect(g.state.company.money).toBe(cashBefore);
  });

  test('dryRun buildRoad does not push an undo entry', () => {
    const g = flatGame();
    const before = (g.state.undoStack || []).length;
    const res = g.buildRoad(10, 22, 30, 22, { dryRun: true });
    expect(res.ok).toBe(true);
    expect((g.state.undoStack || []).length).toBe(before);
  });

  test('buildRoadPath records an undo entry that removes the path', () => {
    const g = flatGame();
    const cashBefore = g.state.company.money;
    const path = [{ x: 10, y: 20 }, { x: 11, y: 20 }, { x: 12, y: 20 }, { x: 13, y: 20 }, { x: 14, y: 20 }];
    const res = g.buildRoadPath(path);
    expect(res.ok).toBe(true);
    const undone = g.undoLastBuild();
    expect(undone.ok).toBe(true);
    for (const { x, y } of path) expect(g.tile(x, y).road).toBeFalsy();
    expect(g.state.company.money).toBe(cashBefore);
  });

  test('failed buildRoad does not push an undo entry', () => {
    const g = flatGame();
    const before = (g.state.undoStack || []).length;
    const res = g.buildRoad(-50, -50, -40, -50);
    expect(res.ok).toBe(false);
    expect((g.state.undoStack || []).length).toBe(before);
  });
});
