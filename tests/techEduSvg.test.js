/**
 * Pure-Node test suite for `js/renderer/svg/techEduSvg.js`.
 * Run with: `node tests/techEduSvg.test.js`
 */
import assert from 'node:assert/strict';
import {
  TALL,
  TECH_EDU_IDS,
  TECH_EDU_META,
  techEduSvgScene,
  techEduSvgString,
  techEduSvgReady,
  drawTechEduScene,
  getTechEduSprite,
  clearTechEduSprites,
} from '../js/renderer/svg/buildings/techEduSvg.js';

const EXPECTED_IDS = ['university', 'science_lab', 'data_center', 'observatory', 'ai_data_center'];
const EXPECTED_FOOTPRINTS = {
  university: [3, 2],
  science_lab: [2, 2],
  data_center: [2, 2],
  observatory: [2, 2],
  ai_data_center: [2, 2],
};
const RASTER_PATTERNS = [/<image\b/i, /<img\b/i, /data:image/i, /\.png\b/i, /\.jpe?g\b/i, /\.webp\b/i, /base64/i];

let passed = 0;
function runTest(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

runTest('TECH_EDU_IDS and TECH_EDU_META are frozen and cover all 4 tech_edu buildings', () => {
  assert.equal(Object.isFrozen(TECH_EDU_IDS), true);
  assert.equal(Object.isFrozen(TECH_EDU_META), true);
  assert.deepEqual(TECH_EDU_IDS, EXPECTED_IDS);
  assert.deepEqual(Object.keys(TECH_EDU_META), EXPECTED_IDS);

  for (const id of EXPECTED_IDS) {
    const meta = TECH_EDU_META[id];
    assert.equal(Object.isFrozen(meta), true, `meta for ${id} must be frozen`);
    assert.equal(meta.id, id);
    assert.equal(meta.category, 'tech_edu');
    assert.equal(typeof meta.name, 'string');
    assert.ok(meta.name.length > 0);
    assert.equal(typeof meta.desc, 'string');
    assert.ok(meta.desc.length > 20);
    const [ew, eh] = EXPECTED_FOOTPRINTS[id];
    assert.equal(meta.w, ew, `unexpected width for ${id}`);
    assert.equal(meta.h, eh, `unexpected height for ${id}`);
  }
});

runTest('every tech_edu building has rich isometric paths, exact anchor geometry, and valid zero-raster SVG', () => {
  const seenSvgs = new Set();

  for (const id of TECH_EDU_IDS) {
    const meta = TECH_EDU_META[id];
    const scene = techEduSvgScene(id);
    assert.ok(scene, `scene should exist for ${id}`);
    assert.equal(scene.id, id);
    assert.equal(scene.w, (meta.w + meta.h) * 32);
    assert.equal(scene.h, (meta.w + meta.h) * 16 + TALL);
    assert.equal(scene.ax, meta.w * 32);
    assert.equal(scene.ay, (meta.w + meta.h - 1) * 16 + TALL);
    assert.ok(Array.isArray(scene.items) && scene.items.length >= 40, `${id} should have rich paths (>= 40), got ${scene.items.length}`);

    for (const it of scene.items) {
      assert.equal(typeof it.d, 'string');
      assert.ok(it.d.startsWith('M'), `path must start with M in ${id}`);
      assert.ok(it.d.endsWith('Z') || /L/.test(it.d), `path must contain geometry commands in ${id}`);
      assert.equal(/NaN|Infinity|undefined/.test(it.d), false, `invalid numeric token in ${id}: ${it.d}`);
      assert.ok(it.fill || it.stroke, `item must have fill or stroke in ${id}`);
      if (it.m) {
        assert.equal(it.m.length, 6);
        assert.equal(it.m.every(Number.isFinite), true);
      }
    }

    const svg = techEduSvgString(id);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `SVG header missing for ${id}`);
    assert.ok(svg.includes(`width="${scene.w}" height="${scene.h}"`), `SVG dimensions missing for ${id}`);
    assert.ok(svg.includes(`viewBox="${-scene.ax} ${-scene.ay} ${scene.w} ${scene.h}"`), `SVG viewBox mismatch for ${id}`);
    assert.equal((svg.match(/<path /g) || []).length, scene.items.length, `path count mismatch for ${id}`);
    assert.ok(svg.endsWith('</svg>'), `SVG closing tag missing for ${id}`);
    assert.equal(/NaN|Infinity|undefined/.test(svg), false, `invalid numeric token in SVG for ${id}`);

    for (const rx of RASTER_PATTERNS) {
      assert.equal(rx.test(svg), false, `raster pattern ${rx} found in SVG for ${id}`);
    }

    assert.equal(seenSvgs.has(svg), false, `duplicate SVG geometry detected for ${id}`);
    seenSvgs.add(svg);
  }
});

