/** Construction Manager & animated vehicle sprites (constructionManager.js + sprites/construction.js). */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { CONSTRUCTION_VEHICLES, CONSTRUCTION_JOB_PROFILES } from '../js/config/constructionVehicles.js';
import { constructionSpritePose } from '../js/renderer/sprites/construction.js';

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
