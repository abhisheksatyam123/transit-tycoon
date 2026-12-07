/**
 * Tests for curved rail electrification (catenary following smooth rail splines)
 * and preventing sharp 90-degree turns on rail tracks.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../js/renderer/iso.js';
import { getNet } from '../js/renderer/net/index.js';
import { sampleCurvedCatenaryEdge } from '../js/renderer/layers/catenary.js';
import { planRctPiece } from '../js/simulation/rctBuilder.js';
import { routeFor } from '../js/simulation/shapes.js';
import { createRailTool } from '../js/ui/tools/rail.js';

function cleanFlatGame(seed = 61) {
  const g = flatGame(seed);
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = 1;
    t.road = 0; t.rail = 0; t.tram = 0;
    delete t.building; delete t.elec;
  }
  return g;
}

describe('Curved rail electrification (catenary follows track spline)', () => {
  test('curved electrified rail catenary wire follows exact smooth rail spline and offsets masts off the rails', () => {
    const g = cleanFlatGame(61);
    const arc = routeFor('curve', 10, 10, 18, 16);
    expect(g.buildRailPath(arc.path, { electric: true }).ok).toBe(true);

    const net = getNet(g.state.map, 'rail');
    expect(net.edges.length).toBeGreaterThan(0);

    const heights = { surfaceH: (px, py) => 1 + (px - 10) * 0.1 }; // gentle slope to test height tracking
    let totalWirePts = 0;
    let totalMasts = 0;

    for (const edge of net.edges) {
      const sampled = sampleCurvedCatenaryEdge(g.state.map, edge, heights);
      expect(sampled).not.toBeNull();
      expect(sampled.runs.length).toBeGreaterThan(0);

      // Every wire point must sit directly above its corresponding curved rail spline point (0 px lateral error)
      const P = edge.pts;
      let idx = 0;
      for (const run of sampled.runs) {
        for (const pt of run) {
          // Find matching spline vertex
          let bestDist = Infinity;
          for (let k = 0; k < (P.length >> 1); k++) {
            const sx = (P[2 * k] - P[2 * k + 1]) * HALF_W;
            const sy = (P[2 * k] + P[2 * k + 1]) * HALF_H - heights.surfaceH(P[2 * k], P[2 * k + 1]) * HEIGHT_STEP;
            const d = Math.hypot(pt.x - sx, pt.y - sy);
            if (d < bestDist) bestDist = d;
          }
          expect(bestDist).toBeLessThan(1e-3);
          // Contact wire is 13 px above surface; messenger wire is above contact wire
          expect(pt.wy).toBeCloseTo(pt.y - 13, 3);
          expect(pt.my).toBeLessThan(pt.wy);
          totalWirePts++;
          idx++;
        }
      }

      // Masts must be offset sideways from the curved rail centerline (never sitting on the rails)
      for (const m of sampled.masts) {
        const latDist = Math.hypot(m.fx - m.wx, m.fy - (m.wy + 13));
        expect(latDist).toBeGreaterThan(4);
        totalMasts++;
      }
      void idx;
    }

    expect(totalWirePts).toBeGreaterThan(20);
    expect(totalMasts).toBeGreaterThan(2);
  });

  test('non-electrified curved rail returns null from sampleCurvedCatenaryEdge', () => {
    const g = cleanFlatGame(62);
    const arc = routeFor('curve', 10, 10, 16, 15);
    expect(g.buildRailPath(arc.path, { electric: false }).ok).toBe(true);
    const net = getNet(g.state.map, 'rail');
    for (const edge of net.edges) {
      expect(sampleCurvedCatenaryEdge(g.state.map, edge, null)).toBeNull();
    }
  });
});

describe('Rail tracks avoid sharp 90-degree turns', () => {
  test('planRctPiece rejects tight 1-tile 90-deg turns on rail but allows medium/wide rail curves and tight road turns', () => {
    const g = cleanFlatGame(63);
    const cursor = { x: 15, y: 15, dir: 1, elev: 1 };

    // Rail refuses left_tight & right_tight (radius === 1)
    expect(planRctPiece(g.state, cursor, 'left_tight', { layer: 'rail' }).ok).toBe(false);
    expect(planRctPiece(g.state, cursor, 'right_tight', { layer: 'rail' }).ok).toBe(false);

    // Rail accepts medium and wide curves
    expect(planRctPiece(g.state, cursor, 'left_med', { layer: 'rail' }).ok).toBe(true);
    expect(planRctPiece(g.state, cursor, 'right_wide', { layer: 'rail' }).ok).toBe(true);

    // Road still permits tight 90-deg turns
    expect(planRctPiece(g.state, cursor, 'right_tight', { layer: 'road' }).ok).toBe(true);
  });

  test('rail drag tool routes 2D non-axial drags as 45-degree diagonal + straight (no sharp 90-degree L-elbow)', () => {
    const g = cleanFlatGame(64);
    const app = {
      game: g,
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      toast() {},
      exec(res) { return !!(res && res.ok); },
    };
    const tool = createRailTool(app);
    // Drag from (10, 10) to (18, 13): previously produced a sharp 90-deg L-corner at (18, 10)
    tool.down({ x: 10, y: 10 });
    tool.move({ x: 18, y: 13 });
    const previewTiles = app.renderer.overlay.preview.tiles;
    expect(previewTiles.length).toBeGreaterThan(2);
    // Corner tile (18, 10) of a sharp L-drag must NOT be in the routed path
    expect(previewTiles.some((p) => p.x === 18 && p.y === 10)).toBe(false);
    tool.up({ x: 18, y: 13 });
    expect(g.tile(18, 10).rail).toBe(0);
    expect(g.tile(18, 13).rail).toBeGreaterThan(0);
  });
});
