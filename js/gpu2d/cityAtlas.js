/**
 * Texture atlas for city building art. Identical buildings share one entry, so the atlas holds looks, not buildings.
 *
 * Entries are shelf-packed into a few large textures. When the pages are full, the page unused for longest is
 * emptied and reused. A page drawn in the current or the previous frame is never emptied: if everything is in use
 * the atlas grows an extra page instead, so it cannot create and evict entries over and over (cache thrash).
 */
const SHELF_STEP = 16;
/** Extra pages above the budget are released after this many unused frames. */
const OVERFLOW_TTL = 600;

export class CityAtlas {
  /**
   * @param {any} backend createAtlasTexture / uploadSubTexture / destroyTexture
   * @param {{size?:number, maxPages?:number}} [opts]
   */
  constructor(backend, { size = 2048, maxPages = 4 } = {}) {
    this.backend = backend;
    this.size = size;
    this.maxPages = maxPages;
    this.pages = [];
    this.entries = new Map();
    this.frame = 0;
    this.uploads = 0;
  }

  beginFrame() {
    this.frame++;
    for (let i = this.pages.length - 1; i >= this.maxPages; i--) {
      const page = this.pages[i];
      if (this.frame - page.lastUsed < OVERFLOW_TTL) break;
      this._empty(page);
      this.backend.destroyTexture(page.tex);
      this.pages.pop();
    }
  }

  /** Entry for `key` (marked as used this frame), or undefined. */
  get(key) {
    const e = this.entries.get(key);
    if (e?.page) e.page.lastUsed = this.frame;
    return e;
  }

  /**
   * Upload `canvas` (w x h texels, with its own transparent border) under `key`.
   * `rec` is kept on the entry; a null canvas records a look that paints nothing.
   */
  add(key, canvas, w, h, rec) {
    let entry = { ...rec, tex: null, page: null };
    if (canvas) {
      const { page, x, y } = this._place(w, h);
      this.backend.uploadSubTexture(page.tex, canvas, x, y, w, h);
      this.uploads++;
      page.keys.push(key);
      page.lastUsed = this.frame;
      // exact texel rectangle (no half-texel inset, it would rescale the art): sprites carry a transparent border
      entry = { ...rec, page, tex: page.tex, u0: x / this.size, v0: y / this.size, u1: (x + w) / this.size, v1: (y + h) / this.size };
    }
    this.entries.set(key, entry);
    return entry;
  }

  _fit(page, w, h) {
    const sh = Math.ceil(h / SHELF_STEP) * SHELF_STEP;
    for (const s of page.shelves) {
      if (s.h === sh && s.x + w <= this.size) { const x = s.x; s.x += w; return { page, x, y: s.y }; }
    }
    if (page.nextY + sh > this.size) return null;
    const y = page.nextY;
    page.nextY += sh;
    page.shelves.push({ y, h: sh, x: w });
    return { page, x: 0, y };
  }

  _place(w, h) {
    if (w > this.size || h > this.size - SHELF_STEP) throw new Error('city sprite larger than the atlas page');
    for (const page of this.pages) {
      const at = this._fit(page, w, h);
      if (at) return at;
    }
    if (this.pages.length >= this.maxPages) {
      let old = null;
      for (const page of this.pages) if (page.lastUsed < this.frame - 1 && (!old || page.lastUsed < old.lastUsed)) old = page;
      if (old) { this._empty(old); return this._fit(old, w, h); }
    }
    const page = { tex: this.backend.createAtlasTexture(this.size, this.size), shelves: [], nextY: 0, keys: [], lastUsed: this.frame };
    this.pages.push(page);
    return this._fit(page, w, h);
  }

  _empty(page) {
    for (const k of page.keys) this.entries.delete(k);
    page.keys.length = 0;
    page.shelves.length = 0;
    page.nextY = 0;
  }

  /** Forget every look (the textures are kept and refilled). */
  clear() {
    for (const page of this.pages) this._empty(page);
    this.entries.clear();
  }

  dispose() {
    for (const page of this.pages) this.backend?.destroyTexture(page.tex);
    this.pages.length = 0;
    this.entries.clear();
  }
}
