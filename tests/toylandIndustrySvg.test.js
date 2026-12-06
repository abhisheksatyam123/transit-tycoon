import { test, expect, describe } from 'bun:test';
import {
  TOYLAND_SVG_IDS,
  TOYLAND_GROUND,
  TOYLAND_LAYOUT,
  TALL,
  toylandIndPiece,
  toylandIndScene,
  toylandIndSceneSvg,
  drawToylandIndScene,
  toylandIndSvgReady,
  vectorToylandIndustryTile,
  clearToylandIndSprites,
} from '../js/renderer/svg/buildings/toylandIndustrySvg.js';
import { TOYLAND_INDUSTRY_TYPES, INDUSTRY_BY_ID } from '../js/config/industries.js';

describe('Toyland SVG industry art: coverage & multi-tile layouts', () => {
  test('TOYLAND_SVG_IDS covers all 11 Toyland industries from js/config/industries.js', () => {
    const configIds = TOYLAND_INDUSTRY_TYPES.map((t) => t.id);
    expect(TOYLAND_SVG_IDS.length).toBe(11);
    expect(configIds.length).toBe(11);
    for (const id of configIds) {
      expect(TOYLAND_SVG_IDS.includes(id)).toBe(true);
      expect(INDUSTRY_BY_ID[id]).toBeTruthy();
      expect(TOYLAND_GROUND[id]).toBeTruthy();
      expect(Array.isArray(TOYLAND_LAYOUT[id])).toBe(true);
      expect(TOYLAND_LAYOUT[id].length).toBeGreaterThanOrEqual(3);
    }
  });

  test('every Toyland industry exhibits multi-tile (dx, dy) piece variety across its footprint', () => {
    for (const ind of TOYLAND_INDUSTRY_TYPES) {
      const seenPieces = new Set();
      for (let dy = 0; dy < ind.h; dy++) {
        for (let dx = 0; dx < ind.w; dx++) {
          const piece = toylandIndPiece(ind.id, dx, dy, ind.w);
          expect(typeof piece).toBe('string');
          seenPieces.add(piece);
        }
      }
      expect(seenPieces.size).toBeGreaterThanOrEqual(2);
    }
  });

  test('unknown and non-Toyland industry IDs return null cleanly', () => {
    for (const bad of ['coal_mine', 'factory', 'water_tower', 'not_a_real_industry', '', null, undefined]) {
      expect(toylandIndPiece(bad, 0, 0, 2)).toBe(null);
      expect(toylandIndScene(bad, 'sweetHall', 0)).toBe(null);
      expect(vectorToylandIndustryTile(bad, 0, 0, 2, 0)).toBe(null);
    }
    expect(toylandIndSceneSvg(null)).toBe('');
  });
});

