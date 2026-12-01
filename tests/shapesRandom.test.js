/** T2: routeFor diag/curve/circle returns valid routes for random drags; circlePath is round (r +- 1). */
import { test, expect, describe } from 'bun:test';
import { routeFor, pathOk, circlePath } from '../js/simulation/shapes.js';

let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };

test('routeFor diag/curve/circle: pathOk for 200 random start/end pairs', () => {
  for (let k = 0; k < 200; k++) {
    const x0 = rnd(40), y0 = rnd(40);
    let x1 = rnd(40), y1 = rnd(40);
    if (x1 === x0 && y1 === y0) x1 += 3;
    for (const shape of ['diag', 'curve']) {
      const r = routeFor(shape, x0, y0, x1, y1);
      expect(pathOk(r.path, false)).toBe(true);
      expect(r.path[0]).toEqual({ x: x0, y: y0 });
      expect(r.path[r.path.length - 1]).toEqual({ x: x1, y: y1 });
    }
    const c = routeFor('circle', x0, y0, x1, y1);
    expect(c.loop).toBe(true);
    expect(pathOk(c.path, true)).toBe(true);
  }
});

test('circlePath is round: every ring tile within r +- 1 of the centre', () => {
  for (const r of [2, 3, 5, 8, 12]) {
    const ring = circlePath(50, 50, r);
    for (const p of ring) {
      const d = Math.hypot(p.x - 50, p.y - 50);
      expect(Math.abs(d - r)).toBeLessThanOrEqual(1);
    }
    expect(pathOk(ring, true)).toBe(true);
  }
});

describe('single-tile hover/click with diagonal or curve shape (lead fix)', () => {
  test('builds the plain piece instead of "Bad path"', async () => {
    const { createLineTool } = await import('../js/ui/tools/lineDrag.js');
    const calls = [];
    const game = { state: { date: { year: 1950 }, map: { width: 64, height: 64, tiles: [] } },
      buildRoad: (...a) => { calls.push(['line', ...a]); return { ok: true, cost: 1 }; },
      buildRoadPath: (p) => { calls.push(['path', p.length]); return { ok: false, error: 'Bad path' }; } };
    const app = { game, renderer: { overlay: {} }, exec() {}, ui: {} };
    const tool = createLineTool(app, { id: 'road', label: 'Road', layer: 'road', command: (g, ...a) => g.buildRoad(...a), tiles: (x0, y0) => [{ x: x0, y: y0 }] });
    for (const sh of ['diag', 'curve']) {
      tool.setOption('shape', sh);
      tool.move({ x: 5, y: 5 });
      expect(app.renderer.overlay.preview.ok).toBe(true);
    }
    expect(calls.every((c) => c[0] === 'line')).toBe(true);
  });
});
