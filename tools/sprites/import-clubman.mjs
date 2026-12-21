#!/usr/bin/env bun
/**
 * import-clubman.mjs — direct sheet importer for Clubman -> clubman.
 * Inputs: five 2688x1512 sheets rows FRONT(S)/BACK(N)/SIDE RIGHT(E->flip W)/DIAG UP-RIGHT(NE->flip NW)/DIAG DOWN-RIGHT(SE->flip SW) x8: idle,walk,attack,hit,death
 * CLI: bun tools/sprites/import-clubman.mjs --idle <p> --walk <p> --attack <p> --hit <p> --death <p> [--out assets/sprites/characters/clubman]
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

const NEW_CLIPS = ['idle', 'walk', 'attack', 'hit', 'death'];
const ALL_CLIPS = ['idle', 'walk', 'attack', 'hit', 'death'];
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
  attack: { frames: 8, loop: true, duration: 0.8, fps: 10 },
  hit:     { frames: 8, loop: false, duration: 0.6667, fps: 12 },
  death:   { frames: 8, loop: false, duration: 1.0,    fps: 8 },
};

function expandHome(p) { return p && p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p; }
function parseArgs(argv) {
  const opts = { out: 'assets/sprites/characters/clubman', index: 'assets/sprites/index.json', noIndex: false, figurePx: 64 };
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

/** Clubman: remove large neutral-gray star components (4-point overlay stars, e.g. last-row f8). Club head grey comps are
 *  compact (area<1200 at source res, attached to brown rope, bounded w/h); stars are large (>=1400) and spiky.
 *  Lower star in Hit SE f8 overlaps shaft but its gray area is huge; blade kept by compactness test. */
function stripGrayStars(png){
  const {width:W,height:H,data:d}=png; const seen=new Uint8Array(W*H); const q=new Int32Array(W*H);
  const isGray=p=>{const i=p*4;const r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);return mx>=60&&mx<=200&&(mx-mn)<=28&&mx>30;};
  const cleared=[];
  for(let p0=0;p0<W*H;p0++){
    if(seen[p0]||!isGray(p0))continue;
    let qh=0,qt=0; q[qt++]=p0; seen[p0]=1; const comp=[p0];
    let minX=p0%W,maxX=minX,minY=(p0/W)|0,maxY=minY;
    while(qh<qt){const cp=q[qh++],x=cp%W,y=(cp/W)|0; if(x<minX)minX=x; if(x>maxX)maxX=x; if(y<minY)minY=y; if(y>maxY)maxY=y;
      for(const np of [x>0?cp-1:-1,x<W-1?cp+1:-1,y>0?cp-W:-1,y<H-1?cp+W:-1]){if(np>=0&&!seen[np]&&isGray(np)){seen[np]=1;q[qt++]=np;comp.push(np);}}}
    const bw=maxX-minX+1,bh=maxY-minY+1;
    // Star = large spiky comp: area>=1200 AND (fill ratio low OR extent large). Hoe blade: area<1200-ish compact.
    const fill=comp.length/(bw*bh);
    const isStar = comp.length>=1350 && (fill<0.58 || bw>85 || bh>85); // hoe blade ~900-1200 compact kept
    if(isStar){ for(const cp of comp){const i=cp*4; cleared.push(cp); d[i]=d[i+1]=d[i+2]=0;}  console.log('  [clubman] stripped gray star area='+comp.length+' bbox='+minX+','+minY+'x'+bw+'x'+bh+' fill='+fill.toFixed(2)); }
  }
  return cleared;
}
/** Restore Hit SE f8 head/hair pixels covered by gray star: copy from Idle SE f8 (same dir, at rest, head clean
 *  except lower star which does not reach head) aligned by figure bbox (feet/shaft), only where target was gray-star-cleared
 *  (now black) and donor is figure (non-black, non-gray-star). Feather not needed at source res before downscale. */
