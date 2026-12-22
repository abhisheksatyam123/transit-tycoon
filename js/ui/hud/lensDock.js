/**
 * Dedicated 1-click Map Lenses Dock (bottom-right of #viewport, just above #minimap-wrap).
 * Exposes Traffic (Bottlenecks), Links (Transit Link Graph), Metro, Env (Noise & Pollution),
 * and Republic/Nation Utility overlays (Power, Water, Storage, Workforce, Deposits, Heating)
 * with memoized per-frame DOM syncing, non-conflicting Alt+1..6 hotkeys, and a collapse/expand toggle.
 */
import { toggleBottlenecks } from '../../renderer/overlays/bottlenecks.js';
import { toggleLinkOverlay } from './linkLegend.js';
import { toggleEnvironmentOverlay } from '../../renderer/overlays/environmentOverlay.js';
import { toggleUtilityOverlay, getUtilityOverlayMode } from '../../renderer/city/utilityOverlays.js';
import { getSetting } from '../../simulation/core/settings.js';
import { isEditableTarget } from '../prefs/hotkeys.js';
import { titleMenuOpen } from '../windows/system/titleMenu.js';
import { isEraDispatchModalOpen } from '../windows/civ/eraDispatchModal.js';

const STORAGE_KEY = 'tt.lensDock';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Crisp monochrome SVG path definitions for each lens (16x16 viewBox). */
const LENS_SVG_PATHS = {
  traffic: ['M8 2.2 L14 13.2 L2 13.2 Z', 'M8 6.4 V9.6', 'M8 11.4 V11.7'],
  links: ['M3 5.5 H13 M10.5 3 L13 5.5 L10.5 8', 'M13 10.5 H3 M5.5 8 L3 10.5 L5.5 13'],
  metro: ['M3 13 V3 L8 8.5 L13 3 V13'],
  env: ['M3 10.5 C3 8.2 5 6.8 7 7 C7.7 4.8 10.8 4.4 12.2 6.4 C13.8 6.8 14 9.5 12.5 10.5 Z', 'M4 13 H12'],
  power: ['M9 2 L4 9 H8 L7 14 L12 7 H8 Z'],
  water: ['M8 2.2 C11.4 6.6 12.2 9.2 12.2 10.6 C12.2 12.8 10.3 14.2 8 14.2 C5.7 14.2 3.8 12.8 3.8 10.6 C3.8 9.2 4.6 6.6 8 2.2 Z'],
  storage: ['M3 5.5 L8 2.8 L13 5.5 V11.5 L8 14.2 L3 11.5 Z', 'M3 5.5 L8 8.2 L13 5.5', 'M8 8.2 V14.2'],
  workforce: ['M8 3.2 A2.3 2.3 0 1 1 7.99 3.2 Z', 'M3.5 13.5 C3.5 10.6 5.5 9.2 8 9.2 C10.5 9.2 12.5 10.6 12.5 13.5'],
  deposits: ['M8 2.2 L13.5 8 L8 13.8 L2.5 8 Z', 'M8 5.2 L10.6 8 L8 10.8 L5.4 8 Z'],
  heating: ['M8 2.2 C10.8 5.4 12 7.6 12 10 C12 12.3 10.2 14 8 14 C5.8 14 4 12.3 4 10 C4 7.6 5.2 5.4 8 2.2 Z', 'M8 7.6 C9.2 9 9.5 10.1 9.5 11 C9.5 12 8.8 12.6 8 12.6 C7.2 12.6 6.5 12 6.5 11 C6.5 10.1 6.8 9 8 7.6 Z'],
};

