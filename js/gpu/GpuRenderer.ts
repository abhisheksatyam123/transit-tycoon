/**
 * P0 stub of the GPU renderer: owns a three.js WebGPURenderer (WebGPU, auto-fallback WebGL2) on its own
 * canvas placed behind the game canvas and clears it to a sky colour each frame. Everything else is
 * delegated to the Canvas renderer (it IS one, by inheritance), so the game stays fully playable.
 * P1 replaces the delegation layer by layer.
 */
import { WebGPURenderer } from 'three/webgpu';
import { Renderer } from '../renderer/renderer.js';
import type { GpuBackend, GpuRendererApi } from '../renderer/api.js';

const SKY = 0x87b6e0;

export class GpuRenderer extends Renderer implements GpuRendererApi {
  backend: GpuBackend | null = null;
  readonly ready: Promise<void>;
  private gpu: WebGPURenderer;
  readonly gpuCanvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, game: any, opts: any = {}) {
    super(canvas, game, opts);
    this.gpuCanvas = document.createElement('canvas');
    this.gpuCanvas.id = 'world-gpu';
    this.gpuCanvas.style.cssText = canvas.style.cssText;
    this.gpuCanvas.className = canvas.className;
    canvas.parentElement?.insertBefore(this.gpuCanvas, canvas);
    this.gpuCanvas.style.position = 'absolute';
    this.gpuCanvas.style.pointerEvents = 'none';
    this.gpuCanvas.style.zIndex = '-1';
    this.gpu = new WebGPURenderer({ canvas: this.gpuCanvas, antialias: true });
    this.gpu.setClearColor(SKY, 1);
    this.ready = this.gpu.init().then(() => {
      const b: any = (this.gpu as any).backend;
      this.backend = b && b.isWebGPUBackend ? 'webgpu' : 'webgl2';
      (window as any).__gpuBackend = this.backend;
    });
  }

  render(dt: number, opts: { paused?: boolean } | null = null): void {
    super.render(dt, opts);
    if (!this.backend) return;
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600;
    this.gpu.setSize(w, h, false);
    this.gpu.clear();
  }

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
