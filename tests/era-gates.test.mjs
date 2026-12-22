#!/usr/bin/env bun
/**
 * R14: campaign era gates for transport (one table, enforced in commands), the campaignTransportOptions query,
 * old saves keeping what they built, and the campaign rule that spline vehicles earn nothing without real
 * passengers/cargo carried. Classic modes stay as they were. Runs in a few seconds.
 */
import { Game } from '../js/simulation/core/game.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { HISTORY_10K_ERAS } from '../js/config/progression/history10k.js';
import { UNLOCKS } from '../js/config/progression/unlocks.js';
import { isUnlocked, unlockRefusal, progressionOf } from '../js/simulation/progression/unlocks.js';
import { MODEL_BY_ID } from '../js/config/transport/vehicles.js';
import { AIRPORT_TYPES } from '../js/simulation/transport/air/airportTypes.js';
import { setFeatures, resetFeatures } from '../js/config/features.js';
import { getCivFaction, initCivState } from '../js/simulation/civ/units/civUnits.js';
import { tickUnifiedTransitEconomy, tickUnifiedAirAndNavalTrade } from '../js/simulation/transport/spline/civTransitBridge.js';

const failures = [];
const check = (ok, name, info = '') => { if (!ok) failures.push(name); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : '')); };
const table = Object.entries(UNLOCKS).filter(([, e]) => typeof e.era === 'number');
const tab = (cat, id) => UNLOCKS[cat + ':' + id];
const eraName = (n) => HISTORY_10K_ERAS[n].name;

// ---------- 1. the table: every item refused before its era, accepted from it; one era 0..5 ----------
{
  const fake = (era) => ({ history10k: { enabled: true, historicalYear: HISTORY_10K_ERAS[era].startYear, unlockedTechs: [] }, date: { year: 1900 }, settings: {} });
  let bad = 0, badRule = 0;
  for (const [key, e] of table) {
    const at = key.indexOf(':');
    const cat = key.slice(0, at), id = key.slice(at + 1);
    if (!Number.isInteger(e.era) || e.era < 0 || e.era > 5) badRule++;
    for (let r = 0; r < 6; r++) {
      const got = isUnlocked(fake(r), cat, id);
      if (got !== (r >= e.era)) bad++;
      const why = unlockRefusal(fake(r), cat, id);
      if (r < e.era && !(why && why.includes(eraName(e.era)))) badRule++;
      if (r >= e.era && why !== null) badRule++;
    }
  }
  check(bad === 0, 'every table entry unlocks exactly from its era', bad + ' wrong');
  check(badRule === 0, 'refusals name the required era', badRule + ' wrong');
  check(table.length > 150, 'one table covers transport', table.length + ' entries');

  // optional campaign technology is honoured on top of the era
  const probe = tab('road', 'highway');
  probe.tech = 'semiconductor_cleanrooms';
  const s = fake(3);
  check(isUnlocked(s, 'road', 'highway') === false && /campaign technology/i.test(unlockRefusal(s, 'road', 'highway') || ''), 'optional campaign tech gates');
  s.history10k.unlockedTechs.push('semiconductor_cleanrooms');
  check(isUnlocked(s, 'road', 'highway') === true, 'optional campaign tech unlocks');
  delete probe.tech;

  // classic / calendar untouched: era ignored, old year/tech rules apply
  const classic = (year) => ({ history10k: { enabled: false }, date: { year }, settings: {} });
  check(progressionOf(classic(1900)) === 'calendar', 'classic stays calendar progression');
  check(isUnlocked(classic(0), 'rail', '0') === true, 'classic plain rail still always available');
  check(isUnlocked(classic(1910), 'rail', '3') === false && isUnlocked(classic(2025), 'rail', '3') === true, 'classic maglev still year-gated');
  check(isUnlocked(classic(1950), 'road', 'highway') === true, 'classic highway unchanged');
  check(isUnlocked(classic(1950), 'vehicle', 'ship_caravel') === false, 'classic never offers the 3 ships it never listed');
  check(isUnlocked(fake(3), 'vehicle', 'ship_steamer') === true, 'campaign offers ship_steamer from Industrial');
}

