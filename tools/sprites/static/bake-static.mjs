#!/usr/bin/env bun
// bake-static.mjs - A3-static: static GLB (vehicles/ships/aircraft/buildings/trees/props) -> baked atlas (compact-atlas/1, kind 'static').
// Browser side: static/page.js (three + GLTFLoader, same lights + 2:1 iso camera EL=atan(0.5) as the character bake).
// Node side: this file. Shared helpers (PNG codec, shelf packer) come from ../bake-core.mjs, stylize from ../stylize.mjs.
// Per-category options (pivot, size) live in static-options.mjs.
//
// Modes (by category):
//  - dir8     vehicles/ships/aircraft: 8 directions S,SW,W,NW,N,NE,E,SE (NO mirroring). 1 frame each.
//             FRONT OF MODEL = +Z in GLB space (camera 'S' sits on +Z, so S shows the front; N shows the back).
//             Camera azimuth convention = rig/rigscene.js DIRS (az 0 = camera at +Z, az PI/2 = camera at +X).
//  - building 1 view 'SW' (az PI/4 = the game's tile axes: tile +x -> screen right-down, +y -> left-down).
//             Scale fitted so the GLB base (min-y footprint rectangle, GLB x/z) fits the footprint diamond of
//             CIV_BUILDINGS[id].footprint (w,h) at bakeScale S: diamond width=(w+h)*HALF_W*S, height=(w+h)*HALF_H*S
//             (HALF_W/HALF_H from js/renderer/iso.js). Rendered at 2x then downsampled. Pivot = diamond centre.
//  - variants trees/props: 1 view 'SW', 3 model yaw variants 0/120/240 deg as frames of clip 'static' (frame i).
// Pivot = ground point G at the cell centre (the camera targets it; yaw variants rotate about it):
//  - pivot 'bbox'  (default) ground centre of the GLB bbox.
//  - pivot 'trunk' (trees)   trunk base found in page.js (narrowest lower trunk slice, followed down to the ground), so an
//                            asymmetric canopy, root flare or detached log does not move the root between variants.
// Clipping is checked per frame (opaque pixel touching the cell border) and reported; the atlas is trimmed per frame
// (offsetX/Y). Each frame carries pivotInRect (root inside the rect) and heightPx (= pivotInRect.y, root to top).
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');
const COMPACT = resolve(HERE, '..');
const REL = 'tools/sprites/static/';
const { packShelf, pngDecode, pngEncode } = await import(pathToFileURL(join(COMPACT, 'bake-core.mjs')).href);
const { stylizeRgba } = await import(pathToFileURL(join(COMPACT, 'stylize.mjs')).href);
const ISO = await import(pathToFileURL(join(REPO, 'js/renderer/iso.js')).href); // TILE_W, TILE_H, HALF_W, HALF_H
const EL = Math.atan(0.5), PI = Math.PI;

export const DIR8 = [
  { name: 'S', az: 0 }, { name: 'SW', az: PI / 4 }, { name: 'W', az: PI / 2 }, { name: 'NW', az: 3 * PI / 4 },
  { name: 'N', az: PI }, { name: 'NE', az: 5 * PI / 4 }, { name: 'E', az: 3 * PI / 2 }, { name: 'SE', az: 7 * PI / 4 },
];
export const STYLE_A = { toon: 3, contrast: 1.1, saturation: 1.15, unsharp: 0.4, outlinePx: 0.8 };
export const MODE = { vehicles: 'dir8', ships: 'dir8', aircraft: 'dir8', buildings: 'building', trees: 'variants', props: 'variants' };
export const VARIANT_DEG = [0, 120, 240];

// ---- projection (same as the browser ortho camera; used for planning the cell, fit and pivot) ----
function viewBasis(az) { // right, up of the camera for az (camera dir d = (sin az cos EL, sin EL, cos az cos EL))
  const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(EL), ce = Math.cos(EL);
  return { r: [ca, 0, -sa], u: [-sa * se, ce, -ca * se] };
}
const rotY = (p, a) => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function viewXY(p, az) { const B = viewBasis(az); return [dot(p, B.r), dot(p, B.u)]; }
function boxCorners(info, baseOnly) {
  const { min, max, G } = info; const out = [];
  const ys = baseOnly ? [min[1]] : [min[1], max[1]];
  for (const x of [min[0], max[0]]) for (const y of ys) for (const z of [min[2], max[2]]) out.push([x - G[0], y - G[1], z - G[2]]);
  return out;
}

