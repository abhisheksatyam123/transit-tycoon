/**
 * 2D-Sprite WebGPU-only Isometric Renderer (`?renderer=gpu2d`).
 *
 * Keeps 100% of Singularity's hand-crafted 2D SVG & OpenGFX isometric art while moving
 * compositing, terrain/object chunk blitting, instanced vehicle rendering, and time-of-day
 * color grading onto the GPU (native WebGPU only — no Canvas2D world fallback, zero Three.js).
 *
 * Architecture:
 * - Background `#world-gpu2d` canvas renders:
 *     1. Cached 16x16 GroundCache chunks as GPU textures (uploaded only when `_chunkVersions` changes)
 *     2. Cached 8x8 ObjectChunkCache chunks as GPU textures (houses, trees, industries, city buildings)
 *     3. All visible vehicles in 1 instanced GPU draw call via a dynamic 1024x1024 SpriteAtlas
 *     4. Time-of-day sky backdrop + fragment-shader color grading
 * - Foreground transparent 2D overlay canvas (`BaseOverlayRenderer` with `overlayOnly: true`)
 *   renders labels, ghosts, selection highlights, smoke, overlays, and aircraft lazily on demand.
 */
import { BaseOverlayRenderer } from '../renderer/core/baseOverlayRenderer.js';
import { drawBridgeVectorTile } from '../renderer/sprites/bridgeVector.js';
import { setPeriodTheme, periodThemeFromState, periodThemeActive, setPeriodEra, periodEraFromState } from '../renderer/effects/periodTheme.js';
import { GroundCache } from '../renderer/terrain/groundCache.js';
import { drawGround } from '../renderer/terrain/terrain.js';
import { drawTransport, drawTramOverlay } from '../renderer/transport/transport.js';
import { drawNetTile } from '../renderer/net/drawTile.js';
import { setSpriteLod } from '../renderer/sprites/canvas.js';
import { ObjectChunkCache } from '../renderer/core/objectCache.js';
import { drawObject, resolveRoadSegmentPose, computeRoadVehicleMotion } from '../renderer/terrain/objects.js';
import { computeTrainMotion } from '../renderer/transport/trainAnim.js';
import { computeShipMotion } from '../renderer/transport/shipAnim.js';
import { isReduceMotion } from '../renderer/transport/vehicleFx.js';
import '../renderer/city/cityBuildings.js';
import { vehicleSprite } from '../renderer/sprites/vehicles.js';
import { shipSegmentSprite } from '../renderer/sprites/ships.js';
import { vectorShipSprite } from '../renderer/canvasArt/vehicles/shipArt.js';
import { angleToBin, resolveHeadingAngle } from '../renderer/canvasArt/isoAngle.js';
import { playerVehicleColour } from '../renderer/core/palette.js';
import { getSeason, getWinterBlend } from '../renderer/canvasArt/infrastructure/groundArt.js';
import { getActiveLightingHour, hourFromTick, sampleTimeOfDayGrade } from '../renderer/effects/timeOfDayGrade.js';
import { nightEmissiveFactor } from '../renderer/effects/colorGradePass.js';
import { invalidateNet, invalidateNetArea, netEdgeTilesInArea } from '../renderer/net/index.js';
import { setPoseMap, smoothPose, poseCovered, angleFromBit } from '../renderer/net/pose.js';
import { loadTransparency, tileTransparency, catenaryAlpha } from '../renderer/core/transparency.js';
import { drawTrackDecor } from '../renderer/transport/trackDecor.js';
import { catenaryPiecesByTile, drawCatenaryPiece } from '../renderer/transport/catenary.js';
import { drawHighSpeedViaducts } from '../renderer/sprites/viaductRail.js';
import { drawBridgeWaterShadow } from '../renderer/layers/waterLife.js';
import { classAlpha } from '../renderer/core/transparency.js';
import { WorldSprites } from './worldSprites.js';
import { shouldHidePeopleSprites } from '../simulation/core/settings.js';
import { setHidePeopleSprites } from '../renderer/city/streetLife.js';
import { isArctic, snowLineOf, isTropic, isToyland } from '../simulation/world/climate.js';
import { setArcticClimate } from '../renderer/pack/arctic.js';
import { setTropicClimate } from '../renderer/pack/tropic.js';
import { setToylandClimate, toylandState, drawToylandIndustryGround } from '../renderer/pack/toyland.js';
import { industryAnimState } from '../renderer/pack/industries.js';
import { ensureClimatePack } from '../renderer/pack/index.js';
import { HALF_W, HALF_H, HEIGHT_STEP } from '../renderer/core/iso.js';
import { QuadBatch, FLOATS_PER_QUAD } from './quadBatch.js';
import { CHUNK_SIZE, getChunkVersion } from '../simulation/world/map.js';
import { villageGroundKey } from '../renderer/civ/civVillageGround.js';
import { SpriteAtlas } from './spriteAtlas.js';
import { prepareCivGpuBatch, submitPreparedCivGpuBatch } from './civGpuBatcher.js';
/** GPU strategic markers for Civ units; off because the overlay already draws every unit (see render()). */
const CIV_GPU_LOD_MARKERS = false;
/** Building tiles redrawn per frame over vehicles, signals, walkers and wires (they share the atlas pages). */
const MAX_OCCLUDERS = 256;
import { ChunkTextureCache } from './chunkTextureCache.js';
import { CityAtlas } from './cityAtlas.js';
import { TerrainGpuPass } from './terrainGpu.js';
import { resolvePixelArtScale } from './pixelArt.js';
import { WorldInstancer } from './worldInstancer.js';
import { NetworkGpuPass, isPlainNetTile } from './networkGpu.js';
import { netActive } from '../renderer/net/state.js';
import { netDrawsSurface } from '../renderer/net/drawTile.js';
import { packActive } from '../renderer/pack/state.js';
import { campaignCivEraIndex } from '../simulation/civ/economy/campaignCiv.js';
import { createWebGpu2DBackend, WebGpuUnavailableError } from './webgpuBackend.js';

const DEMAND_EVENTS = ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'wheel', 'touchstart', 'touchmove', 'resize', 'contextmenu'];

