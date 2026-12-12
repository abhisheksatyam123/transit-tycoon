/**
 * Floating Live City HUD Strip (UI-only; never mutates simulation state).
 * Shows real-time Time & Weather, Citizen Happiness %, Active Research,
 * Supply Chain status, Worker Threads, and Nation Mode KPI pills at a glance.
 */
import { el, setText } from './dom.js';
import { toggleDayNight } from '../renderer/layers/atmosphere.js';
import { TICKS_PER_DAY } from '../simulation/constants.js';
import { rciLabel } from '../simulation/cityDemand.js';
import { getSetting } from '../simulation/settings.js';
import {
  isNationMode,
  getCurrentNationEra,
  computeDailyNationRp,
} from '../simulation/nationProgress.js';
import { NATION_TECH_BY_ID } from '../config/nationEras.js';
import { formatHistoryYear, historyEraForYear } from '../config/history10k.js';
import { isTechDrivenAges, getCurrentTechAge } from '../simulation/techTree.js';
import { localCompanyId } from './localCompany.js';
import { gaugeBarSvg, radialGaugeSvg, CHART_PALETTE, escSvg } from './svgCharts.js';

const CLOCK_SVG_NS = 'http://www.w3.org/2000/svg';

/** Monochrome 16x16 inline SVG paths (1.6px round-cap stroke, currentColor) for clock & weather pill. */
const CLOCK_SVG_PATHS = {
  dawn: '<path d="M2 12h12M4.5 12a3.5 3.5 0 0 1 7 0M8 3.2v2.4M4 6.5l1.2 1.2M12 6.5l-1.2 1.2"/>',
  day: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/>',
  dusk: '<path d="M2 11.5h12M4.5 11.5a3.5 3.5 0 0 1 7 0M3 13.8h10M8 4.2v1.8M4.3 6.8l1 1M11.7 6.8l-1 1"/>',
  night: '<path d="M12.6 9.8A5.2 5.2 0 0 1 6.2 3.4a5.3 5.3 0 1 0 6.4 6.4z"/>',
  clear: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/>',
  cloudy: '<path d="M4.6 12.5h7a2.6 2.6 0 0 0 .3-5.2A3.6 3.6 0 0 0 5 6.3a2.8 2.8 0 0 0-.4 6.2z"/>',
  rain: '<path d="M4.2 10h7.4a2.3 2.3 0 0 0 .2-4.6A3.2 3.2 0 0 0 5.6 4.6 2.5 2.5 0 0 0 4.2 10zM5.5 12.2l-.7 1.8M8.5 12.2l-.7 1.8M11.5 12.2l-.7 1.8"/>',
  snow: '<path d="M8 2v12M2.8 5l10.4 6M13.2 5L2.8 11M6.6 3.4L8 4.6l1.4-1.2M6.6 12.6L8 11.4l1.4 1.2"/>',
  fog: '<path d="M2.5 5.5h11M4 8.5h9.5M2.5 11.5h8.5"/>',
};

const CLOCK_TEXT_FALLBACK = {
  dawn: 'DAWN',
  day: 'DAY',
  dusk: 'DUSK',
  night: 'NIGHT',
  clear: 'CLR',
  cloudy: 'CLD',
  rain: 'RAIN',
  snow: 'SNOW',
  fog: 'FOG',
};

function clearChildren(node) {
  if (!node) return;
  if (typeof node.replaceChildren === 'function') {
    node.replaceChildren();
  } else if (Array.isArray(node.children) && typeof node.removeChild === 'function') {
    while (node.children.length > 0) node.removeChild(node.children[node.children.length - 1]);
  }
  node.textContent = '';
}

function setDataAttr(node, key, value) {
  if (!node) return;
  const attrName = `data-${key}`;
  if (typeof node.setAttribute === 'function') node.setAttribute(attrName, String(value));
  if (node.dataset && typeof node.dataset === 'object') node.dataset[key] = String(value);
}

function renderClockIcon(wrap, kind) {
  clearChildren(wrap);
  const key = CLOCK_SVG_PATHS[kind] ? kind : 'day';
  if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
    const svg = document.createElementNS(CLOCK_SVG_NS, 'svg');
    if (typeof svg.setAttribute === 'function') {
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('width', '16');
      svg.setAttribute('height', '16');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
    }
    svg.innerHTML = CLOCK_SVG_PATHS[key];
    if (typeof wrap.appendChild === 'function') wrap.appendChild(svg);
    else if (typeof wrap.append === 'function') wrap.append(svg);
    return;
  }
  wrap.textContent = CLOCK_TEXT_FALLBACK[key] || 'DAY';
}

const VERMILION_BROWNOUT = '#d94826';

const HISTORY_ERA_SHORT = {
  neolithic_wilderness: 'Neolithic',
  bronze_iron_age: 'Bronze & Iron',
  industrial_revolution: 'Industrial',
  modern_logistics: 'Modern',
  silicon_robotics: 'Silicon & Robotics',
  singularity_epoch: 'Singularity',
};

