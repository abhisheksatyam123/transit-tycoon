/**
 * Wave 8 Track A tests: Tech-Driven Ages Core Simulation, Town Evolution,
 * Five-Year Plan Goals & Vehicle Lifecycle Fixes.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { setSetting } from '../js/simulation/settings.js';
import { unlockTech, getCurrentTechAge } from '../js/simulation/techTree.js';
import {
  ERA_HOUSES,
  eraCandidates,
  pickEraHouse,
  eraCandidatesForState,
  pickEraHouseForState,
} from '../js/simulation/buildingEras.js';
import { placeHouse } from '../js/simulation/towns.js';
import { placeLargeHouse } from '../js/simulation/largeHouses.js';
import { vehiclesYearly } from '../js/simulation/vehicleLife.js';
import { updateDaily as updateEnginePreviewDaily } from '../js/simulation/enginePreview.js';
import { isBuildingUnlocked } from '../js/simulation/cityServices.js';
import {
  buildRoundaboutSized,
  buildCloverleafInterchange,
} from '../js/simulation/trafficPrefabs.js';
import {
  RANDOM_GOALS,
  REPUBLIC_FIVE_YEAR_GOALS,
  getGoals,
  evaluateRandomGoals,
  randomGoalSnapshot,
} from '../js/simulation/randomGoals.js';
import { newVehicleReliability } from '../js/simulation/vehicles.js';
import {
  vehicleDaily,
  obsoleteYear,
  RELIABILITY_SCALE,
  RELIABILITY_LOSS_PER_DAY,
} from '../js/simulation/loco/vehicle.js';

function clearArea(map, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = map.tiles[y * map.width + x];
      if (!t) continue;
      t.terrain = 'grass';
      t.height = 1;
      t.building = null;
      t.road = 0;
      t.rail = 0;
      t.object = null;
      t.owner = null;
    }
  }
}

function makeRng(fixedInt = 0) {
  return {
    int: (a, b) => Math.max(a, Math.min(b, fixedInt)),
    next: () => 0.01,
    chance: () => true,
    range: (a) => a,
  };
}

describe('Wave 8A: Town building evolution wired to Tech Age', () => {
  test('1950 Age IV allows modern houses; 2050 Age I restricts to Age I houses', () => {
    const state1950Age4 = { date: { year: 1950 }, settings: { techDrivenAges: true, buildingEras: true } };
    expect(unlockTech(state1950Age4, 'semiconductors', { free: true }).ok).toBe(true);
    expect(getCurrentTechAge(state1950Age4).index).toBe(3);

    const candsAge4 = eraCandidatesForState(state1950Age4, 4);
    const idsAge4 = candsAge4.map((h) => h.id);
    // Modern level-4 houses (min 1963..1975) are allowed in 1950 Age IV
    expect(idsAge4).toContain(4); // Large office block (min 1975)
    expect(idsAge4).toContain(30); // Shops and offices 3 (min 1973)
    expect(idsAge4).not.toContain(19); // Office block 3 (min 1985 -> Age V)

    // In 2050 Age I (0 techs), only Age I houses (min < 1930) are allowed
    const state2050Age1 = { date: { year: 2050 }, settings: { techDrivenAges: true, buildingEras: true } };
    expect(getCurrentTechAge(state2050Age1).index).toBe(0);
    const candsAge1 = eraCandidatesForState(state2050Age1, 4);
    expect(candsAge1.length).toBeGreaterThan(0);
    for (const h of candsAge1) {
      expect(h.min).toBeLessThan(1930);
    }

    // pickEraHouseForState picks from Tech Age candidates and falls back cleanly in Classic Mode
    const picked = pickEraHouseForState(state2050Age1, makeRng(0), 4);
    expect(candsAge1.map((h) => h.id)).toContain(picked);

    const classic1950 = { date: { year: 1950 } };
    expect(eraCandidatesForState(classic1950, 3)).toEqual(eraCandidates(3, 1950));
    expect(pickEraHouseForState(classic1950, makeRng(0), 3)).toBe(pickEraHouse(makeRng(0), 3, 1950));
  });

  test('placeHouse uses Tech Age when buildingEras + techDrivenAges are enabled', () => {
    const g = flatGame(801);
    const s = g.state;
    s.date.year = 2050;
    setSetting(s, 'buildingEras', true);
    setSetting(s, 'techDrivenAges', true);
    const town = s.towns[0];
    clearArea(s.map, 10, 10, 10, 10);
    const ok = placeHouse(s, makeRng(0), town, 10, 10, 4);
    expect(ok).toBe(true);
    const houseId = s.map.tiles[10 * s.map.width + 10].building.houseId;
    const spec = ERA_HOUSES.find((h) => h.id === houseId);
    expect(spec).toBeDefined();
    expect(spec.min).toBeLessThan(1930);
  });

  test('largeHouses gates LARGE_GROUPS by Tech Age index under techDrivenAges', () => {
    // 2050 Age I: only minYear <= 1930 (id 20) should be placed
    const g1 = flatGame(802);
    const s1 = g1.state;
    s1.date.year = 2050;
    setSetting(s1, 'largeHouses', true);
    setSetting(s1, 'techDrivenAges', true);
    const town1 = s1.towns[0];
    clearArea(s1.map, town1.x + 1, town1.y + 1, town1.x + 3, town1.y + 3);
    const placed1 = placeLargeHouse(s1, makeRng(99), town1, town1.x + 2, town1.y + 2, 3, 2050);
    expect(placed1).toBe(true);
    const b1 = s1.map.tiles[(town1.y + 2) * s1.map.width + (town1.x + 2)].building;
    expect(b1.lgId).toBe(20);

    // 1950 Age IV: minYear <= 1985 (id 40, minYear 1983) is available in 1950
    const g2 = flatGame(803);
    const s2 = g2.state;
    s2.date.year = 1950;
    setSetting(s2, 'largeHouses', true);
    setSetting(s2, 'techDrivenAges', true);
    unlockTech(s2, 'semiconductors', { free: true });
    const town2 = s2.towns[0];
    clearArea(s2.map, town2.x + 1, town2.y + 1, town2.x + 3, town2.y + 3);
    // rng.int returns last candidate (id 40 is the last temperate group)
    const placed2 = placeLargeHouse(s2, makeRng(99), town2, town2.x + 2, town2.y + 2, 4, 1950);
    expect(placed2).toBe(true);
    const b2 = s2.map.tiles[(town2.y + 2) * s2.map.width + (town2.x + 2)].building;
    expect(b2.lgId).toBe(40);
  });
});

describe('Wave 8A: Calendar-year vehicle news & enginePreview suppression', () => {
  test('vehiclesYearly suppresses calendar-year vehicle news under techDrivenAges', () => {
    const g = flatGame(804);
    const s = g.state;
    setSetting(s, 'techDrivenAges', true);
    const thunder = MODEL_BY_ID.eng_thunder;
    expect(thunder).toBeDefined();

    s.news = [];
    vehiclesYearly(g.ctx, thunder.introYear);
    const newVehNews = s.news.filter((n) => n.cat === 'newVehicle');
    expect(newVehNews.length).toBe(0);
  });

  test('vehiclesYearly guards locked models under techTreeGating alone', () => {
    const g = flatGame(805);
    const s = g.state;
    setSetting(s, 'techTreeGating', true);
    const thunder = MODEL_BY_ID.eng_thunder;

    // Before industrial_metallurgy: eng_thunder news suppressed
    s.news = [];
    vehiclesYearly(g.ctx, thunder.introYear);
    expect(s.news.some((n) => n.text.includes(thunder.name))).toBe(false);

    // After industrial_metallurgy: eng_thunder news fires
    unlockTech(s, 'industrial_metallurgy', { free: true });
    s.news = [];
    vehiclesYearly(g.ctx, thunder.introYear);
    expect(s.news.some((n) => n.text.includes(thunder.name))).toBe(true);
  });

  test('enginePreview.updateDaily suppresses calendar-year previews under techDrivenAges', () => {
    const g = flatGame(806);
    const s = g.state;
    setSetting(s, 'enginePreview', true);
    setSetting(s, 'techDrivenAges', true);
    const thunder = MODEL_BY_ID.eng_thunder;
    s.date.year = thunder.introYear;
    s.news = [];

    updateEnginePreviewDaily(g);
    expect(s.enginePreview).toBeUndefined();
    expect(s.news.filter((n) => n.cat === 'newVehicle').length).toBe(0);
  });

  test('enginePreview.updateDaily skips tech-locked models under techTreeGating alone', () => {
    const g = flatGame(807);
    const s = g.state;
    setSetting(s, 'enginePreview', true);
    setSetting(s, 'techTreeGating', true);
    const thunder = MODEL_BY_ID.eng_thunder;
    s.date.year = thunder.introYear - 1;
    updateEnginePreviewDaily(g);

    s.date.year = thunder.introYear;
    s.news = [];
    updateEnginePreviewDaily(g);
    expect(s.enginePreview.models[thunder.id]).toBeUndefined();
    expect(s.news.some((n) => n.text.includes(thunder.name))).toBe(false);
  });
});

describe('Wave 8A: Building & road prefab gating under standalone techDrivenAges', () => {
  test('isBuildingUnlocked enforces tech requirements under standalone techDrivenAges', () => {
    const s = { date: { year: 1950 }, settings: { techDrivenAges: true, techTreeGating: false } };
    expect(isBuildingUnlocked(s, 'steel_mill')).toBe(false);
    expect(isBuildingUnlocked(s, 'school')).toBe(true); // starter building

    unlockTech(s, 'industrial_metallurgy', { free: true });
    expect(isBuildingUnlocked(s, 'steel_mill')).toBe(true);
  });

  test('trafficPrefabs gates roundaboutGrand and cloverleaf under standalone techDrivenAges', () => {
    const g = flatGame(808);
    const s = g.state;
    s.company.money = 5_000_000;
    setSetting(s, 'techDrivenAges', true);
    setSetting(s, 'techTreeGating', false);

    clearArea(s.map, 8, 8, 48, 22);
    // Mini (2x2) and standard (3x3) roundabouts remain unlocked
    expect(buildRoundaboutSized(s, s.company, 10, 10, 2).ok).toBe(true);
    expect(buildRoundaboutSized(s, s.company, 18, 10, 3).ok).toBe(true);

    // Grand roundabout (5x5) requires Urban Planning
    const rGrandBlocked = buildRoundaboutSized(s, s.company, 28, 15, 5);
    expect(rGrandBlocked.ok).toBe(false);
    expect(rGrandBlocked.error).toBe('Requires Urban Planning research');

    // Cloverleaf requires Smart Traffic Control
    const rCloverBlocked = buildCloverleafInterchange(s, s.company, 42, 15);
    expect(rCloverBlocked.ok).toBe(false);
    expect(rCloverBlocked.error).toBe('Requires Smart Traffic Control research');

    // Unlock Urban Planning -> Grand roundabout succeeds, Cloverleaf still blocked
    unlockTech(s, 'urban_planning', { free: true });
    expect(buildRoundaboutSized(s, s.company, 28, 15, 5).ok).toBe(true);
    expect(buildCloverleafInterchange(s, s.company, 42, 15).ok).toBe(false);

    // Unlock Smart Traffic Control -> Cloverleaf succeeds
    unlockTech(s, 'smart_traffic_control', { free: true });
    expect(buildCloverleafInterchange(s, s.company, 42, 15).ok).toBe(true);
  });
});

describe('Wave 8A: Republic Five-Year Plan & Tech-Age Goals', () => {
  test('Classic Mode keeps RANDOM_GOALS; republicMode and techDrivenAges select REPUBLIC_FIVE_YEAR_GOALS', () => {
    const classic = flatGame(809).state;
    expect(getGoals(classic)).toBe(RANDOM_GOALS);

    const rep = flatGame(810).state;
    setSetting(rep, 'republicMode', true);
    expect(getGoals(rep)).toBe(REPUBLIC_FIVE_YEAR_GOALS);

    const techOnly = flatGame(811).state;
    setSetting(techOnly, 'techDrivenAges', true);
    expect(getGoals(techOnly)).toBe(REPUBLIC_FIVE_YEAR_GOALS);
  });

  test('REPUBLIC_FIVE_YEAR_GOALS progresses lazily from Age I through Age V', () => {
    const g = flatGame(812);
    const s = g.state;
    setSetting(s, 'techDrivenAges', true);

    expect(s.rgoals).toBeUndefined();
    const initial = randomGoalSnapshot(g.ctx);
    expect(initial.total).toBe(REPUBLIC_FIVE_YEAR_GOALS.length);
    expect(initial.completed).toBe(0);
    expect(initial.goals[0].id).toBe('rep_utilities');
    expect(initial.goals[0].active).toBe(true);

    const completed = [];
    g.ctx.emit = (ev, p) => { if (ev === 'goal') completed.push(p.id); };

    // 1. Establish Power & Water Utilities (ordered first in Wave 9A)
    s.cityBuildings = [
      { buildingId: 'coal_power_plant', stage: 3 },
      { buildingId: 'water_pump', stage: 3 },
    ];
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toEqual(['rep_utilities']);

    // 2. Build a completed School
    s.cityBuildings.push({ buildingId: 'school', stage: 3 });
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toEqual(['rep_utilities', 'rep_research']);

    // 3. Reach Age II (Tier 1 tech)
    unlockTech(s, 'industrial_metallurgy', { free: true });
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toEqual(['rep_utilities', 'rep_research', 'rep_age2']);

    // 4. Reach Age III (Tier 2 tech)
    unlockTech(s, 'bauxite_refining', { free: true });
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toContain('rep_age3');

    // 5. Reach Age IV (Tier 3 tech)
    unlockTech(s, 'semiconductors', { free: true });
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toContain('rep_age4');

    // 6. Achieve 500 t Industrial Steel/Goods Output
    s.company.cargoDelivered = { STEL: 300, GOOD: 220 };
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toContain('rep_industrial');

    // 7. Reach Age V (Tier 4 tech)
    unlockTech(s, 'automation_robotics', { free: true });
    evaluateRandomGoals(g.ctx);
    expect(s.rgoals.done).toContain('rep_age5');

    // 8. Reach Age VI (Tier 5 tech)
    unlockTech(s, 'neural_compute_grid', { free: true });
    evaluateRandomGoals(g.ctx);
    const fin = randomGoalSnapshot(g.ctx);
    expect(fin.completed).toBe(REPUBLIC_FIVE_YEAR_GOALS.length);
    expect(completed).toEqual(REPUBLIC_FIVE_YEAR_GOALS.map((x) => x.id));
  });
});

describe('Wave 8A: Vehicle reliability & obsolescence fixes under techDrivenAges', () => {
  test('newVehicleReliability does not penalize early-researched vehicles under techDrivenAges', () => {
    const maglev = MODEL_BY_ID.eng_maglev_lev1;
    expect(maglev).toBeDefined();
    expect(maglev.introYear).toBeGreaterThan(1950);

    const classicRel = newVehicleReliability(maglev, 1950, { settings: { techDrivenAges: false } });
    const techRel = newVehicleReliability(maglev, 1950, { settings: { techDrivenAges: true } });
    const expectedFull = (Math.round(maglev.reliability * 25600) + 255) / 25600;

    expect(techRel).toBeCloseTo(expectedFull, 6);
    expect(classicRel).toBeLessThan(techRel - 0.15);

    // End-to-end purchase check in 1950
    const g = flatGame(813);
    const s = g.state;
    s.date.year = 1950;
    s.company.money = 5_000_000;
    setSetting(s, 'techDrivenAges', true);
    unlockTech(s, 'automation_robotics', { free: true });
    expect(g.buildRail(10, 10, 15, 10, { trk: 3 }).ok).toBe(true);
    const dep = g.buildDepot(12, 11, 'rail', 1);
    expect(dep.ok).toBe(true);
    const buy = g.buyVehicle(dep.depotId, { modelId: 'eng_maglev_lev1', wagonModelId: 'wag_maglev_pass', wagons: 1 });
    expect(buy.ok).toBe(true);
    expect(buy.vehicle.reliability).toBeCloseTo(expectedFull, 6);
  });

  test('vehicleDaily skips calendar obsoleteYear accelerated reliability decay under techDrivenAges', () => {
    const bus = MODEL_BY_ID.bus_city;
    const obsYear = obsoleteYear(bus);
    expect(Number.isFinite(obsYear)).toBe(true);
    const testYear = obsYear + 10;

    const makeVeh = () => ({
      id: 1,
      name: 'Bus 1',
      kind: 'road',
      modelId: bus.id,
      state: 'running',
      age: 10,
      maxAge: 15 * 365,
      reliability: 0.8,
      timeoutToBreakdown: 50,
      breakdownPending: false,
      tx: 5,
      ty: 5,
    });

    // Classic Mode: obsolete -> loses 10/25600 per day
    const vClassic = makeVeh();
    const classicCtx = { state: { date: { year: testYear }, settings: { techDrivenAges: false, breakdowns: 'none' } } };
    vehicleDaily(classicCtx, vClassic, makeRng(0), testYear);
    expect(0.8 - vClassic.reliability).toBeCloseTo(10 / RELIABILITY_SCALE, 8);

    // techDrivenAges: skips calendar obsolescence -> loses normal 4/25600 per day
    const vTech = makeVeh();
    const techCtx = { state: { date: { year: testYear }, settings: { techDrivenAges: true, breakdowns: 'none' } } };
    vehicleDaily(techCtx, vTech, makeRng(0), testYear);
    expect(0.8 - vTech.reliability).toBeCloseTo(RELIABILITY_LOSS_PER_DAY / RELIABILITY_SCALE, 8);

    // Also verify with normal breakdowns path
    const vTechNorm = makeVeh();
    const techNormCtx = { state: { date: { year: testYear }, settings: { techDrivenAges: true, breakdowns: 'normal' } } };
    vehicleDaily(techNormCtx, vTechNorm, makeRng(0), testYear);
    expect(0.8 - vTechNorm.reliability).toBeCloseTo(RELIABILITY_LOSS_PER_DAY / RELIABILITY_SCALE, 8);
  });
});
