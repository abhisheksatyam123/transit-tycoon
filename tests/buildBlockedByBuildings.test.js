/**
 * Road / rail / tram never go under landmarks, city buildings or the company HQ (task 2026-12-01-pushkin-diag-artifacts:
 * a diagonal road beside the Pushkin monument was laid under the neighbouring city buildings and drawn through them).
 */
import { test, expect, describe } from 'bun:test';
import { flatGame } from './helpers.js';
import { canAddBits, ERR } from '../js/simulation/trackRules.js';
import { diagPath } from '../js/simulation/shapes.js';

const BLOCKERS = [
  ['landmark', { type: 'landmark', id: 'r7d_pushkin' }, ERR.landmark],
  ['city building', { type: 'city', id: 7, kind: 'school' }, ERR.building],
  ['company HQ', { type: 'hq', owner: null, dx: 0, dy: 0 }, ERR.hq],
  ['unknown building type', { type: 'monument' }, ERR.building],
];

describe('track and road are refused on landmark / city / HQ tiles', () => {
  for (const [name, building, err] of BLOCKERS) {
    test(`${name}: canAddBits refuses road, rail and tram`, () => {
      const tile = { terrain: 'grass', road: 0, rail: 0, building: { ...building } };
      for (const layer of ['road', 'rail', 'tram']) expect(canAddBits(tile, layer, 5)).toBe(err);
    });

    test(`${name}: straight road and diagonal road path are refused and change nothing`, () => {
      const g = flatGame();
      g.tile(12, 20).building = { ...building };
      const cash = g.state.company.money;
      const line = g.buildRoad(10, 20, 14, 20);
      expect(line).toMatchObject({ ok: false, error: err });
      // a diagonal staircase whose corner steps onto the building tile
      const path = diagPath(11, 19, 13, 21);
      expect(path.some((p) => p.x === 12 && p.y === 20)).toBe(true);
      expect(g.buildRoadPath(path)).toMatchObject({ ok: false, error: err });
      expect(g.buildRoadPath(path, { dryRun: true, plan: true }).ok).toBe(false);
      expect(g.tile(12, 20).road | 0).toBe(0);
      expect(g.tile(11, 19).road | 0).toBe(0);
      expect(g.state.company.money).toBe(cash);
    });
  }

  test('a diagonal past the building (not onto it) still builds', () => {
    const g = flatGame();
    g.tile(14, 20).building = { type: 'landmark', id: 'x' };
    const res = g.buildRoadPath(diagPath(10, 16, 13, 19));
    expect(res.ok).toBe(true);
    expect(g.tile(14, 20).road | 0).toBe(0);
  });

  test('stations and depots keep their own rules (road stop on a road axis is allowed)', () => {
    const stop = { terrain: 'grass', road: 5, building: { type: 'station', kind: 'bus', axis: 'y' } };
    expect(canAddBits(stop, 'road', 5)).toBeNull();
    const depot = { terrain: 'grass', road: 1, building: { type: 'depot', kind: 'road', dir: 1 } };
    expect(canAddBits(depot, 'road', 1)).toBeNull();
    expect(canAddBits(depot, 'road', 2)).toBe(ERR.depot);
  });
});
