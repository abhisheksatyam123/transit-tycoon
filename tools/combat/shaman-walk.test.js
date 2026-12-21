// Regression: Shaman walk (south/front) was cropped by a straight horizontal header
// mask (baseline-210 cut antlers/staff off in every front frame, see import-shaman.mjs).
// Checks ALL 40 stored walk frames (5 stored dirs x 8; E/NE/SE are viewer mirrors of
// W/NW/SW) on decoded alpha geometry — no hash pinning:
//   1. No long flat cut across the top: the first content rows must stay narrow
//      (tips) and the top row must not hold a wide solid run spanning the figure.
//   2. Visible silhouette height must be plausible vs figurePx: in baseline the
//      front walk content was only ~50px while every other walk dir/clip content
//      is ~56-65px (figurePx 64) — antlers/staff reach the full figure height.
// Paths resolve relative to the repo root; SHAMAN_WALK_ATLAS_DIR (dir holding
// atlas.json + atlas.png) may override for baseline verification only.
import { expect, test } from 'bun:test';
import { readFileSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';

const ROOT = new URL('../../', import.meta.url);
const ATLAS_DIR = process.env.SHAMAN_WALK_ATLAS_DIR || 'assets/glb/characters/stone_age_shaman';
const readAtlas = (name) => readFileSync(new URL(ATLAS_DIR + '/' + name, ROOT));
const atlas = JSON.parse(readAtlas('atlas.json').toString('utf8'));
const png = PNG.sync.read(readAtlas('atlas.png'));
expect(atlas.frames?.length).toBeGreaterThan(0);

const walk = atlas.frames.filter(f => f.clip === 'walk');
const ALPHA = 40; // same foreground threshold as the importer

function rowStats(f, y) {
  let n = 0, run = 0, best = 0, lo = Infinity, hi = -1;
  for (let x = 0; x < f.w; x++) {
    const a = png.data[((f.y + y) * png.width + (f.x + x)) * 4 + 3];
    if (a > ALPHA) { n++; run++; best = Math.max(best, run); lo = Math.min(lo, x); hi = x; } else run = 0;
  }
  return { n, best, span: n ? hi - lo + 1 : 0 };
}
function contentH(f) {
  let mn = Infinity, mx = -1;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (png.data[((f.y + y) * png.width + (f.x + x)) * 4 + 3] > ALPHA) { mn = Math.min(mn, y); mx = Math.max(mx, y); }
  }
  return { h: mx - mn + 1, top: mn };
}

test('stored walk coverage: 5 stored dirs x 8 frames, figurePx sane', () => {
  expect(atlas.figurePx).toBeGreaterThan(0);
  expect(new Set(walk.map(f => f.dir)).size).toBe(5);
  for (const d of atlas.dirs) expect(walk.filter(f => f.dir === d).length).toBe(8);
});

test('no flat horizontal cut across the top of any walk frame', () => {
  const offenders = [];
  for (const f of walk) {
    const { top } = contentH(f);
    // A clipped frame starts mid-silhouette: its first content row is a wide
    // solid run (baseline south frames: 22-44 px runs, span ~frame width).
    // Intact frames start on antler/staff tips: <=4 px runs in the top rows.
    const rows = [0, 1, 2].map(dy => rowStats(f, Math.min(top + dy, f.h - 1)));
    const flat = rows.some(r => r.best > 8) || rows[0].span > f.w * 0.6;
    if (flat) offenders.push(`walk//f topRuns= span=/`);
  }
  expect(offenders).toEqual([]);
});

test('walk silhouette height is plausible in every stored direction', () => {
  const byDir = {};
  for (const f of walk) {
    const { h } = contentH(f);
    byDir[f.dir] = Math.max(byDir[f.dir] || 0, h);
  }
  // Baseline bug: south walk content maxed at 52px while SW/W/NW/N were 61-64px
  // (figurePx 64). Corrected south is 65px. Allow 12% figurePx slack for pose
  // variation, but every direction must come within reach of the tallest one and
  // of figurePx — a direction missing its antlers/staff cannot.
  const tallest = Math.max(...Object.values(byDir));
  const offenders = [];
  for (const [d, h] of Object.entries(byDir)) {
    if (h < 0.88 * atlas.figurePx || h < 0.85 * tallest)
      offenders.push(`walk/ contentH= figurePx= tallestDir=`);
  }
  expect(offenders).toEqual([]);
});

test('south walk frames keep antler tips above the forehead', () => {
  const south = walk.filter(f => f.dir === 'S').sort((a, b) => a.frame - b.frame);
  expect(south.length).toBe(8);
  for (const f of south) {
    const { h, top } = contentH(f);
    // Intact: thin tips first (top content row <=4 px), then ~full figure height.
    // Baseline: top content row was 22-44 px and height only ~50-52px.
    expect(rowStats(f, top).n).toBeLessThanOrEqual(4);
    expect(h).toBeGreaterThanOrEqual(0.85 * atlas.figurePx); // min corrected south contentH is 56px (LOW passing pose); baseline was 49-52
    expect(existsSync(new URL(ATLAS_DIR + '/atlas.json', ROOT))).toBe(true);
  }
});
