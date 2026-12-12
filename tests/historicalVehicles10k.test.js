import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { CARGO_BY_ID } from '../js/config/cargos.js';
import {
  HISTORICAL_PRIMITIVE_VEHICLES,
  minHistoryEraForVehicle,
  isVehicleUnlockedInHistory10k,
  currentHistory10kEra,
} from '../js/config/historicalVehicles.js';
import {
  VEHICLE_MODELS,
  ALL_VEHICLE_MODELS,
  ALL_VEHICLES,
  MODEL_BY_ID,
} from '../js/config/vehicles.js';

function makeHistoryState(historicalYear, enabled = true) {
  return {
    history10k: {
      enabled,
      historicalYear,
    },
  };
}

describe('historicalVehicles10k — config & catalog wiring', () => {
  test('HISTORICAL_PRIMITIVE_VEHICLES defines all 4 pre-industrial vehicles with valid stats', () => {
    const byId = Object.fromEntries(HISTORICAL_PRIMITIVE_VEHICLES.map((m) => [m.id, m]));
    expect(Object.keys(byId).sort()).toEqual([
      'bullock_cart',
      'heavy_ox_wagon',
      'horse_cart',
      'horse_stagecoach',
    ]);

    expect(byId.bullock_cart.kind).toBe('truck');
    expect(byId.bullock_cart.minHistoryEra).toBe(0);
    expect(byId.bullock_cart.primitive).toBe(true);
    expect(byId.bullock_cart.speed).toBeGreaterThanOrEqual(6);
    expect(byId.bullock_cart.speed).toBeLessThanOrEqual(8);
    expect(byId.bullock_cart.capacity).toBe(8);
    expect(byId.bullock_cart.roadTiers).toEqual(['dirt', 'gravel', 'asphalt']);

    expect(byId.heavy_ox_wagon.kind).toBe('truck');
    expect(byId.heavy_ox_wagon.minHistoryEra).toBe(1);
    expect(byId.heavy_ox_wagon.primitive).toBe(true);
    expect(byId.heavy_ox_wagon.capacity).toBe(14);

    expect(byId.horse_cart.kind).toBe('truck');
    expect(byId.horse_cart.minHistoryEra).toBe(1);
    expect(byId.horse_cart.primitive).toBe(true);
    expect(byId.horse_cart.speed).toBe(14);
    expect(byId.horse_cart.capacity).toBe(10);

    expect(byId.horse_stagecoach.kind).toBe('bus');
    expect(byId.horse_stagecoach.minHistoryEra).toBe(1);
    expect(byId.horse_stagecoach.primitive).toBe(true);
    expect(byId.horse_stagecoach.speed).toBe(16);
    expect(byId.horse_stagecoach.capacity).toBe(12);

    for (const m of HISTORICAL_PRIMITIVE_VEHICLES) {
      expect(['truck', 'bus']).toContain(m.kind);
      expect(m.cost).toBeGreaterThan(0);
      expect(m.running).toBeGreaterThan(0);
      expect(m.cargos.length).toBeGreaterThan(0);
      for (const c of m.cargos) {
        expect(CARGO_BY_ID[c]).toBeDefined();
      }
    }
  });

  test('MODEL_BY_ID and ALL_VEHICLES expose all primitive vehicles without breaking classic counts', () => {
    expect(VEHICLE_MODELS.length).toBe(23);
    expect(ALL_VEHICLE_MODELS.length).toBe(133);
    expect(ALL_VEHICLES.length).toBe(135);

    for (const id of ['bullock_cart', 'heavy_ox_wagon', 'horse_cart', 'horse_stagecoach']) {
      expect(MODEL_BY_ID[id]).toBeDefined();
      expect(MODEL_BY_ID[id].primitive).toBe(true);
    }
  });
});

