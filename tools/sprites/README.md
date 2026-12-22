# Sprite import tools (PNG direct import)

Sprite-only workflow: unit art is imported directly from PNG sprite sheets/art.
No 3D model inbox and no browser 3D baker are used.

## Importers

- `bun tools/sprites/import-big-cats.mjs [source-directory [verification-directory]]` — lion, lioness, tiger and tigress; reads the original UUID-named PNGs from `~/Downloads` by default, optionally writes contact sheets.

- `bun tools/sprites/import-farmer.mjs` — farmer sprite sheet import
- `bun tools/sprites/import-clubman.mjs` — clubman sprite sheet import
- `bun tools/sprites/import-shaman.mjs` — shaman sprite sheet import
- `bun tools/sprites/import-spearman.mjs` — spearman sprite sheet import
- `bun tools/sprites/import-chieftain.mjs` — chieftain sprite sheet import
- `bun tools/sprites/import-sheet-unit.mjs` — shared sheet-unit importer used by the per-unit importers above (PNG decoding, atlas packing/metadata)
- `bun tools/sprites/embed-atlas-meta.mjs` — optionally embed `atlas.json` metadata into `atlas.png` as an iTXt chunk

Run an importer with `--help` for its sheet/output options; each writes/consumes PNG files via its own defaults.


## Animation extractor (`extract-animations.mjs`)

Generic, offline CLI for regular PNG sprite grids and for labelled sheets whose
cell edges cannot be derived from a plain grid. It only writes to `--out`;
sources are read-only and the game index (`assets/sprites/index.json`) is
never updated (safe no-index default — wiring into the game is a separate step).

### `--help`

```sh
bun tools/sprites/extract-animations.mjs --help
```

### Regular grid

```sh
bun tools/sprites/extract-animations.mjs --source walk.png --cols 8 --rows 1 \
  --clip walk --fps 8 --out ./walk-export
```

Options: `--rows 1 --clip animation --id animation --fps 8 --scale 1 --gutter 0`,
`--background auto|black|alpha` (`auto` uses alpha if any pixel is non-opaque),
`--dirs S,N,W,NW,SW` (one per row), `--flip W,NW,SW` (mirror those rows).
First positional scaling: `--scale` downsizes with premultiplied alpha.

### Custom bounds (sheet config JSON)

Labelled / irregular sheets are described by a JSON config instead of new code.
`tools/sprites/examples/lion.json` is the worked multi-clip example; bounds are
pixel edge lists and are **per sheet** — measure them from the new sheet, do not
reuse lion/human numbers on another image:

```sh
bun tools/sprites/extract-animations.mjs --config tools/sprites/examples/lion.json \
  --source-dir ~/Downloads --out ./lion-export
```

Config keys (shared or per-clip override): `id, dirs, flip, scale, background,
profile` (`big-cats` only for the 2688x1512 profile sheets), plus per clip
`sources` entry `{ source, fps, loop }` in `clips`, and grid keys `rows`/`cols`
(either a cell count or an explicit strictly-increasing pixel-edge array such as
`"rows":[70,380,662,939,1220,1512]`, `"cols":[322,625,912,...]` that skips label
columns), `gutter`, `seam` (radius; black-background sheets, vertical seam between
overlapping neighbours), `replace` (`{"SW:7":6}` reuse a column for a frame),
`fps`, `loop`. Config `source` paths resolve relative to the JSON file unless
`--source-dir` is given. Use *either* `--config` *or* grid options, not both.

### Outputs & reproducibility

`--out` must be a new or empty directory (existing files are never overwritten).
Writes, deterministically (re-running into a fresh empty dir is byte-identical):

- `frames/<clip>/<dir>/<n>.png` — transparent, trimmed frames
- `manifest.json` — id, dirs, per-clip `{frames, fps, loop, duration}`, frame
  files with pivot/size, and warnings (e.g. `Possible cutoff at cell edge: …`)
- `preview.png` — checkerboard contact sheet for visual inspection
- `atlas.png` / `atlas.json` — **only** when dirs are exactly the five game
  directions `S,N,W,NW,SW`

Always eyeball `preview.png`; a cutoff warning means ink touches a cell edge and
*can* be a false positive (glow/trim residue) — enlarge that frame before moving
bounds.

### Limitations (background cleanup)

- `--background black` matte-removes black-ish pixels via the shared cell cleanup;
  very dark sprite detail near pure black can be eaten. Sharper on real alpha.
- `--background alpha` keeps source alpha as-is (no matting of baked-in colour).
- Generic bounds slicing does **not** replicate the labelled importers' label /
  baseline / watermark masking or connected-component cleanup — choose bounds that
  exclude labels, and expect possible baseline-shadow remnants at feet.
- `profile: big-cats` is the only special-case profile; everything else is config.

Tests (synthetic, no `~/Downloads` dependency): `bun tools/tests/extract-animations.test.mjs`


## Paths (2026-12-21 layout)

- Atlases write to `assets/sprites/characters/<id>/` and register in `assets/sprites/index.json`
  (schema `sprite-atlases/1`; entries `characters/<stem>` / `trees/<stem>`, `dir` relative to the index,
  existing format IDs/metadata preserved — importers only add/update their entry).
- Runtime: `js/renderer/spriteAtlases.js` (index, `?spriteroot=` / `?spritetrim=` debug overrides),
  `staticSprites.js`, `vehicleSprites.js`, `civUnitSprites.js`; HUD/paints via `paintedSprites.js`
  (`assets/sprites/buildings/manifest.json`), legacy unit sheets `assets/sprites/units/`.
- Authoring sources: `assets/source/sprites/` (formerly `art/sprites/`; not shipped). Public standalone
  viewers remain at `assets/characters/` and `assets/trees/` — do not point importers there.
- `embed-atlas-meta.mjs` defaults to `--dir assets/sprites/characters`. `tools/cut-sprite-sheet.py`
  defaults now read `assets/source/sprites/era1_stone_age/units/...` and write
  `assets/source/samples/...` (scratch, not shipped — unit art never under buildings/).
