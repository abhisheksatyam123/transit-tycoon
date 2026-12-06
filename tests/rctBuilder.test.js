import { test, describe } from 'bun:test';
import { connected, connectedNeighbours } from '../js/simulation/network.js';
import assert from 'node:assert/strict';
import { flatGame as makeFlatGame } from './helpers.js';
import { Heights } from '../js/renderer/heights.js';
import { deckCorners } from '../js/renderer/sprites/landBridge.js';
import { rctPieceGeometry } from '../js/simulation/rctBuilder.js';

function flatGame(w = 40, h = 40) {
  const g = makeFlatGame(w, h);
  g.state.company.money = 1e7;
  for (const t of g.state.map.tiles) {
    t.terrain = 'grass';
    t.height = 1;
    t.road = 0; t.rail = 0; t.tram = 0;
    delete t.building; delete t.rshape; delete t.trees;
    delete t.bridgeDeck; delete t.playerBridge; delete t.bridgeRamp; delete t.overBridge; delete t.overBits;
  }
  return g;
}

// 1. Medium (R=2) and Wide (R=3) curved pieces emit exact integer rshape [cx, cy, R, R]
describe('rctBuilder', () => {
  test('1. Medium (R=2) and Wide (R=3) curved pieces emit exact integer rshape [cx, cy, R, R]', () => {
    const gMed = rctPieceGeometry({ x: 10, y: 10, dir: 1, elev: 2 }, 'right_med', 0);
    assert.equal(gMed.ok, true);
    assert.deepEqual(gMed.shape, [10, 12, 2, 2]);
    assert.equal(gMed.steps.length, 5);
    assert.deepEqual(gMed.nextCursor, { x: 12, y: 13, dir: 2, elev: 2 });

    const gWide = rctPieceGeometry({ x: 10, y: 10, dir: 1, elev: 2 }, 'left_wide', 0);
    assert.equal(gWide.ok, true);
    assert.deepEqual(gWide.shape, [10, 7, 3, 3]);
    assert.equal(gWide.steps.length, 7);
    assert.deepEqual(gWide.nextCursor, { x: 13, y: 6, dir: 0, elev: 2 });
  });

// 2. Build a curved elevated road viaduct over a river AND over an existing ground rail line, then undo
  test('2. Build a curved elevated road viaduct over a river AND over an existing ground rail line, then undo', () => {
    const g = flatGame(40, 40);
    const map = g.state.map;
    // Carve a vertical river at x = 14..16 (terrain='water', height=0)
    for (let y = 0; y < map.height; y++) {
      for (let x = 14; x <= 16; x++) {
        const t = map.tiles[y * map.width + x];
        t.terrain = 'water';
        t.height = 0;
      }
    }
    // Lay a ground rail line at x = 18
    for (let y = 5; y <= 25; y++) {
      map.tiles[y * map.width + 18].rail = 5; // N|S
    }

    let cur = { x: 12, y: 12, dir: 1, elev: 1 }; // Heading East at ground level 1
    const history = [];
    const step = (piece, slope = 0) => {
      const r = g.placeRctPiece(cur, piece, { layer: 'road', slope, roadType: 'avenue', bridgeType: 'auto' });
      assert.equal(r.ok, true, `Failed on ${piece} slope=${slope}: ${r.error}`);
      history.push(r.undoRecord);
      cur = r.nextCursor;
      return r;
    };

    // Ramp UP from elev 1 -> 2 at (12, 12)
    const rUp = step('straight', 1);
    assert.equal(rUp.isRamp, true);
    assert.equal(rUp.isBridge, true);
    assert.equal(cur.elev, 2);

    // Verify smooth height interpolation on ramp tile (12, 12)
    const heights = new Heights(map);
    const hWest = heights.surfaceH(11.6, 12);
    const hMid = heights.surfaceH(12.0, 12);
    const hEast = heights.surfaceH(12.4, 12);
    assert.ok(hWest < hMid && hMid < hEast, `Ramp should climb smoothly: ${hWest} < ${hMid} < ${hEast}`);
    assert.deepEqual(deckCorners(map.tiles[12 * map.width + 12]), [1, 2, 2, 1]);

    // Straight elevated bridge across river (13..16) and over ground rail at x=18
    step('straight', 0); // x=13
    step('straight', 0); // x=14 (water)
    step('straight', 0); // x=15 (water)
    step('straight', 0); // x=16 (water)
    step('straight', 0); // x=17
    step('straight', 0); // x=18 (over ground rail!)
    const overTile = map.tiles[12 * map.width + 18];
    assert.equal(overTile.overBridge, 'road');
    assert.equal(overTile.rail, 5, 'Ground rail under road bridge preserved');
    assert.equal(overTile.bridgeDeck, 2);

    // Curved elevated bridge 90° Right (R=2) at elev=2!
    const rCurve = step('right_med', 0);
    assert.equal(rCurve.isBridge, true);
    assert.equal(rCurve.tiles, 5);
    assert.equal(cur.dir, 2); // now heading South
    assert.equal(cur.elev, 2);

    // Ramp DOWN back to ground level 1
    const rDown = step('straight', -1);
    assert.equal(rDown.isRamp, true);
    assert.equal(cur.elev, 1);

    // Undo ALL pieces cleanly with Backspace
    while (history.length) {
      const u = g.undoRctPiece(history.pop());
      assert.equal(u.ok, true);
      cur = u.cursor;
    }
    assert.deepEqual(cur, { x: 12, y: 12, dir: 1, elev: 1 });
    assert.equal(map.tiles[12 * map.width + 18].overBridge, undefined);
    assert.equal(map.tiles[12 * map.width + 18].rail, 5, 'Ground rail still intact after undo');
  });

// 3. Elevated 3D Figure-8 Overpass (same-layer rail crossing over itself at +1 elev)
  test('3. Elevated 3D Figure-8 Overpass (same-layer rail crossing over itself at +1 elev)', () => {
    const g = flatGame(40, 40);
    const map = g.state.map;
    // Ground N-S rail at x=20
    for (let y = 10; y <= 24; y++) map.tiles[y * map.width + 20].rail = 5;

    let cur = { x: 18, y: 17, dir: 1, elev: 1 };
    let r = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 1 });
    assert.equal(r.ok, true);
    cur = r.nextCursor; // (19, 17, elev 2)
    r = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 0 });
    assert.equal(r.ok, true);
    cur = r.nextCursor; // (20, 17, elev 2) -> crosses ground rail at (20, 17)!
    r = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 0 });
    assert.equal(r.ok, true);
    const cross = map.tiles[17 * map.width + 20];
    assert.equal(cross.rail, 5, 'Lower N-S ground rail kept');
    assert.equal(cross.overBits, 10, 'Upper E-W overpass rail stored in overBits');
    assert.equal(cross.bridgeDeck, 2);
  });


