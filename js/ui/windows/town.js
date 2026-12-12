/**
 * Town window: population, houses, passengers, growth; the company's local authority rating (T8) and the
 * authority actions (advertising, statue, fund buildings) with their costs.
 */
import { el } from '../dom.js';
import { num, money } from '../format.js';
import { kvGrid, heading } from './common.js';
import { drawChart } from './graphs.js';
import { monthName } from '../format.js';
import { openRename } from '../rename.js';
import { openConfirm } from '../modal.js';
import { actionList, ratingTitle, townRating } from '../../simulation/townAuthority.js';
import { isArctic, snowLineOf, isTropic, tropicZoneAt } from '../../simulation/climate.js';
import { MAX_TOWN_TEXT_LENGTH } from '../../simulation/cmdRename.js';
import { getSetting } from '../../simulation/settings.js';
import { publicServicesEnabled, townServiceScore } from '../../simulation/publicServices.js';
import * as techTreeSim from '../../simulation/techTree.js';
import { gaugeBarSvg, stackedBarSvg, bipolarBarSvg, svgNode, CHART_PALETTE } from '../svgCharts.js';

function attachCellDiagram(cell, svgHtml, role) {
  if (!cell) return;
  let box = cell._diagBox;
  if (!svgHtml) {
    if (box && box.parentNode === cell) cell.removeChild(box);
    cell._diagBox = null;
    cell._diagSig = '';
    return;
  }
  if (!box) {
    box = svgNode(svgHtml, 'ui-diagram-box');
    box.dataset.role = role;
    box.style.marginLeft = '6px';
    cell._diagBox = box;
    cell._diagSig = svgHtml;
  } else if (cell._diagSig !== svgHtml) {
    box.innerHTML = svgHtml;
    cell._diagSig = svgHtml;
  }
  if (box.parentNode !== cell) {
    cell.appendChild(box);
  }
}

function isManualTownEvolutionBlocked(state) {
  if (typeof techTreeSim.isTownAutoEvolutionBlocked === 'function') {
    return Boolean(techTreeSim.isTownAutoEvolutionBlocked(state));
  }
  if (!state || !(getSetting(state, 'manualTownEvolutionUntilInfoAge') ?? state.settings?.manualTownEvolutionUntilInfoAge)) {
    return false;
  }
  const age = typeof techTreeSim.getCurrentTechAge === 'function' ? techTreeSim.getCurrentTechAge(state) : null;
  return !age || (typeof age.index === 'number' ? age.index < 4 : true);
}

/**
 * Population-history series for the town graph (pure). `hist` is town.hist (monthly population, oldest first);
 * the last sample is the current month-end, so the labels count back from `date` ({year, month}).
 * @returns {{labels:string[], series:Array<{name:string,color:string,values:number[]}>}}
 */
export function townHistorySeries(hist, date, max = 240) {
  const rows = Array.isArray(hist) ? hist.slice(-max) : [];
  const end = date ? date.year * 12 + date.month : 0;
  const labels = rows.map((_, i) => {
    const m = end - (rows.length - 1 - i);
    return `${monthName(((m % 12) + 12) % 12).slice(0, 3)} ${String(Math.floor(m / 12)).slice(2)}`;
  });
  return { labels, series: [{ name: 'Population', color: '#60a5fa', values: rows.map((v) => Number(v) || 0) }] };
}

/**
 * @param {import('../app.js').App} app
 * @param {number} id town id
 */
