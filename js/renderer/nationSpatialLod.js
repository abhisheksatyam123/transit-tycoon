/**
 * Creative Performance Track B:
 * Chunked Spatial Hash Index & Zoom-Aware Procedural Level-of-Detail (LOD) Renderer
 * for Nation-Mode buildings and construction sites.
 *
 * Pure deterministic module — ZERO DOM, ZERO Math.random, ZERO circular imports.
 */
import { NATION_BUILDING_BY_ID } from '../simulation/nationConstruction.js';
import { HALF_W, HALF_H } from './iso.js';

/** Tile width/height of each spatial hash chunk bucket. */
export const CHUNK_SIZE = 16;

/** Railhead Dispatch strategic-zoom category palette. */
export const LOD_CATEGORY_COLORS = Object.freeze({
  housing: '#d4b572',
  extraction: '#c77d4b',
  industry: '#a34230',
  education: '#4a6b7c',
  research: '#e0a12b',
  utilities: '#2e9b63',
  site: '#b8ad9b',
});

/** Deterministic RGB scaling helper for NW-lit isometric prism shading. */
function shadeHex(hex, factor) {
  const n = parseInt(String(hex).slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Precomputed frozen NW-lit 3-face prism shades (`top`, `left`, `right`, `stroke`) per category. */
export const LOD_CATEGORY_SHADES = Object.freeze(
  Object.fromEntries(
    Object.entries(LOD_CATEGORY_COLORS).map(([key, baseHex]) => [
      key,
      Object.freeze({
        top: shadeHex(baseHex, 1.12),
        left: shadeHex(baseHex, 0.88),
        right: shadeHex(baseHex, 0.64),
        stroke: 'rgba(20, 19, 17, 0.78)',
      }),
    ]),
  ),
);

/** Zoom thresholds for nation building LOD tiers. */
const HIGH_LOD_MIN_ZOOM = 0.95;
const MEDIUM_LOD_MIN_ZOOM = 0.62;

/** Strategic silhouette geometry derived from isometric tile dimensions. */
const STRATEGIC_HW = HALF_W * 0.78;
const STRATEGIC_HH = HALF_H * 0.78;
const STRATEGIC_CAP_BUILDING = 10;
const STRATEGIC_CAP_SITE = 4;

/**
 * Determine the Level-of-Detail rendering tier for a camera zoom level.
 *
 * @param {number} zoom camera zoom factor
 * @returns {'high'|'medium'|'strategic'}
 */
export function getNationLodTier(zoom) {
  if (typeof zoom !== 'number' || !Number.isFinite(zoom)) return 'high';
  if (zoom >= HIGH_LOD_MIN_ZOOM) return 'high';
  if (zoom >= MEDIUM_LOD_MIN_ZOOM) return 'medium';
  return 'strategic';
}

/**
 * Fast allocation-free chunk key for integer chunk coordinates in `[-32768, 32767]`,
 * falling back to string key for extreme out-of-range coordinates.
 */
function chunkKey(cx, cy) {
  if (cx >= -32768 && cx <= 32767 && cy >= -32768 && cy <= 32767) {
    return (cx + 32768) * 65536 + (cy + 32768);
  }
  return `${cx},${cy}`;
}

/** Resolve category for a completed building or construction site. */
function resolveCategory(item, isSite) {
  if (isSite) return 'site';
  if (item && typeof item.category === 'string' && item.category.length > 0) {
    return item.category;
  }
  const def = item && NATION_BUILDING_BY_ID[item.buildingId];
  return def && def.category ? def.category : 'housing';
}

/** Resolve `[fw, fh]` footprint for a building ID from `NATION_BUILDING_BY_ID`. */
function resolveBuildingFootprint(buildingId) {
  const fp = buildingId && NATION_BUILDING_BY_ID[buildingId]?.footprint;
  const fw = Array.isArray(fp) && Number.isFinite(fp[0]) && fp[0] > 0 ? fp[0] : 1;
  const fh = Array.isArray(fp) && Number.isFinite(fp[1]) && fp[1] > 0 ? fp[1] : 1;
  return [fw, fh];
}

/**
 * O(1) dirty-check signature over `buildings` and `sites`.
 * Samples array lengths plus first, middle, and last element identities/coordinates/progress
 * so steady-state frames avoid scanning thousands of entities.
 */
function computeSyncSignature(buildings, sites, nationVersion = null) {
  const bArr = Array.isArray(buildings) ? buildings : null;
  const sArr = Array.isArray(sites) ? sites : null;
  const bLen = bArr ? bArr.length : 0;
  const sLen = sArr ? sArr.length : 0;

  let bSig = '';
  if (bLen > 0) {
    const bFirst = bArr[0];
    const bMid = bArr[bLen >> 1];
    const bLast = bArr[bLen - 1];
    bSig =
      `${bFirst ? `${bFirst.id}:${bFirst.x},${bFirst.y}` : ''}|` +
      `${bMid ? `${bMid.id}:${bMid.x},${bMid.y}` : ''}|` +
      `${bLast ? `${bLast.id}:${bLast.x},${bLast.y}` : ''}`;
  }

  let sSig = '';
  if (sLen > 0) {
    const sFirst = sArr[0];
    const sMid = sArr[sLen >> 1];
    const sLast = sArr[sLen - 1];
    sSig =
      `${sFirst ? `${sFirst.id}:${sFirst.x},${sFirst.y}:${sFirst.progress ?? ''}` : ''}|` +
      `${sMid ? `${sMid.id}:${sMid.x},${sMid.y}:${sMid.progress ?? ''}` : ''}|` +
      `${sLast ? `${sLast.id}:${sLast.x},${sLast.y}:${sLast.progress ?? ''}` : ''}`;
  }

  const verSig = nationVersion != null ? `v${nationVersion}:` : '';
  return `${verSig}${bLen}#${bSig}::${sLen}#${sSig}`;
}

/** Deterministic painter's depth comparator (front-most corner depth, with stable tie-breakers). */
function comparePainterDepth(a, b) {
  if (a.depth !== b.depth) return a.depth - b.depth;
  if (a.y !== b.y) return a.y - b.y;
  return a.x - b.x;
}

/**
 * Create a chunked spatial hash index for Nation-Mode buildings and construction sites.
 *
 * @param {number} [chunkSize=CHUNK_SIZE] tiles per chunk side
 */
export function createNationSpatialIndex(chunkSize = CHUNK_SIZE) {
  const size = Number.isInteger(chunkSize) && chunkSize > 0 ? chunkSize : CHUNK_SIZE;
  const chunks = new Map();

  let version = 0;
  let totalEntities = 0;
  let rebuildCount = 0;
  let skippedSyncs = 0;
  let lastSignature = null;

  function insertItem(item, isSite) {
    if (!item || typeof item.x !== 'number' || typeof item.y !== 'number') return;
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) return;

    const cx = Math.floor(item.x / size);
    const cy = Math.floor(item.y / size);
    const key = chunkKey(cx, cy);

    let bucket = chunks.get(key);
    if (!bucket) {
      bucket = [];
      chunks.set(key, bucket);
    }

    const bid = item.buildingId ?? null;
    const [fw, fh] = resolveBuildingFootprint(bid);

    bucket.push({
      id: item.id ?? null,
      buildingId: bid,
      x: item.x,
      y: item.y,
      depth: (item.x + fw - 1) + (item.y + fh - 1),
      category: resolveCategory(item, isSite),
      isSite,
      entity: item,
    });
    totalEntities++;
  }

  /**
   * Rebuild all chunk buckets from `buildings` and `sites` in O(N).
   *
   * @param {Array<object>} [buildings]
   * @param {Array<object>} [sites]
   * @returns {number} updated version counter
   */
  function rebuild(buildings, sites, nationVersion = null) {
    chunks.clear();
    totalEntities = 0;

    if (Array.isArray(buildings)) {
      for (let i = 0; i < buildings.length; i++) {
        insertItem(buildings[i], false);
      }
    }

    if (Array.isArray(sites)) {
      for (let i = 0; i < sites.length; i++) {
        insertItem(sites[i], true);
      }
    }

    version++;
    rebuildCount++;
    lastSignature = computeSyncSignature(buildings, sites, nationVersion);
    return version;
  }

  /**
   * O(1) dirty-check sync. Rebuilds only when lengths, `nationVersion`, or sampled IDs/progress change.
   *
   * @param {Array<object>} [buildings]
   * @param {Array<object>} [sites]
   * @param {number|string|null} [nationVersion=null]
   * @returns {boolean} true if a rebuild occurred, false if skipped
   */
  function syncIfChanged(buildings, sites, nationVersion = null) {
    const sig = computeSyncSignature(buildings, sites, nationVersion);
    if (lastSignature !== null && sig === lastSignature) {
      skippedSyncs++;
      return false;
    }
    rebuild(buildings, sites, nationVersion);
    return true;
  }

  /**
   * Query entities overlapping tile range `[minX..maxX, minY..maxY]`
   * sorted in painter's depth order (`(x + fw - 1) + (y + fh - 1)`).
   *
   * @param {number} minX
   * @param {number} maxX
   * @param {number} minY
   * @param {number} maxY
   * @returns {Array<{id:string|null,buildingId:string|null,x:number,y:number,depth:number,category:string,isSite:boolean,entity:object}>}
   */
  function queryRange(minX, maxX, minY, maxY) {
    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minY) ||
      !Number.isFinite(maxY)
    ) {
      return [];
    }

    const x0 = minX <= maxX ? minX : maxX;
    const x1 = minX <= maxX ? maxX : minX;
    const y0 = minY <= maxY ? minY : maxY;
    const y1 = minY <= maxY ? maxY : minY;

    const cx0 = Math.floor(x0 / size);
    const cx1 = Math.floor(x1 / size);
    const cy0 = Math.floor(y0 / size);
    const cy1 = Math.floor(y1 / size);

    const results = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const bucket = chunks.get(chunkKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const entry = bucket[i];
          if (entry.x >= x0 && entry.x <= x1 && entry.y >= y0 && entry.y <= y1) {
            results.push(entry);
          }
        }
      }
    }

    if (results.length > 1) {
      results.sort(comparePainterDepth);
    }
    return results;
  }

  /**
   * Return index performance & occupancy metrics.
   *
   * @returns {{totalEntities:number,chunkCount:number,rebuildCount:number,skippedSyncs:number}}
   */
  function getStats() {
    return {
      totalEntities,
      chunkCount: chunks.size,
      rebuildCount,
      skippedSyncs,
    };
  }

  return {
    get version() {
      return version;
    },
    rebuild,
    syncIfChanged,
    queryRange,
    getStats,
  };
}

