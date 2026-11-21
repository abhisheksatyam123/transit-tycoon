/**
 * Interactive Quick-Start Onboarding Checklist (pure UI helper).
 * Never mutates simulation state directly except via `app` UI actions.
 */
import { el, setText } from './dom.js';

export const QUICK_START_STORAGE_KEY = 'tt.quickStart.v1';

/**
 * 5 concise interactive onboarding steps.
 * @type {ReadonlyArray<{id:string, label:string, action:(app:any)=>void}>}
 */
export const QUICK_START_STEPS = Object.freeze([
  Object.freeze({
    id: 'open_palette',
    label: 'Open Command Palette (Ctrl+K)',
    action(app) {
      app?.commandPalette?.open?.();
    },
  }),
  Object.freeze({
    id: 'switch_lens',
    label: 'Inspect Minimap Lenses (Metro / Traffic)',
    action(app) {
      if (app?.minimap) {
        app.minimap.lens = 'metro';
        app.minimap._key = null;
      }
      app?.toast?.('Minimap lens: Metro', 'info');
    },
  }),
  Object.freeze({
    id: 'open_supply',
    label: 'Explore Supply Chains & Tech Tree',
    action(app) {
      if (typeof app?.openWindow === 'function') app.openWindow('supplyChain');
      else app?.open?.('supplyChain');
    },
  }),
  Object.freeze({
    id: 'open_analytics',
    label: 'Open City Analytics & Trend Charts',
    action(app) {
      if (typeof app?.openWindow === 'function') app.openWindow('cityAnalytics');
      else app?.open?.('cityAnalytics');
    },
  }),
  Object.freeze({
    id: 'auto_space',
    label: 'Auto-Space Bunched Transit Lines',
    action(app) {
      const fn = app?.game?.autoSpaceAllBunchedLines;
      if (typeof fn !== 'function') {
        app?.toast?.('Auto-space bunched lines is unavailable', 'warn');
        return;
      }
      try {
        const res = fn.call(app.game);
        if (res && res.ok === false) {
          app?.toast?.(res.error || 'Could not auto-space lines', 'warn');
          return;
        }
        const linesSpaced = Number.isFinite(res?.linesSpaced)
          ? res.linesSpaced
          : (typeof res === 'number'
            ? res
            : (Number.isFinite(res?.spaced) ? res.spaced : (Number.isFinite(res?.count) ? res.count : 0)));
        const vehiclesSpaced = Number.isFinite(res?.vehiclesSpaced) ? res.vehiclesSpaced : 0;
        const lineWord = linesSpaced === 1 ? 'line' : 'lines';
        const vehWord = vehiclesSpaced === 1 ? 'vehicle' : 'vehicles';
        const msg = linesSpaced > 0 || vehiclesSpaced > 0
          ? `Auto-spaced ${linesSpaced} ${lineWord} (${vehiclesSpaced} ${vehWord})`
          : 'No bunched lines to space (0 lines, 0 vehicles)';
        app?.toast?.(msg, linesSpaced > 0 ? 'good' : 'info');
      } catch (err) {
        app?.toast?.(err?.message || 'Failed to auto-space bunched lines', 'warn');
      }
    },
  }),
]);

const VALID_STEP_IDS = new Set(QUICK_START_STEPS.map((s) => s.id));

function readPersistedState() {
  try {
    const ls = typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
    if (!ls || typeof ls.getItem !== 'function') {
      return { completed: [], dismissed: false };
    }
    const raw = ls.getItem(QUICK_START_STORAGE_KEY);
    if (!raw) return { completed: [], dismissed: false };
    const parsed = JSON.parse(raw);
    const completed = Array.isArray(parsed?.completed)
      ? Array.from(new Set(parsed.completed.filter((id) => typeof id === 'string' && VALID_STEP_IDS.has(id))))
      : [];
    const dismissed = Boolean(parsed?.dismissed);
    return { completed, dismissed };
  } catch {
    return { completed: [], dismissed: false };
  }
}

function writePersistedState(completedSet, dismissed) {
  try {
    const ls = typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
    if (!ls || typeof ls.setItem !== 'function') return;
    ls.setItem(
      QUICK_START_STORAGE_KEY,
      JSON.stringify({
        completed: Array.from(completedSet),
        dismissed: Boolean(dismissed),
      }),
    );
  } catch {
    // Ignore storage quota or security errors in restricted environments.
  }
}

/**
 * Mount the collapsible, dismissible `.qs-guide` quick-start card into `hostEl`.
 * @param {any} app
 * @param {HTMLElement|null} [hostEl]
 * @returns {{
 *   el: HTMLElement,
 *   markStep: (id: string) => boolean,
 *   dismiss: () => void,
 *   reset: () => void,
 *   getProgress: () => {completed: string[], count: number, total: number, percent: number, dismissed: boolean, collapsed: boolean},
 *   destroy: () => void,
 * }}
 */
