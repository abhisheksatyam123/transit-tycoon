/**
 * State budget window (R13, G9): the state's monthly ledger in both currencies.
 *
 * Reads only from stateBudget.budgetSummary(): this month's full ledger, the last 12 months, both balances, the loan
 * and the bankruptcy warnings. The headline balance is `cashNet` — the money this ledger actually moves. The lines the
 * classic monthly finances pass already pays (trade revenue, taxes, upkeep, loan interest) are listed in their own
 * "Settled by Finances" block so the player can see the whole ledger without double counting.
 *
 * With the `stateBudget` setting off the window shows an "off" message and points at the classic Finances window.
 */
import { el, setText, clear } from '../dom.js';
import { money, num, monthName } from '../format.js';
import { kvGrid, heading } from './common.js';
import { budgetSummary, borrow, repayBudgetLoan, BUDGET_LOAN_STEP } from '../../simulation/stateBudget.js';

const hardMoney = (n) => `${num(n)} HC`;

const KV_LABEL = {
  treasury: 'Treasury (local)', hard: 'Hard currency', loan: 'Loan', maxLoan: 'Loan limit',
  hardDebt: 'Hard debt', hardLimit: 'Hard debt limit',
  net: 'Ledger net (income − expense)', cash: 'Moved by this ledger', incomeTotal: 'Total income', expenseTotal: 'Total expense',
  trade: 'Trade revenue', retail: 'Retail sales', taxes: 'City taxes', otherIn: 'Other',
  wages: 'Wages', upkeep: 'Service upkeep', utilities: 'Utility upkeep', interest: 'Loan interest', otherOut: 'Other',
};

/**
 * Open the State Budget window.
 * @param {import('../app.js').App} app
 * @param {any} [arg]
 */
