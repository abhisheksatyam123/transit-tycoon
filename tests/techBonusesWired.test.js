import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { unlockTech, getTechBonuses, ensureResearchState } from '../js/simulation/techTree.js';
import { computeEnvironmentMap } from '../js/simulation/environment.js';
import { placeCityBuilding, tickCityBuildingConstruction } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { createSimWorkerPool } from '../js/workers/simPool.js';
import { extractCompactMap } from '../js/workers/simKernels.js';

function expectFloat32ByteExact(actual, expected) {
  expect(actual instanceof Float32Array).toBe(true);
  expect(expected instanceof Float32Array).toBe(true);
  expect(actual.length).toBe(expected.length);
  const a = new Uint8Array(actual.buffer, actual.byteOffset, actual.byteLength);
  const e = new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== e[i]) {
      throw new Error(`Float32 byte mismatch at byte ${i} (idx ${Math.floor(i / 4)})`);
    }
  }
}

function setupEnvScene(seed = 42) {
  const g = flatGame(seed);
  const s = g.state;
  const W = s.map.width;
  expect(g.buildRoad(10, 22, 30, 22).ok).toBe(true);
  for (let x = 10; x <= 30; x++) {
    s.map.tiles[22 * W + x].roadLanes = 4;
    s.map.tiles[22 * W + x].roadHighway = true;
  }
  s.map.tiles[20 * W + 18].building = { type: 'industry', industryType: 'steel_mill' };
  expect(placeCityBuilding(s, s.company, 'midrise_apts', 12, 21, 0, { free: true }).ok).toBe(true);
  return { g, s, W };
}

