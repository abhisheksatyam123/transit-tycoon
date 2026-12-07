/**
 * Tests for pure code-generated rail animations (VehicleFx, Smoke particles)
 * and procedural Web Audio rail sound synthesis (sfx.js).
 */
import { describe, test, expect } from 'bun:test';
import { SOUND_NAMES, trainDepartureSound } from '../js/audio/sfx.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import {
  Smoke,
  KIND_SMOKE,
  KIND_DARK,
  KIND_SPARK,
  KIND_BRAKE_SPARK,
  KIND_MAGLEV_GLOW,
} from '../js/renderer/particles.js';
import { VehicleFx, setFxOn, setReduceMotion } from '../js/renderer/vehicleFx.js';

describe('Procedural rail sound catalog & traction mapping', () => {
  test('registers all traction departure, clack, brake, arc, and crossing sounds', () => {
    for (const name of [
      'depart_train',
      'depart_steam',
      'depart_diesel',
      'depart_electric',
      'depart_maglev',
      'rail_clack',
      'rail_brake',
      'electric_arc',
      'crossing',
    ]) {
      expect(SOUND_NAMES.includes(name)).toBe(true);
    }
  });

  test('maps train models to their exact traction departure sound', () => {
    expect(trainDepartureSound(MODEL_BY_ID.eng_puffer)).toBe('depart_steam');
    expect(trainDepartureSound(MODEL_BY_ID.eng_thunder)).toBe('depart_diesel');
    expect(trainDepartureSound(MODEL_BY_ID.eng_volt)).toBe('depart_electric');
    expect(trainDepartureSound(MODEL_BY_ID.eng_maglev_x)).toBe('depart_maglev');
    expect(trainDepartureSound(null)).toBe('depart_train');
  });
});

describe('Code-generated rail particle animations (VehicleFx & Smoke)', () => {
  test('emits steam puffs, diesel exhaust, electric catenary sparks, maglev glow, and braking sparks', () => {
    setFxOn(true);
    setReduceMotion(false);

    const tiles = Array.from({ length: 100 }, () => ({ rail: 10, elec: 1 }));
    const fx = new VehicleFx();
    const smoke = new Smoke();

    // 1. Steam locomotive accelerating
    fx.begin(tiles, 10, 1);
    fx.segment(smoke, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 1, kind: 'train', modelId: 'eng_puffer', state: 'running', speed: 0.02 } }, 100, 100, true);
    fx.begin(tiles, 10, 2);
    fx.segment(smoke, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 1, kind: 'train', modelId: 'eng_puffer', state: 'running', speed: 0.05 } }, 100, 100, true);
    expect(smoke.count).toBeGreaterThanOrEqual(1);
    expect(smoke.kind[0]).toBe(KIND_SMOKE);

    // 2. Braking steel-rail train emits amber KIND_BRAKE_SPARK immediately
    const smokeBrake = new Smoke();
    fx.begin(tiles, 10, 10);
    fx.segment(smokeBrake, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 2, kind: 'train', modelId: 'eng_thunder', state: 'running', speed: 0.14 } }, 100, 100, false);
    fx.begin(tiles, 10, 11);
    fx.segment(smokeBrake, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 2, kind: 'train', modelId: 'eng_thunder', state: 'running', speed: 0.09 } }, 100, 100, false);
    expect(smokeBrake.count).toBeGreaterThanOrEqual(2);
    expect(smokeBrake.kind[0]).toBe(KIND_BRAKE_SPARK);

    // 3. Maglev train emits KIND_MAGLEV_GLOW pulses
    const smokeMag = new Smoke();
    for (let f = 20; f < 40; f++) {
      fx.begin(tiles, 10, f);
      fx.segment(smokeMag, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 3, kind: 'train', modelId: 'eng_maglev_x', state: 'running', speed: 0.25 } }, 100, 100, true);
    }
    expect(smokeMag.count).toBeGreaterThan(0);
    expect(smokeMag.kind[0]).toBe(KIND_MAGLEV_GLOW);

    // 4. Electric locomotive under catenary emits KIND_SPARK
    const smokeElec = new Smoke();
    for (let f = 50; f < 80; f++) {
      fx.begin(tiles, 10, f);
      fx.segment(smokeElec, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 4, kind: 'train', modelId: 'eng_volt', state: 'running', speed: 0.15 } }, 100, 100, true);
    }
    expect(smokeElec.count).toBeGreaterThan(0);
    expect(smokeElec.kind[0]).toBe(KIND_SPARK);

    // 5. Diesel locomotive emits KIND_DARK
    const smokeDiesel = new Smoke();
    for (let f = 90; f < 120; f++) {
      fx.begin(tiles, 10, f);
      fx.segment(smokeDiesel, { part: 'loco', _run: true, x: 5, y: 5, _info: { id: 5, kind: 'train', modelId: 'eng_thunder', state: 'running', speed: 0.12 } }, 100, 100, true);
    }
    expect(smokeDiesel.count).toBeGreaterThan(0);
    expect(smokeDiesel.kind[0]).toBe(KIND_DARK);
  });

  test('Smoke.draw renders all procedural particle kinds cleanly onto a 2D canvas context', () => {
    const smoke = new Smoke();
    smoke.add(10, 20, 2, KIND_SMOKE, 1);
    smoke.add(12, 22, 1.5, KIND_SPARK, 0.5);
    smoke.add(14, 24, 1.2, KIND_BRAKE_SPARK, 0.4);
    smoke.add(16, 26, 2.2, KIND_MAGLEV_GLOW, 0.5);

    let fills = 0;
    const mockCtx = {
      globalAlpha: 1,
      fillStyle: '',
      beginPath() {},
      arc() {},
      ellipse() {},
      fill() { fills++; },
    };
    smoke.draw(mockCtx, 0.05);
    expect(fills).toBeGreaterThanOrEqual(5); // KIND_SPARK draws halo + core
    expect(smoke.count).toBe(4);
  });
});
