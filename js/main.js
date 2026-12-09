import { createCityHud } from './ui/cityHud.js';
import { createToolActionBar } from './ui/toolActionBar.js';
import { createLensDock } from './ui/lensDock.js';
import { isSimCacheDue } from './ui/simCacheDue.js';
import { createCommandPalette } from './ui/commandPalette.js';
import { createQuickStartGuide } from './ui/quickStartGuide.js';
import { drawMinimapLensOverlay, hitTestMinimapAlert, mountMinimapLensBar } from './ui/minimapLenses.js';
import { createCitySoundscape } from './ui/soundscape.js';
import { createSimWorkerPool } from './workers/simPool.js';
import { createSimWorkerPool as createMultiCoreWorkerPool } from './workers/simWorkerPool.js';
import { attachSimWorkerPool, tickMultiCoreWorkers } from './simulation/tick.js';
import { createWorkerOffload } from './simulation/workerOffload.js';
import { toggleEnvironmentOverlay } from './renderer/layers/environmentOverlay.js';
import { toggleBottlenecks } from './renderer/layers/bottlenecks.js';
/**
 * Entry point: creates/loads the Game, wires renderer, minimap, UI and the game loop.
 * Globals: `window.__game` (debug handle to the current Game instance), `window.__app` / `window.__renderer`
 *   (debug handles used by tools/screenshot.js) and
 * `window.__ttLog` (file logger handle; see docs/logger.md).
 */
import { TOWN_LAYOUT_MODES } from './simulation/towns.js';
import { HOTKEY_ACTIONS, shortcutTable, effectiveKeys, currentOverrides, onHotkeysChanged, performUndoBuild } from './ui/hotkeys.js';
import { Game } from './simulation/game.js';
import { SCENARIO_IDS } from './simulation/scenarios/index.js';
import { runWithLoading, buildingLabel } from './ui/loading.js';
import { getSetting } from './simulation/settings.js';
import { createRenderer } from './renderer/createRenderer.js';
import { recordFrame, addTelemetrySource, reportError } from './telemetry/perf.js';
import { countVehicles } from './telemetry/vehicleStats.js';
import { Minimap } from './renderer/minimap.js';
import { setCargoColors } from './renderer/sprites/vehicles.js';
import { App } from './ui/app.js';
import { createToolbar } from './ui/toolbar.js';
import { syncLinkLegend, toggleLinkOverlay } from './ui/linkLegend.js';
import { applyA11y } from './ui/a11yPrefs.js';
import { createStatusbar } from './ui/statusbar.js';
import { setupInput } from './input/input.js';
import { startLoop } from './ui/loop.js';
import { updateCostReadout } from './ui/costReadout.js';
import { saveToSlotAsync, saveToSlot, readSlot, slotMeta } from './ui/storage.js';
import { lockAutosaveSlot, autosaveSlotLocked } from './ui/autosaveGuard.js';
import { AUTOSAVE_SLOTS, advanceAutosaveCounter, autosaveIntervalMs, loadAutosavePrefs, pickAutosaveSlot } from './ui/autosavePrefs.js';
import { cargoColorMap } from './ui/cargo.js';
import { installAudioUnlock, isMuted, getAudioContext } from './audio/sfx.js';
import { setAudioCamera } from './audio/spatial.js';
import { TOOL_BUTTONS } from './ui/toolbar.js';
import { initPack, togglePack } from './renderer/pack/index.js';
import { openTitleMenu, titleMenuOpen } from './ui/titleMenu.js';
import { isEraDispatchModalOpen } from './ui/windows/eraDispatchModal.js';
import { screenshotCanvas } from './ui/screenshot.js';
import { renderExtras } from './ui/extraViewport.js';
import { initLogger, logger } from './ui/logger.js';
import { helpDismissed } from './ui/windows/gettingStarted.js';
import { loadPlayStyle, playStyleSettings } from './ui/newGamePrefs.js';
import { createMultiplayerController, createMpHud } from './ui/mpHud.js';
import { getRoomCodeFromUrl } from './net/protocol.js';

const WINDOW_REFRESH_MS = 250;
const STATUS_REFRESH_MS = 200;

