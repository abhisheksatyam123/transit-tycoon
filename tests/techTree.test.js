/**
 * Package 2 (Round 9) tests: Education, Universities, Research Facilities & 4-Tier Tech Tree Engine.
 */
import { test, expect, describe } from 'bun:test';
import {
  RESEARCH_BUILDING_YIELDS,
  TECH_TREE,
  TECH_BY_ID,
} from '../js/config/techTree.js';
import {
  RESEARCH_CYCLE_TICKS,
  ensureResearchState,
  canResearchTech,
  selectResearch,
  unlockTech,
  isTechUnlocked,
  getTechBonuses,
  tickResearch,
  getResearchSnapshot,
} from '../js/simulation/techTree.js';

function makeState(opts = {}) {
  return {
    tick: opts.tick ?? 0,
    towns: opts.towns ?? [{ id: 1, name: 'Testville' }],
    cityBuildings: opts.cityBuildings ?? [],
  };
}

describe('techTree config catalog', () => {
  test('defines RESEARCH_BUILDING_YIELDS for all 4 education/research facilities', () => {
    expect(RESEARCH_BUILDING_YIELDS.school).toEqual({ rpPerDay: 2, eduPoints: 15 });
    expect(RESEARCH_BUILDING_YIELDS.university).toEqual({ rpPerDay: 6, eduPoints: 35 });
    expect(RESEARCH_BUILDING_YIELDS.research_lab).toEqual({ rpPerDay: 10, eduPoints: 20 });
    expect(RESEARCH_BUILDING_YIELDS.tech_campus).toEqual({ rpPerDay: 16, eduPoints: 45 });
  });

  test('defines 11 technologies across 4 tiers with complete required fields and valid prerequisites', () => {
    expect(TECH_TREE.length).toBe(11);
    expect(Object.keys(TECH_BY_ID).length).toBe(11);

    const tiers = new Set();
    for (const tech of TECH_TREE) {
      expect(typeof tech.id).toBe('string');
      expect(typeof tech.name).toBe('string');
      expect(typeof tech.tier).toBe('number');
      expect(tech.tier >= 1 && tech.tier <= 4).toBe(true);
      expect(typeof tech.category).toBe('string');
      expect(typeof tech.cost).toBe('number');
      expect(tech.cost > 0).toBe(true);
      expect(Array.isArray(tech.requires)).toBe(true);
      expect(Array.isArray(tech.unlocks)).toBe(true);
      expect(typeof tech.desc).toBe('string');
      expect(typeof tech.effects).toBe('object');
      expect(TECH_BY_ID[tech.id]).toBe(tech);
      tiers.add(tech.tier);

      for (const req of tech.requires) {
        expect(TECH_BY_ID[req]).toBeTruthy();
        expect(TECH_BY_ID[req].tier < tech.tier).toBe(true);
      }
    }
    expect([...tiers].sort()).toEqual([1, 2, 3, 4]);
  });
});

describe('education & research facility RP and educationLevel generation', () => {
  test('runs only on RESEARCH_CYCLE_TICKS (24) and bootstraps +1 RP/day when a town exists', () => {
    expect(RESEARCH_CYCLE_TICKS).toBe(24);
    const state = makeState({ tick: 1 });

    // Non-cycle tick does not accumulate RP or lazily mutate state.research
    const offCycle = tickResearch(state);
    expect(offCycle.ticked).toBe(false);
    expect(state.research).toBeUndefined();

    // Cycle tick at tick 24 gives +1 bootstrap RP from existing town
    state.tick = 24;
    const onCycle = tickResearch(state);
    expect(onCycle.ticked).toBe(true);
    expect(onCycle.dailyRp).toBe(1);
    expect(onCycle.educationLevel).toBe(0);
    expect(state.research.points).toBe(1);
    expect(state.research.totalEarned).toBe(1);

    // Without any towns or buildings, dailyRp is 0
    const emptyState = makeState({ tick: 24, towns: [], cityBuildings: [] });
    const emptyRes = tickResearch(emptyState);
    expect(emptyRes.dailyRp).toBe(0);
    expect(emptyRes.points).toBe(0);
  });

  test('tallies completed (stage === 3) school, university, research_lab, and tech_campus yields and ignores incomplete buildings', () => {
    // School only
    const s1 = makeState({
      tick: 24,
      towns: [],
      cityBuildings: [
        { id: 1, buildingId: 'school', stage: 3 },
        { id: 2, buildingId: 'university', stage: 2 }, // incomplete — ignored
      ],
    });
    const r1 = tickResearch(s1);
    expect(r1.dailyRp).toBe(2);
    expect(r1.educationLevel).toBe(15);

    // University only
    const s2 = makeState({
      tick: 24,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'university', stage: 3 }],
    });
    const r2 = tickResearch(s2);
    expect(r2.dailyRp).toBe(6);
    expect(r2.educationLevel).toBe(35);

    // Research lab only
    const s3 = makeState({
      tick: 24,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'research_lab', stage: 3 }],
    });
    const r3 = tickResearch(s3);
    expect(r3.dailyRp).toBe(10);
    expect(r3.educationLevel).toBe(20);

    // Tech campus only
    const s4 = makeState({
      tick: 24,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'tech_campus', stage: 3 }],
    });
    const r4 = tickResearch(s4);
    expect(r4.dailyRp).toBe(16);
    expect(r4.educationLevel).toBe(45);

    // All 4 together + town bootstrap -> 2 + 6 + 10 + 16 + 1 = 35 RP/day, eduPoints 115 clamped to 100
    const sAll = makeState({
      tick: 24,
      cityBuildings: [
        { id: 1, buildingId: 'school', stage: 3 },
        { id: 2, buildingId: 'university', stage: 3 },
        { id: 3, buildingId: 'research_lab', stage: 3 },
        { id: 4, buildingId: 'tech_campus', stage: 3 },
      ],
    });
    const rAll = tickResearch(sAll);
    expect(rAll.dailyRp).toBe(35);
    expect(rAll.educationLevel).toBe(100);
  });
});

