import { describe, test, expect } from 'bun:test';
import { MeshBuilder } from '../js/gpu/meshBuilder.ts';
import { addTransport } from '../js/gpu/transportMesh.ts';
import { VSCALE } from '../js/gpu/projection.ts';
import { bridgeFamily, bridgeSpan } from '../js/gpu/transport/bridge.ts';

function world(w: number, h: number, f: (x: number, y: number) => any) {
  const tiles: any[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) tiles.push({ terrain: 'grass', height: 0, rail: 0, road: 0, ...f(x, y) });
  const map = { width: w, height: h, tiles };
  const hs: any = { map, tileCorners: () => [0, 0, 0, 0], centerH: () => 0, surfaceH(fx: number, fy: number, layer?: string) {
    const x = Math.floor(fx + 0.5), y = Math.floor(fy + 0.5), t = tiles[y * w + x];
    if (t && t.bridgeDeck !== undefined && !(t.overBridge && layer && t.overBridge !== layer)) return t.bridgeDeck;
    return Math.max(0, fx + fy) * 0; } };
  return { map, hs };
}
function build(map: any, hs: any, x: number, y: number) {
  const mb = new MeshBuilder(); addTransport(mb, hs, map.tiles[y * map.width + x], x, y); return mb.finish();
}
const finite = (m: any) => { for (const v of m.position) if (!Number.isFinite(v)) return false; return true; };

