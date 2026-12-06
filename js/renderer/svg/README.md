# Pure-Code Isometric SVG Asset Library

All vector assets in `js/renderer/svg/` are **100% pure-code** (zero raster images, synchronous `Path2D` + `makeSprite`, deterministic, render-only).

## Directory Layout

- `vehicles/` — 16-angle isometric cars, buses, trains, aircraft, and ships (`vehicleSvg`, `carEraSvg`, `busEraSvg`, `trainEraSvg`, `aircraftSvg`, `shipSvg`).
- `infrastructure/` — Terrain tiles, roads, bridges, transit stations, and trees (`groundSvg`, `roadSvg`, `bridgeSvg`, `stationSvg`, `treeSvg`).
- `buildings/` — Playable city-building categories and industries: residential, civic, utilities & services, culture & hospitality, tech & education, and supply/toyland industries.
- `isoAngle.js` — Shared 16-angle isometric projection math.
- `index.js` — Unified top-level barrel exporting all SVG asset modules.