function lerpHexRgb(a, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

/**
 * Deterministic time-of-day sky/void backdrop gradient stops blended by `emissiveStrength`.
 * @param {number} emissiveStrength
 * @returns {{topColor:string,bottomColor:string}}
 */
export function skyBackdropColors(emissiveStrength) {
  const e = Number.isFinite(Number(emissiveStrength)) ? Math.max(0, Math.min(1, Number(emissiveStrength))) : 0;
  const DAY_TOP = [0x1c, 0x2a, 0x3a];
  const DAY_BOT = [0x10, 0x19, 0x26];
  const DUSK_TOP = [0x23, 0x1f, 0x2e];
  const DUSK_BOT = [0x11, 0x14, 0x20];
  const NIGHT_TOP = [0x09, 0x10, 0x1e];
  const NIGHT_BOT = [0x04, 0x07, 0x0e];
  if (e <= 0.45) {
    const t = e / 0.45;
    return { topColor: lerpHexRgb(DAY_TOP, DUSK_TOP, t), bottomColor: lerpHexRgb(DAY_BOT, DUSK_BOT, t) };
  }
  const t = (e - 0.45) / 0.55;
  return { topColor: lerpHexRgb(DUSK_TOP, NIGHT_TOP, t), bottomColor: lerpHexRgb(DUSK_BOT, NIGHT_BOT, t) };
}

function hexToRgb01(hex, fallback) {
  if (typeof hex !== 'string' || hex.length < 7 || hex[0] !== '#') return fallback;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return fallback;
  return [r / 255, g / 255, b / 255];
}

function skyClearColor(emissive) {
  const e = Math.max(0, Math.min(1, Number(emissive) || 0));
  const day = [0x1c / 255, 0x2a / 255, 0x3a / 255];
  const night = [0x09 / 255, 0x10 / 255, 0x1e / 255];
  return [
    day[0] + (night[0] - day[0]) * e,
    day[1] + (night[1] - day[1]) * e,
    day[2] + (night[2] - day[2]) * e,
    1,
  ];
}

/**
 * GroundCache for the native WebGPU terrain path: the terrain base (grass/water/slopes/canal) is drawn by
 * TerrainGpuPass in WGSL, so chunks only bake the TRANSPARENT network overlay (road/rail/station/bridge ground,
 * tram, ribbons). Lock tiles keep the legacy opaque ground (lock walls live in drawGround).
 */
/** W8: tile whose plain road/rail ribbon is drawn natively by NetworkGpuPass (never stations/bridges/crossings/locks/viaducts). */
function gpuNetCovered(map, t, x, y) {
  return !!t && netActive() && !packActive() && isPlainNetTile(t) && netDrawsSurface(map, t, x, y);
}

/**
 * Conservative "provably paints nothing" test for one chunk in the native-terrain
 * stepJob below. A tile contributes canvas pixels only via: lock (drawGround),
 * drawTransport (station/depot grounds need tile.building; road/rail/trk need the
 * matching fields; overBridge/bridgeDeck route to the objects pass, never here;
 * a bare tile with no road/rail/trk/building/station falls through every branch —
 * drawTransportRoad's final else-if chain draws nothing when rail/road/station
 * are all absent), tram overlay (tile.tram), and net ribbons over the chunk's
 * road/rail tile list (job.roads, which includes the 1-tile ring). Roads entirely
 * covered by the native NetworkGpuPass are also canvas-free. Terrain-only tiles
 * (grass/water/forest/buildings) paint nothing here: buildings are the objects
 * pass, terrain base is the WGSL pass.
 * @param {GroundCache} cache the NativeTerrainGroundCache instance
 * @param {{cx:number, cy:number, roads:number[]}} job
 * @returns {boolean}
 */
function nativeChunkProvablyEmpty(cache, job) {
  const m = cache.map;
  if (!m || !m.tiles || !job) return false;
  const x0 = job.cx * 16, y0 = job.cy * 16; // CHUNK = 16 (groundCache.js)
  const x1 = Math.min(m.width, x0 + 16) - 1, y1 = Math.min(m.height, y0 + 16) - 1;
  // any net ribbon tile (interior + ring) that the native network does not fully own
  // still paints onto this chunk's canvas.
  for (let i = 0; i < job.roads.length; i += 2) {
    const x = job.roads[i], y = job.roads[i + 1];
    const rt = m.tiles[y * m.width + x];
    if (cache.nativeNetwork) {
      if (gpuNetCovered(m, rt, x, y) || (rt && !rt.road && !rt.rail && rt.bridgeDeck === undefined)) continue;
    }
    return false; // may paint a ribbon here
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = m.tiles[y * m.width + x];
      if (!t) continue;
      if (t.lock || t.tram || t.road || t.rail || t.trk || t.bridgeDeck !== undefined || t.building) return false;
    }
  }
  return true;
}

class NativeTerrainGroundCache extends GroundCache {
  constructor() { super(); this.nativeTerrain = false; this.nativeNetwork = false; }
  /**
   * Start a chunk job, marking it empty when native terrain provably paints
   * nothing there. Empty jobs finish instantly (no canvas paint, no upload);
   * signature/scale invalidation is untouched — becoming non-empty changes the
   * signature, so the next draw() rebuilds normally.
   * @param {number} cx
   * @param {number} cy
   * @param {number} sig
   */
  startJob(cx, cy, sig) {
    const job = super.startJob(cx, cy, sig);
    if (this.nativeTerrain && nativeChunkProvablyEmpty(this, job)) job.empty = true;
    return job;
  }
  /** Empty native jobs complete immediately without painting tiles. */
  stepJob(job, deadline) {
    if (this.nativeTerrain && job.empty) { job.k = job.order.length; job.r = job.roads.length; return true; }
    if (!this.nativeTerrain) return super.stepJob(job, deadline);
    const m = this.map, ctx = job.ctx, order = job.order;
    setSpriteLod(job.scale);
    while (job.k < order.length) {
      if (job.k > 0 && performance.now() >= deadline) break;
      const x = order[job.k], y = order[job.k + 1];
      job.k += 2;
      const tile = m.tiles[y * m.width + x];
      const sx = (x - y) * HALF_W, sy = (x + y) * HALF_H;
      if (tile.bridgeDeck !== undefined) drawBridgeWaterShadow(ctx, m, x, y, sx, sy - this.heights.centerH(x, y) * HEIGHT_STEP);
      const c = this.heights.tileCorners(x, y);
      if (tile.lock) drawGround(ctx, m, x, y, sx, sy, 0, c, this.heights, this.activeWinterBlend());
      drawTransport(ctx, tile, sx, sy, c, m, x, y);
      if (tile.tram) drawTramOverlay(ctx, tile, sx, sy, c);
    }
    const roads = job.roads;
    while (job.k >= order.length && job.r < roads.length) {
      if (job.r > 0 && performance.now() >= deadline) break;
      const x = roads[job.r], y = roads[job.r + 1];
      job.r += 2;
      if (this.nativeNetwork) { // NetworkGpuPass owns plain ribbons (and their spill-over ring tiles); the rest stays canvas
        const rt = m.tiles[y * m.width + x];
        if (gpuNetCovered(m, rt, x, y) || (rt && !rt.road && !rt.rail && rt.bridgeDeck === undefined)) continue;
      }
      drawNetTile(ctx, m, x, y, (x - y) * HALF_W, (x + y) * HALF_H, this.heights);
    }
    return job.k >= order.length && job.r >= roads.length;
  }
  /**
   * Empty native chunks finish as canvas-less records: nothing to upload or draw
   * (the WGSL terrain is underneath). This override (not base GroundCache.finishJob,
   * which knows nothing of `empty`) releases the old canvas and the job canvas,
   * then stores a canvas-less record; Gpu2DRenderer.onDrawChunk skips the sync
   * for such records. Signature/scale are preserved so rebuilds still trigger.
   * @param {any} job
   * @param {boolean} [skipBands]
   */
  finishJob(job, skipBands = false) {
    if (this.nativeTerrain && job.empty) {
      const old = this.chunks[job.idx];
      if (old && old.canvas) { old.canvas.width = 0; old.canvas.height = 0; }
      if (job.canvas) { job.canvas.width = 0; job.canvas.height = 0; }
      if (job.placeholderCanvas) { job.placeholderCanvas.width = 0; job.placeholderCanvas.height = 0; job.placeholderCanvas = null; }
      this.jobs.delete(job.idx);
      this.chunks[job.idx] = { canvas: null, wx: job.wx, wy: job.wy, ww: job.ww, wh: job.wh, sig: job.stale ? -1 : job.sig, cver: job.cver, scale: job.scale, used: this.frame, paint: null, empty: true };
      if (this.perf) this.perf.built++;
      return this.chunks[job.idx];
    }
    return super.finishJob(job, skipBands);
  }
  /** No opaque coloured stand-in: the WGSL terrain is already underneath. */
  placeholder(ctx, cx, cy) {
    if (!this.nativeTerrain) return super.placeholder(ctx, cx, cy);
  }
}

// Test seam (no production effect): lets tools/combat drive the real native cache.
export { NativeTerrainGroundCache, nativeChunkProvablyEmpty };

function camMovedBudget(lastKey, cam) { return lastKey !== cam.x.toFixed(2) + ':' + cam.y.toFixed(2) + ':' + cam.zoom.toFixed(4) + ':' + cam.viewW + 'x' + cam.viewH; }

