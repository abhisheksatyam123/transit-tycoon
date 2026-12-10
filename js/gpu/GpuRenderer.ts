/**
 * P1 GPU renderer: the WORLD (terrain, water, roads/rail, trees/buildings, vehicles) is drawn by three.js
 * (WebGPURenderer, auto-fallback WebGL2) on a canvas behind the game canvas; the inherited canvas Renderer runs with
 * `overlayOnly` (transparent 2D canvas: overlays, labels, ghosts, selection, smoke ...; world passes skipped).
 * Camera: an OrthographicCamera that reproduces iso.js/camera.js (see projection.ts), so pickTile/tileCenterScreen and all
 * UI math (inherited) keep working unchanged.
 */
import { WebGPURenderer, OrthographicCamera, Scene, DirectionalLight, HemisphereLight, Color, Group } from 'three/webgpu';
import { Renderer } from '../renderer/renderer.js';
import type { GpuBackend, GpuRendererApi } from '../renderer/api.js';
import { configureCamera, K } from './projection.js';
import { HALF_W, HALF_H } from '../renderer/iso.js';
import { ChunkManager } from './ChunkManager.js';
import { WorldEnv, readQuality } from './world/WorldEnv.js';
import { styleOf, setWorldStyle } from './world/terrainRules.js';
import { getWeatherState } from '../simulation/atmosphere.js';
import { VehicleFleet } from './vehicles/fleet.js';
import { RenderGate, RateMeter } from './renderGate.js';
import { SignalLamps } from './transport/signalLamps.js';
import type { SegLike } from './vehicleBuffer.js';
import { OneWayArrows, SmokePuffs } from './decals.js';
import { GPU_SMOKE_KINDS } from './smokePlan.js';

const SKY = 0x87b6e0;

export class GpuRenderer extends Renderer implements GpuRendererApi {
  backend: GpuBackend | null = null;
  readonly ready: Promise<void>;
  /** per-frame timings (ms) of the last render(): overlay canvas pass, GPU world pass (CPU side: scene update + draw submit) */
  gpuTimes = { overlay: 0, world: 0, update: 0, submit: 0, calls: 0, triangles: 0 };
  private gpu: WebGPURenderer;
  readonly gpuCanvas: HTMLCanvasElement;
  private scene = new Scene();
  private cam = new OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  private world = new ChunkManager();
  private fleet: VehicleFleet;
  /** live signal lamps (instanced, separate from the chunk meshes); `lamps.version` changes when any aspect changes */
  readonly lamps: SignalLamps;
  private vroot!: Group;
  private arrows: OneWayArrows;
  private puffs: SmokePuffs;
  private sizeKey = '';
  readonly env = new WorldEnv();

  constructor(canvas: HTMLCanvasElement, game: any, opts: any = {}) {
    super(canvas, game, { ...opts, overlayOnly: true });
    this.gpuCanvas = document.createElement('canvas');
    this.gpuCanvas.id = 'world-gpu';
    this.gpuCanvas.style.cssText = canvas.style.cssText;
    this.gpuCanvas.className = canvas.className;
    canvas.parentElement?.insertBefore(this.gpuCanvas, canvas);
    this.gpuCanvas.style.position = 'absolute';
    this.gpuCanvas.style.pointerEvents = 'none';
    this.gpuCanvas.style.zIndex = '-1';
    const q = new URLSearchParams(location.search);
    this.gpu = new WebGPURenderer({ canvas: this.gpuCanvas, antialias: q.has('gpuAA') ? q.get('gpuAA') !== '0' : (window.devicePixelRatio || 1) < 1.75, forceWebGL: q.get('gpuBackend') === 'webgl2' });
    this.gpu.setClearColor(SKY, 1);
    this.scene.add(this.world.root);
    this.env.attach(this.scene, this.gpu);
    const vroot = new Group();
    this.scene.add(vroot);
    this.fleet = new VehicleFleet(vroot);
    this.lamps = new SignalLamps(vroot);
    this.arrows = new OneWayArrows(vroot);
    this.puffs = new SmokePuffs(vroot);
    (this.smoke as any).skipDraw = GPU_SMOKE_KINDS; // the 2D overlay only advances these particles; the GPU draws them
    this.vroot = vroot;
    this.syncWorld();
    this.initDemand();
    this.ready = this.gpu.init().then(() => {
      const b: any = (this.gpu as any).backend;
      this.backend = b && b.isWebGPUBackend ? 'webgpu' : 'webgl2';
      (window as any).__gpuBackend = this.backend;
    });
  }

