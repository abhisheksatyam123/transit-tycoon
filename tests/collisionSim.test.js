import { describe, test, expect } from 'bun:test';
import { DEFAULT_SETTINGS } from '../js/simulation/settings.js';
import { SETTING_META } from '../js/ui/settingsGroups.js';
import { beginOccupancy } from '../js/simulation/blocking.js';
import {
  COLLISION_WRECK_TICKS_MAJOR,
  COLLISION_WRECK_TICKS_MINOR,
  checkRailCollision,
  checkRoadCollision,
  applyCollisionImpact,
  tickCrashedVehicle,
} from '../js/simulation/collisionSim.js';

const W = 12;

function makeState() {
  const tiles = [];
  for (let i = 0; i < W * W; i++) tiles.push({ height: 0 });
  for (let x = 0; x < W; x++) tiles[5 * W + x].road = 10;
  for (let y = 0; y < W; y++) tiles[y * W + 5].rail = 5;
  // Level crossing at (5, 5)
  tiles[5 * W + 5].road = 10;
  tiles[5 * W + 5].rail = 5;
  return {
    map: { width: W, height: W, tiles },
    settings: { realisticCollisions: true },
    vehicles: [],
  };
}

function makeCtx(state, realisticCollide = true) {
  const events = [];
  const ctx = {
    state,
    realisticCollide,
    occupancy: beginOccupancy(state),
    wrecked: [],
    emit: (name, payload) => events.push({ name, payload }),
  };
  return { ctx, events };
}

