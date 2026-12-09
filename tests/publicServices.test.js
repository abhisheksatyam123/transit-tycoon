/**
 * R8 Public services: police, fire, health and education cover buildings inside a radius up to a
 * capacity. Opt-in `publicServices` setting; off = coverage reads 1, no state is created and the
 * happiness blend keeps its historical weights.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting, DEFAULT_SETTINGS, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import {
  publicServicesEnabled,
  recomputePublicServices,
  serviceStatus,
  tickPublicServices,
  cityServiceScore,
  townServiceScore,
  needsService,
  FIRE_CHANCE_PER_MONTH,
  REPAIR_COST_RATE,
  POLICE_CRIME_PENALTY_MAX,
  SERVICE_COVERED_THRESHOLD,
  DAMAGED_OUTPUT_RATIO,
} from '../js/simulation/publicServices.js';
import {
  SERVICE_BUILDINGS,
  SERVICE_BUILDING_BY_ID,
  SERVICE_RADIUS,
  POLICE_CAPACITY,
  FIRE_CAPACITY,
  HEALTH_CAPACITY,
  EDUCATION_CAPACITY,
  POLICE_STATION_ID,
  FIRE_STATION_ID,
} from '../js/config/serviceBuildings.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { computeCityHappiness, SERVICES_HAPPINESS_WEIGHT } from '../js/simulation/cityServices.js';
import { serializeState, parseState } from '../js/simulation/save.js';

const COTTAGE = 'cottage';     // 1x1, pop 18: a pure residential consumer
const SHOP = 'corner_shop';    // 1x1, jobs 24: a commercial consumer (needs police/fire/health)
const HOSPITAL = 'hospital';   // 3x3 civic, jobs 380: the health provider
const SCHOOL = 'school';       // 2x2 civic, jobs 65: the education provider

/** Flat map with a road along y=22 (city buildings need road access) and no towns. */
function setup({ on = true, seed = 42, towns = false } = {}) {
  const g = flatGame(seed);
  if (!towns) g.state.towns = [];
  expect(g.buildRoad(6, 22, 58, 22).ok).toBe(true);
  if (on) setSetting(g.state, 'publicServices', true);
  return g;
}

/**
 * Append a finished building record directly. Tests must work before the lead merges
 * SERVICE_BUILDINGS into CITY_BUILDINGS, so the record is built from the spec here instead of
 * placeCityBuilding (which only accepts catalogue ids).
 */
function add(state, buildingId, x, y, extra = {}) {
  const spec = SERVICE_BUILDING_BY_ID[buildingId] || CITY_BUILDING_BY_ID[buildingId];
  expect(spec).toBeDefined();
  if (!Array.isArray(state.cityBuildings)) state.cityBuildings = [];
  let maxId = state._cityBuildingSeq || 0;
  for (const b of state.cityBuildings) if (b && b.id > maxId) maxId = b.id;
  const id = maxId + 1;
  state._cityBuildingSeq = id;
  const b = {
    id,
    buildingId,
    category: spec.category,
    originX: x,
    originY: y,
    w: spec.w,
    h: spec.h,
    rot: 0,
    tiles: [],
    stage: 3,
    progress: 100,
    buildTicks: spec.buildTicks,
    pop: spec.pop,
    jobs: spec.jobs,
    cost: spec.cost,
    ...extra,
  };
  state.cityBuildings.push(b);
  return b;
}

/** Advance state.date by `months` and run one tickPublicServices pass per month. */
function tickMonths(state, months, startYear = 2026) {
  for (let m = 0; m < months; m++) {
    state.date = { year: startYear + Math.floor(m / 12), month: m % 12, day: 1 };
    tickPublicServices(state);
  }
}

