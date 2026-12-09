/**
 * Wave 22: Signal Reservations, Pathfinder, Train Physics & Track Rules.
 * Covers: signalAspect (block/oneway/pre/path + stale resv + long mainline),
 * platform reservation & multi-platform tryFreeBay, reservation cleanup on vehicle/tile mutations,
 * pathfinder WRONG_WAY_SIGNAL turn preservation, routeCache signal direction invalidation,
 * linkOk electric/trk checks, bridge speed cap on current+next tile, flat viaduct gradeMph,
 * modern electric/maglev vehicle flags, and maglev linear-motor acceleration.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame, coalLine } from './helpers.js';
import { Game } from '../js/simulation/game.js';
import { clearArea } from '../js/simulation/map.js';
import {
  signalAspect,
  reserveAhead,
  clearVehicleReservations,
  clearTileReservation,
  cycleSignalType,
  flipSignal,
} from '../js/simulation/pathSignals.js';
import { removeSignal, convertSignal } from '../js/simulation/signals.js';
import { findPath } from '../js/simulation/pathfinder.js';
import { setCachedRoute, getCachedRoute, routeCacheKey } from '../js/simulation/routeCache.js';
import { enterDepot, turnAround } from '../js/simulation/movement.js';
import { gradeMph, KMH_TO_TILES_PER_TICK } from '../js/simulation/loco/vehicleMotion.js';
import { consistMotion, realisticTrainSpeedStep } from '../js/simulation/loco/trainRealistic.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { beginOccupancy, releaseOccupancy } from '../js/simulation/blocking.js';

const N = 1, E = 2, S = 4, W = 8;

function makeTrain(id, x, y, extra = {}) {
  return {
    id,
    kind: 'train',
    modelId: 'eng_puffer',
    state: 'running',
    tx: x,
    ty: y,
    history: [{ x, y }],
    path: [{ x, y }],
    pathIndex: 0,
    progress: 0,
    speed: 0,
    maxSpeed: 64 * KMH_TO_TILES_PER_TICK,
    wagons: 1,
    capacity: 30,
    cargoId: 'COAL',
    load: { cargoId: 'COAL', amount: 0 },
    loadingTicks: 0,
    orders: [],
    orderIndex: 0,
    flipped: false,
    goingToDepot: null,
    depotId: null,
    atStationId: null,
    reliability: 1,
    baseReliability: 1,
    breakdownTicks: 0,
    name: `T${id}`,
    ...extra,
  };
}

describe('signalAspect (block, oneway, pre-signals, path signals)', () => {
  test('two-way block signal reflects adjacent guarded block occupancy', () => {
    const g = flatGame(101);
    expect(g.buildRail(10, 24, 30, 24).ok).toBe(true);
    expect(g.buildSignal(20, 24, { type: 'block' }).ok).toBe(true);
    expect(signalAspect(g.state, 20, 24)).toBe('green');

    const t1 = makeTrain(501, 25, 24);
    g.state.vehicles.push(t1);
    expect(signalAspect(g.state, 20, 24)).toBe('red');

    // Train in depot is not occupying track
    t1.state = 'depot';
    expect(signalAspect(g.state, 20, 24)).toBe('green');
  });

  test('one-way signal only checks the guarded block in its pass direction', () => {
    const g = flatGame(102);
    expect(g.buildRail(10, 24, 30, 24).ok).toBe(true);
    expect(g.buildSignal(20, 24, { type: 'oneway', dir: E }).ok).toBe(true);
    expect(signalAspect(g.state, 20, 24)).toBe('green');

    // Train behind signal (west of x=20) does not turn eastbound oneway signal red
    const behind = makeTrain(502, 15, 24);
    g.state.vehicles.push(behind);
    expect(signalAspect(g.state, 20, 24)).toBe('green');

    // Train ahead of signal (east of x=20) turns it red
    const ahead = makeTrain(503, 25, 24);
    g.state.vehicles.push(ahead);
    expect(signalAspect(g.state, 20, 24)).toBe('red');
  });

  test('entry/combo pre-signals return green, amber (partial clearance), and red', () => {
    const g = flatGame(103);
    // Mainline (10..20, 24) splits into two branches at x=20: north (20..30, 23) and south (20..30, 25)
    expect(g.buildRail(10, 24, 20, 24).ok).toBe(true);
    expect(g.buildRail(20, 24, 20, 23).ok).toBe(true);
    expect(g.buildRail(20, 23, 30, 23).ok).toBe(true);
    expect(g.buildRail(20, 24, 20, 25).ok).toBe(true);
    expect(g.buildRail(20, 25, 30, 25).ok).toBe(true);

    expect(g.buildSignal(14, 24, { type: 'entry', dir: E }).ok).toBe(true);
    expect(g.buildSignal(18, 24, { type: 'combo', dir: E }).ok).toBe(true);
    expect(g.buildSignal(23, 23, { type: 'exit', dir: E }).ok).toBe(true);
    expect(g.buildSignal(23, 25, { type: 'exit', dir: E }).ok).toBe(true);

    expect(signalAspect(g.state, 18, 24)).toBe('green');
    expect(signalAspect(g.state, 14, 24)).toBe('green');

    // Occupy north branch beyond exit signal -> partial clearance => combo is amber
    const tNorth = makeTrain(601, 26, 23);
    g.state.vehicles.push(tNorth);
    expect(signalAspect(g.state, 23, 23)).toBe('red');
    expect(signalAspect(g.state, 23, 25)).toBe('green');
    expect(signalAspect(g.state, 18, 24)).toBe('amber');
    expect(signalAspect(g.state, 14, 24)).toBe('green');

    // Occupy south branch too -> no free exits => combo & entry are red
    const tSouth = makeTrain(602, 26, 25);
    g.state.vehicles.push(tSouth);
    expect(signalAspect(g.state, 18, 24)).toBe('red');
    expect(signalAspect(g.state, 14, 24)).toBe('red');
  });

  test('path signal evaluates live state.resv, ignores stale/dead vehicles, and shows amber for short occupied block ahead', () => {
    const g = flatGame(104);
    expect(g.buildRail(10, 24, 35, 24).ok).toBe(true);
    expect(g.buildSignal(18, 24, { type: 'path', dir: E }).ok).toBe(true);
    expect(g.buildSignal(22, 24, { type: 'oneway', dir: E }).ok).toBe(true);
    const Wmap = g.state.map.width;
    const sigK = 24 * Wmap + 18;

    expect(signalAspect(g.state, 18, 24)).toBe('green');

    // Stale reservation from dead vehicle id 99999 must be ignored
    g.state.resv = { [sigK]: 99999 };
    expect(signalAspect(g.state, 18, 24)).toBe('green');

    // Live vehicle reservation on the path signal tile -> red
    const live = makeTrain(701, 15, 24);
    g.state.vehicles.push(live);
    g.state.resv = { [sigK]: live.id };
    expect(signalAspect(g.state, 18, 24)).toBe('red');

    // Clear reservation; place train beyond next signal (short 3-tile block 19..21) -> amber caution
    delete g.state.resv;
    const ahead = makeTrain(702, 26, 24);
    g.state.vehicles.push(ahead);
    expect(signalAspect(g.state, 22, 24)).toBe('red');
    expect(signalAspect(g.state, 18, 24)).toBe('amber');
  });

  test('regionBeyond does not truncate long mainlines beyond 96 tiles', () => {
    const g = Game.create({ seed: 105, width: 160, height: 48 });
    clearArea(g.state, 5, 20, 150, 28, 'grass');
    for (let y = 20; y <= 28; y++) for (let x = 5; x <= 150; x++) {
      const t = g.state.map.tiles[y * g.state.map.width + x];
      t.height = 1; t.rail = 0; t.road = 0; t.building = null; t.owner = null;
    }
    g.state.company.money = 1_000_000;
    expect(g.buildRail(10, 24, 145, 24).ok).toBe(true);
    expect(g.buildSignal(15, 24, { type: 'exit', dir: E }).ok).toBe(true);
    expect(signalAspect(g.state, 15, 24)).toBe('green');

    // Place a train 115 tiles past the signal (> old MAX_REGION = 96)
    const farTrain = makeTrain(750, 130, 24);
    g.state.vehicles.push(farTrain);
    expect(signalAspect(g.state, 15, 24)).toBe('red');
  });
});

describe('platform reservation & multi-platform tryFreeBay', () => {
  test('reserveAhead reserves through contiguous target station platform tiles and prevents head-on conflict', () => {
    const g = flatGame(106);
    const L = coalLine(g); // station b is at (40..42, 24), track 13..39
    expect(g.buildRail(43, 24, 52, 24).ok).toBe(true);
    expect(g.buildSignal(38, 24, { type: 'path', dir: E }).ok).toBe(true);
    expect(g.buildSignal(44, 24, { type: 'path', dir: W }).ok).toBe(true);

    const Wmap = g.state.map.width;
    const tWest = makeTrain(801, 37, 24, {
      orders: [{ stationId: L.b.id, full: false }],
      path: [
        { x: 37, y: 24 }, { x: 38, y: 24 }, { x: 39, y: 24 },
        { x: 40, y: 24 }, { x: 41, y: 24 }, { x: 42, y: 24 },
      ],
      pathIndex: 0,
    });
    const tEast = makeTrain(802, 45, 24, {
      orders: [{ stationId: L.b.id, full: false }],
      path: [
        { x: 45, y: 24 }, { x: 44, y: 24 }, { x: 43, y: 24 },
        { x: 42, y: 24 }, { x: 41, y: 24 }, { x: 40, y: 24 },
      ],
      pathIndex: 0,
    });
    g.state.vehicles.push(tWest, tEast);

    const occ = beginOccupancy(g.state);
    const ctx = { state: g.state, occupancy: occ };
    expect(reserveAhead(ctx, tWest, 1)).toBe(true);
    // All contiguous platform tiles 40, 41, 42 must be reserved by tWest
    expect(g.state.resv[24 * Wmap + 38]).toBe(tWest.id);
    expect(g.state.resv[24 * Wmap + 40]).toBe(tWest.id);
    expect(g.state.resv[24 * Wmap + 41]).toBe(tWest.id);
    expect(g.state.resv[24 * Wmap + 42]).toBe(tWest.id);

    // Opposite train approaching the same platform must be denied reservation (no head-on deadlock)
    expect(reserveAhead(ctx, tEast, 1)).toBe(false);
    releaseOccupancy(occ);
  });

  test('tryFreeBay reroutes a train held at a path signal to a free second platform', () => {
    const g = flatGame(107);
    // Build a 2-platform station at (30..32, 24) and (30..32, 25)
    expect(g.buildRailStation(30, 24, 'x', 3).ok).toBe(true);
    expect(g.buildRailStation(30, 25, 'x', 3).ok).toBe(true);
    const st = g.state.stations[0];
    // Throat from x=20..29 along y=24 with a switch at x=28 to y=25
    expect(g.buildRail(20, 24, 29, 24).ok).toBe(true);
    expect(g.buildRail(28, 24, 28, 25).ok).toBe(true);
    expect(g.buildRail(28, 25, 29, 25).ok).toBe(true);
    expect(g.buildSignal(26, 24, { type: 'path', dir: E }).ok).toBe(true);

    // Train 1 reserves and occupies platform 1 (y=24)
    const t1 = makeTrain(811, 31, 24, {
      state: 'loading',
      atStationId: st.id,
      orders: [{ stationId: st.id, full: true }],
      history: [{ x: 32, y: 24 }, { x: 31, y: 24 }, { x: 30, y: 24 }],
      path: [{ x: 32, y: 24 }],
      pathIndex: 0,
    });
    const Wmap = g.state.map.width;
    g.state.resv = {
      [24 * Wmap + 30]: t1.id,
      [24 * Wmap + 31]: t1.id,
      [24 * Wmap + 32]: t1.id,
    };
    t1.resv = [24 * Wmap + 30, 24 * Wmap + 31, 24 * Wmap + 32];

    // Train 2 approaches path signal (26, 24) targeting platform 1 (y=24)
    const t2 = makeTrain(812, 25, 24, {
      state: 'running',
      orders: [{ stationId: st.id, full: false }],
      path: [
        { x: 25, y: 24 }, { x: 26, y: 24 }, { x: 27, y: 24 }, { x: 28, y: 24 },
        { x: 29, y: 24 }, { x: 30, y: 24 }, { x: 31, y: 24 }, { x: 32, y: 24 },
      ],
      pathIndex: 0,
      progress: 0.34,
    });
    g.state.vehicles.push(t1, t2);

    // Step simulation: t2 hits the path signal, tryFreeBay reroutes it to y=25, and it arrives at platform 2
    for (let i = 0; i < 400 && t2.atStationId !== st.id; i++) g.step();
    expect(t2.atStationId).toBe(st.id);
    expect(t2.ty).toBe(25);
  });
});

describe('reservation cleanup on vehicle and tile mutations', () => {
  test('clearVehicleReservations purges reservations on sellVehicle, reverseVehicle, enterDepot, and turnAround', () => {
    const g = flatGame(108);
    const L = coalLine(g);
    const Wmap = g.state.map.width;
    const r = g.buyVehicle(L.depotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 1, cargoId: 'COAL' });
    expect(r.ok).toBe(true);
    const v = r.vehicle;

    // 1. reverseVehicle clears reservations
    v.state = 'running';
    v.tx = 20; v.ty = 24;
    v.history = [{ x: 20, y: 24 }, { x: 19, y: 24 }];
    const k1 = 24 * Wmap + 21;
    g.state.resv = { [k1]: v.id };
    v.resv = [k1];
    expect(g.reverseVehicle(v.id).ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // 2. turnAround clears reservations
    const k2 = 24 * Wmap + 22;
    g.state.resv = { [k2]: v.id };
    v.resv = [k2];
    expect(turnAround({ state: g.state, emit: () => {} }, v)).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // 3. enterDepot clears reservations
    const k3 = 24 * Wmap + 23;
    g.state.resv = { [k3]: v.id };
    v.resv = [k3];
    enterDepot({ state: g.state, emit: () => {} }, v, L.depotId);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // 4. sellVehicle clears reservations
    const k4 = 24 * Wmap + 24;
    g.state.resv = { [k4]: v.id };
    v.resv = [k4];
    expect(g.sellVehicle(v.id).ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();
  });

  test('clearTileReservation purges reservations on removeSignal, convertSignal, cycleSignalType, flipSignal, and demolish', () => {
    const g = flatGame(109);
    expect(g.buildRail(15, 24, 35, 24).ok).toBe(true);
    const Wmap = g.state.map.width;
    const v = makeTrain(901, 16, 24);
    g.state.vehicles.push(v);

    const seedResv = (x, y) => {
      const k = y * Wmap + x;
      g.state.resv = { [k]: v.id };
      v.resv = [k];
      return k;
    };

    // cycleSignalType
    expect(g.buildSignal(20, 24, { type: 'path', dir: E }).ok).toBe(true);
    seedResv(20, 24);
    expect(cycleSignalType(g.state, 20, 24).ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // convertSignal
    seedResv(20, 24);
    expect(convertSignal({ state: g.state }, 20, 24, 'path').ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // flipSignal
    seedResv(20, 24);
    expect(flipSignal(g.state, 20, 24).ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // removeSignal
    seedResv(20, 24);
    expect(removeSignal({ state: g.state }, 20, 24).ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // demolish track tile
    seedResv(25, 24);
    expect(g.demolish(25, 24, 25, 24).ok).toBe(true);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();

    // Direct helper sanity
    const kDirect = seedResv(18, 24);
    clearTileReservation(g.state, kDirect);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();
    seedResv(18, 24);
    clearVehicleReservations(g.state, v);
    expect(g.state.resv).toBeUndefined();
    expect(v.resv).toBeUndefined();
  });
});

describe('pathfinder WRONG_WAY_SIGNAL & routeCache invalidation', () => {
  test('pathfinder preserves WRONG_WAY_SIGNAL (+5000) penalty on 90-degree turns', () => {
    const g = flatGame(110);
    // Start at (10,24) moving east to (12,24), where a 90-deg turn north goes through a wrong-way signal at (12,23) (facing S)
    // Longer legal detour goes east to (16,24) then north to (16,21) then west to (12,21)
    expect(g.buildRail(10, 24, 16, 24).ok).toBe(true);
    expect(g.buildRail(12, 24, 12, 21).ok).toBe(true);
    expect(g.buildRail(16, 24, 16, 21).ok).toBe(true);
    expect(g.buildRail(12, 21, 16, 21).ok).toBe(true);
    expect(g.buildSignal(12, 23, { type: 'oneway', dir: S }).ok).toBe(true);

    const path = findPath(g.state.map, { x: 10, y: 24 }, [{ x: 12, y: 21 }], 'rail', { pathCosts: false });
    expect(path).not.toBeNull();
    // Must take the legal eastern detour rather than turning 90 degrees into the wrong-way signal at (12,23)
    const passesWrongWay = path.some((p) => p.x === 12 && p.y === 23);
    expect(passesWrongWay).toBe(false);
    const usesDetour = path.some((p) => p.x === 16 && p.y === 23);
    expect(usesDetour).toBe(true);
  });

  test('routeCache rejects cached rail paths when a typed signal points against travel direction', () => {
    const g = flatGame(111);
    expect(g.buildRail(10, 24, 15, 24).ok).toBe(true);
    const start = { x: 10, y: 24 };
    const goals = [{ x: 15, y: 24 }];
    const path = [
      { x: 10, y: 24 }, { x: 11, y: 24 }, { x: 12, y: 24 },
      { x: 13, y: 24 }, { x: 14, y: 24 }, { x: 15, y: 24 },
    ];
    const key = routeCacheKey('rail', start, goals, { electric: false, trk: 0 });
    setCachedRoute(g.state, 1, key, path, 0);

    // Valid before signal is placed
    expect(getCachedRoute(g.state, 'rail', start, goals, { electric: false, trk: 0 })).not.toBeUndefined();

    // Place eastbound one-way signal -> still valid
    expect(g.buildSignal(13, 24, { type: 'oneway', dir: E }).ok).toBe(true);
    expect(getCachedRoute(g.state, 'rail', start, goals, { electric: false, trk: 0 })).not.toBeUndefined();

    // Flip to westbound (against eastbound travel) -> cached route must be rejected
    expect(flipSignal(g.state, 13, 24).ok).toBe(true);
    expect(getCachedRoute(g.state, 'rail', start, goals, { electric: false, trk: 0 })).toBeUndefined();
  });
});

describe('train physics, viaduct gradeMph, bridge speed cap, and modern electric/maglev models', () => {
  test('gradeMph uses bridgeDeck elevation so flat viaducts over valleys have zero grade', () => {
    const g = flatGame(112);
    const Wmap = g.state.map.width;
    // Flat deck at elevation 3 spanning a valley with terrain height 0
    const tiles = g.state.map.tiles;
    tiles[24 * Wmap + 10].height = 3;
    tiles[24 * Wmap + 11].height = 0; tiles[24 * Wmap + 11].bridgeDeck = 3;
    tiles[24 * Wmap + 12].height = 0; tiles[24 * Wmap + 12].bridgeDeck = 3;
    tiles[24 * Wmap + 13].height = 3;

    const v = makeTrain(910, 12, 24, {
      history: [{ x: 12, y: 24 }, { x: 11, y: 24 }, { x: 10, y: 24 }],
      path: [{ x: 12, y: 24 }, { x: 13, y: 24 }],
      pathIndex: 0,
    });
    expect(gradeMph(g.state, v)).toBe(0);
  });

  test('modern fleet models carry expected electric and maglev traction/railType/optIn flags', () => {
    expect(MODEL_BY_ID.eng_metro_emu.traction).toBe('electric');
    expect(MODEL_BY_ID.eng_shinkansen.traction).toBe('electric');
    expect(MODEL_BY_ID.eng_heavy_freight.traction).toBe('electric');

    expect(MODEL_BY_ID.eng_maglev_x.traction).toBe('maglev');
    expect(MODEL_BY_ID.eng_maglev_x.railType).toBe(3);
    expect(MODEL_BY_ID.eng_maglev_x.optIn).toBe('maglev');
  });

  test('realisticTrainSpeedStep gives maglev higher linear-motor TE, lower drag, and faster acceleration', () => {
    const baseModel = { id: 'test_conv', kind: 'engine', weight: 70, speed: 300, power: 6000, traction: 'electric' };
    const maglevModel = { id: 'test_maglev', kind: 'engine', weight: 70, speed: 300, power: 6000, traction: 'maglev' };
    const vConv = makeTrain(920, 10, 24, { modelId: 'eng_bolt', wagons: 4, speed: 0 });
    const vMag = makeTrain(921, 10, 24, { modelId: 'eng_bolt', wagons: 4, speed: 0 });

    const mConv = consistMotion(vConv, baseModel);
    const mMag = consistMotion(vMag, maglevModel);
    expect(mMag.te).toBeGreaterThan(mConv.te);
    expect(mMag.axle).toBeLessThan(mConv.axle);
    expect(mMag.maglev).toBe(true);

    const target = 300 * KMH_TO_TILES_PER_TICK;
    for (let i = 0; i < 40; i++) {
      vConv.speed = realisticTrainSpeedStep(vConv, baseModel, target, 0);
      vMag.speed = realisticTrainSpeedStep(vMag, maglevModel, target, 0);
    }
    expect(vMag.speed).toBeGreaterThan(vConv.speed);
  });

  test('bridge speed cap applies on both current tile and next tile', () => {
    const g = flatGame(113);
    expect(g.buildRail(10, 24, 16, 24).ok).toBe(true);
    const Wmap = g.state.map.width;
    // Mark tile (12, 24) with a slow wooden bridgeType ('wooden' = 48 km/h) while next tile (13, 24) is plain land
    g.state.map.tiles[24 * Wmap + 12].bridgeType = 'wooden';

    const v = makeTrain(930, 12, 24, {
      modelId: 'eng_bolt',
      maxSpeed: 200 * KMH_TO_TILES_PER_TICK,
      speed: 120 * KMH_TO_TILES_PER_TICK,
      path: [{ x: 12, y: 24 }, { x: 13, y: 24 }, { x: 14, y: 24 }],
      pathIndex: 0,
      progress: 0.1,
    });
    g.state.vehicles.push(v);
    const before = v.speed;
    g.step();
    // Because current tile (12,24) has a 48 km/h bridge cap, the train must decelerate even though next tile (13,24) is plain land
    expect(v.speed).toBeLessThan(before);
  });

  test('linkOk rejects non-electrified or wrong-trk next rail tile and triggers replan', () => {
    const g = flatGame(114);
    expect(g.buildRail(10, 24, 16, 24, { electric: true }).ok).toBe(true);
    const Wmap = g.state.map.width;
    // De-electrify tile (13, 24) under an electric train's active path
    delete g.state.map.tiles[24 * Wmap + 13].elec;

    const v = makeTrain(940, 12, 24, {
      modelId: 'eng_shinkansen',
      maxSpeed: 260 * KMH_TO_TILES_PER_TICK,
      speed: 0,
      path: [{ x: 12, y: 24 }, { x: 13, y: 24 }, { x: 14, y: 24 }],
      pathIndex: 0,
      progress: 0,
      orders: [],
    });
    g.state.vehicles.push(v);
    g.step();
    // linkOk rejected (13,24) and replanned -> with no orders, train stops instead of entering non-electrified track
    expect(v.tx).toBe(12);
    expect(v.state).toBe('stopped');
  });
});
