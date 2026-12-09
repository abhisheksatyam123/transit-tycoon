/**
 * R7 population dynamics: residents age, are born, die, learn and migrate per residential pool;
 * tier 2/3 jobs need skilled workers. Opt-in `populationDynamics` setting.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setSetting, getSetting } from '../js/simulation/settings.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import { recomputeWorkforce, staffingRatio } from '../js/simulation/workforce.js';
import { updateMonthly } from '../js/simulation/loco/townManager.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { openTown } from '../js/ui/windows/town.js';
import {
  updatePopulation,
  stepCohorts,
  seedCohorts,
  skilledShare,
  populationRecordFor,
  requiredSkilledShare,
  populationDynamicsEnabled,
  CHILDREN_SHARE,
  BIRTHS_PER_WORKER_PER_MONTH,
  DEATH_RETIRED_PER_MONTH,
} from '../js/simulation/population.js';

const COTTAGE = 'cottage';          // pop 18
const SKY = 'sky_residences';       // pop 540, jobs 40, 3x2
const MINE = 'iron_mine';           // tier 1, 110 jobs, 2x2
const STEEL = 'steel_mill';         // tier 2, 340 jobs, 3x2

/** Flat map with a road along y=22 (1-tall buildings sit on y=21). */
function setup({ pop = true, workforce = false, seed = 42 } = {}) {
  const g = flatGame(seed);
  g.state.towns = [];
  expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
  if (pop) setSetting(g.state, 'populationDynamics', true);
  if (workforce) setSetting(g.state, 'workforce', true);
  return g;
}

function place(g, id, x, y) {
  const r = placeCityBuilding(g.state, g.state.company, id, x, y, 0);
  expect(r.ok).toBe(true);
  return r.building;
}

/** Run `months` monthly population passes. */
function months(g, n) {
  for (let i = 0; i < n; i++) updatePopulation(g.state);
  return g.state.population;
}

describe('population dynamics: setting off', () => {
  test('(1) no state.population, no writes, workforce records stay { jobs, staffed }', () => {
    const g = setup({ pop: false, workforce: true });
    place(g, COTTAGE, 15, 21);
    const mine = place(g, MINE, 20, 20);
    expect(populationDynamicsEnabled(g.state)).toBe(false);
    expect(updatePopulation(g.state)).toBe(null);
    expect(g.state.population).toBeUndefined();
    recomputeWorkforce(g.state);
    expect(g.state.workforce.byBuilding[mine.id]).toEqual({ jobs: 110, staffed: 11 });
    expect(Object.keys(g.state.workforce.byBuilding[mine.id])).toEqual(['jobs', 'staffed']);
    expect(staffingRatio(g.state, mine.id)).toBeCloseTo(11 / 110, 10);
    // building.pop keeps its catalogue value
    expect(g.state.cityBuildings.find((b) => b.buildingId === COTTAGE).pop).toBe(18);
  });
});

