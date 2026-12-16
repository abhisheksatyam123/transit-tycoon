/**
 * Campaign top bar (Singularity 10,000-year campaign HUD).
 *
 * A full-width strip at the top of `#viewport` (below the main `#toolbar`,
 * which sits in its own grid row above the viewport): "SINGULARITY | <era
 * name>" at the left, the player civilization's resource chips (icon +
 * amount only; the name and monthly change live in the tooltip), civilian
 * population (x/y), idle-villager count, the elapsed game clock
 * (hh:mm:ss) at the right, and small shortcut buttons to the tech tree /
 * industry / news windows at the far right. Rendered only while
 * `state.history10k.enabled` is true.
 *
 * The frame material follows the era (HISTORY_10K_ERAS index):
 *   0-1 wood & rope, 2-3 riveted iron & brass, 4-5 sci-fi glass & cyan.
 *
 * UI-only module: it reads game state and never mutates it. Refreshes on
 * `update()` calls from main.js and on its own 250 ms interval (cleared by
 * `destroy()`), so callers do not need to poll it.
 */
import { HISTORY_10K_ERAS, formatHistoryYear, historyEraForYear } from '../../config/history10k.js';
import { CIV_ERAS } from '../../config/civRtsEras.js';
import { el, setText } from '../dom.js';

const REFRESH_MS = 250;

/** Inline 16x16 stroke-icon paths (24-ish viewBox scaled down), currentColor. */
const ICON_PATHS = Object.freeze({
  wood: '<circle cx="4.2" cy="8" r="2.7"/><circle cx="4.2" cy="8" r="1.1"/><path d="M4.2 5.3h6.8a2.7 2.7 0 0 1 0 5.4H4.2"/>',
  food: '<path d="M8 13.6V6.2"/><path d="M8 6.2C8 4 6.8 2.7 4.7 2.5c.2 2.1 1.4 3.4 3.3 3.7zM8 6.2c0-2.2 1.2-3.5 3.3-3.7-.2 2.1-1.4 3.4-3.3 3.7zM8 9.6c0-1.9-1.1-3-2.9-3.2.2 1.8 1.2 3 2.9 3.2zM8 9.6c0-1.9 1.1-3 2.9-3.2-.2 1.8-1.2 3-2.9 3.2z"/>',
  stone: '<path d="M2.8 12.2 4.6 6.9a1.6 1.6 0 0 1 1.2-1.1l4-.7a1.6 1.6 0 0 1 1.6.8l1.7 2.8c.5.9.1 2.1-.8 2.6l-2.2 1.2a1.9 1.9 0 0 1-1 .3H4.4c-1 0-1.8-.8-1.6-1.6z"/><path d="M6.2 5.6 7.6 9l2.2-2.4"/>',
  gold: '<circle cx="8" cy="8" r="5.4"/><circle cx="8" cy="8" r="2.7"/><circle cx="8" cy="8" r=".6" fill="currentColor" stroke="none"/>',
  iron: '<path d="M3 12.5 4.3 8.8h7.4L13 12.5z"/><path d="M5.6 8.8 6.4 6h3.2l.8 2.8"/>',
  oil: '<path d="M8 2.2c2 2.8 4 5 4 7.3a4 4 0 1 1-8 0C4 7.2 6 5 8 2.2z"/><path d="M6.2 9.4a1.9 1.9 0 0 0 1.4 2.2"/>',
  science: '<path d="M6.4 2.4h3.2M7 2.4v4.1L4.2 11a1.7 1.7 0 0 0 1.5 2.6h4.6A1.7 1.7 0 0 0 11.8 11L9 6.5V2.4"/><path d="M5.9 9.9h4.2"/><circle cx="8" cy="12" r=".5" fill="currentColor" stroke="none"/>',
  compute: '<rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1"/><rect x="6.9" y="6.9" width="2.2" height="2.2"/><path d="M6.4 4.6V2.7M9.6 4.6V2.7M6.4 13.3v-1.9M9.6 13.3v-1.9M4.6 6.4H2.7M4.6 9.6H2.7M13.3 6.4h-1.9M13.3 9.6h-1.9"/>',
  population: '<circle cx="8" cy="5.2" r="2.5"/><path d="M3.2 13.8c.7-2.6 2.5-4 4.8-4s4.1 1.4 4.8 4"/>',
  villager: '<circle cx="7" cy="4.6" r="2.3"/><path d="M7 7v4.2M4.6 13.6 7 11.2l2.4 2.4M4.4 8.8h5.2M13.4 2.8v10.6M13.4 2.8l-2-.7M13.4 5.4l-1.8-.6"/>',
  military: '<path d="M8 2.3 12.8 4v4.1c0 3.1-2 4.9-4.8 5.9-2.8-1-4.8-2.8-4.8-5.9V4z"/><path d="M8 5.2v3.6M6.2 7h3.6"/>',
  research: '<circle cx="8" cy="8" r="1.3"/><ellipse cx="8" cy="8" rx="5.6" ry="2.2"/><ellipse cx="8" cy="8" rx="5.6" ry="2.2" transform="rotate(60 8 8)"/><ellipse cx="8" cy="8" rx="5.6" ry="2.2" transform="rotate(120 8 8)"/>',
});

