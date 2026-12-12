/**
 * Interactive Quick-Start Onboarding Checklist (pure UI helper).
 * Never mutates simulation state directly except via `app` UI actions.
 *
 * Classic Mode uses the OpenTTD / City Sim transport onboarding path (8 steps).
 * Republic Mode (`republicMode === true`) branches to a crisp 5-step Realistic Republic
 * Day-1 Checklist (Border Customs roads, Construction Office, starter housing + utilities,
 * Deposits Lens & Trade, and City Issues / Utility Lenses).
 */
import { el, setText } from './dom.js';
import { quickStartStepSvg, svgBox } from './illustrations.js';
import { getSetting } from '../simulation/settings.js';

export const QUICK_START_STORAGE_KEY = 'tt.quickStart.v1';
export const REPUBLIC_QUICK_START_STORAGE_KEY = 'tt.quickStart.republic.v1';
export const NATION_QUICK_START_STORAGE_KEY = 'tt.quickStart.nation.v1';

const DEPOSIT_EXTRACTOR_IDS = new Set([
  'iron_mine',
  'bauxite_mine',
  'coal_mine',
  'grain_farm',
  'gravel_quarry',
  'oil_pumpjack',
  'logging_camp',
]);

const POWER_PLANT_IDS = new Set([
  'coal_power_plant',
  'gas_power_plant',
  'solar_plant',
  'wind_turbine',
  'power_plant',
]);

const WATER_SOURCE_IDS = new Set([
  'water_pump',
  'water_tower',
  'water_well',
  'sewage_plant',
]);

const HEATING_PLANT_IDS = new Set([
  'heating_plant',
  'district_heating_plant',
  'heat_exchanger',
]);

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

/** Collect all cityBuildings from state.cityBuildings. */
function cityBuildingsOf(state) {
  return state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
}

/** True when any city building matches the predicate or ID set. */
function hasCityBuildingId(state, idSet) {
  return cityBuildingsOf(state).some((b) => b && idSet.has(b.buildingId));
}

/** True when Republic starter essentials (housing + power + water + heating) are completed (stage === 3). */
function hasRepublicStarterUtilities(state) {
  const list = cityBuildingsOf(state);
  let hasHousing = false;
  let hasPower = false;
  let hasWater = false;
  let hasHeat = false;
  for (const b of list) {
    if (!b || b.stage !== 3) continue;
    const id = b.buildingId || '';
    if (b.category === 'residential' || /cottage|apartment|housing|panel_block|tenement/i.test(id)) hasHousing = true;
    if (POWER_PLANT_IDS.has(id)) hasPower = true;
    if (WATER_SOURCE_IDS.has(id)) hasWater = true;
    if (HEATING_PLANT_IDS.has(id)) hasHeat = true;
  }
  return hasHousing && hasPower && hasWater && hasHeat;
}

/** True when Nation Mode is active on the game state. */
export function isNationQuickStart(game) {
  return Boolean(game?.state?.nation?.enabled);
}

/** True when Republic Mode is active on the game state (and not Nation Mode). */
export function isRepublicQuickStart(game) {
  return !isNationQuickStart(game) && getSetting(game?.state, 'republicMode') === true;
}

function nationBuildingsOf(state) {
  return state && Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
}

function hasNationBuildingMatching(state, re) {
  return nationBuildingsOf(state).some((b) => {
    if (!b) return false;
    const id = String(b.buildingId || b.type || b.defId || '');
    return re.test(id) || re.test(String(b.category || ''));
  });
}

/**
 * Ordered beginner onboarding steps (Classic Mode).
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

/**
 * Realistic Republic Day-1 Checklist (shown when `republicMode` is active).
 * @type {ReadonlyArray<{id:string, label:string, hint:string, svgId?:string, manual?:boolean,
 *   action:(app:any)=>void, detect?:(game:any)=>boolean}>}
 */
