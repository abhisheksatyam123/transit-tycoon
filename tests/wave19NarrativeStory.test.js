/**
 * Wave 19B Narrative, Story & Progression tests (Developer Agent C):
 *  1. tickRepublicDispatches crisis/milestone thresholds + cooldown deduplication + Classic Mode non-mutation
 *  2. All 6 TECH_AGES broadsheet metadata (masthead, headline, narrative, worldShift)
 *  3. 4 new authored scenarios in SCENARIOS with valid metadata
 *  4. Era-gated CITY_EVENT_CATALOG preventing Age IV+ International Tech Expo in Age I
 *  5. Five-Year Plan Directives carrying directiveCode, briefing, and completionHeadline
 *  6. Mode-aware gettingStartedSteps & era-aware town milestone headlines
 */
import { describe, test, expect } from 'bun:test';
import {
  tickRepublicDispatches,
  emitFoundingDispatch,
  DISPATCH_COOLDOWNS,
} from '../js/simulation/republicDispatches.js';
import { NEWS_CATEGORIES, NEWS_CATEGORY_IDS, newsCategoryOf } from '../js/simulation/news.js';
import { TECH_AGES } from '../js/config/techTree.js';
import { SCENARIOS, SCENARIO_IDS } from '../js/simulation/scenarios/index.js';
import {
  CITY_EVENT_CATALOG,
  PERIOD_CITY_EVENTS,
  getEligibleCityEvents,
  tickCityEvents,
} from '../js/simulation/cityEvents.js';
import { REPUBLIC_FIVE_YEAR_GOALS, randomGoalSnapshot } from '../js/simulation/randomGoals.js';
import { rollTownStats } from '../js/simulation/townGrowth.js';
import { gettingStartedSteps } from '../js/ui/windows/gettingStarted.js';
import { effectiveKeys } from '../js/ui/hotkeys.js';

function makeRepublicState(overrides = {}) {
  return {
    tick: 100,
    dayCounter: 10,
    seed: 1960,
    date: { year: 1960, month: 9, day: 15 },
    settings: { republicMode: true, techDrivenAges: true },
    news: [],
    cityBuildings: [],
    towns: [],
    ...overrides,
  };
}

describe('Wave 19B: Republic Crisis & State Dispatch Engine', () => {
  test('registers republic (State Dispatches) in NEWS_CATEGORIES', () => {
    expect(NEWS_CATEGORY_IDS).toContain('republic');
    const entry = NEWS_CATEGORIES.find((c) => c.id === 'republic');
    expect(entry).toBeDefined();
    expect(entry.label).toBe('State Dispatches');
  });

  test('Classic Mode is completely untouched (zero mutation, zero dispatches)', () => {
    const state = {
      tick: 50,
      dayCounter: 5,
      date: { year: 1950, month: 9, day: 15 },
      settings: { republicMode: false },
      news: [],
      citizenNeeds: { winter: true, heatingRatio: 0.1, productivityFactor: 0.5 },
      stateBudget: { hardDebt: 40000, bankruptMonths: 2 },
      customs: { queue: { throttledUnits: 50 } },
    };
    const before = JSON.stringify(state);
    expect(emitFoundingDispatch(state)).toBeNull();
    expect(tickRepublicDispatches(state)).toEqual([]);
    expect(state.republicDispatches).toBeUndefined();
    expect(JSON.stringify(state)).toBe(before);
  });

  test('fires frost warning, winter crisis, hard-currency crunch, customs gridlock, and insolvency warning with cooldown deduplication', () => {
    const state = makeRepublicState({
      date: { year: 1960, month: 9, day: 15 },
      citizenNeeds: { winter: false, heatingRatio: 0.65, productivityFactor: 0.65 },
      stateBudget: { hardDebt: 30000, bankruptMonths: 2 },
      customs: { hardCurrency: 500, queue: { throttledUnits: 42 } },
      cityBuildings: [{ id: 1, buildingId: 'cottage', category: 'residential', stage: 3, originX: 12, originY: 14, heated: false }],
    });

    // Founding dispatch fires once and deduplicates
    const founding = emitFoundingDispatch(state);
    expect(founding).not.toBeNull();
    expect(newsCategoryOf(founding)).toBe('republic');
    expect(emitFoundingDispatch(state)).toBeNull();

    // First tick in October: frost warning, hard-currency crunch, customs gridlock, insolvency, productivity slump
    const fired1 = tickRepublicDispatches(state);
    const ids1 = fired1.map((d) => d.id);
    expect(ids1).toContain('frost_readiness_warning');
    expect(ids1).toContain('hard_currency_crunch');
    expect(ids1).toContain('customs_border_gridlock');
    expect(ids1).toContain('state_insolvency_warning');
    expect(ids1).toContain('productivity_slump');

    // Immediate re-tick on next day must be deduplicated by cooldowns
    state.date = { year: 1960, month: 9, day: 16 };
    const firedDup = tickRepublicDispatches(state);
    expect(firedDup).toEqual([]);

    // Winter Heating Crisis fires when winter hits with heatingRatio < 0.5
    state.date = { year: 1960, month: 11, day: 10 };
    state.citizenNeeds = { winter: true, heatingRatio: 0.3, productivityFactor: 0.92 };
    const firedWinter = tickRepublicDispatches(state);
    const idsWinter = firedWinter.map((d) => d.id);
    expect(idsWinter).toContain('winter_heating_crisis');
    expect(idsWinter).toContain('civic_pride_surge');

    // Re-tick within cooldown does NOT re-fire winter crisis
    state.date = { year: 1960, month: 11, day: 20 };
    expect(tickRepublicDispatches(state).map((d) => d.id)).not.toContain('winter_heating_crisis');

    // Advance past winter_heating_crisis cooldown -> may fire again
    state.date = { year: 1961, month: 1, day: 10 }; // > 45 days later
    expect(DISPATCH_COOLDOWNS.winter_heating_crisis).toBeGreaterThan(0);
    expect(tickRepublicDispatches(state).map((d) => d.id)).toContain('winter_heating_crisis');
  });

  test('fires hard-currency crunch on low hardCurrency with Western imports and celebrates First Winter Survived in April', () => {
    const state = makeRepublicState({
      date: { year: 1961, month: 0, day: 10 },
      citizenNeeds: { winter: true, heatingRatio: 0.95 },
      customs: { hardCurrency: 1200, monthImportHard: 800 },
      cityBuildings: [{ id: 1, buildingId: 'cottage', category: 'residential', stage: 3 }],
    });
    const w = tickRepublicDispatches(state);
    expect(w.map((d) => d.id)).toContain('hard_currency_crunch');

    // Spring thaw (month === 3) after surviving winter with >= 0.85 heating
    state.date = { year: 1961, month: 3, day: 2 };
    state.citizenNeeds = { winter: false, heatingRatio: 0.95 };
    const spring = tickRepublicDispatches(state);
    expect(spring.map((d) => d.id)).toContain('first_winter_survived');
  });
});

