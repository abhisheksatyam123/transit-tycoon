import { test, expect, describe } from 'bun:test';
import {
  BRIDGE_FAMILIES,
  bridgeFamilyOf,
  bridgeScene,
  bridgeSceneSvg,
  drawBridgeScene,
  bridgeSvgReady,
  bridgeStyle,
  setBridgeStyle,
  vectorBridgeSprite,
  clearBridgeSprites,
  TALL,
} from '../js/renderer/svg/infrastructure/bridgeSvg.js';
import { BRIDGE_TYPES } from '../js/config/bridges.js';

const ALL_IDS = BRIDGE_TYPES.map((b) => b.id);
const AXES = ['x', 'y'];
const LAYERS = ['road', 'rail'];
const PARTS = ['deck', 'headA', 'headB', 'pier'];

/** Extract all numeric Y coordinates from a scene's SVG path items. */
function sceneMinY(scene) {
  let lo = Infinity;
  for (const it of scene.items) {
    for (const m of it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)) {
      const y = Number(m[2]);
      if (y < lo) lo = y;
    }
  }
  return lo;
}

/** Collect the set of non-empty fill/stroke colours used in a scene. */
function scenePalette(scene) {
  const cols = new Set();
  for (const it of scene.items) {
    if (it.fill && it.fill !== 'none') cols.add(it.fill);
    if (it.stroke) cols.add(it.stroke);
  }
  return cols;
}

describe('SVG bridge art: family coverage', () => {
  test('all 13 BRIDGE_TYPES map to one of the 6 BRIDGE_FAMILIES', () => {
    expect(BRIDGE_TYPES.length).toBe(13);
    expect(BRIDGE_FAMILIES).toEqual(['wooden', 'concrete', 'girder', 'suspension', 'cantilever', 'tubular']);
    const seenFamilies = new Set();
    for (const id of ALL_IDS) {
      const fam = bridgeFamilyOf(id);
      expect(fam).not.toBe(null);
      expect(BRIDGE_FAMILIES.includes(fam)).toBe(true);
      seenFamilies.add(fam);
    }
    expect(seenFamilies.size).toBe(6);
    expect(bridgeFamilyOf('nonexistent_bridge')).toBe(null);
    expect(bridgeFamilyOf('')).toBe(null);
  });
});

describe('SVG bridge art: scenes & standalone SVG', () => {
  test('every bridge type x axis x layer x part produces deterministic, well-formed SVG paths', () => {
    for (const id of ALL_IDS) {
      for (const axis of AXES) {
        for (const layer of LAYERS) {
          for (const part of PARTS) {
            const a = bridgeScene(id, axis, layer, part);
            const b = bridgeScene(id, axis, layer, part);
            expect(JSON.stringify(a)).toBe(JSON.stringify(b));
            expect(a.w).toBe(64);
            expect(a.ax).toBe(32);
            expect(a.ay).toBe(16 + TALL);
            expect(a.h).toBeGreaterThanOrEqual(32 + TALL);
            expect(a.items.length).toBeGreaterThanOrEqual(4);

            for (const it of a.items) {
              expect(typeof it.d).toBe('string');
              expect(it.d.startsWith('M')).toBe(true);
              expect(it.fill || it.stroke).toBeTruthy();
              expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
            }

            const svg = bridgeSceneSvg(a);
            expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
            expect(svg).toContain('viewBox="');
            expect(svg).toContain('<path ');
            expect(svg.endsWith('</svg>')).toBe(true);
            expect(svg).not.toMatch(/NaN|Infinity|undefined/);
          }
        }
      }
    }
  });

  test('distinct silhouettes and heights across bridge families', () => {
    const woodenY = sceneMinY(bridgeScene('wooden', 'x', 'road', 'deck'));
    const girderY = sceneMinY(bridgeScene('girder_steel', 'x', 'road', 'deck'));
    const tubularY = sceneMinY(bridgeScene('tubular_steel', 'x', 'road', 'deck'));
    const cantileverY = sceneMinY(bridgeScene('cantilever_steel', 'x', 'road', 'deck'));
    const suspensionY = sceneMinY(bridgeScene('suspension_steel', 'x', 'road', 'deck'));

    // Suspension pylons rise tallest, then cantilever diamonds, then tubular domes, then girder/wooden
    expect(suspensionY).toBeLessThan(cantileverY);
    expect(cantileverY).toBeLessThan(tubularY);
    expect(tubularY).toBeLessThan(girderY);
    expect(girderY).toBeLessThan(woodenY);

    // Every pair of families has distinct geometry
    const familyReps = ['wooden', 'concrete', 'girder_steel', 'suspension_steel', 'cantilever_steel', 'tubular_steel'];
    const svgs = new Set(familyReps.map((id) => bridgeSceneSvg(bridgeScene(id, 'x', 'road', 'deck'))));
    expect(svgs.size).toBe(6);
  });

  test('all 13 bridge variants have distinct colourways/finishes', () => {
    const signatures = new Set();
    for (const id of ALL_IDS) {
      const cols = [...scenePalette(bridgeScene(id, 'x', 'road', 'deck'))].sort().join(',');
      signatures.add(cols);
    }
    expect(signatures.size).toBe(13);
  });

  test('road lanes and rail variants (electric, monorail, maglev) change deck geometry', () => {
    const r2 = bridgeSceneSvg(bridgeScene('concrete', 'x', 'road', 'deck', { lanes: 2 }));
    const r4 = bridgeSceneSvg(bridgeScene('concrete', 'x', 'road', 'deck', { lanes: 4 }));
    const r6 = bridgeSceneSvg(bridgeScene('concrete', 'x', 'road', 'deck', { lanes: 6 }));
    expect(r2).not.toBe(r4);
    expect(r4).not.toBe(r6);

    const railPlain = bridgeSceneSvg(bridgeScene('girder_steel', 'y', 'rail', 'deck', { trk: 0 }));
    const railElec = bridgeSceneSvg(bridgeScene('girder_steel', 'y', 'rail', 'deck', { trk: 1, electric: true }));
    const mono = bridgeSceneSvg(bridgeScene('tubular_steel', 'y', 'rail', 'deck', { trk: 2 }));
    const maglev = bridgeSceneSvg(bridgeScene('tubular_silicon', 'y', 'rail', 'deck', { trk: 3 }));
    expect(railElec).not.toBe(railPlain);
    expect(mono).not.toBe(maglev);
    expect(maglev).toContain('#38d9f5');
  });

  test('axes x and y produce distinct projections and heads differ from deck', () => {
    const sx = bridgeSceneSvg(bridgeScene('cantilever_steel_3', 'x', 'rail', 'deck'));
    const sy = bridgeSceneSvg(bridgeScene('cantilever_steel_3', 'y', 'rail', 'deck'));
    const ha = bridgeSceneSvg(bridgeScene('cantilever_steel_3', 'x', 'rail', 'headA'));
    const hb = bridgeSceneSvg(bridgeScene('cantilever_steel_3', 'x', 'rail', 'headB'));
    expect(sx).not.toBe(sy);
    expect(ha).not.toBe(hb);
    expect(ha).not.toBe(sx);
  });
});

