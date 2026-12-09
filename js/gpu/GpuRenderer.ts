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
import { configureCamera } from './projection.js';
import { ChunkManager } from './ChunkManager.js';
import { InstancePool, geometryFrom, lambert } from './pools.js';
import { unitBox } from './shapes.js';
import { VEHICLE_KINDS, vehicleKindOf, writeSegment, type SegLike, type VehicleKind } from './vehicleBuffer.js';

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
  private vehiclePools: Record<VehicleKind, InstancePool>;
  private sizeKey = '';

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
    this.scene.background = new Color(SKY);
    const sun = new DirectionalLight(0xfff1dc, 2.1);
    sun.position.set(-0.6, 1.2, -0.9);
    this.scene.add(sun, new HemisphereLight(0xcfe3ff, 0x8a7d62, 2.2), this.world.root);
    const box = geometryFrom(unitBox()), mat = lambert();
    const vroot = new Group();
    this.scene.add(vroot);
    this.vehiclePools = Object.fromEntries(VEHICLE_KINDS.map((k) => [k, new InstancePool(box, mat, vroot, 8192)])) as Record<VehicleKind, InstancePool>;
    this.syncWorld();
    this.ready = this.gpu.init().then(() => {
      const b: any = (this.gpu as any).backend;
      this.backend = b && b.isWebGPUBackend ? 'webgpu' : 'webgl2';
      (window as any).__gpuBackend = this.backend;
    });
  }

  private syncWorld(): void {
    const m = this.game?.state?.map;
    if (m && this.world && this.heights && this.ground) this.world.reset(m, this.heights, this.ground);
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
    const hs = this.heights;
    const counts: Record<VehicleKind, number> = { train: 0, road: 0, ship: 0, aircraft: 0 };
    const bufs = {} as Record<VehicleKind, { mat: Float32Array; col: Float32Array }>;
    // capacity: count first (cheap), then write
    const lists: SegLike[][] = [];
    for (const b of this.buckets) if (b.length) lists.push(b);
    if (this.airSegs.length) lists.push(this.airSegs);
    const need: Record<VehicleKind, number> = { train: 0, road: 0, ship: 0, aircraft: 0 };
    for (const l of lists) for (const s of l) need[vehicleKindOf(s)]++;
    for (const k of VEHICLE_KINDS) bufs[k] = this.vehiclePools[k].buffers(need[k]);
    for (const l of lists) for (const s of l) {
      const k = vehicleKindOf(s);
      writeSegment(bufs[k].mat, bufs[k].col, counts[k], s, hs);
      counts[k]++;
    }
    for (const k of VEHICLE_KINDS) this.vehiclePools[k].commit(counts[k]);
  }

  render(dt: number, opts: { paused?: boolean } | null = null): void {
    const t0 = performance.now();
    super.render(dt, opts); // transparent overlay canvas (also runs collectVehicles -> this.buckets/airSegs, resize, camera viewport)
    const t1 = performance.now();
    this.gpuTimes.overlay = t1 - t0;
    if (!this.backend) return;
    const cam = this.camera;
    const w = cam.viewW, h = cam.viewH, dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = w + 'x' + h + '@' + dpr;
    if (key !== this.sizeKey) { this.sizeKey = key; this.gpu.setPixelRatio(dpr); this.gpu.setSize(w, h, false); }
    configureCamera(this.cam, cam.x, cam.y, cam.zoom, w, h);
    this.world.update(cam.visibleTileRange(), this.frame);
    this.updateVehicles();
    const t2 = performance.now();
    this.gpu.render(this.scene, this.cam);
    const t3 = performance.now();
    const info: any = this.gpu.info;
    Object.assign(this.gpuTimes, { update: t2 - t1, submit: t3 - t2, world: t3 - t1, calls: this.world.stats.meshes + 5 + VEHICLE_KINDS.length });
    (window as any).__gpuTimes?.push?.({ ...this.gpuTimes });
  }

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
