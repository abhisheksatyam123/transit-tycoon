/**
 * Finances window: monthly ledger by type over the last 12 months, loan controls.
 */
import { el, setText, clear } from '../../core/dom.js';
import { money, num, monthName } from '../../core/format.js';
import { kvGrid } from '../common.js';
import { openRename } from '../../core/rename.js';
import { openCompanyInfrastructure } from './companyInfrastructure.js';
import { getSetting, setSetting } from '../../../simulation/core/settings.js';
import { getTaxRate, taxBase, monthlyTaxIncome, taxHappinessDelta, TAX_RATE_MIN, TAX_RATE_MAX, TAX_RATE_NEUTRAL, TAX_HEAVY_ABOVE } from '../../../simulation/city/cityBudget.js';
import { maxLoanCap, REVENUE_KINDS } from '../../../simulation/company/economy.js';
import { generalAmount } from '../../../simulation/company/prices.js';
import { stateBudgetEnabled, budgetSummary } from '../../../simulation/company/stateBudget.js';
import { localCompany } from '../../core/localCompany.js';
import { gaugeBarSvg, stackedBarSvg, miniBarChartSvg, taxCurveSvg, CHART_PALETTE } from '../../core/svgCharts.js';

const LOAN_STEP = 10000;
const hardMoney = (n) => `${num(n)} HC`;
const TYPE_LABEL = { construction: 'Construction', vehicles: 'New vehicles', running: 'Running costs', income: 'Income', interest: 'Loan interest', property: 'Property upkeep', infrastructure: 'Infrastructure maintenance', services: 'Services upkeep', taxes: 'City taxes', commerce: 'City commerce', contracts: 'Contracts', contractPenalties: 'Contract penalties', customsImports: 'Customs imports', wages: 'State wages', retail: 'Retail sales', utilities: 'Utility upkeep' };
/** Ledger types stored as money earned (positive = revenue); every other type is stored as a positive cost. */
export const INCOME_TYPES = new Set(['income', 'taxes', 'commerce', 'contracts', 'retail']);
const KIND_LABEL = { train: 'Train', tram: 'Tram', bus: 'Bus', truck: 'Truck', ship: 'Ship', aircraft: 'Aircraft' };