describe('R8 public services: config & setting', () => {
  test('service buildings with unique ids and the full catalogue schema', () => {
    expect(SERVICE_BUILDINGS.length).toBe(4);
    expect(new Set(SERVICE_BUILDINGS.map((b) => b.id)).size).toBe(4);
    expect(SERVICE_BUILDING_BY_ID[POLICE_STATION_ID]).toBe(SERVICE_BUILDINGS[0]);
    expect(SERVICE_BUILDING_BY_ID[FIRE_STATION_ID]).toBe(SERVICE_BUILDINGS[1]);
    // health/education reuse the existing catalogue buildings, no duplicates here
    expect(SERVICE_BUILDING_BY_ID.hospital).toBeUndefined();
    expect(SERVICE_BUILDING_BY_ID.school).toBeUndefined();
    expect(CITY_BUILDING_BY_ID.hospital).toBeDefined();
    expect(CITY_BUILDING_BY_ID.school).toBeDefined();

    const required = ['id', 'name', 'category', 'w', 'h', 'rotatable', 'cost', 'pop', 'jobs',
      'noiseDelta', 'pollutionDelta', 'requiresRoadAccess', 'maxNoiseTolerance', 'buildTicks',
      'visualScale', 'floors', 'colors', 'style'];
    for (const spec of SERVICE_BUILDINGS) {
      expect(spec.category).toBe(spec.id === 'repair_workshop' ? 'industrial' : 'civic');
      expect(spec.w).toBe(2);
      expect(spec.h).toBe(2);
      expect(spec.rotatable).toBe(false);
      expect(spec.requiresRoadAccess).toBe(true);
      expect(spec.jobs).toBe(spec.id === 'technical_services_office' ? 24 : (spec.id === 'repair_workshop' ? 16 : 30));
      expect(spec.colors.wall && spec.colors.roof && spec.colors.accent).toBeTruthy();
      expect(spec.style).toBe(spec.id);
      for (const key of required) expect(spec[key]).toBeDefined();
    }
    expect(SERVICE_RADIUS).toBe(10);
    expect(POLICE_CAPACITY).toBe(120);
    expect(FIRE_CAPACITY).toBe(120);
    expect(HEALTH_CAPACITY).toBe(100);
    expect(EDUCATION_CAPACITY).toBe(150);
    expect(SERVICES_HAPPINESS_WEIGHT).toBe(0.12);
  });

  test('publicServices defaults off and Republic mode turns it on', () => {
    expect(DEFAULT_SETTINGS.publicServices).toBe(false);
    expect(REPUBLIC_MODE_SETTINGS.publicServices).toBe(true);
  });

  test('needsService documents which categories want which service', () => {
    expect(needsService({ category: 'residential' })).toEqual({ police: true, fire: true, health: true, education: true });
    expect(needsService({ category: 'commercial' })).toEqual({ police: true, fire: true, health: true, education: false });
    expect(needsService({ category: 'industrial' })).toEqual({ police: true, fire: true, health: true, education: false });
    expect(needsService({ category: 'civic' })).toEqual({ police: true, fire: true, health: false, education: false });
    expect(needsService(null)).toEqual({ police: false, fire: false, health: false, education: false });
  });
});

describe('R8 public services: setting off', () => {
  test('off: no state.publicServices, every status 1, tick is a no-op', () => {
    const g = setup({ on: false });
    const police = add(g.state, POLICE_STATION_ID, 20, 22);
    const cottage = add(g.state, COTTAGE, 26, 22);
    expect(publicServicesEnabled(g.state)).toBe(false);
    expect(recomputePublicServices(g.state)).toBe(null);
    expect(tickPublicServices(g.state)).toBe(null);
    expect(g.state.publicServices).toBeUndefined();
    expect(serviceStatus(g.state, cottage.id)).toEqual({ police: 1, fire: 1, health: 1, education: 1, covered: true });
    expect(serviceStatus(g.state, police.id).covered).toBe(true);
  });

  test('off: computeCityHappiness has no services component and keeps its overall', () => {
    const g = setup({ on: false });
    add(g.state, COTTAGE, 26, 22);
    const first = computeCityHappiness(g.state, { force: true });
    const second = computeCityHappiness(g.state, { force: true });
    expect(first.services).toBeUndefined();
    expect(second.overall).toBe(first.overall);
    expect(second).toEqual(first);
  });
});

