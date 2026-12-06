import { describe, it, expect } from 'bun:test';
import { countVehicles, BLOCKED_TICKS_THRESHOLD } from '../js/telemetry/vehicleStats.js';

describe('countVehicles', () => {
  it('counts empty list', () => {
    expect(countVehicles([])).toEqual({ total: 0, byKind: {}, byState: {}, blocked: 0 });
  });
  it('counts kinds, states, depot and blocked', () => {
    const vs = [
      { kind: 'road', state: 'running' },
      { kind: 'road', state: 'loading', blockedTicks: BLOCKED_TICKS_THRESHOLD },
      { kind: 'train', state: 'depot' },
      { kind: 'train', state: 'running', departPending: true, blockedTicks: 10 },
      { kind: 'ship', state: 'stopped' },
      { kind: 'aircraft', state: 'lost', blockedTicks: 100 },
    ];
    expect(countVehicles(vs)).toEqual({
      total: 6,
      byKind: { road: 2, train: 2, ship: 1, aircraft: 1 },
      byState: { running: 1, loading: 1, inDepot: 2, stopped: 1, lost: 1 },
      blocked: 2,
    });
  });
});
