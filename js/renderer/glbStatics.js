/**
 * A4a: static GLB entries (glb-assets/1 index, kind 'static') for buildings, trees and resource nodes.
 *
 * Entries (from pipeline/static bake-static.mjs): 'buildings/<typeId>', 'trees/<species>', 'props/<resource>_deposit'.
 * Each entry folder holds atlas.png + atlas.json (compact-atlas/1, kind 'static'): frames[] with clip 'static',
 * x/y/w/h (rect in atlas), pivotInRect (ground point / diamond centre inside the rect), pxPerTile, diamond, footprint.
 *
 * Contract used by the callers (never blocks, never throws):
 *   getGlbStaticSprite(category, id, variant, era) -> { image, sx, sy, sw, sh, pivotX, pivotY, scaleToWorld, ... } | null
 *     - null while the index is missing, the entry is absent, or the atlas is still loading (the load starts here).
 *     - image is the shared atlas canvas (drawn with drawImage; no per-frame copies).
 *   Buildings: drawGlbBuilding(ctx, typeId, era, scale, footprint) draws the diamond centre at ctx origin.
 *   Trees: drawGlbStaticSprite(ctx, sprite, k) with the ctx already translated to the tree base point.
 * Loads go through the shared LRU in glbUnits.js (glbBodyLoad / glbBodyGet), so the 24 MB budget covers statics too.
 * Debug counters: window.__glbUnitsStats.statics.
 */
import {
  glbIndexReady, glbIndexEntry, glbIndexEraCandidates, glbIndexHref, glbBodyGet, glbBodyLoad, glbBodyFailed,
  glbDecodeCanvas, glbFetchBuf, glbParseJson, glbEraId,
} from './glbUnits.js';

/** Must equal iso.js TILE_W (one tile = TILE_W screen px at zoom 1). */
export const GLB_STATIC_TILE_W = 64;
/** Must equal civWorldLayer BUILDING_VISUAL_SCALE: callers pass scale = zoom * 1.2 for buildings. */
export const GLB_BUILDING_VISUAL_SCALE = 1.2;
/** Resource deposit height in model units (zoom-scaled), approximating the procedural node art. */
export const GLB_RESOURCE_HEIGHT = 16;

/**
 * trees = GLB tree sprites drawn (Canvas drawGlbTree + GPU per-tree quads); treesGpu = the GPU share; treesCanvas = the
 * Canvas share; treeShearMax = largest |wind shear| applied to a GLB tree so far (fraction of height, <= 0.018).
 * fallbacks counts every static lookup that was not ready (buildings without a GLB bake included).
 */
export const statics = {
  draws: 0, buildings: 0, trees: 0, treesGpu: 0, treesCanvas: 0, treeShearMax: 0, props: 0, sprites: 0, fallbacks: 0, loads: 0,
  lastError: null,
};
if (typeof window !== 'undefined' && window.__glbUnitsStats) window.__glbUnitsStats.statics = statics;

const spriteCache = new Map(); // bodyKey|frame -> sprite

/** Resolve index entry for category/id (era-aware). Returns { key, e } or null. */
function resolveEntry(category, id, era) {
  if (!glbIndexReady() || typeof id !== 'string' || !id) return null;
  const eraId = era === null || era === undefined ? null : glbEraId(era);
  for (const c of glbIndexEraCandidates(id, era)) {
    const key = category + '/' + c;
    const e = glbIndexEntry(key);
    if (!e || e.kind !== 'static' || typeof e.dir !== 'string') continue;
    if (e.era && eraId && e.era !== eraId) continue;
    return { key, e };
  }
  return null;
}

async function loadStaticBody(bodyKey, e) {
  statics.loads++;
  const base = new URL(e.dir, glbIndexHref());
  const [jsonBuf, pngBuf] = await Promise.all([glbFetchBuf(new URL('atlas.json', base)), glbFetchBuf(new URL('atlas.png', base))]);
  const json = glbParseJson(jsonBuf);
  const atlas = await glbDecodeCanvas(pngBuf, 'image/png');
  const frames = Array.isArray(json.frames) ? json.frames.filter((f) => f && f.clip === 'static') : [];
  if (!frames.length) throw new Error(bodyKey + ' has no static frames');
  const dir = frames[0].dir;
  const list = frames.filter((f) => f.dir === dir).sort((a, b) => a.frame - b.frame);
  return {
    key: bodyKey, atlas, partCanvases: [], tints: new Map(), maskR: null, frames: new Map(), counts: {},
    weaponFrames: new Map(), order: [], baseBytes: atlas.width * atlas.height * 4, json, list,
  };
}

