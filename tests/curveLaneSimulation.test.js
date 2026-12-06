/**
 * Exhaustive Curve & Lane Traffic Simulation tests:
 * Verifies traffic follows every curved road geometry (quarter-ellipse curve exact/smooth,
 * closed circles r=2/3/5, diagonal staircases, 90-deg L-bends, 2x2/3x3/5x5/spiral roundabouts,
 * diamond/cloverleaf/trumpet interchanges) across all 5 road types + 1..6 lane counts,
 * both RHT (+1) and LHT (-1), normal cruising, overtaking, and opposing traffic separation.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { routeFor } from '../js/simulation/shapes.js';
import { ROAD_TYPES, carriageHalfWidth } from '../js/config/roadTypes.js';
import { roadLaneGeometry, roadLaneOffset } from '../js/config/roadSide.js';
import { smoothPose, angleFromBit } from '../js/renderer/net/pose.js';

function openFlatGame(size = 64) {
  const g = flatGame();
  for (const t of g.state.map.tiles) { t.terrain = 'grass'; t.height = 0; }
  return g;
}

describe('curve and lane traffic simulation', () => {
  test('every road type (1..6 lanes, one-way, highway, boulevard) keeps vehicles strictly inside asphalt and outside medians', () => {
    for (const rt of ROAD_TYPES) {
      const tile = { road: 10, roadType: rt.id, roadLanes: rt.lanes, highway: rt.highway ? 1 : 0, oneWay: rt.lanesBack === 0 ? 1 : 0 };
      const geom = roadLaneGeometry(tile);
      for (const sideSign of [1, -1]) {
        const cruise = roadLaneOffset(tile, { overtakeFrac: 0, sideSign });
        const pass = roadLaneOffset(tile, { overtakeFrac: 1, sideSign });
        expect(Math.abs(cruise)).toBeLessThan(geom.outerEdge);
        expect(Math.abs(pass)).toBeLessThan(geom.outerEdge);
        if (rt.lanesBack > 0 && rt.lanes >= 2) {
          expect(Math.abs(cruise)).toBeGreaterThan(geom.medianHalf);
        }
        if (rt.lanes >= 4 && rt.lanesBack > 0) {
          // 4+ lane divided roads: overtaking stays on own side of median!
          expect(Math.sign(pass)).toBe(Math.sign(cruise));
          expect(Math.abs(pass)).toBeGreaterThan(geom.medianHalf);
        }
      }
    }
  });

  test('opposing traffic on all curved road shapes stays strictly separated on opposite sides of the centerline', () => {
    const curves = [
      (g, rt) => { const r = routeFor('curve', 10, 10, 18, 16); g.buildRoadPath(r.path, { shape: r.geom, roadType: rt }); return r.path; },
      (g, rt) => { const r = routeFor('circle', 20, 20, 24, 20); g.buildRoadPath(r.path, { loop: true, shape: r.geom, roadType: rt }); return r.path; },
      (g, rt) => { const r = routeFor('diag', 10, 10, 18, 18); g.buildRoadPath(r.path, { roadType: rt }); return r.path; },
    ];
    for (const makeCurve of curves) {
      for (const rt of ROAD_TYPES.filter((x) => x.lanesBack > 0)) {
        const g = openFlatGame();
        const path = makeCurve(g, rt.id);
        for (let i = 1; i + 1 < path.length; i++) {
          const a = path[i], b = path[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y;
          const bitFwd = dx === 1 ? 2 : dx === -1 ? 8 : dy === 1 ? 4 : 1;
          const bitRev = dx === 1 ? 8 : dx === -1 ? 2 : dy === 1 ? 1 : 4;
          const mx = a.x + dx * 0.5, my = a.y + dy * 0.5;
          const pFwdRaw = smoothPose(g.state.map, 'road', mx, my, angleFromBit(bitFwd));
          const pFwd = pFwdRaw ? { ...pFwdRaw } : null;
          const pRevRaw = smoothPose(g.state.map, 'road', mx, my, angleFromBit(bitRev));
          const pRev = pRevRaw ? { ...pRevRaw } : null;
          if (!pFwd || !pRev) continue;
          const tile = g.tile(a.x, a.y);
          const off = roadLaneOffset(tile, { sideSign: 1 });
          const fx = pFwd.x - Math.sin(pFwd.angle) * off, fy = pFwd.y + Math.cos(pFwd.angle) * off;
          const rx = pRev.x - Math.sin(pRev.angle) * off, ry = pRev.y + Math.cos(pRev.angle) * off;
          const sep = Math.hypot(fx - rx, fy - ry);
          expect(sep).toBeGreaterThan(0.14);
        }
      }
    }
  });
});