function restoreHitHead(hitPng, idlePng, idleBoundsSE, hitBoundsSE, baseIdle, baseHit){
  const {width:W,height:H,data:d}=hitPng; const id=idlePng.data;
  const fg=(data,x,y)=>{const i=(y*W+x)*4;return Math.max(data[i],data[i+1],data[i+2])>28;};
  const bbox=(data,x0,x1,y0,y1)=>{let minX=1e9,maxX=-1,minY=1e9,maxY=-1;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(fg(data,x,y)){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}return{minX,maxX,minY,maxY};};
  const hb=bbox(d,hitBoundsSE[7],hitBoundsSE[8],Math.round(baseHit-260),Math.min(H,Math.round(baseHit+18)));
  const ib=bbox(id,idleBoundsSE[7],idleBoundsSE[8],Math.round(baseIdle-260),Math.min(H,Math.round(baseIdle+18)));
  // Align by feet bottom + head top: use minY (head top) and maxY (feet) average offset, x by shaft center approx minX of non-head? Use bbox minX.
  const dx = ib.minX - hb.minX, dy = ib.minY - hb.minY;
  const dyFeet = ib.maxY - hb.maxY;
  const useDy = Math.round((dy+dyFeet)/2);
  console.log('  [clubman] Hit head restore hitBbox='+JSON.stringify(hb)+' idleBbox='+JSON.stringify(ib)+' dx='+dx+' dy='+useDy);
  let copied=0;
  // STRICT head box: top-left quadrant of figure bbox (hair/face only) — never tool/body/sparks.
  const headW = Math.round((hb.maxX-hb.minX)*0.52), headH = Math.round((hb.maxY-hb.minY)*0.34);
  const hx0=hb.minX, hy0=hb.minY, hx1=hb.minX+headW, hy1=hb.minY+headH;
  console.log('  [clubman] Hit head strict box x='+hx0+'-'+hx1+' y='+hy0+'-'+hy1);
  for(let y=hy0;y<hy1;y++){
    for(let x=hx0;x<hx1;x++){
      const i=(y*W+x)*4;
      // target covered by star -> now black (cleared) but originally gray; we restore where target black AND donor figure present AND donor not in lower-star area (y donor < baseIdle-90)
      const tMx=Math.max(d[i],d[i+1],d[i+2]);
      const sx=x+dx, sy=y+useDy;
      if(sx<0||sy<0||sx>=W||sy>=H||sy>baseIdle-85) continue;
      const si=(sy*W+sx)*4;
      const sMx=Math.max(id[si],id[si+1],id[si+2]);
      const sr=id[si],sg=id[si+1],sb=id[si+2];
      const isSparkle = sg>sr+18 && sg>sb+18; // floating idle gold sparks excluded
      const isGrayStarDonor = sMx>=60 && sMx<=200 && (sMx-Math.min(sr,sg,sb))<=28 && sg>=sr-4 && sr>=sg-4;
      if(tMx<=28 && sMx>28 && !isSparkle){
        d[i]=sr; d[i+1]=sg; d[i+2]=sb; copied++;
      }
    }
  }
  console.log('  [clubman] Hit head restored px='+copied);
}

/** Per clip/row frame boundaries: search widest near-empty column gap near idle-anchor midpoint (exploits real gaps; death bodies/hit poses differ from idle spacing). */
function gapBoundaries(png, baseY, labelX, idleAnchors){
  const {width:W,height:H,data:d}=png;
  const y0=Math.max(0,Math.round(baseY-260)), y1=Math.min(H,Math.round(baseY+18));
  const col=new Int32Array(W);
  for(let x=labelX;x<W;x++){let c=0;for(let y=y0;y<y1;y++){const i=(y*W+x)*4;if(Math.max(d[i],d[i+1],d[i+2])>22)c++;}col[x]=c;}
  const bounds=[labelX];
  for(let k=0;k<7;k++){
    const mid=Math.round((idleAnchors[k]+idleAnchors[k+1])/2);
    let bestStart=mid,bestLen=-1,runStart=-1;
    for(let x=Math.max(labelX,mid-90);x<=Math.min(W-1,mid+90);x++){
      if(col[x]<=2){if(runStart<0)runStart=x;const len=x-runStart+1;if(len>bestLen){bestLen=len;bestStart=runStart+len/2;}}
      else runStart=-1;
    }
    bounds.push(Math.round(bestStart));
  }
  bounds.push(W); return bounds;
}

