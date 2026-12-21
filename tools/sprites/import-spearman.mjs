#!/usr/bin/env bun
/**
 * import-spearman.mjs — direct sheet importer for the updated Stone Age Spearman (sprite-only, no 3D models).
 *
 * Input: six task/user-supplied 5-direction x 8-frame sheets (JPEG or PNG, black background):
 *   walk, attack, hit, death, gather, idle.
 * CLI (no hardcoded task paths):
 *   bun tools/sprites/import-spearman.mjs --sheets <dir-with-6-sheet-images> [--out <atlas-dir>] [--no-index]
 *   (also accepts explicit --walk/--attack/--hit/--death/--gather/--idle <path> flags)
 * The mixed overview sheet is reference only and never imported.
 *
 * Pipeline: local JPEG->RGB decode (python3/Pillow, as prior walk pipeline), mask headers/labels, strip
 * thin grey ground baselines, remove bottom-right watermark marks on last SW frame (small gray-mask
 * cleanup; death SW final reuses clean SIDE RIGHT final), connected-component frame assignment with
 * vertical-seam splitting only where figures/effects physically touch (attack/death overlap), warm-gold
 * glow alpha extraction, one common scale from idle standing height (old figurePx 64) with row baseline
 * vertical anchors (keeps HIGH/LOW bob), mirror rows S/SW/W/NW/N, shelf-pack with embedded metadata and
 * index atlasRevision via shared packAndWrite.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { extractCleanCell, resizePreMult, packAndWrite, despillDarkEdge, pruneDarkResidue } from './import-sheet-unit.mjs';

const CLIPS = ['idle', 'walk', 'attack', 'gather', 'hit', 'death'];
const ROW_MAP = [
  { label: 'FRONT', dir: 'S', flip: false },
  { label: 'BACK', dir: 'N', flip: false },
  { label: 'SIDE RIGHT', dir: 'W', flip: true },
  { label: 'DIAG UP-RIGHT', dir: 'NW', flip: true },
  { label: 'DIAG DOWN-RIGHT', dir: 'SW', flip: true },
];
const DIRS = ['S', 'SW', 'W', 'NW', 'N'];

function expandHome(p) { return p && p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p; }
function parseArgs(argv) {
  const opts = { sheets: null, out: 'assets/sprites/characters/spearman', index: 'assets/sprites/index.json', noIndex: false, figurePx: 64 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--sheets') opts.sheets = expandHome(argv[++i]);
    else if (a === '--out') opts.out = expandHome(argv[++i]);
    else if (a === '--index') opts.index = expandHome(argv[++i]);
    else if (a === '--no-index') opts.noIndex = true;
    else if (a === '--figure-px') opts.figurePx = Number(argv[++i]) || 64;
    else if (CLIPS.includes(a.slice(2))) opts[a.slice(2)] = expandHome(argv[++i]);
    else if (a === '--meta') opts.meta = expandHome(argv[++i]);
  }
  return opts;
}

function loadImagePng(file) {
  const buf = fs.readFileSync(file);
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return PNG.sync.read(buf);
  const py = [
    'import sys, io', 'from PIL import Image', 'b = io.BytesIO()',
    'Image.open(sys.argv[1]).convert("RGB").save(b, format="PNG")', 'sys.stdout.buffer.write(b.getvalue())',
  ].join('\n');
  const res = spawnSync('python3', ['-c', py, file], { maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error('Could not decode ' + file + ': ' + (res.stderr ? res.stderr.toString() : 'error'));
  return PNG.sync.read(res.stdout);
}

function findSheetFiles(opts) {
  const files = {};
  for (const clip of CLIPS) if (opts[clip]) files[clip] = opts[clip];
  if (opts.sheets) {
    const entries = fs.readdirSync(opts.sheets).filter(n => /\.(png|jpe?g)$/i.test(n)).sort();
    for (const clip of CLIPS) {
      if (files[clip]) continue;
      const hit = entries.find(n => new RegExp('(^|[^a-z])' + clip + '([^a-z]|$)', 'i').test(n) && !/overview|mixed/i.test(n));
      if (hit) files[clip] = path.join(opts.sheets, hit);
    }
  }
  for (const clip of CLIPS) if (!files[clip] || !fs.existsSync(files[clip])) throw new Error('Missing ' + clip + ' sheet (use --' + clip + ' <path> or --sheets <dir>)');
  return files;
}

/** Clean a sheet in memory: mask labels/header, detect baselines, strip thin grey lines, clear gray marks on last SW frame. */
function cleanSheet(png, clip) {
  const { width: W, height: H, data: d } = png;
  const px = (x, y) => (y * W + x) * 4;
  const RGB = (x, y) => { const i = px(x, y); return [d[i], d[i + 1], d[i + 2]]; };
  // Detect 5 label bands on the left before masking (used for row vertical centroids).
  const lp = new Uint32Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < 190; x++) {
    const [r, g, b] = RGB(x, y); const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 60 && mx - mn < 40) lp[y]++;
  }
  const lr = []; let st = -1;
  for (let y = 0; y <= H; y++) {
    const on = y < H && lp[y] > 0;
    if (on && st < 0) st = y;
    else if (!on && st >= 0) { if (y - st >= 3) lr.push([st, y]); st = -1; }
  }
  const bands = [];
  for (const [a, b] of lr) { if (bands.length && a - bands[bands.length - 1][1] < 25) bands[bands.length - 1][1] = b; else bands.push([a, b]); }
  const rowCenters = bands.length === 5 ? bands.map(([a, b]) => (a + b) / 2) : [132, 297, 461, 626, 793];
  // Mask header and left label column to black.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (y < 45 || x < 195) { const i = px(x, y); d[i] = d[i + 1] = d[i + 2] = 0; }
  }
  // Detect row baseline y (neutral thin line near expected 203+164*r); foot anchor = top of its core band. Strip line+blur band around centre.
  const baseYs = [];
  for (let r = 0; r < 5; r++) {
    const nom = 203 + 164 * r;
    const y0 = Math.max(45, nom - 22), y1 = Math.min(H, nom + 22);
    let bestY = nom, bestC = -1;
    for (let y = y0; y < y1; y++) {
      let c = 0;
      for (let x = 195; x < W; x++) {
        const [rr, gg, bb] = RGB(x, y); const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb);
        if (mx >= 6 && mx <= 75 && mx - mn <= 14) c++;
      }
      if (c > bestC) { bestC = c; bestY = y; }
    }
    // expand contiguous neutral core rows
    let lo = bestY, hi = bestY;
    const countAt = (y) => { let c = 0; for (let x = 195; x < W; x++) { const [rr, gg, bb] = RGB(x, y); const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb); if (mx >= 6 && mx <= 75 && mx - mn <= 14) c++; } return c; };
    while (lo > y0 && countAt(lo - 1) > 0.55 * bestC) lo--;
    while (hi < y1 - 1 && countAt(hi + 1) > 0.55 * bestC) hi++;
    const baseY = (lo + hi) / 2 + 6; // foot anchor: sole contact sits ~6 source px below grey-line centre (validated vs d02a325 support=0)
    baseYs.push(baseY);
    const midY = (lo + hi) / 2;
    for (let y = Math.max(45, Math.round(midY) - 11); y <= Math.min(H - 1, Math.round(midY) + 11); y++) {
      for (let x = 195; x < W; x++) {
        const i = px(x, y); const r = d[i], g = d[i + 1], b = d[i + 2]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx >= 6 && mx <= 85 && mx - mn <= 15) { d[i] = d[i + 1] = d[i + 2] = 0; }
      }
    }
  }
  // Remove flat-gray bottom-right watermark mark pixels on the last SW frame (raw coords, behind figure).
  if (clip !== 'death') {
    const clearGrayBox = (x0, y0, x1, y1) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = px(x, y); const r = d[i], g = d[i + 1], b = d[i + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx - mn <= 20 && mx >= 50 && mx <= 198) { d[i] = d[i + 1] = d[i + 2] = 0; }
      }
    };
    clearGrayBox(1470, 780, 1540, 852);       // lower-right 4-point mark behind hand/staff
    if (clip === 'attack' || clip === 'hit') clearGrayBox(1390, 705, 1445, 770); // mark behind head
  }
  return { rowCenters, baseYs };
}

