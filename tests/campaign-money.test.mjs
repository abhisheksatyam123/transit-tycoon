#!/usr/bin/env bun
/**
 * Campaign construction money: a job is paid when queued (money + stockpile goods) and exactly what was
 * charged comes back at most once, through cancel, undo, failure or overlap.
 */
import { Game } from '../js/simulation/core/game.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !info ? '' : ': ' + info));
};

function campaign(era) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const s = g.state;
  s.history10k.eraId = HISTORY_10K_ERAS[era].id;
  s.history10k.historicalYear = HISTORY_10K_ERAS[era].startYear;
  syncCampaignCivEra(s);
  return g;
}
const stock = (g) => {
  const sp = g.state.civFactions[0].stockpile;
  return { money: g.state.company.money, wood: sp.wood || 0, stone: sp.stone || 0, iron: sp.iron || 0 };
};
const str = (v) => JSON.stringify(v);
const same = (a, b) => str(a) === str(b);
const jobs = (g) => g.state.construction?.jobs || [];
const reload = (g) => Game.deserialize(g.serialize());
const tile = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
const run = (g) => { for (let i = 0; i < 4000 && jobs(g).length; i++) g.step(); };
const road = (g, x1 = 55, extra = {}) => g.buildRoad(60, 50, x1, 50, { staged: true, ...extra });

// 1. A cancelled or failed job refunds nothing again on undo.
for (const [name, steps, reloads] of [
  ['cancel then undo', 0, false], ['partial progress, cancel, undo', 60, false], ['cancel, save/load, undo', 60, true],
]) {
  let g = campaign(0);
  const r = road(g);
  for (let i = 0; i < steps; i++) g.step();
  if (reloads) g = reload(g);
  g.cancelConstructionJob(r.jobId);
  const after = stock(g);
  if (reloads) g = reload(g);
  const u = g.undo();
  check(r.ok && !(u.refunded > 0) && same(stock(g), after), name, str({ u, after, now: stock(g) }));
}
{
  const g = campaign(0);
  const before = stock(g);
  const r = road(g);
  for (let i = 0; i < 60; i++) g.step();
  g.undo();
  const after = stock(g);
  const c = g.cancelConstructionJob(r.jobId);
  check(!c.ok && same(stock(g), after) && after.money <= before.money, 'undo then cancel');
}
{
  let g = campaign(0);
  const before = stock(g);
  road(g);
  run(g);
  g = reload(g);
  const u = g.undo();
  check(u.ok && same(stock(g), before) && !tile(g, 57, 50).road, 'completed job still undoes with a full refund', str(stock(g)));
}

// 2. Callers cannot claim a build is already paid or free.
for (const [name, build] of [
  ['buildRoad prepaid', (g) => g.executeCommand('buildRoad', [60, 50, 30, 50, { prepaid: true }])],
  ['buildRoad free/instant', (g) => g.executeCommand('buildRoad', [60, 50, 30, 50, { free: true, instant: true }])],
  ['queueConstructionJob nested prepaid', (g) => g.executeCommand('queueConstructionJob', [{ kind: 'road', x0: 60, y0: 50, x1: 30, y1: 50, prepaid: true, opts: { prepaid: true, free: true } }])],
  ['direct game.buildRoad prepaid', (g) => g.buildRoad(60, 50, 30, 50, { prepaid: true })],
]) {
  const g = campaign(0);
  g.state.civUnits = []; // no gatherers: the wood count shows only what the build took
  const before = stock(g);
  const r = build(g);
  run(g);
  const now = stock(g);
  check(r.ok && now.money < before.money && now.wood === before.wood - 31, name, str({ r: r.error, before, now }));
}
{
  const g = campaign(0);
  const r = g.executeCommand('registerConstructionOffice', [{ x: 60, y: 50, vehicles: ['excavator'], materialStock: { steel: 99 } }]);
  check(r.ok && !r.office.vehicles.length && !(r.office.materialStock.steel > 0), 'bus cannot register free machinery or materials', str(r));
}
// A paid job still completes when its payment used the last money.
{
  const g = campaign(0);
  g.state.company.money = 540;
  const r = road(g);
  run(g);
  check(r.ok && tile(g, 57, 50).road > 0, 'job paid with the last money completes', str(r.error));
}

