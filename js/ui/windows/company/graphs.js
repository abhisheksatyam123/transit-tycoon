/**
 * Company graphs + league (gap #14; OpenTTD graph_gui.cpp / league_gui.cpp, OpenLoco CompanyList.cpp).
 * Tabs: company value, income & expenses (ledger, 36 months), cargo delivered (per month),
 * performance index (0..1000 with the rating title). The league lists every company with its rating.
 * All series come from existing state (companyValueHistory, ledger.history, cargoUnitsDeliveredHistory,
 * performanceIndexHistory); nothing is recorded here.
 */
import { el, setText } from '../../core/dom.js';
import { money, monthName, num } from '../../core/format.js';
import { performanceToRating, RATING_NAMES, HISTORY_LENGTH } from '../../../simulation/company/company.js';
import { companyValue } from '../../hud/statusbar.js';
import { calculateDeliveredCargoPayment, PAYMENT_CARGO_IDS } from '../../../simulation/company/cargoPayment.js';
import { CARGO_BY_ID } from '../../../config/industry/cargos.js';
import { currentCurrency } from '../../core/units.js';
import { companyById } from '../../../simulation/core/owner.js';

export const GRAPH_TABS = [
  ['value', 'Company value'],
  ['finance', 'Income / expenses'],
  ['cargo', 'Cargo delivered'],
  ['performance', 'Performance'],
  ['league', 'League'],
];

/** Performance title (OpenLoco performanceToRating + RATING_NAMES). 0..1000 index. */
export function performanceTitle(index) {
  const r = performanceToRating(Math.max(0, Math.min(1000, Number(index) || 0)));
  return { rating: r, title: RATING_NAMES[r] || RATING_NAMES[0] };
}

/** Cargo payment rates graph (OpenTTD ShowCargoPaymentRates): 10 units over 20 tiles, 1..200 days transit. */
export const RATE_UNITS = 10;
export const RATE_DISTANCE = 20;
export const RATE_MAX_DAYS = 200;

/**
 * One series per cargo: payment (real calculateDeliveredCargoPayment, incl. inflation and cargoPaymentPercent)
 * for delivering RATE_UNITS units over RATE_DISTANCE tiles after d = 1..days transit days.
 * Pure: reads state only.
 * @returns {{days:number[], series:Array<{id:string,name:string,color:string,values:number[]}>}}
 */
export function cargoPaymentRateSeries(state, days = RATE_MAX_DAYS) {
  const dayList = [];
  for (let d = 1; d <= days; d++) dayList.push(d);
  // OTTD lists the climate's cargos only: keep passengers, mail and cargos that this map's industries produce or stock
  const used = new Set(['PASS', 'MAIL']);
  for (const ind of state.industries || []) {
    for (const k in ind.production || {}) used.add(k);
    for (const k in ind.stock || {}) used.add(k);
  }
  const ids = PAYMENT_CARGO_IDS.filter((id) => used.has(id));
  const series = (ids.length > 2 ? ids : PAYMENT_CARGO_IDS).map((id) => {
    const c = CARGO_BY_ID[id] || {};
    return { id, name: c.name || id, color: c.color || '#94a3b8',
      values: dayList.map((d) => calculateDeliveredCargoPayment(state, id, RATE_UNITS, RATE_DISTANCE, d)) };
  });
  return { days: dayList, series };
}

/** Legend identity for the cargo-rates window: rebuild only when the cargo set changes. */
export function cargoLegendKey(series) {
  return (series || []).map((s) => `${s.id}:${s.name}:${s.color}`).join('|');
}

/** Data identity used to skip chart repaints while the game is paused. */
export function chartDataKey(state) {
  const d = (state && state.date) || {};
  return `${d.year || 0}:${d.month || 0}|${currentCurrency()}|${state && state.settings ? JSON.stringify(state.settings) : ''}`;
}

