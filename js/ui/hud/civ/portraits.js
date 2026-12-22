/** Unit portraits from final raster sprites only (SPRITE sheets first, then offline atlas).
 * No live Canvas 2.5D/vector models, no SVG. */

import {
  getUnitPortraitSprite,
  preloadUnitSpritesForTypes,
} from '../../../renderer/civUnitSprites.js';
import { onSpriteAssetLoaded } from '../../../renderer/spriteAtlases.js';

export const unitPortraitCache = new Map();
onSpriteAssetLoaded(() => unitPortraitCache.clear());

export function cropAndCenterCanvasToDataUrl(srcCanvas, outSize = 48, pad = 3) {
  if (!srcCanvas || typeof document === 'undefined') return null;
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (!(w > 0 && h > 0)) return null;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return null;
  const imgData = sctx.getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (imgData[row + x * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d');
  if (!octx) return null;
  const avail = Math.max(8, outSize - pad * 2);
  const scale = Math.min(avail / bw, avail / bh);
  const dw = bw * scale;
  const dh = bh * scale;
  const dx = (outSize - dw) * 0.5;
  const dy = (outSize - dh) * 0.5;
  octx.imageSmoothingEnabled = true;
  octx.drawImage(srcCanvas, minX, minY, bw, bh, dx, dy, dw, dh);
  return out.toDataURL();
}

export function cropSpriteRectToDataUrl(canvas, sx, sy, sw, sh, outSize = 48, pad = 3) {
  if (!canvas || !(sw > 0) || !(sh > 0)) return null;
  const full = document.createElement('canvas'); full.width = sw; full.height = sh;
  const fctx = full.getContext('2d'); if (!fctx) return null;
  fctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropAndCenterCanvasToDataUrl(full, outSize, pad);
}

export function getFinalPortraitSprite(typeId, eraIndex = 0, teamColor = '#2563eb') {
  // Canonical final-sprite path (DeepSeek T3a): genuine SPRITE sheet first (incl. Stone villager),
  // else offline atlas — resolved by getUnitPortraitSprite; never a live model, never an
  // alternate atlas load for Stone SPRITE types, never SVG.
  const d = getUnitPortraitSprite(String(typeId || 'villager'), Number(eraIndex) || 0, teamColor);
  if (!d || !d.canvas) return null;
  return cropSpriteRectToDataUrl(d.canvas, d.sx || 0, d.sy || 0, Math.max(1, d.sw || 0), Math.max(1, d.sh || 0));
}

// T3c: pending portrait loads are BOUNDED (max 2 attempts/key) so a permanently-missing
// asset settles into a visible unavailable state instead of looping pending->retry forever.
export const portraitPending = new Set();
export const portraitAttempts = new Map();
export function getUnitPortraitSrc(typeId, eraIndex = 0, teamColor = '#2563eb') {
  const tid = String(typeId || 'villager');
  const era = Number(eraIndex) || 0;
  const color = typeof teamColor === 'string' && teamColor ? teamColor : '#2563eb';
  const cacheKey = `${tid}|${era}|${color}`;
  if (unitPortraitCache.has(cacheKey)) return unitPortraitCache.get(cacheKey);
  let dataUrl = null;
  if (typeof document !== 'undefined') {
    try { dataUrl = getFinalPortraitSprite(tid, era, color); } catch (_) { dataUrl = null; }
  }
  if (!dataUrl) unitPortraitCache.delete(cacheKey);
  else unitPortraitCache.set(cacheKey, dataUrl);
  return dataUrl;
}

export function appendIllustratedUnitIcon(parent, typeId, defName, eraIndex = 0, teamColor = '#2563eb') {
  if (!parent) return;
  const src = getUnitPortraitSrc(typeId, eraIndex, teamColor);
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = defName || String(typeId || '');
    img.className = 'campaign-unit-portrait-img';
    parent.appendChild(img);
    return;
  }
  // Not loaded yet: visible pending state (never a stale blank, SVG icon, or live model).
  const ph = document.createElement('span');
  ph.className = 'campaign-unit-portrait-pending';
  ph.textContent = '…';
  ph.title = (defName || String(typeId || '?')) + ' — loading sprite…';;
  parent.appendChild(ph);
  const tidS = String(typeId || 'villager'); const eraN = Number(eraIndex) || 0;
  const aKey = tidS + '|' + eraN + '|' + teamColor;
  const attempts = (portraitAttempts.get(aKey) || 0) + 1;
  portraitAttempts.set(aKey, attempts);
  if (attempts > 2) { ph.className = 'campaign-unit-portrait-pending'; ph.textContent = '!'; ph.title = (defName || tidS) + ' — sprite unavailable'; return; }
  // Actual scheduler (was undefined: ReferenceError on every pending selection portrait).
  // Deduped per key via portraitPending; the attempt cap above bounds retries, and the
  // callback re-enters appendIllustratedUnitIcon (which hits attempts>2 -> '!' terminal state).
  if (!portraitPending.has(aKey)) {
    portraitPending.add(aKey);
    (async () => {
      try { await preloadUnitSpritesForTypes([tidS], eraN); } catch (_) { /* settle pending below */ }
      finally {
        portraitPending.delete(aKey);
        if (!ph.isConnected) return;
        ph.remove();
        appendIllustratedUnitIcon(parent, typeId, defName, eraIndex, teamColor);
      }
    })();
  }
}