/**
 * Ultra-fast 1-path isometric diamond + extruded cap silhouette for strategic zoom (`zoom < 0.62`).
 * Emits minimal Canvas 2D calls with balanced `save`/`restore`, scaling to span `opts.footprint` `[fw, fh]` tiles.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx screen X of footprint centroid
 * @param {number} sy screen Y of footprint centroid
 * @param {string} category nation building category key
 * @param {boolean} [isSite=false] true for active construction sites
 * @param {{footprint?: [number, number]}} [opts={}] optional footprint `[fw, fh]`
 */
export function drawStrategicLodBuilding(ctx, sx, sy, category, isSite = false, opts = {}) {
  if (!ctx || !Number.isFinite(sx) || !Number.isFinite(sy)) return;

  const fp = opts && Array.isArray(opts.footprint) ? opts.footprint : null;
  const fw = fp && typeof fp[0] === 'number' && Number.isFinite(fp[0]) && fp[0] > 0 ? fp[0] : 1;
  const fh = fp && typeof fp[1] === 'number' && Number.isFinite(fp[1]) && fp[1] > 0 ? fp[1] : 1;

  const spanScale = (fw + fh) * 0.5;
  const hw = STRATEGIC_HW * spanScale;
  const hh = STRATEGIC_HH * spanScale;
  const skewX = STRATEGIC_HW * (fw - fh) * 0.5;
  const skewY = STRATEGIC_HH * (fw - fh) * 0.5;

  const shades = isSite
    ? LOD_CATEGORY_SHADES.site
    : LOD_CATEGORY_SHADES[category] || LOD_CATEGORY_SHADES.site;
  const baseCapH = isSite ? STRATEGIC_CAP_SITE : STRATEGIC_CAP_BUILDING;
  const capH = baseCapH * (1 + (Math.max(fw, fh) - 1) * 0.35);

  // Prism vertices: roof diamond (tN, tE, tS, tW) & visible base corners (bE, bS, bW)
  const tNx = sx - skewX, tNy = sy - hh - capH;
  const tEx = sx + hw,    tEy = sy + skewY - capH;
  const tSx = sx + skewX, tSy = sy + hh - capH;
  const tWx = sx - hw,    tWy = sy - skewY - capH;
  const bEx = sx + hw,    bEy = sy + skewY;
  const bSx = sx + skewX, bSy = sy + hh;
  const bWx = sx - hw,    bWy = sy - skewY;

  ctx.save();
  if (isSite) {
    ctx.globalAlpha = 0.85;
  }

  // 1. NW-lit bright roof diamond
  ctx.fillStyle = shades.top;
  ctx.beginPath();
  ctx.moveTo(tNx, tNy);
  ctx.lineTo(tEx, tEy);
  ctx.lineTo(tSx, tSy);
  ctx.lineTo(tWx, tWy);
  ctx.closePath();
  ctx.fill();

  // 2. Mid-tone SW wall (left face)
  ctx.fillStyle = shades.left;
  ctx.beginPath();
  ctx.moveTo(tWx, tWy);
  ctx.lineTo(tSx, tSy);
  ctx.lineTo(bSx, bSy);
  ctx.lineTo(bWx, bWy);
  ctx.closePath();
  ctx.fill();

  // 3. Dark SE wall (right face)
  ctx.fillStyle = shades.right;
  ctx.beginPath();
  ctx.moveTo(tSx, tSy);
  ctx.lineTo(tEx, tEy);
  ctx.lineTo(bEx, bEy);
  ctx.lineTo(bSx, bSy);
  ctx.closePath();
  ctx.fill();

  // 4. Crisp 0.85px dark silhouette outline
  if (typeof ctx.stroke === 'function') {
    ctx.strokeStyle = shades.stroke;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(tNx, tNy);
    ctx.lineTo(tEx, tEy);
    ctx.lineTo(bEx, bEy);
    ctx.lineTo(bSx, bSy);
    ctx.lineTo(bWx, bWy);
    ctx.lineTo(tWx, tWy);
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}