describe('Wave 19B: Era I–VI Broadsheet Metadata', () => {
  test('all 6 TECH_AGES define masthead, headline, narrative, and worldShift', () => {
    expect(TECH_AGES.length).toBe(6);
    for (const age of TECH_AGES) {
      expect(typeof age.masthead).toBe('string');
      expect(age.masthead.length).toBeGreaterThan(10);
      expect(typeof age.headline).toBe('string');
      expect(age.headline.length).toBeGreaterThan(10);
      expect(typeof age.narrative).toBe('string');
      expect(age.narrative.length).toBeGreaterThan(20);
      expect(typeof age.worldShift).toBe('string');
      expect(age.worldShift.length).toBeGreaterThan(15);
    }
  });
});

describe('Wave 19B: Authored Narrative Scenarios', () => {
  test('registers all 4 authored narrative scenarios with valid metadata', () => {
    const expectedIds = ['iron_valley_1960', 'krasny_frostline', 'delta_free_port', 'frontier_dawn'];
    for (const id of expectedIds) {
      expect(SCENARIO_IDS).toContain(id);
      const sc = SCENARIOS.find((s) => s.id === id);
      expect(sc).toBeDefined();
      expect(sc.group).toBe('Story Scenarios');
      expect(typeof sc.name).toBe('string');
      expect(sc.name.length).toBeGreaterThan(3);
      expect(typeof sc.tagline).toBe('string');
      expect(sc.tagline.length).toBeGreaterThan(5);
      expect(typeof sc.description).toBe('string');
      expect(sc.description.length).toBeGreaterThan(30);
      expect(sc.defaults && typeof sc.defaults === 'object').toBe(true);
    }
  });
});

