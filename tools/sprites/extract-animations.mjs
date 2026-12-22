#!/usr/bin/env bun
// Offline extraction. Only the legacy species importer opts into the game index.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { PNG } from 'pngjs';
import { extractCleanCell, resizePreMult, packAndWrite } from './import-sheet-unit.mjs';

function prepareCats(png) {
  // Suppress navy ground shadows and grey rules before the shared matte flood fill.
  const d = png.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.floor(i / (4 * png.width));
    if (d[i] < 55 && d[i+1] < 55 && d[i+2] < 74 && d[i+2] >= d[i]) {
      if (y % 281 >= 42 && y % 281 <= 104) d[i] = d[i+1] = d[i+2] = 0;
      else if (d[i] >= 22) {
        // Keep the blue-black tiger stripes above the matte threshold.
        d[i] += 24; d[i+1] += 24; d[i+2] += 24;
      }
    }
  }
}

// Muzzles and the following tail overlap in X. Trace a minimum-cost
// vertical seam through the black gap instead of slicing off tail tips.
function seam(png, top, bottom, expected, radius) {
  const width = 2*radius+1, left = expected - radius;
  const back = new Int8Array((bottom - top) * width);
  let prev = new Float64Array(width);
  for (let y = top; y < bottom; y++) {
    const costs = new Float64Array(width);
    for (let x = 0; x < width; x++) {
      let best = prev[x];
      for (const dx of [-1, 1]) {
        if (prev[x+dx] + 1 < best) {
          best = prev[x+dx] + 1;
          back[(y-top)*width+x] = dx;
        }
      }
      const i = (y*png.width + left+x)*4;
      const ink = Math.max(png.data[i], png.data[i+1], png.data[i+2]);
      costs[x] = best + Math.abs(x - radius)/radius + (ink > 22 ? ink : 0);
    }
    prev = costs;
  }
  let x = prev.indexOf(Math.min(...prev));
  const result = new Int32Array(bottom-top);
  for (let y = result.length-1; y >= 0; y--) {
    result[y] = left+x;
    x += back[y*width+x];
  }
  return result;
}

function extract(png, top, bottom, left, right, flip, background) {
  const x0 = Math.min(...left), x1 = Math.max(...right);
  const tile = new PNG({ width: x1-x0, height: bottom-top });
  for (let y = 0; y < tile.height; y++) {
    const src = (y+top)*png.width;
    png.data.copy(tile.data, (y*tile.width + left[y]-x0)*4, (src+left[y])*4, (src+right[y])*4);
  }
  if (background === 'black') return extractCleanCell(tile, 0, 0, tile.width, tile.height, flip);
  const { width: w, height: h } = tile;
  const rgba = new Uint8Array(tile.data.length);
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y*w + (flip ? w-1-x : x))*4;
      if (!tile.data[i+3]) continue;
      rgba.set(tile.data.subarray(i, i+4), (y*w+x)*4);
      bx0 = Math.min(x, bx0); bx1 = Math.max(x, bx1);
      by0 = Math.min(y, by0); by1 = Math.max(y, by1);
    }
  }
  return { w, h, rgba, bx0, by0, bx1, by1, bw: bx1-bx0+1, bh: by1-by0+1 };
}

function coatAnchor(cell, clip, dir, frame) {
  // Anchor on the mass of the coat, not the moving tail tip, hearts or swipe.
  let sum = 0, count = 0, floor = 0;
  for (let y = 0; y < cell.h; y++) {
    let solid = 0;
    for (let x = 0; x < cell.w; x++) {
      const i = (y*cell.w+x)*4;
      if (cell.rgba[i+3] < 128) continue;
      if (cell.rgba[i] > 70 && cell.rgba[i] > cell.rgba[i+2] && cell.rgba[i+1] > 55) {
        sum += x; count++; solid++;
      }
    }
    if (solid > 5) floor = y;
  }
  if (count < 1000) throw new Error(['Missing', clip, dir, frame].join(' '));
  return [sum/count - cell.bx0, floor - cell.by0 + 1];
}

const gameDirs = ['S', 'N', 'W', 'NW', 'SW'];
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function validName(name) {
  check(typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name) && !(name in Object.prototype), 'Invalid name: ' + name);
}
function bounds(spec, limit, start, axis) {
  if (!Array.isArray(spec)) {
    check(Number.isInteger(spec) && spec > 0 && spec <= limit-start, 'Invalid ' + axis + ' count');
    spec = Array.from({ length: spec+1 }, (_, i) => start + Math.round(i*(limit-start)/spec));
  }
  check(spec.length >= 2 && spec.every((v,i) => Number.isInteger(v) && v >= 0 && v <= limit && (!i || v > spec[i-1])), 'Invalid ' + axis + ' pixel bounds');
  return spec;
}
function options(obj, allowed) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj), 'Expected config object');
  for (const key of Object.keys(obj)) check(allowed.includes(key), 'Unknown setting: ' + key);
}

