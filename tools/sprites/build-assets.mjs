#!/usr/bin/env bun
// build-assets.mjs - A3 pipeline: models-inbox -> assets/glb/ (contract glb-assets/1) + index.json.
// Usage: bun build-assets.mjs [--inbox models-inbox] [--out assets/glb] [--force] [--only <key|name>] [--category <cat[,cat]>]
//                              [--gear unit-gear.json] [--prune] [--dry-run]
// --category / --only select jobs; unselected jobs keep their existing outputs and index entries (no rebake, no drop).
// --dry-run prints the plan (bake / cached / kept per job) and writes nothing. package.json: sprites:<category>.
// Each job bakes into <out>/.tmp/stage/<key> and replaces <out>/<key> only when clean (no clipped frames, no page errors):
// a failed or clipped bake leaves the previous good atlas in place. --prune (opt-in) removes <cat>/<id> outputs whose GLB left the inbox.
// The inbox is read-only (no auto-fit sidecars are written there). Outputs: <out>/<category>/<id>/, index.json, .cache.json.
// Character options (role clips, tint, embedded gear, weapons) come from character-options.mjs + unit-gear.json `bodies`.
// Categories (see README.md):
//   characters/<stem>.glb        humanoid bake (bake-core), or rider+mount composite when unit-gear mount is set and animals/<mount>.glb exists
//   animals/<id>.glb             quadruped anim entry (quad/bake-quad.mjs: idle/walk/run/attack/death)
//   vehicles/<id>.glb            static 8-dir, or chariot composite (animProfile chariot + mount animal) pulled by animals/<mount>
//   ships|aircraft|buildings|trees|props  static bakes (static/bake-static.mjs, options in static/static-options.mjs)
//   weapons/<id>.glb             per-body weapon sprites (humanoid or mounted rider)
import { readdirSync, statSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, renameSync } from 'node:fs';
import { join, relative, basename, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const COMPACT = HERE;
const QUAD = join(HERE, 'quad', 'bake-quad.mjs');
const { bakeCharacter, pngDecode, pngEncode } = await import(pathToFileURL(join(COMPACT, 'bake-core.mjs')).href);
const CO = await import(pathToFileURL(join(COMPACT, 'character-options.mjs')).href);
const BASE_CELL = 64;
const STYLE_A_OPTS = { cell: BASE_CELL, style: 'smooth', stylize: { ...CO.STYLE_A } };
const CATS = ['characters', 'animals', 'weapons', 'vehicles', 'ships', 'aircraft', 'buildings', 'trees', 'props'];
const STATIC_CATS = ['vehicles', 'ships', 'aircraft', 'buildings', 'trees', 'props'];
const argv = process.argv.slice(2);
let inbox = join(REPO, 'models-inbox'), outRoot = join(REPO, 'assets/glb'), force = false, only = null, gearFile = CO.GEAR_FILE, prune = false, dryRun = false, catScope = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--inbox') inbox = resolve(argv[++i]);
  else if (argv[i] === '--out') outRoot = resolve(argv[++i]);
  else if (argv[i] === '--force') force = true;
  else if (argv[i] === '--only') only = argv[++i];
  else if (argv[i] === '--gear') gearFile = resolve(argv[++i]);
  else if (argv[i] === '--prune') prune = true;
  else if (argv[i] === '--dry-run') dryRun = true;
  else if (argv[i] === '--category') catScope = new Set(String(argv[++i] || '').split(',').filter(Boolean));
  else { console.error('unknown arg ' + argv[i]); process.exit(2); }
}
const log = (...a) => console.log('[build-assets]', ...a);
if (catScope) for (const c of catScope) if (!CATS.includes(c)) { console.error('[build-assets] --category ' + c + ': not one of ' + CATS.join(',')); process.exit(2); }
const CACHE_FILE = join(outRoot, '.cache.json');
const TMP = join(outRoot, '.tmp');
const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, 'utf8')) : {};
// Bake versions per job family = hash of the bake sources that family runs (browser pages, rig, clips/roles,
// segmentation, stylize, packers) + the three/playwright versions, so a code change only invalidates the jobs it affects:
//   static  static/** + bake-core.mjs (packer, PNG) + stylize.mjs + js/renderer/iso.js
//   char    every source except static/** and quad/**
//   anim    (rider/animal/cart) every source except static/**
// This script only orchestrates; the options it passes to a bake are hashed per job in sigFor (with the GLB, sidecars,
// unit-gear entry, weapon attach, building footprint).
function srcFiles(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) srcFiles(p, acc); else if (/\.(m?js|html)$/.test(e.name)) acc.push(p);
  }
  return acc;
}
const pkgVersion = (name) => { try { return JSON.parse(readFileSync(join(REPO, 'node_modules', name, 'package.json'), 'utf8')).version; } catch { return 'absent'; } };
const BAKE_SOURCES = srcFiles(HERE).filter(f => f !== fileURLToPath(import.meta.url));
const under = (f, d) => relative(HERE, f).split(sep)[0] === d;
const hashSources = (list, extra = []) => {
  const h = createHash('sha1');
  for (const f of list) h.update(relative(REPO, f) + '\0').update(readFileSync(f));
  h.update('three@' + pkgVersion('three') + ' playwright@' + pkgVersion('playwright'));
  return h.digest('hex').slice(0, 12);
};
const VERSIONS = {
  static: hashSources([...BAKE_SOURCES.filter(f => under(f, 'static') || ['bake-core.mjs', 'stylize.mjs'].includes(relative(HERE, f))), join(REPO, 'js/renderer/iso.js')]),
  char: hashSources(BAKE_SOURCES.filter(f => !under(f, 'static') && !under(f, 'quad'))),
  anim: hashSources(BAKE_SOURCES.filter(f => !under(f, 'static'))),
};
const versionOf = (kind) => kind === 'static' ? VERSIONS.static : kind === 'char' ? VERSIONS.char : VERSIONS.anim;
const bakeVersion = createHash('sha1').update(JSON.stringify(VERSIONS)).digest('hex').slice(0, 12); // index.json info only
const { bakeStaticCat } = await import(pathToFileURL(join(HERE, 'static', 'bake-static.mjs')).href);
const { staticOptions } = await import(pathToFileURL(join(HERE, 'static', 'static-options.mjs')).href);