export const REPUBLIC_QUICK_START_STEPS = Object.freeze([
  Object.freeze({
    id: 'rep_connect_customs',
    svgId: 'rep_customs',
    label: 'Connect East/West Border Customs',
    hint: 'Chief Planner order: lay 2-lane starter streets from Border Customs — your lifeline for imports and foreign exchange (starter streets build instantly).',
    action(app) {
      app?.setTool?.('road');
    },
    detect(game) {
      return hasPlayerTrack(game?.state);
    },
  }),
  Object.freeze({
    id: 'rep_construction_office',
    svgId: 'build_depot',
    label: 'Place your first Construction Office',
    hint: 'Chief Planner order: commission your brigade hub (auto-completes with starter Excavator & Crane) so citizens can raise every facility.',
    action(app) {
      if (app?.tools?.cityBuilding?.setBuilding) {
        app.tools.cityBuilding.setBuilding('construction_office');
        app.setTool?.('cityBuilding');
      } else if (typeof app?.open === 'function') {
        app.open('buildingCatalog');
      } else {
        app?.setTool?.('cityBuilding');
      }
    },
    detect(game) {
      return hasCityBuildingId(game?.state, new Set(['construction_office']));
    },
  }),
  Object.freeze({
    id: 'rep_starter_utilities',
    svgId: 'rep_utilities',
    label: 'Build Starter Housing + Power + Water + Heating',
    hint: 'Chief Planner order: place Starter Housing, Power Plant, Water Pump, and Heating Plant before November frost hits.',
    action(app) {
      if (typeof app?.setTool === 'function') app.setTool('cityBuilding');
      else app?.open?.('buildingCatalog');
    },
    detect(game) {
      return hasRepublicStarterUtilities(game?.state);
    },
  }),
  Object.freeze({
    id: 'rep_deposits_trade',
    svgId: 'rep_deposits_trade',
    label: 'Open Deposits Lens & Set Up Customs Trade',
    hint: 'Chief Planner order: inspect Deposits Lens (Alt+5) to site Mines, Logging, or Farms and launch border export lines for hard currency.',
    action(app) {
      if (app?.renderer) {
        if (!app.renderer.overlay) app.renderer.overlay = {};
        app.renderer.overlay.deposits = true;
      }
      app?.lensDock?.sync?.();
      app?.lensDock?.update?.();
      if (typeof app?.open === 'function') app.open('trade');
    },
    detect(game) {
      return hasCityBuildingId(game?.state, DEPOSIT_EXTRACTOR_IDS) || hasOrderedVehicle(game?.state);
    },
  }),
  Object.freeze({
    id: 'rep_watch_issues',
    svgId: 'open_palette',
    label: 'Watch City Issues & Utility Lenses',
    hint: 'Chief Planner order: monitor City Issues (G) and Utility Lenses (Alt+1..6) to catch heating deficits, gridlock, and material stalls early.',
    manual: true,
    action(app) {
      app?.open?.('issues');
    },
  }),
]);

/**
 * Nation Builder Frontier Checklist (shown when `state.nation.enabled === true`).
 * @type {ReadonlyArray<{id:string, label:string, hint:string, svgId?:string, manual?:boolean,
 *   action:(app:any)=>void, detect?:(game:any)=>boolean}>}
 */
export const NATION_QUICK_START_STEPS = Object.freeze([
  Object.freeze({
    id: 'nat_deposits',
    svgId: 'nat_deposits',
    label: 'Inspect Resource Deposits (Alt+5)',
    hint: 'Toggle the Deposits Lens (Alt+5) to locate timber, stone, clay, and ore seams before placing camps.',
    manual: true,
    action(app) {
      if (app?.renderer) {
        if (!app.renderer.overlay) app.renderer.overlay = {};
        app.renderer.overlay.deposits = true;
      }
      app?.lensDock?.sync?.();
      app?.lensDock?.update?.();
    },
  }),
  Object.freeze({
    id: 'nat_extractor',
    svgId: 'build_track',
    label: 'Build your first Resource Extractor',
    hint: 'Place a Timber Camp, Flint Quarry, or Clay Pit to start harvesting raw materials.',
    action(app) {
      if (typeof app?.open === 'function') app.open('nationHub');
      else app?.setTool?.('nationBuild');
    },
    detect(game) {
      return hasNationBuildingMatching(game?.state, /timber_camp|flint_quarry|clay_pit|mine|quarry|derrick|extractor|extraction/i);
    },
  }),
  Object.freeze({
    id: 'nat_housing',
    svgId: 'build_civic',
    label: 'Shelter your Citizens',
    hint: 'Construct Mudbrick Huts or Housing so your frontier settlement can attract workers.',
    action(app) {
      if (typeof app?.open === 'function') app.open('nationHub');
      else app?.setTool?.('nationBuild');
    },
    detect(game) {
      return hasNationBuildingMatching(game?.state, /mudbrick_huts|housing|apartments|cottage|residential|huts/i);
    },
  }),
  Object.freeze({
    id: 'nat_research',
    svgId: 'nat_research',
    label: 'Establish Research (Elder Circle)',
    hint: 'Build an Elder Circle or Research Facility to generate Research Points and unlock the Bronze & Iron Age.',
    action(app) {
      if (typeof app?.open === 'function') app.open('nationHub');
    },
    detect(game) {
      return hasNationBuildingMatching(game?.state, /elder_circle|elder_hut|scribe_hall|school|university|research/i)
        || (Array.isArray(game?.state?.nation?.unlocked) && game.state.nation.unlocked.length > 1);
    },
  }),
  Object.freeze({
    id: 'nat_hub',
    svgId: 'open_palette',
    label: 'Open Nation Command Hub',
    hint: 'Track era progression, national stockpiles, and historical Chronicle milestones in the Nation Hub.',
    manual: true,
    action(app) {
      app?.open?.('nationHub');
    },
  }),
]);

