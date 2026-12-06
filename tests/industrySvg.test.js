import { test, expect, describe } from 'bun:test';
import {
  industryScene, industrySceneSvg, industrySvgReady, industryStyle, setIndustryStyle,
  industryVectorStyle, industryVectorPiece, vectorIndustrySprite, vectorIndustryTile,
  clearIndustrySprites, COVERED, TALL, GROUND,
} from '../js/renderer/svg/buildings/industrySvg.js';
import { INDUSTRY_BY_ID } from '../js/config/industries.js';
import { industryPiece } from '../js/renderer/sprites/industries.js';

const TEMPERATE = [
  'coal_mine', 'power_station', 'forest', 'sawmill', 'oil_wells', 'refinery', 'farm', 'factory',
  'iron_mine', 'steel_mill', 'bank', 'quarry', 'paper_mill', 'printing_works', 'building_materials', 'food_plant',
];
const TROPIC = [
  'water_supply', 'water_tower', 'rubber_plantation', 'fruit_plantation', 'maize_farm', 'copper_mine',
  'diamond_mine', 'lumber_mill', 'factory_tropic', 'food_plant_tropic', 'bank_tropic',
];
const TOYLAND = [
  'cotton_candy_forest', 'sweet_factory', 'plastic_fountains', 'toffee_quarry', 'cola_wells',
  'fizzy_drink_factory', 'bubble_generator', 'battery_farm', 'toy_factory', 'toy_shop', 'sugar_mine',
];

describe('SVG industry art: type coverage', () => {
  test('every temperate and extra-chain industry type maps to a covered vector style', () => {
    for (const id of TEMPERATE) {
      const st = industryVectorStyle(id);
      expect(st).not.toBe(null);
      expect(COVERED.has(st)).toBe(true);
      expect(INDUSTRY_BY_ID[id]).toBeTruthy();
    }
  });

  test('tropic chain types get dedicated vector pieces', () => {
    expect(industryVectorStyle('water_tower')).toBe('waterTower');
    expect(industryVectorStyle('rubber_plantation')).toBe('plantation');
    expect(industryVectorStyle('fruit_plantation')).toBe('orchard');
    expect(industryVectorStyle('maize_farm')).toBe('maize');
    expect(industryVectorStyle('copper_mine')).toBe('copper');
    expect(industryVectorStyle('diamond_mine')).toBe('diamond');
    expect(industryVectorStyle('lumber_mill')).toBe('lumber');
    for (const id of TROPIC) expect(industryVectorStyle(id)).not.toBe(null);
  });

  test('toyland and unknown types stay classic (null)', () => {
    for (const id of TOYLAND) expect(industryVectorStyle(id)).toBe(null);
    expect(industryVectorStyle('not_a_real_industry')).toBe(null);
    expect(industryVectorStyle('')).toBe(null);
  });

  test('shared styles keep the classic piece layout; bank gets front/side pieces', () => {
    for (const id of ['coal_mine', 'power_station', 'forest', 'sawmill', 'oil_wells', 'refinery', 'farm', 'factory', 'iron_mine', 'steel_mill', 'quarry', 'paper_mill', 'printing_works', 'building_materials', 'food_plant']) {
      const st = industryVectorStyle(id);
      const w = INDUSTRY_BY_ID[id].w, h = INDUSTRY_BY_ID[id].h;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          expect(industryVectorPiece(st, dx, dy, w)).toBe(industryPiece(st, dx, dy, w));
        }
      }
    }
    expect(industryVectorPiece('bank', 0, 0, 1)).toBe('bankFront');
    expect(industryVectorPiece('bank', 0, 1, 1)).toBe('bankSide');
  });
});