/**
 * Pure 3-bar R/C/I demand SVG meter (Residential green, Commercial blue, Industrial amber)
 * rising/falling around a central zero baseline.
 * @param {number} r Residential demand (-100..+100)
 * @param {number} c Commercial demand (-100..+100)
 * @param {number} i Industrial demand (-100..+100)
 * @param {{ width?: number, height?: number, maxAbs?: number, ariaLabel?: string }} [opts]
 * @returns {string}
 */
export function rciMeterSvg(r = 0, c = 0, i = 0, { width = 24, height = 16, maxAbs = 100, ariaLabel = '' } = {}) {
  const safeMax = maxAbs > 0 ? maxAbs : 100;
  const mid = height / 2;
  const maxBarH = Math.max(2, mid - 1.5);
  const vals = [
    { key: 'R', val: Number(r) || 0, color: CHART_PALETTE.good, x: 2.5 },
    { key: 'C', val: Number(c) || 0, color: CHART_PALETTE.info, x: 9.75 },
    { key: 'I', val: Number(i) || 0, color: CHART_PALETTE.warn, x: 17 },
  ];
  const bw = 4.5;
  let bars = `<line x1="1" y1="${mid.toFixed(1)}" x2="${(width - 1).toFixed(1)}" y2="${mid.toFixed(1)}" stroke="${CHART_PALETTE.border}" stroke-width="1"/>`;
  for (const item of vals) {
    const clamped = Math.max(-safeMax, Math.min(safeMax, item.val));
    const frac = Math.abs(clamped) / safeMax;
    if (frac > 0.001) {
      const h = Math.max(1.4, frac * maxBarH);
      const y = clamped >= 0 ? mid - h : mid;
      bars += `<rect data-rci="${item.key}" x="${item.x.toFixed(2)}" y="${y.toFixed(2)}" width="${bw}" height="${h.toFixed(2)}" rx="1" fill="${item.color}"/>`;
    } else {
      bars += `<rect data-rci="${item.key}" x="${item.x.toFixed(2)}" y="${(mid - 0.6).toFixed(2)}" width="${bw}" height="1.2" rx="0.5" fill="${item.color}" opacity="0.45"/>`;
    }
  }
  const labelAttr = ariaLabel ? ` role="img" aria-label="${escSvg(ariaLabel)}"` : ' aria-hidden="true"';
  return `<svg class="ui-svg-rci" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"${labelAttr} xmlns="http://www.w3.org/2000/svg">`
    + `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="2.5" fill="${CHART_PALETTE.bg}" stroke="${CHART_PALETTE.border}" stroke-width="0.75"/>`
    + bars + `</svg>`;
}

/**
 * Crisp inline SVG lightning bolt icon for the Nation Power Grid HUD pill.
 * @param {string} [color='currentColor']
 * @returns {string}
 */
export function powerBoltIconSvg(color = 'currentColor') {
  return `<svg class="ui-svg-bolt" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="${escSvg(color)}" xmlns="http://www.w3.org/2000/svg">`
    + `<path d="M9.4 1.2L3.2 9.1h4.1L6.6 14.8l6.2-7.9H8.7l.7-5.7z"/>`
    + `</svg>`;
}

