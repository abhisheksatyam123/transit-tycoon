#!/usr/bin/env bun
/**
 * Combat behaviour regression checks, run against the real simulation (full tickCivRts pipeline).
 *   bun tests/combat-regression.mjs
 * Exits 1 on the first failed expectation. See docs/COMBAT_SYSTEM.md for the rules being checked.
 */
import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
import { spawnCivUnit, issueUnitOrder, trainCivUnit } from '../js/simulation/civ/units/civUnits.js';
import { getUnitCounterMultiplier, tickDefensiveBuildingVolleys } from '../js/simulation/civ/combat/civCombat.js';
import { CIV_UNIT_TYPES, CIV_BUILDINGS, CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { BATTLE_LAB_SCENARIOS, createBattleLabScenario } from '../js/simulation/civ/battle/civBattleLab.js';
import { createMassBattleScenario } from '../js/simulation/civ/battle/civWarScenario.js';

let passed = 0;
function check(name, cond, detail) {
  if (!cond) { console.error('FAIL ' + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : '')); process.exit(1); }
  passed++; console.log('ok   ' + name);
}
function mk() {
  return { tick: 0, settings: { civRtsMode: true }, civFactions: [{ id: 1, unlockedTechs: [], stockpile: {} }, { id: 2, unlockedTechs: [], stockpile: {} }], civBuildings: [], civUnits: [], civProjectiles: [], civResources: [], nextCivId: 1 };
}
function run(s, n, stop) { for (let i = 0; i < n; i++) { s.tick++; tickCivRts(s); if (stop && stop()) return i + 1; } return n; }
const unit = (s, f, t, x, y) => spawnCivUnit(s, { factionId: f, typeId: t, x, y });

