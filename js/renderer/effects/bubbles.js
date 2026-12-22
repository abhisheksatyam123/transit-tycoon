/**
 * Bubble generator effect (OTTD effectvehicle.cpp EV_BUBBLE, sprites SPR_BUBBLE_* = 4748..4762, _bubble_movement).
 * Render-only: a fixed pool of bubbles (typed arrays, no per-frame allocation), spawned frame by frame
 * above the blowers of the visible toyland bubble generators (spawnGeneratorBubbles). Never touches the simulation state or any cache.
 * The OTTD path is approximated: each bubble rises with a small sideways sway, swelling from the small sprite
 * (4748) to the large one (4762), then pops.
 */
import { blitPackFrom } from '../pack/draw.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { toylandIndPiece } from '../canvasArt/buildings/toylandIndustryArt.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../core/iso.js';

/** Hard cap on live bubbles (pool size). */
export const BUBBLE_MAX = 48;
/** Height of the trumpet mouth of the vector blower above its tile centre (toylandIndustryArt.js bubbleBlower). */
const BLOWER_MOUTH = 33;
/** Renderer frames per animation step. */
const STEP_FRAMES = 3;
/** Life of one bubble in seconds. */
const LIFE_S = 1.6;
/** Rise speed (world px/s) and sway amplitude (px). */
const RISE = 26, SWAY = 2.5;
/** Sprite key per 1/15 of life: 4748..4762 (precomputed; no string building per frame). */
const SPR = [];
for (let id = 4748; id <= 4762; id++) SPR.push(String(id));

const bx = new Float32Array(BUBBLE_MAX), by = new Float32Array(BUBBLE_MAX), age = new Float32Array(BUBBLE_MAX);
const ph = new Float32Array(BUBBLE_MAX);
let count = 0;

/**
 * Spawn one bubble at a world point (the mouth of the generator's blower). No-op when the pool is full.
 * @param {number} x
 * @param {number} y
 */
export function spawnBubble(x, y) {
  if (isReduceMotion() || count >= BUBBLE_MAX) return;
  bx[count] = x; by[count] = y; age[count] = 0; ph[count] = count * 1.7; count++;
}

/**
 * Per-frame emitter: every blower tile of the visible bubble generators releases a bubble on one animation step
 * in four. Reads the simulation state only; independent of when the cached chunk art is painted.
 * @param {any} state
 * @param {{x0:number,y0:number,x1:number,y1:number}} range visible tiles
 * @param {number} animFrame renderer frame counter
 * @param {{centerH:(x:number,y:number)=>number}} heights
 */
export function spawnGeneratorBubbles(state, range, animFrame, heights) {
  if (animFrame % STEP_FRAMES !== 0) return;
  const step = animFrame / STEP_FRAMES;
  const map = state.map;
  for (const ind of state.industries || []) {
    if (ind.typeId !== 'bubble_generator') continue;
    const w = ind.w || 1, h = ind.h || 1;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const x = ind.x + dx, y = ind.y + dy;
        if (x < range.x0 || x > range.x1 || y < range.y0 || y > range.y1) continue;
        if (toylandIndPiece('bubble_generator', dx, dy, w) !== 'bubbleBlower') continue;
        if (map.tiles[y * map.width + x]?.building?.industryId !== ind.id) continue;
        if ((step + x * 7 + y * 13) % 4 === 0) spawnBubble((x - y) * HALF_W, (x + y) * HALF_H - heights.centerH(x, y) * HEIGHT_STEP - BLOWER_MOUTH);
      }
    }
  }
}

/** Number of bubbles in the air. */
export function liveBubbles() { return count; }

/** Drop every live bubble (used when the toyland view is off). */
export function clearBubbles() { count = 0; }

/**
 * Advance and draw the pool (ctx already carries the world transform). Draws above the industries.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} pack toyland-view pack (sprites/atlases) used for the blit
 * @param {number} dt seconds since last frame
 */
export function drawBubbles(ctx, pack, dt) {
  if (!pack || isReduceMotion()) { count = 0; return; }
  const d = dt <= 0 ? 0 : (dt > 0.1 ? 0.1 : dt);
  let w = 0;
  for (let i = 0; i < count; i++) {
    const a = age[i] + d;
    if (a >= LIFE_S) continue; // popped
    const t = a / LIFE_S;
    const x = bx[i] + Math.sin(ph[i] + a * 5) * SWAY;
    const y = by[i] - a * RISE;
    blitPackFrom(pack, ctx, SPR[(t * 14) | 0], x, y);
    bx[w] = bx[i]; by[w] = by[i]; age[w] = a; ph[w] = ph[i]; w++;
  }
  count = w;
}

