/**
 * R12 Customs & Trade window: Republic Trade & Self-Sufficiency KPIs, hard currency,
 * this/last month's trade balance in both currencies, and the drifting export/import price tables.
 * Mirrors the Supply Chain window's style.
 *
 * Reads `customsStatus(state)` from js/simulation/company/customs.js; renders an "off" message while the
 * `customs` setting is off (the status is null then, and `state.customs` may not exist at all).
 */
import { el, setText } from '../../core/dom.js';
import { money, num, pct } from '../../core/format.js';
import { kvGrid, heading, listOrEmpty, singleClick } from '../common.js';
import {
  customsEnabled,
  customsStatus,
  customsInflationScale,
  importForeignWorkers,
  FOREIGN_WORKER_WAGE_UNSKILLED,
  FOREIGN_WORKER_WAGE_SKILLED,
  EXPORT_PRICE_TABLE,
  IMPORT_PRICE_TABLE,
} from '../../../simulation/company/customs.js';
import { SUPPLY_RESOURCES, ALL_SUPPLY_RESOURCES, SUPPLY_RESOURCE_BY_ID } from '../../../config/industry/supplyChain.js';
import { getSetting } from '../../../simulation/core/settings.js';

/** Dedicated hard-currency formatter shared across Trade, Budget, and Finances windows. */
export function formatHardCurrency(n) {
  return `${num(n)} HC`;
}

/** Base (undrifted) price of a resource for one table, scaled by Republic inflation for the drift arrow. */
export function basePrice(table, resId, state = null) {
  const spec = SUPPLY_RESOURCE_BY_ID[resId];
  const scale = state ? customsInflationScale(state) : 1;
  return (Number(spec && spec.unitValue) || 0) * (Number(table[resId]) || 1) * scale;
}

/** Drift arrow and percent versus the base price. */
export function priceDriftLabel(price, base) {
  if (!(base > 0)) return '';
  const delta = (price - base) / base;
  if (Math.abs(delta) < 0.005) return '=';
  return `${delta > 0 ? '▲ +' : '▼ '}${pct(delta * 100)}`;
}

/**
 * Format a per-bloc trade-volume elasticity multiplier (in `[0.75, 1.25]`) as `-25%`..`+25%`.
 * Neutral `1.0` formats as `0%`.
 */
export function elasticityBadgeLabel(multiplier) {
  const m = typeof multiplier === 'number' && Number.isFinite(multiplier) ? multiplier : 1;
  const clamped = Math.max(0.75, Math.min(1.25, m));
  const deltaPct = Math.round((clamped - 1) * 100);
  if (deltaPct === 0) return '0%';
  return `${deltaPct > 0 ? '+' : ''}${deltaPct}%`;
}

/** Format paired East/West elasticity multipliers for a single resource row. */
export function formatBlocElasticity(resId, priceMultipliers) {
  const eastMult = priceMultipliers && priceMultipliers.east && typeof priceMultipliers.east[resId] === 'number'
    ? priceMultipliers.east[resId]
    : 1;
  const westMult = priceMultipliers && priceMultipliers.west && typeof priceMultipliers.west[resId] === 'number'
    ? priceMultipliers.west[resId]
    : 1;
  return `E:${elasticityBadgeLabel(eastMult)} W:${elasticityBadgeLabel(westMult)}`;
}

/**
 * Pure read-only helper computing Republic Trade & Self-Sufficiency KPIs from game state:
 *  - Border Bay Utilization (`bayUsed / bayCapacity`)
 *  - Self-Sufficiency Ratio (`domestic / (domestic + imported)`)
 *  - Local vs. Hard Currency balances
 *
 * @param {object} state game state
 * @returns {{
 *   bayUsed: number,
 *   bayCapacity: number,
 *   bayRemaining: number,
 *   bayUtilization: number,
 *   bayCongested: boolean,
 *   domesticUnits: number,
 *   importedUnits: number,
 *   selfSufficiencyRatio: number,
 *   localCurrency: number,
 *   hardCurrency: number,
 * }}
 */
