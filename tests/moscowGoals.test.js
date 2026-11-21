import { describe, test, expect } from 'bun:test';
import { MOSCOW_MODERN_GOALS } from '../js/simulation/scenarios/moscowGoals.js';
import { computeCityHappiness } from '../js/simulation/cityServices.js';
import { ensureSupplyChain } from '../js/simulation/supplyChain.js';
import { ensureResearchState, unlockTech } from '../js/simulation/techTree.js';
import { TECH_TREE } from '../js/config/techTree.js';

function goalById(id) {
  return MOSCOW_MODERN_GOALS.find((g) => g.id === id);
}

function makeBaseState() {
  return {
    towns: [
      { id: 1, name: 'Arbat', x: 10, y: 10, houses: [{ x: 10, y: 10 }, { x: 11, y: 10 }] },
      { id: 2, name: 'Tverskaya', x: 14, y: 12, houses: [{ x: 14, y: 12 }] },
    ],
    cityBuildings: [],
    traffic: {
      stats: { active: 0, avgSpeedRatio: 0.3 },
    },
  };
}

describe('MOSCOW_MODERN_GOALS schema', () => {
  test('exports 4 goals with valid schema, exact ids, titles, and rewards', () => {
    expect(Array.isArray(MOSCOW_MODERN_GOALS)).toBe(true);
    expect(MOSCOW_MODERN_GOALS.length).toBe(4);

    const expected = [
      { id: 'moscow_research_t1', title: 'MSU Breakthrough', reward: 150000, t: 2 },
      { id: 'moscow_supply_cars', title: 'Moscow Auto Industry', reward: 250000, t: 100 },
      { id: 'moscow_happiness', title: 'Thriving Metropolis', reward: 300000, t: 70 },
      { id: 'moscow_traffic_flow', title: 'Green-Wave Capital', reward: 350000, t: 65 },
    ];

    const emptyState = {};
    for (let i = 0; i < expected.length; i++) {
      const g = MOSCOW_MODERN_GOALS[i];
      const exp = expected[i];
      expect(g.id).toBe(exp.id);
      expect(g.title).toBe(exp.title);
      expect(typeof g.desc).toBe('string');
      expect(g.desc.length).toBeGreaterThan(0);
      expect(g.reward).toBe(exp.reward);
      expect(typeof g.progress).toBe('function');

      const p = g.progress({ state: emptyState, stats: {} });
      expect(typeof p.v).toBe('number');
      expect(Number.isFinite(p.v)).toBe(true);
      expect(p.t).toBe(exp.t);
    }
  });
});

describe('moscow_research_t1 (MSU Breakthrough)', () => {
  test('starts incomplete and completes once 2 technologies are unlocked', () => {
    const goal = goalById('moscow_research_t1');
    const state = makeBaseState();

    const p0 = goal.progress({ state, stats: {} });
    expect(p0).toEqual({ v: 0, t: 2 });
    expect(p0.v >= p0.t).toBe(false);

    ensureResearchState(state);
    unlockTech(state, TECH_TREE[0].id, { free: true });
    const p1 = goal.progress({ state, stats: {} });
    expect(p1).toEqual({ v: 1, t: 2 });
    expect(p1.v >= p1.t).toBe(false);

    unlockTech(state, TECH_TREE[1].id, { free: true });
    const p2 = goal.progress({ state, stats: {} });
    expect(p2).toEqual({ v: 2, t: 2 });
    expect(p2.v >= p2.t).toBe(true);
  });
});

describe('moscow_supply_cars (Moscow Auto Industry)', () => {
  test('starts incomplete and completes once 100 vehicles are produced', () => {
    const goal = goalById('moscow_supply_cars');
    const state = makeBaseState();

    const p0 = goal.progress({ state, stats: {} });
    expect(p0).toEqual({ v: 0, t: 100 });
    expect(p0.v >= p0.t).toBe(false);

    const sc = ensureSupplyChain(state);
    sc.totalProduced.vehicles = 45;
    const p1 = goal.progress({ state, stats: {} });
    expect(p1).toEqual({ v: 45, t: 100 });
    expect(p1.v >= p1.t).toBe(false);

    sc.totalProduced.vehicles = 100;
    const p2 = goal.progress({ state, stats: {} });
    expect(p2).toEqual({ v: 100, t: 100 });
    expect(p2.v >= p2.t).toBe(true);
  });
});

describe('moscow_happiness (Thriving Metropolis)', () => {
  test('starts incomplete without civic coverage and completes at >= 70% overall happiness', () => {
    const goal = goalById('moscow_happiness');
    const state = makeBaseState();

    const p0 = goal.progress({ state, stats: {} });
    expect(p0.t).toBe(70);
    expect(p0.v).toBe(computeCityHappiness(state).overall);
    expect(p0.v >= p0.t).toBe(false);

    // Provide completed health, education, and recreation coverage plus smooth traffic
    state.cityBuildings.push(
      { id: 1, buildingId: 'hospital', originX: 11, originY: 11, w: 2, h: 2, stage: 3 },
      { id: 2, buildingId: 'university', originX: 12, originY: 10, w: 2, h: 2, stage: 3 },
      { id: 3, buildingId: 'civic_park', originX: 11, originY: 10, w: 2, h: 2, stage: 3 },
    );
    state.research = { educationLevel: 80, unlocked: [] };
    state.traffic.stats.avgSpeedRatio = 0.85;

    const p1 = goal.progress({ state, stats: {} });
    expect(p1.t).toBe(70);
    expect(p1.v).toBe(computeCityHappiness(state).overall);
    expect(p1.v >= p1.t).toBe(true);
  });
});

describe('moscow_traffic_flow (Green-Wave Capital)', () => {
  test('requires at least 150 active vehicles and >= 65% average road speed', () => {
    const goal = goalById('moscow_traffic_flow');
    const state = makeBaseState();

    // Initially 0 active vehicles
    const p0 = goal.progress({ state, stats: {} });
    expect(p0).toEqual({ v: 0, t: 65 });
    expect(p0.v >= p0.t).toBe(false);

    // High speed but below 150 active vehicles -> still 0
    state.traffic.stats.active = 149;
    state.traffic.stats.avgSpeedRatio = 0.92;
    const pLowActive = goal.progress({ state, stats: {} });
    expect(pLowActive).toEqual({ v: 0, t: 65 });
    expect(pLowActive.v >= pLowActive.t).toBe(false);

    // Enough active vehicles but speed below 65% -> incomplete
    state.traffic.stats.active = 180;
    state.traffic.stats.avgSpeedRatio = 0.64;
    const pLowSpeed = goal.progress({ state, stats: {} });
    expect(pLowSpeed).toEqual({ v: 64, t: 65 });
    expect(pLowSpeed.v >= pLowSpeed.t).toBe(false);

    // Exact threshold: 150 active vehicles at 65% speed -> complete
    state.traffic.stats.active = 150;
    state.traffic.stats.avgSpeedRatio = 0.65;
    const pExact = goal.progress({ state, stats: {} });
    expect(pExact).toEqual({ v: 65, t: 65 });
    expect(pExact.v >= pExact.t).toBe(true);

    // Above threshold: 220 active vehicles at 78.4% speed -> complete
    state.traffic.stats.active = 220;
    state.traffic.stats.avgSpeedRatio = 0.784;
    const pAbove = goal.progress({ state, stats: {} });
    expect(pAbove).toEqual({ v: 78, t: 65 });
    expect(pAbove.v >= pAbove.t).toBe(true);
  });
});
