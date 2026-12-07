/**
 * Interactive Quick-Start Onboarding Checklist (pure UI helper).
 * Never mutates simulation state directly except via `app` UI actions.
 *
 * The checklist is a real beginner path for a transport tycoon: lay track, build a stop,
 * build a depot, buy a vehicle, give it orders, earn the first income. Completion is
 * auto-detected from game state (polled by `refresh()` from the main render loop, or
 * called opportunistically after a step click). The Ctrl+K palette step is manual only.
 */
import { el, setText } from './dom.js';
import { quickStartStepSvg, svgBox } from './illustrations.js';

export const QUICK_START_STORAGE_KEY = 'tt.quickStart.v1';

/** True when `st` is a waypoint record (no station role), mirroring simulation/cmdRename.js. */
function isWaypointRecord(st) {
  return !!st && Array.isArray(st.tiles) && st.tiles.length > 0
    && st.tiles.every((p) => p && p.kind === 'waypoint');
}

/** Player-built road/rail tiles carry owner 'company' (town roads are 'town', rivals 'rival'). */
function hasPlayerTrack(state) {
  const tiles = state && state.map && state.map.tiles;
  if (!Array.isArray(tiles)) return false;
  for (const t of tiles) {
    if (t && t.owner === 'company' && (t.road || t.rail)) return true;
  }
  return false;
}

/** The player's stations (ownerId null/undefined), excluding rail/road waypoints. */
function playerStations(state) {
  const list = state && Array.isArray(state.stations) ? state.stations : [];
  return list.filter((st) => (st.ownerId ?? null) === null && !isWaypointRecord(st));
}

/** The player's depots (ownerId null/undefined). */
function playerDepots(state) {
  const list = state && Array.isArray(state.depots) ? state.depots : [];
  return list.filter((d) => (d.ownerId ?? null) === null);
}

/** The player's vehicles (ownerId null/undefined). */
function playerVehicles(state) {
  const list = state && Array.isArray(state.vehicles) ? state.vehicles : [];
  return list.filter((v) => (v.ownerId ?? null) === null);
}

/** Any vehicle with at least two orders is on a line (OpenTTD: a shared order list / line). */
function hasOrderedVehicle(state) {
  return playerVehicles(state).some((v) => Array.isArray(v.orders) && v.orders.length >= 2);
}

/** First income ever: this month's ledger, or any closed month, shows revenue > 0. */
function hasEarnedIncome(state) {
  const company = state && state.company;
  const ledger = company && company.ledger;
  if (!ledger) return false;
  if (Number(ledger.current?.income) > 0) return true;
  return Array.isArray(ledger.history) && ledger.history.some((m) => Number(m?.income) > 0);
}

/** Player-placed civic buildings (clinics, schools, parks); scenario-seeded free buildings have cost 0. */
function hasPlayerCivicBuilding(state) {
  const list = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  return list.some((b) => b && b.category === 'civic' && b.cost !== 0);
}

/**
 * Ordered beginner onboarding steps.
 * `detect(game)` returns true when the game state already satisfies the step.
 * A step without `detect` (or with `manual: true`) is completed by clicking it.
 * @type {ReadonlyArray<{id:string, label:string, hint:string, manual?:boolean,
 *   action:(app:any)=>void, detect?:(game:any)=>boolean}>}
 */
export const QUICK_START_STEPS = Object.freeze([
  Object.freeze({
    id: 'build_track',
    label: 'Lay road or rail',
    hint: 'Pick Road (2) or Rail (1), then drag between two places.',
    action(app) {
      app?.setTool?.('road');
    },
    detect(game) {
      return hasPlayerTrack(game?.state);
    },
  }),
  Object.freeze({
    id: 'build_station',
    label: 'Build a station or stop',
    hint: 'Use Station (3) or Bus Stop (4) close to a town.',
    action(app) {
      app?.setTool?.('station');
    },
    detect(game) {
      return playerStations(game?.state).length > 0;
    },
  }),
  Object.freeze({
    id: 'build_depot',
    label: 'Build a depot',
    hint: 'Place a Road Depot (7) or Rail Depot (6) beside your line.',
    action(app) {
      app?.setTool?.('roadDepot');
    },
    detect(game) {
      return playerDepots(game?.state).length > 0;
    },
  }),
  Object.freeze({
    id: 'buy_vehicle',
    label: 'Buy a vehicle',
    hint: 'Open a depot and buy a bus or train for your line.',
    action(app) {
      const depot = playerDepots(app?.game?.state)[0];
      if (depot && typeof app?.open === 'function') app.open('depot', depot.id);
      else if (typeof app?.open === 'function') app.open('depots');
      else app?.setTool?.('roadDepot');
    },
    detect(game) {
      return playerVehicles(game?.state).length > 0;
    },
  }),
  Object.freeze({
    id: 'set_orders',
    label: 'Give your vehicle orders',
    hint: 'Vehicles (V) → Orders: add at least two stops.',
    action(app) {
      const vehicle = playerVehicles(app?.game?.state)[0];
      if (vehicle && typeof app?.open === 'function') app.open('orders', vehicle.id);
      else if (typeof app?.open === 'function') app.open('vehicles');
      else app?.setTool?.('station');
    },
    detect(game) {
      return hasOrderedVehicle(game?.state);
    },
  }),
  Object.freeze({
    id: 'first_income',
    label: 'Earn your first income',
    hint: 'Deliver cargo or passengers between your stops.',
    action(app) {
      if (typeof app?.open === 'function') app.open('finances');
      else app?.toast?.('Open Finances (F) to track income', 'info');
    },
    detect(game) {
      return hasEarnedIncome(game?.state);
    },
  }),
  Object.freeze({
    id: 'build_civic',
    label: 'Make a town happy',
    hint: 'Build a clinic, school or park (Happy pill or Landscape > City Building); civic buildings cost monthly upkeep.',
    action(app) {
      if (typeof app?.open === 'function') app.open('construction', { tab: 'city', bldgCat: 'civic' });
      else app?.setTool?.('cityBuilding');
    },
    detect(game) {
      return hasPlayerCivicBuilding(game?.state);
    },
  }),
  Object.freeze({
    id: 'open_palette',
    label: 'Find anything with Ctrl+K',
    hint: 'Bonus: search windows, tools and stations.',
    manual: true,
    action(app) {
      app?.commandPalette?.open?.();
    },
  }),
]);

