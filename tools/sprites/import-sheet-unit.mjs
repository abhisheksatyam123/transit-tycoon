#!/usr/bin/env bun
/**
 * import-sheet-unit.mjs - Direct 2D spritesheet importer (sprite-only; no Blender / Three.js).
 *
 * Takes 5-row (FRONT/BACK/SIDE-RIGHT/DIAG-UP-RIGHT/DIAG-DOWN-RIGHT) x N-frame sprite sheets
 * on a black background (with optional left label column and optional bottom-right Gemini star
 * watermark), cleans backgrounds via exterior flood-fill, removes the watermark via symmetric
 * alpha inversion, flips right-facing rows into the engine's S/SW/W/NW/N atlas convention,
 * shelf-packs ALL animations into ONE single self-contained `atlas.png` (with embedded `iTXt`
 * metadata chunk `singularity-atlas`), writes `atlas.json` sidecar, and updates
 * `assets/sprites/index.json` (unless --no-index). For sheets without an idle animation,
 * --idle-from walk:0 uses a single standing frame from each direction.
 *
 * Usage:
 *   bun tools/sprites/import-sheet-unit.mjs \
 *     --id spearman \
 *     --dir ~/Downloads \
 *     --prefix stoneage_spearman_ \
 *     --out assets/sprites/characters/spearman \
 *     --verify tasks/2026-12-19-spearman-sprites/artifacts/spearman-verify.png
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

const KEYWORD = 'singularity-atlas';
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Sheet row order -> engine atlas direction + horizontal flip
// Game DIR_FOR_SRC: 4(S)->S, 0(N)->N, 3(SE)->SW(flip), 2(E)->W(flip), 1(NE)->NW(flip)
const ROW_MAP = [
  { label: 'FRONT',          dir: 'S',  flip: false },
  { label: 'BACK',           dir: 'N',  flip: false },
  { label: 'SIDE RIGHT',     dir: 'W',  flip: true  },
  { label: 'DIAG UP-RIGHT',  dir: 'NW', flip: true  },
  { label: 'DIAG DOWN-RIGHT',dir: 'SW', flip: true  },
];

const CLIP_META = {
  idle:   { loop: true,  fps: 6,  duration: 8 / 6 },
  walk:   { loop: true,  fps: 10, duration: 8 / 10 },
  attack: { loop: true,  fps: 10, duration: 8 / 10 },
  gather: { loop: true,  fps: 10, duration: 8 / 10 },
  hit:    { loop: false, fps: 12, duration: 8 / 12 },
  death:  { loop: false, fps: 8,  duration: 8 / 8 },
};

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeChunk(typeStr, data) {
  const type = Buffer.from(typeStr, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([type, data])), 0);
  return Buffer.concat([len, type, data, crc]);
}
function atlasRevision(pngBuf) {
  return createHash('sha256').update(pngBuf).digest('hex').slice(0, 16);
}

function embedJsonInPng(pngBuf, obj) {
  const jsonBuf = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.concat([
    Buffer.from(KEYWORD, 'latin1'),
    Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00]),
  ]);
  const z = zlib.deflateSync(jsonBuf, { level: 9 });
  const itxt = makeChunk('iTXt', Buffer.concat([header, z]));
  const parts = [PNG_SIG];
  let off = 8;
  while (off + 12 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(off);
    const type = pngBuf.toString('ascii', off + 4, off + 8);
    const full = pngBuf.subarray(off, off + 12 + len);
    off += 12 + len;
    if (type === 'IEND') parts.push(itxt);
    parts.push(full);
    if (type === 'IEND') break;
  }
  return { out: Buffer.concat(parts), jsonBytes: jsonBuf.length, zBytes: z.length };
}

function expandHome(p) {
  return p && p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
}

function parseArgs(argv) {
  const opts = {
    id: 'spearman',
    dir: path.join(os.homedir(), 'Downloads'),
    prefix: 'stoneage_spearman_',
    out: null,
    index: 'assets/sprites/index.json',
    figurePx: 64,
    framesPerRow: 8,
    verify: null,
    era: 'stone_age',
    role: null,
    noWatermark: false,
    // Optional comma-separated clip overrides: clip:dir:frame=srcClip:srcDir:srcFrame
    replace: [],
    // Optional single-clip patch into an existing atlas: --patch-clip walk=~/Downloads/foo_walking.png
    patchClips: [],
    // Optional clip(s) whose exterior additive golden/warm glow over black should convert to translucent alpha
    glowAlphaClips: new Set(),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--id') opts.id = argv[++i];
    else if (a === '--dir') opts.dir = expandHome(argv[++i]);
    else if (a === '--prefix') opts.prefix = argv[++i];
    else if (a === '--out') opts.out = expandHome(argv[++i]);
    else if (a === '--index') opts.index = expandHome(argv[++i]);
    else if (a === '--no-index') opts.index = null;
    else if (a === '--boot-pivot') opts.bootPivot = true;
    else if (a === '--idle-from') opts.idleFrom = argv[++i];
    else if (a === '--figure-px') opts.figurePx = Number(argv[++i]) || 64;
    else if (a === '--frames') opts.framesPerRow = Number(argv[++i]) || 8;
    else if (a === '--verify') opts.verify = expandHome(argv[++i]);
    else if (a === '--era') opts.era = argv[++i];
    else if (a === '--role') opts.role = argv[++i];
    else if (a === '--no-watermark') opts.noWatermark = true;
    else if (a === '--replace') opts.replace.push(argv[++i]);
    else if (a === '--patch-clip') opts.patchClips.push(argv[++i]);
    else if (a === '--glow-alpha-clip') opts.glowAlphaClips.add(argv[++i]);
  }
  if (!opts.out) opts.out = path.join('assets/sprites/characters', opts.id);
  if (!opts.role) opts.role = opts.id;
  return opts;
}

function findRuns(arr, thresh, minLen) {
  const runs = [];
  let inR = false, start = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i] > thresh;
    if (v && !inR) { start = i; inR = true; }
    else if (!v && inR) {
      if (i - start >= minLen) runs.push([start, i]);
      inR = false;
    }
  }
  if (inR && arr.length - start >= minLen) runs.push([start, arr.length]);
  return runs;
}

/**
 * Reconstruct the exact symmetric Gemini 4-point star watermark alpha mask from the bottom-right
 * corner across all loaded sheets (where pure black background pixels reveal alpha = lum/255).
 * Returns { cx, cy, half, alpha: Float32Array } or null if no watermark is detected.
 */
