/**
 * Dynamic GPU Sprite Atlas for 2D isometric vehicle/entity sprites.
 * Packs offscreen sprite canvases (up to cellSize x cellSize, default 64x64)
 * into a single 1024x1024 GPU texture (16x16 = 256 slots) with LRU eviction,
 * enabling all visible vehicles to render in 1 instanced GPU draw call.
 */

export class SpriteAtlas {
  /**
   * @param {any} backend Gpu2DBackend implementing createAtlasTexture / uploadSubTexture / destroyTexture
   * @param {{ atlasSize?: number, cellSize?: number }} [opts]
   */
  constructor(backend, { atlasSize = 1024, cellSize = 64 } = {}) {
    this.backend = backend;
    this.atlasSize = atlasSize;
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.floor(atlasSize / cellSize));
    this.maxSlots = this.cols * this.cols;
    this.texture = backend ? backend.createAtlasTexture(atlasSize, atlasSize) : null;
    /** @type {Map<string, { key: string, slot: number, u0: number, v0: number, u1: number, v1: number, w: number, h: number, lastUsed: number, source: any }>} */
    this.entries = new Map();
    /** @type {(string|null)[]} */
    this.slots = new Array(this.maxSlots).fill(null);
    this.freeCount = this.maxSlots;
    this.frame = 0;
    this.uploads = 0;
    this._scratch = null;
    this._scratchCtx = null;
  }

  /** Downscale an oversized sprite canvas into a reusable cellSize x cellSize canvas (preserving aspect ratio). */
  _fitToCell(canvas) {
    const sw = canvas.width | 0;
    const sh = canvas.height | 0;
    if (sw <= this.cellSize && sh <= this.cellSize) {
      return { src: canvas, w: sw, h: sh };
    }
    const scale = Math.min(this.cellSize / sw, this.cellSize / sh);
    const dw = Math.max(1, Math.min(this.cellSize, Math.round(sw * scale)));
    const dh = Math.max(1, Math.min(this.cellSize, Math.round(sh * scale)));
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      if (!this._scratch) {
        this._scratch = document.createElement('canvas');
        this._scratch.width = this.cellSize;
        this._scratch.height = this.cellSize;
        this._scratchCtx = this._scratch.getContext('2d');
      }
      if (this._scratchCtx) {
        this._scratchCtx.clearRect(0, 0, dw, dh);
        this._scratchCtx.imageSmoothingEnabled = true;
        this._scratchCtx.drawImage(canvas, 0, 0, sw, sh, 0, 0, dw, dh);
        return { src: this._scratch, w: dw, h: dh };
      }
    }
    return { src: canvas, w: dw, h: dh };
  }

  /** Advance frame counter (used for LRU eviction). */
  beginFrame() {
    this.frame++;
  }

  /**
   * Look up or upload a sprite canvas into the GPU atlas.
   * Returns UV bounds `{ u0, v0, u1, v1, w, h }` or null if oversized/invalid.
   * @param {string} key
   * @param {HTMLCanvasElement|OffscreenCanvas|{width:number,height:number}} canvas
   */
  acquire(key, canvas) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    const existing = this.entries.get(key);
    if (existing && existing.source === canvas) {
      existing.lastUsed = this.frame;
      return existing;
    }

    const { src, w, h } = this._fitToCell(canvas);

    let slot;
    if (existing) {
      slot = existing.slot;
    } else if (this.freeCount > 0) {
      slot = this.slots.indexOf(null);
      this.freeCount--;
    } else {
      slot = this._evictLru();
    }

    const col = slot % this.cols;
    const row = Math.floor(slot / this.cols);
    const px = col * this.cellSize;
    const py = row * this.cellSize;

    if (this.backend && this.texture) {
      this.backend.uploadSubTexture(this.texture, src, px, py, w, h);
    }
    this.uploads++;

    // Half-texel inset prevents bilinear bleed from neighboring atlas cells
    const pad = 0.5 / this.atlasSize;
    const rec = {
      key,
      slot,
      u0: px / this.atlasSize + pad,
      v0: py / this.atlasSize + pad,
      u1: (px + w) / this.atlasSize - pad,
      v1: (py + h) / this.atlasSize - pad,
      w,
      h,
      lastUsed: this.frame,
      source: canvas,
    };
    this.slots[slot] = key;
    this.entries.set(key, rec);
    return rec;
  }

  _evictLru() {
    let bestSlot = 0;
    let bestFrame = Infinity;
    let bestKey = null;
    for (const rec of this.entries.values()) {
      if (rec.lastUsed < bestFrame) {
        bestFrame = rec.lastUsed;
        bestSlot = rec.slot;
        bestKey = rec.key;
      }
    }
    if (bestKey !== null) {
      this.entries.delete(bestKey);
      this.slots[bestSlot] = null;
    }
    return bestSlot;
  }

  clear() {
    this.entries.clear();
    this.slots.fill(null);
    this.freeCount = this.maxSlots;
  }

  dispose() {
    if (this.backend && this.texture) {
      this.backend.destroyTexture(this.texture);
    }
    this.texture = null;
    this.clear();
  }
}
