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
  isTransportUnlocked,
  getTransportTechRequirement,
  getTechAge,
  getTechEra,
} from '../js/simulation/techTree.js';
import { isBuildingUnlocked } from '../js/simulation/cityServices.js';
import { DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';

function makeState(opts = {}) {
  return {
    tick: opts.tick ?? 0,
    towns: opts.towns ?? [{ id: 1, name: 'Testville' }],
    cityBuildings: opts.cityBuildings ?? [],
  };
}

describe('techTree config catalog', () => {
  test('defines RESEARCH_BUILDING_YIELDS for all 5 education/research facilities including ai_data_center', () => {
    expect(RESEARCH_BUILDING_YIELDS.school).toEqual({ rpPerDay: 2, eduPoints: 15 });
    expect(RESEARCH_BUILDING_YIELDS.university).toEqual({ rpPerDay: 6, eduPoints: 35 });
    expect(RESEARCH_BUILDING_YIELDS.research_lab).toEqual({ rpPerDay: 10, eduPoints: 20 });
    expect(RESEARCH_BUILDING_YIELDS.tech_campus).toEqual({ rpPerDay: 16, eduPoints: 45 });
    expect(RESEARCH_BUILDING_YIELDS.ai_data_center).toEqual({ rpPerDay: 28, eduPoints: 40 });
  });

  test('defines 14 technologies across 5 tiers with complete required fields and valid prerequisites', () => {
    expect(TECH_TREE.length).toBe(14);
    expect(Object.keys(TECH_BY_ID).length).toBe(14);

    const tiers = new Set();
    for (const tech of TECH_TREE) {
      expect(typeof tech.id).toBe('string');
      expect(typeof tech.name).toBe('string');
      expect(typeof tech.tier).toBe('number');
      expect(tech.tier >= 1 && tech.tier <= 5).toBe(true);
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
    expect([...tiers].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('education & research facility RP and educationLevel generation', () => {
  test('runs only on RESEARCH_CYCLE_TICKS (96 / TICKS_PER_DAY) and bootstraps +1 RP/day when a town exists', () => {
    expect(RESEARCH_CYCLE_TICKS).toBe(96);
    const state = makeState({ tick: 1 });

    // Non-cycle tick does not accumulate RP or lazily mutate state.research
    const offCycle = tickResearch(state);
    expect(offCycle.ticked).toBe(false);
    expect(state.research).toBeUndefined();

    // Cycle tick at tick 96 gives +1 bootstrap RP from existing town
    state.tick = RESEARCH_CYCLE_TICKS;
    const onCycle = tickResearch(state);
    expect(onCycle.ticked).toBe(true);
    expect(onCycle.dailyRp).toBe(1);
    expect(onCycle.educationLevel).toBe(0);
    expect(state.research.points).toBe(1);
    expect(state.research.totalEarned).toBe(1);

    // Without any towns or buildings, dailyRp is 0
    const emptyState = makeState({ tick: RESEARCH_CYCLE_TICKS, towns: [], cityBuildings: [] });
    const emptyRes = tickResearch(emptyState);
    expect(emptyRes.dailyRp).toBe(0);
    expect(emptyRes.points).toBe(0);
  });

  test('tallies completed (stage === 3) school, university, research_lab, and tech_campus yields and ignores incomplete buildings', () => {
    // School only
    const s1 = makeState({
      tick: RESEARCH_CYCLE_TICKS,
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
      tick: RESEARCH_CYCLE_TICKS,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'university', stage: 3 }],
    });
    const r2 = tickResearch(s2);
    expect(r2.dailyRp).toBe(6);
    expect(r2.educationLevel).toBe(35);

    // Research lab only
    const s3 = makeState({
      tick: RESEARCH_CYCLE_TICKS,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'research_lab', stage: 3 }],
    });
    const r3 = tickResearch(s3);
    expect(r3.dailyRp).toBe(10);
    expect(r3.educationLevel).toBe(20);

    // Tech campus only
    const s4 = makeState({
      tick: RESEARCH_CYCLE_TICKS,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'tech_campus', stage: 3 }],
    });
    const r4 = tickResearch(s4);
    expect(r4.dailyRp).toBe(16);
    expect(r4.educationLevel).toBe(45);

    // All 4 together + town bootstrap -> 2 + 6 + 10 + 16 + 1 = 35 RP/day, eduPoints 115 clamped to 100
    const sAll = makeState({
      tick: RESEARCH_CYCLE_TICKS,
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

    // Run 3 cycles (ticks 1..288): 33 RP earned (< 35 RP)
    let unlocked = null;
    for (let t = 1; t <= 3 * RESEARCH_CYCLE_TICKS; t++) {
      state.tick = t;
      const res = tickResearch(state);
      if (res.unlockedTechId) unlocked = res.unlockedTechId;
    }
    expect(unlocked).toBeNull();
    expect(state.research.points).toBe(33);
    expect(isTechUnlocked(state, 'mechanized_farming')).toBe(false);

    // 4th cycle (tick 384): 44 RP -> auto-unlocks mechanized_farming (cost 35), leaving 9 RP
    for (let t = 3 * RESEARCH_CYCLE_TICKS + 1; t <= 4 * RESEARCH_CYCLE_TICKS; t++) {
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

describe('getTechBonuses stacking across Tiers 1-5 & rpMult application', () => {
  test('stacks bonuses across all 5 tiers and clamps pollutionMult / noiseMult / workerReqMult / runningCostMult', () => {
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
      workerReqMult: 1.0,
      runningCostMult: 1.0,
    });

    // Unlock all 14 techs across Tiers 1-5
    for (const tech of TECH_TREE) {
      expect(unlockTech(state, tech.id, { free: true }).ok).toBe(true);
    }

    const full = getTechBonuses(state);
    expect(full.miningMult).toBe(1.25);       // 1 + 0.15 + 0.10
    expect(full.factoryMult).toBe(1.95);      // 1 + 0.20 + 0.35 + 0.40
    expect(full.farmMult).toBe(1.25);         // 1 + 0.25
    expect(full.rpMult).toBe(1.8);            // 1 + 0.25 + 0.20 + 0.35
    expect(full.pollutionMult).toBe(0.25);    // 1 - 0.20 - 0.30 - 0.25 = 0.25 (floor 0.25)
    expect(full.noiseMult).toBe(0.4);         // 1 - 0.15 - 0.25 - 0.20 = 0.4
    expect(full.trafficMult).toBe(1.35);      // 1 + 0.15 + 0.20
    expect(full.buildSpeedMult).toBe(1.5);    // 1 + 0.20 + 0.30
    expect(full.workerReqMult).toBe(0.65);    // 1 - 0.35
    expect(full.runningCostMult).toBe(0.9);   // 1 - 0.10

    // Verify rpMult boosts daily RP generation on tickResearch
    state.cityBuildings = [{ id: 1, buildingId: 'research_lab', stage: 3 }];
    state.towns = []; // 10 base RP -> 10 * 1.8 = 18 RP/day
    state.tick = RESEARCH_CYCLE_TICKS;
    const res = tickResearch(state);
    expect(res.dailyRp).toBe(18);

    // Verify floors when duplicate negative effects would push below floors
    state.research.unlocked.push('green_metropolis', 'autonomous_robotics', 'autonomous_robotics', 'neural_compute_grid', 'neural_compute_grid', 'neural_compute_grid', 'neural_compute_grid');
    const clamped = getTechBonuses(state);
    expect(clamped.pollutionMult).toBe(0.25);
    expect(clamped.noiseMult).toBe(0.25);
    expect(clamped.workerReqMult).toBe(0.35);
    expect(clamped.runningCostMult).toBe(0.6);
  });
});

describe('determinism', () => {
  test('identical states produce bit-identical research snapshots across 13 daily cycles', () => {
    const runSim = () => {
      const state = makeState({
        cityBuildings: [
          { id: 1, buildingId: 'school', stage: 3 },
          { id: 2, buildingId: 'university', stage: 3 },
        ],
      });
      // 1 town (1) + school (2) + university (6) = 9 RP/day -> 13 cycles (1248 ticks) = 117 RP (>= 40 + 70)
      selectResearch(state, 'urban_planning');
      for (let t = 1; t <= 13 * RESEARCH_CYCLE_TICKS; t++) {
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

describe('Stage 1C: Republic Mode techTreeGating, transport unlocks & operational research', () => {
  test('REPUBLIC_MODE_SETTINGS enables techTreeGating while DEFAULT_SETTINGS keeps it false', () => {
    expect(DEFAULT_SETTINGS.techTreeGating).toBe(false);
    expect(REPUBLIC_MODE_SETTINGS.techTreeGating).toBe(true);
  });

  test('isTransportUnlocked gates advanced models only when techTreeGating is true', () => {
    const state = makeState();
    // Classic default: techTreeGating is false -> everything unlocked
    expect(isTransportUnlocked(state, 'eng_thunder')).toBe(true);
    expect(isTransportUnlocked(state, 'eng_maglev_lev1')).toBe(true);
    expect(isTransportUnlocked(state, 'trk_heavy')).toBe(true);

    // Enable techTreeGating -> starter models remain unlocked, advanced models locked
    state.settings = { techTreeGating: true };
    expect(isTransportUnlocked(state, 'eng_puffer')).toBe(true);
    expect(isTransportUnlocked(state, 'bus_city')).toBe(true);
    expect(isTransportUnlocked(state, 'trk_bulk')).toBe(true);

    expect(isTransportUnlocked(state, 'eng_thunder')).toBe(false);
    expect(getTransportTechRequirement('eng_thunder').id).toBe('industrial_metallurgy');
    expect(isTransportUnlocked(state, 'trk_heavy')).toBe(false);
    expect(getTransportTechRequirement('trk_heavy').id).toBe('automotive_engineering');
    expect(isTransportUnlocked(state, 'eng_maglev_lev1')).toBe(false);
    expect(getTransportTechRequirement('eng_maglev_lev1').id).toBe('automation_robotics');

    // Unlocking the required tech unlocks the corresponding transport
    expect(unlockTech(state, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    expect(isTransportUnlocked(state, 'eng_thunder')).toBe(true);
    expect(isTransportUnlocked(state, 'trk_heavy')).toBe(false);
  });

  test('tickResearch pauses when research buildings are unpowered or unstaffed in Republic/gated mode while preserving +1.0 town floor', () => {
    // Unpowered university in gated mode -> +1.0 town baseline RP floor and pauseReason reports unpowered
    const unpowered = makeState({
      tick: RESEARCH_CYCLE_TICKS,
      cityBuildings: [{ id: 1, buildingId: 'university', stage: 3, originX: 10, originY: 10 }],
    });
    unpowered.settings = { techTreeGating: true, powerGrid: true };
    unpowered.powerGrid = { networks: [], byBuilding: {} };

    const resUnpowered = tickResearch(unpowered);
    expect(resUnpowered.ticked).toBe(true);
    expect(resUnpowered.dailyRp).toBe(1);
    expect(resUnpowered.paused).toBe(true);
    expect(resUnpowered.pauseReason).toContain('unpowered');
    expect(getResearchSnapshot(unpowered).pauseReason).toContain('unpowered');

    // Unstaffed research lab in gated mode -> +1.0 town baseline RP floor and pauseReason reports unstaffed
    const unstaffed = makeState({
      tick: RESEARCH_CYCLE_TICKS,
      cityBuildings: [{ id: 2, buildingId: 'research_lab', stage: 3, originX: 10, originY: 10 }],
    });
    unstaffed.settings = { techTreeGating: true, workforce: true };
    unstaffed.workforce = { byBuilding: { 2: { jobs: 25, staffed: 0 } } };

    const resUnstaffed = tickResearch(unstaffed);
    expect(resUnstaffed.ticked).toBe(true);
    expect(resUnstaffed.dailyRp).toBe(1);
    expect(resUnstaffed.paused).toBe(true);
    expect(resUnstaffed.pauseReason).toContain('unstaffed');

    // Partial staffing (50%) + full power -> scales RP proportionally (10 * 0.5 + 1.0 town floor = 6.0 RP/day)
    unstaffed.workforce.byBuilding[2] = { jobs: 25, staffed: 12.5 };
    unstaffed.tick = 2 * RESEARCH_CYCLE_TICKS;
    const resHalf = tickResearch(unstaffed);
    expect(resHalf.dailyRp).toBe(6);
    expect(resHalf.paused).toBe(false);
    expect(resHalf.pauseReason).toBeNull();

    // Powered substation + full staffing -> 6 RP/day from university + 1.0 town floor = 7.0 RP/day
    const powered = makeState({
      tick: RESEARCH_CYCLE_TICKS,
      cityBuildings: [
        { id: 1, buildingId: 'university', stage: 3, originX: 10, originY: 10 },
        { id: 2, buildingId: 'substation', stage: 3, originX: 12, originY: 10 },
      ],
    });
    powered.settings = { republicMode: true, techTreeGating: true, powerGrid: true, workforce: true };
    powered.workforce = { byBuilding: { 1: { jobs: 30, staffed: 30 } } };
    powered.powerGrid = { networks: [{ id: 0, supply: 400, demand: 100, ratio: 1, nodes: [2] }], byBuilding: {} };

    const resPowered = tickResearch(powered);
    expect(resPowered.dailyRp).toBe(7);
    expect(resPowered.paused).toBe(false);
    expect(resPowered.pauseReason).toBeNull();
  });
});

describe('Wave 11A: Tier 5 AI & Robotics prerequisites, yields, building gating & age helpers', () => {
  test('enforces Tier 5 prerequisites and transitions getTechAge/getTechEra to ai_robotics_age', () => {
    const state = makeState();
    ensureResearchState(state);

    expect(canResearchTech(state, 'neural_compute_grid')).toBe(false);
    expect(canResearchTech(state, 'autonomous_robotics')).toBe(false);
    expect(canResearchTech(state, 'aerial_smart_mobility')).toBe(false);

    // Unlock automation_robotics only -> autonomous_robotics becomes available, others still need 2nd prereq
    expect(unlockTech(state, 'automation_robotics', { free: true }).ok).toBe(true);
    expect(canResearchTech(state, 'autonomous_robotics')).toBe(true);
    expect(canResearchTech(state, 'neural_compute_grid')).toBe(false);
    expect(canResearchTech(state, 'aerial_smart_mobility')).toBe(false);
    expect(getTechEra(state)).toBe('high_tech_republic');

    // Unlock semiconductors -> neural_compute_grid becomes available
    expect(unlockTech(state, 'semiconductors', { free: true }).ok).toBe(true);
    expect(canResearchTech(state, 'neural_compute_grid')).toBe(true);
    expect(canResearchTech(state, 'aerial_smart_mobility')).toBe(false);

    // Unlock green_metropolis -> aerial_smart_mobility becomes available
    expect(unlockTech(state, 'green_metropolis', { free: true }).ok).toBe(true);
    expect(canResearchTech(state, 'aerial_smart_mobility')).toBe(true);

    // Unlocking any Tier 5 tech advances age to Age VI (ai_robotics_age)
    expect(unlockTech(state, 'neural_compute_grid', { free: true }).ok).toBe(true);
    expect(getTechAge(state).id).toBe('ai_robotics_age');
    expect(getTechAge(state).roman).toBe('VI');
    expect(getTechEra(state)).toBe('ai_robotics_age');
  });

  test('gates Tier 5 buildings via isBuildingUnlocked and tallies ai_data_center yields', () => {
    const state = makeState({
      tick: RESEARCH_CYCLE_TICKS,
      towns: [],
      cityBuildings: [{ id: 1, buildingId: 'ai_data_center', stage: 3 }],
    });
    state.settings = { techTreeGating: true };

    expect(isBuildingUnlocked(state, 'ai_data_center')).toBe(false);
    expect(isBuildingUnlocked(state, 'robotics_factory')).toBe(false);
    expect(isBuildingUnlocked(state, 'automation_hub')).toBe(false);
    expect(isBuildingUnlocked(state, 'arcology_spire')).toBe(false);

    expect(unlockTech(state, 'neural_compute_grid', { free: true }).ok).toBe(true);
    expect(isBuildingUnlocked(state, 'ai_data_center')).toBe(true);
    expect(isBuildingUnlocked(state, 'robotics_factory')).toBe(false);

    expect(unlockTech(state, 'autonomous_robotics', { free: true }).ok).toBe(true);
    expect(isBuildingUnlocked(state, 'robotics_factory')).toBe(true);
    expect(isBuildingUnlocked(state, 'automation_hub')).toBe(true);
    expect(isBuildingUnlocked(state, 'arcology_spire')).toBe(false);

    expect(unlockTech(state, 'aerial_smart_mobility', { free: true }).ok).toBe(true);
    expect(isBuildingUnlocked(state, 'arcology_spire')).toBe(true);

    // ai_data_center produces 28 RP/day * 1.35 rpMult = 37.8 RP/day and 40 eduPoints
    const res = tickResearch(state);
    expect(res.dailyRp).toBe(37.8);
    expect(res.educationLevel).toBe(40);
  });
});