export function detectGeminiWatermark(sheets) {
  if (!sheets.length) return null;
  const W = sheets[0].png.width, H = sheets[0].png.height;
  // Probe typical bottom-right corner box (scaled to image size)
  const bx0 = Math.floor(W * 0.90), by0 = Math.floor(H * 0.86);
  const bx1 = Math.floor(W * 0.995), by1 = Math.floor(H * 0.985);
  const bw = bx1 - bx0, bh = by1 - by0;
  const minLum = new Float32Array(bw * bh);
  const detectLum = new Float32Array(bw * bh);

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      let mn = 255;
      let neutralCount = 0;
      for (let s = 0; s < sheets.length; s++) {
        const d = sheets[s].png.data;
        const i = ((by0 + y) * W + (bx0 + x)) * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const lum = (r + g + b) / 3;
        if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) neutralCount++;
        if (lum < mn) mn = lum;
      }
      minLum[y * bw + x] = mn;
      detectLum[y * bw + x] = neutralCount >= Math.min(sheets.length, Math.max(2, sheets.length - 2)) ? mn : 0;
    }
  }

  // Locate watermark bounding box using neutral plateau pixels (95 < lum <= 165)
  // in the bottom-right corner band so horns/feathers above or left of the star do not skew it.
  const sxMin = Math.max(0, (W - 175) - bx0), sxMax = Math.min(bw - 1, (W - 50) - bx0);
  const syMin = Math.max(0, (H - 175) - by0), syMax = Math.min(bh - 1, (H - 50) - by0);
  let x0 = bw, y0 = bh, x1 = -1, y1 = -1, hits = 0;
  for (let y = syMin; y <= syMax; y++) {
    for (let x = sxMin; x <= sxMax; x++) {
      const lv = detectLum[y * bw + x];
      if (lv > 95 && lv <= 165) {
        hits++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (hits < 700) return null;

  // Estimate exact half-pixel center using the rightmost & bottommost pure-background tips (never occluded!).
  const rx = x1, by = y1;
  let rySum = 0, ryCnt = 0;
  for (let y = Math.max(y0, by - 105); y <= by; y++) {
    const lv = detectLum[y * bw + rx];
    if (lv > 40 && lv <= 165) { rySum += y; ryCnt++; }
  }
  let cyF = ryCnt ? (rySum / ryCnt) : ((Math.max(y0, by - 96) + by) / 2);
  let bxSum = 0, bxCnt = 0;
  for (let x = Math.max(x0, rx - 105); x <= rx; x++) {
    const lv = detectLum[by * bw + x];
    if (lv > 40 && lv <= 165) { bxSum += x; bxCnt++; }
  }
  let cxF = bxCnt ? (bxSum / bxCnt) : ((Math.max(x0, rx - 96) + rx) / 2);

  // Snap canonical Gemini 96x96 watermark when tip lands at the standard 64px corner inset (W-65, H-65)
  // so single-sheet occlusion on the star body never shifts center/radius by 1-3px.
  let starR = Math.max(20, Math.round(Math.max(rx - cxF, by - cyF)));
  const tipNeutral = (gx, gy) => {
    const lx = gx - bx0, ly = gy - by0;
    if (lx < 0 || lx >= bw || ly < 0 || ly >= bh) return false;
    const lv = detectLum[ly * bw + lx];
    return lv > 95 && lv <= 145;
  };
  const canonTips =
    (tipNeutral(W - 65, H - 112) ? 1 : 0) +
    (tipNeutral(W - 112, H - 65) ? 1 : 0) +
    (tipNeutral(W - 160, H - 112) ? 1 : 0) +
    (tipNeutral(W - 112, H - 160) ? 1 : 0);
  const cIdxX = (W - 112) - bx0, cIdxY = (H - 112) - by0;
  const cLum = (cIdxX >= 0 && cIdxX < bw && cIdxY >= 0 && cIdxY < bh) ? minLum[cIdxY * bw + cIdxX] : 0;
  if (canonTips >= 2 && cLum >= 95) {
    cxF = (W - 113) - bx0;
    cyF = (H - 113) - by0;
    starR = 48;
    console.log('  [watermark] snapped to canonical 96x96 corner inset (cx=' + (W - 112) + ', cy=' + (H - 112) + ', starR=48)');
  }
  const cyLocal = Math.floor(cyF);
  const cxLocal = Math.floor(cxF);

  const half = starR + 2;
  const size = half * 2;
  const alpha = new Float32Array(size * size);
  const sampleMin = (lx, ly) => (lx >= 0 && lx < bw && ly >= 0 && ly < bh) ? (minLum[ly * bw + lx] / 255) : 0;

  // Build exact analytic 4-corner-circle Gemini sparkle mask (C=62, R=62 at starR=48, MAE=0.42px).
  // Completely immune to wide characters, capes, spears, bows, or staffs overlapping the bottom-right frame!
  const kScale = starR / 48;
  const C = 62 * kScale;
  const R = 62 * kScale;
  let platSum = 0, platCnt = 0;
  for (let dx = Math.floor(starR * 0.65); dx < starR - 2; dx++) {
    const v = sampleMin(cxLocal + 1 + dx, cyLocal);
    if (v > 0.35 && v < 0.62) { platSum += v; platCnt++; }
  }
  const plateau = platCnt ? Math.min(0.55, Math.max(0.42, platSum / platCnt)) : (128 / 255);

  for (let dy = 0; dy < half; dy++) {
    for (let dx = 0; dx < half; dx++) {
      const px = dx + 0.5, py = dy + 0.5;
      if (px > starR + 1.5 || py > starR + 1.5) continue;
      // Concave 4-corner-circle curve with 1px smooth anti-aliased edge
      const d = Math.hypot(C - px, C - py) - R;
      const tipClamp = Math.min(starR - px, starR - py);
      const edge = Math.min(d, tipClamp);
      const cov = edge <= -0.6 ? 0 : edge >= 0.6 ? 1 : (edge + 0.6) / 1.2;
      const cleanA = cov * plateau;
      alpha[(half + dy) * size + (half + dx)] = cleanA;         // BR
      alpha[(half - 1 - dy) * size + (half + dx)] = cleanA;     // TR
      alpha[(half + dy) * size + (half - 1 - dx)] = cleanA;     // BL
      alpha[(half - 1 - dy) * size + (half - 1 - dx)] = cleanA; // TL
    }
  }

  return { cx: bx0 + cxLocal + 1, cy: by0 + cyLocal + 1, half, size, alpha };
}

/**
 * Invert translucent white Gemini star watermark across every sheet in place.
 * Note: black background stays near-zero; skin/hair/spear/dark outlines are restored accurately.
 */
export function removeGeminiWatermark(png, wm) {
  if (!wm) return;
  const W = png.width, H = png.height, d = png.data;
  for (let sy = -wm.half; sy < wm.half; sy++) {
    const py = wm.cy + sy;
    if (py < 0 || py >= H) continue;
    for (let sx = -wm.half; sx < wm.half; sx++) {
      const px = wm.cx + sx;
      if (px < 0 || px >= W) continue;
      const a = wm.alpha[(wm.half + sy) * wm.size + (wm.half + sx)];
      if (a <= 0.001) continue;
      const inv = 1 / (1 - a);
      const i = (py * W + px) * 4;
      const r = (d[i] - a * 255) * inv;
      const g = (d[i + 1] - a * 255) * inv;
      const b = (d[i + 2] - a * 255) * inv;
      let rr = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
      let gg = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
      let bb = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
      // Clear faint 1px neutral-gray residual left by anti-aliasing on pure-black star edge
      if (a < 0.45) {
        const mx = Math.max(rr, gg, bb);
        const mn = Math.min(rr, gg, bb);
        if (mx <= 90 && (mx - mn) <= 10) { rr = 0; gg = 0; bb = 0; }
      }
      d[i] = rr;
      d[i + 1] = gg;
      d[i + 2] = bb;
    }
  }
}

/** Extract a cell RGBA buffer and remove black background via border flood-fill + anti-halo cleanup. */
export function extractCleanCell(png, x0, y0, x1, y1, flip, glowAlpha = false, bootPivot = false, cyanGlowAlpha = false) {
  const pad = 2;
  const cx0 = Math.max(0, x0 - pad), cy0 = Math.max(0, y0 - pad);
  const cx1 = Math.min(png.width, x1 + pad), cy1 = Math.min(png.height, y1 + pad);
  const w = cx1 - cx0, h = cy1 - cy0;
  const rgba = new Uint8Array(w * h * 4);
  const bg = new Uint8Array(w * h); // 1 = transparent background

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = flip ? (cx1 - 1 - x) : (cx0 + x);
      const sy = cy0 + y;
      const si = (sy * png.width + sx) * 4;
      const di = (y * w + x) * 4;
      rgba[di] = png.data[si];
      rgba[di + 1] = png.data[si + 1];
      rgba[di + 2] = png.data[si + 2];
      rgba[di + 3] = 255;
    }
  }

  // BFS exterior flood-fill through dark neutral background pixels
  const isBgCandidate = (p) => {
    const i = p * 4;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    // Keep colored/warm dark hair/outlines solid; strip near-black matte
    return (mx <= 24 && (mx - mn) <= 14) || (mx <= 44 && (mx - mn) <= 10);
  };

  const q = new Int32Array(w * h);
  let qh = 0, qt = 0;
  const push = (p) => {
    if (bg[p]) return;
    if (isBgCandidate(p)) { bg[p] = 1; q[qt++] = p; }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }

  while (qh < qt) {
    const p = q[qh++];
    const x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }

  // Also clear enclosed pure-black holes (e.g. gap between spear shaft & torso or legs)
  // using connected-component check so thin dark outlines (1-3px) stay 100% solid.
  const seen = new Uint8Array(w * h);
  const comp = [];
  for (let p = 0; p < w * h; p++) {
    if (bg[p] || seen[p]) continue;
    const i = p * 4;
    const mx = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (mx > 12) continue;
    comp.length = 0;
    let cq = 0;
    comp.push(p); seen[p] = 1;
    let minX = p % w, maxX = minX, minY = (p / w) | 0, maxY = minY;
    while (cq < comp.length) {
      const cp = comp[cq++];
      const cx = cp % w, cy = (cp / w) | 0;
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      const nbs = [cx > 0 ? cp - 1 : -1, cx < w - 1 ? cp + 1 : -1, cy > 0 ? cp - w : -1, cy < h - 1 ? cp + w : -1];
      for (const np of nbs) {
        if (np < 0 || bg[np] || seen[np]) continue;
        const ni = np * 4;
        if (Math.max(rgba[ni], rgba[ni + 1], rgba[ni + 2]) <= 12) {
          seen[np] = 1;
          comp.push(np);
        }
      }
    }
    // Interior pure-black pockets larger than a tiny speck and at least 4px wide/tall
    if (comp.length >= 24 && (maxX - minX) >= 4 && (maxY - minY) >= 4) {
      for (const cp of comp) bg[cp] = 1;
    }
  }

  // Apply alpha + soft 1px fringe cleanup on pixels bordering transparent bg
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      if (bg[p]) {
        rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = 0;
        continue;
      }
      const touchesBg = (x > 0 && bg[p - 1]) || (x < w - 1 && bg[p + 1]) || (y > 0 && bg[p - w]) || (y < h - 1 && bg[p + w]);
      if (touchesBg) {
        const mx = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
        const mn = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
        if (mx < 36) {
          // Soft dark matte feather so outlines stay crisp on green grass
          rgba[i + 3] = Math.round(Math.max(0, (mx - 6) / 30) * 255);
        } else if (mx < 190) {
          // Matte unpremultiply for edge pixels: observed = fg*cov + black*(1-cov) over the
          // black sheet background. Estimate fg from the first inward non-bg neighbour and
          // coverage from luminance ratio; restore fg colour at covenant alpha. Real warm
          // outlines keep their hue (cov~1 -> unchanged); bleed pixels fade out.
          let fgI = -1;
          outer: for (let r2 = 2; r2 <= 6; r2++) {
            const dirs2 = [[r2,0],[-r2,0],[0,r2],[0,-r2],[r2,r2],[-r2,-r2],[r2,-r2],[-r2,r2]];
            for (const [dx, dy] of dirs2) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
              const np = ny * w + nx;
              if (!bg[np]) { fgI = np; break outer; }
            }
          }
          if (fgI >= 0) {
            const fmx = Math.max(rgba[fgI*4], rgba[fgI*4+1], rgba[fgI*4+2]);
            if (fmx > mx + 8) {
              const cov = Math.max(0, Math.min(1, mx / Math.max(1, fmx)));
              if (cov < 0.45) { rgba[i] = rgba[i+1] = rgba[i+2] = rgba[i+3] = 0; bg[p] = 1; }
              else {
                rgba[i] = rgba[fgI*4]; rgba[i+1] = rgba[fgI*4+1]; rgba[i+2] = rgba[fgI*4+2];
                rgba[i+3] = Math.round(cov * 255);
              }
            }
          }
        }
      }
    }
  }

  // Remove tiny disconnected dark crumbs (matte shards) anywhere in the cell.
  {
    const seen2 = new Uint8Array(w * h); const comp2 = [];
    for (let p0 = 0; p0 < w * h; p0++) {
      if (bg[p0] || seen2[p0] || rgba[p0*4+3] === 0) continue;
      comp2.length = 0; let cq2 = 0; comp2.push(p0); seen2[p0] = 1; let sm = 0;
      while (cq2 < comp2.length) {
        const cp = comp2[cq2++]; const cx = cp % w, cy = (cp / w) | 0;
        sm += Math.max(rgba[cp*4], rgba[cp*4+1], rgba[cp*4+2]);
        const nbs = [cx > 0 ? cp - 1 : -1, cx < w - 1 ? cp + 1 : -1, cy > 0 ? cp - w : -1, cy < h - 1 ? cp + w : -1];
        for (const np of nbs) { if (np >= 0 && !bg[np] && !seen2[np] && rgba[np*4+3] > 0) { seen2[np] = 1; comp2.push(np); } }
      }
      if (comp2.length <= 8 && sm / Math.max(1, comp2.length) < 80) {
        for (const cp of comp2) { rgba[cp*4] = rgba[cp*4+1] = rgba[cp*4+2] = rgba[cp*4+3] = 0; bg[cp] = 1; }
      }
    }
  }

  // Compute tight alpha bbox
    // Optional: convert exterior additive warm-gold spellcast glow over black into luminous translucent alpha
  // so glowing orbs/auras do not leave a muddy dark-brown ring against grass/meadow backgrounds.
  if (glowAlpha) {
    const isGlowHaze = (i) => {
      if (rgba[i + 3] === 0) return false;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mx > 150 && (mx - mn) < 42) return false; // bright near-grey blade/metal highlight: never haze
      if (mx <= 48 && (mx - mn) <= 20) return true;
      if (mx <= 185 && r >= g && g >= b && g >= r * 0.78 && (r - b) >= 8) return true;
      if (mx <= 220 && r >= g && g >= b && g >= r * 0.85 && (r - b) >= 12) return true;
      return false;
    };
    const gv = new Uint8Array(w * h);
    const gm = new Uint8Array(w * h);
    const gq = new Int32Array(w * h);
    let gqh = 0, gqt = 0;
    for (let p = 0; p < w * h; p++) {
      if (bg[p] || rgba[p * 4 + 3] === 0) { gv[p] = 1; gq[gqt++] = p; }
    }
    while (gqh < gqt) {
      const p = gq[gqh++];
      const x = p % w, y = (p / w) | 0;
      const nbs = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const np of nbs) {
        if (np < 0 || gv[np]) continue;
        if (isGlowHaze(np * 4)) {
          gv[np] = 1;
          gm[np] = 1;
          gq[gqt++] = np;
        }
      }
    }
    for (let p = 0; p < w * h; p++) {
      if (!gm[p]) continue;
      const i = p * 4;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const mx = Math.max(r, g, b);
      if (mx <= 42) {
        rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0;
        bg[p] = 1;
        continue;
      }
      const a = Math.min(1, Math.max(0, (mx - 36) / 170));
      const inv = 1 / Math.max(0.25, a);
      rgba[i] = Math.min(255, Math.round(r * inv));
      rgba[i + 1] = Math.min(255, Math.round(g * inv));
      rgba[i + 2] = Math.min(255, Math.round(b * inv));
      rgba[i + 3] = Math.round(a * rgba[i + 3]);
    }
  }


  // Optional: convert exterior additive cyan/blue spell glow over black into luminous translucent alpha.
  // New Chieftain art has cyan staff flames, beams, auras and slam shockwaves painted over pure black;
  // without this those pixels stay opaque dark-blue haze around the figure.
  if (cyanGlowAlpha) {
    const isCyanHaze = (i) => {
      if (rgba[i + 3] === 0) return false;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      if (b < 12) return false;
      return b > r + 6 && b >= g * 0.5 && g >= r * 0.5;
    };
    const cv = new Uint8Array(w * h);
    const cm = new Uint8Array(w * h); // 1 = cyan/blue glow pixel, 2 = enclosed dark background/glow core
    const cstate = new Uint8Array(w * h); // 1 = exterior seed, 2 = reached through glow
    const cq = new Int32Array(w * h);
    let cqh = 0, cqt = 0;
    for (let p = 0; p < w * h; p++) {
      if (bg[p] || rgba[p * 4 + 3] === 0) { cv[p] = 1; cstate[p] = 1; cq[cqt++] = p; }
    }
    while (cqh < cqt) {
      const p = cq[cqh++];
      const x = p % w, y = (p / w) | 0;
      const stt = cstate[p];
      const nbs = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const np of nbs) {
        if (np < 0 || cv[np]) continue;
        const i = np * 4;
        if (isCyanHaze(i)) { cv[np] = 1; cm[np] = 1; cstate[np] = 2; cq[cqt++] = np; continue; }
        if (stt === 2) {
          const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          // Dark background/glow core enclosed inside an aura ring or beam: only accept near-black
          // or bluish-dark pixels so warm dark character outlines inside the ring are preserved.
          const darkBlue = b > r + 4 && mx <= 48;
          const nearBlack = mx <= 22;
          if (darkBlue || nearBlack) { cv[np] = 1; cm[np] = 2; cstate[np] = 2; cq[cqt++] = np; }
        }
      }
    }
    for (let p = 0; p < w * h; p++) {
      if (!cm[p]) continue;
      const i = p * 4;
      if (cm[p] === 2) { rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0; bg[p] = 1; continue; }
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const mx = Math.max(r, g, b);
      if (mx <= 32) { rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0; bg[p] = 1; continue; }
      const a = Math.min(1, Math.max(0, (mx - 32) / 170));
      const inv = 1 / Math.max(0.25, a);
      rgba[i] = Math.min(255, Math.round(r * inv));
      rgba[i + 1] = Math.min(255, Math.round(g * inv));
      rgba[i + 2] = Math.min(255, Math.round(b * inv));
      rgba[i + 3] = Math.round(a * rgba[i + 3]);
    }
  }

  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 20) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  if (bx1 < bx0) return { w: 1, h: 1, rgba: new Uint8Array(4), x0: 0, y0: 0, bw: 0, bh: 0, feetX: 0, feetY: 0 };

  // Compute feet centre X from the bottom 12% of opaque pixels (much steadier than spear-skewed bbox center!)
  const footTop = by1 - Math.max(2, Math.floor((by1 - by0) * 0.12));
  let fxSum = 0, fxCnt = 0, bootSum = 0, bootCnt = 0;
  for (let y = footTop; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const i = (y * w + x) * 4;
      if (rgba[i + 3] <= 128) continue;
      fxSum += x; fxCnt++;
      // --boot-pivot: isolate brown boots from gray rocks, axes and green shrubs at ground level.
      if (bootPivot && rgba[i] > 48 && rgba[i] > rgba[i + 1] * 1.22 && rgba[i + 1] > rgba[i + 2] * 1.12) {
        bootSum += x; bootCnt++;
      }
    }
  }
  const feetX = bootCnt > 20 ? bootSum / bootCnt : fxCnt ? fxSum / fxCnt : (bx0 + bx1) / 2;
  return { w, h, rgba, bx0, by0, bx1, by1, bw: bx1 - bx0 + 1, bh: by1 - by0 + 1, feetX, feetY: by1 };
}

