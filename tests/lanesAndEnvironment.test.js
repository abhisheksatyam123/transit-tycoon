/**
 * Package 3 tests: Per-Tile Variable Lane Count (1-6), Junction Turn Restrictions,
 * Road Noise & Industrial Pollution Engine, and Environment Map Overlay.
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import {
  MIN_LANES,
  MAX_LANES,
  TURN_LEFT,
  TURN_STRAIGHT,
  TURN_RIGHT,
  TURN_ALL,
  getRoadLaneCount,
  getTileLaneCapacity,
  addRoadLane,
  removeRoadLane,
  setTurnRestriction,
  isTurnAllowed,
} from '../js/simulation/laneControl.js';
import {
  computeEnvironmentMap,
  getTownEnvironmentReport,
} from '../js/simulation/environment.js';
import { drawEnvironmentOverlay } from '../js/renderer/layers/environmentOverlay.js';
import { Camera } from '../js/renderer/camera.js';

describe('variable road lane count (1-6) and capacity scaling', () => {
  test('getRoadLaneCount and getTileLaneCapacity handle non-road, default, highway, and roundabout tiles', () => {
    expect(getRoadLaneCount(null)).toBe(0);
    expect(getRoadLaneCount({ road: 0 })).toBe(0);
    expect(getTileLaneCapacity({ road: 0 })).toBe(0);

    const normal = { road: 5 };
    expect(getRoadLaneCount(normal)).toBe(2);
    expect(getTileLaneCapacity(normal)).toBe(2);

    const highway = { road: 5, roadHighway: true };
    expect(getRoadLaneCount(highway)).toBe(4);
    expect(getTileLaneCapacity(highway)).toBe(4);

    const roundabout = { road: 15, roadLanes: 3, trafficControl: 'roundabout' };
    expect(getRoadLaneCount(roundabout)).toBe(3);
    expect(getTileLaneCapacity(roundabout)).toBe(4);
  });

  test('addRoadLane increments 2 -> 6, sets roadHighway at >= 4, charges company, and caps at MAX_LANES', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 10, 12, 10).ok).toBe(true);
    const state = g.state;
    const company = state.company;
    const tile = g.tile(11, 10);

    expect(getRoadLaneCount(tile)).toBe(2);
    expect(tile.roadHighway).toBeUndefined();

    const startMoney = company.money;
    // 2 -> 3 (not yet highway)
    const r3 = addRoadLane(state, company, 11, 10);
    expect(r3.ok).toBe(true);
    expect(r3.lanes).toBe(3);
    expect(getRoadLaneCount(tile)).toBe(3);
    expect(getTileLaneCapacity(tile)).toBe(3);
    expect(tile.roadHighway).toBeUndefined();
    expect(company.money).toBe(startMoney - r3.cost);

    // 3 -> 4 (becomes highway)
    const r4 = addRoadLane(state, company, 11, 10);
    expect(r4.ok).toBe(true);
    expect(r4.lanes).toBe(4);
    expect(tile.roadHighway).toBe(true);
    expect(getTileLaneCapacity(tile)).toBe(4);

    // 4 -> 5 -> 6
    expect(addRoadLane(state, company, 11, 10).lanes).toBe(5);
    const r6 = addRoadLane(state, company, 11, 10);
    expect(r6.ok).toBe(true);
    expect(r6.lanes).toBe(MAX_LANES);
    expect(getTileLaneCapacity(tile)).toBe(6);

    // Cannot exceed MAX_LANES
    const overflow = addRoadLane(state, company, 11, 10);
    expect(overflow.ok).toBe(false);
    expect(getRoadLaneCount(tile)).toBe(MAX_LANES);
  });

  test('removeRoadLane decrements down to MIN_LANES, clears roadHighway below 4, and enforces floor', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 12, 12, 12).ok).toBe(true);
    const state = g.state;
    const company = state.company;
    const tile = g.tile(11, 12);

    // Upgrade to 4 lanes first
    addRoadLane(state, company, 11, 12);
    addRoadLane(state, company, 11, 12);
    expect(tile.roadHighway).toBe(true);
    expect(getRoadLaneCount(tile)).toBe(4);

    const moneyBefore = company.money;
    // 4 -> 3 clears roadHighway
    const d3 = removeRoadLane(state, company, 11, 12);
    expect(d3.ok).toBe(true);
    expect(d3.lanes).toBe(3);
    expect(tile.roadHighway).toBeUndefined();
    expect(company.money).toBe(moneyBefore - d3.cost);

    // 3 -> 2 -> 1
    expect(removeRoadLane(state, company, 11, 12).lanes).toBe(2);
    const d1 = removeRoadLane(state, company, 11, 12);
    expect(d1.ok).toBe(true);
    expect(d1.lanes).toBe(MIN_LANES);
    expect(getTileLaneCapacity(tile)).toBe(1);

    // Cannot drop below MIN_LANES
    const underflow = removeRoadLane(state, company, 11, 12);
    expect(underflow.ok).toBe(false);
    expect(getRoadLaneCount(tile)).toBe(MIN_LANES);
  });

  test('addRoadLane and removeRoadLane reject non-road tiles, out-of-bounds, and broke company', () => {
    const g = flatGame();
    const state = g.state;
    const company = state.company;
    expect(addRoadLane(state, company, -1, 0).ok).toBe(false);
    expect(removeRoadLane(state, company, 999, 999).ok).toBe(false);
    expect(addRoadLane(state, company, 5, 5).ok).toBe(false); // grass, no road

    expect(g.buildRoad(6, 6, 7, 6).ok).toBe(true);
    company.money = 0;
    expect(addRoadLane(state, company, 6, 6).ok).toBe(false);
    expect(removeRoadLane(state, company, 6, 6).ok).toBe(false);
  });
});

describe('junction turn restrictions', () => {
  test('setTurnRestriction stores lazily on tile.turnRules and deletes when reset to TURN_ALL', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 10, 14, 10).ok).toBe(true);
    expect(g.buildRoad(12, 8, 12, 12).ok).toBe(true);
    const tile = g.tile(12, 10);

    expect(tile.turnRules).toBeUndefined();
    expect(isTurnAllowed(tile, 'N', 'S')).toBe(true);
    expect(isTurnAllowed(tile, 'N', 'E')).toBe(true);
    expect(isTurnAllowed(tile, 'N', 'W')).toBe(true);

    // Restrict N approach to straight only
    const res = setTurnRestriction(g.state, 12, 10, 'N', TURN_STRAIGHT);
    expect(res.ok).toBe(true);
    expect(tile.turnRules).toEqual({ N: TURN_STRAIGHT });

    // Also restrict E approach to right only
    expect(setTurnRestriction(g.state, 12, 10, 'E', TURN_RIGHT).ok).toBe(true);
    expect(tile.turnRules).toEqual({ N: TURN_STRAIGHT, E: TURN_RIGHT });

    // Reset N to TURN_ALL -> only E remains
    expect(setTurnRestriction(g.state, 12, 10, 'N', TURN_ALL).ok).toBe(true);
    expect(tile.turnRules).toEqual({ E: TURN_RIGHT });

    // Reset E to TURN_ALL -> turnRules property deleted completely
    expect(setTurnRestriction(g.state, 12, 10, 'E', TURN_ALL).ok).toBe(true);
    expect(tile.turnRules).toBeUndefined();
  });

  test('isTurnAllowed evaluates left, straight, right, and U-turn accurately for N, E, S, W approaches', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 10, 14, 10).ok).toBe(true);
    expect(g.buildRoad(12, 8, 12, 12).ok).toBe(true);
    const tile = g.tile(12, 10);

    // Approach from N (heading South): Left=E, Straight=S, Right=W, U-turn=N
    setTurnRestriction(g.state, 12, 10, 'N', TURN_LEFT | TURN_STRAIGHT);
    expect(isTurnAllowed(tile, 'N', 'E')).toBe(true);  // left
    expect(isTurnAllowed(tile, 'N', 'S')).toBe(true);  // straight
    expect(isTurnAllowed(tile, 'N', 'W')).toBe(false); // right disallowed
    expect(isTurnAllowed(tile, 'N', 'N')).toBe(false); // U-turn disallowed

    // Approach from E (heading West): Left=S, Straight=W, Right=N, U-turn=E
    setTurnRestriction(g.state, 12, 10, 'E', TURN_RIGHT);
    expect(isTurnAllowed(tile, 'E', 'N')).toBe(true);  // right
    expect(isTurnAllowed(tile, 'E', 'W')).toBe(false); // straight
    expect(isTurnAllowed(tile, 'E', 'S')).toBe(false); // left
    expect(isTurnAllowed(tile, 'E', 'E')).toBe(false); // U-turn

    // Approach from S (heading North): Left=W, Straight=N, Right=E, U-turn=S
    setTurnRestriction(g.state, 12, 10, 'S', TURN_LEFT);
    expect(isTurnAllowed(tile, 'S', 'W')).toBe(true);  // left
    expect(isTurnAllowed(tile, 'S', 'N')).toBe(false); // straight
    expect(isTurnAllowed(tile, 'S', 'E')).toBe(false); // right
    expect(isTurnAllowed(tile, 'S', 'S')).toBe(false); // U-turn

    // Approach from W (heading East): Left=N, Straight=E, Right=S, U-turn=W
    setTurnRestriction(g.state, 12, 10, 'W', TURN_STRAIGHT | TURN_RIGHT);
    expect(isTurnAllowed(tile, 'W', 'E')).toBe(true);  // straight
    expect(isTurnAllowed(tile, 'W', 'S')).toBe(true);  // right
    expect(isTurnAllowed(tile, 'W', 'N')).toBe(false); // left
    expect(isTurnAllowed(tile, 'W', 'W')).toBe(false); // U-turn
  });

  test('setTurnRestriction rejects invalid direction, non-road tile, and out-of-bounds', () => {
    const g = flatGame();
    expect(g.buildRoad(10, 10, 12, 10).ok).toBe(true);
    expect(setTurnRestriction(g.state, 11, 10, 'NE', TURN_LEFT).ok).toBe(false);
    expect(setTurnRestriction(g.state, 5, 5, 'N', TURN_LEFT).ok).toBe(false);
    expect(setTurnRestriction(g.state, -1, 10, 'N', TURN_LEFT).ok).toBe(false);
  });
});

describe('road noise and industrial pollution engine', () => {
  test('computeEnvironmentMap produces higher noise near highways & heavy traffic than quiet roads', () => {
    const g = flatGame(32, 32);
    const W = g.state.map.width;
    // Quiet 2-lane road at y=6
    expect(g.buildRoad(6, 6, 10, 6).ok).toBe(true);
    // 6-lane highway with heavy traffic at y=22
    expect(g.buildRoad(6, 22, 10, 22).ok).toBe(true);
    const carCounts = new Float32Array(W * g.state.map.height);
    for (let x = 6; x <= 10; x++) {
      const t = g.tile(x, 22);
      t.roadLanes = 6;
      t.roadHighway = true;
      carCounts[22 * W + x] = 5;
    }

    const env = computeEnvironmentMap(g.state, carCounts);
    expect(env.width).toBe(W);
    expect(env.height).toBe(g.state.map.height);
    expect(env.maxNoise).toBeGreaterThan(0);
    expect(env.maxNoise).toBeLessThanOrEqual(100);

    const quietNoise = env.noise[6 * W + 8];
    const highwayNoise = env.noise[22 * W + 8];
    const emptyNoise = env.noise[14 * W + 28];

    expect(highwayNoise).toBeGreaterThan(quietNoise);
    expect(quietNoise).toBeGreaterThan(emptyNoise);
    expect(emptyNoise).toBe(0);

    // Deterministic repeatability
    const env2 = computeEnvironmentMap(g.state, carCounts);
    expect(env2.noise[22 * W + 8]).toBe(highwayNoise);
    expect(env2.pollution[22 * W + 8]).toBe(env.pollution[22 * W + 8]);
  });

  test('computeEnvironmentMap generates higher pollution near heavy industries and damps near trees', () => {
    const g = flatGame(32, 32);
    const W = g.state.map.width;
    g.state.industries.push({ id: 77, type: 'steel_mill', x: 10, y: 10 });
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        g.tile(10 + dx, 10 + dy).building = { type: 'industry', industryId: 77 };
      }
    }

    // Place a dense forest buffer on the east side (x=14..15) while leaving the west side (x=8) open grass
    for (let y = 9; y <= 13; y++) {
      g.tile(14, y).terrain = 'forest';
      g.tile(15, y).terrain = 'forest';
    }

    const env = computeEnvironmentMap(g.state);
    expect(env.maxPollution).toBeGreaterThan(0);
    expect(env.maxPollution).toBeLessThanOrEqual(100);

    const indCenter = env.pollution[11 * W + 11];
    const openSide = env.pollution[11 * W + 8];   // 2 tiles west of industry (open grass)
    const treeSide = env.pollution[11 * W + 14];  // 2 tiles east of industry (forest)
    const farAway = env.pollution[28 * W + 28];

    expect(indCenter).toBeGreaterThan(openSide);
    expect(openSide).toBeGreaterThan(treeSide);
    expect(treeSide).toBeGreaterThan(farAway);
    expect(farAway).toBe(0);
  });

  test('getTownEnvironmentReport lowers growthMultiplier under heavy noise and pollution', () => {
    const g = flatGame(40, 40);
    const W = g.state.map.width;

    // Clean town in the top-left corner
    const cleanTown = {
      id: 1,
      name: 'Greenvale',
      x: 5,
      y: 5,
      houses: [{ x: 4, y: 5 }, { x: 6, y: 5 }, { x: 5, y: 4 }, { x: 5, y: 6 }],
    };

    // Polluted & noisy town in the bottom-right corner
    const dirtyTown = {
      id: 2,
      name: 'Smogton',
      x: 28,
      y: 28,
      houses: [{ x: 27, y: 28 }, { x: 29, y: 28 }, { x: 28, y: 27 }, { x: 28, y: 29 }],
    };

    // Surround dirtyTown with 6-lane congested highway and heavy industry
    expect(g.buildRoad(25, 28, 31, 28).ok).toBe(true);
    const carCounts = new Float32Array(W * g.state.map.height);
    for (let x = 25; x <= 31; x++) {
      g.tile(x, 28).roadLanes = 6;
      g.tile(x, 28).roadHighway = true;
      carCounts[28 * W + x] = 6;
    }
    g.state.industries.push({ id: 88, type: 'refinery', x: 27, y: 25 });
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        g.tile(27 + dx, 25 + dy).building = { type: 'industry', industryId: 88 };
      }
    }

    const env = computeEnvironmentMap(g.state, carCounts);
    const cleanReport = getTownEnvironmentReport(g.state, cleanTown, env);
    const dirtyReport = getTownEnvironmentReport(g.state, dirtyTown, env);

    expect(cleanReport.avgNoise).toBe(0);
    expect(cleanReport.avgPollution).toBe(0);
    expect(cleanReport.growthMultiplier).toBe(1.1);

    expect(dirtyReport.avgNoise).toBeGreaterThan(30);
    expect(dirtyReport.avgPollution).toBeGreaterThan(30);
    expect(dirtyReport.growthMultiplier).toBeLessThan(cleanReport.growthMultiplier);
    expect(dirtyReport.growthMultiplier).toBeGreaterThanOrEqual(0.65);
    expect(dirtyReport.growthMultiplier).toBeLessThanOrEqual(1.1);
  });
});

describe('environment map overlay renderer', () => {
  test('drawEnvironmentOverlay renders culled isometric diamonds in noise, pollution, and both modes', () => {
    const g = flatGame(24, 24);
    expect(g.buildRoad(8, 8, 12, 8).ok).toBe(true);
    g.tile(10, 8).roadLanes = 6;
    g.tile(10, 8).roadHighway = true;
    g.tile(10, 10).building = { type: 'industry' };

    const cam = new Camera();
    cam.setMap(24, 24);
    cam.setViewport(800, 600);
    cam.centerOn(10, 9);

    const makeMockCtx = () => {
      const fills = [];
      return {
        fills,
        fillStyle: '',
        save() {},
        restore() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        fill() { fills.push(this.fillStyle); },
      };
    };

    const ctxOff = makeMockCtx();
    drawEnvironmentOverlay(ctxOff, g.state, cam, { enabled: false });
    expect(ctxOff.fills.length).toBe(0);

    const ctxNoise = makeMockCtx();
    drawEnvironmentOverlay(ctxNoise, g.state, cam, { mode: 'noise' });
    expect(ctxNoise.fills.length).toBeGreaterThan(0);

    const ctxPoll = makeMockCtx();
    drawEnvironmentOverlay(ctxPoll, g.state, cam, { mode: 'pollution' });
    expect(ctxPoll.fills.length).toBeGreaterThan(0);

    const ctxBoth = makeMockCtx();
    drawEnvironmentOverlay(ctxBoth, g.state, cam, { mode: 'both', range: { x0: 9, x1: 11, y0: 8, y1: 10 } });
    expect(ctxBoth.fills.length).toBeGreaterThan(0);
    expect(ctxBoth.fills.length).toBeLessThanOrEqual(9); // culled to 3x3 range
  });
});
