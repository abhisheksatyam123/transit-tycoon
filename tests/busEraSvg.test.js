import { test, expect, describe } from 'bun:test';
import {
  BUS_ERA_IDS,
  BUS_ERA_META,
  busEraScene,
  busEraSceneSvg,
  drawBusEraScene,
  busEraSvgReady,
  vectorBusEraSprite,
  clearBusEraSprites,
} from '../js/renderer/svg/vehicles/busEraSvg.js';
import { HEADING_STEPS, binToAngle } from '../js/renderer/svg/isoAngle.js';

const DIRS = [1, 2, 4, 8];
const PATH_RE = /^M-?[\d.]+ -?[\d.]+(?:[LC][-\d.\s]+)+Z$/;
const COLOR_RE = /^(#[0-9a-f]{6}|rgba?\([\d.,\s]+\))$/i;

/** Extract all numeric [x, y] pairs from a scene's SVG path commands. */
function sceneCoords(scene) {
  const pts = [];
  for (const it of scene.items) {
    const nums = it.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  }
  return pts;
}

/** Compute sprite bounding width and height from projected path points. */
function sceneBounds(scene) {
  const pts = sceneCoords(scene);
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

describe('busEraSvg metadata & catalog coverage', () => {
  test('exports all 10 iconic bus & tram generation IDs with complete metadata', () => {
    expect(BUS_ERA_IDS).toEqual([
      'bus_vintage_nose',
      'bus_routemaster',
      'bus_ikarus',
      'bus_coach_classic',
      'bus_lowfloor',
      'bus_articulated',
      'bus_double_modern',
      'bus_electric_brt',
      'tram_heritage',
      'tram_modern_lrv',
    ]);
    expect(BUS_ERA_IDS.length).toBe(10);
    expect(Object.keys(BUS_ERA_META).length).toBe(10);

    for (const id of BUS_ERA_IDS) {
      const meta = BUS_ERA_META[id];
      expect(meta).toBeTruthy();
      expect(['gen1', 'gen2', 'gen3', 'gen4'].includes(meta.era)).toBe(true);
      expect(typeof meta.year).toBe('number');
      expect(meta.year).toBeGreaterThanOrEqual(1930);
      expect(meta.year).toBeLessThanOrEqual(2035);
      expect(typeof meta.name).toBe('string');
      expect(meta.name.length).toBeGreaterThan(5);
      expect(['bus', 'tram'].includes(meta.kind)).toBe(true);
    }

    expect(BUS_ERA_META.tram_heritage.kind).toBe('tram');
    expect(BUS_ERA_META.tram_modern_lrv.kind).toBe('tram');
    expect(BUS_ERA_META.bus_routemaster.kind).toBe('bus');
  });

  test('unknown eraId returns null safely', () => {
    expect(busEraScene('nonexistent_bus', 2, '#2563eb')).toBe(null);
    expect(busEraScene('', 2)).toBe(null);
    expect(busEraSceneSvg(null)).toBe('');
  });
});

describe('busEraSvg scenes, directions & standalone SVG output', () => {
  test('all 10 generations x all 4 directions produce deterministic, bounded, valid SVGs', () => {
    for (const id of BUS_ERA_IDS) {
      const dirSvgs = new Set();
      for (const dir of DIRS) {
        const a = busEraScene(id, dir, '#2563eb');
        const b = busEraScene(id, dir, '#2563eb');
        expect(a).not.toBe(null);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(a.eraId).toBe(id);
        expect(a.dir).toBe(dir);
        expect(a.w).toBe(56);
        expect(a.h).toBe(56);
        expect(a.ax).toBe(28);
        expect(a.ay).toBe(36.96);
        expect(a.items.length).toBeGreaterThanOrEqual(20);

        for (const it of a.items) {
          expect(typeof it.d).toBe('string');
          expect(PATH_RE.test(it.d)).toBe(true);
          expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
          expect(COLOR_RE.test(it.fill)).toBe(true);
          if (it.stroke) expect(COLOR_RE.test(it.stroke)).toBe(true);
        }

        // Verify all coordinates stay within the 56x56 sprite box around (28, 36.96)
        const box = sceneBounds(a);
        expect(box.minX).toBeGreaterThanOrEqual(-a.ax - 0.6);
        expect(box.maxX).toBeLessThanOrEqual(a.w - a.ax + 0.6);
        expect(box.minY).toBeGreaterThanOrEqual(-a.ay - 0.6);
        expect(box.maxY).toBeLessThanOrEqual(a.h - a.ay + 0.6);

        const svg = busEraSceneSvg(a);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg).toContain('viewBox="-28 -36.96 56 56"');
        expect(svg).toContain('<path ');
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).not.toMatch(/NaN|Infinity|undefined/);
        dirSvgs.add(svg);
      }
      // All 4 isometric directions produce distinct projections
      expect(dirSvgs.size).toBe(4);
    }
  });

  test('all 10 generations have distinct silhouettes and iconic proportions', () => {
    const svgs = new Set(BUS_ERA_IDS.map((id) => busEraSceneSvg(busEraScene(id, 2, '#dc2626'))));
    expect(svgs.size).toBe(10);

    // Double-deckers are significantly taller than single-deck city buses
    const ikarusH = sceneBounds(busEraScene('bus_ikarus', 2)).height;
    const routemasterH = sceneBounds(busEraScene('bus_routemaster', 2)).height;
    const modernDdH = sceneBounds(busEraScene('bus_double_modern', 2)).height;
    expect(routemasterH).toBeGreaterThan(ikarusH + 3);
    expect(modernDdH).toBeGreaterThan(ikarusH + 3);

    // Articulated BRT bus & modern LRV are wider (longer) than standard low-floor bus
    const lowfloorW = sceneBounds(busEraScene('bus_lowfloor', 2)).width;
    const articW = sceneBounds(busEraScene('bus_articulated', 2)).width;
    const lrvW = sceneBounds(busEraScene('tram_modern_lrv', 2)).width;
    expect(articW).toBeGreaterThan(lowfloorW + 3);
    expect(lrvW).toBeGreaterThan(lowfloorW + 4);

    // Electric BRT features glowing emerald/cyan accents
    const evSvg = busEraSceneSvg(busEraScene('bus_electric_brt', 2, '#2563eb'));
    expect(evSvg).toContain('#10b981');
    expect(evSvg).toContain('#22d3ee');
  });

  test('livery tinting customizes body colours and invalid livery falls back cleanly', () => {
    for (const id of BUS_ERA_IDS) {
      const blue = busEraSceneSvg(busEraScene(id, 2, '#2563eb'));
      const red = busEraSceneSvg(busEraScene(id, 2, '#dc2626'));
      const green = busEraSceneSvg(busEraScene(id, 2, '#16a34a'));
      expect(blue).not.toBe(red);
      expect(red).not.toBe(green);
    }
    const fallback = busEraScene('bus_lowfloor', 2, 'not-a-color');
    const def = busEraScene('bus_lowfloor', 2, '#2563eb');
    expect(JSON.stringify(fallback)).toBe(JSON.stringify(def));
  });

  test('all 10 generations x all 16 heading bins (0..15) produce distinct, bounded, valid SVGs', () => {
    expect(HEADING_STEPS).toBe(16);
    for (const id of BUS_ERA_IDS) {
      const binSvgs = new Set();
      for (let bin = 0; bin < HEADING_STEPS; bin++) {
        const ang = binToAngle(bin);
        const scene = busEraScene(id, 2, '#2563eb', ang);
        expect(scene).not.toBe(null);
        expect(scene.eraId).toBe(id);
        expect(scene.headingBin).toBe(bin);
        expect(scene.w).toBe(56);
        expect(scene.h).toBe(56);
        expect(scene.ax).toBe(28);
        expect(scene.ay).toBe(36.96);
        expect(scene.items.length).toBeGreaterThanOrEqual(8);

        for (const it of scene.items) {
          expect(typeof it.d).toBe('string');
          expect(PATH_RE.test(it.d)).toBe(true);
          expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
          expect(COLOR_RE.test(it.fill)).toBe(true);
          if (it.stroke) expect(COLOR_RE.test(it.stroke)).toBe(true);
        }

        const box = sceneBounds(scene);
        expect(box.minX).toBeGreaterThanOrEqual(-scene.ax - 0.6);
        expect(box.maxX).toBeLessThanOrEqual(scene.w - scene.ax + 0.6);
        expect(box.minY).toBeGreaterThanOrEqual(-scene.ay - 0.6);
        expect(box.maxY).toBeLessThanOrEqual(scene.h - scene.ay + 0.6);

        const svg = busEraSceneSvg(scene);
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
        expect(svg).toContain('viewBox="-28 -36.96 56 56"');
        expect(svg).toContain('<path ');
        expect(svg.endsWith('</svg>')).toBe(true);
        expect(svg).not.toMatch(/NaN|Infinity|undefined/);
        binSvgs.add(svg);
      }
      // Every heading bin (cardinals, curved 22.5° steps, diagonals) produces a distinct silhouette
      expect(binSvgs.size).toBe(16);

      // Curved/diagonal angles differ from cardinal directions
      const eastSvg = busEraSceneSvg(busEraScene(id, 2, '#2563eb'));
      const diagSvg = busEraSceneSvg(busEraScene(id, 2, '#2563eb', Math.PI / 8));
      const headOnSvg = busEraSceneSvg(busEraScene(id, 2, '#2563eb', Math.PI / 4));
      const broadsideSvg = busEraSceneSvg(busEraScene(id, 2, '#2563eb', (3 * Math.PI) / 4));
      expect(diagSvg).not.toBe(eastSvg);
      expect(headOnSvg).not.toBe(eastSvg);
      expect(broadsideSvg).not.toBe(eastSvg);
      expect(headOnSvg).not.toBe(broadsideSvg);
    }

    // 3-arg cardinal calls match their canonical heading bins (E=0, S=4, W=8, N=12)
    for (const [dir, bin] of [[2, 0], [4, 4], [8, 8], [1, 12]]) {
      const legacy = busEraScene('bus_routemaster', dir, '#dc2626');
      const explicit = busEraScene('bus_routemaster', dir, '#dc2626', binToAngle(bin));
      expect(legacy.headingBin).toBe(bin);
      expect(JSON.stringify(legacy)).toBe(JSON.stringify(explicit));
    }
  });
});

