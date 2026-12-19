# GLB drop folder

Drop source GLBs here and bake them into `assets/glb/` (sprite atlases + `index.json`). GLBs are never shipped to the game.

```
bun run sprites:trees        # trees/ only
bun run sprites:buildings    # buildings/ only
bun run sprites:characters   # characters/ only
bun run sprites:plan         # show what would bake, write nothing
bun run sprites              # everything
```

A scoped run keeps every other category's sprites and index entries as they are.

## Folders (the folder sets the category, the file name sets the id)

| folder | file | becomes |
|---|---|---|
| `characters/` | `<unit>.glb` | humanoid body, or rider+mount if the unit has a mount animal |
| `characters/` | `villager_<era>_<male\|female>.glb` | `villager@<era>` workers |
| `animals/` | `<id>.glb` | quadruped (idle/walk/run/attack/death) |
| `vehicles/` | `<unit>.glb` (chariot units) or any id | cart composite, or static 8-dir sprite |
| `ships/`, `aircraft/` | `<id>.glb` | static 8-direction sprite (front = +Z) |
| `buildings/` | `<CIV_BUILDINGS id>.glb` (e.g. `barracks.glb`) | one SW view fitted to the building footprint diamond; unknown ids fail |
| `trees/` | `<id>.glb` (id from `assets/trees/catalog.js`) | 3 yaw variants, pivot at the trunk base (wind is added in game) |
| `props/` | `<id>.glb` | 3 yaw variants, pivot at the bbox ground centre |
| `weapons/` | `<id>.glb` | equipped weapon sprites for humanoid/rider bodies |

Optional sidecars next to a GLB: `<id>.landmarks.json` (humanoid joints), `<id>.quad-landmarks.json`, `<id>.parts.json`, `<id>__wheel.glb`, `<id>__rotor.glb`, `<id>__turret.glb`.

Character sidecars are hand-corrected. Auto-fit landmarks are LOW confidence and must be verified before a bake is trusted.

Full rules: `tools/sprites/README.md`. Gameplay checklist: `CHECKLIST.md`.

## Stone Age (received)

Game units (embedded tools in the mesh, no separate weapon files): `characters/clubman.glb`, `characters/spearman.glb`, `characters/villager_stone_age_male.glb` (farmer), `characters/villager_stone_age_female.glb` (gatherer).

Preview only, review sheet, not mapped to game units: `characters/stone_age_archer.glb`, `stone_age_chief`, `stone_age_scout`, `stone_age_shaman`, `stone_age_oldman`, `stone_age_stone_thrower`.

Retired inputs are kept under `tasks/2026-12-19-stone-age-animation/artifacts/retired/`, not in this folder.

## Trees (received)

13 species in `trees/`, ids and game species mapping in `assets/trees/catalog.js`: `oak`, `wild_fruit_tree`, `wild_fig`, `pine`, `giant_redwood`, `birch`, `golden_ginkgo`, `palm`, `baobab`, `fern_tree`, `savanna_acacia`, `wild_papaya`, `hollow_dry_tree`. Bake with `bun run sprites:trees`.

## Buildings

No building GLBs received yet. Name each file after its `CIV_BUILDINGS` id and run `bun run sprites:buildings`.
