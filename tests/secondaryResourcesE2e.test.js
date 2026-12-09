/**
 * Wave 4 Track B tests: End-to-End Wiring for All 10 Secondary Resources
 * (gravel, wood, boards, bricks, cement, crude_oil, bitumen, asphalt, chemicals, clothes)
 * across Freight Cargos, Freight Bridge, Refit/Hull Classes, Border Customs,
 * Geological Deposit Gating, and Republic Mode Domestic Clothes Consumption.
 */
import { describe, test, expect } from 'bun:test';
import { CARGOS, SUPPLY_ONLY_CARGOS, CARGO_BY_ID } from '../js/config/cargos.js';
import {
  SECONDARY_SUPPLY_RESOURCES,
  ALL_SUPPLY_RESOURCES,
  SUPPLY_RESOURCE_BY_ID,
} from '../js/config/supplyChain.js';
import {
  SUPPLY_TO_CARGO_MAP,
  CARGO_TO_SUPPLY_MAP,
  SUPPLY_TO_CARGO_MAP_EXACT,
  CARGO_TO_SUPPLY_MAP_EXACT,
  syncSupplyStations,
  onStationSupplyDelivery,
} from '../js/simulation/supplyFreightBridge.js';
import {
  CARGO_HULL_CLASS,
  SUPPLY_CARGO_EXTRAS,
  STRICT_SUPPLY_CARGO_EXTRAS,
  vehicleCanCarryCargo,
  refitCargos,
  refitCore,
} from '../js/simulation/refit.js';
import {
  CARGO_TO_CUSTOMS_RESOURCE,
  EXPORT_PRICE_TABLE,
  IMPORT_PRICE_TABLE,
  PRICE_DRIFT_MIN,
  PRICE_DRIFT_MAX,
  cargoToCustomsResource,
  computeCustomsPrices,
  ensureDualBlocCustoms,
  settleVehicleExport,
  settleVehicleImport,
} from '../js/simulation/customs.js';
import {
  DEPOSIT_BY_ID,
  validateExtractorPlacement,
} from '../js/simulation/deposits.js';
import { placeCityBuilding } from '../js/simulation/cityBuildings.js';
import {
  CLOTHES_PER_100,
  CLOTHES_WINTER_PER_100,
  SHOP_RESOURCES,
  REPUBLIC_SHOP_RESOURCES,
  shopResourcesForState,
  shopAcceptsResource,
  creditShop,
  updateCitizenNeeds,
  cityNeedsScore,
} from '../js/simulation/citizenNeeds.js';
import { waitingAmount } from '../js/simulation/stations.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { setSetting } from '../js/simulation/settings.js';
import { flatGame } from './helpers.js';

const SECONDARY_EXACT_PAIRS = [
  ['gravel', 'GRVL'],
  ['wood', 'WOOD'],
  ['boards', 'BORD'],
  ['bricks', 'BRCK'],
  ['cement', 'CMNT'],
  ['crude_oil', 'OIL'],
  ['bitumen', 'BITU'],
  ['asphalt', 'ASPH'],
  ['chemicals', 'CHEM'],
  ['clothes', 'CLTH'],
];

const NEW_SUPPLY_ONLY_IDS = ['GRVL', 'BORD', 'BRCK', 'CMNT', 'BITU', 'ASPH', 'CHEM', 'CLTH'];

function makeStation(id, x, y, kind = 'rail', extra = {}) {
  const kinds = { rail: false, bus: false, truck: false, dock: false, airport: false };
  kinds[kind] = true;
  return {
    id,
    name: `Station ${id}`,
    x,
    y,
    kinds,
    tiles: [{ x, y, kind }],
    cargo: {},
    accepts: {},
    rating: {},
    lastPickup: {},
    ...extra,
  };
}

