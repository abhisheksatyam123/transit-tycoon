/**
 * Rail / road connectivity helpers and line geometry.
 */
import { DIRS, OPPOSITE, AXIS_BITS } from './constants.js';
import { inBounds } from './map.js';

/**
 * Tiles of an L-shaped line: first along x (at y0), then along y (at x1).
 * @returns {{x:number,y:number}[]}
 */
export function linePath(x0, y0, x1, y1) {
  const out = [];
  const sx = x1 >= x0 ? 1 : -1, sy = y1 >= y0 ? 1 : -1;
  for (let x = x0; x !== x1 + sx; x += sx) out.push({ x, y: y0 });
  for (let y = y0 + sy; y !== y1 + sy; y += sy) out.push({ x: x1, y });
  return out;
}

/**
 * Axis of a straight piece: 'x' if bits ⊆ E|W, 'y' if bits ⊆ N|S, null otherwise (or 0 bits).
 * @param {number} bits
 */
export function straightAxis(bits) {
  if (!bits) return null;
  if ((bits & ~AXIS_BITS.x) === 0) return 'x';
  if ((bits & ~AXIS_BITS.y) === 0) return 'y';
  return null;
}

/** DIRS entry for a unit step (dx,dy), or undefined. Allocation-free: this runs per car move. */
function dirFromDelta(dx, dy) {
  if (dx === 0) return dy === -1 ? DIRS[0] : dy === 1 ? DIRS[2] : undefined;
  if (dy === 0) return dx === 1 ? DIRS[1] : dx === -1 ? DIRS[3] : undefined;
  return undefined;
}

function groundH(t) {
  return t.terrain === 'water' ? 0 : (t.height | 0);
}

/**
 * Grade-separated edge check between adjacent tiles `a` and `b` along `bit` (a -> b) on `layer`.
 * Prevents ground-only edges from falsely connecting to elevated-only `overBits` edges (and vice-versa).
 * Optional `elevLayer`: undefined/'any' checks both levels, 'ground' checks ground-to-ground only,
 * 'elevated'/'overpass' checks elevated-to-elevated only.
 * @returns {'ground'|'elevated'|null}
 */
function edgeLevel(a, b, layer, bit, elevLayer) {
  const opp = OPPOSITE[bit];
  const aOver = a.overBridge === layer ? (a.overBits | 0) : 0;
  const bOver = b.overBridge === layer ? (b.overBits | 0) : 0;
  const aDeck = (a.bridgeDeck !== undefined || !!a.bridgeRamp) && (!a.overBridge || a.overBridge === layer);
  const bDeck = (b.bridgeDeck !== undefined || !!b.bridgeRamp) && (!b.overBridge || b.overBridge === layer);

  if (!elevLayer || elevLayer === 'ground') {
    if ((a[layer] & bit) !== 0 && (b[layer] & opp) !== 0) {
      const aFlatDeck = aDeck && !a.bridgeRamp && !aOver;
      const bFlatDeck = bDeck && !b.bridgeRamp && !bOver;
      const aOk = !aFlatDeck || (bFlatDeck ? a.bridgeDeck === b.bridgeDeck : a.bridgeDeck === groundH(b));
      const bOk = !bFlatDeck || (aFlatDeck ? a.bridgeDeck === b.bridgeDeck : b.bridgeDeck === groundH(a));
      if (aOk && bOk) return 'ground';
    }
  }

  if (!elevLayer || elevLayer === 'elevated' || elevLayer === 'overpass') {
    if (aOver || bOver || aDeck || bDeck) {
      const aElevBit = aOver
        ? (aOver & bit) !== 0
        : ((aDeck || (b.bridgeDeck !== undefined && groundH(a) === b.bridgeDeck)) && (a[layer] & bit) !== 0);
      const bElevBit = bOver
        ? (bOver & opp) !== 0
        : ((bDeck || (a.bridgeDeck !== undefined && groundH(b) === a.bridgeDeck)) && (b[layer] & opp) !== 0);
      if (aElevBit && bElevBit) return 'elevated';
    }
  }

  return null;
}

