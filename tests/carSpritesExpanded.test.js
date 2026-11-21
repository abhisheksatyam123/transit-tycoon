/**
 * Track B (Round 29) tests: Expanded 3D Isometric Road Traffic Vehicle Models (20 models).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CAR_TYPES, CUM, SPEC, carTraits, carSprite } from '../js/renderer/sprites/cars.js';

const EXPECTED_EXISTING = [
  'hatch', 'sedan', 'lada', 'suv', 'taxi',
  'van', 'truck', 'minibus', 'police', 'ambulance',
];

const EXPECTED_NEW = [
  'coupe', 'pickup', 'electric_ev', 'microcar', 'limo',
  'suv_luxury', 'fire_truck', 'box_truck', 'tanker_truck', 'city_shuttle',
];

describe('Expanded 3D Isometric Road Traffic Car Sprites (Track B)', () => {
  test('exports 20 distinct CAR_TYPES containing all 10 existing and 10 new models', () => {
    assert.equal(CAR_TYPES.length, 20);
    assert.equal(new Set(CAR_TYPES).size, 20);
    for (const name of [...EXPECTED_EXISTING, ...EXPECTED_NEW]) {
      assert.ok(CAR_TYPES.includes(name), `Missing vehicle model: ${name}`);
    }
  });

  test('CUM weights are strictly increasing, aligned with CAR_TYPES, and sum to 100', () => {
    assert.equal(CUM.length, CAR_TYPES.length);
    let prev = 0;
    for (let i = 0; i < CUM.length; i++) {
      assert.ok(Number.isInteger(CUM[i]), `CUM[${i}] should be an integer`);
      assert.ok(CUM[i] > prev, `CUM[${i}] (${CUM[i]}) must be > previous (${prev})`);
      prev = CUM[i];
    }
    assert.equal(CUM[CUM.length - 1], 100);
  });

  test('all 20 models have valid 3D SPEC geometry dimensions', () => {
    for (const name of CAR_TYPES) {
      const sp = SPEC[name];
      assert.ok(sp, `Missing SPEC entry for ${name}`);
      assert.ok(Number.isFinite(sp.L) && sp.L > 0.04 && sp.L < 0.2, `Invalid L for ${name}: ${sp.L}`);
      assert.ok(Number.isFinite(sp.W) && sp.W > 0.02 && sp.W < 0.08, `Invalid W for ${name}: ${sp.W}`);
      assert.ok(Number.isFinite(sp.h) && sp.h > 2.0 && sp.h < 12.0, `Invalid h for ${name}: ${sp.h}`);
      assert.ok(Array.isArray(sp.cab) && sp.cab.length === 2, `Invalid cab span for ${name}`);
      assert.ok(sp.cab[0] < sp.cab[1] && sp.cab[0] >= -1 && sp.cab[1] <= 1, `Cab bounds out of range for ${name}`);
      assert.ok(Number.isFinite(sp.ch) && sp.ch >= sp.h, `Cabin height ch must be >= h for ${name}`);
      assert.ok(Number.isFinite(sp.cw) && sp.cw > 0.5 && sp.cw <= 1.0, `Invalid cw for ${name}: ${sp.cw}`);
    }
  });

  test('carTraits(id) is 100% deterministic on repeated calls', () => {
    for (let id = 0; id < 250; id++) {
      const first = carTraits(id);
      const second = carTraits(id);
      assert.deepEqual(first, second);
      assert.ok(first.type >= 0 && first.type < CAR_TYPES.length);
      assert.ok(Number.isInteger(first.color) && first.color >= 0);
    }
    // Also verify negative / large IDs are handled deterministically
    assert.deepEqual(carTraits(-42), carTraits(-42));
    assert.deepEqual(carTraits(987654321), carTraits(987654321));
  });

  test('carTraits(id) covers all 20 body types across 2,000 car IDs with natural distribution', () => {
    const counts = new Array(CAR_TYPES.length).fill(0);
    for (let id = 0; id < 2000; id++) {
      const { type } = carTraits(id);
      assert.ok(type >= 0 && type < CAR_TYPES.length);
      counts[type]++;
    }
    for (let i = 0; i < CAR_TYPES.length; i++) {
      assert.ok(counts[i] > 0, `Vehicle type '${CAR_TYPES[i]}' never appeared in 2,000 IDs`);
    }
    // Common cars should appear noticeably more often than rare specialty vehicles
    const sedanCount = counts[CAR_TYPES.indexOf('sedan')];
    const fireTruckCount = counts[CAR_TYPES.indexOf('fire_truck')];
    const limoCount = counts[CAR_TYPES.indexOf('limo')];
    const tankerCount = counts[CAR_TYPES.indexOf('tanker_truck')];
    assert.ok(sedanCount > fireTruckCount, 'sedan should be more common than fire_truck');
    assert.ok(sedanCount > limoCount, 'sedan should be more common than limo');
    assert.ok(sedanCount > tankerCount, 'sedan should be more common than tanker_truck');
  });

  test('carSprite() renders all 20 models across all 4 isometric directions without errors', () => {
    const prevDoc = globalThis.document;
    let drawOps = 0;
    let nonFinite = 0;
    const checkCoord = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) nonFinite++;
    };
    globalThis.document = {
      createElement() {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              lineJoin: '',
              lineCap: '',
              scale() {},
              translate() {},
              beginPath() {},
              closePath() {},
              moveTo(x, y) { checkCoord(x, y); },
              lineTo(x, y) { checkCoord(x, y); },
              fill() { drawOps++; },
              stroke() { drawOps++; },
            };
          },
        };
      },
    };
    try {
      const dirs = [1, 2, 4, 8];
      for (let type = 0; type < CAR_TYPES.length; type++) {
        for (const dir of dirs) {
          const sprite = carSprite(type, 0, dir);
          assert.ok(sprite && sprite.canvas, `Sprite failed for ${CAR_TYPES[type]} dir=${dir}`);
        }
      }
      assert.ok(drawOps > 0, 'Expected canvas draw operations');
      assert.equal(nonFinite, 0, 'All projected isometric coordinates must be finite');
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    }
  });
});
