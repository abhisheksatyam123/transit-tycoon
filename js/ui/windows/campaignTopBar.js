/**
 * Campaign top bar (Singularity 10,000-year campaign HUD).
 *
 * A full-width strip at the top of `#viewport` (below the main `#toolbar`,
 * which sits in its own grid row above the viewport): SINGULARITY logo,
 * era name + historical date, the player civilization's resource stockpile
 * with per-minute trend, population / military counts and campaign
 * research points. Rendered only while `state.history10k.enabled` is true.
 *
 * The frame material follows the era (HISTORY_10K_ERAS index):
 *   0-1 wood & rope, 2-3 riveted iron & brass, 4-5 sci-fi glass & cyan.
 *
 * UI-only module: it reads game state and never mutates it. Refreshes on
 * `update()` calls from main.js and on its own 250 ms interval (cleared by
 * `destroy()`), so callers do not need to poll it.
 */
import { HISTORY_10K_ERAS, formatHistoryYear, historyEraForYear } from '../../config/history10k.js';
import { el, setText } from '../dom.js';

const REFRESH_MS = 250;
const SAMPLE_WINDOW_MS = 60000;
const SAMPLE_INTERVAL_MS = 1000;
const MIN_RATE_WINDOW_MS = 5000;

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
  Object.freeze({ id: 'science', label: 'Science', color: '#5ecbf2', optional: true }),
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

/** 1 -> "I", 2 -> "II", … (era numerals; falls back to plain digits out of range). */
function toRoman(n) {
  const table = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  let rest = Math.floor(Number(n) || 0);
  if (rest <= 0) return String(rest);
  for (const [v, s] of table) {
    while (rest >= v) { out += s; rest -= v; }
  }
  return out || String(n);
}

/** Era frame material: 0-1 wood/rope, 2-3 riveted iron, 4-5 sci-fi glass. */
function themeForEraIndex(eraIndex) {
  if (eraIndex <= 1) return 'wood';
  if (eraIndex <= 3) return 'iron';
  return 'glass';
}

