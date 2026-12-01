import { test, expect, describe } from 'bun:test';
import { ghostMasks } from '../js/renderer/layers/roadGhost.js';

/** Flat W x H map of empty grass tiles; `roads` = { 'x,y': bits } sets existing road bits. */
function mapWith(W, H, roads = {}) {
  const tiles = [];
  for (let i = 0; i < W * H; i++) tiles.push({ terrain: 'grass', road: 0 });
  for (const [k, bits] of Object.entries(roads)) {
    const [x, y] = k.split(',').map(Number);
    tiles[y * W + x].road = bits;
  }
  return { width: W, height: H, tiles };
}

describe('road ghost masks (T7)', () => {
  test('straight east-west run: ends are single-arm, middle tiles are E|W', () => {
    const m = mapWith(10, 10);
    const path = [{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }];
    expect(ghostMasks(m, path)).toEqual([2, 10, 8]); // E; E|W; W
  });

  test('straight north-south run uses N|S bits (1|4 = 5)', () => {
    const m = mapWith(10, 10);
    const path = [{ x: 5, y: 1 }, { x: 5, y: 2 }, { x: 5, y: 3 }];
    expect(ghostMasks(m, path)).toEqual([4, 5, 1]); // S; N|S; N
  });

  test('L-turn: the corner tile joins the arm it came from and the arm it goes to', () => {
    const m = mapWith(10, 10);
    // east 2, then south 2
    const path = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 2 }, { x: 3, y: 3 }];
    const masks = ghostMasks(m, path);
    expect(masks[2]).toBe(8 | 4); // corner: W (from) | S (to)
    expect(masks[1]).toBe(10);
    expect(masks[3]).toBe(5);
    expect(masks[0]).toBe(2);
    expect(masks[4]).toBe(1);
  });

  test('existing road bits are kept (OR), so a route through a road keeps its other arms', () => {
    const m = mapWith(10, 10, { '4,3': 1 }); // a road stub going north from (4,3)
    const path = [{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }];
    expect(ghostMasks(m, path)[2]).toBe(8 | 1); // W from the route, N kept from the existing road
  });

  test('joining an existing road: a route ending beside a road that points back gets the join arm', () => {
    // existing north-south road at x=6 (tiles (6,2),(6,3),(6,4)); route starts at (5,3) going east into it
    const m = mapWith(10, 10, { '6,2': 5, '6,3': 5, '6,4': 5 });
    const path = [{ x: 5, y: 3 }, { x: 6, y: 3 }];
    const masks = ghostMasks(m, path);
    expect(masks[0]).toBe(2); // E towards the new tile
    expect(masks[1]).toBe(5 | 8); // existing N|S kept, plus W back to the route
  });

  test('a neighbouring road that does not point at the route is not joined', () => {
    const m = mapWith(10, 10, { '3,2': 4 }); // road at (3,2) pointing south, into (3,3)
    const path = [{ x: 2, y: 3 }, { x: 3, y: 3 }];
    // (3,3) is joined north (the road points into it), (2,3) is not
    expect(ghostMasks(m, path)).toEqual([2, 8 | 1]);
  });

  test('out-of-bounds and non-adjacent steps are ignored', () => {
    const m = mapWith(4, 4);
    expect(ghostMasks(m, [{ x: -1, y: 0 }, { x: 0, y: 0 }])).toEqual([0, 0]);
    expect(ghostMasks(m, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toEqual([0, 0]); // diagonal: no link
  });

  test('empty path gives no masks', () => {
    expect(ghostMasks(mapWith(4, 4), [])).toEqual([]);
  });
});
