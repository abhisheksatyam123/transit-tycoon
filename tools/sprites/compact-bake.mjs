#!/usr/bin/env bun
// compact-bake.mjs <glb> [--landmarks <json>] --out <dir> [--cell 64] [--role <id>] [--style smooth|pixel] [--no-props] [--no-masks] [--outline]
// Character bake (single GLB, ad hoc): 2x supersampled render -> trimmed shelf atlas (+ mask atlas, sockets, optional weapons atlas).
// --cell = base cell: pixel scale 0.64*cell px per unit of height; the cell grows to fit every pose (measured framing).
// The game bake is build-assets.mjs; it resolves role/tint/gear per stem via character-options.mjs.
import { bakeCharacter } from './bake-core.mjs';
import { isStylized as isStylizedOpts } from './stylize.mjs';
import { resolve, basename } from 'node:path';
import { readFileSync } from 'node:fs';
const argv = process.argv.slice(2);
const opt = { glb: null, landmarks: null, out: null, cell: null, style: 'smooth', noProps: false, outline: false, role: null, masks: true, tintRule: null, weights: null, weapons: [], stylize: { toon: 0, contrast: 1, saturation: 1, unsharp: 0, outlinePx: 0 } };
// --weapon <file.glb>@<HAND_BONE>: rigid weapon on a hand bone; offset/rotation/scale from weapons-src/attach.json (key = file basename)
const attachFile = resolve(new URL('.', import.meta.url).pathname, 'weapons-src', 'attach.json');
const attach = JSON.parse(readFileSync(attachFile, 'utf8'));
const pendingWeapons = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--landmarks') opt.landmarks = resolve(argv[++i]);
  else if (a === '--out') opt.out = resolve(argv[++i]);
  else if (a === '--cell') opt.cell = parseInt(argv[++i], 10);
  else if (a === '--style') opt.style = argv[++i];
  else if (a === '--no-props') opt.noProps = true;
  else if (a === '--outline') opt.outline = true;
  else if (a === '--role') opt.role = argv[++i];
  else if (a === '--no-masks') opt.masks = false;
  else if (a === '--tint') opt.tintRule = argv[++i];
  else if (a === '--weights') opt.weights = argv[++i]; // seg|dist (default: seg when landmarks.segmentation)
  else if (a === '--weapon') pendingWeapons.push(argv[++i]);
  else if (a === '--toon') { const v = argv[i + 1]; if (v && /^\d+$/.test(v)) { opt.stylize.toon = parseInt(v, 10); i++; } else opt.stylize.toon = 3; }
  else if (a === '--toon-ambient') opt.stylize.ambient = parseFloat(argv[++i]);
  else if (a === '--outline-px') opt.stylize.outlinePx = parseFloat(argv[++i]);
  else if (a === '--outline-color') opt.stylize.outlineHex = argv[++i];
  else if (a === '--outline-alpha') opt.stylize.outlineAlpha = parseFloat(argv[++i]);
  else if (a === '--contrast') opt.stylize.contrast = parseFloat(argv[++i]);
  else if (a === '--saturation') opt.stylize.saturation = parseFloat(argv[++i]);
  else if (a === '--unsharp') opt.stylize.unsharp = parseFloat(argv[++i]);
  else if (a.startsWith('--')) { console.error('unknown flag ' + a); process.exit(2); }
  else opt.glb = resolve(a);
}
for (const spec of pendingWeapons) {
  const [file, bone] = spec.split('@'); const wf = resolve(file); const base = basename(wf, '.glb'); const at = attach[base] || {};
  opt.weapons.push({ name: base, file: wf, bone: bone || at.bone, offset: at.offset || [0, 0, 0], rotationDeg: at.rotationDeg || [0, 0, 0], scale: at.scale || 1 });
}
if (!opt.glb || !opt.out) { console.error('usage: compact-bake.mjs <glb> [--landmarks j] --out dir [--cell 64] [--style smooth|pixel] [--no-props] [--outline]'); process.exit(2); }
if (!['smooth', 'pixel'].includes(opt.style)) { console.error('style must be smooth|pixel'); process.exit(2); }
if (opt.outline && opt.style !== 'pixel') console.log('[compact] note: --outline only applies to pixel style');
if (opt.style === 'pixel' && isStylizedOpts(opt.stylize)) { console.error('stylize flags are smooth-only'); process.exit(2); }
const r = await bakeCharacter({ ...opt, cell: opt.cell || undefined, log: (...a) => console.log('[compact]', ...a) });
console.log('[compact] atlas', r.atlas.w + 'x' + r.atlas.h, 'frames', r.frames, 'clipped', r.clipped.length, 'sockets inCell handR', r.sockStats.handR.inCell + '/' + r.sockStats.handR.n, 'handL', r.sockStats.handL.inCell + '/' + r.sockStats.handL.n);
if (r.clipped.length) { console.log('[compact] CLIPPED/EMPTY', JSON.stringify(r.clipped.slice(0, 10))); process.exit(1); }
process.exit(0);
