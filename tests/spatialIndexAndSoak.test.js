/**
 * Wave 3 Track D tests:
 *  1. 16x16 Chunk Spatial Index (`js/simulation/spatialIndex.js`) — correctness, dedup,
 *     multi-tile chunk boundaries, ascending-ID determinism, and 2,000+ building 512x512 perf.
 *  2. Heating & Waste Diagnostics (`js/simulation/diagChecksRepublic.js`) — `republic-heating-cold`,
 *     `republic-waste-overflow`, and Classic Mode 100% no-op.
 *  3. 180-Day Realistic Republic Determinism & Soak Test (`Game.create({ seed: 23, settings: REALISTIC_REPUBLIC_SETTINGS })`).
 */
import { describe, test, expect } from 'bun:test';
import {
  CHUNK_SIZE,
  createSpatialIndex,
  insertEntity,
  removeEntity,
  queryRect,
  queryRadius,
  rebuildBuildingIndex,
} from '../js/simulation/spatialIndex.js';
import { checkRepublicBottlenecks } from '../js/simulation/diagChecksRepublic.js';
import { runDiagnostics } from '../js/simulation/diagnostics.js';
import { Game } from '../js/simulation/game.js';
import { REALISTIC_REPUBLIC_SETTINGS } from '../js/simulation/settings.js';
import { flatGame } from './helpers.js';

function bruteForceRadius(buildings, cx, cy, radius) {
  const r2 = radius * radius;
  const out = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const x0 = b.originX;
    const y0 = b.originY;
    const x1 = x0 + b.w - 1;
    const y1 = y0 + b.h - 1;
    const nearX = cx < x0 ? x0 : (cx > x1 ? x1 : cx);
    const nearY = cy < y0 ? y0 : (cy > y1 ? y1 : cy);
    const dx = cx - nearX;
    const dy = cy - nearY;
    if (dx * dx + dy * dy <= r2) out.push(b.id);
  }
  out.sort((a, b) => a - b);
  return out;
}

describe('16x16 Chunk Spatial Index', () => {
  test('CHUNK_SIZE is 16 and handles multi-tile footprints across chunk boundaries with dedup & ascending ID order', () => {
    expect(CHUNK_SIZE).toBe(16);
    const idx = createSpatialIndex(128, 128);
    expect(idx.chunksX).toBe(8);
    expect(idx.chunksY).toBe(8);

    // Insert out of ID order, spanning chunk boundary at x=15..16, y=15..16
    expect(insertEntity(idx, 30, 14, 14, 4, 4)).toBe(true); // tiles [14..17] x [14..17] -> 4 chunks
    expect(insertEntity(idx, 5, 16, 16, 2, 2)).toBe(true);  // tiles [16..17] x [16..17]
    expect(insertEntity(idx, 12, 15, 15, 1, 1)).toBe(true); // tile (15, 15)
    expect(insertEntity(idx, 99, 64, 64, 3, 2)).toBe(true); // far away

    // Query across all 4 boundary chunks: deduplicated and sorted ascending
    expect(queryRect(idx, 14, 14, 18, 18)).toEqual([5, 12, 30]);
    // Reversed rect corners work identically
    expect(queryRect(idx, 18, 18, 14, 14)).toEqual([5, 12, 30]);
    // Single-tile query inside multi-tile footprint
    expect(queryRect(idx, 14, 14, 14, 14)).toEqual([30]);
    // Radius query around boundary
    expect(queryRadius(idx, 15, 15, 2)).toEqual([5, 12, 30]);
    expect(queryRadius(idx, 15, 15, 0)).toEqual([12, 30]);

    // Update existing entity by re-inserting at a new position
    expect(insertEntity(idx, 30, 100, 100, 2, 2)).toBe(true);
    expect(queryRect(idx, 14, 14, 18, 18)).toEqual([5, 12]);
    expect(queryRect(idx, 99, 99, 102, 102)).toEqual([30]);

    // Remove entity
    expect(removeEntity(idx, 12)).toBe(true);
    expect(removeEntity(idx, 12)).toBe(false);
    expect(queryRect(idx, 14, 14, 18, 18)).toEqual([5]);
  });

  test('rebuildBuildingIndex indexes originX/originY, x/y, and tiles footprints accurately', () => {
    const map = { width: 64, height: 64 };
    const buildings = [
      { id: 20, originX: 15, originY: 15, w: 3, h: 2 },
      { id: 3, x: 16, y: 16, w: 1, h: 1 },
      { id: 11, tiles: [{ x: 14, y: 16 }, { x: 15, y: 16 }, { x: 15, y: 17 }] },
    ];
    const idx = rebuildBuildingIndex(map, buildings);
    expect(queryRect(idx, 14, 15, 17, 17)).toEqual([3, 11, 20]);
    expect(queryRadius(idx, 16, 16, 1)).toEqual([3, 11, 20]);
  });

  test('queryRadius across 2,400 buildings on a 512x512 map runs in < 5ms for 100 queries and matches brute-force 100%', () => {
    const map = { width: 512, height: 512 };
    const buildings = [];
    // Deterministic LCG (zero Math.random)
    let rng = 123456789;
    const nextInt = (max) => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng % max;
    };

    const count = 2400;
    for (let i = 0; i < count; i++) {
      const w = 1 + nextInt(4);
      const h = 1 + nextInt(4);
      const originX = nextInt(512 - w);
      const originY = nextInt(512 - h);
      // Mix IDs out of spatial order
      const id = ((i * 7919) % count) + 1;
      buildings.push({ id, originX, originY, w, h });
    }

    const idx = rebuildBuildingIndex(map, buildings);
    expect(idx.entities.size).toBe(count);

    // Prepare 100 deterministic queries
    const queries = [];
    for (let i = 0; i < 100; i++) {
      queries.push({
        cx: nextInt(512),
        cy: nextInt(512),
        r: 8 + nextInt(17), // radius 8..24 tiles
      });
    }

    // 100% parity check against brute-force
    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      const actual = queryRadius(idx, q.cx, q.cy, q.r);
      const expected = bruteForceRadius(buildings, q.cx, q.cy, q.r);
      expect(actual).toEqual(expected);
    }

    // Warmup JIT briefly, then time 100 queries
    for (let i = 0; i < 10; i++) {
      const q = queries[i];
      queryRadius(idx, q.cx, q.cy, q.r);
    }

    const t0 = performance.now();
    let totalHits = 0;
    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      totalHits += queryRadius(idx, q.cx, q.cy, q.r).length;
    }
    const elapsedMs = performance.now() - t0;

    expect(totalHits).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(5);
  });
});

