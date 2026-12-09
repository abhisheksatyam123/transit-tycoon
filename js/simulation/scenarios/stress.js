/**
 * Stress-test worlds: large maps filled with real, running vehicles built deterministically
 * from the game's own seed using only public Game commands, so nothing is shipped as a save file.
 *
 * - stress_s / stress_m / stress_l keep the classic bus/truck/rail builder for baseline perf tests.
 * - stress_xl builds a multi-modal showcase (all enabled transport types: buses of many models,
 *   mail trucks, every freight truck cargo, double-track signalled passenger & freight trains
 *   across plain/electric/monorail/maglev rail, ships across large water basins, and planes +
 *   helicopters between airports).
 */
import { MODEL_BY_ID } from '../../config/vehicles.js';
import { trackTypeAvailable } from '../../config/railTypes.js';
import { featureOn } from '../../config/features.js';
import { dirBetween } from '../constants.js';
import { setSetting } from '../settings.js';
import { isSteepTile } from '../steep.js';
import { modelAvailable, purchasable } from '../vehicles.js';
import { findShipPath, shipGoals } from '../shipPath.js';
import { vehicleFitsAirport } from '../airportTypes.js';
import { findStation } from '../state.js';
import { getDepositAt } from '../deposits.js';
import { NATION_TECH_TREE } from '../../config/nationEras.js';
import { tickNationResearchDaily } from '../nationProgress.js';
import { tickNationConstructionDaily, NATION_BUILDING_BY_ID } from '../nationConstruction.js';

/** Binary min-heap of [priority, x, y] entries. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(it) {
    const a = this.a; a.push(it);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const TYPE = {
  coal_mine: ['power_station', 'COAL'],
  forest: ['sawmill', 'WOOD'],
  oil_wells: ['refinery', 'OIL'],
  iron_mine: ['steel_mill', 'IORE'],
  farm: ['factory', 'GRAI'],
};

/**
 * Populate a freshly generated world with vehicles.
 * @param {any} game a Game (world already generated)
 * @param {{size?:number, vehicles?:number, showcase?:boolean, progress?:(frac:number, label:string)=>void}} [opts]
 * @returns {{vehicles:number, focus:{x:number,y:number}, stats:object}}
 */
export function buildStressWorld(game, opts = {}) {
  if (game.state.scenario === 'stress_nation' || opts.nation) {
    return buildNationStressWorld(game, opts);
  }
  if (game.state.scenario === 'stress_xl' || opts.showcase) {
    return buildShowcaseWorld(game, opts);
  }
  return buildLegacyStressWorld(game, opts);
}

/** Shared A* pathfinder over the tile grid. */
function runAstar(W, H, sx, sy, tx, ty, okf, costf, limit = 400000) {
  const key = (x, y) => y * W + x;
  const gs = new Map([[key(sx, sy), 0]]);
  const prev = new Map();
  const open = new Heap();
  open.push([0, sx, sy]);
  let n = 0;
  while (open.size && n++ < limit) {
    const [, x, y] = open.pop();
    if (x === tx && y === ty) {
      const path = [{ x, y }];
      let k = key(x, y);
      while (prev.has(k)) { k = prev.get(k); path.push({ x: k % W, y: (k / W) | 0 }); }
      return path.reverse();
    }
    const gk = gs.get(key(x, y));
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!(nx === tx && ny === ty) && !okf(nx, ny)) continue;
      const nk = key(nx, ny), ng = gk + costf(nx, ny, x, y);
      if (gs.has(nk) && gs.get(nk) <= ng) continue;
      gs.set(nk, ng); prev.set(nk, key(x, y));
      open.push([ng + Math.abs(tx - nx) + Math.abs(ty - ny), nx, ny]);
    }
  }
  return null;
}

/** Classic stress world builder (kept intact for stress_s / stress_m / stress_l). */
function buildLegacyStressWorld(game, opts = {}) {
  const s = game.state, M = s.map, W = M.width, H = M.height;
  const size = opts.size || W, target = opts.vehicles || 1000;
  const progress = opts.progress || (() => {});
  const g = game;
  s.company.money = 1e12; s.company.maxLoan = 0;
  const T = (x, y) => M.tiles[y * W + x];
  const inMap = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1;
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const stats = { roadFail: 0, stopFail: 0, depotFail: 0, rail: 0, railFail: 0, truckLines: 0 };

  const astar = (sx, sy, tx, ty, okf, costf) => runAstar(W, H, sx, sy, tx, ty, okf, costf, 400000);
  const roadOk = (x, y) => { if (!inMap(x, y)) return false; const t = T(x, y); if (t.terrain === 'water' || t.rail) return false; if (t.building) return !!t.road && t.building.type === 'road'; return true; };
  const roadCost = (x, y, px, py) => { const t = T(x, y); if (t.road) return 1; return 4 + Math.abs(t.height - T(px, py).height) * 25 + (t.height !== 0 ? 1 : 0); };
  const railCost = (x, y, px, py) => 1 + 25 * Math.abs(T(x, y).height - T(px, py).height);
  const railOk = (x, y) => { if (!inMap(x, y)) return false; const t = T(x, y); return t.terrain !== 'water' && !t.road && !t.building && !t.rail; };

  const usedStopTiles = new Set();
  function stopNear(cx, cy, kind, rad = 12) {
    const c = [];
    for (let y = cy - rad; y <= cy + rad; y++) for (let x = cx - rad; x <= cx + rad; x++) {
      if (!inMap(x, y)) continue;
      const t = T(x, y);
      if ((t.road === 5 || t.road === 10) && !t.building && !usedStopTiles.has(y * W + x)) c.push({ x, y, d: Math.abs(x - cx) + Math.abs(y - cy) });
    }
    c.sort((p, q) => p.d - q.d || p.y - q.y || p.x - q.x);
    for (const q of c.slice(0, 30)) { const r = g.buildRoadStop(q.x, q.y, kind); if (r.ok) { usedStopTiles.add(q.y * W + q.x); return r.stationId; } }
    return null;
  }
  function depotNear(path) {
    const step = Math.max(1, (path.length / 12) | 0);
    for (let i = 0; i < path.length; i += step) {
      const p = path[i];
      for (const [dx, dy, bit] of [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]]) {
        const x = p.x - dx, y = p.y - dy; if (!inMap(x, y)) continue;
        const t = T(x, y); if (t.road || t.rail || t.building || t.terrain === 'water') continue;
        const r = g.buildDepot(x, y, 'road', bit); if (r.ok) return r.depotId;
      }
    }
    return null;
  }
  function nearRoad(t) {
    let bst = null;
    for (let y = t.y - 8; y <= t.y + 8; y++) for (let x = t.x - 8; x <= t.x + 8; x++) {
      if (!inMap(x, y)) continue;
      const tt = T(x, y); if (!tt.road || tt.building) continue;
      const d = Math.abs(x - t.x) + Math.abs(y - t.y);
      if (!bst || d < bst.d) bst = { x, y, d };
    }
    if (!bst && t.raw && roadOk(t.x, t.y)) return { x: t.x, y: t.y, d: 0 };
    return bst;
  }
  function roadBetween(a, b) {
    const pa = nearRoad(a), pb = nearRoad(b); if (!pa || !pb) return null;
    const path = astar(pa.x, pa.y, pb.x, pb.y, roadOk, roadCost); if (!path) { stats.astarFail = (stats.astarFail || 0) + 1; return null; }
    let r = g.buildRoadPath(path);
    if (!r.ok && r.error === 'Already built') return path;
    if (!r.ok) r = g.buildRoadPath(path, { levelGround: true });
    if (!r.ok && r.error === 'Already built') return path;
    if (!r.ok) { stats.buildPathFail = (stats.buildPathFail || 0) + 1; return null; }
    return path;
  }

  const bought = [];
  const buy = (depotId, buyOpts, orders) => {
    const r = g.buyVehicle(depotId, buyOpts); if (!r.ok) { stats.buyErr = r.error; return false; }
    g.setOrders(r.vehicle.id, orders); bought.push(r.vehicle.id); return true;
  };

  const towns = s.towns.slice().sort((p, q) => q.population - p.population || p.id - q.id);
  const pairs = [];
  for (const a of towns) {
    const near = towns.filter((b) => b !== a && dist(a, b) >= 12 && dist(a, b) <= Math.max(70, size / 3)).sort((p, q) => dist(a, p) - dist(a, q) || p.id - q.id).slice(0, 4);
    for (const b of near) if (a.id < b.id || !near.includes(a)) pairs.push([a, b]);
  }
  const seen = new Set();
  const uniq = pairs.filter(([a, b]) => { const k = Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id); if (seen.has(k)) return false; seen.add(k); return true; });
  for (const t of towns) {
    const o = Math.max(8, Math.min(14, Math.round(Math.sqrt(t.population) / 4)));
    uniq.push([{ id: t.id + 'a', x: t.x - o, y: t.y - o }, { id: t.id + 'b', x: t.x + o, y: t.y + o }],
      [{ id: t.id + 'c', x: t.x + o, y: t.y - o }, { id: t.id + 'd', x: t.x - o, y: t.y + o }]);
  }
  const busTarget = Math.round(target * 0.78), truckTarget = Math.round(target * 0.17);
  const perLine = Math.max(4, Math.min(12, Math.ceil(busTarget / Math.max(1, uniq.length * 2))));
  const roadPaths = new Map();
  let nBus = 0;
  for (let round = 0; round < 14 && bought.length < busTarget; round++) {
    for (const [a, b] of uniq) {
      if (bought.length >= busTarget) break;
      const k = a.id + ':' + b.id; let path = roadPaths.get(k);
      if (path === null) continue;
      if (!path) { path = roadBetween(a, b); roadPaths.set(k, path || null); if (!path) { stats.roadFail++; continue; } }
      const sa = stopNear(a.x, a.y, 'bus'), sb = stopNear(b.x, b.y, 'bus'); if (sa == null || sb == null) { stats.stopFail++; continue; }
      const dep = depotNear(path); if (dep == null) { stats.depotFail++; continue; }
      for (let i = 0; i < perLine && bought.length < busTarget; i++) { if (!buy(dep, { modelId: 'bus_city' }, [{ stationId: sa }, { stationId: sb }])) break; nBus++; }
      progress(0.8 * Math.min(1, bought.length / target), 'Bus lines');
    }
    if (roadPaths.size && [...roadPaths.values()].every((v) => v === null)) break;
  }

  const truckModel = (cargo) => Object.values(MODEL_BY_ID).find((m) => m.kind === 'truck' && m.cargos && m.cargos.includes(cargo) && m.introYear <= 1950 && !m.optIn && !(m.obsoleteYear && m.obsoleteYear < 1950));
  const truckStart = bought.length, tl = [];
  for (const p of s.industries) {
    const ent = TYPE[p.typeId]; if (!ent) continue;
    const acc = s.industries.filter((q) => q.typeId === ent[0]).sort((u, v) => dist(p, u) - dist(p, v) || u.id - v.id)[0];
    if (acc && dist(p, acc) < 90) tl.push([p, acc, ent[1]]);
  }
  tl.sort((u, v) => dist(u[0], u[1]) - dist(v[0], v[1]) || u[0].id - v[0].id);
  const perTruck = Math.max(3, Math.min(50, Math.ceil(truckTarget / Math.max(1, tl.length))));
  for (const [p, q, cargo] of tl) {
    if (bought.length - truckStart >= truckTarget) break;
    const m = truckModel(cargo); if (!m) continue;
    const path = roadBetween({ x: p.x + 1, y: Math.min(H - 2, p.y + p.h), raw: 1 }, { x: q.x + 1, y: Math.min(H - 2, q.y + q.h), raw: 1 });
    if (!path) { stats.roadFail++; continue; }
    const sa = stopNear(p.x + 1, p.y + p.h, 'truck', 10), sb = stopNear(q.x + 1, q.y + q.h, 'truck', 10); if (sa == null || sb == null) { stats.stopFail++; continue; }
    const dep = depotNear(path); if (dep == null) { stats.depotFail++; continue; }
    for (let i = 0; i < perTruck && bought.length - truckStart < truckTarget; i++) if (!buy(dep, { modelId: m.id, cargoId: cargo }, [{ stationId: sa }, { stationId: sb }])) break;
    stats.truckLines++;
    progress(0.8 + 0.1 * Math.min(1, (bought.length - truckStart) / Math.max(1, truckTarget)), 'Truck lines');
  }

  const trainStart = bought.length, trainTarget = target - bought.length;
  const railSite = (t) => {
    for (let r = 4; r < 20; r++) for (let k = 0; k < 40; k++) {
      const x = t.x + ((k * 7) % (2 * r + 1)) - r, y = t.y + ((k * 13) % (2 * r + 1)) - r;
      if (x < 3 || y < 3 || x >= W - 8 || y >= H - 3) continue;
      let ok = true;
      for (let i = -1; i <= 4 && ok; i++) for (let j = -1; j <= 1; j++) { const tt = T(x + i, y + j); if (tt.terrain === 'water' || tt.road || tt.building || tt.rail) { ok = false; break; } }
      if (ok) return { x, y };
    }
    return null;
  };
  let trainLines = 0;
  const maxTrainLines = Math.max(4, Math.ceil(size / 48));
  for (const [a, b] of uniq.slice().reverse()) {
    if (bought.length - trainStart >= trainTarget || trainLines >= maxTrainLines) break;
    const pa = railSite(a), pb = railSite(b); if (!pa || !pb) { stats.railFail++; continue; }
    const ra = g.buildRailStation(pa.x, pa.y, 'x', 3), rb = g.buildRailStation(pb.x, pb.y, 'x', 3); if (!ra.ok || !rb.ok) { stats.railFail++; continue; }
    const path = astar(pa.x + 3, pa.y, pb.x - 1, pb.y, railOk, railCost); if (!path) { stats.railFail++; continue; }
    path.unshift({ x: pa.x + 2, y: pa.y }); path.push({ x: pb.x, y: pb.y });
    const rr = g.buildRailPath(path); if (!rr.ok) { stats.railFail++; continue; }
    let dep = null;
    for (let i = 1; i < Math.min(path.length - 1, 40) && dep == null; i++) {
      const p = path[i], pv = path[i - 1], nx = path[i + 1];
      const horiz = pv.y === p.y && nx.y === p.y, vert = pv.x === p.x && nx.x === p.x;
      const o = horiz ? [[0, -1, 1], [0, 1, 4]] : vert ? [[-1, 0, 8], [1, 0, 2]] : [];
      for (const [dx, dy, bit] of o) {
        const x = p.x - dx, y = p.y - dy; if (!inMap(x, y)) continue;
        const tl2 = T(x, y); if (tl2.road || tl2.rail || tl2.building || tl2.terrain === 'water') continue;
        const d = g.buildDepot(x, y, 'rail', bit); if (d.ok) { dep = d.depotId; break; }
      }
    }
    if (dep == null) { stats.railFail++; continue; }
    const sa = ra.stationId ?? s.stations[s.stations.length - 2].id, sb = rb.stationId ?? s.stations[s.stations.length - 1].id;
    const per = Math.min(20, Math.max(2, Math.ceil(trainTarget / 4)));
    for (let i = 0; i < per && bought.length - trainStart < trainTarget; i++) if (!buy(dep, { modelId: 'eng_puffer', wagonModelId: 'wag_coach', wagons: 4, cargoId: 'PASS' }, [{ stationId: sa }, { stationId: sb }])) break;
    trainLines++; stats.rail++;
    progress(0.9 + 0.08 * Math.min(1, (bought.length - trainStart) / Math.max(1, trainTarget)), 'Rail lines');
  }

  for (const id of bought) g.startVehicle(id);
  progress(1, 'Done');
  const top = towns[0];
  const focus = top ? { x: top.x, y: top.y } : { x: W >> 1, y: H >> 1 };
  game.stressStats = stats; // transient: for tests/diagnostics
  return { vehicles: s.vehicles.length, focus, stats };
}

