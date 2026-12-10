/** Small Web Worker pool for chunk builds. available() is false without Worker (tests / old browsers): callers then build synchronously. */
import type { BuildRequest, BuildResult } from './buildChunk.js';

export class MeshPool {
  private workers: Worker[] = [];
  private busy: number[] = [];
  private waiters = new Map<number, { resolve: (r: BuildResult) => void; reject: (e: Error) => void; w: number }>();
  /** requests in flight */
  inflight = 0;
  readonly size: number;

  constructor(size = 0) {
    const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    this.size = size || Math.max(1, Math.min(4, hc - 2));
    if (typeof Worker === 'undefined') { this.size = 0; return; }
    try {
      for (let i = 0; i < this.size; i++) {
        const w = new Worker(new URL('./meshWorker.ts', import.meta.url), { type: 'module' });
        const wi = i;
        w.onmessage = (e: MessageEvent): void => {
          const m = e.data, p = this.waiters.get(m.id);
          if (!p) return;
          this.waiters.delete(m.id); this.busy[wi]--; this.inflight--;
          if (m.error) p.reject(new Error(m.error)); else p.resolve(m.res);
        };
        w.onerror = (): void => { /* individual requests surface errors via the error message; a hard failure leaves them pending until reset */ };
        this.workers.push(w); this.busy.push(0);
      }
    } catch { this.disposeWorkers(); this.size = 0; }
  }

  available(): boolean { return this.workers.length > 0; }
  /** true when another request can start without queueing deeply */
  hasSlot(): boolean { return this.workers.length > 0 && this.inflight < this.workers.length * 2; }

  build(req: BuildRequest): Promise<BuildResult> {
    let w = 0; for (let i = 1; i < this.workers.length; i++) if (this.busy[i] < this.busy[w]) w = i;
    this.busy[w]++; this.inflight++;
    return new Promise((resolve, reject) => { this.waiters.set(req.id, { resolve, reject, w }); this.workers[w].postMessage({ type: 'build', req }); });
  }

  /** forget pending requests (their results are ignored by the caller via generation ids) */
  private disposeWorkers(): void { for (const w of this.workers) w.terminate(); this.workers = []; this.busy = []; }
  dispose(): void { this.disposeWorkers(); this.waiters.clear(); this.inflight = 0; }
}