/** Opt-in black-matte despill for edge band only (Spearman/Shaman). Replaces/drops dark neutral
 * fringe pixels that touch transparency (or are semi-transparent) when a much brighter opaque
 * neighbour sits within 2px inward. Interior dark features, saturated glow and coloured dark
 * pixels (staff/spear/antlers) are untouched: they either lack a brighter neighbour or are saturated. */
export function despillDarkEdge(rgba, w, h) {
  let changed = 0;
  const src = rgba.slice();
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const i=(y*w+x)*4, a=src[i+3]; if(!a) continue;
    const mx=Math.max(src[i],src[i+1],src[i+2]), mn=Math.min(src[i],src[i+1],src[i+2]);
    if (mx>=64 || mx-mn>=28) continue; // coloured / not near-black: glow, wood, skin shadow
    let touches=false, best=-1, bestMx=mx;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const nx=x+dx,ny=y+dy; if(nx<0||ny<0||nx>=w||ny>=h||src[(ny*w+nx)*4+3]===0) touches=true; }
    if (!touches && a>=200) continue;
    outer: for(let r2=1;r2<=2;r2++) for(const [dx,dy] of [[r2,0],[-r2,0],[0,r2],[0,-r2],[r2,r2],[-r2,-r2],[r2,-r2],[-r2,r2]]) {
      const nx=x+dx,ny=y+dy; if(nx<0||ny<0||nx>=w||ny>=h) continue; const np=ny*w+nx;
      if(src[np*4+3]<200) continue; const nmx=Math.max(src[np*4],src[np*4+1],src[np*4+2]);
      if(nmx>bestMx){bestMx=nmx;best=np; if(nmx>=mx+50) break outer;}
    }
    if (best<0 || bestMx < mx+50) continue;
    changed++;
    // Recolor to interior neighbour keeping original alpha: preserves AA coverage/shape, no hard cutoff.
    rgba[i]=src[best*4]; rgba[i+1]=src[best*4+1]; rgba[i+2]=src[best*4+2]; if(a>=200) rgba[i+3]=255;
  }
  return changed;
}

