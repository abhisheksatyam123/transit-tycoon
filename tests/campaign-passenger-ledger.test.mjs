#!/usr/bin/env bun
/**
 * Campaign passenger/mail production: the amount reaching a station does not depend on how many
 * homes the settlement's people are spread over, every generated unit is accounted for, a
 * settlement with nobody left produces nothing and the town counters are numbers.
 */
import { Game } from '../js/simulation/core/game.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';
import { distributeCampaignPassengers } from '../js/simulation/transport/stations/campaignPassengers.js';
import { buildCoverage, markPickup, takeWaiting, waitingAmount } from '../js/simulation/transport/stations/stations.js';
import { updateCargo } from '../js/simulation/transport/stations/stationCargo.js';
import { recordTownDelivery } from '../js/simulation/city/townGrowth.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};
const must = (r, what) => { if (!r || !r.ok) throw new Error(what + ': ' + (r && (r.error || r.reason))); return r; };

/** Settlement of 40 people, `huts` mud huts beside one bus stop (no civic centre), rating 75. */
function world(huts, stops = 1) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 }), s = g.state;
  const era = HISTORY_10K_ERAS[3];
  s.history10k.eraId = era.id;
  s.history10k.historicalYear = era.startYear;
  syncCampaignCivEra(s);
  s.company.money = 1e8;
  Object.assign(s.civFactions[0].stockpile, { wood: 1e5, stone: 1e5, iron: 1e5 }); // goods for stations, stops, depots and rail
  for (let y = 56; y <= 68; y++) for (let x = 56; x <= 78; x++) {
    const t = s.map.tiles[y * s.map.width + x];
    if (!t.building && !t.road && !t.rail) Object.assign(t, { terrain: 'grass', height: 1, deposit: null, trees: 0, wilderness: false });
  }
  must(g.buildRoad(62, 62, 72, 62), 'road');
  const stations = [64, 66].slice(0, stops).map((x) => {
    const id = must(g.buildRoadStop(x, 62, 'bus'), 'stop').stationId;
    return s.stations.find((st) => st.id === id);
  });
  for (const st of stations) for (const c of ['PASS', 'MAIL']) { markPickup(s, st, c); st.rating[c] = 75; }
  const hut = s.civBuildings.find((b) => b.typeId === 'mud_hut');
  s.civBuildings = Array.from({ length: huts }, (_, i) => ({ ...hut, id: 9000 + i, x: 63 + (i % 4), y: 60 + ((i >> 2) % 2) }));
  return { g, s, stations, town: s.towns[0] };
}

/** `months` of production with the stations emptied after every chunk. */
function produce(w, months) {
  const total = { passengers: 0, mail: 0, deliveredPassengers: 0, deliveredMail: 0 };
  const coverage = buildCoverage(w.s);
  for (let m = 0; m < months; m++) for (const day of [1, 8, 15, 22]) {
    w.s.date.day = day;
    const r = distributeCampaignPassengers(w.g, coverage);
    for (const k in total) total[k] += r[k];
    for (const st of w.stations) { st.cargo.PASS = []; st.cargo.MAIL = []; }
  }
  return total;
}

for (const stops of [1, 2]) {
  const base = produce(world(1, stops), 12);
  check(base.deliveredPassengers > 0 && base.deliveredMail > 0, stops + ' stop(s), one hut: cargo arrives',
    base.deliveredPassengers + ' of ' + base.passengers + ' passengers, ' + base.deliveredMail + ' of ' + base.mail + ' mail');
  for (const huts of [3, 6, 12]) {
    const r = produce(world(huts, stops), 12);
    for (const [kind, got, want] of [['passengers', r.deliveredPassengers, base.deliveredPassengers], ['mail', r.deliveredMail, base.deliveredMail]]) {
      check(Math.abs(got - want) <= want * 0.05, stops + ' stop(s), ' + huts + ' huts: same ' + kind, got + ' against ' + want);
    }
    check(r.deliveredPassengers * 100 <= r.passengers * 75 && r.deliveredMail * 100 <= r.mail * 75,
      stops + ' stop(s), ' + huts + ' huts: nothing above the rating share');
  }
}

