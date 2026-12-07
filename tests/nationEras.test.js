/**
 * Track B tests: 6-Era Stone-Age-to-Modern Tech Tree & Nation Progression.
 */
import { test, expect, describe } from 'bun:test';
import {
  NATION_ERAS,
  NATION_ERA_BY_ID,
  NATION_TECH_TREE,
  NATION_TECH_BY_ID,
  NATION_RESEARCH_YIELDS,
  TRANSPORT_TECH_GATE,
} from '../js/config/nationEras.js';
import {
  isNationMode,
  initNationProgress,
  isNationTechUnlocked,
  getCurrentNationEra,
  canUnlockNationTech,
  startNationResearch,
  computeDailyNationRp,
  tickNationResearchDaily,
  isTransportUnlocked,
  isNationBuildingUnlocked,
} from '../js/simulation/nationProgress.js';

function makeState(opts = {}) {
  return {
    cityBuildings: opts.cityBuildings ?? [],
    ...(opts.nation ? { nation: opts.nation } : {}),
  };
}

describe('nationEras static config catalog', () => {
  test('defines 6 ordered eras from stone_age to information_age with all required fields', () => {
    const expectedIds = [
      'stone_age',
      'bronze_iron',
      'coal_steam',
      'oil_electric',
      'modern_industrial',
      'information_age',
    ];
    expect(NATION_ERAS.length).toBe(6);
    expect(NATION_ERAS.map((e) => e.id)).toEqual(expectedIds);

    NATION_ERAS.forEach((era, idx) => {
      expect(era.index).toBe(idx);
      expect(typeof era.name).toBe('string');
      expect(typeof era.shortName).toBe('string');
      expect(typeof era.facility).toBe('string');
      expect(typeof era.desc).toBe('string');
      expect(typeof era.color).toBe('string');
      expect(NATION_ERA_BY_ID[era.id]).toBe(era);
    });
  });

  test('defines 18 ordered technologies (3 per era) with valid prerequisites and required fields', () => {
    expect(NATION_TECH_TREE.length).toBe(18);
    expect(Object.keys(NATION_TECH_BY_ID).length).toBe(18);

    const countByEra = Object.fromEntries(NATION_ERAS.map((e) => [e.id, 0]));
    for (const tech of NATION_TECH_TREE) {
      expect(typeof tech.id).toBe('string');
      expect(typeof tech.name).toBe('string');
      expect(NATION_ERA_BY_ID[tech.era]).toBeTruthy();
      expect(typeof tech.cost).toBe('number');
      expect(tech.cost > 0).toBe(true);
      expect(Array.isArray(tech.requires)).toBe(true);
      expect(Array.isArray(tech.unlocksBuildings)).toBe(true);
      expect(Array.isArray(tech.unlocksTransport)).toBe(true);
      expect(Array.isArray(tech.unlocksMaterials)).toBe(true);
      expect(typeof tech.desc).toBe('string');
      expect(typeof tech.effects).toBe('object');
      expect(NATION_TECH_BY_ID[tech.id]).toBe(tech);
      countByEra[tech.era] += 1;

      const techEraIdx = NATION_ERA_BY_ID[tech.era].index;
      for (const reqId of tech.requires) {
        const req = NATION_TECH_BY_ID[reqId];
        expect(req).toBeTruthy();
        expect(NATION_ERA_BY_ID[req.era].index <= techEraIdx).toBe(true);
      }
    }

    for (const era of NATION_ERAS) {
      expect(countByEra[era.id]).toBe(3);
    }
  });

  test('defines NATION_RESEARCH_YIELDS for all 7 research buildings', () => {
    expect(NATION_RESEARCH_YIELDS).toEqual({
      elder_hut: 2,
      scribe_hall: 4,
      school: 5,
      tech_college: 8,
      university: 12,
      research_lab: 18,
      tech_campus: 28,
    });
  });

  test('defines TRANSPORT_TECH_GATE for all 12 transport keys aligned with NATION_TECH_TREE', () => {
    const expectedKeys = [
      'dirt_road',
      'stone_road',
      'paved_road',
      'highway',
      'wooden_bridge',
      'steel_bridge',
      'raft_dock',
      'steam_rail',
      'diesel_rail',
      'electric_rail',
      'maglev_rail',
      'airport',
    ];
    expect(Object.keys(TRANSPORT_TECH_GATE).sort()).toEqual(expectedKeys.slice().sort());
    expect(TRANSPORT_TECH_GATE.dirt_road).toBeNull();

    for (const [transportKey, techId] of Object.entries(TRANSPORT_TECH_GATE)) {
      if (techId === null) continue;
      const tech = NATION_TECH_BY_ID[techId];
      expect(tech).toBeTruthy();
      expect(tech.unlocksTransport.includes(transportKey)).toBe(true);
    }
  });
});

