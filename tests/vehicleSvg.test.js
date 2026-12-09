// Vector road-vehicle art (js/renderer/svg/vehicleSvg.js): pure scene builders + classic fallback.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  carScene, busScene, trolleyScene, tramScene, truckScene, vehicleScene, engineScene, metroScene, wagonScene,
  truckBodyFor, semiSectionScene,
  vectorCarSprite, vectorVehicleSprite, vehicleStyle, setVehicleStyle, vehicleSvgReady,
} from '../js/renderer/svg/vehicles/vehicleSvg.js';
import { CAR_TYPES, CAR_PALETTE } from '../js/renderer/sprites/cars.js';
import { setCargoColorMap } from '../js/renderer/sprites/cargoColors.js';
import { ALL_VEHICLE_MODELS } from '../js/config/vehicles.js';
import { shade } from '../js/renderer/palette.js';
import { HEADING_STEPS, binToAngle } from '../js/renderer/svg/isoAngle.js';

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

  test('vehicleScene covers bus/tram/truck and rail', () => {
    assert.equal(vehicleScene('loco', 2, '', 0, { modelId: 'eng_puffer' }).kind, 'loco');
    assert.equal(vehicleScene('wagon', 2, 'COAL', 1, { modelId: 'wag_hopper' }).kind, 'wagon');
    assert.equal(vehicleScene('ship', 2, '', 0, { modelId: 'shp_ferry' }), null, 'ships stay classic');
    assert.equal(vehicleScene('bus', 2, '', 0, { modelId: 'bus_city' }).kind, 'bus');
    assert.equal(vehicleScene('bus', 2, '', 0, { modelId: 'tram_electric', roadType: 'tram' }).kind, 'tram');
    assert.equal(vehicleScene('bus', 2, '', 0, { modelId: 'bus_city', livery: 'trolley' }).kind, 'bus');
    assert.equal(vehicleScene('truck', 2, 'COAL', 1, { modelId: 'trk_bulk' }).kind, 'truck');
  });
});

