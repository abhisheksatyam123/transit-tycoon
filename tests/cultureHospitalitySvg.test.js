/**
 * Pure-Node test suite for `js/renderer/svg/cultureHospitalitySvg.js`.
 * Run with: `node tests/cultureHospitalitySvg.test.js`
 */
import assert from 'node:assert/strict';
import {
  TALL,
  ISO_TILE_SIZE,
  CULTURE_HOSPITALITY_IDS,
  CULTURE_HOSPITALITY_META,
  cultureHospitalitySvgScene,
  cultureHospitalitySvgString,
  getCultureHospitalitySprite,
  clearCultureHospitalitySprites,
} from '../js/renderer/svg/buildings/cultureHospitalitySvg.js';

const EXPECTED_IDS = [
  'art_museum',
  'concert_hall',
  'stadium',
  'cinema_plaza',
  'boutique_hotel',
  'grand_hotel',
  'night_market',
  'resort_spa',
];

const EXPECTED_SPECS = {
  art_museum: { category: 'culture', w: 2, h: 2 },
  concert_hall: { category: 'culture', w: 2, h: 2 },
  stadium: { category: 'culture', w: 3, h: 3 },
  cinema_plaza: { category: 'culture', w: 2, h: 1 },
  boutique_hotel: { category: 'hospitality', w: 1, h: 1 },
  grand_hotel: { category: 'hospitality', w: 2, h: 2 },
  night_market: { category: 'hospitality', w: 2, h: 1 },
  resort_spa: { category: 'hospitality', w: 2, h: 2 },
};

const RASTER_PATTERNS = [
  /<image\b/i,
  /<img\b/i,
  /data:image/i,
  /\.png\b/i,
  /\.jpe?g\b/i,
  /\.webp\b/i,
  /base64/i,
];