// 4. Integration: pathfinding connectivity + demolish preserves ground track under overpass
  test('4. Integration: pathfinding connectivity + demolish preserves ground track under overpass', () => {
    const g = makeFlatGame(40, 40);
    const map = g.state.map;
    for (const t of map.tiles) { t.terrain = 'grass'; t.height = 1; t.road = 0; t.rail = 0; delete t.building; }
    for (let y = 10; y <= 24; y++) map.tiles[y * map.width + 20].rail = 5; // N|S ground rail

    let cur = { x: 18, y: 17, dir: 1, elev: 1 };
    cur = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 1 }).nextCursor;
    cur = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 0 }).nextCursor;
    cur = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 0 }).nextCursor; // over (20,17)
    cur = g.placeRctPiece(cur, 'straight', { layer: 'rail', slope: 0 }).nextCursor; // (21,17)

    // Pathfinding sees BOTH N-S ground connectivity AND E-W overpass connectivity across (20,17)
    assert.equal(connected(map, 'rail', 20, 16, 20, 17), true, 'Ground N->center connected');
    assert.equal(connected(map, 'rail', 19, 17, 20, 17), true, 'Overpass W->center connected');
    assert.equal(connected(map, 'rail', 20, 17, 21, 17), true, 'Overpass center->E connected');
    assert.equal(connectedNeighbours(map, 'rail', 20, 17).length, 4, 'All 4 directions reachable via ground+overpass');

    // Demolishing the overpass tile (20,17) removes ONLY the upper bridge deck and preserves ground rail!
    const dem = g.demolish(20, 17, 20, 17);
    assert.equal(dem.ok, true);
    const cross = map.tiles[17 * map.width + 20];
    assert.equal(cross.rail, 5, 'Ground N-S rail preserved after overpass demolish');
    assert.equal(cross.overBits, undefined);
    assert.equal(cross.bridgeDeck, undefined);
  });
});
