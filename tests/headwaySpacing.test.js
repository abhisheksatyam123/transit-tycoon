/**
 * Round 20 Track 3 tests: Metro & Bus Auto-Headway Spacing.
 */
import { test, expect, describe } from 'bun:test';
import {
  BUNCHING_THRESHOLD,
  MAX_HEADWAY_HOLD_TICKS,
  groupLineVehicles,
  computeLineHeadway,
  autoSpaceLine,
  getAllLineHeadways,
} from '../js/simulation/headwaySpacing.js';

function makeStation(id, name, x, y) {
  return { id, name, x, y, tiles: [{ x, y }] };
}

function makeVehicle({
  id,
  kind = 'road',
  roadType = 'bus',
  state = 'running',
  tx = 0,
  ty = 0,
  orders = [],
  orderIndex = 0,
  groupId = undefined,
  maxSpeed = 0.25,
  waitTicks = 0,
}) {
  const v = {
    id,
    name: `Vehicle ${id}`,
    kind,
    roadType,
    state,
    tx,
    ty,
    orders,
    orderIndex,
    maxSpeed,
    waitTicks,
    lostSince: null,
  };
  if (groupId !== undefined) v.groupId = groupId;
  return v;
}

function makeSquareLoopState() {
  // 4-station square loop: each leg is 10 tiles, total loop = 40 tiles.
  const stations = [
    makeStation(1, 'North', 0, 0),
    makeStation(2, 'East', 10, 0),
    makeStation(3, 'South', 10, 10),
    makeStation(4, 'West', 0, 10),
  ];
  const orders = [
    { stationId: 1 },
    { stationId: 2 },
    { stationId: 3 },
    { stationId: 4 },
  ];
  return {
    tick: 100,
    stations,
    vehicles: [],
    company: {
      groups: [
        { id: 10, name: 'Ring Metro Line' },
        { id: 20, name: 'Downtown Bus Loop' },
      ],
    },
    _orders: orders,
  };
}

describe('groupLineVehicles', () => {
  test('groups active transit vehicles by groupId or shared order signature and excludes depot/non-transit', () => {
    const s = makeSquareLoopState();
    const orders = s._orders;

    const bus1 = makeVehicle({ id: 1, kind: 'road', roadType: 'bus', orders, tx: 0, ty: 0, orderIndex: 1 });
    const bus2 = makeVehicle({ id: 2, kind: 'road', roadType: 'bus', orders, tx: 10, ty: 0, orderIndex: 2 });
    const depotBus = makeVehicle({ id: 3, kind: 'road', roadType: 'bus', state: 'depot', orders, tx: 0, ty: 0 });
    const metro1 = makeVehicle({ id: 4, kind: 'metro', roadType: null, groupId: 10, orders, tx: 10, ty: 10, orderIndex: 3 });
    const metro2 = makeVehicle({ id: 5, kind: 'train', roadType: null, groupId: 10, orders, tx: 0, ty: 10, orderIndex: 0 });
    const truck = makeVehicle({ id: 6, kind: 'road', roadType: 'truck', orders, tx: 5, ty: 0, orderIndex: 1 });
    const singleStopBus = makeVehicle({ id: 7, kind: 'bus', roadType: 'bus', orders: [{ stationId: 1 }], tx: 0, ty: 0 });

    s.vehicles = [bus2, depotBus, metro2, truck, singleStopBus, bus1, metro1];

    const groups = groupLineVehicles(s);
    expect(Object.keys(groups)).toEqual(['group:10', 'orders:1,2,3,4']);
    expect(groups['group:10'].map((v) => v.id)).toEqual([4, 5]);
    expect(groups['orders:1,2,3,4'].map((v) => v.id)).toEqual([1, 2]);
  });
});