let passed = 0;
function runTest(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

runTest('CULTURE_HOSPITALITY_IDS and CULTURE_HOSPITALITY_META are frozen and complete', () => {
  assert.equal(Object.isFrozen(CULTURE_HOSPITALITY_IDS), true);
  assert.equal(Object.isFrozen(CULTURE_HOSPITALITY_META), true);
  assert.deepEqual(CULTURE_HOSPITALITY_IDS, EXPECTED_IDS);
  assert.deepEqual(Object.keys(CULTURE_HOSPITALITY_META), EXPECTED_IDS);
  assert.deepEqual(ISO_TILE_SIZE, { w: 64, h: 32 });

  for (const id of EXPECTED_IDS) {
    const meta = CULTURE_HOSPITALITY_META[id];
    assert.ok(meta, `meta should exist for ${id}`);
    assert.equal(Object.isFrozen(meta), true, `meta.${id} should be frozen`);
    assert.equal(meta.id, id);
    assert.equal(meta.category, EXPECTED_SPECS[id].category);
    assert.equal(meta.w, EXPECTED_SPECS[id].w);
    assert.equal(meta.h, EXPECTED_SPECS[id].h);
    assert.equal(typeof meta.name, 'string');
    assert.ok(meta.name.length > 0);
    assert.equal(typeof meta.desc, 'string');
    assert.ok(meta.desc.length > 20);
  }
});

runTest('every building produces rich, valid isometric paths with exact anchor & bounds', () => {
  const seenGeometries = new Set();

  for (const id of CULTURE_HOSPITALITY_IDS) {
    const meta = CULTURE_HOSPITALITY_META[id];
    const scene = cultureHospitalitySvgScene(id);
    assert.ok(scene, `scene should exist for ${id}`);
    assert.equal(scene.id, id);
    assert.equal(scene.name, meta.name);
    assert.equal(scene.category, meta.category);
    assert.equal(scene.w, (meta.w + meta.h) * 32);
    assert.equal(scene.h, (meta.w + meta.h) * 16 + TALL);
    assert.equal(scene.ax, meta.w * 32);
    assert.equal(scene.ay, (meta.w + meta.h - 1) * 16 + TALL);
    assert.equal(scene.items, scene.paths);
    assert.ok(
      Array.isArray(scene.items) && scene.items.length >= 30,
      `${id} should have rich paths (>= 30), got ${scene.items.length}`,
    );

    for (const it of scene.items) {
      assert.equal(typeof it.d, 'string');
      assert.ok(it.d.startsWith('M'), `path d must start with M in ${id}`);
      assert.equal(/NaN|Infinity|undefined/.test(it.d), false, `invalid numeric token in ${id}: ${it.d}`);
      assert.ok(it.fill || it.stroke, `path must have fill or stroke in ${id}`);
      if (it.m) {
        assert.equal(it.m.length, 6);
        assert.equal(it.m.every(Number.isFinite), true);
      }
    }

    const geomKey = scene.items.map((it) => it.d).join('|');
    assert.equal(seenGeometries.has(geomKey), false, `duplicate geometry for ${id}`);
    seenGeometries.add(geomKey);
  }
});

runTest('cultureHospitalitySvgString emits valid zero-raster standalone SVG for all 8 buildings', () => {
  for (const id of CULTURE_HOSPITALITY_IDS) {
    const scene = cultureHospitalitySvgScene(id);
    const svg = cultureHospitalitySvgString(id);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `missing svg header for ${id}`);
    assert.ok(svg.endsWith('</svg>'), `missing closing tag for ${id}`);
    assert.ok(
      svg.includes(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`),
      `viewBox mismatch for ${id}`,
    );
    assert.equal((svg.match(/<path /g) || []).length, scene.items.length);
    assert.equal(/NaN|Infinity|undefined/.test(svg), false, `invalid numeric token in SVG for ${id}`);
    for (const pat of RASTER_PATTERNS) {
      assert.equal(pat.test(svg), false, `raster pattern ${pat} found in ${id}`);
    }
  }
});

runTest('scene and SVG generation are deterministic per ID and variant', () => {
  for (const id of CULTURE_HOSPITALITY_IDS) {
    assert.equal(
      JSON.stringify(cultureHospitalitySvgScene(id, 0)),
      JSON.stringify(cultureHospitalitySvgScene(id, 0)),
    );
    assert.equal(
      cultureHospitalitySvgString(id, 0),
      cultureHospitalitySvgString(id, 0),
    );
    assert.equal(
      cultureHospitalitySvgString(id, 1),
      cultureHospitalitySvgString(id, 1),
    );
    assert.notEqual(
      cultureHospitalitySvgString(id, 0),
      cultureHospitalitySvgString(id, 1),
      `variant 0 and 1 should differ deterministically for ${id}`,
    );
  }
});

runTest('unknown and invalid IDs return null for scene/sprite and empty string for SVG', () => {
  for (const bad of ['unknown_building', 'opera_house', '', null, undefined, 42]) {
    assert.equal(cultureHospitalitySvgScene(bad), null);
    assert.equal(cultureHospitalitySvgString(bad), '');
    assert.equal(getCultureHospitalitySprite(bad), null);
  }
});

runTest('getCultureHospitalitySprite caches synchronous Path2D sprites cleanly and clears cache', () => {
  // Without Path2D/document in pure Node, returns null cleanly
  if (typeof globalThis.Path2D === 'undefined' || typeof globalThis.document === 'undefined') {
    assert.equal(getCultureHospitalitySprite('stadium'), null);
  }

  const savedP = globalThis.Path2D;
  const savedD = globalThis.document;
  const calls = { path2d: 0, fill: 0, stroke: 0, canvas: 0 };
  const ctx = {
    canvas: { width: 0, height: 0 },
    scale() {},
    translate() {},
    save() {},
    restore() {},
    transform() {},
    fill(p) {
      assert.ok(p instanceof globalThis.Path2D);
      calls.fill++;
    },
    stroke(p) {
      assert.ok(p instanceof globalThis.Path2D);
      calls.stroke++;
    },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: '',
    lineCap: '',
  };

  globalThis.Path2D = class MockPath2D {
    constructor(d) {
      assert.equal(typeof d, 'string');
      this.d = d;
      calls.path2d++;
    }
  };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      calls.canvas++;
      return { width: 0, height: 0, getContext: () => ctx };
    },
  };

  try {
    clearCultureHospitalitySprites();

    for (const id of CULTURE_HOSPITALITY_IDS) {
      const meta = CULTURE_HOSPITALITY_META[id];
      const sp1 = getCultureHospitalitySprite(id);
      const sp2 = getCultureHospitalitySprite(id);
      assert.ok(sp1, `sprite should be built for ${id}`);
      assert.equal(sp1, sp2, `sprite should be cached for ${id}`);
      assert.equal(sp1.w, (meta.w + meta.h) * 32);
      assert.equal(sp1.h, (meta.w + meta.h) * 16 + TALL);
      assert.equal(sp1.ax, meta.w * 32);
      assert.equal(sp1.ay, (meta.w + meta.h - 1) * 16 + TALL);
    }

    assert.equal(calls.canvas, CULTURE_HOSPITALITY_IDS.length);
    assert.ok(calls.path2d > 300, `expected > 300 Path2D paths across 8 buildings, got ${calls.path2d}`);
    assert.ok(calls.fill > 250, `expected > 250 fill calls, got ${calls.fill}`);
    assert.ok(calls.stroke > 150, `expected > 150 stroke calls, got ${calls.stroke}`);

    // Unknown ID still returns null even when Path2D is available
    assert.equal(getCultureHospitalitySprite('nonexistent_venue'), null);

    // Clearing cache rebuilds a fresh sprite instance
    const beforeClear = getCultureHospitalitySprite('stadium');
    clearCultureHospitalitySprites();
    const afterClear = getCultureHospitalitySprite('stadium');
    assert.ok(afterClear);
    assert.notEqual(afterClear, beforeClear);
  } finally {
    clearCultureHospitalitySprites();
    if (savedP === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = savedP;
    if (savedD === undefined) delete globalThis.document;
    else globalThis.document = savedD;
  }
});

console.log(`\nAll ${passed} cultureHospitalitySvg tests passed.`);