export class Gpu2DRenderer extends BaseOverlayRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {any} game
   * @param {{ secondary?: boolean, fixedView?: boolean, heights?: any }} [opts]
   */
  constructor(canvas, game, opts = {}) {
    super(canvas, game, { ...opts, overlayOnly: true, _deferSetGame: true });
    this.backend = null;
    this._gpuBackend = null;
    this._destroyed = false;
    this.gpuTimes = { overlay: 0, world: 0, calls: 0, quads: 0, uploads: 0 };

    this.gpuCanvas = document.createElement('canvas');
    this.gpuCanvas.id = 'world-gpu2d';
    const rect0 = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    const dpr0 = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const initW = Math.max(1, Math.round((rect0?.width || canvas.clientWidth || canvas.width || 300) * dpr0));
    const initH = Math.max(1, Math.round((rect0?.height || canvas.clientHeight || canvas.height || 150) * dpr0));
    this.gpuCanvas.width = initW;
    this.gpuCanvas.height = initH;
    this.gpuCanvas.style.cssText = canvas.style?.cssText || '';
    this.gpuCanvas.className = canvas.className || '';
    canvas.parentElement?.insertBefore(this.gpuCanvas, canvas);
    this.gpuCanvas.style.position = 'absolute';
    this.gpuCanvas.style.top = '0';
    this.gpuCanvas.style.left = '0';
    this.gpuCanvas.style.pointerEvents = 'none';
    this.gpuCanvas.style.zIndex = '0';
    if (canvas.style) {
      if (!canvas.style.position) canvas.style.position = 'relative';
      canvas.style.zIndex = '1';
      canvas.style.background = 'transparent';
    }

    this._groundCache = new NativeTerrainGroundCache();
    this._terrainGpu = null; this._networkGpu = null;
    /** W6a: transparent ground-decal canvas (village plazas/footpaths) uploaded as one GPU quad under shadows/sprites. */
    this.groundDecalCanvas = null; this.groundDecalCtx = null; this._decalTex = null; this._decalDirty = false; this._decalCam = null;
    this._objCache = new ObjectChunkCache();
    this._chunkQuad = new QuadBatch(1);
    this._vehicleBatch = new QuadBatch(1024);
    this._civBatch = new QuadBatch(512);
    this._visGround = [];
    this._visObj = [];
    this._depthOps = [];
    this._frontByDiag = new Map();
    this._occluderCache = new Map();
    this._chunkTex = null;
    this._worldSprites = new WorldSprites();
    this._cityAtlas = null;
    this._atlas = null;
    this._spriteCanvasIds = new WeakMap();
    this._nextSpriteId = 0;
    this._sizeKey = '';
    this._demandDirty = true;
    this._gpuFatalError = null;
    this._gpuRecovering = false;
    this._gpuInitInFlight = false;
    this._gpuRecovering = false;
    this._lastCamKey = '';
    this._lastTick = -1;
    this._demandCleanups = [];
    this._unloading = false;
    this._deviceLostRetries = 0;
    this._reinitTimer = null;
    this._initOpts = opts;

    this._initDemand();
    this.setGame(game);

    this.ready = this._initBackend(opts);
  }

  /** Telemetry for browser QA: proves native terrain + GPU world instancing are actually active. */
  get stats() {
    const w = this._worldGpu;
    const n = this._networkGpu;
    return {
      nativeTerrain: !!this._terrainGpu,
      nativeNetwork: !!this._networkGpu,
      gpuNetworkVerts: n ? n.vertexCount : 0,
      gpuNetworkTris: n ? n.triangles : 0,
      gpuWorldInstancer: !!w,
      gpuWorldInstances: w ? w.stats.instances : 0,
      gpuWorldShadows: w ? w.stats.shadows : 0,
      gpuWorldDraws: w ? w.stats.draws : 0,
      gpuAtlasPages: w ? w.stats.pages : 0,
      gpuAtlasSprites: w ? w.stats.sprites : 0,
    };
  }

  // True whenever no usable WebGPU world backend exists: boot/reinit in flight,
  // device-lost recovery pending (1.2s timer), backend lost, or terminal fatal.
  // The sim loop must return speed 0 while this is true (no blind ticks / fast-forward).
  get gpuUsable() {
    if (this._gpuFatalError || this._gpuRecovering || this._gpuInitInFlight || this._reinitTimer) return false;
    const be = this._gpuBackend;
    return !!(be && !be.isLost && this._worldGpu && this._terrainGpu && this._networkGpu);
  }

  get ground() {
    return this._groundCache;
  }

  set ground(v) {
    this._groundCache = v;
  }

  async _initBackend(opts) {
    const diag = globalThis.__ttDiag || '';
    // WebGPU-only: no Canvas world fallback on any platform (incl. Apple/mobile, whose
    // blank-upload quirk is handled inside the GPU upload paths + probe). Fail loudly instead.
    if (this._gpuInitInFlight) return this._gpuInitPromise;
    this._gpuInitInFlight = true;
    const run = this._initBackendInner(opts, diag);
    this._gpuInitPromise = run.finally(() => { this._gpuInitInFlight = false; this._gpuInitPromise = null; });
    return this._gpuInitPromise;
  }
  async _initBackendInner(opts, diag) {
    const onDeviceLost = (info) => {
      if (this._destroyed || this._unloading) return;
      // reason 'destroyed' = device.destroy() called by our own teardown/replacement: not a failure, never recover/fatal.
      if (info?.reason === 'destroyed') return;
      this._gpuRecovering = true; // pause sim immediately, including the 1.2s wait before reinit
      this._gpuBackend = null;
      this._chunkTex = null; this._cityAtlas = null;
      try { this._terrainGpu?.markUnloading?.(); } catch {}
      try { this._networkGpu?.markUnloading?.(); } catch {}
      this._terrainGpu = null; this._networkGpu = null;
      // Never call .destroy() on a lost queue (can panic Firefox in-process wgpu with QueueId error).
      try { this._worldGpu?.markUnloading?.(); } catch {}
      this._worldGpu = null;
      this.gpuInstancer = null;
      if (this._groundCache && 'nativeTerrain' in this._groundCache) { this._groundCache.nativeTerrain = false; this._groundCache.nativeNetwork = false; }
      this._atlas = null;
      this._clearOccluders();
      // Cap automatic device re-creation and wait until visible to avoid churning QueueId epochs.
      if (!this._reinitTimer && (this._deviceLostRetries || 0) < 2) {
        this._deviceLostRetries = (this._deviceLostRetries || 0) + 1;
        this._reinitTimer = setTimeout(() => {
          this._reinitTimer = null;
          if (this._destroyed || this._unloading || this._gpuFatalError) { this._gpuRecovering = false; return; }
          if (typeof document !== 'undefined' && document.hidden) { // stay recovering; retry when visible again
            const onVis = () => { if (document.hidden || this._destroyed || this._unloading) return;
              document.removeEventListener('visibilitychange', onVis);
              this._initBackend(this._initOpts || {}).catch((e)=>{ if(!this._destroyed && !this._unloading) this._enterGpuFatal(e); }); };
            document.addEventListener('visibilitychange', onVis); return;
          }
          this._initBackend(this._initOpts || {}).catch((e)=>{ if(!this._destroyed && !this._unloading) this._enterGpuFatal(e); });
        }, 1200);
      } else if ((this._deviceLostRetries || 0) >= 2) {
        this._enterGpuFatal(new WebGpuUnavailableError('device-lost','WebGPU device was lost and could not be recreated. Your game session is preserved; reload to resume.'));
      }
    };
    let be;
    try {
      be = await createWebGpu2DBackend(this.gpuCanvas, { onDeviceLost });
    } catch (err) {
      const e = err instanceof WebGpuUnavailableError ? err : new WebGpuUnavailableError('device-unavailable', String(err?.message || err), err);
      if (this._destroyed) { be?.dispose?.(); return; }
      this._enterGpuFatal(e);
      throw e; // boot path (createGpu2DRenderer) must fail; mid-game reinit path catches via _enterGpuFatal
    }
    if (!be || be.kind !== 'webgpu' || !be.device || !be.runInPass || !be.format) {
      const e = new WebGpuUnavailableError('device-unavailable','WebGPU backend did not provide a usable device/render pass.');
      this._enterGpuFatal(e); throw e;
    }
    globalThis.__ttTrace?.('renderer: backend ready', { diag, canvasW: this.gpuCanvas.width, canvasH: this.gpuCanvas.height });
    if (this._destroyed) {
      be.dispose?.();
      return;
    }
    this._gpuBackend = be;
    // Never reuse a texture from a lost device.
    this._decalTex = null;
    this._decalCam = null;
    this._decalDirty = false;
    this.backend = 'webgpu';
    this._deviceLostRetries = 0;
    this._chunkTex = new ChunkTextureCache(be, 128);
    this._cityAtlas = new CityAtlas(be);
    this._terrainGpu?.dispose();
    this._terrainGpu = null;
    this._networkGpu?.dispose();
    this._networkGpu = null;
    try { this._worldGpu?.dispose(); } catch {}
    this._worldGpu = null;
    this.gpuInstancer = null;
    try {
      this._worldGpu = new WorldInstancer(be.device, be.format);
      this.gpuInstancer = this._worldGpu;
      this._terrainGpu = new TerrainGpuPass(be.device, be.format);
      if (this._groundCache && 'nativeTerrain' in this._groundCache) { this._groundCache.nativeTerrain = true; this._groundCache.invalidate?.(); }
      this._networkGpu = new NetworkGpuPass(be.device, be.format);
      if (this._groundCache && 'nativeNetwork' in this._groundCache) { this._groundCache.nativeNetwork = true; this._groundCache.invalidate?.(); }
    } catch (e) {
      const err = new WebGpuUnavailableError('device-unavailable','WebGPU world rendering passes failed to initialise: '+(e?.message||e), e);
      try{this._worldGpu?.dispose?.();}catch{} this._worldGpu=null; this.gpuInstancer=null;
      this._enterGpuFatal(err); throw err;
    }
    if (!this._worldGpu || !this._terrainGpu || !this._networkGpu) {
      const err = new WebGpuUnavailableError('device-unavailable','WebGPU world rendering passes are unavailable.');
      this._enterGpuFatal(err); throw err;
    }
    this._gpuFatalError = null;
    this._atlas = new SpriteAtlas(be, { atlasSize: 2048, cellSize: 128 });
    this._sizeKey = '';
    this._syncSize();
    if (typeof window !== 'undefined') {
      window.__gpuBackend = this.backend;
      window.__pixelScale = this._pixelScale || resolvePixelArtScale();
      window.__setPixelArt = (scale) => {
        const sc = Math.max(1, Math.min(4, Math.round(Number(scale) || 1)));
        this._pixelScale = sc;
        window.__pixelScale = sc;
        this._sizeKey = '';
        this._syncSize();
        this._demandDirty = true;
      };
    }
    this._demandDirty = true;
    this._scheduleChunkWarmup();
  }


  // Terminal (unrecoverable) GPU failure: show DOM error, stop world rendering, never Canvas. Idempotent.
  _enterGpuFatal(err) {
    if (this._gpuFatalError || this._destroyed) return;
    this._gpuFatalError = err instanceof WebGpuUnavailableError ? err : new WebGpuUnavailableError('device-lost', String(err?.message || err), err);
    this._gpuRecovering = false;
    if (this._reinitTimer) { clearTimeout(this._reinitTimer); this._reinitTimer = null; }
    this._gpuBackend = null; this._chunkTex = null; this._cityAtlas = null; this._atlas = null;
    try { this._terrainGpu?.markUnloading?.(); } catch {}
    try { this._networkGpu?.markUnloading?.(); } catch {}
    try { this._worldGpu?.markUnloading?.(); } catch {}
    this._terrainGpu = null; this._networkGpu = null; this._worldGpu = null; this.gpuInstancer = null;
    if (this._groundCache && 'nativeTerrain' in this._groundCache) { this._groundCache.nativeTerrain = false; this._groundCache.nativeNetwork = false; }
    globalThis.__ttTrace?.('renderer: gpu fatal', { kind: this._gpuFatalError.kind, message: this._gpuFatalError.message });
    try { globalThis.__showWebGpuError?.(this._gpuFatalError); } catch {}
    try { window.__gpuFatalError = this._gpuFatalError; } catch {}
  }

  // Spread first-frame chunk builds/uploads over idle time instead of one 200ms+ frame.
  _scheduleChunkWarmup() {
    if (typeof requestIdleCallback !== 'function' || !this.game?.state?.map || this._warmupTimer) return;
    const step = (deadline) => {
      this._warmupTimer = null;
      if (this._destroyed || this._unloading || document.hidden) return;
      const t0 = performance.now();
      try { this.render(0, { paused: true }); } catch { return; }
      // First slices also compile WebGPU pipelines for later encoders; budget them separately.
      const budget = this._warmupSeen ? 8 : 24;
      this._warmupSeen = true;
      // One small slice per idle callback keeps pipeline/chunk warmup off the interactive frame.
      if ((performance.now() - t0) < budget && deadline.timeRemaining() > 2 &&
          ((this._groundCache?.pending || 0) > 0 || (this._objCache?.stats?.stale > 0) || (this._objCache?.stats?.live > 0))) {
        this._warmupTimer = requestIdleCallback(step, { timeout: 50 });
      }
    };
    this._warmupTimer = requestIdleCallback(step, { timeout: 50 });
  }

  _initDemand() {
    if (typeof window === 'undefined') return;
    const poke = () => { this._demandDirty = true; };
    for (const ev of DEMAND_EVENTS) {
      window.addEventListener(ev, poke, { passive: true });
      this._demandCleanups.push(() => window.removeEventListener(ev, poke));
    }
    const onUnload = () => {
      // Stop ALL future WebGPU queue submissions immediately (backend + instancer + terrain/network),
      // and cancel any pending device-lost retry timer, without calling unconfigure()/destroy() inside
      // beforeunload/pagehide: Firefox 154 Linux (in-process wgpu) panics on PWebGPU teardown (QueueId crash).
      this._unloading = true;
      if (this._reinitTimer) {
        clearTimeout(this._reinitTimer);
        this._reinitTimer = null;
      }
      try { this._worldGpu?.markUnloading?.(); } catch {}
      try { this._terrainGpu?.markUnloading?.(); } catch {}
      try { this._networkGpu?.markUnloading?.(); } catch {}
      this._worldGpu = null;
      this.gpuInstancer = null;
      this._terrainGpu = null;
      this._networkGpu = null;
      this._gpuBackend?.markUnloading?.();
      this._gpuBackend = null;
    };
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    this._demandCleanups.push(() => window.removeEventListener('pagehide', onUnload));
    this._demandCleanups.push(() => window.removeEventListener('beforeunload', onUnload));
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      const onVis = () => {
        if (!document.hidden) this._demandDirty = true;
      };
      document.addEventListener('visibilitychange', onVis);
      this._demandCleanups.push(() => document.removeEventListener?.('visibilitychange', onVis));
    }
  }

  shareHeights(main) {
    super.shareHeights(main);
    if (this._groundCache && this.game?.state?.map) {
      this._groundCache.reset(this.game.state.map, this.heights);
    }
  }

  setGame(game) {
    super.setGame(game);
    this._decalCam = null;
    this._decalDirty = false;
    const st = game?.state;
    if (!st?.map) return;
    setPoseMap(st.map);
    setHidePeopleSprites(shouldHidePeopleSprites(st) || Boolean(st?.settings?.civRtsMode));
    // the climate tests take the whole state; the pack loader takes the climate id ('temperate' loads nothing)
    setArcticClimate(isArctic(st), snowLineOf(st));
    setTropicClimate(isTropic(st), st.map);
    setToylandClimate(isToyland(st), st.map);
    ensureClimatePack(st.mapgen?.climate);
    this._groundCache.reset(st.map, this.heights);
    this._objCache.bind(st.map);
    this._clearOccluders();
    this._chunkTex?.clear();
    this._worldSprites.invalidate();
    this._cityAtlas?.clear();
    this._demandDirty = true;
  }

  _clearOccluders() {
    if (!this._occluderCache) return;
    for (const rec of this._occluderCache.values()) {
      if (rec.canvas) rec.canvas.width = 0;
    }
    this._occluderCache.clear();
  }

  /**
   * Object sprite (trees, houses, industries) of one tile as a canvas + world rect, for the Civ overlay to draw in
   * front of units. Null when the tile has no object or before the first GPU frame.
   * @param {number} tx
   * @param {number} ty
   */
  civOccluderAt(tx, ty) {
    const a = this._occArgs;
    const map = this.game?.state?.map;
    if (!a || !map || tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;
    const t = map.tiles[ty * map.width + tx];
    if (!t) return null;
    // trees are interactive groves drawn by the overlay pass, never occluders
    if (!t.building && !t.object) return null;
    if (t.building && t.building.type === 'field') return null;
    return this._getOccluder(map, tx, ty, t, a.objKey, a.occScale, a.indLookup, a.waterAt, a.fieldAt, a.tr);
  }

  _getOccluder(map, tx, ty, t, objKey, scale, indLookup, waterAt, fieldAt, tr) {
    const ti = ty * map.width + tx;
    const ver = getChunkVersion(map, tx >> 4, ty >> 4);
    const sig = `${objKey}:${ver}:${scale}`;
    let entry = this._occluderCache.get(ti);
    if (entry && entry.sig === sig) {
      entry.lastUsed = this.frame;
      return entry;
    }
    const OCC_W = 144, OCC_H = 224, AX = 72, AY = 180;
    const cw = Math.max(1, Math.round(OCC_W * scale));
    const ch = Math.max(1, Math.round(OCC_H * scale));
    let canvas = entry?.canvas;
    if (!canvas) {
      canvas = document.createElement('canvas');
    }
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const c = canvas.getContext('2d');
    if (!c) return null;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, OCC_W, OCC_H);
    const alpha = tr ? tileTransparency(t, tr) : 1;
    if (alpha <= 0) return null;
    if (alpha < 1) c.globalAlpha = alpha;
    toylandState.groundDone = toylandState.on; // the ground is already in the chunk
    drawObject(c, t, tx, ty, AX, AY, indLookup, waterAt, fieldAt, null);
    toylandState.groundDone = false;
    if (alpha < 1) c.globalAlpha = 1;
    const p = this.tileCenterScreen(tx, ty);
    entry = {
      canvas,
      sig,
      scale,
      lastUsed: this.frame,
      rec: { wx: p.x - AX, wy: p.y - AY, ww: OCC_W, wh: OCC_H },
    };
    this._occluderCache.set(ti, entry);
    if (this._occluderCache.size > MAX_OCCLUDERS + 64) { // shared by world-sprite occluders and Civ unit occluders
      let oldestKey = -1, oldestFrame = Infinity;
      for (const [k, v] of this._occluderCache) {
        if (v.lastUsed < oldestFrame) { oldestFrame = v.lastUsed; oldestKey = k; }
      }
      if (oldestKey >= 0) {
        const old = this._occluderCache.get(oldestKey);
        if (old?.canvas) old.canvas.width = 0;
        this._occluderCache.delete(oldestKey);
      }
    }
    return entry;
  }

  invalidateGround(area = null, netKind = null) {
    super.invalidateGround(area, netKind);
    this._decalCam = null;
    this._decalDirty = false;
    this._worldSprites?.invalidate();
    this._terrainGpu?.markDirty();
    this._networkGpu?.markDirty();
    const ground = this.ground || this._groundCache;
    const objCache = this.objCache || this._objCache;
    if (area) {
      ground?.invalidate?.(area);
      objCache?.invalidate?.(area);
      this._clearOccluders();
      const map = this.game?.state?.map;
      if (map) {
        if (netKind) invalidateNetArea(netKind, area, map);
        else {
          invalidateNetArea('rail', area, map);
          invalidateNetArea('road', area, map);
        }
        const edge = netEdgeTilesInArea(area, map);
        if (edge) ground?.invalidate?.(edge);
      }
    } else {
      ground?.invalidate?.();
      objCache?.invalidate?.();
      this._clearOccluders();
      invalidateNet();
    }
    this._demandDirty = true;
  }

  resize() {
    super.resize();
    this._syncSize();
    this._demandDirty = true;
  }

  _syncSize() {
    const w = this.canvas.width | 0;
    const h = this.canvas.height | 0;
    if (!w || !h) return false;
    const pxScale = this._pixelScale || resolvePixelArtScale();
    this._pixelScale = pxScale;
    const gw = pxScale > 1 ? Math.max(1, Math.round(this.camera.viewW / pxScale)) : w;
    const gh = pxScale > 1 ? Math.max(1, Math.round(this.camera.viewH / pxScale)) : h;
    const key = w + 'x' + h + ':' + gw + 'x' + gh + ':' + pxScale;
    if (key === this._sizeKey) return false;
    this._sizeKey = key;
    this.gpuCanvas.style.width = this.camera.viewW + 'px';
    this.gpuCanvas.style.height = this.camera.viewH + 'px';
    this.gpuCanvas.style.imageRendering = pxScale > 1 ? 'pixelated' : 'auto';
    this._gpuBackend?.resize(gw, gh);
    this._demandDirty = true;
    return true;
  }

  /** Cache both populated and empty decals. A cache hit must not redirect paint to the UI overlay. */
  beginGroundDecal(cam) {
    const state = this.game.state;
    const w = this.canvas.width | 0, h = this.canvas.height | 0;
    if (!state.settings?.civRtsMode || !w || !h || !this._gpuBackend) return null;
    const prev = this._decalCam;
    const key = villageGroundKey(state);
    // Terrain changes affect water clipping and elevation. Include neighbouring chunks for links and yards.
    const range = cam.visibleTileRange();
    let terrain = '';
    for (let y = Math.floor(range.y0 / CHUNK_SIZE) - 1; y <= Math.floor(range.y1 / CHUNK_SIZE) + 1; y++) {
      for (let x = Math.floor(range.x0 / CHUNK_SIZE) - 1; x <= Math.floor(range.x1 / CHUNK_SIZE) + 1; x++) {
        terrain += getChunkVersion(state.map, x, y) + ',';
      }
    }
    if (prev && prev.map === state.map && prev.key === key && prev.terrain === terrain &&
        prev.x === cam.x && prev.y === cam.y && prev.zoom === cam.zoom && prev.viewW === cam.viewW &&
        prev.viewH === cam.viewH && prev.w === w && prev.h === h && prev.dpr === this.dpr) return null;
    this._decalCam = null;
    this._decalDirty = false;
    if (!this.groundDecalCanvas) {
      this.groundDecalCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      this.groundDecalCtx = null;
    }
    const cv = this.groundDecalCanvas;
    if (!cv) return null;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; this.groundDecalCtx = null; }
    if (!this.groundDecalCtx) this.groundDecalCtx = cv.getContext('2d');
    const c = this.groundDecalCtx;
    if (!c) return null;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._decalDirty = true;
    this._demandDirty = true;
    this._decalCam = { x: cam.x, y: cam.y, zoom: cam.zoom, viewW: cam.viewW, viewH: cam.viewH,
      w, h, dpr: this.dpr, map: state.map, key, terrain, drawn: false };
    return c;
  }

  _drawGroundDecal() {
    const tex = this._decalTex, c = this._decalCam;
    if (!tex || !c?.drawn || !this._gpuBackend) return;
    this._chunkQuad.clear();
    this._chunkQuad.push(c.x - c.viewW / (2 * c.zoom), c.y - c.viewH / (2 * c.zoom), c.viewW / c.zoom, c.viewH / c.zoom, 0, 0, 1, 1, 1, 1, 1, 1);
    this._gpuBackend.drawBatch(tex, this._chunkQuad.activeView(), 1);
  }

  _drawSingleChunkQuad(tex, rec) {
    if (!tex || !this._gpuBackend) return;
    this._chunkQuad.clear();
    this._chunkQuad.push(rec.wx, rec.wy, rec.ww, rec.wh, 0, 0, 1, 1, 1, 1, 1, 1);
    this._gpuBackend.drawBatch(tex, this._chunkQuad.activeView(), 1);
  }

  render(dt = 0, opts = null) {
    if (this._destroyed || this._unloading) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const state = this.game?.state;
    if (!state?.map) return;

    const isPaused = Boolean((typeof opts === 'boolean' ? opts : opts?.paused) || state?.paused);
    // Fatal GPU state (boot failure or unrecoverable device loss): draw nothing, never Canvas.
    // DOM error overlay + sim freeze are handled by main.js via __showWebGpuError / gpuFatal check.
    if (this._gpuFatalError) { this.gpuInstancer = null; return; }
    // Reinit in flight (device lost, retry pending): freeze world, keep last GPU frame; pause so sim does not advance blind.
    if (!this.gpuUsable) { this.gpuInstancer = null; return; }

    // period (pre-industrial campaign) art theme: flip once, invalidate ground + object chunks once
    const periodChanged = setPeriodTheme(periodThemeFromState(state));
    if (setPeriodEra(periodEraFromState(state)) || periodChanged) {
      this._groundCache?.invalidate?.();
      this._objCache?.invalidate?.();
      this._cityAtlas?.clear();
    }

    // Ensure overlay never calls device.queue uploads if backend is missing or lost.
    if (!this._gpuBackend || this._gpuBackend.isLost) {
      this.gpuInstancer = null;
    } else if (this._worldGpu) {
      this.gpuInstancer = this._worldGpu;
    }
    // 1. Run transparent 2D overlay pass (also calls this.resize() -> this._syncSize())
    const tOv = performance.now();
    super.render(dt, typeof opts === 'boolean' ? { paused: opts } : opts);
    this.gpuTimes.overlay = performance.now() - tOv;
    toylandState.animFrame = this.animFrame;
    industryAnimState.frame = this.animFrame;

    const resized = this._syncSize();
    const cam = this.camera;
    const camKey = `${cam.x.toFixed(2)}:${cam.y.toFixed(2)}:${cam.zoom.toFixed(4)}:${cam.viewW}x${cam.viewH}`;
    const tick = state.tick | 0;
    const camMoved = camKey !== this._lastCamKey;
    const moved = camMoved || tick !== this._lastTick;
    const objPending = (this._objCache?.stats?.stale > 0) || (this._objCache?.stats?.live > 0);
    const needsWorld = resized || moved || this._demandDirty || (this._groundCache?.pending > 0) || objPending || this._worldSprites.cityPending > 0;

    if (!this._gpuBackend || this._gpuBackend.isLost || !this._chunkTex || !this._atlas) return;
    if (!needsWorld && isPaused) return;
    const diagMode = globalThis.__ttDiag || '';
    if (diagMode === 'noframe') return;
    if (diagMode === 'nodraw') {
      if (this._gpuBackend.beginFrame({ clearColor: [0.2, 0.5, 0.2, 1], camX: cam.x, camY: cam.y, zoom: cam.zoom, dpr: this.dpr, viewW: cam.viewW, viewH: cam.viewH, gradeMix: 0, nightEmissive: 0, gradeTint: [1, 1, 1] })) this._gpuBackend.endFrame();
      return;
    }

    this._lastCamKey = camKey;
    this._lastTick = tick;
    this._demandDirty = false;

    const tWorld = performance.now();
    const map = state.map;
    const range = cam.visibleTileRange();
    const pixelScale = cam.zoom * this.dpr;
    const halfW = cam.viewW / (2 * cam.zoom);
    const halfH = cam.viewH / (2 * cam.zoom);
    const view = { x0: cam.x - halfW, y0: cam.y - halfH, x1: cam.x + halfW, y1: cam.y + halfH };

    // Time-of-day color grade computed once and executed in GPU fragment shader
    const colorGradeOn = this.overlay.dayNight !== false && this.overlay.colorGradeEnabled !== false;
    const hour = colorGradeOn
      ? (this.overlay.timeOfDayOverride != null
          ? this.overlay.timeOfDayOverride
          : (state?.settings?.civRtsMode ? getActiveLightingHour(state) : hourFromTick(tick)))
      : 12;
    const todGrade = colorGradeOn ? sampleTimeOfDayGrade(hour) : null;
    const emissive = colorGradeOn ? nightEmissiveFactor(hour) : 0;
    const gradeTint = todGrade ? hexToRgb01(todGrade.tintHex || todGrade.ambientHex, [1, 1, 1]) : [1, 1, 1];
    const gradeMix = todGrade ? Math.max(0, Math.min(0.45, (todGrade.tintAlpha || 0) * 1.15)) : 0;

    const chunkUpBefore = this._chunkTex.uploads;
    const atlasUpBefore = this._atlas.uploads;
    const uploadsBefore = chunkUpBefore + atlasUpBefore;
    this._chunkTex.beginFrame();
    this._cityAtlas.beginFrame();
    this._atlas.beginFrame();

    // Phase 1 (BEFORE beginFrame): collect visible chunks, upload dirty textures, and pack vehicle atlas
    // so zero texture create/upload/destroy calls occur inside an active WebGPU render pass.
    // While actively panning (WASD / drag), keep CPU chunk-build budgets tight (4ms + 3ms) to hold 60 FPS.
    const groundBudgetMs = camMoved ? 4 : 8;
    const objBudgetMs = camMoved ? 3 : 6;
    const objMaxBuilds = camMoved ? 1 : 3;
    const tGround0 = performance.now();
    this._groundCache.setBarred(this.game.ctx?.barred || null); // level crossing barriers (levelCrossing.js)
    this._visGround.length = 0;
    const checkSig = (this.frame & 31) === 0;
    this._groundCache.draw(null, range, pixelScale, checkSig, 6, view, (idx, rec) => {
      if (!rec.canvas || rec.empty) return;
      const tex = this._chunkTex.sync(`g:${idx}`, rec.canvas, rec.sig, rec.scale);
      if (tex) this._visGround.push({ tex, rec });
    }, groundBudgetMs);
    const groundMs = performance.now() - tGround0;
    this._terrainGpu?.sync(state, this.heights, getChunkVersion);
    this._networkGpu?.sync(state, this.heights, getChunkVersion, {
      era: campaignCivEraIndex(state) || 0,
      covered: (t, x, y) => gpuNetCovered(state.map, t, x, y),
    });

    const tObj0 = performance.now();
    this._visObj.length = 0;
    const tr = loadTransparency();
    const indLookup = (id) => this.industryById(id);
    const waterAt = (tx, ty) => {
      const nt = (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) ? map.tiles[ty * map.width + tx] : null;
      return !!nt && (nt.terrain === 'water' || nt.terrain === 'river' || nt.terrain === 'canal');
    };
    const fieldAt = (tx, ty) => {
      const nt = (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) ? map.tiles[ty * map.width + tx] : null;
      return !!nt && !!nt.building && nt.building.type === 'field';
    };
    const objKey = `${getSeason()}:${Math.round(getWinterBlend() * 10)}:${tr?.trees ?? 0}:${tr?.houses ?? 0}:${tr?.industries ?? 0}:${tr?.buildings ?? 0}:${tr?.catenary ?? 0}`;
    const wireAlpha = catenaryAlpha(tr);
    const spriteView = {
      game: this.game, state, heights: this.heights, range, zoom: cam.zoom, pixelScale, animFrame: this.animFrame | 0,
      emissive, tr, smoke: this.smoke, smokeOn: !isPaused, reduceMotion: isReduceMotion(), overlay: this.overlay,
      atlas: this._cityAtlas, budgetMs: camMoved ? 4 : 8, wireAlpha,
    };
    const sprites = this._worldSprites;
    sprites.collect(spriteView);
    const city = sprites.cityBuildings(spriteView);
    const trainTiles = [];
    for (const list of this.buckets) {
      for (const seg of list || []) {
        if (seg && (seg.part === 'loco' || seg.part === 'wagon' || seg.part === 'railcar')) {
          trainTiles.push(Math.round(seg.y) * map.width + Math.round(seg.x));
        }
      }
    }
    const wires = sprites.wires(spriteView, trainTiles);
    const lamps = Math.round(emissive * 2) / 2;
    const detail = pixelScale > 0.55;
    let wirePieces = null; // curved catenary of the chunk being painted
    this._objCache.draw(null, range, pixelScale, {
      extraFront: sprites.front,
      // ground layers under every object of the chunk: toyland industry ground, monorail / maglev viaducts
      beforeTiles: (c, x0, y0, x1, y1) => {
        let viaduct = false;
        toylandState.groundDone = toylandState.on;
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const t = map.tiles[y * map.width + x];
            if (t.trk) viaduct = true;
            if (!toylandState.on || t.building?.type !== 'industry') continue;
            const ind = this.industryById(t.building.industryId);
            const p = this.tileCenterScreen(x, y);
            if (ind) drawToylandIndustryGround(c, ind, x, y, p.x, p.y - HALF_H);
          }
        }
        wirePieces = wireAlpha > 0 ? catenaryPiecesByTile(map, { x0, y0, x1, y1 }, this.heights) : null;
        if (viaduct) drawHighSpeedViaducts(c, map, { x0, y0, x1, y1 }, this.heights, null);
      },
      afterTiles: () => { toylandState.groundDone = false; },
      key: objKey + ':' + lamps,
      buckets: this.buckets,
      view,
      smokeOn: false,
      frame: this.frame,
      budgetMs: objBudgetMs,
      maxBuilds: objMaxBuilds,
      drawTile: (c, x, y) => {
        const t = map.tiles[y * map.width + x];
        if (!t) return null;
        const wires = wirePieces?.get(y * map.width + x);
        const alpha = tr ? tileTransparency(t, tr) : 1;
        if (alpha <= 0) { drawCatenaryPiece(c, wires, wireAlpha); return null; }
        const p = this.tileCenterScreen(x, y);
        const sx = p.x, sy = p.y;
        if (alpha < 1) c.globalAlpha = alpha;
        if (t.bridgeDeck !== undefined) drawBridgeVectorTile(c, t, sx, sy, this.heights, map, x, y, periodThemeActive());
        drawTrackDecor(c, t, map, this.heights, x, y, sx, sy, wireAlpha, detail, lamps);
        drawCatenaryPiece(c, wires, wireAlpha);
        const piece = drawObject(c, t, x, y, sx, sy, indLookup, waterAt, fieldAt, null);
        if (alpha < 1) c.globalAlpha = 1;
        return piece ? { piece, sx, sy } : null;
      },
      emit: () => {},
      onDrawChunk: (idx, rec) => {
        if (!rec.canvas) return;
        // Skip GPU upload+draw when the cache tagged this record's canvas as painting
        // nothing at build time (fully transparent). The tag describes the canvas as
        // built, so it stays correct for dirty/stale records mid-zoom-transition:
        // known-empty canvases are never uploaded, and no actual object is ever skipped
        // (a rebuilt non-empty record clears the tag before upload).
        if (rec.emptyPainted) return;
        const tex = this._chunkTex.sync(`o:${idx}`, rec.canvas, rec.sig, rec.scale);
        if (tex) this._visObj.push({ tex, rec });
      },
    });
    const objMs = performance.now() - tObj0;

    const tOcc0 = performance.now();
    this._vehicleBatch.clear();
    this._depthOps.length = 0;
    this._frontByDiag.clear();
    const occScale = pixelScale <= 0.55 ? 0.5 : 1;
    // remembered for civOccluderAt(): the overlay (drawn before this pass next frame) re-draws trees/buildings in
    // front of Civ units so units walk behind them instead of on top of every tree
    this._occArgs = { objKey, occScale, indLookup, waterAt, fieldAt, tr };
    const W = map.width;
    let occCount = 0;
    if (this._objCache.front && this._objCache.front.size > 0) {
      let occBuilt = 0;
      const maxNewOcc = camMoved ? 4 : 12;
      for (const ti of this._objCache.front) {
        if (occCount >= MAX_OCCLUDERS) break;
        const tx = ti % W;
        const ty = (ti / W) | 0;
        if (tx < range.x0 || tx > range.x1 || ty < range.y0 || ty > range.y1) continue;
        const t = map.tiles[ti];
        if (!t || (!t.building && !t.object)) continue;
        // fields lie flat; city buildings are drawn by the city pass, their tiles paint nothing here
        if (t.building && (t.building.type === 'field' || (t.building.type === 'city' && !t.object))) continue;
        const ver = getChunkVersion(map, tx >> 4, ty >> 4);
        const sig = `${objKey}:${ver}:${occScale}`;
        const cached = this._occluderCache.get(ti);
        if (!cached || cached.sig !== sig) {
          if (occBuilt >= maxNewOcc) continue;
          occBuilt++;
        }
        const entry = this._getOccluder(map, tx, ty, t, objKey, occScale, indLookup, waterAt, fieldAt, tr);
        if (!entry) continue;
        const key = 'occ|' + sprites.generation + '|' + entry.sig + '|' + ti;
        const e = this._cityAtlas.get(key) || this._cityAtlas.add(key, entry.canvas, entry.canvas.width, entry.canvas.height, {});
        occCount++;
        const diag = tx + ty;
        let arr = this._frontByDiag.get(diag);
        if (!arr) { arr = []; this._frontByDiag.set(diag, arr); }
        const r = entry.rec;
        arr.push({ tex: e.tex, u0: e.u0, v0: e.v0, u1: e.u1, v1: e.v1, x: r.wx, y: r.wy, w: r.ww, h: r.wh });
      }
    }
    const occMs = performance.now() - tOcc0;

    const tVeh0 = performance.now();

    const groups = new Map();
    if (state.groups) for (const g of state.groups) groups.set(g.id, g.colour || null);
    const animFrame = this.animFrame | 0;
    const rm = isReduceMotion();
    let batchStart = 0;
    let batchTex = this._atlas.texture; // vehicles and props; city buildings come from their own atlas pages
    const flush = () => {
      if (this._vehicleBatch.count > batchStart) {
        this._depthOps.push({ tex: batchTex, start: batchStart, count: this._vehicleBatch.count - batchStart });
        batchStart = this._vehicleBatch.count;
      }
    };
    const useTexture = (tex) => {
      if (tex === batchTex) return;
      flush();
      batchTex = tex;
    };
    const pushSprite = (q) => {
      const uv = this._atlas.acquire(q.key, q.canvas);
      if (!uv) return;
      useTexture(this._atlas.texture);
      this._vehicleBatch.push(q.x, q.y, q.w, q.h, uv.u0, uv.v0, uv.u1, uv.v1, 1, 1, 1, q.a);
    };
    for (const q of sprites.under) pushSprite(q);
    flush();
    const cityAlpha = classAlpha(tr, 'buildings');
    for (let d = range.x0 + range.y0; d <= range.x1 + range.y1; d++) {
      const list = this.buckets[d];
      if (list && list.length) {
        for (let i = 0; i < list.length; i++) {
          const seg = list[i];
          if (!seg || seg._kind === 'aircraft' || seg.part === 'aircraft') continue;
          const part = seg.part || 'bus';
          const dir = seg.dir || 2;
          const cargo = seg.cargoId || seg.cargo || 'PASS';
          const fill = seg.fill || 0;
          const info = seg._info || seg.info || null;
          const gc = seg._gc || (info && info.groupId != null ? groups.get(info.groupId) || '' : '');
          const sec = seg.artic | 0;

          // Resolve smooth ribbon pose, Bezier junction turns, and directional road lane offsets
          let dx = 0;
          let dy = 0;
          let ang = seg.ang;
          const isRail = part === 'loco' || part === 'wagon' || part === 'railcar';
          if (part === 'bus' || part === 'truck' || part === 'trolley') {
            if (!seg._lposed) resolveRoadSegmentPose(map, seg);
            if (seg._dx !== undefined) dx = seg._dx;
            if (seg._dy !== undefined) dy = seg._dy;
            if (seg._pang !== undefined) ang = seg._pang;
          } else if (isRail && !seg._posed && seg.x !== undefined && poseCovered(map, 'rail', seg.x, seg.y)) {
            const rp = smoothPose(map, 'rail', seg.x, seg.y, angleFromBit(dir));
            if (rp) {
              dx = rp.x - seg.x;
              dy = rp.y - seg.y;
              ang = rp.angle;
            }
          }
          const resolvedAng = resolveHeadingAngle(dir, ang);
          const bin = angleToBin(resolvedAng);

          let sp;
          if (part === 'ship') {
            const shipCol = gc || (info && info.ownerId == null ? playerVehicleColour() || undefined : undefined);
            sp = vectorShipSprite(info?.modelId || '', dir, shipCol, resolvedAng) || shipSegmentSprite(info?.modelId || '', dir, shipCol);
          } else {
            sp = vehicleSprite(part, dir, cargo, fill, info, gc, sec, resolvedAng);
          }
          if (!sp || !sp.canvas) continue;
          let cid = this._spriteCanvasIds.get(sp.canvas);
          if (!cid) {
            cid = ++this._nextSpriteId;
            this._spriteCanvasIds.set(sp.canvas, cid);
          }
          const key = `c:${cid}:${sp.canvas.width}x${sp.canvas.height}`;
          const uv = this._atlas.acquire(key, sp.canvas);
          if (!uv) continue;
          const layer = isRail ? 'rail' : (part === 'ship' ? null : 'road');
          const p = this.tileCenterScreen(seg.x, seg.y, layer);
          let mx = 0;
          let my = 0;
          if (info && !rm) {
            if (isRail) {
              const tm = computeTrainMotion(info, seg, animFrame, false);
              if (tm) { mx = tm.dx || 0; my = (tm.dy || 0) + (tm.hoverDy || 0); }
            } else if (part === 'ship') {
              const sm = computeShipMotion(info, seg, animFrame, false);
              if (sm) { my = sm.heaveDy || 0; }
            } else {
              const rmo = computeRoadVehicleMotion(info, seg, animFrame, false, false);
              if (rmo) { mx = rmo.dx || 0; my = rmo.dy || 0; }
            }
          }
          const vehScale = isRail ? 1.35 : (part === 'ship' ? 1.30 : 1.85);
          const sw = (sp.w || uv.w) * vehScale;
          const sh = (sp.h || uv.h) * vehScale;
          const sax = (sp.ax || (sp.w || uv.w) * 0.5) * vehScale;
          const say = (sp.ay || (sp.h || uv.h) * 0.66) * vehScale;
          const sx = p.x + (dx - dy) * HALF_W + mx;
          const sy = p.y + (dx + dy) * HALF_H + my;
          const lift = (seg.bridgeLift || 0) * HEIGHT_STEP;
          const wx = sx - sax;
          const wy = sy - lift - say;
          useTexture(this._atlas.texture);
          this._vehicleBatch.push(
            wx, wy, sw, sh,
            uv.u0, uv.v0, uv.u1, uv.v1,
            1, 1, 1, 1,
          );
        }
      }
      const towers = city?.get(d);
      if (towers && cityAlpha > 0) {
        for (const q of towers) {
          useTexture(q.tex);
          this._vehicleBatch.push(q.x, q.y, q.w, q.h, q.u0, q.v0, q.u1, q.v1, 1, 1, 1, 1);
        }
      }
      for (const q of wires.get(d) || []) {
        useTexture(q.tex);
        this._vehicleBatch.push(q.x, q.y, q.w, q.h, q.u0, q.v0, q.u1, q.v1, 1, 1, 1, 1);
      }
      for (const q of this._frontByDiag.get(d) || []) {
        useTexture(q.tex);
        this._vehicleBatch.push(q.x, q.y, q.w, q.h, q.u0, q.v0, q.u1, q.v1, 1, 1, 1, 1);
      }
      const props = sprites.byDiag.get(d);
      if (props) for (const q of props) pushSprite(q);
    }
    flush();
    const vehMs = performance.now() - tVeh0;
    // Civ units are drawn by the overlay layer (civWorldLayer.js: full figures, or its own strategic icons when zoomed
    // out). The GPU LOD diamonds drew a second, faction-coloured diamond under every figure, so they stay off.
    if (CIV_GPU_LOD_MARKERS && state?.settings?.civRtsMode) {
      prepareCivGpuBatch(this, state, cam, { width: cam.viewW, height: cam.viewH, heights: this.heights });
    }

    // Phase 2: Pure WebGPU render pass (ground chunks -> object chunks -> depth-interleaved vehicles & foreground buildings)
    const tGpu0 = performance.now();
    if (this._decalDirty && this.groundDecalCanvas) {
      if (this._decalCam?.drawn) {
        this._decalTex = this._gpuBackend.uploadTexture(this._decalTex, this.groundDecalCanvas, this.groundDecalCanvas.width, this.groundDecalCanvas.height);
      }
      this._decalDirty = false;
    }
    const started = this._gpuBackend.beginFrame({
      clearColor: skyClearColor(emissive),
      camX: cam.x,
      camY: cam.y,
      zoom: cam.zoom,
      dpr: this.dpr,
      viewW: cam.viewW,
      viewH: cam.viewH,
      gradeMix,
      nightEmissive: emissive,
      gradeTint,
    });
    if (!started) return;

    if (this._terrainGpu) {
      const tg = this._terrainGpu;
      this._gpuBackend.runInPass((pass) => tg.draw(pass, {
        camX: cam.x, camY: cam.y, zoom: cam.zoom, dpr: this.dpr, viewW: cam.viewW, viewH: cam.viewH,
        time: (performance.now() / 1000) % 4096, eraIndex: campaignCivEraIndex(state) || 0,
        winter: getWinterBlend(), gradeTint, gradeMix,
      }));
    }
    if (this._networkGpu) { // W8: native crisp road/rail ribbons: after terrain, before canvas overlay chunks / decal / sprites
      const ng = this._networkGpu;
      this._gpuBackend.runInPass((pass) => ng.draw(pass, {
        camX: cam.x, camY: cam.y, zoom: cam.zoom, dpr: this.dpr, viewW: cam.viewW, viewH: cam.viewH,
        time: (performance.now() / 1000) % 4096, eraIndex: campaignCivEraIndex(state) || 0, gradeTint, gradeMix,
      }));
    }
    for (let i = 0; i < this._visGround.length; i++) {
      this._drawSingleChunkQuad(this._visGround[i].tex, this._visGround[i].rec);
    }
    // W6a: village plazas/footpaths: after terrain + road chunks, STRICTLY BEFORE GPU shadows/sprites
    if (this.gpuInstancer && state?.settings?.civRtsMode) this._drawGroundDecal();
    for (let i = 0; i < this._visObj.length; i++) {
      this._drawSingleChunkQuad(this._visObj[i].tex, this._visObj[i].rec);
    }
    // W4a: GPU silhouette shadows (on the ground, over terrain/roads) then depth-sorted upright world sprites
    const wg = this._worldGpu;
    if (wg && wg.active && state?.settings?.civRtsMode && (wg.spCount > 0 || wg.shCount > 0)) {
      wg.upload();
      wg.setView(cam.viewW, cam.viewH, gradeTint, gradeMix);
      this._gpuBackend.runInPass((pass) => { wg.renderShadows(pass); wg.renderSprites(pass); wg.renderXray(pass); });
    }
    for (let i = 0; i < this._depthOps.length; i++) {
      const op = this._depthOps[i];
      if (op.tex && op.count > 0) {
        const viewSlice = this._vehicleBatch.data.subarray(
          op.start * FLOATS_PER_QUAD,
          (op.start + op.count) * FLOATS_PER_QUAD,
        );
        this._gpuBackend.drawBatch(op.tex, viewSlice, op.count);
      }
    }

    if (CIV_GPU_LOD_MARKERS && state?.settings?.civRtsMode) {
      submitPreparedCivGpuBatch(this);
    }
    this._gpuBackend.endFrame();
    this._worldGpu?.flushDeferred?.();
    this._chunkTex.flushDestroyed();
    const gpuPassMs = performance.now() - tGpu0;
    const st = this._gpuBackend.stats;
    this.gpuTimes.world = performance.now() - tWorld;
    this.gpuTimes.calls = st.calls;
    this.gpuTimes.quads = st.quads;
    const chunkUp = this._chunkTex.uploads - chunkUpBefore;
    const atlasUp = this._atlas.uploads - atlasUpBefore;
    this.gpuTimes.uploads = chunkUp + atlasUp;
    if (this.perfFrame) {
      this.perfFrame.ground = this._groundCache?.perf || null;
      this.perfFrame.groundPending = this._groundCache?.pending || 0;
      this.perfFrame.obj = this._objCache?.perf || null;
      this.perfFrame.phases = {
        overlay: this.gpuTimes.overlay,
        ground: groundMs,
        obj: objMs,
        occ: occMs,
        veh: vehMs,
        gpu: gpuPassMs,
      };
      this.perfFrame.loopCounts = {
        calls: st.calls,
        quads: st.quads,
        chunkUp,
        atlasUp,
        visGround: this._visGround.length,
        visObj: this._visObj.length,
        occ: occCount,
        veh: this._vehicleBatch.count,
      };
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._gpuRecovering = false;
    if (this._reinitTimer) {
      clearTimeout(this._reinitTimer);
      this._reinitTimer = null;
    }
    if (Array.isArray(this._demandCleanups)) {
      for (const off of this._demandCleanups) {
        try { off(); } catch { /* ignore */ }
      }
      this._demandCleanups.length = 0;
    }
    this._clearOccluders();
    try { this._worldGpu?.dispose(); } catch {}
    this._worldGpu = null;
    this.gpuInstancer = null;
    if (this._warmupTimer && typeof cancelIdleCallback === 'function') cancelIdleCallback(this._warmupTimer);
    this._warmupTimer = null;
    try { if (this._decalTex) this._gpuBackend?.destroyTexture(this._decalTex); } catch {}
    this._decalTex = null; this.groundDecalCanvas = null; this.groundDecalCtx = null;
    this._chunkTex?.dispose?.();
    this._chunkTex = null;
    this._cityAtlas?.dispose?.();
    this._cityAtlas = null;
    this._atlas?.dispose?.();
    this._atlas = null;
    (this.ground || this._groundCache)?.dispose?.();
    (this.ground || this._groundCache)?.clear?.();
    (this.objCache || this._objCache)?.clear?.();
    this._gpuBackend?.dispose?.();
    this._gpuBackend = null;
    this.gpuCanvas?.remove?.();
    super.destroy();
  }
}

/**
 * Async factory for Gpu2DRenderer: awaits WebGPU/WebGL2 initialization before returning.
 * @param {HTMLCanvasElement} canvas
 * @param {any} game
 * @param {any} [opts]
 */
export async function createGpu2DRenderer(canvas, game, opts = {}) {
  const r = new Gpu2DRenderer(canvas, game, opts);
  await r.ready;
  return r;
}