export const VALID_STEP_IDS = new Set([
  ...QUICK_START_STEPS.map((s) => s.id),
  ...REPUBLIC_QUICK_START_STEPS.map((s) => s.id),
  ...NATION_QUICK_START_STEPS.map((s) => s.id),
]);

/**
 * Return the active checklist steps for the current game mode.
 * @param {any} game
 */
export function getQuickStartSteps(game) {
  if (isNationQuickStart(game)) return NATION_QUICK_START_STEPS;
  if (isRepublicQuickStart(game)) return REPUBLIC_QUICK_START_STEPS;
  return QUICK_START_STEPS;
}

/**
 * Return the ids of all steps whose game-state detector currently passes.
 * @param {any} game
 * @returns {string[]}
 */
export function detectCompletedSteps(game) {
  const steps = getQuickStartSteps(game);
  const out = [];
  for (const step of steps) {
    if (typeof step.detect !== 'function') continue;
    try {
      if (step.detect(game)) out.push(step.id);
    } catch {
      // A missing/foreign game shape must never break onboarding.
    }
  }
  return out;
}

function readPersistedState(storageKey, validIds) {
  try {
    const ls = typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
    if (!ls || typeof ls.getItem !== 'function') {
      return { completed: [], dismissed: false };
    }
    const raw = ls.getItem(storageKey);
    if (!raw) return { completed: [], dismissed: false };
    const parsed = JSON.parse(raw);
    const completed = Array.isArray(parsed?.completed)
      ? Array.from(new Set(parsed.completed.filter((id) => typeof id === 'string' && validIds.has(id))))
      : [];
    const dismissed = Boolean(parsed?.dismissed);
    return { completed, dismissed };
  } catch {
    return { completed: [], dismissed: false };
  }
}

