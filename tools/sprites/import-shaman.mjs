#!/usr/bin/env bun
/**
 * import-shaman.mjs — direct sheet importer for the enhanced Stone Age Shaman (sprite-only, no 3D models).
 * Inputs: five 2688x1512 sheets, 5 direction rows (FRONT/BACK/SIDE RIGHT/DIAG UP-RIGHT/DIAG DOWN-RIGHT) x 8 frames:
 *   idle, walk, recover, hit, death. Legacy Staff Cast (attack) clip removed entirely (user request).
 * CLI: bun tools/sprites/import-shaman.mjs --idle <p> --walk <p> --recover <p> --hit <p> --death <p>
 *      [--out assets/sprites/characters/stone_age_shaman]
 *      [--figure-px 64] [--no-index]
 * Pipeline adapts import-spearman.mjs: mask label column, strip thin grey baselines, remove Gemini
 * watermark via shared detector, connected-component assignment (handles recover glow bridging rows
 * by anchoring rows to detected baselines), common scale from idle standing height, mirror rows
 * S/SW/W/NW/N (SE/E/NE flips), shelf-pack via packAndWrite (cache revision+digest, iTXt embed).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PNG } from 'pngjs';
import { extractCleanCell, resizePreMult, packAndWrite, despillDarkEdge, pruneDarkResidue, pruneEdgeComponents, detectGeminiWatermark, removeGeminiWatermark } from './import-sheet-unit.mjs';

const NEW_CLIPS = ['idle', 'walk', 'recover', 'hit', 'death'];
const ALL_CLIPS = ['idle', 'walk', 'recover', 'hit', 'death'];
const ROW_MAP = [
  { label: 'FRONT', dir: 'S', flip: false },
  { label: 'BACK', dir: 'N', flip: false },
  { label: 'SIDE RIGHT', dir: 'W', flip: true },
  { label: 'DIAG UP-RIGHT', dir: 'NW', flip: true },
  { label: 'DIAG DOWN-RIGHT', dir: 'SW', flip: true },
];
const CLIP_META = {
  idle:    { frames: 8, loop: true,  duration: 1.3333, fps: 6 },
  walk:    { frames: 8, loop: true,  duration: 0.8,    fps: 10 },
  recover: { frames: 8, loop: false, duration: 0.8,    fps: 10 },
  hit:     { frames: 8, loop: false, duration: 0.6667, fps: 12 },
  death:   { frames: 8, loop: false, duration: 1.0,    fps: 8 },
};

function expandHome(p) { return p && p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p; }
function parseArgs(argv) {
  const opts = { out: 'assets/sprites/characters/stone_age_shaman', index: 'assets/sprites/index.json', noIndex: false, figurePx: 64 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') opts.out = expandHome(argv[++i]);
    else if (a === '--index') opts.index = expandHome(argv[++i]);
    else if (a === '--no-index') opts.noIndex = true;
    else if (a === '--figure-px') opts.figurePx = Number(argv[++i]) || 64;
    else if (NEW_CLIPS.includes(a.slice(2))) opts[a.slice(2)] = expandHome(argv[++i]);
    else if (a.startsWith('--')) throw new Error('Unknown arg ' + a);
  }
  for (const c of NEW_CLIPS) if (!opts[c]) throw new Error('Missing --' + c + ' <sheet path>');
  return opts;
}
function loadPng(file) {
  const buf = fs.readFileSync(file);
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50) return PNG.sync.read(buf);
  throw new Error('Expected PNG sheet: ' + file);
}

/** Detect baselines (neutral thin lines), label column end; mask labels/headers; strip baselines.
 *  Returns {baseYs, rowCenters, labelX}. Row centers derive from baselines (glow-safe). */
