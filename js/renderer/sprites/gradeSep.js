/**
 * Grade-separated road over railway (tile.gradeSep === 1): the rail is drawn at ground level and the
 * road deck is lifted a few px on the same tile, with thin parapets (from drawRoad's V_SEP) and
 * short dark support posts at the road's tile-edge ends. Replaces the flat slab with fences that the
 * level-crossing sprite gave these tiles.
 */
import { makeSprite, SpriteCache } from './canvas.js';
import { TILE_W, TILE_H, HALF_W, HALF_H } from '../core/iso.js';
import { ROAD_PAD_X, ROAD_PAD_Y } from '../canvasArt/infrastructure/roadArt.js';
import { P, quad } from './shapes.js';
import { drawRails, drawRoad } from './transport.js';
import { V_SEP } from './roadDiag.js';
import { EDGE, BITS } from './roadDiag.js';

const cache = new SpriteCache();
/** Deck lift in world z units (same scale as box heights). */
const DECK = 5;

/**
 * Grade-separated sprite for a road mask over a rail mask (cached).
 * @param {number} roadMask road mask (N|S or E|W, or a corner)
 * @param {number} railMask rail mask
 * @param {number} cls road class 0..3
 * @param {((ctx:CanvasRenderingContext2D)=>void)|null} [roadArt] optional deck surface painter (SVG road art)
 * @param {string} [artKey] cache key part for roadArt
 * @returns {HTMLCanvasElement}
 */
export function gradeSepSprite(roadMask, railMask, cls = 3, roadArt = null, artKey = '') {
  return cache.get(`g:${roadMask}:${railMask}:${cls}:${artKey}`, () => makeSprite(TILE_W + 2 * ROAD_PAD_X, TILE_H + 16 + ROAD_PAD_Y, HALF_W + ROAD_PAD_X, HALF_H + 16, (ctx) => {
    // railway at ground level, same drawing as the plain rail sprite
    drawRails(ctx, railMask, true, false, true);
    // soft cast shadow across the ground-level track beneath the road span
    ctx.save();
    ctx.strokeStyle = 'rgba(12, 18, 28, 0.30)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const bit of BITS) {
      if (!(roadMask & bit)) continue;
      const [eu, ev] = EDGE[bit];
      const [ex, ey] = P(eu, ev, 0);
      ctx.moveTo(0, 1.2);
      ctx.lineTo(ex, ey + 1.2);
    }
    ctx.stroke();
    ctx.restore();
    // road deck: same surface as an ordinary road, raised DECK px with parapets (V_SEP)
    if (roadArt) { roadArt(ctx); return; } // SVG road art: flat deck (no lift) so it joins neighbouring street tiles
    // subtle abutment shoulder / end-post anchors at road entry/exit edges
    ctx.save();
    for (const bit of BITS) {
      if (!(roadMask & bit)) continue;
      const [eu, ev] = EDGE[bit];
      const [ex, ey] = P(eu, ev, 0);
      ctx.fillStyle = '#475569';
      ctx.fillRect(ex - 2.4, ey - DECK, 4.8, DECK + 1.2);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(ex - 2.4, ey - DECK, 4.8, 1.1);
    }
    ctx.restore();
    // shaded girder soffit and side-fascia rim beneath the lifted road deck
    ctx.save();
    ctx.translate(0, -DECK);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 15.5;
    ctx.beginPath();
    for (const bit of BITS) {
      if (!(roadMask & bit)) continue;
      const [eu, ev] = EDGE[bit];
      const [ex, ey] = P(eu, ev, 0);
      ctx.moveTo(0, 2.4);
      ctx.lineTo(ex, ey + 2.4);
    }
    ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 15.8;
    ctx.beginPath();
    for (const bit of BITS) {
      if (!(roadMask & bit)) continue;
      const [eu, ev] = EDGE[bit];
      const [ex, ey] = P(eu, ev, 0);
      ctx.moveTo(0, 1.2);
      ctx.lineTo(ex, ey + 1.2);
    }
    ctx.stroke();
    drawRoad(ctx, roadMask, true, cls, V_SEP);
    ctx.restore();
    void quad;
  }));
}
