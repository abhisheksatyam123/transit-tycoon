# Sprite import tools (PNG direct import)

Sprite-only workflow: unit art is imported directly from PNG sprite sheets/art.
No 3D model inbox and no browser 3D baker are used.

## Importers

- `bun tools/sprites/import-farmer.mjs` — farmer sprite sheet import
- `bun tools/sprites/import-clubman.mjs` — clubman sprite sheet import
- `bun tools/sprites/import-shaman.mjs` — shaman sprite sheet import
- `bun tools/sprites/import-spearman.mjs` — spearman sprite sheet import
- `bun tools/sprites/import-chieftain.mjs` — chieftain sprite sheet import
- `bun tools/sprites/import-sheet-unit.mjs` — shared sheet-unit importer used by the per-unit importers above (PNG decoding, atlas packing/metadata)
- `bun tools/sprites/embed-atlas-meta.mjs` — optionally embed `atlas.json` metadata into `atlas.png` as an iTXt chunk

Run an importer with `--help` for its sheet/output options; each writes/consumes PNG files via its own defaults.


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