/** Monotonic clock for rate sampling (UI only; never used by the simulation). */
function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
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

  const logoEl = el('span.ctb-logo', { text: 'SINGULARITY' });
  const eraNameEl = el('span.ctb-era-name', { text: '' });
  const dateEl = el('span.ctb-date', { text: '' });
  const eraBlock = el('span.ctb-era-block', null, eraNameEl, dateEl);
  const brand = el('div.ctb-brand', null, logoEl, eraBlock);

  const resourcesEl = el('div.ctb-resources', { 'aria-label': 'Resource stockpiles' });
  /** @type {Record<string,{pill:HTMLElement,amount:HTMLElement,rate:HTMLElement}>} */
  const resEls = {};
  for (const def of RESOURCE_DEFS) {
    const amount = el('span.ctb-res-amount', { text: '0' });
    const rate = el('span.ctb-res-rate', { text: '' });
    rate.hidden = true;
    const pill = el('span.ctb-res', { title: def.label, 'data-res': def.id }, iconSpan(def.id, def.color), amount, rate);
    resourcesEl.appendChild(pill);
    resEls[def.id] = { pill, amount, rate };
  }

  const popText = el('span.ctb-meta-text', { text: 'Population: 0/0' });
  const popPill = el('span.ctb-meta.ctb-pop', { title: 'Civilian population' }, iconSpan('population'), popText);
  const milText = el('span.ctb-meta-text', { text: 'Military: 0' });
  const milPill = el('span.ctb-meta.ctb-military', { title: 'Military units' }, iconSpan('military'), milText);
  const researchText = el('span.ctb-meta-text', { text: 'Research: 0' });
  const researchPill = el('span.ctb-meta.ctb-research', { title: 'Campaign research points' }, iconSpan('research'), researchText);
  const metaEl = el('div.ctb-meta-group', null, popPill, milPill, researchPill);

  const sep1 = el('div.ctb-sep', { 'aria-hidden': 'true' });
  const sep2 = el('div.ctb-sep', { 'aria-hidden': 'true' });
  root.append(brand, sep1, resourcesEl, sep2, metaEl);
  host.appendChild(root);

  // ---- Rate sampling state (last ~60 s of stockpile snapshots, ~1/s) ----
  /** @type {Array<{t:number, v:Record<string,number>}>} */
  let samples = [];
  let lastSampleAt = 0;
  /** @type {any} state object the current samples belong to (reset on new game) */
  let lastState = null;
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
        samples = [];
        lastSampleAt = 0;
        lastEraTitle = '';
        return;
      }
      root.hidden = false;
      if (state !== lastState) {
        lastState = state;
        samples = [];
        lastSampleAt = 0;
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
      setText(eraNameEl, `ERA ${toRoman(eraIndex + 1)}: ${era?.name || ''}`);
      const yearVal = Number.isFinite(h10.historicalYear)
        ? h10.historicalYear
        : (Number.isFinite(era?.startYear) ? era.startYear : -8000);
      const yearText = formatHistoryYear(yearVal);
      setText(dateEl, yearText);
      const eraTitle = `${era?.name || ''} — ${yearText}${era?.desc ? `: ${era.desc}` : ''}${pf?.name ? ` · ${pf.name}` : ''}`;
      if (eraTitle !== lastEraTitle) { eraBlock.title = eraTitle; lastEraTitle = eraTitle; }

      // Resource amounts (+rates from the sample window)
      const now = nowMs();
      while (samples.length > 1 && samples[0].t < now - SAMPLE_WINDOW_MS) samples.shift();
      /** @type {Record<string,number>} */
      const values = {};
      for (const def of RESOURCE_DEFS) {
        const raw = Number(stockpile[def.id]);
        values[def.id] = Number.isFinite(raw) ? raw : 0;
      }
      if (samples.length === 0 || now - lastSampleAt >= SAMPLE_INTERVAL_MS) {
        samples.push({ t: now, v: { ...values } });
        lastSampleAt = now;
      }
      const baseline = samples[0] || null;
      const elapsed = baseline ? now - baseline.t : 0;
      for (const def of RESOURCE_DEFS) {
        const rec = resEls[def.id];
        const raw = values[def.id];
        rec.pill.hidden = !!def.optional && !(raw > 0);
        setText(rec.amount, formatAmount(raw));
        let rateText = '';
        if (baseline && elapsed >= MIN_RATE_WINDOW_MS) {
          const perMin = Math.round((raw - (baseline.v[def.id] || 0)) * 60000 / elapsed);
          if (perMin !== 0) rateText = `${perMin > 0 ? '+' : '-'}${formatAmount(Math.abs(perMin))}/m`;
        }
        rec.rate.hidden = !rateText;
        if (rateText) setText(rec.rate, rateText);
        rec.rate.classList.toggle('is-pos', rateText.startsWith('+'));
        rec.rate.classList.toggle('is-neg', rateText.startsWith('-'));
        const tip = `${def.label}: ${Math.trunc(raw).toLocaleString('en-US')}${rateText ? ` (${rateText})` : ''}`;
        if (rec.pill.title !== tip) rec.pill.title = tip;
      }

      // Population (civilians) + military (everyone else) for the player civ
      let civilians = 0;
      let military = 0;
      if (pf) {
        const units = Array.isArray(state.civUnits) ? state.civUnits : [];
        for (const u of units) {
          if (!u || u.factionId !== pf.id || u.action === 'dead') continue;
          if (u.role === 'civilian') civilians++;
          else military++;
        }
      }
      const popCap = Math.max(0, Math.trunc(Number(pf?.popCap) || 0));
      setText(popText, `Population: ${civilians}/${popCap}`);
      setText(milText, `Military: ${military}`);

      // Campaign research points
      const rpRaw = Number(h10.researchPoints);
      const rp = Number.isFinite(rpRaw) ? rpRaw : 0;
      setText(researchText, `Research: ${formatAmount(rp)}`);
      const unlocked = Array.isArray(h10.unlockedTechs) ? h10.unlockedTechs.length : 0;
      const rpTip = `Campaign research points: ${Math.trunc(rp).toLocaleString('en-US')}${unlocked ? ` · ${unlocked} tech${unlocked === 1 ? '' : 's'} unlocked` : ''}`;
      if (researchPill.title !== rpTip) researchPill.title = rpTip;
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
    samples = [];
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  update();
  timer = setInterval(() => { update(); }, REFRESH_MS);

  return { update, destroy, el: root };
}
