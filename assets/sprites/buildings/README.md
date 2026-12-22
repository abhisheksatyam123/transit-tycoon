# Painted Art Drop-In Pipeline

> **Ownership:** this folder is the *shipped* painted-building art only (`manifest.json` + era PNGs under `stone/ bronze/ medieval/`). Unit sheets and sample/test art do **not** belong here — they live under `assets/source/samples/` (not shipped) or `assets/sprites/characters|units/`. See `assets/README.md` and `assets/source/README.md`.

This folder lets painted PNG art replace the procedural Canvas2D art for any
civilization building type or unit type. The game reads
`assets/sprites/buildings/manifest.json` once at startup and preloads every image listed
there. If an entry is missing, malformed, or its image has not finished loading,
the renderer silently falls back to today's procedural drawing.

## Manifest format

```json
{
  "buildings": {
    "mud_hut": {
      "src": "assets/sprites/buildings/mud_hut.png",
      "anchorX": 0.5,
      "anchorY": 0.85,
      "scale": 1.0,
      "eras": {
        "2": "assets/sprites/buildings/mud_hut_bronze.png"
      }
    }
  },
  "units": {
    "villager": {
      "src": "assets/source/samples/villager.png",
      "anchorX": 0.5,
      "anchorY": 0.95,
      "scale": 1.0,
      "frames": 1,
      "flipForFacing": true
    }
  }
}
```

- `buildings.<typeId>` — `src` is required unless an `eras` entry covers the
  current era. `eras` maps an era index string (`"0"` Stone Age ...
  `"7"` AI Singularity) to an era-specific image; it overrides `src` for that
  era only. If an era has no override, `src` is used.
- `units.<typeId>` — supports either the legacy single-image/strip format or
  directional `sheets` (see below). For the legacy format `src` is required.
  `frames` (default `1`) is the number of equally wide frames in a horizontal
  sprite strip; with `frames > 1` the strip is animated over time.
  `flipForFacing` (default `true`) mirrors the sprite horizontally when the
  unit faces left (`unit.screenFacing === -1`, or `dir` 3..5).
- `units.<typeId>.sheets` — 8-direction animated sheets. When present, sheets
  take precedence over the legacy `src` strip. Keys are action layers:
  - `walk` — used for walking/hauling actions; frame is chosen from distance
    walked so feet do not slide (`floor(dist / strideTiles * frames) % frames`).
  - `idle` — used for all other actions (falls back to frame 0 of `walk` if no
    `idle` sheet is present).
  - `work` — optional; used for `chop`, `forage`, `mine`, and `build` actions,
    timed by `fps` (falls back to `idle` when absent).

  Each sheet object has:

  ```json
  {
    "src": "assets/source/samples/forager_walk.png",
    "cellW": 64,
    "cellH": 64,
    "pivotX": 32,
    "pivotY": 54,
    "directions": 8,
    "frames": 8,
    "fps": 16,
    "strideTiles": 1.1
  }
  ```

  - **Canonical layout:** `directions` rows in direction-index order, top to
    bottom: row `0` = N (up on screen), `1` = NE, `2` = E, `3` = SE, `4` = S
    (toward the viewer), `5` = SW, `6` = W, `7` = NW. `frames` columns per
    row, frame `0..frames-1` left to right. Every cell is exactly
    `cellW x cellH` pixels, transparent background; sheet size is
    `cellW * frames` by `cellH * directions` (e.g. 64x64 cells, 8 frames, 8
    directions = 512x512 px).
  - `pivotX` / `pivotY` — pixel point inside each cell placed on the unit's
    feet anchor (e.g. `[32, 54]`), scaled by `zoom * scale` from the unit's
    manifest entry. Directional sheets are never mirrored.
  - Direction row is chosen from the unit's **on-screen** movement direction
    (`unit.screenDir8`, computed render-only in `civMotion.js` from the
    isometric screen vector with hysteresis); stationary units keep their last
    direction. Do not pre-bake tile-space headings: row 0 is screen-up.
  - `fps` — playback rate for `idle`/`work` sheets (walk uses `strideTiles`
    distance-driven frame timing instead). `strideTiles` is the distance in
    tiles covered by one full `frames`-step stride cycle.
  - A unit entry may combine `scale` with `sheets`; `src`/`anchorX`/`anchorY`/
    `frames`/`flipForFacing` still apply to the legacy single-image format.

