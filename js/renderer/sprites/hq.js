/**
 * Company headquarters sprite (T31): a 2x2 office block in the company colours that grows one storey per level
 * (levels 0..4). Procedural, same box/poly helpers as the depot sprites; cached per level.
 */
import { makeSprite } from './canvas.js';
import { HALF_W, HALF_H } from '../core/iso.js';
import { box, poly } from './shapes.js';
import { COMPANY } from '../core/palette.js';

const cache = new Map();

/**
 * Sprite sized for a w x h tile footprint: anchored on the footprint centre, `tall` px of headroom above it.
 * @param {number} w
 * @param {number} h
 * @param {number} tall
 * @param {(ctx:CanvasRenderingContext2D)=>void} draw
 */
function footprintSprite(w, h, tall, draw) {
  const ext = ((w + h) / 2) * HALF_H + 8; // half vertical extent of the footprint diamond
  const W = (w + h) * HALF_W + 24;
  const ay = tall + ext + 8;
  const H = ay + ext + 8;
  return makeSprite(W, H, W / 2, ay, draw);
}

/**
 * @param {number} level 0..4 (clamped)
 * @returns {object} sprite (see makeSprite); anchor = footprint centre
 */
export function hqSprite(level) {
  const lv = Math.max(0, Math.min(4, level | 0));
  const key = lv + '|' + COMPANY.primary; // company colour is part of the key (player colour choice)
  let s = cache.get(key);
  if (!s) { s = buildHQ(lv); cache.set(key, s); }
  return s;
}

function buildHQ(level) {
  const floors = 1 + level;
  const h = 10 + floors * 9; // storey height in px-ish units (tile space z)
  const tall = h + 14;
  return footprintSprite(2, 2, tall, (ctx) => {
    // plot
    poly(ctx, [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], '#c9c3b6');
    // body: glass-and-stone tower, company blue, lighter core on the front faces
    box(ctx, -0.8, -0.8, 0.8, 0.8, 0, h, COMPANY.primary, COMPANY.dark);
    // storey bands and windows on the two visible faces
    for (let f = 1; f <= floors; f++) {
      const z0 = (f - 1) * 9 + 3, z1 = z0 + 4;
      for (let i = 0; i < 3; i++) {
        const a = -0.6 + i * 0.5;
        poly(ctx, [a, 0.8, z0, a + 0.3, 0.8, z0, a + 0.3, 0.8, z1, a, 0.8, z1], '#fde68a');
        poly(ctx, [0.8, a, z0, 0.8, a + 0.3, z0, 0.8, a + 0.3, z1, 0.8, a, z1], '#fde68a');
      }
    }
    // roof sign in the company yellow
    poly(ctx, [-0.5, -0.2, h, 0.5, -0.2, h, 0.5, 0.2, h, -0.5, 0.2, h], COMPANY.secondary);
    if (level >= 3) poly(ctx, [-0.1, 0, h, 0.1, 0, h, 0.1, 0, h + 8, -0.1, 0, h + 8], '#e5e7eb');
  });
}