/**
 * Multi-modal XL showcase builder: buses, mail trucks, all freight truck cargos,
 * double-track signalled passenger & freight trains (steam/diesel/HST/electric/monorail/maglev),
 * ships (ferries, oil tankers, cargo/container vessels), and aircraft (planes & helicopters).
 * Skips any transport mode whose feature flag is off (e.g. trams, metro).
 */
function buildShowcaseWorld(game, opts = {}) {
  const s = game.state, M = s.map, W = M.width, H = M.height;
  const target = opts.vehicles || 8000;
  const progress = opts.progress || (() => {});
  const g = game;

  // Modern showcase era with all historic & modern models available concurrently.
  s.date.year = 2024;
  setSetting(s, 'neverExpireVehicles', true);
  setSetting(s, 'articulatedRV', true);
  s.company.money = 1e12;
  s.company.maxLoan = 0;

  const T = (x, y) => M.tiles[y * W + x];
  const inMap = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1;
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const steepOn = featureOn('steepLand');
  const isSteep = (x, y) => steepOn && isSteepTile(M, x, y);

  const stats = {
    buses: 0, mailTrucks: 0, freightTrucks: 0,
    railLines: 0, railPassTrains: 0, railFreightTrains: 0,
    elecLines: 0, monoLines: 0, maglevLines: 0,
    ships: 0, shipRoutes: 0, aircraft: 0, airports: 0,
    roadFail: 0, railFail: 0, shipFail: 0, airFail: 0,
  };

  const bought = [];
  // A road depot releases vehicles one by one, so hundreds in one depot leave the map empty for minutes.
  // Cap each road depot at DEPOT_CAP vehicles and overflow into fresh depots built right next to the road.
  const DEPOT_CAP = 14;
  const depotUse = new Map(); // depot id -> vehicles bought there
  const depotOverflow = new Map(); // original depot id -> current overflow depot id
  const overflowDepot = (depotId) => {
    const d = s.depots.find((q) => q.id === depotId);
    if (!d) return depotId;
    for (let rad = 1; rad <= 14; rad++) {
      for (let y = d.y - rad; y <= d.y + rad; y++) {
        for (let x = d.x - rad; x <= d.x + rad; x++) {
          if (!inMap(x, y) || !T(x, y).road || T(x, y).building) continue;
          for (const [dx, dy, bit] of [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]]) {
            const bx = x - dx, by = y - dy;
            if (!inMap(bx, by)) continue;
            const bt = T(bx, by);
            if (bt.road || bt.rail || bt.building || bt.terrain === 'water' || isSteep(bx, by)) continue;
            const r = g.buildDepot(bx, by, 'road', bit);
            if (r.ok) return r.depotId;
          }
        }
      }
    }
    return depotId;
  };
  const buy = (depotId0, buyOpts, orders) => {
    let depotId = depotId0;
    const dep0 = s.depots.find((q) => q.id === depotId0);
    if (dep0 && dep0.kind === 'road') {
      depotId = depotOverflow.get(depotId0) ?? depotId0;
      if ((depotUse.get(depotId) || 0) >= DEPOT_CAP) {
        depotId = overflowDepot(depotId0);
        depotOverflow.set(depotId0, depotId);
        stats.overflowDepots = (stats.overflowDepots || 0) + 1;
      }
    }
    const r = g.buyVehicle(depotId, buyOpts);
    if (!r.ok) { stats.buyErr = r.error; return false; }
    depotUse.set(depotId, (depotUse.get(depotId) || 0) + 1);
    const or = g.setOrders(r.vehicle.id, orders);
    if (!or.ok) { stats.orderErr = or.error; return false; }
    bought.push(r.vehicle.id);
    return true;
  };
  const canBuyModel = (id) => {
    const m = MODEL_BY_ID[id];
    return !!m && purchasable(m, s.date.year, true) && modelAvailable(s, m, null);
  };

  // Largest towns first; towns[0] is also where app.centerOnInterest() opens the camera.
  const towns = s.towns.slice().sort((p, q) => q.population - p.population || p.id - q.id);
  const topTown = towns[0] || { x: W >> 1, y: H >> 1, id: 0, population: 0 };

  // =========================================================================
  // 1. AIRPORTS & AIRCRAFT (planes + helicopters)
  // =========================================================================
  const airTarget = Math.min(180, Math.round(target * 0.022));
  const airports = [];
  const helipads = [];

  function clearFootprint(x0, y0, w, h) {
    if (x0 < 2 || y0 < 2 || x0 + w >= W - 2 || y0 + h >= H - 2) return false;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const t = T(x0 + dx, y0 + dy);
        if (t.terrain === 'water' || t.rail || t.road || isSteep(x0 + dx, y0 + dy)) return false;
        if (t.building && t.building.type !== 'house') return false;
      }
    }
    return true;
  }

  function placeAirportNear(town, type, minR = 5, maxR = 22) {
    const dims = { international: [7, 7], metropolitan: [6, 6], city: [6, 4], commuter: [5, 4], small: [4, 3], helistation: [4, 2], helidepot: [2, 2], heliport: [1, 1] };
    const [w, h] = dims[type] || [6, 4];
    for (let r = minR; r <= maxR; r += 2) {
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2;
        const x = Math.round(town.x + Math.cos(ang) * r - w / 2);
        const y = Math.round(town.y + Math.sin(ang) * r - h / 2);
        if (!clearFootprint(x, y, w, h)) continue;
        const res = g.buildAirport(x, y, { type, levelGround: true });
        if (res.ok && res.stationId != null && res.depotId != null) {
          return { stationId: res.stationId, depotId: res.depotId, x, y, type, town };
        }
      }
    }
    return null;
  }

  const airportCycle = ['international', 'metropolitan', 'city', 'metropolitan', 'city', 'commuter', 'small', 'city', 'metropolitan', 'commuter', 'small', 'city', 'metropolitan', 'city'];
  for (let i = 0; i < towns.length && airports.length < 14; i++) {
    const type = airportCycle[airports.length % airportCycle.length];
    const ap = placeAirportNear(towns[i], type, 5, 22);
    if (ap) { airports.push(ap); stats.airports++; }
    else stats.airFail++;
  }
  for (let i = 0; i < towns.length && helipads.length < 6; i++) {
    const htype = i % 2 === 0 ? 'helidepot' : 'helistation';
    const hp = placeAirportNear(towns[i], htype, 4, 16);
    if (hp) { helipads.push(hp); stats.airports++; }
  }

  const largePlanes = ['ac_b777', 'ac_il86', 'ac_a320', 'ac_ssj100', 'air_widebody_ng'].filter(canBuyModel);
  const smallPlanes = ['ac_li2', 'ac_il14', 'ac_tu104', 'ac_tu134', 'air_turboprop'].filter(canBuyModel);
  const allPlanes = [...largePlanes, ...smallPlanes];
  const heliModels = ['ac_tricario', 'ac_guru_x2'].filter(canBuyModel);

  const airStart = bought.length;
  if (airports.length >= 2 && allPlanes.length) {
    let pIdx = 0;
    for (let i = 0; i < airports.length && bought.length - airStart < airTarget - 24; i++) {
      const a = airports[i];
      const b = airports[(i + 1) % airports.length];
      const c = airports[(i + 3) % airports.length];
      for (const peer of (b !== a ? (c !== a && c !== b ? [b, c] : [b]) : [])) {
        if (bought.length - airStart >= airTarget - 24) break;
        const pool = allPlanes.filter((id) => {
          const m = MODEL_BY_ID[id];
          return vehicleFitsAirport(m, a.type) && vehicleFitsAirport(m, peer.type);
        });
        if (!pool.length) continue;
        const count = i === 0 ? 4 : 3;
        for (let k = 0; k < count && bought.length - airStart < airTarget - 24; k++) {
          const modelId = pool[pIdx++ % pool.length];
          const cargoId = k % 3 === 2 ? 'MAIL' : 'PASS';
          if (buy(a.depotId, { modelId, cargoId }, [{ stationId: a.stationId }, { stationId: peer.stationId }])) stats.aircraft++;
        }
      }
    }
  }
  const heliHubs = [...helipads, ...airports.slice(0, 4)];
  if (heliHubs.length >= 2 && heliModels.length) {
    let hIdx = 0;
    for (let i = 0; i < helipads.length && bought.length - airStart < airTarget; i++) {
      const a = helipads[i];
      const peer = heliHubs.find((h) => h.stationId !== a.stationId && dist(h, a) >= 12);
      if (!peer) continue;
      for (let k = 0; k < 4 && bought.length - airStart < airTarget; k++) {
        const modelId = heliModels[hIdx++ % heliModels.length];
        const cargoId = k === 3 ? 'MAIL' : 'PASS';
        if (buy(a.depotId, { modelId, cargoId }, [{ stationId: a.stationId }, { stationId: peer.stationId }])) stats.aircraft++;
      }
    }
  }
  progress(0.08, 'Airports and aircraft');

  // =========================================================================
  // 2. WATER BASINS, DOCKS & SHIPS (ferries, oil tankers, cargo/container)
  // =========================================================================
  const shipTarget = Math.min(200, Math.round(target * 0.025));
  const basinOf = new Int32Array(W * H).fill(-1);
  const basins = [];
  for (let i = 0; i < W * H; i++) {
    if (basinOf[i] !== -1 || M.tiles[i].terrain !== 'water') continue;
    const id = basins.length;
    const q = [i];
    basinOf[i] = id;
    let minX = W, maxX = 0, minY = H, maxY = 0;
    for (let p = 0; p < q.length; p++) {
      const c = q[p], x = c % W, y = (c - x) / W;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (basinOf[ni] === -1 && M.tiles[ni].terrain === 'water') { basinOf[ni] = id; q.push(ni); }
      }
    }
    basins.push({ id, size: q.length, span: (maxX - minX) + (maxY - minY), tiles: q });
  }
  const largeBasins = basins.filter((b) => b.size >= 200 && b.span >= 28).sort((a, b) => b.size - a.size);

  function shoreCandidates(basinId, cx, cy, maxR = 26) {
    const out = [];
    const x0 = Math.max(2, cx - maxR), x1 = Math.min(W - 3, cx + maxR);
    const y0 = Math.max(2, cy - maxR), y1 = Math.min(H - 3, cy + maxR);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = T(x, y);
        if (t.terrain === 'water' || t.building || t.road || t.rail || isSteep(x, y)) continue;
        let touchesBasin = false;
        for (const [dx, dy] of DIRS) {
          if (basinOf[(y + dy) * W + (x + dx)] === basinId) { touchesBasin = true; break; }
        }
        if (touchesBasin) out.push({ x, y, d: Math.abs(x - cx) + Math.abs(y - cy) });
      }
    }
    out.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    return out;
  }

  function buildDockAt(cands) {
    for (const c of cands.slice(0, 20)) {
      const r = g.buildDock(c.x, c.y);
      if (r.ok) return { stationId: r.stationId, x: c.x, y: c.y };
    }
    return null;
  }

  function buildShipDepotOnBasin(basin, nearX, nearY) {
    const cands = [];
    for (let i = 0; i < basin.tiles.length; i += Math.max(1, (basin.tiles.length / 120) | 0)) {
      const k = basin.tiles[i], x = k % W, y = (k - x) / W;
      if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) continue;
      const t = T(x, y);
      if (t.building || t.road || t.rail) continue;
      cands.push({ x, y, d: Math.abs(x - nearX) + Math.abs(y - nearY) });
    }
    cands.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    for (const c of cands.slice(0, 25)) {
      const r = g.buildShipDepot(c.x, c.y);
      if (r.ok) return { depotId: r.depotId, x: c.x, y: c.y };
    }
    return null;
  }

  const priorityWoodTargets = [];
  const priorityOilTargets = [];
  const shipFeederHooks = [];
  const shipStart = bought.length;

  const ferryModels = ['ship_ferry', 'ship_hydrofoil'].filter(canBuyModel);
  const cargoShipModels = ['ship_cargo', 'ship_panamax'].filter(canBuyModel);
  const oilShipModels = ['ship_oiltanker'].filter(canBuyModel);

  for (const basin of largeBasins) {
    if (bought.length - shipStart >= shipTarget) break;
    const bId = basin.id;
    const basinTowns = towns.filter((t) => shoreCandidates(bId, t.x, t.y, 18).length > 0);
    const basinInds = s.industries.filter((ind) => shoreCandidates(bId, ind.x + 1, ind.y + 1, 5).length > 0);
    const oilWells = basinInds.filter((i) => i.typeId === 'oil_wells');
    let refineries = basinInds.filter((i) => i.typeId === 'refinery');
    const goodProds = basinInds.filter((i) => i.typeId === 'sawmill' || i.typeId === 'refinery' || i.typeId === 'factory');

    let depot = null;
    const ensureDepot = (nx, ny) => {
      if (!depot) depot = buildShipDepotOnBasin(basin, nx, ny);
      return depot;
    };

    // (a) Oil tanker route; fund a coastal refinery across the basin if none exists nearby
    if (oilWells.length && oilShipModels.length && bought.length - shipStart < shipTarget) {
      const ow = oilWells[0];
      const owDock = buildDockAt(shoreCandidates(bId, ow.x + 1, ow.y + 1, 4));
      if (owDock) {
        if (!refineries.length) {
          const farShore = basin.tiles
            .map((k) => ({ x: k % W, y: (k - (k % W)) / W }))
            .filter((p) => Math.abs(p.x - owDock.x) + Math.abs(p.y - owDock.y) >= 24)
            .sort((a, b) => (Math.abs(b.x - owDock.x) + Math.abs(b.y - owDock.y)) - (Math.abs(a.x - owDock.x) + Math.abs(a.y - owDock.y)));
          for (const wt of farShore.slice(0, 60)) {
            let placed = null;
            for (const [ox, oy] of [[1, -3], [1, 1], [-4, 0], [0, 1]]) {
              const rx = wt.x + ox, ry = wt.y + oy;
              if (rx < 3 || ry < 3 || rx >= W - 6 || ry >= H - 6) continue;
              const fr = g.fundIndustry('refinery', rx, ry);
              if (fr.ok && fr.industry) { placed = s.industries.find((x) => x.id === fr.industry.id); break; }
            }
            if (placed) { refineries = [placed]; break; }
          }
        }
        const ref = refineries.find((r) => dist(r, ow) >= 10);
        if (ref) {
          const refDock = buildDockAt(shoreCandidates(bId, ref.x + 1, ref.y + 1, 4));
          const dep = refDock ? ensureDepot(owDock.x, owDock.y) : null;
          if (refDock && dep) {
            const path = findShipPath(M, { x: dep.x, y: dep.y }, shipGoals(M, findStation(s, owDock.stationId)));
            const path2 = findShipPath(M, { x: owDock.x, y: owDock.y }, shipGoals(M, findStation(s, refDock.stationId)));
            if (path && path2) {
              for (let k = 0; k < 4 && bought.length - shipStart < shipTarget; k++) {
                if (buy(dep.depotId, { modelId: oilShipModels[k % oilShipModels.length], cargoId: 'OIL' }, [{ stationId: owDock.stationId }, { stationId: refDock.stationId }])) stats.ships++;
              }
              stats.shipRoutes++;
            }
          }
        }
      }
    }

    // (b) Cargo/container GOOD ship route: coastal sawmill/refinery/factory -> coastal town dock
    if (goodProds.length && basinTowns.length && cargoShipModels.length && bought.length - shipStart < shipTarget) {
      const gp = goodProds[0];
      const bt = basinTowns.find((t) => dist(t, gp) >= 10) || basinTowns[0];
      const gpDock = buildDockAt(shoreCandidates(bId, gp.x + 1, gp.y + 1, 4));
      const twDock = gpDock ? buildDockAt(shoreCandidates(bId, bt.x, bt.y, 12)) : null;
      const dep = twDock ? ensureDepot(gpDock.x, gpDock.y) : null;
      if (gpDock && twDock && dep) {
        const p1 = findShipPath(M, { x: dep.x, y: dep.y }, shipGoals(M, findStation(s, gpDock.stationId)));
        const p2 = findShipPath(M, { x: gpDock.x, y: gpDock.y }, shipGoals(M, findStation(s, twDock.stationId)));
        if (p1 && p2) {
          if (gp.typeId === 'sawmill') priorityWoodTargets.push(gp);
          if (gp.typeId === 'refinery') priorityOilTargets.push(gp);
          for (let k = 0; k < 4 && bought.length - shipStart < shipTarget; k++) {
            if (buy(dep.depotId, { modelId: cargoShipModels[k % cargoShipModels.length], cargoId: 'GOOD' }, [{ stationId: gpDock.stationId }, { stationId: twDock.stationId }])) stats.ships++;
          }
          stats.shipRoutes++;
        }
      }
    }

    // (c) Passenger ferry / hydrofoil route on large basins touching a town
    if (basinTowns.length && ferryModels.length && bought.length - shipStart < shipTarget) {
      const tA = basinTowns[0];
      const dockA = buildDockAt(shoreCandidates(bId, tA.x, tA.y, 14));
      if (dockA) {
        let dockB = null;
        let feederTown = null;
        if (basinTowns.length >= 2) {
          const tB = basinTowns[1];
          dockB = buildDockAt(shoreCandidates(bId, tB.x, tB.y, 14));
        }
        if (!dockB) {
          const farTile = basin.tiles
            .map((k) => ({ x: k % W, y: (k - (k % W)) / W }))
            .filter((p) => Math.abs(p.x - dockA.x) + Math.abs(p.y - dockA.y) >= 22)
            .sort((a, b) => (Math.abs(b.x - dockA.x) + Math.abs(b.y - dockA.y)) - (Math.abs(a.x - dockA.x) + Math.abs(a.y - dockA.y)))[0];
          if (farTile) {
            dockB = buildDockAt(shoreCandidates(bId, farTile.x, farTile.y, 14));
            if (dockB) feederTown = towns.slice().sort((p, q) => dist(p, dockB) - dist(q, dockB))[0];
          }
        }
        const dep = dockB ? ensureDepot(dockA.x, dockA.y) : null;
        if (dockB && dep && dist(dockA, dockB) >= 12) {
          const p1 = findShipPath(M, { x: dep.x, y: dep.y }, shipGoals(M, findStation(s, dockA.stationId)));
          const p2 = findShipPath(M, { x: dockA.x, y: dockA.y }, shipGoals(M, findStation(s, dockB.stationId)));
          if (p1 && p2) {
            for (let k = 0; k < 5 && bought.length - shipStart < shipTarget; k++) {
              if (buy(dep.depotId, { modelId: ferryModels[k % ferryModels.length], cargoId: 'PASS' }, [{ stationId: dockA.stationId }, { stationId: dockB.stationId }])) stats.ships++;
            }
            if (feederTown) shipFeederHooks.push({ dockStationId: dockB.stationId, x: dockB.x, y: dockB.y, town: feederTown });
            stats.shipRoutes++;
          }
        }
      }
    }
  }
  progress(0.16, 'Docks and ships');

  // =========================================================================
  // 3. ROAD NETWORK: multi-type roads, buses, mail trucks, all freight trucks
  // =========================================================================
  const roadOk = (x, y) => {
    if (!inMap(x, y)) return false;
    const t = T(x, y);
    if (t.terrain === 'water' || t.rail || isSteep(x, y)) return false;
    if (t.building) return !!t.road && t.building.type === 'road';
    return true;
  };
  const roadCost = (x, y, px, py) => {
    const t = T(x, y);
    if (t.road) return 1;
    return 4 + Math.abs(t.height - T(px, py).height) * 25 + (t.height !== 0 ? 1 : 0);
  };
  const usedRoadStopTiles = new Set();

  function nearRoadTile(pt) {
    let bst = null;
    for (let y = pt.y - 10; y <= pt.y + 10; y++) {
      for (let x = pt.x - 10; x <= pt.x + 10; x++) {
        if (!inMap(x, y)) continue;
        const tt = T(x, y);
        if (!tt.road || tt.building) continue;
        const d = Math.abs(x - pt.x) + Math.abs(y - pt.y);
        if (!bst || d < bst.d) bst = { x, y, d };
      }
    }
    if (!bst && pt.raw && roadOk(pt.x, pt.y)) return { x: pt.x, y: pt.y, d: 0 };
    return bst;
  }

  function buildRoadLink(a, b, roadType = 'avenue') {
    const pa = nearRoadTile(a), pb = nearRoadTile(b);
    if (!pa || !pb) return null;
    const path = runAstar(W, H, pa.x, pa.y, pb.x, pb.y, roadOk, roadCost, 120000);
    if (!path) return null;
    let r = g.buildRoadPath(path, { roadType });
    if (!r.ok && r.error !== 'Already built') r = g.buildRoadPath(path, { roadType, levelGround: true });
    if (!r.ok && r.error !== 'Already built') {
      r = g.buildRoadPath(path);
      if (!r.ok && r.error !== 'Already built') return null;
    }
    return path;
  }

  function roadStopNear(cx, cy, kind, rad = 14, existing = [], minGap = 3, requireAccept = null, joinStationId = null) {
    const c = [];
    for (let y = cy - rad; y <= cy + rad; y++) {
      for (let x = cx - rad; x <= cx + rad; x++) {
        if (!inMap(x, y)) continue;
        const t = T(x, y);
        if ((t.road === 5 || t.road === 10) && !t.building && !usedRoadStopTiles.has(y * W + x)) {
          if (existing.some((e) => Math.abs(e.x - x) + Math.abs(e.y - y) < minGap)) continue;
          c.push({ x, y, d: Math.abs(x - cx) + Math.abs(y - cy) });
        }
      }
    }
    c.sort((p, q) => p.d - q.d || p.y - q.y || p.x - q.x);
    for (const q of c.slice(0, 35)) {
      const sopts = joinStationId != null ? { joinStationId } : undefined;
      const r = g.buildRoadStop(q.x, q.y, kind, sopts);
      if (!r.ok) continue;
      if (requireAccept) {
        const st = findStation(s, r.stationId);
        if (!st || !st.accepts || !st.accepts[requireAccept]) {
          usedRoadStopTiles.add(q.y * W + q.x);
          continue;
        }
      }
      usedRoadStopTiles.add(q.y * W + q.x);
      return { stationId: r.stationId, x: q.x, y: q.y };
    }
    return null;
  }

  function roadDepotNear(path, fallbackX, fallbackY) {
    if (path && path.length) {
      const step = Math.max(1, (path.length / 12) | 0);
      for (let i = 0; i < path.length; i += step) {
        const p = path[i];
        for (const [dx, dy, bit] of [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]]) {
          const x = p.x - dx, y = p.y - dy;
          if (!inMap(x, y)) continue;
          const t = T(x, y);
          if (t.road || t.rail || t.building || t.terrain === 'water' || isSteep(x, y)) continue;
          const r = g.buildDepot(x, y, 'road', bit);
          if (r.ok) return r.depotId;
        }
      }
    }
    for (let y = fallbackY - 12; y <= fallbackY + 12; y++) {
      for (let x = fallbackX - 12; x <= fallbackX + 12; x++) {
        if (!inMap(x, y)) continue;
        const t = T(x, y);
        if (!t.road || t.building) continue;
        for (const [dx, dy, bit] of [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]]) {
          const bx = x - dx, by = y - dy;
          if (!inMap(bx, by)) continue;
          const bt = T(bx, by);
          if (bt.road || bt.rail || bt.building || bt.terrain === 'water' || isSteep(bx, by)) continue;
          const r = g.buildDepot(bx, by, 'road', bit);
          if (r.ok) return r.depotId;
        }
      }
    }
    return null;
  }

  const townBusStops = new Map();
  const townTruckStops = new Map();
  const townRoadDepots = new Map();

  for (const t of towns) {
    const bStops = [];
    const existingStraight = roadStopNear(t.x, t.y, 'bus', 14, [], 3);
    if (existingStraight) bStops.push(existingStraight);
    for (const [ox, oy] of [[-7, -5], [7, 5], [-6, 6], [6, -6]]) {
      if (bStops.length >= 4) break;
      const st = roadStopNear(t.x + ox, t.y + oy, 'bus', 10, bStops, 4);
      if (st) bStops.push(st);
    }
    if (bStops.length < 2) {
      for (const dy of [-5, 5, -8, 8]) {
        const ax = Math.max(3, t.x - 4), bx = Math.min(W - 4, t.x + 4), y = Math.max(3, Math.min(H - 4, t.y + dy));
        const r = g.buildRoad(ax, y, bx, y, { roadType: 'avenue' });
        if (r.ok) {
          const st = roadStopNear(t.x, y, 'bus', 6, bStops, 3);
          if (st) bStops.push(st);
        }
        if (bStops.length >= 2) break;
      }
    }
    townBusStops.set(t.id, bStops);

    const tStops = [];
    const ts1 = roadStopNear(t.x, t.y, 'truck', 14, bStops, 2, 'GOOD') || roadStopNear(t.x, t.y, 'truck', 16, bStops, 2);
    if (ts1) tStops.push(ts1);
    const ts2 = roadStopNear(t.x + 5, t.y - 5, 'truck', 14, [...bStops, ...tStops], 3, 'GOOD');
    if (ts2) tStops.push(ts2);
    townTruckStops.set(t.id, tStops);

    const dep = roadDepotNear(null, t.x, t.y);
    if (dep != null) townRoadDepots.set(t.id, dep);
  }

  for (const fh of shipFeederHooks) {
    const dockBus = roadStopNear(fh.x, fh.y, 'bus', 3, [], 1, null, fh.dockStationId);
    const tStops = townBusStops.get(fh.town.id) || [];
    if (dockBus && tStops.length) {
      const path = buildRoadLink(tStops[0], { x: dockBus.x, y: dockBus.y, raw: 1 }, 'street');
      const dep = path ? (roadDepotNear(path, fh.town.x, fh.town.y) ?? townRoadDepots.get(fh.town.id)) : null;
      if (dep != null) {
        const busM = canBuyModel('bus_express') ? 'bus_express' : 'bus_city';
        for (let k = 0; k < 3; k++) {
          if (buy(dep, { modelId: busM, cargoId: 'PASS' }, [
            { stationId: tStops[0].stationId },
            { stationId: dockBus.stationId, unload: 'transfer', load: 'none' },
          ])) stats.buses++;
        }
      }
    }
  }

  const townPairs = [];
  const seenPair = new Set();
  for (const a of towns) {
    const near = towns
      .filter((b) => b !== a && dist(a, b) >= 12 && dist(a, b) <= 340)
      .sort((p, q) => dist(a, p) - dist(a, q) || p.id - q.id)
      .slice(0, 4);
    for (const b of near) {
      const k = Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id);
      if (seenPair.has(k)) continue;
      seenPair.add(k);
      townPairs.push([a, b]);
    }
  }

  const roadTypes = ['highway', 'boulevard', 'avenue', 'street'];
  const busModels = [
    'bus_city', 'bus_express', 'bus_modern', 'bus_minishuttle', 'bus_doubledecker',
    'bus_artic_brt', 'bus_lowfloor_ev', 'bus_express_coach', 'bus_hydrogen', 'bus_artic',
  ].filter(canBuyModel);

  const interTownRoutes = [];
  for (let idx = 0; idx < townPairs.length; idx++) {
    const [a, b] = townPairs[idx];
    const saList = townBusStops.get(a.id) || [];
    const sbList = townBusStops.get(b.id) || [];
    if (!saList.length || !sbList.length) continue;
    const sa = saList[idx % saList.length];
    const sb = sbList[idx % sbList.length];
    const rt = roadTypes[idx % roadTypes.length];
    const path = buildRoadLink({ x: sa.x, y: sa.y, raw: 1 }, { x: sb.x, y: sb.y, raw: 1 }, rt);
    if (!path) { stats.roadFail++; continue; }
    const dep = roadDepotNear(path, a.x, a.y) ?? townRoadDepots.get(a.id);
    if (dep == null) continue;
    interTownRoutes.push({ a, b, sa: sa.stationId, sb: sb.stationId, dep });
  }

  const intraTownRoutes = [];
  for (const t of towns) {
    const stops = townBusStops.get(t.id) || [];
    if (stops.length < 2) continue;
    for (let i = 0; i < stops.length - 1; i++) {
      const sa = stops[i], sb = stops[i + 1];
      const path = buildRoadLink({ x: sa.x, y: sa.y, raw: 1 }, { x: sb.x, y: sb.y, raw: 1 }, i % 2 === 0 ? 'boulevard' : 'avenue');
      if (!path) continue;
      const dep = townRoadDepots.get(t.id) ?? roadDepotNear(path, t.x, t.y);
      if (dep != null) intraTownRoutes.push({ t, sa: sa.stationId, sb: sb.stationId, dep });
    }
  }

  const busTarget = Math.round(target * 0.30);
  const allBusRoutes = [...intraTownRoutes.slice(0, 6), ...interTownRoutes, ...intraTownRoutes.slice(6)];
  let bModIdx = 0;
  for (let round = 0; round < 6 && stats.buses < busTarget && allBusRoutes.length; round++) {
    for (const r of allBusRoutes) {
      if (stats.buses >= busTarget) break;
      const per = Math.min(14, Math.max(4, Math.ceil(busTarget / Math.max(1, allBusRoutes.length * 2))));
      for (let i = 0; i < per && stats.buses < busTarget; i++) {
        const modelId = busModels[bModIdx++ % busModels.length];
        if (buy(r.dep, { modelId, cargoId: 'PASS' }, [{ stationId: r.sa }, { stationId: r.sb }])) stats.buses++;
      }
    }
  }
  progress(0.42, 'Bus lines');

  const mailTarget = Math.round(target * 0.06);
  const mailModels = ['trk_mail', 'trk_ev_courier'].filter(canBuyModel);
  if (mailModels.length && allBusRoutes.length) {
    let mIdx = 0;
    for (let round = 0; round < 3 && stats.mailTrucks < mailTarget; round++) {
      for (const r of allBusRoutes) {
        if (stats.mailTrucks >= mailTarget) break;
        for (let i = 0; i < 4 && stats.mailTrucks < mailTarget; i++) {
          const modelId = mailModels[mIdx++ % mailModels.length];
          if (buy(r.dep, { modelId, cargoId: 'MAIL' }, [{ stationId: r.sa }, { stationId: r.sb }])) stats.mailTrucks++;
        }
      }
    }
  }
  progress(0.50, 'Mail trucks');

  const truckTarget = Math.round(target * 0.27);
  const truckCatalog = {
    COAL: ['trk_bulk', 'trk_heavy', 'trk_artic'].filter(canBuyModel),
    IORE: ['trk_mining_dumper', 'trk_bulk', 'trk_heavy', 'trk_artic'].filter(canBuyModel),
    WOOD: ['trk_log', 'trk_heavy'].filter(canBuyModel),
    OIL: ['trk_tanker'].filter(canBuyModel),
    GRAI: ['trk_bulk', 'trk_heavy', 'trk_artic'].filter(canBuyModel),
    LVST: ['trk_cattle'].filter(canBuyModel),
    STEL: ['trk_steel_flatbed', 'trk_steel', 'trk_heavy'].filter(canBuyModel),
    GOOD: ['trk_container_semi', 'trk_goods'].filter(canBuyModel),
  };

  const freightSpecs = [];
  const prioSet = new Set([...priorityWoodTargets.map((i) => i.id), ...priorityOilTargets.map((i) => i.id)]);
  for (const p of s.industries) {
    const ent = TYPE[p.typeId];
    if (ent) {
      const acc = s.industries
        .filter((q) => q.typeId === ent[0])
        .sort((u, v) => dist(p, u) - dist(p, v) || u.id - v.id)[0];
      if (acc && dist(p, acc) < 120) {
        const prio = (dist(p, topTown) < 85 || prioSet.has(acc.id)) ? 0 : 1;
        freightSpecs.push({ prio, p, q: acc, cargo: ent[1], toTown: false });
      }
    }
    if (p.typeId === 'farm') {
      const acc = s.industries
        .filter((q) => q.typeId === 'factory')
        .sort((u, v) => dist(p, u) - dist(p, v) || u.id - v.id)[0];
      if (acc && dist(p, acc) < 120) {
        freightSpecs.push({ prio: dist(p, topTown) < 95 ? 0 : 1, p, q: acc, cargo: 'LVST', toTown: false });
      }
    }
    if (p.typeId === 'steel_mill') {
      const acc = s.industries
        .filter((q) => q.typeId === 'factory')
        .sort((u, v) => dist(p, u) - dist(p, v) || u.id - v.id)[0];
      if (acc && dist(p, acc) < 120) {
        freightSpecs.push({ prio: dist(p, topTown) < 95 ? 0 : 1, p, q: acc, cargo: 'STEL', toTown: false });
      }
    }
    if (p.typeId === 'sawmill' || p.typeId === 'refinery' || p.typeId === 'factory') {
      const t = towns
        .filter((tw) => (townTruckStops.get(tw.id) || []).length > 0)
        .sort((u, v) => dist(p, u) - dist(p, v) || u.id - v.id)[0];
      if (t && dist(p, t) < 130) {
        freightSpecs.push({ prio: (t === topTown || dist(p, topTown) < 85) ? 0 : 1, p, q: t, cargo: 'GOOD', toTown: true });
      }
    }
  }
  freightSpecs.sort((a, b) => a.prio - b.prio || dist(a.p, a.q) - dist(b.p, b.q) || a.p.id - b.p.id);

  const byCargo = new Map();
  for (const spec of freightSpecs) {
    if (!byCargo.has(spec.cargo)) byCargo.set(spec.cargo, []);
    byCargo.get(spec.cargo).push(spec);
  }
  const cargoOrder = ['GOOD', 'OIL', 'COAL', 'IORE', 'WOOD', 'GRAI', 'LVST', 'STEL'];
  const interleavedSpecs = [];
  for (let round = 0; ; round++) {
    let added = false;
    for (const c of cargoOrder) {
      const list = byCargo.get(c);
      if (list && round < list.length) { interleavedSpecs.push(list[round]); added = true; }
    }
    if (!added) break;
  }

  let fModIdx = 0;
  for (const spec of interleavedSpecs) {
    if (stats.freightTrucks >= truckTarget) break;
    const models = truckCatalog[spec.cargo];
    if (!models || !models.length) continue;
    const srcPt = { x: spec.p.x + 1, y: Math.min(H - 2, spec.p.y + (spec.p.h || 1)), raw: 1 };
    const dstPt = spec.toTown
      ? { x: townTruckStops.get(spec.q.id)[0].x, y: townTruckStops.get(spec.q.id)[0].y, raw: 1 }
      : { x: spec.q.x + 1, y: Math.min(H - 2, spec.q.y + (spec.q.h || 1)), raw: 1 };
    const path = buildRoadLink(srcPt, dstPt, spec.cargo === 'GOOD' ? 'avenue' : 'street');
    if (!path) { stats.roadFail++; continue; }
    const sa = roadStopNear(spec.p.x + 1, spec.p.y + (spec.p.h || 1), 'truck', 10);
    const sb = spec.toTown
      ? townTruckStops.get(spec.q.id)[0]
      : roadStopNear(spec.q.x + 1, spec.q.y + (spec.q.h || 1), 'truck', 10);
    if (!sa || !sb) continue;
    const dep = roadDepotNear(path, srcPt.x, srcPt.y);
    if (dep == null) continue;
    const per = spec.prio === 0 ? 12 : 9;
    for (let i = 0; i < per && stats.freightTrucks < truckTarget; i++) {
      const modelId = models[fModIdx++ % models.length];
      if (buy(dep, { modelId, cargoId: spec.cargo }, [{ stationId: sa.stationId }, { stationId: sb.stationId }])) {
        stats.freightTrucks++;
      }
    }
  }
  progress(0.68, 'Freight trucks');

  // =========================================================================
  // 4. DOUBLE-TRACK SIGNALLED RAIL LINES (Plain, Electric, Monorail, Maglev)
  // =========================================================================
  const trainBudget = Math.max(400, target - bought.length);
  const reservedRail = new Set();

  // Rail may cross a straight road tile at a right angle (level crossing); runRailAstar re-validates
  // the direction of every crossing and bans offenders, so roads built earlier do not wall off towns.
  const banned = new Set();
  const railOk = (x, y) => {
    if (!inMap(x, y)) return false;
    const k = y * W + x;
    if (reservedRail.has(k) || banned.has(k)) return false;
    const t = T(x, y);
    if (t.terrain === 'water' || t.building || t.rail || isSteep(x, y)) return false;
    if (t.road) return t.road === 10 || t.road === 5; // straight road only (E|W or N|S)
    return true;
  };
  const railCost = (x, y, px, py) => 1 + 25 * Math.abs(T(x, y).height - T(px, py).height) + (T(x, y).road ? 12 : 0);
  const RAIL_TURN_COST = 6;
  const RDIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  function runRailAstar(sx, sy, tx, ty, limit, startDir = -1, endDir = -1) {
    banned.clear();
    // Enforce >=3-tile straight legs between 90-degree turns (run >= 2) and keep straight approaches
    // on both sides of road crossings so railways form smooth wide curves instead of jagged 1-tile hairpins.
    const findHeaded = () => {
      const gs = new Map();
      const prev = new Map();
      const open = new Heap();
      const initD = startDir >= 0 ? [startDir] : [0, 1, 2, 3];
      const sBase = sy * W + sx;
      for (const d of initD) {
        const st = (sBase * 4 + d) * 3 + 2;
        gs.set(st, 0);
        open.push([Math.abs(tx - sx) + Math.abs(ty - sy), st]);
      }
      let n = 0;
      const gKey = ty * W + tx;
      while (open.size && n++ < limit) {
        const [, st] = open.pop();
        const run = st % 3;
        const base = (st - run) / 3;
        const hd = base & 3, ti = base >>> 2;
        if (ti === gKey && (endDir < 0 || hd === endDir)) {
          const path = [];
          let c = st;
          while (c !== undefined) {
            const pti = ((c - (c % 3)) / 3) >>> 2;
            path.push({ x: pti % W, y: (pti / W) | 0 });
            c = prev.get(c);
          }
          return path.reverse();
        }
        const x = ti % W, y = (ti / W) | 0;
        const gk = gs.get(st);
        const tHere = T(x, y);
        const px = x - RDIRS[hd][0], py = y - RDIRS[hd][1];
        const prevRoad = inMap(px, py) && !!T(px, py).road;
        for (let nd = 0; nd < 4; nd++) {
          if (nd === ((hd + 2) & 3)) continue; // never U-turn back
          const turning = nd !== hd;
          // Hard-forbid 1-tile hairpins (run < 1) and turning on road tiles; strongly prefer >=3-tile legs (run >= 2).
          if (turning && (run < 1 || tHere.road)) continue;
          const nx = x + RDIRS[nd][0], ny = y + RDIRS[nd][1];
          if (!(nx === tx && ny === ty) && !railOk(nx, ny)) continue;
          const nrun = turning ? 0 : Math.min(2, run + 1);
          const nst = ((ny * W + nx) * 4 + nd) * 3 + nrun;
          let turnPen = turning ? RAIL_TURN_COST : 0;
          if (turning && run < 2) turnPen += 18;
          if (turning && (prevRoad || T(nx, ny).road)) turnPen += 16;
          const ng = gk + railCost(nx, ny, x, y) + turnPen;
          const old = gs.get(nst);
          if (old !== undefined && old <= ng) continue;
          gs.set(nst, ng);
          prev.set(nst, st);
          open.push([ng + Math.abs(tx - nx) + Math.abs(ty - ny), nst]);
        }
      }
      return null;
    };
    for (let attempt = 0; attempt < 8; attempt++) {
      const path = findHeaded();
      if (!path) return null;
      let bad = -1;
      for (let i = 1; i < path.length - 1 && bad < 0; i++) {
        const t = T(path[i].x, path[i].y);
        if (!t.road) continue;
        const a = path[i - 1], b = path[i + 1];
        const straight = a.x === b.x || a.y === b.y;
        const horizRail = a.y === b.y;
        const roadHoriz = t.road === 10;
        if (!straight || horizRail === roadHoriz || T(a.x, a.y).road || T(b.x, b.y).road) bad = i;
      }
      const last = path[path.length - 1], first = path[0];
      if (T(last.x, last.y).road || T(first.x, first.y).road) bad = bad < 0 ? path.length - 1 : bad;
      if (bad < 0) return path;
      banned.add(path[bad].y * W + path[bad].x);
    }
    return null;
  }

  function findRailSite(cx, cy, minR = 3, maxR = 22) {
    for (let r = minR; r <= maxR; r++) {
      for (let k = 0; k < 44; k++) {
        const x = cx + ((k * 7) % (2 * r + 1)) - r;
        const y = cy + ((k * 13) % (2 * r + 1)) - r;
        if (x < 6 || y < 4 || x >= W - 11 || y >= H - 4) continue;
        let ok = true;
        let minH = Infinity, maxH = -Infinity;
        for (let i = -3; i <= 6 && ok; i++) {
          for (let j = -1; j <= 1; j++) {
            const tt = T(x + i, y + j);
            if (tt.terrain === 'water' || tt.road || tt.building || tt.rail || isSteep(x + i, y + j) || reservedRail.has((y + j) * W + (x + i))) {
              ok = false; break;
            }
            if (j === 0 && i >= -3 && i <= 6) {
              if (tt.height < minH) minH = tt.height;
              if (tt.height > maxH) maxH = tt.height;
            }
          }
        }
        if (ok && maxH - minH <= 1) return { x, y };
      }
    }
    return null;
  }

  /**
   * Build a double-track ro-ro loop with 4-tile stations, straight 3-tile throats, one-way signals, and a spur depot.
   * Trains travel A->B along pathAB and return B->A along pathBA without head-on deadlocks.
   */
  function buildDoubleRailLoop(locA, locB, { trk = 0, elec = false, maxPerLine = 8 } = {}) {
    const pa = findRailSite(locA.x, locA.y, 3, 22);
    const pb = findRailSite(locB.x, locB.y, 3, 22);
    if (!pa || !pb || Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y) < 16) { stats.why = (stats.why || {}); stats.why.site = (stats.why.site || 0) + 1; return null; }

    const preReserved = [];
    const addRes = (x, y) => {
      if (!inMap(x, y)) return;
      const k = y * W + x;
      if (!reservedRail.has(k)) { reservedRail.add(k); preReserved.push(k); }
    };
    // Reserve the stations, their 3-tile throats, and a 1-tile lateral shield beside each platform so tracks never hug canopies.
    for (let i = -3; i <= 6; i++) {
      addRes(pa.x + i, pa.y);
      addRes(pb.x + i, pb.y);
      if (i >= -1 && i <= 4) {
        addRes(pa.x + i, pa.y - 1); addRes(pa.x + i, pa.y + 1);
        addRes(pb.x + i, pb.y - 1); addRes(pb.x + i, pb.y + 1);
      }
    }

    const midAB = runRailAstar(pa.x + 6, pa.y, pb.x - 3, pb.y, 100000, 1, 1);
    const pathAB = midAB ? [{ x: pa.x + 4, y: pa.y }, { x: pa.x + 5, y: pa.y }, ...midAB, { x: pb.x - 2, y: pb.y }, { x: pb.x - 1, y: pb.y }] : null;
    if (!pathAB || pathAB.length < 6) {
      stats.why = stats.why || {}; stats.why.ab = (stats.why.ab || 0) + 1;
      for (const k of preReserved) reservedRail.delete(k);
      return null;
    }
    for (const p of pathAB) addRes(p.x, p.y);

    const midBA = runRailAstar(pb.x + 6, pb.y, pa.x - 3, pa.y, 100000, 1, 1);
    const pathBA = midBA ? [{ x: pb.x + 4, y: pb.y }, { x: pb.x + 5, y: pb.y }, ...midBA, { x: pa.x - 2, y: pa.y }, { x: pa.x - 1, y: pa.y }] : null;
    if (!pathBA || pathBA.length < 6 || Math.abs(pathBA.length - pathAB.length) > Math.max(8, pathAB.length * 0.6)) {
      stats.why = stats.why || {}; stats.why.ba = (stats.why.ba || 0) + 1;
      for (const k of preReserved) reservedRail.delete(k);
      return null;
    }

    for (const k of preReserved) reservedRail.delete(k);
    const ra = g.buildRailStation(pa.x, pa.y, 'x', 4, trk ? { trk } : undefined);
    const rb = g.buildRailStation(pb.x, pb.y, 'x', 4, trk ? { trk } : undefined);
    if (!ra.ok || !rb.ok) return null;

    const fullAB = [{ x: pa.x + 3, y: pa.y }, ...pathAB, { x: pb.x, y: pb.y }];
    const fullBA = [{ x: pb.x + 3, y: pb.y }, ...pathBA, { x: pa.x, y: pa.y }];
    const rAB = g.buildRailPath(fullAB, trk ? { trk } : undefined);
    const rBA = g.buildRailPath(fullBA, trk ? { trk } : undefined);
    if (!rAB.ok || !rBA.ok) return null;

    let depId = null, depTile = null, depAnchorIdx = -1;
    for (const margin of [2, 1]) {
      for (let i = Math.max(margin + 1, fullBA.length - 5); i >= margin + 1 && depId == null; i--) {
        const p = fullBA[i], pv = fullBA[i - 1], nx = fullBA[i + 1];
        const horiz = pv.y === p.y && nx.y === p.y, vert = pv.x === p.x && nx.x === p.x;
        if (!horiz && !vert) continue;
        if (margin >= 2 && horiz && (fullBA[i - 2]?.y !== p.y || fullBA[i + 2]?.y !== p.y)) continue;
        if (margin >= 2 && vert && (fullBA[i - 2]?.x !== p.x || fullBA[i + 2]?.x !== p.x)) continue;
        const dirs = horiz ? [[0, -1, 1], [0, 1, 4]] : [[-1, 0, 8], [1, 0, 2]];
        for (const [dx, dy, bit] of dirs) {
          const x = p.x - dx, y = p.y - dy;
          if (!inMap(x, y)) continue;
          const tl = T(x, y);
          if (tl.road || tl.rail || tl.building || tl.terrain === 'water' || isSteep(x, y)) continue;
          const d = g.buildDepot(x, y, 'rail', bit);
          if (d.ok) { depId = d.depotId; depTile = { x, y }; depAnchorIdx = i; break; }
        }
      }
    }
    if (depId == null) return null;

    if (elec) {
      for (let i = 0; i < 4; i++) {
        g.convertRail(pa.x + i, pa.y, pa.x + i, pa.y);
        g.convertRail(pb.x + i, pb.y, pb.x + i, pb.y);
      }
      for (const p of fullAB) g.convertRail(p.x, p.y, p.x, p.y);
      for (const p of fullBA) g.convertRail(p.x, p.y, p.x, p.y);
      g.convertRail(depTile.x, depTile.y, depTile.x, depTile.y);
    }

    const placeSignals = (arr, skipIdx) => {
      let lastSig = -10;
      for (let i = 2; i < arr.length - 2; i++) {
        if (Math.abs(i - skipIdx) <= 1) continue;
        const p = arr[i], pv = arr[i - 1], nx = arr[i + 1];
        const straight = (pv.y === p.y && nx.y === p.y) || (pv.x === p.x && nx.x === p.x);
        if (!straight) continue;
        const mustPlace = skipIdx >= 0 && (i === skipIdx - 2 || i === skipIdx + 2);
        if (!mustPlace && i - lastSig < 6) continue;
        const dir = dirBetween(pv.x, pv.y, p.x, p.y);
        if (g.buildSignal(p.x, p.y, { type: 'oneway', dir }).ok) lastSig = i;
      }
    };
    placeSignals(fullAB, -1);
    placeSignals(fullBA, depAnchorIdx);

    const loopLen = fullAB.length + fullBA.length;
    const capacityCount = Math.max(3, Math.min(maxPerLine, Math.floor(loopLen / 18)));
    return { sa: ra.stationId, sb: rb.stationId, depId, count: capacityCount };
  }

  const monoOn = trackTypeAvailable(2, s.date.year);
  const maglevOn = trackTypeAvailable(3, s.date.year);

  const plainPassLocos = ['eng_bolt', 'eng_arrow', 'eng_thunder', 'eng_comet', 'eng_puffer'].filter(canBuyModel);
  const elecLocos = ['eng_spark', 'eng_volt', 'eng_shinkansen', 'eng_metro_emu'].filter((id) => !!MODEL_BY_ID[id] && purchasable(MODEL_BY_ID[id], s.date.year, true));
  const monoLocos = ['eng_mono_z1', 'eng_mono_z99', 'eng_mono_x2001'].filter((id) => !!MODEL_BY_ID[id] && purchasable(MODEL_BY_ID[id], s.date.year, true));
  const maglevLocos = ['eng_maglev_lev1', 'eng_maglev_x'].filter((id) => !!MODEL_BY_ID[id] && purchasable(MODEL_BY_ID[id], s.date.year, true));
  const elecFreightLocos = ['eng_heavy_freight', 'eng_spark', 'eng_volt'].filter((id) => !!MODEL_BY_ID[id] && purchasable(MODEL_BY_ID[id], s.date.year, true));
  const freightLocos = ['eng_thunder', 'eng_arrow', 'eng_comet'].filter(canBuyModel);

  const railSpecs = [];
  const yNearest = towns.slice(1).sort((a, b) => dist(a, topTown) - dist(b, topTown)).slice(0, 4);
  if (yNearest[0]) railSpecs.push({ a: topTown, b: yNearest[0], mode: 'plain', cargo: 'PASS', prio: 0 });
  if (yNearest[1]) railSpecs.push({ a: topTown, b: yNearest[1], mode: 'elec', cargo: 'PASS', prio: 0 });
  if (yNearest[2] && monoOn) railSpecs.push({ a: topTown, b: yNearest[2], mode: 'mono', cargo: 'PASS', prio: 0 });
  if (yNearest[3] && maglevOn) railSpecs.push({ a: topTown, b: yNearest[3], mode: 'maglev', cargo: 'PASS', prio: 0 });

  for (let i = 0; i < townPairs.length; i++) {
    const [a, b] = townPairs[i];
    if (dist(a, b) < 20 || dist(a, b) > 190) continue;
    let mode = 'plain';
    if (i % 7 === 1) mode = 'elec';
    else if (i % 7 === 3 && monoOn) mode = 'mono';
    else if (i % 7 === 5 && maglevOn) mode = 'maglev';
    railSpecs.push({ a, b, mode, cargo: i % 4 === 2 ? 'MAIL' : 'PASS', prio: 1 });
  }

  const wagonForCargo = {
    COAL: 'wag_hopper', IORE: 'wag_hopper', GRAI: 'wag_hopper',
    OIL: 'wag_tanker', WOOD: 'wag_flat', STEL: 'wag_flat',
    LVST: 'wag_cattle', GOOD: 'wag_box',
  };
  for (const spec of interleavedSpecs) {
    if (dist(spec.p, spec.q) < 18 || dist(spec.p, spec.q) > 160) continue;
    let mode = 'plain';
    if (spec.cargo === 'COAL' && monoOn && railSpecs.length % 9 === 0) mode = 'mono';
    else if (spec.cargo === 'GOOD' && maglevOn && railSpecs.length % 11 === 0) mode = 'maglev';
    else if (railSpecs.length % 5 === 0) mode = 'elec';
    railSpecs.push({ a: spec.p, b: spec.q, mode, cargo: spec.cargo, prio: spec.prio === 0 ? 0 : 2 });
  }

  railSpecs.sort((u, v) => u.prio - v.prio);

  const trainStart = bought.length;
  let rIdx = 0;
  for (const spec of railSpecs) {
    if (bought.length - trainStart >= trainBudget) break;
    const isMono = spec.mode === 'mono';
    const isMag = spec.mode === 'maglev';
    const isElec = spec.mode === 'elec';
    const trk = isMono ? 2 : isMag ? 3 : 0;

    let wagonModelId = spec.cargo === 'MAIL' ? 'wag_mail' : (wagonForCargo[spec.cargo] || 'wag_coach');
    let actualCargo = spec.cargo;
    if (isMono) {
      if (actualCargo === 'COAL') wagonModelId = 'wag_mono_coal';
      else if (actualCargo === 'GOOD') wagonModelId = 'wag_mono_goods';
      else { wagonModelId = 'wag_mono_pass'; actualCargo = 'PASS'; }
    } else if (isMag) {
      if (actualCargo === 'GOOD') wagonModelId = 'wag_maglev_goods';
      else { wagonModelId = 'wag_maglev_pass'; actualCargo = 'PASS'; }
    }

    const line = buildDoubleRailLoop(spec.a, spec.b, { trk, elec: isElec, maxPerLine: 8 });
    if (!line) { stats.railFail++; (stats.railFailSpecs ||= []).push(spec.cargo + ':' + spec.mode); continue; }

    const locoPool = isMono ? monoLocos : isMag ? maglevLocos : isElec ? ((actualCargo === 'PASS' || actualCargo === 'MAIL') ? elecLocos : (elecFreightLocos.length ? elecFreightLocos : elecLocos)) : (actualCargo === 'PASS' || actualCargo === 'MAIL' ? plainPassLocos : freightLocos);
    if (!locoPool.length) continue;

    for (let i = 0; i < line.count && bought.length - trainStart < trainBudget; i++) {
      const modelId = locoPool[rIdx++ % locoPool.length];
      const useMail = !isMono && !isMag && actualCargo === 'PASS' && i === line.count - 1;
      const wId = useMail ? 'wag_mail' : wagonModelId;
      const cId = useMail ? 'MAIL' : actualCargo;
      if (buy(line.depId, { modelId, wagonModelId: wId, wagons: 4, cargoId: cId }, [{ stationId: line.sa }, { stationId: line.sb }])) {
        if (cId === 'PASS' || cId === 'MAIL') stats.railPassTrains++;
        else stats.railFreightTrains++;
      }
    }
    stats.railLines++;
    if (isElec) stats.elecLines++;
    else if (isMono) stats.monoLines++;
    else if (isMag) stats.maglevLines++;
  }
  progress(0.95, 'Double-track rail lines');

  if (bought.length < target && allBusRoutes.length) {
    for (let i = 0; i < allBusRoutes.length && bought.length < target; i++) {
      const r = allBusRoutes[i];
      for (let k = 0; k < 4 && bought.length < target; k++) {
        const modelId = busModels[bModIdx++ % busModels.length];
        if (buy(r.dep, { modelId, cargoId: 'PASS' }, [{ stationId: r.sa }, { stationId: r.sb }])) stats.buses++;
      }
    }
  }

  for (const id of bought) g.startVehicle(id);
  progress(1, 'Done');

  const focus = { x: topTown.x, y: topTown.y };
  game.stressStats = stats; // transient: for tests/diagnostics
  return { vehicles: s.vehicles.length, focus, stats };
}