/**
 * URL boot: `?scenario=<id>[&seed=N]` for a known scenario id (see SCENARIO_IDS); null otherwise.
 * @returns {{scenario:string, seed:number}|null}
 */
function scenarioFromUrl() {
  const q = new URLSearchParams(location.search);
  const scenario = q.get('scenario');
  if (!scenario || scenario === 'random' || !SCENARIO_IDS.includes(scenario)) return null;
  const seed = Number(q.get('seed'));
  return { scenario, seed: Number.isFinite(seed) && seed > 0 ? Math.floor(seed) : 0 };
}

/**
 * Load the autosave if present, otherwise create a random new game

 * A slot that exists but cannot be decoded/deserialized is never replaced silently: the caller warns the
 * player and locks the 'autosave' slot for this session so this fresh game cannot overwrite it.
 * @returns {Promise<{game:any, restored:boolean, bootLoadError:Error|null}>}
 */
async function initialGame() {
  const req = scenarioFromUrl();
  if (req) {
    // ?scenario=stress_l[&seed=N]: build that world (skips the autosave; deterministic for a seed)
    const game = await runWithLoading(buildingLabel(req.scenario), () => Game.create({ scenario: req.scenario, ...(req.seed ? { seed: req.seed } : {}) }));
    return { game, restored: false, bootLoadError: null, scenario: true };
  }
  const clim = new URLSearchParams(location.search).get('climate');
  let bootLoadError = null;
  if (clim !== 'arctic' && clim !== 'tropic' && clim !== 'toyland') {
    const slot = readSlot('autosave');
    if (slot.status === 'corrupt') {
      bootLoadError = new Error('the autosave data is corrupt');
      if (!logger.warn('boot', 'Autosave is corrupt; starting a new game', bootLoadError)) console.warn('Autosave is corrupt; starting a new game', bootLoadError);
    } else if (slot.status === 'ok') {
      try {
        return { game: await Game.deserializeAsync(slot.data), restored: true, bootLoadError: null };
      } catch (err) {
        bootLoadError = err;
        if (!logger.warn('boot', 'Autosave could not be loaded; starting a new game', err)) console.warn('Autosave could not be loaded; starting a new game', err);
      }
    }
  }
  if (bootLoadError) lockAutosaveSlot();
  // ?climate=arctic|tropic|toyland: a random map of that climate (opt-in; default games keep the temperate climate)
  const mapgenOpt = clim === 'arctic' || clim === 'tropic' || clim === 'toyland' ? { climate: clim } : undefined;
  // ?townLayout=original|better|2x2|3x3|random: debug/e2e opt-in for the town road layout (default 'mixed' is not stored)
  const tl = new URLSearchParams(location.search).get('townLayout');
  const mapgen = tl && TOWN_LAYOUT_MODES.includes(tl) && tl !== 'mixed' ? { ...mapgenOpt, townLayout: tl } : mapgenOpt;
  // first boot / no autosave: the remembered play style (default 'city' = city systems on, see newGamePrefs.js)
  const playStyle = loadPlayStyle();
  const settings = playStyleSettings(playStyle);
  const opts = Object.keys(settings).length ? { seed: Math.floor(Math.random() * 1e9), mapgen, settings } : { seed: Math.floor(Math.random() * 1e9), mapgen };
  if (playStyle === 'nation') {
    opts.nationMode = true;
    opts.frontier = true;
  }
  return { game: Game.create(opts), restored: false, bootLoadError };
}

/** Autosave; warns once per session when the browser storage quota is exceeded. */
let autosaveWarned = false;
let autosaveBusy = false;
/** game.serialize() cost of the last autosave (ms). */
let lastSerializeMs = 0;
const SLOW_SAVE_MS = 50; // longest slice above this = a save that was not sliced (sync fallback): clamp to yearly
const SLOW_SAVE_INTERVAL = 12;
/** Game months since the last timed autosave (Settings > autosave interval; 0 = off). */
let monthsSinceSave = 0;
/** A month ended since the Continue slot was written (pause / hidden tab save it). */
let dirty = false;
/** Real-time autosave (OpenTTD gui.autosave_interval game setting): last trigger time (ms). */
let lastAutosaveMs = Date.now();


