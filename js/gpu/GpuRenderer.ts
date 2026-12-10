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
import type { SegLike } from './vehicleBuffer.js';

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
  private vroot!: Group;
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
    this.gpu = new WebGPURenderer({ canvas: this.gpuCanvas, antialias: q.get('gpuAA') !== '0', forceWebGL: q.get('gpuBackend') === 'webgl2' });
    this.gpu.setClearColor(SKY, 1);
    this.scene.add(this.world.root);
    this.env.attach(this.scene, this.gpu);
    const vroot = new Group();
    this.scene.add(vroot);
    this.fleet = new VehicleFleet(vroot);
    this.vroot = vroot;
    this.syncWorld();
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
  }

  shareHeights(main: any): void {
    super.shareHeights(main);
    this.syncWorld();
  }

  private updateVehicles(): void {
    const lists: SegLike[][] = [];
    for (const b of this.buckets) if (b.length) lists.push(b);
    if (this.airSegs.length) lists.push(this.airSegs);
    this.fleet.update(lists, this.heights, this.frame, this.overlay?.selectedVehicleId);
  }

  render(dt: number, opts: { paused?: boolean } | null = null): void {
    const t0 = performance.now();
    super.render(dt, opts); // transparent overlay canvas (also runs collectVehicles -> this.buckets/airSegs, resize, camera viewport)
    const t1 = performance.now();
    this.gpuTimes.overlay = t1 - t0;
    if (!this.backend) return;
    const cam = this.camera;
    const w = cam.viewW, h = cam.viewH, dpr = this.dpr; // identical backing-store scale to the 2D canvas (renderScale included)
    const key = w + 'x' + h + '@' + dpr;
    if (key !== this.sizeKey) { this.sizeKey = key; this.gpu.setPixelRatio(dpr); this.gpu.setSize(w, h, false); }
    configureCamera(this.cam, cam.x, cam.y, cam.zoom, w, h);
    const range = cam.visibleTileRange();
    this.updateEnv(range, dt, w, h, cam);
    this.world.update(range, this.frame);
    this.updateVehicles();
    const t2 = performance.now();
    this.gpu.render(this.scene, this.cam);
    const t3 = performance.now();
    const info: any = this.gpu.info;
    Object.assign(this.gpuTimes, { update: t2 - t1, submit: t3 - t2, world: t3 - t1, calls: this.world.stats.meshes + (this.world.stats.modelDraws || 0) + this.fleet.stats.families * 2 });
    (window as any).__gpuTimes?.push?.({ ...this.gpuTimes });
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
