import { groupColourMap, typeColourMap, vehicleColourOverride } from './groupLivery.js';
import { shipPassable } from '../simulation/shipPath.js';
import { drawLandBridgeBack, drawLandBridgeFront, drawLandBridgeDeck } from './sprites/landBridge.js';
import { drawAqueductDeck } from './sprites/aqueduct.js';
import { drawDeckBack, drawDeckFront } from './pack/bridgeDeck.js';
import { drawBridgeVectorBack, drawBridgeVectorFront } from './sprites/bridgeVector.js';
import { modernRoads } from './net/roadStyle.js';
import { packActive } from './pack/state.js';
/**
 * Renderer: draws the visible part of the map each frame in painter's order.
 * For each diagonal d = x + y (back to front): ground + transport (+ underlays) of every tile
 * on the diagonal, then vehicle segments in that diagonal bucket, then static objects.
 * Reads game.state only; never mutates it.
 */
import { HALF_W, HALF_H, HEIGHT_STEP, pickTileQuad, tileToScreen } from './iso.js';
import { Camera } from './camera.js';
import { drawObject, drawSegment, resolveRoadSegmentPose, syncNationOccupancy } from './layers/objects.js';
import { drawAircraftLayer, pruneAir } from './layers/air.js';
import { groundedAirOffset } from './layers/airGround.js';
import { drawDisasters } from './layers/disasters.js'; // disasters setting (procedural sprites)
import { drawEnvironmentOverlay } from './layers/environmentOverlay.js';
import { drawUtilityOverlay, drawUtilityConduits, getUtilityOverlayMode } from './layers/utilityOverlays.js';
import { drawFactoryConduits } from './layers/conduits.js';
import { prepareCityBuildingBuckets } from './layers/cityBuildings.js';
import { drawPlacementPreview } from './layers/placementPreview.js';
import { drawZonesOverlay } from './layers/zonesOverlay.js';
import { drawTrafficControl } from './layers/trafficControl.js';
import { drawConstructionSites } from './layers/construction.js';
import { drawBottlenecks } from './layers/bottlenecks.js';
import { drawAtmosphereOverlay } from './layers/atmosphere.js';
import { drawWaterLife } from './layers/waterLife.js';
import { drawStationLife, drawSidewalkPedestrians, drawCurbsideParkedCars } from './layers/streetLife.js';
import { drawDepositsOverlay, depositRevealEra, isDepositRevealed } from './layers/depositsOverlay.js';
import { drawNationPlacementOverlay } from './layers/nationBuildingsLayer.js';
import { NATION_BUILDING_BY_ID } from '../simulation/nationConstruction.js';
import { EARLY_ERA_BUILDING_IDS, drawEarlyConstructionSite } from './nationArtEarly.js';
import { drawModernConstructionSite } from './nationArtModern.js';
import { createNationSpriteCache } from './nationSpriteCache.js';
import { createNationSpatialIndex, getNationLodTier, drawStrategicLodBuilding } from './nationSpatialLod.js';
import { hourFromTick, sampleTimeOfDayGrade, getBuildingEmissiveProfile } from './timeOfDayGrade.js';
import { drawWarmEmissivePools, drawTimeOfDayColorGrade, nightEmissiveFactor } from './layers/colorGradePass.js';
import { getWeatherState } from '../simulation/atmosphere.js';
import { drawMetroOverlay, invalidateMetro } from './layers/metro.js';
import { drawPreviewGhost } from './layers/buildGhost.js';
import { createOverlayState, resetOverlayCache, drawOverlays, drawUnderlays, tileDiamond, drawLabel, FloatingTexts } from './layers/overlays.js';
import { OVERLAY, setPlayerColour } from './palette.js';
import { roadSideSign } from '../config/roadSide.js';
import { getSetting } from '../simulation/settings.js';
import { Smoke } from './particles.js';
import { drawBubbles } from './bubbles.js';
import { VehicleFx, isReduceMotion } from './vehicleFx.js';
import { HEATING_PLANT_RADIUS, COAL_PLANT_HEATING_RADIUS, isWinterMonth } from '../simulation/citizenNeeds.js';
import { SMOKE, industryStyle, industryPiece } from './sprites/buildings.js';
import { P } from './sprites/shapes.js';
import { setSpriteLod } from './sprites/canvas.js';
import { invalidateNet, invalidateNetArea, netEdgeTilesInArea } from './net/index.js';
import { GroundCache } from './groundCache.js';
import { getSeason, getWinterBlend } from './svg/infrastructure/groundSvg.js';
import { ObjectChunkCache } from './objectCache.js';
import { RenderScale } from './renderScale.js';
import { vectorHouseActive } from './svg/buildings/buildingSvg.js';
import { arcticState } from './pack/arctic.js';
import { tropicState } from './pack/tropic.js';
import { setArcticClimate } from './pack/arctic.js';
import { ensureClimatePack } from './pack/index.js';
import { setTropicClimate } from './pack/tropic.js';
import { setToylandClimate, toylandState, drawToylandIndustryGround } from './pack/toyland.js';
import { industryAnimState } from './pack/industries.js';
import { isArctic, snowLineOf, isTropic, isToyland } from '../simulation/climate.js';
import { Heights } from './heights.js';
import { setPoseMap, poseConsist } from './net/pose.js';
import { SEGMENT_SPACING } from '../simulation/constants.js';
import { articParts } from '../simulation/articulated.js';
import { setOverlayHeights } from './layers/overlays.js';
import { drawSignalPost, drawReservedTracks, signalPostSide, signalPostSideSign } from './layers/signals.js';
import * as pathSignals from '../simulation/pathSignals.js';
import { drawParallelLightPole } from './layers/lightPoles.js';
import { drawCatenary, drawCurvedRailCatenary, drawTramWires } from './layers/catenary.js';
import { drawOneWayArrow } from './layers/oneway.js';
import { drawTunnelPortal } from './layers/transport.js';
import { drawHighSpeedViaducts } from './sprites/viaductRail.js';
import { drawLabels } from './layers/labels.js';
import { loadLabelPrefs } from './labels.js';
import { loadTransparency, tileTransparency, catenaryAlpha, classAlpha } from './transparency.js';
import { drawLinkOverlay } from './layers/linkOverlay.js';
import { fuelActive, vehicleFuelRatio, vehicleUsesLiquidFuel } from '../simulation/fuel.js';

const EARLY_NATION_ID_SET = new Set(EARLY_ERA_BUILDING_IDS);