function formatClock(hour) {
  const h24 = ((Math.floor(hour || 8) % 24) + 24) % 24;
  const mins = Math.floor(((hour || 0) - Math.floor(hour || 0)) * 60);
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${ampm}`;
}

function setTone(node, tone) {
  node.classList.remove('tone-good', 'tone-info', 'tone-warn', 'tone-bad');
  if (tone) node.classList.add(`tone-${tone}`);
}

/**
 * Mount the floating Live City HUD strip inside `#viewport` (or `hostEl`).
 * @param {any} app
 * @param {HTMLElement|null} [hostEl]
 * @returns {{el:HTMLElement, update:()=>void, destroy:()=>void}}
 */
/** Remaining ticks as player-facing days ("3 days", "1 day", "<1 day"). */
function daysLeft(ticks) {
  const d = Math.ceil(ticks / TICKS_PER_DAY);
  return ticks <= 0 ? '0 days' : d <= 1 ? (ticks < TICKS_PER_DAY ? '<1 day' : '1 day') : `${d} days`;
}

/** Collect active Republic Mode citizenNeeds utility/needs penalties for the Happiness pill. */
function activeRepublicNeedsPenalties(state) {
  if (!state || getSetting(state, 'republicMode') !== true) return [];
  const cn = state.citizenNeeds;
  if (!cn || typeof cn !== 'object') return [];
  const out = [];
  if (Number(cn.winterColdPenalty) > 0) out.push(`Cold -${Math.round(cn.winterColdPenalty)}`);
  if (Number(cn.blackoutPenalty) > 0) out.push(`Blackout -${Math.round(cn.blackoutPenalty)}`);
  if (Number(cn.waterShortagePenalty) > 0) out.push(`Water -${Math.round(cn.waterShortagePenalty)}`);
  if (Number(cn.sewagePenalty) > 0) out.push(`Sewage -${Math.round(cn.sewagePenalty)}`);
  if (Number(cn.wastePenalty) > 0) out.push(`Waste -${Math.round(cn.wastePenalty)}`);
  return out;
}

/** Set a tooltip on a real or mock element. */
function setTitle(node, text) {
  node.title = text;
  if (typeof node.setAttribute === 'function') node.setAttribute('title', text);
}

export function createCityHud(app, hostEl = null) {
  const root = el('div', { id: 'city-hud', role: 'region', 'aria-label': 'Live city telemetry' });

  const makePill = (title, onclick, extraClass = '') => {
    const dot = el('span.pill-dot');
    const lbl = el('span.mono', { text: '—' });
    const sel = extraClass ? `button.city-pill.${extraClass}` : 'button.city-pill';
    const btn = el(sel, { type: 'button', title, onclick }, dot, lbl);
    return { btn, lbl, dot };
  };

  // `app.open` opens a named window; older call sites used `app.openWindow`, which App never had
  const openWin = (name, arg) => {
    if (typeof app?.open === 'function') app.open(name, arg);
    else if (typeof app?.openWindow === 'function') app.openWindow(name, arg);
  };
  const clockIcon = el('span.pill-icon', { 'aria-hidden': 'true' });
  const clockLbl = el('span.mono', { text: '—' });
  const clockBtn = el('button.city-pill.city-pill-clock', {
    type: 'button',
    title: 'Time of day & weather (click to toggle Day/Night lighting)',
    onclick: () => {
      if (app?.renderer) {
        const on = toggleDayNight(app.renderer);
        app.toast?.(`Day/Night cycle: ${on ? 'ON' : 'OFF'}`, 'info');
      }
    },
  }, clockIcon, clockLbl);
  const pClock = { btn: clockBtn, lbl: clockLbl, icon: clockIcon };
  let lastClockIconKey = '';
  const pHappy = makePill('Citizen Happiness (click to build clinics, schools and parks)', () => {
    const st = app?.game?.state;
    if (isNationMode(st)) {
      openWin('nationHub', 'economy');
    } else if (activeRepublicNeedsPenalties(st).length > 0) {
      openWin('issues');
    } else {
      openWin('construction', { tab: 'city', bldgCat: 'civic' });
    }
  }, 'city-pill-happy');
  pHappy.gauge = el('span.pill-gauge.happy-gauge', { 'aria-hidden': 'true' });
  pHappy.btn.append(pHappy.gauge);
  let lastHappyGaugeKey = '';

  const pResearch = makePill('Active Research & Education (click to open Tech Tree)', () => {
    openWin('supplyChain', 'research');
  }, 'city-pill-research');
  pResearch.gauge = el('span.pill-gauge.research-gauge', { 'aria-hidden': 'true', style: { display: 'none' } });
  pResearch.btn.append(pResearch.gauge);
  let lastResearchGaugeKey = '';

  const pSupply = makePill('Supply Chain Status (click to open Supply & Tech)', () => {
    openWin('supplyChain');
  }, 'city-pill-supply');
  const pDemand = makePill('R/C/I demand (click to paint zones)', () => {
    openWin('construction', { tab: 'city' });
  }, 'city-pill-demand');
  pDemand.meter = el('span.pill-meter.rci-meter', { 'aria-hidden': 'true' });
  pDemand.btn.append(pDemand.meter);
  let lastRciKey = '';

  const pWorkers = makePill('Parallel Worker Threads (click to open Workers)', () => {
    openWin('simWorkers');
  }, 'city-pill-workers');
  const pNationEra = makePill('Nation Era & Research Points (click to open Nation Hub)', () => {
    openWin('nationHub', 'eras');
  }, 'city-pill-nation-era');

  const powerBoltIcon = el('span.pill-icon.power-bolt-icon', { 'aria-hidden': 'true', html: powerBoltIconSvg() });
  const powerLbl = el('span.mono', { text: '—' });
  const powerGauge = el('span.pill-gauge.power-gauge', { 'aria-hidden': 'true' });
  const powerBtn = el('button.city-pill.city-pill-nation-power', {
    type: 'button',
    title: 'Nation Power Grid (click to open Nation Hub)',
    onclick: () => openWin('nationHub', 'economy'),
  }, powerBoltIcon, powerLbl, powerGauge);
  const pNationPower = { btn: powerBtn, lbl: powerLbl, icon: powerBoltIcon, gauge: powerGauge };
  let lastPowerGaugeKey = '';
  const pEvent = makePill('Active City Event', () => {
    const ev = app?.game?.getActiveCityEvent?.();
    if (ev) {
      const rem = Math.max(0, (ev.endTick || 0) - (app.game.state?.tick || 0));
      app.toast?.(`${ev.icon} ${ev.name}: ${ev.description} (${daysLeft(rem)} left)`, 'info');
    }
  }, 'city-pill-event');
  pEvent.btn.style.display = 'none';
  let eventMounted = false;
  let nationMounted = false;

  // 10,000-Year History & Singularity compact live badge strip (mounted only when active)
  const historyYearLbl = el('span.mono', { text: '8000 BCE · Neolithic' });
  const historyFoodLbl = el('span.mono', { text: 'Food 100%' });
  const historyYearPill = el('span.city-pill.city-pill-history-year', {
    title: 'Historical year & epoch',
  }, el('span.pill-dot'), historyYearLbl);
  const historyFoodPill = el('span.city-pill.city-pill-history-food', {
    title: 'Monthly agriculture food ratio & cultivated farmland',
  }, el('span.pill-dot'), historyFoodLbl);
  const historyTechBtn = el('button.city-pill.city-pill-history-tech', {
    type: 'button',
    title: 'Open 10,000-Year History, Wilderness & Tech window',
    onclick: () => openWin('history10k'),
  }, el('span.pill-dot'), el('span.mono', { text: 'History & Tech' }));
  const singularityBtn = el('button.city-pill.city-pill-singularity', {
    type: 'button',
    title: 'Open The Singularity Core Endgame window',
    onclick: () => openWin('singularity'),
  }, el('span.pill-dot'), el('span.mono', { text: 'Singularity' }));
  const historyStrip = el(
    'div.city-hud-history10k',
    { 'data-hud-strip': 'history10k' },
    historyYearPill,
    historyFoodPill,
    historyTechBtn,
    singularityBtn,
  );
  let historyMounted = false;

  root.append(pClock.btn, pHappy.btn, pDemand.btn, pResearch.btn, pSupply.btn, pWorkers.btn);
  const host = hostEl || (typeof document !== 'undefined' ? document.getElementById('viewport') : null);
  if (host) host.append(root);

  function update() {
    const g = app && app.game;
    if (!g || !g.state) return;

    const nationActive = isNationMode(g.state);

    // 1. Time & Weather
    const tod = typeof g.getTimeOfDay === 'function' ? g.getTimeOfDay() : { hour: 8, phase: 'day' };
    const wx = typeof g.getWeatherState === 'function' ? g.getWeatherState() : { kind: 'clear' };
    const phase = tod && tod.phase ? tod.phase : 'day';
    const wxKind = wx && wx.kind ? wx.kind : 'clear';
    const iconKey = wxKind !== 'clear' ? (CLOCK_SVG_PATHS[wxKind] ? wxKind : 'clear') : (CLOCK_SVG_PATHS[phase] ? phase : 'day');
    if (iconKey !== lastClockIconKey) {
      renderClockIcon(pClock.icon, iconKey);
      lastClockIconKey = iconKey;
    }
    setDataAttr(pClock.btn, 'phase', phase);
    setDataAttr(pClock.btn, 'weather', wxKind);
    setDataAttr(pClock.icon, 'phase', phase);
    setDataAttr(pClock.icon, 'weather', wxKind);
    setText(pClock.lbl, `${formatClock(tod.hour)} · ${wxKind}`);
    setTone(pClock.btn, phase === 'night' ? 'info' : wxKind === 'rain' || wxKind === 'snow' ? 'warn' : 'info');

    // 2. Citizen / Nation Happiness
    const setHappyGauge = (pct) => {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      const key = String(clamped);
      if (key !== lastHappyGaugeKey) {
        pHappy.gauge.innerHTML = radialGaugeSvg({ frac: clamped / 100, size: 16, strokeWidth: 2.2 });
        lastHappyGaugeKey = key;
      }
    };
    if (nationActive) {
      const np = g.state.nationPop && typeof g.state.nationPop === 'object' ? g.state.nationPop : null;
      const happy = np && typeof np.happiness === 'number' && Number.isFinite(np.happiness)
        ? Math.round(np.happiness)
        : 50;
      const popTotal = np && typeof np.total === 'number' && Number.isFinite(np.total)
        ? Math.round(np.total)
        : 0;
      setText(pHappy.lbl, popTotal > 0 ? `Happy ${happy}% · Pop ${popTotal}` : `Happy ${happy}%`);
      setHappyGauge(happy);
      setTone(pHappy.btn, happy >= 75 ? 'good' : happy >= 55 ? 'info' : happy >= 40 ? 'warn' : 'bad');
      setTitle(
        pHappy.btn,
        `Nation Happiness ${happy}%${popTotal > 0 ? ` (${popTotal} citizens)` : ''}. Improve housing, food, and civic services in Nation Mode. Click to open Nation Command Hub.`,
      );
    } else if (typeof g.computeCityHappiness === 'function') {
      const h = g.computeCityHappiness();
      setText(pHappy.lbl, `Happy ${h.overall}% · ${h.rating}`);
      setHappyGauge(h.overall);
      setTone(pHappy.btn, h.overall >= 75 ? 'good' : h.overall >= 55 ? 'info' : h.overall >= 40 ? 'warn' : 'bad');
      // explain what the number is made of and how to raise it (the tooltip is the only in-place help)
      const parts = ['health', 'education', 'recreation', 'environment', 'traffic']
        .filter((k) => typeof h[k] === 'number').map((k) => `${k} ${h[k]}`).join(', ');
      const growth = g.state.settings && g.state.settings.happinessGrowth ? ' Towns at 40+ grow faster; below 10 they stop building.' : '';
      const taxes = g.state.settings && g.state.settings.cityTaxes && h.taxes
        ? ` Taxes ${h.taxes > 0 ? '+' : ''}${h.taxes} (Finances: City tax).` : '';
      const repPenalties = activeRepublicNeedsPenalties(g.state);
      const repDrivers = repPenalties.length > 0 ? ` Republic penalties: ${repPenalties.join(', ')}.` : '';
      const clickHint = repPenalties.length > 0
        ? ' Click to inspect active Issues.'
        : ' Click to build services (Construction Hub > Civic).';
      setTitle(pHappy.btn, `Citizen happiness${parts ? ` (${parts})` : ''}. Raise it with clinics, schools and parks near houses, clean air and free-flowing roads.${taxes}${growth}${repDrivers}${clickHint}`);
    }

    // Nation Mode KPI pills (Era & RP, Power Grid MW + %)
    if (nationActive) {
      if (!nationMounted) {
        root.append(pNationEra.btn, pNationPower.btn);
        nationMounted = true;
      }

      const era = getCurrentNationEra(g.state);
      const eraName = era && era.name ? era.name : 'Stone Age';
      const nation = g.state.nation && typeof g.state.nation === 'object' ? g.state.nation : {};
      const rp = Math.floor(typeof nation.rp === 'number' && Number.isFinite(nation.rp) ? nation.rp : 0);
      const dailyRp = Math.round(computeDailyNationRp(g.state));
      const activeTech = nation.activeTechId ? NATION_TECH_BY_ID[nation.activeTechId] : null;
      if (activeTech) {
        const cost = Math.max(1, Number(activeTech.rpCost ?? activeTech.cost) || 1);
        const pct = Math.min(100, Math.round((rp / cost) * 100));
        setText(pNationEra.lbl, `${eraName} · ${activeTech.name} ${pct}%`);
        setTone(pNationEra.btn, 'info');
        setTitle(
          pNationEra.btn,
          `${eraName}: researching ${activeTech.name} (${rp}/${cost} RP, +${dailyRp}/d). Click to open Nation Command Hub.`,
        );
      } else {
        setText(pNationEra.lbl, `${eraName} · ${rp} RP (+${dailyRp}/d)`);
        setTone(pNationEra.btn, 'good');
        setTitle(
          pNationEra.btn,
          `${eraName}: ${rp} Research Points (+${dailyRp}/day). Click to open Nation Command Hub.`,
        );
      }

      const rawPower = g.state.nationPower && typeof g.state.nationPower === 'object' ? g.state.nationPower : null;
      const genMW = rawPower && Number.isFinite(rawPower.generatedMW) ? Math.round(rawPower.generatedMW * 10) / 10 : 0;
      const demMW = rawPower && Number.isFinite(rawPower.demandMW) ? Math.round(rawPower.demandMW * 10) / 10 : 0;
      const ratio = rawPower && Number.isFinite(rawPower.ratio)
        ? rawPower.ratio
        : (demMW > 0 ? Math.min(1, genMW / demMW) : 1);
      const pct = Math.round(ratio * 100);
      const isBrownout = demMW > 0 && ratio < 1;

      setText(
        pNationPower.lbl,
        isBrownout ? `${genMW}/${demMW} MW (${pct}%) BROWNOUT` : `${genMW}/${demMW} MW (${pct}%)`,
      );
      const pKey = `${pct}:${isBrownout ? 1 : 0}`;
      if (pKey !== lastPowerGaugeKey) {
        pNationPower.gauge.innerHTML = gaugeBarSvg({
          value: pct,
          max: 100,
          width: 32,
          height: 6,
          color: isBrownout ? VERMILION_BROWNOUT : CHART_PALETTE.good,
        });
        lastPowerGaugeKey = pKey;
      }
      setTone(pNationPower.btn, isBrownout ? 'bad' : (genMW > 0 || demMW > 0 ? 'good' : 'info'));
      pNationPower.btn.style.borderColor = isBrownout ? VERMILION_BROWNOUT : '';
      pNationPower.btn.style.color = isBrownout ? VERMILION_BROWNOUT : '';
      setTitle(
        pNationPower.btn,
        isBrownout
          ? `Power Grid BROWNOUT: ${genMW} MW generated vs ${demMW} MW demand (${pct}%). Build more power plants! Click to open Nation Command Hub.`
          : `Power Grid: ${genMW} MW generated / ${demMW} MW demand (${pct}%). Click to open Nation Command Hub.`,
      );
    } else if (nationMounted) {
      root.removeChild(pNationEra.btn);
      root.removeChild(pNationPower.btn);
      nationMounted = false;
    }

    // R&D and Supply only run once the player has placed a city building (Game.step): hide them until then
    // (When techDrivenAges is enabled, always show the R&D pill so the player sees their current Age.)
    const cityLayer = !nationActive && Array.isArray(g.state.cityBuildings) && g.state.cityBuildings.length > 0;
    const techAgesOn = !nationActive && isTechDrivenAges(g.state);
    pResearch.btn.style.display = (cityLayer || techAgesOn) ? '' : 'none';
    pSupply.btn.style.display = cityLayer ? '' : 'none';

    // R/C/I demand (opt-in rciDemand): shown once the player has zones or city buildings (hidden in republicMode)
    const republic = getSetting(g.state, 'republicMode') === true;
    const demandOn = !nationActive && !republic && !!(g.state.settings && g.state.settings.rciDemand) && (g.state.hasZones || cityLayer);
    pDemand.btn.style.display = demandOn ? '' : 'none';
    if (demandOn && typeof g.getRciDemand === 'function') {
      const d = g.getRciDemand();
      setText(pDemand.lbl, rciLabel(d));
      const rciKey = `${d.R}:${d.C}:${d.I}`;
      if (rciKey !== lastRciKey) {
        pDemand.meter.innerHTML = rciMeterSvg(d.R, d.C, d.I);
        lastRciKey = rciKey;
      }
      const best = Math.max(d.R, d.C, d.I);
      setTone(pDemand.btn, best > 0 ? 'good' : 'warn');
      setTitle(pDemand.btn, `Zone demand: residential ${d.R}, commercial ${d.C}, industrial ${d.I}. Zones develop only while their demand is positive. ${d.residents} residents, ${d.jobsC + d.jobsI + d.jobsOther} jobs. Jobs attract residents; residents want shops and jobs; low taxes and happy towns raise all demand. Click to paint zones.`);
    }

    // 3. Research & Tech Tree
    const setResearchGauge = (pct, paused) => {
      if (pct == null) {
        if (lastResearchGaugeKey !== '') {
          pResearch.gauge.innerHTML = '';
          lastResearchGaugeKey = '';
        }
        pResearch.gauge.style.display = 'none';
        return;
      }
      pResearch.gauge.style.display = '';
      const key = `${pct}:${paused ? 1 : 0}`;
      if (key !== lastResearchGaugeKey) {
        pResearch.gauge.innerHTML = gaugeBarSvg({
          value: pct,
          max: 100,
          width: 32,
          height: 6,
          color: paused ? CHART_PALETTE.warn : CHART_PALETTE.info,
        });
        lastResearchGaugeKey = key;
      }
    };
    if (!nationActive && (typeof g.getResearchSnapshot === 'function' || techAgesOn)) {
      const cid = localCompanyId(app);
      const rs = typeof g.getResearchSnapshot === 'function' ? g.getResearchSnapshot(cid) : null;
      const active = rs && rs.activeTechId && rs.techs ? rs.techs.find((t) => t.id === rs.activeTechId) : null;
      const hasAvailable = !!(rs && Array.isArray(rs.techs) && rs.techs.some((t) => t.status === 'available'));
      const pauseReason = typeof rs?.pauseReason === 'string' && rs.pauseReason.trim() ? rs.pauseReason.trim() : null;
      const pauseTip = pauseReason ? ` | Paused: ${pauseReason}` : '';
      const dailyRp = Number(rs?.dailyRp || 0);
      const etaDays = active && dailyRp > 0
        ? Math.max(1, Math.ceil(Math.max(0, (Number(active.cost) || 0) - Number(rs?.points || 0)) / dailyRp))
        : null;
      const etaSuffix = etaDays != null && !pauseReason ? ` · ~${etaDays}d` : '';
      if (techAgesOn) {
        const age = (rs && rs.age) || getCurrentTechAge(g.state, cid);
        const ageRoman = age && age.roman ? age.roman : 'I';
        const ageLabel = age ? `Age ${ageRoman} · ${age.shortName || age.name}` : 'Age I';
        const isAge6 = !!(age && (age.index === 5 || age.roman === 'VI' || age.id === 'ai_robotics_age'));
        const ageColor = age && age.color ? age.color : (isAge6 ? '#06b6d4' : '');
        pResearch.btn.classList.toggle('is-age6', isAge6);
        pResearch.dot.style.background = ageColor;
        pResearch.btn.style.borderColor = ageColor;
        if (active) {
          const pct = Math.min(100, Math.round(((rs.points || 0) / Math.max(1, active.cost)) * 100));
          setText(pResearch.lbl, pauseReason ? `${ageLabel} · ${active.name} ${pct}% (Paused)` : `${ageLabel} · ${active.name} ${pct}%${etaSuffix}`);
          setResearchGauge(pct, !!pauseReason);
          setTone(pResearch.btn, pauseReason ? 'warn' : 'info');
          setTitle(
            pResearch.btn,
            `${ageLabel}${age?.desc ? ` — ${age.desc}` : ''} | Researching ${active.name} (${Math.floor(rs.points || 0)}/${active.cost} RP, +${rs.dailyRp || 0}/d${etaSuffix})${pauseTip}. Click to open Tech Tree.`,
          );
        } else if (hasAvailable) {
          const pts = Math.floor(rs?.points || 0);
          const rate = rs?.dailyRp || 0;
          setText(pResearch.lbl, `Age ${ageRoman} · Pick Research!`);
          setResearchGauge(null, false);
          setTone(pResearch.btn, 'warn');
          setTitle(
            pResearch.btn,
            `${ageLabel}${age?.desc ? ` — ${age.desc}` : ''} | ${pts} RP (+${rate}/day) — pick a technology to research!${pauseTip} Click to open Tech Tree.`,
          );
        } else {
          const pts = Math.floor(rs?.points || 0);
          const rate = rs?.dailyRp || 0;
          setText(pResearch.lbl, `${ageLabel} · ${pts} RP (+${rate}/d)`);
          setResearchGauge(null, false);
          setTone(pResearch.btn, pauseReason ? 'warn' : ((rs?.unlocked?.length || 0) > 0 ? 'good' : 'info'));
          setTitle(
            pResearch.btn,
            `${ageLabel}${age?.desc ? ` — ${age.desc}` : ''} | ${pts} RP (+${rate}/day)${pauseTip}. Click to open Tech Tree.`,
          );
        }
      } else if (rs) {
        const age = rs.age || getCurrentTechAge(g.state, cid);
        const isAge6 = !!(age && (age.index === 5 || age.roman === 'VI' || age.id === 'ai_robotics_age'));
        pResearch.btn.classList.toggle('is-age6', isAge6);
        pResearch.dot.style.background = isAge6 ? (age.color || '#06b6d4') : '';
        pResearch.btn.style.borderColor = isAge6 ? (age.color || '#06b6d4') : '';
        const ageRoman = age && age.roman ? age.roman : 'I';
        if (active) {
          const pct = Math.min(100, Math.round(((rs.points || 0) / Math.max(1, active.cost)) * 100));
          setText(pResearch.lbl, pauseReason ? `R&D ${active.name} ${pct}% (Paused)` : `R&D ${active.name} ${pct}%${etaSuffix}`);
          setResearchGauge(pct, !!pauseReason);
          setTone(pResearch.btn, pauseReason ? 'warn' : 'info');
          setTitle(
            pResearch.btn,
            `Researching ${active.name} (${Math.floor(rs.points || 0)}/${active.cost} RP, +${rs.dailyRp || 0}/d${etaSuffix})${pauseTip}. Click to open Tech Tree.`,
          );
        } else if (hasAvailable) {
          const pts = Math.floor(rs.points || 0);
          const rate = rs.dailyRp || 0;
          setText(pResearch.lbl, `Age ${ageRoman} · Pick Research!`);
          setResearchGauge(null, false);
          setTone(pResearch.btn, 'warn');
          setTitle(
            pResearch.btn,
            `R&D ${pts} RP (+${rate}/day) — pick a technology to research!${pauseTip} Click to open Tech Tree.`,
          );
        } else {
          const pts = Math.floor(rs.points || 0);
          const rate = rs.dailyRp || 0;
          setText(pResearch.lbl, `R&D ${pts} RP (+${rate}/d)`);
          setResearchGauge(null, false);
          setTone(pResearch.btn, pauseReason ? 'warn' : ((rs.unlocked?.length || 0) > 0 ? 'good' : 'info'));
          setTitle(
            pResearch.btn,
            `R&D ${pts} RP (+${rate}/day)${pauseTip}. Click to open Tech Tree.`,
          );
        }
      }
    }

    // 4. Supply Chain
    if (!nationActive && typeof g.getSupplyChainSnapshot === 'function') {
      const sc = g.getSupplyChainSnapshot();
      const shortN = sc.shortages ? sc.shortages.length : 0;
      if (shortN > 0) {
        setText(pSupply.lbl, `Supply ${shortN} shortage${shortN > 1 ? 's' : ''}`);
        setTone(pSupply.btn, 'warn');
      } else {
        const veh = sc.totalProduced?.vehicles || 0;
        const physicalOn = getSetting(g.state, 'physicalResources') === true || republic;
        let steel = sc.stockpile?.steel || 0;
        if (physicalOn && Array.isArray(g.state.cityBuildings)) {
          let storedSteel = 0;
          for (let i = 0; i < g.state.cityBuildings.length; i++) {
            const b = g.state.cityBuildings[i];
            const s = b && b.storage && b.storage.steel;
            if (typeof s === 'number' && Number.isFinite(s) && s > 0) storedSteel += s;
          }
          steel = Math.round(storedSteel + steel);
        }
        setText(pSupply.lbl, veh > 0 ? `Supply OK · ${veh} cars built` : `Supply OK · ${steel} steel`);
        setTone(pSupply.btn, 'good');
      }
    }

    // 5. Parallel Workers
    const ws = app.simPool && typeof app.simPool.getStats === 'function' ? app.simPool.getStats() : null;
    const threadsN = ws ? ws.workerCount : 1;
    setText(pWorkers.lbl, `${threadsN}T`);
    setTone(pWorkers.btn, ws && ws.mode === 'workers' ? 'good' : 'info');

    // 6. Optional Active City Event pill (mounted only while an event is active)
    const ev = typeof g.getActiveCityEvent === 'function' ? g.getActiveCityEvent() : null;
    if (ev) {
      const rem = Math.max(0, (ev.endTick || 0) - (g.state.tick || 0));
      const tip = `${ev.description} (${daysLeft(rem)} remaining)`;
      setText(pEvent.lbl, `${ev.icon} ${ev.name}`);
      pEvent.btn.title = tip;
      if (typeof pEvent.btn.setAttribute === 'function') pEvent.btn.setAttribute('title', tip);
      setTone(pEvent.btn, ev.multipliers && ev.multipliers.roadSpeedMul < 1 ? 'warn' : 'good');
      pEvent.btn.style.display = '';
      if (!eventMounted) {
        root.append(pEvent.btn);
        eventMounted = true;
      }
    } else {
      pEvent.btn.style.display = 'none';
      if (eventMounted) {
        root.removeChild(pEvent.btn);
        eventMounted = false;
      }
    }

    // 7. 10,000-Year History & Singularity compact live badge strip (mounted only when active)
    const h10 = g.state.history10k && g.state.history10k.enabled ? g.state.history10k : null;
    const singularityOn = !!(g.state.settings && g.state.settings.singularityMode === true);
    const historyActive = !!(h10 || singularityOn);
    if (historyActive) {
      if (!historyMounted) {
        root.append(historyStrip);
        historyMounted = true;
      }
      if (h10) {
        const yearNum = Number.isFinite(h10.historicalYear) ? h10.historicalYear : -8000;
        const era = historyEraForYear(yearNum);
        const eraShort = (era && HISTORY_ERA_SHORT[era.id]) || (era && era.name) || 'Neolithic';
        setText(historyYearLbl, `${formatHistoryYear(yearNum)} · ${eraShort}`);
        setTone(historyYearPill, era && era.index >= 4 ? 'good' : 'info');
        setTitle(
          historyYearPill,
          `${formatHistoryYear(yearNum)} — ${era ? era.name : eraShort}${era && era.desc ? `: ${era.desc}` : ''}`,
        );
        historyYearPill.style.display = '';

        const foodPct = Math.round((Number.isFinite(h10.foodRatio) ? h10.foodRatio : 0) * 100);
        const farms = Math.max(0, Math.round(Number(h10.farmTiles) || 0));
        setText(historyFoodLbl, farms > 0 ? `Food ${foodPct}% · ${farms} farms` : `Food ${foodPct}%`);
        setTone(historyFoodPill, foodPct >= 100 ? 'good' : foodPct >= 70 ? 'warn' : 'bad');
        setTitle(
          historyFoodPill,
          `Agriculture: Food ${foodPct}% (${farms} farmland tile${farms === 1 ? '' : 's'}, ${h10.foodProducedPerMonth || 0}/${h10.foodDemandPerMonth || 0} food/mo).`,
        );
        historyFoodPill.style.display = '';
      } else {
        const yearNum = g.state.date && Number.isFinite(g.state.date.year) ? g.state.date.year : 2040;
        const era = historyEraForYear(yearNum);
        const eraShort = (era && HISTORY_ERA_SHORT[era.id]) || (era && era.name) || 'Singularity';
        setText(historyYearLbl, `${formatHistoryYear(yearNum)} · ${eraShort}`);
        setTone(historyYearPill, 'info');
        historyYearPill.style.display = '';
        historyFoodPill.style.display = 'none';
      }
      setTone(historyTechBtn, 'info');
      setTone(singularityBtn, singularityOn ? 'good' : 'info');
    } else if (historyMounted) {
      root.removeChild(historyStrip);
      historyMounted = false;
    }
  }

  update();
  return {
    el: root,
    update,
    destroy() { if (root.parentNode) root.parentNode.removeChild(root); },
  };
}
