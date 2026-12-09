import { test, expect, describe } from 'bun:test';
import {
  treeScene, treeSceneSvg, treeSvgReady, treeStyle, setTreeStyle, vectorTreeSprite,
  drawVectorTrees, clearTreeSprites, treeKindFor, forestPlan,
  TREE_W, TREE_H, TREE_AX, TREE_AY, LEAF, SEASON_LEAF,
} from '../js/renderer/svg/infrastructure/treeSvg.js';
import { treeSlots } from '../js/renderer/pack/trees.js';
import { setSpriteLod } from '../js/renderer/sprites/canvas.js';

// All kinds treeSvg renders (birch/poplar added with the temperate species table, TEMPERATE_KINDS).
const KINDS = ['broadleaf', 'conifer', 'birch', 'poplar', 'palm', 'cactus', 'toy'];

describe('SVG tree art', () => {
  test('scene generation is deterministic per kind/variant/snow', () => {
    for (const kind of KINDS) {
      const a = treeScene(kind, 3, false);
      const b = treeScene(kind, 3, false);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(JSON.stringify(a)).not.toBe(JSON.stringify(treeScene(kind, 4, false)));
    }
    expect(JSON.stringify(treeScene('conifer', 2, true))).not.toBe(JSON.stringify(treeScene('conifer', 2, false)));
  });

  test('scenes are well-formed path data on a tile-sized sprite', () => {
    for (const kind of KINDS) {
      for (let v = 0; v < 8; v++) {
        const s = treeScene(kind, v);
        expect(s.w).toBe(TREE_W);
        expect(s.h).toBe(TREE_H);
        expect(s.ax).toBe(TREE_AX);
        expect(s.ay).toBe(TREE_AY);
        expect(s.items.length).toBeGreaterThanOrEqual(6);
        for (const it of s.items) {
          expect(typeof it.d).toBe('string');
          expect(it.d.startsWith('M')).toBe(true);
          if (it.fill) expect(it.d.endsWith('Z')).toBe(true); // fills are closed silhouettes; stroke-only trunks may be open
          expect(it.fill || it.stroke).toBeTruthy();
        }
        // every tree has a ground shadow and a dark outline
        expect(s.items.some((i) => /rgba\(/.test(i.fill || ''))).toBe(true);
        expect(s.items.some((i) => i.stroke)).toBe(true);
      }
    }
  });

  test('snowy conifers add white caps; deciduous variants use the shared green family', () => {
    const snow = treeScene('conifer', 1, true).items.filter((i) => i.fill === '#eef3f7');
    const plain = treeScene('conifer', 1, false).items.filter((i) => i.fill === '#eef3f7');
    expect(plain.length).toBe(0);
    expect(snow.length).toBeGreaterThanOrEqual(3);
    const fills = treeScene('broadleaf', 0).items.map((i) => i.fill).filter(Boolean);
    // Temperate broadleaf uses the seasonal green palettes (SEASON_LEAF) with the base LEAF family as the fallback.
    const greenFamily = [...LEAF, ...Object.values(SEASON_LEAF).flat()];
    expect(greenFamily.some((c) => fills.includes(c))).toBe(true);
  });

  test('standalone SVG export has sprite-space viewBox and paths', () => {
    const svg = treeSceneSvg(treeScene('broadleaf', 2));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('viewBox="-22 -46 44 52"');
    expect((svg.match(/<path /g) || []).length).toBeGreaterThan(5);
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  test('placement reuses the classic OpenTTD slots: same hash -> same count/positions/order', () => {
    for (let h = 0; h < 2000; h += 7) {
      const slots = treeSlots(h);
      const plan = forestPlan(h, undefined, {});
      expect(plan.length).toBe(slots.count);
      const want = slots.pos.slice(0, slots.count).map(([X, Y]) => ({ X, Y, d: X + Y }));
      want.sort((a, b) => a.d - b.d);
      expect(plan.map((p) => [p.X, p.Y])).toEqual(want.map((p) => [p.X, p.Y]));
      for (const p of plan) expect(KINDS).toContain(p.kind);
      expect(JSON.stringify(forestPlan(h, undefined, {}))).toBe(JSON.stringify(plan));
    }
  });

  test('climate / species picks match the classic renderer variants', () => {
    expect(treeKindFor(0, undefined, { arctic: true })).toBe('conifer');
    expect(treeKindFor(0, undefined, { toyland: true })).toBe('toy');
    expect(treeKindFor(0, undefined, { tropic: 1 })).toBe('cactus');
    expect(treeKindFor(0, undefined, { tropic: 2 })).toBe('broadleaf');
    expect(['palm', 'broadleaf']).toContain(treeKindFor(0, undefined, { tropic: 0 }));
    expect(treeKindFor(0, 1, {})).toBe('conifer');
    expect(treeKindFor(0, 0, {})).toBe('broadleaf');
    // planted species forces the same kind for every slot of the tile
    const plan = forestPlan(12345, 1, {});
    expect(plan.every((p) => p.kind === 'conifer')).toBe(true);
    // snowy flag only applies to conifers
    const snowy = forestPlan(12345, undefined, { arctic: true, snow: true });
    expect(snowy.every((p) => p.kind === 'conifer' && p.snowy)).toBe(true);
  });

  test('no Path2D (bun): backend unavailable, sprites fall back to classic (null)', () => {
    expect(treeStyle()).toBe('vector'); // default style
    expect(treeSvgReady()).toBe(false);
    expect(vectorTreeSprite('broadleaf', 1)).toBe(null);
    expect(drawVectorTrees({}, 0, 0, 1, 0, 0)).toBe(false);
    if (typeof Path2D === 'undefined') return;
    expect(treeSvgReady()).toBe(true);
  });

  test('style switch: classic disables vector sprites, vector re-enables the cache', () => {
    setTreeStyle('classic');
    expect(treeStyle()).toBe('classic');
    expect(vectorTreeSprite('broadleaf', 1)).toBe(null);
    setTreeStyle('vector');
    expect(treeStyle()).toBe('vector');
    clearTreeSprites();
    if (!treeSvgReady()) expect(vectorTreeSprite('broadleaf', 1)).toBe(null);
  });
});

describe('vector tree sprite wiring (stubbed Path2D/document)', () => {
  test('builds a cached 4x makeSprite-shaped sprite, classic returns null', () => {
    const savedP = globalThis.Path2D, savedD = globalThis.document;
    const calls = { fill: 0, stroke: 0 };
    let made = null;
    const g = {
      canvas: { width: 0, height: 0 },
      scale() {}, translate() {}, save() {}, restore() {}, transform() {},
      fill() { calls.fill++; }, stroke() { calls.stroke++; },
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    };
    globalThis.Path2D = class { constructor(d) { this.d = d; } };
    globalThis.document = { createElement: () => (made = { width: 0, height: 0, getContext: () => g }) };
    try {
      clearTreeSprites();
      setTreeStyle('vector');
      const a = vectorTreeSprite('broadleaf', 3);
      const b = vectorTreeSprite('broadleaf', 3);
      expect(a).not.toBe(null);
      expect(a).toBe(b); // cached per kind/variant
      expect(a.w).toBe(TREE_W);
      expect(a.h).toBe(TREE_H);
      expect(a.ax).toBe(TREE_AX);
      expect(a.ay).toBe(TREE_AY);
      expect(made.width).toBe(TREE_W * 2); // default 2x source (1:1 at zoom 2)
      expect(made.height).toBe(TREE_H * 2);
      // zoom > 2x builds a sharper cached 4x sprite alongside the 2x one
      setSpriteLod(4);
      clearTreeSprites();
      const hi = vectorTreeSprite('broadleaf', 3);
      expect(hi).not.toBe(a);
      expect(made.width).toBe(TREE_W * 4);
      expect(made.height).toBe(TREE_H * 4);
      expect(calls.fill).toBeGreaterThan(10);
      expect(calls.stroke).toBeGreaterThan(4);
      setTreeStyle('classic');
      expect(vectorTreeSprite('broadleaf', 3)).toBe(null);
    } finally {
      setSpriteLod(2); // back to the shared SPRITE_SCALE default (renderer sets this every frame)
      setTreeStyle('vector');
      clearTreeSprites();
      if (savedP === undefined) delete globalThis.Path2D; else globalThis.Path2D = savedP;
      if (savedD === undefined) delete globalThis.document; else globalThis.document = savedD;
    }
  });
});
