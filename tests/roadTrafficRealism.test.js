/**
 * Realistic road traffic behavior tests:
 *  - Render-only smooth lateral lane-change easing & teleport reset (objects.js)
 *  - Articulated road vehicle arc-length curve spacing (pose.js + objects.js)
 *  - Multi-lane preference & anti-elephant-race lane discipline (blocking.js)
 *  - Smooth longitudinal car-following speed matching & headway (movement.js)
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { routeFor } from '../js/simulation/shapes.js';
import { roadSideSign, roadLaneOffset } from '../js/config/roadSide.js';
import { resolveRoadSegmentPose, resetRoadPoseCache } from '../js/renderer/layers/objects.js';
import { poseConsist } from '../js/renderer/net/pose.js';
import { preferredRoadLane, scanTileOccupancy, beginOccupancy, releaseOccupancy } from '../js/simulation/blocking.js';
import { articParts } from '../js/simulation/articulated.js';

describe('road traffic realism', () => {
  test('smooth lateral lane-change interpolation eases over ~12-16 frames and resets on teleport', () => {
    const g = flatGame(101);
    const map = g.state.map;
    expect(g.buildRoad(10, 20, 30, 20, { roadType: 'highway' }).ok).toBe(true);
    roadSideSign.value = 1;
    resetRoadPoseCache(map);

    const tile = g.tile(15, 20);
    const k0 = roadLaneOffset(tile, { laneSlot: 0, sideSign: 1 });
    const k1 = roadLaneOffset(tile, { laneSlot: 1, sideSign: 1 });
    expect(Math.abs(k1 - k0)).toBeGreaterThan(0.08);

    // Frame 0: establish vehicle in lane 0
    const v = {
      id: 77, kind: 'road', roadType: 'bus', state: 'running',
      tx: 15, ty: 20, speed: 0.07, maxSpeed: 0.08, lane: 0,
      path: [{ x: 15, y: 20 }, { x: 16, y: 20 }, { x: 17, y: 20 }], pathIndex: 0, progress: 0.1,
      history: [{ x: 15, y: 20 }, { x: 14, y: 20 }],
    };
    const s0 = resolveRoadSegmentPose(map, { x: 15.1, y: 20, dir: 2, part: 'bus', _info: v });
    expect(s0._ry).toBeCloseTo(20 + k0, 4);

    // Switch simulation lane to 1; lateral position must glide smoothly instead of snapping
    v.lane = 1;
    const ys = [];
    for (let f = 1; f <= 24; f++) {
      const x = 15.1 + f * 0.04;
      const seg = resolveRoadSegmentPose(map, { x, y: 20, dir: 2, part: 'bus', _info: v });
      ys.push(seg._ry - 20);
    }
    // Frame 1 should move only ~18% of the gap, nowhere near instant snap
    const firstStepFrac = (ys[0] - k0) / (k1 - k0);
    expect(firstStepFrac).toBeGreaterThan(0.10);
    expect(firstStepFrac).toBeLessThan(0.30);
    // Monotonically approaching k1
    for (let i = 1; i < ys.length; i++) {
      expect(Math.abs(ys[i] - k1)).toBeLessThanOrEqual(Math.abs(ys[i - 1] - k1) + 1e-6);
    }
    // Settled cleanly into lane 1 by frame 16-24
    expect(Math.abs(ys[15] - k1)).toBeLessThan(0.015);
    expect(Math.abs(ys[23] - k1)).toBeLessThan(0.005);

    // Teleport > 1.5 tiles away back in lane 0: must snap immediately
    v.lane = 0;
    const sTele = resolveRoadSegmentPose(map, { x: 25.0, y: 20, dir: 2, part: 'bus', _info: v });
    expect(sTele._ry).toBeCloseTo(20 + k0, 4);
  });

  test('articulated bus halves keep clean spacing along a curved 4-lane highway', () => {
    const g = flatGame(102);
    const map = g.state.map;
    for (const t of map.tiles) { t.terrain = 'grass'; t.height = 0; }
    const r = routeFor('curve', 10, 10, 18, 16);
    expect(g.buildRoadPath(r.path, { shape: r.geom, roadType: 'highway' }).ok).toBe(true);
    roadSideSign.value = 1;
    resetRoadPoseCache(map);

    const mid = Math.floor(r.path.length / 2);
    const v = {
      id: 88, kind: 'road', roadType: 'bus', modelId: 'bus_artic', state: 'running',
      tx: r.path[mid].x, ty: r.path[mid].y, lane: 0, speed: 0.06, maxSpeed: 0.07,
      path: r.path, pathIndex: mid, progress: 0.4,
      history: [r.path[mid], r.path[mid - 1], r.path[mid - 2], r.path[mid - 3]],
      capacity: 60, load: { amount: 0 },
    };
    const segs = g.getVehicleSegments(v);
    expect(segs.length).toBe(2);
    const ap = articParts(v);
    const spacings = ap.map((_, k) => (k === 0 ? 0 : (ap[k - 1].length + ap[k].length) / 2));
    expect(poseConsist(map, 'road', segs, spacings)).toBe(true);
    for (const s of segs) {
      s._info = v;
      resolveRoadSegmentPose(map, s);
    }
    const sep = Math.hypot(segs[0]._rx - segs[1]._rx, segs[0]._ry - segs[1]._ry);
    // Nominal part spacing is 0.24; must not telescope below 0.19 on the curve
    expect(sep).toBeGreaterThan(0.19);
    expect(sep).toBeLessThan(0.30);
  });

  test('multi-lane discipline: heavy/slower vehicles prefer lane 0, fast vehicles prefer lane 1, identical cruisers avoid elephant races', () => {
    const g = flatGame(103);
    expect(g.buildRoad(5, 20, 20, 20, { roadType: 'highway' }).ok).toBe(true);

    const slowBus1 = {
      id: 1, kind: 'road', roadType: 'bus', modelId: 'bus_city', state: 'running',
      tx: 11, ty: 20, lane: 0, speed: 0.064, maxSpeed: 0.064, progress: 0.2,
      path: [{ x: 10, y: 20 }, { x: 11, y: 20 }, { x: 12, y: 20 }, { x: 13, y: 20 }],
      pathIndex: 1, history: [{ x: 11, y: 20 }, { x: 10, y: 20 }],
    };
    const slowBus2 = {
      id: 2, kind: 'road', roadType: 'bus', modelId: 'bus_city', state: 'running',
      tx: 10, ty: 20, lane: 0, speed: 0.064, maxSpeed: 0.064, progress: 0.1,
      path: [{ x: 9, y: 20 }, { x: 10, y: 20 }, { x: 11, y: 20 }, { x: 12, y: 20 }],
      pathIndex: 1, history: [{ x: 10, y: 20 }, { x: 9, y: 20 }],
    };
    const fastCoach = {
      id: 3, kind: 'road', roadType: 'bus', modelId: 'bus_modern', state: 'running',
      tx: 9, ty: 20, speed: 0.12, maxSpeed: 0.128, progress: 0.1,
      path: [{ x: 8, y: 20 }, { x: 9, y: 20 }, { x: 10, y: 20 }, { x: 11, y: 20 }],
      pathIndex: 1, history: [{ x: 9, y: 20 }, { x: 8, y: 20 }],
    };
    const articBus = {
      id: 4, kind: 'road', roadType: 'bus', modelId: 'bus_artic', state: 'running',
      maxSpeed: 0.11, // even if fast, articulated vehicles prefer outer lane 0
    };

    expect(preferredRoadLane(slowBus1, 2)).toBe(0);
    expect(preferredRoadLane(fastCoach, 2)).toBe(1);
    expect(preferredRoadLane(articBus, 2)).toBe(0);

    g.state.vehicles.push(slowBus1, slowBus2, fastCoach);
    const occ = beginOccupancy(g.state);
    const ctx = { state: g.state, occupancy: occ };
    try {
      // Identical cruising slowBus2 behind moving slowBus1 stays in lane 0 (blocked -> smooth follow, no elephant race)
      const scanSame = scanTileOccupancy(ctx, slowBus2, 'road', 11, 20, 2, 2);
      expect(scanSame.blocker).toBe(slowBus1);
      expect(scanSame.freeLane).toBe(0);

      // Fast coach prefers lane 1 and passes slowBus1 cleanly without being blocked
      const scanFast = scanTileOccupancy(ctx, fastCoach, 'road', 11, 20, 2, 2);
      expect(scanFast.blocker).toBeNull();
      expect(scanFast.freeLane).toBe(1);

      // If slowBus1 stops, slowBus2 is allowed to shift into lane 1 to pass the stopped vehicle
      slowBus1.speed = 0;
      const scanStopped = scanTileOccupancy(ctx, slowBus2, 'road', 11, 20, 2, 2);
      expect(scanStopped.blocker).toBeNull();
      expect(scanStopped.freeLane).toBe(1);

      // Once slowBus2 is in lane 1 and lane 0 on an empty tile ahead is clear, it returns to lane 0
      slowBus2.lane = 1;
      const scanClear = scanTileOccupancy(ctx, slowBus2, 'road', 15, 20, 2, 2);
      expect(scanClear.blocker).toBeNull();
      expect(scanClear.freeLane).toBe(0);
    } finally {
      releaseOccupancy(occ);
    }
  });

  test('smooth longitudinal car-following matches leader speed and prevents nose clipping', () => {
    const g = flatGame(104);
    expect(g.buildRoad(5, 20, 28, 20).ok).toBe(true);
    const path = [];
    for (let x = 6; x <= 26; x++) path.push({ x, y: 20 });

    const leader = {
      id: 10, kind: 'road', roadType: 'truck', modelId: 'trk_bulk', state: 'running', ownerId: null,
      tx: 11, ty: 20, path, pathIndex: 5, progress: 0.35, speed: 0.055, maxSpeed: 0.055,
      history: [{ x: 11, y: 20 }, { x: 10, y: 20 }], orders: [], orderIndex: 0, capacity: 20, load: { amount: 0 },
    };
    const follower = {
      id: 11, kind: 'road', roadType: 'bus', modelId: 'bus_modern', state: 'running', ownerId: null,
      tx: 9, ty: 20, path, pathIndex: 3, progress: 0.15, speed: 0.12, maxSpeed: 0.128,
      history: [{ x: 9, y: 20 }, { x: 8, y: 20 }], orders: [], orderIndex: 0, capacity: 45, load: { amount: 0 },
    };
    g.state.vehicles.push(leader, follower);

    let sawSmoothSlowdown = false;
    let minGap = Infinity;
    for (let t = 0; t < 40; t++) {
      g.step();
      const leadPos = leader.pathIndex + leader.progress;
      const follPos = follower.pathIndex + follower.progress;
      const gap = leadPos - follPos;
      if (gap < minGap) minGap = gap;
      // Follower should decelerate smoothly below its cruise speed while still moving (not just 0.12 -> 0)
      if (follower.speed > 0.02 && follower.speed < 0.10) sawSmoothSlowdown = true;
    }
    expect(sawSmoothSlowdown).toBe(true);
    expect(minGap).toBeGreaterThan(0.5);
  });
});