export function openTown(app, id) {
  return app.wm.open('town:' + id, {
    title: 'Town',
    width: 280,
    build(body, win) {
      const state0 = app.game && app.game.state;
      const happyOn = Boolean(getSetting(state0, 'happinessGrowth'));
      const needsOn = Boolean(getSetting(state0, 'citizenNeeds'));
      const popOn = Boolean(getSetting(state0, 'populationDynamics'));
      const servicesOn = publicServicesEnabled(state0);
      const republicOn = Boolean(getSetting(state0, 'republicMode'));
      const labels = ['Population', 'Houses', 'Passengers last month', 'Passengers transported', 'Goods delivered'];
      if (happyOn) labels.push('Happiness');
      if (needsOn) labels.push('Needs');
      // R8 public services: average police/fire/health/education coverage of the town's buildings
      if (servicesOn) labels.push('Services');
      // R7 population dynamics (opt-in): cohort split, education level and last month's migration
      if (popOn) labels.push('Population split', 'Skilled', 'Migration');
      labels.push('Growth');
      if (!republicOn) labels.push('Local authority');
      const set = kvGrid(body, labels);
      const manualCtaRow = el('div.btn-row.town-manual-cta', {
        style: { gridColumn: '1 / -1', margin: '2px 0 4px', display: 'none', gap: '4px', flexWrap: 'wrap' },
      },
        el('button.btn.sm.primary', {
          type: 'button',
          text: 'Build Housing…',
          title: 'Open Residential Building Catalog and arm City Building tool',
          onclick: () => {
            app.open?.('buildingCatalog', { category: 'residential' });
            if (app.tool?.id !== 'cityBuilding') app.setTool?.('cityBuilding');
          },
        }),
        el('button.btn.sm', {
          type: 'button',
          text: 'Tech Tree…',
          title: 'Open Tech Tree & Research',
          onclick: () => app.open?.('supplyChain', 'research'),
        }),
      );
      manualCtaRow.hidden = true;
      const initialGrowthCell = set.cells && set.cells['Growth'];
      if (initialGrowthCell && initialGrowthCell.parentNode) {
        initialGrowthCell.parentNode.insertBefore(manualCtaRow, initialGrowthCell.nextSibling);
      } else {
        body.appendChild(manualCtaRow);
      }
      // F13: OTTD-style growth requirements (only in sub-tropic desert / sub-arctic snow-line towns)
      const needWrap = el('div');
      const needSet = kvGrid(needWrap, ['Food required to grow', 'Water required to grow']);
      needWrap.hidden = true;
      body.appendChild(needWrap);
      body.appendChild(el('div.btn-row', null, el('button.btn', { type: 'button', text: 'Center view', onclick: () => {
        const t = app.findTown(id);
        if (t) app.centerOn(t.x, t.y);
      } }), el('button.btn', { type: 'button', text: 'Rename…', onclick: () => openRename(app, 'town', id) })));
      body.appendChild(heading('Note'));
      const noteTa = el('textarea', { rows: '3', maxlength: String(MAX_TOWN_TEXT_LENGTH), style: 'width:100%;box-sizing:border-box;', 'aria-label': 'Town note' });
      const noteCount = el('div.muted.small', { text: '0 / ' + MAX_TOWN_TEXT_LENGTH });
      const noteSave = el('button.btn', { type: 'button', text: 'Save note', onclick: () => { app.exec(app.game.setTownText(id, noteTa.value), { quiet: true }); noteTa.value = (app.findTown(id) || {}).text || ''; noteCount.textContent = `${noteTa.value.length} / ${MAX_TOWN_TEXT_LENGTH}`; } });
      noteTa.addEventListener('input', () => { noteCount.textContent = `${noteTa.value.length} / ${MAX_TOWN_TEXT_LENGTH}`; });
      body.appendChild(noteTa);
      body.appendChild(noteCount);
      body.appendChild(noteSave);
      // scenario editor only (OpenLoco TownWindow: expand / delete buttons shown in editor/sandbox)
      const edit = el('div.btn-row', null,
        el('button.btn', { type: 'button', text: 'Expand town', onclick: () => {
          app.exec(app.game.expandTown(id), { quiet: true });
        } }),
        el('button.btn.danger', { type: 'button', text: 'Delete town', onclick: () => {
          const t = app.findTown(id);
          openConfirm({
            question: `Delete ${t ? t.name : 'this town'}? This cannot be undone.`,
            yesText: 'Delete',
            onYes: () => { if (app.exec(app.game.deleteTown(id), { quiet: true })) win.close(); },
          });
        } }));
      body.appendChild(edit);
      const auth = el('div.town-auth');
      auth.appendChild(el('div.town-auth-title', { text: 'Authority actions' }));
      const rows = el('div.town-auth-list');
      auth.appendChild(rows);
      body.appendChild(auth);
      // population graph (OpenLoco TownWindow population tab): redrawn only when a month end adds a sample
      const graphCanvas = el('canvas', { style: { maxWidth: '100%', margin: '4px 0' }, 'aria-label': 'Population history' });
      const graphNote = el('div.muted.small', { text: 'Population history (monthly, last 20 years).' });
      body.insertBefore(graphCanvas, auth);
      body.insertBefore(graphNote, graphCanvas);
      body.insertBefore(heading('History'), graphNote);
      let graphSig = '';
      let lastKey = '';
      return () => {
        const t = app.findTown(id);
        if (!t) { win.close(); return; }
        win.setTitle(t.name);
        if (document.activeElement !== noteTa && noteTa.value !== (t.text || '')) { noteTa.value = t.text || ''; noteCount.textContent = `${noteTa.value.length} / ${MAX_TOWN_TEXT_LENGTH}`; }
        edit.hidden = !app.game.state.editor;
        set['Population'](num(t.population));
        const hist = t.hist || [];
        const sig = `${hist.length}:${hist.length ? hist[hist.length - 1] : ''}`;
        if (sig !== graphSig) {
          graphSig = sig;
          const g = townHistorySeries(hist, app.game.state.date, 240);
          drawChart(graphCanvas, { w: 260, h: 130, labels: g.labels, labelEvery: Math.max(1, Math.ceil(g.labels.length / 4)), fmt: (v) => num(v), plain: true, series: g.series });
        }
        set['Houses'](num(t.houses ? t.houses.length : 0));
        set['Passengers last month'](num(t.passengersLastMonth));
        set['Passengers transported'](num(t.passengersTransported));
        set['Goods delivered'](num(t.goodsDelivered));
        const applyPctTone = (cell, val) => {
          if (!cell) return;
          const valid = typeof val === 'number' && Number.isFinite(val);
          cell.classList.toggle('st-good', valid && val >= 70);
          cell.classList.toggle('st-warn', valid && val >= 40 && val < 70);
          cell.classList.toggle('st-bad', valid && val < 40);
        };
        const happyGrowth = Boolean(getSetting(app.game.state, 'happinessGrowth'));
        if (happyGrowth && set['Happiness']) {
          const hasHappy = typeof t.happiness === 'number' && Number.isFinite(t.happiness);
          set['Happiness'](hasHappy ? `${Math.round(t.happiness)}%` : '—');
          const happyCell = set.cells && set.cells['Happiness'];
          applyPctTone(happyCell, hasHappy ? t.happiness : NaN);
          attachCellDiagram(
            happyCell,
            hasHappy
              ? gaugeBarSvg({
                  value: t.happiness,
                  max: 100,
                  width: 58,
                  height: 8,
                  warnAt: 0.69,
                  dangerAt: 0.39,
                  ariaLabel: `Happiness ${Math.round(t.happiness)}%`,
                })
              : '',
            'happiness-gauge',
          );
        }
        // citizenNeeds: last monthly food/goods satisfaction of THIS town's residents
        if (needsOn && set['Needs']) {
          const cn = app.game.state.citizenNeeds;
          const sat = cn && cn.byTown ? cn.byTown[String(t.id != null ? t.id : '')] : null;
          const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
          set['Needs'](sat ? `Food ${pct(sat.food)} · Goods ${pct(sat.goods)}` : '—');
          const needsCell = set.cells && set.cells['Needs'];
          let needsSvg = '';
          if (sat) {
            const parts = [];
            if (typeof sat.food === 'number' && Number.isFinite(sat.food)) {
              parts.push(gaugeBarSvg({
                value: sat.food * 100,
                max: 100,
                width: 34,
                height: 7,
                warnAt: 0.69,
                dangerAt: 0.39,
                ariaLabel: `Food needs ${Math.round(sat.food * 100)}%`,
              }));
            }
            if (typeof sat.goods === 'number' && Number.isFinite(sat.goods)) {
              parts.push(gaugeBarSvg({
                value: sat.goods * 100,
                max: 100,
                width: 34,
                height: 7,
                warnAt: 0.69,
                dangerAt: 0.39,
                ariaLabel: `Goods needs ${Math.round(sat.goods * 100)}%`,
              }));
            }
            needsSvg = parts.join(' ');
          }
          attachCellDiagram(needsCell, needsSvg, 'needs-gauge');
        }
        // R8 public services: mean coverage score of the consumer buildings near the town centre
        if (servicesOn && set['Services']) {
          const svcScore = townServiceScore(app.game.state, t);
          set['Services'](`${svcScore}%`);
          const svcCell = set.cells && set.cells['Services'];
          applyPctTone(svcCell, svcScore);
          attachCellDiagram(
            svcCell,
            gaugeBarSvg({
              value: svcScore,
              max: 100,
              width: 58,
              height: 8,
              warnAt: 0.69,
              dangerAt: 0.39,
              ariaLabel: `Services ${svcScore}%`,
            }),
            'services-gauge',
          );
        }
        // R7: cohort split / skilled share / migration recorded by population.js for this town
        if (popOn && set['Population split']) {
          const p = app.game.state.population;
          // population.js keys town records as 't<id>' (building records as 'b<id>')
          const rec = p && p.byTown ? p.byTown['t' + (t.id != null ? t.id : '')] : null;
          const splitCell = set.cells && set.cells['Population split'];
          const migCell = set.cells && set.cells['Migration'];
          if (rec) {
            set['Population split'](`Children ${num(rec.children)} · Workers ${num(rec.workers)} · Retired ${num(rec.retired)}`);
            attachCellDiagram(
              splitCell,
              stackedBarSvg({
                segments: [
                  { label: 'Children', value: Number(rec.children) || 0, color: CHART_PALETTE.info },
                  { label: 'Workers', value: Number(rec.workers) || 0, color: CHART_PALETTE.good },
                  { label: 'Retired', value: Number(rec.retired) || 0, color: CHART_PALETTE.purple },
                ],
                width: 72,
                height: 8,
                ariaLabel: 'Population cohort split',
              }),
              'population-split-bar',
            );
            const share = rec.workers > 0 ? Math.round((rec.skilled / rec.workers) * 100) : 0;
            set['Skilled'](`${share}%`);
            const mig = rec.migration || { in: 0, out: 0 };
            const migIn = Number(mig.in) || 0;
            const migOut = Number(mig.out) || 0;
            const netMig = migIn - migOut;
            set['Migration'](`+${num(migIn)} / -${num(migOut)}`);
            attachCellDiagram(
              migCell,
              bipolarBarSvg({
                value: netMig,
                maxAbs: Math.max(10, Math.abs(netMig), migIn, migOut),
                width: 64,
                height: 8,
                ariaLabel: `Net migration ${netMig >= 0 ? '+' : ''}${netMig}`,
              }),
              'migration-bipolar-bar',
            );
          } else {
            set['Population split']('—');
            set['Skilled']('—');
            set['Migration']('—');
            attachCellDiagram(splitCell, '', 'population-split-bar');
            attachCellDiagram(migCell, '', 'migration-bipolar-bar');
          }
        }
        const baseGrowth = t.passengersTransported > 0 || t.goodsDelivered > 0 ? 'Fast (served)' : 'Slow (no service)';
        const spd = typeof t.buildSpeed === 'number' ? t.buildSpeed : 1;
        const g = happyGrowth
          ? (spd === 0 ? 'Stalled (unhappy: build parks/clinics/schools)' : `${baseGrowth} · speed ${spd}`)
          : baseGrowth;
        // Manual town evolution until Age V: Information Age
        const manualUntilInfo = Boolean(
          getSetting(app.game.state, 'manualTownEvolutionUntilInfoAge') ??
            app.game.state?.settings?.manualTownEvolutionUntilInfoAge,
        );
        const autoEvoBlocked = isManualTownEvolutionBlocked(app.game.state);
        const noGrowth = getSetting(app.game.state, 'republicMode') === true || getSetting(app.game.state, 'townGrowthRate') === 'none';
        const nationMode = Boolean(app.game.state?.settings?.nationMode || app.game.state?.nation?.enabled);
        const unlockEraLabel = nationMode ? 'Era VI: Information Age' : 'Age V: Information Age';
        const manualRangeLabel = nationMode ? 'Eras I–V' : 'Ages I–IV';
        const growthCell = set.cells && set.cells['Growth'];
        if (noGrowth) {
          // Republic mode / townGrowthRate 'none': towns never grow on their own; the player builds all housing
          set['Growth']('None (build housing yourself)');
          if (growthCell) growthCell.title = '';
        } else if (autoEvoBlocked) {
          set['Growth'](`Manual (place buildings until ${unlockEraLabel})`);
          if (growthCell) {
            growthCell.title = `All town buildings are player-placed in ${manualRangeLabel} until ${unlockEraLabel} unlocks automatic town evolution.`;
          }
        } else if (manualUntilInfo) {
          set['Growth'](`${g} (Auto-evolution active)`);
          if (growthCell) {
            growthCell.title = `${unlockEraLabel} reached — automatic town evolution is active.`;
          }
        } else {
          set['Growth'](g);
          if (growthCell) growthCell.title = '';
        }
        const showManualCta = autoEvoBlocked || noGrowth;
        manualCtaRow.hidden = !showManualCta;
        manualCtaRow.style.display = showManualCta ? 'flex' : 'none';
        const need = growthNeeds(app.game.state, t);
        needWrap.hidden = !need;
        if (need) {
          needSet['Food required to grow'](`delivered ${num(t.foodLastMonth || 0)} last month`);
          needSet['Water required to grow'](need.water ? `delivered ${num(t.waterLastMonth || 0)} last month` : 'not required here');
        }
        const setAuthRowHidden = (hidden) => {
          const cell = set.cells && set.cells['Local authority'];
          if (!cell) return;
          cell.hidden = hidden;
          const kids = cell.parentNode && cell.parentNode.children;
          if (!kids) return;
          const idx = Array.prototype.indexOf.call(kids, cell);
          if (idx > 0 && kids[idx - 1]) kids[idx - 1].hidden = hidden;
        };
        const republic = Boolean(getSetting(app.game.state, 'republicMode'));
        auth.hidden = republic;
        setAuthRowHidden(republic);
        if (republic) {
          if (lastKey !== '') { rows.replaceChildren(); lastKey = ''; }
        } else {
          const r = townRating(t);
          if (set['Local authority']) {
            set['Local authority'](`${ratingTitle(r)} (${r})`);
            const normRating = Math.max(0, Math.min(100, ((r + 1000) / 2000) * 100));
            attachCellDiagram(
              set.cells && set.cells['Local authority'],
              gaugeBarSvg({
                value: normRating,
                max: 100,
                width: 58,
                height: 8,
                warnAt: 0.65,
                dangerAt: 0.49,
                markerAt: 50,
                ariaLabel: `Local authority rating ${r}`,
              }),
              'authority-gauge',
            );
          }
          const list = actionList(app.game.state, t);
          // rebuild the action buttons only when the state they show changes (cheap per-tick refresh)
          const key = list.map((a) => `${a.id}:${a.enabled}:${a.cost}:${a.detail}`).join('|');
          if (key !== lastKey) {
            lastKey = key;
            rows.replaceChildren(...list.map((a) => el('div.town-auth-row', null,
              el('button.btn', { type: 'button', text: `${a.label} · ${money(a.cost)}`, disabled: !a.enabled, onclick: () => {
                app.exec(app.game.townAction(id, a.id), { quiet: true });
                lastKey = '';
              } }),
              el('div.town-auth-detail', { text: a.detail }))));
          }
        }
      };
    },
  });
}

/**
 * OTTD town growth requirements for a town (F13). Sub-tropic desert towns need FOOD and WATER; sub-arctic towns whose
 * centre is at or above the snow line need FOOD. Null for every other town (temperate towns unchanged).
 * @returns {{food:boolean, water:boolean}|null}
 */
export function growthNeeds(state, t) {
  if (!state || !t || !state.map) return null;
  if (isTropic(state) && tropicZoneAt(state.map, t.x, t.y) === 1) return { food: true, water: true };
  if (isArctic(state)) {
    const tile = state.map.tiles[t.y * state.map.width + t.x];
    if (tile && tile.height >= snowLineOf(state)) return { food: true, water: false };
  }
  return null;
}
