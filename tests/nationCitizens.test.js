/**
 * Phase 3B tests: Workforce, Housing & Education Pipeline (nationCitizens.js).
 */
import { describe, test, expect } from 'bun:test';
import {
  EDUCATION_TIERS,
  initNationPopulation,
  computeHousingSummary,
  computeEducationSummary,
  assignNationWorkforce,
  computeScientistResearchMultiplier,
  tickNationCitizensDaily,
} from '../js/simulation/nationCitizens.js';

function makeState(overrides = {}) {
  return {
    nation: overrides.nation ?? { enabled: true, era: 'stone_age' },
    nationBuildings: overrides.nationBuildings ?? [],
    ...(overrides.nationStockpile !== undefined ? { nationStockpile: overrides.nationStockpile } : {}),
  };
}

describe('nationCitizens: initialization & constants', () => {
  test('exports ordered EDUCATION_TIERS', () => {
    expect(EDUCATION_TIERS).toEqual(['uneducated', 'basic', 'university']);
  });

  test('initNationPopulation sets deterministic Stone-Age defaults and is idempotent', () => {
    const state = makeState();
    const pop = initNationPopulation(state);

    expect(pop).toBe(state.nationPop);
    expect(pop.total).toBe(30);
    expect(pop.uneducated).toBe(30);
    expect(pop.basicEducated).toBe(0);
    expect(pop.universityEducated).toBe(0);
    expect(pop.housed).toBe(0);
    expect(pop.homeless).toBe(30);
    expect(pop.housingCapacity).toBe(0);
    expect(pop.schoolSeats).toBe(0);
    expect(pop.universitySeats).toBe(0);
    expect(pop.happiness).toBe(65);
    expect(pop.health).toBe(70);
    expect(pop.foodSecurity).toBe(1);
    expect(pop.unemploymentRate).toBe(0);
    expect(pop.dailyBirths).toBe(0);
    expect(pop.dailyGraduationsBasic).toBe(0);
    expect(pop.dailyGraduationsUni).toBe(0);
    expect(pop.activeScientists).toBe(0);

    // Mutate and verify second call is a no-op (idempotent)
    pop.total = 45;
    pop.uneducated = 45;
    pop.happiness = 80;
    const second = initNationPopulation(state);
    expect(second).toBe(pop);
    expect(second.total).toBe(45);
    expect(second.happiness).toBe(80);
  });
});

describe('nationCitizens: housing summary', () => {
  test('homeless count drops to 0 when huts/apartments cover population and ignores incomplete sites', () => {
    const state = makeState({
      nationBuildings: [
        { id: 'hut_1', type: 'cottage', residents: 15, housingQuality: 50, completed: true },
        { id: 'hut_wip', type: 'cottage', residents: 20, housingQuality: 60, completed: false },
      ],
    });
    initNationPopulation(state);

    const partial = computeHousingSummary(state);
    expect(partial.housingCapacity).toBe(15);
    expect(partial.housed).toBe(15);
    expect(partial.homeless).toBe(15);
    expect(partial.occupancyRatio).toBe(1);
    expect(partial.avgHousingQuality).toBe(50);

    // Add apartments to cover all 30 citizens with spare capacity
    state.nationBuildings.push({
      id: 'apt_1',
      type: 'midrise_apts',
      residents: 30,
      housingQuality: 80,
      completed: true,
    });

    const full = computeHousingSummary(state);
    expect(full.housingCapacity).toBe(45);
    expect(full.housed).toBe(30);
    expect(full.homeless).toBe(0);
    expect(full.occupancyRatio).toBeCloseTo(30 / 45, 5);
    // Weighted average: (15*50 + 30*80) / 45 = 3150 / 45 = 70
    expect(full.avgHousingQuality).toBeCloseTo(70, 5);
  });
});

