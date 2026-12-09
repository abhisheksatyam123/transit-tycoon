/**
 * Wave 3 Track A tests:
 *  - East / West Dual-Bloc Border Customs (customsBlocForTile, ensureDualBlocCustoms, bloc currency settlement)
 *  - Trade-Volume Price Elasticity (priceMultipliers in [0.75, 1.25], getEffectiveCustomsPrice, tickCustomsElasticity)
 *  - Customs status bloc breakdown & Trade window elasticity helpers
 */
import { describe, test, expect } from 'bun:test';
import { flatGame } from './helpers.js';
import { setSetting, REPUBLIC_MODE_SETTINGS } from '../js/simulation/settings.js';
import { serializeState, parseState } from '../js/simulation/save.js';
import {
  CUSTOMS_HOUSE_ID,
  CUSTOMS_IMPORT_MARKUP,
} from '../js/config/customsBuildings.js';
import {
  EXPORT_LOCAL_SHARE,
  CUSTOMS_BAY_CYCLE_TICKS,
  PRICE_ELASTICITY_MIN,
  PRICE_ELASTICITY_MAX,
  PRICE_ELASTICITY_DEFAULT,
  isBorderTile,
  customsBlocForTile,
  ensureBorderCustomsHouse,
  ensureDualBlocCustoms,
  stationCustomsBloc,
  refreshCustomsPrices,
  getEffectiveCustomsPrice,
  tickCustomsElasticity,
  settleVehicleExport,
  settleVehicleImport,
  tickCustoms,
  customsStatus,
} from '../js/simulation/customs.js';
import {
  elasticityBadgeLabel,
  formatBlocElasticity,
  computeSelfSufficiencyKpis,
} from '../js/ui/windows/trade.js';

function makeDualBlocFixture(opts = {}) {
  const g = flatGame(opts.seed ?? 53);
  for (const [k, val] of Object.entries(REPUBLIC_MODE_SETTINGS)) setSetting(g.state, k, val);
  g.state.company.money = opts.money ?? 50000;
  const { east, west } = ensureDualBlocCustoms(g.state);
  const eastSt = {
    id: 801,
    name: 'East Border Terminal',
    x: Math.max(0, east.originX - 1),
    y: east.originY,
    tiles: [{ x: Math.max(0, east.originX - 1), y: east.originY, kind: 'rail' }],
    cargo: {},
    accepts: {},
  };
  const westSt = {
    id: 802,
    name: 'West Border Terminal',
    x: Math.min(g.state.map.width - 1, west.originX + 3),
    y: west.originY,
    tiles: [{ x: Math.min(g.state.map.width - 1, west.originX + 3), y: west.originY, kind: 'rail' }],
    cargo: {},
    accepts: {},
  };
  g.state.stations.push(eastSt, westSt);
  return { g, east, west, eastSt, westSt };
}

describe('Dual-bloc border geometry & placement', () => {
  test('customsBlocForTile returns east for East/South edges and west for West/North edges', () => {
    const map = { width: 40, height: 30 };
    // West & North borders -> 'west'
    expect(customsBlocForTile(map, 0, 15)).toBe('west');
    expect(customsBlocForTile(map, 2, 15)).toBe('west');
    expect(customsBlocForTile(map, 20, 0)).toBe('west');
    expect(customsBlocForTile(map, 20, 2)).toBe('west');
    expect(customsBlocForTile(map, 0, 0)).toBe('west');

    // East & South borders -> 'east'
    expect(customsBlocForTile(map, 39, 15)).toBe('east');
    expect(customsBlocForTile(map, 37, 15)).toBe('east');
    expect(customsBlocForTile(map, 20, 29)).toBe('east');
    expect(customsBlocForTile(map, 20, 27)).toBe('east');
    expect(customsBlocForTile(map, 39, 29)).toBe('east');

    // Invalid / out-of-bounds -> null
    expect(customsBlocForTile(null, 0, 0)).toBeNull();
    expect(customsBlocForTile(map, -1, 5)).toBeNull();
    expect(customsBlocForTile(map, 40, 5)).toBeNull();
    expect(customsBlocForTile(map, 5, 30)).toBeNull();
  });

  test('ensureBorderCustomsHouse tags customsBloc and ensureDualBlocCustoms places both blocs idempotently', () => {
    const g = flatGame(61);
    const first = ensureBorderCustomsHouse(g.state);
    expect(first).toBeTruthy();
    expect(first.customsBloc).toBe(customsBlocForTile(g.state.map, first.originX, first.originY));

    const dual = ensureDualBlocCustoms(g.state);
    expect(dual.east).toBeTruthy();
    expect(dual.west).toBeTruthy();
    expect(dual.east.id).not.toBe(dual.west.id);
    expect(dual.east.customsBloc).toBe('east');
    expect(dual.west.customsBloc).toBe('west');
    expect(isBorderTile(g.state.map, dual.east.originX, dual.east.originY)).toBe(true);
    expect(isBorderTile(g.state.map, dual.west.originX, dual.west.originY)).toBe(true);
    expect(customsBlocForTile(g.state.map, dual.east.originX, dual.east.originY)).toBe('east');
    expect(customsBlocForTile(g.state.map, dual.west.originX, dual.west.originY)).toBe('west');

    // Idempotent second call returns same buildings without duplicating
    const again = ensureDualBlocCustoms(g.state);
    expect(again.east).toBe(dual.east);
    expect(again.west).toBe(dual.west);
    const houses = g.state.cityBuildings.filter((b) => b.buildingId === CUSTOMS_HOUSE_ID);
    expect(houses.length).toBe(2);
  });
});