/** Cargo payment rates window (UI only). Reuses drawChart; one line per cargo. */
export function openCargoRates(app) {
  return app.wm.open('cargoRates', {
    title: 'Cargo payment rates',
    width: 620,
    build(body) {
      const note = el('div.muted.small', { text: `Payment for delivering ${RATE_UNITS} units over ${RATE_DISTANCE} tiles, by days in transit (1–${RATE_MAX_DAYS}).` });
      const canvas = el('canvas', { style: { maxWidth: '100%', margin: '4px 0' } });
      const legend = el('div.small', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px 10px', maxHeight: '90px', overflow: 'auto' } });
      body.append(note, canvas, legend);
      let legendKey = '', chartKey = '';
      const refresh = () => {
        const st = app.game.state;
        const { days, series } = cargoPaymentRateSeries(st, RATE_MAX_DAYS);
        const lk = cargoLegendKey(series);
        if (lk !== legendKey) {
          legendKey = lk;
          legend.replaceChildren();
          for (const s of series) legend.append(el('span', null, el('span', { style: { display: 'inline-block', width: '10px', height: '3px', background: s.color, marginRight: '4px', verticalAlign: 'middle' } }), s.name));
        }
        // paused games keep the same month/currency/settings: do not repaint the canvas 4x/s
        const ck = `${chartDataKey(st)}|${lk}|${canvas.width}x${canvas.height}`;
        if (ck === chartKey) return;
        chartKey = ck;
        drawChart(canvas, { w: 600, h: 320, labels: days.map((d) => String(d)), fmt: (v) => money(v), plain: true,
          series: series.map((s) => ({ name: s.name, color: s.color, values: s.values })) });
      };
      refresh();
      return refresh;
    },
  });
}

/** Newest-first history array (as the simulation stores it) -> oldest-first, bounded to `max` months. */
export function chronological(history, max = HISTORY_LENGTH) {
  const arr = Array.isArray(history) ? history.slice(0, max) : [];
  return arr.slice().reverse().map((v) => Number(v) || 0);
}

/**
 * "Nice" axis for a series: rounded min/max and tick step (1/2/5 x 10^n), always containing 0 when
 * the data does. Pure.
 * @param {number[]} values
 * @param {number} [ticks] desired number of intervals
 * @returns {{min:number,max:number,step:number}}
 */
export function niceScale(values, ticks = 4) {
  let lo = 0, hi = 0;
  for (const rawV of values || []) {
    const v = Number(rawV);
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (hi === lo) hi = lo + 1;
  const targetTicks = Math.max(1, Math.min(20, Number.isFinite(ticks) ? ticks : 4));
  const raw = (hi - lo) / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  if (!Number.isFinite(step) || step <= 0) step = 1;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  if ((max - min) / step > 20) {
    step = (max - min) / 20;
  }
  return { min, max, step };
}

/**
 * Income / expenses series from the ledger history (oldest first) plus the running month.
 * @param {any} company
 * @returns {{labels:string[], income:number[], expenses:number[]}}
 */
export function ledgerSeries(company) {
  const hist = (company && company.ledger && company.ledger.history) || [];
  const cur = company && company.ledger && company.ledger.current;
  const rows = hist.slice(-12).map((h) => ({ label: `${monthName(h.month)}`, income: h.income || 0, expenses: h.expenses || 0 }));
  if (cur) rows.push({ label: 'Now', income: cur.income || 0, expenses: cur.expenses || 0 });
  return { labels: rows.map((r) => r.label), income: rows.map((r) => r.income), expenses: rows.map((r) => r.expenses) };
}

/**
 * Player company value as shown in the status bar (statusbar.js companyValue: the OpenLoco formula used
 * for the monthly history, player vehicles only); the stored c.companyValue is only refreshed at month end.
 * @param {any} state
 * @param {any} c
 */
export function liveCompanyValue(state, c) {
  if (!c || typeof c.money !== 'number') return (c && c.companyValue) || 0;
  return companyValue({ ...state, company: c });
}

/**
 * League rows: every company (the player plus AI rivals if any) sorted by company value.
 * @param {any} state
 * @returns {Array<{name:string,value:number,rating:number,title:string,player:boolean,bankrupt:boolean}>}
 */
export function leagueRows(state) {
  const cos = [];
  if (state && state.company) cos.push({ c: state.company, player: true });
  for (const c of (state && state.companies) || []) if (c && c !== state.company) cos.push({ c, player: false });
  // gap #25: AI rivals (state.rivals) are listed with their value and last-month profit
  for (const r of (state && state.rivals) || []) cos.push({ c: r, player: false, rival: true });
  return cos.map(({ c, player, rival }) => {
    const p = performanceTitle(c.performanceIndex);
    const value = player ? liveCompanyValue(state, c) : (rival ? rivalValue(state, c) : (c.companyValue || 0));
    return { name: c.name || 'Company', value, rating: p.rating, title: p.title, player, bankrupt: !!c.bankrupt, rival: !!rival, profit: rival && c.stats ? c.stats.profit : null, vehicles: rival && c.stats ? c.stats.vehicles : null };
  }).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

/** Live value of a rival: cash minus loan plus the value of its fleet (vehicles carry ownerId). */
export function rivalValue(state, r) {
  let v = (r.money || 0) - (r.loan || 0);
  for (const veh of (state && state.vehicles) || []) if (veh.ownerId === r.id) v += veh.value || 0;
  return v;
}

/** Theme colour from a CSS variable with a fallback (canvas cannot read var()). */
function themeColor(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; /* data unavailable: caller renders its fallback */ }
}

/** Convert #rrggbb / #rgb / rgb() colour to rgba(r, g, b, alpha) for canvas gradients. */
function colorWithAlpha(color, alpha) {
  const c = String(color || '').trim();
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (Number.isFinite(r + g + b)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r + g + b)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
  return `rgba(224, 161, 43, ${alpha})`;
}

/**
 * Draw a line chart on a canvas (axes, grid, month labels, value labels, legend).
 * @param {HTMLCanvasElement} canvas
 * @param {{labels:string[], series:Array<{name:string,color:string,values:number[]}>, fmt?:(v:number)=>string, w?:number, h?:number}} o
 */
export function drawChart(canvas, o) {
  const w = o.w || 500, h = o.h || 200;
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  if (canvas.style) {
    canvas.style.width = `${w}px`;
    canvas.style.height = 'auto';
    canvas.style.aspectRatio = `${w} / ${h}`;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const fmt = o.fmt || ((v) => money(v));
  const muted = themeColor('--ink-muted', '#a69d8f');
  const text = themeColor('--ink', '#f3ede0');
  const surfaceWell = themeColor('--surface-well', '#161513');
  const borderHairline = themeColor('--border-hairline', 'rgba(243, 237, 224, 0.09)');
  const fontSans = themeColor('--font', "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif");
  const fontMono = themeColor('--mono', "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace");
  const all = (o.series || []).flatMap((s) => (s.values || []).filter((v) => Number.isFinite(v)));
  if (!all.length) {
    ctx.fillStyle = muted; ctx.font = `12px ${fontSans}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('No data yet: a point is recorded at each month end.', w / 2, h / 2);
    return;
  }
  const sc = niceScale(all, 4);
  ctx.font = `11px ${fontMono}`;
  const tickValues = [];
  for (let iter = 0, v = sc.min; v <= sc.max + 1e-9 && iter < 20; v += sc.step, iter++) {
    tickValues.push(v);
  }
  let maxLabelW = 0;
  for (const v of tickValues) {
    const label = fmt(v);
    const measured = typeof ctx.measureText === 'function' ? ctx.measureText(label) : null;
    const lw = measured && Number.isFinite(measured.width) ? measured.width : String(label).length * 7;
    if (lw > maxLabelW) maxLabelW = lw;
  }
  const padL = Math.max(64, Math.ceil(maxLabelW + 14)), padR = 12, padT = 26, padB = 26; // padT leaves a row for the legend
  const pw = Math.max(1, w - padL - padR), ph = Math.max(1, h - padT - padB);
  // Plot backdrop using --surface-well
  ctx.fillStyle = surfaceWell;
  ctx.fillRect(padL, padT, pw, ph);
  if (typeof ctx.strokeRect === 'function') {
    ctx.strokeStyle = borderHairline;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL + 0.5, padT + 0.5, Math.max(0, pw - 1), Math.max(0, ph - 1));
  }
  const yOf = (v) => padT + ph - ((v - sc.min) / (sc.max - sc.min)) * ph;
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(243, 237, 224, 0.09)';
  ctx.fillStyle = muted;
  ctx.lineWidth = 1;
  for (const v of tickValues) {
    const y = Math.round(yOf(v)) + 0.5;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(fmt(v), padL - 6, y);
  }
  const n = o.labels.length;
  const xOf = (i) => (n <= 1 ? padL + pw / 2 : padL + (i / (n - 1)) * pw);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const every = o.labelEvery || Math.max(1, Math.ceil(n / 8)); // labelEvery: caller override (dense histories)
  // last label: right-aligned (not clipped at the edge), skipped when it would crowd the previous one
  const lastGap = (n - 1) % every;
  o.labels.forEach((lab, i) => {
    if (i % every === 0 && !(i === n - 1 && n > 1)) ctx.fillText(lab, xOf(i), h - padB + 6);
    else if (i === n - 1 && n > 1 && (lastGap === 0 || xOf(i) - xOf(i - lastGap) >= ctx.measureText(o.labels[i - lastGap]).width / 2 + ctx.measureText(lab).width + 4)) { ctx.textAlign = 'right'; ctx.fillText(lab, xOf(i), h - padB + 6); ctx.textAlign = 'center'; }
  });
  if (sc.min < 0 && sc.max > 0) { ctx.strokeStyle = 'rgba(243, 237, 224, 0.28)'; const y0 = Math.round(yOf(0)) + 0.5; ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(w - padR, y0); ctx.stroke(); }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const showAreaFill = !o.plain && o.series.length > 0 && o.series.length <= 2 && typeof ctx.createLinearGradient === 'function';
  const areaBaseY = yOf(Math.max(sc.min, Math.min(sc.max, 0)));
  const endLabels = [];
  for (const s of o.series) {
    if (!s.values || !s.values.length) continue;
    const pts = [];
    let lastFiniteIdx = -1;
    s.values.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      pts.push({ x: xOf(i), y: yOf(v) });
      lastFiniteIdx = i;
    });
    if (showAreaFill && pts.length >= 2) {
      const grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
      grad.addColorStop(0, colorWithAlpha(s.color, o.series.length === 1 ? 0.22 : 0.14));
      grad.addColorStop(1, colorWithAlpha(s.color, 0.0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, areaBaseY);
      for (const pt of pts) ctx.lineTo(pt.x, pt.y);
      ctx.lineTo(pts[pts.length - 1].x, areaBaseY);
      if (typeof ctx.closePath === 'function') ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = s.color; ctx.lineWidth = 2;
    if (o.plain) ctx.setLineDash(s.dashed ? [4, 3] : []);
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    if (o.plain) { ctx.setLineDash([]); continue; }
    if (lastFiniteIdx < 0) continue;
    const lastVal = s.values[lastFiniteIdx];
    const lx = xOf(lastFiniteIdx), ly = yOf(lastVal);
    ctx.fillStyle = s.color;
    ctx.beginPath(); ctx.arc(lx, ly, 3, 0, Math.PI * 2); ctx.fill();
    // keep the value label inside the plot: below the point when it would reach the legend row
    const below = ly - 17 < padT;
    endLabels.push({
      x: Math.min(lx, w - padR),
      y: below ? ly + 13 : ly - 5,
      text: fmt(lastVal),
    });
  }
  if (o.plain) return; // plain: no end labels; the caller shows a legend
  // separate colliding end-of-series labels
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) {
    if (endLabels[i].y - endLabels[i - 1].y < 13) {
      endLabels[i].y = Math.min(h - padB - 2, endLabels[i - 1].y + 13);
    }
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = text;
  for (const lab of endLabels) {
    ctx.fillText(lab.text, lab.x, lab.y);
  }
  // legend: wrap onto next line or clip at w - padR
  ctx.font = `11px ${fontSans}`;
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  let lx = padL, ly = 2;
  const maxX = w - padR;
  for (const s of o.series) {
    const name = String(s.name || '');
    const measured = typeof ctx.measureText === 'function' ? ctx.measureText(name) : null;
    const tw = measured && Number.isFinite(measured.width) ? measured.width : name.length * 7;
    if (lx > padL && lx + 14 + tw > maxX) {
      lx = padL;
      ly += 12;
    }
    if (ly + 10 > padT) break;
    const availW = Math.max(0, maxX - (lx + 14));
    ctx.fillStyle = s.color; ctx.fillRect(lx, ly + 4, 10, 3);
    ctx.fillStyle = text;
    if (availW > 0) ctx.fillText(name, lx + 14, ly, availW);
    lx += 14 + tw + 14;
  }
}

/** Colours for the chart series (theme-aware). */
function palette() {
  return { accent: themeColor('--accent', '#e0a12b'), good: themeColor('--good', '#45c480'), bad: themeColor('--bad', '#f06e50'), warn: themeColor('--warn', '#ebb243') };
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openGraphs(app) {
  const state = { tab: 'value' };
  return app.wm.open('graphs', {
    title: 'Company graphs',
    width: 560,
    build(body) {
      const tabs = el('div.btn-row.tabs', { style: { marginTop: '0' } });
      const tabBtns = {};
      for (const [key, label] of GRAPH_TABS) {
        tabBtns[key] = el('button.btn.sm', { type: 'button', text: label, onclick: () => { state.tab = key; refresh(); } });
        tabs.appendChild(tabBtns[key]);
      }
      const summary = el('div.kv-grid');
      const canvas = el('canvas', { style: { maxWidth: '100%', margin: '4px 0' } });
      const table = el('div.list.scroll.table', { style: { maxHeight: '240px' } });
      const leagueBtn = el('button.btn.sm', { type: 'button', text: 'Company window…', onclick: () => app.open('companies') });
      body.append(tabs, summary, canvas, table, leagueBtn);
      const sumLabel = el('span.kv-label'), sumValue = el('span.kv-value.mono');
      summary.append(sumLabel, sumValue);
      let drawSig = '', leagueSig = null;

      const refresh = () => {
        for (const k of Object.keys(tabBtns)) tabBtns[k].classList.toggle('active', k === state.tab);
        const c = companyById(app.game.state, app.localCompanyId ?? null) || app.game.state.company;
        const p = palette();
        const onLeague = state.tab === 'league';
        canvas.hidden = onLeague;
        table.hidden = !onLeague;
        const baseSig = chartDataKey(app.game.state) + '|' + (canvas.clientWidth || 0) + 'x' + (canvas.clientHeight || 0);
        const draw = (sig, opts) => {
          if (sig === drawSig) return;
          drawSig = sig;
          drawChart(canvas, opts);
        };
        if (state.tab === 'value') {
          const now = liveCompanyValue(app.game.state, c);
          // no month end recorded yet: plot the live value as a single "now" point (no invented history)
          const hist = chronological(c.companyValueHistory);
          const vals = hist.length ? hist : [now];
          setText(sumLabel, 'Company value now');
          setText(sumValue, money(now));
          draw(`${baseSig}|value|${vals.join(',')}|${now}`, { labels: monthLabels(vals.length), series: [{ name: 'Company value', color: p.accent, values: vals }] });
        } else if (state.tab === 'finance') {
          const s = ledgerSeries(c);
          const net = s.income.map((v, i) => v - s.expenses[i]);
          setText(sumLabel, 'Net this month');
          setText(sumValue, money(net[net.length - 1] || 0));
          draw(`${baseSig}|finance|${s.income.join(',')}|${s.expenses.join(',')}`, { labels: s.labels, series: [
            { name: 'Income', color: p.good, values: s.income },
            { name: 'Expenses', color: p.bad, values: s.expenses },
          ] });
        } else if (state.tab === 'cargo') {
          const vals = chronological(c.cargoUnitsDeliveredHistory);
          setText(sumLabel, 'Units delivered (last month)');
          setText(sumValue, num(vals[vals.length - 1] || 0));
          draw(`${baseSig}|cargo|${vals.join(',')}`, { labels: monthLabels(vals.length), fmt: (v) => num(Math.round(v)), series: [{ name: 'Units', color: p.warn, values: vals }] });
        } else if (state.tab === 'performance') {
          const vals = chronological(c.performanceIndexHistory);
          const pt = performanceTitle(c.performanceIndex);
          setText(sumLabel, 'Performance title');
          setText(sumValue, `${pt.title} (${Math.round(c.performanceIndex || 0)})`);
          draw(`${baseSig}|performance|${vals.join(',')}|${Math.round(c.performanceIndex || 0)}`, { labels: monthLabels(vals.length), fmt: (v) => String(Math.round(v)), series: [{ name: 'Performance', color: p.accent, values: vals }] });
        } else {
          setText(sumLabel, 'Companies');
          const rows = leagueRows(app.game.state);
          setText(sumValue, String(rows.length));
          const sig = leagueSignature(rows);
          if (sig !== leagueSig) { leagueSig = sig; renderLeagueRows(table, rows); }
        }
      };
      refresh();
      return refresh;
    },
  });
}

/** Month axis labels for n points (newest = "Now"). */
function monthLabels(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(i === n - 1 ? 'Now' : `-${n - 1 - i}`);
  return out;
}

/** Identity of the league rows; the table is only patched when this changes. */
export function leagueSignature(rows) {
  return (rows || []).map((r) => [r.name, r.value, r.rating, r.title, r.player ? 1 : 0, r.rival ? 1 : 0, r.bankrupt ? 1 : 0, r.profit, r.vehicles].join('\u0001')).join('\u0002');
}

/** Stable row key: a company keeps its DOM row while its value/rating changes. */
function leagueRowKey(r) {
  return (r.player ? 'player:' : r.rival ? 'rival:' : 'company:') + r.name;
}

function updateLeagueRow(row, r, i) {
  setText(row.children[0], `${i + 1}. ${r.name}${r.player ? ' (you)' : ''}${r.rival ? ' (AI)' : ''}${r.bankrupt ? ' — bankrupt' : ''}`);
  setText(row.children[1], money(r.value));
  setText(row.children[2], r.rival ? `${r.vehicles} vehicles` : `${r.title} (${r.rating})`);
  setText(row.children[3], r.profit == null ? '—' : money(r.profit));
}

/** Fill the league table in place (keyed rows keep the scroll position). Exported for tests. */
export function renderLeagueRows(table, rows) {
  let head = table.firstElementChild;
  if (!head || !head.classList || !head.classList.contains('table-head')) {
    head = el('div.table-head', { style: { gridTemplateColumns: '2fr 1.2fr 1.4fr 1.2fr' } },
      el('span', { text: 'Company' }), el('span', { text: 'Value' }), el('span', { text: 'Rating' }), el('span', { text: 'Profit (last month)' }));
    table.insertBefore(head, table.firstChild);
  }
  const existing = new Map();
  for (const child of Array.from(table.children)) {
    if (child === head) continue;
    if (child.dataset && child.dataset.key !== undefined) existing.set(child.dataset.key, child);
    else child.remove();
  }
  if (!rows.length) {
    for (const row of existing.values()) row.remove();
    table.appendChild(el('div.muted', { text: 'No companies' }));
    return;
  }
  let prev = head;
  rows.forEach((r, i) => {
    const key = leagueRowKey(r);
    let row = existing.get(key);
    if (row) existing.delete(key);
    else {
      row = el('div.table-row', { style: { gridTemplateColumns: '2fr 1.2fr 1.4fr 1.2fr' } },
        el('span.name'), el('span.mono.num'), el('span'), el('span.mono.num'));
      row.dataset.key = key;
    }
    updateLeagueRow(row, r, i);
    const expected = prev.nextSibling;
    if (row !== expected) table.insertBefore(row, expected);
    prev = row;
  });
  for (const row of existing.values()) row.remove();
}