describe('computeLineHeadway', () => {
  test('detects evenly spaced buses as not bunched', () => {
    const s = makeSquareLoopState();
    const orders = s._orders;

    // 4 buses placed evenly at each of the 4 stations (gaps = 0.25 each)
    const buses = [
      makeVehicle({ id: 1, kind: 'bus', orders, orderIndex: 1, tx: 0, ty: 0 }),   // at S1 heading to S2 -> 0.25
      makeVehicle({ id: 2, kind: 'bus', orders, orderIndex: 2, tx: 10, ty: 0 }),  // at S2 heading to S3 -> 0.50
      makeVehicle({ id: 3, kind: 'bus', orders, orderIndex: 3, tx: 10, ty: 10 }), // at S3 heading to S4 -> 0.75
      makeVehicle({ id: 4, kind: 'bus', orders, orderIndex: 0, tx: 0, ty: 10 }),  // at S4 heading to S1 -> 0.00
    ];

    const hw = computeLineHeadway(s, buses);
    expect(hw.count).toBe(4);
    expect(hw.avgGap).toBeCloseTo(0.25, 6);
    expect(hw.minGap).toBeCloseTo(0.25, 6);
    expect(hw.maxGap).toBeCloseTo(0.25, 6);
    expect(hw.bunchingRatio).toBeCloseTo(0, 6);
    expect(hw.bunched).toBe(false);
  });

  test('detects bunched metro trains with bunchingRatio > 0.45', () => {
    const s = makeSquareLoopState();
    const orders = s._orders;

    // 3 metro trains bunched near S1 -> S2 leg
    const metros = [
      makeVehicle({ id: 11, kind: 'metro', roadType: null, orders, orderIndex: 1, tx: 0, ty: 0 }),
      makeVehicle({ id: 12, kind: 'metro', roadType: null, orders, orderIndex: 1, tx: 1, ty: 0 }),
      makeVehicle({ id: 13, kind: 'metro', roadType: null, orders, orderIndex: 1, tx: 2, ty: 0 }),
    ];

    const hw = computeLineHeadway(s, metros);
    expect(hw.count).toBe(3);
    expect(hw.avgGap).toBeCloseTo(1 / 3, 6);
    expect(hw.minGap).toBeCloseTo(1 / 40, 6);
    expect(hw.bunchingRatio).toBeGreaterThan(BUNCHING_THRESHOLD);
    expect(hw.bunched).toBe(true);
  });
});

describe('autoSpaceLine', () => {
  test('assigns graduated, capped spacing holds deterministically without teleporting or losing vehicles', () => {
    const s = makeSquareLoopState();
    const orders = s._orders;

    // 3 bunched buses on the same leg: id 103 is leading at (2,0), 102 at (1,0), 101 at (0,0)
    const v1 = makeVehicle({ id: 101, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 0, ty: 0, maxSpeed: 0.25 });
    const v2 = makeVehicle({ id: 102, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 1, ty: 0, maxSpeed: 0.25 });
    const v3 = makeVehicle({ id: 103, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 2, ty: 0, maxSpeed: 0.25 });
    s.vehicles = [v1, v2, v3];

    const snapshotBefore = s.vehicles.map((v) => ({
      id: v.id, tx: v.tx, ty: v.ty, orderIndex: v.orderIndex, state: v.state,
    }));

    const res = autoSpaceLine(s, 'group:20');
    expect(res.ok).toBe(true);
    expect(res.spaced).toBe(2);
    expect(res.targetGapTicks).toBeGreaterThan(0);
    expect(res.targetGapTicks).toBeLessThanOrEqual(MAX_HEADWAY_HOLD_TICKS);
    expect(res.vehicleIds).toEqual([101, 102, 103]);
    expect(res.before.bunched).toBe(true);
    expect(res.after.bunchingRatio).toBeLessThan(res.before.bunchingRatio);

    // Lead vehicle (v3) has no hold; trailing vehicles receive graduated holds capped <= 60
    expect(v3.headwayHoldTicks || 0).toBe(0);
    expect(v2.headwayHoldTicks).toBeGreaterThan(0);
    expect(v1.headwayHoldTicks).toBeGreaterThan(v2.headwayHoldTicks);
    expect(v1.headwayHoldTicks).toBeLessThanOrEqual(MAX_HEADWAY_HOLD_TICKS);
    expect(v1.waitTicks).toBe(v1.headwayHoldTicks);
    expect(v2.waitTicks).toBe(v2.headwayHoldTicks);

    // Zero vehicles lost or teleported
    expect(s.vehicles.length).toBe(3);
    for (let i = 0; i < s.vehicles.length; i++) {
      const v = s.vehicles[i];
      const orig = snapshotBefore[i];
      expect(v.tx).toBe(orig.tx);
      expect(v.ty).toBe(orig.ty);
      expect(v.orderIndex).toBe(orig.orderIndex);
      expect(v.state).toBe(orig.state);
      expect(v.state).not.toBe('lost');
      expect(v.lostSince).toBeNull();
    }

    // Determinism: identical initial state produces identical result
    const s2 = makeSquareLoopState();
    s2.vehicles = [
      makeVehicle({ id: 101, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 0, ty: 0, maxSpeed: 0.25 }),
      makeVehicle({ id: 102, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 1, ty: 0, maxSpeed: 0.25 }),
      makeVehicle({ id: 103, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 2, ty: 0, maxSpeed: 0.25 }),
    ];
    const res2 = autoSpaceLine(s2, 'group:20');
    expect(res2).toEqual(res);
    expect(s2.vehicles.map((v) => v.headwayHoldTicks || 0)).toEqual(s.vehicles.map((v) => v.headwayHoldTicks || 0));
  });

  test('does not assign holds when line is already evenly spaced', () => {
    const s = makeSquareLoopState();
    const orders = s._orders;
    const v1 = makeVehicle({ id: 1, kind: 'bus', orders, orderIndex: 1, tx: 0, ty: 0 });
    const v2 = makeVehicle({ id: 2, kind: 'bus', orders, orderIndex: 3, tx: 10, ty: 10 });
    s.vehicles = [v1, v2];

    const res = autoSpaceLine(s, [1, 2]);
    expect(res.ok).toBe(true);
    expect(res.spaced).toBe(0);
    expect(res.before.bunched).toBe(false);
    expect(v1.waitTicks).toBe(0);
    expect(v2.waitTicks).toBe(0);
  });
});