function cleanSheet(png, clip) {
  const { width: W, height: H, data: d } = png;
  const px = (x, y) => (y * W + x) * 4;
  const RGB = (x, y) => { const i = px(x, y); return [d[i], d[i + 1], d[i + 2]]; };
  // Label column: foreground runs end by ~317 for these sheets; find last column <45%W with >3 fg/row-band.
  // Generic: scan column fg counts in left 45%; label ends at last long zero-ish gap before figures.
  const colCount = new Int32Array(Math.floor(W * 0.45));
  for (let x = 0; x < colCount.length; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) { const i = px(x, y); if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) c++; }
    colCount[x] = c;
  }
  // figures start where columns stay busy for a long run; labels are the leftmost cluster.
  // Find first x >= 40 where colCount==0 for >=8 consecutive (gap), labelX = that gap start + gap.
  let labelX = 330;
  for (let x = 60; x < colCount.length; x++) {
    if (colCount[x] <= 2) { let j = x; while (j < colCount.length && colCount[j] <= 2) j++; if (j - x >= 6) { labelX = x + (j - x); break; } }
  }
  labelX = Math.max(200, Math.min(600, labelX));
  // Baseline peaks: neutral (6..75, spread<=14) rows scanned x>=labelX.
  const neu = new Int32Array(H);
  for (let y = 0; y < H; y++) {
    let c = 0;
    for (let x = labelX; x < W; x += 2) { const [r, g, b] = RGB(x, y); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx >= 6 && mx <= 75 && mx - mn <= 14) c++; }
    neu[y] = c;
  }
  const peaks = [];
  const order = Array.from({ length: H }, (_, y) => y).sort((a, b) => neu[b] - neu[a]);
  for (const y of order) {
    if (neu[y] < 150) break;
    if (peaks.every(p => Math.abs(p - y) > 100)) peaks.push(y);
    if (peaks.length === 5) break;
  }
  peaks.sort((a, b) => a - b);
  if (peaks.length !== 5) throw new Error(clip + ': expected 5 baselines, found ' + peaks.length + ' ' + peaks.join(','));
  const baseYs = [];
  for (const bestY of peaks) {
    const countAt = (y) => { let c = 0; for (let x = labelX; x < W; x += 2) { const [r, g, b] = RGB(x, y); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx >= 6 && mx <= 75 && mx - mn <= 14) c++; } return c; };
    const bestC = countAt(bestY);
    let lo = bestY, hi = bestY;
    while (lo > 0 && countAt(lo - 1) > 0.55 * bestC) lo--;
    while (hi < H - 1 && countAt(hi + 1) > 0.55 * bestC) hi++;
    baseYs.push((lo + hi) / 2 + 6);
    const midY = (lo + hi) / 2;
    for (let y = Math.max(0, Math.round(midY) - 11); y <= Math.min(H - 1, Math.round(midY) + 11); y++) {
      for (let x = labelX; x < W; x++) {
        const i = px(x, y); const r = d[i], g = d[i + 1], b = d[i + 2]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx >= 6 && mx <= 85 && mx - mn <= 15) { d[i] = d[i + 1] = d[i + 2] = 0; }
      }
    }
  }
  // Mask label column (and walk phase headers above first row belong to x>=labelX but y< top figure).
  // Header mask: zero everything left of labelX, plus top band above first baseline-170 for walk.
  for (let y = 0; y < H; y++) for (let x = 0; x < labelX; x++) { const i = px(x, y); d[i] = d[i + 1] = d[i + 2] = 0; }
  if (clip === 'walk') {
    // Phase headers (CONTACT/LOW/...) sit above the first row, separated by a blank gap
    // (walk sheet: text y~34-60, gap y61-81, antler tips from y~82; first baseline y~353).
    // Mask only rows above that gap. The previous fixed baseline-210 (=y143) cut through
    // antlers/hair/staff orbs in every direction. Fall back to masking nothing if no gap.
    const rowFg = new Int32Array(H);
    for (let y = 0; y < Math.round(baseYs[0]); y++) for (let x = labelX; x < W; x++) { const i = px(x, y); if (Math.max(d[i], d[i + 1], d[i + 2]) > 40) rowFg[y]++; }
    let yMask = 0, gapStart = -1;
    for (let y = 0; y < rowFg.length; y++) {
      if (rowFg[y] === 0) { if (gapStart < 0) gapStart = y; if (y - gapStart >= 9) { yMask = gapStart; break; } }
      else gapStart = -1;
    }
    for (let y = 0; y < yMask; y++) for (let x = labelX; x < W; x++) { const i = px(x, y); d[i] = d[i + 1] = d[i + 2] = 0; }
  }
  const rowCenters = baseYs.map((b, r) => {
    const top = r === 0 ? 0 : (baseYs[r - 1] + b) / 2;
    const bot = r === 4 ? H : (b + baseYs[r + 1]) / 2;
    return (top + bot) / 2 - 20; // figures sit above baseline; bias center up
  });
  // Better centers: midpoint is fine for component row test when glow bridges; use baseline-70 as figure centroid proxy.
  baseYs.forEach((b, r) => { rowCenters[r] = b - 95; });
  return { rowCenters, baseYs, labelX };
}