/**
 * Resource strip definitions, in display order. The first four are always
 * shown; the rest appear only once the stockpile holds some of them.
 */
const RESOURCE_DEFS = Object.freeze([
  Object.freeze({ id: 'wood', label: 'Wood', color: '#d29a5b', optional: false }),
  Object.freeze({ id: 'food', label: 'Food', color: '#82d65c', optional: false }),
  Object.freeze({ id: 'stone', label: 'Stone', color: '#aeb8c2', optional: false }),
  Object.freeze({ id: 'gold', label: 'Gold', color: '#ecc53d', optional: false }),
  Object.freeze({ id: 'iron', label: 'Iron', color: '#a9c2d4', optional: true }),
  Object.freeze({ id: 'oil', label: 'Oil', color: '#c8a468', optional: true }),
  Object.freeze({ id: 'science', label: 'Ideas', color: '#5ecbf2', optional: true }),
  Object.freeze({ id: 'compute', label: 'Compute', color: '#bd97f5', optional: true }),
]);

/** Small inline SVG icon (14px, stroke = currentColor, coloured by its wrapper). */
function iconSpan(kind, color) {
  const props = { 'aria-hidden': 'true', class: 'ctb-icon' };
  if (color) props.style = { color };
  props.html = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[kind] || ''}</svg>`;
  return el('span', props);
}

/**
 * Compact amount: `1,420` below ten thousand, `14.2k` at/above it
 * (and `1.2M` at/above a million so late-game numbers stay short).
 * @param {number} value
 * @returns {string}
 */
function formatAmount(value) {
  const v = Math.trunc(Number(value) || 0);
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  const trim1 = (/** @type {number} */ x) => {
    const s = (Math.round(x * 10) / 10).toFixed(1);
    return s.endsWith('.0') ? s.slice(0, -2) : s;
  };
  if (abs >= 1000000) return `${sign}${trim1(abs / 1000000)}M`;
  if (abs >= 10000) return `${sign}${trim1(abs / 1000)}k`;
  return `${sign}${abs.toLocaleString('en-US')}`;
}

/** Research/rate value: one decimal under 100 so fractional monthly RP stays visible. */
function formatResearch(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) < 100) {
    const r = Math.round(n * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  return formatAmount(n);
}

/**
 * Elapsed game time as hh:mm:ss. The simulation advances one tick per
 * 1/20 s at 1x speed (the same conversion civRtsHud uses for match
 * durations), so game seconds = tick / 20; hours keep counting past 24.
 * @param {number} tick
 * @returns {string}
 */
function formatGameClock(tick) {
  const totalSeconds = Math.max(0, Math.floor((Number(tick) || 0) / 20));
  const hh = Math.floor(totalSeconds / 3600);
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

const ROMAN_NUMERALS = Object.freeze(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);

/**
 * Reference-screen era label ("ERA I: STONE AGE"): the player faction's
 * Civ era (eraIndex) as a roman numeral plus its upper-case name. Falls
 * back to the 10k-history era index when the faction era is unavailable.
 */
function eraDisplayLabel(factionEraIndex, historyEraIndex) {
  const rawIndex = Number.isFinite(Number(factionEraIndex)) && factionEraIndex != null && factionEraIndex !== ''
    ? Math.trunc(Number(factionEraIndex))
    : Math.trunc(Number(historyEraIndex) || 0);
  const idx = Math.min(CIV_ERAS.length - 1, Math.max(0, rawIndex));
  const civEra = CIV_ERAS[idx];
  const roman = ROMAN_NUMERALS[idx] || String(idx + 1);
  return `ERA ${roman}: ${(civEra?.name || '').toUpperCase()}`;
}

/** Era frame material: 0-1 wood/rope, 2-3 riveted iron, 4-5 sci-fi glass. */
function themeForEraIndex(eraIndex) {
  if (eraIndex <= 1) return 'wood';
  if (eraIndex <= 3) return 'iron';
  return 'glass';
}

/**
 * Create the campaign top bar inside `container` (the viewport element).
 * @param {any} app App controller (`app.game.state` is read on every update)
 * @param {HTMLElement|null} [container] Host element; defaults to `#viewport`
 * @returns {{update:()=>void, destroy:()=>void, el:HTMLElement|null}}
 */