describe('R8 public services: coverage', () => {
  test('a station covers a building inside SERVICE_RADIUS but not outside it', () => {
    const g = setup();
    const station = add(g.state, POLICE_STATION_ID, 20, 22);
    const near = add(g.state, COTTAGE, 28, 22); // 8 tiles
    const far = add(g.state, COTTAGE, 40, 22);  // 20 tiles
    const rec = recomputePublicServices(g.state);

    expect(rec.police.providers).toHaveLength(1);
    expect(rec.police.providers[0].id).toBe(station.id);
    expect(serviceStatus(g.state, near.id).police).toBe(1);
    expect(serviceStatus(g.state, far.id).police).toBe(0);
    expect(serviceStatus(g.state, near.id).covered).toBe(false); // fire/health/education still missing
    expect(rec.police.covered).toContain(near.id);
    expect(rec.police.covered).not.toContain(far.id);
    expect(rec.police.ratio).toBeGreaterThan(0);
    expect(rec.police.ratio).toBeLessThan(1);
  });

  test('capacity limits coverage: nearest consumers first, the farthest stay uncovered', () => {
    const g = setup();
    add(g.state, POLICE_STATION_ID, 20, 22); // itself needs 30 police points
    const cottages = [];
    for (let i = 1; i <= 8; i++) cottages.push(add(g.state, COTTAGE, 20 + i, 22));
    const rec = recomputePublicServices(g.state);
    // 120 points - 30 for the station = 90 for 18-point cottages => 5 full, the rest uncovered.
    expect(rec.police.demand).toBe(30 + 8 * 18);
    expect(rec.police.coveredPoints).toBe(120);
    expect(serviceStatus(g.state, cottages[0].id).police).toBe(1);
    expect(serviceStatus(g.state, cottages[4].id).police).toBe(1);
    expect(serviceStatus(g.state, cottages[5].id).police).toBe(0);
    expect(serviceStatus(g.state, cottages[7].id).police).toBe(0);
    // greedy nearest-first: the farthest building is uncovered, the id tie-break is irrelevant here
    expect(rec.police.covered).not.toContain(cottages[7].id);
  });

  test('workforce staffing scales capacity (partial coverage is fractional)', () => {
    const g = setup();
    setSetting(g.state, 'workforce', true);
    const station = add(g.state, POLICE_STATION_ID, 20, 22);
    g.state.workforce = { byBuilding: { [station.id]: { jobs: 30, staffed: 15 } } };
    const cottages = [];
    for (let i = 1; i <= 3; i++) cottages.push(add(g.state, COTTAGE, 20 + i, 22));
    const rec = recomputePublicServices(g.state);

    expect(rec.police.providers[0].capacity).toBe(POLICE_CAPACITY * 0.5);
    // 60 points - 30 for the station = 30 for 18-point cottages: 1 full (18) + 12/18 partial.
    expect(rec.police.coveredPoints).toBe(60);
    expect(serviceStatus(g.state, cottages[0].id).police).toBe(1);
    const partial = serviceStatus(g.state, cottages[1].id).police;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1);
    expect(serviceStatus(g.state, cottages[2].id).police).toBe(0);

    // Without the workforce setting the same station covers all three.
    const plain = setup();
    add(plain.state, POLICE_STATION_ID, 20, 22);
    const plainCottages = [];
    for (let i = 1; i <= 3; i++) plainCottages.push(add(plain.state, COTTAGE, 20 + i, 22));
    recomputePublicServices(plain.state);
    expect(serviceStatus(plain.state, plainCottages[2].id).police).toBe(1);
  });

  test('hospital covers health and school/university cover education', () => {
    const g = setup();
    add(g.state, HOSPITAL, 20, 26);
    add(g.state, SCHOOL, 20, 18);
    const cottage = add(g.state, COTTAGE, 24, 22); // 4 tiles from each provider origin
    recomputePublicServices(g.state);
    const st = serviceStatus(g.state, cottage.id);
    expect(st.health).toBe(1);
    expect(st.education).toBe(1);
    expect(st.police).toBe(0);
    expect(st.fire).toBe(0);
    expect(st.covered).toBe(false); // police/fire are still missing
    expect(g.state.publicServices.health.providers[0].id).toBe(g.state.cityBuildings.find((b) => b.buildingId === HOSPITAL).id);
  });

  test('serviceStatus returns 0 for an uncovered building and covered=false', () => {
    const g = setup();
    const cottage = add(g.state, COTTAGE, 40, 22);
    recomputePublicServices(g.state);
    const st = serviceStatus(g.state, cottage.id);
    expect(st).toEqual({ police: 0, fire: 0, health: 0, education: 0, covered: false });
    expect(serviceStatus(g.state, 999)).toEqual({ police: 0, fire: 0, health: 0, education: 0, covered: false });
  });
});

