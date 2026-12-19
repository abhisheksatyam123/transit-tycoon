#!/usr/bin/env bun
/**
 * Generate the unit-vs-unit damage matrix by running the REAL combat simulation
 * (js/simulation/civCombat.js tickCivCombat) for every attacker/defender pair.
 *
 *   bun tools/combat/damage-matrix.mjs            # write docs/COMBAT_DAMAGE_MATRIX.md + docs/combat-damage-matrix.csv
 *   bun tools/combat/damage-matrix.mjs --check    # exit 1 if the committed files are stale
 *   bun tools/combat/damage-matrix.mjs --validate # also simulate every fight to death and compare time-to-kill
 *
 * Baseline: no techs, Recruit veterancy, no General/Monk nearby, supplied, aggressive stance,
 * units 1 tile apart, 1x game speed = 40 ticks/s (js/ui/loop.js BASE_TPS).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { CIV_UNIT_TYPES, CIV_BUILDING_BY_ID } from '../../js/config/civUnits.js';
import { tickCivCombat, getUnitCounterMultiplier } from '../../js/simulation/civCombat.js';
import { spawnCivUnit } from '../../js/simulation/civUnits.js';
import { BASE_TPS } from '../../js/ui/loop.js';

const MD_PATH = 'docs/COMBAT_DAMAGE_MATRIX.md';
const CSV_PATH = 'docs/combat-damage-matrix.csv';
const ARGS = new Set(process.argv.slice(2));

const ERA_ORDER = ['stone_age', 'bronze_age', 'iron_classical', 'medieval_feudal', 'gunpowder_maritime', 'industrial_steam', 'modern_information', 'ai_singularity'];
const ERA_NAME = { stone_age: 'Stone Age', bronze_age: 'Bronze Age', iron_classical: 'Iron / Classical', medieval_feudal: 'Medieval', gunpowder_maritime: 'Gunpowder', industrial_steam: 'Industrial', modern_information: 'Modern', ai_singularity: 'AI Singularity' };
const eraRank = (u) => ERA_ORDER.indexOf(u.eraId);
const UNITS = [...CIV_UNIT_TYPES].sort((a, b) => eraRank(a) - eraRank(b) || CIV_UNIT_TYPES.indexOf(a) - CIV_UNIT_TYPES.indexOf(b));
// Units with attack > 0. Civilians (villager, general, spy, iron smith) only fight back or on an Attack order,
// so their rows are measured with an explicit target; they never attack buildings.
const ATTACKERS = UNITS.filter((u) => (Number(u.attack) || 0) > 0);
const BUILDING_ATTACKERS = ATTACKERS.filter((u) => u.role !== 'civilian');
/** Civilians do not search for enemies: give them the target as a player Attack order would. */
function engage(A, D) { if (A.role === 'civilian') A.targetUnitId = D.id; }

function mkState(techs1 = []) {
  return { tick: 0, civFactions: [{ id: 1, unlockedTechs: techs1 }, { id: 2, unlockedTechs: [] }], civBuildings: [], civUnits: [], civProjectiles: [], nextCivId: 1 };
}
function step(s) { s.tick++; tickCivCombat(s, null); }

/** First hit of attacker on defender, measured in the real sim. */
function measure(attId, defId, techs = []) {
  const s = mkState(techs);
  const A = spawnCivUnit(s, { factionId: 1, typeId: attId, x: 10, y: 10 });
  A.hp = A.maxHp = 1e12; // unkillable: return fire must not stop the attacker
  const D = spawnCivUnit(s, { factionId: 2, typeId: defId, x: 11, y: 10 });
  engage(A, D);
  const hp0 = D.hp;
  for (let t = 1; t <= 400; t++) {
    step(s);
    if (D.hp < hp0) return { damage: hp0 - D.hp, firstTick: t, hp: hp0 };
  }
  return { damage: 0, firstTick: null, hp: hp0 };
}