describe('Dual-bloc currency preference in vehicle trade', () => {
  test('East bloc settles exports in local currency and imports local-first; West bloc settles in hard currency', () => {
    const { g, eastSt, westSt } = makeDualBlocFixture({ money: 10000 });
    expect(stationCustomsBloc(g.state, eastSt)).toBe('east');
    expect(stationCustomsBloc(g.state, westSt)).toBe('west');

    const prices = refreshCustomsPrices(g.state);

    // 1. Export to East -> 100% local currency (Rubles), 0 hard currency
    const eastExp = settleVehicleExport(g.state, 'COAL', 10, eastSt);
    expect(eastExp.ok).toBe(true);
    expect(eastExp.bloc).toBe('east');
    expect(eastExp.price).toBe(prices.export.coal);
    expect(eastExp.local).toBe(prices.export.coal * 10);
    expect(eastExp.hard).toBe(0);
    expect(g.state.company.money).toBe(10000 + eastExp.local);
    expect(g.state.customs.hardCurrency).toBe(0);

    // 2. Export to West -> 100% hard currency (Dollars), 0 local currency
    const moneyBeforeWest = g.state.company.money;
    const westExp = settleVehicleExport(g.state, 'STEL', 10, westSt);
    expect(westExp.ok).toBe(true);
    expect(westExp.bloc).toBe('west');
    expect(westExp.price).toBe(prices.export.steel);
    expect(westExp.local).toBe(0);
    expect(westExp.hard).toBe(prices.export.steel * 10);
    expect(g.state.company.money).toBe(moneyBeforeWest);
    expect(g.state.customs.hardCurrency).toBe(westExp.hard);

    // 3. Import from East -> spends local currency first even though hardCurrency > 0
    const hardBeforeEastImp = g.state.customs.hardCurrency;
    const moneyBeforeEastImp = g.state.company.money;
    const eastImp = settleVehicleImport(g.state, 'COAL', 5, eastSt);
    expect(eastImp.ok).toBe(true);
    expect(eastImp.bloc).toBe('east');
    expect(eastImp.local).toBe(eastImp.cost);
    expect(eastImp.hard).toBe(0);
    expect(g.state.customs.hardCurrency).toBe(hardBeforeEastImp);
    expect(g.state.company.money).toBe(moneyBeforeEastImp - eastImp.cost);

    // 4. Import from West -> spends hard currency first
    const hardBeforeWestImp = g.state.customs.hardCurrency;
    const westImp = settleVehicleImport(g.state, 'COAL', 5, westSt);
    expect(westImp.ok).toBe(true);
    expect(westImp.bloc).toBe('west');
    const expectedHardSpent = Math.min(hardBeforeWestImp, westImp.cost);
    expect(westImp.hard).toBe(expectedHardSpent);
    expect(westImp.local).toBe(westImp.cost - expectedHardSpent);
    expect(g.state.customs.hardCurrency).toBe(hardBeforeWestImp - expectedHardSpent);
  });

  test('unset bloc station falls back to classic 60/40 export split', () => {
    const g = flatGame(71);
    setSetting(g.state, 'customs', true);
    g.state.company.money = 5000;
    // Manually placed customs house without customsBloc
    g.state.cityBuildings = g.state.cityBuildings || [];
    g.state.cityBuildings.push({ id: 1, buildingId: CUSTOMS_HOUSE_ID, originX: 15, originY: 15, stage: 3 });
    const st = { id: 90, x: 16, y: 15, tiles: [{ x: 16, y: 15, kind: 'rail' }] };
    g.state.stations.push(st);

    expect(stationCustomsBloc(g.state, st)).toBeNull();
    const prices = refreshCustomsPrices(g.state);
    const exp = settleVehicleExport(g.state, 'STEL', 10, st);
    const total = prices.export.steel * 10;
    const expectedLocal = Math.round(total * EXPORT_LOCAL_SHARE);
    expect(exp.ok).toBe(true);
    expect(exp.bloc).toBeNull();
    expect(exp.local).toBe(expectedLocal);
    expect(exp.hard).toBe(total - expectedLocal);
  });
});

