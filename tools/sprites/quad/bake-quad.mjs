#!/usr/bin/env bun
// bake-quad.mjs - A3-quad driver: quadruped horse (placeholder) and rider+mount ("characters/cavalry_test") bakes.
// Usage:
//   real animal:        bun quad/bake-quad.mjs --glb animals/<id>.glb --id <id> --out <dir>
//   rider + mount:      ... --glb animals/<mount>.glb --id <mount> --rider characters/<unit>.glb [--rider-landmarks <json>] --out <dir>
//   cart (vehicle):     ... --glb animals/<mount>.glb --id <mount> --cart vehicles/<id>.glb [--parts <id>.parts.json] --out <dir>
//   Animal landmarks: <dir of GLB>/<id>.quad-landmarks.json (auto-written on first run, then honoured; see README).
//   Output: <out>/animals/<id>/ | <out>/characters/<unit>/ | <out>/vehicles/<id>/ + <out>/entries.json (glb-assets/1 entry shapes).
// Browser: Playwright chromium (swiftshader) + page.js (three via importmap). Node: stylize A, shelf pack, verify, sheets.
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');

const COMPACT = resolve(HERE, '..');
const { packShelf, pngEncode, greyPng } = await import(pathToFileURL(join(COMPACT, 'bake-core.mjs')).href);
const { stylizeRgba } = await import(pathToFileURL(join(COMPACT, 'stylize.mjs')).href);
const Q = await import(pathToFileURL(join(HERE, 'quadrig.js')).href);
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
// horse cell 112 (not 96): the side-fall death spans ~0.8 units = 80px at 50px/unit and clipped at 96
const GLB = opt('glb', null), ID = opt('id', null), RIDERF = opt('rider', null), RLM = opt('rider-landmarks', null), CART = opt('cart', null), PARTS = opt('parts', null);
if (!GLB) { console.error('bake-quad: --glb animals/<id>.glb is required'); process.exit(2); }
const weapons = [];
if (argv.includes('--weapon')) {
  if (!RIDERF) throw new Error('--weapon requires a rider');
  const attach = JSON.parse(readFileSync(join(COMPACT, 'weapons-src/attach.json'), 'utf8'));
  const gear = JSON.parse(readFileSync(opt('gear', join(HERE, '../unit-gear.json')), 'utf8'));
  for (const [i, arg] of argv.entries()) {
    if (arg !== '--weapon') continue;
    const match = argv[i + 1]?.match(/^(.+)@([RL]_hand)$/);
    if (!match) throw new Error('expected --weapon file.glb@R_hand or @L_hand');
    const [, file, bone] = match, key = basename(file, '.glb');
    if (weapons.some(w => w.key === key)) throw new Error('duplicate weapon: ' + key);
    weapons.push({ ...attach[gear.weaponAttach?.[key] || key], key, bone, file: resolve(file) });
  }
}
const CELL = +opt('cell', CART ? 192 : 112), CCELL = +opt('ccell', 128);
const OUT = resolve(opt('out', join(HERE, 'out'))), REV = resolve(opt('review', join(HERE, 'review')));
mkdirSync(OUT, { recursive: true }); mkdirSync(REV, { recursive: true });
const RIDER = resolve(RIDERF || '.');
const RIDER_LM = RLM ? resolve(RLM) : join(dirname(RIDER), basename(RIDER, '.glb') + '.landmarks.json');
const STYLE_A = { toon: 3, contrast: 1.1, saturation: 1.15, unsharp: 0.4, outlinePx: 0.8 }; // = build-assets.mjs STYLE_A_OPTS.stylize
const DIRS = ['S', 'SW', 'W', 'NW', 'N'], MIRROR = { SE: 'flip(SW)', E: 'flip(W)', NE: 'flip(NW)' };
const CLIPS = {
  horse: [{ name: 'idle', frames: 4, loop: true, duration: 3.2 }, { name: 'walk', frames: 8, loop: true, duration: 1.0 }, { name: 'run', frames: 6, loop: true, duration: 0.6 },
    { name: 'attack', frames: 6, loop: true, duration: 1.2 }, { name: 'death', frames: 3, loop: false, duration: 1.0 }],
  cav: [{ name: 'idle', frames: 4, loop: true, duration: 3.2 }, { name: 'walk', frames: 8, loop: true, duration: 1.0 }, { name: 'attack', frames: 6, loop: true, duration: 1.4 }, { name: 'death', frames: 3, loop: false, duration: 1.0 }],
};
const log = (...a) => console.log('[quad]', ...a);