/**
 * Timed autosave into the rotating ring (auto-1..3, oldest overwritten). Compression runs in a worker;
 * skipped while a save is in flight. Never in the scenario editor or while a modal is open.
 * @param {any} app
 */
function autosave(app) {
  if (autosaveBusy || !app.game || app.game.state.editor || app.isMultiplayerGuest?.() || modalOpen()) return;
  autosaveBusy = true;
  const metas = AUTOSAVE_SLOTS.map((slot) => { const m = slotMeta(slot); return m ? { slot, savedAt: m.savedAt } : null; });
  const slot = pickAutosaveSlot(metas);
  const stats = {};
  // SV: serialise in time slices (sim held, commands blocked until the snapshot exists); stats.maxSliceMs = longest main-thread slice
  const pending = saveToSlotAsync(slot, app.game, stats);
  // longest main-thread block of the whole save: serialise slices, postMessage pieces (SV)
  pending.then(() => { lastSerializeMs = Math.max(stats.maxSliceMs ?? 0, stats.maxBlockMs ?? 0); }, () => {});
  pending.then((r) => {
    if (!r.ok && r.quota && !autosaveWarned) {
      autosaveWarned = true;
      app.toast('Autosave skipped: save too large for browser storage', 'error');
    }
  }).finally(() => { autosaveBusy = false; });
}

/** Continue slot ('autosave'): written on pause / hidden tab; not periodic. Skipped in the editor. */
function saveContinue(app) {
  if (autosaveBusy || !app.game || app.game.state.editor || app.isMultiplayerGuest?.() || !dirty || autosaveSlotLocked()) return;
  dirty = false;
  autosaveBusy = true;
  saveToSlotAsync('autosave', app.game).then((r) => {
    // the pause/hidden-tab save failed: keep the dirty flag so a later save is attempted
    if (r && r.ok === false) dirty = true;
  }, () => { dirty = true; }).finally(() => { autosaveBusy = false; });
}

/** A dialog or the title menu is open: no timed save now. */
function modalOpen() {
  return titleMenuOpen() || isEraDispatchModalOpen() || !!document.querySelector('.tm-overlay, section.prompt');
}

/** Run fn in browser idle time (its own task, not in the frame that ran the monthly game logic). */
function whenIdle(fn) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 3000 });
  else setTimeout(fn, 50);
}

/**
 * Month ended: count it against the Settings interval (off = never); a due save runs in idle time.
 * @param {any} app
 */
function onMonthAutosave(app) {
  dirty = true;
  // Saves run in slices of ~8 ms (SV): the periodic interval is only clamped to yearly when a block
  // was too long for a smooth frame (lastSerializeMs = longest slice of the last save). Pause,
  // hidden-tab and close saves still run.
  const want = loadAutosavePrefs().interval;
  const interval = want && lastSerializeMs > SLOW_SAVE_MS ? Math.max(want, SLOW_SAVE_INTERVAL) : want;
  const r = advanceAutosaveCounter(interval, monthsSinceSave);
  monthsSinceSave = r.months;
  if (r.due) whenIdle(() => autosave(app));
}

/**
 * Collapse/expand the minimap panel. Remembered in localStorage ('tt.minimap' = '0' collapsed / '1' expanded);
 * default: expanded on wide screens, collapsed on narrow (<= 700 px) screens. UI only.
 * @param {HTMLElement} wrap
 * @param {HTMLElement} btn
 */
function wireMinimapToggle(wrap, btn) {
  let saved = null;
  try { saved = localStorage.getItem('tt.minimap'); } catch { /* ignore */ }
  const narrow = window.matchMedia ? window.matchMedia('(max-width: 700px)').matches : window.innerWidth <= 700;
  const expanded0 = saved === '0' ? false : saved === '1' ? true : !narrow;
  const apply = (exp) => {
    wrap.classList.toggle('collapsed', !exp);
    btn.textContent = exp ? 'Map ▾' : 'Map ▴';
    btn.setAttribute('aria-expanded', String(exp));
  };
  apply(expanded0);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const exp = wrap.classList.contains('collapsed');
    apply(exp);
    try { localStorage.setItem('tt.minimap', exp ? '1' : '0'); } catch { /* ignore */ }
  });
}