export const VALID_STEP_IDS = new Set(QUICK_START_STEPS.map((s) => s.id));

/**
 * Return the ids of all steps whose game-state detector currently passes.
 * @param {any} game
 * @returns {string[]}
 */
export function detectCompletedSteps(game) {
  const out = [];
  for (const step of QUICK_START_STEPS) {
    if (typeof step.detect !== 'function') continue;
    try {
      if (step.detect(game)) out.push(step.id);
    } catch {
      // A missing/foreign game shape must never break onboarding.
    }
  }
  return out;
}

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
 *   refresh: (force?: boolean) => void,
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
  // Phones: the expanded 7-step card would cover most of the map, so start as a compact
  // "Quick Start 0/7" pill (tap to expand). Desktop/tablet keep the card open.
  const smallScreen = typeof globalThis.matchMedia === 'function'
    && globalThis.matchMedia('(max-width: 640px)').matches;
  let collapsed = completedSet.size === QUICK_START_STEPS.length
    || (smallScreen && completedSet.size < QUICK_START_STEPS.length);
  let lastDetectAt = 0;
  const DETECT_INTERVAL_MS = 400;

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

  /** @type {Map<string, {btn: HTMLElement, check: HTMLElement, label: HTMLElement, hint: HTMLElement}>} */
  const stepRows = new Map();
  const listEl = el('div.qs-list', { role: 'list' });

  for (const step of QUICK_START_STEPS) {
    const checkEl = el('span.qs-check', { 'aria-hidden': 'true', text: '○' });
    const thumbEl = svgBox('qs-thumb', quickStartStepSvg(step.id));
    const labelEl = el('span.qs-label', { text: step.label });
    const hintEl = el('span.qs-hint', { text: step.hint });
    const textEl = el('span.qs-text', null, labelEl, hintEl);
    const btn = el(
      'button.qs-step',
      {
        type: 'button',
        role: 'listitem',
        dataset: { stepId: step.id },
        'aria-pressed': 'false',
        onclick: () => {
          try {
            step.action(app);
          } catch {
            // Keep UI responsive even if an optional app hook throws.
          }
          if (step.manual) markStep(step.id);
          // Detectors run on the next tick anyway; update immediately so a click that does
          // complete the goal (e.g. a window that mutates state) shows up right away.
          refresh(true);
        },
      },
      checkEl,
      ...(thumbEl ? [thumbEl] : []),
      textEl,
    );
    stepRows.set(step.id, { btn, check: checkEl, label: labelEl, hint: hintEl });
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

  /**
   * Poll the game state for auto-completable steps. Called from the main render loop
   * (throttled) and directly after a step click (`force = true`).
   * @param {boolean} [force]
   */
  function refresh(force = false) {
    const game = app?.game;
    if (!game || !game.state) return;
    const now = Date.now();
    if (!force && now - lastDetectAt < DETECT_INTERVAL_MS) return;
    lastDetectAt = now;
    const detected = detectCompletedSteps(game);
    let added = false;
    for (const id of detected) {
      if (!completedSet.has(id)) {
        completedSet.add(id);
        added = true;
      }
    }
    if (added) {
      if (completedSet.size === QUICK_START_STEPS.length) collapsed = true;
      writePersistedState(completedSet, dismissed);
      render();
    }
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

  // Detect any goals already met (e.g. loading a save) as soon as the card is mounted.
  refresh(true);

  return {
    el: root,
    markStep,
    refresh,
    dismiss,
    reset,
    getProgress,
    destroy,
  };
}