describe('nationCitizens: education pipeline', () => {
  test('schools graduate uneducated -> basicEducated and universities graduate basicEducated -> universityEducated', () => {
    const state = makeState({
      nation: { enabled: true, era: 'oil_electric' },
      nationStockpile: { food: 500 },
      nationBuildings: [
        { id: 'apt_1', type: 'midrise_apts', residents: 60, housingQuality: 75 },
        { id: 'school_1', type: 'school', educationSeats: 20, educationTier: 'basic' },
      ],
    });
    initNationPopulation(state);

    const eduBefore = computeEducationSummary(state);
    expect(eduBefore.schoolSeats).toBe(20);
    expect(eduBefore.universitySeats).toBe(0);
    expect(eduBefore.schoolCoverage).toBeCloseTo(20 / 30, 5);
    expect(eduBefore.universityCoverage).toBe(0);

    // Run 15 days with only a school
    for (let d = 0; d < 15; d++) {
      tickNationCitizensDaily(state);
    }

    expect(state.nationPop.basicEducated).toBeGreaterThan(0);
    expect(state.nationPop.universityEducated).toBe(0);
    expect(
      state.nationPop.uneducated + state.nationPop.basicEducated + state.nationPop.universityEducated
    ).toBe(state.nationPop.total);

    // Now add a university and run 20 more days
    state.nationBuildings.push({
      id: 'uni_1',
      type: 'university',
      educationSeats: 25,
      educationTier: 'university',
    });

    const eduWithUni = computeEducationSummary(state);
    expect(eduWithUni.universitySeats).toBe(25);
    expect(eduWithUni.universityCoverage).toBeGreaterThan(0);

    for (let d = 0; d < 20; d++) {
      tickNationCitizensDaily(state);
    }

    expect(state.nationPop.universityEducated).toBeGreaterThan(0);
    expect(
      state.nationPop.uneducated + state.nationPop.basicEducated + state.nationPop.universityEducated
    ).toBe(state.nationPop.total);
  });
});

describe('nationCitizens: workforce education-tier gating', () => {
  test('university research lab gets 0 staffing with 0 universityEducated, and 1.0 once graduates exist', () => {
    const state = makeState({
      nation: { enabled: true, era: 'modern_industrial' },
      nationBuildings: [
        { id: 'lab_1', type: 'research_lab', workers: 10, educationTier: 'university', isResearch: true },
        { id: 'factory_1', type: 'steel_mill', workers: 10, educationTier: 'basic' },
        { id: 'quarry_1', type: 'quarry', workers: 10, educationTier: 'uneducated' },
      ],
    });
    initNationPopulation(state, { total: 30, uneducated: 20, basicEducated: 10, universityEducated: 0 });

    const before = assignNationWorkforce(state);
    expect(before.staffingByBuildingId.lab_1.assignedWorkers).toBe(0);
    expect(before.staffingByBuildingId.lab_1.staffingRatio).toBe(0);
    expect(before.activeScientists).toBe(0);
    expect(before.staffingByBuildingId.factory_1.assignedWorkers).toBe(10);
    expect(before.staffingByBuildingId.factory_1.staffingRatio).toBe(1);
    expect(before.staffingByBuildingId.quarry_1.assignedWorkers).toBe(10);
    expect(before.staffingByBuildingId.quarry_1.staffingRatio).toBe(1);

    // Promote 10 citizens to universityEducated
    state.nationPop.uneducated = 10;
    state.nationPop.basicEducated = 10;
    state.nationPop.universityEducated = 10;

    const after = assignNationWorkforce(state);
    expect(after.staffingByBuildingId.lab_1.assignedWorkers).toBe(10);
    expect(after.staffingByBuildingId.lab_1.staffingRatio).toBe(1);
    expect(after.activeScientists).toBe(10);
    expect(after.filledJobs).toBe(30);
    expect(after.totalJobs).toBe(30);
    expect(after.unemploymentRate).toBe(0);
  });

  test('higher-educated workers can fill lower-tier jobs only after higher-tier jobs are staffed', () => {
    const state = makeState({
      nation: { enabled: true, era: 'oil_electric' },
      nationBuildings: [
        { id: 'quarry_a', type: 'quarry', workers: 12, educationTier: 'uneducated' },
        { id: 'factory_b', type: 'refinery', workers: 8, educationTier: 'basic' },
        { id: 'lab_c', type: 'nuclear_lab', workers: 5, educationTier: 'university', isResearch: true },
      ],
    });
    initNationPopulation(state, { uneducated: 5, basicEducated: 6, universityEducated: 8 });

    const wf = assignNationWorkforce(state);
    // lab_c takes 5 uni (3 uni left)
    expect(wf.staffingByBuildingId.lab_c.assignedWorkers).toBe(5);
    expect(wf.activeScientists).toBe(5);
    // factory_b takes 6 basic + 2 uni (1 uni left)
    expect(wf.staffingByBuildingId.factory_b.assignedWorkers).toBe(8);
    // quarry_a takes 5 uned + 0 basic + 1 uni = 6
    expect(wf.staffingByBuildingId.quarry_a.assignedWorkers).toBe(6);
    expect(wf.filledJobs).toBe(19);
    expect(wf.unemploymentRate).toBe(0);
  });
});