/** Boot the app. */
/** Prefix a tool label unless the hint already starts with it ("Bus stop: click…" under "Bus Stop"). */
function withLabel(label, hint) {
  const h = String(hint || '');
  if (!label) return h;
  return h.toLowerCase().startsWith(String(label).toLowerCase()) ? h : `${label}: ${h}`;
}

async function main() {
  const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const canvas = /** @type {HTMLCanvasElement} */ ($('world'));
  const hintEl = $('tool-hint');
  setCargoColors(cargoColorMap());
  installAudioUnlock();

  const { game, restored, bootLoadError, scenario: fromUrl } = await initialGame();
  window.__game = game;
  const renderer = await createRenderer(canvas, game);
  renderer.resize();
  const minimap = new Minimap(/** @type {HTMLCanvasElement} */ ($('minimap')), renderer);
  const app = new App({ game, renderer, minimap, windowsEl: $('windows'), toastsEl: $('toasts'), GameClass: Game });
  // debug handles for tools/screenshot.js (read-only use; nothing in the game reads them)
  window.__app = app;
  window.__renderer = renderer;
  app.simPool = createSimWorkerPool({ workerCount: 2 });
  addTelemetrySource('simPool', () => app.simPool && app.simPool.getStats()); // worker pool panel data, in telemetry
  const initHorizon = game.state?.settings?.asyncWorkerHorizon ?? 0;
  try {
    app.simWorkerPool = createMultiCoreWorkerPool({ enabled: true, horizon: initHorizon });
  } catch {
    app.simWorkerPool = createMultiCoreWorkerPool({ enabled: true, horizon: initHorizon, workerFactory: null });
  }
  attachSimWorkerPool(game.state, app.simWorkerPool);
  addTelemetrySource('simWorkerPool', () => app.simWorkerPool && app.simWorkerPool.getTelemetry());
  addTelemetrySource('vehicles', () => {
    const st = app.game && app.game.state;
    if (!st) return null;
    const c = countVehicles(st.vehicles);
    return { ...c, scenario: st.scenario || null, tick: st.tick, date: st.date ? { ...st.date } : null };
  }); // vehicle census for the server log (one pass, counts only)
  const workerOffload = createWorkerOffload();
  app.workerOffload = workerOffload;
  const countCompletedGoals = (st) => {
    const randDone = st?.rgoals?.done?.length || 0;
    return randDone;
  };
  const supplyMilestoneTier = (st) => {
    const vals = Object.values(st?.supplyChain?.totalProduced || {});
    let total = 0;
    for (let i = 0; i < vals.length; i++) {
      const n = Number(vals[i]);
      if (Number.isFinite(n)) total += n;
    }
    return Math.floor(total / 50);
  };
  app.simCache = {
    envTick: -999, envBusy: false,
    hudAt: 0,
    unlockedTechs: game.state.research?.unlocked?.length || 0,
    completedBlds: (game.state.cityBuildings || []).filter((b) => b.stage === 3).length,
    completedGoals: countCompletedGoals(game.state),
    supplyTier: supplyMilestoneTier(game.state),
  };
  const mp = createMultiplayerController(app);
  app.mp = mp;
  const mpHud = createMpHud(app, $('viewport'));
  app.mpHud = mpHud;
  const cityHud = createCityHud(app, $('viewport'));
  const toolActionBar = createToolActionBar($('viewport'), app);
  const lensDock = createLensDock($('viewport'), app);
  app.lensDock = lensDock;
  app.commandPalette = createCommandPalette(app, document.body);
  app.quickStart = createQuickStartGuide(app, $('viewport'));
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      if (titleMenuOpen() || isEraDispatchModalOpen() || document.querySelector('.prompt-backdrop')) return;
      e.preventDefault();
      app.commandPalette.toggle();
    }
  });
  minimap.lensOverlayDraw = drawMinimapLensOverlay;
  minimap.alertHitTest = (st, lens, mx, my, cw, ch) => {
    const hit = hitTestMinimapAlert(st, lens, mx, my, cw, ch);
    if (hit) app.toast(`Jumped to ${hit.label}`, hit.kind === 'jam' ? 'warn' : 'info');
    return hit;
  };
  mountMinimapLensBar($('minimap-wrap'), minimap, app);
  app.soundscape = createCitySoundscape({ audioCtx: getAudioContext() });
  const unlockSoundscape = () => app.soundscape.unlock();
  window.addEventListener('pointerdown', unlockSoundscape, { once: true });
  window.addEventListener('keydown', unlockSoundscape, { once: true });
  if (bootLoadError) {
    const msg = bootLoadError && bootLoadError.message ? bootLoadError.message : 'invalid data';
    app.toast('Autosave could not be loaded (' + msg + '). Starting a new game; the autosave slot will not be overwritten this session.', 'error', false, 12000);
  }
  wireMinimapToggle($('minimap-wrap'), $('minimap-toggle'));
  app.centerOnInterest();
  initPack(renderer);

  applyA11y();
  const toolbar = createToolbar($('toolbar'), app);
  const statusbar = createStatusbar($('statusbar'), app);
  const simBehindEl = document.createElement('button');
  simBehindEl.type = 'button';
  simBehindEl.className = 'sb-mode';
  simBehindEl.dataset.sb = 'simBehind';
  simBehindEl.hidden = true;
  simBehindEl.style.color = '#fbbf24';
  simBehindEl.style.background = 'rgba(245,158,11,0.16)';
  simBehindEl.style.borderColor = 'rgba(245,158,11,0.45)';
  simBehindEl.addEventListener('click', () => app.open('simWorkers'));
  $('statusbar')?.appendChild(simBehindEl);
  app.ui.refreshToolbar = toolbar.refresh;
  app.ui.updateHint = () => {
    const t = app.tool;
    hintEl.hidden = !t;
    if (!t) return;
    const h = t.hint;
    if (h && typeof h === 'object') {
      // two-line hint: main sentence + smaller key-hint line
      const main = document.createElement('div');
      main.textContent = withLabel(t.label, h.main);
      const keys = document.createElement('div');
      keys.className = 'tool-hint-keys';
      keys.textContent = h.keys || '';
      keys.hidden = !h.keys;
      hintEl.replaceChildren(main, keys);
    } else {
      hintEl.textContent = withLabel(t.label, h);
    }
  };
  app.ui.onNews = () => statusbar.flashNews();
  app.onMonth = () => onMonthAutosave(app);
  // save when the player leaves the tab or pauses (no gameplay to interrupt), if anything happened since
  const origSetGame = app.setGame.bind(app);
  app.setGame = (nextGame) => {
    if (app.simWorkerPool && typeof app.simWorkerPool.reset === 'function') {
      app.simWorkerPool.reset();
    }
    origSetGame(nextGame);
    if (app.simWorkerPool && nextGame && nextGame.state) {
      const nextHorizon = nextGame.state.settings?.asyncWorkerHorizon ?? 0;
      app.simWorkerPool.setConfig({ horizon: nextHorizon });
      attachSimWorkerPool(nextGame.state, app.simWorkerPool);
    }
  };
  const setSpeed = app.setSpeed.bind(app);
  app.setSpeed = (v, opts) => { setSpeed(v, opts); if (v === 0 && dirty && !app.isMultiplayerGuest?.()) whenIdle(() => saveContinue(app)); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) saveContinue(app); });

  // Global shortcuts come from the hotkey table (js/ui/hotkeys.js); overrides from 'tt.hotkeys'.
  /** @type {Record<string,()=>void>} */
  const shortcuts = {};
  /** @type {Record<string,()=>void>} action id -> handler */
  const hotkeyHandlers = {
    pause: () => app.togglePause(),
    metroOverlay: () => { app.renderer.showMetro = !app.renderer.showMetro; },
    linkOverlay: () => { toggleLinkOverlay(app.renderer); app.ui.refreshToolbar(); },
    bottlenecks: () => { toggleBottlenecks(app.renderer); app.ui.refreshToolbar(); },
    environmentOverlay: () => { const m = toggleEnvironmentOverlay(app.renderer); app.toast(`Environment overlay: ${m || 'off'}`, 'info'); app.ui.refreshToolbar(); },
    undoBuild: () => performUndoBuild(app),
    graphics: () => togglePack(renderer),
    sound: () => toolbar.toggleSound(),
    screenshot: () => screenshotCanvas(renderer).then((name) => app.toast(`Saved ${name}`, 'good'), (e) => app.toast('Screenshot failed: ' + (e && e.message ? e.message : e), 'error')),
    'alt:query': () => app.setTool('query'),
    lastNews: () => app.showLastNews(),
  };
  for (const a of HOTKEY_ACTIONS) {
    if (a.id.startsWith('win:')) { const name = a.id.slice(4); hotkeyHandlers[a.id] = () => app.open(name); }
    else if (a.id.startsWith('tool:')) { const id = a.id.slice(5); hotkeyHandlers[a.id] = () => app.setTool(id); }
  }
  const rebuildShortcuts = () => {
    for (const k of Object.keys(shortcuts)) delete shortcuts[k];
    Object.assign(shortcuts, shortcutTable(effectiveKeys(currentOverrides()), hotkeyHandlers));
  };
  rebuildShortcuts();
  onHotkeysChanged(rebuildShortcuts);
  const input = setupInput(app, canvas, shortcuts);

  let lastWin = 0, lastStatus = 0, lastSel = 0;
  const loop = startLoop({
    getGame: () => app.game,
    getSpeed: () => app.effectiveSpeed(),
    onBeforeStep: (tick) => mp.onBeforeStep(tick),
    onAfterStep: (state) => tickMultiCoreWorkers(state, app.simWorkerPool),
    getMaxTick: () => mp.getMaxTick(),
    maxSimMs: 30,
    onFrameError: (err) => reportError(err, 'frame'), // telemetry: render errors reach the host automatically
    onError: (err) => {
      reportError(err, 'simulation');
      if (!logger.error('simulation', 'Simulation error', err)) console.error('Simulation error', err);
      app.toast('Simulation error: ' + (err && err.message ? err.message : err), 'error');
    },
    frame(dt, now) {
      input.update(dt);
      app.updateFollow();
      workerOffload.step(app, renderer, now, isSimCacheDue);
      setAudioCamera(renderer.camera);
      const tRender = performance.now();
      renderer.render(dt, { paused: app.effectiveSpeed() === 0 });
      recordFrame(renderer.perfFrame, performance.now() - tRender); // frontend telemetry (telemetry/perf.js)
      renderExtras(dt, app.game); // extra viewports (throttled inside; see ui/extraViewport.js)
      updateCostReadout(app); // T43 construction cost readout (no-op unless a build tool previews)
      toolActionBar.update();
      lensDock.update();
      minimap.draw(now);
      if (now - app.simCache.hudAt >= 250) {
        app.simCache.hudAt = now;
        cityHud.update();
        mpHud.update();
        app.quickStart?.refresh?.(); // auto-detect Quick Start steps from game state (throttled inside)
        if (app.soundscape) {
          app.soundscape.update({
            weather: app.game.getWeatherState(),
            timeOfDay: app.game.getTimeOfDay(),
            zoom: renderer.camera.zoom,
            muted: isMuted(),
            state: app.game.state,
            camera: renderer.camera,
          });
          const curTechs = app.game.state.research?.unlocked?.length || 0;
          if (curTechs > app.simCache.unlockedTechs) app.soundscape.playChime('tech_unlock');
          app.simCache.unlockedTechs = curTechs;
          const curBlds = (app.game.state.cityBuildings || []).filter((b) => b.stage === 3).length;
          if (curBlds > app.simCache.completedBlds) app.soundscape.playChime('building_complete');
          app.simCache.completedBlds = curBlds;
          const curGoals = countCompletedGoals(app.game.state);
          if (curGoals > app.simCache.completedGoals) app.soundscape.playChime('goal_complete');
          app.simCache.completedGoals = curGoals;
          const curSupplyTier = supplyMilestoneTier(app.game.state);
          if (curSupplyTier > app.simCache.supplyTier) app.soundscape.playChime('supply_milestone');
          app.simCache.supplyTier = curSupplyTier;
        }
      }
      if (renderer.showLinks) syncLinkLegend(renderer); // legend follows the minimap rect each frame
      // OpenTTD gui.autosave_interval: real-time periodic save to 'autosave' slot (game setting)
      {
        const iv = autosaveIntervalMs(getSetting(app.game && app.game.state, 'autosaveInterval'));
        if (iv > 0 && !autosaveBusy && app.game && !app.game.state.editor && !app.isMultiplayerGuest?.() && !autosaveSlotLocked() && !modalOpen()) {
          const nowMs = Date.now();
          if (nowMs - lastAutosaveMs >= iv) {
            lastAutosaveMs = nowMs;
            autosaveBusy = true;
            saveToSlotAsync('autosave', app.game).finally(() => { autosaveBusy = false; });
          }
        }
      }
      if (now - lastStatus > STATUS_REFRESH_MS) {
        statusbar.update();
        const st = loop.stats;
        const showBehind = Boolean(st.behind && st.targetTps > 0);
        simBehindEl.hidden = !showBehind;
        if (showBehind) {
          simBehindEl.textContent = `Simulation behind: ${st.tps}/${st.targetTps} ticks/s`;
          simBehindEl.title = `Simulation capped at ${st.simMsAvg} ms/frame to keep UI smooth (${st.behindPct}% of ${st.targetTps} tps target). Click to open Workers monitor.`;
        }
        lastStatus = now;
      }
      if (now - lastWin > WINDOW_REFRESH_MS) {
        if (typeof app.refreshWindows === 'function') app.refreshWindows();
        else app.wm.updateAll();
        lastWin = now;
      }
      if (now - lastSel > 1000) { app.refreshSelectionCatchment(); lastSel = now; }
    },
  });
  app.loopStats = loop.stats;
  window.__loopStats = loop.stats;
  addTelemetrySource('loop', () => ({ ...loop.stats }));

  window.addEventListener('beforeunload', () => { if (!app.game.state.editor && !app.isMultiplayerGuest?.() && !autosaveSlotLocked()) saveToSlot('autosave', app.game); });
  /** Keep floating windows on-screen after rotation / resize (landscape phones). */
  const clampWindows = () => app.wm.clampAll();
  window.addEventListener('resize', clampWindows);
  window.addEventListener('orientationchange', () => setTimeout(clampWindows, 60));
  const urlRoomCode = typeof getRoomCodeFromUrl === 'function' ? getRoomCodeFromUrl() : new URLSearchParams(location.search).get('room');
  if (urlRoomCode) {
    app.open('mpLobby', { roomCode: urlRoomCode });
  } else if (restored) {
    // F11: a restored autosave opens the title menu like a plain boot; Continue resumes the running game (no reload)
    if (shouldShowTitle()) openTitleMenu(app, { loaded: true });
    else app.toast('Continuing your autosaved game — New Game to start over', 'info');
  }
  else if (fromUrl) app.toast('Stress world ready: ' + game.state.vehicles.length + ' vehicles', 'good');
  else if (shouldShowTitle()) openTitleMenu(app); // plain boot: title menu (replaces the help popup)
  else {
    // First run: a compact getting-started hint instead of the old full-height How-to-play
    // window. "Don't show again" persists in tt.helpDismissed; the toolbar ?/Help button
    // still opens the complete reference.
    if (!helpDismissed()) app.open('gettingStarted');
  }
}

/**
 * Title menu on a plain boot. Not with `?notitle=1`; under automation (navigator.webdriver)
 * only with `?title=1`, so existing e2e scripts keep their map + How-to-play boot.
 * @returns {boolean}
 */
function shouldShowTitle() {
  const q = new URLSearchParams(location.search);
  if (q.get('notitle') === '1') return false;
  if (q.get('title') === '1') return true;
  return !navigator.webdriver;
}

initLogger();
main().catch((err) => {
  if (!logger.error('boot', 'Boot failed', err)) console.error('Boot failed', err);
  document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f88;padding:12px">Boot failed: ' + String(err && err.message ? err.message : err) + '</pre>');
});