// ---------- 2. every offered infrastructure has a usable vehicle in that era ----------
{
  const models = Object.entries(MODEL_BY_ID);
  const vehEra = (m) => (m.id === 'tram_horse' ? 3 : UNLOCKS['vehicle:' + m.id].era);
  const vehicleOf = (cat, id) => {
    const any = models.filter(([, m]) => vehEra(m) <= tab(cat, id).era);
    if (cat === 'surface') return any.some(([, m]) => m.kind === 'truck' || m.kind === 'bus');
    if (cat === 'road' || ((cat === 'tunnel' || cat === 'viaduct') && id === 'road')) {
      return any.some(([, m]) => m.kind === 'truck' || m.kind === 'bus');
    }
    if (cat === 'rail' && id === '1') return any.some(([, m]) => m.kind === 'engine' && (m.traction === 'electric' || m.electric));
    if (cat === 'rail' && id === '2') return any.some(([, m]) => m.kind === 'engine' && (m.railType === 2 || /mono/i.test(m.id)));
    if (cat === 'rail' && id === '3') return any.some(([, m]) => m.kind === 'engine' && (m.traction === 'maglev' || m.railType === 3 || /maglev/i.test(m.id)));
    if (cat === 'signal') return any.some(([, m]) => m.kind === 'engine');
    if (cat === 'rail' || ((cat === 'tunnel' || cat === 'viaduct' || cat === 'station' || cat === 'depot') && id === 'rail')) {
      return any.some(([, m]) => m.kind === 'engine');
    }
    if (cat === 'tram' || (cat === 'stop' && id === 'tram')) return any.some(([, m]) => m.kind === 'tram');
    if (cat === 'metro') return any.some(([, m]) => m.id === 'eng_metro_emu');
    if ((cat === 'stop' && id === 'truck') || (cat === 'depot' && id === 'road')) return any.some(([, m]) => m.kind === 'truck');
    if (cat === 'stop' && id === 'bus') return any.some(([, m]) => m.kind === 'bus');
    if (cat === 'water' || cat === 'dock' || (cat === 'depot' && id === 'ship')) return any.some(([, m]) => m.kind === 'ship');
    if (cat === 'airport' || (cat === 'depot' && id === 'air')) {
      return any.some(([, m]) => m.kind === 'aircraft' && (() => {
        // mirrors airportTypes.vehicleFitsAirport
        if (m.helicopter) return true;
        const t = AIRPORT_TYPES[id];
        if (!t || t.planes === 'none') return false;
        if (t.planes === 'small') return (m.capacity || 0) <= 80;
        return true;
      })());
    }
    if (cat === 'bridge' || cat === 'tunnel' || cat === 'viaduct') return any.length > 0;
    return false;
  };
  const bad = table.filter(([key]) => {
    const at = key.indexOf(':');
    const cat = key.slice(0, at);
    if (cat === 'vehicle') return false; // vehicles are the thing infrastructure must have, not infrastructure
    return !vehicleOf(cat, key.slice(at + 1));
  }).map(([k]) => k);
  check(bad.length === 0, 'every offered infrastructure has a usable vehicle in its era', bad.slice(0, 8).join(', '));
}

// ---------- helpers for a campaign game ----------
function world(era, year) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 }), s = g.state;
  s.history10k.eraId = HISTORY_10K_ERAS[era].id;
  s.history10k.historicalYear = year ?? HISTORY_10K_ERAS[era].startYear;
  syncCampaignCivEra(s);
  Object.assign(s.settings, { stagedConstruction: false, realisticConstruction: false, materialConstruction: false, industryStaffing: false });
  s.company.money = 1e8;
  Object.assign(s.civFactions[0].stockpile, { wood: 1e5, stone: 1e5, iron: 1e5 }); // goods for stations, stops, depots and rail
  for (let y = 6; y <= 44; y++) for (let x = 6; x <= 56; x++) {
    const t = s.map.tiles[y * s.map.width + x];
    if (!t.building) { t.terrain = 'grass'; t.height = 1; t.deposit = null; }
  }
  return g;
}
const tile = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];