describe('Trade-volume price elasticity & mean-reversion', () => {
  test('heavy exporting lowers bloc multiplier to 0.75; heavy importing raises it to 1.25; blocs stay independent', () => {
    const { g, eastSt, westSt } = makeDualBlocFixture({ money: 500000 });
    refreshCustomsPrices(g.state);
    g.state.customs.hardCurrency = 500000;
    const baseExportSteel = getEffectiveCustomsPrice(g.state, 'steel', 'export', 'east');
    const baseImportCoal = getEffectiveCustomsPrice(g.state, 'coal', 'import', 'west');

    // Repeated heavy steel exports to East across multiple bay cycles
    for (let i = 0; i < 6; i++) {
      const res = settleVehicleExport(g.state, 'STEL', 40, eastSt);
      expect(res.ok).toBe(true);
      g.state.tick += CUSTOMS_BAY_CYCLE_TICKS;
    }
    const eastSteelMult = g.state.customs.priceMultipliers.east.steel;
    expect(eastSteelMult).toBe(PRICE_ELASTICITY_MIN);
    expect(g.state.customs.priceMultipliers.west.steel).toBeUndefined();

    const depressedPrice = getEffectiveCustomsPrice(g.state, 'steel', 'export', 'east');
    const unaffectedWestPrice = getEffectiveCustomsPrice(g.state, 'steel', 'export', 'west');
    expect(depressedPrice).toBe(Math.max(1, Math.round(baseExportSteel * PRICE_ELASTICITY_MIN)));
    expect(unaffectedWestPrice).toBe(baseExportSteel);

    // Repeated heavy coal imports from West across multiple bay cycles
    for (let i = 0; i < 6; i++) {
      const res = settleVehicleImport(g.state, 'COAL', 40, westSt);
      expect(res.ok).toBe(true);
      g.state.tick += CUSTOMS_BAY_CYCLE_TICKS;
    }
    const westCoalMult = g.state.customs.priceMultipliers.west.coal;
    expect(westCoalMult).toBe(PRICE_ELASTICITY_MAX);
    expect(g.state.customs.priceMultipliers.east.coal).toBeUndefined();

    const inflatedImportPrice = getEffectiveCustomsPrice(g.state, 'coal', 'import', 'west');
    expect(inflatedImportPrice).toBe(Math.max(1, Math.round(baseImportCoal * PRICE_ELASTICITY_MAX)));
  });

  test('tickCustomsElasticity smoothly mean-reverts multipliers toward 1.0 deterministically', () => {
    const { g, eastSt, westSt } = makeDualBlocFixture({ money: 500000 });
    refreshCustomsPrices(g.state);
    g.state.customs.hardCurrency = 500000;
    for (let i = 0; i < 5; i++) {
      settleVehicleExport(g.state, 'STEL', 50, eastSt);
      settleVehicleImport(g.state, 'COAL', 50, westSt);
      g.state.tick += CUSTOMS_BAY_CYCLE_TICKS;
    }
    expect(g.state.customs.priceMultipliers.east.steel).toBe(0.75);
    expect(g.state.customs.priceMultipliers.west.coal).toBe(1.25);

    // One reversion tick moves both strictly closer to 1.0
    tickCustomsElasticity(g.state);
    const e1 = g.state.customs.priceMultipliers.east.steel;
    const w1 = g.state.customs.priceMultipliers.west.coal;
    expect(e1).toBeGreaterThan(0.75);
    expect(e1).toBeLessThan(1.0);
    expect(w1).toBeLessThan(1.25);
    expect(w1).toBeGreaterThan(1.0);

    // Many ticks converge cleanly to 1.0
    for (let i = 0; i < 40; i++) tickCustomsElasticity(g.state);
    expect(g.state.customs.priceMultipliers.east.steel).toBe(PRICE_ELASTICITY_DEFAULT);
    expect(g.state.customs.priceMultipliers.west.coal).toBe(PRICE_ELASTICITY_DEFAULT);
  });

  test('tickCustoms rolls elasticity on month change and state survives save/load', () => {
    const { g, eastSt } = makeDualBlocFixture({ money: 100000 });
    settleVehicleExport(g.state, 'STEL', 50, eastSt);
    const beforeTick = g.state.customs.priceMultipliers.east.steel;
    expect(beforeTick).toBeLessThan(1.0);

    // Month 0 tick
    tickCustoms(g.state);
    const afterMonth0 = g.state.customs.priceMultipliers.east.steel;
    expect(afterMonth0).toBeGreaterThan(beforeTick);

    // Repeated call in same month is a no-op
    tickCustoms(g.state);
    expect(g.state.customs.priceMultipliers.east.steel).toBe(afterMonth0);

    // Save/load round-trip preserves priceMultipliers & bloc tags
    const beforeSnap = JSON.parse(JSON.stringify(g.state.customs));
    const roundTrip = parseState(serializeState(g.state));
    expect(roundTrip.customs).toEqual(beforeSnap);
    const rtHouses = roundTrip.cityBuildings.filter((b) => b.buildingId === CUSTOMS_HOUSE_ID);
    expect(rtHouses.map((b) => b.customsBloc).sort()).toEqual(['east', 'west']);
  });

  test('customsStatus exposes priceMultipliers & bloc breakdown without mutating state', () => {
    const { g, eastSt, westSt } = makeDualBlocFixture({ money: 100000 });
    // Clear lazily-initialized customs to verify customsStatus never mutates state
    delete g.state.customs;
    expect(g.state.customs).toBeUndefined();
    const st0 = customsStatus(g.state);
    expect(g.state.customs).toBeUndefined();
    expect(st0.priceMultipliers).toEqual({ east: {}, west: {} });
    expect(st0.blocs.east.houses).toBe(1);
    expect(st0.blocs.east.currency).toBe('local');
    expect(st0.blocs.west.houses).toBe(1);
    expect(st0.blocs.west.currency).toBe('hard');

    // After trades, status reports live multipliers and per-bloc volumes
    settleVehicleExport(g.state, 'STEL', 25, eastSt);
    g.state.customs.hardCurrency = 100000;
    settleVehicleImport(g.state, 'COAL', 20, westSt);
    const st1 = customsStatus(g.state);
    expect(st1.priceMultipliers.east.steel).toBeLessThan(1.0);
    expect(st1.priceMultipliers.west.coal).toBeGreaterThan(1.0);
    expect(st1.blocs.east.exports.steel).toBe(25);
    expect(st1.blocs.west.imports.coal).toBe(20);
  });
});