/** Full fight to death (validation only). */
function simulateKill(attId, defId, cap = 40000) {
  const s = mkState();
  const A = spawnCivUnit(s, { factionId: 1, typeId: attId, x: 10, y: 10 });
  A.hp = A.maxHp = 1e12; // unkillable: return fire must not stop the attacker
  const D = spawnCivUnit(s, { factionId: 2, typeId: defId, x: 11, y: 10 });
  engage(A, D);
  for (let t = 1; t <= cap; t++) { step(s); if (D.action === 'dead') return t; }
  return null;
}

/** Damage per hit against a hostile barracks (buildings have no armor stat). */
function measureBuilding(attId) {
  const s = mkState();
  const A = spawnCivUnit(s, { factionId: 1, typeId: attId, x: 10, y: 10 });
  A.hp = A.maxHp = 1e12; // unkillable: return fire must not stop the attacker
  const b = { id: 9000, typeId: 'barracks', factionId: 2, x: 10.5, y: 9.5, w: 1, h: 1, hp: 100000, maxHp: 100000, completed: true };
  s.civBuildings.push(b); s.nextCivId = 9001;
  for (let t = 1; t <= 400; t++) { step(s); if (b.hp < 100000) return { damage: 100000 - b.hp, firstTick: t }; }
  return { damage: 0, firstTick: null };
}

/** Arrows per volley and damage per arrow from a defensive building against one unit. */
function measureVolley(bType, defId) {
  const s = mkState();
  const b = { id: 9000, typeId: bType, factionId: 1, x: 0, y: 0, w: 2, h: 2, hp: 5000, maxHp: 5000, completed: true };
  s.civBuildings.push(b); s.nextCivId = 9001;
  spawnCivUnit(s, { factionId: 2, typeId: defId, x: 4, y: 1 });
  step(s);
  const arrows = s.civProjectiles.filter((p) => p.factionId === 1);
  return { arrows: arrows.length, perArrow: arrows.length ? arrows[0].damage : 0 };
}

const sec = (ticks) => (ticks / BASE_TPS);
const fmtSec = (ticks) => sec(ticks).toFixed(1);

function pairRow(A, D, techs = []) {
  const m = measure(A.id, D.id, techs);
  const cd = Math.max(1, Number(A.attackCooldown) || 24);
  const hits = m.damage > 0 ? Math.ceil(m.hp / m.damage) : null;
  const ttk = hits ? (hits - 1) * cd + m.firstTick : null;
  return { att: A.id, def: D.id, attEra: A.eraId, defEra: D.eraId, counter: getUnitCounterMultiplier(A.id, D.role, D.id), damage: m.damage, hits, firstTick: m.firstTick, cooldown: cd, ttkTicks: ttk, defHp: m.hp };
}

// ---------------------------------------------------------------- compute
const rows = [];
for (const A of ATTACKERS) for (const D of UNITS) rows.push(pairRow(A, D));
const rowBy = new Map(rows.map((r) => [r.att + '>' + r.def, r]));

const stone = UNITS.filter((u) => u.eraId === 'stone_age');
const stoneAtt = ATTACKERS.filter((u) => u.eraId === 'stone_age');
const stoneTech = new Map();
for (const A of stoneAtt) for (const D of stone) stoneTech.set(A.id + '>' + D.id, pairRow(A, D, ['tribal_spears']));

const bldRows = BUILDING_ATTACKERS.map((A) => ({ A, ...measureBuilding(A.id), counter: getUnitCounterMultiplier(A.id, 'building', null) }));
const VOLLEY_BUILDINGS = ['civic_center', 'watch_tower', 'watchtower', 'gatehouse', 'castle'];
const volley = new Map();
for (const bt of VOLLEY_BUILDINGS) for (const D of UNITS) volley.set(bt + '>' + D.id, measureVolley(bt, D.id));