export function computeSelfSufficiencyKpis(state) {
  if (!state || typeof state !== 'object') {
    return {
      bayUsed: 0,
      bayCapacity: 0,
      bayRemaining: 0,
      bayUtilization: 0,
      bayCongested: false,
      domesticUnits: 0,
      importedUnits: 0,
      selfSufficiencyRatio: 0,
      localCurrency: 0,
      hardCurrency: 0,
    };
  }

  const status = customsStatus(state);
  const bay = status ? (status.bay || status.customsQueue || null) : null;
  const bayUsed = Math.max(0, Number(bay?.usedUnits) || 0);
  const bayCapacity = Math.max(0, Number(bay?.capacity) || 0);
  const bayRemaining = bay
    ? Math.max(0, Number(bay.remainingUnits ?? (bayCapacity - bayUsed)) || 0)
    : 0;
  const bayUtilization = bayCapacity > 0 ? Math.min(1, bayUsed / bayCapacity) : 0;
  const bayCongested = bayCapacity > 0 && bayRemaining === 0;

  const sc = state.supplyChain && typeof state.supplyChain === 'object' ? state.supplyChain : null;
  const domesticTotal = sc ? sumMap(sc.totalProduced) : 0;
  const domesticDaily = sc ? sumMap(sc.dailyIn) : 0;
  const domesticUnits = domesticTotal > 0 ? domesticTotal : domesticDaily;

  const importedTotal = status && status.totals ? sumMap(status.totals.imports) : 0;
  const importedMonth = status && status.month ? sumMap(status.month.imports) : 0;
  const importedUnits = importedTotal > 0 ? importedTotal : importedMonth;

  const totalSupply = domesticUnits + importedUnits;
  const selfSufficiencyRatio = totalSupply > 0 ? domesticUnits / totalSupply : 0;

  const localCurrency = Number(state.company?.money) || 0;
  const hardCurrency = Math.max(0, Number(status?.hardCurrency ?? state.customs?.hardCurrency) || 0);

  return {
    bayUsed,
    bayCapacity,
    bayRemaining,
    bayUtilization,
    bayCongested,
    domesticUnits,
    importedUnits,
    selfSufficiencyRatio,
    localCurrency,
    hardCurrency,
  };
}

/** Resource rows of one price table, in catalogue order (all 25 resources in Republic / robotics customs). */
function priceRows(table, prices, state = null) {
  const useAll = (state && getSetting(state, 'republicMode') === true)
    || (prices && Object.keys(prices).length > SUPPLY_RESOURCES.length)
    || (prices && Object.prototype.hasOwnProperty.call(prices, 'robotics'));
  const catalog = useAll ? ALL_SUPPLY_RESOURCES : SUPPLY_RESOURCES;
  const rows = [];
  for (let i = 0; i < catalog.length; i++) {
    const res = catalog[i];
    rows.push({
      id: res.id,
      name: res.name,
      price: Number(prices[res.id]) || 0,
      base: basePrice(table, res.id, state),
      unit: res.unit,
    });
  }
  return rows;
}

