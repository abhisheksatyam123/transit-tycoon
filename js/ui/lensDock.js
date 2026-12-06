/**
 * Dedicated 1-click Map Lenses Dock (bottom-right of #viewport, just above #minimap-wrap).
 * Exposes Traffic (Bottlenecks), Links (Transit Link Graph), Metro, and Env (Noise & Pollution)
 * overlays with memoized per-frame DOM syncing and a collapse/expand toggle.
 */
import { toggleBottlenecks } from '../renderer/layers/bottlenecks.js';
import { toggleLinkOverlay } from './linkLegend.js';
import { toggleEnvironmentOverlay } from '../renderer/layers/environmentOverlay.js';

const STORAGE_KEY = 'tt.lensDock';

const LENSES = [
  {
    id: 'traffic',
    label: 'Traffic',
    icon: '⚠',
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
    icon: '☁',
    hotkey: "'",
    title: "Noise & Pollution — Cycle heatmap overlay (')",
    isActive: (r) => Boolean(r?.overlay?.environment),
    getMode: (r) => (r?.overlay?.environment ? String(r.overlay.environment) : ''),
    toggle: (r) => toggleEnvironmentOverlay(r),
  },
];

const ENV_MODE_LABELS = {
  both: 'Env · All',
  noise: 'Env · Noise',
  pollution: 'Env · Poll',
};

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

  // Vertical pill list of 4 lens buttons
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
    iconEl.textContent = lens.icon;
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

  let lastSig = '';

  function update() {
    const r = app ? app.renderer : null;
    const trafficOn = Boolean(r?.overlay?.bottlenecks);
    const linksOn = Boolean(r?.showLinks);
    const metroOn = Boolean(r?.showMetro);
    const envMode = r?.overlay?.environment ? String(r.overlay.environment) : '';

    const sig = `${trafficOn ? 1 : 0}|${linksOn ? 1 : 0}|${metroOn ? 1 : 0}|${envMode}`;
    if (sig === lastSig) return;
    lastSig = sig;

    const states = {
      traffic: trafficOn,
      links: linksOn,
      metro: metroOn,
      env: Boolean(envMode),
    };

    for (const lens of LENSES) {
      const entry = entries[lens.id];
      const on = states[lens.id];
      entry.btn.classList.toggle('active', on);
      entry.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (lens.id === 'env') {
        entry.labelEl.textContent = envMode ? (ENV_MODE_LABELS[envMode] || lens.label) : lens.label;
        entry.btn.setAttribute('title', envMode
          ? `Noise & Pollution (${envMode}) — Click to cycle (')`
          : lens.title);
      }
    }
  }

  function destroy() {
    lastSig = '';
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
      el.parentNode.removeChild(el);
    }
  }

  update();
  return { el, update, destroy };
}
