/** Wave 1 Track C: Realistic Infrastructure Construction & Track/Station/Airport Tech Gating. */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { unlockTech, getTransportTechRequirement } from '../js/simulation/techTree.js';
import {
  registerConstructionOffice,
  stockOfficeMaterials,
  constructionTick,
  infraMaterialRequirements,
  jobMaterialFraction,
  creditConstructionJobMaterials,
} from '../js/simulation/constructionManager.js';

describe('Wave 1 Track C: Transport Infrastructure Tech Gating', () => {
  test('techTreeGating: false leaves rail, highway, stations, depots, and airports unchanged', () => {
    const g = flatGame(101);
    g.state.date.year = 2025;
    g.state.company.money = 5_000_000;

    expect(g.buildRail(10, 16, 14, 16, { electric: true }).ok).toBe(true);
    expect(g.buildRail(10, 18, 14, 18, { trk: 2 }).ok).toBe(true);
    expect(g.buildRail(10, 20, 14, 20, { trk: 3 }).ok).toBe(true);
    expect(g.buildRoad(10, 22, 14, 22, { highway: true }).ok).toBe(true);
    expect(g.buildRailStation(20, 18, 'x', 2, { trk: 2 }).ok).toBe(true);
    expect(g.buildRailStation(20, 20, 'x', 2, { trk: 3 }).ok).toBe(true);
    expect(g.buildAirport(30, 16).ok).toBe(true);
  });

  test('techTreeGating: true keeps starter steam rail and basic roads unlocked, gates advanced track & highways', () => {
    const g = flatGame(102);
    g.state.date.year = 2025;
    g.state.company.money = 5_000_000;
    setSetting(g.state, 'techTreeGating', true);

    // Starter steam rail and basic street roads remain unlocked at start
    expect(g.buildRail(10, 16, 14, 16).ok).toBe(true);
    expect(g.buildRoad(10, 18, 14, 18).ok).toBe(true);
    expect(g.buildRoad(10, 19, 14, 19, { roadType: 'street' }).ok).toBe(true);

    // Electrified rail gated (both electric:true and railType:1, including dryRun)
    const elReq = getTransportTechRequirement('electric_rail');
    const rEl = g.buildRail(10, 20, 14, 20, { electric: true });
    expect(rEl.ok).toBe(false);
    expect(rEl.error).toBe(`Requires research: ${elReq.name}`);
    expect(rEl.reason).toBe(`Requires research: ${elReq.name}`);
    const rElDry = g.buildRail(10, 20, 14, 20, { electric: true, dryRun: true });
    expect(rElDry.ok).toBe(false);
    expect(rElDry.reason).toBe(`Requires research: ${elReq.name}`);
    const rElType = g.buildRail(10, 20, 14, 20, { railType: 1 });
    expect(rElType.ok).toBe(false);
    expect(rElType.reason).toBe(`Requires research: ${elReq.name}`);

    // Monorail gated
    const monoReq = getTransportTechRequirement('monorail');
    const rMono = g.buildRail(10, 21, 14, 21, { trk: 2 });
    expect(rMono.ok).toBe(false);
    expect(rMono.error).toBe(`Requires research: ${monoReq.name}`);
    expect(rMono.reason).toBe(`Requires research: ${monoReq.name}`);

    // Maglev gated
    const magReq = getTransportTechRequirement('maglev_rail');
    const rMag = g.buildRail(10, 22, 14, 22, { trk: 3 });
    expect(rMag.ok).toBe(false);
    expect(rMag.error).toBe(`Requires research: ${magReq.name}`);
    expect(rMag.reason).toBe(`Requires research: ${magReq.name}`);

    // Highway gated (both highway:true and roadType:'highway')
    const rHwy = g.buildRoad(10, 24, 14, 24, { highway: true });
    expect(rHwy.ok).toBe(false);
    expect(rHwy.error).toContain('Requires research:');
    expect(rHwy.reason).toBe(rHwy.error);
    const rHwyTyped = g.buildRoad(10, 24, 14, 24, { roadType: 'highway' });
    expect(rHwyTyped.ok).toBe(false);
    expect(rHwyTyped.reason).toBe(rHwy.reason);

    // Unlocking the techs lifts the gates
    unlockTech(g.state, 'smart_traffic_control', { free: true });
    expect(g.buildRoad(10, 24, 14, 24, { highway: true }).ok).toBe(true);
    expect(g.buildRoad(10, 25, 14, 25, { roadType: 'highway' }).ok).toBe(true);

    unlockTech(g.state, 'semiconductors', { free: true });
    expect(g.buildRail(10, 20, 14, 20, { electric: true }).ok).toBe(true);
    expect(g.buildRail(10, 21, 14, 21, { trk: 2 }).ok).toBe(true);
    expect(g.buildRail(10, 22, 14, 22, { trk: 3 }).ok).toBe(false); // maglev still locked

    unlockTech(g.state, 'automation_robotics', { free: true });
    expect(g.buildRail(10, 22, 14, 22, { trk: 3 }).ok).toBe(true);
  });

  test('techTreeGating: true gates electrified/monorail/maglev stations, depots, and airports', () => {
    const g = flatGame(103);
    g.state.date.year = 2025;
    g.state.company.money = 5_000_000;
    setSetting(g.state, 'techTreeGating', true);

    // Starter plain rail station and depot remain unlocked
    expect(g.buildRailStation(10, 16, 'x', 2).ok).toBe(true);
    expect(g.buildDepot(10, 18, 'rail', 1).ok).toBe(true);
    expect(g.buildDepot(12, 18, 'road', 1).ok).toBe(true);

    // Advanced rail stations & depots gated
    const elReq = getTransportTechRequirement('electric_rail');
    const monoReq = getTransportTechRequirement('monorail');
    const magReq = getTransportTechRequirement('maglev_rail');
    const airReq = getTransportTechRequirement('airport');

    const stEl = g.buildRailStation(16, 16, 'x', 2, { electric: true });
    expect(stEl.ok).toBe(false);
    expect(stEl.reason).toBe(`Requires research: ${elReq.name}`);

    const stMono = g.buildRailStation(16, 18, 'x', 2, { trk: 2 });
    expect(stMono.ok).toBe(false);
    expect(stMono.reason).toBe(`Requires research: ${monoReq.name}`);

    const stMag = g.buildRailStation(16, 20, 'x', 2, { trk: 3 });
    expect(stMag.ok).toBe(false);
    expect(stMag.reason).toBe(`Requires research: ${magReq.name}`);

    const depMag = g.buildDepot(16, 22, 'rail', 1, { trk: 3 });
    expect(depMag.ok).toBe(false);
    expect(depMag.reason).toBe(`Requires research: ${magReq.name}`);

    // Airport gated (including dryRun)
    const ap = g.buildAirport(30, 16);
    expect(ap.ok).toBe(false);
    expect(ap.error).toBe(`Requires research: ${airReq.name}`);
    expect(ap.reason).toBe(`Requires research: ${airReq.name}`);
    const apDry = g.buildAirport(30, 16, { dryRun: true });
    expect(apDry.ok).toBe(false);
    expect(apDry.reason).toBe(`Requires research: ${airReq.name}`);

    // Unlock aviation -> airport succeeds
    unlockTech(g.state, 'bauxite_refining', { free: true });
    expect(g.buildAirport(30, 16, { dryRun: true }).ok).toBe(true);
    expect(g.buildAirport(30, 16).ok).toBe(true);

    // Unlock smart_traffic_control -> electric station succeeds; monorail still gated by semiconductors
    unlockTech(g.state, 'smart_traffic_control', { free: true });
    expect(g.buildRailStation(16, 16, 'x', 2, { electric: true }).ok).toBe(true);
    expect(g.buildRailStation(16, 18, 'x', 2, { trk: 2 }).ok).toBe(false);
    // Unlock semiconductors -> monorail station/depot succeed
    unlockTech(g.state, 'semiconductors', { free: true });
    expect(g.buildRailStation(16, 18, 'x', 2, { trk: 2 }).ok).toBe(true);
    expect(g.buildDepot(16, 22, 'rail', 1, { trk: 2 }).ok).toBe(true);

    // Unlock automation_robotics -> maglev station/depot succeed
    unlockTech(g.state, 'automation_robotics', { free: true });
    expect(g.buildRailStation(16, 20, 'x', 2, { trk: 3 }).ok).toBe(true);
    expect(g.buildDepot(18, 22, 'rail', 1, { trk: 3 }).ok).toBe(true);
  });
});

