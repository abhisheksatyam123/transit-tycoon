import { describe, expect, test } from 'bun:test';
import {
  ensureCampaignState,
  tickSingularityCampaignMonthly,
  automationLevel,
  buildDataCenter,
} from '../js/simulation/singularityCampaign.js';
import { researchHistoryTech } from '../js/simulation/history10kProgression.js';
import { TECH_AUTOMATION, AI_STAGES, DATA_CENTER } from '../js/config/singularityCampaign.js';
import { HISTORY_10K_TECH_BY_ID, HISTORY_10K_TECHS } from '../js/config/history10kTechs.js';

function makeState({ pop = 400, farmTiles = 10, money = 10000 } = {}) {
  const state = {
    company: { money },
    towns: [{ population: pop }],
    map: { width: 1, height: 1, tiles: [{}] },
  };
  ensureCampaignState(state);
  state.history10k.farmTiles = farmTiles;
  return state;
}

describe('singularity campaign config', () => {
  test('every automation/AI tech id exists in the tech tree', () => {
    for (const id of Object.keys(TECH_AUTOMATION)) expect(HISTORY_10K_TECH_BY_ID[id]).toBeDefined();
    for (const s of AI_STAGES) expect(HISTORY_10K_TECH_BY_ID[s.requiresTech]).toBeDefined();
    expect(HISTORY_10K_TECH_BY_ID[DATA_CENTER.requiresTech]).toBeDefined();
  });
});

describe('singularity campaign loop', () => {
  test('population produces research points and wealth every month', () => {
    const s = makeState();
    const r = tickSingularityCampaignMonthly(s);
    expect(r.workers).toBe(220);
    expect(r.farmWorkers).toBe(60);
    expect(r.scholars).toBeGreaterThan(0);
    expect(s.history10k.researchPoints).toBeGreaterThan(0);
    expect(s.company.money).toBeGreaterThan(10000);
  });

  test('research spends company.money (real company field) and unlocks techs', () => {
    const s = makeState({ money: 5000 });
    expect(researchHistoryTech(s, 'slash_and_burn').ok).toBe(true);
    s.history10k.researchPoints = 10;
    const r = researchHistoryTech(s, 'domestication_and_plow');
    expect(r.ok).toBe(true);
    expect(s.company.money).toBe(4500);
  });

  test('machines replace farm labour, freeing workers for research', () => {
    const s = makeState();
    const before = tickSingularityCampaignMonthly(s).farmWorkers;
    s.history10k.unlockedTechs.push('domestication_and_plow', 'coal_and_steam_engine');
    expect(automationLevel(s)).toBe(0.25);
    const after = tickSingularityCampaignMonthly(s).farmWorkers;
    expect(after).toBeLessThan(before);
  });

  test('data centres need the semiconductor tech', () => {
    const s = makeState({ money: 1e9 });
    expect(buildDataCenter(s).ok).toBe(false);
    s.history10k.unlockedTechs.push('semiconductor_cleanrooms');
    expect(buildDataCenter(s).ok).toBe(true);
  });

  test('full tree + compute leads through all AI stages to the Singularity', () => {
    const s = makeState({ pop: 100000, money: 1e10 });
    s.history10k.unlockedTechs = HISTORY_10K_TECHS.map((t) => t.id);
    for (let i = 0; i < 20; i++) buildDataCenter(s);
    let rpFirst = null;
    let months = 0;
    const seen = [];
    while (!s.history10k.campaign.singularityAchieved && months < 600) {
      const r = tickSingularityCampaignMonthly(s);
      if (rpFirst === null) rpFirst = r.researchPerMonth;
      for (const e of r.events) seen.push(e.type === 'aiStage' ? e.stage.id : e.type);
      months++;
    }
    expect(seen).toEqual(['narrow_ai', 'general_ai', 'recursive_ai', 'singularity']);
    expect(s.history10k.singularitySynthesized).toBe(true);
    expect(months).toBeLessThan(600);
    // AI feeds back into research: research per month after the Singularity beats the first month.
    expect(s.history10k.campaign.researchPerMonth).toBeGreaterThan(rpFirst * 10);
  });
});
