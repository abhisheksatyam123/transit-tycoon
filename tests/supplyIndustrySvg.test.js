import { test, expect, describe } from 'bun:test';
import {
  SUPPLY_IND_SVG_IDS,
  TALL,
  supplyIndScene,
  supplyIndSceneSvg,
  drawSupplyIndScene,
  supplyIndSvgReady,
  vectorSupplyIndSprite,
  clearSupplyIndSprites,
} from '../js/renderer/svg/buildings/supplyIndustrySvg.js';

const EXPECTED_IDS = [
  // Manufacturing & Logistics (9)
  'auto_workshop', 'car_factory', 'food_plant', 'greenhouse_farm', 'grain_farm',
  'logistics_hub', 'electronics_fab', 'warehouse', 'distribution_office',
  // Heavy Extraction & Smelting (6)
  'iron_mine', 'bauxite_mine', 'coal_mine', 'steel_mill', 'aluminum_smelter', 'concrete_plant',
  // Energy, Water & Fuel Utilities (7)
  'power_plant', 'substation', 'water_pump', 'water_tower', 'sewage_plant', 'fuel_depot', 'fuel_refinery',
  // Construction & Bulk Storage (5)
  'construction_office', 'aggregate_yard', 'open_storage', 'liquid_tank_farm', 'grain_silo',
  // Raw Extraction & Building Materials (6)
  'gravel_quarry', 'sawmill_plant', 'brickworks', 'cement_mill', 'oil_pumpjack', 'asphalt_plant',
  // Heavy Chemical & Textile Manufacturing (2)
  'chemical_plant', 'fabric_clothes_factory',
  // Age VI: AI & Robotics Age (3)
  'robotics_factory', 'automation_hub', 'arcology_spire',
];

describe('supplyIndustrySvg: coverage & IDs', () => {
  test('exports all 38 modern supply-chain, storage, construction, utility & Age VI building IDs', () => {
    expect(SUPPLY_IND_SVG_IDS.length).toBe(38);
    expect(new Set(SUPPLY_IND_SVG_IDS).size).toBe(38);
    for (const id of EXPECTED_IDS) {
      expect(SUPPLY_IND_SVG_IDS.includes(id)).toBe(true);
    }
  });

  test('unknown or invalid building IDs return null / empty safely', () => {
    expect(supplyIndScene('unknown_factory')).toBe(null);
    expect(supplyIndScene('')).toBe(null);
    expect(supplyIndScene(null)).toBe(null);
    expect(supplyIndScene(undefined)).toBe(null);
    expect(supplyIndScene('toString')).toBe(null);
    expect(supplyIndSceneSvg(null)).toBe('');
    expect(supplyIndSceneSvg(undefined)).toBe('');
    expect(vectorSupplyIndSprite('unknown_factory')).toBe(null);
  });
});

describe('supplyIndustrySvg: valid SVG output & geometry', () => {
  test('every building produces a rich, valid standalone SVG with well-formed paths', () => {
    const uniqueSvgs = new Set();
    for (const id of SUPPLY_IND_SVG_IDS) {
      const scene = supplyIndScene(id, 0);
      expect(scene).not.toBe(null);
      expect(scene.id).toBe(id);
      expect(scene.w).toBe(64);
      expect(scene.h).toBe(32 + TALL);
      expect(scene.ax).toBe(32);
      expect(scene.ay).toBe(16 + TALL);
      expect(scene.items.length).toBeGreaterThanOrEqual(15);

      for (const it of scene.items) {
        expect(typeof it.d).toBe('string');
        expect(it.d.startsWith('M')).toBe(true);
        // closed polygon, line segment, or curve segment (small rivet/smoke marks are open quadratic strokes)
        expect(it.d.endsWith('Z') || /[LQCAHV]/.test(it.d)).toBe(true);
        expect(it.fill || it.stroke).toBeTruthy();
        expect(it.d).not.toMatch(/NaN|Infinity|undefined/);
        if (it.m) expect(it.m.every(Number.isFinite)).toBe(true);
      }

      const svg = supplyIndSceneSvg(scene);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg).toContain(`viewBox="-32 ${-(16 + TALL)} 64 ${32 + TALL}"`);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect((svg.match(/<path /g) || []).length).toBe(scene.items.length);
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
      uniqueSvgs.add(svg);
    }
    expect(uniqueSvgs.size).toBe(38);
  });

  test('tall structures rise well above the tile and stay within sprite bounds', () => {
    const itemYs = (it) => {
      const pts = [...it.d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])]);
      if (!pts.length) return [0];
      if (it.m) {
        const [, b, , d, , f] = it.m;
        return pts.map(([x, y]) => b * x + d * y + f);
      }
      return pts.map(([, y]) => y);
    };
    const minY = (scene) => Math.min(...scene.items.flatMap(itemYs));
    const maxY = (scene) => Math.max(...scene.items.flatMap(itemYs));
    expect(minY(supplyIndScene('power_plant', 0))).toBeLessThan(-60);
    expect(minY(supplyIndScene('steel_mill', 0))).toBeLessThan(-55);
    expect(minY(supplyIndScene('fuel_refinery', 0))).toBeLessThan(-60);
    expect(minY(supplyIndScene('water_tower', 0))).toBeLessThan(-50);
    expect(minY(supplyIndScene('grain_silo', 0))).toBeLessThan(-55);
    expect(minY(supplyIndScene('brickworks', 0))).toBeLessThan(-55);
    expect(minY(supplyIndScene('chemical_plant', 0))).toBeLessThan(-55);

    for (const id of SUPPLY_IND_SVG_IDS) {
      const s = supplyIndScene(id, 0);
      expect(minY(s)).toBeGreaterThanOrEqual(-(16 + TALL));
      expect(maxY(s)).toBeLessThanOrEqual(20);
    }
  });
});