// ---- game config (eras, units, buildings) via dynamic import of js/config ----
const civUnits = await import(pathToFileURL(join(REPO, 'js/config/civUnits.js')).href);
const buildingFootprint = (id) => { const b = civUnits.CIV_BUILDINGS.find(x => x.id === id); return b ? { w: b.footprint.w, h: b.footprint.h } : null; };
const eraIds = [...new Set(civUnits.CIV_UNIT_TYPES.map(u => u.eraId))];
const UNITS = civUnits.CIV_UNIT_TYPES.map(u => ({ id: u.id, eraId: u.eraId, mounted: !!u.mounted, animProfile: u.animProfile }));
const GEARX = CO.loadGear(gearFile);
const GEAR = GEARX.units, BODIES = GEARX.bodies;
const weaponSpecs = (id) => (BODIES[id] && BODIES[id].embedded === true) ? [] : CO.weaponSpecs(id, { inbox, gear: GEARX });

// ---- scan inbox per naming rules ----
function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, acc); else if (e.isFile() && /\.glb$/i.test(e.name)) acc.push(p);
  }
  return acc;
}
const files = walk(inbox).map(f => {
  const rel = relative(inbox, f).split(sep);
  return { file: f, cat: rel[0], name: basename(f).replace(/\.glb$/i, ''), rel: rel.join('/') };
}).filter(f => {
  if (!CATS.includes(f.cat)) { log('skip (not in a category folder):', f.rel); return false; }
  if (f.name.includes('__')) return false; // resolve optional parts from their parent below
  return true;
});
const hasFile = (cat, name) => files.some(f => f.cat === cat && f.name === name);
const animalFile = (id) => join(inbox, 'animals', id + '.glb');
// composite plan: unit -> mount id, for units whose rider (characters/<unit>) or chariot (vehicles/<unit>) and mount animal both exist
const riderMount = {}, cartMount = {};
for (const u of UNITS) {
  const g = GEAR[u.id];
  if (!g || !g.mount || !hasFile('animals', g.mount)) continue;
  if (hasFile('characters', u.id)) riderMount[u.id] = g.mount;
  if (u.animProfile === 'chariot' && hasFile('vehicles', u.id)) cartMount[u.id] = g.mount;
}
const jobs = [];
for (const f of files) {
  let j;
  if (f.cat === 'characters' && riderMount[f.name]) j = { ...f, key: 'characters/' + f.name, kind: 'rider', mount: riderMount[f.name] };
  else if (f.cat === 'characters') j = { ...f, key: 'characters/' + f.name, kind: 'char' };
  else if (f.cat === 'animals') j = { ...f, key: 'animals/' + f.name, kind: 'animal' };
  else if (f.cat === 'vehicles' && cartMount[f.name]) j = { ...f, key: 'vehicles/' + f.name, kind: 'cart', mount: cartMount[f.name] };
  else j = { ...f, key: f.cat + '/' + f.name, kind: STATIC_CATS.includes(f.cat) ? 'static' : 'skip' };
  const selected = (!only || j.key === only || f.name === only) && (!catScope || catScope.has(f.cat));
  if (j.kind === 'static' && ['vehicles', 'ships', 'aircraft'].includes(j.cat)) {
    const partFile = kind => join(dirname(f.file), f.name + '__' + kind + '.glb');
    for (const kind of ['wheel', 'rotor']) {
      const path = partFile(kind);
      if (existsSync(path)) { j.spinPart = { path, kind }; break; }
    }
    const file = partFile('turret');
    if (existsSync(file)) {
      j.turret = j.key + '__turret';
      const name = f.name + '__turret';
      jobs.push({ file, name, cat: f.cat, key: j.turret, kind: 'static', standalonePart: true, selected: selected || ((only === j.turret || only === name) && (!catScope || catScope.has(f.cat))) });
    }
  }
  j.selected = selected;
  jobs.push(j);
}
if (only && !jobs.some(j => j.selected)) { console.error('[build-assets] --only ' + only + (catScope ? ' --category ' + [...catScope] : '') + ': no such key/name in ' + inbox); process.exit(2); }
if (catScope && !jobs.some(j => j.selected && j.kind !== 'skip')) { log('no GLBs in ' + [...catScope].map(c => relative(REPO, join(inbox, c)) + '/').join(', ') + ' - nothing to bake, outputs and index.json unchanged'); process.exit(0); }