// ---- server (repo root) + browser
const srv = Bun.serve({ port: 0, async fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === '/__abs') { const f = Bun.file(u.searchParams.get('p')); return (await f.exists()) ? new Response(f) : new Response('nf', { status: 404 }); }
  const f = Bun.file(join(REPO, decodeURIComponent(u.pathname)));
  return (await f.exists()) ? new Response(f) : new Response('nf', { status: 404 });
} });
const base = 'http://localhost:' + srv.port + '/';
const rel = (abs) => base + relative(REPO, abs);
import { relative } from 'node:path';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
const pageErrors = []; page.on('pageerror', e => pageErrors.push(e.message)); page.on('console', m => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()); });
await page.goto(base + relative(REPO, join(HERE, 'bake.html')));
try { await page.waitForFunction('window.apiReady === true', null, { timeout: 60000 }); } catch (e) { console.log('PAGE ERRORS', JSON.stringify(pageErrors.slice(0, 8))); throw e; }

// ---- helpers
const dec = (dataUrl) => { const p = PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64')); return { w: p.width, h: p.height, d: new Uint8Array(p.data) }; };
function bbox(d, w, h) { let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 0) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return n ? { x0, y0, x1, y1, n } : null; }
function crop(d, w, b) { const cw = b.x1 - b.x0 + 1, ch = b.y1 - b.y0 + 1, o = new Uint8Array(cw * ch * 4); for (let y = 0; y < ch; y++) o.set(d.subarray(((y + b.y0) * w + b.x0) * 4, ((y + b.y0) * w + b.x1 + 1) * 4), y * cw * 4); return { w: cw, h: ch, d: o }; }
function blit(dst, dw, src, sw, sh, ox, oy) { for (let y = 0; y < sh; y++) dst.set(src.subarray(y * sw * 4, (y + 1) * sw * 4), ((oy + y) * dw + ox) * 4); }
const flipH = (d, w, h) => { const o = new Uint8Array(d.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o.set(d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (y * w + (w - 1 - x)) * 4); return o; };

// phase of a periodic sample series (one cycle over N frames): angle (deg) of the first harmonic
function phaseDeg(y) { const N = y.length; let a = 0, b = 0; for (let i = 0; i < N; i++) { a += y[i] * Math.cos(2 * Math.PI * i / N); b += y[i] * Math.sin(2 * Math.PI * i / N); } return ((Math.atan2(b, a) * 180 / Math.PI) + 360) % 360; }
const wrap = (d) => ((d % 360) + 540) % 360 - 180;

// Render a whole entry (all clips x 5 dirs x frames). kind: 'horse' | 'cav'
async function renderEntry(kind, C) {
  const frames = {}, feetSeries = {}, hipsErr = [], passes = { color: {}, mask: {}, rider: {} };
  for (const c of CLIPS[kind]) {
    frames[c.name] = [];
    for (let d = 0; d < DIRS.length; d++) {
      const col = [], msk = [], rid = [];
      for (let i = 0; i < c.frames; i++) {
        const u = c.loop ? i / c.frames : i / (c.frames - 1);
        const r = await page.evaluate(([cl, di, uu, CC]) => window.api.frame(cl, di, uu, CC, 'color'), [c.name, d, u, C]);
        const im = dec(r.png);
        if (im.w !== C) throw new Error('size mismatch');
        col.push({ weapons: r.weapons, d: im.d, feet: r.feet, hipsErr: r.hipsErr });
        if (kind === 'cav') {
          const m = await page.evaluate(([cl, di, uu, CC]) => window.api.frame(cl, di, uu, CC, 'mask'), [c.name, d, u, C]);
          msk.push(dec(m.png).d);
          const rr = await page.evaluate(([cl, di, uu, CC]) => window.api.frame(cl, di, uu, CC, 'rider'), [c.name, d, u, C]);
          rid.push(dec(rr.png).d);
        }
        if (d === 0 || d === 2) { (feetSeries[c.name] ||= {}); }
      }
      frames[c.name].push({ col, msk, rid, dir: DIRS[d] });
    }
  }
  return frames;
}
// Retain the full live pass until the saved atlas and metadata have been decoded and checked.
function packWeapon(key, index, C, frames, outDir, clipped) {
  const items = [];
  for (const c of CLIPS.cav) for (const dd of frames[c.name]) for (const [frame, f] of dd.col.entries()) {
    const { png, front, hand } = f.weapons[index];
    const live = dec(png).d;
    stylizeRgba(live, C, C, STYLE_A);
    const b = bbox(live, C, C);
    const meta = { clip: c.name, dir: dd.dir, frame, prop: key, hand, front };
    if (!b) throw new Error('empty weapon: ' + JSON.stringify(meta));
    if (!b.x0 || !b.y0 || b.x1 >= C - 1 || b.y1 >= C - 1) clipped.push(meta);
    items.push({ ...crop(live, C, b), live, meta: { ...meta, offsetX: b.x0, offsetY: b.y0,
      pivot: { x: C / 2, y: +(0.86 * C).toFixed(2) } } });
  }
  const { W, H, pos } = packShelf(items), atlas = new Uint8Array(W * H * 4);
  const records = items.map(it => {
    const { x, y } = pos.get(it);
    blit(atlas, W, it.d, it.w, it.h, x, y);
    return { ...it.meta, x, y, w: it.w, h: it.h };
  });
  const dir = join(outDir, 'weapons', key);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'atlas.png'), pngEncode(W, H, atlas));
  writeFileSync(join(dir, 'atlas.json'), JSON.stringify({ schema: 'compact-weapon-sprites/1', key,
    image: 'atlas.png', size: { w: W, h: H }, cell: { w: C, h: C }, frames: records, bind: [] }, null, 1));
  const saved = PNG.sync.read(readFileSync(join(dir, 'atlas.png')));
  const data = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf8'));
  let minIoU = 1;
  for (const [i, f] of data.frames.entries()) {
    const sprite = crop(saved.data, saved.width, { x0: f.x, y0: f.y, x1: f.x + f.w - 1, y1: f.y + f.h - 1 });
    const placed = new Uint8Array(C * C * 4);
    blit(placed, C, sprite.d, sprite.w, sprite.h, f.offsetX, f.offsetY);
    let intersection = 0, union = 0;
    for (let a = 3; a < placed.length; a += 4) {
      if (placed[a] && items[i].live[a]) intersection++;
      if (placed[a] || items[i].live[a]) union++;
    }
    minIoU = Math.min(minIoU, intersection / union);
    if (!(minIoU >= 0.99)) throw new Error('weapon IoU failure: ' + JSON.stringify(f));
  }
  return { key, frames: records.length, minIoU, clipped: clipped.filter(f => f.prop === key).length };
}

