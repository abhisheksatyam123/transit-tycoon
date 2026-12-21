#!/usr/bin/env bun
/**
 * import-chieftain.mjs — reproducible importer for the updated Stone Age Chieftain sprite sheets.
 *
 * Why this exists (instead of the generic import-sheet-unit.mjs CLI):
 *   - The updated Chieftain was downloaded as 7 Gemini sheets with opaque black backgrounds and
 *     arbitrary filenames in ~/Downloads (originals are read-only). They have 5 labelled direction
 *     rows x 8 frames, but staffs/auras bridge the rows and labels extend into the first cell, so the
 *     generic row/column projection fails.
 *   - It includes three new ability clips (rally, command, ground_slam) and has no WALK sheet.
 *   - Cyan spell glow (flames, beams, auras, shockwaves) needs alpha extraction from additive blue
 *     pixels over black, not just the warm-gold glow mode used for earlier sheets.
 *
 * Source mapping (files are read from ~/Downloads, never modified):
 *   idle        Gemini_Generated_Image_23ac730fd629f6c1(3).png   label IDLE
 *   attack      Gemini_Generated_Image_23ac730fd629f6c1.png      label ATTACK
 *   hit         Gemini_Generated_Image_23ac730fd629f6c1(2).png   label HIT
 *   death       Gemini_Generated_Image_23ac730fd629f6c1(1).png   label DEATH
 *   rally       Gemini_Generated_Image_6905659b5b385098.png      label RALLY / WAR CRY
 *   command     Gemini_Generated_Image_6905659b5b385098(1).png   label COMMAND / CHARGE
 *   ground_slam Gemini_Generated_Image_6905659b5b385098(2).png   label GROUND SLAM
 *   (Gemini_Generated_Image_3dd85ee159b5e6cc.png is a character lineup reference, not a clip.)
 *
 * Derived clip:
 *   walk — an 8-frame stepping cycle synthesised offline per direction from the new IDLE frames
 *   (bob + stride sway + leg spread + 8-frame phase). The old atlas walk is previous-generation art
 *   (different staff, no cyan flame, different proportions), so it is not reused and no character
 *   switch occurs.
 *
 * Direction fixes (per review of the sheets):
 *   - attack DIAG UP-RIGHT is drawn facing down-right/front, not back-right. Its NW frames are taken
 *     from the back-facing BACK attack row horizontally flipped (so mirrored NE is the BACK row).
 *   - hit DIAG UP-RIGHT starts front-facing then flips to back. Its NW frames are taken from the
 *     back-facing BACK hit row the same way, keeping direction consistent across all 8 frames.
 *   Engine atlas convention (same as import-sheet-unit.mjs): dirs S/SW/W/NW/N, mirrored SE/E/NE.
 *
 * Walk-only patch (does NOT read Downloads/private originals):
 *   bun tools/sprites/import-chieftain.mjs --walk-from <path-to-walk-sheet.jpg>
 *   Replaces only the 40 WALK frames on the existing atlas (all other 280 frames keep identical pixels and offsets,
 *   same cell/pivot/clips); JPEG is decoded locally via python3+Pillow. The supplied sheet's last SW frame (HIGH)
 *   watermark is repaired with its unobstructed HIGH-phase source frame 4; one common scale and per-row baseline
 *   anchors preserve HIGH/LOW bob and planted step.
 *
 * Full source-sheet import from ~/Downloads (private originals):
 *   bun tools/sprites/import-chieftain.mjs
 *   NOTE: a plain full import derives a placeholder walk from idle and cannot regenerate the supplied real walk
 *   sheet on its own; after a full import, run --walk-from <path-to-walk-sheet.jpg> (or use the walk-only patch
 *   above) to restore the real walk while keeping the freshly imported other clips.
 *   bun tools/sprites/import-chieftain.mjs --out /tmp/chief-atlas --no-index   # dry-run into another dir
 *   bun tools/sprites/import-chieftain.mjs --dir ~/Downloads
 *
 * Only writes: <out>/atlas.png, <out>/atlas.json and (unless --no-index) the
 * characters/stone_age_chief entry in assets/sprites/index.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import {
  detectGeminiWatermark, removeGeminiWatermark, extractCleanCell, resizePreMult, packAndWrite,
} from './import-sheet-unit.mjs';

const SOURCES = {
  idle: 'Gemini_Generated_Image_23ac730fd629f6c1(3).png',
  attack: 'Gemini_Generated_Image_23ac730fd629f6c1.png',
  hit: 'Gemini_Generated_Image_23ac730fd629f6c1(2).png',
  death: 'Gemini_Generated_Image_23ac730fd629f6c1(1).png',
  rally: 'Gemini_Generated_Image_6905659b5b385098.png',
  command: 'Gemini_Generated_Image_6905659b5b385098(1).png',
  ground_slam: 'Gemini_Generated_Image_6905659b5b385098(2).png',
};
const CLIP_ORDER = ['idle', 'walk', 'attack', 'hit', 'death', 'rally', 'command', 'ground_slam'];
const CLIP_META = {
  idle:        { loop: true,  fps: 6  },
  walk:        { loop: true,  fps: 10 },
  attack:      { loop: true,  fps: 10 },
  hit:         { loop: false, fps: 12 },
  death:       { loop: false, fps: 8  },
  rally:       { loop: false, fps: 10 },
  command:     { loop: false, fps: 10 },
  ground_slam: { loop: false, fps: 10 },
};
const ROW_MAP = [
  { label: 'FRONT',           dir: 'S',  flip: false },
  { label: 'BACK',            dir: 'N',  flip: false },
  { label: 'SIDE RIGHT',      dir: 'W',  flip: true  },
  { label: 'DIAG UP-RIGHT',   dir: 'NW', flip: true  },
  { label: 'DIAG DOWN-RIGHT', dir: 'SW', flip: true  },
];
const ROWS = [0, 313, 608, 904, 1201, 1512];
// Label line y-extents per sheet row (masked in memory only, to remove white label text bleeding into cell 0).
const LABEL_BANDS = [[75, 265], [370, 560], [665, 855], [935, 1175], [1235, 1475]];

function expandHome(p) {
  return p && p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
}
function parseArgs(argv) {
  const opts = {
    dir: path.join(os.homedir(), 'Downloads'),
    out: 'assets/sprites/characters/stone_age_chief',
    index: 'assets/sprites/index.json',
    figurePx: 64,
    noIndex: false,
    walkFrom: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir') opts.dir = expandHome(argv[++i]);
    else if (a === '--out') opts.out = expandHome(argv[++i]);
    else if (a === '--no-index') opts.noIndex = true;
    else if (a === '--figure-px') opts.figurePx = Number(argv[++i]) || 64;
    else if (a === '--index') opts.index = expandHome(argv[++i]);
    else if (a === '--walk-from') opts.walkFrom = expandHome(argv[++i]);
  }
  return opts;
}

/** Clear white/grey label text in the left label column (in-memory copy) so cell 0 has no label bleed. */
function maskLabels(png) {
  const { width: W, height: H, data: d } = png;
  const band = (y) => LABEL_BANDS.some(([a, b]) => y >= a - 4 && y <= b + 4);
  for (let y = 0; y < H; y++) {
    if (!band(y)) continue;
    for (let x = 0; x < 406; x++) {
      const i = (y * W + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx - mn <= 25) { d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; } // neutral text/antialias
    }
  }
}