async function openPage() {
  const srv = Bun.serve({ port: 0, async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === '/__abs') { const f = Bun.file(u.searchParams.get('p')); return (await f.exists()) ? new Response(f) : new Response('nf', { status: 404 }); }
    const f = Bun.file(join(REPO, decodeURIComponent(u.pathname)));
    return (await f.exists()) ? new Response(f) : new Response('nf', { status: 404 });
  } });
  const base = 'http://localhost:' + srv.port + '/';
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + REL + 'page.html');
  await page.waitForFunction('window.apiReady === true', null, { timeout: 60000 });
  return { srv, browser, page, base, errs };
}

// Bake one static GLB. o = { glb, out, category, id, bakeScale=1, pxPerUnit=100, heightPx?, maxCell=512, footprint?,
//   pivot='bbox'|'trunk' } (defaults per category: static-options.mjs)
export async function bakeStaticCat(o) {
  const mode = MODE[o.category];
  if (!mode) throw new Error('bakeStaticCat: category ' + o.category + ' is not static');
  const log = o.log || (() => {});
  const t0 = performance.now();
  let footprint = o.footprint || null, bakeScale = o.bakeScale || 1;
  if (mode === 'building') {
    if (!footprint) {
      const civ = await import(pathToFileURL(join(REPO, 'js/config/civUnits.js')).href);
      const b = civ.CIV_BUILDINGS.find(x => x.id === o.id);
      if (!b) throw new Error('no CIV_BUILDINGS entry for building id ' + o.id);
      footprint = { w: b.footprint.w, h: b.footprint.h };
    }
  }
  const B = await openPage();
  let info;
  try {
    const pivot = o.pivot || 'bbox';
    info = await B.page.evaluate(([u, part, lo]) => window.api.load(u, part, lo), [absUrl(B, o.glb), o.spinPart ? { ...o.spinPart, path: absUrl(B, o.spinPart.path) } : null, { pivot }]);
    if (pivot === 'trunk') log('trunk base', JSON.stringify(info.root));
    // ---- plan specs (dir, az, rot) ----
    let specs, k = o.heightPx ? o.heightPx / info.size[1] : (o.pxPerUnit || 100), extra = {};
    if (o.spinPart) { specs = []; for (let i = 0; i < 8; i++) specs.push({ dir: DIR8[i].name, az: DIR8[i].az, clip: 'static', frame: 0, partAngle: 0 }); for (let f = 0; f < 4; f++) for (const d of DIR8) specs.push({ dir: d.name, az: d.az, clip: 'move', frame: f, partAngle: f * PI / 2 }); }
    else if (o.standalonePart) specs = DIR8.map(d => ({ dir: d.name, az: d.az, clip: 'static', frame: 0 }));
    if (!o.spinPart && !o.standalonePart && mode === 'dir8') specs = DIR8.map((d, i) => ({ dir: d.name, az: d.az, rot: 0, frame: i }));
    else if (!o.spinPart && !o.standalonePart && mode === 'variants') specs = VARIANT_DEG.map((deg, i) => ({ dir: 'SW', az: PI / 4, rot: deg * PI / 180, frame: i, rotDeg: deg }));
    else if (!o.spinPart && !o.standalonePart) specs = [{ dir: 'SW', az: PI / 4, rot: 0, frame: 0 }];
    if (mode === 'building') {
      // fit base rectangle (GLB x/z at y=min) into the footprint diamond (width (w+h)*HALF_W*S, height (w+h)*HALF_H*S)
      const W = (footprint.w + footprint.h) * ISO.HALF_W * bakeScale, H = (footprint.w + footprint.h) * ISO.HALF_H * bakeScale;
      const bc = boxCorners(info, true).map(p => viewXY(p, PI / 4));
      const hw1 = Math.max(...bc.map(v => Math.abs(v[0]))), hh1 = Math.max(...bc.map(v => Math.abs(v[1])));
      k = Math.min(W / 2 / hw1, H / 2 / hh1);
      extra = { diamond: { width: W, height: H }, footprint, pxPerTile: ISO.TILE_W * bakeScale, fit: { hw1, hh1 } };
    }
    // ---- cell size from all frames' projected extents (1x px) ----
    const plan = (kk) => {
      let ext = 0;
      for (const s of specs) for (const p of boxCorners(info, false)) { const v = viewXY(rotY(p, s.rot || 0), s.az); ext = Math.max(ext, Math.abs(v[0]) * kk, Math.abs(v[1]) * kk); }
      let C = Math.ceil(2 * ext * 1.08) + 4; if (C % 2) C++; return C;
    };
    let C = plan(k);
    if (C > (o.maxCell || 512)) { k = k * (o.maxCell || 512) / C; C = plan(k); if (C > (o.maxCell || 512)) C = o.maxCell || 512; }
    if (!(C > 0)) throw new Error('invalid cell ' + C + ' plan ' + plan(k));
    // ---- render + stylize each frame ----
    const cells = [];
    for (const s of specs) {
      const url = await B.page.evaluate(([az, rot, kk, c, pa]) => window.api.render(az, rot, kk, c, pa), [s.az, s.rot || 0, k, C, s.partAngle || 0]);
      const im = pngDecode(url);
      if (im.w !== C || im.h !== C) throw new Error('frame size mismatch cell=' + C + ' bbox=' + JSON.stringify(info));
      const rgba = new Uint8Array(im.d.buffer, im.d.byteOffset, im.d.byteLength).slice();
      const rawSpan = measure(rgba, C).maxSpan; // geometry width before stylize (outline would widen it)
      stylizeRgba(rgba, C, C, STYLE_A);
      cells.push({ ...s, rgba, rawSpan });
    }
    if (B.errs.length) throw new Error('page error: ' + B.errs[0]);
    return finish(o, { info, cells, C, k, mode, extra, t0, log });
  } finally {
    await B.browser.close(); B.srv.stop(true);
  }
}

