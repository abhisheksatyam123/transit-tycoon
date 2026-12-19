// stylize.mjs - optional per-sprite stylisation for smooth bakes (task 2026-12-19-glb-game-units G1b).
// Operates in place on straight-alpha RGBA (Uint8Array/Buffer, w*h*4). Order: toon -> contrast -> saturation -> unsharp -> outline.
//  toon:       0 = off; N>=2 = N-band cel shading. Luminance L is quantised to N levels and remapped with a raised
//              ambient floor (flatter light): shade = (A + (1-A)*Q(L)) / (A + (1-A)*L), colour *= shade. A = ambient (default 0.55).
//  contrast:   1 = off; c' = (c - 0.5) * k + 0.5 (per channel, 0..1).
//  saturation: 1 = off; c' = Y + (c - Y) * s (Rec.709 luma Y).
//  unsharp:    0 = off; amount a, 3x3 gaussian [1 2 1] radius 1 on premultiplied colour; c' = c + a * (c - blur(c)).
//  outlinePx:  0 = off; outline width in cell px (fractional ok, anti-aliased). Coverage = clamp(N - d + 1, 0, 1) where d is the
//              distance (px) from the pixel centre to the nearest opaque pixel centre (alpha >= 128). Outline colour is
//              composited under the body ("over"), so the body edge stays clean. Outline alpha = outlineAlpha (0..1) * coverage.
//              Applied per sprite: weapon sprites get their own outline (no body/weapon shared pass).
export const STYLE_DEFAULTS = Object.freeze({ toon: 0, ambient: 0.55, contrast: 1, saturation: 1, unsharp: 0, outlinePx: 0, outlineHex: '#2a1f1a', outlineAlpha: 0.85 });

export function hexToRgb(h) { const v = parseInt(h.replace('#', ''), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }

export function isStylized(o) {
  if (!o) return false;
  return (o.toon | 0) >= 2 || o.contrast !== 1 && o.contrast !== undefined || o.saturation !== 1 && o.saturation !== undefined || o.unsharp > 0 || o.outlinePx > 0;
}

export function stylizeRgba(rgba, w, h, opts) {
  const o = { ...STYLE_DEFAULTS, ...(opts || {}) };
  const n = w * h;
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  // 1. toon (cel bands with raised ambient)
  if ((o.toon | 0) >= 2) {
    const N = o.toon | 0, A = o.ambient;
    for (let p = 0; p < n; p++) {
      const i = p * 4; if (rgba[i + 3] === 0) continue;
      const r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255;
      const L = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const Q = Math.round(L * (N - 1)) / (N - 1);
      const shade = (A + (1 - A) * Q) / (A + (1 - A) * L);
      rgba[i] = Math.min(255, Math.round(r * shade * 255)); rgba[i + 1] = Math.min(255, Math.round(g * shade * 255)); rgba[i + 2] = Math.min(255, Math.round(b * shade * 255));
    }
  }
  // 2. contrast / 3. saturation
  if (o.contrast !== 1 || o.saturation !== 1) {
    for (let p = 0; p < n; p++) {
      const i = p * 4; if (rgba[i + 3] === 0) continue;
      let r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255;
      if (o.saturation !== 1) { const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = Y + (r - Y) * o.saturation; g = Y + (g - Y) * o.saturation; b = Y + (b - Y) * o.saturation; }
      if (o.contrast !== 1) { r = (r - 0.5) * o.contrast + 0.5; g = (g - 0.5) * o.contrast + 0.5; b = (b - 0.5) * o.contrast + 0.5; }
      rgba[i] = Math.round(clamp01(r) * 255); rgba[i + 1] = Math.round(clamp01(g) * 255); rgba[i + 2] = Math.round(clamp01(b) * 255);
    }
  }
  // 4. unsharp (premultiplied 3x3 gaussian)
  if (o.unsharp > 0) {
    const K = [1, 2, 1], src = Uint8ClampedArray.from(rgba);
    const out = new Float32Array(n * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0, ws = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = (yy * w + xx) * 4, k = K[dx + 1] * K[dy + 1], a = src[j + 3] / 255;
        sr += src[j] * a * k; sg += src[j + 1] * a * k; sb += src[j + 2] * a * k; sa += a * k; ws += k;
      }
      const p = y * w + x; if (sa > 0) { out[p * 3] = sr / sa; out[p * 3 + 1] = sg / sa; out[p * 3 + 2] = sb / sa; } else { out[p * 3] = out[p * 3 + 1] = out[p * 3 + 2] = 0; }
    }
    for (let p = 0; p < n; p++) {
      const i = p * 4; if (src[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(Math.min(255, Math.max(0, src[i + c] + o.unsharp * (src[i + c] - out[p * 3 + c]))));
    }
  }
  // 5. outline (per sprite, under the body)
  if (o.outlinePx > 0) {
    const R = Math.ceil(o.outlinePx) + 1, oc = hexToRgb(o.outlineHex), oa = o.outlineAlpha;
    const src = Uint8ClampedArray.from(rgba);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4;
      if (src[i + 3] >= 128) continue; // body / interior: untouched
      let best = Infinity;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        if (src[(yy * w + xx) * 4 + 3] < 128) continue;
        const d = Math.hypot(dx, dy); if (d < best) best = d;
      }
      if (best === Infinity) continue;
      const cov = clamp01(o.outlinePx - best + 1); if (cov <= 0) continue;
      const ao = oa * cov, ab = src[i + 3] / 255; // ab: partial body alpha already here (< 0.5)
      const outA = ab + ao * (1 - ab); if (outA <= 0) continue;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round((src[i + c] * ab + oc[c] * ao * (1 - ab)) / outA);
      rgba[i + 3] = Math.round(outA * 255);
    }
  }
  return rgba;
}