describe('Toyland SVG industry art: scenes & standalone SVG output', () => {
  test('every Toyland industry piece produces a deterministic, well-formed isometric scene', () => {
    const checked = new Set();
    for (const ind of TOYLAND_INDUSTRY_TYPES) {
      for (let dy = 0; dy < ind.h; dy++) {
        for (let dx = 0; dx < ind.w; dx++) {
          const piece = toylandIndPiece(ind.id, dx, dy, ind.w);
          const key = `${ind.id}:${piece}`;
          if (checked.has(key)) continue;
          checked.add(key);

          const a = toylandIndScene(ind.id, piece, 1);
          const b = toylandIndScene(ind.id, piece, 1);
          expect(a).not.toBe(null);
          expect(JSON.stringify(a)).toBe(JSON.stringify(b));
          expect(a.w).toBe(64);
          expect(a.h).toBe(32 + TALL);
          expect(a.ax).toBe(32);
          expect(a.ay).toBe(16 + TALL);
          expect(a.items.length).toBeGreaterThan(8);
          expect(a.items[0].fill).toBe(TOYLAND_GROUND[ind.id]);

          for (const it of a.items) {
            expect(typeof it.d).toBe('string');
            expect(it.d.startsWith('M')).toBe(true);
            expect(it.d.endsWith('Z') || /L/.test(it.d)).toBe(true);
            expect(it.fill || it.stroke).toBeTruthy();
            expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
            if (it.m) expect(it.m.every(Number.isFinite)).toBe(true);
          }
        }
      }
    }
    expect(checked.size).toBeGreaterThanOrEqual(35);
  });

  test('toylandIndSceneSvg outputs valid standalone SVG strings for all 11 industries', () => {
    for (const id of TOYLAND_SVG_IDS) {
      const piece = toylandIndPiece(id, 0, 0, INDUSTRY_BY_ID[id].w);
      const scene = toylandIndScene(id, piece, 0);
      const svg = toylandIndSceneSvg(scene);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg).toContain(`viewBox="-32 ${-(16 + TALL)} 64 ${32 + TALL}"`);
      expect((svg.match(/<path /g) || []).length).toBe(scene.items.length);
      expect(svg.endsWith('</svg>')).toBe(true);
    }
  });

  test('variant jitter is deterministic and varies detail on jittered pieces', () => {
    const s0 = toylandIndScene('cotton_candy_forest', 'candyTrees', 0);
    const s2 = toylandIndScene('cotton_candy_forest', 'candyTrees', 2);
    expect(JSON.stringify(s0)).not.toBe(JSON.stringify(s2));
    expect(JSON.stringify(s0)).toBe(JSON.stringify(toylandIndScene('cotton_candy_forest', 'candyTrees', 0)));
  });

  test('hero structures reach recognisable heights and stay inside the sprite box', () => {
    const minY = (scene) => Math.min(...scene.items.flatMap((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? ys : [0];
    }));
    const maxY = (scene) => Math.max(...scene.items.flatMap((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? ys : [0];
    }));

    expect(minY(toylandIndScene('sweet_factory', 'sweetChimney', 0))).toBeLessThan(-55);
    expect(minY(toylandIndScene('bubble_generator', 'bubbleDome', 0))).toBeLessThan(-50);
    expect(minY(toylandIndScene('sugar_mine', 'sugarHeadframe', 0))).toBeLessThan(-45);
    expect(minY(toylandIndScene('fizzy_drink_factory', 'sodaCanSilo', 0))).toBeLessThan(-45);

    for (const id of TOYLAND_SVG_IDS) {
      for (const piece of TOYLAND_LAYOUT[id]) {
        const s = toylandIndScene(id, piece, 0);
        expect(minY(s)).toBeGreaterThanOrEqual(-(16 + TALL));
        expect(maxY(s)).toBeLessThanOrEqual(20);
      }
    }
  });
});

describe('Toyland SVG industry art: Path2D rendering & caching', () => {
  test('returns null/false without Path2D/document in headless test runtime', () => {
    expect(toylandIndSvgReady()).toBe(false);
    expect(vectorToylandIndustryTile('sweet_factory', 0, 0, 4, 0)).toBe(null);
    expect(drawToylandIndScene({}, toylandIndScene('sweet_factory', 'sweetHall', 0))).toBe(false);
  });

  test('stubbed Path2D/document renders, caches sprites, and clears cache cleanly', () => {
    const savedP = globalThis.Path2D;
    const savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const g = {
      canvas: { width: 0, height: 0 },
      scale() {}, translate() {}, save() {}, restore() {}, transform() {},
      fill() { calls.fill++; },
      stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '', globalAlpha: 1,
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => g }) };
    try {
      clearToylandIndSprites();
      expect(toylandIndSvgReady()).toBe(true);

      const first = vectorToylandIndustryTile('sweet_factory', 1, 0, 4, 2);
      expect(first).not.toBe(null);
      expect(first.piece).toBe('sweetChimney');
      expect(first.sprite.w).toBe(64);
      expect(first.sprite.h).toBe(32 + TALL);
      expect(first.sprite.ax).toBe(32);
      expect(first.sprite.ay).toBe(16 + TALL);
      expect(calls.fill).toBeGreaterThan(8);
      expect(calls.stroke).toBeGreaterThan(4);

      // cached sprite identity
      const cached = vectorToylandIndustryTile('sweet_factory', 1, 0, 4, 2);
      expect(cached.sprite).toBe(first.sprite);

      // clearing cache forces fresh sprite construction
      clearToylandIndSprites();
      const rebuilt = vectorToylandIndustryTile('sweet_factory', 1, 0, 4, 2);
      expect(rebuilt.sprite).not.toBe(first.sprite);

      // unknown IDs still return null even when Path2D is available
      expect(vectorToylandIndustryTile('coal_mine', 0, 0, 3, 0)).toBe(null);
      expect(vectorToylandIndustryTile('unknown_toyland', 0, 0, 2, 0)).toBe(null);
    } finally {
      clearToylandIndSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});