// ---- sidecars next to the GLBs (fitted/corrected by hand, honoured when present; never written by this script) ----
const lmOf = (j) => join(dirname(j.file), j.name + '.landmarks.json');       // humanoid joints (characters)
const quadLmOf = (file, id) => join(dirname(file), id + '.quad-landmarks.json'); // quadruped joints (animals)
const partsOf = (j) => join(dirname(j.file), j.name + '.parts.json');       // chariot hitch / offset (vehicles)
// signature of everything a job depends on: bake sources (bakeVersion), input files by content, resolved options
const hashMemo = new Map();
const fileSig = (f) => { if (!existsSync(f)) return 'absent:' + relative(inbox, f); if (!hashMemo.has(f)) hashMemo.set(f, createHash('sha1').update(readFileSync(f)).digest('hex')); return relative(inbox, f) + ':' + hashMemo.get(f); };
function sigFor(j) {
  const deps = [j.file];
  const extra = [versionOf(j.kind), j.kind];
  if (j.kind === 'char' || j.kind === 'rider') {
    const specs = weaponSpecs(j.name);
    deps.push(lmOf(j), ...specs.map(w => w.file));
    extra.push(JSON.stringify(BODIES[j.name] || null), JSON.stringify(specs.map(w => [w.name, w.bone, w.offset, w.rotationDeg, w.scale])), JSON.stringify(STYLE_A_OPTS));
  }
  if (j.kind === 'rider') { deps.push(animalFile(j.mount), quadLmOf(animalFile(j.mount), j.mount)); }
  if (j.kind === 'animal') deps.push(quadLmOf(j.file, j.name));
  if (j.kind === 'cart') deps.push(animalFile(j.mount), quadLmOf(animalFile(j.mount), j.mount), partsOf(j));
  if (j.spinPart) deps.push(j.spinPart.path, partsOf(j));
  if (j.kind === 'rider' || j.kind === 'cart') extra.push(JSON.stringify(GEAR[j.name] || null));
  if (j.kind === 'static') extra.push(JSON.stringify(staticOptions(j.cat, j.name)), JSON.stringify(j.cat === 'buildings' ? buildingFootprint(j.name) : null));
  return createHash('sha1').update(deps.map(fileSig).concat(extra).join('|')).digest('hex');
}
function fileBytes(dir) { let n = 0; if (!existsSync(dir)) return 0; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); n += e.isDirectory() ? fileBytes(p) : statSync(p).size; } return n; }
// quadruped / rider+mount / chariot bake via quad/bake-quad.mjs (one browser run per job); output copied into outRoot
function quadBake(j, dest) {
  const tmp = join(TMP, 'quad', j.key.replace('/', '_'));
  rmDir(tmp); mkdirSync(tmp, { recursive: true });
  const animal = j.kind === 'animal' ? j.file : animalFile(j.mount);
  const id = j.kind === 'animal' ? j.name : j.mount;
  const args = [QUAD, '--glb', animal, '--id', id];
  if (j.kind === 'rider') {
    args.push('--rider', j.file, '--rider-landmarks', lmOf(j), '--gear', gearFile);
    for (const w of weaponSpecs(j.name)) args.push('--weapon', w.file + '@' + w.bone);
  }
  if (j.kind === 'cart') { args.push('--cart', j.file); if (existsSync(partsOf(j))) args.push('--parts', partsOf(j)); }
  args.push('--out', tmp, '--review', join(tmp, 'review'));
  try { execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 900000, maxBuffer: 64 << 20 }); }
  catch (e) { const txt = String(e.stderr || e.message || e); throw new Error('bake-quad failed: ' + txt.split('\n').filter(l => /error/i.test(l)).slice(-2).join(' / ').slice(0, 300)); }
  const rep = JSON.parse(readFileSync(join(tmp, 'report.json'), 'utf8'));
  const ent = JSON.parse(readFileSync(join(tmp, 'entries.json'), 'utf8'));
  if (!ent[j.key]) throw new Error('bake-quad produced no ' + j.key);
  rmDir(dest); cpSync(join(tmp, j.key), dest, { recursive: true });
  const jr = rep.jobs.find(x => x.key === j.key);
  rmDir(tmp);
  return { atlas: { w: jr.atlas[0], h: jr.atlas[1] }, clipped: jr.clipped, pageErrors: rep.pageErrors || [] };
}

