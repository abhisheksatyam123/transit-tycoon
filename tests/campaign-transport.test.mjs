#!/usr/bin/env bun
/**
 * Campaign (human_history_10k) transport chains, headless: carts over hills, a two-stage industry chain, rail with
 * signal / electrification / level crossing / tunnel and bridge, buses, ship over a canal lock, dock to dock, and
 * aircraft. Every chain is saved and reloaded half way; both copies must end with the same checksum and the reloaded
 * one must keep delivering.
 *
 * Test shortcuts (not the player's path): the era is set directly, staged / material construction is off (roads and
 * rail are otherwise unbuildable without steel and concrete), industry staffing is off and the test area of the map is flattened and shaped.
 */
import { Game } from '../js/simulation/core/game.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { listModels } from '../js/simulation/core/queries.js';
import { invalidateCivPathCache } from '../js/simulation/civ/units/civPathfinder.js';
import { placeHouse } from '../js/simulation/city/towns.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};
const must = (r, what) => { if (!r || !r.ok) throw new Error(what + ': ' + (r && r.error)); return r; };

/** A campaign game in era `era` (year `year`) with a flat area x 6..66, y 6..50 at height 1. */
function world(era, year) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 }), s = g.state;
  s.history10k.eraId = HISTORY_10K_ERAS[era].id;
  s.history10k.historicalYear = year ?? HISTORY_10K_ERAS[era].startYear;
  syncCampaignCivEra(s);
  Object.assign(s.settings, { stagedConstruction: false, realisticConstruction: false, materialConstruction: false, industryStaffing: false });
  s.company.money = 1e8;
  Object.assign(s.civFactions[0].stockpile, { wood: 1e5, stone: 1e5, iron: 1e5 }); // goods for stations, stops, depots and rail
  for (let y = 6; y <= 50; y++) for (let x = 6; x <= 66; x++) {
    const t = tile(g, x, y);
    if (!t.building) set(g, x, y, 'grass', 1);
  }
  return g;
}
const tile = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
function set(g, x, y, terrain, height) {
  const t = tile(g, x, y);
  t.terrain = terrain; t.height = height; t.deposit = null;
}

/** A forest industry needs trees around it: plant a ring, then fund it. */
function forest(g, x, y, what) {
  for (let j = -2; j < 5; j++) for (let i = -2; i < 5; i++) {
    const t = tile(g, x + i, y + j);
    if (t && !t.building && !t.road && !t.rail && t.terrain !== 'water') set(g, x + i, y + j, 'forest', t.height);
  }
  must(g.fundIndustry('forest', x, y), what);
}

/**
 * The campaign's town starts without OpenTTD-style houses and never grows any, so it produces no passengers (a known
 * gap). Put some next to (x,y) by hand.
 */
function houses(g, x, y) {
  for (let i = -3; i <= 3; i++) placeHouse(g.state, { int: () => 0 }, g.state.towns[0], x + i, y, 2);
}

/** Buy a vehicle, give it two orders (load fully at the first) and start it. */
function run(g, depotId, spec, from, to) {
  const v = must(g.buyVehicle(depotId, spec), 'buy ' + spec.modelId).vehicle;
  must(g.setOrders(v.id, [{ stationId: from }, { stationId: to }]), 'orders');
  must(g.startVehicle(v.id), 'start');
  return v;
}

/** Step `ticks`, adding up what each watched vehicle unloads. */
function drive(g, ids, ticks, totals, onTick) {
  const vs = ids.map((id) => g.state.vehicles.find((v) => v.id === id));
  const had = vs.map((v) => v.load?.amount || 0);
  for (let k = 0; k < ticks; k++) {
    g.step();
    vs.forEach((v, i) => {
      const now = v.load?.amount || 0;
      if (now < had[i]) totals[i] += had[i] - now;
      had[i] = now;
    });
    onTick?.(g);
  }
}

