import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { placeCityBuilding, tickCityBuildingConstruction } from '../js/simulation/cityBuildings.js';
import { CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import { findStation } from '../js/simulation/state.js';
import { setSetting } from '../js/simulation/settings.js';
import {
  tileAcceptance,
  recomputeAllAcceptance,
  waitingAmount,
  markPickup,
  cityBuildingEquivPop,
} from '../js/simulation/stations.js';

function setupBusStopNearBuilding(buildingId, opts = {}) {
  const g = flatGame(opts.seed ?? 42);
  expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);
  if (buildingId) {
    const spec = CITY_BUILDING_BY_ID[buildingId];
    const cy = 22 - (spec ? spec.h : 1);
    const placed = placeCityBuilding(g.state, g.state.company, buildingId, 15, cy, 0, opts);
    expect(placed.ok).toBe(true);
  }
  const stopRes = g.buildRoadStop(15, 22, 'bus');
  expect(stopRes.ok).toBe(true);
  const st = findStation(g.state, stopRes.stationId);
  recomputeAllAcceptance(g.state);
  return { g, st };
}

describe('city building cargo acceptance and generation', () => {
  test('completed city building grants PASS/MAIL acceptance and generates waiting PASS cargo compared to empty setup', () => {
    const withBuilding = setupBusStopNearBuilding('highrise_res');
    const withoutBuilding = setupBusStopNearBuilding(null);

    expect(withBuilding.st.accepts.PASS).toBe(true);
    expect(withBuilding.st.accepts.MAIL).toBe(true);
    expect(withoutBuilding.st.accepts.PASS).toBeUndefined();

    // Mark pickup on both stations so selectGoods allows producer delivery
    markPickup(withBuilding.g.state, withBuilding.st, 'PASS', 60);
    markPickup(withoutBuilding.g.state, withoutBuilding.st, 'PASS', 60);

    // Step >256 ticks so the 1/256 tile loop visits all footprint tiles multiple times
    for (let t = 0; t < 512; t++) {
      withBuilding.g.step();
      withoutBuilding.g.step();
    }

    expect(waitingAmount(withoutBuilding.st, 'PASS')).toBe(0);
    expect(waitingAmount(withBuilding.st, 'PASS')).toBeGreaterThan(0);
  });

  test('under-construction city building gives no acceptance until stage 3 completes', () => {
    const g = flatGame(77);
    expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);

    const placed = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 15, 21, 0, { staged: true });
    expect(placed.ok).toBe(true);
    expect(placed.building.stage).toBe(0);

    const stopRes = g.buildRoadStop(15, 22, 'bus');
    expect(stopRes.ok).toBe(true);
    const st = findStation(g.state, stopRes.stationId);

    // Stage 0..2: zero tile acceptance and zero station PASS acceptance
    expect(tileAcceptance(g.state, 15, 21)).toEqual({});
    expect(tileAcceptance(g.state, 16, 21)).toEqual({});
    recomputeAllAcceptance(g.state);
    expect(st.accepts.PASS).toBeUndefined();

    // Advance partway through construction (stage 1 or 2, still < 3)
    for (let i = 0; i < 24; i++) tickCityBuildingConstruction(g.state);
    expect(placed.building.stage).toBeLessThan(3);
    recomputeAllAcceptance(g.state);
    expect(st.accepts.PASS).toBeUndefined();

    // Complete construction (stage 3)
    while (placed.building.stage < 3) tickCityBuildingConstruction(g.state);
    expect(placed.building.stage).toBe(3);
    recomputeAllAcceptance(g.state);
    expect(st.accepts.PASS).toBe(true);
  });

  test('commercial city building adds GOOD acceptance scaled like houses', () => {
    const { g, st } = setupBusStopNearBuilding('retail_strip');
    // retail_strip: 2x1, pop=0, jobs=85 -> equivPop = round(42.5 / 2) = 21 -> level 1 + commercial GOOD
    expect(cityBuildingEquivPop(g.tile(15, 21).building)).toBe(21);
    const tileAcc = tileAcceptance(g.state, 15, 21);
    expect(tileAcc.PASS).toBeGreaterThan(0);
    expect(tileAcc.MAIL).toBeGreaterThan(0);
    expect(tileAcc.GOOD).toBeGreaterThan(0);
    expect(st.accepts.PASS).toBe(true);
    expect(st.accepts.GOOD).toBe(true);
  });

  test('city building generation is deterministic and works in bitcount mode', () => {
    function run(mode) {
      const { g, st } = setupBusStopNearBuilding('highrise_res', { seed: 99 });
      setSetting(g.state, 'townCargogenMode', mode);
      markPickup(g.state, st, 'PASS', 60);
      markPickup(g.state, st, 'MAIL', 60);
      for (let t = 0; t < 1024; t++) g.step();
      return {
        pass: waitingAmount(st, 'PASS'),
        mail: waitingAmount(st, 'MAIL'),
        hash: g.serialize(),
      };
    }

    const a = run('original');
    const b = run('original');
    expect(a).toEqual(b);
    expect(a.pass).toBeGreaterThan(0);

    const bcA = run('bitcount');
    const bcB = run('bitcount');
    expect(bcA).toEqual(bcB);
    expect(bcA.pass).toBeGreaterThan(0);
  });
});
