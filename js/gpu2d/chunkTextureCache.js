/**
 * GPU Texture Cache mirroring GroundCache / ObjectChunkCache offscreen canvases.
 * Uploads a chunk canvas to a GPU texture ONLY when its signature/version or dimensions change,
 * and destroys GPU textures when chunks are evicted or the renderer is disposed.
 */

export class ChunkTextureCache {
  /**
   * @param {any} backend Gpu2DBackend implementing uploadTexture / destroyTexture
   * @param {number} [maxTextures=72]
   */
  constructor(backend, maxTextures = 256) {
    this.backend = backend;
    this.maxTextures = Math.max(1, maxTextures | 0);
    /** @type {Map<string, { texture: any, sig: number, scale: number, w: number, h: number, canvas: any, lastUsed: number }>} */
    this.map = new Map();
    /** @type {any[]} GPU textures deferred for destruction after queue.submit() */
    this._pendingDestroy = [];
    this.frame = 0;
    this.uploads = 0;
  }

  beginFrame() {
    this.frame++;
  }

  /**
   * Return an up-to-date GPU texture for a cached chunk canvas, uploading only on change.
   * @param {string} key Unique key (e.g. 'g:12' or 'o:45')
   * @param {HTMLCanvasElement|OffscreenCanvas} canvas
   * @param {number} sig Current chunk signature
   * @param {number} scale Current chunk raster scale
   */
  sync(key, canvas, sig, scale) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    const w = canvas.width | 0;
    const h = canvas.height | 0;
    const cur = this.map.get(key);
    if (cur && cur.canvas === canvas && cur.sig === sig && cur.scale === scale && cur.w === w && cur.h === h) {
      cur.lastUsed = this.frame;
      return cur.texture;
    }

    const reuseTex = (cur && cur.w === w && cur.h === h) ? cur.texture : null;
    if (cur && !reuseTex && cur.texture) {
      this._pendingDestroy.push(cur.texture);
    }

    const texture = this.backend ? this.backend.uploadTexture(reuseTex, canvas, w, h) : { w, h };
    this.uploads++;
    this.map.set(key, {
      texture,
      sig,
      scale,
      w,
      h,
      canvas,
      lastUsed: this.frame,
    });

    if (this.map.size > this.maxTextures) {
      this.trim();
    }
    return texture;
  }

  /** Evict least-recently-used GPU textures (never evicting textures used in the current frame). */
  trim() {
    if (this.map.size <= this.maxTextures) return;
    const evictable = [...this.map.entries()]
      .filter(([, rec]) => rec.lastUsed < this.frame)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    let excess = this.map.size - this.maxTextures;
    for (let i = 0; i < evictable.length && excess > 0; i++) {
      const [k, rec] = evictable[i];
      if (rec.texture) this._pendingDestroy.push(rec.texture);
      this.map.delete(k);
      excess--;
    }
  }

  /** Destroy any evicted textures safely after the current frame's queue.submit(). */
  flushDestroyed() {
    if (!this._pendingDestroy.length) return;
    for (const tex of this._pendingDestroy) {
      if (this.backend && tex) this.backend.destroyTexture(tex);
    }
    this._pendingDestroy.length = 0;
  }

  /** Drop textures whose keys are no longer present in `activeKeys` (optional GC). */
  pruneExcept(prefix, activeIds) {
    for (const [k, rec] of this.map) {
      if (!k.startsWith(prefix)) continue;
      const id = Number(k.slice(prefix.length));
      if (!activeIds.has(id)) {
        if (rec.texture) this._pendingDestroy.push(rec.texture);
        this.map.delete(k);
      }
    }
  }

  clear() {
    for (const rec of this.map.values()) {
      if (this.backend && rec.texture) this.backend.destroyTexture(rec.texture);
    }
    this.map.clear();
    this.flushDestroyed();
  }

  dispose() {
    this.clear();
  }
}
