import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { makeRng } from '../js/simulation/rng.js';
import { setSetting } from '../js/simulation/settings.js';
import { recomputePopulation, townHousePopulation, tileHasSpecialInfra, placeHouse, layStreet } from '../js/simulation/towns.js';
import { updatePopulation } from '../js/simulation/population.js';
import { recomputeWorkforce } from '../js/simulation/workforce.js';
import { updateCitizenNeeds, FOOD_PER_100 } from '../js/simulation/citizenNeeds.js';
import { computeRciDemand, WORKER_SHARE } from '../js/simulation/cityDemand.js';
import { ottdGrowthPeriod, ottdGrowthChance } from '../js/simulation/loco/townGrow.js';
import { placeLargeHouse } from '../js/simulation/largeHouses.js';
import { paintZoneRect } from '../js/simulation/zoning.js';
import { validateBuildingPlacement, placeCityBuilding } from '../js/simulation/cityBuildings.js';
import { setTurnRestriction, TURN_LEFT, TURN_RIGHT, TURN_STRAIGHT } from '../js/simulation/laneControl.js';
import { findPath } from '../js/simulation/pathfinder.js';
import { linkTiles } from '../js/simulation/network.js';
import { vehicleTick } from '../js/simulation/movement.js';
import { beginOccupancy, releaseOccupancy } from '../js/simulation/blocking.js';
import { overtakeTick } from '../js/simulation/roadOvertake.js';
import { isLevelCrossing } from '../js/simulation/levelCrossing.js';
import { shipLinkOk, shipGoals, shipStopAt } from '../js/simulation/shipPath.js';
import { AIRPORT_CAPACITY } from '../js/simulation/airportFsa.js';
import { MINIMAP } from '../js/renderer/palette.js';
import { tileToMinimapPx } from '../js/renderer/minimap.js';
import {
  MINIMAP_LENSES,
  hitTestMinimapAlert,
  drawMinimapLensOverlay,
} from '../js/ui/minimapLenses.js';
import { VEHICLE_COLORS } from '../js/ui/windows/map.js';

function flatMap(w, h, terrain = 'grass', height = 1) {
  const tiles = [];
  for (let i = 0; i < w * h; i++) {
    tiles.push({ terrain, height, road: 0, rail: 0, building: null, owner: null });
  }
  return { width: w, height: h, tiles };
}

function makeMockCtx() {
  const ops = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
    fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: ctx.fillStyle }); },
    clearRect() {},
    ops,
  };
  return ctx;
}

