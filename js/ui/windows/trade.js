/**
 * R12 Customs & Trade window: hard currency, this/last month's trade balance in both currencies,
 * and the drifting export/import price tables. Mirrors the Supply Chain window's style.
 *
 * Reads `customsStatus(state)` from js/simulation/customs.js; renders an "off" message while the
 * `customs` setting is off (the status is null then, and `state.customs` may not exist at all).
 */
import { el, setText } from '../dom.js';
import { money, num, pct } from '../format.js';
import { kvGrid, heading, listOrEmpty } from './common.js';
import { customsStatus, EXPORT_PRICE_TABLE, IMPORT_PRICE_TABLE } from '../../simulation/customs.js';
import { SUPPLY_RESOURCES, SUPPLY_RESOURCE_BY_ID } from '../../config/supplyChain.js';

/** Base (undrifted) price of a resource for one table, used for the drift arrow. */
function basePrice(table, resId) {
  const spec = SUPPLY_RESOURCE_BY_ID[resId];
  return (Number(spec && spec.unitValue) || 0) * (Number(table[resId]) || 1);
}

/** Drift arrow and percent versus the base price. */
export function priceDriftLabel(price, base) {
  if (!(base > 0)) return '';
  const delta = (price - base) / base;
  if (Math.abs(delta) < 0.005) return '=';
  return `${delta > 0 ? '▲ +' : '▼ '}${pct(delta * 100)}`;
}

/** Resource rows of one price table, in catalogue order. */
function priceRows(table, prices) {
  const rows = [];
  for (let i = 0; i < SUPPLY_RESOURCES.length; i++) {
    const res = SUPPLY_RESOURCES[i];
    rows.push({
      id: res.id,
      name: res.name,
      price: Number(prices[res.id]) || 0,
      base: basePrice(table, res.id),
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
      const kpiBox = el('div');
      const balanceBox = el('div');
      const lastMonthBox = el('div');
      const kpi = kvGrid(kpiBox, ['Hard Currency', 'Customs Houses', 'Exports This Month', 'Exports Last Month']);
      const noHouse = el('div.empty', {
        text: 'No customs house: exports earn nothing until one is built within reach of a freight station.',
      });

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
        heading('Overview'),
        kpiBox,
        noHouse,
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

        const month = status.month || {};
        const last = status.tradeBalance || {};
        kpi['Hard Currency'](`${num(status.hardCurrency)} HC`);
        kpi['Customs Houses'](num(status.customsHouses || 0));
        kpi['Exports This Month'](`${num(sumMap(month.exports))} u`);
        kpi['Exports Last Month'](`${num(last.exports || 0)} u`);
        noHouse.style.display = status.hasCustomsHouse ? 'none' : '';

        balance['Local Revenue (month)'](money(month.local || 0));
        balance['Hard Revenue (month)'](`${num(month.hard || 0)} HC`);
        balance['Import Cost (month)'](money(month.importCost || 0));
        balance['Export Units (month)'](`${num(sumMap(month.exports))} u`);
        balance['Import Units (month)'](`${num(sumMap(month.imports))} u`);

        lastMonth['Local Revenue (last month)'](money(last.local || 0));
        lastMonth['Hard Revenue (last month)'](`${num(last.hard || 0)} HC`);
        lastMonth['Export Units (last month)'](`${num(last.exports || 0)} u`);
        lastMonth['Import Units (last month)'](`${num(last.imports || 0)} u`);

        const exportRows = priceRows(EXPORT_PRICE_TABLE, status.prices.export || {});
        listOrEmpty(
          exportList,
          exportRows,
          (r) => r.id,
          () => el('div.list-row', null, el('span.name'), el('span.mono.num'), el('span.mono.num')),
          (row, r) => {
            setText(row.children[0], r.name);
            setText(row.children[1], `${money(r.price)} / ${r.unit}`);
            const label = priceDriftLabel(r.price, r.base);
            setText(row.children[2], label);
            row.children[2].style.color = label.startsWith('▲') ? '#4ade80' : label.startsWith('▼') ? '#f87171' : '#94a3b8';
          },
          'No export prices',
        );

        const importRows = priceRows(IMPORT_PRICE_TABLE, status.prices.import || {});
        listOrEmpty(
          importList,
          importRows,
          (r) => r.id,
          () => el('div.list-row', null, el('span.name'), el('span.mono.num'), el('span.mono.num')),
          (row, r) => {
            setText(row.children[0], r.name);
            setText(row.children[1], `${money(r.price)} / ${r.unit}`);
            const label = priceDriftLabel(r.price, r.base);
            setText(row.children[2], label);
            row.children[2].style.color = label.startsWith('▲') ? '#4ade80' : label.startsWith('▼') ? '#f87171' : '#94a3b8';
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