/**
 * True if tiles A and B (adjacent) are connected on layer ('rail'|'road').
 * Optional `elevLayer` ('ground' | 'elevated' | 'overpass') restricts to a specific grade level.
 */
export function connected(map, layer, ax, ay, bx, by, elevLayer) {
  if (!inBounds(map, ax, ay) || !inBounds(map, bx, by)) return false;
  const d = dirFromDelta(bx - ax, by - ay);
  if (!d) return false;
  const a = map.tiles[ay * map.width + ax], b = map.tiles[by * map.width + bx];
  const level = edgeLevel(a, b, layer, d.bit, elevLayer);
  if (!level) return false;
  // one-way roads (T42): a road link is usable only in the tile's travel direction (rail unaffected)
  if (layer !== 'road') return true;
  const aOk = (level === 'elevated' && a.overBridge === 'road' && (a.overBits | 0)) ? true : oneWayAllows(a, d.dx, d.dy);
  const bOk = (level === 'elevated' && b.overBridge === 'road' && (b.overBits | 0)) ? true : oneWayAllows(b, d.dx, d.dy);
  return aOk && bOk;
}

/**
 * One-way roads (T42, OpenTTD DisallowedRoadDirections). Lazy tile field `oneWay` on straight road tiles:
 * absent/0 = two-way, 1 = travel only in the +axis direction (east for x, south for y),
 * 2 = travel only in the -axis direction (west for x, north for y).
 * @returns {boolean} true when a vehicle moving by (dx,dy) may enter or leave tile t
 */
export function oneWayAllows(t, dx, dy) {
  const o = t.oneWay;
  if (!o) return true;
  return o === 1 ? dx + dy > 0 : dx + dy < 0;
}

/**
 * Drop the one-way flag when the tile no longer is a plain straight road (junction, no road, rail
 * crossing, station/depot). Keeps the lazy field absent for every other tile.
 */
export function pruneOneWay(t) {
  if (t.oneWay && (!t.road || t.rail || t.building || straightAxis(t.road) === null)) delete t.oneWay;
}

/** Rail connectivity between adjacent tiles. */

/** Road connectivity between adjacent tiles. */
export function roadConnected(map, ax, ay, bx, by, elevLayer) {
  return connected(map, 'road', ax, ay, bx, by, elevLayer);
}

/**
 * Connected neighbours of (x,y) on a layer.
 * Optional `elevLayer` ('ground' | 'elevated' | 'overpass') restricts to a specific grade level.
 * @returns {{x:number,y:number,bit:number}[]}
 */
export function connectedNeighbours(map, layer, x, y, elevLayer) {
  const out = [];
  const t = map.tiles[y * map.width + x];
  const bits = t[layer] | (t.overBridge === layer ? (t.overBits | 0) : 0);
  if (!bits) return out;
  for (const d of DIRS) {
    if (!(bits & d.bit)) continue;
    const nx = x + d.dx, ny = y + d.dy;
    if (!inBounds(map, nx, ny)) continue;
    const nt = map.tiles[ny * map.width + nx];
    if (edgeLevel(t, nt, layer, d.bit, elevLayer)) out.push({ x: nx, y: ny, bit: d.bit });
  }
  return out;
}

/**
 * Set mutual connection bits between two adjacent tiles on a layer (no validation).
 */
export function linkTiles(map, layer, ax, ay, bx, by) {
  const d = DIRS.find((q) => q.dx === bx - ax && q.dy === by - ay);
  if (!d) return;
  map.tiles[ay * map.width + ax][layer] |= d.bit;
  map.tiles[by * map.width + bx][layer] |= OPPOSITE[d.bit];
}

/**
 * Human readable description of bits, e.g. "N-S" or "E-W" or "junction".
 * @param {number} bits
 */
export function describeBits(bits) {
  const names = DIRS.filter((d) => bits & d.bit).map((d) => d.name);
  if (names.length === 0) return 'none';
  if (names.length >= 3) return `junction (${names.join('/')})`;
  return names.join('-');
}
