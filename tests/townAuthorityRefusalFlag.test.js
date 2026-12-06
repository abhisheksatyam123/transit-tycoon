/**
 * Feature flag townAuthorityRefusal (js/config/features.js, shipped off; task 2026-12-01-authority-refusal-off):
 * while off the local authority never refuses (demolishing town roads / houses, building stations); on = old rule.
 * The test preload turns every flag on, so each test sets the flag it needs and restores it.
 */
import { test, expect, describe, beforeAll, afterEach } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import { DEFAULT_FEATURES, currentFeatures, setFeatures } from '../js/config/features.js';
import { refusalAt } from '../js/simulation/townAuthority.js';

let saved;
beforeAll(() => { saved = currentFeatures(); });
afterEach(() => setFeatures(saved));

/** A game, the town with houses, a town road tile inside its authority, rating far below every threshold. */
function hostileTown() {
  const g = Game.create({ seed: 1 });
  const m = g.state.map;
  g.state.company.money = 1e9;
  const town = g.state.towns.find((t) => t.houses && t.houses.length > 0);
  let road = null;
  for (let r = 1; r < 8 && !road; r++) for (let dy = -r; dy <= r && !road; dy++) for (let dx = -r; dx <= r && !road; dx++) {
    const x = town.x + dx, y = town.y + dy;
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) continue;
    const t = m.tiles[y * m.width + x];
    if (t.road && !t.building && t.owner === 'town' && !g.state.vehicles.some((v) => v.tx === x && v.ty === y)) road = { x, y };
  }
  town.companyRating = -1000;
  return { g, town, road };
}

describe('townAuthorityRefusal feature flag', () => {
  test('shipped default is off', () => {
    expect(DEFAULT_FEATURES.townAuthorityRefusal).toBe(false);
  });

  test('off: a town road is demolished even at rating -1000; refusalAt is null', () => {
    setFeatures({ townAuthorityRefusal: false });
    const { g, town, road } = hostileTown();
    expect(road).not.toBeNull();
    expect(refusalAt(g.state, town.x, town.y)).toBeNull();
    const res = g.demolish(road.x, road.y, road.x, road.y);
    expect(res.ok).toBe(true);
    expect(g.tile(road.x, road.y).road | 0).toBe(0);
  });

  test('on: the same demolition is refused by the local authority', () => {
    setFeatures({ townAuthorityRefusal: true });
    const { g, town, road } = hostileTown();
    expect(refusalAt(g.state, town.x, town.y)).toContain('local authority refuses');
    const res = g.demolish(road.x, road.y, road.x, road.y);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('local authority refuses');
    expect(g.tile(road.x, road.y).road | 0).not.toBe(0);
  });
});
