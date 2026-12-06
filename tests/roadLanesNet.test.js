// T5: road lane counts wired into the net. A degree-2 road tile next to a road tile with fewer visual lanes
// becomes a node (the wider tile hosts the taper); equal-lane neighbours stay edge tiles; edges carry e.lanes.
import { test, expect, describe } from 'bun:test';
import { getNet, invalidateNet } from '../js/renderer/net/index.js';
import { visualLanes } from '../js/config/roadTypes.js';
import { roadLaneOffset } from '../js/config/roadSide.js';
import { flatGame } from './helpers.js';
import { roadDirCapacity } from '../js/simulation/blocking.js';

const N = 1, E = 2, S = 4, W = 8; // tile.road bits

function makeMap(w, h) {
  const tiles = [];
  for (let i = 0; i < w * h; i++) tiles.push({ terrain: 'grass', height: 0, rail: 0, road: 0 });
  return { width: w, height: h, tiles };
}

/** East-west road along row 1 of an 8x3 map; lanes[x] = tile.roadLanes (undefined = field absent). */
function straightRoad(lanes) {
  const map = makeMap(8, 3);
  const n = lanes.length;
  lanes.forEach((l, x) => {
    const t = map.tiles[8 + x];
    t.road = E | W;
    if (l !== undefined) t.roadLanes = l;
  });
  map.tiles[8].road = E; // dead ends
  map.tiles[8 + n - 1].road = W;
  return map;
}

const idx = (x, y = 1, w = 8) => y * w + x;
const nodesOf = (net) => { const out = []; for (let i = 0; i < net.nodes.length; i++) if (net.nodes[i]) out.push(i); return out; };

describe('road lanes -> net nodes and edge lanes', () => {
  test('lane step: first 4-lane tile is a node, the 2-lane side tiles are edge tiles', () => {
    const map = straightRoad([2, 2, 2, 4, 4, 4]);
    const net = getNet(map, 'road');
    expect(net.nodes[idx(3)]).toBe(1); // 4-lane tile next to a 2-lane tile
    expect(net.covered[idx(3)]).toBe(0);
    expect(net.nodes[idx(2)]).toBe(0); // 2-lane tile next to a wider tile stays an edge tile
    expect(net.covered[idx(2)]).toBe(1);
    expect(net.covered[idx(1)]).toBe(1);
    expect(net.nodes[idx(4)]).toBe(0); // 4-lane tile with equal neighbours stays an edge tile
    expect(net.covered[idx(4)]).toBe(1);
  });

  test('edges carry visual lanes: 2-lane run from dead end 0 to node 3, 4-lane run 3 to dead end 5', () => {
    const map = straightRoad([2, 2, 2, 4, 4, 4]);
    const net = getNet(map, 'road');
    const low = net.edges.find((e) => e.a === idx(0, 1) || e.b === idx(0, 1));
    expect(low).toBeDefined();
    expect(low.lanes).toBe(2);
    expect(low.tiles.length).toBe(3); // free dead end 0 (ribbon-drawn) + tiles 1 and 2
    expect(!!(low.freeA || low.freeB)).toBe(true);
    const high = net.edges.find((e) => e.a === idx(3) && e.b === idx(5));
    expect(high).toBeDefined();
    expect(high.lanes).toBe(4);
    expect(high.tiles.length).toBe(2); // tile 4 + free dead end 5
    expect(high.freeB).toBe(true);
  });

  test('uniform 4-lane road: only the two dead ends are nodes, one edge with lanes 4', () => {
    const map = straightRoad([4, 4, 4, 4, 4, 4]);
    const net = getNet(map, 'road');
    expect(nodesOf(net)).toEqual([idx(0), idx(5)]);
    expect(net.edges.length).toBe(1);
    expect(net.edges[0].lanes).toBe(4);
  });

  test('lane steps both ways: 4-lane tile beside a 2-lane tile is a node on each side', () => {
    const map = straightRoad([4, 4, 2, 2, 2, 4]);
    const net = getNet(map, 'road');
    expect(nodesOf(net)).toEqual([idx(0), idx(1), idx(5)]); // dead end, 4-lane step, dead end + 4-lane step
    expect(net.covered[idx(2)]).toBe(1);
    expect(net.covered[idx(4)]).toBe(1);
  });

  test('tiles without roadLanes keep the degree-based node set (regression: lane rule inert)', () => {
    // plus junction at (3,3) with four arms of different length, no roadLanes anywhere
    const map = makeMap(7, 7);
    const set = (x, y, r) => { map.tiles[y * 7 + x].road = r; };
    set(3, 3, N | E | S | W);
    set(3, 2, N | S); set(3, 1, S);          // north arm, dead end (3,1)
    set(4, 3, W | E); set(5, 3, W | E); set(6, 3, W); // east arm, dead end (6,3)
    set(3, 4, N);                            // south stub, dead end (3,4)
    set(2, 3, E);                            // west stub, dead end (2,3)
    const net = getNet(map, 'road');
    expect(nodesOf(net)).toEqual([1 * 7 + 3, 3 * 7 + 2, 3 * 7 + 3, 4 * 7 + 3, 3 * 7 + 6].sort((a, b) => a - b));
    expect(net.edges.length).toBe(4);
    for (const e of net.edges) expect(e.lanes).toBe(2);
  });

  test('visualLanes falls back to 2 for a plain road without roadLanes', () => {
    const map = straightRoad([undefined, undefined, undefined, undefined, undefined, undefined]);
    const net = getNet(map, 'road');
    expect(nodesOf(net)).toEqual([idx(0), idx(5)]);
    expect(net.edges[0].lanes).toBe(visualLanes(map.tiles[idx(1)]));
    expect(net.edges[0].lanes).toBe(2);
  });

  test('invalidateNet rebuilds the net after one tile is widened', () => {
    const map = straightRoad([2, 2, 2, 2, 2, 2]);
    expect(nodesOf(getNet(map, 'road'))).toEqual([idx(0), idx(5)]);
    map.tiles[idx(3)].roadLanes = 4; // addLane on one tile
    invalidateNet(map);
    const net = getNet(map, 'road');
    expect(net.nodes[idx(3)]).toBe(1);
    expect(net.nodes[idx(2)]).toBe(0);
  });

  test('a wider bridge tile over water next to a narrower road stays a ribbon tile (no pixel-art node)', () => {
    const map = straightRoad([2, 2, 2, 4, 4, 4]);
    map.tiles[idx(3)].terrain = 'water';
    const net = getNet(map, 'road');
    expect(net.nodes[idx(3)]).toBe(0);
    expect(net.covered[idx(3)]).toBe(1);
  });
});