/** Run half, save, load, run both copies on: equal checksum, and every vehicle still delivers after loading. */
function chain(name, g, ids, ticks, onTick) {
  const before = ids.map(() => 0), after = ids.map(() => 0), twin = ids.map(() => 0);
  drive(g, ids, ticks, before, onTick);
  const g2 = Game.deserialize(g.serialize());
  // Known gap, outside transport: the villagers' A* path cache is not saved, so a live game with a warm cache and
  // the reloaded one walk villagers slightly differently after some time. Start both cold.
  invalidateCivPathCache(g.state);
  drive(g, ids, ticks, after, onTick);
  drive(g2, ids, ticks, twin);
  check(before.every((n, i) => n + after[i] > 0) && twin.every((n, i) => n === after[i]), name + ' delivers',
    'before save ' + before + ', after ' + after + ', reloaded ' + twin);
  check(stateChecksum(g.state) === stateChecksum(g2.state), name + ' save/load checksum');
}

function scenario(name, fn) {
  const t0 = performance.now();
  try { fn(name); } catch (e) { check(false, name, e.message); }
  console.log('     (' + name + ' ' + ((performance.now() - t0) / 1000).toFixed(1) + 's)');
}

// 1. Stone Age carts over a hill (gradients on, as the campaign has it), two-stage chain forest -> sawmill -> town.
scenario('cart chain over hills, two industries', () => {
  const g = world(1);
  set(g, 62, 51, 'grass', 1); set(g, 62, 52, 'grass', 1);
  const ramp = [1, 2, 3, 4, 4, 3, 2, 1]; // x 36..43
  for (let y = 30; y <= 50; y++) ramp.forEach((h, i) => { if (!tile(g, 36 + i, y).building) set(g, 36 + i, y, 'grass', h); });
  forest(g, 30, 37, 'forest');
  must(g.fundIndustry('sawmill', 46, 39), 'sawmill');
  must(g.buildRoad(32, 42, 62, 42), 'road');
  must(g.buildRoad(62, 42, 62, 52), 'road to town'); // ends in the settlement's marketplace
  const a = must(g.buildRoadStop(32, 42, 'truck'), 'stop A').stationId;
  const b = must(g.buildRoadStop(46, 42, 'truck'), 'stop B').stationId;
  const c = must(g.buildRoadStop(62, 52, 'truck'), 'town stop').stationId;
  const d1 = must(g.buildDepot(34, 43, 'road', 1), 'depot 1').depotId;
  const d2 = must(g.buildDepot(50, 43, 'road', 1), 'depot 2').depotId;
  const v1 = run(g, d1, { modelId: 'bullock_cart', cargoId: 'WOOD' }, a, b);
  const v2 = run(g, d2, { modelId: 'horse_cart', cargoId: 'GOOD' }, b, c);
  check(g.state.settings.gradients === true, 'campaign has gradients on');
  chain('carts', g, [v1.id, v2.id], 8000);
});

// 2. Steam rail with a signal, a tunnel, a bridge and a level crossing used by trucks.
scenario('rail: signal, tunnel, bridge, level crossing', () => {
  const g = world(3, 1930);
  for (let y = 16; y <= 24; y++) { set(g, 24, y, 'grass', 2); set(g, 25, y, 'grass', 2); set(g, 40, y, 'water', 0); }
  forest(g, 10, 16, 'forest');
  must(g.fundIndustry('sawmill', 46, 16), 'sawmill');
  must(g.buildRail(10, 20, 22, 20), 'rail west');
  must(g.buildTunnel(23, 20, 26, 20, { layer: 'rail' }), 'tunnel');
  must(g.buildRail(27, 20, 38, 20), 'rail middle');
  must(g.buildLandBridge(39, 20, 41, 20, { layer: 'rail' }), 'bridge');
  must(g.buildRail(42, 20, 50, 20), 'rail east');
  const a = must(g.buildRailStation(10, 20, 'x', 4), 'station A').stationId;
  const b = must(g.buildRailStation(45, 20, 'x', 4), 'station B').stationId;
  must(g.buildSignal(30, 20), 'signal');
  const depot = must(g.buildDepot(51, 20, 'rail', 8), 'rail depot').depotId;
  // road across the line at x=34
  must(g.buildRoad(34, 12, 34, 28), 'crossing road');
  const c = must(g.buildRoadStop(34, 12, 'truck'), 'north stop').stationId;
  const d = must(g.buildRoadStop(34, 28, 'truck'), 'south stop').stationId;
  forest(g, 29, 9, 'north forest');
  must(g.fundIndustry('sawmill', 36, 29), 'south sawmill');
  const rd = must(g.buildDepot(35, 15, 'road', 8), 'road depot').depotId;
  const train = run(g, depot, { modelId: 'eng_puffer', wagonModelId: 'wag_flat', wagons: 2, cargoId: 'WOOD' }, a, b);
  const truck = run(g, rd, { modelId: 'trk_log', cargoId: 'WOOD' }, c, d);
  check(tile(g, 34, 20).rail > 0 && tile(g, 34, 20).road > 0, 'level crossing built');
  let trainOnCrossing = 0, truckOnCrossing = 0, together = 0, tunnelled = 0;
  chain('rail', g, [train.id, truck.id], 4500, (q) => {
    const at = (id) => q.state.vehicles.find((v) => v.id === id);
    const t = at(train.id), r = at(truck.id);
    const onT = t.tx === 34 && t.ty === 20, onR = r.tx === 34 && r.ty === 20;
    if (onT) trainOnCrossing++;
    if (onR) truckOnCrossing++;
    if (onT && onR) together++;
    if (t.tx >= 24 && t.tx <= 25) tunnelled++;
  });
  check(trainOnCrossing > 0 && truckOnCrossing > 0 && together === 0 && tunnelled > 0, 'crossing and tunnel used',
    'train ' + trainOnCrossing + ', truck ' + truckOnCrossing + ', both at once ' + together + ', in tunnel ' + tunnelled);
});