describe('getAllLineHeadways', () => {
  test('sorts bunched lines first deterministically', () => {
    const s = makeSquareLoopState();
    const orders = s._orders;

    // Evenly spaced line (group 10: Ring Metro Line)
    const m1 = makeVehicle({ id: 1, kind: 'metro', roadType: null, groupId: 10, orders, orderIndex: 1, tx: 0, ty: 0 });
    const m2 = makeVehicle({ id: 2, kind: 'metro', roadType: null, groupId: 10, orders, orderIndex: 3, tx: 10, ty: 10 });

    // Bunched line (group 20: Downtown Bus Loop)
    const b1 = makeVehicle({ id: 3, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 0, ty: 0 });
    const b2 = makeVehicle({ id: 4, kind: 'road', roadType: 'bus', groupId: 20, orders, orderIndex: 1, tx: 1, ty: 0 });

    // Even more severely bunched ungrouped tram line (two trams at exact same tile)
    const t1 = makeVehicle({ id: 5, kind: 'tram', roadType: 'tram', orders, orderIndex: 2, tx: 10, ty: 0 });
    const t2 = makeVehicle({ id: 6, kind: 'tram', roadType: 'tram', orders, orderIndex: 2, tx: 10, ty: 0 });

    s.vehicles = [m1, m2, b1, b2, t1, t2];

    const summary = getAllLineHeadways(s);
    expect(summary.length).toBe(3);

    // Bunched lines come first, ordered by highest bunchingRatio
    expect(summary[0].bunched).toBe(true);
    expect(summary[0].kind).toBe('tram');
    expect(summary[0].lineKey).toBe('orders:1,2,3,4');
    expect(summary[0].bunchingRatio).toBeCloseTo(1, 6);
    expect(summary[0].vehicleIds).toEqual([5, 6]);

    expect(summary[1].bunched).toBe(true);
    expect(summary[1].kind).toBe('bus');
    expect(summary[1].lineKey).toBe('group:20');
    expect(summary[1].label).toBe('Downtown Bus Loop');
    expect(summary[1].vehicleIds).toEqual([3, 4]);

    // Evenly spaced line comes last
    expect(summary[2].bunched).toBe(false);
    expect(summary[2].kind).toBe('metro');
    expect(summary[2].lineKey).toBe('group:10');
    expect(summary[2].label).toBe('Ring Metro Line');
    expect(summary[2].vehicleIds).toEqual([1, 2]);
  });
});