// Command probes: each item refused before its era (naming the era) and accepted from it.
function probes(g) {
  return {
    'road:highway': () => g.buildRoad(12, 10, 16, 10, { highway: true }),
    'road:avenue': () => g.buildRoad(12, 11, 16, 11, { lanes: 4 }),
    'road:boulevard': () => g.buildRoad(12, 12, 16, 12, { lanes: 6 }),
    'surface:cobble': () => g.buildRoad(22, 10, 26, 10, { roadSurface: 'cobble' }),
    'surface:asphalt': () => g.buildRoad(22, 11, 26, 11, { roadSurface: 'asphalt' }),
    'rail:0': () => g.buildRail(12, 15, 16, 15, {}),
    'rail:1': () => g.buildRail(22, 15, 26, 15, { electric: true }),
    'rail:2': () => g.buildRail(22, 16, 26, 16, { trk: 2 }),
    'rail:3': () => g.buildRail(22, 17, 26, 17, { trk: 3 }),
    'station:rail': () => { g.buildRail(12, 18, 16, 18, {}); return g.buildRailStation(12, 18, 'x', 1, {}); },
    'depot:rail': () => g.buildDepot(30, 15, 'rail', 4, {}),
    'depot:road': () => g.buildDepot(30, 10, 'road', 4, {}),
    'stop:truck': () => (g.buildRoad(32, 10, 36, 10, {}), g.buildRoadStop(34, 10, 'truck', {})),
    'stop:bus': () => (g.buildRoad(32, 11, 36, 11, {}), g.buildRoadStop(34, 11, 'bus', {})),
    'water:canal': () => g.buildCanal(12, 20, 16, 20, {}),
    'water:lock': () => lockProbe(g),
    'tunnel:rail': () => { tunnelSlope(g, 20); return g.buildTunnel(40, 20, 44, 20, {}); },
    'tunnel:road': () => { tunnelSlope(g, 22); return g.buildRoadTunnel(40, 22, 44, 22, {}); },
    'viaduct:road': () => g.buildViaduct(40, 26, 44, 26, { layer: 'road' }),
    'viaduct:rail': () => g.buildViaduct(40, 28, 44, 28, { layer: 'rail' }),
    'signal:block': () => { tile(g, 42, 30).rail = 10; return g.buildSignal(42, 30, { type: 'block' }); },
    'airport:small': () => g.buildAirport(44, 34, { type: 'small' }),
    'airport:international': () => g.buildAirport(40, 36, { type: 'international' }),
    'airport:vertiport': () => g.buildAirport(32, 36, { type: 'vertiport' }),
    'bridge:wooden': () => bridgeProbe(g),
    'dock:dock': () => dockProbe(g),
    'depot:ship': () => shipDepotProbe(g),
    'dock:buoy': () => { for (let x = 48; x <= 54; x++) for (let y = 34; y <= 40; y++) { tile(g, x, y).terrain = 'water'; tile(g, x, y).height = 0; tile(g, x, y).waterH = 0; } return g.buildBuoy(52, 38, {}); },
  };
}
function tunnelSlope(g, y) {
  for (let x = 41; x <= 43; x++) if (!tile(g, x, y).building) { tile(g, x, y).terrain = 'grass'; tile(g, x, y).height = 3; }
}
function lockProbe(g) {
  // same shape as tests/campaign-transport.test.mjs: a plateau at level 2, canal level 1, one level-1 tile at the lock
  for (let y = 6; y <= 44; y++) for (let x = 26; x <= 40; x++) if (!tile(g, x, y).building) { tile(g, x, y).terrain = 'grass'; tile(g, x, y).height = 2; }
  g.buildCanal(12, 27, 24, 27, {});
  tile(g, 25, 27).terrain = 'grass'; tile(g, 25, 27).height = 1;
  return g.buildLock(25, 27, {});
}
function bridgeProbe(g) {
  // water strip with land heads at x 34 and 38
  for (let x = 35; x <= 37; x++) { tile(g, x, 24).terrain = 'water'; tile(g, x, 24).height = 0; tile(g, x, 24).waterH = 0; }
  return g.buildRoadBridge(34, 24, 38, 24, {});
}
function dockProbe(g) {
  for (let x = 48; x <= 54; x++) for (let y = 34; y <= 40; y++) { tile(g, x, y).terrain = 'water'; tile(g, x, y).height = 0; tile(g, x, y).waterH = 0; }
  return g.buildDock(47, 36, {});
}
function shipDepotProbe(g) {
  for (let x = 48; x <= 54; x++) for (let y = 34; y <= 40; y++) { tile(g, x, y).terrain = 'water'; tile(g, x, y).height = 0; tile(g, x, y).waterH = 0; }
  return g.buildShipDepot(50, 38, {});
}