/** Restore solid alpha for true artwork pixels: any output pixel whose source neighbourhood in the raw
 *  extracted cell was mostly opaque AND whose colour is NOT yellow-green/red glow and NOT slate baseline
 *  is forced opaque. This undoes white holes from shared edge-cov paths without touching glow halos. */
function protectSolids(rs, cell, scale){
  const {w:dw,h:dh,rgba}=rs; const inv=1/scale;
  const isYG=(r,g,b)=> g>=r*0.94 && g>b*1.4;
  const isRedGlow=(r,g,b)=> r>g*1.5 && r>b*1.5 && Math.max(r,g,b)<210;
  for(let dy=0;dy<dh;dy++)for(let dx=0;dx<dw;dx++){
    const di=(dy*dw+dx)*4;
    const sx=Math.min(cell.bx1, cell.bx0+Math.floor(dx*inv)), sy=Math.min(cell.by1, cell.by0+Math.floor(dy*inv));
    // coverage in source block
    let solid=0,tot=0;
    for(let yy=sy;yy<=Math.min(cell.by1,sy+Math.max(1,Math.round(inv)));yy++)for(let xx=sx;xx<=Math.min(cell.bx1,sx+Math.max(1,Math.round(inv)));xx++){tot++; if(cell.rgba[(yy*cell.w+xx)*4+3]>200)solid++;}
    if(!tot||solid/tot<0.6) continue;
    const r=rgba[di],g=rgba[di+1],b=rgba[di+2];
    if(isYG(r,g,b)||isRedGlow(r,g,b)) continue;
    if(dy>dh*0.70 && b>r+6 && Math.max(r,g,b)<115) continue; // slate baseline stays clearable
    // Colour: average raw solid neighbours (not single nearest) so hair/face colours are source-accurate
    let sr=0,sg=0,sb=0,cnt=0;
    for(let yy=sy;yy<=Math.min(cell.by1,sy+Math.max(1,Math.round(inv)));yy++)for(let xx=sx;xx<=Math.min(cell.bx1,sx+Math.max(1,Math.round(inv)));xx++){const si2=(yy*cell.w+xx)*4;if(cell.rgba[si2+3]>200){sr+=cell.rgba[si2];sg+=cell.rgba[si2+1];sb+=cell.rgba[si2+2];cnt++;}}
    if(cnt>=2){rgba[di]=Math.round(sr/cnt); rgba[di+1]=Math.round(sg/cnt); rgba[di+2]=Math.round(sb/cnt);}
    rgba[di+3]=255;
  }
}
/** Farmer glow/sparkles over black: translucent unpremultiply preserving bright cores; dark olive matte becomes faint instead of black bubbles. Slate ground ellipse/baseline residue near feet cleared (warm feet/skin spared). */
function clubmanParticleAlpha(rgba,w,h){
  // Pass2 solid protection: largest component (figure+hoe+connected soil) untouched.
  // Detached small comps: smooth alpha. Large detached (>900): solid.
  // NEW strict-YG halo (G>=R*0.94 && G>B*1.4, seed G>=175) additionally softens connected gold glow halos ONLY on YG pixels.
  const N=w*h; const comp=new Int32Array(N).fill(-1); const q=new Int32Array(N); const sizes=[]; const sstep=(v,a,b)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t);};
  let nc=0;
  for(let p0=0;p0<N;p0++){ if(comp[p0]>=0||!rgba[p0*4+3])continue; let qh=0,qt=0; q[qt++]=p0; comp[p0]=nc; let sz=0;
    while(qh<qt){const cp=q[qh++],x=cp%w,y=(cp/w)|0; sz++; for(const np of [x>0?cp-1:-1,x<w-1?cp+1:-1,y>0?cp-w:-1,y<h-1?cp+w:-1]) if(np>=0&&comp[np]<0&&rgba[np*4+3]){comp[np]=nc;q[qt++]=np;}} sizes.push(sz); nc++;}
  let main=0; for(let i=1;i<nc;i++) if(sizes[i]>sizes[main]) main=i;
  // Particle-only test for large detached comps: contains a bright strictly-YG gold core pixel.
  const compGold=new Uint8Array(nc);
  for(let p=0;p<N;p++){const c=comp[p]; if(c<0||c===main)continue; const i=p*4; const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    if(g>=150 && g>=r*0.94 && g>b*1.4) compGold[c]=1;}
  const isYG=(r,g,b)=> g>=r*0.94 && g>b*1.4;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=y*w+x; if(comp[p]<0) continue; const i=p*4; const r=rgba[i],g=rgba[i+1],b=rgba[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b),sat=mx-mn;
    if(y>h*0.70&&b>r+6&&mx<110){rgba[i+3]=0;continue;} // slate baseline (pass2 kept)
    if(comp[p]===main){ if(!isYG(r,g,b)) continue; if(mx>=175) continue; /* YG halo in main comp: only dim YG below seed */ }
    else if(sizes[comp[p]]>120){
      // Large detached: solid UNLESS particle-only component (contains bright gold core):
      // then whole component gets color-to-alpha; flying hoe/dust (no gold core) untouched/solid.
      if(!compGold[comp[p]]) continue;
    }
    let a = 0.10 + 0.90*sstep(mx,14,165)*(0.45+0.55*sstep(sat,10,80));
    if(mx<30) a*=0.25+0.75*(mx/30);
    a=Math.min(1,Math.max(0.05,a)); if(a>=0.99) continue;
    const inv=1/a; rgba[i]=Math.min(255,Math.round(r*inv)); rgba[i+1]=Math.min(255,Math.round(g*inv)); rgba[i+2]=Math.min(255,Math.round(b*inv)); rgba[i+3]=Math.round(a*255);
  }
}