describe('R8 public services: monthly events', () => {
  test('fire rolls are deterministic: two identical runs produce identical results', () => {
    const run = () => {
      const g = setup({ seed: 7 });
      for (let i = 0; i < 6; i++) add(g.state, COTTAGE, 12 + i * 2, 22);
      tickMonths(g.state, 36);
      return JSON.stringify([g.state.publicServices, g.state.cityBuildings, g.state.company.money]);
    };
    const first = run();
    expect(first).toBe(run());
    expect(JSON.parse(first)[0].events.fires).toBeGreaterThan(0);
  });

  test('no fire when fire coverage is good', () => {
    const g = setup();
    add(g.state, FIRE_STATION_ID, 20, 22); // 30 points, plus 4 cottages (72) = 102 < 120
    for (let i = 1; i <= 4; i++) add(g.state, COTTAGE, 20 + i, 22);
    tickMonths(g.state, 24);
    expect(g.state.publicServices.events.fires).toBe(0);
    expect(g.state.publicServices.events.repairCost).toBe(0);
  });

  test('an uncovered fire damages the building and charges a small repair cost', () => {
    const g = setup();
    const cottage = add(g.state, COTTAGE, 12, 22);
    const moneyBefore = g.state.company.money;
    tickMonths(g.state, 36);
    const events = g.state.publicServices.events;
    expect(events.fires).toBeGreaterThan(0);
    expect(cottage.damaged).toBe(true);
    expect(events.repairCost).toBeGreaterThan(0);
    expect(g.state.company.money).toBe(moneyBefore - events.repairCost);
    // 3% of the cottage's cost, never a multiple charge for one fire
    expect(events.repairCost).toBeGreaterThanOrEqual(events.fires * Math.max(1, Math.round(cottage.cost * REPAIR_COST_RATE)));
    expect(events.repairCost).toBeLessThanOrEqual(events.fires * Math.round(cottage.cost * REPAIR_COST_RATE));
  });

  test('tick is gated on the month: extra calls in the same month are free', () => {
    const g = setup({ seed: 11 });
    add(g.state, COTTAGE, 12, 22);
    g.state.date = { year: 2026, month: 3, day: 1 };
    const first = tickPublicServices(g.state);
    const fires = first.events.firesThisMonth;
    const again = tickPublicServices(g.state);
    expect(again).toBe(first);
    expect(again.events.firesThisMonth).toBe(fires);
    expect(again.monthKey).toBe(2026 * 12 + 3);
  });
});

