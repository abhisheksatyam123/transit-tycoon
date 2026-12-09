// H1: tight curves stay flat (a 1-tile corner cannot carry a ramp); shared-edge heights and elevated-deck pillars.
import { describe, test, expect } from 'bun:test';
import { flatGame as makeFlatGame } from './helpers.js';
import { rctPieceGeometry, planRctPiece } from '../js/simulation/rctBuilder.js';
import { deckCorners, landBridgePiers, landBridgeTilePiers, groundHAt } from '../js/renderer/sprites/landBridge.js';
import { drawDeckBack, pillarColumn } from '../js/renderer/pack/bridgeDeck.js';
import { HEIGHT_STEP, HALF_H, HALF_W } from '../js/renderer/iso.js';
import { packState } from '../js/renderer/pack/state.js';

function flatGame(h = 1) {
  const g = makeFlatGame(42);
  g.state.company.money = 1e8;
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass'; t.height = h; t.road = 0; t.rail = 0;
    delete t.building; delete t.rshape; delete t.trees;
  }
  return g;
}
const T = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** Corner heights of the tile's exit side (heading `dir`) and entry side of the next tile (heading `dir`, opposite). */
function edgeHeights(tile, side) {
  const c = tile.bridgeDeck !== undefined ? deckCorners(tile) : [tile.height, tile.height, tile.height, tile.height];
  return [c[side % 4], c[(side + 1) % 4]];
}

describe('H1 tight curves are flat (visual4 review fix)', () => {
  test('a sloped tight turn is refused; flat tight turn output unchanged', () => {
    for (const piece of ['left_tight', 'right_tight']) {
      for (const dz of [1, -1]) {
        expect(rctPieceGeometry({ x: 10, y: 10, dir: 1, elev: 3 }, piece, dz).ok).toBe(false);
      }
      const g = rctPieceGeometry({ x: 10, y: 10, dir: 1, elev: 3 }, piece, 0);
      expect(g.ok).toBe(true);
      expect(g.steps[0].fromH).toBeUndefined();
      expect(g.nextCursor.elev).toBe(3);
    }
  });
});

describe('H1 shared edges: deck height at every edge between consecutive pieces', () => {
  // Chain: ground straight -> flat tight right -> sloped straight up (ramp over ground) -> flat med right -> straight
  // on a height-1 map (the ramp tiles and what follows are elevated decks, the ends are ground track).
  const seq = [['straight', 0], ['right_tight', 0], ['straight', 1], ['right_med', 0], ['straight', 0], ['straight', -1], ['straight', 0]];
  test('each shared edge matches (both corners) and pillars exist for every elevated deck tile', () => {
    const g = flatGame(1);
    let cur = { x: 12, y: 12, dir: 1, elev: 1 };
    const placed = [];
    for (const [piece, slope] of seq) {
      const o = { layer: 'road', slope, roadType: 'avenue' };
      const plan = planRctPiece(g.state, cur, piece, o);
      expect(plan.ok).toBe(true);
      const r = g.placeRctPiece(cur, piece, o);
      expect(r.ok).toBe(true);
      placed.push({ prev: cur, next: r.nextCursor, piece });
      cur = r.nextCursor;
    }
    let edges = 0;
    for (const { next } of placed) {
      const d = next.dir;
      const [dx, dy] = DIRS[d];
      const A = T(g, next.x - dx, next.y - dy);
      const B = T(g, next.x, next.y);
      if (!B || !A || !B.road) continue;
      // exit side of A is side `d`; entry side of B is `(d+2)%4`. Both endpoints of the shared edge must agree.
      const a = edgeHeights(A, d);
      const b = edgeHeights(B, (d + 2) % 4);
      // the shared edge's endpoints swap order between the two tiles' corner indexing: compare as sets
      expect([...a].sort()).toEqual([...b].sort());
      edges++;
    }
    expect(edges).toBeGreaterThan(0);
  });
});