/** Restore Walk SW(row4) f8 pixels covered by stripped upper gray star from f7 donor (same row/clip,
 *  near-identical stance), restricted to star bbox + slight pad, where target is now black and donor non-black. */
function restoreWalkSWf8Head(png, baseY){
  const {width:W,height:H,data:d}=png;
  const fg=(x,y)=>{const i=(y*W+x)*4;return Math.max(d[i],d[i+1],d[i+2])>28;};
  // donor f7 bbox in row band, target f8 bbox (star area blacked, figure remains)
  const band=(x0,x1)=>{let minX=W,maxX=-1,minY=H,maxY=-1;for(let y=Math.round(baseY)-280;y<Math.round(baseY)+10;y++)for(let x=x0;x<x1;x++){if(!fg(x,y))continue;if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}return{minX,maxX,minY,maxY};};
  const tb=band(2320,2688), db=band(1980,2320);
  // align donor by feet-baseline: donor bottom -> target bottom, donor center-x -> target center-x
  const dy=-4, dx=288; // correlation-searched donor offset (walk SW f7->f8, anchor delta 288, dy -4)
  console.log('  [clubman] Walk SW f8 restore dx='+dx+' dy='+dy+' tgtBbox='+tb.minX+','+tb.minY+'-'+tb.maxX+','+tb.maxY+' donBbox='+db.minX+','+db.minY+'-'+db.maxX+','+db.maxY);
  // star bbox measured from source gray components (upper star in f8 cell): x2400-2460,y1225-1319 + pad, clipped to target cell upper-left quadrant
  const sx0=2390,sx1=2475,sy0=1215,sy1=1330; let copied=0;
  for(let ty=sy0;ty<=sy1;ty++)for(let tx=sx0;tx<=sx1;tx++){
    const ti=(ty*W+tx)*4; {const tmx=Math.max(d[ti],d[ti+1],d[ti+2]),tmn=Math.min(d[ti],d[ti+1],d[ti+2]); const dxp0=tx-dx, dyp0=ty-dy; if(!(tmx>28 && tmx-tmn<=34 && dxp0>=0&&dxp0<W&&dyp0>=0&&dyp0<H)){const di0=(dyp0*W+dxp0)*4; const dmx=Math.max(d[di0],d[di0+1],d[di0+2]),dmn=Math.min(d[di0],d[di0+1],d[di0+2]); if(!(dmx>28 && dmx-dmn>40)) continue;} } // restore blacked OR gray-washed star pixels only where donor is saturated artwork
    const dxp=tx-dx, dyp=ty-dy; if(dxp<0||dxp>=W||dyp<0||dyp>=H) continue;
    const di2=(dyp*W+dxp)*4; if(Math.max(d[di2],d[di2+1],d[di2+2])<=28) continue;
    d[ti]=d[di2];d[ti+1]=d[di2+1];d[ti+2]=d[di2+2]; copied++;
  }
  console.log('  [clubman] Walk SW f8 restored px='+copied);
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
  for (const clip of NEW_CLIPS) stripGrayStars(sheets[clip].png); // in-cell gray stars (walk SW f8 x2 etc.)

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

  // Walk SW f8: canonical watermark star (upper, ~2400,1225) overlaps hair — restore overlapped
  // figure pixels from Walk SW f7 donor, only inside stripped-star bbox, aligned by bbox feet.
  restoreWalkSWf8Head(sheets.walk.png, sheets.walk.baseYs[4]);
  const rawCells = {};
  for (const clip of NEW_CLIPS) {
    const sh = sheets[clip];
    const lx = sh.labelX;
    const owner = assignFrames(sh.png, sh.rowCenters, anchors, lx);
    const W = sh.png.width, H = sh.png.height;
    const cells = [];
    for (let r = 0; r < 5; r++) {
      const bounds = gapBoundaries(sh.png, sh.baseYs[r], lx, anchors[r]);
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
        let useRect = false; // clubman fix: owner-masked extraction — rect cells bled previous-row impact fragments into top of attack f4 / death f8 cells (bbox+foot corruption)
        { x0 = bounds[c]; x1 = bounds[c+1];
          y1 = Math.min(H, Math.round(sh.baseYs[r] + 18));
          y0 = Math.max(r === 0 ? 70 : Math.round(sh.baseYs[r - 1] + 18), Math.round(sh.baseYs[r] - 275));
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
        { pruneDarkResidue(cell.rgba, cell.w, cell.h); despillDarkEdge(cell.rgba, cell.w, cell.h); } // pass2 solid body protection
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
      despillDarkEdge(rs.rgba, rs.w, rs.h); clubmanParticleAlpha(rs.rgba, rs.w, rs.h); // pass2 despill + component/YG particle alpha
      pruneDarkResidue(rs.rgba, rs.w, rs.h, 12); // clubman: retain hoe shaft/sparkles (pruneEdgeComponents severed thin hoe in farm frames v1)
      const localFootX = (cell.feetX - cell.bx0) * scale;
      const localFootY = (raw.baseY + rowFixByClip[clip][raw.srcRow] - (raw.originY + cell.by0)) * scale;
      scaledItems.push({ clip, dir: ROW_MAP[r].dir, frame: c, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY });
    }
  }
  const clipMetaMap = {};
  for (const c of ALL_CLIPS) clipMetaMap[c] = { ...CLIP_META[c] };
  const packOpts = {
    id: 'clubman', dir: opts.out, prefix: '', out: opts.out,
    index: opts.noIndex ? null : opts.index, era: 'stone_age', role: 'clubman',
    figurePx: targetH, framesPerRow: 8, verify: null, noWatermark: true, replace: [],
  };
  packAndWrite(scaledItems, ALL_CLIPS, clipMetaMap, packOpts, {
    id: 'clubman', role: 'clubman', pxPerUnit: targetH, figurePx: targetH,
  });
  console.log('Clubman import complete: 5 clips x 5 dirs x 8 frames = ' + scaledItems.length + ' frames, figurePx=' + targetH);
}
main();