describe('SVG bridge art: style switch & deterministic caching', () => {
  test('default style is vector; headless environment without Path2D returns null safely', () => {
    expect(bridgeStyle()).toBe('vector');
    expect(bridgeSvgReady()).toBe(false);
    expect(vectorBridgeSprite('wooden', 'x', 'road', 'deck')).toBe(null);
    setBridgeStyle('classic');
    expect(bridgeStyle()).toBe('classic');
    expect(vectorBridgeSprite('wooden', 'x', 'road', 'deck')).toBe(null);
    setBridgeStyle('vector');
    expect(bridgeStyle()).toBe('vector');
  });

  test('stubbed Path2D/document rasterises and caches sprites deterministically', () => {
    const savedP = globalThis.Path2D;
    const savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const ctx = {
      canvas: { width: 0, height: 0 },
      scale() {}, translate() {}, save() {}, restore() {}, transform() {}, setLineDash() {},
      fill() { calls.fill++; },
      stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '', globalAlpha: 1,
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
    try {
      clearBridgeSprites();
      setBridgeStyle('vector');
      expect(bridgeSvgReady()).toBe(true);

      const s1 = vectorBridgeSprite('suspension_steel', 'x', 'road', 'deck', { lanes: 4 });
      const s2 = vectorBridgeSprite('suspension_steel', 'x', 'road', 'deck', { lanes: 4 });
      const s3 = vectorBridgeSprite('suspension_steel_2', 'x', 'road', 'deck', { lanes: 4 });
      expect(s1).not.toBe(null);
      expect(s1).toBe(s2); // deterministic cache hit
      expect(s3).not.toBe(s1);
      expect(s1.w).toBe(64);
      expect(s1.ax).toBe(32);
      expect(calls.fill).toBeGreaterThan(4);
      expect(calls.stroke).toBeGreaterThan(10);

      // Direct drawBridgeScene works
      expect(drawBridgeScene(ctx, bridgeScene('tubular_silicon', 'y', 'rail', 'deck', { trk: 3 }))).toBe(true);

      // Unknown id returns null
      expect(vectorBridgeSprite('unknown_id', 'x', 'road', 'deck')).toBe(null);

      // Classic mode returns null
      setBridgeStyle('classic');
      expect(vectorBridgeSprite('suspension_steel', 'x', 'road', 'deck')).toBe(null);
    } finally {
      setBridgeStyle('vector');
      clearBridgeSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});
