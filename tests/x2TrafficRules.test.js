/** X2 traffic rules: no overlaps at junctions/corners/depots, no teleports, traffic lights/one-way obeyed, deadlock cycles resolved without pass-through. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { dirBetween, TICKS_PER_DAY } from '../js/simulation/constants.js';
import { vehicleDir, beginOccupancy, blockerOn } from '../js/simulation/blocking.js';
import { articParts, articSpan } from '../js/simulation/articulated.js';
import { roadDegree, trafficLightAllows } from '../js/simulation/trafficInfra.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';

const BLOCK_LIMIT = 3 * TICKS_PER_DAY;

function headPos(v) {
  const p = v.path;
  if (v.state === 'running' && p && v.pathIndex < p.length - 1) {
    const a = p[v.pathIndex], b = p[v.pathIndex + 1];
    return {
      fx: a.x + (b.x - a.x) * v.progress,
      fy: a.y + (b.y - a.y) * v.progress,
      dir: dirBetween(a.x, a.y, b.x, b.y) || vehicleDir(v),
    };
  }
  return { fx: v.tx, fy: v.ty, dir: vehicleDir(v) };
}

describe('4-way junction with many buses', () => {
  test('no same-lane overlap, no crossing conflict on junction tile, and no teleport over 1200 ticks', () => {
    const g = flatGame(77);
    const s = g.state;
    const W = s.map.width;
    expect(g.buildRoad(10, 24, 50, 24).ok).toBe(true);
    expect(g.buildRoad(30, 14, 30, 34).ok).toBe(true);
    const stW = g.buildRoadStop(12, 24, 'bus').stationId;
    const stE = g.buildRoadStop(48, 24, 'bus').stationId;
    const stN = g.buildRoadStop(30, 16, 'bus').stationId;
    const stS = g.buildRoadStop(30, 32, 'bus').stationId;
    const dep1 = g.buildDepot(15, 25, 'road', 1).depotId;
    const dep2 = g.buildDepot(31, 18, 'road', 8).depotId;
    const depotSet = new Set([25 * W + 15, 18 * W + 31]);

    const routes = [
      [dep1, [stW, stE]],
      [dep1, [stE, stW]],
      [dep2, [stN, stS]],
      [dep2, [stS, stN]],
      [dep1, [stW, stN]],
      [dep2, [stN, stE]],
      [dep1, [stE, stS]],
      [dep2, [stS, stW]],
    ];
    for (let i = 0; i < 20; i++) {
      const [dep, ord] = routes[i % routes.length];
      const r = g.buyVehicle(dep, { modelId: 'bus_city' });
      expect(r.ok).toBe(true);
      expect(g.setOrders(r.vehicle.id, ord.map((id) => ({ stationId: id, full: false }))).ok).toBe(true);
      expect(g.startVehicle(r.vehicle.id).ok).toBe(true);
    }

    const prev = new Map();
    for (const v of s.vehicles) prev.set(v.id, { state: v.state, tx: v.tx, ty: v.ty, ...headPos(v) });

    let sameLaneOverlaps = 0;
    let junctionCrossingConflicts = 0;
    let teleports = 0;
    let passThroughs = 0;

    for (let t = 0; t < 1200; t++) {
      g.step();
      const byTile = new Map();
      const byTD = new Map();
      for (const v of s.vehicles) {
        const p = prev.get(v.id);
        const hp = headPos(v);
        if (p.state !== 'depot' && v.state !== 'depot') {
          const tileDelta = Math.abs(v.tx - p.tx) + Math.abs(v.ty - p.ty);
          const dist = Math.hypot(hp.fx - p.fx, hp.fy - p.fy);
          if (tileDelta > 1 || dist > Math.max(v.maxSpeed * 1.5, 0.25)) teleports++;
        }
        if (v.state === 'depot') { prev.set(v.id, { state: v.state, tx: v.tx, ty: v.ty, ...hp }); continue; }
        const tk = v.ty * W + v.tx;
        if (!(depotSet.has(tk) && v.pathIndex === 0 && v.progress === 0)) {
          let tl = byTile.get(tk); if (!tl) { tl = []; byTile.set(tk, tl); }
          tl.push({ v, hp });
          if (hp.dir) {
            const tdk = tk * 16 + hp.dir;
            let dl = byTD.get(tdk); if (!dl) { dl = []; byTD.set(tdk, dl); }
            dl.push({ v, hp });
          }
        }
      }

      for (const [, dl] of byTD) {
        if (dl.length > 1) sameLaneOverlaps += dl.length - 1;
      }
      for (const [tk, tl] of byTile) {
        if (tl.length < 2) continue;
        if (roadDegree(s.map.tiles[tk].road) < 3) continue;
        for (let i = 0; i < tl.length; i++) {
          for (let j = i + 1; j < tl.length; j++) {
            const da = tl[i].hp.dir, db = tl[j].hp.dir;
            const opp = (da === 1 && db === 4) || (da === 4 && db === 1) || (da === 2 && db === 8) || (da === 8 && db === 2);
            if (!opp) junctionCrossingConflicts++;
          }
        }
      }
      // Also verify no same-dir pass-through across consecutive tiles
      for (const [tdk, dl] of byTD) {
        const tk = (tdk / 16) | 0, dir = tdk % 16;
        const dx = dir === 2 ? 1 : dir === 8 ? -1 : 0;
        const dy = dir === 4 ? 1 : dir === 1 ? -1 : 0;
        const x = tk % W, y = (tk / W) | 0;
        const nlist = byTD.get(((y + dy) * W + (x + dx)) * 16 + dir);
        if (!nlist) continue;
        for (const a of dl) {
          for (const b of nlist) {
            if (Math.hypot(a.hp.fx - b.hp.fx, a.hp.fy - b.hp.fy) < 0.5) sameLaneOverlaps++;
            const pa = prev.get(a.v.id), pb = prev.get(b.v.id);
            if (pa && pb && pa.dir === dir && pb.dir === dir) {
              const sgn = (dir === 2 || dir === 4) ? 1 : -1;
              const coord = (dir === 2 || dir === 8) ? 'fx' : 'fy';
              if ((pa[coord] - pb[coord]) * sgn < -0.05 && (a.hp[coord] - b.hp[coord]) * sgn > 0.05) passThroughs++;
            }
          }
        }
      }

      for (const v of s.vehicles) prev.set(v.id, { state: v.state, tx: v.tx, ty: v.ty, ...headPos(v) });
    }

    expect(sameLaneOverlaps).toBe(0);
    expect(junctionCrossingConflicts).toBe(0);
    expect(teleports).toBe(0);
    expect(passThroughs).toBe(0);
  });
});

describe('traffic rules: traffic lights and one-way', () => {
  test('buses obey red traffic lights at a 4-way junction', () => {
    const g = flatGame(11);
    const s = g.state;
    const W = s.map.width;
    expect(g.buildRoad(20, 24, 40, 24).ok).toBe(true);
    expect(g.buildRoad(30, 14, 30, 34).ok).toBe(true);
    expect(g.setIntersectionControl(30, 24, 'lights').ok).toBe(true);
    const stW = g.buildRoadStop(22, 24, 'bus').stationId;
    const stE = g.buildRoadStop(38, 24, 'bus').stationId;
    const stN = g.buildRoadStop(30, 16, 'bus').stationId;
    const stS = g.buildRoadStop(30, 32, 'bus').stationId;
    const dep1 = g.buildDepot(24, 25, 'road', 1).depotId;
    const dep2 = g.buildDepot(31, 18, 'road', 8).depotId;

    for (const [dep, ord] of [[dep1, [stW, stE]], [dep1, [stE, stW]], [dep2, [stN, stS]], [dep2, [stS, stN]]]) {
      const r = g.buyVehicle(dep, { modelId: 'bus_city' });
      expect(r.ok).toBe(true);
      g.setOrders(r.vehicle.id, ord.map((id) => ({ stationId: id, full: false })));
      g.startVehicle(r.vehicle.id);
    }

    const jt = s.map.tiles[24 * W + 30];
    let violations = 0;
    const prev = new Map(s.vehicles.map((v) => [v.id, { tx: v.tx, ty: v.ty }]));
    for (let t = 0; t < 600; t++) {
      const tickBefore = s.tick;
      g.step();
      for (const v of s.vehicles) {
        const p = prev.get(v.id);
        if ((v.tx !== p.tx || v.ty !== p.ty) && v.tx === 30 && v.ty === 24) {
          const dir = dirBetween(p.tx, p.ty, v.tx, v.ty);
          if (!trafficLightAllows(jt, dir, tickBefore)) violations++;
        }
        prev.set(v.id, { tx: v.tx, ty: v.ty });
      }
    }
    expect(violations).toBe(0);
  });

  test('road vehicle respects one-way street even when backing/replanning', () => {
    const g = flatGame(12);
    const s = g.state;
    const W = s.map.width;
    expect(g.buildRoad(20, 24, 40, 24).ok).toBe(true);
    expect(g.buildRoad(20, 20, 40, 20).ok).toBe(true);
    expect(g.buildRoad(20, 20, 20, 24).ok).toBe(true);
    expect(g.buildRoad(40, 20, 40, 24).ok).toBe(true);
    // Make y=24 one-way eastbound (oneWay=1: +axis)
    for (let x = 22; x <= 38; x++) s.map.tiles[24 * W + x].oneWay = 1;
    const stW = g.buildRoadStop(21, 24, 'bus').stationId;
    const stE = g.buildRoadStop(39, 24, 'bus').stationId;
    const dep = g.buildDepot(30, 21, 'road', 1).depotId;
    const v = g.buyVehicle(dep, { modelId: 'bus_city' }).vehicle;
    g.setOrders(v.id, [{ stationId: stE }, { stationId: stW }]);
    g.startVehicle(v.id);

    let oneWayViolations = 0;
    let visitedW = false, visitedE = false;
    let ptx = v.tx, pty = v.ty;
    for (let t = 0; t < 1500; t++) {
      g.step();
      if (v.atStationId === stW) visitedW = true;
      if (v.atStationId === stE) visitedE = true;
      if (v.tx !== ptx || v.ty !== pty) {
        const dx = v.tx - ptx, dy = v.ty - pty;
        const tTo = s.map.tiles[v.ty * W + v.tx];
        if (tTo.oneWay && (dx !== 1 || dy !== 0)) oneWayViolations++;
        ptx = v.tx; pty = v.ty;
      }
    }
    expect(oneWayViolations).toBe(0);
    expect(visitedE && visitedW).toBe(true);
  });
});

describe('deadlock cycle resolution without pass-through', () => {
  test('a saturated 8-bus ring (every road tile of a 2x2 block taken) unwinds without overlaps or teleports', () => {
    const g = flatGame(9);
    const s = g.state;
    expect(g.buildRoad(20, 20, 30, 20).ok).toBe(true);
    expect(g.buildRoad(20, 22, 30, 22).ok).toBe(true);
    expect(g.buildRoad(22, 18, 22, 26).ok).toBe(true);
    expect(g.buildRoad(24, 18, 24, 26).ok).toBe(true);
    const stA = g.buildRoadStop(28, 20, 'bus').stationId;
    const stB = g.buildRoadStop(28, 22, 'bus').stationId;
    const dep = g.buildDepot(26, 21, 'road', 1).depotId;
    // clockwise ring of 8 tiles around the block; one bus on each, all heading clockwise: a full circular wait
    const ring = [[22, 20], [23, 20], [24, 20], [24, 21], [24, 22], [23, 22], [22, 22], [22, 21]];
    const buses = ring.map(([x, y], i) => {
      const r = g.buyVehicle(dep, { modelId: 'bus_city' });
      expect(r.ok).toBe(true);
      const v = r.vehicle;
      g.setOrders(v.id, [{ stationId: stA }, { stationId: stB }]);
      const [nx, ny] = ring[(i + 1) % 8], [mx, my] = ring[(i + 2) % 8], [px, py] = ring[(i + 7) % 8];
      v.state = 'running'; v.tx = x; v.ty = y;
      v.path = [{ x, y }, { x: nx, y: ny }, { x: mx, y: my }];
      v.pathIndex = 0; v.progress = 0; v.speed = 0;
      v.history = [{ x, y }, { x: px, y: py }];
      return v;
    });
    let overlaps = 0, teleports = 0, maxBlocked = 0, firstMoveAway = -1;
    const prev = new Map(buses.map((v) => [v.id, headPos(v)]));
    for (let t = 1; t <= 1000; t++) {
      g.step();
      for (let i = 0; i < buses.length; i++) {
        const v = buses[i];
        if ((v.blockedTicks || 0) > maxBlocked) maxBlocked = v.blockedTicks;
        const h = headPos(v), p = prev.get(v.id);
        if (Math.hypot(h.fx - p.fx, h.fy - p.fy) > 0.5) teleports++;
        prev.set(v.id, h);
        for (let j = i + 1; j < buses.length; j++) {
          const o = buses[j];
          if (o.tx === v.tx && o.ty === v.ty && vehicleDir(o) === vehicleDir(v)) overlaps++;
        }
        if (firstMoveAway < 0 && (v.tx !== ring[i][0] || v.ty !== ring[i][1])) firstMoveAway = t;
      }
    }
    expect(overlaps).toBe(0);
    expect(teleports).toBe(0);
    expect(firstMoveAway).toBeGreaterThan(0); // somebody escaped
    expect(firstMoveAway).toBeLessThan(TICKS_PER_DAY * 2); // within two game days
    // after ~10 game days the ring has unwound: at least half the buses are off it and none is still wedged for 3 days
    const onRing = buses.filter((v) => ring.some(([x, y]) => v.tx === x && v.ty === y)).length;
    expect(onRing).toBeLessThanOrEqual(4);
    for (const v of buses) expect(v.blockedTicks || 0).toBeLessThan(BLOCK_LIMIT);
    void maxBlocked;
  });

  test('corner blocker prevents rear-end stacking (blockerOn checks entry direction)', () => {
    const g = flatGame(5);
    const s = g.state;
    expect(g.buildRoad(20, 24, 25, 24).ok).toBe(true);
    expect(g.buildRoad(25, 24, 25, 28).ok).toBe(true);
    // Vehicle A entered corner (25,24) from west (24,24) and is turning south (25,25)
    const a = { id: 1, kind: 'road', roadType: 'bus', state: 'running', tx: 25, ty: 24,
      path: [{ x: 25, y: 24 }, { x: 25, y: 25 }], pathIndex: 0,
      history: [{ x: 25, y: 24 }, { x: 24, y: 24 }] };
    // Vehicle B behind A at (24,24) heading east into (25,24)
    const b = { id: 2, kind: 'road', roadType: 'bus', state: 'running', tx: 24, ty: 24,
      path: [{ x: 24, y: 24 }, { x: 25, y: 24 }, { x: 25, y: 25 }], pathIndex: 0,
      history: [{ x: 24, y: 24 }, { x: 23, y: 24 }] };
    s.vehicles = [a, b];
    const ctx = { state: s, occupancy: beginOccupancy(s) };
    expect(blockerOn(ctx, b, 'road', 25, 24, 2, 4)).toBe(a);
  });

  test('articParts and articSpan precomputed lookups match MODEL_BY_ID', () => {
    expect(articParts({ kind: 'road', modelId: 'bus_city' })).toBeNull();
    expect(articSpan({ kind: 'road', modelId: 'bus_city' })).toBe(0);
    expect(articParts({ kind: 'road', modelId: 'bus_artic' })).toBe(MODEL_BY_ID.bus_artic.parts);
    expect(articSpan({ kind: 'road', modelId: 'bus_artic' })).toBeGreaterThan(0);
  });

  test('stop bay mutual exclusion: stopping vehicle waits for oncoming passer on stop tile and vice versa', () => {
    const g = flatGame(6);
    const s = g.state;
    expect(g.buildRoad(20, 24, 30, 24).ok).toBe(true);
    expect(g.buildRoadStop(25, 24, 'bus').ok).toBe(true);
    // Passer A is driving west through stop (25,24); Stopper B approaches east to stop & load at (25,24).
    const passer = { id: 1, kind: 'road', roadType: 'bus', state: 'running', tx: 25, ty: 24,
      path: [{ x: 25, y: 24 }, { x: 24, y: 24 }, { x: 23, y: 24 }], pathIndex: 0,
      history: [{ x: 25, y: 24 }, { x: 26, y: 24 }] };
    const stopper = { id: 2, kind: 'road', roadType: 'bus', state: 'running', tx: 24, ty: 24,
      path: [{ x: 24, y: 24 }, { x: 25, y: 24 }], pathIndex: 0,
      history: [{ x: 24, y: 24 }, { x: 23, y: 24 }] };
    s.vehicles = [passer, stopper];
    let ctx = { state: s, occupancy: beginOccupancy(s) };
    expect(blockerOn(ctx, stopper, 'road', 25, 24, 2, 2)).toBe(passer);

    // Reverse roles: Stopper B is already on stop (25,24) about to stop, Passer C approaches opposite.
    const stopperOnBay = { id: 3, kind: 'road', roadType: 'bus', state: 'running', tx: 25, ty: 24,
      path: [{ x: 24, y: 24 }, { x: 25, y: 24 }], pathIndex: 1,
      history: [{ x: 25, y: 24 }, { x: 24, y: 24 }] };
    const oncomingPasser = { id: 4, kind: 'road', roadType: 'bus', state: 'running', tx: 26, ty: 24,
      path: [{ x: 26, y: 24 }, { x: 25, y: 24 }, { x: 24, y: 24 }], pathIndex: 0,
      history: [{ x: 26, y: 24 }, { x: 27, y: 24 }] };
    s.vehicles = [stopperOnBay, oncomingPasser];
    ctx = { state: s, occupancy: beginOccupancy(s) };
    expect(blockerOn(ctx, oncomingPasser, 'road', 25, 24, 8, 8)).toBe(stopperOnBay);
  });

  test('blocked road vehicle caught past stop line eases smoothly back instead of overlapping junction', () => {
    const g = flatGame(8);
    const s = g.state;
    expect(g.buildRoad(20, 24, 30, 24).ok).toBe(true);
    const front = { id: 1, kind: 'road', roadType: 'bus', modelId: 'bus_city', ownerId: null, state: 'stopped',
      tx: 25, ty: 24, progress: 0.1, speed: 0, maxSpeed: 0.2,
      path: [{ x: 25, y: 24 }, { x: 26, y: 24 }], pathIndex: 0, orders: [{ stationId: 999 }], orderIndex: 0,
      history: [{ x: 25, y: 24 }, { x: 24, y: 24 }] };
    const back = { id: 2, kind: 'road', roadType: 'bus', modelId: 'bus_city', ownerId: null, state: 'running',
      tx: 24, ty: 24, progress: 0.85, speed: 0.1, maxSpeed: 0.2,
      path: [{ x: 24, y: 24 }, { x: 25, y: 24 }, { x: 26, y: 24 }], pathIndex: 0, orders: [{ stationId: 999 }], orderIndex: 0,
      history: [{ x: 24, y: 24 }, { x: 23, y: 24 }] };
    s.vehicles = [front, back];
    for (let t = 0; t < 15; t++) g.step();
    expect(back.tx).toBe(24);
    expect(back.progress).toBeCloseTo(0.28, 2);
  });
});