  private syncWorld(): void {
    const m = this.game?.state?.map;
    if (m && this.world && this.heights && this.ground) this.world.reset(m, this.heights, this.ground, this.game.state);
  }

  setGame(game: any): void {
    super.setGame(game);
    this.syncWorld();
  }

  invalidateGround(area?: any): void {
    super.invalidateGround(area);
    this.world?.invalidate(area);
    this.gate?.invalidate(); this.overlayForce = true; this._ovForce = true;
    this.lamps?.invalidate();
  }

  shareHeights(main: any): void {
    super.shareHeights(main);
    this.syncWorld();
  }

  private updateVehicles(): void {
    const lists: SegLike[][] = [];
    for (const b of this.buckets) if (b.length) lists.push(b);
    if (this.airSegs.length) lists.push(this.airSegs);
    this.fleet.update(lists, this.heights, this.frame, this.overlay?.selectedVehicleId, this.camera.worldRect(0));
  }

  /**
   * Render-on-demand state. The 3D world pass is only redrawn when RenderGate says something visible changed (camera,
   * chunk meshes, time of day, weather, selection, vehicles moving ...); animation-only content is throttled while the
   * game is paused. The 2D overlay is redrawn every frame while the game runs or the user interacts, otherwise at
   * `overlayIdleFps`. URL knobs: ?gpuDemand=0 (always redraw), ?gpuIdleFps=N (paused animation fps, 0 = freeze),
   * ?gpuOverlayFps=N, ?gpuMaxDpr=N, ?gpuStats=1 (on-screen counters).
   */
  private gate = new RenderGate();
  private meter = new RateMeter();
  private demand = true; private overlayIdleFps = 8; private lastShadowKey = ''; private lastShadowRender = 0; private maxDpr = 1.5;
  private vehShadow = false; private maxFps = 0; private runFps = 30; private govAt = -1e9; private govDt = 0;
  private lastInput = 0; private lastOverlayAt = -1e9; private lastCamKey = ''; private overlayForce = true;
  private statsEl: HTMLElement | null = null;
  /** counters for ?gpuStats=1 / perfFrame.gpu: renders and skipped frames since start plus per-second rates, per reason */
  gpuStats = { renders: 0, skipped: 0, rps: 0, sps: 0, overlayRenders: 0, reasons: {} as Record<string, number> };

  private idleAnimFps = 8;