describe('Wave 19B: Era-Gated City Events', () => {
  test('gates International Tech Expo to Age IV+ (index >= 3) and prevents it in Age I', () => {
    expect(CITY_EVENT_CATALOG.length).toBe(5);
    expect(PERIOD_CITY_EVENTS.length).toBeGreaterThan(0);

    const techExpo = CITY_EVENT_CATALOG.find((e) => e.id === 'tech_expo');
    expect(techExpo).toBeDefined();
    expect(techExpo.minAgeIndex).toBe(3);

    const age1State = {
      tick: 0,
      seed: 42,
      date: { year: 1960, month: 5, day: 1 },
      settings: { cityEvents: true, techDrivenAges: true, republicMode: true },
      research: { unlocked: [] },
    };
    const eligibleAge1 = getEligibleCityEvents(age1State);
    expect(eligibleAge1.some((e) => e.id === 'tech_expo')).toBe(false);
    expect(eligibleAge1.some((e) => e.id === 'steam_fair')).toBe(true);

    // Unlocking a Tier 3 tech reaches Age IV (index 3), unlocking tech_expo
    const age4State = {
      ...age1State,
      research: { unlocked: ['semiconductors'] },
    };
    const eligibleAge4 = getEligibleCityEvents(age4State);
    expect(eligibleAge4.some((e) => e.id === 'tech_expo')).toBe(true);
    expect(eligibleAge4.some((e) => e.id === 'steam_fair')).toBe(false);

    // Classic Mode (no techDrivenAges / republicMode) preserves original 5-event catalog behavior
    const classicState = {
      tick: 0,
      seed: 42,
      date: { year: 1950, month: 5, day: 1 },
      settings: { cityEvents: true },
    };
    const eligibleClassic = getEligibleCityEvents(classicState);
    expect(eligibleClassic.every((e) => CITY_EVENT_CATALOG.some((c) => c.id === e.id))).toBe(true);
    expect(eligibleClassic.some((e) => e.id === 'tech_expo')).toBe(true);

    // Running tickCityEvents across many months in Age I never rolls tech_expo
    const simState = {
      tick: 0,
      seed: 7,
      date: { year: 1960, month: 4, day: 1 },
      settings: { cityEvents: true, techDrivenAges: true },
      research: { unlocked: [] },
      news: [],
    };
    for (let m = 1; m <= 36; m++) {
      simState.tick = m * 720;
      const ev = tickCityEvents(simState);
      if (ev) expect(ev.id).not.toBe('tech_expo');
    }
  });
});

describe('Wave 19B: Five-Year Plan Directives & Mode-Aware Onboarding', () => {
  test('all REPUBLIC_FIVE_YEAR_GOALS carry directiveCode, briefing, and completionHeadline', () => {
    expect(REPUBLIC_FIVE_YEAR_GOALS.length).toBeGreaterThanOrEqual(8);
    for (const g of REPUBLIC_FIVE_YEAR_GOALS) {
      expect(typeof g.directiveCode).toBe('string');
      expect(g.directiveCode).toMatch(/^FYP-\d{2}$/);
      expect(typeof g.briefing).toBe('string');
      expect(g.briefing.length).toBeGreaterThan(20);
      expect(typeof g.completionHeadline).toBe('string');
      expect(g.completionHeadline.length).toBeGreaterThan(15);
    }

    const repState = makeRepublicState({ company: { cargoDelivered: {} } });
    const snap = randomGoalSnapshot({ state: repState });
    expect(snap.goals[0].directiveCode).toBe('FYP-01');
    expect(typeof snap.goals[0].briefing).toBe('string');
  });

  test('gettingStartedSteps branches on republicMode and nationMode while preserving Classic default', () => {
    const hk = effectiveKeys({});
    const classic = gettingStartedSteps(hk);
    const republic = gettingStartedSteps(hk, { settings: { republicMode: true } });
    const nation = gettingStartedSteps(hk, { nation: { enabled: true } });

    expect(classic[0].id).toBe('industries');
    expect(republic[0].id).toBe('rep_customs');
    expect(nation[0].id).toBe('nation_hub');
  });

  test('rollTownStats emits era-aware milestone in Republic Mode and exact Classic text in Classic Mode', () => {
    const makeTownState = (republicMode) => ({
      tick: 10,
      date: { year: 1960, month: 2, day: 1 },
      settings: republicMode ? { republicMode: true } : {},
      map: { width: 4, height: 4, tiles: Array.from({ length: 16 }, () => ({ terrain: 'grass', building: { type: 'house', level: 2, variant: 0 } })) },
      cityBuildings: [{ id: 1, stage: 3, pop: 600, originX: 1, originY: 1 }],
      towns: [{ id: 1, name: 'Krasnograd', x: 1, y: 1, population: 400, houses: [], passengersThisMonth: 0, mailThisMonth: 0, transportedThisMonth: 0, goodsThisMonth: 0, deliveredPassThisMonth: 0 }],
      news: [],
    });

    const classic = makeTownState(false);
    rollTownStats(classic, classic.towns[0]);
    expect(classic.news[0].text).toBe('Krasnograd has grown to a population of 600!');

    const rep = makeTownState(true);
    rollTownStats(rep, rep.towns[0]);
    expect(rep.news[0].text).toContain('Krasnograd');
    expect(rep.news[0].text).toContain('600');
    expect(rep.news[0].text).not.toBe('Krasnograd has grown to a population of 600!');
    expect(newsCategoryOf(rep.news[0])).toBe('republic');
  });
});
