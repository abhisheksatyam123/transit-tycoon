/**
 * Wave 20 Track C3 — Rail Construction Office & Deterministic Tracklayer Regression Suite.
 *
 * Covers:
 *  1. Frozen catalog contracts (`CONSTRUCTION_VEHICLES` 7 keys, `ROBOTIC_CONSTRUCTION_VEHICLES` 3 keys,
 *     `SITE_RESOURCES` 2 keys) and `RAIL_CONSTRUCTION_BUILDINGS` / `RAIL_CONSTRUCTION_VEHICLES` specs.
 *  2. Lazy state hygiene (no `railOffices` or `tracklayers` created unless an RCO is registered).
 *  3. Disconnected rail job stalling cleanly with `no_rail_connection_to_rco`.
 *  4. Connected `tracklayer_edk` BFS dispatch, `outbound_rail` → `laying` → completion → `returning_rail` → `idle`.
 *  5. Staged `catenary` electrification via `convertRail` & `catenary_car`, plus instant preservation when off.
 *  6. Staged rail `viaduct` queuing via `createViaductTool` and RCO completion via `tracklayer_edk`.
 *  7. Construction layer rendering of active tracklayers via `drawConstructionSites`.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import {
  CONSTRUCTION_VEHICLES,
  ROBOTIC_CONSTRUCTION_VEHICLES,
} from '../js/config/constructionVehicles.js';
import { SITE_RESOURCES } from '../js/simulation/constructionSites.js';
import {
  RAIL_CONSTRUCTION_OFFICE_ID,
  RAIL_CONSTRUCTION_BUILDINGS,
  RAIL_CONSTRUCTION_VEHICLES,
} from '../js/config/railConstructionBuildings.js';
import {
  registerRailConstructionOffice,
  assignTracklayerToOffice,
  findRailPathToJob,
  getActiveTracklayers,
} from '../js/simulation/railConstruction.js';
import {
  CATENARY_JOB_PROFILE,
  VIADUCT_JOB_PROFILE,
  INFRA_MULTI_MATERIAL_PER_TILE,
  queueConstructionJob,
  constructionTick,
} from '../js/simulation/constructionManager.js';
import { convertRail } from '../js/simulation/cmdElectrify.js';
import { createViaductTool } from '../js/ui/tools/viaduct.js';
import { drawConstructionSites } from '../js/renderer/layers/construction.js';

function makeFlatRailGame(seed = 2031) {
  const g = flatGame(seed);
  g.state.towns = [];
  g.state.company.money = 2_000_000;
  const W = g.state.map.width;
  for (let y = 12; y <= 34; y++) {
    for (let x = 4; x <= 56; x++) {
      const t = g.state.map.tiles[y * W + x];
      if (t) {
        t.building = null;
        t.object = null;
        t.trees = 0;
        t.terrain = 'grass';
        t.height = 1;
        t.rail = 0;
        t.road = 0;
        delete t.elec;
      }
    }
  }
  return g;
}

function makeMockCanvasCtx() {
  const calls = [];
  return {
    calls,
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    translate() {},
    scale() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() { calls.push('arc'); },
    ellipse() {},
    quadraticCurveTo() {},
    fill() {},
    stroke() {},
    clip() {},
    fillRect() { calls.push('fillRect'); },
    strokeRect() {},
    setLineDash() {},
    measureText(text) { return { width: String(text || '').length * 6 }; },
    fillText(text) { calls.push(`fillText:${text}`); },
    roundRect() {},
  };
}

describe('Wave 20 Track C3 — Rail Construction Office & Deterministic Tracklayer', () => {
  test('catalog contracts stay frozen and RCO specs match Track C3 contract', () => {
    expect(Object.keys(CONSTRUCTION_VEHICLES).length).toBe(7);
    expect(Object.keys(ROBOTIC_CONSTRUCTION_VEHICLES).length).toBe(3);
    expect(SITE_RESOURCES.length).toBe(2);

    expect(RAIL_CONSTRUCTION_OFFICE_ID).toBe('rail_construction_office');
    expect(RAIL_CONSTRUCTION_BUILDINGS.length).toBe(1);
    const rco = RAIL_CONSTRUCTION_BUILDINGS[0];
    expect(rco.id).toBe('rail_construction_office');
    expect(rco.w).toBe(3);
    expect(rco.h).toBe(2);
    expect(rco.rotatable).toBe(true);
    expect(rco.category).toBe('industrial');
    expect(rco.industryKind).toBe('construction');
    expect(rco.requiresRoadAccess).toBe(true);
    expect(rco.requiresRailAccess).toBe(true);
    expect(rco.cost).toBe(28000);
    expect(rco.jobs).toBe(32);
    expect(rco.buildTicks).toBe(64);
    expect(rco.railRange).toBe(48);

    expect(Object.keys(RAIL_CONSTRUCTION_VEHICLES)).toEqual(['tracklayer_edk', 'catenary_car']);
    expect(CATENARY_JOB_PROFILE.ticksPerTile).toBe(16);
    expect(CATENARY_JOB_PROFILE.crew).toEqual(['track_layer']);
    expect(CATENARY_JOB_PROFILE.phases).toEqual(['masts', 'wiring', 'energizing']);
    expect(VIADUCT_JOB_PROFILE.ticksPerTile).toBe(44);
    expect(VIADUCT_JOB_PROFILE.crew).toEqual(['pile_driver', 'crane', 'track_layer']);
    expect(VIADUCT_JOB_PROFILE.phases).toEqual(['piers', 'decking', 'laying_rail']);
    expect(INFRA_MULTI_MATERIAL_PER_TILE.catenary).toEqual({ steel: 1, electronics: 1 });
    expect(INFRA_MULTI_MATERIAL_PER_TILE.viaduct).toEqual({ gravel: 1, concrete: 3, steel: 3 });
  });

  test('lazy state hygiene: Classic Mode creates no railOffices or tracklayers', () => {
    const g = flatGame(2032);
    expect(getActiveTracklayers(g.state)).toEqual([]);
    expect(g.state.construction).toBeUndefined();
    constructionTick(g.ctx);
    expect(g.state.construction).toBeUndefined();
  });

  test('disconnected rail job stalls cleanly with no_rail_connection_to_rco', () => {
    const g = makeFlatRailGame(2033);
    // Build a short railhead next to RCO at (10,20)-(14,20), but job is disconnected at (25,20)-(29,20)
    expect(g.buildRail(10, 20, 14, 20).ok).toBe(true);

    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(reg.ok).toBe(true);
    const assigned = assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true });
    expect(assigned.ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);

    const q = queueConstructionJob(g.ctx, {
      kind: 'rail',
      layer: 'rail',
      x0: 25,
      y0: 20,
      x1: 29,
      y1: 20,
    });
    expect(q.ok).toBe(true);
    expect(findRailPathToJob(g.state.map, reg.office, q.job, 48)).toBeNull();

    constructionTick(g.ctx);
    expect(q.job.stalled).toBe(true);
    expect(q.job.stallReason).toBe('no_rail_connection_to_rco');
    expect(q.job.elapsedTicks).toBe(0);
    expect(getActiveTracklayers(g.state)).toEqual([]);
  });

  test('connected tracklayer_edk dispatches from railhead, lays rail, completes job, and returns idle', () => {
    const g = makeFlatRailGame(2034);
    // Existing railhead from (10,20) to (18,20) adjacent to RCO at (10,18) 3x2
    expect(g.buildRail(10, 20, 18, 20).ok).toBe(true);

    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(reg.ok).toBe(true);
    const assigned = assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true });
    expect(assigned.ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);

    // Queue extension from (18,20) to (22,20) — overlaps/connects to railhead at (18,20)
    const q = queueConstructionJob(g.ctx, {
      kind: 'rail',
      layer: 'rail',
      x0: 18,
      y0: 20,
      x1: 22,
      y1: 20,
    });
    expect(q.ok).toBe(true);

    const route = findRailPathToJob(g.state.map, reg.office, q.job, 48);
    expect(route).not.toBeNull();
    expect(route.entryEnd).toBe('start');
    expect(route.railheadTile.y).toBe(20);
    expect(route.path.length).toBeGreaterThan(1);

    // Tick 1: dispatches outbound_rail
    constructionTick(g.ctx);
    const active1 = getActiveTracklayers(g.state);
    expect(active1.length).toBe(1);
    expect(active1[0].status).toBe('outbound_rail');
    expect(active1[0].vehicleType).toBe('tracklayer_edk');
    expect(q.job.stalled).toBe(false);

    // Render active tracklayer cleanly without errors
    const mockCtx = makeMockCanvasCtx();
    drawConstructionSites(mockCtx, g, null, { x0: 0, x1: 60, y0: 0, y1: 40 });
    expect(mockCtx.calls.length).toBeGreaterThan(0);

    // Advance until job completes
    let sawLaying = false;
    let sawReturning = false;
    for (let t = 0; t < 400; t++) {
      constructionTick(g.ctx);
      const u = g.state.construction.tracklayers[0];
      if (u.status === 'laying') sawLaying = true;
      if (u.status === 'returning_rail') sawReturning = true;
      if (g.state.construction.jobs.length === 0 && u.status === 'idle') break;
    }

    expect(sawLaying).toBe(true);
    expect(sawReturning).toBe(true);
    expect(g.state.construction.jobs.length).toBe(0);
    expect(g.state.construction.completed).toBe(1);
    expect(g.state.construction.tracklayers[0].status).toBe('idle');

    // Verify newly built rail tiles are committed on map
    const W = g.state.map.width;
    for (let x = 19; x <= 22; x++) {
      expect(g.state.map.tiles[20 * W + x].rail).toBeGreaterThan(0);
    }
  });

  test('catenary_car completes staged catenary job and preserves instant electrify when off', () => {
    const g = makeFlatRailGame(2035);
    expect(g.buildRail(10, 20, 20, 20).ok).toBe(true);

    // 1. Instant mode preserved when stagedConstruction/realisticConstruction are off
    const instantRes = convertRail(g.ctx, 10, 20, 12, 20);
    expect(instantRes.ok).toBe(true);
    expect(instantRes.staged).toBeUndefined();
    const W = g.state.map.width;
    expect(g.state.map.tiles[20 * W + 10].elec).toBe(1);
    expect(g.state.map.tiles[20 * W + 12].elec).toBe(1);

    // 2. Staged + realistic mode queues catenary job
    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(reg.ok).toBe(true);
    expect(assignTracklayerToOffice(g.state, reg.office.id, 'catenary_car', { free: true }).ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);
    setSetting(g.state, 'multiMaterialConstruction', true);

    const stagedRes = convertRail(g.ctx, 15, 20, 18, 20);
    expect(stagedRes.ok).toBe(true);
    expect(stagedRes.staged).toBe(true);
    expect(stagedRes.queued).toBe(true);
    expect(stagedRes.job.kind).toBe('catenary');
    expect(stagedRes.job.layer).toBe('rail');
    expect(stagedRes.job.materials.required).toEqual({ steel: 4, electronics: 4 });
    // Not electrified yet until catenary_car completes the job
    expect(g.state.map.tiles[20 * W + 16].elec).toBeUndefined();

    for (let t = 0; t < 300; t++) {
      constructionTick(g.ctx);
      if (g.state.construction.jobs.length === 0) break;
    }

    expect(g.state.construction.jobs.length).toBe(0);
    for (let x = 15; x <= 18; x++) {
      expect(g.state.map.tiles[20 * W + x].elec).toBe(1);
    }
  });

  test('viaduct tool queues rail viaduct job when stagedConstruction is active and RCO builds it', () => {
    const g = makeFlatRailGame(2036);
    // Existing railhead from (10,20) to (16,20) next to RCO at (10,18) 3x2
    expect(g.buildRail(10, 20, 16, 20).ok).toBe(true);

    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(reg.ok).toBe(true);
    expect(assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true }).ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);

    const execResults = [];
    const app = {
      game: g,
      renderer: { overlay: { preview: null } },
      ui: { updateHint() {} },
      toast() {},
      exec(res) { execResults.push(res); },
    };

    const tool = createViaductTool(app);
    // Default layer is 'rail'
    tool.down({ x: 18, y: 20 });
    tool.up({ x: 22, y: 20 });

    expect(execResults.length).toBe(1);
    expect(execResults[0].ok).toBe(true);
    expect(execResults[0].job).toBeDefined();
    expect(execResults[0].job.kind).toBe('viaduct');
    expect(execResults[0].job.layer).toBe('rail');
    expect(g.state.construction.jobs.length).toBe(1);

    // Run ticks until tracklayer_edk completes the rail viaduct
    for (let t = 0; t < 400; t++) {
      constructionTick(g.ctx);
      if (g.state.construction.jobs.length === 0) break;
    }

    expect(g.state.construction.jobs.length).toBe(0);
    expect(g.state.construction.completed).toBe(1);
    const W = g.state.map.width;
    // Deck tiles (18..20) should now have rail bridge deck
    expect(g.state.map.tiles[20 * W + 20].bridgeDeck).toBe(2);
    expect(g.state.map.tiles[20 * W + 20].playerBridge).toBe(1);
    expect(g.state.map.tiles[20 * W + 20].rail).toBeGreaterThan(0);
  });
});