const LENSES = [
  {
    id: 'traffic',
    label: 'Traffic',
    icon: '▲',
    hotkey: ';',
    title: 'Bottlenecks — Traffic & station issues (;)',
    isActive: (r) => Boolean(r?.overlay?.bottlenecks),
    toggle: (r) => toggleBottlenecks(r),
  },
  {
    id: 'links',
    label: 'Links',
    icon: '⇄',
    hotkey: ',',
    title: 'Transit Link Graph — Passenger & cargo flows (,)',
    isActive: (r) => Boolean(r?.showLinks),
    toggle: (r) => toggleLinkOverlay(r),
  },
  {
    id: 'metro',
    label: 'Metro',
    icon: 'M',
    hotkey: 'J',
    title: 'Metro Overlay — Underground lines & stations (J)',
    isActive: (r) => Boolean(r?.showMetro),
    toggle: (r) => {
      if (!r) return false;
      r.showMetro = !r.showMetro;
      return Boolean(r.showMetro);
    },
  },
  {
    id: 'env',
    label: 'Env',
    icon: '◐',
    hotkey: '~',
    title: 'Noise & Pollution — Cycle heatmap overlay (~)',
    isActive: (r) => Boolean(r?.overlay?.environment),
    getMode: (r) => (r?.overlay?.environment ? String(r.overlay.environment) : ''),
    toggle: (r) => toggleEnvironmentOverlay(r),
  },
  {
    id: 'power',
    label: 'Power',
    icon: 'ϟ',
    hotkey: 'Alt+1',
    altDigit: '1',
    title: 'Power Grid — Coverage, plants & blackouts (Alt+1)',
    isActive: (r) => getUtilityOverlayMode(r) === 'power',
    toggle: (r) => toggleUtilityOverlay(r, 'power'),
  },
  {
    id: 'water',
    label: 'Water',
    icon: '◈',
    hotkey: 'Alt+2',
    altDigit: '2',
    title: 'Water & Sewage — Coverage, dry sites & overflows (Alt+2)',
    isActive: (r) => getUtilityOverlayMode(r) === 'water',
    toggle: (r) => toggleUtilityOverlay(r, 'water'),
  },
  {
    id: 'storage',
    label: 'Storage',
    icon: '▣',
    hotkey: 'Alt+3',
    altDigit: '3',
    title: 'Storage & Backpressure — Fill levels & full silos (Alt+3)',
    isActive: (r) => getUtilityOverlayMode(r) === 'storage',
    toggle: (r) => toggleUtilityOverlay(r, 'storage'),
  },
  {
    id: 'workforce',
    label: 'Workforce',
    icon: '◉',
    hotkey: 'Alt+4',
    altDigit: '4',
    title: 'Workforce & Staffing — Commuter coverage (Alt+4)',
    isActive: (r) => getUtilityOverlayMode(r) === 'workforce',
    toggle: (r) => toggleUtilityOverlay(r, 'workforce'),
  },
  {
    id: 'deposits',
    label: 'Deposits',
    icon: '◆',
    hotkey: 'Alt+5',
    altDigit: '5',
    title: 'Geological Deposits — Ore, coal, oil, gravel & forest zones (Alt+5)',
    isActive: (r) => Boolean(r?.overlay?.deposits),
    toggle: (r) => {
      if (!r) return false;
      if (!r.overlay) r.overlay = {};
      r.overlay.deposits = !r.overlay.deposits;
      return Boolean(r.overlay.deposits);
    },
  },
  {
    id: 'heating',
    label: 'Heating',
    icon: '△',
    hotkey: 'Alt+6',
    altDigit: '6',
    title: 'District Heating — Thermal coverage & cold winter homes (Alt+6)',
    isActive: (r) => getUtilityOverlayMode(r) === 'heating',
    toggle: (r) => toggleUtilityOverlay(r, 'heating'),
  },
];

const ENV_MODE_LABELS = {
  both: 'Env · All',
  noise: 'Env · Noise',
  pollution: 'Env · Poll',
};

const ALT_DIGIT_LENS = new Map(
  LENSES.filter((l) => l.altDigit).map((l) => [l.altDigit, l]),
);