function measure(rgba, C) {
  let x0 = C, y0 = C, x1 = -1, y1 = -1, clipped = false, maxSpan = 0, area = 0;
  for (let y = 0; y < C; y++) {
    let rx0 = -1, rx1 = -1;
    for (let x = 0; x < C; x++) {
      const a = rgba[(y * C + x) * 4 + 3];
      if (a > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (x === 0 || y === 0 || x === C - 1 || y === C - 1) clipped = true; }
      if (a >= 128) { area++; if (rx0 < 0) rx0 = x; rx1 = x; }
    }
    if (rx0 >= 0) maxSpan = Math.max(maxSpan, rx1 - rx0 + 1);
  }
  return { box: x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 }, clipped, maxSpan, area };
}

function finish(o, { info, cells, C, k, mode, extra, t0, log }) {
  mkdirSync(o.out, { recursive: true });
  const items = [];
  for (const c of cells) {
    const m = measure(c.rgba, C);
    if (!m.box) throw new Error('empty static render ' + c.dir + '#' + c.frame);
    c.m = m;
    const w = m.box.x1 - m.box.x0, h = m.box.y1 - m.box.y0, crop = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) crop.set(c.rgba.subarray(((y + m.box.y0) * C + m.box.x0) * 4, ((y + m.box.y0) * C + m.box.x1) * 4), y * w * 4);
    c.crop = crop; c.w = w; c.h = h;
    items.push(c);
  }
  const pk = packShelf(items);
  const atlas = new Uint8Array(pk.W * pk.H * 4), frames = [];
  for (const it of items) {
    const p = pk.pos.get(it);
    for (let y = 0; y < it.h; y++) atlas.set(it.crop.subarray(y * it.w * 4, (y + 1) * it.w * 4), ((p.y + y) * pk.W + p.x) * 4);
    frames.push({ clip: it.clip || 'static', dir: it.dir, frame: it.frame, rot: it.rotDeg !== undefined ? it.rotDeg : 0, x: p.x, y: p.y, w: it.w, h: it.h,
      offsetX: it.m.box.x0, offsetY: it.m.box.y0, pivot: { x: C / 2, y: C / 2 }, pivotInRect: { x: +(C / 2 - it.m.box.x0).toFixed(2), y: +(C / 2 - it.m.box.y0).toFixed(2) },
      heightPx: +(C / 2 - it.m.box.y0).toFixed(2), clipped: it.m.clipped, measuredWidth: it.rawSpan });
  }
  const dirs = [...new Set(cells.map(c => c.dir))];
  const clips = cells.some(c => c.clip === 'move') ? { static: 1, move: 4 } : { static: cells.length };
  if (!cells.some(c => c.clip === 'move')) for (const f of frames) f.frame = f.frame;
  const json = { schema: 'compact-atlas/1', kind: 'static', mode, category: o.category, id: o.id || null, cell: { w: C, h: C }, pxPerUnit: +k.toFixed(4),
    bboxSize: info.size, worldSize: info.size, frontAxis: '+Z', pivot: info.root ? 'trunk base (cell centre)' : 'ground centre of GLB bbox (cell centre)', image: 'atlas.png', size: { w: pk.W, h: pk.H },
    dirs, clips, frames, mirror: null, stylize: { style: 'A', ...STYLE_A }, bakeScale: mode === 'building' ? (o.bakeScale || 1) : undefined, ...extra };
  if (mode === 'building') json.pivotNote = 'diamond centre (footprint centre projected)';
  if (info.root) { // trunk base in GLB units relative to the bbox ground centre (x/z), and the trunk slice used (fractions of height)
    const bx = (info.min[0] + info.max[0]) / 2, bz = (info.min[2] + info.max[2]) / 2;
    json.root = { mode: 'trunk', offsetFromBboxCentre: [+(info.G[0] - bx).toFixed(4), +(info.G[2] - bz).toFixed(4)], slice: info.root.slice };
  }
  writeFileSync(join(o.out, 'atlas.png'), pngEncode(pk.W, pk.H, atlas));
  writeFileSync(join(o.out, 'atlas.json'), JSON.stringify(json, null, 1));
  const clipped = frames.filter(f => f.clipped).length;
  const ms = Math.round(performance.now() - t0);
  log('baked', o.category + '/' + (o.id || ''), 'cell', C, 'px/unit', +k.toFixed(2), 'frames', frames.length, 'atlas', pk.W + 'x' + pk.H, 'clipped', clipped, ms + 'ms');
  return { atlas: { w: pk.W, h: pk.H, json: join(o.out, 'atlas.json') }, cell: C, pxPerUnit: k, frames: frames.length, clipped, json, cells: cells.map(c => ({ clip: c.clip || 'static', dir: c.dir, frame: c.frame, rgba: c.rgba, C, m: c.m })), ms };
}

