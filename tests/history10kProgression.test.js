import { describe, expect, test } from 'bun:test';
import { HISTORY_10K_ERAS, WILDERNESS_MAP_CONFIG } from '../js/config/history10k.js';
import { HISTORY_10K_TECHS, HISTORY_10K_TECH_BY_ID } from '../js/config/history10kTechs.js';
import {
  generateWildernessMap,
  queueJungleClear,
  tickWildernessClearing,
  convertClearedToFarm,
  tickAgricultureAndPopulation,
  canIndustrialize,
} from '../js/simulation/wildernessMap.js';
import {
  ensureHistoryTechState,
  availableHistoryTechs,
  researchHistoryTech,
  getHistoryTechBonuses,
  getPlayerNextGuidance,
} from '../js/simulation/history10kProgression.js';

function makeWildernessState(width = 32, height = 32) {
  const tiles = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      tiles.push({ x, y, terrain: 'grass', height: 1, trees: 0 });
    }
  }
  const state = {
    nextId: 1,
    tick: 0,
    map: { width, height, tiles },
    towns: [],
    industries: [],
    stations: [],
    depots: [],
    vehicles: [],
    company: { cash: 10000000 },
  };
  generateWildernessMap(state, 10000);
  ensureHistoryTechState(state);
  return state;
}

/** Clear enough jungle tiles, convert to farms, and tick monthly growth until `canIndustrialize` is true. */
function satisfyIndustrializationGate(state) {
  const { width, height, tiles } = state.map;
  // Find jungle tiles and clear them with timed jobs
  let cleared = 0;
  for (let y = 2; y < height - 2 && cleared < 10; y++) {
    for (let x = 2; x < width - 2 && cleared < 10; x++) {
      const t = tiles[y * width + x];
      if (t.terrain === 'forest' && t.wilderness) {
        const q = queueJungleClear(state, x, y);
        if (q.ok) cleared++;
      }
    }
  }
  tickWildernessClearing(state, WILDERNESS_MAP_CONFIG.jungleClearDays);

  // Convert cleared arable tiles into farms (enough to sustain >120 pop with food surplus)
  let farmed = 0;
  for (let y = 2; y < height - 2 && farmed < 10; y++) {
    for (let x = 2; x < width - 2 && farmed < 10; x++) {
      const t = tiles[y * width + x];
      if (t.cleared && !t.farmland && t.terrain === 'grass') {
        const res = convertClearedToFarm(state, x, y);
        if (res.ok) farmed++;
      }
    }
  }

  // Advance monthly agriculture & population growth until population >= 120
  for (let m = 0; m < 40 && !canIndustrialize(state).allowed; m++) {
    tickAgricultureAndPopulation(state);
  }
}

describe('HISTORY_10K_TECHS config DAG & historical lessons', () => {
  test('defines exactly 15 unique, ordered technologies spanning all 6 eras with non-empty historyLesson', () => {
    expect(HISTORY_10K_TECHS.length).toBe(15);

    const ids = new Set();
    const erasCovered = new Set();
    for (const tech of HISTORY_10K_TECHS) {
      expect(typeof tech.id).toBe('string');
      expect(tech.id.length).toBeGreaterThan(0);
      expect(ids.has(tech.id)).toBe(false);
      ids.add(tech.id);

      expect(typeof tech.name).toBe('string');
      expect(tech.name.length).toBeGreaterThan(0);
      expect(tech.eraIndex).toBeGreaterThanOrEqual(0);
      expect(tech.eraIndex).toBeLessThan(HISTORY_10K_ERAS.length);
      erasCovered.add(tech.eraIndex);

      expect(typeof tech.approxYear).toBe('number');
      expect(Array.isArray(tech.requires)).toBe(true);
      expect(typeof tech.rpCost).toBe('number');
      expect(tech.rpCost).toBeGreaterThanOrEqual(0);
      expect(typeof tech.wealthCost).toBe('number');
      expect(tech.wealthCost).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(tech.unlocks)).toBe(true);
      expect(tech.unlocks.length).toBeGreaterThan(0);
      expect(typeof tech.effects).toBe('object');
      expect(tech.effects).not.toBeNull();
      expect(typeof tech.historyLesson).toBe('string');
      expect(tech.historyLesson.trim().length).toBeGreaterThan(20);
    }

    expect(erasCovered.size).toBe(6);
    expect(Object.keys(HISTORY_10K_TECH_BY_ID).length).toBe(15);
  });

  test('forms a valid acyclic DAG where every prerequisite exists and has no cycles', () => {
    // Verify all prerequisites reference valid tech IDs
    for (const tech of HISTORY_10K_TECHS) {
      for (const reqId of tech.requires) {
        expect(HISTORY_10K_TECH_BY_ID[reqId]).toBeDefined();
        expect(reqId).not.toBe(tech.id);
      }
    }

    // Kahn's algorithm topological sort to verify acyclicity
    const inDegree = new Map();
    const dependents = new Map();
    for (const tech of HISTORY_10K_TECHS) {
      inDegree.set(tech.id, tech.requires.length);
      dependents.set(tech.id, []);
    }
    for (const tech of HISTORY_10K_TECHS) {
      for (const reqId of tech.requires) {
        dependents.get(reqId).push(tech.id);
      }
    }

    const queue = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }

    const visited = [];
    while (queue.length > 0) {
      const cur = queue.shift();
      visited.push(cur);
      for (const next of dependents.get(cur)) {
        const nextDeg = inDegree.get(next) - 1;
        inDegree.set(next, nextDeg);
        if (nextDeg === 0) queue.push(next);
      }
    }

    expect(visited.length).toBe(HISTORY_10K_TECHS.length);
  });
});