/** Column pixel counts (non-black foreground, >20 brightness) for one source row band. */
function colCounts(png, y0, y1, x0 = 300, x1 = 2688) {
  const { width: W, data: d } = png;
  const cnt = new Uint32Array(x1 - x0);
  for (let x = x0; x < x1; x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) {
      const i = (y * W + x) * 4;
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 20) c++;
    }
    cnt[x - x0] = c;
  }
  return cnt;
}

/** 8 clean frame runs in the idle sheet (no effects) -> reference gap midpoints per row. */
function findIdleRuns(png, r) {
  const x0 = 300;
  const cnt = colCounts(png, ROWS[r], ROWS[r + 1], x0, 2688);
  const runs = [];
  let st = -1;
  for (let i = 0; i <= cnt.length; i++) {
    const on = i < cnt.length && cnt[i] > 2;
    if (on && st < 0) st = i;
    else if (!on && st >= 0) {
      if (i - st >= 10) runs.push([st + x0, i + x0]);
      st = -1;
    }
  }
  // merge tiny gaps, split widest if needed (idle normally yields exactly 8)
  let merged = [];
  for (const [a, b] of runs) {
    if (merged.length && a - merged[merged.length - 1][1] < 8) merged[merged.length - 1][1] = b;
    else merged.push([a, b]);
  }
  while (merged.length < 8) {
    let idx = 0, best = -1;
    for (let k = 0; k < merged.length; k++) {
      const w = merged[k][1] - merged[k][0];
      if (w > best) { best = w; idx = k; }
    }
    const [a, b] = merged[idx];
    const lo = Math.floor(a + (b - a) * 0.35), hi = Math.floor(a + (b - a) * 0.65);
    let sp = lo, mn = Infinity;
    for (let x = lo; x <= hi; x++) { const v = cnt[x - x0]; if (v < mn) { mn = v; sp = x; } }
    merged.splice(idx, 1, [a, sp], [sp + 1, b]);
  }
  if (merged.length !== 8) throw new Error('idle row ' + r + ': expected 8 runs, found ' + merged.length);
  return merged;
}

/** Label 8-connected foreground components (max RGB > 20) of a cleaned source sheet. */
function labelComponents(png) {
  const { width: W, height: H, data: d } = png;
  const compId = new Int32Array(W * H);
  const queue = new Int32Array(W * H);
  const comps = [null];
  let n = 0;
  const on = (p) => Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) > 20;
  for (let p = 0; p < W * H; p++) {
    if (compId[p] || !on(p)) continue;
    n++;
    let qh = 0, qt = 0;
    queue[qt++] = p; compId[p] = n;
    let minX = W, minY = H, maxX = -1, maxY = -1, sumX = 0, sumY = 0, area = 0;
    while (qh < qt) {
      const cp = queue[qh++];
      const x = cp % W, y = (cp / W) | 0;
      area++; sumX += x; sumY += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= W) continue;
          const np = ny * W + nx;
          if (compId[np] || !on(np)) continue;
          compId[np] = n; queue[qt++] = np;
        }
      }
    }
    comps.push({ area, minX, minY, maxX, maxY, cx: sumX / area, cy: sumY / area });
  }
  return { W, H, compId, comps };
}

/** Assign every connected component to a (row, frame-col) cell by centroid proximity. */
function assignComponents(info, idleCenters) {
  const rowCenters = [158, 458, 765, 1058, 1362];
  const compCell = new Int32Array(info.comps.length);
  const boxes = new Array(40).fill(null);
  for (let i = 1; i < info.comps.length; i++) {
    const c = info.comps[i];
    let r = 0, bd = Infinity;
    for (let k = 0; k < 5; k++) { const dd = Math.abs(c.cy - rowCenters[k]); if (dd < bd) { bd = dd; r = k; } }
    let col = 0, bdx = Infinity;
    for (let k = 0; k < 8; k++) { const dd = Math.abs(c.cx - idleCenters[r][k]); if (dd < bdx) { bdx = dd; col = k; } }
    const key = r * 8 + col;
    compCell[i] = key;
    const b = boxes[key];
    if (!b) boxes[key] = { minX: c.minX, minY: c.minY, maxX: c.maxX, maxY: c.maxY };
    else {
      if (c.minX < b.minX) b.minX = c.minX; if (c.maxX > b.maxX) b.maxX = c.maxX;
      if (c.minY < b.minY) b.minY = c.minY; if (c.maxY > b.maxY) b.maxY = c.maxY;
    }
  }
  return { compCell, boxes };
}

/** Build a temporary isolated cell image (only this cell's components; other cells zeroed) for extraction. */
function buildCellPng(png, info, assigned, key, pad = 3) {
  const box = assigned.boxes[key];
  if (!box) throw new Error('No components assigned to cell key ' + key);
  const { width: W, height: H, data: d } = png;
  const x0 = Math.max(0, box.minX - pad), y0 = Math.max(0, box.minY - pad);
  const x1 = Math.min(W - 1, box.maxX + pad), y1 = Math.min(H - 1, box.maxY + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = new PNG({ width: cw, height: ch });
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const gi = (y0 + y) * W + (x0 + x);
      const si = gi * 4, di = (y * cw + x) * 4;
      const cid = info.compId[gi];
      if (cid === 0 || assigned.compCell[cid] === key) {
        out.data[di] = d[si]; out.data[di + 1] = d[si + 1]; out.data[di + 2] = d[si + 2];
      } else { out.data[di] = 0; out.data[di + 1] = 0; out.data[di + 2] = 0; }
      out.data[di + 3] = 255;
    }
  }
  return out;
}