describe('historicalVehicles10k — era unlock rules', () => {
  test('minHistoryEraForVehicle assigns historically accurate eras across all transport classes', () => {
    expect(minHistoryEraForVehicle(MODEL_BY_ID.bullock_cart)).toBe(0);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.heavy_ox_wagon)).toBe(1);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.horse_cart)).toBe(1);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.horse_stagecoach)).toBe(1);

    // Steam locomotives & rail wagons -> Era 2 (Industrial Revolution)
    expect(minHistoryEraForVehicle(MODEL_BY_ID.eng_puffer)).toBe(2);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.eng_comet)).toBe(2);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.wag_hopper)).toBe(2);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.wag_coach)).toBe(2);

    // Motorized trucks & buses -> Era 3 (Modern Logistics)
    expect(minHistoryEraForVehicle(MODEL_BY_ID.trk_bulk)).toBe(3);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.bus_city)).toBe(3);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.eng_volt)).toBe(3);

    // High-speed / modern electric rail -> Era 4 (Silicon & Robotics)
    expect(minHistoryEraForVehicle(MODEL_BY_ID.eng_bolt)).toBe(4);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.eng_shinkansen)).toBe(4);
    expect(minHistoryEraForVehicle(MODEL_BY_ID.eng_maglev_lev1)).toBe(4);
  });

  test('classic games (history10k disabled/absent) always allow all vehicles', () => {
    const classic = {};
    const disabled = makeHistoryState(-8000, false);
    for (const id of ['bullock_cart', 'horse_cart', 'eng_puffer', 'trk_bulk', 'bus_city', 'eng_bolt']) {
      expect(isVehicleUnlockedInHistory10k(classic, MODEL_BY_ID[id])).toBe(true);
      expect(isVehicleUnlockedInHistory10k(disabled, MODEL_BY_ID[id])).toBe(true);
    }
    expect(currentHistory10kEra(classic)).toBeNull();
    expect(currentHistory10kEra(disabled)).toBeNull();
  });

  test('isVehicleUnlockedInHistory10k gates vehicles progressively from Era 0 through Era 4', () => {
    const era0 = makeHistoryState(-8000);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.bullock_cart)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.heavy_ox_wagon)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.horse_cart)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.horse_stagecoach)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.eng_puffer)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.trk_bulk)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era0, MODEL_BY_ID.bus_city)).toBe(false);

    const era1 = makeHistoryState(-3000);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.bullock_cart)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.heavy_ox_wagon)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.horse_cart)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.horse_stagecoach)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.eng_puffer)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.wag_hopper)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.trk_bulk)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era1, MODEL_BY_ID.bus_city)).toBe(false);

    const era2 = makeHistoryState(1750);
    expect(isVehicleUnlockedInHistory10k(era2, MODEL_BY_ID.eng_puffer)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era2, MODEL_BY_ID.wag_hopper)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era2, MODEL_BY_ID.trk_bulk)).toBe(false);
    expect(isVehicleUnlockedInHistory10k(era2, MODEL_BY_ID.bus_city)).toBe(false);

    const era3 = makeHistoryState(1920);
    expect(isVehicleUnlockedInHistory10k(era3, MODEL_BY_ID.trk_bulk)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era3, MODEL_BY_ID.bus_city)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era3, MODEL_BY_ID.eng_volt)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era3, MODEL_BY_ID.eng_bolt)).toBe(false);

    const era4 = makeHistoryState(1995);
    expect(isVehicleUnlockedInHistory10k(era4, MODEL_BY_ID.eng_bolt)).toBe(true);
    expect(isVehicleUnlockedInHistory10k(era4, MODEL_BY_ID.eng_shinkansen)).toBe(true);
  });
});