describe('prerequisite enforcement, selection, and auto-completion over ticks', () => {
  test('enforces prerequisites for Tier 2, Tier 3, and Tier 4 technologies', () => {
    const state = makeState();
    ensureResearchState(state);

    // Tier 1 available immediately
    expect(canResearchTech(state, 'industrial_metallurgy')).toBe(true);
    expect(canResearchTech(state, 'mechanized_farming')).toBe(true);
    expect(canResearchTech(state, 'urban_planning')).toBe(true);

    // Tier 2/3/4 blocked until prerequisites unlocked
    expect(canResearchTech(state, 'bauxite_refining')).toBe(false);
    expect(canResearchTech(state, 'higher_education')).toBe(false);
    expect(canResearchTech(state, 'automotive_engineering')).toBe(false);
    expect(canResearchTech(state, 'automation_robotics')).toBe(false);

    const badSelect = selectResearch(state, 'bauxite_refining');
    expect(badSelect.ok).toBe(false);
    expect(state.research.activeTechId).toBeNull();

    // Paid unlock fails if prerequisites not met or insufficient RP
    state.research.points = 500;
    expect(unlockTech(state, 'bauxite_refining').ok).toBe(false);
    state.research.points = 10;
    expect(unlockTech(state, 'industrial_metallurgy').ok).toBe(false);

    // Unlock Tier 1 prerequisite -> Tier 2 becomes available
    expect(unlockTech(state, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    expect(isTechUnlocked(state, 'industrial_metallurgy')).toBe(true);
    expect(canResearchTech(state, 'industrial_metallurgy')).toBe(false);
    expect(canResearchTech(state, 'bauxite_refining')).toBe(true);
    expect(canResearchTech(state, 'automotive_engineering')).toBe(false);

    // Unlock bauxite_refining -> automotive_engineering becomes available
    expect(unlockTech(state, 'bauxite_refining', { free: true }).ok).toBe(true);
    expect(canResearchTech(state, 'automotive_engineering')).toBe(true);
  });

  test('selects research and auto-completes activeTechId once accumulated RP reaches cost', () => {
    const state = makeState({
      cityBuildings: [
        { id: 1, buildingId: 'research_lab', stage: 3 }, // 10 RP/day
      ],
    });
    // With 1 town (+1 RP) + 1 research_lab (+10 RP) = 11 RP/day
    const sel = selectResearch(state, 'mechanized_farming'); // cost 35 RP
    expect(sel.ok).toBe(true);
    expect(state.research.activeTechId).toBe('mechanized_farming');

    // Snapshot while researching before any ticks
    const snapBefore = getResearchSnapshot(state);
    const farmSnap = snapBefore.techs.find((t) => t.id === 'mechanized_farming');
    const urbanSnap = snapBefore.techs.find((t) => t.id === 'urban_planning');
    const higherEduSnap = snapBefore.techs.find((t) => t.id === 'higher_education');
    expect(farmSnap.status).toBe('researching');
    expect(urbanSnap.status).toBe('available');
    expect(higherEduSnap.status).toBe('locked');

    // Run 3 cycles (ticks 1..72): 33 RP earned (< 35 RP)
    let unlocked = null;
    for (let t = 1; t <= 72; t++) {
      state.tick = t;
      const res = tickResearch(state);
      if (res.unlockedTechId) unlocked = res.unlockedTechId;
    }
    expect(unlocked).toBeNull();
    expect(state.research.points).toBe(33);
    expect(isTechUnlocked(state, 'mechanized_farming')).toBe(false);

    // 4th cycle (tick 96): 44 RP -> auto-unlocks mechanized_farming (cost 35), leaving 9 RP
    for (let t = 73; t <= 96; t++) {
      state.tick = t;
      const res = tickResearch(state);
      if (res.unlockedTechId) unlocked = res.unlockedTechId;
    }
    expect(unlocked).toBe('mechanized_farming');
    expect(isTechUnlocked(state, 'mechanized_farming')).toBe(true);
    expect(state.research.activeTechId).toBeNull();
    expect(state.research.points).toBe(9);
    expect(state.research.totalEarned).toBe(44);

    const snapAfter = getResearchSnapshot(state);
    expect(snapAfter.unlockedCount).toBe(1);
    expect(snapAfter.techs.find((t) => t.id === 'mechanized_farming').status).toBe('unlocked');
  });
});

describe('getTechBonuses stacking across Tiers 1-4 & rpMult application', () => {
  test('stacks bonuses across all 4 tiers and clamps pollutionMult / noiseMult to >= 0.4', () => {
    const state = makeState();
    const base = getTechBonuses(state);
    expect(base).toEqual({
      miningMult: 1.0,
      factoryMult: 1.0,
      farmMult: 1.0,
      rpMult: 1.0,
      pollutionMult: 1.0,
      noiseMult: 1.0,
      trafficMult: 1.0,
      buildSpeedMult: 1.0,
    });

    // Unlock all 11 techs across Tiers 1-4
    for (const tech of TECH_TREE) {
      expect(unlockTech(state, tech.id, { free: true }).ok).toBe(true);
    }

    const full = getTechBonuses(state);
    expect(full.miningMult).toBe(1.25);     // 1 + 0.15 + 0.10
    expect(full.factoryMult).toBe(1.55);    // 1 + 0.20 + 0.35
    expect(full.farmMult).toBe(1.25);       // 1 + 0.25
    expect(full.rpMult).toBe(1.45);         // 1 + 0.25 + 0.20
    expect(full.pollutionMult).toBe(0.5);   // 1 - 0.20 - 0.30
    expect(full.noiseMult).toBe(0.6);       // 1 - 0.15 - 0.25
    expect(full.trafficMult).toBe(1.15);    // 1 + 0.15
    expect(full.buildSpeedMult).toBe(1.2);  // 1 + 0.20

    // Verify rpMult boosts daily RP generation on tickResearch
    state.cityBuildings = [{ id: 1, buildingId: 'research_lab', stage: 3 }];
    state.towns = []; // 10 base RP -> 10 * 1.45 = 14.5 RP/day
    state.tick = 24;
    const res = tickResearch(state);
    expect(res.dailyRp).toBe(14.5);

    // Verify >= 0.4 clamp when duplicate negative effects would push below 0.4
    state.research.unlocked.push('green_metropolis'); // extra -0.30 poll, -0.25 noise
    const clamped = getTechBonuses(state);
    expect(clamped.pollutionMult).toBe(0.4);
    expect(clamped.noiseMult).toBe(0.4);
  });
});

describe('determinism', () => {
  test('identical states produce bit-identical research snapshots across 312 ticks', () => {
    const runSim = () => {
      const state = makeState({
        cityBuildings: [
          { id: 1, buildingId: 'school', stage: 3 },
          { id: 2, buildingId: 'university', stage: 3 },
        ],
      });
      // 1 town (1) + school (2) + university (6) = 9 RP/day -> 13 cycles (312 ticks) = 117 RP (>= 40 + 70)
      selectResearch(state, 'urban_planning');
      for (let t = 1; t <= 312; t++) {
        state.tick = t;
        const res = tickResearch(state);
        if (res.unlockedTechId === 'urban_planning') {
          selectResearch(state, 'higher_education');
        }
      }
      return getResearchSnapshot(state);
    };

    const snapA = runSim();
    const snapB = runSim();
    expect(snapA).toEqual(snapB);
    expect(snapA.unlocked).toContain('urban_planning');
    expect(snapA.unlocked).toContain('higher_education');
  });
});
