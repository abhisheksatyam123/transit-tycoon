import { describe, test, expect } from 'bun:test';
import { MeshBuilder } from '../js/gpu/meshBuilder.ts';
import { addTransport } from '../js/gpu/transportMesh.ts';
import { extractChunkNet, netSignature } from '../js/gpu/transport/netData.ts';
import { collectLamps, fillLamps, sameLamps } from '../js/gpu/transport/lampData.ts';
import { getNet, invalidateNet } from '../js/renderer/net/index.js';
import { carriageHalfWidth } from '../js/config/roadTypes.js';

const N = 24;
function world(f: (x: number, y: number) => any) {
  const tiles: any[] = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) tiles.push({ terrain: 'grass', height: 0, rail: 0, road: 0, ...f(x, y) });
  const map = { width: N, height: N, tiles };
  const hs: any = { map, tileCorners: () => [0, 0, 0, 0], centerH: () => 0, surfaceH: () => 0 };
  return { map, hs };
}
/** 4-connected staircase along the diagonal from (3,3): bits per tile from the path */
function stair(len: number, key: 'road' | 'rail') {
  const path: number[][] = [[3, 3]];
  for (let i = 0; i < len; i++) { const [x, y] = path[path.length - 1]; path.push(i % 2 === 0 ? [x + 1, y] : [x, y + 1]); }
  const bits = new Map<number, number>();
  const BIT: Record<string, number> = { '0,-1': 1, '1,0': 2, '0,1': 4, '-1,0': 8 };
  path.forEach(([x, y], i) => {
    let m = 0;
    if (i > 0) m |= BIT[(path[i - 1][0] - x) + ',' + (path[i - 1][1] - y)];
    if (i < path.length - 1) m |= BIT[(path[i + 1][0] - x) + ',' + (path[i + 1][1] - y)];
    bits.set(y * N + x, m);
  });
  const w = world((x, y) => (bits.has(y * N + x) ? { [key]: bits.get(y * N + x), roadSurface: 'asphalt', roadLanes: 2 } : {}));
  return { ...w, path };
}
function buildAll(w: any, net: any) {
  const mb = new MeshBuilder();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const t = w.map.tiles[y * N + x]; if (t.road || t.rail || net.road.spans.has(y * N + x) || net.rail.spans.has(y * N + x)) addTransport(mb, w.hs, t, x, y, net, N); }
  return mb.finish();
}
const distToPoly = (px: number, py: number, P: Float32Array): number => {
  let best = 1e9;
  for (let k = 0; k + 1 < P.length / 2; k++) {
    const ax = P[2 * k], ay = P[2 * k + 1], bx = P[2 * k + 2], by = P[2 * k + 3], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    best = Math.min(best, Math.hypot(px - ax - dx * t, py - ay - dy * t));
  }
  return best;
};
function covered(m: any, x: number, z: number): boolean {
  for (let i = 0; i + 2 < m.vertexCount; i += 3) {
    const a = [m.position[i * 3], m.position[i * 3 + 2]], b = [m.position[i * 3 + 3], m.position[i * 3 + 5]], c = [m.position[i * 3 + 6], m.position[i * 3 + 8]];
    const d = (p: number[], q: number[]) => (x - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (z - q[1]);
    const d1 = d(a, b), d2 = d(b, c), d3 = d(c, a);
    if (!((d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9) && (d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9))) return true;
  }
  return false;
}

describe('gpu net ribbons (smooth multi-tile curves / diagonals)', () => {
  test('diagonal road ribbon follows the canvas net centreline and covers it', () => {
    const w = stair(14, 'road');
    invalidateNet(w.map);
    const net = extractChunkNet(w.map as any, 0, 0), raw = getNet(w.map as any, 'road') as any;
    expect(raw.edges.length).toBe(1);
    const e = raw.edges[0], P: Float32Array = e.pts;
    const m = buildAll(w, net);
    expect(net.road.cov.size).toBeGreaterThan(8);
    const hw = carriageHalfWidth(2);
    // every vertex within the widest band (sidewalk-free asphalt: hw) of the centreline, or part of a node tile piece (end tiles)
    let far = 0, interior = 0;
    for (let i = 0; i < m.vertexCount; i++) {
      const x = m.position[i * 3], z = m.position[i * 3 + 2], tx = Math.round(x), ty = Math.round(z);
      if (!net.road.cov.has(ty * N + tx)) continue;
      interior++;
      if (distToPoly(x, z, P) > hw + 0.05) far++;
    }
    expect(interior).toBeGreaterThan(100);
    expect(far).toBe(0);
    // centreline samples (away from the node ends) are covered by ribbon triangles
    for (let k = 3; k < P.length / 2 - 3; k++) expect(covered(m, P[2 * k], P[2 * k + 1])).toBe(true);
    // the net path is not the per-tile staircase: some centreline points are off the tile axes
    let off = 0; for (let k = 0; k < P.length / 2; k++) if (Math.abs(P[2 * k] - Math.round(P[2 * k])) > 0.15 && Math.abs(P[2 * k + 1] - Math.round(P[2 * k + 1])) > 0.15) off++;
    expect(off).toBeGreaterThan(0);
  });
  test('diagonal rail: ballast follows the centreline, sleepers lie across it', () => {
    const w = stair(14, 'rail');
    invalidateNet(w.map);
    const net = extractChunkNet(w.map as any, 0, 0), P: Float32Array = (getNet(w.map as any, 'rail') as any).edges[0].pts;
    const m = buildAll(w, net);
    let far = 0;
    for (let i = 0; i < m.vertexCount; i++) {
      const x = m.position[i * 3], z = m.position[i * 3 + 2];
      if (!net.rail.cov.has(Math.round(z) * N + Math.round(x))) continue;
      if (distToPoly(x, z, P) > 0.17 * Math.SQRT2 + 0.05) far++; // sleeper corners may sit slightly outside the ballast width
    }
    expect(far).toBe(0);
    for (let k = 3; k < P.length / 2 - 3; k++) expect(covered(m, P[2 * k], P[2 * k + 1])).toBe(true);
  });
  test('without net data the per-tile builders are used (same call, no throw)', () => {
    const w = stair(6, 'road');
    const mb = new MeshBuilder();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const t = w.map.tiles[y * N + x]; if (t.road) addTransport(mb, w.hs, t, x, y); }
    expect(mb.finish().vertexCount).toBeGreaterThan(0);
  });
  test('net signature changes when the centreline is re-fitted (extending the line)', () => {
    const a = stair(8, 'road'), b = stair(10, 'road');
    invalidateNet(a.map); invalidateNet(b.map);
    expect(netSignature(a.map as any, 0, 0)).not.toBe(netSignature(b.map as any, 0, 0));
  });
});