/** Choose 7 frame boundaries around idle midpoints at the lowest-density gap of this sheet row. */
function rowBounds(png, r, refMids) {
  const x0 = 300;
  const cnt = colCounts(png, ROWS[r], ROWS[r + 1], x0, 2688);
  const bounds = [x0];
  for (const mid of refMids) {
    const lo = Math.max(x0 + 10, mid - 40), hi = Math.min(2687, mid + 40);
    let best = lo, bestScore = Infinity;
    for (let x = lo; x <= hi; x++) {
      let s = 0;
      for (let dx = -1; dx <= 1; dx++) s += cnt[x - x0 + dx];
      if (s < bestScore) { bestScore = s; best = x; }
    }
    if (best <= bounds[bounds.length - 1] + 120) best = Math.min(2680, bounds[bounds.length - 1] + 260);
    bounds.push(best);
  }
  bounds.push(2688);
  return bounds;
}

/** Per-cell vertical bounds: start from nominal row band but move each boundary to the sparsest
 *  3-row valley within ±85 px in this frame column, so tall shockwaves/staffs are not clipped and
 *  the neighbouring row's bottom/top slivers are excluded. */
function cellYBounds(png, x0, x1, r) {
  const { height: H, data: d } = png;
  const W = png.width;
  const prof = (y) => {
    let c = 0;
    const yy = Math.max(0, Math.min(H - 1, y));
    for (let x = x0; x < x1; x++) {
      const i = (yy * W + x) * 4;
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 20) c++;
    }
    return c;
  };
  const gap = (nom) => {
    const lo = Math.max(1, nom - 85), hi = Math.min(H - 2, nom + 85);
    let best = nom, bestScore = Infinity;
    for (let y = lo; y <= hi; y++) {
      const s = prof(y - 1) + prof(y) + prof(y + 1);
      if (s < bestScore) { bestScore = s; best = y; }
    }
    return best;
  };
  const y0 = r === 0 ? 0 : gap(ROWS[r]);
  const y1 = r === 4 ? H : gap(ROWS[r + 1]);
  if (y1 - y0 < 110) return [ROWS[r], ROWS[r + 1]];
  return [y0, y1];
}

/** Remove small disconnected slivers from adjacent frames/rows that touch the cell boundary
 *  (e.g. a neighbour's cloak tip), then recompute tight bbox/feet. The largest component (main
 *  figure) is always kept, as are detached effect pieces not touching the cell border. */
function stripEdgeSpecks(cell) {
  const { w, h, rgba } = cell;
  const N = w * h;
  const id = new Int32Array(N);
  const queue = new Int32Array(N);
  const comps = [null];
  let n = 0;
  const on = (p) => rgba[p * 4 + 3] > 20;
  for (let p = 0; p < N; p++) {
    if (id[p] || !on(p)) continue;
    n++;
    let qh = 0, qt = 0, area = 0, minX = w, minY = h, maxX = -1, maxY = -1, edge = false;
    queue[qt++] = p; id[p] = n;
    while (qh < qt) {
      const cp = queue[qh++];
      const x = cp % w, y = (cp / w) | 0;
      area++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x <= 2 || x >= w - 3 || y <= 2 || y >= h - 3) edge = true;
      const nbs = [x > 0 ? cp - 1 : -1, x < w - 1 ? cp + 1 : -1, y > 0 ? cp - w : -1, y < h - 1 ? cp + w : -1];
      for (const np of nbs) {
        if (np < 0 || id[np] || rgba[np * 4 + 3] <= 20) continue;
        id[np] = n; queue[qt++] = np;
      }
    }
    comps.push({ area, minX, minY, maxX, maxY, edge });
  }
  if (n <= 1) {
    // still compute alpha bbox below for single component
  }
  let main = 1;
  for (let i = 2; i < comps.length; i++) if (comps[i].area > comps[main].area) main = i;
  const mainArea = comps[main] ? comps[main].area : 0;
  let removed = 0;
  for (let i = 1; i < comps.length; i++) {
    if (i === main) continue;
    const c = comps[i];
    if (c.edge && c.area < Math.max(40, mainArea * 0.14)) {
      // clear this component's pixels
      const stack = [];
      for (let p = 0; p < N; p++) if (id[p] === i) stack.push(p);
      for (const p of stack) { rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = rgba[p * 4 + 3] = 0; }
      removed += c.area;
    }
  }
  // Recompute tight alpha bbox and feet centre
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (rgba[(y * w + x) * 4 + 3] > 20) {
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
      if (y < by0) by0 = y; if (y > by1) by1 = y;
    }
  }
  if (bx1 < bx0) return { ...cell, bx0: 0, by0: 0, bx1: 0, by1: 0, bw: 0, bh: 0, feetX: 0, feetY: 0 };
  const footTop = by1 - Math.max(2, Math.floor((by1 - by0) * 0.12));
  let fxSum = 0, fxCnt = 0;
  for (let y = footTop; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    if (rgba[(y * w + x) * 4 + 3] <= 128) continue;
    fxSum += x; fxCnt++;
  }
  const feetX = fxCnt ? fxSum / fxCnt : (bx0 + bx1) / 2;
  if (removed) console.log('  stripped ' + removed + 'px edge sliver(s)');
  return { ...cell, bx0, by0, bx1, by1, bw: bx1 - bx0 + 1, bh: by1 - by0 + 1, feetX, feetY: by1 };
}

/** Trim transparent padding of a scaled frame, keeping foot coordinates consistent. */
function trimFrame(item) {
  const { w, h, rgba, localFootX, localFootY } = item;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return { ...item, w: 1, h: 1, rgba: new Uint8Array(4), localFootX: 0, localFootY: 1 };
  const nw = x1 - x0 + 1, nh = y1 - y0 + 1;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const si = ((y0 + y) * w + x0) * 4;
    out.set(rgba.subarray(si, si + nw * 4), y * nw * 4);
  }
  return { ...item, w: nw, h: nh, rgba: out, localFootX: localFootX - x0, localFootY: localFootY - y0 };
}