describe('busEraSvg synchronous Path2D rasterisation & caching', () => {
  test('headless environment without Path2D returns false/null safely', () => {
    expect(busEraSvgReady()).toBe(false);
    expect(vectorBusEraSprite('bus_routemaster', 2, '#dc2626')).toBe(null);
    expect(drawBusEraScene({}, busEraScene('bus_routemaster', 2))).toBe(false);
  });

  test('stubbed Path2D/document rasterises and caches sprites deterministically', () => {
    const savedP = globalThis.Path2D;
    const savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const ctx = {
      canvas: { width: 0, height: 0 },
      scale() {}, translate() {}, save() {}, restore() {},
      fill() { calls.fill++; },
      stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
    try {
      clearBusEraSprites();
      expect(busEraSvgReady()).toBe(true);

      const s1 = vectorBusEraSprite('bus_vintage_nose', 2, '#15803d');
      const s2 = vectorBusEraSprite('bus_vintage_nose', 2, '#15803d');
      const s3 = vectorBusEraSprite('bus_vintage_nose', 8, '#15803d');
      const s4 = vectorBusEraSprite('bus_vintage_nose', 2, '#dc2626');
      expect(s1).not.toBe(null);
      expect(s1).toBe(s2);
      expect(s3).not.toBe(s1);
      expect(s4).not.toBe(s1);
      expect(s1.w).toBe(56);
      expect(s1.h).toBe(56);
      expect(s1.ax).toBe(28);
      expect(s1.ay).toBe(36.96);
      expect(calls.fill).toBeGreaterThan(20);
      expect(calls.stroke).toBeGreaterThan(10);

      // Heading-bin sprite caching: nearby angles in the same 22.5° bin share a sprite
      const sDiagA = vectorBusEraSprite('bus_vintage_nose', 2, '#15803d', binToAngle(1));
      const sDiagB = vectorBusEraSprite('bus_vintage_nose', 2, '#15803d', binToAngle(1) + 0.05);
      const sDiagC = vectorBusEraSprite('bus_vintage_nose', 2, '#15803d', binToAngle(2));
      expect(sDiagA).not.toBe(null);
      expect(sDiagA).toBe(sDiagB);
      expect(sDiagA).not.toBe(s1);
      expect(sDiagC).not.toBe(sDiagA);

      expect(drawBusEraScene(ctx, busEraScene('tram_modern_lrv', 4, '#2563eb'))).toBe(true);
      expect(vectorBusEraSprite('unknown_era', 2)).toBe(null);
    } finally {
      clearBusEraSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});
