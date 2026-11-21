// Vector road-vehicle art (js/renderer/svg/vehicleSvg.js): pure scene builders + classic fallback.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  carScene, busScene, trolleyScene, tramScene, truckScene, vehicleScene,
  vectorCarSprite, vectorVehicleSprite, vehicleStyle, setVehicleStyle, vehicleSvgReady,
} from '../js/renderer/svg/vehicleSvg.js';
import { CAR_TYPES, CAR_PALETTE } from '../js/renderer/sprites/cars.js';
import { setCargoColorMap } from '../js/renderer/sprites/cargoColors.js';

setCargoColorMap({ COAL: '#26262b', WOOD: '#8b5a2b' });

const DIRS = [1, 2, 4, 8];
const PATH = /^M-?[\d.]+ -?[\d.]+(?:[LC][-\d.\s]+)+Z$/;
const COLOR = /^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i;

/** Every path coordinate of a scene, as [x,y] pairs. */
function coords(scene) {
  const out = [];
  for (const it of scene.items) {
    assert.match(it.d, PATH, 'path data must be a closed polygon of projected points');
    assert.ok(COLOR.test(it.fill), `fill must be a colour: ${it.fill}`);
    if (it.stroke) assert.ok(COLOR.test(it.stroke), `stroke must be a colour: ${it.stroke}`);
    const nums = it.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 0; i < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  }
  return out;
}

function assertInside(scene) {
  const [x0, x1, y0, y1] = [-scene.ax - 0.6, scene.w - scene.ax + 0.6, -scene.ay - 0.6, scene.h - scene.ay + 0.6];
  for (const [x, y] of coords(scene)) {
    assert.ok(Number.isFinite(x) && Number.isFinite(y), 'finite coordinates');
    assert.ok(x >= x0 && x <= x1, `x ${x} inside ${x0}..${x1}`);
    assert.ok(y >= y0 && y <= y1, `y ${y} inside ${y0}..${y1}`);
  }
}

describe('vehicleSvg town cars', () => {
  test('every body type renders a bounded, valid scene in all 4 directions', () => {
    for (let t = 0; t < CAR_TYPES.length; t++) {
      for (const dir of DIRS) {
        const scene = carScene(t, t % CAR_PALETTE.length, dir);
        assert.ok(scene.items.length > 5, `${CAR_TYPES[t]} dir ${dir} has faces`);
        assert.deepEqual([scene.w, scene.h, scene.ax, scene.ay], [40, 40, 20, 28]);
        assertInside(scene);
      }
    }
  });

  test('scenes are deterministic and differ per direction', () => {
    assert.deepEqual(carScene(1, 3, 2), carScene(1, 3, 2));
    const signatures = DIRS.map((d) => JSON.stringify(carScene(1, 3, d).items.map((i) => i.d)));
    assert.equal(new Set(signatures).size, 4);
  });

  test('body length follows SPEC (limo longer than hatchback)', () => {
    const width = (scene) => {
      const xs = coords(scene).map(([x]) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    const hatch = width(carScene(CAR_TYPES.indexOf('hatch'), 1, 2));
    const limo = width(carScene(CAR_TYPES.indexOf('limo'), 1, 2));
    assert.ok(limo > hatch * 1.3, `limo ${limo} > hatch ${hatch}`);
  });

  test('a deterministic colour per car id reaches the body faces', () => {
    const a = JSON.stringify(carScene(1, 0, 2));
    const b = JSON.stringify(carScene(1, 8, 2));
    assert.notEqual(a, b);
  });
});

describe('vehicleSvg buses / trolleys / trams / trucks', () => {
  test('bus variants are well formed, with/without a livery override', () => {
    for (const dir of DIRS) {
      for (const v of [0, 1, 2]) {
        const scene = busScene(dir, v, 1);
        assert.deepEqual([scene.w, scene.h, scene.ax, scene.ay], [56, 56, 28, 36.96]);
        assertInside(scene);
        const custom = busScene(dir, v, 1, '#123456');
        assert.notDeepEqual(custom.items, scene.items, 'override repaints the body');
      }
    }
  });

  test('articulated bus is longer than the city bus', () => {
    const width = (s) => {
      const xs = coords(s).map(([x]) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    assert.ok(width(busScene(2, 2, 0)) > width(busScene(2, 0, 0)));
  });

  test('trolleybus and tram scenes (electric pantograph) are valid', () => {
    assertInside(trolleyScene(2, 0));
    const el = tramScene(2, true, '#b91c1c');
    const horse = tramScene(2, false, '#b91c1c');
    assertInside(el);
    assert.ok(el.items.length > horse.items.length, 'electric tram adds the pantograph');
  });

  test('truck bodies are coloured by cargo body / fill', () => {
    const box = truckScene(2, 'box', 'COAL', 1, '#1e6fd9');
    assertInside(box);
    for (const body of ['tank', 'bulk', 'logs', 'box', 'flat', 'cattle']) {
      assertInside(truckScene(2, body, 'COAL', 1, '#1e6fd9'));
      assertInside(truckScene(8, body, 'WOOD', 0.5, '#b91c1c'));
    }
    assert.notDeepEqual(truckScene(2, 'box', 'COAL', 1, '#1e6fd9').items,
      truckScene(2, 'box', 'WOOD', 1, '#1e6fd9').items, 'cargo colour changes the body stripe');
  });

  test('vehicleScene covers bus/tram/truck and leaves rail classic', () => {
    assert.equal(vehicleScene('loco', 2, '', 0, { modelId: 'eng_puffer' }), null);
    assert.equal(vehicleScene('wagon', 2, 'COAL', 1, { modelId: 'wag_hopper' }), null);
    assert.equal(vehicleScene('bus', 2, '', 0, { modelId: 'bus_city' }).kind, 'bus');
    assert.equal(vehicleScene('bus', 2, '', 0, { modelId: 'tram_electric', roadType: 'tram' }).kind, 'tram');
    assert.equal(vehicleScene('bus', 2, '', 0, { modelId: 'bus_city', livery: 'trolley' }).kind, 'bus');
    assert.equal(vehicleScene('truck', 2, 'COAL', 1, { modelId: 'trk_bulk' }).kind, 'truck');
  });
});

describe('vehicleSvg style switch and classic fallback', () => {
  test('no Path2D/document in bun: vector sprites return null (classic fallback)', () => {
    assert.equal(vehicleSvgReady(), false);
    assert.equal(vectorCarSprite(1, 1, 2), null);
    assert.equal(vectorVehicleSprite('bus', 2, '', 0, { modelId: 'bus_city' }), null);
  });

  test('style switch is vector by default and persists between calls', () => {
    assert.equal(vehicleStyle(), 'vector');
    setVehicleStyle('classic');
    assert.equal(vehicleStyle(), 'classic');
    assert.equal(vectorCarSprite(1, 1, 2), null);
    setVehicleStyle('vector');
    assert.equal(vehicleStyle(), 'vector');
    // unknown values fall back to vector
    setVehicleStyle('nonsense');
    assert.equal(vehicleStyle(), 'vector');
  });
});
