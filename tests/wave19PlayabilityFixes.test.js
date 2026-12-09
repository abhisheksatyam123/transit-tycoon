/**
 * Wave 19A Track 1 — Playability & Logistics Wiring Fixes Regression Suite.
 *
 * Covers:
 *  1. P0-1: CO `to_source` auto-fetch from local storage & border `customs_house`,
 *     `creditConstructionJobMaterials`, `setOfficeSourceConfig`, and starter CO auto-sourcing.
 *  2. P0-2: Wave 18 `CO_DISPATCH_VEHICLES` (`dumper`, `concrete_mixer`, `bulldozer`, `worker_bus`)
 *     exposed in Construction Manager UI (`ALL_CONSTRUCTION_VEHICLES`, `OFFICE_MACHINERY_BUTTONS`).
 *  3. P1-1: `gas_station` freight bridge acceptance/delivery and `findFuelDepotNear` using
 *     `buildingAnchor(b)` (`originX`/`originY`, no `NaN`).
 *  4. P1-2: `repair_workshop` receiving `steel` & `electronics` via freight bridge and default
 *     Distribution Office auto-rules, plus `gas_station` receiving `fuel` via default DO auto-rules.
 *  5. P1-3 & P1-4: `BLDG_CATS` including `utilities`/`heating_plant` and `serviceRadiusForBuilding`
 *     returning `18` (`heating_plant`), `16` (`repair_workshop`), and `24` (`construction_office`).
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting } from '../js/simulation/settings.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import {
  CONSTRUCTION_VEHICLES,
  ROBOTIC_CONSTRUCTION_VEHICLES,
  CO_DISPATCH_VEHICLES,
} from '../js/config/constructionVehicles.js';
import { SITE_RESOURCES } from '../js/simulation/constructionSites.js';
import { CITY_BUILDINGS, CITY_BUILDING_BY_ID } from '../js/config/cityBuildings.js';
import {
  registerConstructionOffice,
  assignMachineryToOffice,
  setOfficeSourceConfig,
  findConstructionMaterialSource,
  creditConstructionJobMaterials,
  queueConstructionJob,
  constructionTick,
} from '../js/simulation/constructionManager.js';
import {
  tickDispatchTrips,
  activeTripsForOffice,
} from '../js/simulation/dispatchTrips.js';
import {
  syncSupplyStations,
  onStationSupplyDelivery,
  findFuelDepotNear,
  findRepairWorkshopNear,
} from '../js/simulation/supplyFreightBridge.js';
import { tickDistribution } from '../js/simulation/distribution.js';
import {
  ALL_CONSTRUCTION_VEHICLES,
  OFFICE_MACHINERY_BUTTONS,
  BLDG_CATS,
} from '../js/ui/windows/constructionManager.js';
import { serviceRadiusForBuilding } from '../js/ui/tools/cityBuilding.js';

function makeRepublicRoadGame(seed = 1901) {
  const g = flatGame(seed);
  g.state.towns = [];
  g.state.company.money = 1_000_000;
  for (let y = 17; y <= 23; y++) {
    for (let x = 2; x <= 56; x++) {
      const t = g.state.map.tiles[y * g.state.map.width + x];
      if (t) { t.building = null; t.object = null; t.trees = 0; t.terrain = 'grass'; t.height = 1; }
    }
  }
  expect(g.buildRoad(4, 20, 52, 20).ok).toBe(true);
  setSetting(g.state, 'republicMode', true);
  setSetting(g.state, 'physicalResources', true);
  setSetting(g.state, 'materialConstruction', true);
  setSetting(g.state, 'multiMaterialConstruction', false);
  setSetting(g.state, 'realisticConstruction', true);
  setSetting(g.state, 'stagedConstruction', true);
  setSetting(g.state, 'physicalDispatch', true);
  setSetting(g.state, 'distributionOffices', true);
  setSetting(g.state, 'fuelSupply', true);
  setSetting(g.state, 'customs', true);
  return g;
}

describe('Frozen catalog contracts preserved', () => {
  test('CONSTRUCTION_VEHICLES (7), ROBOTIC_CONSTRUCTION_VEHICLES (3), SITE_RESOURCES (2)', () => {
    expect(Object.keys(CONSTRUCTION_VEHICLES).length).toBe(7);
    expect(Object.keys(ROBOTIC_CONSTRUCTION_VEHICLES).length).toBe(3);
    expect(SITE_RESOURCES.length).toBe(2);
    expect(Object.keys(CO_DISPATCH_VEHICLES).sort()).toEqual([
      'bulldozer',
      'concrete_mixer',
      'dumper',
      'worker_bus',
    ]);
  });
});

describe('P0-1 — Construction Office material auto-fetch (storage & customs_house)', () => {
  test('CO with 0 materialStock spawns to_source trips from local storage to unblock and complete a staged rail job', () => {
    const g = makeRepublicRoadGame(1902);
    const ctx = { state: g.state };

    // Place starter CO at (10, 18) -> auto-registers with 0 materialStock and autoSource enabled
    const coRes = placeCityBuilding(g.state, g.state.company, 'construction_office', 10, 18, 0, { free: true, staged: true });
    expect(coRes.ok).toBe(true);
    expect(coRes.building.stage).toBe(3);
    const office = g.state.construction.offices[0];
    expect(office).toBeDefined();
    expect(office.materialStock.steel).toBe(0);
    expect(office.materialStock.concrete).toBe(0);
    expect(office.sourceConfig.autoSource).toBe(true);
    expect(office.sourceConfig.allowCustomsImport).toBe(true);
    expect(office.vehicles.map((v) => v.vehicleType)).toEqual(['excavator', 'crane']);

    // Add a dumper to help haul materials
    expect(assignMachineryToOffice(g.state, office.id, 'dumper', { free: true }).ok).toBe(true);

    // Place an open_storage yard at (16, 18) stocked with steel and concrete
    const yardRes = placeCityBuilding(g.state, g.state.company, 'open_storage', 16, 18, 0, { free: true });
    expect(yardRes.ok).toBe(true);
    yardRes.building.stage = 3;
    yardRes.building.storage = { steel: 40, concrete: 40 };

    // Queue a 2-tile staged rail job at (22, 19) -> (23, 19) adjacent to road y=20
    const q = queueConstructionJob(ctx, { kind: 'rail', x0: 22, y0: 19, x1: 23, y1: 19 });
    expect(q.ok).toBe(true);
    const job = q.job;
    expect(job.materials.required.steel).toBeGreaterThan(0);
    expect(job.materials.required.concrete).toBeGreaterThan(0);

    // First tick should spawn to_source trips from open_storage
    constructionTick(ctx);
    const trips = activeTripsForOffice(g.state, 'co', office.id);
    expect(trips.length).toBeGreaterThan(0);
    expect(trips.some((t) => t.phase === 'to_source' && t.source && t.source.kind === 'building' && t.source.id === yardRes.building.id)).toBe(true);

    // Step simulation until job completes
    for (let i = 0; i < 1200; i++) {
      g.state.tick += 1;
      tickDispatchTrips(g.state);
      constructionTick(ctx);
      if (g.state.construction.jobs.length === 0) break;
    }

    expect(g.state.construction.jobs.length).toBe(0);
    expect(g.state.construction.completed).toBeGreaterThanOrEqual(1);
    expect(yardRes.building.storage.steel).toBeLessThan(40);
    expect(yardRes.building.storage.concrete).toBeLessThan(40);
  });

  test('CO with 0 materialStock and no local storage spawns to_source trips to customs_house, charges import cost, and completes staged road job', () => {
    const g = makeRepublicRoadGame(1903);
    const ctx = { state: g.state };

    const coRes = placeCityBuilding(g.state, g.state.company, 'construction_office', 12, 18, 0, { free: true, staged: true });
    expect(coRes.ok).toBe(true);
    const office = g.state.construction.offices[0];
    expect(assignMachineryToOffice(g.state, office.id, 'dumper', { free: true }).ok).toBe(true);

    // Place a completed Eastern-bloc customs_house near the western/northern border on the same road
    const custRes = placeCityBuilding(g.state, g.state.company, 'customs_house', 4, 18, 0, { free: true });
    expect(custRes.ok).toBe(true);
    custRes.building.stage = 3;
    custRes.building.customsBloc = 'east';

    const moneyBefore = g.state.company.money;

    // Queue a 2-tile staged road job at (20, 19) -> (21, 19) adjacent to road y=20
    const q = queueConstructionJob(ctx, { kind: 'road', x0: 20, y0: 19, x1: 21, y1: 19, opts: { roadType: 'avenue' } });
    expect(q.ok).toBe(true);

    // First tick dispatches to_source trips to customs_house and charges border import cost
    constructionTick(ctx);
    const trips = activeTripsForOffice(g.state, 'co', office.id);
    expect(trips.length).toBeGreaterThan(0);
    const customsTrip = trips.find((t) => t.phase === 'to_source' && t.source && t.source.kind === 'customs');
    expect(customsTrip).toBeDefined();
    expect(g.state.company.money).toBeLessThan(moneyBefore);

    // Run until job finishes
    for (let i = 0; i < 1200; i++) {
      g.state.tick += 1;
      tickDispatchTrips(g.state);
      constructionTick(ctx);
      if (g.state.construction.jobs.length === 0) break;
    }

    expect(g.state.construction.jobs.length).toBe(0);
    expect(g.state.construction.completed).toBeGreaterThanOrEqual(1);
  });

  test('setOfficeSourceConfig disables auto-fetch when autoSource is false and creditConstructionJobMaterials credits job directly', () => {
    const g = makeRepublicRoadGame(1904);
    setSetting(g.state, 'physicalDispatch', false);
    const ctx = { state: g.state };

    const reg = registerConstructionOffice(g.state, {
      x: 10,
      y: 19,
      ownerId: g.state.company.id,
      vehicles: ['excavator', 'crane'],
    });
    expect(reg.ok).toBe(true);

    const yardRes = placeCityBuilding(g.state, g.state.company, 'open_storage', 14, 18, 0, { free: true });
    yardRes.building.stage = 3;
    yardRes.building.storage = { steel: 30, concrete: 30 };

    // Disable autoSource -> finder returns null
    expect(setOfficeSourceConfig(g.state, reg.office.id, { autoSource: false }).ok).toBe(true);
    expect(findConstructionMaterialSource(g.state, reg.office, 'steel', { x: 18, y: 19 })).toBeNull();

    // Re-enable autoSource -> finder finds local open_storage
    expect(setOfficeSourceConfig(g.state, reg.office.id, { autoSource: true }).ok).toBe(true);
    const found = findConstructionMaterialSource(g.state, reg.office, 'steel', { x: 18, y: 19 });
    expect(found).not.toBeNull();
    expect(found.building.id).toBe(yardRes.building.id);

    // Direct creditConstructionJobMaterials test
    const q = queueConstructionJob(ctx, { kind: 'rail', x0: 18, y0: 19, x1: 19, y1: 19 });
    expect(q.ok).toBe(true);
    const credited = creditConstructionJobMaterials(g.state, q.job.id, 'steel', 2);
    expect(credited).toBe(2);
    expect(q.job.materials.delivered.steel).toBe(2);
  });
});

describe('P0-2 — Wave 18 CO vehicles exposed in Construction Manager UI', () => {
  test('ALL_CONSTRUCTION_VEHICLES and OFFICE_MACHINERY_BUTTONS include dumper, concrete_mixer, bulldozer, worker_bus', () => {
    const expectedIds = ['dumper', 'concrete_mixer', 'bulldozer', 'worker_bus'];
    const buttonIds = OFFICE_MACHINERY_BUTTONS.map(([id]) => id);
    for (const id of expectedIds) {
      expect(ALL_CONSTRUCTION_VEHICLES[id]).toBeDefined();
      expect(buttonIds).toContain(id);
    }

    // Verify each Wave 18 vehicle can be assigned to a Construction Office
    const g = makeRepublicRoadGame(1905);
    const reg = registerConstructionOffice(g.state, { x: 10, y: 19, ownerId: g.state.company.id });
    expect(reg.ok).toBe(true);
    for (const id of expectedIds) {
      const res = assignMachineryToOffice(g.state, reg.office.id, id);
      expect(res.ok).toBe(true);
    }
    expect(reg.office.vehicles.map((v) => v.vehicleType)).toEqual(expectedIds);
  });
});

describe('P1-1 — gas_station freight bridge & findFuelDepotNear anchor fix', () => {
  test('findFuelDepotNear resolves gas_station using originX/originY (no NaN) and freight bridge delivers FUEL', () => {
    const g = makeRepublicRoadGame(1906);

    // Place a gas_station at (14, 19); note city buildings store originX/originY, NOT x/y
    const gsRes = placeCityBuilding(g.state, g.state.company, 'gas_station', 14, 19, 0, { free: true });
    expect(gsRes.ok).toBe(true);
    gsRes.building.stage = 3;
    expect(gsRes.building.x).toBeUndefined();
    expect(gsRes.building.originX).toBe(14);
    expect(gsRes.building.originY).toBe(19);

    const near = findFuelDepotNear(g.state, 16, 20, 6);
    expect(near).not.toBeNull();
    expect(near.id).toBe(gsRes.building.id);

    // Bridged truck station near gas_station
    const st = {
      id: 901,
      x: 16,
      y: 20,
      kinds: { truck: true },
      tiles: [{ x: 16, y: 20, kind: 'truck' }],
      cargo: {},
      accepts: {},
    };
    g.state.stations = [st];

    const sync = syncSupplyStations(g.state, { force: true });
    expect(sync.ran).toBe(true);
    expect(st.accepts.FUEL).toBe(true);

    const deliv = onStationSupplyDelivery(g.state, st, 'FUEL', 45);
    expect(deliv.credited).toBe(true);
    expect(deliv.resourceId).toBe('fuel');
    expect(deliv.amount).toBe(45);
    expect(gsRes.building.storage.fuel).toBe(45);
  });
});

describe('P1-2 — repair_workshop & gas_station wired into freight bridge and default DO', () => {
  test('repair_workshop accepts and receives steel (cap 60) and electronics (cap 40) via freight bridge', () => {
    const g = makeRepublicRoadGame(1907);

    const rwRes = placeCityBuilding(g.state, g.state.company, 'repair_workshop', 14, 18, 0, { free: true });
    expect(rwRes.ok).toBe(true);
    rwRes.building.stage = 3;

    expect(findRepairWorkshopNear(g.state, 16, 20, 'steel', 6)?.id).toBe(rwRes.building.id);
    expect(findRepairWorkshopNear(g.state, 16, 20, 'electronics', 6)?.id).toBe(rwRes.building.id);

    const st = {
      id: 902,
      x: 16,
      y: 20,
      kinds: { truck: true },
      tiles: [{ x: 16, y: 20, kind: 'truck' }],
      cargo: {},
      accepts: {},
    };
    g.state.stations = [st];

    const sync = syncSupplyStations(g.state, { force: true });
    expect(sync.ran).toBe(true);
    expect(st.accepts.STEL).toBe(true);
    expect(st.accepts.ELEC).toBe(true);

    const dSteel = onStationSupplyDelivery(g.state, st, 'STEL', 75);
    expect(dSteel.credited).toBe(true);
    expect(dSteel.resourceId).toBe('steel');
    expect(dSteel.amount).toBe(60);
    expect(rwRes.building.storage.steel).toBe(60);

    const dElec = onStationSupplyDelivery(g.state, st, 'ELEC', 50);
    expect(dElec.credited).toBe(true);
    expect(dElec.resourceId).toBe('electronics');
    expect(dElec.amount).toBe(40);
    expect(rwRes.building.storage.electronics).toBe(40);
  });

  test('default Distribution Office (no custom distRules) delivers steel & electronics to repair_workshop and fuel to gas_station', () => {
    const g = makeRepublicRoadGame(1908);
    // Test instant mode delivery first (deterministic single-cycle verification)
    setSetting(g.state, 'physicalDispatch', false);
    setSetting(g.state, 'workforce', false);

    // Distribution Office at (14, 18) with trucks and fuel nearby
    const doRes = placeCityBuilding(g.state, g.state.company, 'distribution_office', 14, 19, 0, { free: true });
    expect(doRes.ok).toBe(true);
    doRes.building.stage = 3;
    doRes.building.trucks = 6;

    // Fuel depot to power DO trucks
    const fdRes = placeCityBuilding(g.state, g.state.company, 'fuel_depot', 10, 18, 0, { free: true });
    fdRes.building.stage = 3;
    fdRes.building.storage = { fuel: 200 };

    // Sources: open_storage (steel), warehouse (electronics), liquid_tank_farm (fuel)
    const openRes = placeCityBuilding(g.state, g.state.company, 'open_storage', 6, 18, 0, { free: true });
    openRes.building.stage = 3;
    openRes.building.storage = { steel: 300 };

    const whRes = placeCityBuilding(g.state, g.state.company, 'warehouse', 17, 18, 0, { free: true });
    whRes.building.stage = 3;
    whRes.building.storage = { electronics: 200 };

    const tankRes = placeCityBuilding(g.state, g.state.company, 'liquid_tank_farm', 12, 21, 0, { free: true });
    tankRes.building.stage = 3;
    tankRes.building.storage = { fuel: 300 };

    // Sinks: repair_workshop and gas_station (NO custom distRules set on DO!)
    const rwRes = placeCityBuilding(g.state, g.state.company, 'repair_workshop', 20, 18, 0, { free: true });
    expect(rwRes.ok).toBe(true);
    rwRes.building.stage = 3;
    rwRes.building.storage = {};

    const gsRes = placeCityBuilding(g.state, g.state.company, 'gas_station', 17, 21, 0, { free: true });
    expect(gsRes.ok).toBe(true);
    gsRes.building.stage = 3;
    gsRes.building.storage = {};

    // Run 3 distribution cycles with default DO auto-rules
    for (let i = 0; i < 3; i++) {
      tickDistribution(g.state, { force: true, instant: true });
    }

    expect(rwRes.building.storage.steel).toBeGreaterThan(0);
    expect(rwRes.building.storage.electronics).toBeGreaterThan(0);
    expect(gsRes.building.storage.fuel).toBeGreaterThan(0);
  });
});

describe('P1-3 & P1-4 — Build menu utilities category & serviceRadiusForBuilding', () => {
  test('BLDG_CATS includes utilities and CITY_BUILDINGS contains heating_plant under utilities', () => {
    const catIds = BLDG_CATS.map(([id]) => id);
    expect(catIds).toContain('utilities');
    const hp = CITY_BUILDING_BY_ID.heating_plant;
    expect(hp).toBeDefined();
    expect(hp.category).toBe('utilities');
    expect(CITY_BUILDINGS.some((b) => b.id === 'heating_plant' && b.category === 'utilities')).toBe(true);
  });

  test('serviceRadiusForBuilding returns 18 for heating_plant, 16 for repair_workshop, and 24 for construction_office', () => {
    const hpRad = serviceRadiusForBuilding(CITY_BUILDING_BY_ID.heating_plant);
    expect(hpRad).not.toBeNull();
    expect(hpRad.radius).toBe(18);

    const rwRad = serviceRadiusForBuilding(CITY_BUILDING_BY_ID.repair_workshop);
    expect(rwRad).not.toBeNull();
    expect(rwRad.radius).toBe(16);

    const coRad = serviceRadiusForBuilding(CITY_BUILDING_BY_ID.construction_office);
    expect(coRad).not.toBeNull();
    expect(coRad.radius).toBe(24);
  });
});