describe('1. Freight cargo definitions (js/config/cargos.js)', () => {
  test('adds all 8 non-classic secondary cargos to SUPPLY_ONLY_CARGOS without modifying CARGOS', () => {
    expect(CARGOS.some((c) => c.id === 'WOOD')).toBe(true);
    expect(CARGOS.some((c) => c.id === 'OIL')).toBe(true);

    for (const id of NEW_SUPPLY_ONLY_IDS) {
      expect(CARGOS.some((c) => c.id === id)).toBe(false);
      const entry = SUPPLY_ONLY_CARGOS.find((c) => c.id === id);
      expect(entry).toBeDefined();
      expect(entry.supplyOnly).toBe(true);
      expect(CARGO_BY_ID[id]).toBe(entry);
      expect(entry.basePay).toBeGreaterThan(0);
      expect(entry.days1).toBeGreaterThan(0);
      expect(entry.days2).toBeGreaterThan(entry.days1);
      expect(/^#[0-9a-fA-F]{6}$/.test(entry.color)).toBe(true);
    }
  });
});

describe('2. Freight bridge mapping & physical delivery (js/simulation/supplyFreightBridge.js)', () => {
  test('wires all 10 secondary resources into classic and exact forward/reverse maps', () => {
    for (const [resId, exactCargoId] of SECONDARY_EXACT_PAIRS) {
      // Exact 1-to-1 mapping
      expect(SUPPLY_TO_CARGO_MAP_EXACT[resId]).toBe(exactCargoId);
      expect([...CARGO_TO_SUPPLY_MAP_EXACT[exactCargoId]]).toEqual([resId]);
      expect(CARGO_BY_ID[exactCargoId]).toBeDefined();

      // Classic lossy mapping
      const classicCargoId = SUPPLY_TO_CARGO_MAP[resId];
      expect(typeof classicCargoId).toBe('string');
      expect(CARGO_BY_ID[classicCargoId]).toBeDefined();
      expect(CARGO_TO_SUPPLY_MAP[classicCargoId]).toContain(resId);
    }
  });

  test('loads and delivers secondary cargos end-to-end across rail, truck, and dock stations', () => {
    const quarrySt = makeStation(1, 10, 10, 'rail');
    const chemSt = makeStation(2, 30, 10, 'truck');
    const shopSt = makeStation(3, 50, 10, 'dock');

    const quarry = { id: 1, buildingId: 'gravel_quarry', originX: 11, originY: 10, stage: 3, storage: { gravel: 12 } };
    const cementMill = { id: 2, buildingId: 'cement_mill', originX: 12, originY: 10, stage: 3, storage: { cement: 8 } };
    const pumpjack = { id: 3, buildingId: 'oil_pumpjack', originX: 31, originY: 10, stage: 3, storage: { crude_oil: 10 } };
    const chemPlant = { id: 4, buildingId: 'chemical_plant', originX: 32, originY: 10, stage: 3, storage: { chemicals: 6 } };
    const clothesFac = { id: 5, buildingId: 'fabric_clothes_factory', originX: 33, originY: 10, stage: 3, storage: { clothes: 9 } };
    const shop = { id: 6, buildingId: 'corner_shop', category: 'commercial', originX: 51, originY: 10, stage: 3, storage: {} };

    const state = {
      tick: 24,
      settings: { physicalResources: true, republicMode: true, citizenNeeds: true },
      cityBuildings: [quarry, cementMill, pumpjack, chemPlant, clothesFac, shop],
      stations: [quarrySt, chemSt, shopSt],
    };

    const sync = syncSupplyStations(state);
    expect(sync.ran).toBe(true);
    expect(sync.bridgedStations).toBe(3);

    // Outgoing secondary outputs loaded as exact cargos
    expect(waitingAmount(quarrySt, 'GRVL')).toBe(12);
    expect(waitingAmount(quarrySt, 'CMNT')).toBe(8);
    expect(waitingAmount(chemSt, 'OIL')).toBe(10);
    expect(waitingAmount(chemSt, 'CHEM')).toBe(6);
    expect(waitingAmount(chemSt, 'CLTH')).toBe(9);

    // Input acceptance flags set on stations
    expect(quarrySt.accepts.GRVL).toBe(true);
    expect(quarrySt.accepts.COAL).toBe(true);
    expect(chemSt.accepts.OIL).toBe(true);
    expect(chemSt.accepts.WOOD).toBe(true);
    expect(chemSt.accepts.CHEM).toBe(true);
    expect(shopSt.accepts.CLTH).toBe(true);

    // Deliveries credit exact consumer storages
    const dGrvl = onStationSupplyDelivery(state, quarrySt, 'GRVL', 7);
    expect(dGrvl.credited).toBe(true);
    expect(dGrvl.resourceId).toBe('gravel');
    expect(cementMill.storage.gravel).toBe(7);

    const dOil = onStationSupplyDelivery(state, chemSt, 'OIL', 5);
    expect(dOil.credited).toBe(true);
    expect(dOil.resourceId).toBe('crude_oil');
    expect(chemPlant.storage.crude_oil).toBe(5);

    const dChem = onStationSupplyDelivery(state, chemSt, 'CHEM', 4);
    expect(dChem.credited).toBe(true);
    expect(dChem.resourceId).toBe('chemicals');
    expect(clothesFac.storage.chemicals).toBe(4);

    // Clothes delivered to dock near shop credits shop storage
    const dClth = onStationSupplyDelivery(state, shopSt, 'CLTH', 6);
    expect(dClth.credited).toBe(true);
    expect(dClth.resourceId).toBe('clothes');
    expect(shop.storage.clothes).toBe(6);
  });
});

describe('3. Hull specialization & refit (js/simulation/refit.js)', () => {
  test('maps all 10 secondary cargo IDs to their physical hull classes', () => {
    expect(CARGO_HULL_CLASS.GRVL).toBe('bulk');
    expect(CARGO_HULL_CLASS.CMNT).toBe('bulk');
    expect(CARGO_HULL_CLASS.BORD).toBe('heavy');
    expect(CARGO_HULL_CLASS.BRCK).toBe('heavy');
    expect(CARGO_HULL_CLASS.WOOD).toBe('heavy');
    expect(CARGO_HULL_CLASS.BITU).toBe('liquid');
    expect(CARGO_HULL_CLASS.ASPH).toBe('liquid');
    expect(CARGO_HULL_CLASS.CHEM).toBe('liquid');
    expect(CARGO_HULL_CLASS.OIL).toBe('liquid');
    expect(CARGO_HULL_CLASS.CLTH).toBe('packaged');

    expect(STRICT_SUPPLY_CARGO_EXTRAS.IORE).toContain('GRVL');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.IORE).toContain('CMNT');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.STEL).toContain('BORD');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.STEL).toContain('BRCK');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.OIL).toContain('BITU');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.OIL).toContain('ASPH');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.OIL).toContain('CHEM');
    expect(STRICT_SUPPLY_CARGO_EXTRAS.GOOD).toContain('CLTH');
    expect(SUPPLY_CARGO_EXTRAS.GOOD).toContain('CLTH');
  });

  test('vehicles refit cleanly to matching secondary cargos in republicMode and reject mismatched hulls', () => {
    const g = flatGame(11);
    setSetting(g.state, 'physicalResources', true);
    setSetting(g.state, 'republicMode', true);

    const bulkTruck = { id: 101, modelId: 'trk_bulk', kind: 'road', cargoId: 'COAL', capacity: 20, state: 'depot', load: { amount: 0 } };
    const flatTruck = { id: 102, modelId: 'trk_steel_flatbed', kind: 'road', cargoId: 'STEL', capacity: 32, state: 'depot', load: { amount: 0 } };
    const tankerTruck = { id: 103, modelId: 'trk_tanker', kind: 'road', cargoId: 'OIL', capacity: 21, state: 'depot', load: { amount: 0 } };
    const boxTruck = { id: 104, modelId: 'trk_goods', kind: 'road', cargoId: 'GOOD', capacity: 18, state: 'depot', load: { amount: 0 } };

    // Bulk -> GRVL, CMNT (not BITU/CLTH/BORD)
    expect(refitCargos(bulkTruck, g.state)).toContain('GRVL');
    expect(refitCargos(bulkTruck, g.state)).toContain('CMNT');
    expect(refitCore(g.ctx, bulkTruck, 'GRVL').ok).toBe(true);
    expect(refitCore(g.ctx, bulkTruck, 'CMNT').ok).toBe(true);
    expect(refitCore(g.ctx, bulkTruck, 'BITU').ok).toBe(false);
    expect(refitCore(g.ctx, bulkTruck, 'CLTH').ok).toBe(false);

    // Flatbed -> BORD, BRCK (not CHEM/CLTH)
    expect(refitCargos(flatTruck, g.state)).toContain('BORD');
    expect(refitCargos(flatTruck, g.state)).toContain('BRCK');
    expect(refitCore(g.ctx, flatTruck, 'BORD').ok).toBe(true);
    expect(refitCore(g.ctx, flatTruck, 'BRCK').ok).toBe(true);
    expect(refitCore(g.ctx, flatTruck, 'CHEM').ok).toBe(false);
    expect(vehicleCanCarryCargo(MODEL_BY_ID.trk_log, 'WOOD', true)).toBe(true);

    // Tanker -> BITU, ASPH, CHEM, OIL (not GRVL/CLTH)
    expect(refitCargos(tankerTruck, g.state)).toContain('BITU');
    expect(refitCargos(tankerTruck, g.state)).toContain('ASPH');
    expect(refitCargos(tankerTruck, g.state)).toContain('CHEM');
    expect(refitCore(g.ctx, tankerTruck, 'BITU').ok).toBe(true);
    expect(refitCore(g.ctx, tankerTruck, 'ASPH').ok).toBe(true);
    expect(refitCore(g.ctx, tankerTruck, 'CHEM').ok).toBe(true);
    expect(refitCore(g.ctx, tankerTruck, 'GRVL').ok).toBe(false);

    // Box van -> CLTH (not GRVL/BITU/BORD)
    expect(refitCargos(boxTruck, g.state)).toContain('CLTH');
    expect(refitCore(g.ctx, boxTruck, 'CLTH').ok).toBe(true);
    expect(refitCore(g.ctx, boxTruck, 'GRVL').ok).toBe(false);
    expect(refitCore(g.ctx, boxTruck, 'BITU').ok).toBe(false);
  });
});