// 3. A job that fails at completion is refunded once.
for (const rush of [false, true]) {
  const g = campaign(0);
  const before = stock(g);
  const r = road(g);
  tile(g, 57, 50).building = { type: 'house', townId: 999 };
  if (rush) g.rushConstructionJob(r.jobId); else run(g);
  const after = stock(g);
  const u = g.undo();
  check(!jobs(g).length && same(after, before) && !(u.refunded > 0) && same(stock(g), before),
    'failed job refunded once' + (rush ? ' (rush)' : ''), str({ after, now: stock(g) }));
}

// 4. Redundant and overlapping jobs. The junction tile that gains a connection counts as new (money prices it too).
{
  const g = campaign(0);
  road(g);
  const after = stock(g);
  const b = road(g);
  check(!b.ok && b.reason === 'queued' && same(stock(g), after), 'duplicate queued road refused', str(b));
}
{
  const g = campaign(2);
  g.state.civFactions[0].stockpile.iron = 50;
  let spot;
  for (let y = 40; y < 80 && !spot; y++) {
    for (let x = 30; x < 90 && !spot; x++) if (g.buildRailStation(x, y, 'x', 3, { dryRun: true }).ok) spot = [x, y];
  }
  const a = g.buildRailStation(spot[0], spot[1], 'x', 3, { staged: true });
  const after = stock(g);
  const b = g.buildRailStation(spot[0], spot[1], 'x', 3, { staged: true });
  check(a.ok && !b.ok && same(stock(g), after), 'duplicate queued station refused', str(b));
}
{
  const g = campaign(0);
  road(g);
  run(g);
  const mid = stock(g);
  const r = road(g, 50);
  check(r.ok && mid.wood - stock(g).wood === 6 && mid.money - stock(g).money === r.cost, 'extension pays only for new tiles', str({ mid, now: stock(g) }));
}
{
  const g = campaign(0);
  const before = stock(g);
  const a = road(g);
  const b = road(g, 50);
  run(g);
  const total = before.money - stock(g).money;
  check(a.ok && b.ok && before.wood - stock(g).wood === 12 && total < a.cost + b.cost,
    'overlapping queued roads: the overlap is refunded at completion', str({ wood: before.wood - stock(g).wood, total, a: a.cost, b: b.cost }));
  g.undo();
  g.undo();
  check(same(stock(g), before), 'undoing both returns exactly what was kept', str({ before, now: stock(g) }));
}

// 5. The caller's tile list does not price or time a job.
{
  const g = campaign(0);
  const before = stock(g);
  const r = g.queueConstructionJob({ kind: 'road', x0: 60, y0: 50, x1: 30, y1: 50, tiles: [{ x: 60, y: 50 }] });
  check(r.ok && before.wood - stock(g).wood === 31 && r.job.tiles.length === 31 && r.job.totalTicks > 24, 'spec.tiles ignored', str(r.goodsPaid));
  const g2 = campaign(2);
  const w = stock(g2);
  const r2 = g2.queueConstructionJob({ kind: 'road', layer: 'rail', x0: 60, y0: 50, x1: 55, y1: 50 });
  check(r2.ok && r2.job.layer === 'road' && w.stone - stock(g2).stone === 6, 'road job cannot lay rail at road price', str(r2.goodsPaid));
}

// Roads built outside a job charge the same goods.
for (const era of [0, 2]) {
  const a = campaign(era), b = campaign(era);
  const before = stock(a);
  const r = a.buildRoad(60, 50, 55, 50);
  b.buildRoad(60, 50, 55, 50, { builderIds: [] });
  check(r.ok && same(stock(a), stock(b)), 'era ' + era + ' road without builderIds pays the same', str([stock(a), stock(b)]));
  a.undo();
  check(same(stock(a), before), 'era ' + era + ' and undo returns it');
}