describe('population dynamics: cohort flows', () => {
  test('(2) aging, deaths and births per month (pure stepCohorts)', () => {
    const aged = stepCohorts({ children: 150, workers: 0, retired: 0, skilled: 0 }, { capacity: 1000 });
    expect(aged.flows.agedToWorkers).toBe(10); // floor(150 / 15)
    expect(aged.children).toBe(140);
    expect(aged.workers).toBe(10);

    const died = stepCohorts({ children: 0, workers: 0, retired: 1000, skilled: 0 }, { capacity: 10000 });
    expect(died.flows.deaths).toBe(Math.floor(1000 * DEATH_RETIRED_PER_MONTH)); // 2
    expect(died.total).toBe(1000 - died.flows.deaths);

    const born = seedCohorts(10000);
    const withBirths = stepCohorts(born, { capacity: 20000 });
    expect(withBirths.flows.births).toBe(Math.floor(withBirths.workers * BIRTHS_PER_WORKER_PER_MONTH));
    expect(withBirths.flows.births).toBeGreaterThan(0);
    expect(withBirths.total).toBe(10000 + withBirths.flows.births - withBirths.flows.deaths);

    // deterministic: same input, same output
    expect(stepCohorts(born, { capacity: 20000 })).toEqual(withBirths);
  });

  test('(2b) migration rules: happy+open jobs draws people in, unemployment drives them out', () => {
    const pool = { children: 100, workers: 300, retired: 100, skilled: 0 };
    const arrive = stepCohorts(pool, { capacity: 600, happiness: 90, jobsOpen: 100 });
    expect(arrive.flows.arrivals).toBeGreaterThan(0);
    expect(arrive.flows.departures).toBe(0);
    const noVacancy = stepCohorts(pool, { capacity: 500, happiness: 90, jobsOpen: 100 });
    expect(noVacancy.flows.arrivals).toBe(0); // no vacant homes
    const noJobs = stepCohorts(pool, { capacity: 600, happiness: 90, jobsOpen: 0 });
    expect(noJobs.flows.arrivals).toBe(0);
    const unhappy = stepCohorts(pool, { capacity: 600, happiness: 20, jobsOpen: 100 });
    expect(unhappy.flows.departures).toBeGreaterThan(0);
    const jobless = stepCohorts(pool, { capacity: 600, happiness: 90, jobsOpen: 100, unemployment: 0.8 });
    expect(jobless.flows.departures).toBeGreaterThan(0); // workers leave a labour market without jobs
  });

  test('(3) monthly updatePopulation ages children into workers and books births/deaths', () => {
    const g = setup();
    // a 5000-resident town: aging, births and retired deaths are all non-zero
    g.state.towns.push({ id: 7002, name: 'Bigton', x: 40, y: 20, population: 5000, houses: [] });
    const before = seedCohorts(5000);
    const first = updatePopulation(g.state);
    const rec = first.byTown.t7002;
    expect(rec.flows).toBeUndefined();
    expect(rec.children).toBeLessThan(before.children); // children aged, net of births
    expect(rec.workers).toBeGreaterThan(before.workers);
    expect(first.births).toBeGreaterThan(0);
    expect(first.deaths).toBeGreaterThan(0);
    expect(rec.migration.out).toBeGreaterThan(0); // no services on the flat map: unhappy
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    // a residential building writes its residents back into building.pop; the fractional birth
    // carry means even a 540-person pool books births instead of rounding to zero forever
    const sky = place(g, SKY, 14, 20);
    let births = 0;
    let second = null;
    for (let i = 0; i < 6; i++) {
      second = updatePopulation(g.state);
      births += second.byBuilding['b' + sky.id].births;
    }
    expect(births).toBeGreaterThan(0);
    expect(second.byBuilding['b' + sky.id]).toBeDefined();
    expect(sky.pop).toBe(second.byBuilding['b' + sky.id].total);
  });

  test('(4) five years stay within [0, capacity] and town.population is never written', () => {
    const g = setup();
    for (const x of [12, 16, 20]) place(g, SKY, x, 20);
    place(g, COTTAGE, 24, 21);
    g.state.towns.push({ id: 7001, name: 'Oldtown', x: 40, y: 20, population: 600, houses: [] });
    const townPop = g.state.towns[0].population;
    const capacities = {};
    for (const b of g.state.cityBuildings) capacities[b.id] = b.pop;
    for (let i = 0; i < 60; i++) {
      const rec = updatePopulation(g.state);
      for (const b of g.state.cityBuildings) {
        const r = rec.byBuilding['b' + b.id];
        expect(r.total).toBeGreaterThanOrEqual(0);
        expect(r.total).toBeLessThanOrEqual(capacities[b.id]);
        expect(r.children + r.workers + r.retired).toBe(r.total);
        expect(b.pop).toBe(r.total);
      }
      const t = rec.byTown['t7001'];
      expect(t.total).toBeGreaterThanOrEqual(0);
      expect(t.total).toBeLessThanOrEqual(600);
      expect(g.state.towns[0].population).toBe(townPop); // house-derived, owned by townGrowth
    }
    expect(g.state.population.year).toBe(g.state.date.year);
  });

  test('(5) low happiness makes workers leave; services and jobs bring them back', () => {
    const g = setup();
    const sky = place(g, SKY, 20, 20);
    expect(computeCityHappiness(g.state).overall).toBeLessThan(40);
    const before = months(g, 12).byBuilding['b1'].total;
    expect(before).toBeLessThan(540);
    expect(g.state.population.departures).toBeGreaterThan(0);
    expect(g.state.population.byBuilding.b1.migration.out).toBeGreaterThan(0);
    expect(sky.pop).toBe(before);

    // health + education + recreation coverage -> happy town, vacancies draw newcomers
    place(g, 'clinic', 14, 21);
    place(g, 'school', 17, 20);
    place(g, 'pocket_park', 12, 21);
    place(g, 'civic_park', 24, 20);
    expect(computeCityHappiness(g.state).overall).toBeGreaterThanOrEqual(65);
    const after = months(g, 3).byBuilding['b1'].total;
    expect(after).toBeGreaterThan(before);
    expect(g.state.population.byBuilding.b1.migration.in).toBeGreaterThan(0);
    expect(g.state.population.arrivals).toBeGreaterThan(0);
  });

  test('(6) education raises the skilled share of the workers', () => {
    const g = setup();
    place(g, SKY, 20, 20);
    place(g, 'university', 14, 20);
    expect(skilledShare(g.state, 'b1')).toBe(0); // no record yet
    updatePopulation(g.state);
    expect(skilledShare(g.state, 'b1')).toBeLessThan(0.05); // starts unskilled, converges slowly
    expect(g.state.population.byBuilding.b1.education).toBeGreaterThan(0);
    months(g, 24);
    const share24 = skilledShare(g.state, 'b1');
    expect(share24).toBeGreaterThan(0.2);
    months(g, 24);
    expect(skilledShare(g.state, 'b1')).toBeGreaterThan(share24);
    // no education any more (university removed): the share decays, it never exceeds the workers
    g.state.cityBuildings = g.state.cityBuildings.filter((b) => b.buildingId !== 'university');
    months(g, 12);
    expect(skilledShare(g.state, 'b1')).toBeLessThan(share24 + 1);
    const rec = populationRecordFor(g.state, 'b1');
    expect(rec.skilled).toBeLessThanOrEqual(rec.workers);
  });
});