describe('Wave 1 Track C: Realistic Infrastructure Construction', () => {
  test('realisticConstruction: false keeps buildRail, buildRoad, and buildRailStation instant and deterministic', () => {
    const g1 = flatGame(201);
    const g2 = flatGame(201);
    for (const g of [g1, g2]) {
      const r1 = g.buildRoad(10, 16, 14, 16);
      const r2 = g.buildRail(10, 18, 14, 18);
      const r3 = g.buildRailStation(10, 20, 'x', 3);
      expect(r1.ok && !r1.staged).toBe(true);
      expect(r2.ok && !r2.staged).toBe(true);
      expect(r3.ok && !r3.staged).toBe(true);
      expect(g.tile(12, 16).road).toBeGreaterThan(0);
      expect(g.tile(12, 18).rail).toBeGreaterThan(0);
      expect(g.tile(11, 20).building?.type).toBe('station');
      expect(g.listConstructionJobs().jobs.length).toBe(0);
    }
    expect(g1.serialize()).toBe(g2.serialize());
  });

  test('realisticConstruction: true keeps basic street roads instant while staging rail, highways, bridges, and stations with material requirements', () => {
    const g = flatGame(202);
    g.state.towns = [];
    g.state.company.money = 5_000_000;
    setSetting(g.state, 'realisticConstruction', true);
    setSetting(g.state, 'noInstantConstruction', true);

    // Basic dirt/street road stays instant for bootstrapping
    const bootRoad = g.buildRoad(10, 22, 36, 22);
    expect(bootRoad.ok).toBe(true);
    expect(bootRoad.staged).toBeUndefined();
    expect(g.tile(20, 22).road).toBeGreaterThan(0);

    // dryRun validates without queuing a job
    const dryRail = g.buildRail(14, 20, 18, 20, { dryRun: true });
    expect(dryRail.ok).toBe(true);
    expect(g.listConstructionJobs().jobs.length).toBe(0);

    // Rail queues a material-backed job scaled by tile count (5 tiles)
    const rRail = g.buildRail(14, 20, 18, 20);
    expect(rRail.ok).toBe(true);
    expect(rRail.staged).toBe(true);
    expect(rRail.job.kind).toBe('rail');
    expect(rRail.job.materials.required).toEqual(infraMaterialRequirements('rail', 5));
    expect(g.tile(15, 20).rail).toBe(0); // not yet built

    // Highway queues a material-backed road job (4 tiles)
    const rHwy = g.buildRoad(14, 24, 17, 24, { highway: true });
    expect(rHwy.ok).toBe(true);
    expect(rHwy.staged).toBe(true);
    expect(rHwy.job.kind).toBe('road');
    expect(rHwy.job.materials.required).toEqual(infraMaterialRequirements('road', 4));
    expect(g.tile(15, 24).road).toBe(0);

    // Water bridge queues a material-backed bridge job (4 tiles)
    g.tile(21, 20).terrain = 'water';
    g.tile(22, 20).terrain = 'water';
    const rBridge = g.buildRail(20, 20, 23, 20);
    expect(rBridge.ok).toBe(true);
    expect(rBridge.staged).toBe(true);
    expect(rBridge.job.kind).toBe('bridge');
    expect(rBridge.job.materials.required).toEqual(infraMaterialRequirements('bridge', 4));
    expect(g.tile(21, 20).rail).toBe(0);

    // Rail station queues a material-backed station job (3 tiles)
    const rSt = g.buildRailStation(26, 20, 'x', 3);
    expect(rSt.ok).toBe(true);
    expect(rSt.staged).toBe(true);
    expect(rSt.job.kind).toBe('station');
    expect(rSt.job.materials.required).toEqual(infraMaterialRequirements('station', 3));
    expect(g.tile(26, 20).building).toBeNull();

    // rushConstructionJob refused under noInstantConstruction
    const rush = g.rushConstructionJob(rRail.job.id);
    expect(rush.ok).toBe(false);
    expect(rush.reason).toContain('Realistic Mode');

    // Without any Construction Office in range, jobs stall cleanly
    constructionTick({ state: g.state });
    expect(rRail.job.stalled).toBe(true);
    expect(rRail.job.stallReason).toBe('no_construction_office_in_range');
    expect(rSt.job.stalled).toBe(true);
    expect(rSt.job.stallReason).toBe('no_construction_office_in_range');

    // Register an in-range Construction Office with machinery + workers, but NO materials
    const reg = registerConstructionOffice(g.state, {
      x: 16,
      y: 22,
      range: 24,
      workersAvailable: 12,
      vehicles: ['excavator', 'crane', 'track_layer', 'paver'],
    });
    expect(reg.ok).toBe(true);

    constructionTick({ state: g.state });
    expect(rRail.job.stalled).toBe(true);
    expect(rRail.job.stallReason).toBe('out_of_materials');
    expect(rRail.job.elapsedTicks).toBe(0);

    // Stock partial materials for the rail job -> advances partially, then stalls out_of_materials
    const halfSteel = Math.floor(rRail.job.materials.required.steel / 2);
    const halfConc = Math.floor(rRail.job.materials.required.concrete / 2);
    expect(creditConstructionJobMaterials(g.state, rRail.job.id, 'steel', halfSteel)).toBe(halfSteel);
    expect(creditConstructionJobMaterials(g.state, rRail.job.id, 'concrete', halfConc)).toBe(halfConc);
    expect(jobMaterialFraction(rRail.job)).toBeGreaterThan(0);
    expect(jobMaterialFraction(rRail.job)).toBeLessThan(1);

    for (let i = 0; i < 120; i++) constructionTick({ state: g.state });
    expect(rRail.job.elapsedTicks).toBeGreaterThan(0);
    expect(rRail.job.stalled).toBe(true);
    expect(rRail.job.stallReason).toBe('out_of_materials');
    expect(g.tile(15, 20).rail).toBe(0); // cannot finish without full materials

    // Stock abundant materials at the Construction Office -> all 4 jobs advance and complete
    stockOfficeMaterials(g.state, reg.office.id, 'steel', 200);
    stockOfficeMaterials(g.state, reg.office.id, 'concrete', 200);

    for (let i = 0; i < 300; i++) constructionTick({ state: g.state });
    expect(g.listConstructionJobs().jobs.length).toBe(0);
    expect(g.listConstructionJobs().completed).toBe(4);
    expect(g.tile(15, 20).rail).toBeGreaterThan(0);
    expect(g.tile(15, 24).road).toBeGreaterThan(0);
    expect(g.tile(15, 24).highway).toBe(1);
    expect(g.tile(21, 20).rail).toBeGreaterThan(0);
    expect(g.tile(26, 20).building?.type).toBe('station');
    expect(g.tile(28, 20).building?.type).toBe('station');
  });

  test('opts.staged: true works independently and save/load mid-construction is deterministic', () => {
    const g1 = flatGame(203);
    g1.state.towns = [];
    g1.state.company.money = 1_000_000;
    expect(g1.buildRoad(10, 22, 24, 22).ok).toBe(true);

    const reg = registerConstructionOffice(g1.state, {
      x: 12,
      y: 22,
      range: 20,
      workersAvailable: 10,
      vehicles: ['excavator', 'track_layer'],
      materialStock: { steel: 50, concrete: 50 },
    });
    expect(reg.ok).toBe(true);

    const r = g1.buildRail(14, 20, 17, 20, { staged: true });
    expect(r.ok).toBe(true);
    expect(r.staged).toBe(true);
    for (let i = 0; i < 10; i++) g1.step();

    const g2 = g1.constructor.deserialize(g1.serialize());
    for (let i = 0; i < 150; i++) { g1.step(); g2.step(); }
    expect(g1.serialize()).toBe(g2.serialize());
    expect(g1.tile(15, 20).rail).toBeGreaterThan(0);
  });
});