describe('4. Border customs support (js/simulation/customs.js)', () => {
  test('maps, prices, exports, and imports all 10 secondary resources at East/West border customs', () => {
    const g = flatGame(77);
    setSetting(g.state, 'customs', true);
    setSetting(g.state, 'republicMode', true);
    g.state.company.money = 500000;

    const { east, west } = ensureDualBlocCustoms(g.state);
    expect(east).toBeTruthy();
    expect(west).toBeTruthy();

    const eastSt = makeStation(1, east.originX, east.originY, 'rail', { customsBloc: 'east', customsBayCapacity: 500 });
    const westSt = makeStation(2, west.originX, west.originY, 'rail', { customsBloc: 'west', customsBayCapacity: 500 });
    g.state.stations.push(eastSt, westSt);

    // Republic mode prices cover all 24 resources within drift band
    const prices = computeCustomsPrices(g.state);
    expect(Object.keys(prices.export).length).toBe(ALL_SUPPLY_RESOURCES.length);
    expect(Object.keys(prices.import).length).toBe(ALL_SUPPLY_RESOURCES.length);

    for (const [resId, cargoId] of SECONDARY_EXACT_PAIRS) {
      expect(CARGO_TO_CUSTOMS_RESOURCE[cargoId]).toBe(resId);
      expect(cargoToCustomsResource(cargoId)).toBe(resId);
      expect(cargoToCustomsResource(resId)).toBe(resId);
      expect(EXPORT_PRICE_TABLE[resId]).toBeGreaterThan(0);
      expect(IMPORT_PRICE_TABLE[resId]).toBeGreaterThan(0);

      const spec = SUPPLY_RESOURCE_BY_ID[resId];
      const baseExp = spec.unitValue * EXPORT_PRICE_TABLE[resId];
      expect(prices.export[resId]).toBeGreaterThanOrEqual(Math.ceil(baseExp * PRICE_DRIFT_MIN));
      expect(prices.export[resId]).toBeLessThanOrEqual(Math.floor(baseExp * PRICE_DRIFT_MAX));

      // Export to West earns hard currency
      const expRes = settleVehicleExport(g.state, cargoId, 5, westSt);
      expect(expRes.ok).toBe(true);
      expect(expRes.resId).toBe(resId);
      expect(expRes.bloc).toBe('west');
      expect(expRes.hard).toBeGreaterThan(0);
      expect(expRes.local).toBe(0);

      // Import from East spends local currency
      const impRes = settleVehicleImport(g.state, cargoId, 4, eastSt);
      expect(impRes.ok).toBe(true);
      expect(impRes.resId).toBe(resId);
      expect(impRes.bloc).toBe('east');
      expect(impRes.local).toBeGreaterThan(0);
    }

    expect(Object.keys(g.state.customs.byBloc.west.exports).length).toBe(SECONDARY_EXACT_PAIRS.length);
    expect(Object.keys(g.state.customs.byBloc.east.imports).length).toBe(SECONDARY_EXACT_PAIRS.length);
  });
});