// 6. Seeded random operations: stock + payments held by open jobs + payments for finished work never grows.
const RES = ['money', 'wood', 'stone', 'iron'];
const paidBy = (j) => ({ money: j.moneyPaid || 0, ...(j.goodsPaid || {}) });
function fuzz(seed, era, count) {
  let a = seed;
  const rnd = (n) => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return (a >>> 8) % n; };
  let g = campaign(era);
  g.state.civUnits = []; // no gatherers: nothing earns goods
  g.state.civFactions[0].stockpile.iron = 60;
  g.state.civFactions[0].stockpile.wood = 200;
  const finished = new Map(); // key -> payment that stays spent
  const total = () => {
    const s = stock(g);
    for (const p of [...jobs(g).map(paidBy), ...finished.values()]) for (const k of RES) s[k] += p[k] || 0;
    return s;
  };
  const line = () => {
    const x = 42 + rnd(20), y = 46 + rnd(6), len = 1 + rnd(8);
    return rnd(2) ? [x, y, x + len, y] : [x, y, x, y + len];
  };
  for (let n = 0; n < count; n++) {
    const before = total();
    const open = new Map(jobs(g).map((j) => [j.id, j]));
    const top = g.state.undoStack?.at(-1);
    const op = rnd(12);
    let undone = null;
    if (op <= 1) g.buildRoad(...line(), { staged: true });
    else if (op === 2) {
      const r = g.buildRoad(...line());
      if (r.ok) finished.set('u' + g.state.undoStack.at(-1).id + ':' + n, { money: r.cost, ...(r.goodsPaid || {}) });
    } else if (op === 3) {
      const [x0, y0, x1, y1] = line();
      g.executeCommand('queueConstructionJob', [{ kind: 'road', x0, y0, x1, y1, tiles: [{ x: x0, y: y0 }], opts: { prepaid: true } }]);
    } else if (op === 4 && open.size) g.cancelConstructionJob([...open.keys()][rnd(open.size)]);
    else if (op === 5) {
      const u = g.undo();
      if (u.ok && top) undone = { ids: top.jobIds || (top.jobId != null ? [top.jobId] : []), id: top.id };
    } else if (op === 6) for (let i = rnd(120); i > 0; i--) g.step();
    else if (op === 7 && open.size) {
      const j = [...open.values()][rnd(open.size)];
      const t = j.tiles[rnd(j.tiles.length)];
      if (!tile(g, t.x, t.y).building) tile(g, t.x, t.y).building = { type: 'house', townId: 999 };
      g.rushConstructionJob(j.id);
    } else if (op === 8 && open.size) g.rushConstructionJob([...open.keys()][rnd(open.size)]);
    else if (op === 9) g = reload(g);
    else if (op === 10) g.buildRailStation(42 + rnd(20), 46 + rnd(10), 'x', 2, { staged: true });
    else g.buildRail(...line(), { staged: true });
    // jobs that left the queue: what was not refunded stays counted as spent
    const now = new Set(jobs(g).map((j) => j.id));
    for (const [id, j] of open) {
      if (now.has(id)) continue;
      // after a reload the old object is stale only for jobs that did not change in this step
      const p = paidBy(j);
      const kept = {};
      for (const k of RES) {
        if (j.status === 'done') kept[k] = p[k] || 0;
        else if (j.status === 'failed') kept[k] = 0;
        else kept[k] = (p[k] || 0) - (k === 'money' ? Math.round(p[k] * (1 - j.progress)) : Math.floor((p[k] || 0) * (1 - j.progress)));
      }
      finished.set(id, kept);
      if (undone?.ids.includes(id) && j.status !== 'done') continue;
    }
    if (undone) {
      for (const id of undone.ids) if (open.get(id)?.status !== 'active' && open.get(id)?.status !== 'paused') finished.delete(id);
      for (const key of finished.keys()) if (String(key).startsWith('u' + undone.id + ':')) finished.delete(key);
    }
    const after = total();
    const grew = RES.filter((k) => after[k] > before[k] + 1e-6);
    if (grew.length) return 'seed ' + seed + ' step ' + n + ' op ' + op + ': ' + str({ before, after });
  }
  return null;
}
for (const [seed, era] of [[1, 0], [2, 2], [3, 0], [4, 2], [5, 3]]) {
  const bad = fuzz(seed, era, 150);
  check(!bad, 'random operations conserve money and goods (seed ' + seed + ')', bad || '');
}

if (failures.length) console.log('FAILED: ' + failures.join(', '));
process.exit(failures.length ? 1 : 0);
