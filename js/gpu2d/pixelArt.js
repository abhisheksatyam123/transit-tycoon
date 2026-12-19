/**
 * Shared pixel-art rendering toggle for the WebGPU 2D renderer.
 * Default: enabled at pixel scale 2 (every world pixel renders as a crisp 2x2 CSS block while
 * DOM HUD/labels stay native resolution). Disable with `?pixelArt=0` or `window.__setPixelArt(1)`.
 */
export function resolvePixelArtScale() {
  try {
    if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
      const p = new URLSearchParams(window.location.search).get('pixelArt');
      if (p === '0' || p === 'false' || p === 'off') return 1;
      const n = Number(p);
      if (Number.isFinite(n) && n >= 1 && n <= 4) return Math.round(n);
    }
    if (typeof window !== 'undefined' && Number.isFinite(window.__pixelScale)) {
      return Math.max(1, Math.min(4, Math.round(window.__pixelScale)));
    }
  } catch { /* ignore */ }
  return 2;
}

export function isPixelArtEnabled() {
  return resolvePixelArtScale() > 1;
}