- `anchorX` / `anchorY` — normalized point inside the image (0..1) that is
  placed on the entity's screen anchor. For buildings that is the ground/tile
  anchor of the footprint (default `0.5, 0.85`); for units it is the feet
  contact point at the bottom of the sprite (default `0.5, 0.95`). `anchorY`
  therefore controls how much of the image sits below the anchor for soft
  contact shadows.
- `scale` — multiplier applied on top of the world/camera zoom (`1.0` default).
  Image pixels map 1:1 to world pixels at zoom 1, so a 64 px wide image at
  `scale: 1` spans ~64 world units. Tune `scale` per sprite to match the game:
  typical buildings look right around 56–96 world units wide; typical humanoid
  units around 16–28 world units tall.

## Art guidance

- **Format:** transparent PNG (RGBA), straight alpha, trimmed to content with a
  few pixels of padding for the contact shadow. Keep the background fully
  transparent — the terrain, selection ellipses, HP bars, construction
  scaffolding, and night lighting are drawn underneath/over the sprite.
- **File size:** aim for **128–512 KB per sprite** (max ~1 MB). Most sprites
  should be 256–512 px on their longest side; small units can be 96–192 px.
  Use indexed/palette PNG or optimized RGBA (e.g. `pngquant`/`oxipng`); avoid
  2048+ px source images.
- **View:** isometric **2:1** projection matching the game (width:height = 2:1
  ground ellipses, camera yaw fixed). Light comes from the upper-left, with warm
  key light and cool soft shadows; keep the same camera angle for every asset
  in an era so buildings and units sit together naturally.
- **Composition:** buildings should show their front-left/front-right faces,
  grounded diamond footprint, and visible roof silhouette; units should face
  right (east) in the base image so `flipForFacing` mirrors cleanly to face
  left. Leave headroom above the sprite for construction/damage/health
  overlays — the game draws those separately.
- **Style:** painterly, detailed, warm natural palette for early eras; cohesive
  materials and brushwork across the whole set.

## Type IDs

Building ids come from `CIV_BUILDINGS` in `js/config/civ/civUnits.js`. Stone Age
(`stone_age`, era 0) ids that matter first:

- `civic_center` — settlement heart / town center
- `mud_hut` — thatched mud dwelling
- `lumber_camp` — timber harvesting camp
- `granary` — food storage
- `barracks` — military training building

Unit ids come from `CIV_UNIT_TYPES` in `js/config/civ/civUnits.js`. Stone Age
(`eraMin: 0`, `stone_age`) ids that matter first:

- `villager` — civilian gatherer/builder
- `clubman` — early melee infantry
- `spearman` — early anti-cavalry infantry

Later-era ids follow the same keys (e.g. `timber_house`, `brick_apartment`,
`arcology`, `research_hall`, `watchtower`, `gatehouse`, `castle`,
`singularity_core_site`, and units such as `archer`, `cavalry`, `musketeer`,
`battle_tank`, `autonomous_drone`, `singularity_mech`). Any id listed in the
manifest works; ids not listed keep their procedural art.

## Testing a sprite

A sample painted hut PNG lives at `assets/source/samples/hut.png` (authoring-only, not shipped; copy it in temporarily to preview, then remove). To preview
it, temporarily add to `manifest.json`:

```json
{
  "buildings": {
    "mud_hut": { "src": "assets/source/samples/hut.png" }
  },
  "units": {}
}
```

Reload the game at zoom 2 and check the village. Restore the manifest to empty
`buildings`/`units` objects when you are done — the sample file is only for
verification.