function lerpHexRgb(a, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

/**
 * Deterministic time-of-day sky/void backdrop gradient stops blended by `emissiveStrength`.
 * Daytime (0): #1c2a3a -> #101926, Dusk/Dawn (0.45): #231f2e -> #111420, Deep night (1): #09101e -> #04070e.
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

function resolveNationFootprint(buildingId, entity) {
  const fp =
    (entity && Array.isArray(entity.footprint) && entity.footprint.length >= 2 ? entity.footprint : null) ||
    (buildingId && NATION_BUILDING_BY_ID[buildingId]?.footprint) ||
    null;
  const fw = fp && Number.isFinite(fp[0]) && fp[0] > 0 ? fp[0] : 1;
  const fh = fp && Number.isFinite(fp[1]) && fp[1] > 0 ? fp[1] : 1;
  return [fw, fh];
}

function ovp(name, t0) { const P = globalThis.__ovProf; if (P) { P[name] = (P[name] || 0) + performance.now() - t0; P.n = P.n || {}; P.n[name] = (P.n[name] || 0) + 1; } }

export class Renderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {any} game Game instance (contract API)
   * @param {{secondary?:boolean}} [opts] secondary: an extra viewport or a whole-map export pass;
   *   it does not take the window.__renderer debug handle
   */
  constructor(canvas, game, opts = {}) {
    this.canvas = canvas;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: !!opts.overlayOnly }));
    /** GPU mode (js/gpu/GpuRenderer.ts): this canvas is a transparent overlay; world passes (ground, transport, objects, vehicles, grade) are skipped */
    this.overlayOnly = !!opts.overlayOnly;
    /** overlayOnly + lazy (set by GpuRenderer): the 2D overlay is only redrawn when its content may have changed. */
    this.overlayLazy = false;
    this._ovKey = null; this._ovAnim = true; this._ovForce = true; this._ovLast = -1e9; this._ovOps = 0; this._ovAnimOps = 0;
    /** lazy mode: true when the last redraw drew at least one primitive (false -> the canvas can be hidden) */
    this.overlayHasContent = true;
    if (this.overlayOnly) this._countCtxOps();
    this.camera = new Camera();
    this.overlay = createOverlayState();
    this.overlay.mapPings = [];
    this.floating = new FloatingTexts();
    this.smoke = new Smoke();
    /** vehicle effects by type (vehicleFx.js); render-only */
    this.vfx = new VehicleFx();
    this.frame = 0;
    this.dpr = 1;
    /** true: canvas size and camera viewport are set by the caller (see screenshot.js) */
    this.fixedView = !!opts.fixedView;
    /** heights owned by another (main) renderer; null = this renderer builds its own */
    this._sharedHeights = opts.heights || null;
    /** metro schematic overlay (key J); tunnel trains are shown only while on */
    this.showMetro = !!(game && game.state && game.state.metro && game.state.metro.lines && game.state.metro.lines.length);
    /** link graph overlay (hotkey c); per-cargo filter, lazily filled by the legend */
    this.showLinks = false;
    this.linkCargos = null;
    /** screen-space hit rects of the name signs from the last frame (see layers/labels.js) */
    this.labelHits = [];
    /** OpenGFX pack drawing active (see pack/index.js); false = procedural */
    this.packOn = false;
    /** @type {Map<number, any>} */
    this.industryMap = new Map();
    this._indLen = -1;
    this._indArr = null;
    /** bound lookup passed to the object layer (created once, not per tile) */
    this.industryLookup = (id) => this.industryById(id);
    /** @type {any[][]} vehicle segments bucketed by diagonal */
    this.buckets = [];
    /** @type {{x:number,y:number,id:number}[]} screen positions of segments (for picking) */
    this.segScreen = [];
    /** reused picking records (segScreen.length is reset each frame; only the last frame is read) */
    this._segPool = [];
    /** reusable out-param for tileCenterScreenInto in the per-segment loops */
    this._tp = { x: 0, y: 0 };
    /** reused set for the aircraft prune pass (one per frame before) */
    this._airSeen = new Set();
    /** @type {any[]} aircraft segments (drawn after the map pass) */
    this.airSegs = [];
    /** cached nation building/site tile occupancy for skipping trees/outcrops */
    this._nationOcc = { key: '', tiles: new Set() };
    this._nationSpriteCache = createNationSpriteCache();
    this._nationSpatialIndex = createNationSpatialIndex();
    this._nationBuckets = new Map();
    this._nationExtraFront = new Set();
    this.setGame(game);
    // debug handle for e2e tests (same role as window.__game)
    if (typeof window !== 'undefined' && !opts.secondary) window.__renderer = this;
  }

  /**
   * Use another renderer's terrain heights (the main view's, kept in sync after terraform), so a
   * secondary renderer does not keep its own copy. Survives later setGame calls (until the owner's
   * heights object is replaced by a new game: call again).
   * @param {Renderer} main
   */
  shareHeights(main) {
    this._sharedHeights = main.heights;
    this.heights = main.heights;
    if (this.ground) this.ground.reset(this.game.state.map, this.heights);
    resetOverlayCache();
  }

  /**
   * Attach a (new) game.
   * @param {any} game
   */
  /** Release cached GPU/offscreen resources owned by this renderer. */
  destroy() {
    this.ground?.dispose?.();
    this.objCache?.clear?.();
    if (this.labelHits) this.labelHits.length = 0;
    resetOverlayCache();
  }

  setGame(game) {
    this._ovForce = true;
    resetOverlayCache();
    this.showMetro = !!(game && game.state && game.state.metro && game.state.metro.lines && game.state.metro.lines.length);
    invalidateMetro();
    this.game = game;
    const m = game.state.map;
    this.camera.setMap(m.width, m.height);
    this._indLen = -1;
    this._indArr = null;
    if (this._nationOcc) { this._nationOcc.key = ''; this._nationOcc.tiles.clear(); }
    this._nationSpatialIndex = createNationSpatialIndex();
    if (this._nationBuckets) this._nationBuckets.clear();
    if (this._nationExtraFront) this._nationExtraFront.clear();
    this.buckets = [];
    this.heights = this._sharedHeights || new Heights(m);
    setOverlayHeights(this.heights);
    if (!this.ground) this.ground = new GroundCache();
    this.objCache = new ObjectChunkCache(); // static object chunks (objectCache.js)
    this.renderScale = new RenderScale(); // adaptive backing-store resolution (renderScale.js)
    this.ground.reset(m, this.heights);
    // sub-arctic climate (opt-in): snow line and flag for the ground drawing; temperate games leave it off
    setArcticClimate(isArctic(game.state), snowLineOf(game.state));
    // sub-tropical climate (opt-in): desert ground and sub-tropical trees; temperate games leave it off
    setTropicClimate(isTropic(game.state), m);
    // toyland climate (opt-in): toyland ground, trees and houses; other games leave it off
    setToylandClimate(isToyland(game.state), m);
    // the climate's own ground pack (arctic / tropic / toyland) loads on demand; temperate loads none
    ensureClimatePack(isArctic(game.state) ? 'arctic' : isTropic(game.state) ? 'tropic' : isToyland(game.state) ? 'toyland' : null);
    for (let i = 0; i < m.width + m.height; i++) this.buckets.push([]);
  }

  /** Resize backing store to the element's CSS size × devicePixelRatio. */
  resize() {
    if (this.fixedView) return; // whole-map export: the caller sets canvas size and camera
    this.baseDpr = Math.min(2, window.devicePixelRatio || 1);
    const dpr = this.baseDpr * (this.renderScale ? this.renderScale.factor : 1);
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.dpr = dpr;
    this.camera.setViewport(w, h);
  }

  /**
   * Height of a tile, or -1 when out of bounds.
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  heightAt(x, y) {
    const m = this.game.state.map;
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return -1;
    return m.tiles[y * m.width + x].height;
  }

  /**
   * Tile under a viewport point (CSS px). May be out of bounds.
   * @param {number} px
   * @param {number} py
   * @returns {{x:number,y:number}}
   */
  pickTile(px, py) {
    const w = this.camera.screenToWorld(px, py);
    const m = this.game.state.map;
    return pickTileQuad(w.x, w.y, (x, y) => (x < 0 || y < 0 || x >= m.width || y >= m.height ? null : this.heights.tileCorners(x, y)));
  }

  /**
   * Vehicle id under a viewport point (from last frame), or null.
   * @param {number} px
   * @param {number} py
   * @returns {number|null}
   */
  pickVehicle(px, py) {
    let best = null, bestD = 14 * 14;
    for (const s of this.segScreen) {
      const dx = s.x - px, dy = s.y - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = s.id; }
    }
    return best;
  }

  /**
   * World-screen position of a float tile coordinate (integer = tile centre), heights interpolated.
   * @param {number} fx
   * @param {number} fy
   * @returns {{x:number,y:number}}
   */
  tileCenterScreen(fx, fy, layer = null) {
    return this.tileCenterScreenInto(fx, fy, { x: 0, y: 0 }, layer);
  }

  /**
   * Allocation-free variant of tileCenterScreen: writes into `out` and returns it.
   * @param {number} fx
   * @param {number} fy
   * @param {{x:number,y:number}} out
   * @param {'rail'|'road'|null} [layer]
   * @returns {{x:number,y:number}}
   */
  tileCenterScreenInto(fx, fy, out, layer = null) {
    const h = this.heights.surfaceH(fx, fy, layer);
    out.x = (fx - fy) * HALF_W;
    out.y = (fx + fy) * HALF_H - h * HEIGHT_STEP;
    return out;
  }

  /**
   * Append a picking record for a vehicle segment, reusing the record already at this index of the
   * previous frame (segScreen.length is reset each frame; only the last frame is ever read).
   * @param {number} x
   * @param {number} y
   * @param {number} id
   */
  /** overlayOnly: the per-diagonal draw loop is skipped, so fill the vehicle picking records from the buckets here. */
  pickSegmentsOnly(cam, fx = null) {
    const b = this.buckets;
    for (let d = 0; d < b.length; d++) {
      const bucket = b[d];
      for (let i = 0; i < bucket.length; i++) {
        const s = bucket[i];
        if (s._vid == null) continue;
        const vk = s._info ? s._info.kind : s.kind;
        const p = this.tileCenterScreenInto(s.x, s.y, this._tp, vk === 'train' ? 'rail' : vk === 'road' ? 'road' : null);
        const pickX = s._dx !== undefined && s._dy !== undefined ? p.x + (s._dx - s._dy) * HALF_W : p.x;
        const pickY = s._dx !== undefined && s._dy !== undefined ? p.y + (s._dx + s._dy) * HALF_H : p.y;
        const scr = cam.worldToScreen(pickX, pickY - 6);
        this.pushSegScreen(scr.x, scr.y, s._vid);
        // vehicle smoke/steam/sparks (the live loop only runs in the canvas path): same culling as the canvas loop
        if (fx && !(p.x < fx.r.x0 || p.x > fx.r.x1 || p.y < fx.r.y0 || p.y > fx.r.y1 + 140)) this.vfx.segment(this.smoke, s, p.x, p.y, fx.smokeOn);
      }
    }
  }

  /** overlayOnly: industry chimney/cooling/blast smoke (emitted by the skipped tile loop in the canvas path); same cadence as the live loop. */
  emitIndustrySmoke(range, r) {
    const map = this.game.state.map, W = map.width, tiles = map.tiles;
    for (let y = range.y0; y <= range.y1; y++) {
      for (let x = range.x0; x <= range.x1; x++) {
        if ((x * 7 + y * 3 + (this.frame >> 3)) % 3 !== 0) continue;
        const b = tiles[y * W + x].building;
        if (!b || b.type !== 'industry') continue;
        const sx = (x - y) * HALF_W;
        if (sx < r.x0 || sx > r.x1) continue;
        const sy = (x + y) * HALF_H - this.heights.centerH(x, y) * HEIGHT_STEP;
        if (sy < r.y0 - 20 || sy > r.y1 + 340) continue;
        const ind = this.industryLookup(b.industryId);
        const style = industryStyle(ind ? ind.typeId : '');
        let dx = 0, dy = 0, w = 1;
        if (ind) { dx = x - ind.x; dy = y - ind.y; w = ind.w || 1; } else if (typeof b.part === 'number') dx = b.part;
        const piece = industryPiece(style, dx, dy, w);
        const sm = SMOKE[piece];
        if (!sm) continue;
        const [px, py] = P(sm[0], sm[1], sm[2]);
        this.smoke.emit(sx + px, sy + py, 3, piece === 'chimney' || piece === 'blast');
      }
    }
  }

  pushSegScreen(x, y, id) {
    const i = this.segScreen.length;
    const r = this._segPool[i] || (this._segPool[i] = { x: 0, y: 0, id: 0 });
    r.x = x; r.y = y; r.id = id;
    this.segScreen[i] = r;
    this.segScreen.length = i + 1;
  }

  /**
   * Add floating income text at tile.
   * @param {number} x
   * @param {number} y
   * @param {string} text
   * @param {string} [color]
   */
  addFloatingText(x, y, text, color = '#4ade80') {
    const p = this.tileCenterScreen(x, y);
    this.floating.add(p.x, p.y, text, color);
  }

  /** Force cached ground chunks to be re-validated (call after build commands). */
  /** Switch between OpenGFX and procedural graphics (rebuilds the ground cache). */
  setPackEnabled(on) {
    this.packOn = !!on;
    this.invalidateGround();
  }

  /**
   * Force cached ground chunks to be re-validated (call after build commands).
   * With a tile area only the intersecting chunks (+1 margin) are rebuilt and only the net kind whose
   * tiles the area touches is dropped; a bare call stays the full invalidation fallback.
   * @param {{x0:number,y0:number,x1:number,y1:number}} [area]
   */
  invalidateGround(area) {
    if (this.ground) this.ground.invalidate(area);
    if (this.objCache) this.objCache.invalidate(area);
    // edges touching the area are re-fitted as a whole: repaint the chunks along them as well (deduped per chunk)
    if (area && this.ground && this.game) {
      const map = this.game.state.map, seen = new Set();
      for (const t of netEdgeTilesInArea(map, area)) {
        const x = t % map.width, y = (t / map.width) | 0;
        const k = (x >> 3) * 100003 + (y >> 3); // 8-tile buckets: invalidate() adds its own ±1 tile margin
        if (seen.has(k)) continue;
        seen.add(k);
        this.ground.invalidate({ x0: x, y0: y, x1: x, y1: y });
      }
    }
    invalidateMetro(); // metro overlay edges/stations depend on tunnel/line/station tiles
    if (this.game) {
      const map = this.game.state.map;
      if (area) invalidateNetArea(map, area);
      else invalidateNet(map);
    }
  }

  /** @param {number} id */
  industryById(id) {
    const inds = this.game.state.industries;
    // same-count replacement (industry demolished and another founded) must resolve: compare identity + ends
    if (inds !== this._indArr || inds.length !== this._indLen
        || (inds.length && (inds[0].id !== this._indFirst || inds[inds.length - 1].id !== this._indLast))) {
      this.industryMap.clear();
      for (const ind of inds) this.industryMap.set(ind.id, ind);
      this._indArr = inds;
      this._indLen = inds.length;
      this._indFirst = inds.length ? inds[0].id : null;
      this._indLast = inds.length ? inds[inds.length - 1].id : null;
    }
    return this.industryMap.get(id);
  }

  /** Bucket vehicle segments by diagonal (x+y). */
  collectVehicles(vr = this.camera.visibleTileRange()) {
    setPlayerColour(this.game.state.company && this.game.state.company.colour); // cheap no-op unless changed
    const b = this.buckets;
    for (let i = 0; i < b.length; i++) b[i].length = 0;
    this.airSegs.length = 0;
    const game = this.game;
    const last = b.length - 1;
    const gmap = groupColourMap(game.state); // group livery (cmdGroup setGroupColour): null when no group has a colour
    const tmap = typeColourMap(game.state); // per-type colour scheme (cmdGroup setTypeColour): null when no type has a colour
    const tiles = game.state.map.tiles, W = game.state.map.width;
    // visible tile range plus a margin (tail wagons trail their head tile)
    const M = 24; // long trains: tail wagons trail the head tile by many tiles
    const cull = { x0: vr.x0 - M, x1: vr.x1 + M, y0: vr.y0 - M, y1: vr.y1 + M };
    for (const v of game.state.vehicles) {
      if (v.state === 'depot') continue;
      // PF2: a ground vehicle far outside the view cannot be drawn or picked; skip its segment work.
      // Aircraft are never culled (pruneAir and their own pass need them).
      if (cull && v.kind !== 'aircraft' && (v.tx < cull.x0 || v.tx > cull.x1 || v.ty < cull.y0 || v.ty > cull.y1)) continue;
      let segs;
      try { segs = game.getVehicleSegments(v); } catch { continue; }
      if (!segs) continue;
      if (v.kind === 'train' && segs.length > 1) poseConsist(game.state.map, 'rail', segs, SEGMENT_SPACING);
      else if (v.kind === 'road' && segs.length > 1) {
        const ap = articParts(v);
        const spacings = ap ? ap.map((_, k) => (k === 0 ? 0 : (ap[k - 1].length + ap[k].length) / 2)) : 0.32;
        poseConsist(game.state.map, 'road', segs, spacings);
      }
      for (const s of segs) {
        if (!this.showMetro || !v.metroLine) {
          const tt = tiles[Math.round(s.y) * W + Math.round(s.x)];
          if (tt && tt.tunnel) continue; // underground: metro overlay shows metro trains only; player tunnels are always hidden
        }
        s._vid = v.id;
        s._info = v;
        // group livery: only player vehicles in a coloured group; one Map lookup, and only for grouped vehicles
        // precedence: vehicle paint > group colour > type colour > company colour (rivals always carry their own livery, not here)
        // per-vehicle paint (cmdGroup setVehicleColour) wins over all: one property check, then the group/type lookup
        s._gc = (v.colour && v.ownerId == null) ? v.colour : (tmap || gmap ? vehicleColourOverride(v, gmap, tmap) : undefined);
        if (s.part === 'aircraft') {
          s._model = v.modelId;
          s._alt = s.alt !== undefined ? s.alt : (v.alt || 0);
          if (v.ftaGroundEnd != null) groundedAirOffset(game.state, v, s); // display-only tile sub-offset (airportDisplay.js)
          this.airSegs.push(s);
          continue;
        }
        if (s.part === 'bus' || s.part === 'truck' || s.part === 'trolley') resolveRoadSegmentPose(game.state.map, s);
        const rx = s._rx !== undefined ? s._rx : s.x;
        const ry = s._ry !== undefined ? s._ry : s.y;
        const d = Math.max(0, Math.min(last, Math.ceil(rx + ry - 0.001)));
        s._run = v.state === 'running';
        b[d].push(s);
      }
    }

    const H = game.state.map.height;
    // Track 18-1/18-4: physical dispatch trips (DO trucks, worker shuttles, CO machinery)
    const dispatchTrips = game.state.dispatchTrips && Array.isArray(game.state.dispatchTrips.trips)
      ? game.state.dispatchTrips.trips
      : [];
    for (let i = 0; i < dispatchTrips.length; i++) {
      const trip = dispatchTrips[i];
      if (!trip || !Number.isFinite(trip.x) || !Number.isFinite(trip.y)) continue;
      if (cull && (trip.x < cull.x0 || trip.x > cull.x1 || trip.y < cull.y0 || trip.y > cull.y1)) continue;
      const tx = Math.round(trip.x), ty = Math.round(trip.y);
      if (tx >= 0 && ty >= 0 && tx < W && ty < H) {
        const tt = tiles[ty * W + tx];
        if (tt && tt.tunnel) continue;
      }
      const vType = trip.vehicleType || '';
      const isBus = vType === 'worker_bus' || vType === 'bus';
      const isDoTruck = trip.domain === 'do' || trip.domain === 'distribution' || vType === 'truck' || vType === 'do_truck';
      const loaded = (trip.loadedQty || trip.qty || 0) > 0;
      let seg;
      if (isDoTruck || isBus) {
        seg = {
          part: isBus ? 'bus' : 'truck',
          kind: 'road',
          x: trip.x,
          y: trip.y,
          dir: trip.dir || 4,
          cargoId: trip.resId || (isBus ? 'PASS' : 'GOOD'),
          loaded,
          fill: loaded ? 1 : 0,
          _run: true,
          _dispatchTrip: trip,
        };
        resolveRoadSegmentPose(game.state.map, seg);
      } else {
        seg = {
          part: 'truck',
          kind: 'road',
          x: trip.x,
          y: trip.y,
          dir: trip.dir || 4,
          _run: true,
          _frame: this.frame,
          _dispatchConstruction: trip,
        };
        resolveRoadSegmentPose(game.state.map, seg);
      }
      const rx = seg._rx !== undefined ? seg._rx : seg.x;
      const ry = seg._ry !== undefined ? seg._ry : seg.y;
      const d = Math.max(0, Math.min(last, Math.ceil(rx + ry - 0.001)));
      b[d].push(seg);
    }

    // Track 18-3/18-4: physical technical services trips (snowplow, garbage, firetruck, tankers)
    const serviceTrips = game.state.technicalServices && Array.isArray(game.state.technicalServices.trips)
      ? game.state.technicalServices.trips
      : [];
    for (let i = 0; i < serviceTrips.length; i++) {
      const trip = serviceTrips[i];
      if (!trip || !Number.isFinite(trip.x) || !Number.isFinite(trip.y)) continue;
      if (cull && (trip.x < cull.x0 || trip.x > cull.x1 || trip.y < cull.y0 || trip.y > cull.y1)) continue;
      const tx = Math.round(trip.x), ty = Math.round(trip.y);
      if (tx >= 0 && ty >= 0 && tx < W && ty < H) {
        const tt = tiles[ty * W + tx];
        if (tt && tt.tunnel) continue;
      }
      const seg = {
        part: 'truck',
        kind: 'road',
        x: trip.x,
        y: trip.y,
        dir: trip.dir || 4,
        _run: true,
        _frame: this.frame,
        _serviceTrip: trip,
      };
      resolveRoadSegmentPose(game.state.map, seg);
      const rx = seg._rx !== undefined ? seg._rx : seg.x;
      const ry = seg._ry !== undefined ? seg._ry : seg.y;
      const d = Math.max(0, Math.min(last, Math.ceil(rx + ry - 0.001)));
      b[d].push(seg);
    }
  }

  /**
   * Draw a frame.
   * @param {number} dt seconds since last frame
   * @param {{paused?:boolean}|null} [opts]
   */
  render(dt, opts = null) {
    const T0 = performance.now(); const ph = {}; // phase timings for telemetry/perf.js
    this.resize();
    const { ctx, camera: cam } = this;
    const state = this.game.state;
    const paused = Boolean(opts?.paused || state?.paused);
    const simDt = paused ? 0 : dt;
    const reduceMotion = isReduceMotion();
    if (!paused) this.frame++;
    const animFrame = reduceMotion ? 0 : this.frame;
    this.animFrame = animFrame;
    toylandState.animFrame = animFrame; // TY5 industry animation phase (pack/toyland.js toylandAnimKids)
    industryAnimState.frame = animFrame; // IA3 temperate industry animation phase (pack/industries.js)
    const map = state.map;
    setPoseMap(map);
    roadSideSign.value = getSetting(state, 'roadSide') === 'left' ? -1 : 1; // once per frame (road driving side)
    signalPostSideSign.value = signalPostSide(getSetting(state, 'trainSignalSide'), getSetting(state, 'roadSide')); // construction.train_signal_side
    this.vfx.smokeAmount = Number(getSetting(state, 'smokeAmount')) || 0; // OTTD smoke_amount (render-only)
    setOverlayHeights(this.heights); // module-level: another renderer may have set its own
    const W = map.width;
    const tiles = map.tiles;
    const revealEra = depositRevealEra(state); // T5: Nation deposits show from their era on
    const z = cam.zoom * this.dpr;
    const overlayOnly = this.overlayOnly;
    const todHour = this.overlay.timeOfDayOverride != null
      ? this.overlay.timeOfDayOverride
      : (hourFromTick(this.game?.state?.tick || 0, 4800) + 8.5) % 24;
    const todGrade = sampleTimeOfDayGrade(todHour);
    this.colorGrade = todGrade;
    const colorGradeOn = this.overlay.colorGradeEnabled !== false;
    const segEmissiveStrength = colorGradeOn ? ((todGrade.emissiveStrength || 0) * nightEmissiveFactor(todHour)) : 0;
    const cityNightDarkness = (colorGradeOn && this.overlay.dayNight !== false) ? segEmissiveStrength : 0;
    const lazy = overlayOnly && this.overlayLazy;
    if (lazy && this._overlaySkip(cam, state, paused)) {
      // nothing on the 2D overlay changed: keep the previous pixels, only refresh what picking/GPU vehicles need
      this.collectVehicles(cam.visibleTileRange());
      this.segScreen.length = 0;
      this.vfx.begin(tiles, W, animFrame);
      if (!paused && !reduceMotion) { // GPU path: vehicle/industry smoke is emitted here (the canvas loop that normally does it is skipped)
        const fr = cam.worldRect(HALF_W * 2), sOn = (this.frame & 7) === 0;
        this.pickSegmentsOnly(cam, { r: fr, smokeOn: sOn });
        if (sOn) this.emitIndustrySmoke(cam.visibleTileRange(), fr);
      } else this.pickSegmentsOnly(cam);
      for (const s of this.airSegs) {
        const p = this.tileCenterScreen(s.x, s.y);
        const scr = cam.worldToScreen(p.x, p.y - (s._alt || 0) * 60 - 6);
        this.pushSegScreen(scr.x, scr.y, s._vid);
      }
      return;
    }
    this._ovOps = 0; this._ovAnimOps = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const { topColor, bottomColor } = skyBackdropColors(colorGradeOn ? (todGrade.emissiveStrength || 0) : 0);
    if (typeof ctx.createLinearGradient === 'function') {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, this.canvas.height);
      skyGrad.addColorStop(0, topColor);
      skyGrad.addColorStop(1, bottomColor);
      ctx.fillStyle = skyGrad;
    } else {
      ctx.fillStyle = topColor;
    }
    if (overlayOnly) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); else ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(z, 0, 0, z, (cam.viewW / 2 - cam.x * cam.zoom) * this.dpr, (cam.viewH / 2 - cam.y * cam.zoom) * this.dpr);
    ctx.imageSmoothingEnabled = true;
    setSpriteLod(z);

    const r = cam.worldRect(HALF_W * 2);
    const range = cam.visibleTileRange();
    { const _t = performance.now(); this.collectVehicles(range); ovp('collectVehicles', _t); }
    this.segScreen.length = 0;
    const smokeOn = !paused && !reduceMotion && (this.frame & 7) === 0;
    const selV = this.overlay.selectedVehicleId;
    this.vfx.begin(tiles, W, animFrame);

    // ground + transport come from cached chunks (below everything else)
    this.ground?.syncWinter?.(state);
    this.ground.setBarred(this.game && this.game.ctx ? this.game.ctx.barred || null : null); // level crossing barriers (levelCrossing.js)
    let Tm = performance.now(); ph.setup = Tm - T0;
    const weatherEnabled = this.overlay.weather !== false;
    const rawWeather = weatherEnabled ? getWeatherState(state) : null;
    const isBlizzardEvent = Boolean(state.activeCityEvent && state.activeCityEvent.id === 'heavy_blizzard');
    const activeWeather = weatherEnabled && (rawWeather || isBlizzardEvent)
      ? (isBlizzardEvent
        ? {
            ...(rawWeather || { kind: 'snow', intensity: 0.95, fade: 1 }),
            blizzard: true,
            intensity: Math.max(0.85, Number(rawWeather?.intensity) || 0.95),
            fade: Math.max(0.85, Number.isFinite(Number(rawWeather?.fade)) ? Number(rawWeather.fade) : 1),
          }
        : rawWeather)
      : null;
    if (!overlayOnly) this.ground.draw(ctx, range, z, (this.frame & 31) === 0, 6, r);
    if (!overlayOnly) drawWaterLife(ctx, map, this.heights, range, this.animFrame, todGrade, reduceMotion, activeWeather?.kind);
    ph.ground = performance.now() - Tm; Tm = performance.now();
    { const _a = this._ovOps; drawUnderlays(ctx, map, this.overlay); this._ovAnimOps += this._ovOps - _a; }
    if (this.overlay.deposits) drawDepositsOverlay(ctx, map, range, this.heights, this.overlay.depositsFilter || null, cam.zoom, revealEra);
    // one shared water test for the whole frame (was a new closure per object tile); reads its tile from wx/wy
    let wx = 0, wy = 0;
    const fieldAt = (dx, dy) => { const nx = wx + dx, ny = wy + dy; return nx >= 0 && ny >= 0 && nx < W && ny < map.height && map.tiles[ny * W + nx].field !== undefined; };
    fieldAt.isRoad = (dx, dy) => { const nx = wx + dx, ny = wy + dy; return nx >= 0 && ny >= 0 && nx < W && ny < map.height && Boolean(map.tiles[ny * W + nx].road); };
    const waterAt = (dx, dy) => { const nx = wx + dx, ny = wy + dy; return nx >= 0 && ny >= 0 && nx < W && ny < map.height && shipPassable(map, ny * W + nx); };
    { const _a = this._ovOps; drawTrafficControl(ctx, this.game, this.heights, range); this._ovAnimOps += this._ovOps - _a; }
    { const _a = this._ovOps; drawConstructionSites(ctx, this.game, this.heights, range); this._ovAnimOps += this._ovOps - _a; }
    if (this.overlay.bottlenecks) drawBottlenecks(ctx, this.game, this.heights, range);
    if (this.overlay.environment) drawEnvironmentOverlay(ctx, this.game, null, { mode: this.overlay.environment, envMap: this.overlay.envMap || null, heights: this.heights, range });
    drawZonesOverlay(ctx, this.game, this.heights, range);
    if (this.overlay.buildingPreview) drawPlacementPreview(ctx, this.game, this.heights, this.overlay.buildingPreview);

    const tr = loadTransparency(); // null when every transparency toggle is off (renderer/transparency.js)
    const ca = catenaryAlpha(tr); // OpenTTD TO_CATENARY (UI only): overhead wires fade together
    // TY: toyland industry ground is the lowest layer: draw it for every visible industry tile first, so the
    // buildings of the object pass below are never painted over by the ground of a later diagonal (OTTD)
    toylandState.groundDone = false;
    if (toylandState.on) {
      for (let d = range.x0 + range.y0; d <= range.x1 + range.y1; d++) {
        const xa = Math.max(range.x0, d - range.y1), xb = Math.min(range.x1, d - range.y0);
        for (let x = xa; x <= xb; x++) {
          const y = d - x;
          const tile = tiles[y * W + x];
          const b = tile.building;
          if (!b || b.type !== 'industry') continue;
          const sx = (x - y) * HALF_W;
          const sy = (x + y) * HALF_H - this.heights.centerH(x, y) * HEIGHT_STEP;
          if (sx < r.x0 || sx > r.x1 || sy < r.y0 - 20 || sy > r.y1 + 160) continue;
          const ind = this.industryLookup(b.industryId);
          if (ind) drawToylandIndustryGround(ctx, ind, x, y, sx, sy - HALF_H);
        }
      }
    }
    toylandState.groundDone = toylandState.on;
    ph.overlays = performance.now() - Tm; Tm = performance.now(); // underlays, city buildings, living city
    // static objects from cached chunks (objectCache.js); vehicle-adjacent chunks stay in the loop below.
    // Transparency toggles and toyland keep the live path (per-tile alpha / ground-first pass).
    const nationOcc = syncNationOccupancy(state, map, this._nationOcc);
    const nationOccupiedAt = nationOcc.tiles.size ? (tx, ty) => nationOcc.tiles.has(ty * W + tx) : null;
    const dMin = range.x0 + range.y0;
    const dMax = range.x1 + range.y1;
    const nationBuckets = this._nationBuckets;
    nationBuckets.clear();
    const nationExtraFront = this._nationExtraFront;
    nationExtraFront.clear();
    const nationForeground = [];
    const headlightSegs = this._headlightSegs || (this._headlightSegs = []);
    headlightSegs.length = 0;
    const nationBuildings = state.nationBuildings;
    const nationSites = state.nationConstructionSites;
    const hasNationEntities =
      (Array.isArray(nationBuildings) && nationBuildings.length > 0) ||
      (Array.isArray(nationSites) && nationSites.length > 0);
    const cityPass = prepareCityBuildingBuckets(this.game, this.heights, range, {
      dMin,
      dMax,
      zoom: cam.zoom,
      utilityOverlay: !!this.overlay.utilityOverlay,
      nightDarkness: cityNightDarkness,
      reduceMotion,
      smoke: this.smoke,
      smokeOn,
    });
    if (cityPass.extraFront) {
      for (const ti of cityPass.extraFront) nationExtraFront.add(ti);
    }
    const nationLod = hasNationEntities ? getNationLodTier(Number.isFinite(cam.zoom) ? cam.zoom : 1) : 'high';
    const nationTick = reduceMotion ? 0 : (Number(state.tick) || 0);
    if (hasNationEntities) {
      const H = map.height;
      const FRONT_R = 3;
      this._nationSpatialIndex.syncIfChanged(nationBuildings, nationSites, state.nationVersion);
      const visibleNation = this._nationSpatialIndex.queryRange(range.x0 - 4, range.x1 + 4, range.y0 - 4, range.y1 + 4);
      for (let i = 0; i < visibleNation.length; i++) {
        const it = visibleNation[i];
        const obj = it.entity;
        const bid = obj.buildingId || obj.id || '';
        const [fw, fh] = resolveNationFootprint(bid, obj);
        const frontD = (it.x + fw - 1) + (it.y + fh - 1);
        const entry = { it, obj, bid, fw, fh, frontD };
        if (frontD > dMax) {
          nationForeground.push(entry);
        } else {
          const bucketD = Math.max(dMin, frontD);
          let arr = nationBuckets.get(bucketD);
          if (!arr) {
            arr = [];
            nationBuckets.set(bucketD, arr);
          }
          arr.push(entry);
        }
        const bx = it.x | 0;
        const by = it.y | 0;
        for (let dy = 0; dy <= fh - 1 + FRONT_R; dy++) {
          const ty = by + dy;
          if (ty < 0 || ty >= H) continue;
          for (let dx = 0; dx <= fw - 1 + FRONT_R; dx++) {
            if (dx < fw && dy < fh) continue;
            const tx = bx + dx;
            if (tx < 0 || tx >= W) continue;
            nationExtraFront.add(ty * W + tx);
          }
        }
      }
    }
    const objCache = this.objCache;
    objCache.bind(map);
    if (nationOcc.changed) objCache.releaseAll();
    if (!tr && !toylandState.on && !overlayOnly) {
      objCache.draw(ctx, range, z, {
        view: r,
        key: `${arcticState.on}|${tropicState.on}|${packActive()}|${vectorHouseActive()}|${getSeason()}|${Math.round(getWinterBlend() * 100)}`,
        buckets: this.buckets, extraFront: nationExtraFront.size ? nationExtraFront : null, smokeOn, frame: animFrame,
        drawTile: (c, x, y) => {
          const tile = tiles[y * W + x];
          const lb = tile.building;
          if (!(lb || tile.object || tile.terrain === 'forest' || tile.field !== undefined || isDepositRevealed(tile.deposit, revealEra) || (tile.trees | 0) > 0)) return null;
          const sx = (x - y) * HALF_W, sy = (x + y) * HALF_H - this.heights.centerH(x, y) * HEIGHT_STEP;
          wx = x; wy = y;
          const piece = drawObject(c, tile, x, y, sx, sy, this.industryLookup, waterAt, fieldAt, nationOccupiedAt);
          return piece && SMOKE[piece] ? { piece, sx, sy } : null; // only pieces that emit smoke (as the live loop)
        },
        emit: (sx, sy, piece) => {
          const sm = SMOKE[piece]; if (!sm) return;
          const [ou, ov, oz] = sm;
          const [px, py] = P(ou, ov, oz);
          this.smoke.emit(sx + px, sy + py, 3, piece === 'chimney' || piece === 'blast');
        },
      });
    } else { objCache.cachedNow.clear(); objCache.perf = null; }
    ph.objCache = performance.now() - Tm; Tm = performance.now();
    const lc = { tiles: 0, segs: 0, objLive: 0, arrows: 0, decks: 0 }; // loop draw counts (telemetry)
    const skip = this.debugSkip || null; // perf experiments only: { vehicles, objLive } (set from the console)
    // per-frame telemetry for frontend/perf.js (paint counts from the cached chunk draws)
    this.perfFrame = { screenPx: this.canvas.width * this.canvas.height, zoom: cam.zoom, ground: this.ground.perf ? { ...this.ground.perf, pending: this.ground.pending } : null, obj: objCache.perf || null };
    const nationScale = z <= 1.1 ? 1 : z <= 2.2 ? 2 : 4;
    const drawNationEntry = ({ it, obj, bid, fw, fh }) => {
      const cx = it.x + (fw - 1) * 0.5;
      const cy = it.y + (fh - 1) * 0.5;
      const h = typeof this.heights.surfaceH === 'function'
        ? this.heights.surfaceH(cx, cy)
        : this.heights.centerH(
          Math.max(0, Math.min(W - 1, Math.round(cx))),
          Math.max(0, Math.min(map.height - 1, Math.round(cy))),
        );
      const p = tileToScreen(cx, cy, h);
      const drawOpts = { footprint: [fw, fh], scale: nationScale };
      const isSite = Boolean(it.isSite || it.kind === 'site');
      if (nationLod === 'strategic') {
        drawStrategicLodBuilding(ctx, p.x, p.y, it.category, isSite, drawOpts);
      } else if (isSite) {
        const prog = Number(obj.progress) || 0;
        const siteTick = nationLod === 'high' ? nationTick : 0;
        if (EARLY_NATION_ID_SET.has(bid)) {
          drawEarlyConstructionSite(ctx, p.x, p.y, prog, siteTick, drawOpts);
        } else {
          drawModernConstructionSite(ctx, p.x, p.y, prog, siteTick, drawOpts);
        }
      } else {
        const animTick = nationLod === 'high' ? nationTick : 0;
        this._nationSpriteCache.drawCachedBuilding(ctx, bid, p.x, p.y, animTick, drawOpts);
      }
    };
    // Elevated high-speed viaducts (Monorail trk=2, Maglev trk=3): drawn before the diagonal
    // vehicle/object loop so ground terrain/shadows sit underneath and elevated trains ride on top.
    if (!overlayOnly) drawHighSpeedViaducts(ctx, map, range, this.heights, r);
    if (state.resv && !overlayOnly) drawReservedTracks(ctx, state, this.heights, range);
    for (let d = overlayOnly ? dMax + 1 : dMin; d <= dMax; d++) {
      const xa = Math.max(range.x0, d - range.y1), xb = Math.min(range.x1, d - range.y0);
      // Bridge decks back pass (piers, deck slab, back parapet, road/rail surface) BEFORE vehicles on diagonal d
      const fbBack = classAlpha(tr, 'bridges');
      if (fbBack !== 0) {
        if (fbBack !== 1) ctx.globalAlpha = fbBack;
        for (let x = xa; x <= xb; x++) {
          const y = d - x;
          const t = tiles[y * W + x];
          if (!t || t.bridgeDeck === undefined) continue;
          const dsx = (2 * x - d) * HALF_W;
          if (dsx < r.x0 - 64 || dsx > r.x1 + 64) continue;
          const dsy = d * HALF_H - this.heights.centerH(x, y) * HEIGHT_STEP;
          if (dsy < r.y0 - 100 || dsy > r.y1 + 100) continue;
          if (modernRoads()) {
            lc.decks++;
            drawBridgeVectorBack(ctx, t, dsx, dsy, this.heights, map, x, y);
          } else if (packActive() && !t.bridgeRamp) {
            drawDeckBack(ctx, t, dsx, d * HALF_H, this.heights.tileCorners(x, y));
          } else {
            lc.decks++;
            drawLandBridgeBack(ctx, t, dsx, dsy, this.heights, map, x, y);
          }
        }
        if (fbBack !== 1) ctx.globalAlpha = 1;
      }
      // vehicles on this diagonal (sorted back-to-front by isometric depth x+y)
      const bucket = this.buckets[d];
      if (bucket && bucket.length) {
        if (bucket.length > 1) {
          bucket.sort((a, b) => {
            const ax = a._rx !== undefined ? a._rx : a.x, ay = a._ry !== undefined ? a._ry : a.y;
            const bx = b._rx !== undefined ? b._rx : b.x, by = b._ry !== undefined ? b._ry : b.y;
            return (ax + ay) - (bx + by) || (ax - ay) - (bx - by) || (a._vid || 0) - (b._vid || 0);
          });
        }
        for (const s of bucket) {
          const vk = s._info ? s._info.kind : s.kind;
          const layer = vk === 'train' ? 'rail' : vk === 'road' ? 'road' : null;
          const p = this.tileCenterScreenInto(s.x, s.y, this._tp, layer);
          if (p.x < r.x0 || p.x > r.x1 || p.y < r.y0 || p.y > r.y1 + 140) continue;
          if (skip && skip.vehicles) continue;
          lc.segs++;
          s._emissiveStrength = segEmissiveStrength;
          drawSegment(ctx, s, p.x, p.y, s._vid != null && s._vid === selV);
          if (s._headlight) headlightSegs.push(s._headlight);
          if (s._vid != null) {
            const pickX = s._dx !== undefined && s._dy !== undefined ? p.x + (s._dx - s._dy) * HALF_W : p.x;
            const pickY = s._dx !== undefined && s._dy !== undefined ? p.y + (s._dx + s._dy) * HALF_H : p.y;
            const scr = cam.worldToScreen(pickX, pickY - 6);
            this.pushSegScreen(scr.x, scr.y, s._vid);
          }
          if (!paused && !reduceMotion) this.vfx.segment(this.smoke, s, p.x, p.y, smokeOn);
        }
      }
      // City buildings whose south-most footprint diagonal lands on `d` (with aligned night window emissives)
      const cbBucket = cityPass.buckets ? cityPass.buckets.get(d) : null;
      if (cbBucket) {
        for (let i = 0; i < cbBucket.length; i++) {
          cityPass.drawItem(ctx, cbBucket[i]);
        }
      }
      // Nation buildings & construction sites whose front-most diagonal lands on `d`
      // Drawn after vehicles on `d` (occluding vehicles behind the building) and before same-diagonal static objects
      const nbBucket = nationBuckets.get(d);
      if (nbBucket) {
        for (let i = 0; i < nbBucket.length; i++) {
          drawNationEntry(nbBucket[i]);
        }
      }
      // static objects
      for (let x = xa; x <= xb; x++) {
        const y = d - x;
        const sx = (x - y) * HALF_W;
        const tile = tiles[y * W + x];
        wx = x; wy = y;
        const sy = (x + y) * HALF_H - this.heights.centerH(x, y) * HEIGHT_STEP;
        lc.tiles++;
        if (!(sx < r.x0 || sx > r.x1) && sy >= r.y0 - 20 && sy <= r.y1 + 340 && (tile.building || tile.object || tile.terrain === 'forest' || tile.field !== undefined || isDepositRevealed(tile.deposit, revealEra) || (tile.trees | 0) > 0)) {
          // transparency toggles (UI only): hidden trees skip the draw, faded objects use globalAlpha; tr null = unchanged
          const ta = tr ? tileTransparency(tile, tr) : 1;
          let piece = null;
          if (ta !== 0 && !objCache.isCached(x, y)) { // cached tiles were drawn by the pre-pass (smoke too)
            if (ta !== 1) ctx.globalAlpha = ta;
            if (!(skip && skip.objLive)) { lc.objLive++; piece = drawObject(ctx, tile, x, y, sx, sy, this.industryLookup, waterAt, fieldAt, nationOccupiedAt); }
            if (ta !== 1) ctx.globalAlpha = 1;
          }
          if (piece && smokeOn && SMOKE[piece] && ((x * 7 + y * 3 + (this.frame >> 3)) % 3 === 0)) {
            const [ou, ov, oz] = SMOKE[piece];
            const [px, py] = P(ou, ov, oz);
            this.smoke.emit(sx + px, sy + py, 3, piece === 'chimney' || piece === 'blast');
          }
        }
        if (tile.oneWay && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) { lc.arrows++; drawOneWayArrow(ctx, sx, sy, tile.oneWay, tile.road | 0); }
        if (tile.bridgeDeck !== undefined && sy >= r.y0 - 100 && sy <= r.y1 + 100 && !(sx < r.x0 - 64 || sx > r.x1 + 64)) {
          const fb = classAlpha(tr, 'bridges'); // transparency toggle (UI only; hidden = 0)
          if (fb !== 0) {
            if (fb !== 1) ctx.globalAlpha = fb;
            if (modernRoads()) {
              lc.decks++;
              drawBridgeVectorFront(ctx, tile, sx, sy, this.heights, map, x, y);
            } else if (!packActive() || tile.bridgeRamp) {
              drawLandBridgeFront(ctx, tile, sx, sy, this.heights, map, x, y);
            } else if (!drawDeckFront(ctx, tile, sx, (x + y) * HALF_H)) {
              lc.decks++;
              drawLandBridgeDeck(ctx, tile, sx, sy, this.heights, map, x, y);
            }
            if (fb !== 1) ctx.globalAlpha = 1;
          }
        }
        if (tile.aqueduct && tile.aqueduct.role === 'deck' && sy >= r.y0 - 100 && sy <= r.y1 + 100 && !(sx < r.x0 - 64 || sx > r.x1 + 64)) drawAqueductDeck(ctx, tile, sx, sy, this.heights, x, y);
        if (tile.tunnelPortal && sy >= r.y0 - 60 && sy <= r.y1 + 60 && !(sx < r.x0 - 64 || sx > r.x1 + 64)) drawTunnelPortal(ctx, tile, sx, (x + y) * HALF_H, this.heights.tileCorners(x, y), map, x, y);
        if (tile.elec && tile.rail && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) drawCatenary(ctx, tile, x + 1 < W ? map.tiles[y * W + x + 1] : null, y + 1 < map.height ? map.tiles[(y + 1) * W + x] : null, sx, sy, ca, map, x, y, this.heights);
        if (tile.tram && !tile.rail && (!tile.building || (tile.building.type === 'station' && tile.building.kind === 'tram')) && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) drawTramWires(ctx, tile, sx, sy, this.heights.tileCorners(x, y), ca);
        if (tile.signal && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) {
          const fa = classAlpha(tr, 'signs'); // signs toggle (UI only): fade the signal post; hidden = 0
          if (fa !== 1) ctx.globalAlpha = fa;
          const aspect = typeof pathSignals.signalAspect === 'function'
            ? pathSignals.signalAspect(state, x, y)
            : (state.resv && state.resv[y * W + x] !== undefined ? 'red' : 'green');
          drawSignalPost(ctx, sx, sy, aspect, typeof tile.signal === 'object' ? tile.signal.type : 'block', typeof tile.signal === 'object' ? tile.signal.dir : 0, signalPostSideSign.value);
          if (fa !== 1) ctx.globalAlpha = 1;
        }
        if ((tile.road || tile.rail || tile.overBridge) && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) {
          drawParallelLightPole(ctx, tile, map, x, y, sx, sy, this.heights, segEmissiveStrength);
        }
        if (cam.zoom >= 0.65 && !(sx < r.x0 || sx > r.x1) && sy >= r.y0 - 40 && sy <= r.y1 + 40) {
          const streetAnim = reduceMotion ? 0 : this.animFrame;
          if (tile.station || (tile.building && tile.building.type === 'station')) {
            drawStationLife(ctx, tile, x, y, sx, sy, streetAnim, cam.zoom);
          }
          if (tile.road && !tile.building && !tile.bridgeDeck) {
            drawCurbsideParkedCars(ctx, tile, x, y, sx, sy, cam.zoom, map);
            drawSidewalkPedestrians(ctx, tile, x, y, sx, sy, streetAnim, cam.zoom, map);
          }
        }
      }
    }
    // Foreground City buildings whose south-most diagonal extends past `dMax`
    if (!overlayOnly && cityPass.foreground && cityPass.foreground.length) {
      for (let i = 0; i < cityPass.foreground.length; i++) {
        cityPass.drawItem(ctx, cityPass.foreground[i]);
      }
    }
    // Foreground Nation buildings whose front-most diagonal extends past `dMax`
    if (!overlayOnly && nationForeground.length) {
      if (nationForeground.length > 1) {
        nationForeground.sort((a, b) => a.frontD - b.frontD);
      }
      for (let i = 0; i < nationForeground.length; i++) {
        drawNationEntry(nationForeground[i]);
      }
    }

    { const _t = performance.now(); if (overlayOnly) this.pickSegmentsOnly(cam, !paused && !reduceMotion ? { r, smokeOn } : null); ovp('pickSegments', _t); }
    if (overlayOnly && smokeOn && !reduceMotion) this.emitIndustrySmoke(range, r);
    toylandState.groundDone = false;
    ph.loop = performance.now() - Tm; Tm = performance.now(); // per-diagonal vehicles + live objects
    // Post-vehicle catenary pass: overhead wires span visibly above electric trains.
    if (ca > 0 && !overlayOnly) drawCurvedRailCatenary(ctx, map, range, this.heights, r, ca);
    { const _t = performance.now(), _a = this._ovOps; drawFactoryConduits(ctx, state, this.heights, range, { zoom: cam.zoom }); this._ovAnimOps += this._ovOps - _a; ovp('factoryConduits', _t); }
    { const _t = performance.now(), _a = this._ovOps; drawUtilityConduits(ctx, state, this.heights, range, { mode: 'base', zoom: cam.zoom }); this._ovAnimOps += this._ovOps - _a; ovp('utilityConduitsBase', _t); }
    if (this.showMetro) drawMetroOverlay(ctx, this, range);
    { const _a = this._ovOps; if (this.game.state.disasters) drawDisasters(ctx, this.game.state, (x, y) => this.tileCenterScreen(x, y), animFrame); this._ovAnimOps += this._ovOps - _a; } // disasters setting: nothing when idle
    const windSpeed = activeWeather && activeWeather.kind === 'rain' ? 14 : (activeWeather && activeWeather.blizzard ? 24 : 5);
    const windX = reduceMotion ? 0 : windSpeed * 0.85;
    const windY = reduceMotion ? 0 : windSpeed * 0.25;
    { const _t = performance.now(), _a = this._ovOps; this.smoke.draw(ctx, simDt, r, { windX, windY, nightEmissive: segEmissiveStrength }); this._ovAnimOps += this._ovOps - _a; ovp('smoke', _t); }
    // IA5 bubble generator effect (render-only, OTTD EV_BUBBLE): toyland view only
    { const _a = this._ovOps; drawBubbles(ctx, toylandState.on ? toylandState.pack : null, simDt); this._ovAnimOps += this._ovOps - _a; }
    const vpW = this.canvas.width / this.dpr;
    const vpH = this.canvas.height / this.dpr;
    if (overlayOnly) {
      // GPU world pass owns lighting/weather (P1: fixed light); nothing to grade on a transparent overlay
    } else if (colorGradeOn) {
      // Apply split-tone atmospheric grade to the world scene BEFORE additive warm emissive pools
      // so the night multiply pass does not crush/muddy localized light pools.
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      drawTimeOfDayColorGrade(ctx, todGrade, { width: vpW, height: vpH }, activeWeather);
      ctx.setTransform(z, 0, 0, z, (cam.viewW / 2 - cam.x * cam.zoom) * this.dpr, (cam.viewH / 2 - cam.y * cam.zoom) * this.dpr);
      drawWarmEmissivePools(ctx, this.game?.state, this.heights, range, todGrade, getBuildingEmissiveProfile, this.game?.state?.tick || 0, { metroOverlay: !!this.showMetro, leadSegments: headlightSegs, weather: activeWeather });
      // Decoupled night window lights & weather particles (no legacy ambient tint).
      drawAtmosphereOverlay(ctx, this.game, this.heights, range, {
        width: vpW,
        height: vpH,
        dpr: this.dpr,
        dayNight: this.overlay.dayNight,
        weather: this.overlay.weather,
        ambientTint: false,
        nightLights: true,
        skipCityLights: true,
        nightDarkness: segEmissiveStrength,
      });
    } else {
      // GRADING: OFF -> truly neutral lighting output (no ambient tint fallback), while still drawing weather particles.
      drawAtmosphereOverlay(ctx, this.game, this.heights, range, {
        width: vpW,
        height: vpH,
        dpr: this.dpr,
        dayNight: false,
        weather: this.overlay.weather,
        ambientTint: false,
        nightLights: false,
      });
    }
    // aircraft: above the map pass and ground emissive pools (shadow on the ground, body lifted by altitude)
    if (this.airSegs.length) {
      const seen = this._airSeen;
      seen.clear();
      for (const s of this.airSegs) seen.add(s._vid);
      if (!overlayOnly) pruneAir(seen);
      if (!overlayOnly) drawAircraftLayer(ctx, this.airSegs, (x, y) => this.tileCenterScreen(x, y), selV, { emissiveStrength: segEmissiveStrength, tick: animFrame });
      for (const s of this.airSegs) {
        const p = this.tileCenterScreen(s.x, s.y);
        const scr = cam.worldToScreen(p.x, p.y - (s._alt || 0) * 60 - 6);
        this.pushSegScreen(scr.x, scr.y, s._vid);
      }
    }
    // Build/remove preview & nation placement ghost: drawn after ground emissive pools so pools don't bleed over ghosts
    const ghostOn = !!this.overlay.preview && drawPreviewGhost(ctx, map, this.heights, this.overlay.preview, range);
    { const _a = this._ovOps; if (this.overlay.nationPreview) drawNationPlacementOverlay(ctx, this.overlay.nationPreview, this.heights, map, this.game?.state?.tick || 0); this._ovAnimOps += this._ovOps - _a; }
    const utilityMode = getUtilityOverlayMode(this);
    if (utilityMode === 'power' || utilityMode === 'water' || utilityMode === 'heating') {
      drawUtilityConduits(ctx, state, this.heights, range, { mode: utilityMode, zoom: cam.zoom });
    }
    if (utilityMode) drawUtilityOverlay(ctx, state, this.heights, { mode: utilityMode, heights: this.heights, range, zoom: cam.zoom });
    { const _t = performance.now(); drawOverlays(ctx, map, ghostOn ? { ...this.overlay, preview: null } : this.overlay); ovp('drawOverlays', _t); }
    { const _t = performance.now(), _a = this._ovOps; this.drawCriticalAlertBadges(ctx, state, range, cam, paused); this._ovAnimOps += this._ovOps - _a; ovp('badges', _t); }
    // screen-space labels and floating texts: last, always above vehicles
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    { const _t = performance.now(), _a = this._ovOps; if (this.showLinks) drawLinkOverlay(ctx, this, cam); this._ovAnimOps += this._ovOps - _a; ovp('linkOverlay', _t); }
    { const _t = performance.now(), _a = this._ovOps; this.floating.draw(ctx, simDt, cam, !!(tr && tr.text)); this._ovAnimOps += this._ovOps - _a; ovp('floating', _t); } // OpenTTD TransparencyOption::Text: hide income popups
    // town/station name signs (screen space); the hit list feeds click-to-open in input.js
    ph.late = performance.now() - Tm; Tm = performance.now(); // late: aircraft, effects
    { const _t = performance.now(); drawLabels(ctx, this, cam); ovp('labels', _t); }
    ph.labels = performance.now() - Tm;
    if (this.perfFrame) { this.perfFrame.phases = ph; this.perfFrame.loopCounts = lc; this.perfFrame.renderScale = this.renderScale.factor; this.perfFrame.dpr = this.dpr; }
    // adaptive resolution: the new backing size applies from the next frame's resize()
    if (!this.fixedView && this.renderScale) {
      const gp = this.ground.perf, op = this.objCache.perf;
      const building = !!((gp && gp.built) || this.ground.pending || (op && (op.built || op.missing)));
      this.renderScale.sample(performance.now() - T0, this.baseDpr || 1, building);
    }
    const pv = this.overlay.preview;
    if (pv && pv.label && pv.tiles.length) {
      const t = pv.tiles[pv.tiles.length - 1];
      const h = Math.max(0, this.heights.centerH(t.x, t.y));
      const s = cam.worldToScreen((t.x - t.y) * HALF_W, (t.x + t.y) * HALF_H - h * HEIGHT_STEP);
      drawLabel(ctx, s.x, s.y, pv.label, pv.ok);
    }
    if (lazy) this._overlayDrawn(paused);
  }

  /** overlayOnly: count 2D primitives so the lazy overlay knows whether anything was drawn (and whether it animates). */
  _countCtxOps() {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const m of ['fill', 'stroke', 'fillRect', 'strokeRect', 'drawImage', 'fillText', 'strokeText']) {
      const orig = ctx[m];
      if (typeof orig !== 'function') continue;
      ctx[m] = (...a) => { this._ovOps++; return orig.apply(ctx, a); };
    }
  }

  /** Everything the overlay's pixels depend on besides game ticks (null = cannot be summarised cheaply -> always redraw). */
  _overlayKey(cam, state) {
    let os;
    try { os = JSON.stringify(this.overlay); } catch { return null; }
    if (os.length > 6000) return null;
    const p = loadLabelPrefs();
    let tr = '';
    try { tr = JSON.stringify(loadTransparency()); } catch { /* ignore */ }
    return [cam.x, cam.y, cam.zoom, this.canvas.width, this.canvas.height, this.dpr, this.showLinks ? 1 : 0, this.showMetro ? 1 : 0,
      p.towns ? 1 : 0, p.stations ? 1 : 0, p.signs ? 1 : 0, state.towns ? state.towns.length : 0, state.stations ? state.stations.length : 0,
      state.signs ? state.signs.length : 0, getUtilityOverlayMode(this) || '', tr, os].join('|');
  }

  /** @returns {boolean} true when the previous overlay pixels are still valid (skip the redraw). */
  _overlaySkip(cam, state, paused) {
    const key = this._overlayKey(cam, state);
    this._ovKeyNext = key;
    if (this._ovForce || this._ovAnim || key === null || key !== this._ovKey) return false;
    if (this.smoke.count > 0 || this.floating.items.length > 0) return false;
    const pings = this.overlay.mapPings;
    if (pings && pings.length) return false;
    // heartbeat: state the key cannot see (town population text, construction progress, ...) refreshes at 2 Hz (1 Hz paused)
    return performance.now() - this._ovLast < (paused ? 1000 : 500);
  }

  _overlayDrawn() {
    this._ovKey = this._ovKeyNext === undefined ? null : this._ovKeyNext;
    this._ovLast = performance.now();
    this._ovForce = false;
    this._ovAnim = this._ovAnimOps > 0 || this.smoke.count > 0 || this.floating.items.length > 0;
    this.overlayHasContent = this._ovOps > 0;
  }

  /**
   * Always-on Critical Alert Micro-Icons pass (world isometric space).
   * Culled to visible tile range and skipped when zoom < 0.5.
   * Surfaces broken utilities (no power, no water, unheated winter homes), storage_full bottlenecks,
   * stalled construction sites, and low/empty liquid-fuel vehicles using crisp Canvas 2D vector icons
   * in the Railhead Dispatch v2 palette. Respects `isReduceMotion()`.
   */
  drawCriticalAlertBadges(ctx, state, range, cam, paused = false) {
    if (!state || !cam || cam.zoom < 0.5 || !range) return;
    const map = state.map;
    if (!map) return;
    const W = map.width;
    const H = map.height;
    const now = Date.now();
    const reduceMotion = isReduceMotion() || paused;
    const x0 = range.x0 - 2, x1 = range.x1 + 2, y0 = range.y0 - 2, y1 = range.y1 + 2;

    const hAt = (tx, ty) => {
      if (this.heights && typeof this.heights.surfaceH === 'function') return this.heights.surfaceH(tx, ty);
      const ix = Math.max(0, Math.min(W - 1, Math.round(tx)));
      const iy = Math.max(0, Math.min(H - 1, Math.round(ty)));
      return map.tiles[iy * W + ix]?.height || 0;
    };

    const drawVectorIcon = (kind, cx, cy) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (kind === 'power') {
        // Crisp lightning bolt polygon
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(0.8, -5.2);
        ctx.lineTo(-3.6, 0.6);
        ctx.lineTo(-0.3, 0.6);
        ctx.lineTo(-1.2, 5.2);
        ctx.lineTo(3.6, -0.8);
        ctx.lineTo(0.3, -0.8);
        ctx.closePath();
        ctx.fill();
      } else if (kind === 'water') {
        // Crisp water droplet path
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(0, -5.0);
        ctx.bezierCurveTo(3.6, -0.4, 4.0, 2.2, 0, 4.8);
        ctx.bezierCurveTo(-4.0, 2.2, -3.6, -0.4, 0, -5.0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(-1.1, 1.0, 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'storage') {
        // Isometric crate / silo box
        ctx.strokeStyle = '#fbbf24';
        ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.rect(-4.2, -3.6, 8.4, 7.2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-4.2, -1.0);
        ctx.lineTo(4.2, -1.0);
        ctx.moveTo(-1.4, 1.2);
        ctx.lineTo(1.4, 1.2);
        ctx.stroke();
      } else if (kind === 'stall') {
        // Railhead Dispatch warning triangle + exclamation mark
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(0, -4.8);
        ctx.lineTo(4.8, 4.0);
        ctx.lineTo(-4.8, 4.0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#1c1a17';
        ctx.fillRect(-0.75, -1.8, 1.5, 3.2);
        ctx.fillRect(-0.75, 2.1, 1.5, 1.2);
      } else if (kind === 'fuel') {
        // Fuel pump silhouette
        ctx.fillStyle = '#f3ede0';
        ctx.fillRect(-3.8, -4.0, 5.2, 8.0);
        ctx.fillStyle = '#1c1a17';
        ctx.fillRect(-2.7, -2.9, 3.0, 2.4);
        ctx.strokeStyle = '#f3ede0';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(1.4, -2.2);
        ctx.lineTo(3.4, -0.8);
        ctx.lineTo(3.4, 2.6);
        ctx.lineTo(2.0, 2.6);
        ctx.stroke();
      } else if (kind === 'cold') {
        // 6-point winter frost / snowflake crystal
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let a = 0; a < 3; a++) {
          const ang = (a * Math.PI) / 3;
          const dx = Math.cos(ang) * 4.5;
          const dy = Math.sin(ang) * 4.5;
          ctx.moveTo(-dx, -dy);
          ctx.lineTo(dx, dy);
        }
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(0, 0, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawPill = (cx, cy, kind, border, bg, alpha = 1) => {
      const pw = 18, ph = 16;
      const px = Math.round(cx - pw / 2);
      const py = Math.round(cy - ph / 2);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(px, py, pw, ph, 4);
      } else {
        ctx.rect(px, py, pw, ph);
      }
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      drawVectorIcon(kind, cx, cy);
    };

    const powerByB = state.powerGrid && state.powerGrid.byBuilding ? state.powerGrid.byBuilding : null;
    const waterByB = state.waterNetwork && state.waterNetwork.byBuilding ? state.waterNetwork.byBuilding : null;

    const isWinter = Boolean(
      (state.activeCityEvent && state.activeCityEvent.id === 'heavy_blizzard')
      || (state.date && typeof state.date.month === 'number' && isWinterMonth(
        state.date.month === 12 ? 12 : (state.date.month >= 0 && state.date.month <= 11 ? state.date.month + 1 : state.date.month)
      ))
      || (typeof state.month === 'number' && isWinterMonth(state.month))
    );

    const activeHeatPlants = [];
    if (isWinter) {
      const collectHeat = (arr) => {
        if (!Array.isArray(arr)) return;
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (!b) continue;
          const done = typeof b.stage === 'number' ? b.stage >= 3 : b.completed !== false;
          if (!done || b.lastRan === false) continue;
          const tid = b.buildingId || b.type || '';
          const isHeat = tid === 'heating_plant' || tid === 'coal_power_plant' || tid === 'district_heating_plant'
            || (typeof b.heatingCapacity === 'number' && b.heatingCapacity > 0);
          if (!isHeat) continue;
          const hx = typeof b.originX === 'number' ? b.originX : b.x;
          const hy = typeof b.originY === 'number' ? b.originY : b.y;
          if (!Number.isFinite(hx) || !Number.isFinite(hy)) continue;
          const rad = (typeof b.heatingRadius === 'number' && b.heatingRadius > 0)
            ? b.heatingRadius
            : (tid === 'coal_power_plant' ? COAL_PLANT_HEATING_RADIUS : HEATING_PLANT_RADIUS);
          activeHeatPlants.push({ x: hx, y: hy, radius: rad });
        }
      };
      collectHeat(state.cityBuildings);
      collectHeat(state.nationBuildings);
    }

    const isHomeUnheated = (b, ox, oy) => {
      if (!isWinter) return false;
      if (typeof b.heatingRatio === 'number') return b.heatingRatio <= 0;
      const pop = (typeof b.pop === 'number' ? b.pop : 0) || (typeof b.housingCap === 'number' ? b.housingCap : 0);
      if (pop <= 0) return false;
      for (let pi = 0; pi < activeHeatPlants.length; pi++) {
        const pl = activeHeatPlants[pi];
        if (Math.abs(ox - pl.x) + Math.abs(oy - pl.y) <= pl.radius) return false;
      }
      return true;
    };

    const CRIT_BG = 'rgba(28, 26, 23, 0.94)';
    const CRIT_BORDER = '#d94826';
    const WARN_BG = 'rgba(28, 26, 23, 0.94)';
    const WARN_BORDER = '#e0a12b';
    const COLD_BG = 'rgba(12, 52, 78, 0.94)';
    const COLD_BORDER = '#38bdf8';

    ctx.save();

    // 1. Operational City/Republic buildings & stalled construction sites
    const cityBuildings = state.cityBuildings;
    if (Array.isArray(cityBuildings) && cityBuildings.length) {
      for (let i = 0; i < cityBuildings.length; i++) {
        const b = cityBuildings[i];
        if (!b) continue;
        const ox = typeof b.originX === 'number' ? b.originX : b.x;
        const oy = typeof b.originY === 'number' ? b.originY : b.y;
        if (!Number.isFinite(ox) || !Number.isFinite(oy)) continue;
        const bw = Number(b.w) > 0 ? Number(b.w) : 1;
        const bh = Number(b.h) > 0 ? Number(b.h) : 1;
        if (ox + bw < x0 || ox > x1 || oy + bh < y0 || oy > y1) continue;

        const isUnfinished = typeof b.stage === 'number' ? b.stage < 3 : b.completed === false;
        const badges = [];
        if (isUnfinished) {
          if (b.stallReason || (b.site && b.site.stallReason)) {
            badges.push({ kind: 'stall', border: WARN_BORDER, bg: WARN_BG });
          }
        } else {
          const pwr = typeof b.powerRatio === 'number'
            ? b.powerRatio
            : (powerByB && typeof powerByB[b.id] === 'number' ? powerByB[b.id] : 1);
          const wat = typeof b.waterRatio === 'number'
            ? b.waterRatio
            : (waterByB && typeof waterByB[b.id] === 'number' ? waterByB[b.id] : 1);
          if (pwr === 0) badges.push({ kind: 'power', border: CRIT_BORDER, bg: CRIT_BG });
          if (wat === 0) badges.push({ kind: 'water', border: CRIT_BORDER, bg: CRIT_BG });
          if (b.bottleneck === 'storage_full') badges.push({ kind: 'storage', border: WARN_BORDER, bg: WARN_BG });
          if (isHomeUnheated(b, ox, oy)) badges.push({ kind: 'cold', border: COLD_BORDER, bg: COLD_BG });
        }
        if (!badges.length) continue;

        const cx = ox + (bw - 1) * 0.5;
        const cy = oy + (bh - 1) * 0.5;
        const p = tileToScreen(cx, cy, hAt(cx, cy));
        const bob = reduceMotion ? 0 : Math.sin(now * 0.005 + ox * 0.7 + oy * 1.3) * 2.2;
        const baseY = p.y - 24 + bob;
        const count = Math.min(badges.length, 3);
        for (let k = 0; k < count; k++) {
          const offX = (k - (count - 1) * 0.5) * 20;
          drawPill(p.x + offX, baseY, badges[k].kind, badges[k].border, badges[k].bg, 0.96);
        }
      }
    }

    // 2. Operational Nation buildings (wired to powerByB / waterByB + winter heating check)
    const nationBuildings = state.nationBuildings;
    if (Array.isArray(nationBuildings) && nationBuildings.length) {
      for (let i = 0; i < nationBuildings.length; i++) {
        const b = nationBuildings[i];
        if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
        const [fw, fh] = resolveNationFootprint(b.buildingId || b.id || '', b);
        if (b.x + fw < x0 || b.x > x1 || b.y + fh < y0 || b.y > y1) continue;
        const pwr = typeof b.powerRatio === 'number'
          ? b.powerRatio
          : (powerByB && typeof powerByB[b.id] === 'number' ? powerByB[b.id] : 1);
        const wat = typeof b.waterRatio === 'number'
          ? b.waterRatio
          : (waterByB && typeof waterByB[b.id] === 'number' ? waterByB[b.id] : 1);
        const badges = [];
        if (pwr === 0) badges.push({ kind: 'power', border: CRIT_BORDER, bg: CRIT_BG });
        if (wat === 0) badges.push({ kind: 'water', border: CRIT_BORDER, bg: CRIT_BG });
        if (b.bottleneck === 'storage_full') badges.push({ kind: 'storage', border: WARN_BORDER, bg: WARN_BG });
        if (isHomeUnheated(b, b.x, b.y)) badges.push({ kind: 'cold', border: COLD_BORDER, bg: COLD_BG });
        if (!badges.length) continue;

        const cx = b.x + (fw - 1) * 0.5;
        const cy = b.y + (fh - 1) * 0.5;
        const p = tileToScreen(cx, cy, hAt(cx, cy));
        const bob = reduceMotion ? 0 : Math.sin(now * 0.005 + b.x * 0.7 + b.y * 1.3) * 2.2;
        const baseY = p.y - 28 + bob;
        const count = Math.min(badges.length, 3);
        for (let k = 0; k < count; k++) {
          const offX = (k - (count - 1) * 0.5) * 20;
          drawPill(p.x + offX, baseY, badges[k].kind, badges[k].border, badges[k].bg, 0.96);
        }
      }
    }

    // 3. Stalled Nation construction sites & Construction Manager jobs
    const nationSites = state.nationConstructionSites;
    if (Array.isArray(nationSites) && nationSites.length) {
      for (let i = 0; i < nationSites.length; i++) {
        const s = nationSites[i];
        if (!s || !s.stallReason || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const [fw, fh] = resolveNationFootprint(s.buildingId || s.id || '', s);
        if (s.x + fw < x0 || s.x > x1 || s.y + fh < y0 || s.y > y1) continue;
        const cx = s.x + (fw - 1) * 0.5;
        const cy = s.y + (fh - 1) * 0.5;
        const p = tileToScreen(cx, cy, hAt(cx, cy));
        const bob = reduceMotion ? 0 : Math.sin(now * 0.005 + s.x * 0.7 + s.y * 1.3) * 2.2;
        drawPill(p.x, p.y - 24 + bob, 'stall', WARN_BORDER, WARN_BG, 0.96);
      }
    }
    const jobs = state.construction && Array.isArray(state.construction.jobs) ? state.construction.jobs : null;
    if (jobs && jobs.length) {
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        if (!job || !job.stallReason || (job.status !== 'active' && job.status !== 'paused')) continue;
        const mid = Array.isArray(job.tiles) && job.tiles.length ? job.tiles[Math.floor(job.tiles.length / 2)] : null;
        if (!mid || mid.x < x0 || mid.x > x1 || mid.y < y0 || mid.y > y1) continue;
        const p = tileToScreen(mid.x, mid.y, hAt(mid.x, mid.y));
        const bob = reduceMotion ? 0 : Math.sin(now * 0.005 + mid.x * 0.7 + mid.y * 1.3) * 2.2;
        drawPill(p.x, p.y - 26 + bob, 'stall', WARN_BORDER, WARN_BG, 0.96);
      }
    }

    // 4. Low / empty fuel badges on visible liquid-fuel vehicles (read-only: never lazily mutates state)
    if (state.fuelNetwork && fuelActive(state) && Array.isArray(state.vehicles) && state.vehicles.length) {
      for (let i = 0; i < state.vehicles.length; i++) {
        const v = state.vehicles[i];
        if (!v || v.state === 'depot' || v.id == null) continue;
        if (!Number.isFinite(v.tx) || !Number.isFinite(v.ty)) continue;
        if (v.tx < x0 || v.tx > x1 || v.ty < y0 || v.ty > y1) continue;
        if (!vehicleUsesLiquidFuel(v)) continue;
        const ratio = vehicleFuelRatio(state, v.id);
        if (!(ratio < 0.15)) continue;

        const layer = v.kind === 'train' ? 'rail' : v.kind === 'road' ? 'road' : null;
        const p = this.tileCenterScreenInto(v.tx, v.ty, this._tp, layer);
        const pulse = reduceMotion ? 1 : (0.68 + 0.32 * Math.sin(now * 0.009 + (v.id || 0)));
        const bob = reduceMotion ? 0 : (Math.sin(now * 0.006 + (v.id || 0)) * 1.8);
        const empty = ratio <= 0;
        const border = empty ? CRIT_BORDER : WARN_BORDER;
        const bg = empty ? CRIT_BG : WARN_BG;

        // Subtle halo around badge (static when reduceMotion is active)
        ctx.globalAlpha = reduceMotion ? 0.45 : pulse * 0.55;
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 22 + bob, 11 + (1 - pulse) * 3, 0, Math.PI * 2);
        ctx.stroke();

        drawPill(p.x, p.y - 22 + bob, 'fuel', border, bg, reduceMotion ? 0.96 : (0.82 + 0.18 * pulse));
      }
    }

    ctx.restore();
  }
}
