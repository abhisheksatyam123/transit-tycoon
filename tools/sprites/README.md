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

## Coverage check

```sh
bun tools/sprites/coverage-check.mjs — or the sprites:coverage script
# equivalent:
bun tools/sprites/coverage-check.mjs
```

This verifies every unit in `js/config/civUnits.js` has sprite coverage and fails on missing coverage.