describe('Heating & Waste Diagnostics', () => {
  test('Classic Mode remains 100% no-op ([])', () => {
    const g = flatGame();
    expect(checkRepublicBottlenecks(g.state)).toEqual([]);
  });

  test('emits republic-heating-cold (warn/error) linking to an unheated residential building in winter', () => {
    const g = flatGame();
    const s = g.state;
    s.cityBuildings = [
      { id: 41, buildingId: 'steel_mill', originX: 10, originY: 10, stage: 3 },
      { id: 42, buildingId: 'midrise_apts', category: 'residential', originX: 18, originY: 22, stage: 3 },
    ];

    // Partial winter heating shortage -> warn
    s.citizenNeeds = { winter: true, heatingRatio: 0.6 };
    const snap1 = JSON.stringify(s);
    const issuesWarn = checkRepublicBottlenecks(s);
    expect(JSON.stringify(s)).toBe(snap1);

    const coldWarn = issuesWarn.find((i) => i.id.startsWith('republic-heating-cold'));
    expect(coldWarn).toBeDefined();
    expect(coldWarn.severity).toBe('warn');
    expect(coldWarn.category).toBe('republic');
    expect(coldWarn.buildingId).toBe(42);
    expect(coldWarn.x).toBe(18);
    expect(coldWarn.y).toBe(22);

    // Total winter heating failure (0%) -> error
    s.citizenNeeds = { winter: true, heatingRatio: 0 };
    const issuesErr = checkRepublicBottlenecks(s);
    const coldErr = issuesErr.find((i) => i.id.startsWith('republic-heating-cold'));
    expect(coldErr).toBeDefined();
    expect(coldErr.severity).toBe('error');
    expect(coldErr.buildingId).toBe(42);

    // Non-winter or full heating -> no issue
    s.citizenNeeds = { winter: false, heatingRatio: 0.5 };
    expect(checkRepublicBottlenecks(s).find((i) => i.id.startsWith('republic-heating-cold'))).toBeUndefined();
    s.citizenNeeds = { winter: true, heatingRatio: 1 };
    expect(checkRepublicBottlenecks(s).find((i) => i.id.startsWith('republic-heating-cold'))).toBeUndefined();
  });

  test('emits republic-waste-overflow (warn) on overflow flag or wasteRatio < 1', () => {
    const g = flatGame();
    const s = g.state;

    // Overflow flag triggers warn
    s.wasteNetwork = { overflow: true, wasteRatio: 1 };
    const snap = JSON.stringify(s);
    const byFlag = checkRepublicBottlenecks(s);
    expect(JSON.stringify(s)).toBe(snap);
    const w1 = byFlag.find((i) => i.id.startsWith('republic-waste-overflow'));
    expect(w1).toBeDefined();
    expect(w1.severity).toBe('warn');
    expect(w1.category).toBe('republic');

    // wasteRatio < 1 triggers warn even when overflow is false
    s.wasteNetwork = { overflow: false, wasteRatio: 0.72 };
    const byRatio = checkRepublicBottlenecks(s);
    const w2 = byRatio.find((i) => i.id.startsWith('republic-waste-overflow'));
    expect(w2).toBeDefined();
    expect(w2.severity).toBe('warn');

    // Healthy waste network -> no issue
    s.wasteNetwork = { overflow: false, wasteRatio: 1 };
    expect(checkRepublicBottlenecks(s).find((i) => i.id.startsWith('republic-waste-overflow'))).toBeUndefined();
  });
});

describe('180-Day Realistic Republic Determinism & Soak Test', () => {
  test('two Game.create({ seed: 23, settings: REALISTIC_REPUBLIC_SETTINGS }) runs stay crash-free, 0 error diagnostics, and byte-identical after 180 days', () => {
    const g1 = Game.create({ seed: 23, settings: REALISTIC_REPUBLIC_SETTINGS });
    const g2 = Game.create({ seed: 23, settings: REALISTIC_REPUBLIC_SETTINGS });

    g1.stepDays(180);
    g2.stepDays(180);

    const errs1 = runDiagnostics(g1).filter((i) => i.severity === 'error');
    const errs2 = runDiagnostics(g2).filter((i) => i.severity === 'error');
    expect(errs1).toEqual([]);
    expect(errs2).toEqual([]);

    const ser1 = g1.serialize();
    const ser2 = g2.serialize();
    expect(ser1.length).toBeGreaterThan(0);
    expect(ser1).toBe(ser2);
  });
});
