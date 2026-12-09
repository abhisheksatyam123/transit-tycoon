/**
 * Wave 21 Agent 4 — Persistence, Multiplayer Checksums/Ownership, RCO Material Economy & Sim QA Suite.
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import { stateChecksum, executeCommand } from '../js/simulation/commandBus.js';
import { placeCityBuilding, demolishCityBuilding } from '../js/simulation/cityBuildings.js';
import { placeUtilityLink, removeUtilityLink } from '../js/simulation/utilityLinks.js';
import { placeFactoryConduit, removeFactoryConduit } from '../js/simulation/factoryConduits.js';
import { recomputeHeatingNetwork } from '../js/simulation/heatingNetwork.js';
import { HEAT_EXCHANGER_ID } from '../js/config/utilityBuildings.js';
import {
  registerRailConstructionOffice,
  assignTracklayerToOffice,
} from '../js/simulation/railConstruction.js';
import {
  queueConstructionJob,
  cancelConstructionJob,
  constructionTick,
} from '../js/simulation/constructionManager.js';
import { createCompany } from '../js/simulation/economy.js';
import { RIVAL_OWNED } from '../js/simulation/owner.js';

function makeCleanFlatGame(seed = 2101) {
  const g = flatGame(seed);
  g.state.towns = [];
  g.state.company.money = 2_000_000;
  const W = g.state.map.width;
  for (let y = 8; y <= 36; y++) {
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

function addRival(state, id = 1, money = 1_000_000) {
  const rival = createCompany(`Rival ${id}`);
  rival.id = id;
  rival.money = money;
  if (!Array.isArray(state.rivals)) state.rivals = [];
  state.rivals.push(rival);
  return rival;
}

describe('Wave 21 — Save/Load Round-Trip & migrate() ID Reconciliation', () => {
  test('reconciles nextRailOfficeId, nextTracklayerId, utilityLinks.nextId, factoryConduits.nextId, and prunes orphaned conduits', () => {
    const g = makeCleanFlatGame(2102);
    expect(g.buildRoad(4, 20, 40, 20).ok).toBe(true);
    const mine = placeCityBuilding(g.state, g.state.company, 'coal_mine', 6, 18, 0, { ignoreDeposits: true });
    const yard = placeCityBuilding(g.state, g.state.company, 'aggregate_yard', 10, 18, 0);
    const rco = placeCityBuilding(g.state, g.state.company, 'rail_construction_office', 16, 18, 0);
    expect(mine.ok && yard.ok && rco.ok).toBe(true);

    const officeId = g.state.construction.railOffices[0].id;
    const tl = assignTracklayerToOffice(g.state, officeId, 'tracklayer_edk', { free: true });
    expect(tl.ok).toBe(true);

    const ul = placeUtilityLink(g.ctx, 'power_line', 6, 15, 12, 15);
    expect(ul.ok).toBe(true);

    const fc = placeFactoryConduit(g.ctx, 'conveyor', mine.id, yard.id);
    expect(fc.ok).toBe(true);

    // Inject stale low nextId counters & an orphaned conduit referencing a non-existent building id 9999
    const raw = JSON.parse(serializeState(g.state));
    raw.construction.railOffices[0].id = 7;
    raw.construction.nextRailOfficeId = 1;
    raw.construction.tracklayers[0].id = 11;
    raw.construction.tracklayers[0].officeId = 7;
    raw.construction.nextTracklayerId = 2;
    raw.utilityLinks.links[0].id = 5;
    raw.utilityLinks.nextId = 1;
    raw.factoryConduits.links[0].id = 4;
    raw.factoryConduits.links.push({
      id: 9,
      kind: 'conveyor',
      fromId: mine.id,
      toId: 9999,
      tiles: [{ x: 6, y: 18 }, { x: 7, y: 18 }],
      throughput: 24,
      ownerId: null,
      lastMoved: 0,
      lastResId: null,
    });
    raw.factoryConduits.nextId = 1;

    const loaded = parseState(JSON.stringify(raw));
    expect(loaded.construction.nextRailOfficeId).toBe(8);
    expect(loaded.construction.nextTracklayerId).toBe(12);
    expect(loaded.utilityLinks.nextId).toBe(6);
    expect(loaded.factoryConduits.nextId).toBe(10);
    // Orphaned conduit id=9 pruned, valid conduit id=4 preserved
    expect(loaded.factoryConduits.links.length).toBe(1);
    expect(loaded.factoryConduits.links[0].id).toBe(4);
  });
});

describe('Wave 21 — Demolition Cleanup of Conduits & RCO Tracklayers', () => {
  test('demolishCityBuilding prunes factoryConduits referencing demolished building and tracklayers of demolished RCO', () => {
    const g = makeCleanFlatGame(2103);
    expect(g.buildRoad(4, 20, 40, 20).ok).toBe(true);

    const mine = placeCityBuilding(g.state, g.state.company, 'coal_mine', 6, 18, 0, { ignoreDeposits: true });
    const yard = placeCityBuilding(g.state, g.state.company, 'aggregate_yard', 10, 18, 0);
    const rco1 = placeCityBuilding(g.state, g.state.company, 'rail_construction_office', 16, 18, 0);
    const rco2 = placeCityBuilding(g.state, g.state.company, 'rail_construction_office', 22, 18, 0);
    expect(mine.ok && yard.ok && rco1.ok && rco2.ok).toBe(true);

    const fc = placeFactoryConduit(g.ctx, 'conveyor', mine.id, yard.id);
    expect(fc.ok).toBe(true);
    expect(g.state.factoryConduits.links.length).toBe(1);

    const office1 = g.state.construction.railOffices.find((o) => o.buildingId === rco1.id);
    const office2 = g.state.construction.railOffices.find((o) => o.buildingId === rco2.id);
    expect(assignTracklayerToOffice(g.state, office1.id, 'tracklayer_edk', { free: true }).ok).toBe(true);
    expect(assignTracklayerToOffice(g.state, office2.id, 'catenary_car', { free: true }).ok).toBe(true);
    expect(g.state.construction.tracklayers.length).toBe(2);

    // Demolishing mine prunes conduit
    const demMine = demolishCityBuilding(g.state, g.state.company, 6, 18);
    expect(demMine.ok).toBe(true);
    expect(g.state.factoryConduits.links.length).toBe(0);

    // Demolishing rco1 prunes only office1 and its tracklayer; office2 & its catenary_car remain
    const demRco1 = demolishCityBuilding(g.state, g.state.company, 16, 18);
    expect(demRco1.ok).toBe(true);
    expect(g.state.construction.railOffices.length).toBe(1);
    expect(g.state.construction.railOffices[0].id).toBe(office2.id);
    expect(g.state.construction.tracklayers.length).toBe(1);
    expect(g.state.construction.tracklayers[0].officeId).toBe(office2.id);
  });
});

describe('Wave 21 — Multiplayer Ownership Isolation & Edge Cases', () => {
  test('utilityLinks stamps ownerId, bills rival via companyById, blocks rival removal, rejects 1-tile and duplicates', () => {
    const g = makeCleanFlatGame(2104);
    const rival = addRival(g.state, 1, 500_000);
    const hostBefore = g.state.company.money;
    const rivalBefore = rival.money;

    // Degenerate 1-tile link rejected
    const degen = placeUtilityLink(g.ctx, 'power_line', 10, 10, 10, 10);
    expect(degen.ok).toBe(false);

    // Rival places power_line -> billed to rival, stamped ownerId: 1
    const placed = placeUtilityLink(g.ctx, 'power_line', 10, 10, 14, 10, { owner: 1 });
    expect(placed.ok).toBe(true);
    expect(placed.link.ownerId).toBe(1);
    expect(rival.money).toBeLessThan(rivalBefore);
    expect(g.state.company.money).toBe(hostBefore);

    // Duplicate forward & reversed corridors rejected
    expect(placeUtilityLink(g.ctx, 'power_line', 10, 10, 14, 10, { owner: 1 }).ok).toBe(false);
    expect(placeUtilityLink(g.ctx, 'power_line', 14, 10, 10, 10, { owner: 1 }).ok).toBe(false);

    // Host cannot remove rival's utility link
    const hostRem = removeUtilityLink(g.ctx, 12, 10, 'power_line');
    expect(hostRem.ok).toBe(false);
    expect(hostRem.error).toBe(RIVAL_OWNED);
    expect(g.state.utilityLinks.links.length).toBe(1);

    // Rival can remove own link
    const rivalRem = removeUtilityLink(g.ctx, 12, 10, 'power_line', { owner: 1 });
    expect(rivalRem.ok).toBe(true);
    expect(g.state.utilityLinks.links.length).toBe(0);
  });

  test('factoryConduits blocks host deleting rival conduit, blocks bidirectional B->A, and skips spend in editor mode', () => {
    const g = makeCleanFlatGame(2105);
    const rival = addRival(g.state, 1, 500_000);
    expect(g.buildRoad(4, 20, 40, 20).ok).toBe(true);

    const yardA = placeCityBuilding(g.state, rival, 'aggregate_yard', 6, 18, 0, { owner: 1 });
    const yardB = placeCityBuilding(g.state, rival, 'aggregate_yard', 10, 18, 0, { owner: 1 });
    expect(yardA.ok && yardB.ok).toBe(true);

    const cAB = placeFactoryConduit(g.ctx, 'conveyor', yardA.id, yardB.id, { owner: 1 });
    expect(cAB.ok).toBe(true);

    // Reverse B -> A of same kind blocked
    const cBA = placeFactoryConduit(g.ctx, 'conveyor', yardB.id, yardA.id, { owner: 1 });
    expect(cBA.ok).toBe(false);

    // Host omitting opts cannot delete rival's conduit
    const hostDel = removeFactoryConduit(g.ctx, cAB.link.id);
    expect(hostDel.ok).toBe(false);
    expect(hostDel.error).toBe(RIVAL_OWNED);
    expect(g.state.factoryConduits.links.length).toBe(1);

    // Editor mode skips spend
    const hostYard1 = placeCityBuilding(g.state, g.state.company, 'aggregate_yard', 16, 18, 0);
    const hostYard2 = placeCityBuilding(g.state, g.state.company, 'aggregate_yard', 20, 18, 0);
    g.state.editor = true;
    const hostMoney = g.state.company.money;
    const edRes = placeFactoryConduit(g.ctx, 'conveyor', hostYard1.id, hostYard2.id);
    expect(edRes.ok).toBe(true);
    expect(g.state.company.money).toBe(hostMoney);
  });

  test('RCO prefers numeric building.id, bills rival via spend, respects editor mode, and isolates dispatch by ownerId', () => {
    const g = makeCleanFlatGame(2106);
    const rival = addRival(g.state, 1, 500_000);
    expect(g.buildRail(10, 20, 18, 20).ok).toBe(true);

    // Passing a cityBuilding-shaped record with string buildingId prefers numeric id
    // Wave 24 enforces callerOwnerOf ownership check on registerRailConstructionOffice
    const prevCompany = g.state.activeCompanyId;
    g.state.activeCompanyId = 1;
    let reg;
    try {
      reg = registerRailConstructionOffice(g.state, {
        id: 42,
        buildingId: 'rail_construction_office',
        originX: 10,
        originY: 18,
        w: 3,
        h: 2,
        ownerId: 1,
      });
    } finally {
      g.state.activeCompanyId = prevCompany;
    }
    expect(reg.ok).toBe(true);
    expect(reg.office.buildingId).toBe(42);

    // Assign tracklayer bills rival's company via spend()
    const rivalBefore = rival.money;
    const hostBefore = g.state.company.money;
    const tl = assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { owner: 1 });
    expect(tl.ok).toBe(true);
    expect(rival.money).toBeLessThan(rivalBefore);
    expect(rival.ledger.current.byType.construction).toBeGreaterThan(0);
    expect(g.state.company.money).toBe(hostBefore);

    // Editor mode skips cost
    g.state.editor = true;
    const rivalBeforeEd = rival.money;
    const tlEd = assignTracklayerToOffice(g.state, reg.office.id, 'catenary_car', { owner: 1 });
    expect(tlEd.ok).toBe(true);
    expect(tlEd.cost).toBe(0);
    expect(rival.money).toBe(rivalBeforeEd);
    delete g.state.editor;

    // Host queues rail job adjacent to rival RCO -> rival RCO must NOT dispatch to host job
    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);
    const q = queueConstructionJob(g.ctx, {
      kind: 'rail',
      layer: 'rail',
      x0: 18,
      y0: 20,
      x1: 21,
      y1: 20,
    });
    expect(q.ok).toBe(true);
    constructionTick(g.ctx);
    expect(q.job.stalled).toBe(true);
    expect(q.job.stallReason).toBe('no_rail_connection_to_rco');
    expect(g.state.construction.tracklayers[0].status).toBe('idle');
  });
});

describe('Wave 21 — stateChecksum() Phase C Coverage & Classic Mode Stability', () => {
  test('stateChecksum reacts to utilityLinks, factoryConduits, railOffices, and tracklayers without altering Classic Mode', () => {
    const gClassic1 = flatGame(2107);
    const gClassic2 = flatGame(2107);
    expect(stateChecksum(gClassic1.state)).toBe(stateChecksum(gClassic2.state));

    const g = makeCleanFlatGame(2108);
    expect(g.buildRoad(4, 20, 30, 20).ok).toBe(true);
    const mine = placeCityBuilding(g.state, g.state.company, 'coal_mine', 6, 18, 0, { ignoreDeposits: true });
    const yard = placeCityBuilding(g.state, g.state.company, 'aggregate_yard', 10, 18, 0);
    expect(mine.ok && yard.ok).toBe(true);

    // 1. utilityLinks mutation changes checksum
    const c0 = stateChecksum(g.state);
    expect(placeUtilityLink(g.ctx, 'power_line', 6, 14, 10, 14).ok).toBe(true);
    const c1 = stateChecksum(g.state);
    expect(c1).not.toBe(c0);

    // 2. factoryConduits mutation changes checksum
    expect(placeFactoryConduit(g.ctx, 'conveyor', mine.id, yard.id).ok).toBe(true);
    const c2 = stateChecksum(g.state);
    expect(c2).not.toBe(c1);

    // 3. railOffices mutation changes checksum
    const reg = registerRailConstructionOffice(g.state, { x: 16, y: 18, w: 3, h: 2 });
    expect(reg.ok).toBe(true);
    const c3 = stateChecksum(g.state);
    expect(c3).not.toBe(c2);

    // 4. tracklayers mutation changes checksum
    expect(assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true }).ok).toBe(true);
    const c4 = stateChecksum(g.state);
    expect(c4).not.toBe(c3);
  });
});

describe('Wave 21 — Tracklayer startReturnTrip No-Teleport', () => {
  test('canceling an outbound rail job reverses only traveled tiles instead of teleporting to path end', () => {
    const g = makeCleanFlatGame(2109);
    // Long railhead from (10,20) to (26,20)
    expect(g.buildRail(10, 20, 26, 20).ok).toBe(true);
    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true }).ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);
    const q = queueConstructionJob(g.ctx, {
      kind: 'rail',
      layer: 'rail',
      x0: 26,
      y0: 20,
      x1: 30,
      y1: 20,
    });
    expect(q.ok).toBe(true);

    // Dispatch and travel ~3 tiles along the 15-tile path
    for (let t = 0; t < 12; t++) constructionTick(g.ctx);
    const u = g.state.construction.tracklayers[0];
    expect(u.status).toBe('outbound_rail');
    const xBeforeCancel = u.x;
    expect(xBeforeCancel).toBeLessThan(20);

    // Cancel job mid-trip -> next tick switches to returning_rail without jumping to x=26
    expect(cancelConstructionJob(g.ctx, q.job.id).ok).toBe(true);
    constructionTick(g.ctx);
    expect(u.status).toBe('returning_rail');
    expect(Math.abs(u.x - xBeforeCancel)).toBeLessThanOrEqual(2);
    expect(u.x).toBeLessThan(20);
  });
});

describe('Wave 21 — Heating Network Live-Node Preference & Exchanger Demand Cap', () => {
  test('prefers live/powered plant over closer dead/unpowered exchanger and caps per-exchanger network demand', () => {
    // 1. Live node preference: unpowered exchanger is 2 tiles from home; live plant is 6 tiles from home
    const deadHex = { id: 1, buildingId: HEAT_EXCHANGER_ID, originX: 12, originY: 10, w: 1, h: 1, stage: 3, powerRatio: 0 };
    const livePlant = { id: 2, buildingId: 'heating_plant', originX: 16, originY: 10, w: 2, h: 2, stage: 3, lastRan: true };
    const home = { id: 3, buildingId: 'apartment_block', category: 'residential', originX: 10, originY: 10, stage: 3, pop: 200 };
    const state1 = {
      settings: { republicMode: true },
      cityBuildings: [deadHex, livePlant, home],
    };
    recomputeHeatingNetwork(state1);
    expect(state1.heatingNetwork.byBuilding[3]).toBe(1);
    expect(state1.heatingNetwork.unheated).toBe(0);

    // 2. Per-exchanger demand cap: plant cap = 1500, two exchangers each cap = 800
    // Exchanger A has 2400 pop (overloaded -> capped at 800 network demand), Exchanger B has 700 pop
    // Total network demand = 800 + 700 = 1500 <= 1500 -> Exchanger B stays at ratio 1.0!
    const plant = { id: 10, buildingId: 'heating_plant', originX: 10, originY: 10, w: 2, h: 2, stage: 3, lastRan: true };
    const hexA = { id: 11, buildingId: HEAT_EXCHANGER_ID, originX: 30, originY: 10, w: 1, h: 1, stage: 3, powerRatio: 1 };
    const hexB = { id: 12, buildingId: HEAT_EXCHANGER_ID, originX: 10, originY: 30, w: 1, h: 1, stage: 3, powerRatio: 1 };
    const homeA = { id: 13, buildingId: 'apartment_block', category: 'residential', originX: 33, originY: 10, stage: 3, pop: 2400 };
    const homeB = { id: 14, buildingId: 'apartment_block', category: 'residential', originX: 10, originY: 33, stage: 3, pop: 700 };
    const state2 = {
      settings: { republicMode: true },
      cityBuildings: [plant, hexA, hexB, homeA, homeB],
    };
    recomputeHeatingNetwork(state2);
    expect(state2.heatingNetwork.networks[0].demand).toBe(1500);
    expect(state2.heatingNetwork.networks[0].ratio).toBe(1);
    expect(state2.heatingNetwork.byBuilding[14]).toBe(1);
    expect(state2.heatingNetwork.byBuilding[13]).toBeCloseTo(800 / 2400, 2);
  });
});

describe('Wave 21 — RCO Real Material Sourcing', () => {
  test('stalls with out_of_materials under realisticConstruction + physicalResources when unavailable, then completes from RCO stock/storage', () => {
    const g = makeCleanFlatGame(2110);
    expect(g.buildRail(10, 20, 14, 20).ok).toBe(true);
    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true }).ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'customs', false);

    const q = queueConstructionJob(g.ctx, {
      kind: 'rail',
      layer: 'rail',
      x0: 14,
      y0: 20,
      x1: 16,
      y1: 20,
    });
    expect(q.ok).toBe(true);

    // Run ticks: tracklayer arrives at job and stalls with out_of_materials
    for (let t = 0; t < 40; t++) constructionTick(g.ctx);
    expect(q.job.stalled).toBe(true);
    expect(q.job.stallReason).toBe('out_of_materials');
    expect(q.job.elapsedTicks).toBe(0);

    // Stock RCO with required steel & concrete -> job un-stalls, consumes stock, and completes
    reg.office.materialStock = { steel: 50, concrete: 50 };
    for (let t = 0; t < 200; t++) {
      constructionTick(g.ctx);
      if (g.state.construction.jobs.length === 0) break;
    }
    expect(g.state.construction.jobs.length).toBe(0);
    expect(g.state.construction.completed).toBe(1);
    expect(reg.office.materialStock.steel).toBeLessThan(50);
    expect(reg.office.materialStock.concrete).toBeLessThan(50);
  });

  test('sources materials via customs when enabled and affordable, and stalls when broke', () => {
    const g = makeCleanFlatGame(2111);
    expect(g.buildRail(10, 20, 14, 20).ok).toBe(true);
    const reg = registerRailConstructionOffice(g.state, { x: 10, y: 18, w: 3, h: 2 });
    expect(assignTracklayerToOffice(g.state, reg.office.id, 'tracklayer_edk', { free: true }).ok).toBe(true);

    setSetting(g.state, 'stagedConstruction', true);
    setSetting(g.state, 'realisticConstruction', true);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'customs', true);

    const q = queueConstructionJob(g.ctx, {
      kind: 'rail',
      layer: 'rail',
      x0: 14,
      y0: 20,
      x1: 16,
      y1: 20,
    });
    expect(q.ok).toBe(true);

    // Zero money -> cannot afford customs import -> stalls with out_of_materials
    g.state.company.money = 0;
    for (let t = 0; t < 40; t++) constructionTick(g.ctx);
    expect(q.job.stalled).toBe(true);
    expect(q.job.stallReason).toBe('out_of_materials');

    // Fund company -> imports via customs, deducts money, and completes
    g.state.company.money = 500_000;
    for (let t = 0; t < 200; t++) {
      constructionTick(g.ctx);
      if (g.state.construction.jobs.length === 0) break;
    }
    expect(g.state.construction.jobs.length).toBe(0);
    expect(g.state.construction.completed).toBe(1);
    expect(g.state.company.money).toBeLessThan(500_000);
  });
});
