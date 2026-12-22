#!/usr/bin/env bun
/**
 * Campaign passengers from the real Stone Age settlement (human_history_10k, seed 1):
 * the campaign town has no loco houses, so passengers come from the Civ-RTS housing
 * (mud hut, civic centre) weighted by residents and scaled by settlement population, and
 * are accepted near homes/workplaces/industries. This builds a bus line with real game
 * commands only (buildRoad, buildRoadStop, buildDepot, fundIndustry, buyVehicle,
 * setOrders, startVehicle): the bus loads waiting PASS at the housing stop, delivers it
 * at the stop by the sawmill for fare income, and the industry gets commuter seats.
 */
import { Game } from '../js/simulation/core/game.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};
const must = (r, what) => { if (!r || !r.ok) throw new Error(what + ': ' + (r && (r.error || r.reason))); return r; };

const t0 = performance.now();
const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
const s = g.state;
const era = HISTORY_10K_ERAS[3]; // Modern Logistics: motor buses and mail exist, sawmill unlocked
s.history10k.eraId = era.id;
s.history10k.historicalYear = era.startYear;
syncCampaignCivEra(s);
s.company.money = 1e8;
Object.assign(s.civFactions[0].stockpile, { wood: 1e5, stone: 1e5, iron: 1e5 }); // goods for stations, stops, depots and rail
// Test site: flat ground around First Valley (terrain only; settlement buildings are the real campaign ones).
for (let y = 56; y <= 68; y++) for (let x = 60; x <= 78; x++) {
  const t = s.map.tiles[y * s.map.width + x];
  if (!t.building && !t.road && !t.rail) { t.terrain = 'grass'; t.height = 1; t.deposit = null; t.trees = 0; t.wilderness = false; }
}
const town = s.towns[0];
const home = s.civBuildings.find((b) => b.typeId === 'mud_hut');
check(!!town && town.population === 40 && !!home, 'campaign settlement starts with people and a civ home',
  'pop ' + town?.population + ', hut ' + (home && (home.x + ',' + home.y)));

must(g.buildRoad(64, 62, 74, 62), 'road');
const A = must(g.buildRoadStop(64, 62, 'bus'), 'housing stop'); // beside the mud hut (64,61) and civic centre (67..69,59..61)
const B = must(g.buildRoadStop(72, 62, 'bus'), 'workplace stop'); // beside the sawmill
const depot = must(g.buildDepot(70, 63, 'road', 1), 'depot');
must(g.fundIndustry('sawmill', 70, 59), 'sawmill');
const stA = s.stations.find((x) => x.id === A.stationId);
const stB = s.stations.find((x) => x.id === B.stationId);
check(stA.accepts.PASS === true && stB.accepts.PASS === true, 'campaign stops accept passengers');
check(stA.accepts.MAIL === true && stB.accepts.MAIL === true, 'campaign stops accept mail in an era with a mail carrier');

const bus = must(g.buyVehicle(depot.depotId, { modelId: 'bus_city', cargoId: 'PASS' }), 'buy bus').vehicle;
must(g.setOrders(bus.id, [{ stationId: A.stationId }, { stationId: B.stationId }]), 'orders');
must(g.startVehicle(bus.id), 'start bus');

let fare = 0, fareUnits = 0;
g.on('income', (e) => { if (e && e.cargoId === 'PASS' && e.amount > 0) { fare += e.amount; fareUnits += e.units || 0; } });

let sawWaiting = false, sawLoaded = false, maxWaitingA = 0, maxCommuter = 0, maxTransported = 0;
const ticks = 4200;
for (let k = 0; k < ticks; k++) {
  g.step();
  const waitA = (stA.cargo.PASS || []).reduce((n, p) => n + p.amount, 0);
  if (waitA > 0) sawWaiting = true;
  maxWaitingA = Math.max(maxWaitingA, waitA);
  const l = s.vehicles.find((v) => v.id === bus.id);
  if (l && l.cargoId === 'PASS' && l.load && l.load.amount > 0) sawLoaded = true;
  const ind = s.industries[0];
  if (ind) maxCommuter = Math.max(maxCommuter, ind.commuterSeatsThisMonth || 0);
  maxTransported = Math.max(maxTransported, town.transportedThisMonth || 0);
}
check(sawWaiting && maxWaitingA > 0, 'settlement housing produces waiting passengers at the housing stop', 'max waiting ' + maxWaitingA);
check(sawLoaded, 'bus loads passengers from the settlement');
check(fareUnits > 0 && fare > 0, 'delivered passengers pay fare income', 'units ' + fareUnits + ', fare ' + fare);
check(maxCommuter > 0, 'delivered passengers credit commuter seats to the sawmill', 'max commuter seats ' + maxCommuter);
check(maxTransported > 0, 'settlement passenger transport counter advances', 'max ' + maxTransported);

console.log('     (' + ((performance.now() - t0) / 1000).toFixed(1) + 's)');
if (failures.length) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