// Melee reach was tightened (clubman/villager 1.2 -> 0.68, commit 74a3411): adjacent duels now spawn 0.65 apart.
// 1. A villager fights back against the unit that hit it.
{
  const s = mk();
  const v = unit(s, 1, 'villager', 10, 10);
  const c = unit(s, 2, 'clubman', 10.6, 10);
  run(s, 3);
  check('villager retaliates: target is its attacker', v.targetUnitId === c.id && v.retaliating === true, { t: v.targetUnitId, r: v.retaliating });
  run(s, 60);
  check('villager retaliates: clubman takes damage', c.hp < c.maxHp, { hp: c.hp });
  check('villager damage per hit = 3 (attack 3, clubman armor 0)', (c.maxHp - c.hp) % 3 === 0, { lost: c.maxHp - c.hp });
}
// 2. After the fight the villager resumes its job; the winner of a fight stops swinging.
{
  const s = mk();
  const res = { id: 9999, type: 'stone', x: 10.6, y: 10, amount: 500 };
  s.civResources.push(res);
  // a non-shooting stone drop-off so the villager keeps cycling mine -> haul -> mine
  s.civBuildings.push({ id: 9000, typeId: 'storage_pit', factionId: 1, x: 6, y: 9, w: 1, h: 1, hp: 300, maxHp: 300, completed: true });
  const v = unit(s, 1, 'villager', 10, 10);
  issueUnitOrder(s, [v.id], { type: 'gather', resourceId: res.id });
  run(s, 40);
  check('villager is working the rock before the raid', v.targetResourceId === res.id && ['mine', 'walk', 'haul'].includes(v.action), { a: v.action });
  const c = unit(s, 2, 'clubman', v.x + 0.6, v.y);
  c.hp = 5; // dies to two villager hits
  run(s, 300, () => c.action === 'dead');
  check('villager killed the weakened clubman', c.action === 'dead', { hp: c.hp });
  run(s, 40);
  check('villager resumed working the same rock', v.targetResourceId === res.id && ['mine', 'walk', 'haul'].includes(v.action), { a: v.action, r: v.targetResourceId, t: v.targetUnitId });
  check('villager fight state cleared', v.targetUnitId == null && v.retaliating === false);
}
// 3. Leash: a retaliating villager gives up when the attacker is more than 6 tiles away.
{
  const s = mk();
  const v = unit(s, 1, 'villager', 10, 10);
  const c = unit(s, 2, 'clubman', 10.6, 10);
  run(s, 3);
  c.x = 18; c.y = 10; c.stance = 'stand_ground'; c.postX = 18; c.postY = 10;
  run(s, 3);
  check('villager drops the fight beyond the 6-tile leash', v.targetUnitId == null && v.action === 'idle', { t: v.targetUnitId, a: v.action });
}
// 4. A villager on a Move order (fleeing) does not turn to fight.
{
  const s = mk();
  const v = unit(s, 1, 'villager', 10, 10);
  issueUnitOrder(s, [v.id], { type: 'move', x: 10, y: 30 });
  const c = unit(s, 2, 'clubman', 10.6, 10);
  run(s, 2);
  check('fleeing villager is hit', v.hp < v.maxHp, { hp: v.hp });
  check('fleeing villager keeps running (no retaliation)', v.targetUnitId == null && v.targetY === 30, { t: v.targetUnitId, ty: v.targetY });
  void c;
}
// 5. A unit with no target left goes idle instead of swinging at the air.
{
  const s = mk();
  const a = unit(s, 1, 'clubman', 10, 10);
  const b = unit(s, 2, 'clubman', 10.6, 10);
  b.hp = 5;
  run(s, 200, () => b.action === 'dead');
  run(s, 5);
  check('winner goes idle after the kill', a.action === 'idle', { a: a.action });
}
// 6. Attack-move: fight on the way, then continue to the ordered point.
{
  const s = mk();
  const a = unit(s, 1, 'clubman', 10, 10);
  issueUnitOrder(s, [a.id], { type: 'attack_move', x: 10, y: 40 });
  const v = unit(s, 2, 'villager', 12, 11);
  v.hp = 9;
  run(s, 400, () => v.action === 'dead');
  check('attack-move killed the unit on its way', v.action === 'dead');
  run(s, 3);
  check('attack-move resumes towards its destination', a.action === 'walk' && a.targetX === 10 && a.targetY === 40, { a: a.action, tx: a.targetX, ty: a.targetY });
}
// 7. Move order = force move: enemies in aggro range do not divert the unit; it engages after arriving.
{
  const s = mk();
  const a = unit(s, 1, 'clubman', 10, 10);
  issueUnitOrder(s, [a.id], { type: 'move', x: 10, y: 16 });
  const v = unit(s, 2, 'villager', 14, 10);
  run(s, 5);
  check('moving unit is not diverted by an enemy 4 tiles away', a.targetX === 10 && a.targetY === 16 && a.forceMove === true, { tx: a.targetX, ty: a.targetY });
  run(s, 400, () => a.forceMove === false);
  check('force move ends on arrival', a.forceMove === false && Math.hypot(a.x - 10, a.y - 16) < 1, { x: a.x, y: a.y });
  run(s, 3);
  check('after arriving it engages enemies in range again', a.targetX !== 10 || a.targetY !== 16 || a.action === 'attack', { tx: a.targetX, ty: a.targetY, a: a.action });
  void v;
}
// 8. Hit timing for the renderer flinch.
{
  const s = mk();
  const a = unit(s, 1, 'spearman', 10, 10);
  const b = unit(s, 2, 'clubman', 10.6, 10);
  run(s, 1);
  check('damage records lastHitTick and lastAttackerId', b.lastHitTick === 1 && b.lastAttackerId === a.id, { t: b.lastHitTick, by: b.lastAttackerId });
}
// 9. Stats file is the single source for counters and volleys.
{
  let mismatch = null;
  const roles = ['civilian', 'infantry', 'ranged', 'cavalry', 'siege', 'armor', 'air_ai', 'naval', 'building'];
  for (const u of CIV_UNIT_TYPES) for (const r of roles) {
    const want = u.bonusVs?.[r] ?? 1;
    if (getUnitCounterMultiplier(u.id, r, null) !== want) { mismatch = [u.id, r]; break; }
  }
  check('counter multiplier == config bonusVs for every unit and role', mismatch === null, mismatch);
  for (const def of CIV_BUILDINGS.filter((b) => (Number(b.attack) || 0) > 0)) {
    const s = mk();
    s.civBuildings.push({ id: 900, typeId: def.id, factionId: 1, x: 0, y: 0, w: 2, h: 2, hp: 5000, maxHp: 5000, completed: true });
    s.nextCivId = 1000;
    unit(s, 2, 'knight', 3.5, 1);
    tickDefensiveBuildingVolleys(s, null, 1);
    const arrows = s.civProjectiles.length;
    check('volley arrows for ' + def.id + ' = config volleyArrows (' + (def.volleyArrows || 0) + ')', arrows === (def.volleyArrows || 0), { arrows });
  }
}
// 10. Battles only use unit types that exist.
{
  const bad = [];
  for (const sc of BATTLE_LAB_SCENARIOS) for (const c of [sc.blue, sc.red]) for (const t of Object.keys(c)) if (!CIV_UNIT_BY_ID[t]) bad.push(sc.id + ':' + t);
  check('every Battle Lab unit type exists', bad.length === 0, bad);
  const s = { tick: 0, settings: {} };
  createMassBattleScenario(s, { perSide: 500 });
  const unknown = [...new Set(s.civUnits.filter((u) => !CIV_UNIT_BY_ID[u.typeId]).map((u) => u.typeId))];
  check('built-in 500v500 Mass War spawns only existing unit types', unknown.length === 0 && s.civUnits.length === 1000, { unknown, n: s.civUnits.length });
}
// 11. Both sides field exactly the six Stone Age characters, with one commander each.
{
  const s = mk();
  const result = createBattleLabScenario(s, { id: 'mass_stone_mirror' });
  check('Stone Age mirror spawns 500 per side', result.ok && result.blueCount === 500 && result.redCount === 500, result);
  for (const fid of [1, 2]) {
    const army = s.civUnits.filter((u) => u.factionId === fid);
    const counts = {};
    for (const u of army) counts[u.typeId] = (counts[u.typeId] || 0) + 1;
    check('Stone Age roster for faction ' + fid, army.every((u) => CIV_UNIT_BY_ID[u.typeId]?.eraId === 'stone_age')
      && counts.clubman === 175 && counts.spearman === 175 && counts.stone_age_archer === 120
      && counts.oldman === 15 && counts.shaman === 14 && counts.chieftain === 1, counts);
  }
  check('extra Chieftains cannot be trained', trainCivUnit(s, s.civBuildings[0].id, 'chieftain').reason === 'battle_lab_only');
}
{
  const s = mk();
  const elder = unit(s, 1, 'oldman', 10, 10);
  elder.hp -= 5;
  unit(s, 1, 'shaman', 12, 10);
  // The +12 burst was replaced by gradual regen: +1 HP on every 20th tick (74a3411).
  run(s, 19);
  check('Shaman does not heal before the heal interval', elder.hp === elder.maxHp - 5, { hp: elder.hp });
  run(s, 1);
  check('Shaman heals 1 HP on the interval tick', elder.hp === elder.maxHp - 4, { hp: elder.hp });
}
{
  const s = mk();
  unit(s, 1, 'chieftain', 6, 10);
  unit(s, 1, 'clubman', 10, 10);
  const target = unit(s, 2, 'clubman', 10.6, 10);
  run(s, 1);
  check('Chieftain boosts nearby allies', target.maxHp - target.hp > CIV_UNIT_BY_ID.clubman.attack);
}
console.log('PASS ' + passed + ' checks');
