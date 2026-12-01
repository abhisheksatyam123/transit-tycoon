/**
 * Open (non-loop) road edges must render byte-identical after the closed-loop fix (T2): the hash of getNet()
 * output (pts, len, tiles, a, b, cls, lanes, byTile spans) for a fixed network of straight, L, diagonal
 * staircase and T-junction roads is pinned here.
 */
import { test, expect } from 'bun:test';
import { createHash } from 'node:crypto';
import { getNet } from '../js/renderer/net/index.js';

const N = 1, E = 2, S = 4, W = 8;
const DX = { [N]: 0, [E]: 1, [S]: 0, [W]: -1 }, DY = { [N]: -1, [E]: 0, [S]: 1, [W]: 0 };
const OPP = { [N]: S, [E]: W, [S]: N, [W]: E };

/** Fixed 16x16 map: a straight, an L, a 1:1 diagonal staircase and a T junction (all mutually linked). */
function fixtureMap() {
  const Wd = 16, Hd = 16;
  const tiles = [];
  for (let i = 0; i < Wd * Hd; i++) tiles.push({ terrain: 'grass', road: 0, height: 0, avenue: 0, roadLanes: 2 });
  const link = (x, y, d) => {
    tiles[y * Wd + x].road |= d;
    tiles[(y + DY[d]) * Wd + x + DX[d]].road |= OPP[d];
  };
  // straight 1..5 on row 2
  for (let x = 1; x < 5; x++) link(x, 2, E);
  // L: (7,2)->(9,2) then south to (9,5)
  link(7, 2, E); link(8, 2, E);
  for (let y = 2; y < 5; y++) link(9, y, S);
  // 1:1 diagonal staircase from (1,8) going south-east
  let x = 1, y = 8;
  for (let k = 0; k < 4; k++) { link(x, y, E); x++; link(x, y, S); y++; }
  // T junction at (12,8): arms west, east and south
  link(10, 8, E); link(11, 8, E); link(12, 8, E);
  link(12, 8, S); link(12, 9, S); link(12, 10, S);
  return { width: Wd, height: Hd, tiles };
}

function netHash(net) {
  const h = createHash('sha256');
  for (const e of net.edges) {
    h.update(JSON.stringify([e.a, e.b, e.cls, e.lanes, Array.from(e.tiles)]));
    h.update(Buffer.from(e.pts.buffer, e.pts.byteOffset, e.pts.byteLength));
    h.update(Buffer.from(e.len.buffer, e.len.byteOffset, e.len.byteLength));
  }
  net.byTile.forEach((list, i) => { if (list) h.update(i + ':' + JSON.stringify(list)); });
  return h.digest('hex');
}

test('open-edge net output is unchanged (pinned hash)', () => {
  const m = fixtureMap();
  const net = getNet(m, 'road');
  expect(net.edges.every((e) => e.a >= 0 && e.b >= 0)).toBe(true);
  // re-pinned 2026-12-01: free road dead ends are now ribbon-drawn (edge.freeA/freeB, no axis hook); every
  // fixture edge touching a dead end changed, node-to-node edges are byte-identical to the previous pin
  expect(netHash(net)).toBe('f0334a25df0220cfe1524b4120b9ce821b05f6381a83f351c65bc633d0af7041');
});
