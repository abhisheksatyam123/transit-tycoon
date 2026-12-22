#!/usr/bin/env bun
/**
 * Unit paths in the campaign: the path cache never changes a result (live and loaded games stay
 * equal), passability changes (canal, building) are seen by new and held paths, and searches over
 * the per-tick budget are retried.
 */
import { Game } from '../js/simulation/core/game.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';
import { spawnCivUnit, placeCivBuilding } from '../js/simulation/civ/units/civUnits.js';
import { findCivUnitPath } from '../js/simulation/civ/units/civPathfinder.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};
const json = JSON.stringify;

/** Campaign world (Modern era) with a flat test area and no deer. */
function world() {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 }), s = g.state;
  const era = HISTORY_10K_ERAS[3];
  s.history10k.eraId = era.id;
  s.history10k.historicalYear = era.startYear;
  syncCampaignCivEra(s);
  s.company.money = 1e8;
  for (let y = 10; y <= 60; y++) for (let x = 10; x <= 70; x++) {
    const t = s.map.tiles[y * s.map.width + x];
    if (!t.building && !t.road && !t.rail) Object.assign(t, { terrain: 'grass', height: 1, deposit: null, trees: 0, wilderness: false });
  }
  g.step();
  return g;
}
const water = (s, x, y0, y1) => { for (let y = y0; y <= y1; y++) s.map.tiles[y * s.map.width + x].terrain = 'water'; };
const spawn = (s, x, y) => spawnCivUnit(s, { factionId: 1, typeId: 'villager', x, y });
const byId = (g, id) => g.state.civUnits.find((u) => u.id === id);
// Field by field: a load fills some defaults (inventory, embarkedIn: null) and reorders keys.
const FIELDS = ['id', 'x', 'y', 'action', 'targetX', 'targetY', 'waypoints', 'gatherPath', 'pathPending', 'hp', 'carry'];
const snap = (g) => json(g.state.civUnits.map((u) => FIELDS.map((f) => u[f] ?? null))) + stateChecksum(g.state);

/** Step both games `ticks` ticks, running `drive` on each; returns the first differing tick or null. */
function together(a, b, ticks, drive = () => {}) {
  let first = null;
  for (let k = 0; k < ticks; k++) {
    drive(a, k);
    drive(b, k);
    a.step();
    b.step();
    if (first === null && (k < 50 || k % 50 === 0 || k === ticks - 1) && snap(a) !== snap(b)) first = k;
  }
  return first;
}

{ // a gather search (2500 nodes) and a move order (160 nodes) on the same route
  const g = world(), s = g.state;
  water(s, 30, 12, 36);
  const a = spawn(s, 25.5, 24.5).id, b = spawn(s, 25.5, 24.5).id;
  const tree = s.map.tiles[24 * s.map.width + 36];
  Object.assign(tree, { terrain: 'forest', trees: 3 });
  g.civOrder([a], { type: 'gather', treeTileX: 36, treeTileY: 24 });
  for (let k = 0; k < 3; k++) g.step();
  Object.assign(byId(g, b), { x: byId(g, a).x, y: byId(g, a).y });
  findCivUnitPath(s, byId(g, b).x, byId(g, b).y, 36.5, 24.5, { factionId: 1, maxNodes: 2500 });
  const h = Game.deserialize(g.serialize());
  const d = together(g, h, 5000, (gg, k) => {
    if (k === 0) gg.civOrder([b], { type: 'move', x: 36.5, y: 24.5 });
    if (k === 1500) gg.civOrder([b], { type: 'move', x: 25.5, y: 24.5 });
  });
  check(d === null, 'live and loaded stay equal after gather + move on one route', d === null ? '' : 'differ at tick ' + d);
}

{ // a canal dug across a route a unit is walking
  const g = world(), s = g.state;
  const a = spawn(s, 20.5, 30.5).id;
  g.civOrder([a], { type: 'move', x: 44.5, y: 30.5 });
  for (let k = 0; k < 10; k++) g.step();
  const before = findCivUnitPath(s, 25.5, 30.5, 36.5, 30.5, { factionId: 1 });
  const canal = g.buildCanal(32, 27, 32, 33);
  check(canal.ok, 'canal built', canal.error || '');
  const cached = findCivUnitPath(s, 25.5, 30.5, 36.5, 30.5, { factionId: 1 });
  const h = Game.deserialize(g.serialize());
  const fresh = findCivUnitPath(h.state, 25.5, 30.5, 36.5, 30.5, { factionId: 1 });
  check(json(cached) === json(fresh) && json(cached) !== json(before), 'cached path is dropped after buildCanal', json(cached));
  let reached = false;
  const d = together(g, h, 5000, (gg) => {
    const u = byId(gg, a);
    if (gg === g && Math.hypot(u.x - 44.5, u.y - 30.5) < 1.5) reached = true;
  });
  check(d === null, 'live and loaded stay equal after the canal', d === null ? '' : 'differ at tick ' + d);
  check(reached, 'the walking unit goes round the new canal');
}

{ // a building raised across a held path
  const g = world(), s = g.state;
  const a = spawn(s, 20.5, 40.5).id;
  g.civOrder([a], { type: 'move', x: 40.5, y: 40.5 });
  for (let k = 0; k < 10; k++) g.step();
  for (let y = 37; y <= 43; y += 1) placeCivBuilding(s, { factionId: 1, typeId: 'palisade_wall', x: 30, y, completed: true });
  let inside = 0, reached = false;
  for (let k = 0; k < 900; k++) {
    g.step();
    const u = byId(g, a);
    if (Math.floor(u.x) === 30 && u.y >= 37 && u.y < 44) inside++;
    if (Math.hypot(u.x - 40.5, u.y - 40.5) < 1.5) reached = true;
  }
  check(inside === 0 && reached, 'the walking unit goes round a new wall', 'ticks inside the wall ' + inside + ', reached ' + reached);
}

{ // 200 single orders in one tick: more searches than the budget
  const g = world(), s = g.state;
  water(s, 50, 36, 44);
  const ids = [];
  for (let i = 0; i < 200; i++) ids.push(spawnCivUnit(s, { factionId: 1, typeId: 'spearman', x: 44.5, y: 40.5 }).id);
  for (const id of ids) g.civOrder([id], { type: 'move', x: 58.5, y: 40.5 });
  g.step();
  const h = Game.deserialize(g.serialize());
  for (let k = 0; k < 10; k++) { g.step(); h.step(); }
  const straight = s.civUnits.filter((u) => ids.includes(u.id) && u.waypoints?.length === 1 && u.x < 50).length;
  check(straight === 0, 'every deferred search is retried', straight + ' units still on a straight line');
  const d = together(g, h, 600);
  check(d === null, 'live and loaded stay equal with deferred searches', d === null ? '' : 'differ at tick ' + d);
}

if (failures.length) { console.error('FAILED: ' + failures.join('; ')); process.exit(1); }