describe('nationCitizens: food, happiness & deterministic 30-day growth', () => {
  test('food shortage lowers foodSecurity and happiness', () => {
    const state = makeState({
      nationStockpile: { food: 0 },
      nationBuildings: [
        { id: 'hut_1', type: 'cottage', residents: 40, housingQuality: 60 },
      ],
    });
    initNationPopulation(state);
    const startHappiness = state.nationPop.happiness;
    const startHealth = state.nationPop.health;

    for (let d = 0; d < 5; d++) {
      tickNationCitizensDaily(state);
    }

    expect(state.nationPop.foodSecurity).toBe(0);
    expect(state.nationPop.happiness).toBeLessThan(startHappiness);
    expect(state.nationPop.health).toBeLessThan(startHealth);
  });

  test('ample food and housing increase happiness and grow population deterministically over 30 days', () => {
    function run30Days() {
      const state = makeState({
        nationStockpile: { food: 500 },
        nationBuildings: [
          { id: 'hut_1', type: 'cottage', residents: 50, housingQuality: 75 },
        ],
      });
      initNationPopulation(state);
      for (let d = 0; d < 30; d++) {
        tickNationCitizensDaily(state);
      }
      return state;
    }

    const runA = run30Days();
    const runB = run30Days();

    expect(runA.nationPop.foodSecurity).toBe(1);
    expect(runA.nationPop.happiness).toBeGreaterThan(65);
    expect(runA.nationPop.health).toBeGreaterThan(70);
    expect(runA.nationPop.total).toBeGreaterThan(30);
    expect(runA.nationPop.homeless).toBe(0);
    expect(runA.nationStockpile.food).toBeLessThan(500);

    // Strictly deterministic across identical runs
    expect(runA.nationPop).toEqual(runB.nationPop);
    expect(runA.nationStockpile.food).toBe(runB.nationStockpile.food);
  });
});

describe('nationCitizens: scientist research multiplier', () => {
  test('Stone-Age research multiplier never soft-locks with 0 university graduates', () => {
    const stoneShort = makeState({ nation: { enabled: true, era: 'stone' } });
    initNationPopulation(stoneShort);
    const multStone = computeScientistResearchMultiplier(stoneShort);
    expect(multStone).toBeGreaterThan(0);
    expect(multStone).toBeGreaterThanOrEqual(0.25);
    expect(multStone).toBeLessThanOrEqual(2.0);

    const stoneAge = makeState({
      nation: { enabled: true, era: 'stone_age' },
      nationBuildings: [
        { id: 'elder_1', type: 'elder_hut', workers: 4, educationTier: 'uneducated', isResearch: true },
      ],
    });
    initNationPopulation(stoneAge);
    assignNationWorkforce(stoneAge);
    const multStoneAge = computeScientistResearchMultiplier(stoneAge);
    expect(multStoneAge).toBeGreaterThanOrEqual(1.0);
    expect(multStoneAge).toBeLessThanOrEqual(2.0);
  });

  test('post-Stone Age multiplier scales from 0.25 (unstaffed) up to 2.0 (fully staffed scientists)', () => {
    const state = makeState({
      nation: { enabled: true, era: 'modern_industrial' },
      nationBuildings: [
        { id: 'lab_1', type: 'research_lab', workers: 20, educationTier: 'university', isResearch: true },
      ],
    });
    initNationPopulation(state, { uneducated: 30, basicEducated: 0, universityEducated: 0 });
    assignNationWorkforce(state);
    const unstaffedMult = computeScientistResearchMultiplier(state);
    expect(unstaffedMult).toBeCloseTo(0.25, 5);

    // Staff fully with 20 university scientists
    state.nationPop.universityEducated = 20;
    state.nationPop.total = 50;
    assignNationWorkforce(state);
    const staffedMult = computeScientistResearchMultiplier(state);
    expect(staffedMult).toBeGreaterThan(unstaffedMult);
    expect(staffedMult).toBeCloseTo(2.0, 5);
  });
});
