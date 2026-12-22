#!/usr/bin/env bun
/**
 * Campaign (human_history_10k) economy rules, headless with real commands (only the era is chosen directly):
 *  - D1: transport infrastructure jobs are paid when queued (money + stockpile goods), no office materials;
 *    refund on cancel (in proportion) and undo, refusal with a clear message when the stockpile is short.
 *  - D6: one wallet (stockpile.gold reads/writes company.money), stockpile-only goods, migration of a save
 *    written by the base version (2a11799 fixture) with total value conserved, old stalled jobs resume.
 *  - D5: livestock rides the bullock cart; the Industrial era has a road steel carrier; GOOD feeds science.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Game } from '../js/simulation/core/game.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { creditCampaignCivStockpile, GOOD_SCIENCE_PER_UNIT } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';
import { TRANSPORT_GOODS_BY_ERA, transportGoodsFor } from '../js/config/transport/infraGoods.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};

function campaign(era) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const s = g.state;
  s.history10k.eraId = HISTORY_10K_ERAS[era].id;
  s.history10k.historicalYear = HISTORY_10K_ERAS[era].startYear;
  syncCampaignCivEra(s);
  return g;
}
const villagers = (g) => g.state.civUnits.filter((u) => u.typeId === 'villager' && u.factionId === 1).map((u) => u.id);
const money = (g) => g.state.company.money;
const stock = (g, k) => g.state.civFactions[0].stockpile[k] || 0;

// 1. Direct payment when queued in every era (road 60,50 -> 55,50: 6 tiles; 5 wood in eras 0-1, 5 stone in 2-5).
const expectedGoods = [6, 6, 6, 6, 6, 6];
for (let era = 0; era <= 5; era++) {
  const g = campaign(era);
  const resKey = era <= 1 ? 'wood' : 'stone';
  const m0 = money(g), q0 = stock(g, resKey);
  const r = g.buildRoad(60, 50, 55, 50, { builderIds: villagers(g) });
  const job = r.ok ? g.state.construction.jobs.find((j) => j.id === r.jobId) : null;
  const paid = r.ok && r.staged === true && job && job.directPay === true && !job.materials && job.paid === true
    && money(g) === m0 - r.cost && stock(g, resKey) === q0 - expectedGoods[era]
    && JSON.stringify(job.goodsPaid) === JSON.stringify({ [resKey]: expectedGoods[era] });
  const c = paid ? g.cancelConstructionJob(r.jobId) : { ok: false };
  const refunded = c.ok && money(g) === m0 && stock(g, resKey) === q0 && g.state.construction.jobs.length === 0;
  check(paid && refunded, 'era ' + era + ' road paid when queued and refunded on cancel',
    'paid=' + paid + ' refund=' + refunded + (r.ok ? '' : ' err=' + r.error));
}

// 2. Undo of a queued road returns money, goods and removes the job.
{
  const g = campaign(0);
  const m0 = money(g), w0 = stock(g, 'wood');
  const r = g.buildRoad(60, 50, 55, 50, { builderIds: villagers(g) });
  const u = g.undo();
  check(r.ok && u.ok && u.refunded === r.cost && money(g) === m0 && stock(g, 'wood') === w0
    && g.state.construction.jobs.length === 0 && u.goodsRefunded && u.goodsRefunded.wood === 6,
    'undo refunds money and goods', 'refunded ' + u.refunded + ', goods ' + JSON.stringify(u.goodsRefunded));
}

// 3. Proportional refund on cancel of a partly built job (rail, era 2: iron + wood; rail unlocks in Industrial).
{
  const g = campaign(2);
  g.state.civFactions[0].stockpile.iron = 50;
  const m0 = money(g), w0 = stock(g, 'wood'), i0 = stock(g, 'iron');
  const r = g.buildRail(60, 50, 53, 50);
  check(r.ok && r.staged, 'era 2 rail queued', r.ok ? '' : r.error);
  if (r.ok) {
    for (let k = 0; k < 80; k++) g.step();
    const job = g.state.construction.jobs.find((j) => j.id === r.jobId);
    const prog = job ? job.progress : 0;
    const c = g.cancelConstructionJob(r.jobId);
    const expectMoney = Math.round(r.cost * (1 - prog));
    const paid = job.goodsPaid;
    const expect = (k) => Math.floor((paid[k] || 0) * (1 - prog));
    check(prog > 0 && c.ok && c.refund.money === expectMoney
      && money(g) === m0 - r.cost + expectMoney
      && stock(g, 'wood') === w0 - (paid.wood || 0) + expect('wood')
      && stock(g, 'iron') === i0 - (paid.iron || 0) + expect('iron'),
      'cancel refunds in proportion', 'progress ' + prog.toFixed(3) + ', money ' + JSON.stringify(c.refund));
  }
}

// 4. Refusal with a clear message when the stockpile is short (era 2 starts with 0 iron; rail needs iron).
{
  const g = campaign(2);
  const m0 = money(g), i0 = stock(g, 'iron');
  const r = g.buildRail(60, 50, 50, 50);
  check(!r.ok && /Not enough iron in your stockpile: need \d+, have 0/.test(r.error || '')
    && money(g) === m0 && stock(g, 'iron') === i0 && g.state.construction.jobs.length === 0,
    'short stockpile refused with a clear message', r.error || '');
}

// 5. Goods price table: every era has road/rail/station goods, road affordable from starting stock.
{
  let ok = TRANSPORT_GOODS_BY_ERA.length === HISTORY_10K_ERAS.length;
  for (let era = 0; era < TRANSPORT_GOODS_BY_ERA.length; era++) {
    const road = transportGoodsFor(era, 'road', 'road', 10);
    const rail = transportGoodsFor(era, 'rail', 'rail', 10);
    const station = transportGoodsFor(era, 'station', 'rail', 4);
    const keys = (o) => Object.keys(o);
    if (!keys(road).length || !keys(rail).length || !keys(station).length) ok = false;
    const start = { wood: 120, stone: 60, iron: 0 };
    for (const k of keys(road)) if ((road[k] || 0) > start[k]) ok = false;
    if (keys(rail).some((k) => !['iron', 'wood', 'stone'].includes(k))) ok = false;
  }
  check(ok, 'price table fits starting stock for roads in every era');
}

// 6. Migration of a save written by the base version (2a11799) + old stalled rail job resumes.
{
  const gz = readFileSync(new URL('./fixtures/campaign-r12-save.json.gz', import.meta.url));
  const oldJson = gunzipSync(gz).toString('utf8');
  const rawOld = JSON.parse(oldJson);
  const oldMoney = rawOld.company.money, oldGold = rawOld.civFactions[0].stockpile.gold;
  const g = Game.deserialize(oldJson);
  const s = g.state, f = s.civFactions[0];
  check(rawOld.revision === 1 && s.revision === 2, 'base save revision 1 migrated to 2');
  check(s.company.money === oldMoney + oldGold && f.stockpile.gold === s.company.money && oldGold > 0,
    'wallet conserved: company.money + stockpile.gold (1 gold = 1 money)',
    oldMoney + '+' + oldGold + ' -> ' + s.company.money + ', gold ' + f.stockpile.gold);
  check(s.history10k.timberStock === 120 && s.history10k.stoneStock === 60 && f.stockpile.wood === 120 && f.stockpile.stone === 60,
    'timber/stone views derive from the faction stockpile');
  const job = s.construction.jobs[0];
  check(job && job.kind === 'rail' && !!job.materials, 'fixture has an old material-stalled rail job');
  for (let k = 0; k < 2000 && s.construction.jobs.length; k++) g.step();
  const tile = s.map.tiles[20 * s.map.width + 25];
  check(s.construction.jobs.length === 0 && s.construction.completed >= 1 && tile.rail > 0 && s.company.money === oldMoney + oldGold - 1320,
    'old stalled job resumed and built', 'jobs ' + s.construction.jobs.length + ', rail ' + tile.rail + ', money ' + s.company.money);
  // Saved form stores the wallet once and no derived mirrors.
  const rawNew = JSON.parse(g.serialize());
  check(Object.keys(rawNew.civFactions[0].stockpile).includes('gold') === false
    && Object.keys(rawNew.history10k).includes('timberStock') === false
    && Object.keys(rawNew.history10k).includes('stoneStock') === false,
    'save stores one wallet and no timber/stone mirror');
}

// 7. One wallet: writing stockpile.gold moves company.money and back.
{
  const g = campaign(0);
  const f = g.state.civFactions[0];
  const m0 = g.state.company.money;
  check(f.stockpile.gold === m0, 'gold reads company.money');
  f.stockpile.gold = m0 + 123;
  check(g.state.company.money === m0 + 123 && f.stockpile.gold === m0 + 123, 'gold writes company.money');
}

// 8. Livestock on the bullock cart (era 1) + Industrial road steel carrier (era 2).
{
  const g = campaign(1);
  const f = g.state.civFactions[0];
  const farm = g.fundIndustry('farm', 61, 47);
  const path = [{ x: 63, y: 50 }, { x: 63, y: 51 }, { x: 63, y: 52 }, { x: 63, y: 53 }];
  const road = g.buildRoadPath(path, { levelGround: true });
  const a = g.buildRoadStop(63, 50, 'truck'), b = g.buildRoadStop(63, 53, 'truck');
  const dep = g.buildDepot(62, 51, 'road', 2);
  const v = dep.ok ? g.buyVehicle(dep.depotId, { modelId: 'bullock_cart', cargoId: 'LVST' }) : { ok: false, error: dep.error };
  const setupOk = farm.ok && road.ok && a.ok && b.ok && dep.ok && v.ok;
  if (setupOk) {
    g.setOrders(v.vehicle.id, [{ stationId: a.stationId }, { stationId: b.stationId }]);
    g.startVehicle(v.vehicle.id);
  }
  let deliveredAt = -1;
  for (let k = 0; k < 4000 && setupOk; k++) {
    g.step();
    if ((g.state.history10k.deliveredTotal?.LVST || 0) > 0) { deliveredAt = k; break; }
  }
  check(setupOk && deliveredAt >= 0 && f.stockpile.food > 120, 'bullock cart delivers livestock to the settlement',
    setupOk ? 'tick ' + deliveredAt + ', LVST delivered ' + (g.state.history10k.deliveredTotal?.LVST || 0) : 'setup failed: ' + (farm.error || road.error || a.error || b.error || dep.error || v.error));

  // Steel in the Industrial era: the ox wagon carries STEL on roads (heavy_ox_wagon minHistoryEra 1).
  const g2 = campaign(2);
  Object.assign(g2.state.civFactions[0].stockpile, { iron: 100 }); // goods for the road depot
  const dep2 = g2.buildDepot(62, 51, 'road', 2);
  // A depot needs a road tile beside it; build the same short road first.
  const r2 = g2.buildRoadPath(path, { levelGround: true });
  const d2 = dep2.ok ? dep2 : g2.buildDepot(62, 51, 'road', 2);
  const steel = r2.ok && d2.ok ? g2.buyVehicle(d2.depotId, { modelId: 'heavy_ox_wagon', cargoId: 'STEL' }) : { ok: false, error: r2.error || d2.error };
  check(steel.ok, 'Industrial era has a road carrier for steel (heavy_ox_wagon STEL)', steel.ok ? '' : steel.error);
}

// 9. GOOD deliveries add a small science trickle to the faction science (feeds campaign research monthly).
{
  const g = campaign(1);
  const f = g.state.civFactions[0];
  const s0 = f.stockpile.science || 0;
  creditCampaignCivStockpile(g.state, 'GOOD', 10);
  check(f.stockpile.science === s0 + 10 * GOOD_SCIENCE_PER_UNIT, 'GOOD delivery gives a small science bonus');
}

// 10. Determinism: same commands on two fresh games give the same checksum.
{
  const run = () => {
    const g = campaign(2);
    g.buildRoad(60, 50, 55, 50, { builderIds: villagers(g) });
    for (let k = 0; k < 20; k++) g.step();
    return stateChecksum(g.state);
  };
  check(run() === run(), 'direct payment path is deterministic');
}

if (failures.length) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