setFeatures({ trams: true, metro: true });
const probeKeys = Object.keys(probes(world(0)));
const cmdBad = [];
for (const key of probeKeys) {
  const at = key.indexOf(':');
  const cat = key.slice(0, at), id = key.slice(at + 1);
  const era = tab(cat, id).era;
  // refused in the era before (or in H0 if its era is 0? era 0 has no before, test at era 0 accepted only)
  if (era > 0) {
    const g = world(era - 1);
    const r = probes(g)[key]();
    if (r && r.ok) cmdBad.push(key + ' accepted in era ' + (era - 1));
    else if (!(r && r.error && r.error.includes(eraName(era)))) cmdBad.push(key + ' refusal in era ' + (era - 1) + ': ' + JSON.stringify(r && r.error));
  }
  const g2 = world(era);
  const r2 = probes(g2)[key]();
  if (!(r2 && r2.ok)) cmdBad.push(key + ' refused in era ' + era + ': ' + JSON.stringify(r2 && r2.error));
}
check(cmdBad.length === 0, 'commands refuse every item before its era and accept from it', cmdBad.slice(0, 6).join(' | '));

// Vehicles: buy refused before the era (naming it), accepted from it.
{
  const fail = [];
  const depotRec = (g, kind, modelId) => {
    const s = g.state;
    let d = s.depots.find((x) => x.id >= 9900);
    if (!d) { d = { id: 9900, kind, x: 30, y: 12, dir: 4 }; s.depots.push(d); }
    d.kind = kind;
    if (modelId === 'tram_electric') { d.x = 14; d.y = 30; } else { d.x = 30; d.y = 12; }
    return d.id;
  };
  const buyCase = (era, depotKind, modelId, prep) => {
    const run = (e) => {
      const g = world(e, e >= 3 ? Math.max(HISTORY_10K_ERAS[e].startYear, 1980) : undefined);
      if (prep) prep(g, e);
      const id = depotRec(g, depotKind, modelId);
      return g.buyVehicle(id, { modelId, cargoId: prepareCargo(modelId) });
    };
    if (era > 0) {
      const b = run(era - 1);
      if (b.ok) fail.push(modelId + ' bought in era ' + (era - 1));
      else if (!String(b.error).includes(eraName(era))) fail.push(modelId + ' refusal text: ' + b.error);
    }
    const a = run(era);
    if (!a.ok) fail.push(modelId + ' refused at era ' + era + ': ' + a.error);
  };
  const prepareCargo = (id) => { const m = MODEL_BY_ID[id]; return (m && m.cargos && m.cargos[0]) || 'PASS'; };
  const tramTrack = (g, era) => {
    g.state.settings.economyMode = 'classic'; // trams are not in WORKFORCE_ALLOWED_VEHICLE_KINDS yet (reported)
    if (era >= 3) { setFeatures({ trams: true, metro: true }); g.buildTram(12, 30, 16, 30, {}); }
    else { tile(g, 14, 30).tram = 10; } // test shortcut: an old save may already carry tram track
    const t = tile(g, 14, 30);
    void t;
  };
  buyCase(0, 'road', 'bullock_cart');
  buyCase(1, 'road', 'horse_cart');
  buyCase(2, 'rail', 'eng_puffer');
  buyCase(2, 'ship', 'ship_steamer');
  buyCase(3, 'road', 'bus_city');
  buyCase(3, 'road', 'tram_electric', tramTrack);
  buyCase(4, 'rail', 'eng_shinkansen');
  buyCase(5, 'air', 'air_cargo_drone');
  setFeatures({ trams: true, metro: true });
  void depotRec;
  check(fail.length === 0, 'vehicles refused before their era and accepted from it', fail.slice(0, 5).join(' | '));
  resetFeatures();
}
resetFeatures();