// ---------------------------------------------------------------- render
const L = [];
const cell = (r) => (r && r.damage ? `${r.damage} · ${fmtSec(r.ttkTicks)}s` : '–');
L.push('# Combat damage matrix', '');
L.push('> **Generated file. Do not edit by hand.** Regenerate with `bun tools/combat/damage-matrix.mjs`.');
L.push('> Every damage number is measured by running the real `tickCivCombat` (js/simulation/civCombat.js) for that pair.');
L.push('> How the numbers come about is explained in [COMBAT_SYSTEM.md](COMBAT_SYSTEM.md).', '');
L.push('**Baseline for every number:** no technologies, Recruit (0 kills), no General or Monk nearby, unit is supplied,');
L.push(`units 1 tile apart, game speed 1× = ${BASE_TPS} ticks per second. Time-to-kill (TTK) assumes the attacker hits`);
L.push('every cooldown with nothing else interfering: TTK = (hits − 1) × cooldown + time of the first hit.', '');
L.push('**Cell format:** `damage per hit · time to kill one full-HP defender`. `–` = cannot damage it.', '');
L.push('Civilian units with an `attack` value (Villager, General, Spy, Iron Smith) never look for fights: they only hit back at');
L.push('the unit that hit them, or attack on a player Attack order. Their rows assume they are fighting. Civilians with no attack');
L.push('(Monk, carts, wagons, Scholar, …) appear only as defenders.', '');

// Stone Age detail
L.push('## 1. Stone Age (the units in the current game)', '');
L.push('| Attacker → Defender | Counter | Damage / hit | Hits to kill | Cooldown | Time to kill | With *Tribal Spears* (×1.1 attack) |');
L.push('|---|---|---|---|---|---|---|');
for (const A of stoneAtt) for (const D of stone) {
  const r = rowBy.get(A.id + '>' + D.id); const t = stoneTech.get(A.id + '>' + D.id);
  L.push(`| ${A.name} → ${D.name} (${r.defHp} HP) | ×${r.counter} | ${r.damage} | ${r.hits} | ${r.cooldown} ticks (${fmtSec(r.cooldown)}s) | ${fmtSec(r.ttkTicks)}s | ${t.damage} dmg, ${t.hits} hits, ${fmtSec(t.ttkTicks)}s |`);
}
L.push('', 'Villagers only fight back against the unit that hit them (or on an Attack order), and give up if it gets more than 6 tiles away.');
L.push('*Tribal Spears* is required to train the Spearman, so any faction that has Spearmen also has ×1.1 attack on **all** its units.', '');
L.push('Stone Age defensive buildings against Stone Age units (per volley, no garrison):', '');
L.push('| Building | ' + stone.map((d) => d.name).join(' | ') + ' |');
L.push('|---|' + stone.map(() => '---').join('|') + '|');
for (const bt of ['civic_center', 'watch_tower']) {
  L.push(`| ${CIV_BUILDING_BY_ID[bt]?.name ?? bt} | ` + stone.map((d) => { const v = volley.get(bt + '>' + d.id); return `${v.arrows} × ${v.perArrow}`; }).join(' | ') + ' |');
}
L.push('');

// Per-era matrices
L.push('## 2. Same-era matrices', '');
L.push('Rows attack, columns defend. Cross-era pairs are in the CSV.', '');
for (const era of ERA_ORDER) {
  const atts = ATTACKERS.filter((u) => u.eraId === era);
  const defs = UNITS.filter((u) => u.eraId === era);
  if (!atts.length) continue;
  L.push(`### ${ERA_NAME[era]}`, '');
  L.push('| Attacker ↓ / Defender → | ' + defs.map((d) => `${d.name} (${d.hp} HP, ${d.armor} armor)`).join(' | ') + ' |');
  L.push('|---|' + defs.map(() => '---').join('|') + '|');
  for (const A of atts) L.push(`| **${A.name}** (${A.attack} atk, ${fmtSec(Math.max(1, A.attackCooldown))}s cd) | ` + defs.map((d) => cell(rowBy.get(A.id + '>' + d.id))).join(' | ') + ' |');
  L.push('');
}

