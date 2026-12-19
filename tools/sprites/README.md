# tools/sprites - GLB to sprite pipeline

Turns GLBs in `models-inbox/` into sprite atlases in `assets/glb/` plus `assets/glb/index.json` (contract `glb-assets/1`). The game falls back to its vector art when no entry exists.

## Setup

- `bun install` at the repo root (installs `three` 0.187.0 from `package.json`, used by `bake.html` via `/node_modules/three`).
- Playwright Chromium for the browser bakes: `bunx playwright install chromium` (once per machine).

## Usage

```
bun run sprites:plan                 # dry run: bake / cached / kept per job, writes nothing
bun run sprites:trees                # models-inbox/trees/*.glb      -> assets/glb/trees/<id>/
bun run sprites:buildings            # models-inbox/buildings/*.glb  -> assets/glb/buildings/<id>/
bun run sprites:characters           # models-inbox/characters/*.glb -> assets/glb/characters/<id>/
bun run sprites                      # every category (same as: bun tools/sprites/build-assets.mjs)
bun tools/sprites/build-assets.mjs --only clubman        # one job (key or name)
bun tools/sprites/build-assets.mjs --category trees,props # any category list
bun tools/sprites/build-assets.mjs --force               # ignore cache
bun tools/sprites/build-assets.mjs --inbox <dir> --out <dir> --gear <file>
```

`--category` and `--only` only select what is baked: unselected jobs keep their outputs and `index.json` entries. A
category with no GLBs exits 0 without writing anything. `--prune` (opt-in) is limited to the selected categories.

Outputs are cached per job in `<out>/.cache.json`. A job re-bakes when its GLB, sidecars, gear file, options or the bake
sources of its family change. Families: `static` (`static/**`, `bake-core.mjs`, `stylize.mjs`, `js/renderer/iso.js`),
`char` (everything except `static/` and `quad/`), `anim` (rider/animal/cart: everything except `static/`). Editing the
static baker therefore never re-bakes characters. `index.json` and `.cache.json` are rewritten only when their content
changes. Exit code 1 means a job failed or a frame was clipped.

## Static bakes (trees, buildings, props, vehicles, ships, aircraft)

Options per category, with optional per-id overrides, are in `static/static-options.mjs`.

- **Trees** (`trees/<id>.glb`): one SW view, 3 model yaw variants (0/120/240 deg) as frames 0..2 of clip `static`. Pivot =
  trunk base: `static/page.js` finds the narrowest lower trunk slice and follows it down to the ground, so an
  off-centre canopy, root flare, dirt disc or fallen log does not move the root, and every variant rotates about it.
  Fitted to 192 px model height. Each frame has `pivotInRect` (root inside the rect) and `heightPx` (root to top);
  `atlas.json` has `root: { mode: 'trunk', offsetFromBboxCentre, slice }` and the index entry has `root: 'trunk'`.
  The game draws a tree with `drawGlbTree` (scale = tree height / `pivotInRect.y`) and applies wind about the root.
  Tree ids are listed in `assets/trees/catalog.js`.
- **Buildings** (`buildings/<id>.glb`): the id must be a `CIV_BUILDINGS` id (`js/config/civUnits.js`), otherwise the job
  fails. One SW view (az PI/4 = tile axes); the GLB base bbox (x/z, including overhangs) is fitted into the footprint
  diamond `(w+h)*HALF_W` x `(w+h)*HALF_H`; pivot = diamond centre; front = +Z. The bake does not know which GLB axis is
  the footprint `w`: model the long side along GLB x for `w > h`.
- Single static bake for tuning: `bun tools/sprites/static/bake-static.mjs --glb <file> --category trees --id <id> --out <dir> [--sheet <png>] [--pivot bbox|trunk] [--height-px N]`.
- To test without touching the game assets use a scratch inbox/out: `bun tools/sprites/build-assets.mjs --inbox <dir> --out <dir> --category buildings`.

## Layout

- `build-assets.mjs` entry: discovers jobs, routes to a bake, writes `index.json`.
- `bake-core.mjs`, `stylize.mjs`, `compact-bake.mjs`, `segweights.mjs`, `page.js`, `bake.html`: humanoid bake (Playwright + three.js in the page).
- `rig/`: humanoid rig (`autorig.js`, `clips.js`, `rigscene.js`, `volumes.mjs`).
- `quad/`: quadruped, rider+mount and chariot bakes.
- `static/`: static bakes (`bake-static.mjs` node side, `page.js`/`page.html` browser side, `static-options.mjs`): buildings, trees, props, vehicles, ships, aircraft.
- `unit-gear.json`: unit to weapons and mount mapping (`weaponAttach` aliases), `weapons-src/attach.json` grip offsets.

## Troubleshooting

- **Clipped frames:** the body touches the cell edge. The job is reported as failed; do not ship it until fixed.
- **LOW-confidence auto-fit:** the humanoid landmarks are guessed. Correct `<id>.landmarks.json` next to the GLB, then `--force --only <id>`.
- **Missing weapon sprite:** a weapon key is only baked when `models-inbox/weapons/<key>.glb` exists. Embedded props inside a character GLB need no weapon file.
- **Wrong tint:** tint rules are runtime weights in `mask.png`; see `tintRule` in `page.js`. Stone Age units use source colours.
- Chromium is driven by Playwright; the bake needs `node_modules` installed at the repo root.

## Optional HD review export (`review.mjs`)

`tools/sprites/review.mjs` makes a higher-resolution, sprite-only copy of the Stone Age units for animation review. It is
optional and is not part of `build-assets.mjs` or the game build.

- Same rig input, role clips, timing and pose as the game bake: it uses `character-options.mjs` (`characterOptions`, `loadGear`, `STYLE_A`, `scaleStylize`) and `bakeCharacter` from `bake-core.mjs`.
- Larger base cell: `--cell` (default 192). The pixel scale follows it (pxPerUnit = 0.64 x cell), so the figure is `figurePx` cells tall, about 0.64 x cell.
- Sprite only: `masks: false` (no mask.png), `metrics: false` (no sizes.json), no weapon passes (Stone Age gear is embedded), no palette.
- Writes only under `--out` (default `dist/sprites-review/`, git-ignored). The game atlases in `assets/glb/` are never touched.

```
bun tools/sprites/review.mjs --out <dir>                    # all ten Stone Age units, cell 192 (--out defaults to dist/sprites-review)
bun tools/sprites/review.mjs --out <dir> --only clubman     # subset; unknown stems are rejected
bun tools/sprites/review.mjs --out <dir> --cell 256         # other base cell
```

Output: `<out>/<stem>/atlas.png` + `atlas.json` (schema `compact-atlas/1`, one folder per stem) and `<out>/index.json` (schema `glb-review-hd/1`, entries keyed by stem with `dir`, `cell`, `figurePx`, `bytes`). Each bake starts its own Chromium, so the units run one after another. The exit code is 1 if a unit is clipped or fails.

For LAN review, copy the folder to `assets/glb/review/`. The viewer (`assets/characters/bodies.html`) loads `../glb/review/index.json` only when the page is opened with `?hd=1`, and it shows an HD/Game toggle when the index is present. Without the folder or with `?hd=1` absent, the viewer behaves as before.
