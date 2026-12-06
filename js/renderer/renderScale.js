/**
 * Adaptive render resolution. Every layer of the renderer costs time in proportion to the device pixels
 * it fills; on a browser whose canvas is not GPU-accelerated a 2768x1606 backing store (1661x964 CSS at
 * 1.67 dpr) makes even clearing the frame take ~80 ms. The controller lowers the backing-store scale when
 * frames are slow and raises it again when there is headroom; the browser stretches the canvas to its CSS
 * size, so input and layout (CSS pixels) are unaffected.
 *
 * Override: localStorage['tt.renderScale'] = 'auto' (default) or a fixed number 0.4..1.
 */
const STEPS = [1, 0.85, 0.7, 0.6, 0.5, 0.4];
/** Slower than this (ms, mean over a window) -> one step down. */
const SLOW_MS = 45;
/** Step up when the predicted cost at the next step (cost ~ factor^2) stays under this share of SLOW_MS. */
const UP_HEADROOM = 0.8;
const WINDOW_FRAMES = 20;
const UP_WINDOWS = 4;
/**
 * Cache-build frames are ignored, but only while the consecutive build lasts this long. A longer build is
 * not transient start-up: at 1-3 fps the chunk job backlog can flag every frame for many seconds, and
 * ignoring all of them starves the sampler forever. The frame that crosses this budget is measured too.
 */
const BUILDING_GRACE_MS = 1500;
/** Never below this many device pixels per CSS pixel (keeps text and lines legible). */
const MIN_EFFECTIVE_DPR = 0.6;

function readOverride() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem('tt.renderScale') : null;
    if (!v || v === 'auto') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0.4, Math.min(1, n)) : null;
  } catch { return null; }
}

export class RenderScale {
  constructor() {
    this.step = 0;
    this.fixed = readOverride();
    this.sum = 0; this.n = 0; this.fastWindows = 0;
    this.buildingMs = 0;
    this.changes = 0;
  }

  /** Current factor applied to devicePixelRatio. */
  get factor() { return this.fixed !== null ? this.fixed : STEPS[this.step]; }

  /**
   * Feed one frame's render time (ms). Returns true when the scale changed (caller resizes).
   * @param {number} ms
   * @param {number} baseDpr devicePixelRatio before scaling
   * @param {boolean} [building] the frame rasterised cache chunks (start-up / after a zoom): not a steady
   *   frame, so it is ignored while the build stays within BUILDING_GRACE_MS (otherwise start-up alone could
   *   push the scale to the floor). Sustained building is measured like any other frame.
   */
  sample(ms, baseDpr, building = false) {
    if (this.fixed !== null) return false;
    if (building) {
      this.buildingMs += Math.max(0, ms);
      if (this.buildingMs < BUILDING_GRACE_MS) { this.sum = 0; this.n = 0; return false; }
    } else {
      this.buildingMs = 0;
    }
    this.sum += ms; this.n++;
    if (this.n < WINDOW_FRAMES && !(this.n >= 3 && this.sum / this.n > SLOW_MS * 4)) return false; // very slow: react after 3 frames
    const mean = this.sum / this.n;
    this.sum = 0; this.n = 0;
    if (mean > SLOW_MS) {
      this.fastWindows = 0;
      // cost ~ pixels ~ factor^2: jump straight to the step that should bring the frame under SLOW_MS
      const want = this.factor * Math.sqrt((SLOW_MS * 0.8) / mean);
      let next = this.step + 1;
      while (next + 1 < STEPS.length && STEPS[next] > want && baseDpr * STEPS[next + 1] >= MIN_EFFECTIVE_DPR) next++;
      if (next < STEPS.length && baseDpr * STEPS[next] >= MIN_EFFECTIVE_DPR) { this.step = next; this.changes++; return true; }
      return false;
    }
    const up = this.step > 0 ? STEPS[this.step - 1] : 0;
    if (up && mean * (up / this.factor) ** 2 < SLOW_MS * UP_HEADROOM) {
      if (++this.fastWindows >= UP_WINDOWS) { this.fastWindows = 0; this.step--; this.changes++; return true; }
    } else this.fastWindows = 0;
    return false;
  }
}