/** Render a crisp inline SVG vector glyph when DOM SVG is supported, else uniform geometric glyph text. */
function populateLensIcon(iconEl, lens) {
  const paths = LENS_SVG_PATHS[lens.id];
  if (paths && typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < paths.length; i++) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', paths[i]);
      svg.appendChild(p);
    }
    iconEl.appendChild(svg);
    return;
  }
  iconEl.textContent = lens.icon;
}

/** Memoize tile-scan deposit detection per map object so per-frame update stays O(1). */
const mapHasDepositCache = new WeakMap();

/**
 * True when the Deposits lens should be shown (republicMode is on, or state/map contains deposits).
 * @param {any} app
 * @returns {boolean}
 */
function hasDepositsAvailable(app) {
  const state = app?.game?.state || app?.renderer?.game?.state || null;
  if (!state) return false;
  if (getSetting(state, 'republicMode') === true) return true;
  if (state.deposits) {
    if (Array.isArray(state.deposits) && state.deposits.length > 0) return true;
    if (typeof state.deposits === 'object' && Object.keys(state.deposits).length > 0) return true;
  }
  const map = state.map;
  if (map && typeof map === 'object' && Array.isArray(map.tiles)) {
    if (mapHasDepositCache.has(map)) return mapHasDepositCache.get(map);
    let found = false;
    for (let i = 0; i < map.tiles.length; i++) {
      if (map.tiles[i] && map.tiles[i].deposit) {
        found = true;
        break;
      }
    }
    mapHasDepositCache.set(map, found);
    return found;
  }
  return false;
}

/**
 * Read saved collapse preference if localStorage is available.
 * Defaults to expanded on desktop (and in headless/Node environments).
 * @returns {boolean} true if expanded
 */
function initialExpanded() {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    }
  } catch { /* ignore storage errors */ }
  try {
    if (typeof window !== 'undefined') {
      if (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) return false;
      if (typeof window.innerWidth === 'number' && window.innerWidth <= 640) return false;
    }
  } catch { /* ignore */ }
  return true;
}

/**
 * Create the floating 1-click Map Lenses Dock mounted inside `#viewport`.
 * @param {HTMLElement} viewportEl
 * @param {any} app
 * @returns {{ el: HTMLElement, update: () => void, destroy: () => void }}
 */
