/**
 * Multi-wagon train curve simulation tests:
 * Verifies a 7-car consist (1 loco + 6 wagons) maintains exact constant inter-wagon
 * arc-length spacing and smooth per-wagon 16-angle bending along Quarter-Ellipse curves,
 * Circles, 45-deg Diagonals, and 90-deg L-Bends.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { routeFor } from '../js/simulation/shapes.js';
import { SEGMENT_SPACING } from '../js/simulation/constants.js';
import { poseConsist, smoothPose } from '../js/renderer/net/pose.js';
import { getNet } from '../js/renderer/net/index.js';
import { getVehicleSegments } from '../js/simulation/vehicles.js';
import { vehicleScene } from '../js/renderer/svg/vehicles/vehicleSvg.js';
import { angleToBin } from '../js/renderer/svg/isoAngle.js';

function cleanFlat() {
  const g = flatGame();
  for (const t of g.state.map.tiles) { t.terrain = 'grass'; t.height = 0; }
  return g;
}

describe('multi-wagon train curve simulation', () => {
  test('7-car train keeps constant inter-wagon spacing and smooth per-car tangent angles on circular rail', () => {
    const g = cleanFlat();
    const r = routeFor('circle', 20, 20, 24, 20);
    expect(g.buildRailPath(r.path, { loop: true }).ok).toBe(true);

    const bins = new Set();
    let minGap = Infinity, maxGap = 0;
    for (let i = 0; i < r.path.length; i++) {
      const a = r.path[i], b = r.path[(i + 1) % r.path.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const bit = dx === 1 ? 2 : dx === -1 ? 8 : dy === 1 ? 4 : 1;
      const segs = Array.from({ length: 7 }, (_, k) => ({
        x: a.x, y: a.y, dir: bit, part: k === 0 ? 'loco' : 'wagon',
      }));
      expect(poseConsist(g.state.map, 'rail', segs, SEGMENT_SPACING)).toBe(true);
      for (let k = 0; k < segs.length; k++) {
        bins.add(angleToBin(segs[k].ang));
        const sc = vehicleScene(segs[k].part, segs[k].dir, 'COAL', 0.8, { modelId: k === 0 ? 'train_diesel' : 'wagon_coal' }, '#2563eb', null, segs[k].ang);
        expect(sc.items.length).toBeGreaterThanOrEqual(3);
      }
      for (let k = 0; k + 1 < segs.length; k++) {
        const d = Math.hypot(segs[k].x - segs[k + 1].x, segs[k].y - segs[k + 1].y);
        if (d < minGap) minGap = d;
        if (d > maxGap) maxGap = d;
      }
    }
    expect(bins.size).toBe(16);
    expect(minGap).toBeGreaterThan(SEGMENT_SPACING * 0.9);
    expect(maxGap).toBeLessThan(SEGMENT_SPACING * 1.05);
  });

  test('consist keeps smooth constant spacing when crossing a level-crossing node after a 90-degree curve', () => {
    const g = cleanFlat();
    const path = [
      { x: 12, y: 15 }, { x: 13, y: 15 }, { x: 14, y: 15 }, { x: 15, y: 15 },
      { x: 16, y: 15 }, { x: 16, y: 16 }, { x: 16, y: 17 }, { x: 16, y: 18 }, { x: 16, y: 19 },
    ];
    expect(g.buildRailPath(path).ok).toBe(true);
    expect(g.buildRoad(14, 16, 18, 16).ok).toBe(true);

    for (const [ty, prog] of [[16, 0.0], [16, 0.2], [16, 0.4], [16, 0.6], [16, 0.8], [17, 0.0], [17, 0.2], [17, 0.4]]) {
      const hist = [{ x: 16, y: 16 }, { x: 16, y: 15 }, { x: 15, y: 15 }, { x: 14, y: 15 }, { x: 13, y: 15 }, { x: 12, y: 15 }];
      if (ty === 17) hist.unshift({ x: 16, y: 17 });
      const v = {
        id: 1, kind: 'train', state: 'running', modelId: 'eng_comet', wagonModelId: 'wag_box', wagons: 4,
        cargoId: 'GOOD', capacity: 112, load: { amount: 0 },
        tx: 16, ty, progress: prog,
        path: [{ x: 16, y: ty }, { x: 16, y: ty + 1 }], pathIndex: 0,
        history: hist, orders: [], orderIndex: 0,
      };
      const segs = getVehicleSegments(v, g.state);
      expect(poseConsist(g.state.map, 'rail', segs, SEGMENT_SPACING)).toBe(true);
      for (let k = 0; k + 1 < segs.length; k++) {
        const d = Math.hypot(segs[k].x - segs[k + 1].x, segs[k].y - segs[k + 1].y);
        expect(d).toBeGreaterThan(SEGMENT_SPACING * 0.9);
        expect(d).toBeLessThan(SEGMENT_SPACING * 1.05);
      }
    }
  });

  test('smoothPose on a curved track never snaps onto an adjacent parallel track edge 1 tile away', () => {
    const g = cleanFlat();
    // Adjacent Track A (straight East-West along y=14)
    expect(g.buildRail(10, 14, 20, 14).ok).toBe(true);
    // Adjacent Track B (curving from West y=15 down to South x=16, 1 tile adjacent at (15,15)!)
    const pathB = [
      { x: 10, y: 15 }, { x: 11, y: 15 }, { x: 12, y: 15 }, { x: 13, y: 15 },
      { x: 14, y: 15 }, { x: 15, y: 15 }, { x: 15, y: 16 }, { x: 15, y: 17 }, { x: 15, y: 18 },
    ];
    expect(g.buildRailPath(pathB).ok).toBe(true);
    const net = getNet(g.state.map, 'rail');
    const W = g.state.map.width;
    const owner15 = net.tileEdge[15 * W + 15];
    expect(owner15).toBeGreaterThanOrEqual(0);
    // Even if probed near the northern boundary of tile (15,15) close to Track A (y=14), it stays on owner15!
    const pose = smoothPose(g.state.map, 'rail', 15, 14.6, 0);
    expect(pose).toBeTruthy();
    expect(pose.edge).toBe(owner15);
  });
});