export function createQuickStartGuide(app, hostEl = null) {
  const initial = readPersistedState();
  /** @type {Set<string>} */
  const completedSet = new Set(initial.completed);
  let dismissed = initial.dismissed;
  let collapsed = completedSet.size === QUICK_START_STEPS.length;

  const badgeEl = el('span.qs-badge.mono', { text: `0 / ${QUICK_START_STEPS.length}` });
  const titleEl = el('span.qs-title', { text: 'Quick Start' });
  const titleRow = el('div.qs-title-row', null, titleEl, badgeEl);

  const toggleBtn = el('button.qs-btn.qs-toggle', {
    type: 'button',
    title: 'Collapse quick-start checklist',
    'aria-label': 'Toggle quick-start checklist',
    'aria-expanded': 'true',
    text: '▾',
    onclick: () => {
      collapsed = !collapsed;
      render();
    },
  });

  const dismissBtn = el('button.qs-btn.qs-dismiss', {
    type: 'button',
    title: 'Dismiss quick-start guide',
    'aria-label': 'Dismiss quick-start guide',
    text: '×',
    onclick: () => dismiss(),
  });

  const controlsEl = el('div.qs-controls', null, toggleBtn, dismissBtn);
  const headerEl = el('div.qs-header', null, titleRow, controlsEl);

  const progressFillEl = el('div.qs-progress-fill');
  const progressBarEl = el(
    'div.qs-progress',
    {
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': String(QUICK_START_STEPS.length),
      'aria-valuenow': '0',
    },
    progressFillEl,
  );

  /** @type {Map<string, {btn: HTMLElement, check: HTMLElement, label: HTMLElement}>} */
  const stepRows = new Map();
  const listEl = el('div.qs-list', { role: 'list' });

  for (const step of QUICK_START_STEPS) {
    const checkEl = el('span.qs-check', { 'aria-hidden': 'true', text: '○' });
    const labelEl = el('span.qs-label', { text: step.label });
    const btn = el(
      'button.qs-step',
      {
        type: 'button',
        role: 'listitem',
        dataset: { stepId: step.id },
        'aria-pressed': 'false',
        onclick: () => {
          markStep(step.id);
          try {
            step.action(app);
          } catch {
            // Keep UI responsive even if an optional app hook throws.
          }
        },
      },
      checkEl,
      labelEl,
    );
    stepRows.set(step.id, { btn, check: checkEl, label: labelEl });
    listEl.appendChild(btn);
  }

  const bodyEl = el('div.qs-body', null, listEl);
  const root = el(
    'div.qs-guide',
    {
      role: 'region',
      'aria-label': 'Quick-Start Guide',
    },
    headerEl,
    progressBarEl,
    bodyEl,
  );

  function render() {
    const total = QUICK_START_STEPS.length;
    const count = completedSet.size;
    const isComplete = total > 0 && count === total;
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;

    titleEl.style.display = isComplete ? 'none' : '';
    setText(badgeEl, isComplete ? 'Quick Start ✓' : `${count} / ${total}`);
    progressFillEl.style.width = `${pct}%`;
    if (typeof progressBarEl.setAttribute === 'function') {
      progressBarEl.setAttribute('aria-valuenow', String(count));
    }

    root.style.display = dismissed ? 'none' : '';
    root.classList?.toggle?.('is-dismissed', dismissed);
    root.classList?.toggle?.('is-collapsed', collapsed);
    root.classList?.toggle?.('is-complete', isComplete);

    bodyEl.style.display = collapsed ? 'none' : '';
    setText(toggleBtn, collapsed ? '▸' : '▾');
    if (typeof toggleBtn.setAttribute === 'function') {
      toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      toggleBtn.setAttribute('title', collapsed ? 'Expand quick-start checklist' : 'Collapse quick-start checklist');
    }

    for (const step of QUICK_START_STEPS) {
      const row = stepRows.get(step.id);
      if (!row) continue;
      const done = completedSet.has(step.id);
      row.btn.classList?.toggle?.('is-done', done);
      setText(row.check, done ? '✓' : '○');
      if (typeof row.btn.setAttribute === 'function') {
        row.btn.setAttribute('aria-pressed', done ? 'true' : 'false');
      }
    }
  }

  function markStep(id) {
    if (!VALID_STEP_IDS.has(id)) return false;
    if (!completedSet.has(id)) {
      completedSet.add(id);
      if (completedSet.size === QUICK_START_STEPS.length) {
        collapsed = true;
      }
      writePersistedState(completedSet, dismissed);
      render();
    }
    return true;
  }

  function dismiss() {
    dismissed = true;
    writePersistedState(completedSet, dismissed);
    render();
  }

  function reset() {
    completedSet.clear();
    dismissed = false;
    collapsed = false;
    writePersistedState(completedSet, dismissed);
    render();
  }

  function getProgress() {
    const total = QUICK_START_STEPS.length;
    const count = completedSet.size;
    return {
      completed: Array.from(completedSet),
      count,
      total,
      percent: total > 0 ? Math.round((count / total) * 100) : 0,
      dismissed,
      collapsed,
    };
  }

  function destroy() {
    if (root.parentNode && typeof root.parentNode.removeChild === 'function') {
      root.parentNode.removeChild(root);
    }
  }

  render();

  const host = hostEl || (typeof document !== 'undefined' ? document.getElementById('viewport') : null);
  if (host) {
    if (typeof host.appendChild === 'function') host.appendChild(root);
    else if (typeof host.append === 'function') host.append(root);
  }

  return {
    el: root,
    markStep,
    dismiss,
    reset,
    getProgress,
    destroy,
  };
}
