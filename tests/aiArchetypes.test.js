/** AI Rival Archetypes (aiCompanies.js): specialized competitor strategies & deterministic behavior. */
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { ensureRivals, rivalArchetype } from '../js/simulation/aiCompanies.js';

describe('aiArchetypes', () => {
  test('disabled by default: all rivals use balanced archetype', () => {
    const g = Game.create({ seed: 5, width: 48, height: 48, townCount: 4, industryCount: 6, settings: { aiCompanies: 3 } });
    const rivals = ensureRivals(g.state, 3);
    expect(rivals.map((r) => rivalArchetype(g.state, r))).toEqual(['balanced', 'balanced', 'balanced']);
  });

  test('enabled: assigns distinct freight, airline, and commuter archetypes deterministically', () => {
    const g = Game.create({ seed: 5, width: 48, height: 48, townCount: 4, industryCount: 6, settings: { aiCompanies: 3, aiArchetypes: true } });
    const rivals = ensureRivals(g.state, 3);
    expect(rivals.map((r) => rivalArchetype(g.state, r))).toEqual(['freight', 'airline', 'commuter']);
  });

  test('deterministic across save/load with 3 specialized rivals running', () => {
    const g1 = Game.create({ seed: 5, width: 64, height: 64, townCount: 5, industryCount: 8, settings: { aiCompanies: 3, aiArchetypes: true } });
    g1.stepDays(90);
    const g2 = Game.deserialize(g1.serialize());
    g1.stepDays(60);
    g2.stepDays(60);
    expect(g1.serialize()).toBe(g2.serialize());
  });
});
