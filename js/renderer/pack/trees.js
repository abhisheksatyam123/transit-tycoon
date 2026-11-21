/**
 * Forest trees. Ported from OpenTTD src/tree_cmd.cpp DrawTile_Trees and src/tree_land.h
 * (GPL-2.0): tmp = CountBits(tile + X + Y); index = (tmp & 3) + (treeType << 2) into
 * _tree_layout_sprite (base sprite per tree slot); position = _tree_layout_xy[(tmp >> 2) & 3];
 * fully grown frame = base + TreeGrowthStage::Grown (3). Trees sorted by X+Y (back to front).
 */
import { blitPack } from './draw.js';
import { HALF_H, HEIGHT_STEP as S } from '../iso.js';
import { packState } from './state.js';
import { arcticState } from './arctic.js';
import { snowDensity, tropicZoneAt } from '../../simulation/climate.js';
import { tropicState, TREE_LAYOUT_RAINFOREST, TREE_LAYOUT_SUB_TROPICAL, TREE_LAYOUT_CACTUS } from './tropic.js';
import { toylandState, toylandTreeRow } from './toyland.js';

/** Ported from OpenTTD tree_land.h `_tree_layout_xy` (GPL-2.0). [X, Y] in 0..15 tile units. */
const LAYOUT_XY = [
  [[9, 3], [1, 8], [0, 0], [8, 9]],
  [[4, 4], [9, 1], [6, 9], [0, 9]],
  [[9, 1], [0, 9], [6, 6], [3, 0]],
  [[3, 9], [8, 2], [9, 9], [1, 5]],
];
/** Ported from OpenTTD tree_land.h `_tree_layout_sprite` (base sprite of each tree slot; first 36 rows = temperate). */
const TREE_LAYOUT = [
  [1618, 1625, 1632, 1639],
  [1618, 1639, 1646, 1653],
  [1618, 1646, 1625, 1653],
  [1618, 1618, 1632, 1646],
  [1632, 1639, 1625, 1618],
  [1632, 1653, 1632, 1632],
  [1632, 1618, 1618, 1646],
  [1632, 1653, 1639, 1625],
  [1653, 1632, 1653, 1653],
  [1653, 1625, 1618, 1618],
  [1653, 1646, 1618, 1618],
  [1653, 1639, 1625, 1639],
  [1576, 1618, 1632, 1583],
  [1576, 1590, 1653, 1604],
  [1576, 1618, 1597, 1646],
  [1576, 1639, 1604, 1618],
  [1604, 1625, 1632, 1576],
  [1604, 1611, 1625, 1590],
  [1604, 1653, 1618, 1597],
  [1604, 1597, 1646, 1618],
  [1590, 1590, 1576, 1590],
  [1590, 1597, 1590, 1590],
  [1590, 1611, 1590, 1590],
  [1590, 1590, 1590, 1590],
  [1611, 1576, 1583, 1590],
  [1611, 1597, 1604, 1590],
  [1611, 1590, 1597, 1576],
  [1611, 1611, 1590, 1597],
  [1583, 1604, 1604, 1590],
  [1583, 1583, 1590, 1576],
  [1583, 1611, 1590, 1590],
  [1583, 1590, 1583, 1590],
  [1660, 1653, 1667, 1660],
  [1660, 1695, 1660, 1625],
  [1660, 1660, 1660, 1702],
  [1660, 1681, 1646, 1674],
];

/** Sub-arctic tree rows (OpenTTD tree_land.h _tree_layout_sprite 48..79: TREE_SUB_ARCTIC << 2), used in arctic games. */
const TREE_LAYOUT_SUB_ARCTIC = [
  [1709, 1709, 1709, 1709],
  [1709, 1709, 1730, 1744],
  [1709, 1751, 1709, 1709],
  [1709, 1744, 1737, 1709],
  [1744, 1744, 1744, 1709],
  [1744, 1709, 1751, 1737],
  [1744, 1751, 1744, 1730],
  [1744, 1744, 1744, 1709],
  [1751, 1751, 1751, 1751],
  [1751, 1751, 1709, 1709],
  [1751, 1744, 1751, 1709],
  [1751, 1751, 1744, 1709],
  [1730, 1744, 1737, 1730],
  [1730, 1737, 1730, 1709],
  [1730, 1730, 1730, 1709],
  [1730, 1730, 1730, 1737],
  [1737, 1744, 1716, 1730],
  [1737, 1723, 1758, 1751],
  [1737, 1730, 1723, 1716],
  [1737, 1723, 1730, 1758],
  [1716, 1716, 1758, 1737],
  [1716, 1723, 1723, 1709],
  [1716, 1758, 1723, 1716],
  [1716, 1709, 1730, 1758],
  [1723, 1744, 1758, 1730],
  [1723, 1716, 1723, 1751],
  [1723, 1758, 1723, 1716],
  [1723, 1737, 1730, 1758],
  [1758, 1751, 1758, 1730],
  [1758, 1723, 1758, 1744],
  [1758, 1758, 1723, 1716],
  [1758, 1737, 1730, 1758],
];
/** Snowy sub-arctic rows (tree_land.h 164..195: OpenTTD adds 164 - (TREE_SUB_ARCTIC << 2) at snow density >= 2). */
const TREE_LAYOUT_SUB_ARCTIC_SNOW = [
  [1765, 1765, 1765, 1765],
  [1765, 1765, 1786, 1800],
  [1765, 1807, 1765, 1765],
  [1765, 1800, 1793, 1765],
  [1800, 1800, 1800, 1765],
  [1800, 1765, 1807, 1793],
  [1800, 1807, 1800, 1786],
  [1800, 1800, 1800, 1765],
  [1807, 1807, 1807, 1807],
  [1807, 1807, 1765, 1765],
  [1807, 1800, 1807, 1765],
  [1807, 1807, 1800, 1765],
  [1786, 1800, 1793, 1786],
  [1786, 1793, 1786, 1765],
  [1786, 1786, 1786, 1765],
  [1786, 1786, 1786, 1793],
  [1793, 1800, 1772, 1786],
  [1793, 1779, 1814, 1807],
  [1793, 1786, 1779, 1772],
  [1793, 1779, 1786, 1814],
  [1772, 1772, 1814, 1793],
  [1772, 1779, 1779, 1765],
  [1772, 1814, 1779, 1772],
  [1772, 1765, 1786, 1814],
  [1779, 1800, 1814, 1786],
  [1779, 1772, 1779, 1807],
  [1779, 1814, 1779, 1772],
  [1779, 1793, 1786, 1814],
  [1814, 1807, 1814, 1786],
  [1814, 1779, 1814, 1800],
  [1814, 1814, 1779, 1772],
  [1814, 1793, 1786, 1814],
];
/** TreeGrowthStage::Grown (tree_map.h). */
const GROWN = 3;
/** Temperate tree types: TREE_TEMPERATE = 0 .. TREE_COUNT_TEMPERATE-1 = 8 (tree_map.h). */
const TREE_COUNT_TEMPERATE = 9;
/** Sub-arctic tree types: TREE_COUNT_SUB_ARCTIC = TREE_RAINFOREST - TREE_SUB_ARCTIC = 8 (tree_map.h). */
const TREE_COUNT_SUB_ARCTIC = 8;

