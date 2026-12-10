/**
 * Render-on-demand decisions of the GPU renderer (pure logic, no DOM/three): the 3D world pass is only redrawn when
 * something visible changed; animated-only content (water glints, weather) is throttled while the game is paused.
 */
export interface GateInput {
  /** performance.now() in ms */
  now: number;
  /** document.hidden (background tab): never render */
  hidden: boolean;
  /** string of everything that changes the picture: camera, canvas size, dpr, time of day, weather, quality, selection ... */
  key: string;
  /** monotonically increasing counter bumped when chunk meshes / instance buffers changed */
  worldVersion: number;
  /** the simulation is advancing (not paused) */
  running: boolean;
  /** vehicles are drawn in view (they move every frame while running) */
  vehiclesInView: boolean;
  /** something animates by itself (water shader / sparkle / weather particles) */
  animated: boolean;
}
export interface GateOpts {
  /** max fps for animation-only redraws while the game is paused (0 = freeze the picture) */
  pausedAnimFps: number;
  /** max fps for animation-only redraws while the game runs but nothing else changed (default: every frame) */
  runningAnimFps: number;
}
export const DEFAULT_GATE: GateOpts = { pausedAnimFps: 10, runningAnimFps: 60 };
export type GateReason = 'hidden' | 'first' | 'changed' | 'world' | 'vehicles' | 'anim' | 'forced' | 'idle';

export class RenderGate {
  private lastKey: string | null = null;
  private lastVersion = -1;
  private lastAt = -1e9;
  private force = true;
  renders = 0; skipped = 0;
  constructor(public opts: GateOpts = { ...DEFAULT_GATE }) {}

  /** the next decide() renders no matter what (resize, context restore, external invalidation) */
  invalidate(): void { this.force = true; }

  decide(i: GateInput): { render: boolean; reason: GateReason } {
    if (i.hidden) { this.force = true; this.skipped++; return { render: false, reason: 'hidden' }; }
    let reason: GateReason | null = null;
    if (this.lastKey === null) reason = 'first';
    else if (this.force) reason = 'forced';
    else if (i.key !== this.lastKey) reason = 'changed';
    else if (i.worldVersion !== this.lastVersion) reason = 'world';
    else if (i.running && i.vehiclesInView) reason = 'vehicles';
    else if (i.animated) {
      const fps = i.running ? this.opts.runningAnimFps : this.opts.pausedAnimFps;
      if (fps > 0 && i.now - this.lastAt >= 1000 / fps - 1) reason = 'anim';
    }
    if (!reason) { this.skipped++; return { render: false, reason: 'idle' }; }
    this.lastKey = i.key; this.lastVersion = i.worldVersion; this.lastAt = i.now; this.force = false; this.renders++;
    return { render: true, reason };
  }
}

/** rolling renders/skips per second for ?gpuStats=1 and perfFrame */
export class RateMeter {
  private t0 = -1; private r = 0; private s = 0;
  rps = 0; sps = 0;
  tick(now: number, rendered: boolean): void {
    if (rendered) this.r++; else this.s++;
    if (this.t0 < 0) this.t0 = now;
    if (now - this.t0 >= 1000) { const k = 1000 / (now - this.t0); this.rps = Math.round(this.r * k); this.sps = Math.round(this.s * k); this.r = 0; this.s = 0; this.t0 = now; }
  }
}
