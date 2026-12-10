import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { Heights } from '../js/renderer/heights.js';
import { getModel, hasModel, MODEL_IDS } from '../js/gpu/models/library.ts';
import { CITY_STYLE_KIND, INDUSTRY_KIT, NATION_KIT, AIRPORT_PART_MODEL, stationModelId, STATION_KINDS, depotModelId, DEPOSIT_TINT, cityModelId, industryModel, treeModelId, treeKind } from '../js/gpu/models/mapping.ts';
import { buildObjectChunk, objectSignature } from '../js/gpu/objectMesh.ts';
import { CITY_BUILDINGS } from '../js/config/cityBuildings.js';
import { INDUSTRY_BY_ID } from '../js/config/industries.js';
import { NATION_BUILDING_BY_ID } from '../js/simulation/nationConstruction.js';
import { AIRPORT_TYPES } from '../js/simulation/airportTypes.js';
import { DEPOSIT_TYPES } from '../js/simulation/deposits.js';
import { EARLY_ERA_BUILDING_IDS } from '../js/renderer/nationArtEarly.js';

describe('gpu model library', () => {
  test('every model: < 300 triangles, finite, unit normals, footprint within 0.6', () => {
    for (const id of MODEL_IDS) {
      const m = getModel(id);
      expect(m.vertexCount % 3).toBe(0);
      expect(m.vertexCount / 3).toBeLessThan(300);
      expect(m.vertexCount).toBeGreaterThan(0);
      for (let i = 0; i < m.vertexCount; i++) {
        for (let a = 0; a < 3; a++) expect(Number.isFinite(m.position[i * 3 + a]) && Number.isFinite(m.color[i * 3 + a])).toBe(true);
        expect(Math.abs(Math.hypot(m.normal[i * 3], m.normal[i * 3 + 1], m.normal[i * 3 + 2]) - 1)).toBeLessThan(1e-3);
        expect(Math.abs(m.position[i * 3])).toBeLessThanOrEqual(0.62); expect(Math.abs(m.position[i * 3 + 2])).toBeLessThanOrEqual(0.62);
        expect(m.position[i * 3 + 1]).toBeGreaterThanOrEqual(-0.001);
      }
    }
  });
  test('every city building style, industry, nation building, airport part, deposit, station/depot kind maps to a model', () => {
    for (const b of CITY_BUILDINGS as any[]) { expect(CITY_STYLE_KIND[b.style]).toBeDefined(); expect(hasModel(cityModelId(b.style, b.category, b.floors))).toBe(true); }
    for (const id of Object.keys(INDUSTRY_BY_ID)) { expect(INDUSTRY_KIT[id]).toBeDefined(); expect(hasModel(industryModel(id)[0])).toBe(true); }
    for (const id of Object.keys(NATION_BUILDING_BY_ID)) { expect(NATION_KIT[id]).toBeDefined(); expect(hasModel(NATION_KIT[id])).toBe(true); }
    for (const id of EARLY_ERA_BUILDING_IDS) expect(NATION_KIT[id]).toBeDefined();
    for (const t of Object.values(AIRPORT_TYPES) as any[]) for (const c of t.layout) expect(hasModel(AIRPORT_PART_MODEL[c.part])).toBe(true);
    for (const d of DEPOSIT_TYPES as any[]) if (d.id !== 'timber') { expect(DEPOSIT_TINT[d.id]).toBeDefined(); expect(hasModel(DEPOSIT_TINT[d.id][0])).toBe(true); }
    for (const k of STATION_KINDS) expect(hasModel(stationModelId({ kind: k, part: 'terminal' })!)).toBe(true);
    for (const k of ['rail', 'road', 'ship', 'air']) expect(hasModel(depotModelId(k))).toBe(true);
    for (const k of ['broadleaf', 'conifer', 'birch', 'poplar', 'palm', 'cactus', 'toy']) for (const s of ['spring', 'summer', 'autumn', 'winter']) expect(hasModel(treeModelId(k, s))).toBe(true);
    for (const c of ['temperate', 'arctic', 'tropic', 'toyland', 'desert']) for (let s = 0; s < 40; s++) expect(hasModel(treeModelId(treeKind(s, undefined, c), 'summer'))).toBe(true);
  });
});