/**
 * Synthesise one stepping-walk frame from an idle frame: rotate/sway around the feet, add a
 * two-per-cycle vertical bob, and widen/narrow the lower-body stride. Pure offline raster transform
 * (premultiplied bilinear), no new art / no character change.
 */
function deriveWalkFrame(item, phaseIdx) {
  const pad = 3;
  const W = item.w + pad * 2, H = item.h + pad * 2;
  const out = new Uint8Array(W * H * 4);
  const ph = (phaseIdx / 8) * Math.PI * 2;
  const sway = Math.sin(ph);
  const ang = sway * 3.4 * Math.PI / 180;
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const dxT = Math.round(sway * 1.0);
  const dyT = Math.round(-1.2 * Math.abs(Math.sin(ph)));
  const pivotX = item.localFootX;
  const pivotY = item.h - 1;
  const legScale = 1 + 0.065 * sway;
  const legTop = item.h * 0.68;
  const src = item.rgba;
  const sw = item.w, sh = item.h;
  const sample = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let oy = 0; oy <= 1; oy++) {
      for (let ox = 0; ox <= 1; ox++) {
        const sx = x0 + ox, sy = y0 + oy;
        if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
        const wt = (ox ? fx : 1 - fx) * (oy ? fy : 1 - fy);
        if (wt <= 0) continue;
        const i = (sy * sw + sx) * 4;
        const al = src[i + 3] / 255;
        r += src[i] * al * wt; g += src[i + 1] * al * wt; b += src[i + 2] * al * wt; a += al * wt;
      }
    }
    return [r, g, b, a];
  };
  for (let yd = 0; yd < H; yd++) {
    for (let xd = 0; xd < W; xd++) {
      const u = xd - pad - dxT - pivotX;
      const v = yd - pad - dyT - pivotY;
      let sx = pivotX + (cs * u + sn * v);
      let sy = pivotY + (-sn * u + cs * v);
      if (sy > legTop) {
        sx = pivotX + (sx - pivotX) / legScale;
        // Alternating foot lift: the leading side of the sway steps up ~1px while the other stays planted.
        const side = sx < pivotX ? -1 : 1;
        const lift = side * sway > 0.55 ? 1 : 0;
        sy += lift;
      }
      const [r, g, b, a] = sample(sx, sy);
      if (a <= 1e-4) continue;
      const di = (yd * W + xd) * 4;
      out[di] = Math.min(255, Math.round(r / a));
      out[di + 1] = Math.min(255, Math.round(g / a));
      out[di + 2] = Math.min(255, Math.round(b / a));
      out[di + 3] = Math.min(255, Math.round(a * 255));
    }
  }
  return trimFrame({
    ...item,
    w: W, h: H, rgba: out,
    localFootX: pad + pivotX + dxT,
    localFootY: pad + item.h + dyT,
  });
}