/** Opt-in residue prune: clear small disconnected dark-neutral components (matte shards,
 * baseline specks, cut glow fragments). Saturated glow sparkles and larger art are kept. */
export function pruneDarkResidue(rgba, w, h, maxComp = 14) {
  const seen = new Uint8Array(w * h); let cleared = 0;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || rgba[s * 4 + 3] <= 20) continue;
    const comp = []; let q = 0; comp.push(s); seen[s] = 1; let sumMx = 0, sumSat = 0;
    while (q < comp.length) { const cp = comp[q++], i = cp * 4;
      const mx = Math.max(rgba[i], rgba[i+1], rgba[i+2]), mn = Math.min(rgba[i], rgba[i+1], rgba[i+2]);
      sumMx += mx; sumSat += mx - mn;
      const x = cp % w, y = (cp / w) | 0;
      for (const np of [x > 0 ? cp - 1 : -1, x < w - 1 ? cp + 1 : -1, y > 0 ? cp - w : -1, y < h - 1 ? cp + w : -1])
        if (np >= 0 && !seen[np] && rgba[np * 4 + 3] > 20) { seen[np] = 1; comp.push(np); }
    }
    if (comp.length <= maxComp && (sumMx / comp.length < 75 || sumSat / comp.length >= 12) && sumSat / comp.length < 45) {
      for (const cp of comp) { rgba[cp*4] = rgba[cp*4+1] = rgba[cp*4+2] = rgba[cp*4+3] = 0; cleared++; }
    }
  }
  return cleared;
}