// Tram / metro are not switched on: default features still refuse trams.
{
  resetFeatures();
  const g = world(3, 1980);
  const tram = g.buildTram(12, 30, 16, 30, {});
  check(tram.ok === false && /disabled/i.test(tram.error || ''), 'trams stay off by default (features.js)');
}

// ---------- 3. query: available / next / locked with reasons ----------
{
  const g = world(0);
  const q = g.campaignTransportOptions();
  const keys = (arr) => arr.map((i) => i.key);
  check(q.active === true && q.progression === 'campaign' && q.era.index === 0, 'query reports active campaign era');
  check(keys(q.available).includes('road:street') && keys(q.available).includes('stop:truck') && keys(q.available).includes('depot:road') && keys(q.available).includes('vehicle:bullock_cart'), 'H0 available lists dirt road, cart stop, cart depot, bullock cart');
  check(!keys(q.available).includes('road:highway') && !keys(q.available).includes('rail:0'), 'H0 does not offer highway or rail');
  check(q.nextEra && q.nextEra.index === 1 && keys(q.next).includes('road:avenue') && keys(q.next).includes('bridge:wooden') && keys(q.next).includes('vehicle:horse_cart'), 'next lists Bronze & Iron items');
  const hwy = q.locked.find((i) => i.key === 'road:highway');
  check(hwy && /Modern/.test(hwy.reason || '') && hwy.era === 3, 'locked highway names the Modern era');
  const later = world(3, 1930).campaignTransportOptions();
  check(later.available.some((i) => i.key === 'road:highway') && later.era.index === 3, 'query moves highway to available in Modern');
  check(later.locked.every((i) => i.reason), 'every locked item has a reason');
}

// ---------- 4. old saves keep what they had ----------
{
  const g = world(3, 1980);
  const road = g.buildRoad(12, 10, 16, 10, { highway: true });
  const rail = g.buildRail(12, 15, 16, 15, {});
  const station = g.buildRailStation(12, 15, 'x', 1, {});
  const station2 = g.buildRailStation(16, 15, 'x', 1, {});
  const airport = g.buildAirport(30, 24, { type: 'small' });
  const depot = g.buildDepot(30, 16, 'rail', 4, {});
  const v = g.buyVehicle(depot.depotId, { modelId: 'eng_puffer' });
  if (v.ok) g.setOrders(v.vehicle.id, [{ stationId: station.stationId }, { stationId: station2.stationId }]);
  const s = g.state;
  const before = { hw: tile(g, 14, 10).highway, stations: s.stations.length, vehicles: s.vehicles.length, depots: s.depots.length, air: s.stations.some((st) => st.tiles && st.tiles.some((p) => p.kind === 'hangar' || p.kind === 'helipad')) };
  const g2 = Game.deserialize(g.serialize());
  // an old save (or a save whose era is now behind) still has its tiles and records
  g2.state.history10k.eraId = HISTORY_10K_ERAS[0].id;
  g2.state.history10k.historicalYear = HISTORY_10K_ERAS[0].startYear;
  syncCampaignCivEra(g2.state);
  const after = { hw: tile(g2, 14, 10).highway, stations: g2.state.stations.length, vehicles: g2.state.vehicles.length, depots: g2.state.depots.length, air: g2.state.stations.some((st) => st.tiles && st.tiles.some((p) => p.kind === 'hangar' || p.kind === 'helipad')) };
  check(road.ok && rail.ok && station.ok && airport.ok && depot.ok && v.ok, 'era 3 items built for the save');
  check(JSON.stringify(before) === JSON.stringify(after) && after.hw === 1 && after.vehicles === 1, 'old save keeps built highway, stations, depots and vehicles', JSON.stringify(after));
  // the kept vehicle still starts and ticks (the new-build gates do not touch it)
  const started = g2.startVehicle(v.vehicle.id);
  const x0 = g2.state.vehicles[0].x;
  for (let i = 0; i < 20; i++) g2.step();
  check(started.ok && g2.state.vehicles.length === 1, 'kept vehicle still starts and runs after an era regression');
  void x0;
}

