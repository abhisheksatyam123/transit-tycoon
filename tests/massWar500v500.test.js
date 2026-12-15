/**
 * Wave 17D: Live 500 vs 500 Mass War Simulation Benchmark & Regression Suite.
 *
 * Verifies:
 *  - `game.civSpawnMassWar({ perSide: 500 })` spawns 1,000 combined-arms units
 *    (500 Blue Coalition vs 500 Red Dominion) in `war` diplomacy stance.
 *  - Multi-tick `tickCivRts(state, 0.25)` simulation (120+ ticks) executes active
 *    combat with casualties on both sides, in-flight projectiles, General/Monk/Supply
 *    Wagon mechanics, zero `NaN` unit positions/HPs, and fast O(N) spatial-hash performance.
 */
import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { CIV_RTS_MODE_SETTINGS } from '../js/simulation/settings.js';
import { tickCivRts } from '../js/simulation/civTick.js';
import { tickCivCombat } from '../js/simulation/civCombat.js';
import { getDiplomacyState } from '../js/simulation/civDiplomacy.js';
import { getWarStatsSnapshot } from '../js/simulation/civWarStats.js';
import {
  CIV_GPU_UNIT_CLASSES,
  buildCivGpuInstances,
  prepareCivGpuBatch,
  renderCivGpuBatch,
} from '../js/gpu2d/civGpuBatcher.js';
import {
  MAX_ASTAR_PATHS_PER_TICK,
  findCivUnitPath,
  getCivPathStats,
} from '../js/simulation/civPathfinder.js';
import { tileToScreen } from '../js/renderer/iso.js';

