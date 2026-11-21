/**
 * Floating Live City HUD Strip (UI-only; never mutates simulation state).
 * Shows real-time Time & Weather, Citizen Happiness %, Active Research,
 * Supply Chain status, and Purposeful Traffic + Worker Threads at a glance.
 */
import { el, setText } from './dom.js';
import { toggleDayNight } from '../renderer/layers/atmosphere.js';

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
export function createCityHud(app, hostEl = null) {
  const root = el('div', { id: 'city-hud', role: 'region', 'aria-label': 'Live city telemetry' });

  const makePill = (title, onclick) => {
    const dot = el('span.pill-dot');
    const lbl = el('span.mono', { text: '—' });
    const btn = el('button.city-pill', { type: 'button', title, onclick }, dot, lbl);
    return { btn, lbl };
  };

  // `app.open` opens a named window; older call sites used `app.openWindow`, which App never had
  const openWin = (name) => {
    if (typeof app?.open === 'function') app.open(name);
    else if (typeof app?.openWindow === 'function') app.openWindow(name);
  };
  const pClock = makePill('Time of day & weather (click to toggle Day/Night lighting)', () => {
    if (app?.renderer) {
      const on = toggleDayNight(app.renderer);
      app.toast?.(`Day/Night cycle: ${on ? 'ON' : 'OFF'}`, 'info');
    }
  });
  const pHappy = makePill('Citizen Happiness (click to open Construction Hub)', () => {
    openWin('construction');
  });
  const pResearch = makePill('Active Research & Education (click to open Tech Tree)', () => {
    openWin('supplyChain');
  });
  const pSupply = makePill('Supply Chain Status (click to open Supply & Tech)', () => {
    openWin('supplyChain');
  });
  const pWorkers = makePill('Purposeful Traffic & Parallel Worker Threads (click to open Workers)', () => {
    openWin('simWorkers');
  });
  const pEvent = makePill('Active City Event', () => {
    const ev = app?.game?.getActiveCityEvent?.();
    if (ev) {
      const rem = Math.max(0, (ev.endTick || 0) - (app.game.state?.tick || 0));
      app.toast?.(`${ev.icon} ${ev.name}: ${ev.description} (${rem} ticks left)`, 'info');
    }
  });
  pEvent.btn.style.display = 'none';
  let eventMounted = false;

  root.append(pClock.btn, pHappy.btn, pResearch.btn, pSupply.btn, pWorkers.btn);
  const host = hostEl || (typeof document !== 'undefined' ? document.getElementById('viewport') : null);
  if (host) host.append(root);

  function update() {
    const g = app && app.game;
    if (!g || !g.state) return;

    // 1. Time & Weather
    const tod = typeof g.getTimeOfDay === 'function' ? g.getTimeOfDay() : { hour: 8, phase: 'day' };
    const wx = typeof g.getWeatherState === 'function' ? g.getWeatherState() : { kind: 'clear' };
    const icon = wx.kind !== 'clear' ? (WEATHER_ICONS[wx.kind] || '☀') : (PHASE_ICONS[tod.phase] || '☀');
    setText(pClock.lbl, `${icon} ${formatClock(tod.hour)} · ${wx.kind}`);
    setTone(pClock.btn, tod.phase === 'night' ? 'info' : wx.kind === 'rain' || wx.kind === 'snow' ? 'warn' : 'info');

    // 2. Citizen Happiness
    if (typeof g.computeCityHappiness === 'function') {
      const h = g.computeCityHappiness();
      setText(pHappy.lbl, `Happy ${h.overall}% · ${h.rating}`);
      setTone(pHappy.btn, h.overall >= 75 ? 'good' : h.overall >= 55 ? 'info' : h.overall >= 40 ? 'warn' : 'bad');
    }

    // 3. Research & Tech Tree
    if (typeof g.getResearchSnapshot === 'function') {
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
    if (typeof g.getSupplyChainSnapshot === 'function') {
      const sc = g.getSupplyChainSnapshot();
      const shortN = sc.shortages ? sc.shortages.length : 0;
      if (shortN > 0) {
        setText(pSupply.lbl, `Supply ${shortN} shortage${shortN > 1 ? 's' : ''}`);
        setTone(pSupply.btn, 'warn');
      } else {
        const veh = sc.totalProduced?.vehicles || 0;
        const steel = sc.stockpile?.steel || 0;
        setText(pSupply.lbl, veh > 0 ? `Supply OK · ${veh} cars` : `Supply OK · ${steel} steel`);
        setTone(pSupply.btn, 'good');
      }
    }

    // 5. Purposeful Traffic & Parallel Workers
    const ps = typeof g.getTrafficPurposeSummary === 'function' ? g.getTrafficPurposeSummary() : null;
    const ws = app.simPool && typeof app.simPool.getStats === 'function' ? app.simPool.getStats() : null;
    const carsN = ps ? ps.totalActive : 0;
    const threadsN = ws ? ws.workerCount : 1;
    setText(pWorkers.lbl, `${carsN} cars · ${threadsN}T`);
    setTone(pWorkers.btn, ws && ws.mode === 'workers' ? 'good' : 'info');

    // 6. Optional Active City Event pill (mounted only while an event is active)
    const ev = typeof g.getActiveCityEvent === 'function' ? g.getActiveCityEvent() : null;
    if (ev) {
      const rem = Math.max(0, (ev.endTick || 0) - (g.state.tick || 0));
      const tip = `${ev.description} (${rem} ticks remaining)`;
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
