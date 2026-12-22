/** Campaign rule bugs (recheck F2): era gates, goods, economic victory, skirmish over campaign, years. */
import path from 'node:path';

const root = process.env.TT_ROOT || path.resolve(import.meta.dir, '..');
const J = (p) => import(path.join(root, 'js', p));
const { Game } = await J('simulation/core/game.js');
const { executeCommand } = await J('simulation/core/commandBus.js');
const { syncCampaignCivEra } = await J('simulation/civ/economy/campaignCiv.js');
const { HISTORY_10K_ERAS } = await J('config/progression/history10k.js');
const { MODEL_BY_ID } = await J('config/transport/vehicles.js');
const { modelAvailable } = await J('simulation/transport/vehicles/vehicles.js');
const { campaignTransportOptions } = await J('simulation/progression/campaignTransport.js');
const { replacementCandidates } = await J('simulation/transport/vehicles/autoreplace.js');
const { evaluateCivVictory, getCivScenarioObjectives } = await J('simulation/civ/ai/civVictory.js');

let failed = 0, passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else { failed++; console.log('FAIL ' + name + ' ' + detail); }
}
function attempt(name, fn) {
  try { fn(); } catch (err) { check(name, false, 'threw ' + err.message); }
}

function campaign(era, stock = 5000) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const s = g.state;
  s.history10k.eraId = HISTORY_10K_ERAS[era].id;
  s.history10k.historicalYear = HISTORY_10K_ERAS[era].startYear;
  syncCampaignCivEra(s);
  if (stock != null) Object.assign(s.civFactions[0].stockpile, { wood: stock, stone: stock, iron: stock });
  return g;
}
const goods = (g) => { const sp = g.state.civFactions[0].stockpile; return [sp.wood, sp.stone, sp.iron].join(); };
const snap = (g) => g.state.company.money + '|' + goods(g);
const pts = [{ x: 40, y: 50 }, { x: 50, y: 50 }, { x: 60, y: 50 }];
const road = (g) => g.buildRoad(60, 50, 55, 50);
const junction = (g) => { road(g); g.buildRoad(58, 48, 58, 52); };

// 1. tile road tools: refused in the Neolithic without charge
const TOOLS = [
  ['upgradeHighway', road, (g) => g.upgradeHighway(60, 50, 55, 50)],
  ['buildRoundabout', null, (g) => g.buildRoundabout(55, 50)],
  ['buildInterchange', null, (g) => g.buildInterchange(55, 50)],
  ['roundabout 2', null, (g) => g.buildRoundaboutSized(55, 50, 2)],
  ['roundabout 3', null, (g) => g.buildRoundaboutSized(55, 50, 3)],
  ['roundabout 5', null, (g) => g.buildRoundaboutSized(55, 50, 5)],
  ['cloverleaf', null, (g) => g.buildCloverleafInterchange(55, 50)],
  ['trumpet', null, (g) => g.buildTrumpetInterchange(55, 50, 'S')],
  ['spiral', null, (g) => g.buildSpiralRoundabout(55, 50)],
  ['addRoadLane', road, (g) => g.addRoadLane(58, 50)],
  ['buildRoadWaypoint', road, (g) => g.buildRoadWaypoint(58, 50)],
  ['toggleOneWay', road, (g) => g.toggleOneWay(58, 50)],
  ['traffic lights', junction, (g) => g.setIntersectionControl(58, 50, 'lights')],
];
for (const [name, prep, run] of TOOLS) attempt(name, () => {
  const g = campaign(0);
  if (prep) prep(g);
  const before = snap(g);
  const r = run(g);
  check(name + ' refused at era 0', r.ok === false && /Locked until/.test(r.error), JSON.stringify(r).slice(0, 120));
  check(name + ' charges nothing', snap(g) === before);
});

// 1+3. allowed later: charges stockpile goods, returns them as goodsPaid, refused without goods
for (const [name, prep, run] of TOOLS) {
  if (name === 'toggleOneWay' || name === 'traffic lights') continue;
  attempt(name + ' goods', () => {
    const g = campaign(5);
    if (prep) prep(g);
    const before = goods(g).split(',').map(Number);
    const r = run(g);
    check(name + ' allowed at era 5', r.ok === true, r.error);
    const after = goods(g).split(',').map(Number);
    const paid = r.goodsPaid || {};
    check(name + ' goodsPaid matches stockpile', (paid.wood || 0) + (paid.stone || 0) + (paid.iron || 0) > 0
      && before[0] - after[0] === (paid.wood || 0) && before[1] - after[1] === (paid.stone || 0) && before[2] - after[2] === (paid.iron || 0),
    JSON.stringify([paid, before, after]));
    const p = campaign(5, 0);
    Object.assign(p.state.civFactions[0].stockpile, { wood: 20, stone: 20 });
    if (prep) prep(p);
    Object.assign(p.state.civFactions[0].stockpile, { wood: 0, stone: 0, iron: 0 });
    const b2 = snap(p);
    const r2 = run(p);
    check(name + ' refused without goods', r2.ok === false && /Not enough/.test(r2.error) && snap(p) === b2, JSON.stringify(r2).slice(0, 120));
  });
}

