/**
 * Zero-allocation CPU-side instanced quad batcher.
 * Packs 12 floats (48 bytes) per textured quad:
 *   [worldX, worldY, worldW, worldH, u0, v0, u1, v1, r, g, b, a]
 */

export const FLOATS_PER_QUAD = 12;
export const BYTES_PER_QUAD = FLOATS_PER_QUAD * 4;

export class QuadBatch {
  /**
   * @param {number} [initialCapacity=1024]
   */
  constructor(initialCapacity = 1024) {
    this.capacity = Math.max(16, initialCapacity | 0);
    this.data = new Float32Array(this.capacity * FLOATS_PER_QUAD);
    this.count = 0;
  }

  clear() {
    this.count = 0;
  }

  /**
   * Ensure capacity for at least `needed` quads (doubling growth).
   * @param {number} needed
   */
  ensure(needed) {
    if (needed <= this.capacity) return;
    let nextCap = this.capacity;
    while (nextCap < needed) nextCap *= 2;
    const next = new Float32Array(nextCap * FLOATS_PER_QUAD);
    next.set(this.data.subarray(0, this.count * FLOATS_PER_QUAD));
    this.data = next;
    this.capacity = nextCap;
  }

  /**
   * Append one instanced quad to the batch.
   */
  push(x, y, w, h, u0 = 0, v0 = 0, u1 = 1, v1 = 1, r = 1, g = 1, b = 1, a = 1) {
    const idx = this.count;
    if (idx >= this.capacity) this.ensure(idx + 1);
    const o = idx * FLOATS_PER_QUAD;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = w;
    d[o + 3] = h;
    d[o + 4] = u0;
    d[o + 5] = v0;
    d[o + 6] = u1;
    d[o + 7] = v1;
    d[o + 8] = r;
    d[o + 9] = g;
    d[o + 10] = b;
    d[o + 11] = a;
    this.count = idx + 1;
  }

  /** Float32Array view of the active quad instances. */
  activeView() {
    return this.data.subarray(0, this.count * FLOATS_PER_QUAD);
  }
}