function writePersistedState(storageKey, completedSet, dismissed) {
  try {
    const ls = typeof globalThis !== 'undefined' ? globalThis.localStorage : null;
    if (!ls || typeof ls.setItem !== 'function') return;
    ls.setItem(
      storageKey,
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
function modeConfigFor(game) {
  if (isNationQuickStart(game)) {
    return {
      mode: 'nation',
      steps: NATION_QUICK_START_STEPS,
      storageKey: NATION_QUICK_START_STORAGE_KEY,
      title: 'Nation Start',
      ariaLabel: 'Nation Frontier Checklist',
      doneBadge: 'Nation Start ✓',
    };
  }
  if (isRepublicQuickStart(game)) {
    return {
      mode: 'republic',
      steps: REPUBLIC_QUICK_START_STEPS,
      storageKey: REPUBLIC_QUICK_START_STORAGE_KEY,
      title: 'Republic Day-1',
      ariaLabel: 'Republic Day-1 Checklist',
      doneBadge: 'Republic Day-1 ✓',
    };
  }
  return {
    mode: 'classic',
    steps: QUICK_START_STEPS,
    storageKey: QUICK_START_STORAGE_KEY,
    title: 'Quick Start',
    ariaLabel: 'Quick-Start Guide',
    doneBadge: 'Quick Start ✓',
  };
}

export function createQuickStartGuide(app, hostEl = null) {
  let cfg = modeConfigFor(app?.game);
  let activeMode = cfg.mode;
  let activeSteps = cfg.steps;
  let activeKey = cfg.storageKey;
  let activeValidIds = new Set(activeSteps.map((s) => s.id));

  const initial = readPersistedState(activeKey, activeValidIds);
  /** @type {Set<string>} */
  const completedSet = new Set(initial.completed);
  let dismissed = initial.dismissed;
  // Phones: the expanded card would cover most of the map, so start as a compact pill (tap to expand).
  const smallScreen = typeof globalThis.matchMedia === 'function'
    && globalThis.matchMedia('(max-width: 640px)').matches;
  let collapsed = completedSet.size === activeSteps.length
    || (smallScreen && completedSet.size < activeSteps.length);
  let lastDetectAt = 0;
  const DETECT_INTERVAL_MS = 400;

  const badgeEl = el('span.qs-badge.mono', { text: `0 / ${activeSteps.length}` });
  const titleEl = el('span.qs-title', { text: cfg.title });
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
      'aria-valuemax': String(activeSteps.length),
      'aria-valuenow': '0',
    },
    progressFillEl,
  );

  /** @type {Map<string, {btn: HTMLElement, check: HTMLElement, label: HTMLElement, hint: HTMLElement}>} */
  const stepRows = new Map();
  const listEl = el('div.qs-list', { role: 'list' });

  function buildStepRows() {
    stepRows.clear();
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    for (const step of activeSteps) {
      const checkEl = el('span.qs-check', { 'aria-hidden': 'true', text: '○' });
      const thumbEl = svgBox('qs-thumb', quickStartStepSvg(step.svgId || step.id));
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
    if (typeof progressBarEl.setAttribute === 'function') {
      progressBarEl.setAttribute('aria-valuemax', String(activeSteps.length));
    }
  }

  buildStepRows();

  const bodyEl = el('div.qs-body', null, listEl);
  const root = el(
    'div.qs-guide',
    {
      role: 'region',
      'aria-label': cfg.ariaLabel,
    },
    headerEl,
    progressBarEl,
    bodyEl,
  );

  function syncModeIfChanged() {
    const nextCfg = modeConfigFor(app?.game);
    if (nextCfg.mode === activeMode) return false;
    cfg = nextCfg;
    activeMode = cfg.mode;
    activeSteps = cfg.steps;
    activeKey = cfg.storageKey;
    activeValidIds = new Set(activeSteps.map((s) => s.id));
    const saved = readPersistedState(activeKey, activeValidIds);
    completedSet.clear();
    for (const id of saved.completed) completedSet.add(id);
    dismissed = saved.dismissed;
    collapsed = completedSet.size === activeSteps.length
      || (smallScreen && completedSet.size < activeSteps.length);
    setText(titleEl, cfg.title);
    if (typeof root.setAttribute === 'function') {
      root.setAttribute('aria-label', cfg.ariaLabel);
    }
    buildStepRows();
    return true;
  }

  function render() {
    const total = activeSteps.length;
    const count = completedSet.size;
    const isComplete = total > 0 && count === total;
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;

    titleEl.style.display = isComplete ? 'none' : '';
    setText(badgeEl, isComplete ? cfg.doneBadge : `${count} / ${total}`);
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

    for (const step of activeSteps) {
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
    if (!activeValidIds.has(id)) return false;
    if (!completedSet.has(id)) {
      completedSet.add(id);
      if (completedSet.size === activeSteps.length) {
        collapsed = true;
      }
      writePersistedState(activeKey, completedSet, dismissed);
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
    const modeChanged = syncModeIfChanged();
    const now = Date.now();
    if (!force && !modeChanged && now - lastDetectAt < DETECT_INTERVAL_MS) return;
    lastDetectAt = now;
    const detected = detectCompletedSteps(game);
    let added = false;
    for (const id of detected) {
      if (activeValidIds.has(id) && !completedSet.has(id)) {
        completedSet.add(id);
        added = true;
      }
    }
    if (added || modeChanged) {
      if (completedSet.size === activeSteps.length) collapsed = true;
      if (added) writePersistedState(activeKey, completedSet, dismissed);
      render();
    }
  }

  function dismiss() {
    dismissed = true;
    writePersistedState(activeKey, completedSet, dismissed);
    render();
  }

  function reset() {
    completedSet.clear();
    dismissed = false;
    collapsed = false;
    writePersistedState(activeKey, completedSet, dismissed);
    render();
  }

  function getProgress() {
    const total = activeSteps.length;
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