function makeSprite(body, bodyKey, fi) {
  const f = body.list[fi];
  const pir = f.pivotInRect || { x: f.pivot.x - f.offsetX, y: f.pivot.y - f.offsetY };
  const ppt = Number(body.json.pxPerTile) || 0;
  return {
    key: bodyKey, frame: fi, image: body.atlas, sx: f.x, sy: f.y, sw: f.w, sh: f.h,
    pivotX: pir.x, pivotY: pir.y,
    scaleToWorld: ppt > 0 ? GLB_STATIC_TILE_W / ppt : 1,
    pxPerTile: ppt, footprint: body.json.footprint || null,
    diamondW: body.json.diamond && body.json.diamond.width > 0 ? body.json.diamond.width : null,
    frameCount: body.list.length,
  };
}

/**
 * Sprite for category/id (variant picks a frame: variant % frameCount) or null. Lazy: the first call for an unloaded
 * entry starts the load and returns null; callers keep their existing art until it is ready.
 */
export function getGlbStaticSprite(category, id, variant = 0, era = null) {
  const r = resolveEntry(category, id, era);
  if (!r) return null;
  const bodyKey = 'static:' + r.key;
  const body = glbBodyGet(bodyKey);
  if (!body || !(body.atlas && body.atlas.width > 0)) {
    if (!body && !glbBodyFailed(bodyKey)) glbBodyLoad(bodyKey, () => loadStaticBody(bodyKey, r.e)).catch((err) => { statics.lastError = String((err && err.message) || err); });
    return null;
  }
  const n = body.list.length;
  const v = Number.isFinite(Number(variant)) ? Math.abs(Math.trunc(Number(variant))) : 0;
  const fi = v % n;
  const sk = bodyKey + '|' + fi;
  let s = spriteCache.get(sk);
  if (!s || s.image !== body.atlas) { s = makeSprite(body, bodyKey, fi); spriteCache.set(sk, s); statics.sprites++; }
  return s;
}

/** True when the loaded index has a static entry for category/id (no load started). */
export function glbStaticHasEntry(category, id, era = null) {
  return resolveEntry(category, id, era) !== null;
}

/** Draw a sprite with the ctx already translated to the anchor; k = screen px per atlas px. Pivot lands on the origin. */
export function drawGlbStaticSprite(ctx, s, k) {
  if (!ctx || !s || !(k > 0)) return false;
  ctx.save();
  ctx.scale(k, k);
  ctx.drawImage(s.image, s.sx, s.sy, s.sw, s.sh, -s.pivotX, -s.pivotY, s.sw, s.sh);
  ctx.restore();
  statics.draws++;
  return true;
}

/**
 * Screen px per atlas px for a building: one tile = TILE_W * zoom, divided by the callers' 1.2 visual scale, and by the
 * footprint ratio when the game footprint differs from the baked one (so the base diamond matches the footprint).
 */
export function glbBuildingK(s, scale, fw = 0, fh = 0) {
  let k = (scale / GLB_BUILDING_VISUAL_SCALE) * s.scaleToWorld;
  const F = s.footprint;
  if (F && F.w > 0 && F.h > 0 && fw > 0 && fh > 0) k *= (fw + fh) / (F.w + F.h);
  return k;
}

/**
 * Draw a finished building's GLB sprite with the diamond centre at the ctx origin. `scale` is the caller's
 * drawCivBuildingModel scale (zoom * 1.2). Returns true when drawn.
 */
export function drawGlbBuilding(ctx, typeId, era, scale, fw = 0, fh = 0) {
  if (!(scale > 0)) return false;
  const s = getGlbStaticSprite('buildings', typeId, 0, era);
  if (!s) { statics.fallbacks++; return false; }
  const ok = drawGlbStaticSprite(ctx, s, glbBuildingK(s, scale, fw, fh));
  if (ok) statics.buildings++;
  return ok;
}

/** Tree instance draw: ctx translated to the tree base point, height `h` in ctx units (base to crown apex). */
export function drawGlbTree(ctx, s, h) {
  if (!(h > 0) || !(s.pivotY > 0)) return false;
  const ok = drawGlbStaticSprite(ctx, s, h / s.pivotY);
  if (ok) { statics.trees++; statics.treesCanvas++; }
  return ok;
}

/** Resource deposit ('props/<type>_deposit') at the ctx origin (ctx already scaled to zoom), height GLB_RESOURCE_HEIGHT. */
export function drawGlbResourceNode(ctx, res, sx, sy, zoom) {
  if (!res || !(zoom > 0)) return false;
  const type = typeof res.type === 'string' ? res.type.toLowerCase() : (typeof res.resourceType === 'string' ? res.resourceType.toLowerCase() : '');
  if (!type) return false;
  const s = getGlbStaticSprite('props', type + '_deposit', res.seed | 0, null);
  if (!s) { statics.fallbacks++; return false; }
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(zoom, zoom);
  const ok = s.pivotY > 0 && drawGlbStaticSprite(ctx, s, GLB_RESOURCE_HEIGHT / s.pivotY);
  ctx.restore();
  if (ok) statics.props++;
  return !!ok;
}