describe('nationProgress initialization and prerequisite validation', () => {
  test('initNationProgress sets Stone Age starter state and foraging_stone unlocked', () => {
    const state = makeState();
    expect(isNationMode(state)).toBe(false);

    const nation = initNationProgress(state);
    expect(isNationMode(state)).toBe(true);
    expect(nation).toEqual({
      enabled: true,
      era: 'stone_age',
      unlocked: ['foraging_stone'],
      activeTechId: null,
      rp: 0,
      rpPerDay: 0,
      totalRp: 0,
    });
    expect(getCurrentNationEra(state).id).toBe('stone_age');
    expect(isNationTechUnlocked(state, 'foraging_stone')).toBe(true);
    expect(isNationTechUnlocked(state, 'carpentry_timber')).toBe(false);
  });

  test('enforces prerequisites in canUnlockNationTech and startNationResearch', () => {
    const state = makeState();
    initNationProgress(state);

    // Starter already unlocked -> cannot re-unlock
    expect(canUnlockNationTech(state, 'foraging_stone')).toBe(false);
    expect(startNationResearch(state, 'foraging_stone').ok).toBe(false);

    // Future tech without prereqs -> rejected
    expect(canUnlockNationTech(state, 'steam_locomotion')).toBe(false);
    const badRes = startNationResearch(state, 'steam_locomotion');
    expect(badRes.ok).toBe(false);
    expect(state.nation.activeTechId).toBeNull();

    // Unknown tech -> rejected
    expect(canUnlockNationTech(state, 'nonexistent_tech')).toBe(false);
    expect(startNationResearch(state, 'nonexistent_tech').ok).toBe(false);

    // Valid next tech -> accepted
    expect(canUnlockNationTech(state, 'carpentry_timber')).toBe(true);
    const okRes = startNationResearch(state, 'carpentry_timber');
    expect(okRes.ok).toBe(true);
    expect(okRes.activeTechId).toBe('carpentry_timber');
    expect(state.nation.activeTechId).toBe('carpentry_timber');

    // Clearing active research with null
    const clearRes = startNationResearch(state, null);
    expect(clearRes.ok).toBe(true);
    expect(state.nation.activeTechId).toBeNull();
  });
});

describe('daily RP computation and research building yields', () => {
  test('provides baseline 1 RP/day Stone Age campfire and sums completed stage === 3 or undefined buildings', () => {
    const state = makeState();
    initNationProgress(state);

    // No buildings -> baseline 1 RP/day so player never soft-locks
    expect(computeDailyNationRp(state)).toBe(1);

    // Completed buildings (stage 3 and stage undefined) count; stage 1 & 2 do not
    state.cityBuildings = [
      { id: 1, buildingId: 'elder_hut', stage: 3 },        // +2
      { id: 2, buildingId: 'scribe_hall' },                 // stage undefined -> +4
      { id: 3, buildingId: 'school', stage: 2 },            // incomplete -> 0
      { id: 4, buildingId: 'university', stage: 1 },        // incomplete -> 0
      { id: 5, buildingId: 'cottage', stage: 3 },           // non-research -> 0
    ];
    expect(computeDailyNationRp(state)).toBe(1 + 2 + 4);

    // All 7 research buildings completed
    state.cityBuildings = [
      { id: 1, buildingId: 'elder_hut', stage: 3 },    // +2
      { id: 2, buildingId: 'scribe_hall', stage: 3 },  // +4
      { id: 3, buildingId: 'school', stage: 3 },       // +5
      { id: 4, buildingId: 'tech_college', stage: 3 }, // +8
      { id: 5, buildingId: 'university', stage: 3 },   // +12
      { id: 6, buildingId: 'research_lab', stage: 3 }, // +18
      { id: 7, buildingId: 'tech_campus', stage: 3 },  // +28
    ];
    expect(computeDailyNationRp(state)).toBe(1 + 2 + 4 + 5 + 8 + 12 + 18 + 28);
  });
});

