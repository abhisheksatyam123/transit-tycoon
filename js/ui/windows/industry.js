/**
 * Industry window: production, transported share, stock, accepted cargo.
 */
import { el, setText, bar, setBar } from '../dom.js';
import { cargoChip } from '../cargo.js';
import { num } from '../format.js';
import { heading, listOrEmpty } from './common.js';
import { INDUSTRY_BY_ID } from '../../config/industries.js';
import { CARGO_BY_ID } from '../../config/cargos.js';
import { drawChart, chronological } from './graphs.js';
import { monthName } from '../format.js';
import { MAX_INDUSTRY_TEXT_LENGTH } from '../../simulation/cmdRename.js';
import { cheatFlag } from '../../simulation/cheats.js';
import { openConfirm } from '../modal.js';
import { gaugeBarSvg } from '../svgCharts.js';
import {
  industryStaffingEnabled,
  industryStorageCapEnabled,
  industryDepletionEnabled,
  computeIndustryStaffing,
  initIndustryReserves,
  mineRichnessFactor,
  industryOutputStorageCap,
} from '../../simulation/resourceFlow.js';

/**
 * Production-history series for the industry graph (OTTD industry_gui production chart). Pure.
 * `hist` is ind.hist (lazy tuples [monthIndex, p0, t0, p1, t1]); `cargos` the produced cargo ids.
 * Returns the month labels (oldest first) and, per cargo, a produced and a transported series.
 * @returns {{labels:string[], series:Array<{name:string,color:string,values:number[]}>}}
 */
export function industryHistorySeries(hist, cargos, max = 24) {
  const rows = Array.isArray(hist) ? hist.slice(-max) : [];
  const labels = rows.map((r) => `${monthName(r[0] % 12).slice(0, 3)} ${Math.floor(r[0] / 12)}`);
  const series = [];
  (cargos || []).forEach((c, i) => {
    const name = (CARGO_BY_ID[c] && CARGO_BY_ID[c].name) || c;
    const color = (CARGO_BY_ID[c] && CARGO_BY_ID[c].color) || '#9ca3af';
    series.push({ name: `${name} produced`, color, values: rows.map((r) => Number(r[1 + i * 2]) || 0) });
    series.push({ name: `${name} transported`, color, values: rows.map((r) => Number(r[2 + i * 2]) || 0), dashed: true });
  });
  return { labels, series };
}

/**
 * @param {import('../app.js').App} app
 * @param {number} id industry id
 */