describe('object instances', () => {
  const g: any = Game.create({ scenario: 'stress_s', seed: 1 });
  const map = g.state.map, hs = new Heights(map);
  const ctx: any = {
    industry: (id: number) => g.state.industries.find((i: any) => i.id === id), nationIn: () => [], season: 'summer', climate: 'temperate', eraIndex: null, key: 1,
  };
  test('industry footprint = one instance scaled to w x h at the footprint centre', () => {
    const ind = g.state.industries[0];
    let found: any = null;
    for (let cy = 0; cy < 40 && !found; cy++) for (let cx = 0; cx < 40 && !found; cx++) {
      const o = buildObjectChunk(map, hs, cx, cy, ctx);
      for (const k in o) if (k.startsWith('ind_') || k === 'cb_shed') { /* count only */ }
      if (Math.floor(ind.x / 16) === cx && Math.floor(ind.y / 16) === cy) found = o;
    }
    const total = (o: any, pre: string) => Object.keys(o).filter((k) => k.startsWith(pre)).reduce((a, k) => a + o[k].count, 0);
    expect(total(found, 'ind_')).toBeGreaterThan(0);
    const [id] = industryModel(ind.typeId); const m = found[id].matrices;
    let ok = false;
    for (let i = 0; i < found[id].count; i++) if (Math.abs(m[i * 16 + 12] - (ind.x + (ind.w - 1) / 2)) < 1e-4 && Math.abs(m[i * 16 + 14] - (ind.y + (ind.h - 1) / 2)) < 1e-4) { ok = true; expect(Math.hypot(m[i * 16], m[i * 16 + 2])).toBeCloseTo(ind.w * 0.97, 3); expect(Math.hypot(m[i * 16 + 8], m[i * 16 + 10])).toBeCloseTo(ind.h * 0.97, 3); }
    expect(ok).toBe(true);
  });
  test('signature covers building fields and context key; building stage swaps model', () => {
    const i = map.tiles.findIndex((q: any) => q.building && q.building.type === 'industry');
    const x = i % map.width, y = Math.floor(i / map.width), cx = Math.floor(x / 16), cy = Math.floor(y / 16);
    const a = objectSignature(map, cx, cy, ctx);
    expect(objectSignature(map, cx, cy, { ...ctx, season: 'winter', key: 2 })).not.toBe(a);
    map.tiles[i].building.stage = 1; expect(objectSignature(map, cx, cy, ctx)).not.toBe(a); delete map.tiles[i].building.stage;
    expect(objectSignature(map, cx, cy, ctx)).toBe(a);
  });
  test('city building under construction -> scaffold model; complete -> style model', () => {
    const W = map.width, tiles = map.tiles.slice(); const m2 = { width: W, height: map.height, tiles };
    const idx = 20 * W + 20; tiles[idx] = { ...tiles[idx], building: { type: 'city', anchor: true, buildingId: 'cottage', stage: 1, originX: 20, originY: 20 } };
    expect(Object.keys(buildObjectChunk(m2 as any, hs, 1, 1, ctx))).toContain('scaf1');
    (tiles[idx] as any).building = { ...(tiles[idx] as any).building, stage: 3 };
    expect(Object.keys(buildObjectChunk(m2 as any, hs, 1, 1, ctx)).some((k) => k.startsWith('house_') || k.startsWith('cb_'))).toBe(true);
  });
  test('deposits hidden until era reached', () => {
    const W = map.width, tiles = map.tiles.slice(); const m2 = { width: W, height: map.height, tiles };
    const idx = 20 * W + 20; tiles[idx] = { ...tiles[idx], building: null, road: 0, rail: 0, terrain: 'grass', trees: 0, object: undefined, field: undefined, deposit: { type: 'uranium' } } as any;
    const has = (c: any) => Object.keys(buildObjectChunk(m2 as any, hs, 1, 1, c)).includes('dep_rock');
    expect(has({ ...ctx, eraIndex: 0 })).toBe(false);
    expect(has({ ...ctx, eraIndex: null })).toBe(true);
  });
});

describe('gpu model parts (per-part colours + lit windows)', () => {
  test('every model carries per-vertex tint weight + emissive weight arrays (0/1) of the right length', () => {
    for (const id of MODEL_IDS) {
      const m = getModel(id);
      expect(m.tw && m.tw.length).toBe(m.vertexCount);
      expect(m.em && m.em.length).toBe(m.vertexCount);
      for (let i = 0; i < m.vertexCount; i++) { expect(m.tw![i] === 0 || m.tw![i] === 1).toBe(true); expect(m.em![i] === 0 || m.em![i] === 1).toBe(true); }
    }
  });
  test('houses/city blocks: tinted body + untinted roof/trim part, windows lit; trees fully tinted', () => {
    for (const id of MODEL_IDS.filter((i) => i.startsWith('house_'))) {
      const m = getModel(id); let t = 0, f = 0, e = 0;
      for (let i = 0; i < m.vertexCount; i++) { if (m.tw![i]) t++; else f++; if (m.em![i]) e++; }
      expect(t).toBeGreaterThan(0); expect(f).toBeGreaterThan(0); expect(e).toBeGreaterThan(0);
      expect((t + f) / 3).toBeLessThan(300);
    }
    for (const id of MODEL_IDS.filter((i) => i.startsWith('tree_'))) expect(getModel(id).tw!.every((v) => v === 1)).toBe(true);
  });
});