describe('full Stone Age -> Information Age progression', () => {
  test('advances through all 18 technologies and all 6 eras deterministically', () => {
    const state = makeState({
      cityBuildings: [
        { id: 1, buildingId: 'elder_hut', stage: 3 },
        { id: 2, buildingId: 'scribe_hall', stage: 3 },
        { id: 3, buildingId: 'school', stage: 3 },
        { id: 4, buildingId: 'tech_college', stage: 3 },
        { id: 5, buildingId: 'university', stage: 3 },
        { id: 6, buildingId: 'research_lab', stage: 3 },
        { id: 7, buildingId: 'tech_campus', stage: 3 },
      ],
    });
    initNationProgress(state);

    const seenNewEras = ['stone_age'];
    const remainingTechs = NATION_TECH_TREE.filter((t) => t.id !== 'foraging_stone');

    for (const tech of remainingTechs) {
      const start = startNationResearch(state, tech.id);
      expect(start.ok).toBe(true);

      let unlocked = null;
      let guard = 0;
      while (!unlocked && guard < 100) {
        guard += 1;
        const res = tickNationResearchDaily(state);
        expect(res.rpPerDay).toBe(78);
        if (res.newEra) {
          seenNewEras.push(res.newEra);
        }
        if (res.unlockedTech) {
          unlocked = res.unlockedTech;
        }
      }

      expect(unlocked).toBeTruthy();
      expect(unlocked.id).toBe(tech.id);
      expect(isNationTechUnlocked(state, tech.id)).toBe(true);
      expect(state.nation.activeTechId).toBeNull();
    }

    expect(state.nation.unlocked.length).toBe(18);
    expect(state.nation.era).toBe('information_age');
    expect(getCurrentNationEra(state).id).toBe('information_age');
    expect(getCurrentNationEra(state).index).toBe(5);
    expect(seenNewEras).toEqual([
      'stone_age',
      'bronze_iron',
      'coal_steam',
      'oil_electric',
      'modern_industrial',
      'information_age',
    ]);
    expect(state.nation.totalRp > 0).toBe(true);
  });
});

describe('transport and building gating vs classic-mode passthrough', () => {
  test('gates transport and buildings in Nation Mode until their tech is unlocked', () => {
    const state = makeState({
      cityBuildings: [{ id: 1, buildingId: 'tech_campus', stage: 3 }], // 1 + 28 = 29 RP/day
    });
    initNationProgress(state);

    // Stone Age starter transport & buildings are unlocked immediately
    expect(isTransportUnlocked(state, 'dirt_road')).toBe(true);
    expect(isNationBuildingUnlocked(state, 'elder_hut')).toBe(true);
    expect(isNationBuildingUnlocked(state, 'cottage')).toBe(true);

    // Later-era transport & buildings are locked initially
    expect(isTransportUnlocked(state, 'wooden_bridge')).toBe(false);
    expect(isTransportUnlocked(state, 'steam_rail')).toBe(false);
    expect(isTransportUnlocked(state, 'airport')).toBe(false);
    expect(isTransportUnlocked(state, 'maglev_rail')).toBe(false);
    expect(isNationBuildingUnlocked(state, 'warehouse')).toBe(false);
    expect(isNationBuildingUnlocked(state, 'steel_mill')).toBe(false);
    expect(isNationBuildingUnlocked(state, 'tech_campus')).toBe(false);

    // Research carpentry_timber (cost 20, 29 RP/day -> completes in 1 day)
    expect(startNationResearch(state, 'carpentry_timber').ok).toBe(true);
    const day1 = tickNationResearchDaily(state);
    expect(day1.unlockedTech.id).toBe('carpentry_timber');
    expect(day1.newEra).toBeNull();

    // Now wooden_bridge and warehouse are unlocked, while steam_rail remains locked
    expect(isTransportUnlocked(state, 'wooden_bridge')).toBe(true);
    expect(isNationBuildingUnlocked(state, 'warehouse')).toBe(true);
    expect(isTransportUnlocked(state, 'steam_rail')).toBe(false);

    // Unknown / ungated transport or building defaults to allowed
    expect(isTransportUnlocked(state, 'custom_ungated_mode')).toBe(true);
    expect(isNationBuildingUnlocked(state, 'custom_ungated_building')).toBe(true);
  });

  test('classic mode (nation disabled or absent) passes through all transport and buildings as unlocked', () => {
    const classicAbsent = makeState();
    const classicDisabled = makeState({ nation: { enabled: false, era: 'stone_age', unlocked: [] } });

    for (const s of [classicAbsent, classicDisabled]) {
      expect(isNationMode(s)).toBe(false);
      expect(computeDailyNationRp(s)).toBe(0);
      expect(tickNationResearchDaily(s)).toEqual({
        unlockedTech: null,
        newEra: null,
        rpPerDay: 0,
      });

      for (const transportKey of Object.keys(TRANSPORT_TECH_GATE)) {
        expect(isTransportUnlocked(s, transportKey)).toBe(true);
      }
      for (const tech of NATION_TECH_TREE) {
        for (const bId of tech.unlocksBuildings) {
          expect(isNationBuildingUnlocked(s, bId)).toBe(true);
        }
      }
    }
  });
});
