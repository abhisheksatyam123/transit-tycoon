import { groupColourMap, typeColourMap, vehicleColourOverride } from './groupLivery.js';
import { shipPassable } from '../simulation/shipPath.js';
import { drawLandBridgeDeck } from './sprites/landBridge.js';
import { drawAqueductDeck } from './sprites/aqueduct.js';
import { drawDeckBack, drawDeckFront } from './pack/bridgeDeck.js';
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
import { drawCityBuildings } from './layers/cityBuildings.js';
import { drawPlacementPreview } from './layers/placementPreview.js';
import { drawZonesOverlay } from './layers/zonesOverlay.js';
import { drawTrafficControl } from './layers/trafficControl.js';
import { drawConstructionSites } from './layers/construction.js';
import { drawBottlenecks } from './layers/bottlenecks.js';
import { drawAtmosphereOverlay } from './layers/atmosphere.js';
import { drawDepositsOverlay } from './layers/depositsOverlay.js';
import { drawNationPlacementOverlay } from './layers/nationBuildingsLayer.js';
import { NATION_BUILDING_BY_ID } from '../simulation/nationConstruction.js';
import { EARLY_ERA_BUILDING_IDS, drawEarlyConstructionSite } from './nationArtEarly.js';
import { drawModernConstructionSite } from './nationArtModern.js';
import { createNationSpriteCache } from './nationSpriteCache.js';
import { createNationSpatialIndex, getNationLodTier, drawStrategicLodBuilding } from './nationSpatialLod.js';
import { hourFromTick, sampleTimeOfDayGrade, getBuildingEmissiveProfile } from './timeOfDayGrade.js';
import { drawWarmEmissivePools, drawTimeOfDayColorGrade, nightEmissiveFactor } from './layers/colorGradePass.js';
import { drawMetroOverlay, invalidateMetro } from './layers/metro.js';
import { drawPreviewGhost } from './layers/buildGhost.js';
import { createOverlayState, drawOverlays, drawUnderlays, tileDiamond, drawLabel, FloatingTexts } from './layers/overlays.js';
import { OVERLAY, setPlayerColour } from './palette.js';
import { roadSideSign } from '../config/roadSide.js';
import { getSetting } from '../simulation/settings.js';
import { Smoke } from './particles.js';
import { drawBubbles } from './bubbles.js';
import { VehicleFx } from './vehicleFx.js';
import { SMOKE } from './sprites/buildings.js';
import { P } from './sprites/shapes.js';
import { setSpriteLod } from './sprites/canvas.js';
import { invalidateNet, invalidateNetArea, netEdgeTilesInArea } from './net/index.js';
import { GroundCache } from './groundCache.js';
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
import { setOverlayHeights } from './layers/overlays.js';
import { drawSignalPost, signalPostSide, signalPostSideSign } from './layers/signals.js';
import { drawParallelLightPole } from './layers/lightPoles.js';
import { drawCatenary, drawCurvedRailCatenary, drawTramWires } from './layers/catenary.js';
import { drawOneWayArrow } from './layers/oneway.js';
import { drawTunnelPortal } from './layers/transport.js';
import { drawLabels } from './layers/labels.js';
import { loadTransparency, tileTransparency, catenaryAlpha, classAlpha } from './transparency.js';
import { drawLinkOverlay } from './layers/linkOverlay.js';

const EARLY_NATION_ID_SET = new Set(EARLY_ERA_BUILDING_IDS);

function resolveNationFootprint(buildingId, entity) {
  const fp =
    (entity && Array.isArray(entity.footprint) && entity.footprint.length >= 2 ? entity.footprint : null) ||
    (buildingId && NATION_BUILDING_BY_ID[buildingId]?.footprint) ||
    null;
  const fw = fp && Number.isFinite(fp[0]) && fp[0] > 0 ? fp[0] : 1;
  const fh = fp && Number.isFinite(fp[1]) && fp[1] > 0 ? fp[1] : 1;
  return [fw, fh];
}

