/**
 * Renderer contract shared by the Canvas renderer (js/renderer/renderer.js) and GpuRenderer
 * (js/gpu/GpuRenderer.ts). Member list mirrored in js/renderer/apiMembers.js (RENDERER_API_MEMBERS),
 * enforced by tests/rendererApi.test.js.
 */
import type { Camera } from './camera.js';
import type { Heights } from './heights.js';

export interface Point { x: number; y: number }
export interface TileArea { x0: number; y0: number; x1: number; y1: number }
export type RendererKind = 'canvas' | 'gpu';
export type GpuBackend = 'webgpu' | 'webgl2';

export interface RendererApi {
  /** Visible 2D canvas (input/hit-testing element). */
  canvas: HTMLCanvasElement;
  /** Pan/zoom state; world-screen px space (see iso.js). */
  camera: Camera;
  /** Mutable overlay/UI state (createOverlayState in layers); 159 UI uses. */
  overlay: any;
  /** Current Game (contract API). */
  game: any;
  /** Terrain corner heights shared with picking. */
  heights: Heights;
  /** Link graph overlay toggle (key c). */
  showLinks: boolean;
  /** Metro schematic overlay toggle (key J). */
  showMetro: boolean;
  /** Per-cargo filter for the link overlay; null = all. */
  linkCargos: any;
  /** Screen-space rects of name signs from the last frame. */
  labelHits: any[];
  smoke: any;
  /** Time-of-day grade computed by the last render(). */
  colorGrade: any;
  /** Per-frame perf record for telemetry (screenPx, zoom, phases...). */
  perfFrame: any;
  /** Write-only "needs redraw" flag set by some UI windows. */
  dirty?: boolean;

  setGame(game: any): void;
  /** Resize backing store to CSS size × DPR and update camera viewport. */
  resize(): void;
  /** Draw a frame; dt seconds. */
  render(dt: number, opts?: { paused?: boolean } | null): void;
  destroy(): void;
  shareHeights(main: RendererApi): void;
  /** Tile height, -1 out of bounds. */
  heightAt(x: number, y: number): number;
  /** Tile under a viewport point (CSS px); may be out of bounds. */
  pickTile(px: number, py: number): Point;
  /** Vehicle id near a viewport point or null. */
  pickVehicle(px: number, py: number): number | null;
  /** World-screen position of a float tile coordinate. */
  tileCenterScreen(fx: number, fy: number, layer?: 'rail' | 'road' | null): Point;
  tileCenterScreenInto(fx: number, fy: number, out: Point, layer?: 'rail' | 'road' | null): Point;
  addFloatingText(x: number, y: number, text: string, color?: string): void;
  setPackEnabled(on: boolean): void;
  /** Re-validate cached geometry after build commands (area = tiles touched). */
  invalidateGround(area?: TileArea): void;
}

/** GPU renderers additionally report their three.js backend. */
export interface GpuRendererApi extends RendererApi {
  readonly backend: GpuBackend | null;
  /** Resolves when the GPU device is initialised (backend known). */
  readonly ready: Promise<void>;
}