/** Decode a local walk sheet (PNG directly, JPEG/etc through local python3+Pillow) to a PNG object. */
function loadWalkSource(file) {
  const buf = fs.readFileSync(file);
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return PNG.sync.read(buf);
  const py = [
    'import sys, io',
    'from PIL import Image',
    'b = io.BytesIO()',
    'Image.open(sys.argv[1]).convert("RGB").save(b, format="PNG")',
    'sys.stdout.buffer.write(b.getvalue())',
  ].join('\n');
  const res = spawnSync('python3', ['-c', py, file], { maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error('Could not decode walk source ' + file + ': ' + (res.stderr ? res.stderr.toString() : 'node error'));
  return PNG.sync.read(res.stdout);
}

/**
 * Repair ONLY the bottom-right Gemini mark on source row 4 frame 8 (HIGH) in the raw image by cloning
 * the same mark-shaped mask from the matching clean HIGH-phase source frame 4 (index 3, ~dx=670,dy=0).
 * The rest of the distinct last frame (arm, feet, cape, staff) is left untouched. Operates in memory
 * before extraction; returns {dx,dy,area,bbox}.
 */
function repairWalkRow4Frame8(png, runs, ry0, ry1) {
  const { width: W, height: H, data: d } = png;
  const px = (x, y) => (y * W + x) * 4;
  const f3 = runs[3], f7 = runs[7];
  const nomDx = Math.round(((f7[0] + f7[1]) / 2) - ((f3[0] + f3[1]) / 2));
  // Find best small integer alignment (dx,dy) using the upper-left ~half of frame 8 (away from mark).
  let best = { dx: nomDx, dy: 0, score: Infinity };
  const cmpW = Math.floor((f7[1] - f7[0]) * 0.5);
  const cmpH = Math.floor((ry1 - ry0) * 0.65);
  for (let dx = nomDx - 3; dx <= nomDx + 3; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      let sum = 0, n = 0;
      for (let y = ry0; y < ry0 + cmpH; y++) {
        const sy = y - dy;
        if (sy < 0 || sy >= H) continue;
        for (let x = f7[0]; x < f7[0] + cmpW; x++) {
          const sx = x - dx;
          if (sx < 0 || sx >= W) continue;
          const i1 = px(sx, sy), i2 = px(x, y);
          sum += Math.abs(d[i1] - d[i2]) + Math.abs(d[i1 + 1] - d[i2 + 1]) + Math.abs(d[i1 + 2] - d[i2 + 2]);
          n++;
        }
      }
      const score = n ? sum / n : Infinity;
      if (score < best.score) best = { dx, dy, score };
    }
  }
  const { dx, dy } = best;
  // Mark lives in the right/lower part of frame 8. Build a connected mask of pixels differing strongly
  // from the aligned clean frame 4; pick the largest component (the 4-point mark), fill interior holes,
  // dilate by 2px to cover anti-aliased edges, then clone those pixels from the clean frame.
  const bx0 = f7[0] + Math.floor((f7[1] - f7[0]) * 0.40);
  const bx1 = Math.min(W - 2, f7[1] + 6);
  const by0 = ry0 + Math.floor((ry1 - ry0) * 0.20);
  const by1 = Math.min(H - 2, ry1);
  const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
  const fg = new Uint8Array(bw * bh);
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const sx = x - dx, sy = y - dy;
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
      const i1 = px(sx, sy), i2 = px(x, y);
      const diff = Math.abs(d[i1] - d[i2]) + Math.abs(d[i1 + 1] - d[i2 + 1]) + Math.abs(d[i1 + 2] - d[i2 + 2]);
      if (diff > 40) fg[(y - by0) * bw + (x - bx0)] = 1;
    }
  }
  const id = new Int32Array(bw * bh);
  const queue = new Int32Array(bw * bh);
  const comps = [null];
  let nComp = 0;
  for (let p = 0; p < bw * bh; p++) {
    if (!fg[p] || id[p]) continue;
    nComp++;
    let qh = 0, qt = 0, area = 0, minX = bw, minY = bh, maxX = -1, maxY = -1;
    queue[qt++] = p; id[p] = nComp;
    while (qh < qt) {
      const cp = queue[qh++];
      const x = cp % bw, y = (cp / bw) | 0;
      area++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || nx >= bw || ny < 0 || ny >= bh) continue;
        const np = ny * bw + nx;
        if (fg[np] && !id[np]) { id[np] = nComp; queue[qt++] = np; }
      }
    }
    comps.push({ area, minX, minY, maxX, maxY });
  }
  let main = 1;
  for (let k = 2; k < comps.length; k++) if (comps[k].area > comps[main].area) main = k;
  if (!comps[main]) throw new Error('Walk repair: no mark component found');
  let comp = new Uint8Array(bw * bh);
  for (let p = 0; p < bw * bh; p++) if (id[p] === main) comp[p] = 1;
  // fill interior holes inside the component bbox (outside flood fill)
  const c = comps[main];
  const pad = 2;
  const ox0 = Math.max(0, c.minX - pad), oy0 = Math.max(0, c.minY - pad);
  const ox1 = Math.min(bw - 1, c.maxX + pad), oy1 = Math.min(bh - 1, c.maxY + pad);
  const ow = ox1 - ox0 + 1, oh = oy1 - oy0 + 1;
  const outside = new Uint8Array(ow * oh);
  const oq = new Int32Array(ow * oh);
  let oqh = 0, oqt = 0;
  const pushOut = (x, y) => {
    const p = (y - oy0) * ow + (x - ox0);
    const cp = (y) * bw + (x);
    if (x < ox0 || x > ox1 || y < oy0 || y > oy1 || comp[cp] || outside[p]) return;
    outside[p] = 1; oq[oqt++] = p;
  };
  for (let x = ox0; x <= ox1; x++) { pushOut(x, oy0); pushOut(x, oy1); }
  for (let y = oy0; y <= oy1; y++) { pushOut(ox0, y); pushOut(ox1, y); }
  while (oqh < oqt) {
    const p = oq[oqh++];
    const x = ox0 + (p % ow), y = oy0 + ((p / ow) | 0);
    if (x > ox0) pushOut(x - 1, y);
    if (x < ox1) pushOut(x + 1, y);
    if (y > oy0) pushOut(x, y - 1);
    if (y < oy1) pushOut(x, y + 1);
  }
  for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
    const p = y * bw + x;
    if (!comp[p] && !outside[(y - oy0) * ow + (x - ox0)]) comp[p] = 1;
  }
  // dilate 2px
  let mask = comp;
  for (let it = 0; it < 2; it++) {
    const next = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!mask[y * bw + x]) continue;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox, ny = y + oy;
        if (nx >= 0 && nx < bw && ny >= 0 && ny < bh) next[ny * bw + nx] = 1;
      }
    }
    mask = next;
  }
  let cloned = 0;
  let mx0 = W, my0 = H, mx1 = -1, my1 = -1;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!mask[y * bw + x]) continue;
    const gx = bx0 + x, gy = by0 + y;
    const sx = gx - dx, sy = gy - dy;
    if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
    const i1 = px(sx, sy), i2 = px(gx, gy);
    d[i2] = d[i1]; d[i2 + 1] = d[i1 + 1]; d[i2 + 2] = d[i1 + 2];
    cloned++;
    if (gx < mx0) mx0 = gx; if (gx > mx1) mx1 = gx;
    if (gy < my0) my0 = gy; if (gy > my1) my1 = gy;
  }
  return { dx, dy, area: cloned, bbox: [mx0, my0, mx1, my1], coreArea: c.area };
}

/**
 * Extract 5 directions x 8 real walk frames from the supplied walk sheet:
 *  - masks headers/labels (x<195, y<44), detects 5 row bands and the thin grey baseline per row,
 *    strips baseline+JPEG blur in a narrow band around it while preserving warm/bright art,
 *  - splits 8 frame columns per row, removes black bg/cyan glow via extractCleanCell,
 *  - uses ONE common scale (standing reference = existing idle height) so HIGH/LOW bob and planted
 *    step are kept; row vertical foot anchors are normalised to each row's detected baseline y,
 *  - repairs ONLY the bottom-right mark on source row 4 frame 8 in the raw image by cloning the
 *    matching mark mask from clean HIGH-phase source frame 4 (index 3, ~dx=670,dy=0), keeping the
 *    original distinct frame 8 arm/feet/cape; maps rows FRONT→S, BACK→N, SIDE RIGHT→W(flip),
 *    DIAG UP-RIGHT→NW(flip), DIAG DOWN-RIGHT→SW(flip).
 */