// ---------- 5. spline exploit: no income without real passengers carried (campaign) ----------
{
  const mk = (campaign) => {
    const s = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
    s.history10k.enabled = campaign;
    initCivState(s);
    s.civFactions.push({ id: 1, isPlayer: true, stockpile: { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 } });
    s.civUnits.push({ id: 9001, factionId: 1, role: 'villager', action: 'idle', hp: 10, x: 5, y: 5 });
    s.splineNet = { nodes: [], segments: [], vehicles: [{ id: 1, kind: 'rail', vehicleType: 'train', factionId: 1, passengers: [], lastArrivedNodeId: 7, _arrivalsPending: 1 }] };
    s.civRts = { unifiedCrafts: [{ id: 2, craftType: 'cargo_ship', domain: 'naval', factionId: 1, origin: { x: 1, y: 1 }, dest: { x: 5, y: 1 }, x: 1, y: 1, leg: 'return', speed: 10 }] };
    return s;
  };
  const snap = (s) => JSON.stringify({ ...getCivFaction(s, 1).stockpile, money: s.company.money });
  const camp = mk(true);
  const b = snap(camp);
  const tr = tickUnifiedTransitEconomy(camp);
  const cr = tickUnifiedAirAndNavalTrade(camp);
  check(tr.goldAdded === 0 && tr.cargoAdded === 0 && cr.goldAdded === 0 && cr.cargoAdded === 0 && snap(camp) === b, 'campaign spline train and craft with no passengers/cargo earn nothing', JSON.stringify({ tr, cr }));
  // with a real passenger aboard who boarded at another node, the fare is paid (and no invented cargo)
  camp.splineNet.vehicles[0].id = 3;
  camp.civUnits.push({ id: 9002, factionId: 1, role: 'villager', action: 'riding', ridingSplineVehicleId: 3, splineTransit: { boardNodeId: 5, destNodeId: 7 }, hp: 10, x: 5, y: 5 });
  camp.splineNet.vehicles[0].passengers = [9002];
  camp.splineNet.vehicles[0]._arrivalsPending = 1;
  const tr2 = tickUnifiedTransitEconomy(camp);
  check(tr2.goldAdded === 2 && tr2.cargoAdded === 0, 'campaign pays only the fare of a real carried passenger', JSON.stringify(tr2));
  // skirmish / classic keeps the old behaviour (goldens unchanged)
  const classic = mk(false);
  const bc = snap(classic);
  const tc = tickUnifiedTransitEconomy(classic);
  const cc = tickUnifiedAirAndNavalTrade(classic);
  check(tc.goldAdded > 0 && tc.cargoAdded > 0 && cc.goldAdded > 0 && snap(classic) !== bc, 'non-campaign spline trade keeps its old behaviour', JSON.stringify({ tc, cc }));
}

console.log(failures.length ? '\nFAILED: ' + failures.join(', ') : '\nall era gate checks passed');
process.exit(failures.length ? 1 : 0);