export function openIndustry(app, id) {
  return app.wm.open('industry:' + id, {
    title: 'Industry',
    width: 320,
    build(body, win) {
      const prod = el('div.list');
      const wfPanel = el('div.wf-panel', { style: { display: 'flex', flexDirection: 'column', gap: '4px', margin: '4px 0 8px' } });
      wfPanel.hidden = true;
      const acc = el('div.chips');
      const stock = el('div.list');
      const graphCanvas = el('canvas', { style: { maxWidth: '100%', margin: '4px 0' }, 'aria-label': 'Production history' });
      const graphLegend = el('div.small', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px 10px' } });
      const graphNote = el('div.muted.small', { text: 'Production history (last 24 months): solid = produced, dashed = transported.' });
      let graphSig = '';
      body.append(heading('Production last month (transported)'), prod, wfPanel, heading('History'), graphNote, graphCanvas, graphLegend, heading('Accepts'), acc, heading('Stock'), stock,
        el('div.btn-row', null, el('button.btn', { type: 'button', text: 'Center view', onclick: () => {
          const i = app.findIndustry(id);
          if (i) app.centerOn(i.x + (i.w || 1) / 2, i.y + (i.h || 1) / 2);
        } })));
      // scenario editor only (OpenLoco IndustryWindow: demolish button shown in editor/sandbox)
      const edit = el('div.btn-row', null, el('button.btn.danger', { type: 'button', text: 'Demolish industry', onclick: () => {
        const ind = app.findIndustry(id);
        const name = ind ? ((INDUSTRY_BY_ID[ind.typeId] || {}).name || 'this industry') : 'this industry';
        openConfirm({
          question: `Demolish ${name}? This cannot be undone.`,
          yesText: 'Demolish',
          onYes: () => { if (app.exec(app.game.demolishIndustry(id), { quiet: true })) win.close(); },
        });
      } }));
      const noteTa = el('textarea', { rows: '3', maxlength: String(MAX_INDUSTRY_TEXT_LENGTH), style: 'width:100%;box-sizing:border-box;', 'aria-label': 'Industry note' });
      const noteCount = el('div.muted.small', { text: '0 / ' + MAX_INDUSTRY_TEXT_LENGTH });
      const noteSave = el('button.btn', { type: 'button', text: 'Save note', onclick: () => { app.exec(app.game.setIndustryText(id, noteTa.value), { quiet: true }); noteTa.value = (app.findIndustry(id) || {}).text || ''; noteCount.textContent = `${noteTa.value.length} / ${MAX_INDUSTRY_TEXT_LENGTH}`; } });
      noteTa.addEventListener('input', () => { noteCount.textContent = `${noteTa.value.length} / ${MAX_INDUSTRY_TEXT_LENGTH}`; });
      body.append(heading('Note'), noteTa, noteCount, noteSave);
      const prodSection = el('div.prod-cheat');
      const prodTitle = heading('Production targets (cheat)');
      const p0in = /** @type {HTMLInputElement} */ (el('input.input', { type: 'number', 'aria-label': 'Production target 0', min: '0', max: '255' }));
      const p1in = /** @type {HTMLInputElement} */ (el('input.input', { type: 'number', 'aria-label': 'Production target 1', min: '0', max: '255' }));
      const prodMsg = el('p.muted.small', { text: '' });
      const prodApply = el('button.btn', { type: 'button', text: 'Set production', onclick: () => {
        const r = app.game.setIndustryProduction(id, [Number(p0in.value), Number(p1in.value)]);
        prodMsg.textContent = r.ok ? 'Production set to ' + r.targets.join(', ') : r.error;
      } });
      prodSection.append(prodTitle, el('div.set-row', null, el('label', { text: 'Target 0 ' }), p0in, el('label', { text: 'Target 1 ' }), p1in, prodApply), prodMsg);
      prodSection.hidden = true;
      body.appendChild(prodSection);
      const syncProd = () => {
        const ind2 = app.findIndustry(id);
        if (!ind2) return;
        const on = cheatFlag(app.game.state, 'setupProd');
        prodSection.hidden = !on;
        if (on && document.activeElement !== p0in && document.activeElement !== p1in) {
          p0in.value = String((ind2.dailyProductionTarget || [0,0])[0] ?? 0);
          p1in.value = String((ind2.dailyProductionTarget || [0,0])[1] ?? 0);
        }
      };
      body.appendChild(edit);
      let accDone = false;
      return () => {
        syncProd();
        const ind = app.findIndustry(id);
        if (!ind) { win.close(); return; }
        win.setTitle(ind.name);
        if (noteTa && document.activeElement !== noteTa && noteTa.value !== (ind.text || '')) { noteTa.value = ind.text || ''; noteCount.textContent = `${noteTa.value.length} / ${MAX_INDUSTRY_TEXT_LENGTH}`; }
        edit.hidden = !app.game.state.editor;
        const type = INDUSTRY_BY_ID[ind.typeId] || { produces: [], accepts: [] };
        const produces = type.produces.length ? type.produces : Object.keys(ind.production || {});
        listOrEmpty(prod, produces.map((c) => ({ c })), (r) => r.c,
          (r) => el('div.cargo-row', null, cargoChip(r.c), el('span.mono.num'), bar(0), el('span.mono.pct')),
          (row, r) => {
            const [, numEl, barEl, pctEl] = /** @type {any} */ (row.children);
            const made = (ind.producedLastMonth || {})[r.c] || 0;
            const moved = (ind.transportedLastMonth || {})[r.c] || 0;
            const pct = made > 0 ? Math.round((moved / made) * 100) : 0;
            const barColor = pct >= 60 ? '#22c55e' : pct >= 30 ? '#f59e0b' : '#ef4444';
            setText(numEl, num(made));
            setBar(barEl, pct / 100, barColor);
            setText(pctEl, `${pct}%`);
          }, 'Produces only from delivered cargo');
        if (!accDone) {
          accDone = true;
          if (!type.accepts.length) acc.appendChild(el('span.empty', { text: 'Nothing' }));
          for (const c of type.accepts) acc.appendChild(cargoChip(c));
        }
        // graph: redraw only when a month end added an entry (cheap at ~4 fps refresh)
        const hist = ind.hist || [];
        const sig = `${hist.length}:${hist.length ? hist[hist.length - 1][0] : ''}`;
        if (sig !== graphSig) {
          graphSig = sig;
          const cargos = type.produces && type.produces.length ? type.produces.slice(0, 2) : produces.slice(0, 2);
          const g = industryHistorySeries(hist, cargos, 24);
          drawChart(graphCanvas, { w: 300, h: 150, labels: g.labels, fmt: (v) => num(v), plain: true, series: g.series });
          graphLegend.replaceChildren(...g.series.map((s) => el('span', null, el('span', { style: { display: 'inline-block', width: '10px', height: '3px', background: s.color, marginRight: '4px', verticalAlign: 'middle', opacity: s.dashed ? 0.6 : 1 } }), s.name)));
        }
        const st = ind.stock || {};
        const items = Object.keys(st).filter((k) => st[k] > 0).map((c) => ({ c, n: st[c] }));
        listOrEmpty(stock, items, (r) => r.c,
          (r) => el('div.cargo-row', null, cargoChip(r.c), el('span.mono.num')),
          (row, r) => setText(row.lastChild, num(r.n)), 'Empty');

        // Workforce, Reserves & Storage Back-Pressure panel (shown only when workforce economy rules are active)
        const gState = app.game.state;
        const showStaff = industryStaffingEnabled(gState);
        const showDepl = industryDepletionEnabled(gState);
        const showCap = industryStorageCapEnabled(gState);
        if (showStaff || showDepl || showCap) {
          const blocks = [];
          if (showStaff) {
            const info = computeIndustryStaffing(gState, ind);
            if (info.required > 0) {
              const pct = Math.round(info.ratio * 100);
              const color = info.shutdown ? '#ef4444' : pct >= 80 ? '#22c55e' : '#f59e0b';
              const tag = info.shutdown ? 'SHUTDOWN (<25%)' : `${info.staffed}/${info.required} (${pct}%)`;
              blocks.push(`<div><div class="small muted">Workforce: <b>${tag}</b> (walk ${info.walkable}, transit ${info.commuters})</div>${gaugeBarSvg(info.ratio, 1, { width: 280, height: 10, color })}</div>`);
            }
          }
          if (showDepl) {
            const res = initIndustryReserves(ind, gState);
            if (res) {
              const frac = res.initial > 0 ? res.remaining / res.initial : 0;
              const richPct = Math.round(mineRichnessFactor(ind) * 100);
              const color = frac > 0.4 ? '#22c55e' : frac > 0.15 ? '#f59e0b' : '#ef4444';
              blocks.push(`<div><div class="small muted">Reserves: <b>${num(res.remaining)}</b> / ${num(res.initial)} (output ${richPct}%)</div>${gaugeBarSvg(frac, 1, { width: 280, height: 10, color })}</div>`);
            }
          }
          if (showCap) {
            const cap = industryOutputStorageCap(ind);
            if (Number.isFinite(cap) && produces.length) {
              const stored = (ind.outputStorage && ind.outputStorage[produces[0]]) || 0;
              const frac = cap > 0 ? Math.min(1, stored / cap) : 0;
              const color = ind.backpressured ? '#ef4444' : frac > 0.75 ? '#f59e0b' : '#38bdf8';
              const tag = ind.backpressured ? 'FULL — PRODUCTION STALLED' : `${num(stored)} / ${num(cap)}`;
              blocks.push(`<div><div class="small muted">Output storage: <b>${tag}</b></div>${gaugeBarSvg(frac, 1, { width: 280, height: 10, color })}</div>`);
            }
          }
          wfPanel.hidden = blocks.length === 0;
          if (blocks.length) wfPanel.innerHTML = blocks.join('');
        } else {
          wfPanel.hidden = true;
        }
      };
    },
  });
}