export function extractSheets(config, base) {
  const shared = ['rows','cols','gutter','flip','background','seam','replace','fps','loop'];
  options(config, [...shared, 'id','dirs','clips','scale','profile']);
  const { id = 'animation', scale = 1, profile } = config;
  validName(id);
  check(profile === undefined || profile === 'big-cats', 'Unknown profile');
  check(Number.isFinite(scale) && scale > 0, 'Invalid scale');
  check(config.clips && !Array.isArray(config.clips) && Object.keys(config.clips).length, 'No clips');
  const items = [], warnings = [], clips = {};
  let dirs = config.dirs, pixels = 0;
  for (const [clip, spec] of Object.entries(config.clips)) {
    validName(clip);
    options(spec, [...shared, 'source']);
    const { rows = 1, cols, source, gutter = 0, flip = [], seam: radius = 0, replace = {}, fps = 8, loop = true, background = 'auto' } = { ...config, ...spec };
    check(Number.isFinite(fps) && fps > 0 && typeof loop === 'boolean', 'Invalid fps or loop for ' + clip);
    check(typeof source === 'string' && source.length, 'Missing source for ' + clip);
    const png = PNG.sync.read(fs.readFileSync(path.resolve(base, source)));
    check(Number.isInteger(gutter) && gutter >= 0 && gutter < png.width && !(gutter && Array.isArray(cols)), 'Invalid gutter; use first cols bound instead');
    const ys = bounds(rows, png.height, 0, 'rows'), xs = bounds(cols, png.width, gutter, 'cols');
    const frames = xs.length-1;
    dirs ??= ys.length === 2 ? ['S'] : ys.slice(1).map((_,i) => 'row'+i);
    check(Array.isArray(dirs) && dirs.length === ys.length-1 && new Set(dirs).size === dirs.length, 'Expected a unique direction per row');
    dirs.forEach(validName);
    check(Array.isArray(flip) && flip.every(d => dirs.includes(d)), 'Invalid flip directions');
    check(items.length + frames*dirs.length <= 10000, 'Too many frames');
    check(['auto','alpha','black'].includes(background), 'Invalid background');
    const mode = background === 'auto' ? (png.data.some((v,i) => i%4 === 3 && v < 255) ? 'alpha' : 'black') : background;
    check(Number.isInteger(radius) && radius >= 0 && (!radius || (mode === 'black' && xs.every((x,i) => !i || x-xs[i-1] > 2*radius))), 'Invalid seam radius or background');
    if (profile === 'big-cats') {
      check(png.width === 2688 && png.height === 1512 && mode === 'black', 'Expected 2688x1512 black big-cat sheet');
      prepareCats(png);
    }
    check(replace && typeof replace === 'object' && !Array.isArray(replace), 'Invalid replace map');
    for (const [key, col] of Object.entries(replace)) {
      const [dir, f] = key.split(':');
      check(dirs.includes(dir) && key === dir+':'+Number(f) && [Number(f),col].every(v => Number.isInteger(v) && v >= 0 && v < frames), 'Invalid replacement: '+key);
    }
    clips[clip] = { frames, loop, duration: frames/fps, fps };
    for (const [row, dir] of dirs.entries()) {
      const top = ys[row], bottom = ys[row+1];
      const cuts = xs.map((x,i) => radius && i && i < frames ? seam(png, top, bottom, x, radius) : new Int32Array(bottom-top).fill(x));
      for (let frame = 0; frame < frames; frame++) {
        const label = [clip,dir,frame].join('/');
        const col = replace[dir+':'+frame] ?? frame;
        const cell = extract(png, top, bottom, cuts[col], cuts[col+1], flip.includes(dir), mode);
        check(cell.bw > 0 && cell.bh > 0, 'Empty cell: '+label);
        if (!cell.bx0 || !cell.by0 || cell.bx1 === cell.w-1 || cell.by1 === cell.h-1) warnings.push('Possible cutoff at cell edge: '+label);
        const [x,y] = profile ? coatAnchor(cell, clip, dir, frame) : [cell.bw/2,cell.bh];
        pixels += Math.max(1, Math.round(cell.bw*scale))*Math.max(1, Math.round(cell.bh*scale));
        check(pixels <= 64000000, 'Output too large; reduce scale');
        const scaled = resizePreMult(cell, scale);
        check(scaled.rgba.some((v,i) => i%4 === 3 && v), 'Empty after scaling: '+label);
        items.push({ ...scaled, clip, dir, frame,
          localFootX: Math.round(x * scaled.w / cell.bw), localFootY: Math.round(y * scaled.h / cell.bh) });
      }
    }
  }
  return { id, items, clips, dirs, warnings };
}

function savePng(file, png) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png), { flag: 'wx' });
}

