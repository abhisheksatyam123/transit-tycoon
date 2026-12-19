// review.mjs - OPTIONAL high-resolution, sprite-only review export for the Stone Age units.
// Same rig input, role clips, timing and pose as the game bake (character-options.mjs -> bake-core.mjs bakeCharacter),
// but at a larger base cell and without mask / sizes / weapon outputs. Writes only under --out (never assets/glb).
//
//   bun tools/sprites/review.mjs --out <dir>                   # all ten units, cell 192
//   bun tools/sprites/review.mjs --out <dir> --cell 256 --only clubman,spearman
//   bun tools/sprites/review.mjs --out <dir> --inbox models-inbox --force
// --out defaults to dist/sprites-review (git-ignored build folder). Nothing is deleted recursively.
//
// Output per stem:  <out>/<stem>/atlas.png + atlas.json   (compact-atlas/1, same schema as the game atlases)
// Output overall:   <out>/index.json                       (glb-review-hd/1: entries keyed by stem, dir, cell, figurePx)
// Runs bakes sequentially: each bakeCharacter starts its own Chromium. Exit 1 if any unit is clipped or fails.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const DEFAULT_OUT = join(REPO, 'dist', 'sprites-review');   // ignored build folder; always overridable with --out
const STONE_AGE = ['clubman', 'spearman', 'villager_stone_age_male', 'villager_stone_age_female', 'stone_age_archer',
  'stone_age_chief', 'stone_age_scout', 'stone_age_shaman', 'stone_age_oldman', 'stone_age_stone_thrower'];
// files a review export must not contain (masks / metrics / weapon passes are game-only outputs); removed one by one, never recursively
const DROP_FILES = ['mask.png', 'sizes.json', 'palette.json', 'weapons/atlas.png', 'weapons/atlas.json'];
const DROP_DIRS = ['weapons'];

function parseArgs(argv) {
  const a = { cell: 192, out: DEFAULT_OUT, inbox: join(REPO, 'models-inbox'), only: null, force: false, outGiven: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--cell') a.cell = Number(argv[++i]);
    else if (k === '--out') { a.out = resolve(argv[++i]); a.outGiven = true; }
    else if (k === '--inbox') a.inbox = resolve(argv[++i]);
    else if (k === '--only') a.only = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (k === '--help' || k === '-h') { console.log('usage: bun tools/sprites/review.mjs [--out DIR] [--cell 64..512] [--only stem,stem] [--inbox DIR] [--force]'); process.exit(0); }
    else if (k === '--force') a.force = true;
    else throw new Error('unknown argument ' + k);
  }
  if (a.only && !a.only.length) throw new Error('--only is empty');
  if (!Number.isInteger(a.cell) || a.cell < 64 || a.cell > 512) throw new Error('--cell must be an integer 64..512');
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { loadGear, characterOptions, STYLE_A, scaleStylize } = await import('./character-options.mjs');
  const { bakeCharacter } = await import('./bake-core.mjs');
  const stems = args.only || STONE_AGE;
  for (const s of stems) if (!STONE_AGE.includes(s)) throw new Error('not a Stone Age unit: ' + s + ' (known: ' + STONE_AGE.join(', ') + ')');
  const gear = loadGear();
  mkdirSync(args.out, { recursive: true });
  const indexPath = join(args.out, 'index.json');
  const index = existsSync(indexPath) && !args.force ? JSON.parse(readFileSync(indexPath, 'utf8')) : { entries: {} };
  const failed = [];
  for (const stem of stems) {
    const glb = join(args.inbox, 'characters', stem + '.glb');
    if (!existsSync(glb)) { console.error('missing input ' + glb); failed.push(stem); continue; }
    const dir = join(args.out, stem);
    const t0 = Date.now();
    const o = characterOptions(stem, { inbox: args.inbox, gear });
    const r = await bakeCharacter({
      ...o, out: dir, cell: args.cell, style: 'smooth', stylize: scaleStylize(STYLE_A, args.cell),
      masks: false, metrics: false, log: null
    });
    for (const f of DROP_FILES) { const p = join(dir, f); if (existsSync(p)) unlinkSync(p); }
    for (const d of DROP_DIRS) { const p = join(dir, d); if (existsSync(p) && readdirSync(p).length === 0) rmdirSync(p); }
    if (r.clipped && r.clipped.length) { console.error(stem + ': ' + r.clipped.length + ' clipped frames, not accepted: ' + r.clipped.slice(0, 12).map(c => c.clip + '/' + c.dir + '/' + c.frame + (c.edge ? ' edge' : ' empty')).join(', ')); failed.push(stem); continue; }
    const json = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf8'));
    json.mask = null;
    writeFileSync(join(dir, 'atlas.json'), JSON.stringify(json, null, 1));
    index.entries[stem] = { dir: stem + '/', cell: json.cell, baseCell: json.baseCell ?? args.cell, figurePx: json.figurePx,
      role: json.role ?? null, bytes: statSync(join(dir, 'atlas.png')).size + statSync(join(dir, 'atlas.json')).size,
      frames: json.frames.length };
    console.log(stem.padEnd(26), 'cell', JSON.stringify(json.cell), 'figurePx', json.figurePx, 'bytes', index.entries[stem].bytes, 'ms', Date.now() - t0);
  }
  index.schema = 'glb-review-hd/1';
  index.baseCell = args.cell;
  index.generated = new Date().toISOString();
  writeFileSync(indexPath, JSON.stringify(index, null, 1));
  if (failed.length) { console.error('FAILED: ' + failed.join(', ')); process.exit(1); }
  console.log('wrote', args.out);
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