export function createCampaignTopBar(app, container = null) {
  let destroyed = false;
  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) {
    return { update() {}, destroy() { destroyed = true; }, el: null };
  }
  const host = container && typeof container.appendChild === 'function'
    ? container
    : document.getElementById('viewport');
  if (!host) {
    return { update() {}, destroy() { destroyed = true; }, el: null };
  }

  // ---- Static DOM (built once; update() only rewrites text/visibility) ----
  const root = el('div.campaign-topbar.ctb-theme-wood', {
    role: 'region',
    'aria-label': 'Campaign status',
    'data-era-theme': 'wood',
  });
  root.hidden = true;

  const logoEl = el('span.ctb-logo', { text: 'SINGULARITY ' });
  const brandSepEl = el('span.ctb-brand-sep', { text: '| ', 'aria-hidden': 'true' });
  const eraNameEl = el('span.ctb-era-name', { text: '' });
  const eraBlock = el('span.ctb-era-block', null, eraNameEl);
  const brand = el('div.ctb-brand', null, logoEl, brandSepEl, eraBlock);

  const resourcesEl = el('div.ctb-resources', { 'aria-label': 'Resource stockpiles' });
  /** @type {Record<string,{pill:HTMLElement,amount:HTMLElement}>} */
  const resEls = {};
  for (const def of RESOURCE_DEFS) {
    // Icon + amount only, as in the reference; the resource name (and the
    // monthly change, once sampled) live in the pill's tooltip.
    const amount = el('span.ctb-res-amount', { text: '0' });
    const pill = el('span.ctb-res', { title: def.label, 'data-res': def.id }, iconSpan(def.id, def.color), amount);
    resourcesEl.appendChild(pill);
    resEls[def.id] = { pill, amount };
  }

  const popText = el('span.ctb-meta-text', { text: '0/0' });
  const popPill = el('span.ctb-meta.ctb-pop', { title: 'Population: 0/0' }, iconSpan('population'), popText);
  const idleText = el('span.ctb-meta-text', { text: '0' });
  const idlePill = el('span.ctb-meta.ctb-idle', { title: 'Idle villagers: 0' }, iconSpan('villager'), idleText);
  const metaEl = el('div.ctb-meta-group', null, popPill, idlePill);

  const clockText = el('span.ctb-meta-text.ctb-clock-text', { text: '00:00:00' });
  const clockPill = el('span.ctb-meta.ctb-clock', { title: 'Elapsed game time: 00:00:00' }, clockText);

  // Secondary shortcuts on the right. All three window ids are registered
  // in js/ui/windows/index.js (LOADERS: history10k, fundIndustry, news).
  const techTreeBtn = el('button.ctb-action', {
    type: 'button',
    text: 'Tech Tree',
    title: 'Open the campaign tech tree',
    onclick: () => { try { app.open('history10k'); } catch { /* HUD must never break the loop */ } },
  });
  const industriesBtn = el('button.ctb-action', {
    type: 'button',
    text: 'Industries',
    title: 'Fund a new industry',
    onclick: () => { try { app.open('fundIndustry'); } catch { /* HUD must never break the loop */ } },
  });
  const eventsBtn = el('button.ctb-action', {
    type: 'button',
    text: 'Events',
    title: 'Open the news / events window',
    onclick: () => { try { app.open('news'); } catch { /* HUD must never break the loop */ } },
  });
  const actionsEl = el('div.ctb-actions', { role: 'group', 'aria-label': 'Campaign shortcuts' }, techTreeBtn, industriesBtn, eventsBtn);
  if (typeof app?.open !== 'function') actionsEl.hidden = true;

  const sep1 = el('div.ctb-sep', { 'aria-hidden': 'true' });
  root.append(brand, sep1, resourcesEl, metaEl, clockPill, actionsEl);
  host.appendChild(root);

  // ---- Monthly-change sampling state ----
  // The stockpile is sampled when the game month changes
  // (state.date.month, rolled into an absolute month index). The delta
  // between successive month samples is shown as "(+18/m)": the change
  // over the last game month, not per real minute (game time runs fast,
  // so real-minute rates were huge and meaningless).
  /** @type {Record<string,number>|null} stockpile at the last month sample */
  let monthBaseline = null;
  /** @type {number|null} absolute month index of that sample */
  let baselineMonth = null;
  /** @type {any} faction id that sample belongs to (reset if it changes) */
  let baselineFactionId;
  /** @type {Record<string,number>} last completed month's delta per resource */
  let monthDeltas = {};
  /** @type {any} state object the current samples belong to (reset on new game) */
  let lastState = null;

  function resetMonthSampling() {
    monthBaseline = null;
    baselineMonth = null;
    baselineFactionId = undefined;
    monthDeltas = {};
  }
  let lastEraTitle = '';
  /** @type {ReturnType<typeof setInterval>|null} */
  let timer = null;

  function update() {
    if (destroyed) return;
    try {
      const state = app?.game?.state;
      const h10 = state?.history10k;
      if (!h10?.enabled) {
        root.hidden = true;
        lastState = null;
        resetMonthSampling();
        lastEraTitle = '';
        return;
      }
      root.hidden = false;
      if (state !== lastState) {
        lastState = state;
        resetMonthSampling();
      }

      const factions = Array.isArray(state.civFactions) ? state.civFactions : [];
      const pf = factions.find((f) => f && f.isPlayer) || factions.find((f) => f && f.id === 1) || factions[0] || null;
      const stockpile = pf?.stockpile && typeof pf.stockpile === 'object' ? pf.stockpile : {};

      // Era name + date + frame theme
      const era = HISTORY_10K_ERAS.find((e) => e.id === h10.eraId)
        || (Number.isFinite(h10.historicalYear) ? historyEraForYear(h10.historicalYear) : null)
        || HISTORY_10K_ERAS[0];
      let eraIndex = Number.isFinite(era?.index) ? era.index : HISTORY_10K_ERAS.indexOf(era);
      if (!Number.isFinite(eraIndex) || eraIndex < 0) eraIndex = 0;
      const theme = themeForEraIndex(eraIndex);
      if (root.dataset.eraTheme !== theme) {
        root.dataset.eraTheme = theme;
        root.className = `campaign-topbar ctb-theme-${theme}`;
      }
      setText(eraNameEl, eraDisplayLabel(pf?.eraIndex, eraIndex));
      const yearVal = Number.isFinite(h10.historicalYear)
        ? h10.historicalYear
        : (Number.isFinite(era?.startYear) ? era.startYear : -8000);
      const yearText = formatHistoryYear(yearVal);
      // The transport calendar only feeds the monthly-change sampling
      // behind the resource tooltips (state.date.month is 0..11).
      const gameDate = state.date && typeof state.date === 'object' ? state.date : null;
      const gameMonthRaw = Number(gameDate?.month);
      const hasGameMonth = gameDate !== null && Number.isFinite(gameMonthRaw);
      const gameMonth = hasGameMonth ? Math.min(11, Math.max(0, Math.trunc(gameMonthRaw))) : 0;
      const gameYearRaw = Number(gameDate?.year);
      const monthIndex = hasGameMonth
        ? (Number.isFinite(gameYearRaw) ? Math.trunc(gameYearRaw) * 12 + gameMonth : gameMonth)
        : null;
      const eraTitle = `${era?.name || ''} — ${yearText}${era?.desc ? `: ${era.desc}` : ''}${pf?.name ? ` · ${pf.name}` : ''}`;
      if (eraTitle !== lastEraTitle) { eraBlock.title = eraTitle; lastEraTitle = eraTitle; }

      // Resource amounts (+ change over the last game month)
      /** @type {Record<string,number>} */
      const values = {};
      for (const def of RESOURCE_DEFS) {
        const raw = Number(stockpile[def.id]);
        values[def.id] = Number.isFinite(raw) ? raw : 0;
      }
      const factionId = pf ? (pf.id ?? null) : null;
      if (baselineFactionId !== factionId) {
        monthDeltas = {};
        monthBaseline = null;
        baselineMonth = null;
        baselineFactionId = factionId;
      }
      if (monthIndex === null) {
        // No transport calendar to measure months against: hide deltas.
        monthBaseline = null;
        baselineMonth = null;
        monthDeltas = {};
      } else if (baselineMonth === null || monthBaseline === null) {
        // First sighting this month: take the baseline sample, no delta yet.
        monthBaseline = { ...values };
        baselineMonth = monthIndex;
      } else if (monthIndex !== baselineMonth) {
        // Game month changed (state.date.month rolled over). Normally this
        // is one month on; the division only matters if boundaries were
        // skipped (fast-forward / suspended tab), keeping "/m" per month.
        const elapsedMonths = Math.max(1, monthIndex - baselineMonth);
        /** @type {Record<string,number>} */
        const deltas = {};
        for (const def of RESOURCE_DEFS) {
          deltas[def.id] = Math.round((values[def.id] - (monthBaseline[def.id] || 0)) / elapsedMonths);
        }
        monthDeltas = deltas;
        monthBaseline = { ...values };
        baselineMonth = monthIndex;
      }
      for (const def of RESOURCE_DEFS) {
        const rec = resEls[def.id];
        const raw = values[def.id];
        rec.pill.hidden = !!def.optional && !(raw > 0);
        setText(rec.amount, formatAmount(raw));
        const delta = Math.round(Number(monthDeltas[def.id]) || 0);
        const rateText = delta !== 0
          ? `(${delta > 0 ? '+' : '-'}${formatAmount(Math.abs(delta))}/m)`
          : '';
        const tip = `${def.label}: ${Math.trunc(raw).toLocaleString('en-US')}${rateText ? ` ${rateText}` : ''}`;
        if (rec.pill.title !== tip) rec.pill.title = tip;
      }

      // Population (civilians) + idle villagers for the player civ
      let civilians = 0;
      let idleVillagers = 0;
      if (pf) {
        const units = Array.isArray(state.civUnits) ? state.civUnits : [];
        for (const u of units) {
          if (!u || u.factionId !== pf.id || u.action === 'dead') continue;
          if (u.role === 'civilian' || u.typeId === 'villager') {
            civilians++;
            if (u.action === 'idle') idleVillagers++;
          }
        }
      }
      const popCap = Math.max(0, Math.trunc(Number(pf?.popCap) || 0));
      setText(popText, `${civilians}/${popCap}`);
      const popTip = `Population: ${civilians}/${popCap}`;
      if (popPill.title !== popTip) popPill.title = popTip;
      setText(idleText, String(idleVillagers));
      idlePill.classList.toggle('has-idle', idleVillagers > 0);
      const idleTip = `Idle villagers: ${idleVillagers}`;
      if (idlePill.title !== idleTip) idlePill.title = idleTip;

      // Elapsed game clock (hh:mm:ss of game time since tick 0)
      const clockLabel = formatGameClock(state.tick);
      setText(clockText, clockLabel);
      const clockTip = `Elapsed game time: ${clockLabel}`;
      if (clockPill.title !== clockTip) clockPill.title = clockTip;

      // Campaign research points stay visible in the Tech Tree button's
      // tooltip (the simplified bar has no research pill of its own).
      const rpRaw = Number(h10.researchPoints);
      const rp = Number.isFinite(rpRaw) ? rpRaw : 0;
      const rpRateRaw = Number(h10.campaign?.researchPerMonth);
      const rpRate = Number.isFinite(rpRateRaw) ? Math.max(0, rpRateRaw) : 0;
      const rpRateText = `+${formatResearch(rpRate)}/mo`;
      const unlocked = Array.isArray(h10.unlockedTechs) ? h10.unlockedTechs.length : 0;
      const rpTip = `Open the campaign tech tree — Research: ${formatResearch(rp)} (${rpRateText})${unlocked ? ` · ${unlocked} tech${unlocked === 1 ? '' : 's'} unlocked` : ''}`;
      if (techTreeBtn.title !== rpTip) techTreeBtn.title = rpTip;
    } catch {
      // A HUD must never break the game loop that polls it.
      root.hidden = true;
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (timer !== null) clearInterval(timer);
    timer = null;
    resetMonthSampling();
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  update();
  timer = setInterval(() => { update(); }, REFRESH_MS);

  return { update, destroy, el: root };
}
