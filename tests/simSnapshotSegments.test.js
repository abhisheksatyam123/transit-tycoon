import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  SNAPSHOT_SEGMENT_STRIDE,
  SEGMENT_PART_TO_CODE,
  CODE_TO_SEGMENT_PART,
  packSegmentSnapshot,
  unpackSegmentSnapshot,
} from '../js/workers/simSnapshot.js';
import { createSimThreadHandler } from '../js/workers/simThreadWorker.js';
import { createSimThreadClient } from '../js/workers/simThreadClient.js';
import { applySnapshotToState, createWorkerSimBridge } from '../js/workers/workerSimBridge.js';

describe('simSnapshot render-segment zero-copy protocol', () => {
  test('exports consistent segment part code tables and packs/unpacks multi-modal vehicles', () => {
    expect(SNAPSHOT_SEGMENT_STRIDE).toBe(8);
    for (const [part, code] of Object.entries(SEGMENT_PART_TO_CODE)) {
      expect(CODE_TO_SEGMENT_PART[code]).toBe(part);
    }

    const g = Game.create({ scenario: 'stress_s' });
    for (let i = 0; i < 40; i++) g.step();

    let expectedSegments = 0;
    for (const v of g.state.vehicles) {
      expectedSegments += g.getVehicleSegments(v).length;
    }

    const { segments, segmentCount, transfer } = packSegmentSnapshot(g);
    expect(segments instanceof Float32Array).toBe(true);
    expect(segmentCount).toBeGreaterThan(100);
    expect(segmentCount).toBe(expectedSegments);
    expect(segments.length).toBe(segmentCount * SNAPSHOT_SEGMENT_STRIDE);
    expect(transfer.length).toBe(1);
    expect(transfer[0]).toBe(segments.buffer);

    const unpacked = unpackSegmentSnapshot(segments, segmentCount);
    expect(unpacked.length).toBe(segmentCount);
    const first = unpacked[0];
    expect(first.vid).toBeGreaterThan(0);
    expect(first.part).not.toBe('unknown');
    expect(Number.isFinite(first.x)).toBe(true);
    expect(Number.isFinite(first.y)).toBe(true);

    // Viewport culling reduces segment count to matching area
    const culled = packSegmentSnapshot(g, { x0: 0, x1: 20, y0: 0, y1: 20 });
    expect(culled.segmentCount).toBeLessThan(segmentCount);
  });

  test('simThreadWorker step(..., { includeSegments: true }) returns transferred segments buffer', () => {
    const handler = createSimThreadHandler();
    handler.handleMessage({ id: 1, type: 'init', payload: { scenario: 'stress_s' } });

    const res = handler.handleMessage({
      id: 2,
      type: 'step',
      payload: { ticks: 20, includeSegments: true },
    });
    expect(res.ok).toBe(true);
    expect(res.segments instanceof Float32Array).toBe(true);
    expect(res.segmentCount).toBeGreaterThan(100);
    expect(res.transfer).toContain(res.segments.buffer);
    expect(Number.isFinite(res.money)).toBe(true);
  });
});

describe('workerSimBridge non-blocking simulation sync', () => {
  test('syncs Game into worker client, advances ticks off-loop, and mirrors snapshot onto local Game state', async () => {
    const localGame = Game.create({ seed: 11, width: 48, height: 48, nationMode: true, frontier: true });
    const client = createSimThreadClient({ enabled: false });
    const bridge = createWorkerSimBridge({ client });

    await bridge.syncFromGame(localGame);
    expect(localGame.state.tick).toBe(0);

    await bridge.tick(0.25, 1, localGame, { includeSegments: true });
    expect(localGame.state.tick).toBe(10);
    const stats = bridge.getStats();
    expect(stats.totalTicks).toBe(10);
    expect(stats.latestSegments).not.toBeNull();

    // Direct applySnapshotToState sanity check
    const ok = applySnapshotToState(localGame.state, { hud: { tick: 42 }, vehicles: [] }, { money: 123456 });
    expect(ok).toBe(true);
    expect(localGame.state.tick).toBe(42);
    expect(localGame.state.company.money).toBe(123456);

    bridge.terminate();
  });
});
