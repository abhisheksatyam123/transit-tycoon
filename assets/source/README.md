# Source art (not shipped)

Authoring-only originals. Excluded from the production build (see `vite.config.ts` asset filter).

Original artwork as delivered (sprite sheets, references). The build does NOT include this folder; cleaned, cut and sized
frames that the game uses live in `assets/sprites/buildings/` and are listed in `assets/sprites/buildings/manifest.json`.

Layout: `assets/source/sprites/<era>/<units|buildings>/<name>_source.png`; scratch/sample art (incl. cutter output) under `assets/source/samples/`.

| File | What | Notes |
|---|---|---|
| sprites/era1_stone_age/units/forager_walk_8dir_8f_source.png | Era I forager (villager) WALK, 8 directions x 8 frames | 2720x1530 annotated spec sheet (Gemini); rows S, SE, E, NE, N, NW, W, SW; pivot [32,54] on 64x64; 16 fps; 500 ms stride |

| samples/hut.png | Sample painted hut used only to test the manifest drop-in (see assets/sprites/buildings/README.md) | Authoring-only; copy into a temp manifest entry to preview, do not ship |
| samples/villager_walk.png | Villager walk sheet produced by tools/cut-sprite-sheet.py (unit art scratch output) | Authoring-only; cutter defaults write here — never under assets/sprites/buildings/ |
