# Pure-Code Isometric SVG Asset Library

All vector assets in `js/renderer/svg/` are **100% pure-code** (zero raster images, synchronous `Path2D` + `makeSprite`, deterministic, render-only).

## Directory Layout

- `vehicles/` — 16-angle isometric road/rail vehicles, aircraft, and ships (`vehicleSvg.js`, `aircraftSvg.js`, `shipSvg.js`).
- `infrastructure/` — Terrain tiles, roads/bridges, transit stations/depots, and trees (`groundSvg.js`, `roadSvg.js`, `stationSvg.js`, `treeSvg.js`).
- `buildings/` — Town houses, classic/toyland industries, modern supply-chain & Age VI industries, residential/commercial city buildings, civic & public services, utilities, culture & hospitality, and tech & education (`buildingSvg.js`, `cityResidentialSvg.js`, `civicSvg.js`, `cultureHospitalitySvg.js`, `industrySvg.js`, `supplyIndustrySvg.js`, `techEduSvg.js`, `toylandIndustrySvg.js`, `utilitiesServicesSvg.js`).
- `isoAngle.js` — Shared 16-angle isometric projection math.