// ---- review contact sheet: frames side by side on dark bg, pivot marked (red) ----
export function contactSheet(cells, C, outPath) {
  const pad = 6, n = cells.length, W = n * (C + pad) + pad, H = C + 2 * pad;
  const png = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { png[i * 4] = 40; png[i * 4 + 1] = 44; png[i * 4 + 2] = 52; png[i * 4 + 3] = 255; }
  cells.forEach((c, j) => {
    const ox = pad + j * (C + pad), oy = pad;
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const s = (y * C + x) * 4, a = c.rgba[s + 3] / 255; if (a === 0) continue;
      const d = ((oy + y) * W + ox + x) * 4;
      for (let q = 0; q < 3; q++) png[d + q] = Math.round(c.rgba[s + q] * a + png[d + q] * (1 - a));
    }
    const px = ox + Math.floor(C / 2), py = oy + Math.floor(C / 2);
    for (let t = -4; t <= 4; t++) for (const [xx, yy] of [[px + t, py], [px, py + t]]) { const d = (yy * W + xx) * 4; png[d] = 255; png[d + 1] = 0; png[d + 2] = 0; }
    png[((oy) * W + ox) * 4 + 1] = 200; // cell corner marker (keeps the cell border visible)
  });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, PNG.sync.write({ width: W, height: H, data: Buffer.from(png.buffer) }));
  return outPath;
}

function absUrl(B, abs) { return B.base + '__abs?p=' + encodeURIComponent(resolve(abs)); }

// ---- CLI: bun bake-static.mjs --glb <file> --category <vehicles|buildings|trees|...> --id <id> --out <dir> [--sheet <png>]
//      options default to static-options.mjs for the category/id; override with [--bake-scale 1] [--pivot bbox|trunk] [--height-px N]
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const g = (f, d) => { const i = a.indexOf(f); return i < 0 ? d : a[i + 1]; };
  const { staticOptions } = await import(pathToFileURL(join(HERE, 'static-options.mjs')).href);
  const so = staticOptions(g('--category'), g('--id', ''));
  const o = { ...so, glb: resolve(g('--glb')), category: g('--category'), id: g('--id', null), out: resolve(g('--out')), log: console.log };
  if (g('--bake-scale', null)) o.bakeScale = +g('--bake-scale');
  if (g('--pivot', null)) o.pivot = g('--pivot');
  if (g('--height-px', null)) o.heightPx = +g('--height-px');
  const r = await bakeStaticCat(o);
  if (g('--sheet', null)) contactSheet(r.cells, r.cell, resolve(g('--sheet')));
  console.log(JSON.stringify({ atlas: r.atlas, cell: r.cell, frames: r.frames, clipped: r.clipped, pxPerUnit: r.pxPerUnit }));
}
