/**
 * Live signal lamps: one small InstancedMesh whose per-instance colour is the signal's current aspect
 * (simulation/pathSignals.signalAspect, the same source as the canvas renderer). The static post stays in the chunk mesh, so an
 * aspect change only rewrites this pool's instance buffers -- chunks are never rebuilt.
 * `version` increments whenever the lamp set or any aspect changed: a render-on-demand loop redraws when it differs from the last
 * frame's value.
 */
import { BoxGeometry, MeshLambertMaterial, type Object3D } from 'three/webgpu';
import { instanceColor } from 'three/tsl';
import { InstancePool } from '../pools.js';
import { signalAspect } from '../../simulation/pathSignals.js';
import { collectLamps, fillLamps, sameLamps, type Lamp } from './lampData.js';
import { LAMP_SIZE } from './rail.js';
import { CHUNK, type HeightsLike, type MapLike } from '../types.js';

/** chunks re-scanned per update (signals built / removed / terraformed are picked up within a second) */
const RESCAN_PER_UPDATE = 6;

export class SignalLamps {
  /** bumps when a lamp appears/disappears/moves or an aspect changes */
  version = 0;
  private pool: InstancePool;
  private chunks = new Map<number, Lamp[]>();
  private map: MapLike | null = null;
  private cols = 0;
  private lastTick = -1;
  private lastKey = '';
  private lastHash = 0;
  private dirty = true;
  private rr = 0;
  private vis: number[] = [];
  stats = { lamps: 0, uploads: 0 };

  constructor(parent: Object3D) {
    const mat: any = new MeshLambertMaterial({ color: 0x000000 });
    mat.emissiveNode = instanceColor.mul(1.4); // lamps glow in their aspect colour whatever the light
    this.pool = new InstancePool(new BoxGeometry(LAMP_SIZE.w, LAMP_SIZE.h, LAMP_SIZE.w), mat, parent, 256);
  }

  /** Forget the cached lamp positions (new game, terraforming, signals built): they are re-collected on the next update. */
  invalidate(): void { this.chunks.clear(); this.dirty = true; this.lastKey = ''; }

  update(state: any, hs: HeightsLike, range: { x0: number; y0: number; x1: number; y1: number }): void {
    const map: MapLike | undefined = state && state.map;
    if (!map) return;
    if (map !== this.map) { this.map = map; this.chunks.clear(); this.cols = Math.ceil(map.width / CHUNK); this.dirty = true; this.lastKey = ''; }
    const rows = Math.ceil(map.height / CHUNK);
    const cx0 = Math.max(0, Math.floor(range.x0 / CHUNK)), cy0 = Math.max(0, Math.floor(range.y0 / CHUNK));
    const cx1 = Math.min(this.cols - 1, Math.floor(range.x1 / CHUNK)), cy1 = Math.min(rows - 1, Math.floor(range.y1 / CHUNK));
    const key = cx0 + ',' + cy0 + ',' + cx1 + ',' + cy1;
    if (key !== this.lastKey) {
      this.lastKey = key; this.vis = [];
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.vis.push(cy * this.cols + cx);
      this.dirty = true;
    }
    // first sight: collect; afterwards re-collect a few visible chunks per update
    for (const k of this.vis) if (!this.chunks.has(k)) { this.chunks.set(k, collectLamps(map, hs, k % this.cols, (k / this.cols) | 0)); this.dirty = true; }
    for (let i = 0, n = this.vis.length; i < RESCAN_PER_UPDATE && n > 0; i++) {
      const k = this.vis[this.rr++ % n], cur = collectLamps(map, hs, k % this.cols, (k / this.cols) | 0);
      if (!sameLamps(cur, this.chunks.get(k) || [])) { this.chunks.set(k, cur); this.dirty = true; }
    }
    const tick = state.tick | 0;
    if (!this.dirty && tick === this.lastTick) return;
    this.lastTick = tick; this.dirty = false;
    const lamps: Lamp[] = [];
    for (const k of this.vis) { const l = this.chunks.get(k); if (l) for (const q of l) lamps.push(q); }
    const b = this.pool.buffers(lamps.length);
    const hash = fillLamps(lamps, (x, y) => { try { return signalAspect(state, x, y); } catch { return 'green'; } }, b.mat, b.col);
    this.stats.lamps = lamps.length;
    if (hash === this.lastHash && this.pool.mesh.count === lamps.length) return;
    this.lastHash = hash; this.version++; this.stats.uploads++;
    this.pool.commit(lamps.length);
  }
}