describe('Trade window dual-bloc & elasticity UI helpers', () => {
  test('elasticityBadgeLabel and formatBlocElasticity format -25%..+25% cleanly', () => {
    expect(elasticityBadgeLabel(0.75)).toBe('-25%');
    expect(elasticityBadgeLabel(1.0)).toBe('0%');
    expect(elasticityBadgeLabel(1.25)).toBe('+25%');
    expect(elasticityBadgeLabel(0.88)).toBe('-12%');
    expect(elasticityBadgeLabel(1.12)).toBe('+12%');
    expect(elasticityBadgeLabel(0.5)).toBe('-25%');
    expect(elasticityBadgeLabel(2.0)).toBe('+25%');

    expect(formatBlocElasticity('steel', { east: { steel: 0.8 }, west: { steel: 1.15 } })).toBe('E:-20% W:+15%');
    expect(formatBlocElasticity('coal', { east: {}, west: {} })).toBe('E:0% W:0%');
  });

  test('computeSelfSufficiencyKpis stays intact with dual-bloc customs', () => {
    const { g, eastSt, westSt } = makeDualBlocFixture({ money: 50000 });
    settleVehicleExport(g.state, 'STEL', 10, westSt);
    settleVehicleImport(g.state, 'COAL', 10, eastSt);
    const kpis = computeSelfSufficiencyKpis(g.state);
    expect(kpis.bayUsed).toBe(20);
    expect(kpis.bayCapacity).toBeGreaterThan(0);
    expect(kpis.hardCurrency).toBeGreaterThan(0);
    expect(kpis.importedUnits).toBe(10);
    expect(CUSTOMS_IMPORT_MARKUP).toBe(1.25);
  });
});