describe('multi-lane parallel vehicle stacking', () => {
  test('4-lane avenue stacks 4 vehicles in parallel (2 per direction) and 6-lane boulevard stacks 6 (3 per direction)', () => {
    for (const [roadType, lanes, perDir] of [['avenue', 4, 2], ['boulevard', 6, 3]]) {
      const g = flatGame();
      expect(g.buildRoad(5, 20, 12, 20, { roadType }).ok).toBe(true);
      expect(roadDirCapacity(g.tile(8, 20))).toBe(perDir);
      const mkBus = (id, tx, path, hist) => ({
        id, kind: 'road', roadType: 'truck', state: 'running', ownerId: null, modelId: 'trk_goods',
        tx, ty: 20, path, pathIndex: 1, progress: 0.99, speed: 0.06, maxSpeed: 0.064,
        history: hist, orders: [], orderIndex: 0, capacity: 18, load: { amount: 0 },
      });
      for (let k = 0; k < perDir; k++) {
        g.state.vehicles.push(mkBus(
          k * 2 + 1, 9,
          [{ x: 10, y: 20 }, { x: 9, y: 20 }, { x: 8, y: 20 }, { x: 7, y: 20 }, { x: 6, y: 20 }],
          [{ x: 9, y: 20 }, { x: 10, y: 20 }]
        ));
        g.state.vehicles.push(mkBus(
          k * 2 + 2, 7,
          [{ x: 6, y: 20 }, { x: 7, y: 20 }, { x: 8, y: 20 }, { x: 9, y: 20 }, { x: 10, y: 20 }],
          [{ x: 7, y: 20 }, { x: 6, y: 20 }]
        ));
      }
      g.step();
      // Every vehicle must advance into tile (8,20): perDir Westbound + perDir Eastbound = 4 or 6 parallel!
      const onTile = g.state.vehicles.filter((v) => v.tx === 8 && v.ty === 20);
      expect(onTile.length).toBe(lanes);
      const wbLanes = onTile.filter((v) => v.path[2].x === 8 && v.path[1].x === 9).map((v) => v.lane).sort();
      const ebLanes = onTile.filter((v) => v.path[2].x === 8 && v.path[1].x === 7).map((v) => v.lane).sort();
      const expectedSlots = Array.from({ length: perDir }, (_, i) => i);
      expect(wbLanes).toEqual(expectedSlots);
      expect(ebLanes).toEqual(expectedSlots);
      // Verify lateral lane offsets are strictly monotonic across slots
      const offsets = expectedSlots.map((slot) => roadLaneOffset(g.tile(8, 20), { laneSlot: slot, sideSign: 1 }));
      for (let i = 1; i < offsets.length; i++) {
        expect(offsets[i]).toBeLessThan(offsets[i - 1]);
      }
    }
  });
});
