/**
 * Status bar: interactive Date (pause/play toggle with live status dot), Money & Loan (Finances),
 * Hard Currency (Republic / Customs mode), Company Value (Graphs), latest news ticker
 * (click jumps to its location), and Active Mode pill
 * (shows current tool + mode; clicks open/unshade the builder or switch back to Inspect).
 */
import { newsLevel, loadNewsPrefs } from '../prefs/newsPrefs.js';
import { sharesValue } from '../../simulation/company/shares.js';
import { announce } from '../core/liveRegion.js';
import { newsCategoryOf } from '../../simulation/core/news.js';
import { localizeMoneyText } from './newsMoney.js';
import { currentCurrency } from '../core/units.js';
import { el, setText } from '../core/dom.js';
import { money, date, num } from '../core/format.js';
import { calculateCompanyValue } from '../../simulation/company/company.js';
import { companyById } from '../../simulation/core/owner.js';
import { getSetting } from '../../simulation/core/settings.js';
import { calendarDateOf } from '../../simulation/core/calendarClock.js';
import { HARD_CURRENCY_DEBT_LIMIT } from '../../simulation/company/stateBudget.js';

const MODE_LABELS = {
  bridge: 'Bridge',
  tunnel: 'Tunnel',
  curve: 'Curve',
  diag: 'Diagonal',
  circle: 'Circle',
  grid: 'Grid',
  L: 'Straight',
};

/**
 * Format a compact label for the active tool and build mode (e.g. `Road · Bridge`, `Rail · Curve`, `Inspect`).
 * @param {any} tool
 * @returns {string}
 */
export function formatActiveMode(tool) {
  if (!tool || tool.id === 'query') return 'Inspect';
  if (tool.id === 'road' || tool.id === 'rail') {
    const base = tool.id === 'road' ? 'Road' : 'Rail';
    const opts = typeof tool.getOptions === 'function' ? tool.getOptions() : null;
    if (!opts) return base;
    const level = opts.level || opts.railMode || 'normal';
    let sub = null;
    if (level === 'bridge' || level === 'tunnel') sub = MODE_LABELS[level];
    else if (opts.upgrade) sub = 'Upgrade';
    else if (opts.shape && MODE_LABELS[opts.shape]) sub = MODE_LABELS[opts.shape];
    return sub ? `${base} · ${sub}` : base;
  }
  return tool.label || tool.id;
}

/**
 * Open a builder window or unshade and focus it if already open.
 * @param {any} app
 * @param {string} winId
 */
function openOrUnshade(app, winId) {
  const win = app?.wm?.windows?.get?.(winId);
  if (win) {
    if (win.shaded && typeof win.setShaded === 'function') win.setShaded(false);
    if (typeof app.wm.focus === 'function') app.wm.focus(win);
    else app.open?.(winId);
  } else {
    app?.open?.(winId);
  }
}

/**
 * Live company value with the same formula as the monthly history (OpenLoco calculateCompanyValue:
 * cash - loan + 8 x recent profit + value of each of the player's vehicles), so the status bar,
 * the graphs and the league agree. Rival vehicles (ownerId) are excluded.
 * @param {any} state
 * @returns {number}
 */
export function companyValue(state, localCompanyId = null) {
  const c = companyById(state, localCompanyId ?? null) || state.company;
  if (!c || typeof c.money !== 'number') return (c && c.companyValue) || 0;
  const ownedVehicles = localCompanyId == null
    ? state.vehicles.filter((v) => v.ownerId == null)
    : state.vehicles.filter((v) => v.ownerId === localCompanyId);
  const cv = calculateCompanyValue(c, ownedVehicles);
  // shares are added before the >= 0 clamp, so a negative company with shares shows its true total
  const shares = localCompanyId == null ? sharesValue(state) : 0;
  return Math.max(0, (cv.rawValue ?? 0) + shares);
}

/**
 * @param {HTMLElement} root
 * @param {import('../core/app.js').App} app
 * @returns {{update:()=>void, flashNews:(n:any)=>void}}
 */