function assignFrames(png, rowCenters, rowAnchors, labelX) {
  const { width: W, height: H, data: d } = png;
  const N = W * H;
  const on = (p) => p >= labelX * 0 + 0 && Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) > 22;
  const compId = new Int32Array(N);
  const queue = new Int32Array(N);
  const comps = [null];
  let n = 0;
  for (let p = 0; p < N; p++) {
    if (compId[p] || !on(p)) continue;
    const px0 = p % W; if (px0 < labelX) continue;
    n++; let qh = 0, qt = 0; queue[qt++] = p; compId[p] = n;
    let minX = W, minY = H, maxX = -1, maxY = -1, sumX = 0, sumY = 0, area = 0;
    while (qh < qt) {
      const cp = queue[qh++]; const x = cp % W, y = (cp / W) | 0;
      area++; sumX += x; sumY += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx; if (nx < 0 || nx >= W) continue; if (nx < labelX) continue;
          const np = ny * W + nx;
          if (compId[np] || !on(np)) continue;
          compId[np] = n; queue[qt++] = np;
        }
      }
    }
    comps.push({ area, minX, minY, maxX, maxY, cx: sumX / area, cy: sumY / area });
  }
  const owner = new Int32Array(N).fill(-1);
  const rowOfY = (cy) => { let r = 0, bd = Infinity; for (let k = 0; k < 5; k++) { const dd = Math.abs(cy - rowCenters[k]); if (dd < bd) { bd = dd; r = k; } } return r; };
  const nearestAnchor = (r, cx) => { let k = 0, bd = Infinity; for (let j = 0; j < 8; j++) { const dd = Math.abs(cx - rowAnchors[r][j]); if (dd < bd) { bd = dd; k = j; } } return k; };
  for (let cid = 1; cid <= n; cid++) {
    const c = comps[cid];
    const r = rowOfY(c.cy);
    if (c.area < 600) {
      const bk = nearestAnchor(r, c.cx);
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) { const p = y * W + x; if (compId[p] === cid) owner[p] = r * 8 + bk; }
      continue;
    }
    // Detect merged across frames AND/OR rows (recover glow): split by nearest anchor in x within closest row per pixel band.
    // Count near anchors in its primary row.
    const anchors = rowAnchors[r];
    const near = new Array(8).fill(0); const coreR = 38;
    for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
      const p = y * W + x; if (compId[p] !== cid) continue;
      for (let k = 0; k < 8; k++) if (Math.abs(x - anchors[k]) <= coreR) { near[k]++; break; }
    }
    let k0 = -1, k1 = -1;
    for (let k = 0; k < 8; k++) if (near[k] >= 30) { if (k0 < 0) k0 = k; k1 = k; }
    const spansRows = Math.abs(c.maxY - c.minY) > 320;
    if ((k0 >= 0 && k0 !== k1) || spansRows) {
      // Per-pixel: assign to nearest (row center, frame anchor) by normalized distance; row by y proximity to centers.
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
        const p = y * W + x; if (compId[p] !== cid) continue;
        const rr = rowOfY(y);
        const kk = nearestAnchor(rr, x);
        owner[p] = rr * 8 + kk;
      }
    } else {
      const k = nearestAnchor(r, c.cx);
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) { const p = y * W + x; if (compId[p] === cid) owner[p] = r * 8 + k; }
    }
  }
  return owner;
}