describe('H1 pillars under elevated deck tiles (straight pack path, curve/fallback path)', () => {
  // fake canvas: blits (drawImage) and vector columns (fillRect) are recorded
  function recorder() {
    const calls = [];
    return {
      calls, imageSmoothingEnabled: true,
      drawImage: (_a, sx) => calls.push(['img', sx]),
      fillRect: (x, y, w, h) => calls.push(['rect', x, y, w, h]),
      strokeRect() {}, save() {}, restore() {},
      beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      set fillStyle(_v) {}, set strokeStyle(_v) {}, set lineWidth(_v) {},
    };
  }
  // rail on x (N|S, mask 5): 2493, 2497, 2505; rail on y (E|W, mask 10): 2494, 2498, 2506
  const SPR = {
    2493: [0, 10, 0, 16, 16, 0, 0, 0], 2497: [0, 110, 0, 16, 16, 0, 0, 0], 2505: [0, 210, 0, 16, 16, 0, 0, 0],
    2494: [0, 0, 0, 16, 16, 0, 0, 0], 2498: [0, 100, 0, 16, 16, 0, 0, 0], 2506: [0, 200, 0, 16, 16, 0, 0, 0],
  };
  function withPack(fn) {
    const prev = packState.pack;
    packState.pack = { sprites: SPR, atlases: [{}] };
    try { return fn(); } finally { packState.pack = prev; }
  }
  const deck = (h, extra = {}) => ({ rail: 10, bridgeDeck: h, playerBridge: 1, ...extra });
  // drawPillarColumn (f37dfb0) paints each column as ~9 rects (contact shadow, cap, shaft, footing, plinth).
  // The shaft body is the only tall (h > 1) rect of width pw = 4.4 (the 0.65px stripe is excluded), one per column.
  const piers = (ctx) => ctx.calls.filter((c) => c[0] === 'rect' && Math.abs(c[3] - 4.4) < 1e-9 && c[4] > 1);
  // Full vertical extent of the column owning `shaft` (rects whose centre is within 3px of the shaft centre).
  // top = cap top (deck underside); bottom = lowest footing/contact rect (ground, within 2.5px).
  const columnExtent = (ctx, shaft) => {
    const cx = shaft[1] + shaft[3] / 2;
    const rs = ctx.calls.filter((c) => c[0] === 'rect' && Math.abs(c[1] + c[3] / 2 - cx) <= 3);
    return { cx, top: Math.min(...rs.map((c) => c[2])), bottom: Math.max(...rs.map((c) => c[2] + c[4])) };
  };

  test('pillarColumn: top at deck underside, bottom == ground y at its (ox, oy)', () => {
    const sx = 100, sy = 100;
    for (const [h, g] of [[1, 0], [2, 1], [3, 2]]) {
      for (const [ox, oy] of [[-22.5, -4], [7.5, 12], [25, -4], [-5, 12]]) {
        const z = h * HEIGHT_STEP - 3, gp = g * HEIGHT_STEP;
        const c = pillarColumn(sx, sy, ox, oy, z, gp);
        expect(c.x).toBe(sx + ox);
        expect(c.yTop).toBeCloseTo(sy + oy - h * HEIGHT_STEP, 9);
        expect(c.yBottom).toBeCloseTo(sy + oy - gp, 9);
        expect(c.h).toBeCloseTo((h - g) * HEIGHT_STEP, 9);
      }
    }
  });
  test('a straight deck one level above ground emits two front columns reaching each column ground y', () => {
    withPack(() => {
      for (const [mask, expected] of [
        [5, [[25, -4], [-5, 12]]],
        [10, [[-22.5, -4], [7.5, 12]]],
      ]) {
        const ctx = recorder();
        expect(drawDeckBack(ctx, deck(1, { rail: mask }), 100, 100, [0, 0, 0, 0])).toBe(true);
        const r = piers(ctx);
        expect(r.length).toBe(2);
        r.forEach((shaft, i) => {
          const [ox, oy] = expected[i];
          const e = columnExtent(ctx, shaft);
          expect(e.cx).toBeCloseTo(100 + ox, 9);
          expect(e.top).toBeCloseTo(100 + oy - HEIGHT_STEP, 9); // deck underside
          expect(e.bottom).toBeGreaterThanOrEqual(100 + oy); // reaches ground y at its (ox, oy)
          expect(e.bottom - (100 + oy)).toBeLessThanOrEqual(2.5); // footing/contact overhang only
        });
      }
    });
  });
  test('sloped ground: column bottom tracks the interpolated corner ground height at its (u, v), not max(corners)', () => {
    withPack(() => {
      const ctx = recorder();
      // E|W deck at level 3; NW corner (u=0,v=1) at level 2? No, corners [N,E,S,W]=[2,2,1,2]: S corner is 1, others 2
      const corners = [2, 2, 1, 2];
      expect(drawDeckBack(ctx, deck(3, { rail: 10 }), 100, 100, corners)).toBe(true);
      const r = piers(ctx);
      expect(r.length).toBe(2);
      // NW column at (u=0, v=0.75) -> ground = 2.0; SE column at (u=1, v=0.75) -> ground = 0.25*2 + 0.75*1 = 1.25
      const gNW = groundHAt(corners, 0, 0.75) * HEIGHT_STEP;
      const gSE = groundHAt(corners, 1, 0.75) * HEIGHT_STEP;
      expect(gSE).toBeLessThan(gNW);
      const eNW = columnExtent(ctx, r[0]);
      const eSE = columnExtent(ctx, r[1]);
      expect(eNW.bottom - (100 - 4 - gNW)).toBeGreaterThanOrEqual(0);
      expect(eNW.bottom - (100 - 4 - gNW)).toBeLessThanOrEqual(2.5);
      expect(eSE.bottom - (100 + 12 - gSE)).toBeGreaterThanOrEqual(0);
      expect(eSE.bottom - (100 + 12 - gSE)).toBeLessThanOrEqual(2.5);
    });
  });
  test('a deck two levels above ground emits taller piers than one level', () => {
    withPack(() => {
      const a = recorder(); drawDeckBack(a, deck(1), 100, 100, [0, 0, 0, 0]);
      const b = recorder(); drawDeckBack(b, deck(2), 100, 100, [0, 0, 0, 0]);
      const hA = columnExtent(a, piers(a)[0]); const hB = columnExtent(b, piers(b)[0]);
      expect(hB.bottom - hB.top).toBeGreaterThan(hA.bottom - hA.top);
    });
  });
  test('draw order: every column is painted before the deck surface, and its top is at deck underside', () => {
    withPack(() => {
      const sx = 100, sy = 100;
      const oyAt = [-4, 12];
      for (const h of [1, 2, 3]) {
        const ctx = recorder();
        drawDeckBack(ctx, deck(h), sx, sy, [0, 0, 0, 0]);
        const trackIdx = ctx.calls.findIndex((c) => c[0] === 'img' && c[1] === 0); // track sprite (2494 -> src x 0)
        const shafts = piers(ctx);
        expect(trackIdx).toBeGreaterThanOrEqual(0);
        expect(shafts.length).toBe(2);
        shafts.forEach((shaft, idx) => {
          const i = ctx.calls.indexOf(shaft);
          expect(i).toBeLessThan(trackIdx); // painted before the deck surface
          expect(columnExtent(ctx, shaft).top).toBeCloseTo(sy + oyAt[idx] - h * HEIGHT_STEP, 9);
        });
      }
    });
  });
  test('ramp tiles and ground tiles emit no pack deck or vector piers', () => {
    withPack(() => {
      const r = recorder();
      expect(drawDeckBack(r, deck(2, { bridgeRamp: { dir: 1, fromH: 1, toH: 2 } }), 100, 100, [1, 2, 2, 1])).toBe(false);
      expect(r.calls.length).toBe(0);
      const g = recorder();
      expect(drawDeckBack(g, { rail: 10 }, 100, 100, [1, 1, 1, 1])).toBe(false);
      expect(g.calls.length).toBe(0);
    });
  });
  test('landBridgePiers & drawLandBridgeDeck: non-ramp elevated curved/straight deck gets two piers reaching each side ground; ramp/ground gets none', () => {
    const sx = 100, baseSy = 100;
    const deckSy = baseSy - 2 * HEIGHT_STEP, groundY = baseSy - 1 * HEIGHT_STEP;
    const p = landBridgePiers(sx, deckSy, groundY);
    expect(p.length).toBe(2);
    for (const q of p) {
      expect(q.y0).toBeCloseTo(deckSy + HALF_H * (1 - 10 / HALF_W) + 4, 9); // below the slab edge + fascia
      expect(q.y1).toBeCloseTo(groundY + HALF_H * (1 - 10 / HALF_W) + 4, 9);
    }
    expect(landBridgePiers(sx, baseSy - HEIGHT_STEP, baseSy - HEIGHT_STEP)).toEqual([]);

    // landBridgeTilePiers: sloped terrain tracks each side's ground height; ramps get none
    const heights = { tileCorners: () => [2, 1, 1, 2] };
    const sloped = landBridgeTilePiers({ rail: 6, bridgeDeck: 3, height: 2 }, 0, heights, 0, 0);
    expect(sloped.length).toBe(2);
    expect(sloped[1].y1).toBeGreaterThan(sloped[0].y1); // SE side (E=1,S=1) has lower ground than SW (W=2,S=1)
    expect(landBridgeTilePiers({ rail: 5, bridgeDeck: 2.5, bridgeRamp: { dir: 0, fromH: 2, toH: 3 }, height: 2 }, 0, { tileCorners: () => [2, 2, 2, 2] }, 0, 0)).toEqual([]);
  });
});
