import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { NATION_ERA_BUILDINGS } from '../js/simulation/nationConstruction.js';
import { getDepositAt } from '../js/simulation/deposits.js';
import {
  SNAPSHOT_VEHICLE_STRIDE,
  SNAPSHOT_BUILDING_STRIDE,
  BUILDING_ID_TO_CODE,
  CODE_TO_BUILDING_ID,
  packRenderSnapshot,
  unpackRenderSnapshot,
} from '../js/workers/simSnapshot.js';
import { createSimThreadHandler } from '../js/workers/simThreadWorker.js';

function findDepositTile(map, depositType) {
  const isClear = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const t = map.tiles[ty * map.width + tx];
    return !!(t && t.terrain !== 'water' && !t.building && !t.road && !t.rail && !t.tram && !t.object);
  };
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width - 1; x++) {
      const dep = getDepositAt(map, x, y);
      if (dep && dep.type === depositType && isClear(x, y) && isClear(x + 1, y)) {
        return { x, y };
      }
    }
  }
  return null;
}

describe('simSnapshot zero-copy typed-array protocol', () => {
  test('exports deterministic strides and bijective building code tables from NATION_ERA_BUILDINGS', () => {
    expect(SNAPSHOT_VEHICLE_STRIDE).toBe(7);
    expect(SNAPSHOT_BUILDING_STRIDE).toBe(5);

    const ids = NATION_ERA_BUILDINGS.map((b) => b.id);
    expect(Object.keys(BUILDING_ID_TO_CODE).length).toBe(ids.length);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const code = BUILDING_ID_TO_CODE[id];
      expect(typeof code).toBe('number');
      expect(code).toBeGreaterThan(0);
      expect(CODE_TO_BUILDING_ID[code]).toBe(id);
    }
  });

  test('packRenderSnapshot / unpackRenderSnapshot round-trip fidelity and non-empty ArrayBuffer transfer list', () => {
    const sampleState = {
      tick: 145,
      date: { year: 1952, month: 4, day: 18 },
      speed: 2,
      nation: {
        enabled: true,
        era: 'bronze_iron',
        rp: 42.5,
      },
      nationPop: {
        total: 120,
        housed: 96,
        universityEducated: 14,
      },
      vehicles: [
        { id: 101, kind: 'train', x: 12.5, y: 8.25, dir: 2, speed: 0.75, state: 'moving' },
        { id: 102, kind: 'road', tx: 4, ty: 19, dir: 'S', speed: 0, state: 'depot' },
      ],
      nationBuildings: [
        { id: 'nb_1', buildingId: 'timber_camp', x: 10, y: 12, stage: 3 },
        { id: 'nb_2', buildingId: 'mudbrick_huts', x: 14, y: 15, progress: 1 },
      ],
      nationConstructionSites: [
        { id: 'nb_3', buildingId: 'elder_circle', x: 20, y: 22, progress: 0.375 },
      ],
    };

    const { snapshot, transfer } = packRenderSnapshot(sampleState);

    expect(snapshot.vehicles instanceof Float32Array).toBe(true);
    expect(snapshot.nationBuildings instanceof Int32Array).toBe(true);
    expect(snapshot.nationConstructionSites instanceof Int32Array).toBe(true);
    expect(snapshot.vehicles.length).toBe(2 * SNAPSHOT_VEHICLE_STRIDE);
    expect(snapshot.nationBuildings.length).toBe(2 * SNAPSHOT_BUILDING_STRIDE);
    expect(snapshot.nationConstructionSites.length).toBe(1 * SNAPSHOT_BUILDING_STRIDE);

    expect(Array.isArray(transfer)).toBe(true);
    expect(transfer.length).toBe(3);
    for (const buf of transfer) {
      expect(buf instanceof ArrayBuffer).toBe(true);
    }
    expect(transfer[0]).toBe(snapshot.vehicles.buffer);
    expect(transfer[1]).toBe(snapshot.nationBuildings.buffer);
    expect(transfer[2]).toBe(snapshot.nationConstructionSites.buffer);

    const unpacked = unpackRenderSnapshot(snapshot);

    expect(unpacked.vehicles.length).toBe(2);
    expect(unpacked.vehicles[0].id).toBe(101);
    expect(unpacked.vehicles[0].kind).toBe('train');
    expect(unpacked.vehicles[0].x).toBeCloseTo(12.5, 4);
    expect(unpacked.vehicles[0].y).toBeCloseTo(8.25, 4);
    expect(unpacked.vehicles[0].dir).toBe(2);
    expect(unpacked.vehicles[0].speed).toBeCloseTo(0.75, 4);
    expect(unpacked.vehicles[0].state).toBe('moving');

    expect(unpacked.vehicles[1].id).toBe(102);
    expect(unpacked.vehicles[1].kind).toBe('road');
    expect(unpacked.vehicles[1].x).toBe(4);
    expect(unpacked.vehicles[1].y).toBe(19);
    expect(unpacked.vehicles[1].dir).toBe(4);
    expect(unpacked.vehicles[1].state).toBe('depot');

    expect(unpacked.nationBuildings.length).toBe(2);
    expect(unpacked.nationBuildings[0]).toEqual({
      id: 1,
      buildingId: 'timber_camp',
      buildingCode: BUILDING_ID_TO_CODE.timber_camp,
      x: 10,
      y: 12,
      progress: 1,
      progressMilli: 1000,
    });
    expect(unpacked.nationBuildings[1].buildingId).toBe('mudbrick_huts');
    expect(unpacked.nationBuildings[1].progressMilli).toBe(1000);

    expect(unpacked.nationConstructionSites.length).toBe(1);
    expect(unpacked.nationConstructionSites[0]).toEqual({
      id: 3,
      buildingId: 'elder_circle',
      buildingCode: BUILDING_ID_TO_CODE.elder_circle,
      x: 20,
      y: 22,
      progress: 0.375,
      progressMilli: 375,
    });

    expect(unpacked.hud).toEqual({
      tick: 145,
      day: 18,
      month: 4,
      year: 1952,
      speed: 2,
      nationMode: true,
      eraIndex: 1,
      researchPoints: 42.5,
      popTotal: 120,
      popHoused: 96,
      popUniversity: 14,
      activeSites: 1,
      completedBuildings: 2,
    });
  });
});