/**
 * Combined Nation/Republic + Multi-Modal Stress Scenario:
 * 1. Builds multi-modal transit (buses, trucks, trains, ships, aircraft) via buildShowcaseWorld.
 * 2. Enables Nation/Republic Mode with geological deposits on the same map.
 * 3. Unlocks Nation technologies through the Modern Industrial era and activates Information-Age research.
 * 4. Builds a twin parallel signalled rail corridor (opposite one-way signals + light poles).
 * 5. Places multi-era Nation extractors on real deposits, housing, factories, utilities, and active construction sites.
 */
function buildNationStressWorld(game, opts = {}) {
  const target = opts.vehicles || 1200;
  const progress = opts.progress || (() => {});
  const base = buildShowcaseWorld(game, { ...opts, vehicles: target, progress: (f, lbl) => progress(f * 0.75, lbl) });

  const s = game.state;
  const M = s.map;
  const W = M.width;
  const H = M.height;
  const stats = {
    ...base.stats,
    twinRailCorridors: 0,
    twinRailSignals: 0,
    nationBuildings: 0,
    nationExtractors: 0,
    nationSites: 0,
    nationTechsUnlocked: 0,
  };

  progress(0.8, 'Twin parallel rail corridor');
  // Find a clean straight land corridor for twin parallel signalled rail (track + parallel track)
  const T = (x, y) => M.tiles[y * W + x];
  const canTwinTile = (x, y) => {
    if (x < 4 || y < 4 || x >= W - 4 || y >= H - 4) return false;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tl = T(x + dx, y + dy);
        if (!tl || tl.terrain === 'water' || tl.road || tl.rail || tl.tram || tl.building) return false;
      }
    }
    return true;
  };
  for (let y = 14; y < H - 14 && stats.twinRailCorridors < 2; y += 11) {
    let runStart = -1;
    for (let x = 10; x < W - 10; x++) {
      if (canTwinTile(x, y)) {
        if (runStart < 0) runStart = x;
        if (x - runStart + 1 >= 18) {
          const path = [];
          for (let px = runStart; px <= x; px++) path.push({ x: px, y });
          const res = game.buildTwinRailPath(path, { autoSignals: true });
          if (res && res.ok) {
            stats.twinRailCorridors++;
            stats.twinRailSignals += res.signalsPlaced || 0;
            break;
          }
          runStart = -1;
        }
      } else {
        runStart = -1;
      }
    }
  }

  progress(0.85, 'Republic & deposits');
  game.startNationMode({ frontier: false, seed: s.seed });

  // Unlock techs sequentially up through Era 4 (semiconductor_fab), leaving Era 5 active
  const unlockTargetIdx = NATION_TECH_TREE.findIndex((t) => t.id === 'semiconductor_fab');
  for (let i = 0; i <= unlockTargetIdx; i++) {
    const tech = NATION_TECH_TREE[i];
    if (!s.nation.unlocked.includes(tech.id)) {
      const r = game.startNationResearch(tech.id);
      if (r.ok) {
        s.nation.rp = Math.max(s.nation.rp, tech.cost + 1);
        tickNationResearchDaily(s);
      }
    }
  }
  game.startNationResearch('computing_networks');
  stats.nationTechsUnlocked = s.nation.unlocked.length;

  // Seed stockpile so completed buildings and construction have ample initial buffers
  const stockAdd = {
    timber: 500, stone: 500, clay: 400, wood: 400, bronze: 250, bricks: 400,
    coal: 500, iron: 400, steel: 400, concrete: 400, prefab_panels: 250,
    copper_ore: 250, fuel: 300, electronics: 150, aluminum: 200, food: 600,
  };
  for (const [k, v] of Object.entries(stockAdd)) {
    s.nationStockpile[k] = (s.nationStockpile[k] || 0) + v;
  }

  // Place completed extractors on matching geological deposits
  progress(0.9, 'Nation buildings');
  const extractorPlan = [
    ['timber_camp', 'timber', 3],
    ['flint_quarry', 'stone', 3],
    ['clay_pit', 'clay', 2],
    ['grain_farm', 'fertile', 2],
    ['copper_mine', 'copper', 2],
    ['coal_shaft', 'coal', 3],
    ['iron_mine', 'iron', 3],
    ['oil_derrick', 'oil', 2],
    ['bauxite_mine', 'bauxite', 2],
  ];
  const extractorCounts = Object.fromEntries(extractorPlan.map(([id]) => [id, 0]));
  const wantByDeposit = new Map(extractorPlan.map(([id, dep, maxN]) => [dep, { id, maxN }]));

  for (let y = 4; y < H - 4; y += 2) {
    for (let x = 4; x < W - 4; x += 2) {
      const dep = getDepositAt(M, x, y);
      if (!dep) continue;
      const entry = wantByDeposit.get(dep.type);
      if (!entry || extractorCounts[entry.id] >= entry.maxN) continue;
      const res = game.startNationConstruction(entry.id, x, y);
      if (res && res.ok) {
        extractorCounts[entry.id]++;
        stats.nationExtractors++;
      }
    }
  }

  // Place completed multi-era housing, research, utilities, and factories near map center & towns
  const completedCatalog = [
    'elder_circle', 'mudbrick_huts', 'mudbrick_huts', 'water_well',
    'sawmill', 'brickworks', 'bronze_foundry', 'storage_yard',
    'masonry_school', 'coal_power_plant', 'water_pump_tower', 'fire_station',
    'brick_apartments', 'brick_apartments', 'blast_furnace', 'steel_mill',
    'technical_university', 'construction_office', 'oil_refinery',
    'prefab_panel_block', 'prefab_panel_block', 'research_institute',
    'power_substation', 'water_treatment_plant', 'municipal_hospital',
    'modern_highrise', 'solar_wind_farm',
  ];
  const anchors = [
    ...s.towns.slice(0, 6).map((t) => ({ x: t.x, y: t.y })),
    { x: W >> 1, y: H >> 1 },
  ];
  let anchorIdx = 0;
  for (const bId of completedCatalog) {
    if (!NATION_BUILDING_BY_ID[bId]) continue;
    const a = anchors[anchorIdx % anchors.length];
    anchorIdx++;
    let placed = false;
    for (let rad = 2; rad <= 26 && !placed; rad += 2) {
      for (let dy = -rad; dy <= rad && !placed; dy += 2) {
        for (let dx = -rad; dx <= rad && !placed; dx += 2) {
          if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
          const res = game.startNationConstruction(bId, a.x + dx, a.y + dy);
          if (res && res.ok) placed = true;
        }
      }
    }
  }

  // Fast-forward daily construction work so initial Nation infrastructure starts operational
  tickNationConstructionDaily(s, { workPerDay: 500 });
  stats.nationBuildings = s.nationBuildings.length;

  // Start active mid-construction sites with partial materials delivered
  const activeSiteIds = ['prefab_panel_block', 'vehicle_factory', 'concrete_plant', 'consumer_goods_factory', 'electronics_fab'];
  for (const bId of activeSiteIds) {
    const a = anchors[anchorIdx % anchors.length];
    anchorIdx++;
    let placed = false;
    for (let rad = 3; rad <= 28 && !placed; rad += 2) {
      for (let dy = -rad; dy <= rad && !placed; dy += 2) {
        for (let dx = -rad; dx <= rad && !placed; dx += 2) {
          if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
          const res = game.startNationConstruction(bId, a.x + dx, a.y + dy, { pullFromStockpile: false });
          if (res && res.ok && res.site) {
            for (const [mat, reqQty] of Object.entries(res.site.required)) {
              const half = Math.max(1, Math.floor(reqQty / 2));
              s.nationStockpile[mat] = (s.nationStockpile[mat] || 0) + half;
              game.deliverNationMaterials(res.site.id, mat, half);
            }
            placed = true;
          }
        }
      }
    }
  }
  stats.nationSites = s.nationConstructionSites.length;

  progress(1, 'Done');
  game.stressStats = stats;
  return { vehicles: s.vehicles.length, focus: base.focus, stats };
}