/** popcount of a 32-bit value (OpenTTD CountBits). */
function countBits(v) {
  v = v >>> 0;
  let n = 0;
  while (v) { v &= v - 1; n++; }
  return n;
}

/**
 * Tree slots of a forest tile (OpenTTD DrawTile_Trees layout + GetTreeCount): the popcount of the tile
 * hash picks the 4-position layout group, the hash bits 2..3 the layout and bits 3..4 the tree count
 * (1..4). Shared with the vector renderer (svg/treeSvg.js) so only the look changes, not placement.
 * @param {number} hash tile hash
 * @returns {{tmp:number, count:number, pos:number[][]}}
 */
export function treeSlots(hash) {
  const h = hash >>> 0;
  const tmp = countBits(h);
  return { tmp, count: 1 + ((h >>> 3) & 3), pos: LAYOUT_XY[(tmp >> 2) & 3] };
}

/**
 * Draw the trees of one forest tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x tile x (ours)
 * @param {number} y tile y (ours)
 * @param {number} hash tile hash (deterministic)
 * @param {number} sx screen x of the flat tile centre
 * @param {number} sy screen y of the tile centre at its MEAN height
 * @param {number} [species] chosen tree species (tile.tree, lazy); replaces the hash pick of the species only
 * @returns {boolean} false when the pack is missing
 */
export function drawOgfxTrees(ctx, x, y, hash, sx, sy, species) {
  if (!packState.pack) return false;
  // tile top corner at the MIN corner height (OpenTTD TileHeight = min)
  // Corner heights differ by <= 1 level, so floor(mean corner height) is the min corner exactly.
  const mean = ((x + y) * HALF_H - sy) / S;
  const min = Math.floor(mean + 1e-6);
  const topX = sx, topY = (x + y) * HALF_H - HALF_H - S * min;
  const h = hash >>> 0;
  // OpenTTD tmp = CountBits(tile.base + X + Y); the tile hash stands in for the tile index.
  const { tmp, count, pos } = treeSlots(h);
  // arctic games (opt-in, pack/arctic.js): sub-arctic tree types; snowy rows at snow density >= 2 (tree_cmd.cpp DrawTile_Trees)
  const arctic = arcticState.on && arcticState.pack;
  const density = arctic ? snowDensity(min, arcticState.line) : -1;
  const sp = species !== undefined ? species : h;
  const treeType = arctic ? sp % TREE_COUNT_SUB_ARCTIC : sp % TREE_COUNT_TEMPERATE;
  let index = (tmp & 3) + (treeType << 2);
  let sprites;
  if (!arctic) sprites = TREE_LAYOUT[index];
  else sprites = density >= 2 ? TREE_LAYOUT_SUB_ARCTIC_SNOW[index] : TREE_LAYOUT_SUB_ARCTIC[index];
  // sub-tropical games (opt-in, pack/tropic.js): rainforest rows in the rainforest zone, cactus in the desert, else sub-tropical
  if (tropicState.on && tropicState.map && !arctic) {
    const zone = tropicZoneAt(tropicState.map, x, y);
    const rows = zone === 2 ? TREE_LAYOUT_RAINFOREST : zone === 1 ? TREE_LAYOUT_CACTUS : TREE_LAYOUT_SUB_TROPICAL;
    const types = rows.length >> 2;
    index = (tmp & 3) + ((sp % types) << 2);
    sprites = rows[index];
  }
  // toyland games (opt-in, pack/toyland.js): TREE_TOYLAND rows (OpenTTD tree_land.h rows 128..163, 9 tree types)
  if (toylandState.on && !arctic && !tropicState.on) sprites = toylandTreeRow(tmp, sp);
  const pts = [];
  for (let i = 0; i < count; i++) {
    const X = pos[i][0], Y = pos[i][1];
    pts.push({ id: sprites[i] + GROWN, px: topX + 2 * (Y - X), py: topY + (X + Y), d: X + Y });
  }
  pts.sort((a, b) => a.d - b.d);
  for (const p of pts) blitPack(ctx, p.id, p.px, p.py);
  return true;
}
