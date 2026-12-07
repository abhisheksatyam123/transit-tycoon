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

const WEATHER_ICONS = {
  clear: '☀',
  cloudy: '☁',
  rain: '🌧',
  snow: '❄',
  fog: '🌫',
};

const PHASE_ICONS = {
  dawn: '🌅',
  day: '☀',
  dusk: '🌇',
  night: '🌙',
};

const VERMILION_BROWNOUT = '#d94826';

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

/** Set a tooltip on a real or mock element. */
function setTitle(node, text) {
  node.title = text;
  if (typeof node.setAttribute === 'function') node.setAttribute('title', text);
}

export function createCityHud(app, hostEl = null) {
  const root = el('div', { id: 'city-hud', role: 'region', 'aria-label': 'Live city telemetry' });

  const makePill = (title, onclick) => {
    const dot = el('span.pill-dot');
    const lbl = el('span.mono', { text: '—' });
    const btn = el('button.city-pill', { type: 'button', title, onclick }, dot, lbl);
    return { btn, lbl };
  };

  // `app.open` opens a named window; older call sites used `app.openWindow`, which App never had
  const openWin = (name, arg) => {
    if (typeof app?.open === 'function') app.open(name, arg);
    else if (typeof app?.openWindow === 'function') app.openWindow(name, arg);
  };
  const pClock = makePill('Time of day & weather (click to toggle Day/Night lighting)', () => {
    if (app?.renderer) {
      const on = toggleDayNight(app.renderer);
      app.toast?.(`Day/Night cycle: ${on ? 'ON' : 'OFF'}`, 'info');
    }
  });
  const pHappy = makePill('Citizen Happiness (click to build clinics, schools and parks)', () => {
    if (isNationMode(app?.game?.state)) {
      openWin('nationHub', 'economy');
    } else {
      openWin('construction', { tab: 'city', bldgCat: 'civic' });
    }
  });
  const pResearch = makePill('Active Research & Education (click to open Tech Tree)', () => {
    openWin('supplyChain', 'research');
  });
  const pSupply = makePill('Supply Chain Status (click to open Supply & Tech)', () => {
    openWin('supplyChain');
  });
  const pDemand = makePill('R/C/I demand (click to paint zones)', () => {
    openWin('construction', { tab: 'city' });
  });
  const pWorkers = makePill('Parallel Worker Threads (click to open Workers)', () => {
    openWin('simWorkers');
  });
  const pNationEra = makePill('Nation Era & Research Points (click to open Nation Hub)', () => {
    openWin('nationHub', 'eras');
  });
  const pNationPower = makePill('Nation Power Grid (click to open Nation Hub)', () => {
    openWin('nationHub', 'economy');
  });
  const pEvent = makePill('Active City Event', () => {
    const ev = app?.game?.getActiveCityEvent?.();
    if (ev) {
      const rem = Math.max(0, (ev.endTick || 0) - (app.game.state?.tick || 0));
      app.toast?.(`${ev.icon} ${ev.name}: ${ev.description} (${daysLeft(rem)} left)`, 'info');
    }
  });
  pEvent.btn.style.display = 'none';
  let eventMounted = false;
  let nationMounted = false;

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
    const icon = wx.kind !== 'clear' ? (WEATHER_ICONS[wx.kind] || '☀') : (PHASE_ICONS[tod.phase] || '☀');
    setText(pClock.lbl, `${icon} ${formatClock(tod.hour)} · ${wx.kind}`);
    setTone(pClock.btn, tod.phase === 'night' ? 'info' : wx.kind === 'rain' || wx.kind === 'snow' ? 'warn' : 'info');

    // 2. Citizen / Nation Happiness
    if (nationActive) {
      const np = g.state.nationPop && typeof g.state.nationPop === 'object' ? g.state.nationPop : null;
      const happy = np && typeof np.happiness === 'number' && Number.isFinite(np.happiness)
        ? Math.round(np.happiness)
        : 50;
      const popTotal = np && typeof np.total === 'number' && Number.isFinite(np.total)
        ? Math.round(np.total)
        : 0;
      setText(pHappy.lbl, popTotal > 0 ? `Happy ${happy}% · Pop ${popTotal}` : `Happy ${happy}%`);
      setTone(pHappy.btn, happy >= 75 ? 'good' : happy >= 55 ? 'info' : happy >= 40 ? 'warn' : 'bad');
      setTitle(
        pHappy.btn,
        `Nation Happiness ${happy}%${popTotal > 0 ? ` (${popTotal} citizens)` : ''}. Improve housing, food, and civic services in Nation Mode. Click to open Nation Command Hub.`,
      );
    } else if (typeof g.computeCityHappiness === 'function') {
      const h = g.computeCityHappiness();
      setText(pHappy.lbl, `Happy ${h.overall}% · ${h.rating}`);
      setTone(pHappy.btn, h.overall >= 75 ? 'good' : h.overall >= 55 ? 'info' : h.overall >= 40 ? 'warn' : 'bad');
      // explain what the number is made of and how to raise it (the tooltip is the only in-place help)
      const parts = ['health', 'education', 'recreation', 'environment', 'traffic']
        .filter((k) => typeof h[k] === 'number').map((k) => `${k} ${h[k]}`).join(', ');
      const growth = g.state.settings && g.state.settings.happinessGrowth ? ' Towns at 40+ grow faster; below 10 they stop building.' : '';
      const taxes = g.state.settings && g.state.settings.cityTaxes && h.taxes
        ? ` Taxes ${h.taxes > 0 ? '+' : ''}${h.taxes} (Finances: City tax).` : '';
      setTitle(pHappy.btn, `Citizen happiness${parts ? ` (${parts})` : ''}. Raise it with clinics, schools and parks near houses, clean air and free-flowing roads.${taxes}${growth} Click to build services (Construction Hub > Civic).`);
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
        isBrownout ? `⚡ ${genMW}/${demMW} MW (${pct}%) BROWNOUT` : `⚡ ${genMW}/${demMW} MW (${pct}%)`,
      );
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
    const cityLayer = !nationActive && Array.isArray(g.state.cityBuildings) && g.state.cityBuildings.length > 0;
    pResearch.btn.style.display = cityLayer ? '' : 'none';
    pSupply.btn.style.display = cityLayer ? '' : 'none';

    // R/C/I demand (opt-in rciDemand): shown once the player has zones or city buildings (hidden in republicMode)
    const republic = getSetting(g.state, 'republicMode') === true;
    const demandOn = !nationActive && !republic && !!(g.state.settings && g.state.settings.rciDemand) && (g.state.hasZones || cityLayer);
    pDemand.btn.style.display = demandOn ? '' : 'none';
    if (demandOn && typeof g.getRciDemand === 'function') {
      const d = g.getRciDemand();
      setText(pDemand.lbl, rciLabel(d));
      const best = Math.max(d.R, d.C, d.I);
      setTone(pDemand.btn, best > 0 ? 'good' : 'warn');
      setTitle(pDemand.btn, `Zone demand: residential ${d.R}, commercial ${d.C}, industrial ${d.I}. Zones develop only while their demand is positive. ${d.residents} residents, ${d.jobsC + d.jobsI + d.jobsOther} jobs. Jobs attract residents; residents want shops and jobs; low taxes and happy towns raise all demand. Click to paint zones.`);
    }

    // 3. Research & Tech Tree
    if (!nationActive && typeof g.getResearchSnapshot === 'function') {
      const rs = g.getResearchSnapshot();
      const active = rs.activeTechId && rs.techs ? rs.techs.find((t) => t.id === rs.activeTechId) : null;
      if (active) {
        const pct = Math.min(100, Math.round(((rs.points || 0) / Math.max(1, active.cost)) * 100));
        setText(pResearch.lbl, `R&D ${active.name} ${pct}%`);
        setTone(pResearch.btn, 'info');
      } else {
        setText(pResearch.lbl, `R&D ${Math.floor(rs.points || 0)} RP (+${rs.dailyRp || 0}/d)`);
        setTone(pResearch.btn, (rs.unlocked?.length || 0) > 0 ? 'good' : 'info');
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
        const steel = sc.stockpile?.steel || 0;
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
  }

  update();
  return {
    el: root,
    update,
    destroy() { if (root.parentNode) root.parentNode.removeChild(root); },
  };
}