describe('historicalVehicles10k — buyVehicle enforcement', () => {
  function setupDepots() {
    const g = flatGame(40, 40);
    g.state.company.cash = 1_000_000;
    g.state.date.year = 1950;
    // Build a small road + road depot and a small rail + rail depot
    expect(g.buildRoad(10, 10, 12, 10).ok).toBe(true);
    const roadDepot = g.buildDepot(10, 11, 'road', 1);
    expect(roadDepot.ok).toBe(true);

    expect(g.buildRail(15, 10, 18, 10).ok).toBe(true);
    const railDepot = g.buildDepot(15, 11, 'rail', 1);
    expect(railDepot.ok).toBe(true);

    return { g, roadDepotId: roadDepot.depotId, railDepotId: railDepot.depotId };
  }

  test('Era 0 (Neolithic): bullock_cart purchasable; horse carts, trucks, buses, and trains blocked', () => {
    const { g, roadDepotId, railDepotId } = setupDepots();
    g.state.history10k = { enabled: true, historicalYear: -8000, eraId: 'neolithic_wilderness' };

    const okCart = g.buyVehicle(roadDepotId, { modelId: 'bullock_cart', cargoId: 'WOOD' });
    expect(okCart.ok).toBe(true);
    expect(okCart.vehicle.modelId).toBe('bullock_cart');

    const blockedHorse = g.buyVehicle(roadDepotId, { modelId: 'horse_cart' });
    expect(blockedHorse.ok).toBe(false);
    expect(blockedHorse.error).toContain('Requires historical era: Bronze & Iron Age');
    expect(blockedHorse.error).toContain('only primitive carts available in this era');

    const blockedTruck = g.buyVehicle(roadDepotId, { modelId: 'trk_bulk', cargoId: 'COAL' });
    expect(blockedTruck.ok).toBe(false);
    expect(blockedTruck.error).toContain('Requires historical era: Modern Logistics & Electrification');
    expect(blockedTruck.error).toContain('only primitive carts available in this era');

    const blockedTrain = g.buyVehicle(railDepotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2 });
    expect(blockedTrain.ok).toBe(false);
    expect(blockedTrain.error).toContain('Requires historical era: Industrial Revolution');
    expect(blockedTrain.error).toContain('only primitive carts available in this era');
  });

  test('Era 1 (Bronze & Iron): all 4 primitive carts/stagecoaches purchasable; trains & motor vehicles still blocked', () => {
    const { g, roadDepotId, railDepotId } = setupDepots();
    g.state.history10k = { enabled: true, historicalYear: -3000, eraId: 'bronze_iron_age' };

    expect(g.buyVehicle(roadDepotId, { modelId: 'bullock_cart', cargoId: 'WOOD' }).ok).toBe(true);
    expect(g.buyVehicle(roadDepotId, { modelId: 'heavy_ox_wagon', cargoId: 'STON' }).ok).toBe(true);
    expect(g.buyVehicle(roadDepotId, { modelId: 'horse_cart' }).ok).toBe(true);
    expect(g.buyVehicle(roadDepotId, { modelId: 'horse_stagecoach', cargoId: 'PASS' }).ok).toBe(true);

    const blockedTrain = g.buyVehicle(railDepotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2 });
    expect(blockedTrain.ok).toBe(false);
    expect(blockedTrain.error).toContain('Requires historical era: Industrial Revolution');

    const blockedBus = g.buyVehicle(roadDepotId, { modelId: 'bus_city', cargoId: 'PASS' });
    expect(blockedBus.ok).toBe(false);
    expect(blockedBus.error).toContain('Requires historical era: Modern Logistics & Electrification');
  });

  test('Era 2 (Industrial Revolution): steam trains & wagons unlock; motorized trucks & buses still blocked', () => {
    const { g, roadDepotId, railDepotId } = setupDepots();
    g.state.history10k = { enabled: true, historicalYear: 1750, eraId: 'industrial_revolution' };

    const train = g.buyVehicle(railDepotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2, cargoId: 'COAL' });
    expect(train.ok).toBe(true);
    expect(train.vehicle.modelId).toBe('eng_puffer');

    const blockedTruck = g.buyVehicle(roadDepotId, { modelId: 'trk_bulk', cargoId: 'COAL' });
    expect(blockedTruck.ok).toBe(false);
    expect(blockedTruck.error).toContain('Requires historical era: Modern Logistics & Electrification');

    const blockedBus = g.buyVehicle(roadDepotId, { modelId: 'bus_city', cargoId: 'PASS' });
    expect(blockedBus.ok).toBe(false);
    expect(blockedBus.error).toContain('Requires historical era: Modern Logistics & Electrification');
  });

  test('Era 3 (Modern Logistics) & Era 4 (Silicon): motorized trucks/buses unlock in Era 3, HST in Era 4', () => {
    const { g, roadDepotId, railDepotId } = setupDepots();
    g.state.history10k = { enabled: true, historicalYear: 1920, eraId: 'modern_logistics' };

    expect(g.buyVehicle(roadDepotId, { modelId: 'trk_bulk', cargoId: 'COAL' }).ok).toBe(true);
    expect(g.buyVehicle(roadDepotId, { modelId: 'bus_city', cargoId: 'PASS' }).ok).toBe(true);

    const blockedHst = g.buyVehicle(railDepotId, { modelId: 'eng_bolt', wagonModelId: 'wag_coach', wagons: 2 });
    expect(blockedHst.ok).toBe(false);
    expect(blockedHst.error).toContain('Requires historical era: Silicon & Robotics Age');

    g.state.history10k = { enabled: true, historicalYear: 1995, eraId: 'silicon_robotics' };
    const hst = g.buyVehicle(railDepotId, { modelId: 'eng_bolt', wagonModelId: 'wag_coach', wagons: 2 });
    expect(hst.ok).toBe(true);
    expect(hst.vehicle.modelId).toBe('eng_bolt');
  });

  test('classic game (no history10k) remains completely unaffected', () => {
    const { g, roadDepotId, railDepotId } = setupDepots();
    expect(g.state.history10k).toBeUndefined();
    expect(g.buyVehicle(roadDepotId, { modelId: 'trk_bulk', cargoId: 'COAL' }).ok).toBe(true);
    expect(g.buyVehicle(roadDepotId, { modelId: 'bus_city', cargoId: 'PASS' }).ok).toBe(true);
    expect(g.buyVehicle(railDepotId, { modelId: 'eng_puffer', wagonModelId: 'wag_hopper', wagons: 2 }).ok).toBe(true);
  });
});