describe('gpu transport', () => {
  test('straight asphalt road: markings add geometry, finite, nothing on dirt', () => {
    const a = world(3, 3, (x, y) => (y === 1 ? { road: 10, roadSurface: 'asphalt', roadLanes: 2 } : {}));
    const d = world(3, 3, (x, y) => (y === 1 ? { road: 10, roadSurface: 'dirt', roadLanes: 2 } : {}));
    const ma = build(a.map, a.hs, 1, 1), md = build(d.map, d.hs, 1, 1);
    expect(finite(ma)).toBe(true);
    expect(ma.vertexCount).toBeGreaterThan(md.vertexCount);
  });
  test('town junction has sidewalks and zebra (more geometry than a plain junction)', () => {
    const mk = (owner?: string) => world(3, 3, (x, y) => (x === 1 || y === 1 ? { road: x === 1 && y === 1 ? 15 : x === 1 ? 5 : 10, roadSurface: 'asphalt', roadLanes: 2, owner } : {}));
    const a = mk('town'), b = mk();
    expect(build(a.map, a.hs, 1, 1).vertexCount).toBeGreaterThan(build(b.map, b.hs, 1, 1).vertexCount);
  });
  test('corner road is an arc: no vertex outside the tile', () => {
    const a = world(3, 3, () => ({ road: 3, roadLanes: 2 }));
    const m = build(a.map, a.hs, 1, 1);
    for (let i = 0; i < m.vertexCount; i++) { expect(Math.abs(m.position[i * 3] - 1)).toBeLessThan(0.54); expect(Math.abs(m.position[i * 3 + 2] - 1)).toBeLessThan(0.54); }
  });
  test('road on a sloped tile follows both triangles (heights match surfaceH within lift)', () => {
    const w = world(3, 3, () => ({ road: 5, roadLanes: 2 }));
    w.hs.surfaceH = (fx: number, fy: number) => 2 + (fx - 1) * 3 + (fy - 1) * 1; // planar
    const m = build(w.map, w.hs, 1, 1);
    for (let i = 0; i < m.vertexCount; i++) {
      const y = m.position[i * 3 + 1], exp = (2 + (m.position[i * 3] - 1) * 3 + (m.position[i * 3 + 2] - 1)) * VSCALE;
      expect(Math.abs(y - exp)).toBeLessThan(0.1);
    }
  });
  test('rail: sleepers + rails; corner stays inside tile; signal/catenary add posts', () => {
    const base = world(3, 3, () => ({ rail: 5 })), sig = world(3, 3, () => ({ rail: 5, signal: 1, elec: true }));
    const a = build(base.map, base.hs, 1, 1), b = build(sig.map, sig.hs, 1, 1);
    expect(b.vertexCount).toBeGreaterThan(a.vertexCount);
    const c = world(3, 3, () => ({ rail: 6 })), m = build(c.map, c.hs, 1, 1);
    expect(m.vertexCount).toBeGreaterThan(30);
    for (let i = 0; i < m.vertexCount; i++) expect(Math.abs(m.position[i * 3] - 1)).toBeLessThan(0.56);
  });
  test('level crossing adds barriers; grade separation lifts the road', () => {
    const a = world(3, 3, () => ({ rail: 5, road: 10 })), g = world(3, 3, () => ({ rail: 5, road: 10, gradeSep: 1 }));
    const r = world(3, 3, () => ({ rail: 5 }));
    expect(build(a.map, a.hs, 1, 1).vertexCount).toBeGreaterThan(build(r.map, r.hs, 1, 1).vertexCount);
    const m = build(g.map, g.hs, 1, 1);
    expect(Math.max(...Array.from({ length: m.vertexCount }, (_, i) => m.position[i * 3 + 1]))).toBeGreaterThan(0.1);
  });
  test('bridge: deck at bridgeDeck height with piers down to ground, per family', () => {
    for (const type of ['wooden', 'concrete_arch', 'steel_girder', 'suspension_steel', 'tubular']) {
      const w = world(7, 3, (x, y) => (y === 1 && x >= 1 && x <= 5 ? { terrain: 'water', road: 10, bridgeDeck: 6, bridgeType: type } : {}));
      const m = build(w.map, w.hs, 3, 1);
      expect(finite(m)).toBe(true);
      let lo = 1e9, hi = -1e9;
      for (let i = 0; i < m.vertexCount; i++) { lo = Math.min(lo, m.position[i * 3 + 1]); hi = Math.max(hi, m.position[i * 3 + 1]); }
      expect(hi).toBeGreaterThanOrEqual(6 * VSCALE - 1e-3);
      if (['timber', 'concrete'].includes(bridgeFamily(type))) expect(lo).toBeLessThan(0.01); // pier reaches the ground/water at k=0 or by family spacing
      expect(bridgeSpan(w.map, 3, 1, 1, 0)).toEqual({ index: 2, count: 5 });
    }
  });
  test('tunnel interior draws nothing; portal draws a headwall', () => {
    const w = world(4, 3, (x, y) => (y === 1 && x === 1 ? { rail: 10, tunnelPortal: 1 } : y === 1 && x >= 2 ? { rail: 10, tunnel: 1 } : {}));
    expect(build(w.map, w.hs, 2, 1).vertexCount).toBe(0);
    const p = build(w.map, w.hs, 1, 1);
    expect(Math.max(...Array.from({ length: p.vertexCount }, (_, i) => p.position[i * 3 + 1]))).toBeGreaterThan(0.2);
  });
  test('aqueduct deck draws slab at level', () => {
    const w = world(3, 3, (x, y) => (x === 1 && y === 1 ? { aqueduct: { role: 'deck', level: 4, dir: 2 } } : {}));
    const m = build(w.map, w.hs, 1, 1);
    expect(m.vertexCount).toBeGreaterThan(0);
    expect(Math.max(...Array.from({ length: m.vertexCount }, (_, i) => m.position[i * 3 + 1]))).toBeCloseTo(4 * VSCALE, 3);
  });
  test('one-way arrows and tram rails add geometry', () => {
    const a = world(3, 3, () => ({ road: 5, roadLanes: 2 })), b = world(3, 3, () => ({ road: 5, roadLanes: 2, oneWay: 1, tram: 5 }));
    expect(build(b.map, b.hs, 1, 1).vertexCount).toBeGreaterThan(build(a.map, a.hs, 1, 1).vertexCount);
  });
});