export function createStatusbar(root, app) {
  const pauseDotEl = el('span.sb-pause-dot', { 'aria-hidden': 'true', text: '●' });
  const dateEl = el('span.sb-value.mono');
  const moneyEl = el('span.sb-value.mono');
  const hardCurrencyEl = el('span.sb-value.mono');
  const loanEl = el('span.sb-value.mono');
  const valueEl = el('span.sb-value.mono');
  const newsEl = el('button.sb-news', {
    type: 'button',
    title: 'Latest news (click to jump to location)',
    'aria-label': 'Latest news (none yet — click to open news log)',
  });
  const modeEl = el('button.sb-mode', {
    type: 'button',
    'data-sb': 'mode',
    title: 'Active tool mode (click to open builder or return to Inspect)',
    text: 'Inspect',
  });

  const makeBtn = (key, label, valueNode, opts) => {
    const cls = 'button.sb-item.sb-btn' + (opts.cls ? '.' + opts.cls : '');
    const children = [];
    if (opts.prefix) children.push(opts.prefix);
    children.push(el('span.sb-label', { text: label }), valueNode);
    const btn = el(cls, {
      type: 'button',
      'data-sb': key,
      title: opts.title,
      'aria-label': opts.title,
    }, ...children);
    btn.addEventListener('click', opts.onClick);
    return btn;
  };

  let update;

  const dateBtn = makeBtn('date', 'Date', dateEl, {
    prefix: pauseDotEl,
    title: 'Simulation running — click to pause (Space)',
    onClick: () => {
      app.setSpeed(app.speed ? 0 : 1);
      update();
    },
  });

  const moneyBtn = makeBtn('money', 'Money', moneyEl, {
    title: 'Company cash — click to open Finances',
    onClick: () => app.open('finances'),
  });

  const hardCurrencyDivider = el('div.metric-divider');
  const hardCurrencyBtn = makeBtn('hardCurrency', 'Hard', hardCurrencyEl, {
    title: 'Hard currency balance — click to open Customs & Trade',
    onClick: () => app.open('trade'),
  });

  const loanBtn = makeBtn('loan', 'Loan', loanEl, {
    cls: 'sb-optional',
    title: 'Current loan — click to open Finances',
    onClick: () => app.open('finances'),
  });

  const valueBtn = makeBtn('value', 'Value', valueEl, {
    cls: 'sb-optional',
    title: 'Company value — click to open Graphs',
    onClick: () => app.open('graphs'),
  });

  modeEl.addEventListener('click', () => {
    const toolId = app.tool?.id || null;
    if (toolId === 'road') {
      openOrUnshade(app, 'roadBuilder');
    } else if (toolId === 'rail') {
      openOrUnshade(app, 'railBuilder');
    } else if (toolId !== 'query') {
      app.setTool?.('query');
    }
    update();
  });

  root.appendChild(dateBtn);
  root.appendChild(el('div.metric-divider'));
  root.appendChild(moneyBtn);
  root.appendChild(hardCurrencyDivider);
  root.appendChild(hardCurrencyBtn);
  root.appendChild(el('div.metric-divider'));
  root.appendChild(loanBtn);
  root.appendChild(el('div.metric-divider.sb-optional'));
  root.appendChild(valueBtn);
  root.appendChild(el('div.metric-divider'));
  root.appendChild(newsEl);
  root.appendChild(el('div.metric-divider'));
  root.appendChild(modeEl);

  /** @type {any} */
  let shownNews = null;
  let newsSeen = false; // the first ticker value at startup is not announced
  newsEl.addEventListener('click', () => {
    // reopen the ticker item as the news popup (and start the 'last message' cycle from it)
    if (shownNews) { app.lastNewsItem = shownNews; app.showNewsPopup(shownNews); }
    else app.open('news');
  });

  update = () => {
    const s = app.game.state;
    const paused = !app.speed;
    setText(dateEl, date(calendarDateOf(s))); // opt-in calendar clock (timekeepingUnits); off = state.date
    setText(pauseDotEl, paused ? '❚❚' : '●');
    pauseDotEl.classList.toggle('is-paused', paused);
    pauseDotEl.classList.toggle('is-running', !paused);
    dateBtn.classList.toggle('is-paused', paused);
    dateBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
    const dateTip = paused
      ? 'Simulation paused — click to resume (Space)'
      : 'Simulation running — click to pause (Space)';
    if (dateBtn.title !== dateTip) {
      dateBtn.title = dateTip;
      dateBtn.setAttribute('aria-label', dateTip);
    }

    const co = companyById(s, app.localCompanyId ?? null) || s.company;
    setText(moneyEl, getSetting(s, 'infiniteMoney') === true ? '∞' : money(co.money));
    moneyEl.classList.toggle('neg', co.money < 0);

    const showHardCurrency = getSetting(s, 'republicMode') === true
      || getSetting(s, 'customs') === true
      || Boolean(s.customs && typeof s.customs.hardCurrency === 'number');
    hardCurrencyBtn.style.display = showHardCurrency ? '' : 'none';
    hardCurrencyDivider.style.display = showHardCurrency ? '' : 'none';
    if (showHardCurrency) {
      const hc = Math.max(0, Math.round(Number(s.customs?.hardCurrency) || 0));
      setText(hardCurrencyEl, `${num(hc)} HC`);
      const hardDebt = Number(s.stateBudget?.hardDebt) || 0;
      hardCurrencyEl.classList.toggle('neg', Boolean(s.stateBudget?.hardBankrupt) || hardDebt > HARD_CURRENCY_DEBT_LIMIT);
    }

    setText(loanEl, money(co.loan));
    setText(valueEl, money(companyValue(s, app.localCompanyId ?? null)));

    // Active tool / mode pill
    const tool = app.tool || null;
    const modeLabel = formatActiveMode(tool);
    const isInspect = !tool || tool.id === 'query';
    setText(modeEl, modeLabel);
    modeEl.classList.toggle('is-inspect', isInspect);
    modeEl.setAttribute('data-tool', tool?.id || 'query');
    const modeTip = tool?.id === 'road'
      ? `${modeLabel} — click to open Road Builder`
      : (tool?.id === 'rail'
        ? `${modeLabel} — click to open Rail Builder`
        : (isInspect
          ? 'Inspect mode — click a tile to inspect'
          : `${modeLabel} — click to switch back to Inspect`));
    if (modeEl.title !== modeTip) {
      modeEl.title = modeTip;
      modeEl.setAttribute('aria-label', modeTip);
    }

    // ticker shows the newest item whose category is not Off (Message settings); history keeps all
    const prefs = loadNewsPrefs();
    const newsList = Array.isArray(s.news) ? s.news : [];
    let latest = null;
    for (let i = newsList.length - 1; i >= 0; i--) {
      if (newsLevel(prefs, newsCategoryOf(newsList[i])) !== 'off') { latest = newsList[i]; break; }
    }
    if (latest !== shownNews) {
      shownNews = latest;
      newsEl.textContent = '';
      if (latest) {
        const kind = latest.kind || 'info';
        newsEl.setAttribute('data-kind', kind);
        newsEl.appendChild(el('span.sb-news-dot', { 'aria-hidden': 'true' }));
        newsEl.appendChild(el('span.sb-news-date.mono', { text: latest.dateStr || '' }));
        const text = localizeMoneyText(latest.text, currentCurrency());
        newsEl.appendChild(el('span.sb-news-text.' + kind, { text }));
        newsEl.setAttribute('aria-label', `Latest news: ${latest.dateStr ? latest.dateStr + ': ' : ''}${text}`);
        if (newsSeen) announce(`News: ${latest.dateStr ? latest.dateStr + ': ' : ''}${text}`);
      } else {
        if (typeof newsEl.removeAttribute === 'function') newsEl.removeAttribute('data-kind');
        else newsEl.setAttribute('data-kind', '');
        newsEl.setAttribute('aria-label', 'Latest news (none yet — click to open news log)');
      }
      newsSeen = true;
    }
  };

  const flashNews = () => {
    newsEl.classList.remove('flash');
    void newsEl.offsetWidth;
    newsEl.classList.add('flash');
  };

  update();
  return { update, flashNews };
}