/** Opt-in: remove isolated components that touch the cell border (neighbour-frame leakage,
 * baseline streaks, slivers) while keeping the largest (main sprite+glow) component intact.
 * Also removes thin wide streaks (h<=3, w>=12) anywhere when disconnected from main. */
export function pruneEdgeComponents(rgba, w, h) {
  const seen = new Uint8Array(w * h); const comps = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || rgba[s * 4 + 3] <= 20) continue;
    const comp = []; let q = 0; comp.push(s); seen[s] = 1;
    let minX=w,maxX=-1,minY=h,maxY=-1,touch=false;
    while (q < comp.length) { const cp = comp[q++], x = cp % w, y = (cp / w) | 0;
      if(x<minX)minX=x; if(x>maxX)maxX=x; if(y<minY)minY=y; if(y>maxY)maxY=y;
      if(x===0||y===0||x===w-1||y===h-1) touch=true;
      for (const np of [x>0?cp-1:-1, x<w-1?cp+1:-1, y>0?cp-w:-1, y<h-1?cp+w:-1])
        if (np>=0 && !seen[np] && rgba[np*4+3] > 20) { seen[np]=1; comp.push(np); } }
    comps.push({comp,minX,maxX,minY,maxY,touch});
  }
  if (!comps.length) return 0;
  comps.sort((a,b)=>b.comp.length-a.comp.length);
  const mainLen = comps[0].comp.length; let cleared = 0;
  for (let i = 1; i < comps.length; i++) { const c = comps[i];
    const bw = c.maxX-c.minX+1, bh = c.maxY-c.minY+1;
    const streak = bh <= 3 && bw >= 12;
    if ((c.touch && c.comp.length <= Math.max(160, mainLen*0.08)) || (streak && c.comp.length <= mainLen*0.08)) {
      for (const cp of c.comp) { rgba[cp*4]=rgba[cp*4+1]=rgba[cp*4+2]=rgba[cp*4+3]=0; cleared++; }
    }
  }
  return cleared;
}

/** Downscale cropped character region with premultiplied bilinear area averaging (crisp, zero dark fringes). */
export function resizePreMult(cell, scale) {
  const sw = cell.bw, sh = cell.bh;
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const out = new Uint8Array(dw * dh * 4);
  const inv = 1 / scale;

  for (let dy = 0; dy < dh; dy++) {
    const sy0 = cell.by0 + dy * inv;
    const sy1 = Math.min(cell.by1 + 1, cell.by0 + (dy + 1) * inv);
    const iy0 = Math.floor(sy0), iy1 = Math.min(cell.by1, Math.floor(sy1));
    for (let dx = 0; dx < dw; dx++) {
      const sx0 = cell.bx0 + dx * inv;
      const sx1 = Math.min(cell.bx1 + 1, cell.bx0 + (dx + 1) * inv);
      const ix0 = Math.floor(sx0), ix1 = Math.min(cell.bx1, Math.floor(sx1));
      let sr = 0, sg = 0, sb = 0, sa = 0, swSum = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy1, sy + 1) - Math.max(sy0, sy);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx1, sx + 1) - Math.max(sx0, sx);
          if (wx <= 0) continue;
          const wt = wx * wy;
          const si = (sy * cell.w + sx) * 4;
          const a = cell.rgba[si + 3] / 255;
          sr += cell.rgba[si] * a * wt;
          sg += cell.rgba[si + 1] * a * wt;
          sb += cell.rgba[si + 2] * a * wt;
          sa += a * wt;
          swSum += wt;
        }
      }
      const di = (dy * dw + dx) * 4;
      if (swSum > 0 && sa > 1e-4) {
        const avgA = sa / swSum;
        out[di] = Math.round(Math.min(255, sr / sa));
        out[di + 1] = Math.round(Math.min(255, sg / sa));
        out[di + 2] = Math.round(Math.min(255, sb / sa));
        out[di + 3] = Math.round(Math.min(255, avgA * 255));
      }
    }
  }
  return { w: dw, h: dh, rgba: out };
}