// 2. spline commands
const SPLINES = [
  ['spline rail', 2, (g) => g.buildSplineTrack(pts, { kind: 'rail' })],
  ['unified rail', 2, (g) => g.buildUnifiedSplineRail(pts, {})],
  ['unified maglev', 4, (g) => g.buildUnifiedSplineRail(pts, { railType: 3, electric: true })],
  ['unified bridge', 1, (g) => g.buildUnifiedBridgeSegment({ x: 40, y: 50 }, { x: 60, y: 50 })],
  ['unified road', 0, (g) => g.buildUnifiedSplineRoad(pts, {})],
];
for (const [name, era, run] of SPLINES) attempt(name, () => {
  if (era > 0) {
    const g = campaign(era - 1);
    const before = snap(g);
    const r = run(g);
    check(name + ' refused one era early', r.ok === false && /Locked until/.test(r.error || '') && snap(g) === before, JSON.stringify(r).slice(0, 120));
  }
  const g = campaign(era);
  const money = g.state.company.money, st = goods(g);
  const r = run(g);
  check(name + ' allowed and paid', r.ok === true && g.state.company.money < money && goods(g) !== st, JSON.stringify([r.ok, money - g.state.company.money]));
});
attempt('spline road price', () => {
  const g = campaign(0);
  const tile = campaign(0);
  const m0 = tile.state.company.money;
  tile.buildRoad(60, 50, 55, 50); // 6 tiles
  const m1 = g.state.company.money;
  g.buildUnifiedSplineRoad([{ x: 40, y: 50 }, { x: 46, y: 50 }], {});
  check('spline road price per tile equals tile road', m1 - g.state.company.money === m0 - tile.state.company.money);
});
attempt('spline vehicles', () => {
  const early = campaign(1);
  early.buildUnifiedSplineRoad(pts, {});
  const b = snap(early);
  for (const [n, r] of [
    ['bus', early.spawnUnifiedTransitVehicle({ type: 'bus' })],
    ['cargo plane', early.spawnUnifiedAirOrNavalCraft('cargo_plane', 1)],
    ['cargo ship', early.spawnUnifiedAirOrNavalCraft('cargo_ship', 1)],
  ]) check(n + ' refused at era 1', !!r && r.ok === false, JSON.stringify(r).slice(0, 100));
  check('refused vehicles cost nothing', snap(early) === b);
  const g = campaign(3);
  g.buildUnifiedSplineRail(pts, {});
  let m = g.state.company.money;
  const train = g.spawnSplineTrainOrBus({ kind: 'rail' });
  check('spline train charged', train && train.id != null && g.state.company.money < m);
  m = g.state.company.money;
  const plane = g.spawnUnifiedAirOrNavalCraft('cargo_plane', 1);
  check('cargo plane charged', plane && plane.id != null && g.state.company.money < m);
});

// 4. economic victory counts earned money only
attempt('victory', () => {
  const g = campaign(0, null);
  const s = g.state;
  s.civStats = { ...(s.civStats || {}), transitDeliveries: 50 };
  g.borrow(200000);
  evaluateCivVictory(s);
  check('no victory at start / after borrowing', !s.civVictory, JSON.stringify(s.civVictory));
  const grow = () => getCivScenarioObjectives(s, 1).find((o) => /Grow treasury/.test(o.label));
  check('grow treasury objective not ticked', !grow() || (!grow().done && grow().progressText.startsWith('0/')), grow() && grow().progressText);
  const loaded = Game.deserialize(g.serialize()).state;
  check('baseline survives save/load', loaded.history10k.treasuryBaseline === s.history10k.treasuryBaseline && Number.isFinite(loaded.history10k.treasuryBaseline));
  s.company.money += 4999;
  evaluateCivVictory(s);
  check('4999 earned is not enough', !s.civVictory);
  delete s.history10k.treasuryBaseline; // old save: default baseline
  s.company.money += 200;
  evaluateCivVictory(s);
  check('earned 5000 wins', s.civVictory && s.civVictory.victoryType === 'economic');
});