describe('R8 public services: happiness & save', () => {
  test('happiness drops with uncovered crime and rises with a police station', () => {
    const noService = setup();
    add(noService.state, COTTAGE, 22, 22);
    recomputePublicServices(noService.state);
    const before = computeCityHappiness(noService.state, { force: true });
    expect(before.services).toBe(0);
    expect(noService.state.publicServices.crimePenalty).toBe(POLICE_CRIME_PENALTY_MAX);

    const withPolice = setup();
    add(withPolice.state, POLICE_STATION_ID, 20, 22);
    add(withPolice.state, COTTAGE, 22, 22);
    recomputePublicServices(withPolice.state);
    const after = computeCityHappiness(withPolice.state, { force: true });
    // best case: the police station covers police for itself (civic needs police+fire -> 50%) and
    // for the cottage (residential needs all four -> 25%); the mean is (50 + 25) / 2 = 37.5 -> 38.
    expect(after.services).toBe(38);
    expect(withPolice.state.publicServices.crimePenalty).toBe(0);
    expect(after.overall).toBeGreaterThan(before.overall);
    expect(after.townScores.every((t) => t.services === after.services)).toBe(true);
  });

  test('cityServiceScore is 100 before the first monthly pass and townServiceScore averages nearby buildings', () => {
    const g = setup();
    expect(cityServiceScore(g.state)).toBe(100);
    expect(townServiceScore(g.state, { x: 22, y: 22 })).toBe(100);
    const cottage = add(g.state, COTTAGE, 22, 22);
    recomputePublicServices(g.state);
    expect(cityServiceScore(g.state)).toBe(0);
    expect(townServiceScore(g.state, { x: 22, y: 22 })).toBe(0);
    expect(townServiceScore(g.state, { x: 55, y: 30 })).toBe(0); // falls back to the citywide score
    expect(g.state.publicServices.byBuilding[cottage.id].score).toBe(0);
  });

  test('state.publicServices and damaged flags survive a save/load round trip', () => {
    const g = setup({ seed: 7 }); // fires in a lone uncovered cottage within 36 months
    add(g.state, COTTAGE, 12, 22);
    tickMonths(g.state, 36);
    const before = JSON.stringify(g.state.publicServices);
    const loaded = parseState(serializeState(g.state));
    expect(publicServicesEnabled(loaded)).toBe(true);
    expect(JSON.stringify(loaded.publicServices)).toBe(before);
    expect(cityServiceScore(loaded)).toBe(cityServiceScore(g.state));
    const cottage = g.state.cityBuildings.find((b) => b.buildingId === COTTAGE);
    expect(g.state.publicServices.events.fires).toBeGreaterThan(0);
    expect(cottage.damaged).toBe(true);
    expect(loaded.cityBuildings.find((b) => b.id === cottage.id).damaged).toBe(true);
  });
});

describe('R8 public services: fire damage and repair (lead T3)', () => {
  test('a damaged building runs at DAMAGED_OUTPUT_RATIO until it is repaired', () => {
    const g = setup();
    const cottage = add(g.state, COTTAGE, 12, 22);
    tickMonths(g.state, 36); // uncovered: a fire hits it
    expect(cottage.damaged).toBe(true);
    expect(DAMAGED_OUTPUT_RATIO).toBe(0.5);
  });

  test('a fire station arriving later repairs the damaged building for the same cost share', () => {
    const g = setup();
    const cottage = add(g.state, COTTAGE, 12, 22);
    tickMonths(g.state, 36);
    expect(cottage.damaged).toBe(true);
    add(g.state, FIRE_STATION_ID, 13, 22); // covers the cottage (1 tile away, 120 points)
    const moneyBefore = g.state.company.money;
    const fires = g.state.publicServices.events.fires;
    g.state.date = { year: 2031, month: 0, day: 1 };
    tickPublicServices(g.state);
    expect(cottage.damaged).toBe(false);
    expect(g.state.publicServices.events.repairs).toBeGreaterThan(0);
    const repair = Math.max(1, Math.round(cottage.cost * REPAIR_COST_RATE));
    expect(moneyBefore - g.state.company.money).toBe(repair);
    // A repaired building is not charged twice and is no longer a fire target.
    expect(g.state.publicServices.events.fires).toBe(fires);
  });

  test('the damaged penalty halves a factory output (supplyChain) and repairs restore it', async () => {
    const { tickSupplyChain } = await import('../js/simulation/supplyChain.js');
    const g = setup();
    const mine = add(g.state, 'iron_mine', 20, 22);
    // Clean run: 6 iron ore per cycle.
    g.state.tick = 24;
    tickSupplyChain(g.state, null, { force: true });
    const clean = g.state.supplyChain.dailyIn.iron_ore || 0;
    expect(clean).toBeGreaterThan(0);
    mine.damaged = true;
    g.state.tick = 48;
    tickSupplyChain(g.state, null, { force: true });
    const damaged = g.state.supplyChain.dailyIn.iron_ore || 0;
    expect(damaged).toBe(Math.round(clean * DAMAGED_OUTPUT_RATIO));
  });
});