export function createLensDock(viewportEl, app) {
  const el = document.createElement('div');
  el.id = 'lens-dock';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', 'Map lenses');

  const stopEvt = (e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
  };
  el.addEventListener('pointerdown', stopEvt);
  el.addEventListener('mousedown', stopEvt);

  // Compact collapse/expand header button
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'ld-toggle';
  toggleBtn.setAttribute('data-action', 'collapse');
  toggleBtn.setAttribute('title', 'Collapse or expand map lenses');
  el.appendChild(toggleBtn);

  // Vertical pill list of lens buttons
  const listEl = document.createElement('div');
  listEl.className = 'ld-list';
  el.appendChild(listEl);

  let expanded = initialExpanded();
  function applyCollapsed(exp) {
    expanded = Boolean(exp);
    el.classList.toggle('collapsed', !expanded);
    listEl.hidden = !expanded;
    toggleBtn.textContent = expanded ? 'Lenses ▾' : 'Lenses ▴';
    toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }

  toggleBtn.addEventListener('click', (e) => {
    stopEvt(e);
    applyCollapsed(!expanded);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, expanded ? '1' : '0');
      }
    } catch { /* ignore */ }
  });

  applyCollapsed(expanded);

  /** @type {Record<string, { btn: HTMLButtonElement, labelEl: HTMLElement, lens: typeof LENSES[number] }>} */
  const entries = {};

  for (const lens of LENSES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ld-btn ld-lens-${lens.id}`;
    btn.setAttribute('data-lens', lens.id);
    btn.setAttribute('title', lens.title);
    btn.setAttribute('aria-pressed', 'false');

    const iconEl = document.createElement('span');
    iconEl.className = 'ld-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    populateLensIcon(iconEl, lens);
    btn.appendChild(iconEl);

    const labelEl = document.createElement('span');
    labelEl.className = 'ld-label';
    labelEl.textContent = lens.label;
    btn.appendChild(labelEl);

    if (lens.hotkey) {
      const kbd = document.createElement('kbd');
      kbd.className = 'ld-key';
      kbd.textContent = lens.hotkey;
      btn.appendChild(kbd);
    }

    btn.addEventListener('click', (e) => {
      stopEvt(e);
      if (app && app.renderer) {
        lens.toggle(app.renderer);
      }
      update();
      app?.ui?.refreshToolbar?.();
    });

    listEl.appendChild(btn);
    entries[lens.id] = { btn, labelEl, lens };
  }

  if (viewportEl && typeof viewportEl.appendChild === 'function') {
    viewportEl.appendChild(el);
  }

  // Non-conflicting Alt+1..6 shortcuts for Republic/Nation lenses (Power, Water, Storage, Workforce, Deposits, Heating)
  const onKeyDown = (e) => {
    if (!e || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (titleMenuOpen() || isEraDispatchModalOpen()) return;
    if (isEditableTarget(e.target)) return;
    const digit = typeof e.code === 'string' && /^Digit([1-6])$/.test(e.code)
      ? e.code.slice(5)
      : (typeof e.key === 'string' && /^[1-6]$/.test(e.key) ? e.key : '');
    if (!digit) return;
    const lens = ALT_DIGIT_LENS.get(digit);
    if (!lens) return;
    if (lens.id === 'deposits' && !hasDepositsAvailable(app)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (app && app.renderer) {
      lens.toggle(app.renderer);
    }
    update();
    app?.ui?.refreshToolbar?.();
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', onKeyDown);
  }

  let lastSig = '';

  function update() {
    const r = app ? app.renderer : null;
    const trafficOn = Boolean(r?.overlay?.bottlenecks);
    const linksOn = Boolean(r?.showLinks);
    const metroOn = Boolean(r?.showMetro);
    const envMode = r?.overlay?.environment ? String(r.overlay.environment) : '';
    const utilityMode = getUtilityOverlayMode(r) || '';
    const depositsOn = Boolean(r?.overlay?.deposits);
    const depositsVisible = hasDepositsAvailable(app) || depositsOn;

    const sig = `${trafficOn ? 1 : 0}|${linksOn ? 1 : 0}|${metroOn ? 1 : 0}|${envMode}|${utilityMode}|${depositsOn ? 1 : 0}|${depositsVisible ? 1 : 0}`;
    if (sig === lastSig) return;
    lastSig = sig;

    const states = {
      traffic: trafficOn,
      links: linksOn,
      metro: metroOn,
      env: Boolean(envMode),
      power: utilityMode === 'power',
      water: utilityMode === 'water',
      storage: utilityMode === 'storage',
      workforce: utilityMode === 'workforce',
      deposits: depositsOn,
      heating: utilityMode === 'heating',
    };

    for (const lens of LENSES) {
      const entry = entries[lens.id];
      const on = states[lens.id];
      entry.btn.classList.toggle('active', on);
      entry.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (lens.id === 'deposits') {
        entry.btn.hidden = !depositsVisible;
        entry.btn.style.display = depositsVisible ? '' : 'none';
      }
      if (lens.id === 'env') {
        entry.labelEl.textContent = envMode ? (ENV_MODE_LABELS[envMode] || lens.label) : lens.label;
        entry.btn.setAttribute('title', envMode
          ? `Noise & Pollution (${envMode}) — Click to cycle (~)`
          : lens.title);
      }
    }
  }

  function destroy() {
    lastSig = '';
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', onKeyDown);
    }
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
      el.parentNode.removeChild(el);
    }
  }

  update();
  return { el, update, sync: update, destroy };
}