if (dryRun) {
  for (const j of jobs) {
    if (j.kind === 'skip') continue;
    const has = existsSync(join(outRoot, j.key, 'atlas.json'));
    const st = !j.selected ? (has ? 'kept (not selected)' : 'absent (not selected)') : (!force && cache[j.key] === sigFor(j) && has) ? 'cached' : 'BAKE';
    log(j.key.padEnd(44), j.kind.padEnd(7), st);
  }
  log('versions', JSON.stringify(VERSIONS), '(dry run: nothing written)');
  process.exit(0);
}
const rows = [], entries = {};
let failures = 0;
const pendingEntries = [];
for (const j of jobs) {
  const od = join(outRoot, j.key);
  const t0 = performance.now();
  try {
    if (j.kind === 'skip') { if (j.selected) rows.push({ key: j.key, status: 'SKIP standalone (per-body weapon source)' }); continue; }
    if (!j.selected) { /* not requested by --only: keep its existing output in the index */ }
    else if (!force && cache[j.key] === sigFor(j) && existsSync(join(od, 'atlas.json'))) {
      rows.push({ key: j.key, status: 'cached' });
    } else {
      const sd = join(TMP, 'stage', j.key); // staging dir: promoted to od only when the bake is clean
      rmDir(sd); mkdirSync(sd, { recursive: true });
      const failBefore = failures;
      let st = '';
      if (j.kind === 'char') {
        const co = CO.characterOptions(j.name, { inbox, gear: GEARX });
        const W = co.weapons;
        const r = await bakeCharacter({ ...co, out: sd, ...STYLE_A_OPTS, metrics: false, log: null });
        if (W.length) splitWeapons(sd, W.map(w => w.name));
        if (r.clipped && r.clipped.length) failures++;
        if (r.pageErrors && r.pageErrors.length) failures++;
        rows.push({ key: j.key, status: 'baked role=' + (r.info.role || '-') + ' clips=' + r.clips.map(c => c.name + ':' + c.frames).join(',') + ' cell=' + r.cell.w + 'x' + r.cell.h + ' pxPerUnit=' + r.pxPerUnit.toFixed(2) + (co.landmarks ? '' : ' NO landmarks sidecar (in-memory auto-fit, verify)') + (r.pageErrors && r.pageErrors.length ? ' PAGE ERRORS: ' + r.pageErrors.slice(0, 2).join(' / ') : ''), atlas: r.atlas, clipped: r.clipped ? r.clipped.length : 0, clippedList: r.clipped, ms: Math.round(performance.now() - t0) });
      } else if (j.kind === 'rider' || j.kind === 'animal' || j.kind === 'cart') {
        const hadLm = j.kind === 'animal' ? existsSync(quadLmOf(j.file, j.name)) : true;
        const r = quadBake(j, sd);
        if (r.clipped) failures++;
        if (r.pageErrors.length) failures++;
        st = (j.kind === 'rider' ? 'baked rider+mount (' + j.mount + ')' : j.kind === 'cart' ? 'baked chariot composite (pulled by ' + j.mount + ')' : 'baked quadruped')
          + (!hadLm ? ' - no quad landmarks sidecar (in-memory auto-fit, verify; suggestion in the bake log)' : '');
        rows.push({ key: j.key, status: st, atlas: r.atlas, clipped: r.clipped, ms: Math.round(performance.now() - t0) });
      } else if (j.kind === 'static') {
        let spinPart;
        if (j.spinPart) {
          const parts = existsSync(partsOf(j)) ? JSON.parse(readFileSync(partsOf(j), 'utf8')) : {};
          spinPart = { ...j.spinPart, offset: parts[j.spinPart.kind] ?? [0, 0, 0] };
        }
        const so = staticOptions(j.cat, j.name);
        const r = await bakeStaticCat({ ...so, spinPart, standalonePart: j.standalonePart, glb: j.file, category: j.cat, id: j.name, out: sd, log: null });
        if (r.clipped) failures++;
        const root = r.json.root ? ' root=trunk' : '';
        rows.push({ key: j.key, status: 'baked static ' + r.json.mode + ' frames=' + r.frames + ' cell=' + r.cell + ' px/unit=' + r.pxPerUnit.toFixed(1) + root, atlas: r.atlas, cell: r.cell, clipped: r.clipped, ms: Math.round(performance.now() - t0) });
      }
      // ship only runtime files: drop debug metrics written by the category bakers
      rmSync(join(sd, 'sizes.json'), { force: true });
      if (failures === failBefore && existsSync(join(sd, 'atlas.json'))) {
        rmDir(od); mkdirSync(dirname(od), { recursive: true }); renameSync(sd, od);
        cache[j.key] = sigFor(j);
      } else {
        rmDir(sd); delete cache[j.key];
        rows[rows.length - 1].status += existsSync(join(od, 'atlas.json')) ? ' - NOT promoted, previous atlas kept' : ' - NOT promoted (no previous atlas)';
      }
    }
  } catch (e) { failures++; rows.push({ key: j.key, status: 'FAILED: ' + (e.message || e) + (existsSync(join(od, 'atlas.json')) ? ' - previous atlas kept' : '') }); delete cache[j.key]; }
  if (existsSync(join(od, 'atlas.json'))) pendingEntries.push({ ...j, od });
}
mkdirSync(outRoot, { recursive: true });
// prune generated outputs whose source GLB left the inbox (only folders this pipeline writes: <cat>/<id>/atlas.json)
const liveKeys = new Set(jobs.filter(j => j.kind !== 'skip').map(j => j.key));
const pruned = [];
if (prune && !only) for (const cat of CATS.filter(c => !catScope || catScope.has(c))) {
  const cd = join(outRoot, cat);
  if (!existsSync(cd)) continue;
  for (const e of readdirSync(cd, { withFileTypes: true })) {
    const key = cat + '/' + e.name;
    if (e.isDirectory() && !liveKeys.has(key) && existsSync(join(cd, e.name, 'atlas.json'))) { rmDir(join(cd, e.name)); pruned.push(key); }
  }
}
for (const k of Object.keys(cache)) if (!liveKeys.has(k)) delete cache[k];
// write only on change, so a fully cached scoped run leaves .cache.json and index.json byte-identical
const writeIfChanged = (file, text) => { if (existsSync(file) && readFileSync(file, 'utf8') === text) return false; writeFileSync(file, text); return true; };
writeIfChanged(CACHE_FILE, JSON.stringify(cache, null, 1));