describe('population dynamics: skilled jobs', () => {
  test('(7) requiredSkilledShare by recipe tier', () => {
    expect(requiredSkilledShare({ buildingId: MINE })).toBe(0);
    expect(requiredSkilledShare({ id: COTTAGE })).toBe(0);
    expect(requiredSkilledShare({ buildingId: STEEL })).toBeCloseTo(0.3, 10);
    expect(requiredSkilledShare({ buildingId: 'car_factory' })).toBeCloseTo(0.5, 10);
    expect(requiredSkilledShare({ buildingId: 'coal_power_plant' })).toBe(0);
    expect(requiredSkilledShare(null)).toBe(0);
  });

  test('(8) skill shortage lowers staffing at a steel mill but not at a mine', () => {
    const g = setup({ workforce: true });
    place(g, SKY, 14, 20);
    const mine = place(g, MINE, 20, 20);
    const steel = place(g, STEEL, 24, 20);
    updatePopulation(g.state);
    recomputeWorkforce(g.state);
    const wf = g.state.workforce;
    expect(wf.byBuilding[steel.id].requiredSkilled).toBeCloseTo(0.3, 10);
    expect(wf.byBuilding[steel.id].skilledShort).toBeGreaterThan(0);
    expect(staffingRatio(g.state, steel.id)).toBe(0);
    expect(wf.byBuilding[mine.id].requiredSkilled).toBe(0);
    expect(staffingRatio(g.state, mine.id)).toBe(1); // tier 1 needs no skilled workers
    expect(wf.byBuilding[mine.id].staffed).toBe(110);

    // a university next door educates the residents: the mill starts staffing
    place(g, 'university', 10, 20);
    months(g, 24);
    recomputeWorkforce(g.state);
    expect(staffingRatio(g.state, steel.id)).toBeGreaterThan(0);
  });

  test('(9) workforce stays off when only populationDynamics is on', () => {
    const g = setup({ workforce: false });
    place(g, COTTAGE, 15, 21);
    updatePopulation(g.state);
    expect(recomputeWorkforce(g.state)).toBe(null);
    expect(g.state.workforce).toBeUndefined();
    expect(staffingRatio(g.state, 1)).toBe(1);
  });
});

describe('population dynamics: persistence and determinism', () => {
  test('(10) state.population survives a save/load round trip', () => {
    const g = setup();
    place(g, SKY, 20, 20);
    place(g, COTTAGE, 15, 21);
    months(g, 6);
    const before = JSON.stringify(g.state.population);
    const loaded = parseState(serializeState(g.state));
    expect(JSON.stringify(loaded.population)).toBe(before);
    expect(skilledShare(loaded, 'b1')).toBe(skilledShare(g.state, 'b1'));
  });

  test('(11) two identical runs give identical population state', () => {
    const run = () => {
      const g = setup();
      place(g, SKY, 14, 20);
      place(g, COTTAGE, 19, 21);
      place(g, 'school', 17, 20);
      months(g, 18);
      return JSON.stringify(g.state.population);
    };
    expect(run()).toBe(run());
  });

  test('(12) the monthly townManager hook runs population.js only when on', () => {
    const on = setup();
    place(on, SKY, 20, 20);
    updateMonthly({ state: on.state });
    expect(on.state.population).toBeDefined();
    expect(getSetting(on.state, 'populationDynamics')).toBe(true);
    const off = setup({ pop: false });
    place(off, SKY, 20, 20);
    updateMonthly({ state: off.state });
    expect(off.state.population).toBeUndefined();
  });
});

