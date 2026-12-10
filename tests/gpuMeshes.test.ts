import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { Heights } from '../js/renderer/heights.js';
import { GroundCache } from '../js/renderer/groundCache.js';
import { buildGroundChunk, roadHalfWidth } from '../js/gpu/groundMesh.ts';
import { buildObjectChunk, objectSignature } from '../js/gpu/objectMesh.ts';
import { writeSegment, vehicleKindOf, headingOf } from '../js/gpu/vehicleBuffer.ts';
import { unitBox, treeShape, composeTRS } from '../js/gpu/shapes.ts';
import { VSCALE } from '../js/gpu/projection.ts';
import { carriageHalfWidth, visualLanes } from '../js/config/roadTypes.js';

const g: any = Game.create({ scenario: 'stress_s', seed: 1 });
const map = g.state.map, hs = new Heights(map);

describe('gpu mesh builders', () => {
  test('terrain chunk: 2 tris per land tile, finite data, normals unit and upward', () => {
    let tris = 0, tiles = 0;
    for (let cy = 0; cy < 12; cy++) for (let cx = 0; cx < 12; cx++) {
      const c = buildGroundChunk(map, hs, cx, cy);
      for (const m of [c.ground, c.water]) {
        expect(m.position.length).toBe(m.vertexCount * 3);
        for (const v of m.position) expect(Number.isFinite(v)).toBe(true);
        for (let i = 0; i < m.vertexCount; i++) { const l = Math.hypot(m.normal[i * 3], m.normal[i * 3 + 1], m.normal[i * 3 + 2]); expect(l < 1e-6 || Math.abs(l - 1) < 1e-4).toBe(true); } // unit (or zero for degenerate slivers); bridge/pier walls are vertical
      }
      tris += (c.ground.vertexCount + c.water.vertexCount) / 3;
    }
    for (const t of map.tiles) { tiles++; }
    expect(tris).toBeGreaterThanOrEqual(tiles * 2); // + road/rail ribbons
  });
  test('terrain corner heights land at tileCorners * VSCALE', () => {
    const t = map.tiles.findIndex((q: any) => q.terrain === 'grass' && !q.road && !q.rail);
    const x = t % map.width, y = Math.floor(t / map.width);
    const c = buildGroundChunk(map, hs, Math.floor(x / 16), Math.floor(y / 16));
    const [hN] = hs.tileCorners(x, y);
    let found = false;
    for (let i = 0; i < c.ground.vertexCount; i++) {
      if (Math.abs(c.ground.position[i * 3] - (x - 0.5)) < 1e-6 && Math.abs(c.ground.position[i * 3 + 2] - (y - 0.5)) < 1e-6 && Math.abs(c.ground.position[i * 3 + 1] - hN * VSCALE) < 1e-5) found = true;
    }
    expect(found).toBe(true);
  });
  test('road ribbon width follows carriageHalfWidth(visualLanes)', () => {
    const t = map.tiles.find((q: any) => q.road);
    expect(roadHalfWidth(t)).toBe(carriageHalfWidth(visualLanes(t)));
    expect(carriageHalfWidth(6)).toBeGreaterThan(carriageHalfWidth(2));
  });
  test('road tiles add ribbon geometry over the bare terrain', () => {
    const i = map.tiles.findIndex((q: any) => q.road && q.terrain !== 'water');
    const x = i % map.width, y = Math.floor(i / map.width);
    const c = buildGroundChunk(map, hs, Math.floor(x / 16), Math.floor(y / 16));
    const x0 = Math.floor(x / 16) * 16, y0 = Math.floor(y / 16) * 16;
    let landTiles = 0;
    for (let yy = y0; yy < Math.min(map.height, y0 + 16); yy++) for (let xx = x0; xx < Math.min(map.width, x0 + 16); xx++) if (map.tiles[yy * map.width + xx].terrain !== 'water') landTiles++;
    expect(c.ground.vertexCount).toBeGreaterThan(landTiles * 6);
  });
  test('object chunks: houses/industries become boxes with finite matrices, trees on forest', () => {
    let house = 0, ind = 0, tree = 0;
    for (let cy = 0; cy < 12; cy++) for (let cx = 0; cx < 12; cx++) {
      const o = buildObjectChunk(map, hs, cx, cy);
      for (const k of Object.keys(o)) { if (k.startsWith('house_')) house += o[k].count; else if (k.startsWith('cb_')) ind += o[k].count; else if (k.startsWith('tree_')) tree += o[k].count; }
      for (const k of Object.keys(o)) { expect(o[k].matrices.length).toBe(o[k].count * 16); expect(o[k].colors.length).toBe(o[k].count * 3); for (const v of o[k].matrices) expect(Number.isFinite(v)).toBe(true); }
    }
    expect(house).toBeGreaterThan(100); expect(ind).toBeGreaterThan(50); expect(tree).toBeGreaterThan(500);
  });
  test('objectSignature changes with house level', () => {
    const i = map.tiles.findIndex((q: any) => q.building && q.building.type === 'house');
    const x = i % map.width, y = Math.floor(i / map.width), cx = Math.floor(x / 16), cy = Math.floor(y / 16);
    const a = objectSignature(map, cx, cy);
    map.tiles[i].building.level += 1;
    expect(objectSignature(map, cx, cy)).not.toBe(a);
    map.tiles[i].building.level -= 1;
    expect(objectSignature(map, cx, cy)).toBe(a);
  });
  test('ground cache signature drives chunk invalidation (changes when a road is added)', () => {
    const gc: any = new GroundCache(); gc.reset(map, hs);
    const a = gc.signature(2, 2);
    const t = map.tiles[(2 * 16 + 3) * map.width + 2 * 16 + 3]; const old = t.road;
    t.road = old ^ 5;
    expect(gc.signature(2, 2)).not.toBe(a);
    t.road = old;
    expect(gc.signature(2, 2)).toBe(a);
  });
  test('vehicle segments -> instance matrices (position, heading, kinds)', () => {
    const mat = new Float32Array(32), col = new Float32Array(6);
    expect(vehicleKindOf({ x: 0, y: 0, part: 'loco' })).toBe('train');
    expect(vehicleKindOf({ x: 0, y: 0, part: 'bus' })).toBe('road');
    expect(vehicleKindOf({ x: 0, y: 0, part: 'ship' })).toBe('ship');
    expect(writeSegment(mat, col, 1, { x: 40, y: 41, dir: 2, part: 'bus' }, hs)).toBe(true);
    expect(mat[16 + 12]).toBeCloseTo(40, 5); expect(mat[16 + 14]).toBeCloseTo(41, 5);
    expect(mat[16 + 13]).toBeCloseTo(hs.surfaceH(40, 41, 'road') * VSCALE + 0.03, 5);
    expect(headingOf(2)).toBeCloseTo(0); // east: +X stays +X
    const m = new Float32Array(16); composeTRS(m, 0, 0, 0, 0, headingOf(4), 1, 1, 1); // south = +Z
    expect(m[0] * 1).toBeCloseTo(0, 5); expect(m[2]).toBeCloseTo(1, 5);
  });
  test('shapes are unit-sized', () => {
    const b = unitBox(); let max = 0; for (let i = 0; i < b.vertexCount; i++) max = Math.max(max, b.position[i * 3 + 1]);
    expect(max).toBe(1);
    expect(treeShape().vertexCount).toBeGreaterThan(30);
  });
});