function extractWalkItems(walkPath, oldMeta, opts) {
  const png = loadWalkSource(walkPath);
  const { width: W, height: H, data: d } = png;
  const px = (x, y) => (y * W + x) * 4;
  const maxRgb = (i) => Math.max(d[i], d[i + 1], d[i + 2]);
  const minRgb = (i) => Math.min(d[i], d[i + 1], d[i + 2]);
  // 1. Mask header strip and left label column to pure black (in-memory only).
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y < 44 || x < 195) { const i = px(x, y); d[i] = d[i + 1] = d[i + 2] = 0; }
    }
  }
  // 2. Detect 5 direction rows from horizontal projection.
  const rowProj = new Uint32Array(H);
  for (let y = 40; y < H; y++) {
    let c = 0;
    for (let x = 195; x < W; x++) if (maxRgb(px(x, y)) > 22) c++;
    rowProj[y] = c;
  }
  const rowRuns = [];
  let st = -1;
  for (let y = 40; y <= H; y++) {
    const on = y < H && rowProj[y] > 4;
    if (on && st < 0) st = y;
    else if (!on && st >= 0) {
      if (y - st >= 50) {
        if (rowRuns.length && st - rowRuns[rowRuns.length - 1][1] <= 2) rowRuns[rowRuns.length - 1][1] = y;
        else rowRuns.push([st, y]);
      }
      st = -1;
    }
  }
  if (rowRuns.length !== 5) throw new Error('Walk sheet: expected 5 rows, found ' + rowRuns.length + ' ' + JSON.stringify(rowRuns));
  // 3. Per row: detect grey baseline cluster, strip baseline+blur, find 8 frame column runs.
  const rawCells = []; // rawCells[r][c] = { cell, gx0, gy0 }
  const baseYs = [];
  for (let r = 0; r < 5; r++) {
    const [ry0, ry1] = rowRuns[r];
    const neutralCount = new Uint32Array(ry1 - ry0);
    for (let y = ry0; y < ry1; y++) {
      let c = 0;
      for (let x = 195; x < W; x++) {
        const i = px(x, y);
        const mx = maxRgb(i), mn = minRgb(i);
        if (mx > 20 && mx - mn <= 12) c++;
      }
      neutralCount[y - ry0] = c;
    }
    let maxIdx = 0;
    for (let k = 1; k < neutralCount.length; k++) if (neutralCount[k] > neutralCount[maxIdx]) maxIdx = k;
    const maxC = neutralCount[maxIdx];
    let lo = maxIdx, hi = maxIdx;
    while (lo > 0 && neutralCount[lo - 1] > 0.55 * maxC) lo--;
    while (hi < neutralCount.length - 1 && neutralCount[hi + 1] > 0.55 * maxC) hi++;
    let sumY = 0, cntY = 0;
    for (let k = lo; k <= hi; k++) { sumY += ry0 + k; cntY++; }
    const baseY = sumY / cntY;
    baseYs.push(baseY);
    const by = Math.round(baseY);
    for (let y = Math.max(ry0, by - 12); y <= Math.min(ry1 - 1, by + 12); y++) {
      for (let x = 195; x < W; x++) {
        const i = px(x, y);
        const mx = maxRgb(i), mn = minRgb(i);
        if (mx <= 88 && mx >= 6 && mx - mn <= 17) { d[i] = d[i + 1] = d[i + 2] = 0; }
      }
    }
    // frame columns (sprites are separated by black gaps once baseline is removed)
    const colProj = new Uint32Array(W - 195);
    for (let x = 195; x < W; x++) {
      let c = 0;
      for (let y = ry0; y < ry1; y++) if (maxRgb(px(x, y)) > 22) c++;
      colProj[x - 195] = c;
    }
    let runs = [];
    let start = -1;
    for (let x = 195; x <= W; x++) {
      const on = x < W && colProj[x - 195] > 1;
      if (on && start < 0) start = x;
      else if (!on && start >= 0) {
        if (x - start >= 4) runs.push([start, x]);
        start = -1;
      }
    }
    // merge tiny gaps
    let merged = [];
    for (const [a, b] of runs) {
      if (merged.length && a - merged[merged.length - 1][1] < 4) merged[merged.length - 1][1] = b;
      else merged.push([a, b]);
    }
    while (merged.length < 8) {
      let idx = 0, best = -1;
      for (let k = 0; k < merged.length; k++) { const w = merged[k][1] - merged[k][0]; if (w > best) { best = w; idx = k; } }
      const [a, b] = merged[idx];
      const slo = Math.floor(a + (b - a) * 0.35), shi = Math.floor(a + (b - a) * 0.65);
      let sp = slo, mn = Infinity;
      for (let x = slo; x <= shi; x++) { const v = colProj[x - 195]; if (v < mn) { mn = v; sp = x; } }
      merged.splice(idx, 1, [a, sp], [sp + 1, b]);
    }
    while (merged.length > 8) {
      let idx = 0, gap = Infinity;
      for (let k = 0; k < merged.length - 1; k++) { const g = merged[k + 1][0] - merged[k][1]; if (g < gap) { gap = g; idx = k; } }
      merged[idx] = [merged[idx][0], merged[idx + 1][1]];
      merged.splice(idx + 1, 1);
    }
    if (merged.length !== 8) throw new Error('Walk row ' + r + ': expected 8 frame runs, found ' + merged.length + ' ' + JSON.stringify(merged));
    if (r === 4) {
      const rep = repairWalkRow4Frame8(png, merged, ry0, ry1);
      console.log('Walk repair row 4 frame 8: cloned mark mask area=' + rep.area + 'px bbox=[' + rep.bbox.join(',') + '] from clean HIGH frame 4 (dx=' + rep.dx + ',dy=' + rep.dy + ')');
    }
    const rowCells = [];
    for (let c = 0; c < 8; c++) {
      const x0 = Math.max(195, merged[c][0] - 3), x1 = Math.min(W, merged[c][1] + 3);
      const cell = extractCleanCell(png, x0, ry0, x1, ry1, ROW_MAP[r].flip, false, false, true);
      rowCells.push({ cell, gx0: Math.max(0, x0 - 2), gy0: Math.max(0, ry0 - 2) });
    }
    rawCells.push(rowCells);
    console.log('Walk row ' + r + ' (' + ROW_MAP[r].label + '): baseline y=' + baseY.toFixed(1) + ', 8 frames');
  }
  // 5. One common scale: reference standing height = current atlas idle S frame 0 height (64).
  const idleRef = oldMeta.frames.find(f => f.clip === 'idle' && f.dir === 'S' && f.frame === 0);
  const targetH = idleRef ? idleRef.h : (opts.figurePx || 64);
  const refBh = rawCells[0][0].cell.bh;
  let scale = targetH / refBh;
  const maxBh = Math.max(...rawCells.flat().map(r => r.cell.bh));
  const maxAllowedH = oldMeta.cell.h - 16;
  while (Math.round(maxBh * scale) > maxAllowedH) scale *= 0.995;
  console.log('Walk scale: ref standing ' + refBh + 'px -> target ' + targetH + 'px, scale=' + scale.toFixed(4) + ' (max source h=' + maxBh + ' -> ' + Math.round(maxBh * scale) + 'px)');
  const items = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 8; c++) {
      const raw = rawCells[r][c];
      const cell = raw.cell;
      const rs = resizePreMult(cell, scale);
      const localFootX = (cell.feetX - cell.bx0) * scale;
      const globalTop = raw.gy0 + cell.by0;
      const localFootY = (baseYs[r] - globalTop) * scale;
      items.push({ clip: 'walk', dir: ROW_MAP[r].dir, frame: c, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY });
    }
  }
  return { items, scale, baseYs };
}