// stylise + bbox/clip check + pack one entry into atlas.png/mask.png/atlas.json
function packEntry(kind, C, frames, outDir, meta) {
  const items = [], clipped = [];
  const rec = [];
  for (const c of CLIPS[kind]) for (const dd of frames[c.name]) for (let i = 0; i < dd.col.length; i++) {
    const f = dd.col[i], rgba = Uint8Array.from(f.d);
    stylizeRgba(rgba, C, C, STYLE_A);
    const b = bbox(rgba, C, C);
    const edge = !b || b.x0 <= 0 || b.y0 <= 0 || b.x1 >= C - 1 || b.y1 >= C - 1;
    if (edge || !b || b.n < 20) clipped.push({ clip: c.name, dir: dd.dir, frame: i, edge, n: b ? b.n : 0 });
    let mk = null;
    if (kind === 'cav') { const mm = dd.msk[i]; mk = new Uint8Array(C * C * 4); for (let k = 0; k < C * C; k++) { const w = mm[4 * k] >= 128 ? 255 : 0; mk[4 * k] = mk[4 * k + 1] = mk[4 * k + 2] = Math.round(Math.round(w / 85) * 85); mk[4 * k + 3] = rgba[4 * k + 3]; } }
    rec.push({ clip: c.name, dir: dd.dir, frame: i, rgba, mk, b, rid: kind === 'cav' ? dd.rid[i] : null, feet: f.feet, hipsErr: f.hipsErr });
  }
  const items_ = rec.map(r => { const cr = crop(r.rgba, C, r.b); const mr = r.mk ? crop(r.mk, C, r.b) : null; return { r, cr, mr, w: cr.w, h: cr.h, it: null }; });
  for (const it of items_) it.it = it;
  const pk = packShelf(items_.map(it => it));
  const atlas = new Uint8Array(pk.W * pk.H * 4), maskAtlas = new Uint8Array(pk.W * pk.H * 4);
  const frameJson = [];
  for (const it of items_) {
    const p = pk.pos.get(it);
    blit(atlas, pk.W, it.cr.d, it.cr.w, it.cr.h, p.x, p.y);
    if (it.mr) blit(maskAtlas, pk.W, it.mr.d, it.mr.w, it.mr.h, p.x, p.y);
    frameJson.push({ clip: it.r.clip, dir: it.r.dir, frame: it.r.frame, x: p.x, y: p.y, w: it.cr.w, h: it.cr.h, offsetX: it.r.b.x0, offsetY: it.r.b.y0, pivot: { x: C / 2, y: +(0.86 * C).toFixed(2) } });
  }
  mkdirSync(outDir, { recursive: true });
  const atlasPng = pngEncode(pk.W, pk.H, atlas);
  const maskPng = greyPng(pk.W, pk.H, kind === 'cav' ? maskAtlas : new Uint8Array(pk.W * pk.H * 4));
  writeFileSync(join(outDir, 'atlas.png'), atlasPng); writeFileSync(join(outDir, 'mask.png'), maskPng);
  const clipsOut = Object.fromEntries(CLIPS[kind].map(c => [c.name, { frames: c.frames, loop: c.loop, duration: c.duration, fps: +(c.frames / c.duration).toFixed(3) }]));
  writeFileSync(join(outDir, 'atlas.json'), JSON.stringify({ schema: 'compact-atlas/1', kind: 'character', style: 'smooth', cell: { w: C, h: C }, image: 'atlas.png', mask: 'mask.png',
    size: { w: pk.W, h: pk.H }, pivot: { x: C / 2, y: +(0.86 * C).toFixed(2), note: 'ground-line pivot in cell px (feet row 86%)' }, dirs: DIRS, mirror: MIRROR,
    clips: clipsOut, frames: frameJson, stylize: STYLE_A, ...meta }, null, 1));
  const rgbaBytes = pk.W * pk.H * 4;
  const sizes = { cell: C, frameCount: rec.length, atlas: { w: pk.W, h: pk.H, pngBytes: atlasPng.length, rgbaBytes, indexedBytes: pk.W * pk.H }, mask: { pngBytes: maskPng.length }, clippedFrames: clipped.length, clipped };
  if (kind === 'cav' && weapons.length) {
    sizes.weapons = weapons.map(({ key }, i) => packWeapon(key, i, C, frames, outDir, clipped));
    sizes.clippedFrames = clipped.length;
    log('weapons', JSON.stringify(sizes.weapons));
  }
  writeFileSync(join(outDir, 'sizes.json'), JSON.stringify(sizes, null, 1));
  return { rec, sizes, clipped, atlasDims: [pk.W, pk.H] };
}
// contact sheet: rows = dirs (per clip block), cols = frames, 2x
function sheet(rec, C, file, clipsList) {
  const S2 = 2 * C, cols = Math.max(...clipsList.map(c => c.frames)), rowsPerClip = DIRS.length, GAP = 6;
  const W = cols * (S2 + GAP) + GAP, H = clipsList.length * (rowsPerClip * (S2 + GAP) + GAP + 14) + GAP;
  const img = new Uint8Array(W * H * 4); for (let i = 0; i < img.length; i += 4) { img[i] = img[i + 1] = img[i + 2] = 212; img[i + 3] = 255; }
  let y0 = GAP;
  for (const c of clipsList) {
    for (let di = 0; di < DIRS.length; di++) for (let f = 0; f < c.frames; f++) {
      const r = rec.find(x => x.clip === c.name && x.dir === DIRS[di] && x.frame === f);
      const ox = GAP + f * (S2 + GAP), oy = y0 + di * (S2 + GAP);
      for (let y = 0; y < S2; y++) for (let x = 0; x < S2; x++) {
        const si = ((y >> 1) * C + (x >> 1)) * 4, di2 = ((oy + y) * W + ox + x) * 4;
        const a = r.rgba[si + 3] / 255, bg = 212;
        for (let k = 0; k < 3; k++) img[di2 + k] = Math.round(r.rgba[si + k] * a + bg * (1 - a));
        img[di2 + 3] = 255;
      }
    }
    y0 += rowsPerClip * (S2 + GAP) + GAP + 14;
  }
  writeFileSync(file, pngEncode(W, H, img));
  return { w: W, h: H, bytes: readFileSync(file).length };
}