/** Recover-only: clear dark-neutral glow-matte bleed (mx<55, sat<22) at distance>=3px from
 * sprite core (non-green opaque pixels), sparing outline pixels, bottom shadow band and green glow. */
function pruneGlowMatte(cell) {
  const { w, h, rgba } = cell;
  const dist = new Int16Array(w * h).fill(-1); const q = new Int32Array(w * h); let qh = 0, qt = 0;
  for (let i = 0; i < w * h; i++) { const di = i * 4; if (!rgba[di+3]) continue;
    const r=rgba[di],g=rgba[di+1],b=rgba[di+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);
    const isCore = rgba[di+3] > 200 && !(g > r + 12 && g >= b) && (mx > 55 || mx - mn >= 22);
    if (isCore) { dist[i] = 0; q[qt++] = i; } }
  while (qh < qt) { const cp = q[qh++], x = cp % w, y = (cp / w) | 0;
    for (const np of [x>0?cp-1:-1, x<w-1?cp+1:-1, y>0?cp-w:-1, y<h-1?cp+w:-1])
      if (np>=0 && dist[np]<0 && rgba[np*4+3]) { dist[np]=dist[cp]+1; q[qt++]=np; } }
  let cleared = 0;
  // Sheet-type gray baseline: thin horizontal neutral blue-gray runs (incl. bottom band,
  // outside the green foot ring). Green ring/shadow is saturated -> untouched.
  const isBaseCand = (i) => { const di=i*4; if(!rgba[di+3]||dist[i]<3) return false;
    const r=rgba[di],g=rgba[di+1],b=rgba[di+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);
    return mx<115 && mx-mn<26 && b>=r-6 && !(g>r+12&&g>=b); }; // note: (3,18,15)-type sat 15 below 26, handled by below-ring pass
  for (let i=0;i<w*h;i++){ const di=i*4; if(!rgba[di+3]||dist[i]<3) continue;
    const r=rgba[di],g=rgba[di+1],b=rgba[di+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);
    const y=(i/w)|0;
    if (mx<55 && mx-mn<22 && y < h-14) { rgba[di]=rgba[di+1]=rgba[di+2]=rgba[di+3]=0; cleared++; continue; }
    if (isBaseCand(i)) {
      // only thin runs: >=8 consecutive candidates horizontally, run height likely 1-2px
      let run=1; for(let k=i-1;k>=0&&isBaseCand(k)&&(k%w)!==w-1;k--) run++; for(let k=i+1;k<w*h&&isBaseCand(k)&&(k%w)!==0;k++) run++;
      if (run>=6) { rgba[di]=rgba[di+1]=rgba[di+2]=rgba[di+3]=0; cleared++; }
    } }
  // Thin horizontal baseline: on any row, neutral-dark runs >=6px that extend beyond the
  // green (g>r+15) span on that row are protrusions — clear only outside the green span.
  for (let y = Math.max(0, h - 40); y < h; y++) {
    let gMin = w, gMax = -1;
    for (let x = 0; x < w; x++) { const di=(y*w+x)*4; if (rgba[di+3]>20 && rgba[di+1] > rgba[di] + 15) { if(x<gMin)gMin=x; if(x>gMax)gMax=x; } }
    if (gMax < 0) continue;
    let x = 0;
    while (x < w) { const di=(y*w+x)*4;
      const cand = (xx) => { const di=(y*w+xx)*4; if(!rgba[di+3]) return false; const r=rgba[di],g=rgba[di+1],b=rgba[di+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b); return mx<64 && mx-mn<30; }; // very dark neutral incl dark-tinted glow matte; bright green sparkles (mx>=64) spared
      if (!cand(x)) { x++; continue; }
      let x1 = x; while (x1 + 1 < w && cand(x1+1)) x1++;
      if (x1 - x + 1 >= 4 && (x < gMin || x1 > gMax)) {
        for (let k = x; k <= x1; k++) if (k < gMin || k > gMax) { const dk=(y*w+k)*4; rgba[dk]=rgba[dk+1]=rgba[dk+2]=rgba[dk+3]=0; cleared++; }
      }
      x = x1 + 1;
    }
  }
  // Below-ring shards: rows below the last green-span row (bottom band): clear dark-neutral runs >=3.
  let lastGreenY = -1;
  for (let y = h - 1; y >= Math.max(0, h - 40) && lastGreenY < 0; y--)
    for (let x = 0; x < w; x++) { const di=(y*w+x)*4; if (rgba[di+3]>20 && rgba[di+1] > rgba[di] + 15) { lastGreenY = y; break; } }
  let ringMin = w, ringMax = -1;
  if (lastGreenY >= 0) for (let x = 0; x < w; x++) { const di=(lastGreenY*w+x)*4; if (rgba[di+3]>20 && rgba[di+1] > rgba[di] + 15) { if(x<ringMin)ringMin=x; if(x>ringMax)ringMax=x; } }
  if (lastGreenY >= 0) for (let y = lastGreenY + 1; y < h; y++) {
    let x = 0;
    while (x < w) { const di=(y*w+x)*4;
      const cand2 = (xx) => { const d2=(y*w+xx)*4; if(!rgba[d2+3]) return false; const r=rgba[d2],g=rgba[d2+1],b=rgba[d2+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b); return mx<64 && mx-mn<30; }; // very dark neutral incl dark-tinted glow matte; bright green sparkles (mx>=64) spared
      if (!cand2(x)) { x++; continue; }
      let x1 = x; while (x1 + 1 < w && cand2(x1+1)) x1++;
      if (x1 - x + 1 >= 1) for (let k = x; k <= x1; k++) { /* below last green row: very-dark matte is never ring/shadow; clear */ const dk=(y*w+k)*4; rgba[dk]=rgba[dk+1]=rgba[dk+2]=rgba[dk+3]=0; cleared++; }
      x = x1 + 1;
    }
  }
  // Final packed-cell safety: very-dark neutral (mx<64,sat<30) in bottom 12 rows, any x.
  for (let y = Math.max(0, h - 12); y < h; y++) for (let x = 0; x < w; x++) { const di=(y*w+x)*4; if(!rgba[di+3]) continue;
    const r=rgba[di],g=rgba[di+1],b=rgba[di+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);
    if (mx<115 && mx-mn<30) { rgba[di]=rgba[di+1]=rgba[di+2]=rgba[di+3]=0; cleared++; } } // bottom 12 rows only
  // Also: neutral blue-gray protrusion rows just above bottom band (y<h-12): clear runs >=8 left of first green px on row
  for (let y = Math.max(0, h - 30); y < h - 12; y++) { let g0=-1; for(let x=0;x<w;x++){const d2=(y*w+x)*4; if(rgba[d2+3]>20&&rgba[d2+1]>rgba[d2]+15){g0=x;break;}} if(g0<1) continue;
    let x=0; while(x<g0){ const d2=(y*w+x)*4; const cand3=(xx)=>{const d3=(y*w+xx)*4; if(!rgba[d3+3])return false; const r=rgba[d3],g=rgba[d3+1],b=rgba[d3+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b); return mx<115&&mx-mn<30;};
      if(!cand3(x)){x++;continue;} let x1=x; while(x1+1<g0&&cand3(x1+1))x1++; if(x1-x+1>=3) for(let k=x;k<=x1;k++){const dk=(y*w+k)*4; rgba[dk]=rgba[dk+1]=rgba[dk+2]=rgba[dk+3]=0; cleared++;} x=x1+1; } }
  return cleared;
}