// One-off cleanup for the legacy attack W frame 4 export: only fires when the unscaled 78x57 RGBA
// matches the exact e984b69 baseline frame, then clears the 117 foreign sliver/speck pixels (row spans).
const ATTACK_W_F4_GUARD = '7bcf3863d6019f2d';
const ATTACK_W_F4_CLEAR = '29:0,30:0-1,31:0-2,32:0-4,33:0-5,34:0-7,35:0-8,36:0-9,37:0-9,38:0-10,39:0-10,40:0-10,41:0-1,41:5-10,42:0,42:5-10,43:6-9,44:6-9,45:6-8,46:6-7,53:1-2';
function cleanAttackWF4Baseline(item) {
  if (item.w !== 78 || item.h !== 57) return;
  if (createHash('sha256').update(item.rgba).digest('hex').slice(0, 16) !== ATTACK_W_F4_GUARD) return;
  for (const span of ATTACK_W_F4_CLEAR.split(',')) {
    const [y, xs] = span.split(':');
    const p = xs.split('-').map(Number), a = p[0], b = p[1] ?? a;
    for (let x = a; x <= b; x++) {
      const i = (Number(y) * 78 + x) * 4;
      item.rgba[i] = item.rgba[i + 1] = item.rgba[i + 2] = item.rgba[i + 3] = 0;
    }
  }
}