describe('wired tech bonuses: noiseMult, pollutionMult, buildSpeedMult', () => {
  test('with no techs unlocked, environment and construction match baseline exactly', async () => {
    const a = setupEnvScene(11);
    const b = setupEnvScene(11);
    ensureResearchState(b.s); // empty unlocked array -> all mults === 1.0

    const envA = computeEnvironmentMap(a.s);
    const envB = computeEnvironmentMap(b.s);
    expect(envB.maxNoise).toBe(envA.maxNoise);
    expect(envB.maxPollution).toBe(envA.maxPollution);
    expectFloat32ByteExact(envB.noise, envA.noise);
    expectFloat32ByteExact(envB.pollution, envA.pollution);

    const pool = createSimWorkerPool({ workerCount: 2 });
    try {
      const parEnv = await pool.computeEnvironmentParallel(b.s);
      expectFloat32ByteExact(parEnv.noise, envA.noise);
      expectFloat32ByteExact(parEnv.pollution, envA.pollution);
    } finally {
      pool.terminate();
    }

    const pA = placeCityBuilding(a.s, a.s.company, 'midrise_apts', 24, 21, 0, { staged: true, free: true });
    const pB = placeCityBuilding(b.s, b.s.company, 'midrise_apts', 24, 21, 0, { staged: true, free: true });
    expect(pA.ok).toBe(true);
    expect(pB.ok).toBe(true);

    for (let t = 0; t < 40; t++) {
      tickCityBuildingConstruction(a.s);
      tickCityBuildingConstruction(b.s);
      expect(pB.building.progress).toBe(pA.building.progress);
      expect(pB.building.stage).toBe(pA.building.stage);
    }
    expect(pB.building.stage).toBe(3);
    expect(pB.building.progress).toBe(100);
  });

  test('noiseMult from urban_planning and green_metropolis reduces road reduces traffic & building noise building noise', () => {
    const { s, W } = setupEnvScene(21);
    const base = computeEnvironmentMap(s);
    const nearRoadIdx = 25 * W + 15; // 3 tiles south of highway (unclamped < 100)
    const bldgIdx = 21 * W + 12;
    expect(base.noise[nearRoadIdx]).toBeGreaterThan(0);
    expect(base.noise[nearRoadIdx]).toBeLessThan(100);
    expect(base.noise[bldgIdx]).toBeGreaterThan(0);

    // Unlock urban_planning (-0.15 noiseMult -> 0.85)
    expect(unlockTech(s, 'urban_planning', { free: true }).ok).toBe(true);
    expect(getTechBonuses(s).noiseMult).toBe(0.85);
    const env1 = computeEnvironmentMap(s);
    expect(env1.noise[nearRoadIdx]).toBeCloseTo(base.noise[nearRoadIdx] * 0.85, 3);
    expect(env1.noise[bldgIdx]).toBeLessThanOrEqual(base.noise[bldgIdx]);
    expect(env1.pollution[nearRoadIdx]).toBe(base.pollution[nearRoadIdx]);

    // Unlock green_metropolis (-0.25 noiseMult -> stacked 0.60)
    expect(unlockTech(s, 'mechanized_farming', { free: true }).ok).toBe(true);
    expect(unlockTech(s, 'higher_education', { free: true }).ok).toBe(true);
    expect(unlockTech(s, 'green_metropolis', { free: true }).ok).toBe(true);
    expect(getTechBonuses(s).noiseMult).toBe(0.6);
    const env2 = computeEnvironmentMap(s);
    expect(env2.noise[nearRoadIdx]).toBeCloseTo(base.noise[nearRoadIdx] * 0.6, 3);
    expect(env2.noise[nearRoadIdx]).toBeLessThan(env1.noise[nearRoadIdx]);
  });

  test('pollutionMult from automation_robotics and green_metropolis reduces industrial & road pollution', () => {
    const { s, W } = setupEnvScene(31);
    const base = computeEnvironmentMap(s);
    const indIdx = 20 * W + 18;
    const roadIdx = 22 * W + 18;
    expect(base.pollution[indIdx]).toBeGreaterThan(0);
    expect(base.pollution[roadIdx]).toBeGreaterThan(0);

    // Unlock prereqs + automation_robotics (-0.20 pollutionMult -> 0.80)
    for (const id of [
      'industrial_metallurgy',
      'urban_planning',
      'bauxite_refining',
      'higher_education',
      'automotive_engineering',
      'semiconductors',
      'automation_robotics',
    ]) {
      expect(unlockTech(s, id, { free: true }).ok).toBe(true);
    }
    expect(getTechBonuses(s).pollutionMult).toBe(0.8);
    const env1 = computeEnvironmentMap(s);
    expect(env1.pollution[indIdx]).toBeCloseTo(base.pollution[indIdx] * 0.8, 3);
    expect(env1.pollution[roadIdx]).toBeLessThan(base.pollution[roadIdx]);

    // Unlock green_metropolis (-0.30 pollutionMult -> stacked 0.50)
    expect(unlockTech(s, 'mechanized_farming', { free: true }).ok).toBe(true);
    expect(unlockTech(s, 'green_metropolis', { free: true }).ok).toBe(true);
    expect(getTechBonuses(s).pollutionMult).toBe(0.5);
    const env2 = computeEnvironmentMap(s);
    expect(env2.pollution[indIdx]).toBeCloseTo(base.pollution[indIdx] * 0.5, 3);
    expect(env2.pollution[roadIdx]).toBeLessThan(env1.pollution[roadIdx]);
  });

  test('worker computeEnvironmentParallel preserves tech noiseMult & pollutionMult byte-for-byte', async () => {
    const { s } = setupEnvScene(41);
    expect(unlockTech(s, 'urban_planning', { free: true }).ok).toBe(true);
    expect(unlockTech(s, 'mechanized_farming', { free: true }).ok).toBe(true);
    expect(unlockTech(s, 'higher_education', { free: true }).ok).toBe(true);
    expect(unlockTech(s, 'green_metropolis', { free: true }).ok).toBe(true);

    const snap = extractCompactMap(s);
    expect(snap.research.unlocked).toContain('green_metropolis');

    const ref = computeEnvironmentMap(s);
    const pool = createSimWorkerPool({ workerCount: 3 });
    try {
      const par = await pool.computeEnvironmentParallel(s);
      expect(par.maxNoise).toBe(ref.maxNoise);
      expect(par.maxPollution).toBe(ref.maxPollution);
      expectFloat32ByteExact(par.noise, ref.noise);
      expectFloat32ByteExact(par.pollution, ref.pollution);
    } finally {
      pool.terminate();
    }
  });

  test('buildSpeedMult from high_density_skyline speeds up tickCityBuildingConstruction', () => {
    const baseGame = flatGame(51);
    const techGame = flatGame(51);
    expect(baseGame.buildRoad(10, 22, 30, 22).ok).toBe(true);
    expect(techGame.buildRoad(10, 22, 30, 22).ok).toBe(true);

    expect(unlockTech(techGame.state, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    expect(unlockTech(techGame.state, 'urban_planning', { free: true }).ok).toBe(true);
    expect(unlockTech(techGame.state, 'high_density_skyline', { free: true }).ok).toBe(true);
    expect(getTechBonuses(techGame.state).buildSpeedMult).toBe(1.2);

    // midrise_apts has buildTicks = 40 (2.5/tick base; 3.0/tick with 1.2x buildSpeedMult)
    const pBase = placeCityBuilding(baseGame.state, baseGame.state.company, 'midrise_apts', 16, 21, 0, {
      staged: true,
      free: true,
    });
    const pTech = placeCityBuilding(techGame.state, techGame.state.company, 'midrise_apts', 16, 21, 0, {
      staged: true,
      free: true,
    });
    expect(pBase.ok).toBe(true);
    expect(pTech.ok).toBe(true);

    // After 1 tick: 2.5 vs 3.0
    tickCityBuildingConstruction(baseGame.state);
    tickCityBuildingConstruction(techGame.state);
    expect(pBase.building.progress).toBe(2.5);
    expect(pTech.building.progress).toBe(3);

    // After 34 total ticks: techGame completes (34 * 3.0 = 102 -> 100), baseGame is at 85 (stage 2)
    for (let t = 1; t < 34; t++) {
      tickCityBuildingConstruction(baseGame.state);
      tickCityBuildingConstruction(techGame.state);
    }
    expect(pTech.building.stage).toBe(3);
    expect(pTech.building.progress).toBe(100);
    expect(pBase.building.stage).toBe(2);
    expect(pBase.building.progress).toBe(85);
  });
});

describe('wired tech gating: buyVehicle & cityBuildings enforcement', () => {
  test('buyVehicle blocks locked transport models when techTreeGating is true and succeeds once unlocked', () => {
    const g = flatGame(77);
    const s = g.state;
    s.date.year = 1970; // both eng_thunder (1958) and trk_heavy (1965) are past introYear
    expect(g.buildRoad(10, 22, 20, 22).ok).toBe(true);
    const dep = g.buildDepot(12, 23, 'road', 1);
    expect(dep.ok).toBe(true);

    setSetting(s, 'techTreeGating', true);

    // Starter truck is unlocked immediately
    const starterDry = g.buyVehicle(dep.depotId, { modelId: 'trk_bulk' }, { dryRun: true });
    expect(starterDry.ok).toBe(true);

    // Locked Heavy Hauler (trk_heavy) is refused on both dryRun and real purchase
    const lockedDry = g.buyVehicle(dep.depotId, { modelId: 'trk_heavy' }, { dryRun: true });
    expect(lockedDry.ok).toBe(false);
    expect(lockedDry.reason).toBe('Requires research: Automotive Engineering');
    expect(lockedDry.error).toBe('Requires research: Automotive Engineering');

    const lockedBuy = g.buyVehicle(dep.depotId, { modelId: 'trk_heavy' });
    expect(lockedBuy.ok).toBe(false);
    expect(lockedBuy.reason).toBe('Requires research: Automotive Engineering');
    expect(s.vehicles.length).toBe(0);

    // Unlock automotive_engineering -> purchase succeeds
    expect(unlockTech(s, 'automotive_engineering', { free: true }).ok).toBe(true);
    const unlockedDry = g.buyVehicle(dep.depotId, { modelId: 'trk_heavy' }, { dryRun: true });
    expect(unlockedDry.ok).toBe(true);
    const unlockedBuy = g.buyVehicle(dep.depotId, { modelId: 'trk_heavy' });
    expect(unlockedBuy.ok).toBe(true);
    expect(s.vehicles.length).toBe(1);
    expect(unlockedBuy.vehicle.modelId).toBe('trk_heavy');
  });

  test('placeCityBuilding enforces isBuildingUnlocked when techTreeGating is true', () => {
    const g = flatGame(78);
    const s = g.state;
    expect(g.buildRoad(10, 22, 24, 22).ok).toBe(true);
    setSetting(s, 'techTreeGating', true);

    const blocked = placeCityBuilding(s, s.company, 'steel_mill', 12, 20, 0, { free: true });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toBe('Requires research: Industrial Metallurgy');

    expect(unlockTech(s, 'industrial_metallurgy', { free: true }).ok).toBe(true);
    const allowed = placeCityBuilding(s, s.company, 'steel_mill', 12, 20, 0, { free: true });
    expect(allowed.ok).toBe(true);
  });
});