// Buildings
L.push('## 3. Damage to buildings', '');
L.push('Buildings have no armor stat; only the owner\'s tech `armorBonus` is subtracted (0 at baseline).');
L.push('A destroyed Civic Center is **captured** instead (owner flips, HP restored to 35%).', '');
L.push('| Attacker | Counter vs building | Damage / hit | Hits: Barracks (650) | Hits: Civic Center (1500) |');
L.push('|---|---|---|---|---|');
for (const r of bldRows) L.push(`| ${r.A.name} | ×${r.counter} | ${r.damage} | ${Math.ceil(650 / r.damage)} | ${Math.ceil(1500 / r.damage)} |`);
L.push('');

L.push('## 4. Defensive building volleys (every unit)', '');
L.push('Cell = `arrows per volley × damage per arrow` against a lone target with no garrison bonus. Volleys fire every 24 ticks (0.6 s).');
L.push('Values come from each building\'s `attack`, `attackRange`, `volleyArrows` and `attackCooldown` in js/config/civUnits.js.', '');
L.push('| Defender | ' + VOLLEY_BUILDINGS.map((b) => CIV_BUILDING_BY_ID[b]?.name ?? b).join(' | ') + ' |');
L.push('|---|' + VOLLEY_BUILDINGS.map(() => '---').join('|') + '|');
for (const D of UNITS) L.push(`| ${D.name} (${D.armor} armor) | ` + VOLLEY_BUILDINGS.map((b) => { const v = volley.get(b + '>' + D.id); return `${v.arrows} × ${v.perArrow}`; }).join(' | ') + ' |');
L.push('');
L.push(`## 5. Full table`, '', `All ${rows.length} attacker/defender pairs: [combat-damage-matrix.csv](combat-damage-matrix.csv).`, '');
const md = L.join('\n');

const csvHead = 'attacker,defender,attacker_era,defender_era,counter_mult,damage_per_hit,defender_hp,hits_to_kill,first_hit_tick,cooldown_ticks,time_to_kill_ticks,time_to_kill_sec';
const csv = [csvHead, ...rows.map((r) => [r.att, r.def, r.attEra, r.defEra, r.counter, r.damage, r.defHp, r.hits ?? '', r.firstTick ?? '', r.cooldown, r.ttkTicks ?? '', r.ttkTicks != null ? sec(r.ttkTicks).toFixed(3) : ''].join(','))].join('\n') + '\n';

if (ARGS.has('--check')) {
  const stale = [[MD_PATH, md], [CSV_PATH, csv]].filter(([p, c]) => !existsSync(p) || readFileSync(p, 'utf8') !== c).map(([p]) => p);
  if (stale.length) { console.error('STALE: ' + stale.join(', ') + ' (run bun tools/combat/damage-matrix.mjs)'); process.exit(1); }
  console.log(`OK: matrix up to date (${rows.length} pairs)`);
} else {
  writeFileSync(MD_PATH, md); writeFileSync(CSV_PATH, csv);
  console.log(`wrote ${MD_PATH} and ${CSV_PATH}: ${ATTACKERS.length} attackers x ${UNITS.length} defenders = ${rows.length} pairs`);
}

if (ARGS.has('--validate')) {
  let ok = 0; const bad = [];
  for (const r of rows) {
    if (!r.ttkTicks) continue;
    const t = simulateKill(r.att, r.def);
    if (t === r.ttkTicks) ok++; else bad.push(`${r.att}>${r.def} predicted ${r.ttkTicks} simulated ${t}`);
  }
  console.log(`validate: ${ok} pairs match full simulation, ${bad.length} mismatch`);
  for (const b of bad.slice(0, 40)) console.log('  ' + b);
  if (bad.length) process.exitCode = 1;
}