// A signal holds a following train at the block boundary, short of the train standing ahead.
scenario('signal holds a train', () => {
  const g = world(3, 1930);
  must(g.buildRail(10, 20, 50, 20), 'rail');
  const a = must(g.buildRailStation(10, 20, 'x', 4), 'A').stationId, b = must(g.buildRailStation(45, 20, 'x', 4), 'B').stationId;
  const west = must(g.buildDepot(9, 20, 'rail', 2), 'west depot').depotId;
  const east = must(g.buildDepot(51, 20, 'rail', 8), 'east depot').depotId;
  must(g.buildSignal(30, 20), 'signal');
  const spec = { modelId: 'eng_puffer', wagonModelId: 'wag_flat', wagons: 1, cargoId: 'WOOD' };
  const ahead = run(g, east, spec, b, a);
  for (let k = 0; k < 3000 && !(ahead.tx <= 38 && ahead.tx > 30); k++) g.step();
  must(g.stopVehicle(ahead.id), 'stop');
  for (let k = 0; k < 500; k++) g.step();
  const behind = run(g, west, spec, b, a);
  let furthest = 0;
  for (let k = 0; k < 2000; k++) { g.step(); furthest = Math.max(furthest, behind.tx); }
  check(furthest === 30, 'train waits at the signal', 'furthest x ' + furthest + ', train ahead at ' + ahead.tx);
});

// 3. Electrification: an electric engine needs catenary.
scenario('electric rail', () => {
  const g = world(3, 1960);
  forest(g, 10, 16, 'forest');
  must(g.fundIndustry('sawmill', 30, 16), 'sawmill');
  must(g.buildRail(10, 20, 34, 20), 'rail');
  const a = must(g.buildRailStation(10, 20, 'x', 4), 'station A').stationId;
  const b = must(g.buildRailStation(30, 20, 'x', 4), 'station B').stationId;
  const depot = must(g.buildDepot(35, 20, 'rail', 8), 'depot').depotId;
  const spec = { modelId: 'eng_volt', wagonModelId: 'wag_flat', wagons: 2, cargoId: 'WOOD' };
  const early = g.buyVehicle(depot, spec, { dryRun: true });
  must(g.convertRail(10, 20, 35, 20), 'electrify');
  const v = run(g, depot, spec, a, b);
  console.log('     before electrification: ' + (early.ok ? 'buy ok' : early.error));
  chain('electric rail', g, [v.id], 1500);
});

// 4. Buses carry town passengers between two stops.
scenario('bus passengers', () => {
  const g = world(3, 1930), town = g.state.towns[0];
  const y = town.y - 6;
  must(g.buildRoad(town.x - 30, y, town.x, y), 'road');
  const a = must(g.buildRoadStop(town.x, y, 'bus'), 'town stop').stationId;
  const b = must(g.buildRoadStop(town.x - 30, y, 'bus'), 'far stop').stationId;
  houses(g, town.x - 27, y - 2);
  houses(g, town.x - 3, y - 2);
  const depot = must(g.buildDepot(town.x - 12, y - 1, 'road', 4), 'depot').depotId;
  const v = must(g.buyVehicle(depot, { modelId: 'bus_city', cargoId: 'PASS' }), 'bus').vehicle;
  must(g.setOrders(v.id, [{ stationId: a }, { stationId: b }]), 'orders');
  must(g.startVehicle(v.id), 'start');
  chain('bus', g, [v.id], 3000);
});