describe('Wave 23: Towns, Traffic, Ships, Aviation & Minimap/Lenses', () => {
  test('1. Residential cityBuildings are not double-counted in workforce, citizenNeeds, population, and cityDemand', () => {
    const map = flatMap(20, 20);
    // Lay a road next to (5, 5) for city building placement
    linkTiles(map, 'road', 4, 5, 5, 5);
    const state = {
      map,
      tick: 100,
      date: { year: 1980, month: 5, day: 1 },
      towns: [{ id: 1, name: 'Testburg', x: 5, y: 5, population: 0, houses: [] }],
      cityBuildings: [],
      stations: [],
      vehicles: [],
      company: { money: 1e7, id: null },
      settings: {
        workforce: true,
        citizenNeeds: true,
        populationDynamics: true,
        rciDemand: true,
        infiniteMoney: true,
      },
    };
    const rng = makeRng(42);
    // Place 1 town house (level 2 -> base 40 + variant%5)
    expect(placeHouse(state, rng, state.towns[0], 6, 5, 2)).toBe(true);
    const housePopOnly = recomputePopulation(state, state.towns[0]);
    expect(housePopOnly).toBeGreaterThanOrEqual(40);
    expect(townHousePopulation(state, state.towns[0])).toBe(housePopOnly);

    // Place a completed residential city building (cottage) adjacent to road at (4, 6)
    const placed = placeCityBuilding(state, state.company, 'cottage', 4, 6, 0, { free: true, staged: false });
    expect(placed.ok).toBe(true);
    const bPop = placed.building.pop;
    expect(bPop).toBeGreaterThan(0);

    // UI total on town.population includes both house pop + residential city building pop
    expect(state.towns[0].population).toBe(housePopOnly + bPop);
    // House-only helper excludes the residential city building
    expect(townHousePopulation(state, state.towns[0])).toBe(housePopOnly);

    // Workforce: totalWorkers should count housePopOnly + bPop ONCE (not housePopOnly + 2*bPop)
    const wf = recomputeWorkforce(state);
    const expectedWorkers = Math.round(bPop * WORKER_SHARE) + Math.round(housePopOnly * WORKER_SHARE);
    expect(wf.totalWorkers).toBe(expectedWorkers);

    // CitizenNeeds: food demand should count housePopOnly + bPop ONCE
    const cn = updateCitizenNeeds(state);
    const expectedFood = Math.round((bPop * FOOD_PER_100) / 100) + Math.round((housePopOnly * FOOD_PER_100) / 100);
    expect(cn.food.demand).toBe(expectedFood);

    // Population dynamics: byTown capacity is housePopOnly, byBuilding capacity is bPop
    const popRec = updatePopulation(state);
    expect(popRec.byTown['t1'].capacity).toBe(housePopOnly);
    expect(popRec.byBuilding['b' + placed.building.id].capacity).toBe(bPop);

    // CityDemand: townPop excludes residential cityBuildings already counted in residents
    const rci = computeRciDemand(state);
    expect(rci.residents).toBe(bPop);
    expect(rci.townPop).toBe(housePopOnly);
  });

  test('2. OpenTTD growth chance is inverted so shorter ottdGrowthPeriod yields higher growth chance', () => {
    const town = { id: 1, houses: new Array(20), fundMonths: 0 };
    const p1 = ottdGrowthPeriod(town, 1);
    const p3 = ottdGrowthPeriod(town, 3);
    const p5 = ottdGrowthPeriod(town, 5);
    expect(p1).toBeGreaterThan(p3);
    expect(p3).toBeGreaterThan(p5);

    const c0 = ottdGrowthChance(town, 0);
    const c1 = ottdGrowthChance(town, 1);
    const c3 = ottdGrowthChance(town, 3);
    const c5 = ottdGrowthChance(town, 5);
    expect(c1).toBeGreaterThan(c0);
    expect(c3).toBeGreaterThan(c1);
    expect(c5).toBeGreaterThan(c3);

    const fundedTown = { id: 2, houses: new Array(20), fundMonths: 3 };
    expect(ottdGrowthChance(fundedTown, 1)).toBeGreaterThan(c1);
    expect(ottdGrowthChance(fundedTown, 0)).toBeGreaterThan(c0);
  });

  test('3. tileHasSpecialInfra blocks placements over aqueducts, viaducts, bridges, and tunnels', () => {
    const map = flatMap(12, 12);
    linkTiles(map, 'road', 2, 2, 3, 2);
    map.tiles[3 * 12 + 3].aqueduct = { role: 'deck', axis: 'x' };
    map.tiles[3 * 12 + 4].bridgeDeck = 2;
    map.tiles[3 * 12 + 5].overBridge = true;
    map.tiles[3 * 12 + 6].playerBridge = { id: 1 };
    map.tiles[3 * 12 + 7].playerTunnel = { id: 2 };
    map.tiles[3 * 12 + 8].tunnel = { id: 3 };

    expect(tileHasSpecialInfra(map.tiles[3 * 12 + 3])).toBe(true);
    expect(tileHasSpecialInfra(map.tiles[3 * 12 + 4])).toBe(true);
    expect(tileHasSpecialInfra(map.tiles[3 * 12 + 5])).toBe(true);
    expect(tileHasSpecialInfra(map.tiles[3 * 12 + 6])).toBe(true);
    expect(tileHasSpecialInfra(map.tiles[3 * 12 + 7])).toBe(true);
    expect(tileHasSpecialInfra(map.tiles[3 * 12 + 8])).toBe(true);
    expect(tileHasSpecialInfra(map.tiles[5 * 12 + 5])).toBe(false);

    const state = {
      map,
      date: { year: 1990, month: 1, day: 1 },
      towns: [{ id: 1, x: 3, y: 3, houses: [] }],
      settings: { largeHouses: true },
    };
    const rng = makeRng(7);

    // placeHouse blocked on aqueduct & viaduct
    expect(placeHouse(state, rng, state.towns[0], 3, 3, 1)).toBe(false);
    expect(placeHouse(state, rng, state.towns[0], 4, 3, 1)).toBe(false);
    // layStreet stops before aqueduct
    expect(layStreet(state, [{ x: 2, y: 3 }, { x: 3, y: 3 }])).toBe(1);
    // paintZoneRect skips all special infra tiles
    const zoned = paintZoneRect(state, 3, 3, 8, 3, 'R');
    expect(zoned.painted).toBe(0);
    // validateBuildingPlacement rejects aqueduct and viaduct
    expect(validateBuildingPlacement(state, 'cottage', 3, 3).ok).toBe(false);
    expect(validateBuildingPlacement(state, 'cottage', 4, 3).ok).toBe(false);
    // placeLargeHouse cannot cover aqueduct tile even with forced RNG
    const alwaysRng = { chance: () => true, int: () => 0 };
    expect(placeLargeHouse(state, alwaysRng, state.towns[0], 3, 3, 1, 1990)).toBe(false);
  });

  test('4. Junction turn restrictions are enforced in road pathfinding and linkOk', () => {
    // Build a 3x3 cross road at (2, 2):
    // N=(2,1), S=(2,3), W=(1,2), E=(3,2), plus a detour loop via (2,1)-(3,1)-(3,2)
    const map = flatMap(6, 6);
    linkTiles(map, 'road', 2, 1, 2, 2);
    linkTiles(map, 'road', 2, 2, 2, 3);
    linkTiles(map, 'road', 1, 2, 2, 2);
    linkTiles(map, 'road', 2, 2, 3, 2);
    const state = { map };

    // Entering (2,2) from N (heading S): E is LEFT, S is STRAIGHT, W is RIGHT
    // Allow ONLY straight (forbid left turn to E=(3,2))
    expect(setTurnRestriction(state, 2, 2, 'N', TURN_STRAIGHT).ok).toBe(true);

    // Direct route from (2,1) to (3,2) through (2,2) is forbidden!
    expect(findPath(map, { x: 2, y: 1 }, [{ x: 3, y: 2 }], 'road')).toBeNull();
    // Straight route from (2,1) to (2,3) through (2,2) is still allowed
    const straight = findPath(map, { x: 2, y: 1 }, [{ x: 2, y: 3 }], 'road');
    expect(straight).toEqual([{ x: 2, y: 1 }, { x: 2, y: 2 }, { x: 2, y: 3 }]);

    // Allowing LEFT permits (2,1) -> (2,2) -> (3,2)
    expect(setTurnRestriction(state, 2, 2, 'N', TURN_STRAIGHT | TURN_LEFT).ok).toBe(true);
    const leftTurn = findPath(map, { x: 2, y: 1 }, [{ x: 3, y: 2 }], 'road');
    expect(leftTurn).toEqual([{ x: 2, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }]);

    // linkOk in movement.js: if turn restriction is added AFTER path was planned, vehicle replans instead of taking illegal turn
    expect(setTurnRestriction(state, 2, 2, 'N', TURN_RIGHT).ok).toBe(true);
    const fullState = {
      map,
      tick: 1,
      date: { year: 1990, month: 1, day: 1 },
      stations: [{ id: 10, x: 3, y: 2, tiles: [{ x: 3, y: 2, kind: 'road' }] }],
      depots: [],
      vehicles: [],
      news: [],
      settings: {},
    };
    map.tiles[2 * 6 + 3].building = { type: 'station', kind: 'road', stationId: 10 };
    const v = {
      id: 1, kind: 'road', state: 'running', modelId: 'bus_1',
      tx: 2, ty: 1, progress: 0.99, speed: 0.1, maxSpeed: 0.1,
      path: [{ x: 2, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }],
      pathIndex: 0,
      history: [{ x: 2, y: 1 }],
      orders: [{ stationId: 10 }],
      orderIndex: 0,
      cargo: 0, capacity: 20, cargoId: 'PASS',
    };
    fullState.vehicles.push(v);
    const occ = beginOccupancy(fullState);
    try {
      vehicleTick({ state: fullState, occupancy: occ, emit: () => {} }, v);
    } finally {
      releaseOccupancy(occ);
    }
    // Entering (2,2) triggers linkOk check for (2,2)->(3,2), which fails and marks vehicle lost (no alternate route)
    expect(v.tx).toBe(2);
    expect(v.ty).toBe(2);
    expect(v.state).toBe('lost');
  });

  test('5. Keep-Clear junction preserves exit blocker vehicle ID instead of TRAFFIC_HOLD for deadlock escape', () => {
    const map = flatMap(8, 8);
    // Horizontal road (1,2)-(2,2)-(3,2)-(4,2), with Keep-Clear on (2,2)
    linkTiles(map, 'road', 1, 2, 2, 2);
    linkTiles(map, 'road', 2, 2, 3, 2);
    linkTiles(map, 'road', 3, 2, 4, 2);
    map.tiles[2 * 8 + 2].keepClear = 1;

    const state = {
      map,
      tick: 10,
      date: { year: 1990, month: 1, day: 1 },
      stations: [],
      depots: [],
      vehicles: [],
      settings: {},
    };
    const v1 = {
      id: 1, kind: 'road', state: 'running', modelId: 'bus_1',
      tx: 1, ty: 2, progress: 0.34, speed: 0.1, maxSpeed: 0.1,
      path: [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }],
      pathIndex: 0, history: [{ x: 1, y: 2 }], orders: [], orderIndex: 0,
    };
    const v2 = {
      id: 2, kind: 'road', state: 'stopped', modelId: 'bus_1',
      tx: 3, ty: 2, progress: 0, speed: 0, maxSpeed: 0.1,
      path: [{ x: 3, y: 2 }, { x: 4, y: 2 }],
      pathIndex: 0, history: [{ x: 3, y: 2 }], orders: [], orderIndex: 0,
    };
    state.vehicles.push(v1, v2);
    const occ = beginOccupancy(state);
    try {
      vehicleTick({ state, occupancy: occ, emit: () => {} }, v1);
    } finally {
      releaseOccupancy(occ);
    }
    // v1 is held by Keep-Clear exit blocker v2 (id: 2), NOT negative TRAFFIC_HOLD (-1)
    expect(v1.blockedBy).toBe(2);
    expect(v1.blockedTicks).toBe(1);
  });

  test('6. overtakeTick aborts overtaking at junctions, traffic controls, and level crossings', () => {
    const map = flatMap(8, 8);
    // Straight road (1,2)-(2,2)-(3,2) with a T-junction at (3,2)-(3,3)
    linkTiles(map, 'road', 1, 2, 2, 2);
    linkTiles(map, 'road', 2, 2, 3, 2);
    linkTiles(map, 'road', 3, 2, 3, 3);
    const state = { map, settings: { roadOvertaking: true } };
    const ctx = { state };

    // Approaching junction (3,2) from (2,2): next tile is not a plainRoadTile -> abort!
    const vJunc = {
      id: 1, kind: 'road', tx: 2, ty: 2, overtakeId: 9, overtakeCtr: 5,
      path: [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }], pathIndex: 1,
    };
    overtakeTick(ctx, vJunc);
    expect(vJunc.overtakeId).toBeUndefined();

    // Approaching a level crossing on a straight road -> abort!
    const map2 = flatMap(8, 8);
    linkTiles(map2, 'road', 1, 2, 2, 2);
    linkTiles(map2, 'road', 2, 2, 3, 2);
    map2.tiles[2 * 8 + 3].rail = 5; // N-S rail crossing
    const vCross = {
      id: 2, kind: 'road', tx: 2, ty: 2, overtakeId: 9, overtakeCtr: 5,
      path: [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }], pathIndex: 1,
    };
    overtakeTick({ state: { map: map2, settings: { roadOvertaking: true } } }, vCross);
    expect(vCross.overtakeId).toBeUndefined();
  });

  test('7. isLevelCrossing excludes grade-separated viaducts and bridges', () => {
    expect(isLevelCrossing({ road: 10, rail: 5 })).toBe(true);
    expect(isLevelCrossing({ road: 10, rail: 5, gradeSep: true })).toBe(false);
    expect(isLevelCrossing({ road: 10, rail: 5, tunnel: true })).toBe(false);
    expect(isLevelCrossing({ road: 10, rail: 5, overBridge: true })).toBe(false);
    expect(isLevelCrossing({ road: 10, rail: 5, bridgeDeck: 2 })).toBe(false);
  });

  test('8. shipLinkOk enforces height/aqueduct/diagonal rules and shipGoals/shipStopAt reject aqueducts', () => {
    const map = flatMap(6, 6, 'water', 0);
    // Canal tile at (2,2) height 2 next to canal tile (1,2) height 0 (no lock)
    map.tiles[2 * 6 + 1].canal = true;
    map.tiles[2 * 6 + 2].canal = true;
    map.tiles[2 * 6 + 2].height = 2;
    const shipMismatch = { path: [{ x: 1, y: 2 }, { x: 2, y: 2 }], pathIndex: 0 };
    expect(shipLinkOk(map, shipMismatch)).toBe(false);

    // Diagonal step cutting across a land corner (3,3) -> (4,4) where (4,3) is land
    map.tiles[3 * 6 + 4].terrain = 'grass';
    const shipDiag = { path: [{ x: 3, y: 3 }, { x: 4, y: 4 }], pathIndex: 0 };
    expect(shipLinkOk(map, shipDiag, true)).toBe(false);

    // Dock at (1,4) with adjacent elevated aqueduct tile at (2,4) and normal water at (1,3)
    map.tiles[4 * 6 + 1].terrain = 'grass';
    map.tiles[4 * 6 + 1].building = { type: 'station', kind: 'dock', stationId: 50 };
    map.tiles[4 * 6 + 2].aqueduct = { role: 'deck', axis: 'x', height: 2 };
    const st = { id: 50, tiles: [{ x: 1, y: 4, kind: 'dock' }] };
    const goals = shipGoals(map, st);
    expect(goals.some((g) => g.x === 2 && g.y === 4)).toBe(false);
    expect(goals.some((g) => g.x === 1 && g.y === 3)).toBe(true);

    // Ship on elevated aqueduct tile (2,4) cannot stop at dock (1,4)
    expect(shipStopAt({ map }, { tx: 2, ty: 4 }, { stationId: 50 })).toBeNull();
    // Ship on normal water (1,3) CAN stop at dock (1,4)
    expect(shipStopAt({ map }, { tx: 1, ty: 3 }, { stationId: 50 })).toEqual({ id: 50 });
  });

  test('9. Commuter airport capacity aligns with COMMUTER_LAYOUT (2 terminals)', () => {
    expect(AIRPORT_CAPACITY.commuter.terminals).toBe(2);
    expect(AIRPORT_CAPACITY.commuter.helipads).toBe(2);
  });

  test('10. Minimap isometric alignment, Phase C palette/utility lens, roadLanes & CITY_BUILDING_BY_ID detection, and ship map color', () => {
    // Phase C palette colors & map window ship color
    expect(MINIMAP.utility).toBeTruthy();
    expect(MINIMAP.rco).toBeTruthy();
    expect(MINIMAP.cityIndustrial).toBeTruthy();
    expect(MINIMAP.viaduct).toBeTruthy();
    expect(VEHICLE_COLORS.ship).toBeTruthy();
    expect(MINIMAP_LENSES).toContain('utility');

    // Isometric projection alignment for hitTestMinimapAlert
    const map = flatMap(10, 10);
    map.tiles[2 * 10 + 3].road = 10;
    map.tiles[2 * 10 + 3].roadLanes = 4; // high-noise road via roadLanes
    map.tiles[4 * 10 + 5].building = { type: 'city', id: 7, buildingId: 'steel_mill' }; // industrial via CITY_BUILDING_BY_ID
    const state = {
      map,
      tick: 12,
      cityBuildings: [{ id: 7, buildingId: 'steel_mill', originX: 5, originY: 4, stage: 3 }],
      supplyChain: { shortages: [{ id: 7, buildingId: 'steel_mill', missing: ['coal'] }] },
      utilityLinks: {
        links: [{ id: 1, kind: 'power_line', tiles: [{ x: 1, y: 1 }, { x: 3, y: 1 }] }],
      },
      factoryConduits: {
        links: [{ id: 2, kind: 'conveyor', tiles: [{ x: 5, y: 4 }, { x: 6, y: 4 }] }],
      },
    };
    const canvasW = 200, canvasH = 100;
    const expectedPx = tileToMinimapPx(5, 4, 10, 10, canvasW, canvasH);
    const hit = hitTestMinimapAlert(state, 'default', expectedPx.x, expectedPx.y, canvasW, canvasH);
    expect(hit).toMatchObject({ x: 5, y: 4, kind: 'shortage' });
    // Old non-isometric planar point (100, 40) is NOT the alert pin
    expect(Math.hypot(expectedPx.x - 100, expectedPx.y - 40)).toBeGreaterThan(5);

    // Environment lens detects roadLanes >= 4 and CITY_BUILDING_BY_ID industrial building
    const envCtx = makeMockCtx();
    drawMinimapLensOverlay(envCtx, state, 'environment', canvasW, canvasH, 12);
    const envRects = envCtx.ops.filter((o) => o.op === 'fillRect');
    expect(envRects.some((r) => r.fillStyle.includes('168, 85, 247'))).toBe(true); // steel_mill
    expect(envRects.some((r) => r.fillStyle.includes('245, 158, 11'))).toBe(true); // 4-lane road

    // Utility lens renders utilityLinks and factoryConduits
    const utilCtx = makeMockCtx();
    drawMinimapLensOverlay(utilCtx, state, 'utility', canvasW, canvasH, 12);
    const strokes = utilCtx.ops.filter((o) => o.op === 'stroke');
    expect(strokes.some((s) => s.strokeStyle === '#facc15')).toBe(true); // power_line
    expect(strokes.some((s) => s.strokeStyle === '#a855f7')).toBe(true); // conveyor
  });
});