function exportSheets(out, { id, items, clips, dirs, warnings }) {
  const columns = Math.max(...Object.values(clips).map(c => c.frames));
  const rows = Object.keys(clips).length * dirs.length;
  const w = Math.max(...items.map(it => it.w))+8, h = Math.max(...items.map(it => it.h))+8;
  check(columns*w*rows*h <= 64000000, 'Preview too large; reduce scale or split clips');
  const preview = new PNG({ width: columns*w, height: rows*h });
  for (let y = 0; y < preview.height; y++) {
    for (let x = 0; x < preview.width; x++) {
      const i = (y*preview.width+x)*4;
      const shade = ((x>>3) + (y>>3)) % 2 ? 126 : 160;
      preview.data.fill(shade,i,i+3);
      preview.data[i+3] = 255;
    }
  }
  if (dirs.length === 5 && gameDirs.every(d => dirs.includes(d))) {
    packAndWrite(items, Object.keys(clips), clips, { out }, { id, role: id, figurePx: 64, pxPerUnit: 64 });
  }
  const frames = items.map(it => {
    const { clip, dir, frame, rgba } = it;
    const file = ['frames',clip,dir,frame+'.png'].join('/');
    savePng(path.join(out,file), { width: it.w, height: it.h, data: Buffer.from(rgba) });
    const row = Object.keys(clips).indexOf(clip)*dirs.length + dirs.indexOf(dir);
    const left = frame*w + Math.floor((w-it.w)/2), top = row*h + h-it.h-4;
    for (let y = 0; y < it.h; y++) {
      for (let x = 0; x < it.w; x++) {
        const src = (y*it.w+x)*4, dst = ((top+y)*preview.width+left+x)*4;
        const alpha = rgba[src+3]/255;
        for (let c = 0; c < 3; c++) preview.data[dst+c] = Math.round(rgba[src+c]*alpha+preview.data[dst+c]*(1-alpha));
      }
    }
    return { clip, dir, frame, file, w: it.w, h: it.h, pivot: { x: it.localFootX, y: it.localFootY } };
  });
  savePng(path.join(out,'preview.png'), preview);
  fs.writeFileSync(path.join(out,'manifest.json'), JSON.stringify({ id, dirs, clips, frames, warnings }, null, 2)+'\n', { flag: 'wx' });
  if (warnings.length) console.warn(warnings.length + ' warnings (see manifest.json): ' + warnings[0]);
  console.log('Exported '+items.length+' frames to '+out);
}

function main() {
  const grid = ['source','rows','cols','clip','background','fps','dirs','flip','scale','gutter','id'];
  const options = Object.fromEntries([...grid,'config','source-dir','out'].map(k => [k,{ type: 'string' }]));
  const { values: a } = parseArgs({ options: { ...options, help: { type: 'boolean', short: 'h' } } });
  if (a.help) {
    console.log(`bun tools/sprites/extract-animations.mjs --source walk.png --cols 8 --rows 1 --clip walk --out ./walk-export
bun tools/sprites/extract-animations.mjs --config tools/sprites/examples/lion.json --source-dir ~/Downloads --out ./lion-export

Grid options: --rows 1 --clip animation --id animation --fps 8 --scale 1 --gutter 0
  --background auto|black|alpha   auto uses alpha if any pixel is nonopaque
  --dirs S,N,W,NW,SW             comma-separated output direction per row
  --flip W,NW,SW                 horizontally mirror selected output directions
Config sources resolve relative to the JSON unless --source-dir is supplied.
Output must be a new or empty directory. Writes transparent frames, manifest.json,
preview.png and atlas.png/json for the five game directions. Never updates the index.
See tools/sprites/README.md for custom bounds, timing and corrections.`);
    return;
  }
  check(a.out, 'Specify --out <new or empty directory>');
  const out = path.resolve(a.out);
  check(!fs.existsSync(out) || (fs.statSync(out).isDirectory() && !fs.readdirSync(out).length), 'Output must be a new or empty directory: '+out);
  let config, base = process.cwd();
  if (a.config) {
    check(grid.every(k => !(k in a)), 'Use either --config or grid options, not both');
    config = JSON.parse(fs.readFileSync(a.config,'utf8'));
    base = a['source-dir'] ?? path.dirname(a.config);
  } else {
    check(a.source && a.cols && !a['source-dir'], 'Specify --source and --cols, or --config (see --help)');
    config = { id: a.id, rows: Number(a.rows ?? 1), cols: Number(a.cols), gutter: Number(a.gutter ?? 0),
      dirs: a.dirs?.split(','), flip: a.flip?.split(','), background: a.background, scale: Number(a.scale ?? 1),
      clips: { [a.clip ?? 'animation']: { source: a.source, fps: Number(a.fps ?? 8) } } };
  }
  exportSheets(out, extractSheets(config, base));
}

if (import.meta.main) {
  try { main(); }
  catch (err) { console.error('Extraction failed: '+err.message); process.exitCode = 1; }
}
