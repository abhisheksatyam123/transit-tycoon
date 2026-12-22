import { expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { MAX_SIM_CITIZENS, spawnCivUnit } from '../js/simulation/civ/units/civUnits.js';

const alive = (state, fid) => state.civUnits.filter((u) => u.factionId === fid && u.action !== 'dead' && u.hp > 0).length;

test('2000 v 2000 Battle Lab starts whole; the normal unit limit stays 2000, also after a battle', () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  expect(game.civSpawnBattleLab({ id: 'mass4k_stone_mirror' })).toMatchObject({ ok: true, blueCount: 2000, redCount: 2000 });
  for (let i = 0; i < 2; i++) game.step();
  expect([alive(game.state, 1), alive(game.state, 2)]).toEqual([2000, 2000]);

  expect(MAX_SIM_CITIZENS).toBe(2000);
  // Another world in the same state object (skirmish preset) must not keep the battle's limit.
  game.civLoadSkirmishPreset('continental_divide');
  expect(game.state.civUnits.length).toBeLessThan(MAX_SIM_CITIZENS);
  const spec = { factionId: 1, typeId: 'clubman', x: 10, y: 10 };
  while (game.state.civUnits.length <= MAX_SIM_CITIZENS && spawnCivUnit(game.state, spec));
  expect(game.state.civUnits.filter((u) => u.action !== 'dead').length).toBe(MAX_SIM_CITIZENS);
});
