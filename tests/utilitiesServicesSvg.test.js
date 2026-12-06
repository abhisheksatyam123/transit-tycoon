/**
 * Pure-Node test suite for `js/renderer/svg/utilitiesServicesSvg.js`.
 * Run with: `node tests/utilitiesServicesSvg.test.js`
 */
import assert from 'node:assert/strict';
import {
  TALL,
  TILE_W,
  TILE_H,
  UTILITIES_SERVICES_IDS,
  UTILITIES_SERVICES_META,
  utilitiesServicesSvgScene,
  utilitiesServicesSvgString,
  getUtilitiesServicesSprite,
  clearUtilitiesServicesSprites,
} from '../js/renderer/svg/buildings/utilitiesServicesSvg.js';

const RASTER_PATTERNS = [/<image\b/i, /<img\b/i, /data:image/i, /\.png\b/i, /\.jpe?g\b/i, /\.webp\b/i, /base64/i];

const EXPECTED_SPECS = {
  solar_plant: { category: 'utilities', w: 2, h: 2 },
  wind_turbine: { category: 'utilities', w: 1, h: 1 },
  water_tower: { category: 'utilities', w: 1, h: 1 },
  recycling_plant: { category: 'utilities', w: 2, h: 2 },
  fire_station: { category: 'services', w: 2, h: 2 },
  police_hq: { category: 'services', w: 2, h: 2 },
  post_office: { category: 'services', w: 1, h: 1 },
  city_hall: { category: 'services', w: 3, h: 2 },
};