describe('vehicleSvg rail vehicles', () => {
  const FAMILIES = ['steam_small', 'steam_big', 'diesel', 'electric', 'hst'];
  const CARGOS = ['PASS', 'MAIL', 'OIL', 'WOOD', 'STEL', 'LVST', 'GOOD', 'GRAI', 'COAL', 'IORE'];

  test('every engine family renders a bounded scene in all 4 directions and variants', () => {
    for (const fam of FAMILIES) for (const dir of DIRS) for (const v of [0, 1]) {
      const sc = engineScene(dir, fam, v);
      assert.ok(sc.items.length > 20, `${fam} dir ${dir} has faces`);
      assertInside(sc);
    }
    assert.notDeepEqual(engineScene(2, 'diesel', 0).items, engineScene(2, 'diesel', 1).items, 'variant changes the livery');
    assert.notDeepEqual(engineScene(2, 'diesel', 0).items, engineScene(8, 'diesel', 0).items, 'cab end follows travel direction');
  });

  test('every wagon cargo renders a bounded scene; load height follows fill', () => {
    for (const c of CARGOS) for (const dir of DIRS) for (const f of [0, 0.5, 1]) assertInside(wagonScene(dir, c, f));
    assert.ok(wagonScene(2, 'COAL', 1).items.length > wagonScene(2, 'COAL', 0).items.length, 'loaded hopper shows cargo');
    assert.notDeepEqual(wagonScene(2, 'WOOD', 0.25).items, wagonScene(2, 'WOOD', 1).items);
  });

  test('metro cars carry the line colour; the lead car has a cab', () => {
    for (const dir of DIRS) { assertInside(metroScene(dir, '#16a34a', true)); assertInside(metroScene(dir, null, false)); }
    const green = metroScene(2, '#16a34a', false);
    assert.notEqual(JSON.stringify(green.items), JSON.stringify(metroScene(2, '#dc2626', false).items), 'line colour changes the stripe');
    assert.equal(JSON.stringify(metroScene(2, 'bogus', false).items), JSON.stringify(metroScene(2, '#dc2626', false).items), 'invalid colour falls back to red');
    assert.ok(metroScene(2, '#16a34a', true).items.length > green.items.length, 'lead car adds the cab');
    assert.equal(vehicleScene('loco', 2, '', 0, { kind: 'train', metroLine: 'L1', livery: '#16a34a' }).items.length,
      metroScene(2, '#16a34a', true).items.length, 'metro trains route to metroScene');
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

describe('vehicleSvg bus / truck / tram models', () => {
  const ROAD = ALL_VEHICLE_MODELS.filter((m) => m.kind === 'bus' || m.kind === 'truck' || m.kind === 'tram');
  const infoFor = (m) => ({ modelId: m.id, id: 3, kind: 'road', roadType: m.kind === 'truck' ? 'road' : m.kind, ownerId: null });
  const partFor = (m) => (m.kind === 'truck' ? 'truck' : 'bus');
  const sig = (sc) => sc.items.map((it) => it.d).join('|');
  const width = (sc) => { const xs = coords(sc).map(([x]) => x); return Math.max(...xs) - Math.min(...xs); };

  test('every road model renders a bounded scene in all 4 directions (each section of articulated models)', () => {
    assert.ok(ROAD.length > 40);
    for (const m of ROAD) {
      const n = m.parts && m.parts.length > 1 ? m.parts.length : 1;
      for (const dir of DIRS) for (let k = 0; k < n; k++) {
        const sc = vehicleScene(partFor(m), dir, (m.cargos || ['PASS'])[0], 1, infoFor(m), undefined, n > 1 ? k : undefined);
        assert.ok(sc && sc.items.length > 10, `${m.id} dir ${dir} part ${k}`);
        assertInside(sc);
      }
    }
  });

  test('every truck model has its own body (no blind cargo fallback)', () => {
    for (const m of ROAD.filter((x) => x.kind === 'truck')) {
      if (m.id === 'trk_heavy') continue; // carries several cargos: body follows the load
      // a mapped model keeps its body whatever the cargo argument (unmapped ids would follow the cargo)
      assert.equal(truckBodyFor(m.id, 'OIL'), truckBodyFor(m.id, 'WOOD'), m.id);
    }
    assert.equal(truckBodyFor('trk_food', 'FOOD'), 'reefer');
    assert.equal(truckBodyFor('trk_concrete_mixer', 'BMAT'), 'mixer');
    assert.equal(truckBodyFor('trk_container_semi', 'GOOD'), 'container');
    assert.equal(truckBodyFor('trk_heavy', 'WOOD'), 'logs');
    assert.equal(truckBodyFor('trk_heavy', 'STEL'), 'flat');
    assert.equal(truckBodyFor('trk_unknown', 'OIL'), 'tank');
  });

  test('later bus models no longer reuse the 1920s omnibus', () => {
    const at = (id) => sig(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id, kind: 'bus' })));
    const city = at('bus_city');
    for (const id of ['bus_modern', 'bus_minishuttle', 'bus_doubledecker', 'bus_lowfloor_ev', 'bus_hydrogen', 'bus_express_coach']) {
      assert.notEqual(at(id), city, id);
    }
    // double-decker is taller than the city bus, the midibus shorter
    const h = (id) => { const ys = coords(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id, kind: 'bus' }))).map(([, y]) => y); return Math.max(...ys) - Math.min(...ys); };
    assert.ok(h('bus_doubledecker') >= h('bus_city') + 2.4);
    assert.ok(width(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id: 'bus_minishuttle', kind: 'bus' }))) < width(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id: 'bus_city', kind: 'bus' }))));
  });

  test('articulated segments draw one section each, not the whole vehicle', () => {
    for (const id of ['bus_artic', 'tram_artic', 'trk_artic']) {
      const m = ALL_VEHICLE_MODELS.find((x) => x.id === id);
      const head = vehicleScene(partFor(m), 2, (m.cargos || ['PASS'])[0], 1, infoFor(m), undefined, 0);
      const tail = vehicleScene(partFor(m), 2, (m.cargos || ['PASS'])[0], 1, infoFor(m), undefined, 1);
      assert.notEqual(sig(head), sig(tail), `${id}: head and tail sections differ`);
    }
    // the lorry: tractor unit and a separate trailer
    const tractor = semiSectionScene(2, 0, 2, 0.25, 'COAL', 1, '#1e6fd9');
    const trailer = semiSectionScene(2, 1, 2, 0.25, 'COAL', 1, '#1e6fd9');
    const cabEdge = shade('#1e6fd9', 0.5); // cab faces are outlined one shade below the paint
    assert.ok(tractor.items.some((it) => it.stroke === cabEdge), 'tractor carries the cab paint');
    assert.ok(!trailer.items.some((it) => it.stroke === cabEdge), 'trailer has no cab');
    assert.ok(width(trailer) > width(tractor));
  });

  test('cargo load shows on new truck bodies (fill 0 vs 1 differ)', () => {
    for (const body of ['covered', 'crates', 'reefer', 'mixer', 'dumper', 'armoured', 'van']) {
      assertInside(truckScene(2, body, 'COAL', 1, '#1e6fd9'));
      assertInside(truckScene(8, body, 'COAL', 0, '#1e6fd9'));
    }
    assert.notEqual(sig(truckScene(2, 'crates', 'FRUIT', 1, '#b91c1c')), sig(truckScene(2, 'crates', 'FRUIT', 0, '#b91c1c')));
    assert.notEqual(sig(truckScene(2, 'dumper', 'IORE', 1, '#b91c1c')), sig(truckScene(2, 'dumper', 'IORE', 0, '#b91c1c')));
  });

  test('all road cars and models stay inside sprite bounds across all 16 rotation bins', () => {
    for (let t = 0; t < CAR_TYPES.length; t++) {
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        assertInside(carScene(t, 0, 2, binToAngle(bin)));
      }
    }
    for (const m of ROAD) {
      const n = m.parts && m.parts.length > 1 ? m.parts.length : 1;
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const ang = binToAngle(bin);
        for (let k = 0; k < n; k++) {
          const sc = vehicleScene(partFor(m), 2, (m.cargos || ['PASS'])[0], 1, infoFor(m), undefined, n > 1 ? k : undefined, ang);
          assertInside(sc);
        }
      }
    }
  });

  test('road vehicles have realistic lane-filling proportions (not wafer-thin)', () => {
    // End-on projection (bin 2 = 45° / facing camera along u+v) measures pure lateral width across the lane
    const endOn = binToAngle(2);
    const bodySpanX = (sc) => {
      // Skip shadow items (first 2 translucent ellipses) to measure the vehicle body itself
      const bodyPts = [];
      for (const it of sc.items) {
        if (it.fill.startsWith('rgba(')) continue;
        const nums = it.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
        for (let i = 0; i < nums.length; i += 2) bodyPts.push(nums[i]);
      }
      return Math.max(...bodyPts) - Math.min(...bodyPts);
    };
    const sedanW = bodySpanX(carScene(CAR_TYPES.indexOf('sedan'), 0, 2, endOn));
    const ddBusW = bodySpanX(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id: 'bus_doubledecker', kind: 'bus' }), undefined, undefined, endOn));
    const truckW = bodySpanX(vehicleScene('truck', 2, 'COAL', 1, infoFor({ id: 'trk_bulk', kind: 'truck' }), undefined, undefined, endOn));
    const tramW = bodySpanX(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id: 'tram_electric', kind: 'tram' }), undefined, undefined, endOn));
    assert.ok(sedanW >= 3.0, `sedan end-on width ${sedanW.toFixed(2)}px >= 3.0px`);
    assert.ok(ddBusW >= 3.8, `double-decker bus end-on width ${ddBusW.toFixed(2)}px >= 3.8px`);
    assert.ok(truckW >= 3.7, `truck end-on width ${truckW.toFixed(2)}px >= 3.7px`);
    assert.ok(tramW >= 3.8, `tram end-on width ${tramW.toFixed(2)}px >= 3.8px`);
  });

  test('road vehicles have realistic elongated broadside proportions (not boxy cubes)', () => {
    const broad = binToAngle(6); // 135° broadside projection
    const bodySpan = (sc) => {
      const xs = [], ys = [];
      for (const it of sc.items) {
        if (it.fill.startsWith('rgba(')) continue;
        const nums = it.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
        for (let i = 0; i < nums.length; i += 2) { xs.push(nums[i]); ys.push(nums[i + 1]); }
      }
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    const sedan = bodySpan(carScene(CAR_TYPES.indexOf('sedan'), 0, 2, broad));
    const cityBus = bodySpan(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id: 'bus_city', kind: 'bus' }), undefined, undefined, broad));
    const ddBus = bodySpan(vehicleScene('bus', 2, 'PASS', 1, infoFor({ id: 'bus_doubledecker', kind: 'bus' }), undefined, undefined, broad));
    const semi = bodySpan(vehicleScene('truck', 2, 'GOOD', 1, infoFor({ id: 'trk_container_semi', kind: 'truck' }), undefined, undefined, broad));
    assert.ok(sedan.w / sedan.h >= 1.6, `sedan broadside ratio ${(sedan.w / sedan.h).toFixed(2)} >= 1.6`);
    assert.ok(cityBus.w / cityBus.h >= 2.0, `city bus broadside ratio ${(cityBus.w / cityBus.h).toFixed(2)} >= 2.0`);
    assert.ok(ddBus.w / ddBus.h >= 1.5, `double-decker broadside ratio ${(ddBus.w / ddBus.h).toFixed(2)} >= 1.5`);
    assert.ok(semi.w / semi.h >= 1.6, `container semi broadside ratio ${(semi.w / semi.h).toFixed(2)} >= 1.6`);
  });
});
