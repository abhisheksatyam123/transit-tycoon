import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { Heights } from '../js/renderer/heights.js';
import { makeObjCtx } from '../js/gpu/models/ctxFromState.ts';
import { buildChunkData, makeRequest, runRequest } from '../js/gpu/worker/buildChunk.ts';
import { getWorldStyle } from '../js/gpu/world/terrainRules.ts';

const g: any = Game.create({ scenario: 'stress_s', seed: 1 });
const map = g.state.map, hs = new Heights(map);
const same = (a: any, b: any): boolean => {
  if (ArrayBuffer.isView(a)) return ArrayBuffer.isView(b) && a.length === b.length && a.every((v: number, i: number) => v === (b as any)[i]);
  if (a && typeof a === 'object') return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => same(a[k], b[k]));
  return a === b;
};

describe('worker chunk builds', () => {
  test('window request (structured-cloned) reproduces the full-map build exactly', () => {
    const ctx = makeObjCtx(g.state);
    let n = 0;
    for (let cy = 0; cy < Math.ceil(map.height / 16); cy += 2) for (let cx = 0; cx < Math.ceil(map.width / 16); cx += 2) {
      const want = buildChunkData(map, hs, cx, cy, ctx);
      const req = structuredClone(makeRequest(1, map, hs, cx, cy, getWorldStyle(), ctx));
      const got = runRequest(req);
      expect(same(got, want)).toBe(true);
      n++;
    }
    expect(n).toBeGreaterThan(20);
  });
});