describe('5. Geological deposit gating (js/simulation/deposits.js & cityBuildings.js)', () => {
  test('gates gravel_quarry to stone deposits and oil_pumpjack to oil deposits in republicMode', () => {
    expect(DEPOSIT_BY_ID.stone.extractors).toContain('gravel_quarry');
    expect(DEPOSIT_BY_ID.oil.extractors).toContain('oil_pumpjack');

    const g = flatGame(42);
    g.state.towns = [];
    expect(g.buildRoad(10, 22, 40, 22).ok).toBe(true);
    setSetting(g.state, 'republicMode', true);

    // Mark deposits on the map: stone at (14,20), oil at (20,20), empty at (26,20)
    g.state.map.tiles[20 * g.state.map.width + 14].deposit = { type: 'stone', richness: 82 };
    g.state.map.tiles[20 * g.state.map.width + 20].deposit = { type: 'oil', richness: 76 };

    // Direct deposit validator checks
    expect(validateExtractorPlacement(g.state.map, 'gravel_quarry', 14, 20, 2, 2).ok).toBe(true);
    expect(validateExtractorPlacement(g.state.map, 'gravel_quarry', 20, 20, 2, 2).ok).toBe(false);
    expect(validateExtractorPlacement(g.state.map, 'oil_pumpjack', 20, 20, 2, 2).ok).toBe(true);
    expect(validateExtractorPlacement(g.state.map, 'oil_pumpjack', 14, 20, 2, 2).ok).toBe(false);

    // City building placement under republicMode enforces deposit gating
    expect(placeCityBuilding(g.state, g.state.company, 'gravel_quarry', 26, 20, 0).ok).toBe(false);
    expect(placeCityBuilding(g.state, g.state.company, 'oil_pumpjack', 26, 20, 0).ok).toBe(false);

    const okQuarry = placeCityBuilding(g.state, g.state.company, 'gravel_quarry', 14, 20, 0);
    expect(okQuarry.ok).toBe(true);
    expect(okQuarry.building.depositRichness).toBe(82);

    const okPump = placeCityBuilding(g.state, g.state.company, 'oil_pumpjack', 20, 20, 0);
    expect(okPump.ok).toBe(true);
    expect(okPump.building.depositRichness).toBe(76);
  });
});