describe('collisionSim', () => {
  test('realisticCollisions defaults to false in DEFAULT_SETTINGS and is listed in vehicles group', () => {
    expect(DEFAULT_SETTINGS.realisticCollisions).toBe(false);
    const meta = SETTING_META.filter((m) => m.key === 'realisticCollisions');
    expect(meta.length).toBe(1);
    expect(meta[0].group).toBe('vehicles');
    expect(meta[0].type).toBe('check');
    expect(meta[0].label).toContain('Realistic rail & road collisions');
  });

  test('is a no-op when ctx.realisticCollide is false', () => {
    const state = makeState();
    const t1 = {
      id: 1, kind: 'train', ownerId: 1, state: 'running', speed: 0.25,
      tx: 5, ty: 4, path: [{ x: 5, y: 4 }, { x: 5, y: 5 }], pathIndex: 0,
    };
    const t2 = {
      id: 2, kind: 'train', ownerId: 2, state: 'running', speed: 0.25,
      tx: 5, ty: 5, path: [{ x: 5, y: 5 }, { x: 5, y: 4 }], pathIndex: 0,
    };
    state.vehicles = [t1, t2];
    const { ctx } = makeCtx(state, false);

    expect(checkRailCollision(ctx, t1, 5, 5)).toEqual({ hit: false, other: null, kind: null });
    expect(checkRoadCollision(ctx, t1, 5, 5)).toEqual({ hit: false, other: null, kind: null });
  });

  test('rail head-on and rival-owner collisions trigger crashed state, 192 wreckTicks, and major crash event', () => {
    const state = makeState();
    const playerTrain = {
      id: 10, kind: 'train', ownerId: 0, state: 'running', speed: 0.2,
      tx: 5, ty: 4, path: [{ x: 5, y: 4 }, { x: 5, y: 5 }], pathIndex: 0,
    };
    const rivalTrain = {
      id: 11, kind: 'train', ownerId: 2, state: 'running', speed: 0.18,
      tx: 5, ty: 5, path: [{ x: 5, y: 5 }, { x: 5, y: 4 }], pathIndex: 0,
    };
    state.vehicles = [playerTrain, rivalTrain];
    const { ctx, events } = makeCtx(state, true);

    const res = checkRailCollision(ctx, playerTrain, 5, 5);
    expect(res.hit).toBe(true);
    expect(res.other).toBe(rivalTrain);
    expect(res.kind).toBe('rail_head_on');

    applyCollisionImpact(ctx, playerTrain, res.other, 5, 5, res.kind);

    expect(playerTrain.state).toBe('crashed');
    expect(playerTrain.speed).toBe(0);
    expect(playerTrain.wrecked).toBe(false);
    expect(playerTrain.wreckTicks).toBe(COLLISION_WRECK_TICKS_MAJOR);
    expect(COLLISION_WRECK_TICKS_MAJOR).toBe(192);

    expect(rivalTrain.state).toBe('crashed');
    expect(rivalTrain.speed).toBe(0);
    expect(rivalTrain.wrecked).toBe(false);
    expect(rivalTrain.wreckTicks).toBe(192);

    expect(events.length).toBe(1);
    expect(events[0].name).toBe('crash');
    expect(events[0].payload).toEqual({
      x: 5,
      y: 5,
      victims: [10, 11],
      severity: 'major',
      kind: 'rail_head_on',
      impactSpeed: 0.38,
    });
  });

  test('rail rear-end and junction-crossing collisions are classified deterministically', () => {
    const state = makeState();
    const fastFollower = {
      id: 20, kind: 'train', ownerId: 0, state: 'running', speed: 0.22,
      tx: 5, ty: 3, path: [{ x: 5, y: 3 }, { x: 5, y: 4 }], pathIndex: 0,
    };
    const stoppedLeader = {
      id: 21, kind: 'train', ownerId: 0, state: 'running', speed: 0.02,
      tx: 5, ty: 4, path: [{ x: 5, y: 4 }, { x: 5, y: 5 }], pathIndex: 0,
    };
    state.vehicles = [fastFollower, stoppedLeader];
    const { ctx } = makeCtx(state, true);

    const rearEnd = checkRailCollision(ctx, fastFollower, 5, 4);
    expect(rearEnd.hit).toBe(true);
    expect(rearEnd.other).toBe(stoppedLeader);
    expect(rearEnd.kind).toBe('rail_rear_end');

    // Perpendicular crossing train on (5, 6)
    const crossingTrain = {
      id: 22, kind: 'train', ownerId: 1, state: 'running', speed: 0.15,
      tx: 5, ty: 6, path: [{ x: 5, y: 6 }, { x: 6, y: 6 }], pathIndex: 0,
    };
    const enteringTrain = {
      id: 23, kind: 'train', ownerId: 0, state: 'running', speed: 0.15,
      tx: 5, ty: 5, path: [{ x: 5, y: 5 }, { x: 5, y: 6 }], pathIndex: 0,
    };
    state.vehicles = [crossingTrain, enteringTrain];
    const { ctx: ctx2 } = makeCtx(state, true);
    const junc = checkRailCollision(ctx2, enteringTrain, 5, 6);
    expect(junc.hit).toBe(true);
    expect(junc.other).toBe(crossingTrain);
    expect(junc.kind).toBe('rail_junction');
  });

  test('minor road bump sets state broken (severity minor); high-speed overtaking road impact sets state crashed (severity major)', () => {
    const state = makeState();
    const slowBus = {
      id: 30, kind: 'road', ownerId: 0, state: 'running', speed: 0.06,
      tx: 2, ty: 5, path: [{ x: 2, y: 5 }, { x: 3, y: 5 }], pathIndex: 0,
    };
    const stoppedBus = {
      id: 31, kind: 'road', ownerId: 0, state: 'running', speed: 0.04,
      tx: 3, ty: 5, path: [{ x: 3, y: 5 }, { x: 4, y: 5 }], pathIndex: 0,
    };
    state.vehicles = [slowBus, stoppedBus];
    const { ctx, events } = makeCtx(state, true);

    const minorHit = checkRoadCollision(ctx, slowBus, 3, 5);
    expect(minorHit.hit).toBe(true);
    expect(minorHit.other).toBe(stoppedBus);
    expect(minorHit.kind).toBe('road_rear_end');

    applyCollisionImpact(ctx, slowBus, minorHit.other, 3, 5, minorHit.kind);
    expect(slowBus.state).toBe('broken');
    expect(slowBus.speed).toBe(0);
    expect(slowBus.wreckTicks).toBe(0);
    expect(slowBus.breakdownTicks).toBe(COLLISION_WRECK_TICKS_MINOR);
    expect(COLLISION_WRECK_TICKS_MINOR).toBe(48);
    expect(stoppedBus.state).toBe('running');
    expect(events[0].payload.severity).toBe('minor');

    // High-speed head-on road collision during overtaking
    const fastTruckA = {
      id: 32, kind: 'road', ownerId: 0, state: 'running', speed: 0.12, overtaking: true,
      tx: 6, ty: 5, path: [{ x: 6, y: 5 }, { x: 7, y: 5 }], pathIndex: 0,
    };
    const fastTruckB = {
      id: 33, kind: 'road', ownerId: 1, state: 'running', speed: 0.10,
      tx: 7, ty: 5, path: [{ x: 7, y: 5 }, { x: 6, y: 5 }], pathIndex: 0,
    };
    state.vehicles = [fastTruckA, fastTruckB];
    const { ctx: ctx2, events: events2 } = makeCtx(state, true);

    const majorHit = checkRoadCollision(ctx2, fastTruckA, 7, 5);
    expect(majorHit.hit).toBe(true);
    expect(majorHit.kind).toBe('road_head_on');

    applyCollisionImpact(ctx2, fastTruckA, majorHit.other, 7, 5, majorHit.kind);
    expect(fastTruckA.state).toBe('crashed');
    expect(fastTruckA.wrecked).toBe(false);
    expect(fastTruckA.wreckTicks).toBe(192);
    expect(fastTruckB.state).toBe('crashed');
    expect(fastTruckB.wrecked).toBe(false);
    expect(events2[0].payload.severity).toBe('major');
  });

  test('road vehicle hitting train on level crossing triggers road_crossing_train major crash', () => {
    const state = makeState();
    const roadVeh = {
      id: 40, kind: 'road', ownerId: 0, state: 'running', speed: 0.05,
      tx: 4, ty: 5, path: [{ x: 4, y: 5 }, { x: 5, y: 5 }], pathIndex: 0,
    };
    const trainVeh = {
      id: 41, kind: 'train', ownerId: 1, state: 'running', speed: 0.05,
      tx: 5, ty: 5, path: [{ x: 5, y: 5 }, { x: 5, y: 6 }], pathIndex: 0,
    };
    state.vehicles = [roadVeh, trainVeh];
    const { ctx, events } = makeCtx(state, true);

    const crossingHit = checkRoadCollision(ctx, roadVeh, 5, 5);
    expect(crossingHit.hit).toBe(true);
    expect(crossingHit.other).toBe(trainVeh);
    expect(crossingHit.kind).toBe('road_crossing_train');

    // Even at low speed, crossing impact with a train is always major
    applyCollisionImpact(ctx, roadVeh, crossingHit.other, 5, 5, crossingHit.kind);
    expect(roadVeh.state).toBe('crashed');
    expect(roadVeh.wrecked).toBe(false);
    expect(roadVeh.wreckTicks).toBe(192);
    expect(trainVeh.state).toBe('crashed');
    expect(events[0].payload.severity).toBe('major');
  });

  test('train entering level crossing occupied by road vehicle triggers rail_crossing_road major crash', () => {
    const state = makeState();
    const trainVeh = {
      id: 42, kind: 'train', ownerId: 0, state: 'running', speed: 0.2,
      tx: 5, ty: 4, path: [{ x: 5, y: 4 }, { x: 5, y: 5 }], pathIndex: 0,
    };
    const roadVeh = {
      id: 43, kind: 'road', ownerId: 1, state: 'running', speed: 0.04,
      tx: 5, ty: 5, path: [{ x: 5, y: 5 }, { x: 6, y: 5 }], pathIndex: 0,
    };
    state.vehicles = [trainVeh, roadVeh];
    const { ctx, events } = makeCtx(state, true);

    const crossingHit = checkRailCollision(ctx, trainVeh, 5, 5);
    expect(crossingHit.hit).toBe(true);
    expect(crossingHit.other).toBe(roadVeh);
    expect(crossingHit.kind).toBe('rail_crossing_road');

    applyCollisionImpact(ctx, trainVeh, crossingHit.other, 5, 5, crossingHit.kind);
    expect(trainVeh.state).toBe('crashed');
    expect(trainVeh.wrecked).toBe(false);
    expect(trainVeh.wreckTicks).toBe(COLLISION_WRECK_TICKS_MAJOR);
    expect(roadVeh.state).toBe('crashed');
    expect(roadVeh.wrecked).toBe(false);
    expect(events[0].payload.severity).toBe('major');
    expect(events[0].payload.kind).toBe('rail_crossing_road');
  });

  test('2-way oncoming road traffic and multi-lane parallel road traffic do not trigger false collisions', () => {
    const state = makeState();
    // 2-way oncoming vehicles on default 2-lane road at (7, 5)
    const oncomingA = {
      id: 60, kind: 'road', ownerId: 0, state: 'running', speed: 0.12,
      tx: 6, ty: 5, path: [{ x: 6, y: 5 }, { x: 7, y: 5 }], pathIndex: 0,
    };
    const oncomingB = {
      id: 61, kind: 'road', ownerId: 1, state: 'running', speed: 0.12,
      tx: 7, ty: 5, path: [{ x: 7, y: 5 }, { x: 6, y: 5 }], pathIndex: 0,
    };
    state.vehicles = [oncomingA, oncomingB];
    const { ctx } = makeCtx(state, true);

    expect(checkRoadCollision(ctx, oncomingA, 7, 5)).toEqual({ hit: false, other: null, kind: null });

    // Multi-lane parallel road traffic in distinct lanes (o.lane !== v.lane)
    state.map.tiles[5 * W + 3].lanes = 4;
    const lane0Bus = {
      id: 62, kind: 'road', ownerId: 0, state: 'running', speed: 0.12, lane: 0,
      tx: 2, ty: 5, path: [{ x: 2, y: 5 }, { x: 3, y: 5 }], pathIndex: 0,
    };
    const lane1Bus = {
      id: 63, kind: 'road', ownerId: 1, state: 'running', speed: 0.10, lane: 1,
      tx: 3, ty: 5, path: [{ x: 3, y: 5 }, { x: 4, y: 5 }], pathIndex: 0,
    };
    state.vehicles = [lane0Bus, lane1Bus];
    const { ctx: ctx2 } = makeCtx(state, true);

    expect(checkRoadCollision(ctx2, lane0Bus, 3, 5)).toEqual({ hit: false, other: null, kind: null });
  });

  test('tickCrashedVehicle counts down wreckTicks and queues v into ctx.wrecked on expiry', () => {
    const ctx = {};
    const v = { id: 50, state: 'crashed', wrecked: false, wreckTicks: 3 };

    expect(tickCrashedVehicle(ctx, v)).toBe(false);
    expect(v.wreckTicks).toBe(2);
    expect(v.wrecked).toBe(false);
    expect(ctx.wrecked).toBeUndefined();

    expect(tickCrashedVehicle(ctx, v)).toBe(false);
    expect(v.wreckTicks).toBe(1);
    expect(v.wrecked).toBe(false);
    expect(ctx.wrecked).toBeUndefined();

    expect(tickCrashedVehicle(ctx, v)).toBe(true);
    expect(v.wreckTicks).toBe(0);
    expect(v.wrecked).toBe(true);
    expect(ctx.wrecked).toEqual([v]);
  });
});