{ // ledger: generated = lost to rating + waiting + aboard + delivered + expired
  const w = world(6, 2), [a] = w.stations, coverage = buildCoverage(w.s);
  const waiting = () => w.stations.reduce((n, st) => n + waitingAmount(st, 'PASS'), 0);
  let generated = 0, lost = 0, aboard = 0, delivered = 0, expired = 0, saved = null;
  for (let day = 0; day < 360; day++) {
    w.s.date.day = (day % 30) + 1;
    const before = waiting();
    const r = distributeCampaignPassengers(w.g, coverage);
    const accepted = waiting() - before;
    if (accepted !== r.deliveredPassengers) check(false, 'production matches the waiting change', 'day ' + day);
    generated += r.passengers;
    lost += r.passengers - accepted;
    const pre = waiting();
    for (const st of w.stations) updateCargo(w.g, st); // rating update and decay of waiting cargo
    expired += pre - waiting();
    for (const st of w.stations) { st.rating.PASS = 75; st.rating.MAIL = 75; }
    if (day % 10 === 9) { delivered += aboard; aboard = takeWaiting(a, 'PASS', 8).amount; }
    if (day === 200) saved = w.g.serialize();
  }
  const sum = lost + waiting() + aboard + delivered + expired;
  const ledger = JSON.stringify({ generated, lost, waiting: waiting(), aboard, delivered, expired });
  check(generated > 0 && sum === generated && delivered > 0 && expired > 0, 'passenger ledger balances', ledger);
  check(Math.abs((generated - lost) - generated * 0.75) <= 1, 'rating loss is exactly the rating share', (generated - lost) + ' of ' + generated);
  const h = Game.deserialize(saved);
  check(h.state.stations.some((st) => st.campaignCarry), 'the rounding carry is saved');
}

{ // the carry survives save/load: live and loaded produce the same from here on
  const w = world(6, 2);
  produce(w, 1);
  w.s.date.day = 1;
  distributeCampaignPassengers(w.g, buildCoverage(w.s));
  const h = Game.deserialize(w.g.serialize());
  const loaded = { g: h, s: h.state, stations: w.stations.map((st) => h.state.stations.find((x) => x.id === st.id)) };
  const a = JSON.stringify(produce(w, 6)), b = JSON.stringify(produce(loaded, 6));
  check(a === b, 'live and loaded produce the same', a + ' / ' + b);
}

{ // nobody left: no buildings, no living villagers
  const w = world(1);
  w.s.civBuildings = [];
  for (const u of w.s.civUnits) { u.hp = 0; u.action = 'dead'; }
  const r = produce(w, 3);
  check(r.passengers === 0 && r.mail === 0, 'an empty settlement produces nothing', JSON.stringify(r));
}

{ // town counters
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 }), town = g.state.towns[0];
  recordTownDelivery(town, 'PASS', 5, g.state);
  recordTownDelivery(town, 'GOOD', 3, g.state);
  check(town.deliveredPassThisMonth === 5 && town.goodsThisMonth === 3 && town.goodsDelivered === 3,
    'campaign town counts deliveries', [town.deliveredPassThisMonth, town.goodsThisMonth, town.goodsDelivered].join(','));
  Object.assign(town, { deliveredPassThisMonth: null, goodsThisMonth: undefined, goodsDelivered: null }); // an old save
  const h = Game.deserialize(g.serialize()), old = h.state.towns[0];
  recordTownDelivery(old, 'MAIL', 2, h.state);
  recordTownDelivery(old, 'GOOD', 1, h.state);
  check(old.deliveredPassThisMonth === 2 && old.goodsThisMonth === 1 && old.goodsDelivered === 1, 'an old save is repaired');
}

if (failures.length) { console.error('FAILED: ' + failures.join('; ')); process.exit(1); }
