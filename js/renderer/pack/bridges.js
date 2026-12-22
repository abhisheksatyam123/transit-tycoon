/**
 * OpenGFX bridge drawing for road/rail over water. Ported from OpenTTD src/tunnelbridge_cmd.cpp
 * (DrawTile_TunnelBridge middle deck: sprite anchored at the tile's top corner, lifted by the bridge
 * height) and src/table/bridge_land.h (GPL-2.0). We draw the plain deck (OpenGFX 2437 X / 2441 Y
 * rail, 2445 X / 2449 Y road) over flat water (4061). We have no bridge ramps, so the deck is lifted
 * to the highest corner of the tile, which meets the land road/rail on the adjacent banks.
 * Non-straight masks (corners, junctions) on water draw the matching road/rail ground sprite on the
 * water top instead, so no procedural bridge railing is ever drawn in pack mode.
 */
import { packTop } from './ground.js';
import { drawSloped } from '../terrain/slope.js';
import { blitPack } from './draw.js';
import { packState } from './state.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';
import { roadSprite } from './road.js';
import { railIds } from './rail.js';
import { periodThemeActive } from '../effects/periodTheme.js';

/** Flat water top (OpenGFX 4061). */
export const WATER_SPRITE = 4061;
/** Deck sprite per [kind][axis]: axis 'x' = our N|S (mask 5), 'y' = our E|W (mask 10). */
export const BRIDGE_DECK = {
  rail: { x: 2441, y: 2437 },
  road: { x: 2449, y: 2445 },
};

/** Sprite ids in the pack (for tests). */
export function bridgeSprites(kind, axis) { return [WATER_SPRITE, BRIDGE_DECK[kind][axis]]; }

/** True when the water top and the deck exist in the loaded pack. */
function have(ids) {
  const s = packState.pack && packState.pack.sprites;
  return !!s && ids.every((id) => s[id]);
}

/**
 * Draw a road or rail tile on water: water top, then the deck (straight) or ground piece (other).
 * @param {CanvasRenderingContext2D} ctx
 * @param {'rail'|'road'} kind
 * @param {number} mask road mask or rail mask (N=1,E=2,S=4,W=8)
 * @param {number} sx flat tile centre x
 * @param {number} sy flat tile centre y
 * @param {number[]} c corner heights [hN,hE,hS,hW]
 * @returns {boolean} false only when the pack is missing the water top
 */
export function drawBridgeTile(ctx, kind, mask, sx, sy, c) {
  if (!have([WATER_SPRITE])) return false;
  const top = packTop([WATER_SPRITE]);
  if (!top) return false;
  if (kind === 'road' && periodThemeActive()) {
    // R7: no pack water top under the timber deck (it painted a darker, pixelated blue band either side of
    // the deck); the terrain layer's own water shows through, deck + soft contact shadow only.
    drawTimberRoadDeck(ctx, mask, sx, sy, c);
    return true;
  }
  drawSloped(ctx, top, sx, sy, c);
  const axis = mask === 5 ? 'x' : mask === 10 ? 'y' : null;
  if (axis && have([BRIDGE_DECK[kind][axis]])) {
    // Deck anchored at the tile's top corner at the highest corner height (sprite origin = top corner).
    const h = Math.max(...c);
    blitPack(ctx, BRIDGE_DECK[kind][axis], sx, sy - HALF_H - HEIGHT_STEP * h);
    return true;
  }
  // Corners and junctions: ground piece on the water top, no railings.
  const ids = kind === 'road' ? [roadSprite(mask, true)] : railIds(mask, false);
  if (!ids.length || ids[0] < 0 || !have(ids)) return true;
  const piece = packTop(ids);
  if (piece) drawSloped(ctx, piece, sx, sy, c);
  return true;
}


const ARM_VEC = [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]];
const DECK_HALF = 0.2;   // half width of the timber deck (tile units)
const DECK_REACH = 0.52; // arms reach just past the tile edge so both banks / neighbouring decks meet

/** Road arms (grid unit vectors) of a road mask N=1,E=2,S=4,W=8 (pure; tests). */
export function timberDeckArms(mask) {
  return ARM_VEC.filter((a) => mask & a[0]).map((a) => [a[1], a[2]]);
}

/**
 * Era-appropriate connected timber road deck for every water-road mask (straight on either axis, bends,
 * T/cross nodes, dead ends): a hub plus one plank ribbon per connected arm, cross planks perpendicular
 * to each arm, dark edge beams along it. No lane markings, no tarmac, no piers.
 */
export function drawTimberRoadDeck(ctx, mask, sx, sy, c) {
  const arms = timberDeckArms(mask);
  if (!arms.length) return;
  const lift = HEIGHT_STEP * (Math.max(...c) - 0.15);
  const P = (u, v) => [sx + (u - v) * HALF_W, sy + (u + v) * HALF_H - lift];
  const poly = (pts, fill) => {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
  };
  const line = (a, b, col, w) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  const h = DECK_HALF;
  ctx.save();
  // shadow on the water under the deck
  for (const [dx, dy] of arms) { const px = -dy, py = dx; poly([P(dx * DECK_REACH + px * (h + 0.04) + 0.03, dy * DECK_REACH + py * (h + 0.04) + 0.03), P(dx * DECK_REACH - px * (h + 0.04) + 0.03, dy * DECK_REACH - py * (h + 0.04) + 0.03), P(-px * (h + 0.04) + 0.03, -py * (h + 0.04) + 0.03), P(px * (h + 0.04) + 0.03, py * (h + 0.04) + 0.03)], 'rgba(10,30,40,0.25)'); }
  poly([P(-h, -h), P(h, -h), P(h, h), P(-h, h)], '#8f6638');
  for (const [dx, dy] of arms) {
    const px = -dy, py = dx;
    poly([P(px * h, py * h), P(dx * DECK_REACH + px * h, dy * DECK_REACH + py * h), P(dx * DECK_REACH - px * h, dy * DECK_REACH - py * h), P(-px * h, -py * h)], '#8f6638');
    for (let k = 0; k < 6; k++) { // cross planks, alternating tone
      const a = 0.04 + k * 0.08;
      line(P(dx * a + px * h, dy * a + py * h), P(dx * a - px * h, dy * a - py * h), k & 1 ? '#a77a4a' : '#6c492b', 1.2);
    }
    for (const sd of [-1, 1]) line(P(px * h * sd, py * h * sd), P(dx * DECK_REACH + px * h * sd, dy * DECK_REACH + py * h * sd), '#4f3219', 2);
  }
  ctx.restore();
}