/** Convert additive green glow (over black) in an extracted cell to translucent alpha. Skin/brown unaffected (r>=g). */
function greenGlowAlpha(cell) {
  const { w, h, rgba } = cell;
  for (let i = 0; i < w * h; i++) {
    const di = i * 4; if (rgba[di + 3] === 0) continue;
    let r = rgba[di], g = rgba[di + 1], b = rgba[di + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (!(g > r + 12 && g >= b && mx > 30)) continue;
    if (mx > 190 && mx - mn < 45) continue; // bright near-white core: keep solid
    const a = Math.min(1, Math.max(0, (mx - 28) / 165));
    if (a <= 0.02) { rgba[di] = rgba[di + 1] = rgba[di + 2] = rgba[di + 3] = 0; continue; }
    const inv = 1 / Math.max(0.3, a);
    rgba[di] = Math.min(255, Math.round(r * inv)); rgba[di + 1] = Math.min(255, Math.round(g * inv)); rgba[di + 2] = Math.min(255, Math.round(b * inv));
    rgba[di + 3] = Math.round(a * 255);
  }
  // recompute tight bbox + feet from remaining alpha
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] > 20) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  if (bx1 < 0) return cell;
  cell.bx0 = bx0; cell.by0 = by0; cell.bx1 = bx1; cell.by1 = by1; cell.bw = bx1 - bx0 + 1; cell.bh = by1 - by0 + 1;
  return cell;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const sheets = {};
  const pngList = [];
  for (const clip of NEW_CLIPS) {
    const png = loadPng(opts[clip]);
    const meta = cleanSheet(png, clip);
    sheets[clip] = { png, ...meta };
    pngList.push({ png });
    console.log('Loaded ' + clip + ' ' + png.width + 'x' + png.height + ' baselines=' + meta.baseYs.map(v => v.toFixed(1)).join('/') + ' labelX=' + meta.labelX);
  }
  // Watermark removal (shared detector) before extraction.
  let wm = null;
  try { wm = detectGeminiWatermark(pngList); } catch (e) { console.log('Watermark detect failed: ' + e.message); }
  if (wm) { console.log('Watermark at ' + wm.cx + ',' + wm.cy + ' half=' + wm.half); for (const clip of NEW_CLIPS) removeGeminiWatermark(sheets[clip].png, wm); }
  else console.log('No watermark detected (will verify last frame visually)');

  // Anchors from idle column clusters.
  const idle = sheets.idle; const labelX = idle.labelX;
  const anchors = [];
  for (let r = 0; r < 5; r++) {
    const y0 = Math.max(0, Math.round(idle.baseYs[r] - 170)), y1 = Math.min(idle.png.height, Math.round(idle.baseYs[r] + 20));
    const cols = [];
    for (let x = labelX; x < idle.png.width; x++) {
      let c = 0; for (let y = y0; y < y1; y++) { const i = (y * idle.png.width + x) * 4; if (Math.max(idle.png.data[i], idle.png.data[i + 1], idle.png.data[i + 2]) > 22) c++; }
      cols.push(c);
    }
    const runs = []; let s = -1;
    for (let i = 0; i <= cols.length; i++) {
      const on = i < cols.length && cols[i] > 1;
      if (on && s < 0) s = i; else if (!on && s >= 0) { if (i - s >= 10) runs.push([s + labelX, i + labelX]); s = -1; }
    }
    let merged = [];
    for (const [a, b] of runs) { if (merged.length && a - merged[merged.length - 1][1] < 8) merged[merged.length - 1][1] = b; else merged.push([a, b]); }
    while (merged.length < 8) { let idx = 0, bw = -1; for (let k = 0; k < merged.length; k++) { const w = merged[k][1] - merged[k][0]; if (w > bw) { bw = w; idx = k; } } const [a, b] = merged[idx]; merged.splice(idx, 1, [a, (a + b) >> 1], [((a + b) >> 1) + 1, b]); }
    while (merged.length > 8) { let idx = 0, bg = Infinity; for (let k = 0; k < merged.length - 1; k++) { const g = merged[k + 1][0] - merged[k][1]; if (g < bg) { bg = g; idx = k; } } merged[idx][1] = merged[idx + 1][1]; merged.splice(idx + 1, 1); }
    anchors.push(merged.map(([a, b]) => (a + b) / 2));
    console.log('Row ' + r + ' anchors: ' + anchors[r].map(v => Math.round(v)).join(','));
  }

  const rawCells = {};
  for (const clip of NEW_CLIPS) {
    const sh = sheets[clip];
    const lx = sh.labelX;
    const owner = assignFrames(sh.png, sh.rowCenters, anchors, lx);
    const W = sh.png.width, H = sh.png.height;
    const cells = [];
    for (let r = 0; r < 5; r++) {
      const row = [];
      for (let c = 0; c < 8; c++) {
        const key = r * 8 + c;
        let minX = W, minY = H, maxX = -1, maxY = -1, count = 0;
        for (let y = 0; y < H; y++) for (let x = lx; x < W; x++) {
          if (owner[y * W + x] !== key) continue;
          count++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        if (count < 20) throw new Error('Frame empty ' + clip + ' row' + r + ' f' + c);
        const pad = 3;
        let x0 = Math.max(0, minX - pad), y0 = Math.max(0, minY - pad), x1 = Math.min(W, maxX + pad + 1), y1 = Math.min(H, maxY + pad + 1);
        let useRect = false;
        if (clip === 'recover') {
          const a = anchors[r];
          const rx0 = c === 0 ? lx : Math.round((a[c - 1] + a[c]) / 2);
          const rx1 = c === 7 ? W : Math.round((a[c] + a[c + 1]) / 2);
          const ry1 = Math.min(H, Math.round(sh.baseYs[r] + 18));
          const ry0 = Math.max(r === 0 ? 0 : Math.round(sh.baseYs[r - 1] + 18), Math.round(sh.baseYs[r] - 330));
          x0 = rx0; x1 = rx1; y0 = ry0; y1 = ry1; useRect = true;
        }
        const tw = x1 - x0, th = y1 - y0;
        const tmp = new PNG({ width: tw, height: th });
        for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
          const gx = x0 + x, gy = y0 + y, gp = gy * W + gx, si = gp * 4, di = (y * tw + x) * 4;
          if (useRect || owner[gp] === key) { tmp.data[di] = sh.png.data[si]; tmp.data[di + 1] = sh.png.data[si + 1]; tmp.data[di + 2] = sh.png.data[si + 2]; }
          else { tmp.data[di] = tmp.data[di + 1] = tmp.data[di + 2] = 0; }
          tmp.data[di + 3] = 255;
        }
        const cell = extractCleanCell(tmp, 0, 0, tw, th, ROW_MAP[r].flip, false, false, false);
        if (clip === 'recover') { pruneDarkResidue(cell.rgba, cell.w, cell.h); pruneGlowMatte(cell); despillDarkEdge(cell.rgba, cell.w, cell.h); greenGlowAlpha(cell); pruneGlowMatte(cell); pruneEdgeComponents(cell.rgba, cell.w, cell.h); pruneDarkResidue(cell.rgba, cell.w, cell.h); }
        row.push({ cell, originY: y0, baseY: sh.baseYs[r], srcRow: r, srcCol: c });
      }
      cells.push(row);
    }
    rawCells[clip] = cells;
    console.log('Extracted ' + clip + ' 5x8 frames');
  }

  const refBh = rawCells.idle[0][0].cell.bh;
  const targetH = opts.figurePx;
  const scale = targetH / refBh;
  console.log('Scale: idle S f0 source height ' + refBh + 'px -> ' + targetH + 'px (scale=' + scale.toFixed(4) + ')');

  // Sole-contact correction per (clip,row) — same as spearman.
  const rowFixByClip = {};
  for (const clip of NEW_CLIPS) {
    rowFixByClip[clip] = [];
    for (let r = 0; r < 5; r++) {
      const res = rawCells[clip][r].map(rc => {
        const cell = rc.cell, W2 = cell.w, H2 = cell.h, seen2 = new Uint8Array(W2 * H2);
        let bestMaxY = rc.originY + cell.by0;
        for (let yy = 0; yy < H2; yy++) for (let xx = 0; xx < W2; xx++) {
          const pp = yy * W2 + xx;
          if (seen2[pp] || cell.rgba[pp * 4 + 3] <= 20) continue;
          const stack = [pp]; seen2[pp] = 1; let mx = yy, cnt = 0;
          while (stack.length) { const cp = stack.pop(); cnt++; const cx2 = cp % W2, cy2 = (cp / W2) | 0; if (cy2 > mx) mx = cy2;
            for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const nx = cx2 + dx, ny = cy2 + dy; if (nx < 0 || ny < 0 || nx >= W2 || ny >= H2) continue; const np = ny * W2 + nx; if (!seen2[np] && cell.rgba[np * 4 + 3] > 20) { seen2[np] = 1; stack.push(np); } } }
          if (cnt > 40) bestMaxY = Math.max(bestMaxY, rc.originY + mx);
        }
        return bestMaxY - rc.baseY;
      });
      res.sort((a, b) => a - b);
      rowFixByClip[clip].push((res.length ? res[Math.floor(res.length / 2)] : 0) + 1.5 + [0, 0, 0, 0.9, 0][r]);
    }
  }

  const scaledItems = [];
  for (const clip of NEW_CLIPS) {
    for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) {
      const raw = rawCells[clip][r][c]; const cell = raw.cell;
      const rs = resizePreMult(cell, scale);
      despillDarkEdge(rs.rgba, rs.w, rs.h); // edge-band black-matte despill (Chief-parity); green glow is saturated, untouched
      if (clip === 'recover') { pruneGlowMatte({w:rs.w,h:rs.h,rgba:rs.rgba}); pruneEdgeComponents(rs.rgba, rs.w, rs.h); pruneDarkResidue(rs.rgba, rs.w, rs.h); }
      else { pruneEdgeComponents(rs.rgba, rs.w, rs.h); pruneDarkResidue(rs.rgba, rs.w, rs.h, 12); } // baseline streaks/specks
      const localFootX = (cell.feetX - cell.bx0) * scale;
      const localFootY = (raw.baseY + rowFixByClip[clip][raw.srcRow] - (raw.originY + cell.by0)) * scale;
      scaledItems.push({ clip, dir: ROW_MAP[r].dir, frame: c, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY });
    }
  }
  const clipMetaMap = {};
  for (const c of ALL_CLIPS) clipMetaMap[c] = { ...CLIP_META[c] };
  const packOpts = {
    id: 'stone_age_shaman', dir: opts.out, prefix: '', out: opts.out,
    index: opts.noIndex ? null : opts.index, era: 'stone_age', role: 'shaman',
    figurePx: targetH, framesPerRow: 8, verify: null, noWatermark: true, replace: [],
  };
  packAndWrite(scaledItems, ALL_CLIPS, clipMetaMap, packOpts, {
    id: 'stone_age_shaman', role: 'shaman', pxPerUnit: targetH, figurePx: targetH,
  });
  console.log('Shaman import complete: 5 clips x 5 dirs x 8 frames = ' + scaledItems.length + ' frames, figurePx=' + targetH + ' (attack/Staff Cast removed)');
}
main();