// ---- common verification from the pure-JS fit (same code as the browser)
function readGlbPositions(file) {
  const b = readFileSync(file); const jl = b.readUInt32LE(12); const g = JSON.parse(b.subarray(20, 20 + jl).toString());
  const binOff = 20 + jl + 8, acc = g.accessors[0], bv = g.bufferViews[acc.bufferView];
  const raw = new Float32Array(b.buffer.slice(b.byteOffset + binOff + bv.byteOffset, b.byteOffset + binOff + bv.byteOffset + acc.count * 12));
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < raw.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], raw[i + k]); mx[k] = Math.max(mx[k], raw[i + k]); }
  const H = mx[1] - mn[1], cx = (mx[0] + mn[0]) / 2, cz = (mx[2] + mn[2]) / 2;
  const P = new Float32Array(raw.length); for (let i = 0; i < raw.length; i += 3) { P[i] = (raw[i] - cx) / H; P[i + 1] = (raw[i + 1] - mn[1]) / H; P[i + 2] = (raw[i + 2] - cz) / H; }
  return { P, rawH: H, rawL: mx[2] - mn[2], rawW: mx[0] - mn[0] };
}
const legViolations = (P, fit, sk) => {
  const n = P.length / 3; let legV = 0, viol = 0; const bn = Q.BONES;
  for (let v = 0; v < n; v++) {
    if (P[3 * v + 1] >= fit.belly - 0.02) continue;
    legV++;
    let best = 0; for (let k = 1; k < 4; k++) if (sk.skinWeight[4 * v + k] > sk.skinWeight[4 * v + best]) best = k;
    const name = bn[sk.skinIndex[4 * v + best]];
    const q = fit.legs; const lg = LEG_OF(P, v, fit); if (!name.startsWith(lg + '_')) viol++;
  }
  return { legV, viol };
};
function LEG_OF(P, v, fit) { // own leg = the leg label written by skinQuad (quadrant, nearest hip)
  const x = P[3 * v], z = P[3 * v + 2]; const q = fit.legs; let best = null, bd = 1e9;
  for (const l of Q.LEGS) { const L = q[l]; const quad = (L.left ? x > -0.02 : x < 0.02) && (L.fore ? z > fit.zc - 0.02 : z < fit.zc + 0.02); const d = Math.hypot(x - L.hip[0], z - L.hip[2]); if (quad && d < bd) { bd = d; best = l; } }
  return best;
}

