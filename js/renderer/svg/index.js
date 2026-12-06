/**
 * Unified pure-code SVG asset registry (render-only, zero raster images).
 * Routes every bridge, school/civic, residential/commercial, supply/utility,
 * Toyland industry, aircraft, and multi-generation train/bus/car asset to its
 * synchronous Path2D SVG module.
 */
import { BRIDGE_FAMILIES, bridgeFamilyOf, bridgeScene, bridgeSceneSvg, vectorBridgeSprite, clearBridgeSprites } from './infrastructure/bridgeSvg.js';
import { CIVIC_SVG_IDS, civicScene, civicSceneSvg, vectorCivicSprite, clearCivicSprites } from './buildings/civicSvg.js';
import { CITY_RES_SVG_IDS, cityResScene, cityResSceneSvg, vectorCityResSprite, clearCityResSprites } from './buildings/cityResidentialSvg.js';
import { SUPPLY_IND_SVG_IDS, supplyIndScene, supplyIndSceneSvg, vectorSupplyIndSprite, clearSupplyIndSprites } from './buildings/supplyIndustrySvg.js';
import { TOYLAND_SVG_IDS, toylandIndScene, toylandIndSceneSvg, vectorToylandIndustryTile, clearToylandIndSprites } from './buildings/toylandIndustrySvg.js';
import { AIRCRAFT_SVG_IDS, aircraftScene, aircraftSceneSvg, vectorAircraftSprite, clearAircraftSprites } from './vehicles/aircraftSvg.js';
import { TRAIN_ERA_IDS, TRAIN_ERA_META, trainEraScene, trainEraSceneSvg, vectorTrainEraSprite, clearTrainEraSprites } from './vehicles/trainEraSvg.js';
import { BUS_ERA_IDS, BUS_ERA_META, busEraScene, busEraSceneSvg, vectorBusEraSprite, clearBusEraSprites } from './vehicles/busEraSvg.js';
import { CAR_ERA_IDS, CAR_ERA_META, carEraScene, carEraSceneSvg, vectorCarEraSprite, clearCarEraSprites } from './vehicles/carEraSvg.js';

const CIVIC_SET = new Set(CIVIC_SVG_IDS);
const CITY_RES_SET = new Set(CITY_RES_SVG_IDS);
const SUPPLY_SET = new Set(SUPPLY_IND_SVG_IDS);

export const ALL_CITY_BUILDING_SVG_IDS = Object.freeze([
  ...CIVIC_SVG_IDS,
  ...CITY_RES_SVG_IDS,
  ...SUPPLY_IND_SVG_IDS,
]);

/** Return the pure-code SVG sprite for any city, civic, service, fuel, or supply building ID (or null). */
export function vectorCityBuildingSprite(buildingId, variant = 0) {
  if (CIVIC_SET.has(buildingId)) return vectorCivicSprite(buildingId, variant);
  if (CITY_RES_SET.has(buildingId)) return vectorCityResSprite(buildingId, variant);
  if (SUPPLY_SET.has(buildingId)) return vectorSupplyIndSprite(buildingId, variant);
  return null;
}

/** Return the standalone `<svg>` string for any city, civic, service, fuel, or supply building ID (or null). */
export function cityBuildingSvg(buildingId, variant = 0) {
  if (CIVIC_SET.has(buildingId)) return civicSceneSvg(civicScene(buildingId, variant));
  if (CITY_RES_SET.has(buildingId)) return cityResSceneSvg(cityResScene(buildingId, variant));
  if (SUPPLY_SET.has(buildingId)) return supplyIndSceneSvg(supplyIndScene(buildingId, variant));
  return null;
}

/** Clear all cached sprite canvases across all pure-code SVG suites. */
export function clearAllPureSvgCaches() {
  clearBridgeSprites();
  clearCivicSprites();
  clearCityResSprites();
  clearSupplyIndSprites();
  clearToylandIndSprites();
  clearAircraftSprites();
  clearTrainEraSprites();
  clearBusEraSprites();
  clearCarEraSprites();
}

export {
  BRIDGE_FAMILIES, bridgeFamilyOf, bridgeScene, bridgeSceneSvg, vectorBridgeSprite,
  CIVIC_SVG_IDS, civicScene, civicSceneSvg, vectorCivicSprite,
  CITY_RES_SVG_IDS, cityResScene, cityResSceneSvg, vectorCityResSprite,
  SUPPLY_IND_SVG_IDS, supplyIndScene, supplyIndSceneSvg, vectorSupplyIndSprite,
  TOYLAND_SVG_IDS, toylandIndScene, toylandIndSceneSvg, vectorToylandIndustryTile,
  AIRCRAFT_SVG_IDS, aircraftScene, aircraftSceneSvg, vectorAircraftSprite,
  TRAIN_ERA_IDS, TRAIN_ERA_META, trainEraScene, trainEraSceneSvg, vectorTrainEraSprite,
  BUS_ERA_IDS, BUS_ERA_META, busEraScene, busEraSceneSvg, vectorBusEraSprite,
  CAR_ERA_IDS, CAR_ERA_META, carEraScene, carEraSceneSvg, vectorCarEraSprite,
};




export {
  UTILITIES_SERVICES_IDS,
  UTILITIES_SERVICES_META,
  utilitiesServicesSvgScene,
  utilitiesServicesSvgString,
  getUtilitiesServicesSprite,
  clearUtilitiesServicesSprites,
} from './buildings/utilitiesServicesSvg.js';
export {
  CULTURE_HOSPITALITY_IDS,
  CULTURE_HOSPITALITY_META,
  cultureHospitalitySvgScene,
  cultureHospitalitySvgString,
  getCultureHospitalitySprite,
  clearCultureHospitalitySprites,
} from './buildings/cultureHospitalitySvg.js';
export {
  TECH_EDU_IDS,
  TECH_EDU_META,
  techEduSvgScene,
  techEduSvgString,
  getTechEduSprite,
  clearTechEduSprites,
} from './buildings/techEduSvg.js';