describe('SVG industry art: scenes', () => {
  test('every covered style/piece is deterministic and well-formed', () => {
    const pieces = new Set();
    for (const id of [...TEMPERATE, ...TROPIC]) {
      const st = industryVectorStyle(id);
      const { w, h } = INDUSTRY_BY_ID[id];
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) pieces.add(st + ':' + industryVectorPiece(st, dx, dy, w));
    }
    expect(pieces.size).toBeGreaterThan(45);
    for (const key of pieces) {
      const [st, piece] = key.split(':');
      const a = industryScene(st, piece, 1), b = industryScene(st, piece, 1);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.w).toBe(64);
      expect(a.h).toBe(32 + TALL);
      expect(a.ax).toBe(32);
      expect(a.ay).toBe(16 + TALL);
      expect(a.items.length).toBeGreaterThan(4);
      expect(a.items[0].fill).toBe(GROUND[st]);
      for (const it of a.items) {
        expect(typeof it.d).toBe('string');
        expect(it.d.startsWith('M')).toBe(true);
        expect(it.d.endsWith('Z') || /L/.test(it.d)).toBe(true);
        expect(it.fill || it.stroke).toBeTruthy();
        expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
        if (it.m) expect(it.m.every(Number.isFinite)).toBe(true);
      }
    }
  });

  test('scenes stay inside the sprite box and reach recognisable heights', () => {
    const minY = (scene) => Math.min(...scene.items.flatMap((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? ys : [0];
    }));
    const maxY = (scene) => Math.max(...scene.items.flatMap((it) => {
      const ys = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
      return ys.length ? ys : [0];
    }));
    expect(minY(industryScene('power', 'chimney', 0))).toBeLessThan(-55); // chimney rises well above the tile
    expect(minY(industryScene('steel', 'blast', 0))).toBeLessThan(-48);
    expect(minY(industryScene('power', 'cooling', 0))).toBeLessThan(-38);
    for (const st of ['coal', 'power', 'farm', 'refinery']) {
      for (const piece of ['shed', 'heap', 'field', 'tanks']) {
        const s = industryScene(st, piece, 0);
        expect(maxY(s)).toBeLessThanOrEqual(TALL + 17); // bottom half-tile + 1px
      }
    }
  });

  test('variant jitter is deterministic and changes detail', () => {
    expect(JSON.stringify(industryScene('coal', 'heap', 0))).not.toBe(JSON.stringify(industryScene('coal', 'heap', 2)));
    expect(JSON.stringify(industryScene('forest', 'trees', 1))).toBe(JSON.stringify(industryScene('forest', 'trees', 1)));
  });

  test('standalone SVG export has the sprite-space viewBox and paths', () => {
    const svg = industrySceneSvg(industryScene('coal', 'headframe', 0));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`viewBox="-32 ${-(16 + TALL)} 64 ${32 + TALL}"`);
    expect((svg.match(/<path /g) || []).length).toBeGreaterThan(6);
    expect(svg.endsWith('</svg>')).toBe(true);
  });
});

describe('SVG industry art: style switch and fallback', () => {
  test('default is vector; classic mode and missing Path2D return null', () => {
    expect(industryStyle()).toBe('vector');
    expect(industrySvgReady()).toBe(false); // bun: no Path2D
    expect(vectorIndustryTile('coal_mine', 0, 0, 3, 0)).toBe(null);
    expect(vectorIndustrySprite('coal', 'headframe', 0)).toBe(null);
    setIndustryStyle('classic');
    expect(industryStyle()).toBe('classic');
    expect(vectorIndustryTile('coal_mine', 0, 0, 3, 0)).toBe(null);
    setIndustryStyle('vector');
    expect(industryStyle()).toBe('vector');
  });

  test('stubbed Path2D/document build cached makeSprite-shapes; classic and unsupported stay null', () => {
    const savedP = globalThis.Path2D, savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const g = {
      canvas: { width: 0, height: 0 },
      scale() {}, translate() {}, save() {}, restore() {}, transform() {},
      fill() { calls.fill++; }, stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => g }) };
    try {
      clearIndustrySprites();
      setIndustryStyle('vector');
      const a = vectorIndustryTile('coal_mine', 0, 0, 3, 2);
      expect(a).not.toBe(null);
      expect(a.piece).toBe('headframe');
      expect(a.sprite.w).toBe(64);
      expect(a.sprite.h).toBe(32 + TALL);
      expect(a.sprite.ax).toBe(32);
      expect(vectorIndustryTile('coal_mine', 0, 0, 3, 2).sprite).toBe(a.sprite); // cached
      expect(calls.fill).toBeGreaterThan(6);
      expect(calls.stroke).toBeGreaterThan(2);
      expect(vectorIndustryTile('toy_shop', 0, 0, 2, 0)).toBe(null); // uncovered type
      expect(vectorIndustryTile('water_tower', 0, 0, 1, 0).piece).toBe('towerTank');
      setIndustryStyle('classic');
      expect(vectorIndustryTile('coal_mine', 0, 0, 3, 2)).toBe(null);
    } finally {
      setIndustryStyle('vector');
      clearIndustrySprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});