/** View periods offered above the ledger; Monthly is the default (the existing 12-month view). */
export const FINANCE_PERIODS = [['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['yearly', 'Yearly']];
export const DEFAULT_FINANCE_PERIOD = 'monthly';
const QUARTER_COLUMNS = 8;
const YEAR_COLUMNS = 4;

/** Yearly loan interest shown in the window: the live loanInterestRate setting as a percent (default 5%). */
export function interestLabel(state) {
  return `${Number(getSetting(state, 'loanInterestRate'))}%`;
}

/** Own value (OpenTTD company_gui.cpp ~371-379): bank balance minus loan. */
export function ownValue(company) {
  return company.money - company.loan;
}

/** Borrow amount for "Max borrow": loan up to cap (default company.maxLoan; pass maxLoanCap(state, company) for the live limit), in whole LOAN_STEP increments (borrow() rounds up). */
export function maxBorrowAmount(company, cap = company.maxLoan) {
  return Math.max(0, Math.floor((cap - company.loan) / LOAN_STEP) * LOAN_STEP);
}

/** Repay amount for "Max repay": the whole loan when cash covers it, else as far as cash allows in LOAN_STEP increments. */
export function maxRepayAmount(company) {
  if (company.money >= company.loan) return company.loan;
  return Math.max(0, Math.floor(company.money / LOAN_STEP) * LOAN_STEP);
}

/**
 * Category subtotals of one ledger month (OpenTTD company_gui.cpp _expenses_list_revenue / _operating_costs /
 * _capital_costs). Revenue = income; operating = running costs, loan interest, property and infrastructure upkeep
 * (OpenTTD charges infrastructure maintenance as ExpensesType::Property, economy.cpp:650); capital = construction and
 * new vehicles. Values are in the table's own sign convention: expenses positive, as stored in byType.
 */
export function categoryTotals(byType) {
  const b = byType || {};
  const v = (t) => Number(b[t] || 0);
  return {
    revenue: v('income') + v('taxes') + v('commerce') + v('contracts') + v('retail'),
    // wages / utilities: R13 state budget lines (0 unless stateBudget is on)
    operating: v('running') + v('interest') + v('property') + v('infrastructure') + v('services') + v('wages') + v('utilities'),
    capital: v('construction') + v('vehicles'),
  };
}

/** Calendar quarter of a 0-based month index: Jan-Mar = 1 ... Oct-Dec = 4 (aligned with gameLoop's Jan/Apr/Jul/Oct). */
export function quarterOf(month) {
  const m = Math.trunc(Number(month) || 0);
  return Math.floor(Math.max(0, Math.min(11, m)) / 3) + 1;
}

/**
 * Bucket monthly ledger entries (oldest first, `{year, month, income, expenses, byType}`) into calendar
 * quarters. Values are summed as stored (expenses positive, income positive). A bucket with fewer than three
 * months, or containing the in-progress month (`current: true`), is marked partial. Pure: the input is not mutated.
 */
export function groupQuarters(entries) {
  const buckets = new Map();
  for (const e of entries || []) {
    if (!e) continue;
    const year = Number(e.year) || 0;
    const quarter = quarterOf(e.month);
    const key = `${year}-${quarter}`;
    let b = buckets.get(key);
    if (!b) { b = { year, quarter, income: 0, expenses: 0, byType: {}, months: 0, partial: false }; buckets.set(key, b); }
    b.income += Number(e.income) || 0;
    b.expenses += Number(e.expenses) || 0;
    for (const [k, v] of Object.entries(e.byType || {})) {
      const n = Number(v) || 0;
      if (n) b.byType[k] = (b.byType[k] || 0) + n;
    }
    // sparse per-vehicle-type revenue (D7 Phase 2): only months written after a delivery carry it
    if (e.byKind) {
      b.byKind ||= {};
      for (const [k, v] of Object.entries(e.byKind)) {
        const n = Number(v) || 0;
        if (n) b.byKind[k] = (b.byKind[k] || 0) + n;
      }
    }
    b.months++;
    if (e.current) b.current = true;
  }
  const out = [...buckets.values()].sort((a, b) => a.year - b.year || a.quarter - b.quarter);
  for (const b of out) b.partial = b.months < 3 || !!b.current;
  return out;
}

/**
 * Revenue by vehicle type for one calendar year (opt-in finance history view). Sums `byKind` over the ledger's
 * completed months in `year` plus the in-progress month when `currentYear` equals `year`. Read-only; pure.
 * Returns `{ kind: amount }` for every REVENUE_KINDS key (zero when none).
 */
export function kindTotalsForYear(company, year, currentYear) {
  const out = Object.fromEntries(REVENUE_KINDS.map((k) => [k, 0]));
  const add = (byKind) => {
    for (const k of REVENUE_KINDS) out[k] += Number((byKind || {})[k]) || 0;
  };
  for (const e of (company.ledger && company.ledger.history) || []) {
    if (e && Number(e.year) === year) add(e.byKind);
  }
  if (Number(currentYear) === year) add(company.ledger && company.ledger.current && company.ledger.current.byKind);
  return out;
}

/**
 * One year of `company.expenditures` in the ledger's byType shape: signed expenditure amounts are flipped for
 * display (income stays positive, costs become positive expenses). Missing/zero keys are omitted.
 */
function expenditureByType(exp) {
  const out = {};
  for (const [k, v] of Object.entries(exp || {})) {
    const n = Number(v) || 0;
    if (!n) continue;
    out[k] = INCOME_TYPES.has(k) ? n : -n;
  }
  return out;
}

/**
 * Yearly columns from `company.expenditures` (index 0 = current year, oldest last). Returns oldest-first
 * `{label, title, year, income, expenses, byType}` columns; the newest is labelled "This year". `expenses`
 * follows the ledger convention (positive cost total), so `income - expenses` is the year's net.
 */
export function yearColumns(expenditures, currentYear, max = YEAR_COLUMNS) {
  const exps = Array.isArray(expenditures) && expenditures.length ? expenditures : [{}];
  const n = Math.max(1, Math.min(exps.length, max));
  const base = Number(currentYear);
  const year = Number.isFinite(base) ? base : 0;
  const cols = [];
  for (let i = n - 1; i >= 0; i--) {
    const byType = expenditureByType(exps[i]);
    let income = 0;
    let expenses = 0;
    for (const [k, v] of Object.entries(byType)) {
      if (INCOME_TYPES.has(k)) income += Number(v) || 0;
      else expenses += Number(v) || 0;
    }
    const y = year - i;
    cols.push({ label: i === 0 ? 'This year' : String(y), title: i === 0 ? `Current year (${y})` : String(y), year: y, income, expenses, byType });
  }
  return cols;
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openFinances(app) {
  return app.wm.open('finances', {
    title: 'Finances',
    width: 620,
    build(body, win) {
      const set = kvGrid(body, ['Bank balance', 'Loan', 'Own value', 'Max loan', 'Interest (yearly)']);
      body.appendChild(el('div.btn-row', null,
        el('button.btn', { type: 'button', text: `Borrow ${money(LOAN_STEP)}`, onclick: () => app.exec(app.game.borrow(LOAN_STEP), { sound: 'income' }) }),
        el('button.btn', { type: 'button', text: `Repay ${money(LOAN_STEP)}`, onclick: () => app.exec(app.game.repay(LOAN_STEP), { sound: 'click' }) }),
        el('button.btn', { type: 'button', text: 'Max borrow', onclick: () => { const c = localCompany(app); app.exec(app.game.borrow(maxBorrowAmount(c, maxLoanCap(app.game.state, c))), { sound: 'income' }); } }),
        el('button.btn', { type: 'button', text: 'Max repay', onclick: () => { const c = localCompany(app); app.exec(app.game.repay(maxRepayAmount(c)), { sound: 'click' }); } }),
        el('button.btn', { type: 'button', text: 'Rename company…', onclick: () => openRename(app, 'company') }),
        el('button.btn', { type: 'button', title: 'Owned infrastructure and its monthly maintenance (OpenTTD Infrastructure button)', text: 'Infrastructure', onclick: () => openCompanyInfrastructure(app) })));
      const autoBox = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox' }));
      autoBox.addEventListener('change', () => { app.exec(app.game.setLoanAutopay(autoBox.checked), { sound: 'click' }); });
      body.appendChild(el('div.btn-row', null, el('label.small', { title: 'Repay the loan from cash every day while cash is positive' }, autoBox, ' Loan autopay')));
      // city tax rate (opt-in cityTaxes, on in the City sim play style): hidden while the setting is off
      const taxSel = /** @type {HTMLSelectElement} */ (el('select', { 'aria-label': 'City tax rate' }));
      for (let r = TAX_RATE_MIN; r <= TAX_RATE_MAX; r++) taxSel.appendChild(el('option', { value: String(r), text: `${r}%${r === TAX_RATE_NEUTRAL ? ' (neutral)' : r > TAX_HEAVY_ABOVE ? ' (heavy)' : ''}` }));
      taxSel.addEventListener('change', () => { const g = app.game; const v = Number(taxSel.value); if (g.setSetting) g.setSetting('cityTaxRate', v); else setSetting(g.state, 'cityTaxRate', v); sig = ''; refreshTax(); });
      const taxInfo = el('span.small.muted');
      const taxCurveEl = el('span.ui-diagram-box.fin-tax-curve');
      const taxRow = el('div.btn-row.tax-row', null, el('label.small', { title: 'Monthly tax on towns you serve (one of your stations near the centre) and on city buildings. Above 6% towns get unhappier, below 6% happier. Above 12% the penalty doubles and half of each extra percent is evaded.' }, 'City tax ', taxSel), taxCurveEl, taxInfo);
      body.appendChild(taxRow);
      // R13 state budget (opt-in stateBudget): a section that opens the Budget window; hidden while the setting is off
      const budgetBtn = el('button.btn', { type: 'button', text: 'State budget…', onclick: () => app.open('budget') });
      const budgetInfo = el('span.small.muted');
      // R12 customs (opt-in): the Trade window sits next to the budget, the other half of the state's accounts
      const tradeBtn = el('button.btn', { type: 'button', text: 'Customs & trade…', onclick: () => app.open('trade') });
      const budgetRow = el('div.btn-row.budget-row', null, budgetBtn, tradeBtn, budgetInfo);
      budgetRow.style.display = 'none';
      body.appendChild(budgetRow);
      const refreshBudget = () => {
        const st = app.game.state;
        const on = stateBudgetEnabled(st);
        const customsOn = !!getSetting(st, 'customs');
        budgetRow.style.display = on || customsOn ? '' : 'none';
        budgetBtn.style.display = on ? '' : 'none';
        tradeBtn.style.display = customsOn ? '' : 'none';
        if (!on) { setText(budgetInfo, ''); return; }
        const sum = budgetSummary(st);
        if (!sum) return;
        const moved = sum.thisMonth ? sum.thisMonth.cashNet : 0;
        setText(budgetInfo, sum.bankrupt ? 'The state is bankrupt' : `This month moves ${money(moved)} · treasury ${money(sum.balance.local)} · hard ${hardMoney(sum.balance.hard)}${sum.warnings.length ? ` · ${sum.warnings.length} warning${sum.warnings.length === 1 ? '' : 's'}` : ''}`);
      };
      let lastTaxCurveRate = null;
      const refreshTax = () => {
        const st = app.game.state;
        const on = !!getSetting(st, 'cityTaxes');
        taxRow.style.display = on ? '' : 'none';
        if (!on) return;
        const rate = getTaxRate(st);
        if (document.activeElement !== taxSel) taxSel.value = String(rate);
        if (rate !== lastTaxCurveRate) {
          lastTaxCurveRate = rate;
          taxCurveEl.innerHTML = taxCurveSvg({ taxRate: rate, width: 164, height: 36 });
        }
        const base = taxBase(st);
        const mood = taxHappinessDelta(st);
        setText(taxInfo, `≈ ${money(generalAmount(st, monthlyTaxIncome(st)))}/month from ${base.servedTowns} served town${base.servedTowns === 1 ? '' : 's'} and ${base.cityResidents + base.business} city taxpayers · happiness ${mood > 0 ? '+' : ''}${mood}`);
      };
      let period = DEFAULT_FINANCE_PERIOD;
      let sig = '';
      let loanGaugeSig = '';
      const tabs = el('div.btn-row', { style: { marginTop: '0' } });
      const tabBtns = {};
      for (const [key, label] of FINANCE_PERIODS) {
        tabBtns[key] = el('button.btn.sm', { type: 'button', text: label, onclick: () => {
          if (period === key) return;
          period = key;
          sig = '';
          refresh();
        } });
        tabs.appendChild(tabBtns[key]);
      }
      body.appendChild(tabs);

      // --- Visual summary strip above the ledger ---
      const loanPctLbl = el('span.mono');
      const loanGaugeEl = el('span.ui-diagram-box.fin-loan-gauge');
      const loanCell = el('div.ui-chart-cell', null,
        el('div.ui-chart-label', null, el('span', { text: 'Loan utilization' }), loanPctLbl),
        loanGaugeEl);

      const mixSummaryLbl = el('span.mono');
      const mixBarEl = el('span.ui-diagram-box.fin-mix-bar');
      const mixLegend = el('div.ui-chart-legend', null,
        el('span.ui-chart-legend-item', null, el('span.ui-chart-dot', { style: { background: CHART_PALETTE.good } }), 'Rev'),
        el('span.ui-chart-legend-item', null, el('span.ui-chart-dot', { style: { background: CHART_PALETTE.warn } }), 'Op'),
        el('span.ui-chart-legend-item', null, el('span.ui-chart-dot', { style: { background: CHART_PALETTE.info } }), 'Cap'));
      const mixCell = el('div.ui-chart-cell', null,
        el('div.ui-chart-label', null, el('span', { text: 'Rev / Op / Cap' }), mixSummaryLbl),
        mixBarEl,
        mixLegend);

      const cashflowNetLbl = el('span.mono');
      const cashflowChartEl = el('span.ui-diagram-box.fin-cashflow-chart');
      const cashflowCell = el('div.ui-chart-cell', null,
        el('div.ui-chart-label', null, el('span', { text: 'Net cashflow' }), cashflowNetLbl),
        cashflowChartEl);

      const chartStrip = el('div.ui-chart-strip.fin-chart-strip', null, loanCell, mixCell, cashflowCell);
      body.appendChild(chartStrip);

      const tableWrap = el('div.table-wrap');
      body.appendChild(tableWrap);
      // opt-in (financeByVehicleType): created on first use only, so the window is unchanged while it is off
      let kindWrap = null;
      let kindSig = '';
      const refreshKinds = (c) => {
        const on = !!getSetting(app.game.state, 'financeByVehicleType');
        if (!on) {
          if (kindWrap) { clear(kindWrap); kindSig = ''; }
          return;
        }
        if (!kindWrap) { kindWrap = el('div.table-wrap.kind-wrap'); body.appendChild(kindWrap); }
        const year = app.game.state.date.year;
        const thisY = kindTotalsForYear(c, year, year);
        const lastY = kindTotalsForYear(c, year - 1, year);
        const sig = JSON.stringify([thisY, lastY]);
        if (sig === kindSig) return;
        kindSig = sig;
        const cell = (v) => el('td.mono' + (v > 0 ? '.pos' : ''), { text: v ? money(v) : '—' });
        const t = el('table.ledger', null,
          el('tr', null, el('th', { text: 'Revenue by vehicle type' }), el('th', { text: 'This year', title: `Year ${year}` }), el('th', { text: 'Last year', title: `Year ${year - 1}` })),
          REVENUE_KINDS.map((k) => el('tr', null, el('td.lbl', { text: KIND_LABEL[k] }), cell(thisY[k]), cell(lastY[k]))));
        clear(kindWrap);
        kindWrap.appendChild(t);
      };
      const refresh = () => {
        for (const k of Object.keys(tabBtns)) tabBtns[k].classList.toggle('active', k === period);
        const c = localCompany(app);
        win.setTitle(c.name ? `Finances · ${c.name}` : 'Finances');
        const cap = maxLoanCap(app.game.state, c);
        set['Bank balance'](money(c.money));
        set['Loan'](money(c.loan));
        set['Own value'](money(ownValue(c)));
        set['Max loan'](money(cap));
        set['Interest (yearly)'](interestLabel(app.game.state));

        // Loan utilization gauge
        const loanKey = `${Math.round(c.loan || 0)}:${Math.round(cap || 0)}`;
        if (loanKey !== loanGaugeSig) {
          loanGaugeSig = loanKey;
          const pct = cap > 0 ? Math.min(100, Math.round(((c.loan || 0) / cap) * 100)) : 0;
          setText(loanPctLbl, `${pct}%`);
          loanGaugeEl.innerHTML = gaugeBarSvg({
            value: Math.max(0, c.loan || 0),
            max: Math.max(1, cap || 0),
            width: 120,
            height: 10,
            invertThresholds: true,
            warnAt: 0.6,
            dangerAt: 0.85,
            ariaLabel: `Loan utilization ${pct}% (${money(c.loan)} of ${money(cap)})`,
          });
        }
        refreshKinds(c);
        refreshTax();
        refreshBudget();
        autoBox.checked = !!c.autopayLoan;
        let cols;
        const ledger = c.ledger || { history: [], current: { income: 0, expenses: 0, byType: {} } };
        const ledgerCurrent = ledger.current || { income: 0, expenses: 0, byType: {} };
        if (period === 'quarterly') {
          // history has only completed months; append the in-progress month so the current quarter is included
          const date = app.game.state.date;
          const entries = [...(ledger.history || []), { ...ledgerCurrent, year: date.year, month: date.month, current: true }];
          const quarters = groupQuarters(entries).slice(-QUARTER_COLUMNS);
          cols = quarters.map((q) => ({
            label: `Q${q.quarter} ${String(q.year).slice(2)}${q.partial ? '*' : ''}`,
            title: q.partial ? 'Partial quarter: not all months recorded' : '',
            h: q,
          }));
        } else if (period === 'yearly') {
          cols = yearColumns(c.expenditures, app.game.state.date.year);
        } else {
          const hist = (ledger.history || []).slice(-11);
          cols = [...hist.map((h) => ({ label: `${monthName(h.month)} ${String(h.year).slice(2)}`, h })), { label: 'This month', h: ledgerCurrent }];
        }
        const s = period + '|' + JSON.stringify(cols.map((x) => [x.label, x.h.income, x.h.expenses, x.h.byType, x.h.byKind]));
        if (s === sig) return;
        sig = s;
        const types = new Set(Object.keys(TYPE_LABEL));
        for (const col of cols) for (const k of Object.keys(col.h.byType || {})) types.add(k);
        const table = el('table.ledger');
        const cats = cols.map((col) => categoryTotals(col.h.byType));

        // Revenue vs Operating vs Capital stacked bar across active period columns
        const totalRev = cats.reduce((a, k) => a + Math.max(0, k.revenue), 0);
        const totalOp = cats.reduce((a, k) => a + Math.max(0, k.operating), 0);
        const totalCap = cats.reduce((a, k) => a + Math.max(0, k.capital), 0);
        setText(mixSummaryLbl, money(totalRev - totalOp - totalCap));
        mixBarEl.innerHTML = stackedBarSvg({
          segments: [
            { label: 'Revenue', value: totalRev, color: CHART_PALETTE.good },
            { label: 'Operating', value: totalOp, color: CHART_PALETTE.warn },
            { label: 'Capital', value: totalCap, color: CHART_PALETTE.info },
          ],
          width: 156,
          height: 11,
          ariaLabel: `Revenue ${money(totalRev)}, Operating ${money(totalOp)}, Capital ${money(totalCap)}`,
        });

        // Diverging Net Cashflow bar chart across active period columns
        const cashBars = cols.map((col) => ({
          label: col.label,
          value: (col.h.income || 0) - (col.h.expenses || 0),
        }));
        const latestNet = cashBars.length ? cashBars[cashBars.length - 1].value : 0;
        setText(cashflowNetLbl, money(latestNet));
        cashflowChartEl.innerHTML = miniBarChartSvg({
          bars: cashBars,
          width: 210,
          height: 44,
          ariaLabel: `Net cashflow across ${cashBars.length} ${period} periods`,
        });
        table.appendChild(el('tr', null, el('th', { text: '' }), cols.map((col) => el('th', { text: col.label, title: col.title }))));
        for (const t of types) {
          // infrastructure maintenance row only once a month was charged (setting on): default games keep their table
          if ((t === 'infrastructure' || t === 'services' || t === 'taxes' || t === 'commerce' || t === 'contracts' || t === 'contractPenalties' || t === 'customsImports' || t === 'wages' || t === 'retail' || t === 'utilities') && cols.every((col) => !(col.h.byType || {})[t])) continue;
          table.appendChild(el('tr', null, el('td.lbl', { text: TYPE_LABEL[t] || t }),
            cols.map((col) => {
              const v = (col.h.byType || {})[t] || 0;
              const signed = INCOME_TYPES.has(t) ? v : -v;
              return el('td.mono' + (signed < 0 ? '.neg' : signed > 0 ? '.pos' : ''), { text: v ? money(signed) : '—' });
            })));
        }
        // category subtotals (OpenTTD Revenue / Operating Expenses / Capital Expenses totals), same signs as the rows above
        const subtotals = [['Total revenue', (k) => k.revenue], ['Total operating expenses', (k) => -k.operating], ['Total capital expenses', (k) => -k.capital]];
        for (const [label, pick] of subtotals) {
          table.appendChild(el('tr', null, el('td.lbl', { text: label }), cats.map((k) => {
            const v = pick(k);
            return el('td.mono' + (v < 0 ? '.neg' : v > 0 ? '.pos' : ''), { text: v ? money(v) : '—' });
          })));
        }
        // D7 Phase 2: per-vehicle-type revenue, shown only when the displayed columns carry a byKind breakdown.
        // Old months (or yearly columns, which come from expenditures) show nothing here; their revenue is the
        // "Unattributed" row when some other column has a breakdown.
        const kindCols = cols.map((col) => col.h.byKind || {});
        if (kindCols.some((b) => Object.keys(b).length)) {
          const kindCell = (v) => el('td.mono' + (v > 0 ? '.pos' : ''), { text: v ? money(v) : '—' });
          table.appendChild(el('tr.kind-head', null, el('th', { text: 'Revenue by vehicle type', colspan: cols.length + 1 })));
          for (const k of REVENUE_KINDS) {
            table.appendChild(el('tr', null, el('td.lbl', { text: KIND_LABEL[k] }), kindCols.map((b) => kindCell(Number(b[k]) || 0))));
          }
          const unattributed = cols.map((col, i) => {
            const sum = Object.values(kindCols[i]).reduce((a, v) => a + (Number(v) || 0), 0);
            return (Number(col.h.income) || 0) - sum;
          });
          if (unattributed.some((v) => v)) {
            table.appendChild(el('tr', null, el('td.lbl', { title: 'Revenue from months without a vehicle-type breakdown (old saves or non-delivery income)' }, 'Unattributed'),
              unattributed.map(kindCell)));
          }
        }
        table.appendChild(el('tr.total', null, el('td.lbl', { text: 'Net' }), cols.map((col) => {
          const n = (col.h.income || 0) - (col.h.expenses || 0);
          return el('td.mono' + (n < 0 ? '.neg' : '.pos'), { text: money(n) });
        })));
        const scroll = tableWrap.scrollLeft;
        clear(tableWrap);
        tableWrap.appendChild(table);
        tableWrap.scrollLeft = scroll || tableWrap.scrollWidth;
      };
      return refresh;
    },
  });
}
