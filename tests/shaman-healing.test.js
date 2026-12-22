// Rewritten: the burst heal (+12 at cast midpoint, 40-tick cooldown) was replaced by gradual regen
// (+1 HP per 20 ticks, commit 74a3411), so the old burst expectations no longer apply.
import { expect, test } from 'bun:test';
import { tickCivCombat } from '../js/simulation/civ/combat/civCombat.js';
import { SHAMAN_HEALING_PULSE } from '../js/config/civ/civUnits.js';

function stateWith(units, tick = 100) {
  return { tick, nextCivId: 1000, civUnits: units, civBuildings: [], civFactions: [{ id: 1, unlockedTechs: [], stockpile: {} }, { id: 2, unlockedTechs: [], stockpile: {} }], civProjectiles: [], civDiplomacy: undefined, settings: { civRtsMode: true } };
}
function unit(id, typeId, factionId, x, y, hp, maxHp = 100, extra = {}) { return { id, typeId, factionId, x, y, hp, maxHp, action: 'idle', role: 'civilian', attack: 0, attackCooldown: 0, armor: 0, range: 1, speed: 0, ...extra }; }
function run(s, n) { for (let i = 0; i < n; i++) { s.tick++; tickCivCombat(s, null); } }
const vfx = (s) => (s.civRts?.vfxEvents || []).filter(e => e.kind === 'shaman_heal');

test('config shape', () => {
  expect(SHAMAN_HEALING_PULSE).toEqual({ healRadius: 4.5, healAmountPerInterval: 1, healIntervalTicks: 20, castTicks: 32 });
});

test('+1 HP only on interval ticks, capped at maxHp; cast tick persists 32 ticks', () => {
  const sh = unit(1, 'shaman', 1, 10, 10, 45, 45), p = unit(2, 'clubman', 1, 12, 10, 98);
  const s = stateWith([sh, p]);
  run(s, 19); expect(p.hp).toBe(98);
  run(s, 1); expect(p.hp).toBe(99); expect(sh.shamanCastTick).toBe(120); expect(vfx(s).length).toBe(1);
  run(s, 31); expect(sh.shamanCastTick).toBe(120); expect(p.hp).toBe(100); // tick151
  run(s, 1); expect('shamanCastTick' in sh).toBe(false); // tick152 = start + 32
  run(s, 40); expect(p.hp).toBe(100);
});

test('eligibility: no self, enemy, dead, full, inside, out-of-range', () => {
  const sh = unit(1, 'shaman', 1, 10, 10, 10, 45);
  const enemy = unit(2, 'clubman', 2, 11, 10, 50);
  const dead = unit(3, 'clubman', 1, 11, 10, 0, 100, { action: 'dead' });
  const full = unit(4, 'clubman', 1, 11, 10, 100);
  const inside = unit(5, 'clubman', 1, 11, 10, 50, 100, { insideBuildingId: 9 });
  const far = unit(6, 'clubman', 1, 20, 10, 50);
  const ok = unit(7, 'clubman', 1, 11, 10, 50);
  run(stateWith([sh, enemy, dead, full, inside, far, ok]), 20);
  expect([ok.hp, sh.hp, enemy.hp, dead.hp, far.hp, inside.hp, full.hp]).toEqual([51, 10, 50, 0, 50, 50, 100]);
});

test('two shamans do not stack; monk aura is blocked while the patient is claimed', () => {
  const a = unit(1, 'shaman', 1, 10, 10, 45, 45), b = unit(2, 'shaman', 1, 10, 10, 45, 45), p = unit(3, 'clubman', 1, 11, 10, 50);
  const monk = unit(4, 'monk', 1, 10, 10, 60, 60);
  const s = stateWith([a, b, p, monk]);
  run(s, 19); expect(p.hp).toBeCloseTo(50 + 19 * 0.3, 5);
  run(s, 20); expect(p.hp).toBeCloseTo(56.7, 5); // tick120 shaman +1, monk blocked through tick139
});

test('dead shaman does not heal', () => {
  const sh = unit(1, 'shaman', 1, 10, 10, 45, 45, { action: 'dead' }), p = unit(2, 'clubman', 1, 12, 10, 50);
  run(stateWith([sh, p]), 40);
  expect(p.hp).toBe(50);
});

test('distant squads heal on the same tick', () => {
  const pa = unit(2, 'clubman', 1, 11, 10, 50), pb = unit(4, 'clubman', 1, 101, 10, 50);
  run(stateWith([unit(1, 'shaman', 1, 10, 10, 45, 45), pa, unit(3, 'shaman', 1, 100, 10, 45, 45), pb]), 20);
  expect([pa.hp, pb.hp]).toEqual([51, 51]);
});
