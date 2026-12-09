// T4: animal road vehicles (pack mule, bullock cart, horse cart, ox wagon) for Nation Mode.
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { ALL_VEHICLE_MODELS, ANIMAL_VEHICLE_MODELS, MODEL_BY_ID } from '../js/config/vehicles.js';
import { CARGOS } from '../js/config/cargos.js';
import { vehicleScene } from '../js/renderer/svg/vehicles/vehicleSvg.js';

const IDS = ['pack_mule', 'bullock_cart', 'horse_cart', 'ox_wagon'];
const DIRS = [1, 2, 4, 8];
const CARGO_IDS = new Set(CARGOS.map((c) => c.id));

describe('animal vehicle models', () => {
  test('exported, included in ALL_VEHICLE_MODELS and MODEL_BY_ID', () => {
    expect(ANIMAL_VEHICLE_MODELS.map((m) => m.id).sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      expect(ALL_VEHICLE_MODELS.some((m) => m.id === id)).toBe(true);
      expect(MODEL_BY_ID[id]).toBeDefined();
    }
  });

  test('fields: nationOnly, animal, nationTech, no obsoleteYear, news false, reliability ~0.9', () => {
    const techs = { pack_mule: 'foraging_stone', bullock_cart: 'foraging_stone', horse_cart: 'bronze_smelting', ox_wagon: 'masonry_roads' };
    for (const id of IDS) {
      const m = MODEL_BY_ID[id];
      expect(m.nationOnly).toBe(true);
      expect(m.animal).toBe(true);
      expect(m.nationTech).toBe(techs[id]);
      expect(m.obsoleteYear).toBeUndefined();
      expect(m.news).toBe(false);
      expect(m.reliability).toBeCloseTo(0.9, 2);
      expect(m.introYear).toBe(0);
    }
    expect(MODEL_BY_ID.horse_cart.kind).toBe('bus');
    expect(MODEL_BY_ID.pack_mule.speed).toBe(6);
    expect(MODEL_BY_ID.bullock_cart.speed).toBe(8);
    expect(MODEL_BY_ID.ox_wagon.speed).toBe(10);
    expect(MODEL_BY_ID.horse_cart.speed).toBe(14);
  });

  test('cargos are real cargo ids', () => {
    for (const id of IDS) {
      const m = MODEL_BY_ID[id];
      for (const c of m.cargos) expect(CARGO_IDS.has(c)).toBe(true);
    }
  });

  test('no motor models carry animal/nationOnly fields by accident', () => {
    const animals = ALL_VEHICLE_MODELS.filter((m) => m.animal);
    expect(animals.map((m) => m.id).sort()).toEqual([...IDS].sort());
  });

});

describe('animal vehicle sprites', () => {
  test('SVG scene for every model and direction, with and without load', () => {
    for (const id of IDS) {
      const part = MODEL_BY_ID[id].kind === 'bus' ? 'bus' : 'truck';
      for (const d of DIRS) for (const fill of [0, 0.5, 1]) {
        const s = vehicleScene(part, d, MODEL_BY_ID[id].cargos[0], fill, { modelId: id, id: 7 }, undefined, undefined, undefined);
        expect(s).toBeTruthy();
        expect(s.items.length).toBeGreaterThan(10);
      }
    }
  });

  test('diagonal heading (angleRad) path does not throw', () => {
    for (const id of IDS) {
      const part = MODEL_BY_ID[id].kind === 'bus' ? 'bus' : 'truck';
      const s = vehicleScene(part, 2, 'GRAI', 0.5, { modelId: id, id: 1 }, undefined, 0, Math.PI / 4);
      expect(s).toBeTruthy();
      expect(s.items.length).toBeGreaterThan(10);
    }
  });
});

describe('animal vehicle purchase (Nation Mode)', () => {
  test('bullock cart can be bought at a road depot in a nation game', () => {
    const g = Game.create({ seed: 12, width: 64, height: 64, nationMode: true, frontier: true });
    const dep = g.buildDepot(15, 19, 'road', 1);
    expect(dep.ok).toBe(true);
    const r = g.buyVehicle(dep.depotId, { modelId: 'bullock_cart', cargoId: 'WOOD' }, {});
    expect(r.ok).toBe(true);
    expect(r.vehicle.modelId).toBe('bullock_cart');
  });
});