export class Renderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {any} game Game instance (contract API)
   * @param {{secondary?:boolean}} [opts] secondary: an extra viewport or a whole-map export pass;
   *   it does not take the window.__renderer debug handle
   */
  constructor(canvas, game, opts = {}) {
    this.canvas = canvas;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
    this.camera = new Camera();
    this.overlay = createOverlayState();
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
  }

  /**
   * Attach a (new) game.
   * @param {any} game
   */
  setGame(game) {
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
  collectVehicles() {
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
    const vr = this.camera.visibleTileRange();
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
  }

  /**
   * Draw a frame.
   * @param {number} dt seconds since last frame
   */
  render(dt) {
    const T0 = performance.now(); const ph = {}; // phase timings for telemetry/perf.js
    this.resize();
    this.frame++;
    toylandState.animFrame = this.frame; // TY5 industry animation phase (pack/toyland.js toylandAnimKids)
    industryAnimState.frame = this.frame; // IA3 temperate industry animation phase (pack/industries.js)
    const { ctx, camera: cam } = this;
    const state = this.game.state;
    const map = state.map;
    setPoseMap(map);
    roadSideSign.value = getSetting(state, 'roadSide') === 'left' ? -1 : 1; // once per frame (road driving side)
    signalPostSideSign.value = signalPostSide(getSetting(state, 'trainSignalSide'), getSetting(state, 'roadSide')); // construction.train_signal_side
    this.vfx.smokeAmount = Number(getSetting(state, 'smokeAmount')) || 0; // OTTD smoke_amount (render-only)
    setOverlayHeights(this.heights); // module-level: another renderer may have set its own
    const W = map.width;
    const tiles = map.tiles;
    const z = cam.zoom * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#06090f';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(z, 0, 0, z, (cam.viewW / 2 - cam.x * cam.zoom) * this.dpr, (cam.viewH / 2 - cam.y * cam.zoom) * this.dpr);
    ctx.imageSmoothingEnabled = true;
    setSpriteLod(z);

    this.collectVehicles();
    this.segScreen.length = 0;
    const r = cam.worldRect(HALF_W * 2);
    const range = cam.visibleTileRange();
    const smokeOn = (this.frame & 7) === 0;
    const selV = this.overlay.selectedVehicleId;
    this.vfx.begin(tiles, W, this.frame);

    // ground + transport come from cached chunks (below everything else)
    this.ground.setBarred(this.game && this.game.ctx ? this.game.ctx.barred || null : null); // level crossing barriers (levelCrossing.js)
    let Tm = performance.now(); ph.setup = Tm - T0;
    this.ground.draw(ctx, range, z, (this.frame & 31) === 0, 6, r);
    ph.ground = performance.now() - Tm; Tm = performance.now();
    drawUnderlays(ctx, map, this.overlay);
    if (this.overlay.deposits) drawDepositsOverlay(ctx, map, range, this.heights, this.overlay.depositsFilter || null, cam.zoom);
    // one shared water test for the whole frame (was a new closure per object tile); reads its tile from wx/wy
    let wx = 0, wy = 0;
    const fieldAt = (dx, dy) => { const nx = wx + dx, ny = wy + dy; return nx >= 0 && ny >= 0 && nx < W && ny < map.height && map.tiles[ny * W + nx].field !== undefined; };
    const waterAt = (dx, dy) => { const nx = wx + dx, ny = wy + dy; return nx >= 0 && ny >= 0 && nx < W && ny < map.height && shipPassable(map, ny * W + nx); };
    drawTrafficControl(ctx, this.game, this.heights, range);
    drawConstructionSites(ctx, this.game, this.heights, range);
    if (this.overlay.bottlenecks) drawBottlenecks(ctx, this.game, this.heights, range);
    if (this.overlay.environment) drawEnvironmentOverlay(ctx, this.game, null, { mode: this.overlay.environment, envMap: this.overlay.envMap || null, heights: this.heights, range });
    drawZonesOverlay(ctx, this.game, this.heights, range);
    drawCityBuildings(ctx, this.game, this.heights, range);
    if (this.overlay.buildingPreview) drawPlacementPreview(ctx, this.game, this.heights, this.overlay.buildingPreview);

    const tr = loadTransparency(); // null when every transparency toggle is off (renderer/transparency.js)
    const ca = catenaryAlpha(tr); // OpenTTD TO_CATENARY (UI only): overhead wires fade together
    // TY: toyland industry ground is the lowest layer: draw it for every visible industry tile first, so the
    // buildings of the object pass below are never painted over by the ground of a later diagonal (OTTD)
    if (ca > 0) drawCurvedRailCatenary(ctx, map, range, this.heights, r, ca);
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
    const nationLod = hasNationEntities ? getNationLodTier(Number.isFinite(cam.zoom) ? cam.zoom : 1) : 'high';
    const nationTick = Number(state.tick) || 0;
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
    if (!tr && !toylandState.on) {
      objCache.draw(ctx, range, z, {
        view: r,
        key: `${arcticState.on}|${tropicState.on}|${packActive()}|${vectorHouseActive()}`,
        buckets: this.buckets, extraFront: nationExtraFront.size ? nationExtraFront : null, smokeOn: (this.frame & 7) === 0, frame: this.frame,
        drawTile: (c, x, y) => {
          const tile = tiles[y * W + x];
          const lb = tile.building;
          if (!(lb || tile.object || tile.terrain === 'forest' || tile.field !== undefined || tile.deposit || (tile.trees | 0) > 0)) return null;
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
    const todHour = this.overlay.timeOfDayOverride != null
      ? this.overlay.timeOfDayOverride
      : (hourFromTick(this.game?.state?.tick || 0, 4800) + 8.5) % 24;
    const todGrade = sampleTimeOfDayGrade(todHour);
    this.colorGrade = todGrade;
    const colorGradeOn = this.overlay.colorGradeEnabled !== false;
    const segEmissiveStrength = colorGradeOn ? ((todGrade.emissiveStrength || 0) * nightEmissiveFactor(todHour)) : 0;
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
      const drawOpts = { footprint: [fw, fh] };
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
    for (let d = dMin; d <= dMax; d++) {
      const xa = Math.max(range.x0, d - range.y1), xb = Math.min(range.x1, d - range.y0);
      // OpenGFX bridge decks: back (deck + pillars) under the vehicles of this diagonal (OTTD DrawBridgeMiddle)
      if (packActive()) for (let x = xa; x <= xb; x++) {
        const t = tiles[(d - x) * W + x];
        const dsx = (2 * x - d) * HALF_W;
        if (t && t.bridgeDeck !== undefined && !(dsx < r.x0 - 64 || dsx > r.x1 + 64)) drawDeckBack(ctx, t, dsx, d * HALF_H, this.heights.tileCorners(x, d - x));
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
          const layer = s.kind === 'train' ? 'rail' : s.kind === 'road' ? 'road' : null;
          const p = this.tileCenterScreenInto(s.x, s.y, this._tp, layer);
          if (p.x < r.x0 || p.x > r.x1 || p.y < r.y0 || p.y > r.y1 + 140) continue;
          if (skip && skip.vehicles) continue;
          lc.segs++;
          s._emissiveStrength = segEmissiveStrength;
          drawSegment(ctx, s, p.x, p.y, s._vid === selV);
          if (s._headlight) headlightSegs.push(s._headlight);
          const scr = cam.worldToScreen(p.x, p.y - 6);
          this.pushSegScreen(scr.x, scr.y, s._vid);
          this.vfx.segment(this.smoke, s, p.x, p.y, smokeOn);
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
        if (!(sx < r.x0 || sx > r.x1) && sy >= r.y0 - 20 && sy <= r.y1 + 160 && (tile.building || tile.object || tile.terrain === 'forest' || tile.field !== undefined || tile.deposit || (tile.trees | 0) > 0)) {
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
          if (fb !== 1) ctx.globalAlpha = fb;
          if (!packActive() || tile.bridgeRamp || !drawDeckFront(ctx, tile, sx, (x + y) * HALF_H)) {
            lc.decks++;
            drawLandBridgeDeck(ctx, tile, sx, sy, this.heights, map, x, y);
          }
          if (fb !== 1) ctx.globalAlpha = 1;
        }
        if (tile.aqueduct && tile.aqueduct.role === 'deck' && sy >= r.y0 - 100 && sy <= r.y1 + 100 && !(sx < r.x0 - 64 || sx > r.x1 + 64)) drawAqueductDeck(ctx, tile, sx, sy, this.heights, x, y);
        if (tile.tunnelPortal && sy >= r.y0 - 60 && sy <= r.y1 + 60 && !(sx < r.x0 - 64 || sx > r.x1 + 64)) drawTunnelPortal(ctx, tile, sx, (x + y) * HALF_H, this.heights.tileCorners(x, y), map, x, y);
        if (tile.elec && tile.rail && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) drawCatenary(ctx, tile, x + 1 < W ? map.tiles[y * W + x + 1] : null, y + 1 < map.height ? map.tiles[(y + 1) * W + x] : null, sx, sy, ca, map, x, y, this.heights);
        if (tile.tram && !tile.rail && (!tile.building || (tile.building.type === 'station' && tile.building.kind === 'tram')) && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) drawTramWires(ctx, tile, sx, sy, this.heights.tileCorners(x, y), ca);
        if (tile.signal && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) {
          const fa = classAlpha(tr, 'signs'); // signs toggle (UI only): fade the signal post; hidden = 0
          if (fa !== 1) ctx.globalAlpha = fa;
          drawSignalPost(ctx, sx, sy, !!(state.resv && state.resv[y * W + x] !== undefined), typeof tile.signal === 'object' ? tile.signal.type : 'block', typeof tile.signal === 'object' ? tile.signal.dir : 0, signalPostSideSign.value);
          if (fa !== 1) ctx.globalAlpha = 1;
        }
        if ((tile.road || tile.rail || tile.overBridge) && !tile.building && sy >= r.y0 - 40 && sy <= r.y1 + 40 && !(sx < r.x0 || sx > r.x1)) {
          drawParallelLightPole(ctx, tile, map, x, y, sx, sy, this.heights, segEmissiveStrength);
        }
      }
    }
    // Foreground Nation buildings whose front-most diagonal extends past `dMax`
    if (nationForeground.length) {
      if (nationForeground.length > 1) {
        nationForeground.sort((a, b) => a.frontD - b.frontD);
      }
      for (let i = 0; i < nationForeground.length; i++) {
        drawNationEntry(nationForeground[i]);
      }
    }

    toylandState.groundDone = false;
    ph.loop = performance.now() - Tm; Tm = performance.now(); // per-diagonal vehicles + live objects
    if (this.showMetro) drawMetroOverlay(ctx, this, range);
    if (this.game.state.disasters) drawDisasters(ctx, this.game.state, (x, y) => this.tileCenterScreen(x, y), this.frame); // disasters setting: nothing when idle
    this.smoke.draw(ctx, dt);
    // IA5 bubble generator effect (render-only, OTTD EV_BUBBLE): toyland view only
    drawBubbles(ctx, toylandState.on ? toylandState.pack : null, dt);
    if (!colorGradeOn) {
      drawAtmosphereOverlay(ctx, this.game, this.heights, range, { width: this.canvas.width / this.dpr, height: this.canvas.height / this.dpr, dpr: this.dpr });
    }
    if (colorGradeOn) {
      // Apply split-tone atmospheric grade to the world scene BEFORE additive warm emissive pools
      // so the night multiply pass does not crush/muddy localized light pools.
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      drawTimeOfDayColorGrade(ctx, todGrade, { width: this.canvas.width / this.dpr, height: this.canvas.height / this.dpr });
      ctx.setTransform(z, 0, 0, z, (cam.viewW / 2 - cam.x * cam.zoom) * this.dpr, (cam.viewH / 2 - cam.y * cam.zoom) * this.dpr);
      drawWarmEmissivePools(ctx, this.game?.state, this.heights, range, todGrade, getBuildingEmissiveProfile, this.game?.state?.tick || 0, { metroOverlay: !!this.showMetro, leadSegments: headlightSegs });
    }
    // aircraft: above the map pass and ground emissive pools (shadow on the ground, body lifted by altitude)
    if (this.airSegs.length) {
      const seen = this._airSeen;
      seen.clear();
      for (const s of this.airSegs) seen.add(s._vid);
      pruneAir(seen);
      drawAircraftLayer(ctx, this.airSegs, (x, y) => this.tileCenterScreen(x, y), selV);
      for (const s of this.airSegs) {
        const p = this.tileCenterScreen(s.x, s.y);
        const scr = cam.worldToScreen(p.x, p.y - (s._alt || 0) * 60 - 6);
        this.pushSegScreen(scr.x, scr.y, s._vid);
      }
    }
    // Build/remove preview & nation placement ghost: drawn after ground emissive pools so pools don't bleed over ghosts
    const ghostOn = !!this.overlay.preview && drawPreviewGhost(ctx, map, this.heights, this.overlay.preview, range);
    if (this.overlay.nationPreview) drawNationPlacementOverlay(ctx, this.overlay.nationPreview, this.heights, map, this.game?.state?.tick || 0);
    drawOverlays(ctx, map, ghostOn ? { ...this.overlay, preview: null } : this.overlay);
    // screen-space labels and floating texts: last, always above vehicles
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.showLinks) drawLinkOverlay(ctx, this, cam);
    this.floating.draw(ctx, dt, cam, !!(tr && tr.text)); // OpenTTD TransparencyOption::Text: hide income popups
    // town/station name signs (screen space); the hit list feeds click-to-open in input.js
    ph.late = performance.now() - Tm; Tm = performance.now(); // late: aircraft, effects
    drawLabels(ctx, this, cam);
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
  }
}
