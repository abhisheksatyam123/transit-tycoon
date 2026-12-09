/** Construction Manager, Construction Offices & animated vehicle sprites (constructionManager.js + sprites/construction.js). */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { CONSTRUCTION_VEHICLES, CONSTRUCTION_JOB_PROFILES } from '../js/config/constructionVehicles.js';
import { constructionSpritePose } from '../js/renderer/sprites/construction.js';
import { placeCityBuilding, tickCityBuildingConstruction } from '../js/simulation/cityBuildings.js';
import { setSetting } from '../js/simulation/settings.js';
import { creditSite } from '../js/simulation/constructionSites.js';
import {
  registerConstructionOffice,
  assignMachineryToOffice,
  removeMachineryFromOffice,
  setOfficeWorkers,
  stockOfficeMaterials,
  listConstructionOffices,
  getOfficeMachineryEfficiency,
  isWithinRoadRange,
  computeBuildSpeedMultiplier,
  dispatchConstructionOffices,
  constructionTick,
} from '../js/simulation/constructionManager.js';

describe('constructionManager', () => {
  test('catalog defines all 5 job kinds and 7 distinct vehicle types with job animations', () => {
    expect(Object.keys(CONSTRUCTION_JOB_PROFILES)).toEqual(['road', 'rail', 'bridge', 'flyover', 'tunnel']);
    expect(Object.keys(CONSTRUCTION_VEHICLES).length).toBe(7);
    const pose0 = constructionSpritePose({ vehicleType: 'crane', animFrame: 0, paused: false });
    const pose5 = constructionSpritePose({ vehicleType: 'crane', animFrame: 5, paused: false });
    expect(pose5.boomAngle).not.toBe(pose0.boomAngle);
    const pausedPose = constructionSpritePose({ vehicleType: 'crane', animFrame: 12, paused: true });
    expect(pausedPose.beaconOn).toBe(false);
    expect(pausedPose.boomAngle).toBe(0);
  });

  test('queues road, rail, flyover, and tunnel jobs, animates crews, and commits infrastructure on completion', () => {
    const g = flatGame();
    // 1. Road job
    const rRoad = g.queueConstructionJob({ kind: 'road', x0: 10, y0: 10, x1: 13, y1: 10 });
    expect(rRoad.ok).toBe(true);
    expect(rRoad.job.workers.map((w) => w.vehicleType)).toEqual(['excavator', 'paver', 'roller']);
    // 2. Rail job
    const rRail = g.queueConstructionJob({ kind: 'rail', x0: 10, y0: 14, x1: 13, y1: 14 });
    expect(rRail.ok).toBe(true);
    expect(rRail.job.workers.map((w) => w.vehicleType)).toEqual(['excavator', 'track_layer', 'tamper']);
    // 3. Flyover (land bridge across a valley at x=21..23, y=18)
    for (let x = 20; x <= 24; x++) g.tile(x, 18).height = (x === 20 || x === 24) ? 2 : 1;
    const rFly = g.queueConstructionJob({ kind: 'flyover', layer: 'road', x0: 20, y0: 18, x1: 24, y1: 18 });
    expect(rFly.ok).toBe(true);
    expect(rFly.job.workers.map((w) => w.vehicleType)).toEqual(['pile_driver', 'crane', 'paver']);
    // 4. Tunnel across a hill at x=21..23, y=22
    for (let x = 20; x <= 24; x++) g.tile(x, 22).height = (x === 20 || x === 24) ? 1 : 4;
    const rTun = g.queueConstructionJob({ kind: 'tunnel', layer: 'rail', x0: 20, y0: 22, x1: 24, y1: 22 });
    expect(rTun.ok).toBe(true);

    // Pause, resume, and verify animated workers move during ticks
    expect(g.pauseConstructionJob(rRoad.job.id).ok).toBe(true);
    expect(g.resumeConstructionJob(rRoad.job.id).ok).toBe(true);

    const beforeFrame = g.constructionWorkers()[0].animFrame;
    for (let i = 0; i < 15; i++) g.step();
    expect(g.constructionWorkers()[0].animFrame).toBeGreaterThan(beforeFrame);

    // Rush the flyover and let the rest complete naturally
    expect(g.rushConstructionJob(rFly.job.id).ok).toBe(true);
    expect(g.tile(22, 18).playerBridge).toBe(1);

    g.stepDays(4); // 4 * 96 = 384 ticks -> finishes road, rail, and tunnel
    expect(g.listConstructionJobs().jobs.length).toBe(0);
    expect(g.listConstructionJobs().completed).toBe(4);
    expect(g.tile(11, 10).road).toBeGreaterThan(0);
    expect(g.tile(11, 14).rail).toBeGreaterThan(0);
    expect(g.tile(22, 22).tunnel).toBe(1);
  });

  test('cancel removes job without building and save/load is deterministic', () => {
    const g1 = flatGame();
    const r = g1.queueConstructionJob({ kind: 'road', x0: 8, y0: 8, x1: 11, y1: 8 });
    expect(r.ok).toBe(true);
    for (let i = 0; i < 10; i++) g1.step();
    const g2 = g1.constructor.deserialize(g1.serialize());
    for (let i = 0; i < 20; i++) { g1.step(); g2.step(); }
    expect(g1.serialize()).toBe(g2.serialize());

    expect(g1.cancelConstructionJob(r.job.id).ok).toBe(true);
    expect(g1.listConstructionJobs().canceled).toBe(1);
    expect(g1.tile(9, 8).road).toBe(0);
  });
});