describe('6. Clothes consumption & winter mitigation (js/simulation/citizenNeeds.js)', () => {
  test('republicMode consumes clothes from shops (higher in winter) and mitigates winter cold penalty', () => {
    const setupCity = (withClothes) => {
      const g = flatGame(42);
      g.state.towns = [];
      expect(g.buildRoad(10, 22, 40, 22).ok).toBe(true);
      setSetting(g.state, 'republicMode', true);
      setSetting(g.state, 'citizenNeeds', true);
      setSetting(g.state, 'physicalResources', true);

      const res = placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
      expect(res.ok).toBe(true);
      const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 17, 21, 0);
      expect(shop.ok).toBe(true);

      expect(SHOP_RESOURCES).toEqual(['packaged_food', 'consumer_goods']);
      expect(REPUBLIC_SHOP_RESOURCES).toEqual(['packaged_food', 'consumer_goods', 'clothes']);
      expect(shopResourcesForState(g.state)).toBe(REPUBLIC_SHOP_RESOURCES);
      expect(shopAcceptsResource(g.state, shop.building, 'clothes')).toBe(true);

      creditShop(g.state, shop.building, 'packaged_food', 100);
      creditShop(g.state, shop.building, 'consumer_goods', 100);
      if (withClothes) {
        expect(creditShop(g.state, shop.building, 'clothes', 50)).toBe(50);
      }
      return { g, res: res.building, shop: shop.building };
    };

    // Summer consumption
    const summer = setupCity(true);
    summer.g.state.date.month = 6; // July
    const sumRec = updateCitizenNeeds(summer.g.state);
    const expectedSummerClothes = Math.round((140 * CLOTHES_PER_100) / 100);
    expect(sumRec.clothes.demand).toBe(expectedSummerClothes);
    expect(sumRec.clothes.supplied).toBe(expectedSummerClothes);
    expect(sumRec.byBuilding[String(summer.res.id)].clothes).toBe(1);
    expect(summer.shop.storage.clothes).toBe(50 - expectedSummerClothes);

    // Winter consumption (higher demand than summer) & cold penalty mitigation
    const winterClothed = setupCity(true);
    winterClothed.g.state.date.month = 0; // January
    const clothedRec = updateCitizenNeeds(winterClothed.g.state);
    const expectedWinterClothes = Math.round((140 * CLOTHES_WINTER_PER_100) / 100);
    expect(expectedWinterClothes).toBeGreaterThan(expectedSummerClothes);
    expect(clothedRec.clothes.demand).toBe(expectedWinterClothes);
    expect(clothedRec.clothes.supplied).toBe(expectedWinterClothes);
    expect(clothedRec.clothesRatio).toBe(1);
    expect(clothedRec.clothesColdMitigation).toBeGreaterThan(0);

    const winterBare = setupCity(false);
    winterBare.g.state.date.month = 0; // January
    const bareRec = updateCitizenNeeds(winterBare.g.state);
    expect(bareRec.clothes.supplied).toBe(0);
    expect(bareRec.clothesRatio).toBe(0);
    expect(bareRec.clothesColdMitigation).toBe(0);

    expect(clothedRec.winterColdPenalty).toBeLessThan(bareRec.winterColdPenalty);
    expect(cityNeedsScore(winterClothed.g.state)).toBeGreaterThan(cityNeedsScore(winterBare.g.state));
    expect(clothedRec.productivityFactor).toBeGreaterThan(bareRec.productivityFactor);
  });

  test('classic mode ignores clothes completely', () => {
    const g = flatGame(42);
    g.state.towns = [];
    expect(g.buildRoad(10, 22, 40, 22).ok).toBe(true);
    setSetting(g.state, 'republicMode', false);
    setSetting(g.state, 'citizenNeeds', true);
    setSetting(g.state, 'physicalResources', true);

    placeCityBuilding(g.state, g.state.company, 'midrise_apts', 14, 21, 0);
    const shop = placeCityBuilding(g.state, g.state.company, 'corner_shop', 17, 21, 0).building;
    expect(shopAcceptsResource(g.state, shop, 'clothes')).toBe(false);
    expect(creditShop(g.state, shop, 'clothes', 20)).toBe(0);

    const rec = updateCitizenNeeds(g.state);
    expect('clothes' in rec).toBe(false);
    expect('clothesRatio' in rec).toBe(false);
  });
});