export function openBudget(app, arg) {
  return app.wm.open('budget', {
    title: 'State Budget',
    width: 640,
    build(body) {
      const offMsg = el('div.empty', { text: 'State budget is off. Enable "State budget" in Settings → Economy, or use the classic Finances window.' });
      body.appendChild(offMsg);

      const content = el('div');
      body.appendChild(content);

      // --- balances
      content.appendChild(heading('Balance'));
      const bal = kvGrid(content, [KV_LABEL.treasury, KV_LABEL.hard, KV_LABEL.loan, KV_LABEL.maxLoan, KV_LABEL.hardDebt, KV_LABEL.hardLimit]);

      // --- this month's ledger
      content.appendChild(heading('This month'));
      const monthKv = kvGrid(content, [KV_LABEL.incomeTotal, KV_LABEL.expenseTotal, KV_LABEL.net, KV_LABEL.cash]);
      const note = el('div.small.muted', {
        style: { margin: '4px 0 8px' },
        text: 'Wages, retail and utilities are booked here; trade revenue, taxes, upkeep and loan interest are settled by the existing monthly finances pass — the balance shown is what this ledger moves.',
      });
      content.appendChild(note);

      // income lines
      content.appendChild(el('div.small', { style: { fontWeight: '700', margin: '6px 0 2px' }, text: 'Income' }));
      const income = kvGrid(content, [KV_LABEL.trade, KV_LABEL.retail, KV_LABEL.taxes, KV_LABEL.otherIn]);
      content.appendChild(el('div.small', { style: { fontWeight: '700', margin: '6px 0 2px' }, text: 'Expense' }));
      const expense = kvGrid(content, [KV_LABEL.wages, KV_LABEL.upkeep, KV_LABEL.utilities, KV_LABEL.interest, KV_LABEL.otherOut]);

      // --- already settled lines, grouped apart
      content.appendChild(heading('Settled by Finances'));
      content.appendChild(el('div.small.muted', { style: { marginBottom: '4px' }, text: 'Already paid by the classic monthly finances pass; shown here for the full picture, not moved again.' }));
      const settled = kvGrid(content, [KV_LABEL.trade, KV_LABEL.taxes, KV_LABEL.upkeep, KV_LABEL.interest]);

      // --- loan controls
      content.appendChild(heading('Loan'));
      const doBorrow = (amount, currency) => {
        const g = app.game;
        return typeof g.budgetBorrow === 'function' ? g.budgetBorrow(amount, currency) : borrow(g.state, amount, currency);
      };
      const doRepay = (amount, currency) => {
        const g = app.game;
        return typeof g.budgetRepay === 'function' ? g.budgetRepay(amount, currency) : repayBudgetLoan(g.state, amount, currency);
      };
      const buttons = el('div.btn-row', null,
        el('button.btn', { type: 'button', text: `Borrow ${money(BUDGET_LOAN_STEP)}`, onclick: () => budgetAction(app, doBorrow(BUDGET_LOAN_STEP, 'local')) }),
        el('button.btn', { type: 'button', text: `Repay ${money(BUDGET_LOAN_STEP)}`, onclick: () => budgetAction(app, doRepay(BUDGET_LOAN_STEP, 'local')) }),
        el('button.btn', { type: 'button', title: 'Borrow in the export hard currency (state.stateBudget.hardDebt)', text: `Borrow ${hardMoney(BUDGET_LOAN_STEP)}`, onclick: () => budgetAction(app, doBorrow(BUDGET_LOAN_STEP, 'hard')) }),
        el('button.btn', { type: 'button', text: `Repay ${hardMoney(BUDGET_LOAN_STEP)}`, onclick: () => budgetAction(app, doRepay(BUDGET_LOAN_STEP, 'hard')) }));
      content.appendChild(buttons);

      // --- warnings
      content.appendChild(heading('Warnings'));
      const warnWrap = el('div');
      content.appendChild(warnWrap);

      // --- last 12 months
      content.appendChild(heading('Last 12 months'));
      const tableWrap = el('div.table-wrap');
      content.appendChild(tableWrap);

      let sig = '';
      let lastWarn = null;

      const render = () => {
        const sum = budgetSummary(app.game.state);
        const on = !!sum;
        offMsg.style.display = on ? 'none' : '';
        content.style.display = on ? '' : 'none';
        if (!on) return;

        const s = JSON.stringify([
          sum.balance, sum.debt, sum.thisMonth, sum.warnings, sum.history.map((e) => [e.year, e.month, e.income, e.expense, e.net, e.cashNet]),
        ]);
        if (s === sig) return;
        sig = s;

        bal[KV_LABEL.treasury](money(sum.balance.local));
        bal[KV_LABEL.hard](hardMoney(sum.balance.hard));
        bal[KV_LABEL.loan](money(sum.debt.loan));
        bal[KV_LABEL.maxLoan](money(sum.debt.maxLoan));
        bal[KV_LABEL.hardDebt](hardMoney(sum.hardDebt));
        bal[KV_LABEL.hardLimit](hardMoney(sum.debt.hardLimit));

        const m = sum.thisMonth;
        const incomeTotal = m ? m.income.trade + m.income.retail + m.income.taxes + m.income.other : 0;
        const expenseTotal = m ? m.expense.wages + m.expense.upkeep + m.expense.utilities + m.expense.interest + m.expense.other : 0;
        monthKv[KV_LABEL.incomeTotal](money(incomeTotal));
        monthKv[KV_LABEL.expenseTotal](money(expenseTotal));
        monthKv[KV_LABEL.net](m ? money(m.net) : '—');
        monthKv[KV_LABEL.cash](m ? money(m.cashNet) : '—');
        if (m) monthKv.cells[KV_LABEL.cash].className = 'kv-value mono ' + (m.cashNet < 0 ? 'neg' : 'pos');

        income[KV_LABEL.trade](m ? money(m.income.trade) : '—');
        income[KV_LABEL.retail](m ? money(m.income.retail) : '—');
        income[KV_LABEL.taxes](m ? money(m.income.taxes) : '—');
        income[KV_LABEL.otherIn](m ? money(m.income.other) : '—');
        expense[KV_LABEL.wages](m ? money(m.expense.wages) : '—');
        expense[KV_LABEL.upkeep](m ? money(m.expense.upkeep) : '—');
        expense[KV_LABEL.utilities](m ? money(m.expense.utilities) : '—');
        expense[KV_LABEL.interest](m ? money(m.expense.interest) : '—');
        expense[KV_LABEL.otherOut](m ? money(m.expense.other) : '—');

        settled[KV_LABEL.trade](m ? money(m.settled.trade) : '—');
        settled[KV_LABEL.taxes](m ? money(m.settled.taxes) : '—');
        settled[KV_LABEL.upkeep](m ? money(m.settled.upkeep) : '—');
        settled[KV_LABEL.interest](m ? money(m.settled.interest) : '—');

        const warnText = sum.warnings.join('|');
        if (warnText !== lastWarn) {
          lastWarn = warnText;
          clear(warnWrap);
          if (!sum.warnings.length) warnWrap.appendChild(el('div.empty', { text: 'No warnings' }));
          else for (const w of sum.warnings) warnWrap.appendChild(el('div.list-row.warn-row', { text: w }));
        }

        const table = el('table.ledger', null,
          el('tr', null, el('th', { text: 'Month' }), el('th', { text: 'Income' }), el('th', { text: 'Expense' }), el('th', { text: 'Net' }), el('th', { text: 'Moved' })),
          sum.history.length
            ? sum.history.map((e) => el('tr', null,
              el('td.lbl', { text: `${monthName(e.month)} ${String(e.year).slice(2)}` }),
              el('td.mono', { text: money(e.income) }),
              el('td.mono', { text: money(e.expense) }),
              el('td.mono' + (e.net < 0 ? '.neg' : '.pos'), { text: money(e.net) }),
              el('td.mono' + (e.cashNet < 0 ? '.neg' : '.pos'), { text: money(e.cashNet) })))
            : el('tr', null, el('td.lbl', { colspan: '5', text: 'No months recorded yet' })));
        clear(tableWrap);
        tableWrap.appendChild(table);
      };

      return render;
    },
  });
}

/** Run a borrow/repay result through the app (toast on failure) and leave the window's next tick to refresh. */
function budgetAction(app, res) {
  if (typeof app.exec === 'function') app.exec(res, { sound: 'click' });
  else if (!res || !res.ok) app.toast?.((res && res.error) || 'Not possible', 'error', true);
}
