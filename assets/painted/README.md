# Painted Art Drop-In Pipeline

This folder lets painted PNG art replace the procedural Canvas2D art for any
civilization building type or unit type. The game reads
`assets/painted/manifest.json` once at startup and preloads every image listed
there. If an entry is missing, malformed, or its image has not finished loading,
the renderer silently falls back to today's procedural drawing.

## Manifest format

```json
{
  "buildings": {
    "mud_hut": {
      "src": "assets/painted/mud_hut.png",
      "anchorX": 0.5,
      "anchorY": 0.85,
      "scale": 1.0,
      "eras": {
        "2": "assets/painted/mud_hut_bronze.png"
      }
    }
  },
  "units": {
    "villager": {
      "src": "assets/painted/villager.png",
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
- `units.<typeId>` — `src` is required. `frames` (default `1`) is the number of
  equally wide frames in a horizontal sprite strip; with `frames > 1` the strip
  is animated over time. `flipForFacing` (default `true`) mirrors the sprite
  horizontally when the unit faces left (`unit.screenFacing === -1`, or
  `dir` 3..5).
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

Building ids come from `CIV_BUILDINGS` in `js/config/civUnits.js`. Stone Age
(`stone_age`, era 0) ids that matter first:

- `civic_center` — settlement heart / town center
- `mud_hut` — thatched mud dwelling
- `lumber_camp` — timber harvesting camp
- `granary` — food storage
- `barracks` — military training building

Unit ids come from `CIV_UNIT_TYPES` in `js/config/civUnits.js`. Stone Age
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

A sample painted hut SVG lives at `assets/painted/sample/hut.svg`. To preview
it, temporarily add to `manifest.json`:

```json
{
  "buildings": {
    "mud_hut": { "src": "assets/painted/sample/hut.svg" }
  },
  "units": {}
}
```

Reload the game at zoom 2 and check the village. Restore the manifest to empty
`buildings`/`units` objects when you are done — the sample file is only for
verification.
