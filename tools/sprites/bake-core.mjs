import { stylizeRgba, isStylized } from './stylize.mjs';
// bake-core.mjs - shared Node side of the compact bake (characters: rig + body/mask/weapons; statics: trees/buildings/props).
// Browser work lives in page.js (Playwright + three via ../rig). Nothing here touches the game.
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '..', '..');
const COMPACT_REL = 'tools/sprites/';
export const DIRS = ['S', 'SW', 'W', 'NW', 'N'];
export const FEET_ROW = 0.84, FIG = 0.64;
// Scale: a base cell `cell` (default 64) fixes the pixel scale P = FIG * cell px per normalised unit of height (feet y=0,
// height 1 = the fitted model's bbox height). P is identical for every clip / dir / frame of a character and for every
// character baked with the same base cell. The logical cell is then MEASURED: it starts as the legacy cell x cell
// (feet pivot (cell/2, FEET_ROW*cell)) and only grows (never rescales) so every posed frame fits with a margin; the
// feet pivot stays horizontally centred (cell width even, pivot x = width/2).
// Legacy clips, used only when the rig provides no clipSpec (rig/clips.js CLIP_SPEC durations). Death is non-looping:
// samples u=i/(n-1), ends fully down.
export const CLIPS = [
  { name: 'idle', frames: 4, loop: true, duration: 3.2 },
  { name: 'walk', frames: 8, loop: true, duration: 1.0 },
  { name: 'attack', frames: 6, loop: true, duration: 1.4 },
  { name: 'death', frames: 3, loop: false, duration: 1.0 },
];
const CLIP_ORDER = ['idle', 'walk', 'attack', 'death'];
// rig clipSpec {name: {frames, duration, loop}} -> ordered clip list (idle, walk, attack, death, then any other clip)
export function clipsFromSpec(spec) {
  if (!spec || typeof spec !== 'object' || !Object.keys(spec).length) return CLIPS.map(c => ({ ...c }));
  const names = Object.keys(spec).sort((x, y) => (CLIP_ORDER.indexOf(x) + 1 || 99) - (CLIP_ORDER.indexOf(y) + 1 || 99));
  return names.map(n => {
    const c = spec[n], frames = Math.max(1, Math.round(Number(c.frames) || 1));
    return { name: n, frames, loop: c.loop !== false && n !== 'death', duration: Number(c.duration) || 1 };
  });
}
// cell framing from measured extents (px at P, relative to the feet anchor, y down)
export function planFraming(ext, cell, margin) {
  const top0 = FEET_ROW * cell, bot0 = cell - top0;
  const half = Math.max(cell / 2, Math.ceil(Math.max(ext.left, ext.right) + margin));
  const top = Math.max(top0, Math.ceil(ext.up + margin)), bottom = Math.max(bot0, Math.ceil(ext.down + margin));
  const H = Math.ceil(top + bottom - 1e-9);
  return { W: 2 * half, H, px: half, py: +top.toFixed(2), grown: 2 * half > cell || H > cell };
}

export const pngDecode = (dataUrl) => { const p = PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64')); return { w: p.width, h: p.height, d: p.data }; };
export const pngEncode = (w, h, d) => PNG.sync.write({ width: w, height: h, data: Buffer.from(d.buffer, d.byteOffset, d.byteLength) });

// ---- browser + server
export async function openBrowser() {
  const srv = Bun.serve({ port: 0, async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === '/__abs') { const f = Bun.file(u.searchParams.get('p')); return (await f.exists()) ? new Response(f) : new Response('nf', { status: 404 }); }
    const f = Bun.file(join(REPO, decodeURIComponent(u.pathname)));
    return (await f.exists()) ? new Response(f) : new Response('nf', { status: 404 });
  } });
  const base = 'http://localhost:' + srv.port + '/';
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(base + COMPACT_REL + 'bake.html');
  await page.waitForFunction('window.apiReady === true', null, { timeout: 60000 });
  return { srv, browser, page, base, errs };
}
export async function closeBrowser(B) { await B.browser.close(); B.srv.stop(true); }
export const absUrl = (B, abs) => B.base + '__abs?p=' + encodeURIComponent(resolve(abs));

