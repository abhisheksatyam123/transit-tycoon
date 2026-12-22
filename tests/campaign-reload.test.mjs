#!/usr/bin/env bun
/**
 * Campaign save/load determinism over a long run: a real First Valley campaign world with
 * villagers (walking and building a road job), roads, a funded industry, a passenger bus
 * and a freight cart, and the campaign passenger production active. The game is saved and
 * reloaded at several ticks; live and reloaded copies then run 5,200 ticks further and must
 * stay identical (state checksum every tick and a richer digest of units, waypoints,
 * vehicles, station cargo, industries, towns, buildings and history10k periodically).
 */
import { Game } from '../js/simulation/core/game.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};
const must = (r, what) => { if (!r || !r.ok) throw new Error(what + ': ' + (r && (r.error || r.reason))); return r; };

/** Everything that can drift between a live and a reloaded simulation (beyond stateChecksum). */
function richDigest(st) {
  const units = (st.civUnits || []).map((u) => [u.id, u.x, u.y, u.vx, u.vy, u.action, u.targetX, u.targetY,
    u.targetUnitId, u.targetBuildingId, u.targetResourceId, u.waypoints ? JSON.stringify(u.waypoints) : '',
    u.hp, u.insideBuildingId, u.homeBuildingId, u.workBuildingId].join('|')).join(';');
  const vehicles = (st.vehicles || []).map((v) => [v.id, v.x, v.y, v.state, v.load?.amount, v.orders?.length].join('|')).join(';');
  const stations = (st.stations || []).map((x) => x.id + ':' + JSON.stringify(x.cargo) + ':' + JSON.stringify(x.accepts)).join(';');
  const industries = (st.industries || []).map((i) => [i.id, i.x, i.y, i.producedThisMonth, i.commuterSeatsThisMonth].join('|')).join(';');
  const towns = (st.towns || []).map((t) => [t.id, t.population, t.passengersThisMonth, t.mailThisMonth, t.transportedThisMonth].join('|')).join(';');
  const buildings = JSON.stringify((st.civBuildings || []).map((b) => [b.id, b.completed, b.hp, b.x, b.y]));
  return [units, vehicles, stations, industries, towns, JSON.stringify(st.history10k), buildings, st.company.money].join('#');
}

const t0 = performance.now();
const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
const s = g.state;
const era = HISTORY_10K_ERAS[1]; // Bronze & Iron Age: villagers, horse stagecoach / horse cart, sawmill
s.history10k.eraId = era.id;
s.history10k.historicalYear = era.startYear;
syncCampaignCivEra(s);
s.company.money = 1e8;
// Flat test area around First Valley; the campaign's own civic centre and mud hut stay.
for (let y = 44; y <= 68; y++) for (let x = 54; x <= 80; x++) {
  const t = s.map.tiles[y * s.map.width + x];
  if (!t.building && !t.road && !t.rail) { t.terrain = 'grass'; t.height = 1; t.deposit = null; t.trees = 0; t.wilderness = false; }
}
must(g.fundIndustry('sawmill', 74, 58), 'sawmill');
must(g.buildRoad(62, 64, 76, 64), 'road');
const A = must(g.buildRoadStop(64, 64, 'bus'), 'bus stop A');
const B = must(g.buildRoadStop(72, 64, 'bus'), 'bus stop B');
const C = must(g.buildRoadStop(66, 64, 'truck'), 'truck stop C');
const D = must(g.buildRoadStop(74, 64, 'truck'), 'truck stop D');
const depot = must(g.buildDepot(68, 65, 'road', 1), 'depot');
for (const [modelId, cargoId, from, to] of [
  ['horse_stagecoach', 'PASS', A.stationId, B.stationId],
  ['horse_cart', 'GOOD', C.stationId, D.stationId],
]) {
  const v = must(g.buyVehicle(depot.depotId, { modelId, cargoId }), 'buy ' + modelId).vehicle;
  must(g.setOrders(v.id, [{ stationId: from }, { stationId: to }]), 'orders ' + modelId);
  must(g.startVehicle(v.id), 'start ' + modelId);
}
// Villagers building a real road job (exercises the civ A* path cache).
const builderIds = s.civUnits.filter((u) => u.typeId === 'villager').map((u) => u.id);
must(g.queueConstructionJob({ kind: 'road', layer: 'road', x0: 58, y0: 66, x1: 70, y1: 66, opts: { builderIds } }), 'road job');

const SAVE_TICKS = [900, 3200, 5600];
const CONTINUE_TICKS = 5200;
let checksumOk = true, digestOk = true, totalSteps = 0;
for (const atSave of SAVE_TICKS) {
  while (s.tick < atSave) { g.step(); totalSteps++; }
  const cacheWarm = (s._civPathCache?.size || 0) > 0;
  const liveChecksum = stateChecksum(s);
  const g2 = Game.deserialize(g.serialize());
  check(!cacheWarm || (g2.state._civPathCache?.size || 0) === 0, 'reload starts with a cold path cache (save at ' + atSave + ')');
  check(stateChecksum(g2.state) === liveChecksum, 'checksum matches at load (tick ' + atSave + ')');
  let firstBad = null;
  for (let k = 1; k <= CONTINUE_TICKS; k++) {
    g.step(); g2.step(); totalSteps += 2;
    if (k % 25 === 0 || k === CONTINUE_TICKS) {
      if (stateChecksum(s) !== stateChecksum(g2.state)) { checksumOk = false; firstBad = 'checksum +' + k; break; }
    }
    if (k % 200 === 0 || k === CONTINUE_TICKS) {
      if (richDigest(s) !== richDigest(g2.state)) { digestOk = false; firstBad = 'digest +' + k; break; }
    }
  }
  check(firstBad === null, 'live and reloaded stay identical for ' + CONTINUE_TICKS + ' ticks after saving at ' + atSave,
    firstBad || ('tick now ' + s.tick + ', units ' + s.civUnits.length + ', vehicles ' + s.vehicles.length));
}
check(checksumOk && digestOk, 'all save points agree (checksums every 25 ticks, rich digest every 200 ticks)');

console.log('     (' + ((performance.now() - t0) / 1000).toFixed(1) + 's, ' + totalSteps + ' steps, ended tick ' + s.tick + ')');
if (failures.length) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