// 5. skirmish / battle lab / mass war over a campaign
for (const cmd of [['civLoadSkirmishPreset', { presetId: 'continental_divide' }], ['civSpawnBattleLab', { id: 'mass_stone_mirror' }], ['civSpawnMassWar', {}]]) attempt(cmd[0], () => {
  const g = campaign(0, null);
  const money = g.state.company.money;
  const r = g[cmd[0]](cmd[1]);
  check(cmd[0] + ' loaded', r && r.ok, JSON.stringify(r).slice(0, 100));
  const gold = Number(g.state.civFactions[0].stockpile.gold) || 0;
  const L = Game.deserialize(g.serialize());
  check(cmd[0] + ' reload keeps money and gold apart', L.state.company.money === money && (Number(L.state.civFactions[0].stockpile.gold) || 0) === gold,
    [L.state.company.money, money, L.state.civFactions[0].stockpile.gold, gold].join());
  L.state.civFactions[0].stockpile.gold = gold + 7;
  check(cmd[0] + ' stockpile gold is its own', L.state.company.money === money);
  const hw = L.buildRoundabout(20, 20, { dryRun: true });
  check(cmd[0] + ' stays ungated after reload', !/Locked until/.test(hw.error || ''), hw.error);
});
attempt('skirmish trade', () => {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  g.civLoadSkirmishPreset({ presetId: 'continental_divide' });
  for (let i = 0; i < 900; i++) g.step();
  const f = g.state.civFactions[1].stockpile;
  check('rival trade income as before ea86e26', Math.round(f.gold) === 2056 && Math.round(f.wood) === 685, f.gold + ' ' + f.wood);
});
attempt('new campaign', () => {
  const s = campaign(0, null).state;
  check('new campaign is gated again', campaignTransportOptions(s).active === true);
});

// 6. calendar years ignored for autoreplace / wagons
attempt('years', () => {
  const g = campaign(5);
  g.state.date.year = 1950;
  const r = g.setAutoreplace('eng_puffer', 'eng_bolt');
  check('autoreplace to era model ignores year', r.ok === true, r.error);
  check('candidates include era model', replacementCandidates('eng_puffer', 1950, false, g.state).some((m) => m.id === 'eng_bolt'));
  const early = campaign(2);
  const r2 = early.setAutoreplace('eng_puffer', 'eng_bolt');
  check('autoreplace still era gated', r2.ok === false, r2.error);
});

// 7. menu agrees with the purchase rule
attempt('menu', () => {
  const g = campaign(5);
  const bad = campaignTransportOptions(g.state).available.filter((i) => i.category === 'vehicle'
    && MODEL_BY_ID[i.id].kind !== 'wagon' && !MODEL_BY_ID[i.id].primitive && !MODEL_BY_ID[i.id].animal && !modelAvailable(g.state, MODEL_BY_ID[i.id]));
  check('menu lists only buyable models', bad.length === 0, bad.map((i) => i.id).join());
  check('tram track not offered', !campaignTransportOptions(g.state).available.some((i) => i.key === 'tram:track' || i.key === 'stop:tram'));
});

// after merging fix/money: queued upgrades, grid, command flags, undo
attempt('queued upgrade', () => {
  const g = campaign(5);
  g.buildRoad(60, 50, 55, 50, { instant: true });
  const q = g.queueConstructionJob({ kind: 'road', layer: 'road', x0: 60, y0: 50, x1: 55, y1: 50, opts: { roadType: 'avenue', upgrade: true } });
  check('upgrade job queued', q.ok === true, q.error);
  const after = snap(g);
  for (let i = 0; i < 3000 && g.state.construction.jobs.some((j) => j.id === q.job.id); i++) g.step();
  const t = g.state.map.tiles[50 * g.state.map.width + 57];
  check('upgrade job finished', t.roadType === 'avenue', t.roadType);
  check('upgrade job not charged again', goods(g) === after.split('|')[1], after + ' -> ' + snap(g));
});
attempt('grid shortage', () => {
  const g = campaign(5, 0);
  g.state.civFactions[0].stockpile.stone = 15;
  const tiles = () => g.state.map.tiles.filter((t) => t.road).length;
  const before = [snap(g), tiles()].join();
  const r = g.buildRoadGrid(30, 30, 40, 40, {});
  check('grid refused whole', r.ok === false && /Not enough/.test(r.error) && [snap(g), tiles()].join() === before, JSON.stringify(r));
});
attempt('command flags', () => {
  const g = campaign(0);
  const flags = { free: true, instant: true, prepaid: true, ignoreTechGate: true };
  for (const [cmd, args] of [['buildInterchange', [55, 50, flags]], ['buildUnifiedSplineRail', [pts, flags]], ['upgradeHighway', [60, 50, 55, 50, flags]]]) {
    const r = executeCommand(g, cmd, args);
    check(cmd + ' gate holds with trusted flags', r.ok === false, JSON.stringify(r).slice(0, 100));
  }
});
for (const [name, prep, run] of TOOLS) {
  // waypoints and traffic lights add no undo entry
  if (['toggleOneWay', 'traffic lights', 'buildRoadWaypoint'].includes(name)) continue;
  attempt(name + ' undo', () => {
    const g = campaign(5);
    if (prep) prep(g);
    const before = snap(g);
    run(g);
    const u = g.undo();
    check(name + ' undo returns money and goods', u.ok === true && snap(g) === before, before + ' -> ' + snap(g));
  });
}

console.log('campaign-rules: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