/** Label 8-connected foreground components (max RGB > 22) and assign pixels to frame keys r*8+c. */
function assignFrames(png, rowCenters, rowAnchors) {
  const { width: W, height: H, data: d } = png;
  const N = W * H;
  const on = (p) => Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) > 22;
  const compId = new Int32Array(N);
  const queue = new Int32Array(N);
  const comps = [null];
  let n = 0;
  for (let p = 0; p < N; p++) {
    if (compId[p] || !on(p)) continue;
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
          const nx = x + dx; if (nx < 0 || nx >= W) continue;
          const np = ny * W + nx;
          if (compId[np] || !on(np)) continue;
          compId[np] = n; queue[qt++] = np;
        }
      }
    }
    comps.push({ area, minX, minY, maxX, maxY, cx: sumX / area, cy: sumY / area, row: 0 });
  }
  const owner = new Int32Array(N).fill(-1);
  const rowOfY = (cy) => { let r = 0, bd = Infinity; for (let k = 0; k < 5; k++) { const dd = Math.abs(cy - rowCenters[k]); if (dd < bd) { bd = dd; r = k; } } return r; };
  const nearestAnchor = (r, cx) => { let k = 0, bd = Infinity; for (let j = 0; j < 8; j++) { const dd = Math.abs(cx - rowAnchors[r][j]); if (dd < bd) { bd = dd; k = j; } } return k; };
  for (let cid = 1; cid <= n; cid++) {
    const c = comps[cid];
    const r = rowOfY(c.cy); c.row = r; c.anchors = rowAnchors[r];
    // Count pixels near each frame anchor core (radius 38) to detect physically merged frames.
    const near = new Array(8).fill(0);
    const coreR = 38;
    for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
      const p = y * W + x; if (compId[p] !== cid) continue;
      for (let k = 0; k < 8; k++) if (Math.abs(x - c.anchors[k]) <= coreR) { near[k]++; break; }
    }
    let k0 = -1, k1 = -1;
    for (let k = 0; k < 8; k++) if (near[k] >= 30) { if (k0 < 0) k0 = k; k1 = k; }
    if (c.area < 600) {
      // Small detached fragment (dust/tip/debris): nearest frame anchor in x wins (row stays centroid-assigned).
      const bk = nearestAnchor(r, c.cx);
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
        const p = y * W + x; if (compId[p] === cid) owner[p] = r * 8 + bk;
      }
      continue;
    }
    if (k0 >= 0 && k0 !== k1) {
      // Merged component: split by vertical seams at minimum column density between consecutive anchors.
      const col = new Int32Array(c.maxX + 1);
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) if (compId[y * W + x] === cid) col[x]++;
      const seams = [];
      for (let k = k0; k < k1; k++) {
        const lo = Math.max(c.minX, Math.floor(c.anchors[k] + 25));
        const hi = Math.min(c.maxX, Math.ceil(c.anchors[k + 1] - 25));
        let mn = Infinity;
        for (let x = lo; x <= hi; x++) if (col[x] < mn) mn = col[x];
        let x = lo;
        while (x <= hi && col[x] > mn + 3) x++;
        seams.push(x);
      }
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
        const p = y * W + x; if (compId[p] !== cid) continue;
        let k = k0;
        for (let j = 0; j < seams.length; j++) if (x >= seams[j]) k = k0 + j + 1;
        owner[p] = r * 8 + k;
      }
    } else {
      const k = nearestAnchor(r, c.cx);
      for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) {
        const p = y * W + x; if (compId[p] === cid) owner[p] = r * 8 + k;
      }
    }
  }
  return owner;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const files = findSheetFiles(opts);
  const metaPath = opts.meta || 'assets/sprites/characters/spearman/atlas.json';
  const oldMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const sheets = {};
  for (const clip of CLIPS) {
    const png = loadImagePng(files[clip]);
    const meta = cleanSheet(png, clip);
    sheets[clip] = { png, ...meta };
    console.log('Loaded ' + clip + ' ' + png.width + 'x' + png.height + ' baselines=' + meta.baseYs.map(v => v.toFixed(1)).join('/'));
  }
  // Per-row frame x anchors from the clean idle sheet (8 figure components per row, sorted by bbox centre).
  const idle = sheets.idle;
  // derive anchors by scanning foreground column clusters per row (baseline already stripped)
  const anchors = [];
  for (let r = 0; r < 5; r++) {
    const y0 = Math.max(45, Math.round(idle.baseYs[r] - 160)), y1 = Math.min(idle.png.height, Math.round(idle.baseYs[r] + 20));
    const cols = [];
    for (let x = 195; x < idle.png.width; x++) {
      let c = 0; for (let y = y0; y < y1; y++) { const i = (y * idle.png.width + x) * 4; if (Math.max(idle.png.data[i], idle.png.data[i + 1], idle.png.data[i + 2]) > 22) c++; }
      cols.push(c);
    }
    const runs = []; let s = -1;
    for (let i = 0; i <= cols.length; i++) {
      const on = i < cols.length && cols[i] > 1;
      if (on && s < 0) s = i; else if (!on && s >= 0) { if (i - s >= 10) runs.push([s + 195, i + 195]); s = -1; }
    }
    let merged = [];
    for (const [a, b] of runs) { if (merged.length && a - merged[merged.length - 1][1] < 8) merged[merged.length - 1][1] = b; else merged.push([a, b]); }
    while (merged.length < 8) { let idx = 0, bw = -1; for (let k = 0; k < merged.length; k++) { const w = merged[k][1] - merged[k][0]; if (w > bw) { bw = w; idx = k; } } const [a, b] = merged[idx]; merged.splice(idx, 1, [a, (a + b) >> 1], [((a + b) >> 1) + 1, b]); }
    while (merged.length > 8) { let idx = 0, bg = Infinity; for (let k = 0; k < merged.length - 1; k++) { const g = merged[k + 1][0] - merged[k][1]; if (g < bg) { bg = g; idx = k; } } merged[idx][1] = merged[idx + 1][1]; merged.splice(idx + 1, 1); }
    anchors.push(merged.map(([a, b]) => (a + b) / 2));
  }
  console.log('Row frame anchors derived from idle');
  // Extract raw cells per clip/row/col using component-owned masks.
  const rawCells = {};
  for (const clip of CLIPS) {
    const sh = sheets[clip];
    const owner = assignFrames(sh.png, sh.rowCenters, anchors);
    const W = sh.png.width, H = sh.png.height;
    const cells = [];
    for (let r = 0; r < 5; r++) {
      const row = [];
      for (let c = 0; c < 8; c++) {
        const key = r * 8 + c;
        let minX = W, minY = H, maxX = -1, maxY = -1, count = 0;
        for (let y = 0; y < H; y++) for (let x = 195; x < W; x++) {
          if (owner[y * W + x] !== key) continue;
          count++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        if (count < 20) throw new Error('Frame empty ' + clip + ' row' + r + ' f' + c);
        const pad = 3;
        const x0 = Math.max(0, minX - pad), y0 = Math.max(0, minY - pad), x1 = Math.min(W, maxX + pad + 1), y1 = Math.min(H, maxY + pad + 1);
        const tw = x1 - x0, th = y1 - y0;
        const tmp = new PNG({ width: tw, height: th });
        for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
          const gx = x0 + x, gy = y0 + y, gp = gy * W + gx, si = gp * 4, di = (y * tw + x) * 4;
          if (owner[gp] === key) { tmp.data[di] = sh.png.data[si]; tmp.data[di + 1] = sh.png.data[si + 1]; tmp.data[di + 2] = sh.png.data[si + 2]; }
          else { tmp.data[di] = tmp.data[di + 1] = tmp.data[di + 2] = 0; }
          tmp.data[di + 3] = 255;
        }
        const cell = extractCleanCell(tmp, 0, 0, tw, th, ROW_MAP[r].flip, false, false, false); // no glowAlpha: it erodes silver blade/gold art
        row.push({ cell, originY: y0, baseY: sh.baseYs[r], srcRow: r, srcCol: c });
      }
      cells.push(row);
    }
    rawCells[clip] = cells;
    console.log('Extracted ' + clip + ' 5x8 frames');
  }
  // Death SW final has a bottom-right mark; use the clean corresponding SIDE RIGHT final (same flip applied).
  rawCells.death[4][7] = { ...rawCells.death[2][7] };
  // Native resolution: keep source idle S f0 bbox height (no downscale). Runtime normalises
  // by alpha height (spriteAtlases finishBody k = SPRITE_FIG_H_CANVAS/alphaH) and viewer by
  // figurePx, so on-screen/world size is unchanged while detail is preserved.
  const refBh = rawCells.idle[0][0].cell.bh;
  const targetH = opts.figurePx || 64; // standard 64px figurePx (Chief parity); logical size preserved via pxPerUnit=figurePx
  const scale = targetH / refBh;
  console.log('Scale: idle S f0 source height ' + refBh + 'px -> ' + targetH + 'px (scale=' + scale.toFixed(4) + ')');
  // Per-(clip,row) sole-contact correction: median ((originY+by1) - baseY) over that clip/row's
  // 8 frames, so every sheet's own baseline detection error is absorbed locally.
  const rowFixByClip = {};
  for (const clip of ['idle', 'walk', 'attack', 'gather', 'hit', 'death']) {
    rowFixByClip[clip] = [];
    for (let r = 0; r < 5; r++) {
      const res = rawCells[clip][r].map(rc => {
        // main-component sole bottom within the extracted cell (excludes detached spear/dust below feet)
        const cell = rc.cell, W2 = cell.w, H2 = cell.h, seen2 = new Uint8Array(W2 * H2);
        let bestMaxY = rc.originY + cell.by0;
        for (let yy = 0; yy < H2; yy++) for (let xx = 0; xx < W2; xx++) {
          const pp = yy * W2 + xx;
          if (seen2[pp] || cell.rgba[pp * 4 + 3] <= 20) continue;
          const stack = [pp]; seen2[pp] = 1; let mx = yy, cnt = 0;
          while (stack.length) { const cp = stack.pop(); cnt++; const cx2 = cp % W2, cy2 = (cp / W2) | 0; if (cy2 > mx) mx = cy2;
            for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const nx = cx2 + dx, ny = cy2 + dy; if (nx < 0 || ny < 0 || nx >= W2 || ny >= H2) continue; const np = ny * W2 + nx; if (!seen2[np] && cell.rgba[np * 4 + 3] > 20) { seen2[np] = 1; stack.push(np); } } }
          if (cnt > 40) bestMaxY = Math.max(bestMaxY, rc.originY + mx);
          else bestMaxY = bestMaxY; // small comps ignored for sole
          void cnt;
        }
        return bestMaxY - rc.baseY;
      });
      res.sort((a, b) => a - b);
      rowFixByClip[clip].push((res.length ? res[Math.floor(res.length / 2)] : 0) + 1.5 + [0, 0, 0, 0.9, 0][r]);
    }
  }
  console.log('Per-clip sole corrections idle: ' + rowFixByClip.idle.map(v => v.toFixed(1)).join('/'));
  const scaledItems = [];
  for (const clip of ['idle', 'walk', 'attack', 'gather', 'hit', 'death']) {
    for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) {
      const raw = rawCells[clip][r][c]; const cell = raw.cell;
      const rs = resizePreMult(cell, scale);
      despillDarkEdge(rs.rgba, rs.w, rs.h); pruneDarkResidue(rs.rgba, rs.w, rs.h, 8); // edge-band despill + speck prune
      const localFootX = (cell.feetX - cell.bx0) * scale;
      const localFootY = (raw.baseY + rowFixByClip[clip][raw.srcRow] - (raw.originY + cell.by0)) * scale;
      scaledItems.push({ clip, dir: ROW_MAP[r].dir, frame: c, w: rs.w, h: rs.h, rgba: rs.rgba, localFootX, localFootY });
    }
  }
  const clipOrder = Object.keys(oldMeta.clips);
  const clipMetaMap = {};
  for (const c of clipOrder) clipMetaMap[c] = { ...oldMeta.clips[c] };
  const packOpts = {
    id: 'spearman', dir: opts.sheets || '.', prefix: '', out: opts.out,
    index: opts.noIndex ? null : opts.index, era: 'stone_age', role: 'spearman',
    figurePx: targetH, framesPerRow: 8, verify: null, noWatermark: true, replace: [],
  };
  packAndWrite(scaledItems, clipOrder, clipMetaMap, packOpts, {
    id: 'spearman', role: 'spearman', pxPerUnit: targetH, figurePx: targetH,
  });
  console.log('Spearman import complete: 6 clips x 5 dirs x 8 frames = ' + scaledItems.length + ' frames');
}
main();