describe('history10kProgression industrialization gate & full 8000 BCE -> Singularity run', () => {
  test('Era 2 (coal_and_steam_engine) cannot be researched before clearing jungle, farming, and growing population', () => {
    const state = makeWildernessState();
    state.history10k.researchPoints = 5000;
    state.company.cash = 5000000;

    // Research all Era 0 and Era 1 prerequisites
    const earlyChain = [
      'slash_and_burn',
      'domestication_and_plow',
      'wheel_and_dirt_track',
      'bronze_metallurgy',
      'horse_harness_and_wagons',
      'iron_plow_and_crop_rotation',
    ];
    for (const id of earlyChain) {
      const r = researchHistoryTech(state, id);
      expect(r.ok).toBe(true);
    }

    // Confirm we are in Era 1 and industrialization gate is still closed
    expect(state.history10k.eraId).toBe('bronze_iron_age');
    expect(canIndustrialize(state).allowed).toBe(false);

    // Era 2 techs must NOT appear in availableHistoryTechs yet
    const availBefore = availableHistoryTechs(state).map((t) => t.id);
    expect(availBefore).not.toContain('coal_and_steam_engine');
    expect(availBefore).not.toContain('macadam_gravel_roads');

    // Direct attempt to research coal_and_steam_engine must be blocked
    const blocked = researchHistoryTech(state, 'coal_and_steam_engine');
    expect(blocked.ok).toBe(false);
    expect(blocked.missingGate.length).toBeGreaterThan(0);

    // Player guidance should highlight the blockers in Era 1
    const guidanceBlocked = getPlayerNextGuidance(state);
    expect(guidanceBlocked.eraIndex).toBe(1);
    expect(guidanceBlocked.blockers.length).toBeGreaterThan(0);

    // Now clear jungle, plant farms, and grow population via agriculture loop
    satisfyIndustrializationGate(state);
    expect(canIndustrialize(state).allowed).toBe(true);

    // Era 2 techs are now available and researchable
    const availAfter = availableHistoryTechs(state).map((t) => t.id);
    expect(availAfter).toContain('coal_and_steam_engine');
    expect(availAfter).toContain('macadam_gravel_roads');

    const unlockedSteam = researchHistoryTech(state, 'coal_and_steam_engine');
    expect(unlockedSteam.ok).toBe(true);
    expect(unlockedSteam.eraAdvanced).toBe(true);
    expect(state.history10k.eraId).toBe('industrial_revolution');
    expect(state.history10k.historicalYear).toBe(1750);
  });

  test('full progression from 8000 BCE (slash_and_burn) to singularity_core_synthesis updates chronicle, eras, and bonuses', () => {
    const state = makeWildernessState();
    state.history10k.researchPoints = 20000;
    state.company.cash = 20000000;

    // Initial state at 8000 BCE
    expect(state.history10k.historicalYear).toBe(-8000);
    expect(state.history10k.eraId).toBe('neolithic_wilderness');
    expect(getHistoryTechBonuses(state)).toEqual({
      foodMult: 1,
      clearSpeedMult: 1,
      factoryMult: 1,
      researchMult: 1,
    });
    expect(availableHistoryTechs(state).map((t) => t.id)).toEqual(['slash_and_burn']);
    expect(getPlayerNextGuidance(state).eraIndex).toBe(0);

    const seenEras = [state.history10k.eraId];
    let totalWealthSpent = 0;
    let totalRpSpent = 0;

    for (const tech of HISTORY_10K_TECHS) {
      // Before entering Era 2, satisfy the wilderness -> agriculture -> population gate
      if (tech.eraIndex === 2 && !canIndustrialize(state).allowed) {
        satisfyIndustrializationGate(state);
      }

      const cashBefore = state.company.cash;
      const rpBefore = state.history10k.researchPoints;
      const res = researchHistoryTech(state, tech.id);

      expect(res.ok).toBe(true);
      expect(state.company.cash).toBe(cashBefore - tech.wealthCost);
      expect(state.history10k.researchPoints).toBe(rpBefore - tech.rpCost);
      totalWealthSpent += tech.wealthCost;
      totalRpSpent += tech.rpCost;

      if (res.eraAdvanced) {
        seenEras.push(res.eraId);
      }
    }

    // All 6 epochs traversed in order
    expect(seenEras).toEqual([
      'neolithic_wilderness',
      'bronze_iron_age',
      'industrial_revolution',
      'modern_logistics',
      'silicon_robotics',
      'singularity_epoch',
    ]);
    expect(state.history10k.historicalYear).toBe(2040);
    expect(state.history10k.singularitySynthesized).toBe(true);
    expect(state.history10k.unlockedTechs.length).toBe(15);
    expect(availableHistoryTechs(state)).toEqual([]);

    // Chronicle has 15 entries matching each tech's historyLesson
    expect(state.history10k.chronicle.length).toBe(15);
    for (let i = 0; i < HISTORY_10K_TECHS.length; i++) {
      expect(state.history10k.chronicle[i].techId).toBe(HISTORY_10K_TECHS[i].id);
      expect(state.history10k.chronicle[i].lesson).toBe(HISTORY_10K_TECHS[i].historyLesson);
      expect(state.history10k.chronicle[i].yearLabel.length).toBeGreaterThan(0);
    }

    // Verify cumulative bonuses match exact sum of all 15 tech effects
    let expFood = 1;
    let expClear = 1;
    let expFactory = 1;
    let expResearch = 1;
    for (const tech of HISTORY_10K_TECHS) {
      expFood += tech.effects.foodMult || 0;
      expClear += tech.effects.clearSpeedMult || 0;
      expFactory += tech.effects.factoryMult || 0;
      expResearch += tech.effects.researchMult || 0;
    }
    const bonuses = getHistoryTechBonuses(state);
    expect(bonuses.foodMult).toBeCloseTo(expFood, 4);
    expect(bonuses.clearSpeedMult).toBeCloseTo(expClear, 4);
    expect(bonuses.factoryMult).toBeCloseTo(expFactory, 4);
    expect(bonuses.researchMult).toBeCloseTo(expResearch, 4);

    // Final guidance reflects 100% completion
    const finalGuidance = getPlayerNextGuidance(state);
    expect(finalGuidance.eraIndex).toBe(5);
    expect(finalGuidance.progressPct).toBe(100);
    expect(finalGuidance.recommendedTechId).toBeNull();
    expect(totalWealthSpent).toBeGreaterThan(0);
    expect(totalRpSpent).toBeGreaterThan(0);
  });

  test('rejects duplicate research, missing prerequisites, and insufficient wealth/RP', () => {
    const state = makeWildernessState();
    state.history10k.researchPoints = 0;
    state.company.cash = 0;

    // Missing prerequisite
    const missingReq = researchHistoryTech(state, 'domestication_and_plow');
    expect(missingReq.ok).toBe(false);
    expect(missingReq.missingRequires).toEqual(['slash_and_burn']);

    // Free starter tech succeeds even at 0 cash / 0 RP
    const starter = researchHistoryTech(state, 'slash_and_burn');
    expect(starter.ok).toBe(true);

    // Duplicate fails
    const dup = researchHistoryTech(state, 'slash_and_burn');
    expect(dup.ok).toBe(false);

    // Insufficient wealth fails
    const noCash = researchHistoryTech(state, 'domestication_and_plow');
    expect(noCash.ok).toBe(false);

    // Enough cash, insufficient RP fails
    state.company.cash = 1000;
    const noRp = researchHistoryTech(state, 'domestication_and_plow');
    expect(noRp.ok).toBe(false);

    // Enough cash & RP succeeds
    state.history10k.researchPoints = 5;
    const ok = researchHistoryTech(state, 'domestication_and_plow');
    expect(ok.ok).toBe(true);
    expect(state.company.cash).toBe(500);
    expect(state.history10k.researchPoints).toBe(0);
  });
});