  private initDemand(): void {
    const q = new URLSearchParams(location.search);
    this.demand = q.get('gpuDemand') !== '0';
    this.overlayLazy = this.demand && q.get('gpuLazyOverlay') !== '0'; // 2D overlay only redrawn when its content changed
    const num = (k: string, d: number): number => { const v = q.get(k); const n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };
    this.idleAnimFps = num('gpuIdleFps', 8);
    this.gate.opts.pausedAnimFps = this.idleAnimFps;
    this.overlayIdleFps = num('gpuOverlayFps', 8);
    this.maxDpr = num('gpuMaxDpr', 1.5) || 99;
    // frame governor: ?gpuMaxFps=N caps every frame (default 60 = off); ?gpuRunFps=N (default 30, 0/60 = off) caps the frames of a RUNNING game while nothing
    // interactive happens (no input for 700 ms, camera still): vehicles creep a few px per frame, so 30 Hz halves the GPU/CPU cost unnoticed. Any input/camera move = full rate.
    this.maxFps = num('gpuMaxFps', 60) >= 60 ? 0 : num('gpuMaxFps', 60);
    this.runFps = num('gpuRunFps', 30) >= 60 ? 0 : num('gpuRunFps', 30);
    this.vehShadow = q.get('gpuVehShadow') === '1';
    const poke = (): void => { this.lastInput = performance.now(); };
    for (const ev of ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'wheel', 'touchstart', 'touchmove', 'resize', 'contextmenu']) window.addEventListener(ev, poke, { passive: true, capture: true });
    if (q.get('gpuStats') === '1') {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99999;font:11px monospace;color:#0f0;background:rgba(0,0,0,.6);padding:2px 5px;pointer-events:none';
      document.body.appendChild(el); this.statsEl = el;
    }
  }

  /** Force the next frame to redraw both the 2D overlay and the 3D world (call after changing anything the gates cannot see). */
  invalidateFrame(): void { this.gate.invalidate(); this.overlayForce = true; this._ovForce = true; }

  render(dt: number, opts: { paused?: boolean } | null = null): void {
    const t0 = performance.now();
    const paused = !!opts?.paused;
    if (typeof document !== 'undefined' && document.hidden) { this.gate.decide({ now: t0, hidden: true, key: '', worldVersion: 0, running: false, vehiclesInView: false, animated: false }); this.meter.tick(t0, false); this.gpuStats.skipped++; this.overlayForce = true; return; }
    const c0 = this.camera;
    const camKey = c0.x + ',' + c0.y + ',' + c0.zoom + ',' + c0.viewW + ',' + c0.viewH;
    if (this.demand) {
      const interactive = camKey !== this.lastCamKey || t0 - this.lastInput < 700 || this.overlayForce;
      let lim = interactive ? this.maxFps : paused ? 0 : this.runFps;
      if (lim > 0 && this.maxFps > 0 && lim > this.maxFps) lim = this.maxFps;
      if (lim > 0 && t0 - this.govAt < 1000 / lim - 5) { this.govDt += dt; this.meter.tick(t0, false); this.gpuStats.skipped++; return; }
      dt += this.govDt; this.govDt = 0; this.govAt = t0;
    }
    const overlayDue = !this.demand || !paused || this.overlayForce || camKey !== this.lastCamKey || t0 - this.lastInput < 700
      || (this.overlayIdleFps > 0 && t0 - this.lastOverlayAt >= 1000 / this.overlayIdleFps - 1) || !this.backend;
    if (overlayDue) {
      super.render(dt, opts); // transparent overlay canvas (also runs collectVehicles -> this.buckets/airSegs, resize, camera viewport)
      // nothing drawn on the 2D overlay -> opacity 0 so the compositor skips the full-screen layer (display:none would stop pointer events)
      if (this.overlayLazy) { const op = this.overlayHasContent ? '' : '0'; if (this.canvas.style.opacity !== op) this.canvas.style.opacity = op; }
      this.lastOverlayAt = t0; this.lastCamKey = camKey; this.overlayForce = false; this.gpuStats.overlayRenders++;
    }
    const t1 = performance.now();
    this.gpuTimes.overlay = t1 - t0;
    if (!this.backend) return;
    const cam = this.camera;
    const w = cam.viewW, h = cam.viewH, dpr = Math.min(this.dpr, this.maxDpr); // 2D canvas keeps this.dpr; the 3D canvas may use a lower ratio (CSS-scaled)
    const key = w + 'x' + h + '@' + dpr;
    if (key !== this.sizeKey) { this.sizeKey = key; this.gpu.setPixelRatio(dpr); this.gpu.setSize(w, h, false); this.gate.invalidate(); }
    const range = cam.visibleTileRange();
    this.world.update(range, this.frame); // cheap when nothing changed; bumps world.version when meshes/instances change
    // ---- dirty key: everything outside the chunk meshes that changes the 3D picture
    const st = this.game?.state;
    const weatherOn = (this.overlay as any).weather !== false;
    const wx: any = st && weatherOn ? getWeatherState(st) : null;
    const hour = this.colorGrade?.hour ?? 12;
    let nVeh = this.airSegs.length; for (const b of this.buckets) nVeh += b.length;
    const selV = this.overlay?.selectedVehicleId;
    // every frame, even when the 3D draw is skipped: lamps.version feeds the dirty key
    this.lamps.update(this.game?.state, this.heights, range);
    const lampV = this.lamps.version;
    const smokeLive = (this.smoke.count > 0 || this.puffs.shown > 0) && !paused; // puffs animate only while the game runs
    const key3 = [cam.x, cam.y, cam.zoom, w, h, dpr, hour, wx?.kind, wx?.intensity, wx?.fade, this.quality, weatherOn, (this.overlay as any).dayNight, this.overlay.colorGradeEnabled,
      selV ?? '', nVeh, paused ? 0 : st?.tick || 0, lampV, this.vroot.visible, paused ? 0 : 1].join('|');
    const particles = !!wx && (wx.kind === 'rain' || wx.kind === 'snow');
    const animated = this.world.stats.water > 0 || particles;
    // rain/snow need a smoother paused rate; recomputed every frame so clear weather drops back to the idle rate
    this.gate.opts.pausedAnimFps = particles && this.idleAnimFps > 0 ? Math.max(this.idleAnimFps, 30) : this.idleAnimFps;
    const d: { render: boolean; reason: string } = this.demand ? this.gate.decide({ now: t0, hidden: false, key: key3, worldVersion: this.world.version, running: !paused, vehiclesInView: nVeh > 0 || smokeLive, animated })
      : { render: true, reason: 'forced' as const };
    const G = this.gpuStats; this.meter.tick(t0, d.render); G.rps = this.meter.rps; G.sps = this.meter.sps;
    if (this.perfFrame) (this.perfFrame as any).gpu = G;
    if (!d.render) { G.skipped++; this.showStats(); return; }
    G.renders++; G.reasons[d.reason] = (G.reasons[d.reason] || 0) + 1;
    configureCamera(this.cam, cam.x, cam.y, cam.zoom, w, h);
    this.updateEnv(range, dt, w, h, cam);
    this.updateVehicles();
    if (this.arrows.update(this.game?.state?.map, this.heights, range, this.world.version, t0)) G.reasons.arrows = (G.reasons.arrows || 0) + 1;
    { const night = this.env.params?.night ?? 0; this.puffs.fill(this.smoke as any, cam.worldRect(0), 1 - 0.6 * night); }
    // shadow map only when the scene (not just the water shader / weather) changed
    // (moving vehicles alone refresh it every 3rd redraw: their shadow lags <= 2 frames)
    const shadowKey = [cam.x, cam.y, cam.zoom, w, h, hour, this.quality, weatherOn, wx?.kind, wx?.intensity].join('|');
    // vehicles do not cast into the shadow map (they have contact blobs), so moving vehicles never force a refresh; ?gpuVehShadow=1 restores the old behaviour
    const shadowDue = d.reason === 'first' || d.reason === 'forced' || d.reason === 'world' || shadowKey !== this.lastShadowKey || (this.vehShadow && d.reason !== 'anim' && G.renders - this.lastShadowRender >= 3);
    if (shadowDue) { this.lastShadowKey = shadowKey; this.lastShadowRender = G.renders; }
    this.env.sun.shadow.autoUpdate = !this.demand; this.env.sun.shadow.needsUpdate = shadowDue;
    const t2 = performance.now();
    this.gpu.render(this.scene, this.cam);
    const t3 = performance.now();
    Object.assign(this.gpuTimes, { update: t2 - t1, submit: t3 - t2, world: t3 - t1, calls: this.world.stats.meshes + (this.world.stats.modelDraws || 0) + this.fleet.stats.families * 2 });
    (window as any).__gpuTimes?.push?.({ ...this.gpuTimes });
    this.showStats();
  }

  private showStats(): void {
    const G = this.gpuStats; (window as any).__gpuStats = G;
    if (this.statsEl) this.statsEl.textContent = 'gpu 3D ' + G.rps + '/s  skipped ' + G.sps + '/s  total ' + G.renders + ' / ' + G.skipped + '  overlay ' + G.overlayRenders;
  }

  private updateEnv(range: any, dt: number, w: number, h: number, cam: any): void {
    const st = this.game?.state;
    if (setWorldStyle(styleOf(st))) this.world.invalidate();
    const hour = this.colorGrade?.hour ?? 12;
    const weatherOn = (this.overlay as any).weather !== false, dayNightOn = (this.overlay as any).dayNight !== false && this.overlay.colorGradeEnabled !== false;
    const a = cam.x / HALF_W, b = cam.y / HALF_H;
    const k = cam.zoom * K;
    this.env.update({
      hour, weather: st && weatherOn ? getWeatherState(st) : null, tick: st?.tick || 0, dt: this.wallDt(), quality: this.quality,
      tx: (a + b) / 2, tz: (b - a) / 2, hw: w / 2 / k, hh: h / 2 / k, map: st?.map, hs: this.heights, range, weatherOn, dayNightOn,
    });
    this.env.syncShadowFlags(this.scene, this.frame);
  }

  quality: 'low' | 'medium' | 'high' = readQuality();
  private lastWall = 0;
  private wallDt(): number { const n = performance.now(), d = this.lastWall ? Math.min(0.1, (n - this.lastWall) / 1000) : 0; this.lastWall = n; return d; }

  /** Vehicle instance counters (debug / bench). */
  get vehicleStats(): VehicleFleet['stats'] { return this.fleet.stats; }
  /** Debug: show/hide all vehicle meshes (used by tools/screenshot.js to diff vehicle silhouettes). */
  setVehiclesVisible(v: boolean): void { this.vroot.visible = v; }

  /** Chunk/instance counters for the bench and debugging. */
  get worldStats(): ChunkManager['stats'] { return this.world.stats; }

  destroy(): void {
    super.destroy();
    this.gpu.dispose();
    this.gpuCanvas.remove();
  }
}

export async function createGpuRenderer(canvas: HTMLCanvasElement, game: any): Promise<GpuRenderer> {
  const r = new GpuRenderer(canvas, game);
  await r.ready;
  return r;
}
