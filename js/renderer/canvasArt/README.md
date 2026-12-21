# Pure-Code Isometric Canvas Art Library

All artwork in `js/renderer/canvasArt/` is **100% pure-code procedural Path2D sprite art** (zero raster images, synchronous `Path2D` + `makeSprite`, deterministic, render-only). Scenes are item lists drawn directly to canvas sprites; there is no SVG markup serialization.

## Directory Layout

- `vehicles/` — 16-angle isometric road/rail vehicles, aircraft, and ships (`vehicleArt.js`, `aircraftArt.js`, `shipArt.js`).
- `infrastructure/` — Terrain tiles, roads/bridges, transit stations/depots, and trees (`groundArt.js`, `roadArt.js`, `stationArt.js`, `treeArt.js`, `railArt.js`).
- `buildings/` — Town houses, classic/toyland industries, modern supply-chain & Age VI industries, residential/commercial city buildings, civic & public services, utilities, culture & hospitality, and tech & education (`buildingArt.js`, `cityResidentialArt.js`, `civicArt.js`, `cultureHospitalityArt.js`, `industryArt.js`, `supplyIndustryArt.js`, `techEduArt.js`, `toylandIndustryArt.js`, `utilitiesServicesArt.js`).
- `isoAngle.js` — Shared isometric angle/bin helpers.
