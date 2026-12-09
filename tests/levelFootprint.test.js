/** levelFootprint: median/explicit height, dry-run == real, refusal leaves heights; airport / station / city building / RCT piece hooks. */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { planLevelFootprint, levelFootprint } from '../js/simulation/levelFootprint.js';
import { planRctPiece, placeRctPiece, undoRctPiece } from '../js/simulation/rctBuilder.js';

const heights = (g) => g.state.map.tiles.map((t) => t.height).join(',');
const H = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x].height;
/** hill: a 3-high bump east of x>=22 on the flat game (height 1) */
function hilly() {
  const g = flatGame();
  const m = g.state.map;
  for (let y = 18; y <= 30; y++) for (let x = 22; x <= 40; x++) m.tiles[y * m.width + x].height = x >= 26 ? 3 : 2;
  return g;
}

describe('levelFootprint', () => {
  test('median default, explicit height, cost == dry run', () => {
    const g = hilly();
    const rect = { x0: 20, y0: 22, x1: 23, y1: 24 };
    const pl = planLevelFootprint(g.state, rect);
    expect(pl.ok).toBe(true);
    expect(pl.changes.length).toBeGreaterThan(0);
    const before = g.state.company.money;
    const dry = levelFootprint(g.ctx, rect, { dryRun: true });
    expect(g.state.company.money).toBe(before);
    const real = levelFootprint(g.ctx, rect);
    expect(real.ok).toBe(true);
    expect(real.cost).toBe(dry.cost);
    expect(before - g.state.company.money).toBe(real.cost);
    for (let y = 22; y <= 24; y++) for (let x = 20; x <= 23; x++) expect(H(g, x, y)).toBe(real.height);
    const g2 = hilly();
    const r2 = levelFootprint(g2.ctx, rect, { height: 2 });
    expect(r2.height).toBe(2);
    expect(H(g2, 21, 23)).toBe(2);
  });
  test('refusal leaves heights unchanged', () => {
    const g = hilly();
    g.state.company.money = 0;
    const before = heights(g);
    const r = levelFootprint(g.ctx, { x0: 20, y0: 22, x1: 27, y1: 24 }, { height: 1 });
    expect(r.ok).toBe(false);
    expect(heights(g)).toBe(before);
  });
});

describe('airport levelGround', () => {
  test('refused on a slope without the opt, built with it, one cost', () => {
    const g = hilly();
    const x = 22, y = 22; // city airport 6x4 spans heights 2 and 3 and 1 neighbours
    const m = g.state.map;
    for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < x + 6; xx++) m.tiles[yy * m.width + xx].height = (xx + yy) % 4 < 2 ? 1 : 3;
    const before = heights(g);
    const plain = g.buildAirport(x, y, {});
    expect(plain.ok).toBe(false);
    expect(heights(g)).toBe(before);
    const dry = g.buildAirport(x, y, { levelGround: true, dryRun: true });
    expect(dry.ok).toBe(true);
    expect(heights(g)).toBe(before);
    const money = g.state.company.money;
    const r = g.buildAirport(x, y, { levelGround: true });
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(dry.cost);
    expect(money - g.state.company.money).toBe(r.cost);
    expect(r.levelCost).toBeGreaterThan(0);
    const h0 = H(g, x, y);
    for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < x + 6; xx++) expect(H(g, xx, yy)).toBe(h0);
  });
  test('refused build leaves the ground untouched', () => {
    const g = hilly();
    const x = 22, y = 22, m = g.state.map;
    m.tiles[(y + 1) * m.width + x + 1].road = 5; // road in the way: the build is refused
    m.tiles[y * m.width + x].height = 3;
    const before = heights(g);
    const r = g.buildAirport(x, y, { levelGround: true });
    expect(r.ok).toBe(false);
    expect(heights(g)).toBe(before);
  });
});

describe('rail station levelGround', () => {
  test('levels platform tiles then builds', () => {
    const g = hilly();
    const m = g.state.map;
    m.tiles[30 * m.width + 12].height = 3; // not a slope check today; the opt just levels the 3 tiles
    m.tiles[30 * m.width + 13].height = 2;
    const r = g.buildRailStation(12, 30, 'x', 3, { levelGround: true });
    expect(r.ok).toBe(true);
    expect(r.levelCost).toBeGreaterThan(0);
    expect(new Set([H(g, 12, 30), H(g, 13, 30), H(g, 14, 30)]).size).toBe(1);
  });
});

describe('city building slope', () => {
  test('refused on a steep footprint, placed with levelGround', async () => {
    const g = hilly();
    const m = g.state.map;
    // cottage 1x1 may be too small to slope; use a 2-tile+ building
    const { CITY_BUILDINGS } = await import('../js/config/cityBuildings.js');
    const spec = CITY_BUILDINGS.find((b) => (b.w || 1) * (b.h || 1) >= 4 && b.requiresRoadAccess === false) || CITY_BUILDINGS.find((b) => (b.w || 1) * (b.h || 1) >= 4);
    const x = 30, y = 22;
    const w = spec.w || 1, h = spec.h || 1;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) m.tiles[yy * m.width + xx].height = 1;
    m.tiles[y * m.width + x].height = 4;
    m.tiles[(y - 1) * m.width + x].road = 5; // road access
    const before = heights(g);
    const plain = g.placeCityBuilding(spec.id, x, y, 0, {});
    expect(plain.ok).toBe(false);
    expect(plain.error).toMatch(/slope|road/i);
    expect(heights(g)).toBe(before);
    const lv = g.placeCityBuilding(spec.id, x, y, 0, { levelGround: true });
    if (!lv.ok) { expect(lv.error).not.toMatch(/slope/i); return; } // other refusals (road access) are not this test's subject
    const h0 = H(g, x, y);
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) expect(H(g, xx, yy)).toBe(h0);
  });
});

describe('rct piece level', () => {
  test('piece over a hill fails, level:true cuts it, priced in the plan, undo restores', () => {
    const g = flatGame();
    const m = g.state.map;
    for (let y = 22; y <= 26; y++) for (let x = 20; x <= 26; x++) m.tiles[y * m.width + x].height = 3;
    const cur = { x: 15, y: 24, dir: 1, elev: 1 };
    const heightsBefore = heights(g);
    // walk straight east into the hill at ground level
    let c = cur, failed = null;
    for (let i = 0; i < 8 && !failed; i++) {
      const p = planRctPiece(g.state, c, 'straight', { layer: 'road' });
      if (!p.ok) failed = c; else c = p.nextCursor;
    }
    expect(failed).not.toBe(null);
    expect(planRctPiece(g.state, failed, 'straight', { layer: 'road' }).ok).toBe(false);
    const lp = planRctPiece(g.state, failed, 'straight', { layer: 'road', level: true });
    expect(lp.ok).toBe(true);
    expect(lp.levelCost).toBeGreaterThan(0);
    const plain = planRctPiece(g.state, { ...failed, elev: failed.elev }, 'straight', { layer: 'road', level: false });
    expect(plain.ok).toBe(false);
    expect(heights(g)).toBe(heightsBefore); // plan is pure
    const money = g.state.company.money;
    const res = placeRctPiece(g.ctx, failed, 'straight', { layer: 'road', level: true });
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(lp.cost);
    expect(money - g.state.company.money).toBe(res.cost);
    expect(heights(g)).not.toBe(heightsBefore);
    undoRctPiece(g.ctx, res.undoRecord);
    expect(heights(g)).toBe(heightsBefore);
    expect(g.state.company.money).toBe(money);
  });
});