// ---- town window rows (R7) ----------------------------------------------------------------
function makeMockEl(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = {};
  const node = Object.assign(new (globalThis.Node || Object)(), {
    tagName: tag.toUpperCase(), id: '', className: '', textContent: '', value: '', hidden: false,
    disabled: false, style: {}, dataset: {}, parentNode: null, children,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) { const on = force === undefined ? !classes.has(c) : Boolean(force); if (on) classes.add(c); else classes.delete(c); return on; },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    addEventListener() {},
    appendChild(ch) { if (ch && typeof ch === 'object') { ch.parentNode = node; children.push(ch); } return ch; },
    append(...items) { for (const it of items) if (it && typeof it === 'object') { it.parentNode = node; children.push(it); } },
    insertBefore(ch, ref) { if (ch && typeof ch === 'object') { ch.parentNode = node; const i = ref ? children.indexOf(ref) : -1; if (i >= 0) children.splice(i, 0, ch); else children.push(ch); } return ch; },
    replaceChildren(...items) { children.length = 0; node.append(...items); },
    removeChild(ch) { const i = children.indexOf(ch); if (i >= 0) children.splice(i, 1); },
    getContext() {
      return { setTransform() {}, clearRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, measureText: () => ({ width: 20 }) };
    },
  });
  Object.defineProperty(node, 'firstChild', { get() { return children[0] || null; } });
  return node;
}

/** Mount openTown with a mock app and return its main key/value rows. */
function townWindowRows({ settings, population = null }) {
  const prevDoc = globalThis.document;
  const prevNode = globalThis.Node;
  class MockNode {}
  globalThis.Node = MockNode;
  globalThis.document = {
    activeElement: null,
    createElement: (tag) => makeMockEl(tag),
    createTextNode: (t) => Object.assign(new MockNode(), { nodeType: 3, textContent: String(t) }),
    getElementById: () => null,
  };
  try {
    const town = {
      id: 1, name: 'Oldtown', x: 4, y: 4, population: 500, houses: [{ x: 4, y: 4 }], hist: [],
      passengersLastMonth: 10, passengersTransported: 0, goodsDelivered: 0, buildSpeed: 1,
    };
    const state = {
      settings, editor: false, date: { year: 1950, month: 0 }, cityBuildings: [],
      map: { width: 16, height: 16, tiles: [] }, mapgen: { climate: 'temperate' },
      company: { money: 100000 }, towns: [town], population,
    };
    const body = makeMockEl('div');
    const win = { setTitle() {}, close() {} };
    const app = {
      findTown: (id) => (id === town.id ? town : null),
      centerOn() {},
      exec() { return true; },
      game: { state, townAction() { return { ok: true }; }, setTownText() { return { ok: true }; }, expandTown() { return { ok: true }; }, deleteTown() { return { ok: true }; } },
      wm: { open(_id, opts) { const refresh = opts.build(body, win); refresh(); return { body, refresh }; } },
    };
    openTown(app, 1);
    const grid = body.children.find((c) => c.className === 'kv-grid');
    const cells = grid.children.filter((c) => !c.className || !c.className.includes('town-manual-cta'));
    const rows = {};
    for (let i = 0; i < cells.length; i += 2) rows[cells[i].textContent] = cells[i + 1].textContent;
    return rows;
  } finally {
    globalThis.document = prevDoc;
    globalThis.Node = prevNode;
  }
}

describe('population dynamics: town window', () => {
  test('(13) on: cohort split, skilled share and last month migration rows', () => {
    const rows = townWindowRows({
      settings: { populationDynamics: true },
      population: { byTown: { t1: { children: 100, workers: 300, retired: 100, skilled: 126, migration: { in: 12, out: 5 } } } },
    });
    expect(rows['Population split']).toBe('Children 100 · Workers 300 · Retired 100');
    expect(rows['Skilled']).toBe('42%');
    expect(rows['Migration']).toBe('+12 / -5');
  });

  test('(14) off: no R7 rows; on without a record shows dashes', () => {
    const off = townWindowRows({ settings: { populationDynamics: false } });
    expect('Population split' in off).toBe(false);
    expect('Skilled' in off).toBe(false);
    expect('Migration' in off).toBe(false);
    const on = townWindowRows({ settings: { populationDynamics: true } });
    expect(on['Population split']).toBe('—');
    expect(on['Skilled']).toBe('—');
    expect(on['Migration']).toBe('—');
  });
});
