/**
 * Packed-earth art (trampled camp ground, assets/sprites/terrain/camp.png) for village yards, footpaths and
 * building aprons. Loaded once; everything here returns null until it is ready (callers keep their flat colours).
 */

const SRC = 'assets/sprites/terrain/camp.png';
/** Tiles covered by one repeat of the texture. */
const SPAN = 1.3;
const STAMP = 128;

let img = null;
let ready = false;
const stamps = [];
const patterns = new WeakMap(); // ctx -> CanvasPattern

export function packedEarthReady() {
  if (!img && typeof Image !== 'undefined' && typeof document !== 'undefined') {
    img = new Image();
    img.onload = () => { ready = true; };
    img.src = new URL(SRC, document.baseURI).href;
  }
  return ready;
}

/**
 * Repeating fill aligned to the iso tile grid: `origin` is the screen position of tile (0,0).
 * @returns {CanvasPattern|null}
 */
export function packedEarthPattern(ctx, origin, zoom) {
  if (!packedEarthReady() || !origin || typeof DOMMatrix === 'undefined') return null;
  let p = patterns.get(ctx);
  if (!p) {
    p = ctx.createPattern?.(img, 'repeat') || null;
    if (!p?.setTransform) return null;
    patterns.set(ctx, p);
  }
  const k = (SPAN / img.width) * zoom;
  p.setTransform(new DOMMatrix([32 * k, 16 * k, -32 * k, 16 * k, origin.x, origin.y]));
  return p;
}

/**
 * Square tile-space patch of earth with a soft ragged round edge (cached, 4 variants); draw it through the iso
 * basis so it lies on the ground.
 * @returns {HTMLCanvasElement|null}
 */
export function packedEarthStamp(seed = 0) {
  if (!packedEarthReady()) return null;
  const v = (seed >>> 0) % 4;
  if (stamps[v]) return stamps[v];
  const cv = document.createElement('canvas');
  cv.width = cv.height = STAMP;
  const c = cv.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  c.drawImage(img, v * 37, v * 61, 200, 200, 0, 0, STAMP, STAMP);
  c.drawImage(img, 0, 0, STAMP, STAMP); // fill any area the offset crop missed
  c.globalAlpha = 0.6;
  c.drawImage(img, v * 23, v * 41, 200, 200, 0, 0, STAMP, STAMP);
  c.globalAlpha = 1;
  const data = c.getImageData(0, 0, STAMP, STAMP);
  const half = STAMP / 2;
  for (let y = 0; y < STAMP; y++) {
    for (let x = 0; x < STAMP; x++) {
      const dx = (x + 0.5 - half) / half, dy = (y + 0.5 - half) / half, a = Math.atan2(dy, dx);
      const edge = 0.88 + 0.07 * Math.sin(a * 3 + v * 1.7) + 0.05 * Math.sin(a * 7 + v * 4.1);
      const speck = ((Math.imul(x * 73 + y * 157 + v, 2654435761) >>> 24) / 255 - 0.5) * 0.16;
      const t = Math.min(1, Math.max(0, (edge + speck - Math.hypot(dx, dy)) / 0.4));
      data.data[(y * STAMP + x) * 4 + 3] = Math.round(255 * t * t * (3 - 2 * t));
    }
  }
  c.putImageData(data, 0, 0);
  stamps[v] = cv;
  return cv;
}