let passed = 0;
function runTest(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

runTest('UTILITIES_SERVICES_IDS and UTILITIES_SERVICES_META are frozen and match all 8 buildings', () => {
  assert.equal(TILE_W, 64);
  assert.equal(TILE_H, 32);
  assert.equal(Object.isFrozen(UTILITIES_SERVICES_IDS), true);
  assert.equal(Object.isFrozen(UTILITIES_SERVICES_META), true);
  assert.deepEqual(UTILITIES_SERVICES_IDS, [
    'solar_plant',
    'wind_turbine',
    'water_tower',
    'recycling_plant',
    'fire_station',
    'police_hq',
    'post_office',
    'city_hall',
  ]);
  assert.equal(Object.keys(UTILITIES_SERVICES_META).length, 8);

  for (const id of UTILITIES_SERVICES_IDS) {
    const meta = UTILITIES_SERVICES_META[id];
    const exp = EXPECTED_SPECS[id];
    assert.ok(meta, `missing meta for ${id}`);
    assert.equal(Object.isFrozen(meta), true, `meta for ${id} must be frozen`);
    assert.equal(meta.id, id);
    assert.equal(meta.category, exp.category);
    assert.equal(meta.w, exp.w);
    assert.equal(meta.h, exp.h);
    assert.equal(typeof meta.name, 'string');
    assert.ok(meta.name.length > 0);
    assert.equal(typeof meta.desc, 'string');
    assert.ok(meta.desc.length > 20);
  }
});

runTest('every building has rich non-empty paths, exact isometric anchor/bounds, and valid zero-raster SVG', () => {
  const geomSigs = new Set();
  for (const id of UTILITIES_SERVICES_IDS) {
    const meta = UTILITIES_SERVICES_META[id];
    const scene = utilitiesServicesSvgScene(id);
    assert.ok(scene, `scene should exist for ${id}`);
    assert.equal(scene.id, id);
    assert.equal(scene.category, meta.category);
    assert.equal(scene.fw, meta.w);
    assert.equal(scene.fh, meta.h);
    assert.equal(scene.w, (meta.w + meta.h) * (TILE_W / 2));
    assert.equal(scene.h, (meta.w + meta.h) * (TILE_H / 2) + TALL);
    assert.equal(scene.ax, meta.w * (TILE_W / 2));
    assert.equal(scene.ay, (meta.w + meta.h - 1) * (TILE_H / 2) + TALL);
    assert.ok(Array.isArray(scene.items) && scene.items.length >= 25, `${id} should have rich paths (>= 25), got ${scene.items.length}`);

    for (const it of scene.items) {
      assert.equal(typeof it.d, 'string');
      assert.ok(it.d.startsWith('M'), `path d must start with M in ${id}`);
      assert.equal(/NaN|Infinity|undefined/.test(it.d), false, `invalid coordinate in ${id}: ${it.d}`);
      assert.ok(it.fill || it.stroke, `path must have fill or stroke in ${id}`);
    }

    const sig = scene.items.map((it) => it.d).join('|');
    assert.equal(geomSigs.has(sig), false, `duplicate geometry detected for ${id}`);
    geomSigs.add(sig);

    const svg = utilitiesServicesSvgString(id);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `invalid SVG header for ${id}`);
    assert.ok(svg.includes(`width="${scene.w}" height="${scene.h}"`), `missing width/height for ${id}`);
    assert.ok(svg.includes(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`), `missing viewBox for ${id}`);
    assert.ok(svg.endsWith('</svg>'), `missing closing </svg> for ${id}`);
    assert.equal((svg.match(/<path /g) || []).length, scene.items.length, `path count mismatch for ${id}`);
    assert.equal(/NaN|Infinity|undefined/.test(svg), false, `invalid token in SVG string for ${id}`);

    for (const re of RASTER_PATTERNS) {
      assert.equal(re.test(svg), false, `raster pattern ${re} found in ${id}`);
    }
  }
  assert.equal(geomSigs.size, 8);
});

runTest('scene and SVG generation are deterministic for all 8 buildings', () => {
  for (const id of UTILITIES_SERVICES_IDS) {
    assert.deepEqual(utilitiesServicesSvgScene(id), utilitiesServicesSvgScene(id));
    assert.equal(utilitiesServicesSvgString(id), utilitiesServicesSvgString(id));
  }
});

runTest('architectural signature details are present in each building SVG', () => {
  assert.ok(utilitiesServicesSvgString('solar_plant').includes('#1a3663'), 'solar_plant should have deep-blue PV cells');
  assert.ok(utilitiesServicesSvgString('wind_turbine').includes('#cc2929'), 'wind_turbine should have aviation red blade tips');
  assert.ok(utilitiesServicesSvgString('water_tower').includes('#2e5d82'), 'water_tower should have banded municipal tank rings');
  assert.ok(utilitiesServicesSvgString('recycling_plant').includes('#528f48'), 'recycling_plant should have living green roof');
  assert.ok(utilitiesServicesSvgString('fire_station').includes('#e63939'), 'fire_station should have red fire engine cab');
  assert.ok(utilitiesServicesSvgString('police_hq').includes('#eab308'), 'police_hq should have yellow helipad ring/H');
  assert.ok(utilitiesServicesSvgString('post_office').includes('#fcf6df'), 'post_office should have pediment clock face');
  assert.ok(utilitiesServicesSvgString('city_hall').includes('#fce16b'), 'city_hall should have golden finial');
});

runTest('unknown and invalid IDs safely return null or empty string', () => {
  for (const bad of ['unknown_building', '', null, undefined, 123, 'toString', '__proto__']) {
    assert.equal(utilitiesServicesSvgScene(bad), null);
    assert.equal(utilitiesServicesSvgString(bad), '');
    assert.equal(getUtilitiesServicesSprite(bad), null);
  }
});

runTest('getUtilitiesServicesSprite caches Path2D sprites cleanly and clearUtilitiesServicesSprites invalidates cache', () => {
  const savedP = globalThis.Path2D;
  const savedD = globalThis.document;
  try {
    delete globalThis.Path2D;
    delete globalThis.document;
    assert.equal(getUtilitiesServicesSprite('city_hall'), null);

    const calls = { path2d: 0, fill: 0, stroke: 0 };
    const ctxStub = {
      canvas: { width: 0, height: 0 },
      scale() {},
      translate() {},
      save() {},
      restore() {},
      transform() {},
      fill() { calls.fill++; },
      stroke() { calls.stroke++; },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineJoin: '',
      lineCap: '',
    };
    globalThis.Path2D = class {
      constructor(d) {
        calls.path2d++;
        this.d = d;
      }
    };
    globalThis.document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }),
    };

    clearUtilitiesServicesSprites();
    for (const id of UTILITIES_SERVICES_IDS) {
      const sp1 = getUtilitiesServicesSprite(id);
      const countAfterFirst = calls.path2d;
      const sp2 = getUtilitiesServicesSprite(id);
      const meta = UTILITIES_SERVICES_META[id];

      assert.ok(sp1, `sprite should build for ${id}`);
      assert.equal(sp1, sp2, `cached sprite must return identical reference for ${id}`);
      assert.equal(calls.path2d, countAfterFirst, `cache hit must not re-rasterize Path2D for ${id}`);
      assert.equal(sp1.w, (meta.w + meta.h) * 32);
      assert.equal(sp1.h, (meta.w + meta.h) * 16 + TALL);
      assert.equal(sp1.ax, meta.w * 32);
      assert.equal(sp1.ay, (meta.w + meta.h - 1) * 16 + TALL);
    }

    assert.ok(calls.fill > 200);
    assert.ok(calls.stroke > 150);
    assert.equal(getUtilitiesServicesSprite('not_real'), null);

    const beforeClear = getUtilitiesServicesSprite('solar_plant');
    const pathCountBeforeClear = calls.path2d;
    clearUtilitiesServicesSprites();
    const afterClear = getUtilitiesServicesSprite('solar_plant');
    assert.ok(afterClear);
    assert.notEqual(beforeClear, afterClear, 'clearUtilitiesServicesSprites should rebuild fresh sprite');
    assert.ok(calls.path2d > pathCountBeforeClear);
  } finally {
    clearUtilitiesServicesSprites();
    if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
    if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
  }
});

console.log(`\nAll ${passed} tests passed (8 Utilities & Public Services isometric SVG buildings verified).`);