/** Simple shelf packer into smallest power-of-2 width texture. */
function shelfPack(items, pad = 2) {
  const sorted = [...items].sort((a, b) => b.h - a.h || b.w - a.w);
  for (const W of [512, 1024, 2048]) {
    let x = pad, y = pad, shelfH = 0;
    let ok = true;
    const placed = new Map();
    for (const it of sorted) {
      if (it.w + pad * 2 > W) { ok = false; break; }
      if (x + it.w + pad > W) { x = pad; y += shelfH + pad; shelfH = 0; }
      placed.set(it, { x, y });
      x += it.w + pad;
      if (it.h > shelfH) shelfH = it.h;
    }
    const H = y + shelfH + pad;
    if (ok && H <= 2048) return { W, H, placed };
  }
  throw new Error('Atlas exceeds 2048x2048');
}

function extractFramesFromSheet(sheet, opts) {
  const { clip, png } = sheet;
  const { width: W, height: H, data: d } = png;
  const rowProj = new Uint32Array(H);
  for (let y = 0; y < H; y++) {
    let c = 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 20) c++;
    }
    rowProj[y] = c;
  }
  const rows = findRuns(rowProj, 25, 40);
  if (rows.length !== 5) throw new Error(clip + ': expected 5 rows, found ' + rows.length);

  // Find label/sprite vertical gap using full-height col projection on left 20%
  const leftW = Math.floor(W * 0.2);
  const colProj = new Uint32Array(W);
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 20) c++;
    }
    colProj[x] = c;
  }
  const labelRuns = findRuns(colProj.subarray(0, leftW), 15, 25);
  const spriteStartX = labelRuns.length ? labelRuns[0][1] + 10 : Math.floor(W * 0.10);

  const out = [];
  for (let r = 0; r < 5; r++) {
    const [ry0, ry1] = rows[r];
    const rCol = new Uint32Array(W - spriteStartX);
    for (let x = spriteStartX; x < W; x++) {
      let c = 0;
      for (let y = ry0; y < ry1; y++) {
        const i = (y * W + x) * 4;
        if (Math.max(d[i], d[i + 1], d[i + 2]) > 20) c++;
      }
      rCol[x - spriteStartX] = c;
    }
    const fRuns = findRuns(rCol, 2, 18);
    // Split merged runs at minimum density valley
    while (fRuns.length < opts.framesPerRow && fRuns.length > 0) {
      let bestIdx = 0;
      let bestW = -1;
      for (let k = 0; k < fRuns.length; k++) {
        const w = fRuns[k][1] - fRuns[k][0];
        if (w > bestW) { bestW = w; bestIdx = k; }
      }
      const [a, b] = fRuns[bestIdx];
      const lo = Math.floor(a + (b - a) * 0.35);
      const hi = Math.floor(a + (b - a) * 0.65);
      let minC = Infinity, splitAt = Math.floor((a + b) / 2);
      for (let x = lo; x <= hi; x++) {
        if (rCol[x] < minC) { minC = rCol[x]; splitAt = x; }
      }
      if (splitAt <= a + 10 || splitAt >= b - 10) break;
      console.log('  [' + clip + ' row ' + r + '] split merged run ' + (b - a) + 'px at valley x=' + (spriteStartX + splitAt) + ' (density=' + minC + ')');
      fRuns.splice(bestIdx, 1, [a, splitAt], [splitAt + 1, b]);
    }
    // Merge closest adjacent split runs (detached projectiles / dust puffs)
    while (fRuns.length > opts.framesPerRow) {
      let bestIdx = -1;
      let minGap = Infinity;
      for (let k = 0; k < fRuns.length - 1; k++) {
        const gap = fRuns[k + 1][0] - fRuns[k][1];
        if (gap < minGap) { minGap = gap; bestIdx = k; }
      }
      if (bestIdx < 0 || minGap > 60) break;
      const [a0, a1] = fRuns[bestIdx];
      const [b0, b1] = fRuns[bestIdx + 1];
      console.log('  [' + clip + ' row ' + r + '] merged split runs [' + (spriteStartX + a0) + ',' + (spriteStartX + a1) + '] + [' + (spriteStartX + b0) + ',' + (spriteStartX + b1) + '] (gap=' + minGap + 'px)');
      fRuns.splice(bestIdx, 2, [a0, b1]);
    }
    if (fRuns.length !== opts.framesPerRow) {
      throw new Error(clip + ' row ' + r + ': expected ' + opts.framesPerRow + ' frames, found ' + fRuns.length + ' (' + JSON.stringify(fRuns) + ')');
    }
    const { dir, flip } = ROW_MAP[r];
    for (let f = 0; f < fRuns.length; f++) {
      const fx0 = spriteStartX + fRuns[f][0];
      const fx1 = spriteStartX + fRuns[f][1];
      const cell = extractCleanCell(png, fx0, ry0, fx1, ry1, flip, opts.glowAlphaClips.has(clip), opts.bootPivot && clip === 'attack');
      out.push({ clip, dir, frame: f, cell });
    }
  }
  return out;
}