// ---- image helpers (RGBA Uint8Array)
// nearest downsample by an integer factor f (img.w = f*w): samples the centre sub-pixel of each block
export function nearestDown(img, w, h = w) {
  const k = img.w / w, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(img.w - 1, Math.floor(x * k + k / 2)), sy = Math.min(img.h - 1, Math.floor(y * k + k / 2));
    const so = (sy * img.w + sx) * 4, o = (y * w + x) * 4;
    out[o] = img.d[so]; out[o + 1] = img.d[so + 1]; out[o + 2] = img.d[so + 2]; out[o + 3] = img.d[so + 3];
  }
  return out;
}
function alphaBBox(d, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 0) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return n ? { x0, y0, x1, y1, n } : null;
}
function crop(d, w, b) {
  const cw = b.x1 - b.x0 + 1, ch = b.y1 - b.y0 + 1, out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(d.subarray(((y + b.y0) * w + b.x0) * 4, ((y + b.y0) * w + b.x1 + 1) * 4), y * cw * 4);
  return { w: cw, h: ch, d: out };
}

// ---- pixel-art quantisation: median cut to maxColours, hard alpha, optional 1px outline
function medianCut(entries, k) {
  let boxes = [entries.slice()];
  const range = (b) => { let best = { ch: 0, r: -1 }; for (let ch = 0; ch < 3; ch++) { let mn = 255, mx = 0; for (const e of b) { mn = Math.min(mn, e[ch]); mx = Math.max(mx, e[ch]); } if (mx - mn > best.r) best = { ch, r: mx - mn }; } return best; };
  while (boxes.length < k) {
    let bi = -1, best = -1;
    boxes.forEach((b, i) => { if (b.length < 2) return; const s = range(b).r * b.reduce((a, e) => a + e[3], 0); if (s > best) { best = s; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi], { ch } = range(b);
    b.sort((p, q) => p[ch] - q[ch]);
    const tot = b.reduce((a, e) => a + e[3], 0); let acc = 0, cut = 1;
    for (let i = 0; i < b.length; i++) { acc += b[i][3]; if (acc >= tot / 2) { cut = i + 1; break; } }
    cut = Math.max(1, Math.min(b.length - 1, cut));
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  return boxes.map(b => { let r = 0, g = 0, bl = 0, c = 0; for (const e of b) { r += e[0] * e[3]; g += e[1] * e[3]; bl += e[2] * e[3]; c += e[3]; } return [Math.round(r / c), Math.round(g / c), Math.round(bl / c)]; });
}
function quantise(recs, maxColours, outline) {
  const counts = new Map();
  for (const r of recs) for (let i = 0; i < r.rgba.length; i += 4) if (r.rgba[i + 3] === 255) { const key = (r.rgba[i] << 16) | (r.rgba[i + 1] << 8) | r.rgba[i + 2]; counts.set(key, (counts.get(key) || 0) + 1); }
  const entries = [...counts].map(([key, c]) => [key >> 16 & 255, key >> 8 & 255, key & 255, c]);
  const k = outline ? maxColours - 1 : maxColours;
  const pal = entries.length ? medianCut(entries, k) : [];
  const cache = new Map();
  const near = (key) => { if (cache.has(key)) return cache.get(key); const r = key >> 16 & 255, g = key >> 8 & 255, b = key & 255; let bi = 0, bd = 1e12; pal.forEach((p, i) => { const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2; if (d < bd) { bd = d; bi = i; } }); cache.set(key, bi); return bi; };
  for (const r of recs) for (let i = 0; i < r.rgba.length; i += 4) {
    if (r.rgba[i + 3] === 0) { r.rgba[i] = r.rgba[i + 1] = r.rgba[i + 2] = 0; continue; }
    const p = pal[near((r.rgba[i] << 16) | (r.rgba[i + 1] << 8) | r.rgba[i + 2])];
    r.rgba[i] = p[0]; r.rgba[i + 1] = p[1]; r.rgba[i + 2] = p[2]; r.rgba[i + 3] = 255;
  }
  let oc = null;
  if (outline) { oc = [24, 16, 28]; pal.push(oc); }
  return { palette: pal, outline: oc };
}
function addOutline(r, w, h, oc) {
  const src = r.rgba.slice(), a = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : src[(y * w + x) * 4 + 3];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (src[o + 3]) continue;
    if (a(x - 1, y) || a(x + 1, y) || a(x, y - 1) || a(x, y + 1)) { r.rgba[o] = oc[0]; r.rgba[o + 1] = oc[1]; r.rgba[o + 2] = oc[2]; r.rgba[o + 3] = 255; }
  }
}

// ---- shelf packer: picks the atlas width (from candidates) with the smallest area. 1px gutter.
export function packShelf(items) {
  const maxW = Math.max(...items.map(i => i.w));
  let best = null;
  for (const W of [64, 128, 256, 512, 1024, 2048].filter(w => w >= maxW)) {
    const order = items.slice().sort((a, b) => b.h - a.h || b.w - a.w);
    let x = 0, y = 0, rowH = 0; const pos = new Map();
    for (const it of order) {
      if (x + it.w + 1 > W) { x = 0; y += rowH + 1; rowH = 0; }
      pos.set(it, { x, y }); x += it.w + 1; rowH = Math.max(rowH, it.h);
    }
    const H = y + rowH;
    if (!best || W * H < best.W * best.H) best = { W, H, pos };
  }
  return best;
}
function blit(dst, dw, src, sw, sh, ox, oy) { for (let y = 0; y < sh; y++) dst.set(src.subarray(y * sw * 4, (y + 1) * sw * 4), ((oy + y) * dw + ox) * 4); }

// ---- character bake
// 8-bit greyscale PNG (colour type 0) from the R channel, quantised to 4 levels (0,85,170,255)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function pngChunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
export function greyPng(w, h, rgba) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; for (let x = 0; x < w; x++) { const v = rgba[(y * w + x) * 4], q = Math.round(Math.round(v / 85) * 85); raw[y * (w + 1) + 1 + x] = Math.min(255, q); } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlibDeflate(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}
import { deflateSync as zlibDeflate } from 'node:zlib';

// Character bake. o: {glb, landmarks (path|null), out, cell (base cell, default 64; pixel style 32), style, role,
// tintRule ('none'|'body'|'old'|null), weights, noProps, weapons, stylize, outline, masks (default true), metrics (default true), log}.
// One browser session: load -> measure posed extents over every clip/dir/frame -> plan the cell -> render.
// masks=false skips the mask pass and mask.png; metrics=false skips sizes.json (on-demand review bakes).
export async function bakeCharacter(o) {
  const log = o.log || (() => {});
  const pixel = o.style === 'pixel';
  const cell = o.cell || (pixel ? 32 : 64);
  const ss = pixel ? 2 : 1;             // extra render factor (pixel style renders 2x then nearest-downsamples)
  const P = FIG * cell;                 // px per normalised unit (fixed for the whole character)
  const t0 = performance.now();
  if ((o.weapons || []).length) o.noProps = true; // modular weapons are separate sprites (weapons/), body stays empty-handed
  mkdirSync(o.out, { recursive: true });
  const B = await openBrowser();
  try {
    const lm = o.landmarks ? JSON.parse(readFileSync(o.landmarks, 'utf8')) : null;
    const wlist = (o.weapons || []).map(w => ({ name: w.name, url: absUrl(B, w.file), bone: w.bone, offset: w.offset, rotationDeg: w.rotationDeg, scale: w.scale }));
    const info = await B.page.evaluate(([u, l, opt]) => window.api.load(u, l, opt), [absUrl(B, o.glb), lm, { noProps: !!o.noProps || wlist.length > 0, role: o.role || null, tintRule: o.tintRule || null, weights: o.weights || null, weapons: wlist }]);
    log('loaded verts', info.verts, 'tris', info.tris, 'bones', info.bones, 'role', info.role, 'clipSpec', info.clipSpec ? 'rig' : 'legacy', 'extras', info.extras.length, 'props', info.props.map(p => p.name + ':' + p.tris).join(' ') || 'none', 'noProps', !!o.noProps);
    const clips = clipsFromSpec(info.clipSpec);
    // measured framing (cell px): margin covers the 2x supersample bleed + stylize outline / pixel outline
    const meas = await B.page.evaluate(([cl, p]) => { const m = window.api.measure(cl, p); delete m.per; return m; }, [clips, P]);
    // 2 px = supersample/AA bleed + rounding; + the stylize outline width (cell px, grows with the base cell) or the
    // 1 px pixel-style outline
    const margin = 2 + Math.ceil((!pixel && o.stylize && o.stylize.outlinePx) || 0) + (pixel && o.outline ? 1 : 0);
    const fr = planFraming(meas.ext, cell, margin);
    const W = fr.W, H = fr.H;
    await B.page.evaluate((f) => window.api.setFraming(f), { P: P * ss, W: W * ss, H: H * ss, px: fr.px * ss, py: fr.py * ss });
    log('framing P', P.toFixed(2), 'cell', W + 'x' + H, 'pivot', fr.px + ',' + fr.py, 'extents', JSON.stringify(meas.ext), 'worst', JSON.stringify(meas.worst));
    const down = (im) => ss === 1 && im.w === W ? im.d : nearestDown(im, W, H);
    const recs = [], clipped = [], timing = {};
    const sockStats = { handR: { n: 0, inCell: 0 }, handL: { n: 0, inCell: 0 } };
    const uOf = (c, i) => c.loop ? i / c.frames : (c.frames > 1 ? i / (c.frames - 1) : 0);
    for (const c of clips) {
      const tc = performance.now();
      for (let d = 0; d < DIRS.length; d++) for (let i = 0; i < c.frames; i++) {
        const u = uOf(c, i);
        const col = await B.page.evaluate(([n, di, uu]) => window.api.frame(n, di, uu, 0, 'color'), [c.name, d, u]);
        const msk = o.masks === false ? null : await B.page.evaluate(([n, di, uu]) => window.api.frame(n, di, uu, 0, 'mask'), [c.name, d, u]);
        const rgba = down(pngDecode(col.png)), mask = msk ? down(pngDecode(msk.png)) : new Uint8Array(W * H * 4);
        const sk = {};
        for (const h of ['handR', 'handL']) {
          const v = col.sockets[h];
          sk[h] = { x: +(v.x / ss).toFixed(2), y: +(v.y / ss).toFixed(2), angle: v.angle, front: v.front, z: v.z, m: v.m.map(q => +(q / ss).toFixed(4)) };
          sockStats[h].n++; if (sk[h].x >= 0 && sk[h].y >= 0 && sk[h].x < W && sk[h].y < H) sockStats[h].inCell++;
        }
        recs.push({ kind: 'body', clip: c.name, dir: DIRS[d], frame: i, w: W, h: H, rgba, mask, sockets: sk });
      }
      timing[c.name] = +(performance.now() - tc).toFixed(0);
      log('baked', c.name, c.frames + 'f x ' + DIRS.length, timing[c.name], 'ms');
    }
    const weaponRecs = [], frameRecs = [];
    if (o.noProps) {
      for (const p of info.props) for (let d = 0; d < DIRS.length; d++) {
        const wpn = await B.page.evaluate(([n, di]) => window.api.weapon(n, di, 0), [p.name, d]);
        weaponRecs.push({ kind: 'weapon', prop: p.name, bone: wpn.bone, dir: DIRS[d], w: W, h: H, rgba: down(pngDecode(wpn.png)), mask: null, anchor: { x: +(wpn.anchor.x / ss).toFixed(2), y: +(wpn.anchor.y / ss).toFixed(2) }, angle: wpn.angle, front: wpn.front, bindM: wpn.m.map(q => +(q / ss).toFixed(4)) });
      }
      // exact weapon pose: props-only pass per frame x prop (same pose/camera as the body), trimmed sprite placed at its cell offset
      const bodyKey = new Map(recs.map(r => [r.clip + '/' + r.dir + '/' + r.frame, r]));
      for (const c of clips) for (let d = 0; d < DIRS.length; d++) for (let i = 0; i < c.frames; i++) {
        const u = uOf(c, i), br = bodyKey.get(c.name + '/' + DIRS[d] + '/' + i);
        for (const p of info.props) {
          const hand = p.bone.split('_')[0];
          const pr = await B.page.evaluate(([n, di, uu, pn]) => window.api.frameProps(n, di, uu, 0, pn).png, [c.name, d, u, p.name]);
          frameRecs.push({ kind: 'frame', clip: c.name, dir: DIRS[d], frame: i, prop: p.name, hand, front: br.sockets['hand' + hand].front, w: W, h: H, rgba: down(pngDecode(pr)), mask: null });
        }
      }
    }
    // stylize (smooth only): per-sprite toon / contrast / saturation / unsharp / outline, before edge checks
    if (!pixel && isStylized(o.stylize)) for (const r of recs.concat(weaponRecs, frameRecs)) stylizeRgba(r.rgba, W, H, o.stylize);
    // per-frame edge / empty checks (cell space): any alpha on the cell border = clipped
    for (const r of recs) {
      const b = alphaBBox(r.rgba, W, H);
      r.bbox = b;
      const edge = !b || b.x0 <= 0 || b.y0 <= 0 || b.x1 >= W - 1 || b.y1 >= H - 1;
      if (edge || !b || b.n < 20) clipped.push({ clip: r.clip, dir: r.dir, frame: r.frame, edge, n: b ? b.n : 0, bbox: b ? [b.x0, b.y0, b.x1, b.y1] : null });
    }
    let pal = null;
    const all = recs.concat(weaponRecs, frameRecs);
    if (pixel) {
      for (const r of all) for (let i = 3; i < r.rgba.length; i += 4) r.rgba[i] = r.rgba[i] >= 128 ? 255 : 0;
      for (const r of recs) for (let i = 0; i < r.mask.length; i += 4) r.mask[i] = r.mask[i] >= 128 ? 255 : 0;
      const q = quantise(all, 32, !!o.outline);
      pal = q.palette;
      if (o.outline) for (const r of all) addOutline(r, W, H, q.outline);
    }
    // trim + pack body atlas (+ mask atlas: R=G=B = tint weight, A = body alpha)
    const bodyItems = recs.map(r => { const b = alphaBBox(r.rgba, r.w, r.h); if (!b) throw new Error('empty body frame ' + r.clip + '/' + r.dir + '/' + r.frame); const cr = crop(r.rgba, r.w, b); const mk = crop(r.mask, r.w, b); r.t = { b, cr, mk }; return { r, w: cr.w, h: cr.h }; });
    const bodyPack = packShelf(bodyItems);
    const atlas = new Uint8Array(bodyPack.W * bodyPack.H * 4), maskAtlas = new Uint8Array(bodyPack.W * bodyPack.H * 4);
    const pivot = { x: fr.px, y: fr.py };
    const frames = [];
    for (const it of bodyItems) {
      const p = bodyPack.pos.get(it), r = it.r, n = r.t.cr.w * r.t.cr.h, mm = new Uint8Array(n * 4);
      for (let k = 0; k < n; k++) { mm[4 * k] = mm[4 * k + 1] = mm[4 * k + 2] = r.t.mk.d[4 * k]; mm[4 * k + 3] = r.t.cr.d[4 * k + 3]; }
      blit(atlas, bodyPack.W, r.t.cr.d, r.t.cr.w, r.t.cr.h, p.x, p.y);
      blit(maskAtlas, bodyPack.W, mm, r.t.cr.w, r.t.cr.h, p.x, p.y);
      frames.push({ clip: r.clip, dir: r.dir, frame: r.frame, x: p.x, y: p.y, w: r.t.cr.w, h: r.t.cr.h, offsetX: r.t.b.x0, offsetY: r.t.b.y0, pivot, sockets: r.sockets });
    }
    const outDir = o.out;
    writeFileSync(join(outDir, 'atlas.png'), pngEncode(bodyPack.W, bodyPack.H, atlas));
    if (o.masks !== false) writeFileSync(join(outDir, 'mask.png'), greyPng(bodyPack.W, bodyPack.H, maskAtlas));
    // figure metrics (cell px): pxPerUnit = P; standing figure height = head-top joint height (normalised) * P, so a
    // runtime can scale bodies by the person, not by raised gear (refHeight, read by js/renderer/glbUnits.js)
    const headTop = info.joints && info.joints.headTop ? info.joints.headTop[1] : 1;
    const figurePx = +(headTop * P).toFixed(2);
    const atlasJson = {
      schema: 'compact-atlas/1', kind: 'character', style: o.style || 'smooth', cell: { w: W, h: H }, baseCell: cell, renderPx: { w: W * ss * 2, h: H * ss * 2, note: '2x supersampled render, downsampled to the cell' },
      pxPerUnit: +P.toFixed(4), figurePx, refHeight: figurePx, role: info.role || null,
      props: o.noProps ? 'hidden (body is empty-handed; weapons in weapons/)' : ((lm && (lm.props || []).length) ? 'shown (prop volumes baked into body)' : 'embedded (gear is part of the source mesh)'),
      image: 'atlas.png', mask: o.masks === false ? null : 'mask.png', size: { w: bodyPack.W, h: bodyPack.H },
      pivot: { x: pivot.x, y: pivot.y, note: 'feet pivot (ankle midpoint on the ground) in cell px; pxPerUnit px per normalised unit (model bbox height); figurePx = standing (head-top) height in cell px' },
      framing: { margin, extents: meas.ext, worst: meas.worst, grown: fr.grown },
      dirs: DIRS, mirror: { SE: 'flip(SW)', E: 'flip(W)', NE: 'flip(NW)' },
      clips: Object.fromEntries(clips.map(c => [c.name, { frames: c.frames, loop: c.loop, duration: c.duration, fps: +(c.frames / c.duration).toFixed(3) }])),
      frames,
      socketNote: 'handR/handL: screen px in cell space (y down); angle = forearm->hand direction in degrees; front = hand closer to camera than chest (draw weapon over body when true)',
      stylize: isStylized(o.stylize) ? o.stylize : null,
      tint: info.tintRule === 'none'
        ? 'none: mask.png is all zero, source colours are kept (no team tint in the atlas)'
        : 'mask.png is 8-bit greyscale (colour type 0), 4 levels {0,85,170,255} = tint weight 0..3/3; tint by luminance*team colour weighted by it (rule ' + info.tintRule + ')',
    };
    writeFileSync(join(outDir, 'atlas.json'), JSON.stringify(atlasJson, null, 1));
    const bodyPng = readFileSync(join(outDir, 'atlas.png')).length, maskPng = o.masks === false ? 0 : readFileSync(join(outDir, 'mask.png')).length;
    let weaponsSize = null;
    if (weaponRecs.length) {
      const wItems = weaponRecs.concat(frameRecs).filter(r => alphaBBox(r.rgba, W, H)).map(r => { const b = alphaBBox(r.rgba, W, H); const cr = crop(r.rgba, W, b); return { r, b, cr, w: cr.w, h: cr.h }; });
      const wp = packShelf(wItems);
      const wa = new Uint8Array(wp.W * wp.H * 4);
      const sprites = [], frameSprites = [];
      for (const it of wItems) {
        const p = wp.pos.get(it); blit(wa, wp.W, it.cr.d, it.cr.w, it.cr.h, p.x, p.y);
        if (it.r.kind === 'frame') { frameSprites.push({ clip: it.r.clip, frame: it.r.frame, prop: it.r.prop, hand: it.r.hand, dir: it.r.dir, front: it.r.front, x: p.x, y: p.y, w: it.cr.w, h: it.cr.h, offsetX: it.b.x0, offsetY: it.b.y0 }); continue; }
        sprites.push({ prop: it.r.prop, hand: it.r.bone.split('_')[0], dir: it.r.dir, x: p.x, y: p.y, w: it.cr.w, h: it.cr.h, offsetX: it.b.x0, offsetY: it.b.y0, anchor: it.r.anchor, bindAngle: +it.r.angle.toFixed(3), bindFront: it.r.front, bindM: it.r.bindM });
      }
      mkdirSync(join(outDir, 'weapons'), { recursive: true });
      writeFileSync(join(outDir, 'weapons', 'atlas.png'), pngEncode(wp.W, wp.H, wa));
      const wj = { schema: 'compact-weapons/1', kind: 'weapon', style: o.style || 'smooth', cell: { w: W, h: H }, pivot, image: 'atlas.png', size: { w: wp.W, h: wp.H }, frames: frameSprites, sprites,
        usage: 'draw sprite so that its anchor (cell px, bind hand socket) lands on the frame handR/handL socket; rotate by (frame socket angle - bindAngle) about the anchor; draw over body when frame socket front=true (bindFront is the bind-pose depth, informational). Sprite-local anchor = anchor - offset.',
        note: 'bind pose (idle rest) sprites, one per source dir' };
      writeFileSync(join(outDir, 'weapons', 'atlas.json'), JSON.stringify(wj, null, 1));
      weaponsSize = { w: wp.W, h: wp.H, pngBytes: readFileSync(join(outDir, 'weapons', 'atlas.png')).length, sprites: sprites.length };
    }
    const sizes = {
      generated: new Date().toISOString(), style: o.style || 'smooth', baseCell: cell, cell: { w: W, h: H }, pxPerUnit: +P.toFixed(4), figurePx, props: o.noProps ? 'hidden' : 'shown',
      outline: !!(o.outline && pixel), paletteColours: pal ? pal.length : null, frameCount: recs.length, clippedFrames: clipped.length,
      body: { w: bodyPack.W, h: bodyPack.H, pngBytes: bodyPng, rgbaBytes: bodyPack.W * bodyPack.H * 4 }, mask: { w: bodyPack.W, h: bodyPack.H, pngBytes: maskPng }, weapons: weaponsSize,
      timingMs: { clips: timing, total: +(performance.now() - t0).toFixed(0) }, sockets: sockStats, pageErrors: B.errs,
    };
    if (pal) writeFileSync(join(outDir, 'palette.json'), JSON.stringify({ colours: pal.map(p => '#' + p.map(v => v.toString(16).padStart(2, '0')).join('')) }, null, 1));
    if (o.metrics !== false) writeFileSync(join(outDir, 'sizes.json'), JSON.stringify(sizes, null, 1));
    return { info, sizes, clipped, sockStats, frames: frames.length, atlas: { w: bodyPack.W, h: bodyPack.H }, cell: { w: W, h: H }, pivot, pxPerUnit: P, figurePx, framing: { ...fr, margin, extents: meas.ext, worst: meas.worst }, clips, pageErrors: B.errs };
  } finally { await closeBrowser(B); }
}

// ---- static bake (trees / buildings / weapons / props): no rig, 5 dirs, one frame each, cell = projected bbox
export async function bakeStatic(o) {
  const log = o.log || (() => {});
  const t0 = performance.now();
  mkdirSync(o.out, { recursive: true });
  const B = await openBrowser();
  try {
    const info = await B.page.evaluate((u) => window.api.loadStatic(u), absUrl(B, o.glb));
    const plan = await B.page.evaluate(([k, m]) => window.api.staticPlan(k, m), [o.pxPerUnit || 100, o.maxCell || 512]);
    const C = plan.C, recs = [];
    for (let d = 0; d < DIRS.length; d++) {
      const f = await B.page.evaluate(([di, C2, k]) => window.api.staticFrame(di, C2, k), [d, C, plan.k]);
      const im = pngDecode(f.png);
      if (im.w !== C) throw new Error('static frame size mismatch');
      recs.push({ clip: 'static', dir: DIRS[d], frame: 0, w: C, h: C, rgba: im.d, pivot: plan.pivots[d] });
    }
    const items = recs.map(r => { const b = alphaBBox(r.rgba, C, C); if (!b) throw new Error('empty static render ' + r.dir); const cr = crop(r.rgba, C, b); return { r, b, cr, w: cr.w, h: cr.h }; });
    const pk = packShelf(items);
    const atlas = new Uint8Array(pk.W * pk.H * 4), frames = [];
    for (const it of items) {
      const p = pk.pos.get(it); blit(atlas, pk.W, it.cr.d, it.cr.w, it.cr.h, p.x, p.y);
      frames.push({ clip: 'static', dir: it.r.dir, frame: 0, x: p.x, y: p.y, w: it.cr.w, h: it.cr.h, offsetX: it.b.x0, offsetY: it.b.y0, pivot: { x: +it.r.pivot[0].toFixed(2) , y: +it.r.pivot[1].toFixed(2) }, pivotInRect: { x: +(it.r.pivot[0] - it.b.x0).toFixed(2), y: +(it.r.pivot[1] - it.b.y0).toFixed(2) } });
    }
    writeFileSync(join(o.out, 'atlas.png'), pngEncode(pk.W, pk.H, atlas));
    const json = { schema: 'compact-atlas/1', kind: 'static', cell: { w: C, h: C }, pxPerUnit: +plan.k.toFixed(4), bboxSize: info.size, image: 'atlas.png', size: { w: pk.W, h: pk.H }, dirs: DIRS, mirror: { SE: 'flip(SW)', E: 'flip(W)', NE: 'flip(NW)' }, clips: { static: { frames: 1, loop: false } }, frames, pivotNote: 'ground-contact point (bbox centre x/z, min y) in cell px' };
    writeFileSync(join(o.out, 'atlas.json'), JSON.stringify(json, null, 1));
    const pngBytes = readFileSync(join(o.out, 'atlas.png')).length;
    const sizes = { generated: new Date().toISOString(), kind: 'static', cell: C, pxPerUnit: plan.k, frameCount: recs.length, body: { w: pk.W, h: pk.H, pngBytes, rgbaBytes: pk.W * pk.H * 4, indexedBytes: pk.W * pk.H }, timingMs: +(performance.now() - t0).toFixed(0), pageErrors: B.errs };
    writeFileSync(join(o.out, 'sizes.json'), JSON.stringify(sizes, null, 1));
    log('static', o.glb, 'cell', C, 'k', plan.k.toFixed(2), 'atlas', pk.W + 'x' + pk.H);
    return { sizes, frames: frames.length, atlas: { w: pk.W, h: pk.H }, cell: C, pxPerUnit: plan.k };
  } finally { await closeBrowser(B); }
}