describe('Wave 17: Live 500 vs 500 Mass War Simulation', () => {
  test('1. game.civSpawnMassWar({ perSide: 500 }) spawns 1,000 combined-arms units at war', () => {
    const game = Game.create({
      seed: 1701,
      width: 96,
      height: 96,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });

    const res = game.civSpawnMassWar({ perSide: 500 });
    expect(res.ok).toBe(true);
    expect(res.blueCount).toBe(500);
    expect(res.redCount).toBe(500);
    expect(res.totalUnits).toBe(1000);

    const { state } = game;
    const blueUnits = state.civUnits.filter((u) => u.factionId === 1 && u.action !== 'dead');
    const redUnits = state.civUnits.filter((u) => u.factionId === 2 && u.action !== 'dead');
    expect(blueUnits).toHaveLength(500);
    expect(redUnits).toHaveLength(500);

    // Combined-arms support units (General, Monk, Supply Wagon) are present on both sides
    for (const fid of [1, 2]) {
      const factionUnits = state.civUnits.filter((u) => u.factionId === fid);
      expect(factionUnits.some((u) => u.typeId === 'general')).toBe(true);
      expect(factionUnits.some((u) => u.typeId === 'monk')).toBe(true);
      expect(factionUnits.some((u) => u.typeId === 'supply_wagon')).toBe(true);
    }

    expect(getDiplomacyState(state, 1, 2)).toBe('war');
  });

  test('2. 120-tick 500 vs 500 battle runs under 100ms/tick with active casualties, projectiles & zero NaNs', () => {
    const game = Game.create({
      seed: 1702,
      width: 96,
      height: 96,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });
    const spawnRes = game.civSpawnMassWar({ perSide: 500 });
    expect(spawnRes.totalUnits).toBe(1000);

    const { state } = game;
    const TOTAL_TICKS = 150;
    let sawProjectiles = false;
    let maxProjectilesSeen = 0;

    const t0 = Date.now();
    for (let t = 0; t < TOTAL_TICKS; t++) {
      state.tick += 1;
      tickCivRts(state, 0.25);
      const projCount = Array.isArray(state.civProjectiles) ? state.civProjectiles.length : 0;
      if (projCount > 0) sawProjectiles = true;
      if (projCount > maxProjectilesSeen) maxProjectilesSeen = projCount;
    }
    const elapsedMs = Math.max(1, Date.now() - t0);
    const avgMsPerTick = elapsedMs / TOTAL_TICKS;

    let blueAlive = 0;
    let redAlive = 0;
    let blueDead = 0;
    let redDead = 0;
    let nanCount = 0;

    for (const u of state.civUnits) {
      if (!Number.isFinite(u.x) || !Number.isFinite(u.y) || !Number.isFinite(u.hp)) {
        nanCount++;
      }
      const alive = u.action !== 'dead' && u.hp > 0;
      if (u.factionId === 1) {
        if (alive) blueAlive++;
        else blueDead++;
      } else if (u.factionId === 2) {
        if (alive) redAlive++;
        else redDead++;
      }
    }

    // Account for any units pruned after death timer expiry
    const blueCasualties = 500 - blueAlive;
    const redCasualties = 500 - redAlive;

    expect(nanCount).toBe(0);
    expect(sawProjectiles).toBe(true);
    expect(maxProjectilesSeen).toBeGreaterThan(0);
    expect(blueCasualties).toBeGreaterThan(0);
    expect(redCasualties).toBeGreaterThan(0);
    expect(blueDead + redDead + (1000 - state.civUnits.length)).toBeGreaterThan(0);
    expect(avgMsPerTick).toBeLessThan(100);
  });

  test('3. Wave 18 getWarStatsSnapshot records live kills, deaths, damageDealt, healingDone & killsByClass in 500v500 war', () => {
    const game = Game.create({
      seed: 1801,
      width: 96,
      height: 96,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });
    game.civSpawnMassWar({ perSide: 500 });
    const { state } = game;

    // Run 300 ticks so backline monks reach the frontline clash and heal combat-injured units
    for (let t = 0; t < 300; t++) {
      state.tick += 1;
      tickCivRts(state, 0.25);
    }

    const snap = getWarStatsSnapshot(state);
    expect(Array.isArray(snap)).toBe(true);
    expect(snap).toHaveLength(2);

    const totalHealing = snap.reduce((acc, r) => acc + r.healingDone, 0);
    expect(totalHealing).toBeGreaterThan(0);

    for (const row of snap) {
      expect(row.kills).toBeGreaterThan(0);
      expect(row.deaths).toBeGreaterThan(0);
      expect(row.damageDealt).toBeGreaterThan(0);
      expect(row.healingDone).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.kdRatio)).toBe(true);
      expect(Object.keys(row.killsByClass).length).toBeGreaterThan(0);
      const classKillsSum = Object.values(row.killsByClass).reduce((a, b) => a + b, 0);
      expect(classKillsSum).toBe(row.kills);
    }
  });

  test('4. Wave 18 buildCivGpuInstances & renderCivGpuBatch cull off-screen units and pack 1,000+ units into QuadBatch with zero NaN', () => {
    expect(Array.isArray(CIV_GPU_UNIT_CLASSES)).toBe(true);
    expect(CIV_GPU_UNIT_CLASSES.length).toBeGreaterThanOrEqual(11);

    const game = Game.create({
      seed: 1802,
      width: 96,
      height: 96,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });
    game.civSpawnMassWar({ perSide: 500 });
    const { state } = game;

    // 1. Unculled (camera = null): all 1,000 combat units pack cleanly with zero NaN
    const allInstances = buildCivGpuInstances(state, null, null);
    expect(allInstances).toHaveLength(1000);
    for (const inst of allInstances) {
      expect(Number.isFinite(inst.x)).toBe(true);
      expect(Number.isFinite(inst.y)).toBe(true);
      expect(Number.isFinite(inst.size)).toBe(true);
      expect(inst.classIndex).toBeGreaterThanOrEqual(0);
      expect(inst.classIndex).toBeLessThan(CIV_GPU_UNIT_CLASSES.length);
    }

    // 2. Pack into real QuadBatch via prepareCivGpuBatch & submit via renderCivGpuBatch
    let drawnQuads = 0;
    const mockGpu = {
      _atlas: {
        texture: { id: 'mock_atlas_tex' },
        acquire(_key, _canvas) {
          return { u0: 0, v0: 0, u1: 0.25, v1: 0.25 };
        },
      },
      _gpuBackend: {
        drawBatch(_tex, view, count) {
          drawnQuads = count;
          for (let i = 0; i < view.length; i++) {
            if (!Number.isFinite(view[i])) throw new Error('NaN in QuadBatch float buffer');
          }
        },
      },
    };

    const prep = prepareCivGpuBatch(mockGpu, state, null, null);
    expect(prep.count).toBe(1000);
    expect(prep.culled).toBe(0);

    const renderRes = renderCivGpuBatch(mockGpu, state, null, null);
    expect(renderRes.drawn).toBe(1000);
    expect(drawnQuads).toBe(1000);

    // 3. Tight viewport culling around the center of the map culls off-screen flanks
    const centerScreen = tileToScreen(48, 48, 0);
    const tightCam = { x: centerScreen.x, y: centerScreen.y, zoom: 2.0, viewW: 400, viewH: 300 };
    const tightRes = renderCivGpuBatch(mockGpu, state, tightCam, { width: 400, height: 300 });
    expect(tightRes.culled).toBeGreaterThan(0);
    expect(tightRes.drawn + tightRes.culled).toBe(1000);
  });

  test('5. Wave 18 civPathfinder enforces 48/tick A* budget with free cache hits & accurate getCivPathStats', () => {
    expect(MAX_ASTAR_PATHS_PER_TICK).toBe(48);

    const game = Game.create({
      seed: 1803,
      width: 64,
      height: 64,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });
    const { state } = game;
    state.tick = 10;
    state.civBuildings = [];
    for (let ti = 0; ti < state.map.tiles.length; ti++) {
      state.map.tiles[ti].terrain = 'grass';
      state.map.tiles[ti].isWater = false;
    }

    // Issue 48 unique paths (> 2.5 tiles apart so A* runs and populates cache)
    let firstCachedPathArgs = null;
    for (let i = 0; i < MAX_ASTAR_PATHS_PER_TICK; i++) {
      const sx = 4 + (i % 8);
      const sy = 4 + Math.floor(i / 8);
      const gx = 30 + (i % 8);
      const gy = 30 + Math.floor(i / 8);
      if (i === 0) firstCachedPathArgs = [sx, sy, gx, gy];
      const p = findCivUnitPath(state, sx, sy, gx, gy, { domain: 'land' });
      expect(p.deferred).not.toBe(true);
    }

    const midStats = getCivPathStats(state);
    expect(midStats.budgetUsed).toBe(48);
    expect(midStats.budgetLimit).toBe(48);
    expect(midStats.cacheSize).toBe(48);

    // Cache hit is free even when budget is full
    const cachedHit = findCivUnitPath(state, ...firstCachedPathArgs, { domain: 'land' });
    expect(cachedHit.deferred).not.toBe(true);
    expect(getCivPathStats(state).budgetUsed).toBe(48);

    // 49th uncached A* request in the same tick is deferred
    const deferred = findCivUnitPath(state, 5, 5, 50, 50, { domain: 'land' });
    expect(deferred.deferred).toBe(true);
    expect(getCivPathStats(state).budgetUsed).toBe(48);

    // Advancing state.tick resets the per-tick budget
    state.tick = 11;
    expect(getCivPathStats(state).budgetUsed).toBe(0);
    const nextTickPath = findCivUnitPath(state, 5, 5, 50, 50, { domain: 'land' });
    expect(nextTickPath.deferred).not.toBe(true);
    expect(getCivPathStats(state).budgetUsed).toBe(1);
  });

  test('6. Wave 19 vfxEvents populate cleanly during 500v500 war, stay <= 120, and decay/prune to 0', () => {
    const game = Game.create({
      seed: 1901,
      width: 96,
      height: 96,
      settings: { ...CIV_RTS_MODE_SETTINGS },
    });
    game.civSpawnMassWar({ perSide: 500 });
    const { state } = game;

    let maxVfxSeen = 0;
    let sawVfx = false;
    for (let t = 0; t < 150; t++) {
      state.tick += 1;
      tickCivRts(state, 0.25);
      const vfx = state.civRts?.vfxEvents;
      if (Array.isArray(vfx)) {
        if (vfx.length > 0) sawVfx = true;
        if (vfx.length > maxVfxSeen) maxVfxSeen = vfx.length;
        expect(vfx.length).toBeLessThanOrEqual(120);
      }
    }

    expect(sawVfx).toBe(true);
    expect(maxVfxSeen).toBeGreaterThan(0);
    expect(maxVfxSeen).toBeLessThanOrEqual(120);

    // Halt new combat emissions and step tickCivCombat so existing VFX decay and prune cleanly
    state.civUnits = [];
    state.civBuildings = [];
    state.civProjectiles = [];
    const maxTtl = Math.max(...state.civRts.vfxEvents.map((e) => Number(e.ttl) || 0), 30);
    for (let t = 0; t <= maxTtl + 5; t++) {
      state.tick += 1;
      tickCivCombat(state, null);
    }
    expect(state.civRts.vfxEvents).toHaveLength(0);
  });
});