runTest('scene and SVG generation are strictly deterministic', () => {
  for (const id of TECH_EDU_IDS) {
    assert.deepEqual(techEduSvgScene(id), techEduSvgScene(id));
    assert.equal(techEduSvgString(id), techEduSvgString(id));
  }
});

runTest('unknown and invalid IDs return null for scene/sprite and empty string for SVG', () => {
  const badIds = ['unknown_building', '', null, undefined, 42, '__proto__', 'constructor', 'toString'];
  for (const bad of badIds) {
    assert.equal(techEduSvgScene(bad), null, `techEduSvgScene(${String(bad)}) should return null`);
    assert.equal(techEduSvgString(bad), '', `techEduSvgString(${String(bad)}) should return ''`);
    assert.equal(getTechEduSprite(bad), null, `getTechEduSprite(${String(bad)}) should return null`);
  }
});

runTest('without Path2D/document: backend reports unavailable and returns null/false', () => {
  if (typeof Path2D !== 'undefined' && typeof document !== 'undefined') return;
  assert.equal(techEduSvgReady(), false);
  assert.equal(getTechEduSprite('university'), null);
  assert.equal(drawTechEduScene({}, techEduSvgScene('university')), false);
});

runTest('with stubbed Path2D/document: getTechEduSprite caches Path2D sprites cleanly and clears cache', () => {
  const savedP = globalThis.Path2D;
  const savedD = globalThis.document;
  const stats = { path2d: 0, fill: 0, stroke: 0 };
  const ctx = {
    canvas: { width: 0, height: 0 },
    scale() {},
    translate() {},
    save() {},
    restore() {},
    transform() {},
    fill() { stats.fill++; },
    stroke() { stats.stroke++; },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: '',
    lineCap: '',
  };

  globalThis.Path2D = class {
    constructor(d) {
      this.d = d;
      stats.path2d++;
    }
  };
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };

  try {
    clearTechEduSprites();
    assert.equal(techEduSvgReady(), true);

    for (const id of TECH_EDU_IDS) {
      const meta = TECH_EDU_META[id];
      const beforeFill = stats.fill;
      const beforePath = stats.path2d;
      const sp1 = getTechEduSprite(id);
      const sp2 = getTechEduSprite(id);

      assert.ok(sp1, `sprite should be created for ${id}`);
      assert.strictEqual(sp1, sp2, `sprite should be cached for ${id}`);
      assert.equal(sp1.w, (meta.w + meta.h) * 32);
      assert.equal(sp1.h, (meta.w + meta.h) * 16 + TALL);
      assert.equal(sp1.ax, meta.w * 32);
      assert.equal(sp1.ay, (meta.w + meta.h - 1) * 16 + TALL);
      assert.ok(stats.fill > beforeFill + 20, `expected >20 fills for ${id}`);
      assert.ok(stats.path2d > beforePath + 20, `expected >20 Path2D builds for ${id}`);
    }

    // Unknown ID still returns null when Path2D is available
    assert.equal(getTechEduSprite('nonexistent_tech_edu'), null);

    // Clearing cache forces fresh sprite creation
    const cachedObs = getTechEduSprite('observatory');
    clearTechEduSprites();
    const freshObs = getTechEduSprite('observatory');
    assert.ok(freshObs);
    assert.notStrictEqual(freshObs, cachedObs);
  } finally {
    clearTechEduSprites();
    if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
    if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
  }
});

console.log(`\nAll ${passed} techEduSvg tests passed.`);