describe('gpu live signal lamps', () => {
  const mk = () => { const w = world((x, y) => (y === 5 && x >= 2 && x <= 12 ? { rail: 10, ...(x % 3 === 0 ? { signal: { type: 'block', dir: 2 } } : {}) } : {})); return w; };
  test('lamps are collected per chunk, one per signal tile', () => {
    const w = mk(), l = collectLamps(w.map as any, w.hs, 0, 0);
    expect(l.length).toBe(w.map.tiles.filter((t: any) => t.signal).length);
    expect(sameLamps(l, collectLamps(w.map as any, w.hs, 0, 0))).toBe(true);
  });
  test('aspect changes update only the lamp buffers (hash + colours), never the chunk mesh', () => {
    const w = mk(), net = extractChunkNet(w.map as any, 0, 0);
    const before = buildAll(w, net);
    const lamps = collectLamps(w.map as any, w.hs, 0, 0), mat = new Float32Array(lamps.length * 16), col = new Float32Array(lamps.length * 3);
    const hGreen = fillLamps(lamps, () => 'green', mat, col), g0 = Array.from(col), m0 = Array.from(mat);
    const hRed = fillLamps(lamps, (x) => (x === 3 ? 'red' : 'green'), mat, col);
    expect(hRed).not.toBe(hGreen);
    expect(Array.from(col)).not.toEqual(g0);
    expect(Array.from(mat)).toEqual(m0); // positions unchanged
    // flip the sim-side aspect: the static chunk mesh is identical (the aspect is not baked)
    for (const t of w.map.tiles as any[]) if (t.signal) t.signal = { ...t.signal, aspect: 'red' };
    const after = buildAll(w, extractChunkNet(w.map as any, 0, 0));
    expect(after.vertexCount).toBe(before.vertexCount);
    expect(Array.from(after.color)).toEqual(Array.from(before.color));
  });
});

describe('gpu chunk build wiring', () => {
  test('buildGroundChunk draws signal posts, smooth rail net and bridge decks (addTransport is in the chunk path)', async () => {
    const { Game } = await import('../js/simulation/game.js');
    const { Heights } = await import('../js/renderer/heights.js');
    const { buildChunkData } = await import('../js/gpu/worker/buildChunk.ts');
    const g = Game.create({ seed: 5, width: 64, height: 64 });
    const map = g.state.map, hs = new Heights(map);
    const flat = (t: any) => t.terrain !== 'water' && !t.building && !t.road && !t.rail;
    let row = -1;
    for (let y = 2; y < 60 && row < 0; y++) { let ok = true; for (let x = 20; x < 34 && ok; x++) ok = flat(map.tiles[y * 64 + x]); if (ok) row = y; }
    expect(row).toBeGreaterThan(0);
    const cx = Math.floor(26 / 16), cy = Math.floor(row / 16);
    const a = buildChunkData(map as any, hs, cx, cy, null);
    const path = []; for (let x = 20; x < 34; x++) path.push({ x, y: row });
    expect(g.buildRailPath(path, {}).ok).toBe(true);
    const b = buildChunkData(map as any, hs, cx, cy, null);
    expect(g.buildSignalRun(path, { spacing: 3 }).ok).toBe(true);
    const c = buildChunkData(map as any, hs, cx, cy, null);
    expect(b.ground.vertexCount).toBeGreaterThan(a.ground.vertexCount);
    expect(c.ground.vertexCount).toBeGreaterThan(b.ground.vertexCount); // posts are in the chunk mesh, lamps are not
  });
});