export function openTrade(app) {
  return app.wm.open('trade', {
    title: 'Customs & Trade',
    width: 560,
    build(body) {
      const offNote = el('div.empty', {
        text: 'Customs & trade is off. Enable "Customs: exports settle at a customs house" in Settings → Economy.',
      });
      const content = el('div');

      // kvGrid appends to its parent and returns setters, so each grid gets its own ordered wrapper.
      const republicKpiBox = el('div');
      const blocBox = el('div');
      const kpiBox = el('div');
      const balanceBox = el('div');
      const lastMonthBox = el('div');

      const republicKpi = kvGrid(republicKpiBox, [
        'Border Bay Utilization',
        'Self-Sufficiency Ratio',
        'Local Currency',
        'Hard Currency Balance',
      ]);

      const blocs = kvGrid(blocBox, [
        'East Bloc (Local / Rubles)',
        'West Bloc (Hard / Dollars)',
      ]);

      const kpi = kvGrid(kpiBox, ['Hard Currency', 'Customs Houses', 'Exports This Month', 'Exports Last Month']);
      const noHouse = el('div.empty', {
        text: 'No customs house: exports earn nothing until one is built within reach of a freight station.',
      });

      const foreignWorkersSection = el('div');
      const foreignKpiBox = el('div');
      const foreignKpi = kvGrid(foreignKpiBox, [
        'Imported Workers',
        'Foreign Wages Paid',
        'Guest Worker Pool',
      ]);
      const foreignMsg = el('div.muted', { style: 'font-size:11px;min-height:14px;margin-top:4px' });
      const hireUnskilledBtn = el('button.btn', {
        text: `10 Unskilled Workers (${money(10 * FOREIGN_WORKER_WAGE_UNSKILLED)})`,
      });
      const hireSkilledBtn = el('button.btn', {
        text: `10 Skilled Engineers (${money(10 * FOREIGN_WORKER_WAGE_SKILLED)})`,
      });
      const foreignBtns = el(
        'div.btn-row',
        { style: 'display:flex;gap:6px;margin-top:6px;flex-wrap:wrap' },
        hireUnskilledBtn,
        hireSkilledBtn,
      );
      foreignWorkersSection.append(
        heading('Foreign Workforce Import (Customs)'),
        foreignKpiBox,
        foreignBtns,
        foreignMsg,
      );

      const balance = kvGrid(balanceBox, [
        'Local Revenue (month)',
        'Hard Revenue (month)',
        'Import Cost (month)',
        'Export Units (month)',
        'Import Units (month)',
      ]);
      const lastMonth = kvGrid(lastMonthBox, [
        'Local Revenue (last month)',
        'Hard Revenue (last month)',
        'Export Units (last month)',
        'Import Units (last month)',
      ]);

      const exportList = el('div.list');
      const importList = el('div.list');
      const blockedList = el('div.list');

      content.append(
        heading('Republic Trade & Self-Sufficiency KPIs'),
        republicKpiBox,
        heading('Border Blocs (East / West)'),
        blocBox,
        heading('Overview'),
        kpiBox,
        noHouse,
        foreignWorkersSection,
        heading('This Month'),
        balanceBox,
        heading('Last Month'),
        lastMonthBox,
        heading('Export Prices'),
        exportList,
        heading('Import Prices'),
        importList,
        heading('Blocked Exports (no customs)'),
        blockedList,
      );
      body.append(offNote, content);

      const refresh = () => {
        const state = app?.game?.state;
        const status = state ? customsStatus(state) : null;
        offNote.style.display = status ? 'none' : '';
        content.style.display = status ? '' : 'none';
        if (!status) return;

        const repKpis = computeSelfSufficiencyKpis(state);
        republicKpi['Border Bay Utilization'](
          `${num(repKpis.bayUsed)} / ${num(repKpis.bayCapacity)} (${pct(repKpis.bayUtilization * 100)})`,
        );
        republicKpi['Self-Sufficiency Ratio'](
          repKpis.domesticUnits + repKpis.importedUnits > 0
            ? pct(repKpis.selfSufficiencyRatio * 100)
            : '—',
        );
        republicKpi['Local Currency'](money(repKpis.localCurrency));
        republicKpi['Hard Currency Balance'](formatHardCurrency(repKpis.hardCurrency));

        const eastBloc = status.blocs && status.blocs.east ? status.blocs.east : { houses: 0, exports: {}, imports: {} };
        const westBloc = status.blocs && status.blocs.west ? status.blocs.west : { houses: 0, exports: {}, imports: {} };
        blocs['East Bloc (Local / Rubles)'](
          `${num(eastBloc.houses || 0)} ${eastBloc.houses === 1 ? 'house' : 'houses'} · ${num(sumMap(eastBloc.exports))} u exp / ${num(sumMap(eastBloc.imports))} u imp`,
        );
        blocs['West Bloc (Hard / Dollars)'](
          `${num(westBloc.houses || 0)} ${westBloc.houses === 1 ? 'house' : 'houses'} · ${num(sumMap(westBloc.exports))} u exp / ${num(sumMap(westBloc.imports))} u imp`,
        );

        const month = status.month || {};
        const last = status.tradeBalance || {};
        kpi['Hard Currency'](formatHardCurrency(status.hardCurrency));
        kpi['Customs Houses'](num(status.customsHouses || 0));
        kpi['Exports This Month'](`${num(sumMap(month.exports))} u`);
        kpi['Exports Last Month'](`${num(last.exports || 0)} u`);
        noHouse.style.display = status.hasCustomsHouse ? 'none' : '';

        const showForeign = Boolean(customsEnabled(state) && getSetting(state, 'workforce'));
        foreignWorkersSection.style.display = showForeign ? '' : 'none';
        if (showForeign) {
          const imported = Number(status.foreignWorkersImported ?? state.customs?.foreignWorkersImported) || 0;
          const wages = Number(status.foreignWagesPaid ?? state.customs?.foreignWagesPaid) || 0;
          const pool = Number(status.foreignWorkerPool ?? state.customs?.foreignWorkerPool) || 0;
          foreignKpi['Imported Workers'](num(imported));
          foreignKpi['Foreign Wages Paid'](money(wages));
          foreignKpi['Guest Worker Pool'](num(pool));
        }

        balance['Local Revenue (month)'](money(month.local || 0));
        balance['Hard Revenue (month)'](formatHardCurrency(month.hard || 0));
        balance['Import Cost (month)'](money(month.importCost || 0));
        balance['Export Units (month)'](`${num(sumMap(month.exports))} u`);
        balance['Import Units (month)'](`${num(sumMap(month.imports))} u`);

        lastMonth['Local Revenue (last month)'](money(last.local || 0));
        lastMonth['Hard Revenue (last month)'](formatHardCurrency(last.hard || 0));
        lastMonth['Export Units (last month)'](`${num(last.exports || 0)} u`);
        lastMonth['Import Units (last month)'](`${num(last.imports || 0)} u`);

        const mults = status.priceMultipliers || { east: {}, west: {} };
        const exportRows = priceRows(EXPORT_PRICE_TABLE, status.prices.export || {}, state);
        listOrEmpty(
          exportList,
          exportRows,
          (r) => r.id,
          () => el('div.list-row', null, el('span.name'), el('span.mono.num'), el('span.mono.num'), el('span.mono.num')),
          (row, r) => {
            setText(row.children[0], r.name);
            setText(row.children[1], `${money(r.price)} / ${r.unit}`);
            const label = priceDriftLabel(r.price, r.base);
            setText(row.children[2], label);
            row.children[2].style.color = label.startsWith('▲') ? '#4ade80' : label.startsWith('▼') ? '#f87171' : '#94a3b8';
            const elLabel = formatBlocElasticity(r.id, mults);
            setText(row.children[3], elLabel);
            const eVal = Number(mults.east?.[r.id] ?? 1);
            const wVal = Number(mults.west?.[r.id] ?? 1);
            const worst = Math.min(eVal, wVal);
            const best = Math.max(eVal, wVal);
            row.children[3].style.color = worst < 0.995 ? '#f87171' : best > 1.005 ? '#4ade80' : '#94a3b8';
          },
          'No export prices',
        );

        const importRows = priceRows(IMPORT_PRICE_TABLE, status.prices.import || {}, state);
        listOrEmpty(
          importList,
          importRows,
          (r) => r.id,
          () => el('div.list-row', null, el('span.name'), el('span.mono.num'), el('span.mono.num'), el('span.mono.num')),
          (row, r) => {
            setText(row.children[0], r.name);
            setText(row.children[1], `${money(r.price)} / ${r.unit}`);
            const label = priceDriftLabel(r.price, r.base);
            setText(row.children[2], label);
            row.children[2].style.color = label.startsWith('▲') ? '#4ade80' : label.startsWith('▼') ? '#f87171' : '#94a3b8';
            const elLabel = formatBlocElasticity(r.id, mults);
            setText(row.children[3], elLabel);
            const eVal = Number(mults.east?.[r.id] ?? 1);
            const wVal = Number(mults.west?.[r.id] ?? 1);
            const highest = Math.max(eVal, wVal);
            const lowest = Math.min(eVal, wVal);
            row.children[3].style.color = highest > 1.005 ? '#f87171' : lowest < 0.995 ? '#4ade80' : '#94a3b8';
          },
          'No import prices',
        );

        const blocked = status.blocked || { byResource: {} };
        const blockedRows = Object.keys(blocked.byResource || {}).map((id) => ({
          id,
          name: (SUPPLY_RESOURCE_BY_ID[id] && SUPPLY_RESOURCE_BY_ID[id].name) || id,
          units: blocked.byResource[id],
        }));
        listOrEmpty(
          blockedList,
          blockedRows,
          (r) => r.id,
          () => el('div.list-row', null, el('span.name'), el('span.mono.num')),
          (row, r) => {
            setText(row.children[0], r.name);
            setText(row.children[1], `${num(r.units)} u`);
          },
          'Every export left through customs',
        );
      };

      const handleHire = (skilled) => {
        const state = app?.game?.state;
        if (!state) return;
        const res = importForeignWorkers(state, 10, { skilled });
        if (res.ok) {
          setText(foreignMsg, `Hired 10 ${skilled ? 'skilled engineers' : 'unskilled workers'} (${money(res.cost)}).`);
          foreignMsg.style.color = '#4ade80';
        } else {
          setText(foreignMsg, res.error || 'Unable to hire workers');
          foreignMsg.style.color = '#f87171';
        }
        refresh();
      };
      hireUnskilledBtn.addEventListener('click', singleClick(() => handleHire(false)));
      hireSkilledBtn.addEventListener('click', singleClick(() => handleHire(true)));

      return refresh;
    },
  });
}

/** Sum the numeric values of a per-resource map (window-local helper; array order is deterministic). */
function sumMap(map) {
  const keys = Object.keys(map || {});
  let sum = 0;
  for (let i = 0; i < keys.length; i++) sum += Number(map[keys[i]]) || 0;
  return sum;
}