describe('supplyIndustrySvg: determinism & variants', () => {
  test('rendering is deterministic across repeated calls for all 35 buildings', () => {
    for (const id of SUPPLY_IND_SVG_IDS) {
      for (const v of [0, 1, 2, 3]) {
        const a = supplyIndScene(id, v);
        const b = supplyIndScene(id, v);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(supplyIndSceneSvg(a)).toBe(supplyIndSceneSvg(b));
      }
    }
  });

  test('variants wrap deterministically and vary details on multi-color/heap buildings', () => {
    expect(supplyIndScene('car_factory', 4).variant).toBe(0);
    expect(supplyIndScene('car_factory', -1).variant).toBe(1);
    expect(supplyIndSceneSvg(supplyIndScene('car_factory', 0))).not.toBe(
      supplyIndSceneSvg(supplyIndScene('car_factory', 1)),
    );
    expect(supplyIndSceneSvg(supplyIndScene('logistics_hub', 0))).not.toBe(
      supplyIndSceneSvg(supplyIndScene('logistics_hub', 2)),
    );
    expect(supplyIndSceneSvg(supplyIndScene('iron_mine', 0))).not.toBe(
      supplyIndSceneSvg(supplyIndScene('iron_mine', 2)),
    );
    expect(supplyIndSceneSvg(supplyIndScene('construction_office', 0))).not.toBe(
      supplyIndSceneSvg(supplyIndScene('construction_office', 1)),
    );
    expect(supplyIndSceneSvg(supplyIndScene('fabric_clothes_factory', 0))).not.toBe(
      supplyIndSceneSvg(supplyIndScene('fabric_clothes_factory', 1)),
    );
  });
});

describe('supplyIndustrySvg: Path2D sprite rendering & caching', () => {
  test('headless environment without Path2D reports not ready and returns null/false', () => {
    expect(supplyIndSvgReady()).toBe(false);
    expect(vectorSupplyIndSprite('power_plant', 0)).toBe(null);
    expect(drawSupplyIndScene({}, supplyIndScene('power_plant', 0))).toBe(false);
  });

  test('stubbed Path2D & document render synchronously via makeSprite and cache by id:variant', () => {
    const savedP = globalThis.Path2D;
    const savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    const ctx = {
      scale() {}, translate() {}, save() {}, restore() {}, transform() {},
      fill() { calls.fill++; }, stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
    try {
      clearSupplyIndSprites();
      expect(supplyIndSvgReady()).toBe(true);
      const sp1 = vectorSupplyIndSprite('electronics_fab', 1);
      expect(sp1).not.toBe(null);
      expect(sp1.w).toBe(64);
      expect(sp1.h).toBe(32 + TALL);
      expect(sp1.ax).toBe(32);
      expect(sp1.ay).toBe(16 + TALL);
      expect(calls.fill).toBeGreaterThan(10);
      expect(calls.stroke).toBeGreaterThan(5);
      // cached hit returns exact same sprite object
      expect(vectorSupplyIndSprite('electronics_fab', 1)).toBe(sp1);
      // clear cache rebuilds a fresh sprite
      clearSupplyIndSprites();
      const sp2 = vectorSupplyIndSprite('electronics_fab', 1);
      expect(sp2).not.toBe(sp1);
      // unknown ID still returns null
      expect(vectorSupplyIndSprite('nonexistent_building', 0)).toBe(null);
    } finally {
      clearSupplyIndSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});