describe('Stage 5: Construction Office dispatch & machinery efficiency', () => {
  function setupRepublicRoad(seed = 11) {
    const g = flatGame(seed);
    g.state.towns = [];
    g.state.company.money = 1_000_000;
    expect(g.buildRoad(10, 22, 50, 22).ok).toBe(true);
    setSetting(g.state, 'materialConstruction', true);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'republicMode', true);
    setSetting(g.state, 'noInstantConstruction', true);
    return g;
  }

  test('tracks assigned machinery, computes efficiency, and verifies road-range connectivity', () => {
    const g = setupRepublicRoad();
    const reg = registerConstructionOffice(g.state, {
      x: 12,
      y: 20,
      range: 20,
      workersAvailable: 12,
      vehicles: ['excavator'],
    });
    expect(reg.ok).toBe(true);
    expect(listConstructionOffices(g.state).length).toBe(1);
    const eff1 = getOfficeMachineryEfficiency(reg.office);
    expect(eff1).toBeGreaterThan(0);

    const added = assignMachineryToOffice(g.state, reg.office.id, 'crane');
    expect(added.ok).toBe(true);
    const eff2 = getOfficeMachineryEfficiency(reg.office);
    expect(eff2).toBeGreaterThan(eff1);

    expect(removeMachineryFromOffice(g.state, reg.office.id, added.vehicle.id).ok).toBe(true);
    expect(getOfficeMachineryEfficiency(reg.office)).toBe(eff1);

    // Road connected along y=22 within range 20 -> true
    expect(isWithinRoadRange(g.state, 12, 20, 24, 20, 20, true)).toBe(true);
    // Out of Manhattan range (dist 34 > 20) -> false
    expect(isWithinRoadRange(g.state, 12, 20, 46, 20, 20, true)).toBe(false);
    // Within Manhattan range but no road near target y=35 -> false
    expect(isWithinRoadRange(g.state, 12, 20, 14, 35, 20, true)).toBe(false);
  });

  test('stalls cleanly with clear stallReason when out of materials, workers, or machinery', () => {
    expect(computeBuildSpeedMultiplier({ machineryEfficiency: 1, workers: 8, materialFraction: 0 })).toEqual({
      speed: 0,
      stallReason: 'out_of_materials',
    });
    expect(computeBuildSpeedMultiplier({ machineryEfficiency: 1, workers: 0, materialFraction: 1 })).toEqual({
      speed: 0,
      stallReason: 'out_of_workers',
    });
    expect(computeBuildSpeedMultiplier({ machineryEfficiency: 0, workers: 8, materialFraction: 1 })).toEqual({
      speed: 0,
      stallReason: 'out_of_machinery',
    });

    const g = setupRepublicRoad();
    const placed = placeCityBuilding(g.state, g.state.company, 'office_block', 20, 20, 0, { staged: true });
    expect(placed.ok).toBe(true);
    const siteB = placed.building;

    // 1. Out of materials even with an in-range office
    const reg = registerConstructionOffice(g.state, {
      x: 12,
      y: 20,
      range: 20,
      workersAvailable: 12,
      vehicles: ['excavator', 'crane'],
    });
    dispatchConstructionOffices(g.state);
    expect(siteB.site.stallReason).toBe('out_of_materials');
    expect(siteB.site.laborDelivered).toBe(0);

    // 2. Deliver materials, remove workers -> stalls out_of_workers
    creditSite(g.state, siteB, 'steel', 24);
    creditSite(g.state, siteB, 'concrete', 24);
    setOfficeWorkers(g.state, reg.office.id, 0);
    dispatchConstructionOffices(g.state);
    expect(siteB.site.stallReason).toBe('out_of_workers');
    expect(siteB.site.laborDelivered).toBe(0);

    // 3. Restore workers, remove all machinery -> stalls out_of_machinery
    setOfficeWorkers(g.state, reg.office.id, 12);
    for (const v of [...reg.office.vehicles]) {
      removeMachineryFromOffice(g.state, reg.office.id, v.id);
    }
    dispatchConstructionOffices(g.state);
    expect(siteB.site.stallReason).toBe('out_of_machinery');
    expect(siteB.site.laborDelivered).toBe(0);
  });

  test('dispatches materials + crews within road range and scales build speed with machinery + workers', () => {
    const gSlow = setupRepublicRoad(21);
    const gFast = setupRepublicRoad(21);

    const bSlow = placeCityBuilding(gSlow.state, gSlow.state.company, 'office_block', 22, 20, 0, { staged: true }).building;
    const bFast = placeCityBuilding(gFast.state, gFast.state.company, 'office_block', 22, 20, 0, { staged: true }).building;

    // Slow office: 1 excavator, 4 workers
    const oSlow = registerConstructionOffice(gSlow.state, {
      x: 12,
      y: 20,
      range: 20,
      workersAvailable: 4,
      vehicles: ['excavator'],
      materialStock: { steel: 30, concrete: 30 },
    }).office;

    // Fast office: 3 vehicles (excavator, crane, paver), 12 workers
    const oFast = registerConstructionOffice(gFast.state, {
      x: 12,
      y: 20,
      range: 20,
      workersAvailable: 12,
      vehicles: ['excavator', 'crane', 'paver'],
      materialStock: { steel: 30, concrete: 30 },
    }).office;
    stockOfficeMaterials(gFast.state, oFast.id, 'steel', 10);

    for (let i = 0; i < 20; i++) {
      constructionTick({ state: gSlow.state });
      tickCityBuildingConstruction(gSlow.state);
      constructionTick({ state: gFast.state });
      tickCityBuildingConstruction(gFast.state);
    }

    // Both offices dispatched materials & labor, and the better-equipped office progressed strictly faster
    expect(oSlow.dispatchedCount).toBeGreaterThan(0);
    expect(oFast.dispatchedCount).toBeGreaterThan(0);
    expect(bFast.site.laborDelivered).toBeGreaterThan(bSlow.site.laborDelivered);
    expect(bFast.speedMultiplier).toBeGreaterThan(bSlow.speedMultiplier);
    expect(bFast.progress).toBeGreaterThan(bSlow.progress);

    // Let the fast site run to completion
    for (let i = 0; i < 120; i++) {
      constructionTick({ state: gFast.state });
      tickCityBuildingConstruction(gFast.state);
    }
    expect(bFast.stage).toBe(3);
    expect(bFast.site.phase).toBe('complete');
    expect(bFast.site.stallReason).toBeNull();
  });

  test('strict Republic Mode blocks rushConstructionJob and stalls infra jobs without an in-range office', () => {
    const g = setupRepublicRoad(33);
    const r = g.queueConstructionJob({ kind: 'road', x0: 14, y0: 21, x1: 18, y1: 21 });
    expect(r.ok).toBe(true);

    const rush = g.rushConstructionJob(r.job.id);
    expect(rush.ok).toBe(false);
    expect(rush.reason).toContain('Realistic Mode');

    // No office registered -> job stalls cleanly
    constructionTick({ state: g.state });
    expect(r.job.stalled).toBe(true);
    expect(r.job.stallReason).toBe('no_construction_office_in_range');
    expect(r.job.elapsedTicks).toBe(0);

    // Register an in-range office with machinery + crew -> job resumes and advances
    registerConstructionOffice(g.state, {
      x: 12,
      y: 22,
      range: 20,
      workersAvailable: 10,
      vehicles: ['excavator', 'paver', 'roller'],
    });
    constructionTick({ state: g.state });
    expect(r.job.stalled).toBe(false);
    expect(r.job.stallReason).toBeNull();
    expect(r.job.elapsedTicks).toBeGreaterThan(0);
  });
});