function medianNum(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

export function packAndWrite(scaledItems, clipOrder, clipMetaMap, opts, metaOverrides) {
  const pack = shelfPack(scaledItems, 2);
  const atlas = new PNG({ width: pack.W, height: pack.H });
  const maxLeft = Math.max(...scaledItems.map(it => it.localFootX));
  const maxRight = Math.max(...scaledItems.map(it => it.w - it.localFootX));
  const halfW = Math.ceil(Math.max(maxLeft, maxRight) + 3);
  const cellW = halfW * 2;
  const cellH = Math.ceil(Math.max(...scaledItems.map(it => it.h)) + 16);
  const pivotX = halfW;
  const pivotY = cellH - 8;

  const framesOut = [];
  for (const it of scaledItems) {
    const pos = pack.placed.get(it);
    for (let y = 0; y < it.h; y++) {
      for (let x = 0; x < it.w; x++) {
        const si = (y * it.w + x) * 4;
        const di = ((pos.y + y) * pack.W + (pos.x + x)) * 4;
        atlas.data[di] = it.rgba[si];
        atlas.data[di + 1] = it.rgba[si + 1];
        atlas.data[di + 2] = it.rgba[si + 2];
        atlas.data[di + 3] = it.rgba[si + 3];
      }
    }
    const offsetX = Math.round((pivotX - it.localFootX) * 100) / 100;
    const offsetY = Math.round((pivotY - it.localFootY) * 100) / 100;
    framesOut.push({
      clip: it.clip,
      dir: it.dir,
      frame: it.frame,
      x: pos.x,
      y: pos.y,
      w: it.w,
      h: it.h,
      offsetX,
      offsetY,
      pivot: { x: pivotX, y: pivotY },
    });
  }

  const clipsOut = {};
  const clipsIndex = {};
  for (const c of clipOrder) {
    const m = clipMetaMap[c];
    if (!m) continue;
    clipsOut[c] = m;
    clipsIndex[c] = m.frames;
  }

  const meta = {
    schema: 'compact-atlas/1',
    kind: 'character',
    source: 'sheet-direct',
    style: 'pixel-2d',
    id: metaOverrides.id,
    cell: { w: cellW, h: cellH },
    pxPerUnit: metaOverrides.pxPerUnit,
    figurePx: metaOverrides.figurePx,
    role: metaOverrides.role,
    image: 'atlas.png',
    mask: null,
    size: { w: pack.W, h: pack.H },
    pivot: { x: pivotX, y: pivotY },
    dirs: ['S', 'SW', 'W', 'NW', 'N'],
    mirror: { SE: 'flip(SW)', E: 'flip(W)', NE: 'flip(NW)' },
    clips: clipsOut,
    frames: framesOut,
  };

  fs.mkdirSync(opts.out, { recursive: true });
  const rawPng = PNG.sync.write(atlas);
  const { out: finalPng, jsonBytes, zBytes } = embedJsonInPng(rawPng, meta);
  const atlasPngPath = path.join(opts.out, 'atlas.png');
  const atlasJsonPath = path.join(opts.out, 'atlas.json');
  fs.writeFileSync(atlasPngPath, finalPng);
  fs.writeFileSync(atlasJsonPath, JSON.stringify(meta, null, 1) + '\n');

  if (opts.index && fs.existsSync(opts.index)) {
    const idx = JSON.parse(fs.readFileSync(opts.index, 'utf8'));
    const entryKey = 'characters/' + metaOverrides.id;
    idx.schema = 'sprite-atlases/1';
    idx.entries = idx.entries || {};
    idx.entries[entryKey] = {
      category: 'characters',
      dir: entryKey + '/',
      era: opts.era,
      kind: 'anim',
      clips: clipsIndex,
      dirs: ['S', 'SW', 'W', 'NW', 'N'],
      bytes: finalPng.length,
      hasMask: false,
      atlasRevision: atlasRevision(finalPng),
      role: metaOverrides.role,
      cell: { w: cellW, h: cellH },
      pivot: { x: pivotX, y: pivotY },
      pxPerUnit: metaOverrides.pxPerUnit,
      figurePx: metaOverrides.figurePx,
      gear: 'embedded',
      source: 'sheet-direct',
    };
    idx.units = idx.units || {};
    if (idx.units[metaOverrides.id] || metaOverrides.role === metaOverrides.id) {
      idx.units[metaOverrides.id] = { entries: [entryKey] };
    }
    fs.writeFileSync(opts.index, JSON.stringify(idx, null, 1) + '\n');
    console.log('Updated ' + opts.index + ' -> ' + entryKey);
  }

  console.log(
    'Wrote ' + atlasPngPath + ' (' + pack.W + 'x' + pack.H + ', ' + (finalPng.length / 1024).toFixed(1) + ' KiB, '
    + framesOut.length + ' frames, cell ' + cellW + 'x' + cellH + ', embedded iTXt ' + (zBytes / 1024).toFixed(1) + ' KiB from ' + (jsonBytes / 1024).toFixed(1) + ' KiB JSON)'
  );

  if (opts.verify) {
    const cols = opts.framesPerRow;
    const rows = clipOrder.length * 5;
    const cw = Math.max(84, cellW + 8), ch = Math.max(80, cellH + 8);
    const v = new PNG({ width: cols * cw, height: rows * ch });
    for (let y = 0; y < v.height; y++) {
      for (let x = 0; x < v.width; x++) {
        const i = (y * v.width + x) * 4;
        const even = ((Math.floor(x / 20) + Math.floor(y / 20)) & 1) === 0;
        v.data[i] = even ? 119 : 110;
        v.data[i + 1] = even ? 152 : 143;
        v.data[i + 2] = even ? 65 : 60;
        v.data[i + 3] = 255;
      }
    }
    const rowIndex = new Map();
    let ri = 0;
    for (const c of clipOrder) for (const rm of ROW_MAP) rowIndex.set(c + '|' + rm.dir, ri++);
    for (const f of framesOut) {
      const r = rowIndex.get(f.clip + '|' + f.dir);
      if (r === undefined) continue;
      const ox = f.frame * cw + Math.round((cw - cellW) / 2 + f.offsetX);
      const oy = r * ch + Math.round((ch - cellH) / 2 + f.offsetY);
      for (let y = 0; y < f.h; y++) {
        for (let x = 0; x < f.w; x++) {
          const si = ((f.y + y) * pack.W + (f.x + x)) * 4;
          const a = atlas.data[si + 3] / 255;
          if (a <= 0) continue;
          const dx = ox + x, dy = oy + y;
          if (dx < 0 || dy < 0 || dx >= v.width || dy >= v.height) continue;
          const di = (dy * v.width + dx) * 4;
          v.data[di] = Math.round(v.data[di] * (1 - a) + atlas.data[si] * a);
          v.data[di + 1] = Math.round(v.data[di + 1] * (1 - a) + atlas.data[si + 1] * a);
          v.data[di + 2] = Math.round(v.data[di + 2] * (1 - a) + atlas.data[si + 2] * a);
        }
      }
    }
    fs.mkdirSync(path.dirname(opts.verify), { recursive: true });
    fs.writeFileSync(opts.verify, PNG.sync.write(v));
    console.log('Wrote verification sheet: ' + opts.verify);
  }
}

function replaceFrames(rawByKey, replacements) {
  for (const spec of replacements) {
    const [dstKey, srcKey] = spec.split('=');
    const dst = rawByKey.get(dstKey), src = rawByKey.get(srcKey);
    if (!dst || !src) throw new Error('Invalid --replace ' + spec);
    dst.cell = src.cell;
    console.log('Replaced frame ' + dstKey + ' <- ' + srcKey);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const clipOrder = Object.keys(CLIP_META);

  // Mode A: Patch one or more clips inside an existing sheet-direct atlas.png/atlas.json
  if (opts.patchClips.length > 0) {
    const oldMetaPath = path.join(opts.out, 'atlas.json');
    const oldPngPath = path.join(opts.out, 'atlas.png');
    if (!fs.existsSync(oldMetaPath) || !fs.existsSync(oldPngPath)) {
      throw new Error('--patch-clip requires existing atlas.json and atlas.png in ' + opts.out);
    }
    const oldMeta = JSON.parse(fs.readFileSync(oldMetaPath, 'utf8'));
    const oldPng = PNG.sync.read(fs.readFileSync(oldPngPath));
    const oldPivotX = oldMeta.pivot.x;
    const oldPivotY = oldMeta.pivot.y;

    const patchSheets = [];
    const patchSet = new Set();
    for (const spec of opts.patchClips) {
      const eq = spec.indexOf('=');
      if (eq < 1) throw new Error('Invalid --patch-clip spec: ' + spec + ' (expected clip=path)');
      const clip = spec.slice(0, eq);
      const file = expandHome(spec.slice(eq + 1));
      if (!fs.existsSync(file)) throw new Error('Patch sheet not found: ' + file);
      const png = PNG.sync.read(fs.readFileSync(file));
      patchSheets.push({ clip, file, png });
      patchSet.add(clip);
    }
    console.log('Patching ' + opts.id + ' clip(s): ' + patchSheets.map(s => s.clip).join(', '));

    if (!opts.noWatermark) {
      const wm = detectGeminiWatermark(patchSheets);
      if (wm) {
        console.log('Detected Gemini watermark at (' + wm.cx + ', ' + wm.cy + '), half=' + wm.half + ' — inverting alpha');
        for (const s of patchSheets) removeGeminiWatermark(s.png, wm);
      }
    }

    const scaledItems = [];
    // Keep existing unpatched frames pixel-exact
    for (const f of oldMeta.frames) {
      if (patchSet.has(f.clip)) continue;
      const rgba = Buffer.alloc(f.w * f.h * 4);
      for (let y = 0; y < f.h; y++) {
        for (let x = 0; x < f.w; x++) {
          const si = ((f.y + y) * oldPng.width + (f.x + x)) * 4;
          const di = (y * f.w + x) * 4;
          rgba[di] = oldPng.data[si];
          rgba[di + 1] = oldPng.data[si + 1];
          rgba[di + 2] = oldPng.data[si + 2];
          rgba[di + 3] = oldPng.data[si + 3];
        }
      }
      scaledItems.push({
        clip: f.clip,
        dir: f.dir,
        frame: f.frame,
        w: f.w,
        h: f.h,
        rgba,
        localFootX: oldPivotX - f.offsetX,
        localFootY: oldPivotY - f.offsetY,
      });
    }

    const clipMetaMap = { ...oldMeta.clips };
    const rawByKey = new Map();
    for (const s of patchSheets) {
      s.rawFrames = extractFramesFromSheet(s, opts);
      for (const f of s.rawFrames) rawByKey.set(f.clip + '|' + f.dir + '|' + f.frame, f);
    }
    replaceFrames(rawByKey, opts.replace);
    for (const s of patchSheets) {
      const rawFrames = s.rawFrames;
      // Match patched clip S-row median height to existing clip S-row median height (fallback: oldMeta.figurePx)
      const oldClipSH = oldMeta.frames.filter(f => f.clip === s.clip && f.dir === 'S').map(f => f.h);
      const targetH = oldClipSH.length && s.clip !== 'gather' ? medianNum(oldClipSH) : oldMeta.figurePx;
      const rawSH = rawFrames.filter(rf => rf.dir === 'S').map(rf => rf.cell.bh);
      // A new gathering cycle starts upright and then kneels; scaling by its median would enlarge the character.
      const sourceH = s.clip === 'gather' ? rawSH[0] : medianNum(rawSH);
      const scale = targetH / sourceH;
      console.log('  [' + s.clip + '] reference S h=' + sourceH + 'px -> target h=' + targetH + 'px (scale=' + scale.toFixed(4) + ')');

      for (const rf of rawFrames) {
        const rs = resizePreMult(rf.cell, scale);
        const isDeath = rf.clip === 'death';
        const localFootX = isDeath ? rs.w * 0.5 : (rf.cell.feetX - rf.cell.bx0) * scale;
        const localFootY = rs.h;
        scaledItems.push({ ...rf, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY });
      }
      const m = CLIP_META[s.clip] || { loop: true, fps: 10, duration: opts.framesPerRow / 10 };
      clipMetaMap[s.clip] = { frames: opts.framesPerRow, loop: m.loop, duration: +m.duration.toFixed(4), fps: m.fps };
    }

    const order = clipOrder.filter(c => clipMetaMap[c]);
    packAndWrite(scaledItems, order, clipMetaMap, opts, {
      id: oldMeta.id || opts.id,
      role: oldMeta.role || opts.role,
      pxPerUnit: oldMeta.pxPerUnit || opts.figurePx,
      figurePx: oldMeta.figurePx || opts.figurePx,
    });
    return;
  }

  // Mode B: Full multi-clip import from --dir / --prefix
  const sheets = [];
  for (const clip of clipOrder) {
    let file = path.join(opts.dir, opts.prefix + clip + '.png');
    if (!fs.existsSync(file) && clip === 'walk') {
      const alt = path.join(opts.dir, opts.prefix + 'walking.png');
      if (fs.existsSync(alt)) file = alt;
    }
    if (!fs.existsSync(file)) continue;
    const png = PNG.sync.read(fs.readFileSync(file));
    sheets.push({ clip, file, png });
  }
  if (!sheets.length) throw new Error('No sprite sheets found for prefix ' + opts.prefix + ' in ' + opts.dir);

  console.log('Loaded ' + sheets.length + ' sheets for ' + opts.id + ': ' + sheets.map(s => s.clip).join(', '));

  if (!opts.noWatermark) {
    const wm = detectGeminiWatermark(sheets);
    if (wm) {
      console.log('Detected Gemini watermark at (' + wm.cx + ', ' + wm.cy + '), half=' + wm.half + ' — inverting alpha');
      for (const s of sheets) removeGeminiWatermark(s.png, wm);
    }
  }

  const rawFrames = [];
  const rawByKey = new Map();
  for (const sheet of sheets) {
    for (const rec of extractFramesFromSheet(sheet, opts)) {
      rawFrames.push(rec);
      rawByKey.set(rec.clip + '|' + rec.dir + '|' + rec.frame, rec);
    }
  }

  replaceFrames(rawByKey, opts.replace);

  if (opts.idleFrom && !rawByKey.has('idle|S|0')) {
    const [clip, frame] = opts.idleFrom.split(':');
    for (const { dir } of ROW_MAP) {
      const src = rawByKey.get(clip + '|' + dir + '|' + frame);
      if (!src) throw new Error('Invalid --idle-from ' + opts.idleFrom);
      const idle = { ...src, clip: 'idle', frame: 0 };
      rawFrames.push(idle);
      rawByKey.set('idle|' + dir + '|0', idle);
    }
    sheets.unshift({ clip: 'idle', frames: 1 });
  }
  const idleS0 = rawByKey.get('idle|S|0');
  if (!idleS0) throw new Error('Missing idle|S|0');
  const scale = opts.figurePx / idleS0.cell.bh;
  console.log('Standing idle|S|0 height=' + idleS0.cell.bh + 'px -> scale=' + scale.toFixed(4) + ' (figurePx=' + opts.figurePx + ')');

  const scaledItems = rawFrames.map((rf) => {
    const rs = resizePreMult(rf.cell, scale);
    const isDeath = rf.clip === 'death';
    const localFootX = isDeath ? rs.w * 0.5 : (rf.cell.feetX - rf.cell.bx0) * scale;
    const localFootY = rs.h;
    return { ...rf, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY };
  });

  const clipMetaMap = {};
  for (const s of sheets) {
    const m = CLIP_META[s.clip] || { loop: true, fps: 10, duration: opts.framesPerRow / 10 };
    const frames = s.frames ?? opts.framesPerRow;
    clipMetaMap[s.clip] = { frames, loop: m.loop, duration: +(frames / m.fps).toFixed(4), fps: m.fps };
  }

  packAndWrite(scaledItems, sheets.map(s => s.clip), clipMetaMap, opts, {
    id: opts.id,
    role: opts.role,
    pxPerUnit: opts.figurePx,
    figurePx: opts.figurePx,
  });
}

const isDirectRun = typeof import.meta.main === 'boolean'
  ? import.meta.main
  : !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) main();