describe('createSimThreadHandler persistent worker host', () => {
  test('persistent workflow: init(nationMode) -> startNationConstruction(timber_camp) -> step(30) advances tick, population, and construction progress', () => {
    const handler = createSimThreadHandler();

    const initRes = handler.handleMessage({
      id: 1,
      type: 'init',
      payload: { seed: 42, width: 32, height: 32, nationMode: true },
    });
    expect(initRes.ok).toBe(true);
    expect(initRes.transfer.length).toBe(3);
    expect(initRes.snapshot.hud.nationMode).toBe(true);
    expect(initRes.snapshot.hud.tick).toBe(0);
    expect(initRes.snapshot.hud.popTotal).toBeGreaterThan(0);

    const game = handler.getGame();
    expect(game).not.toBeNull();
    // Ensure cityBuildings is non-empty so Game.step() executes its nation daily ticks
    game.state.cityBuildings = [{ id: 'cb_seed', buildingId: 'elder_hut', x: 0, y: 0, stage: 3 }];

    const timberTile = findDepositTile(game.state.map, 'timber');
    expect(timberTile).not.toBeNull();

    const buildRes = handler.handleMessage({
      id: 2,
      type: 'cmd',
      payload: {
        name: 'startNationConstruction',
        args: ['timber_camp', timberTile.x, timberTile.y],
      },
    });
    expect(buildRes.ok).toBe(true);
    expect(buildRes.result.ok).toBe(true);
    expect(buildRes.snapshot.hud.activeSites).toBe(1);
    expect(buildRes.snapshot.hud.completedBuildings).toBe(0);

    const speedRes = handler.handleMessage({
      id: 3,
      type: 'cmd',
      payload: { name: 'setSpeed', args: [4] },
    });
    expect(speedRes.ok).toBe(true);
    expect(speedRes.snapshot.hud.speed).toBe(4);

    for (let s = 0; s < 5; s++) handler.handleMessage({ id: 40 + s, type: 'step', payload: { ticks: 60 } });
    const stepRes = handler.handleMessage({
      id: 4,
      type: 'step',
      payload: { ticks: 60 },
    });
    expect(stepRes.ok).toBe(true);
    expect(typeof stepRes.stepMs).toBe('number');
    expect(stepRes.stepMs).toBeGreaterThanOrEqual(0);
    expect(stepRes.transfer.length).toBe(3);

    const unpacked = unpackRenderSnapshot(stepRes.snapshot);
    expect(unpacked.hud.tick).toBe(360);
    expect(unpacked.hud.popTotal).toBeGreaterThanOrEqual(initRes.snapshot.hud.popTotal);
    expect(unpacked.hud.researchPoints).toBeGreaterThan(0);
    expect(unpacked.hud.completedBuildings).toBe(1);
    expect(unpacked.hud.activeSites).toBe(0);
    expect(unpacked.nationBuildings[0].buildingId).toBe('timber_camp');
    expect(unpacked.nationBuildings[0].progress).toBe(1);

    const snapRes = handler.handleMessage({ id: 5, type: 'get_snapshot' });
    expect(snapRes.ok).toBe(true);
    expect(snapRes.snapshot.hud.tick).toBe(360);
    expect(snapRes.snapshot.hud.completedBuildings).toBe(1);
  });

  test('determinism parity: init + step(20) matches a direct Game instance for 20 ticks', () => {
    const seed = 1337;
    const width = 32;
    const height = 32;

    const handler = createSimThreadHandler();
    const initRes = handler.handleMessage({
      id: 1,
      type: 'init',
      payload: { seed, width, height, nationMode: true },
    });
    expect(initRes.ok).toBe(true);

    const stepRes = handler.handleMessage({
      id: 2,
      type: 'step',
      payload: { ticks: 20 },
    });
    expect(stepRes.ok).toBe(true);

    const directGame = Game.create({ seed, width, height });
    directGame.startNationMode({ seed, frontier: false });
    for (let i = 0; i < 20; i++) {
      directGame.step();
    }

    const hud = stepRes.snapshot.hud;
    expect(hud.tick).toBe(directGame.state.tick);
    expect(hud.popTotal).toBe(directGame.state.nationPop.total);
    expect(hud.researchPoints).toBe(directGame.state.nation.rp);
    expect(hud.day).toBe(directGame.state.date.day);
    expect(hud.month).toBe(directGame.state.date.month);
    expect(hud.year).toBe(directGame.state.date.year);
    expect(hud.eraIndex).toBe(0);
  });

  test('returns structured errors for uninitialized step and unsupported commands', () => {
    const handler = createSimThreadHandler();

    const stepBeforeInit = handler.handleMessage({ id: 1, type: 'step', payload: { ticks: 5 } });
    expect(stepBeforeInit.ok).toBe(false);
    expect(stepBeforeInit.transfer).toEqual([]);

    handler.handleMessage({ id: 2, type: 'init', payload: { seed: 7, width: 32, height: 32 } });

    const badCmd = handler.handleMessage({
      id: 3,
      type: 'cmd',
      payload: { name: 'dropDatabase', args: [] },
    });
    expect(badCmd.ok).toBe(false);
    expect(badCmd.error).toContain('Unsupported simulation command');
  });

  test('executes allowlisted Game build/undo commands and supports serialize / load round-trip', () => {
    const handler = createSimThreadHandler();
    const initRes = handler.handleMessage({
      id: 1,
      type: 'init',
      payload: { seed: 9, width: 32, height: 32 },
    });
    expect(initRes.ok).toBe(true);

    const g = handler.getGame();
    // Ensure a clear grass stretch for a road build command
    for (let x = 10; x <= 14; x++) {
      const t = g.state.map.tiles[10 * 32 + x];
      t.terrain = 'grass';
      t.height = 1;
      t.road = 0;
      t.rail = 0;
      t.building = null;
      t.trees = 0;
    }

    const buildRes = handler.handleMessage({
      id: 2,
      type: 'cmd',
      payload: { name: 'buildRoad', args: [10, 10, 14, 10] },
    });
    expect(buildRes.ok).toBe(true);
    expect(buildRes.result.ok).toBe(true);
    expect(g.state.map.tiles[10 * 32 + 12].road).toBeGreaterThan(0);

    const serRes = handler.handleMessage({ id: 3, type: 'serialize', payload: {} });
    expect(serRes.ok).toBe(true);
    expect(typeof serRes.json).toBe('string');

    const undoRes = handler.handleMessage({
      id: 4,
      type: 'cmd',
      payload: { name: 'undoLastBuild', args: [] },
    });
    expect(undoRes.ok).toBe(true);
    expect(undoRes.result.ok).toBe(true);
    expect(g.state.map.tiles[10 * 32 + 12].road).toBe(0);

    // Reload from serialized snapshot restores the built road inside the worker
    const loadRes = handler.handleMessage({ id: 5, type: 'load', payload: { json: serRes.json } });
    expect(loadRes.ok).toBe(true);
    expect(handler.getGame().state.map.tiles[10 * 32 + 12].road).toBeGreaterThan(0);
  });
});