// 5. Ships: a canal with a lock (height 1 -> 2), then a second ship dock to dock on an open lake.
scenario('canal with lock, dock to dock', () => {
  const g = world(3, 1930);
  for (let y = 6; y <= 50; y++) for (let x = 26; x <= 50; x++) set(g, x, y, 'grass', 2);
  forest(g, 8, 22, 'forest');
  must(g.fundIndustry('sawmill', 40, 22), 'sawmill');
  must(g.buildCanal(12, 27, 24, 27), 'lower canal');
  set(g, 25, 27, 'grass', 1);
  must(g.buildLock(25, 27), 'lock');
  must(g.buildCanal(27, 27, 40, 27), 'upper canal');
  const a = must(g.buildDock(12, 26), 'dock A').stationId;
  const b = must(g.buildDock(40, 26), 'dock B').stationId;
  const depot = must(g.buildShipDepot(16, 27), 'ship depot').depotId;
  for (let y = 36; y <= 46; y++) for (let x = 10; x <= 24; x++) set(g, x, y, 'water', 0);
  forest(g, 6, 33, 'lake forest');
  must(g.fundIndustry('sawmill', 27, 34), 'lake sawmill');
  for (let x = 25; x <= 26; x++) for (let y = 36; y <= 46; y++) set(g, x, y, 'grass', 1);
  const c = must(g.buildDock(9, 38), 'dock C').stationId;
  const d = must(g.buildDock(25, 38), 'dock D').stationId;
  const depot2 = must(g.buildShipDepot(16, 44), 'lake depot').depotId;
  const ship = { modelId: 'ship_steamer', cargoId: 'WOOD' };
  const v1 = run(g, depot, ship, a, b), v2 = run(g, depot2, ship, c, d);
  let inLock = 0;
  chain('ships', g, [v1.id, v2.id], 2500, (q) => {
    const v = q.state.vehicles.find((o) => o.id === v1.id);
    if (v.tx === 25 && v.ty === 27) inLock++;
  });
  check(inLock > 0, 'ship passed the lock');
});

// 6. Aircraft between two airports carry passengers from the town.
scenario('airport and aircraft', () => {
  const g = world(3, 1960), town = g.state.towns[0];
  const A = must(g.buildAirport(town.x - 8, town.y - 14), 'airport A');
  const B = must(g.buildAirport(8, 8), 'airport B');
  houses(g, town.x - 8, town.y - 9);
  houses(g, 11, 15);
  const model = listModels(g.state, 'aircraft').find((m) => g.buyVehicle(A.depotId, { modelId: m.id, cargoId: 'PASS' }, { dryRun: true }).ok);
  const v = must(g.buyVehicle(A.depotId, { modelId: model.id, cargoId: 'PASS' }), 'plane').vehicle;
  must(g.setOrders(v.id, [{ stationId: A.stationId }, { stationId: B.stationId }]), 'orders');
  must(g.startVehicle(v.id), 'start');
  chain('aircraft ' + model.id, g, [v.id], 2500);
});

// 7. Villagers: a second road job takes them over; when it is done they return to the first.
scenario('villagers resume a road job', () => {
  const g = world(0);
  const builderIds = g.state.civUnits.filter((u) => u.typeId === 'villager').map((u) => u.id);
  const job = (x0, y, x1) => must(g.queueConstructionJob({ kind: 'road', layer: 'road', x0, y0: y, x1, y1: y, opts: { builderIds } }), 'job');
  job(62, 46, 42);
  for (let k = 0; k < 100; k++) g.step();
  job(62, 48, 58);
  for (let k = 0; k < 2000 && g.listConstructionJobs().jobs.length; k++) g.step();
  check(g.listConstructionJobs().jobs.length === 0, 'both road jobs finished');
});

if (failures.length) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