// ================= MAIN (A3c) =================
// one job per process (build-assets spawns it).
const AUTO_NOTE = 'AUTO-FIT joints written by bake-quad.mjs (horse-normalised: feet y=0, height 1, centred x/z, front +Z). Correct any joint, then re-run; manual values are honoured.';
const horseFile = resolve(GLB);
const horseId = ID || basename(horseFile).replace(/\.glb$/i, '');
const hlmPath = join(dirname(horseFile), horseId + '.quad-landmarks.json');
let hlm = (existsSync(hlmPath)) ? JSON.parse(readFileSync(hlmPath, 'utf8')) : null;
const stem = (f) => basename(f).replace(/\.glb$/i, '');
const entries = {}, report = { generated: new Date().toISOString(), mode: CART ? 'cart' : RIDERF ? 'rider' : 'animal', jobs: [] };
const sheetFile = (key) => join(REV, key.replace(/\//g, '_') + '.png');
const fileBytes = (dir) => { let n = 0; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); n += e.isDirectory() ? fileBytes(p) : statSync(p).size; } return n; };
// load the horse (for landmarks); real animals without a sidecar use the in-memory auto-fit
async function horseLoad() {
  const info = await page.evaluate(([u, l]) => window.api.loadHorse(u, l), [rel(horseFile), hlm]);
  // the inbox is read-only: the auto-fit is used in memory and printed as a suggested sidecar (save it as hlmPath after checking)
  if (!hlm) { hlm = { note: AUTO_NOTE, belly: info.belly, joints: info.J }; log('no ' + relative(REPO, hlmPath) + ' - using auto-fit joints in memory; suggested sidecar:', JSON.stringify(hlm)); }
  return info;
}
function record(key, kind, clipKind, res, extra) {
  const dir = join(OUT, key);
  entries[key] = { category: key.split('/')[0], dir: key + '/', era: null, kind, clips: Object.fromEntries(CLIPS[clipKind].map(c => [c.name, c.frames])), dirs: DIRS, bytes: fileBytes(dir) };
  const row = { key, frames: res.rec.length, clipped: res.clipped.length, clippedList: res.clipped.slice(0, 10), atlas: res.atlasDims, sizes: res.sizes, ...extra };
  report.jobs.push(row); log(key, 'frames', row.frames, 'clipped', row.clipped, 'atlas', JSON.stringify(res.atlasDims), 'bytes', entries[key].bytes);
  sheet(res.rec, extra.cell, sheetFile(key), CLIPS[clipKind]);
}
async function bakeAnimal() {
  const info = await horseLoad();
  const key = 'animals/' + horseId, fr = await renderEntry('horse', CELL);
  const res = packEntry('horse', CELL, fr, join(OUT, key), { horse: { fixture: relative(REPO, horseFile), heightUnits: 1, rawHeight: +info.rawH.toFixed(3), pxPerUnit: PPU_HORSE, feetRow: 0.86, belly: +info.belly.toFixed(3), landmarks: hlm ? 'manual-or-auto' : 'none' } });
  record(key, 'anim', 'horse', res, { cell: CELL, belly: info.belly, manual: (hlm && hlm.joints) ? Object.keys(hlm.joints).length : 0 });
}
const PPU_HORSE = 50;
async function bakeRider() {
  if (!existsSync(RIDER_LM)) throw new Error('rider landmarks missing: ' + RIDER_LM + ' (run build-assets once to auto-fit, or pass --rider-landmarks)');
  await horseLoad();
  await page.evaluate(([h, r, lm, hl]) => (window.api.setPpu(50), window.api.loadCavalry(h, r, lm, hl)), [rel(horseFile), rel(RIDER), JSON.parse(readFileSync(RIDER_LM, 'utf8')), hlm]);
  const key = 'characters/' + stem(RIDER);
  // A5b: refHeight = rider standing height in atlas px (rider rig height in scene units x px per unit). The runtime
  // normalises the composite to the villager figure height by this value (not by the composite's own alpha height).
  const rh = await page.evaluate(() => window.api.riderHeights());
  if (weapons.length) await page.evaluate(specs => window.api.attachWeapons(specs),
    weapons.map(w => ({ ...w, url: base + '__abs?p=' + encodeURIComponent(w.file) })));
  const refHeight = +(rh.riderH * PPU_HORSE).toFixed(2);
  const fr = await renderEntry('cav', CCELL);
  const res = packEntry('cav', CCELL, fr, join(OUT, key), { refHeight, refHeightNote: 'rider standing height px = riderH(scene units) x pxPerUnit; composites normalise to villager figure height by this', heights: { horseTop: +rh.horseTop.toFixed(4), withersY: +rh.withersY.toFixed(4), riderH: +rh.riderH.toFixed(4), riderScale: rh.riderScale }, horse: { fixture: relative(REPO, horseFile), pxPerUnit: 50, riderScale: 0.84, riderLandmarks: relative(REPO, RIDER_LM), death: true } });
  record(key, 'anim', 'cav', res, { cell: CCELL });
}
async function bakeCart() {
  const cartFile = resolve(CART), partsFile = PARTS ? resolve(PARTS) : join(dirname(cartFile), stem(cartFile) + '.parts.json');
  const parts = existsSync(partsFile) ? JSON.parse(readFileSync(partsFile, 'utf8')) : null;
  await horseLoad();
  const li = await page.evaluate(([h, v, hl, pt]) => window.api.loadCart(h, v, hl, pt), [rel(horseFile), rel(cartFile), hlm, parts]);
  const ppu = Math.min(50, 0.9 * CELL / Math.max(li.extentX, li.extentY, li.extentZ));
  await page.evaluate(k => window.api.setPpu(k), ppu);
  const key = 'vehicles/' + stem(cartFile);
  const fr = await renderEntry('horse', CELL);
  const res = packEntry('horse', CELL, fr, join(OUT, key), { horse: { pullers: relative(REPO, horseFile), vehicle: relative(REPO, cartFile), hitch: li.hitchZ, horseLen: +li.horseLen.toFixed(3), parts: parts || null, pxPerUnit: +ppu.toFixed(2), feetRow: 0.86 } });
  record(key, 'anim', 'horse', res, { cell: CELL, pxPerUnit: +ppu.toFixed(2), extents: [li.extentX, li.extentY, li.extentZ].map(v => +v.toFixed(3)) });
}
if (CART) await bakeCart();
else if (RIDERF) await bakeRider();
else await bakeAnimal();
writeFileSync(join(OUT, 'entries.json'), JSON.stringify(entries, null, 1));
report.pageErrors = pageErrors.slice(0, 8);
report.failures = report.jobs.filter(j => j.clipped > 0).length;
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
log('entries', Object.keys(entries).join(', '), 'pageErrors', pageErrors.length, 'clipped jobs', report.failures);
await browser.close(); srv.stop(true);
process.exit(pageErrors.length ? 1 : 0);