// ---- index.json (contract glb-assets/1) ----
for (const p of pendingEntries) {
  const atlas = JSON.parse(readFileSync(join(p.od, 'atlas.json'), 'utf8'));
  const animLike = p.kind !== 'static';   // characters (humanoid or rider+mount), animals, chariot composites
  const clips = animLike ? Object.fromEntries(Object.entries(atlas.clips || {}).map(([n, c]) => [n, c.frames])) : (atlas.clips || { static: 1 });
  const era = p.kind === 'char' ? CO.eraOf(p.name, GEARX, eraIds) : null;
  entries[p.key] = { category: p.cat, dir: p.key + '/', era, kind: animLike ? 'anim' : 'static', clips,
    dirs: animLike || !atlas.dirs ? ['S', 'SW', 'W', 'NW', 'N'] : atlas.dirs, bytes: fileBytes(p.od) };
  if (animLike && atlas.mask === null) entries[p.key].hasMask = false;
  if (p.kind === 'char') Object.assign(entries[p.key], { role: atlas.role || null, cell: atlas.cell, pivot: { x: atlas.pivot.x, y: atlas.pivot.y }, pxPerUnit: atlas.pxPerUnit ?? null, figurePx: atlas.figurePx ?? null, gear: (BODIES[p.name] && BODIES[p.name].embedded) ? 'embedded' : null });
  if (p.turret && entries[p.turret]) entries[p.key].turret = p.turret;
  if (p.kind === 'rider' || p.kind === 'cart') entries[p.key].mount = 'animals/' + p.mount;
  if (p.kind === 'cart') entries[p.key].hitch = 'vehicle front at horse centre - hitch.distance * horse length (default 0.55); see vehicles/<id>.parts.json';
  if (!animLike) { // static atlas: pivot = ground-contact point (cell px) from frame 0; world size = bbox in game units (x,y,z)
    entries[p.key].pivot = atlas.frames && atlas.frames[0] ? atlas.frames[0].pivot : null;
    entries[p.key].cell = atlas.cell; entries[p.key].pxPerUnit = atlas.pxPerUnit; entries[p.key].worldSize = atlas.bboxSize || null;
    if (atlas.root) entries[p.key].root = atlas.root.mode; }
}
const units = {};
// body key per unit: rider+mount composite (characters/<unit>), chariot composite (vehicles/<unit>), else humanoid characters/<unit>
const bodiesFor = (unitId) => { const k = (cartMount[unitId] ? 'vehicles/' : 'characters/') + unitId; return entries[k] ? [k] : []; };
for (const u of UNITS) {
  const g = GEAR[u.id] || { weapons: [], mount: null };
  const bodies = bodiesFor(u.id);
  const mountKey = g.mount && entries['animals/' + g.mount] ? 'animals/' + g.mount : null;
  // bodies with embedded gear never get weapon overlays
  const embedded = bodies.some(k => entries[k] && entries[k].gear === 'embedded');
  units[u.id] = { bodies, weapons: (cartMount[u.id] || embedded) ? [] : g.weapons.filter(w => existsSync(join(inbox, 'weapons', w + '.glb'))), mount: mountKey };
}
// villager@<eraId>: era-specific bodies in order male, female (no generic fallback)
for (const era of eraIds) {
  const b = ['male', 'female'].map(s => 'characters/villager_' + era + '_' + s).filter(k => entries[k]);
  if (b.length) units['villager@' + era] = { bodies: b, weapons: [], mount: null };
}
const index = { schema: 'glb-assets/1', cell: BASE_CELL, pxPerUnit: +(0.64 * BASE_CELL).toFixed(2), stylize: { style: 'A', ...CO.STYLE_A }, bakeVersion, bakeVersions: VERSIONS, generated: null, entries, units };
const INDEX_FILE = join(outRoot, 'index.json');
const prevIndex = (() => { try { return JSON.parse(readFileSync(INDEX_FILE, 'utf8')); } catch { return null; } })();
const sameContent = prevIndex && JSON.stringify({ ...prevIndex, generated: null }) === JSON.stringify(index);
index.generated = sameContent ? prevIndex.generated : new Date().toISOString();
const indexWritten = writeIfChanged(INDEX_FILE, JSON.stringify(index, null, 1));
rmDir(TMP);
for (const r of rows) {
  log(r.key, '->', r.status, r.atlas ? 'atlas ' + r.atlas.w + 'x' + r.atlas.h : '', r.clipped ? 'CLIPPED ' + r.clipped : '', r.ms ? r.ms + 'ms' : '');
  if (Array.isArray(r.clippedList) && r.clippedList.length) log('  clipped frames:', JSON.stringify(r.clippedList.slice(0, 8)));
}
if (pruned.length) log('pruned stale outputs (source GLB no longer in the inbox):', pruned.join(', '));
const cached = rows.filter(r => r.status === 'cached').length;
log('index.json', indexWritten ? 'written' : 'unchanged', 'entries', Object.keys(entries).length, 'units', Object.keys(units).length, 'cached', cached, 'failures', failures, 'versions', JSON.stringify(VERSIONS));
if (failures) process.exitCode = 1;
// Split bakeCharacter's combined weapons/atlas.* into per-weapon folders weapons/<key>/{atlas.png,atlas.json} (contract).
function splitWeapons(od, keys) {
  const wdir = join(od, 'weapons');
  const src = JSON.parse(readFileSync(join(wdir, 'atlas.json'), 'utf8'));
  const img = pngDecode('data:image/png;base64,' + readFileSync(join(wdir, 'atlas.png')).toString('base64'));
  const out = {};
  for (const key of keys) {
    const fr = src.frames.filter(f => f.prop === key);
    const bind = src.sprites.filter(s => s.prop === key);
    const W = Math.max(1, ...fr.map(f => f.w)), H = Math.max(1, fr.reduce((a, f) => a + f.h + 1, 0));
    const dst = new Uint8Array(W * H * 4); const frames = []; let y = 0;
    for (const f of fr) {
      for (let r = 0; r < f.h; r++) dst.set(img.d.subarray(((f.y + r) * img.w + f.x) * 4, ((f.y + r) * img.w + f.x + f.w) * 4), ((y + r) * W) * 4);
      frames.push({ clip: f.clip, dir: f.dir, frame: f.frame, hand: f.hand, front: f.front, x: 0, y, w: f.w, h: f.h, offsetX: f.offsetX, offsetY: f.offsetY });
      y += f.h + 1;
    }
    const wd = join(wdir, key); mkdirSync(wd, { recursive: true });
    writeFileSync(join(wd, 'atlas.png'), pngEncode(W, H, dst));
    writeFileSync(join(wd, 'atlas.json'), JSON.stringify({ schema: 'compact-weapon-sprites/1', key, image: 'atlas.png', size: { w: W, h: H }, cell: src.cell, frames, bind: bind.map(b => ({ dir: b.dir, hand: b.hand, x: b.x, y: b.y, w: b.w, h: b.h, offsetX: b.offsetX, offsetY: b.offsetY, anchor: b.anchor, bindAngle: b.bindAngle, bindFront: b.bindFront })) }, null, 1));
    out[key] = { frames: frames.length, w: W, h: H };
  }
  rmSync(join(wdir, 'atlas.png')); rmSync(join(wdir, 'atlas.json'));
  return out;
}
function rmDir(d) { rmSync(d, { recursive: true, force: true }); }