/** Walk-only patch on existing atlas: replace 40 walk frames, keep all 280 other frames pixel+offset identical. */
function patchWalkFromAtlas(opts) {
  const atlasJson = path.join(opts.out, 'atlas.json');
  const atlasPng = path.join(opts.out, 'atlas.png');
  if (!fs.existsSync(atlasJson) || !fs.existsSync(atlasPng)) throw new Error('--walk-from patch mode requires existing atlas.json/atlas.png in ' + opts.out);
  const oldMeta = JSON.parse(fs.readFileSync(atlasJson, 'utf8'));
  const oldPng = PNG.sync.read(fs.readFileSync(atlasPng));
  if (!opts.walkFrom || !fs.existsSync(opts.walkFrom)) throw new Error('Walk sheet not found: ' + opts.walkFrom);
  const { items: walkItems, scale, baseYs } = extractWalkItems(opts.walkFrom, oldMeta, opts);
  const walkMap = new Map(walkItems.map(it => [it.dir + '|' + it.frame, it]));
  if (walkMap.size !== 40) throw new Error('Expected 40 walk frames, built ' + walkMap.size);
  const scaledItems = [];
  for (const f of oldMeta.frames) {
    if (f.clip === 'walk') {
      const it = walkMap.get(f.dir + '|' + f.frame);
      if (!it) throw new Error('Missing new walk item ' + f.dir + '|' + f.frame);
      scaledItems.push(it);
    } else {
      // Copy the existing packed crop pixel-for-pixel; preserve pivot-relative offsets exactly.
      const rgba = new Uint8Array(f.w * f.h * 4);
      for (let y = 0; y < f.h; y++) {
        const si = ((f.y + y) * oldPng.width + f.x) * 4;
        rgba.set(oldPng.data.subarray(si, si + f.w * 4), y * f.w * 4);
      }
      scaledItems.push({
        clip: f.clip, dir: f.dir, frame: f.frame, w: f.w, h: f.h, rgba,
        localFootX: oldMeta.pivot.x - f.offsetX,
        localFootY: oldMeta.pivot.y - f.offsetY,
      });
    }
  }
  // Geometry must stay identical (cell/pivot) so all other clips render unchanged.
  const maxLeft = Math.max(...scaledItems.map(it => it.localFootX));
  const maxRight = Math.max(...scaledItems.map(it => it.w - it.localFootX));
  const halfW = Math.ceil(Math.max(maxLeft, maxRight) + 3);
  const cellW = halfW * 2;
  const cellH = Math.ceil(Math.max(...scaledItems.map(it => it.h)) + 16);
  const pivotX = halfW, pivotY = cellH - 8;
  if (cellW !== oldMeta.cell.w || cellH !== oldMeta.cell.h || pivotX !== oldMeta.pivot.x || pivotY !== oldMeta.pivot.y) {
    throw new Error('Walk patch would change atlas geometry: cell ' + cellW + 'x' + cellH + ' pivot ' + pivotX + ',' + pivotY + ' vs existing ' + JSON.stringify(oldMeta.cell) + ' ' + JSON.stringify(oldMeta.pivot));
  }
  const clipOrder = Object.keys(oldMeta.clips);
  const clipMetaMap = {};
  for (const c of clipOrder) clipMetaMap[c] = { ...oldMeta.clips[c] };
  const packOpts = {
    id: oldMeta.id, dir: opts.dir, prefix: '', out: opts.out,
    index: opts.noIndex ? null : opts.index, era: 'stone_age', role: oldMeta.role || 'chief',
    figurePx: oldMeta.figurePx || opts.figurePx, framesPerRow: 8, verify: null, noWatermark: true, replace: [],
  };
  packAndWrite(scaledItems, clipOrder, clipMetaMap, packOpts, {
    id: oldMeta.id, role: oldMeta.role || 'chief',
    pxPerUnit: oldMeta.pxPerUnit || opts.figurePx,
    figurePx: oldMeta.figurePx || opts.figurePx,
  });
  console.log('Walk-only patch complete: 40 walk frames replaced, ' + (scaledItems.length - 40) + ' other frames preserved (scale=' + scale.toFixed(4) + ', foot baselines=' + baseYs.map(v => v.toFixed(1)).join('/') + ')');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.walkFrom) { patchWalkFromAtlas(opts); return; }
  // 1. Load the 7 source sheets read-only and strip the Gemini watermark.
  const sheets = {};
  for (const clip of CLIP_ORDER) {
    if (!SOURCES[clip]) continue;
    const file = path.join(opts.dir, SOURCES[clip]);
    if (!fs.existsSync(file)) throw new Error('Missing source for ' + clip + ': ' + file);
    sheets[clip] = { clip, file, png: PNG.sync.read(fs.readFileSync(file)) };
  }
  const wm = detectGeminiWatermark(Object.values(sheets));
  if (wm) {
    console.log('Detected Gemini watermark at (' + wm.cx + ', ' + wm.cy + '), half=' + wm.half + ' — inverting alpha');
    for (const s of Object.values(sheets)) removeGeminiWatermark(s.png, wm);
  }
  for (const s of Object.values(sheets)) maskLabels(s.png);

  // 2. Reference frame gap midpoints from the clean idle sheet (per direction row).
  const refMids = [];
  for (let r = 0; r < 5; r++) {
    const runs = findIdleRuns(sheets.idle.png, r);
    refMids.push(runs.slice(0, 7).map((run, i) => Math.round((run[1] + runs[i + 1][0]) / 2)));
  }

  // 3. Extract every cell: per-row horizontal frame gaps from clean idle runs (refined to the
  // lowest-density gap of this sheet row) + per-cell vertical valley bounds + cyan glow alpha.
  const raw = []; // {clip, dir, frame, cell}
  for (const clip of CLIP_ORDER) {
    if (!SOURCES[clip]) continue;
    const png = sheets[clip].png;
    const rowBoundsCache = new Map();
    const boundFor = (r) => {
      if (!rowBoundsCache.has(r)) rowBoundsCache.set(r, rowBounds(png, r, refMids[r]));
      return rowBoundsCache.get(r);
    };
    for (let r = 0; r < 5; r++) {
      // Direction correction: wrong-facing up-right rows reuse the back-facing BACK row.
      const srcRow = ((clip === 'attack' || clip === 'hit') && r === 3) ? 1 : r;
      const bounds = boundFor(srcRow);
      const flip = ROW_MAP[r].flip;
      for (let c = 0; c < 8; c++) {
        const [y0, y1] = cellYBounds(png, bounds[c] + 2, bounds[c + 1] - 2, srcRow);
        const cell = stripEdgeSpecks(extractCleanCell(png, bounds[c] + 2, y0 + 2, bounds[c + 1] - 2, y1 - 2, flip, false, false, true));
        raw.push({ clip, dir: ROW_MAP[r].dir, frame: c, cell });
      }
    }
    console.log('Extracted ' + clip + ': 5 dirs x 8 frames');
  }

  // 3b. Source bottom-right frame (row 4, frame 8) sits under the Gemini watermark; for clips where
  // the star overlaps the figure it leaves a gray diamond behind the head after alpha inversion.
  // Substitute the same clip/direction's clean first (standing/end-pose) SW frame for those clips.
  const SW_LAST_REPLACE = {
    attack: ['attack', 0],
    hit: ['idle', 0],          // hit frame 1 is the impact flash; end on clean standing idle pose
    command: ['command', 0],
    ground_slam: ['ground_slam', 0],
  };
  for (const [clip, [srcClip, srcFrame]] of Object.entries(SW_LAST_REPLACE)) {
    const clean = raw.find((rf) => rf.clip === srcClip && rf.dir === 'SW' && rf.frame === srcFrame);
    const last = raw.find((rf) => rf.clip === clip && rf.dir === 'SW' && rf.frame === 7);
    if (!clean || !last) throw new Error('Missing SW frames for ' + clip);
    last.cell = clean.cell;
    console.log('Replaced ' + clip + ' SW frame 8 with clean ' + srcClip + ' SW frame ' + (srcFrame + 1) + ' (watermark overlap)');
  }

  // 4. Scale consistently from idle FRONT frame 0 to figurePx (matches existing large Chieftain height).
  const idleS0 = raw.find(f => f.clip === 'idle' && f.dir === 'S' && f.frame === 0);
  if (!idleS0) throw new Error('Missing idle S frame 0');
  const scale = opts.figurePx / idleS0.cell.bh;
  console.log('Standing idle|S|0 height=' + idleS0.cell.bh + 'px -> scale=' + scale.toFixed(4) + ' (figurePx=' + opts.figurePx + ')');

  const scaledItems = [];
  for (const rf of raw) {
    const rs = resizePreMult(rf.cell, scale);
    const isDeath = rf.clip === 'death';
    const localFootX = isDeath ? rs.w * 0.5 : (rf.cell.feetX - rf.cell.bx0) * scale;
    const localFootY = rs.h;
    const item = { clip: rf.clip, dir: rf.dir, frame: rf.frame, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY };
    if (rf.clip === 'attack' && rf.dir === 'W' && rf.frame === 4) cleanAttackWF4Baseline(item);
    scaledItems.push(item);
    if (rf.clip === 'idle') {
      // Derive matching stepping walk from this idle frame.
      const walkItem = deriveWalkFrame(item, rf.frame);
      scaledItems.push({ ...walkItem, clip: 'walk' });
    }
  }

  // 5. Pack atlas, embed iTXt metadata, write atlas.json, update index entry unless dry-run.
  const clipMetaMap = {};
  for (const clip of CLIP_ORDER) {
    const m = CLIP_META[clip];
    clipMetaMap[clip] = { frames: 8, loop: m.loop, duration: +(8 / m.fps).toFixed(4), fps: m.fps };
  }
  const packOpts = {
    id: 'stone_age_chief',
    dir: opts.dir,
    prefix: '',
    out: opts.out,
    index: opts.noIndex ? null : opts.index,
    era: 'stone_age',
    role: 'chief',
    figurePx: opts.figurePx,
    framesPerRow: 8,
    verify: null,
    noWatermark: true,
    replace: [],
  };
  packAndWrite(scaledItems, CLIP_ORDER, clipMetaMap, packOpts, {
    id: 'stone_age_chief',
    role: 'chief',
    pxPerUnit: opts.figurePx,
    figurePx: opts.figurePx,
  });
}

main();
