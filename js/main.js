import { trace } from './telemetry/bootTrace.js'; // TEMP: Firefox blank-screen diagnosis
import { createCityHud } from './ui/cityHud.js';
import { createRtsSelectController } from './ui/tools/rtsSelectTool.js';
import { createSplineBuildTool } from './ui/tools/splineBuildTool.js';
import { createCivRtsHud } from './ui/windows/civRtsHud.js';
import { createCampaignTopBar } from './ui/windows/campaignTopBar.js';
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
import { createWorkerOffload } from './workers/workerOffload.js';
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
import { readSlot } from './ui/storage.js';
import { lockAutosaveSlot } from './ui/autosaveGuard.js';
import { AutosaveController } from './ui/autosaveController.js';
import { cargoColorMap } from './ui/cargo.js';
import { installAudioUnlock, isMuted, getAudioContext } from './audio/sfx.js';
import { setAudioCamera } from './audio/spatial.js';
import { initPack, togglePack } from './renderer/pack/index.js';
import { openTitleMenu, titleMenuOpen } from './ui/titleMenu.js';
import { isEraDispatchModalOpen } from './ui/windows/eraDispatchModal.js';
import { screenshotCanvas } from './ui/screenshot.js';
import { renderExtras } from './ui/extraViewport.js';
import { initLogger, logger } from './ui/logger.js';
import { helpDismissed } from './ui/helpPrefs.js';
import { loadPlayStyle, playStyleSettings, SINGULARITY_SCENARIO_ID } from './ui/newGamePrefs.js';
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
 *
 * A slot that exists but cannot be decoded/deserialized is never replaced silently: the caller warns the
 * player and locks the 'autosave' slot for this session so this fresh game cannot overwrite it.
 * @returns {Promise<{game:any, restored:boolean, bootLoadError:Error|null, scenario?:boolean, campaign?:boolean}>}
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
  // Default play style 'singularity': the 10,000-year campaign. Under automation (navigator.webdriver) existing
  // e2e scripts keep the random-world boot unless the URL opts in with ?singularity=1.
  const q = new URLSearchParams(location.search);
  // One game: a fresh boot always starts the Singularity campaign, whatever play style an older version remembered.
  if (!navigator.webdriver || q.get('singularity') === '1') {
    const game = await runWithLoading(buildingLabel(SINGULARITY_SCENARIO_ID), () => Game.create({ scenario: SINGULARITY_SCENARIO_ID, seed: Math.floor(Math.random() * 1e9) || 1 }));
    return { game, restored: false, bootLoadError, campaign: true };
  }
  const settings = playStyleSettings(playStyle);
  const opts = Object.keys(settings).length ? { seed: Math.floor(Math.random() * 1e9), mapgen, settings } : { seed: Math.floor(Math.random() * 1e9), mapgen };
  if (playStyle === 'nation') {
    opts.nationMode = true;
    opts.frontier = true;
  }
  return { game: Game.create(opts), restored: false, bootLoadError };
}

/**
 * Collapse/expand the minimap panel. Remembered in localStorage ('tt.minimap' = '0' collapsed / '1' expanded);
 * default: expanded on wide screens, collapsed on narrow (<= 700 px) screens. UI only.
 * @param {HTMLElement} wrap
 * @param {HTMLElement} btn
 * @param {AbortSignal} [signal]
 */
function wireMinimapToggle(wrap, btn, signal) {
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
  }, signal ? { signal } : undefined);
}

/**
 * Campaign-only minimap frame theme: adds/removes .cmm-campaign and the era
 * material class (.cmm-theme-wood / -iron / -glass) on #minimap-wrap, driven
 * by the player faction's eraIndex (0-1 wood, 2-4 iron, 5-7 glass). Outside
 * the campaign all classes are removed, leaving the base minimap unchanged.
 * @param {any} app
 */
let lastMinimapFrameKey = null;
function syncCampaignMinimapFrame(app) {
  const wrap = document.getElementById('minimap-wrap');
  if (!wrap) return;
  const state = app?.game?.state;
  let theme = null;
  if (state?.history10k?.enabled) {
    const pf = Array.isArray(state.civFactions)
      ? state.civFactions.find((f) => f && f.isPlayer)
      : null;
    const raw = Number(pf?.eraIndex);
    const eraIndex = Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
    theme = eraIndex <= 1 ? 'wood' : eraIndex <= 4 ? 'iron' : 'glass';
  }
  const key = theme ? `campaign:${theme}` : 'off';
  if (key === lastMinimapFrameKey && wrap.dataset.cmmTheme === (theme || '')) return;
  lastMinimapFrameKey = key;
  wrap.classList.remove('cmm-campaign', 'cmm-theme-wood', 'cmm-theme-iron', 'cmm-theme-glass');
  if (theme) {
    wrap.classList.add('cmm-campaign', `cmm-theme-${theme}`);
    wrap.dataset.cmmTheme = theme;
  } else {
    delete wrap.dataset.cmmTheme;
  }
}

/** Prefix a tool label unless the hint already starts with it ("Bus stop: click…" under "Bus Stop"). */
function withLabel(label, hint) {
  const h = String(hint || '');
  if (!label) return h;
  return h.toLowerCase().startsWith(String(label).toLowerCase()) ? h : `${label}: ${h}`;
}

/** Boot the app. */
async function main() {
  const ac = new AbortController();
  const { signal } = ac;
  const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const canvas = /** @type {HTMLCanvasElement} */ ($('world'));
  const hintEl = $('tool-hint');
  setCargoColors(cargoColorMap());
  installAudioUnlock();

  trace('main: before initialGame');
  const { game, restored, bootLoadError, scenario: fromUrl, campaign } = await initialGame();
  trace('main: initialGame done');
  window.__game = game;
  let renderer;
  try {
    renderer = await createRenderer(canvas, game);
    trace('main: createRenderer done');
  } catch (err) {
    trace('main: createRenderer FAILED', String(err?.message || err));
    const msg = err && err.message ? err.message : String(err);
    console.error('[boot] WebGPU renderer initialization failed:', err);
    const vp = $('viewport');
    if (vp) {
      const box = document.createElement('div');
      box.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#141210;color:#f3ede0;font:14px/1.5 system-ui,sans-serif;z-index:99;';
      box.innerHTML = `<div style="max-width:520px;padding:18px 22px;border:1px solid #e0a12b;border-radius:8px;background:#1f1c18;"><h2 style="margin:0 0 8px;color:#e0a12b;font-size:16px;">WebGPU Initialization Failed</h2><p style="margin:0 0 8px;">${msg.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p><p style="margin:0;color:#b7ab99;font-size:12px;">Check browser DevTools Console (F12) for details, or verify WebGPU is enabled on this origin.</p></div>`;
      vp.appendChild(box);
    }
    return;
  }
  renderer.resize();
  const minimap = new Minimap(/** @type {HTMLCanvasElement} */ ($('minimap')), renderer);
  const app = new App({ game, renderer, minimap, windowsEl: $('windows'), toastsEl: $('toasts'), GameClass: Game });
  // debug handles for tools/screenshot.js (read-only use; nothing in the game reads them)
  window.__app = app;
  window.__renderer = renderer;
  app.simPool = createSimWorkerPool({ workerCount: 2, lazy: true });
  addTelemetrySource('simPool', () => app.simPool && app.simPool.getStats()); // worker pool panel data, in telemetry
  const initHorizon = game.state?.settings?.asyncWorkerHorizon ?? 0;
  try {
    app.simWorkerPool = createMultiCoreWorkerPool({ enabled: true, horizon: initHorizon, lazy: true });
  } catch {
    app.simWorkerPool = createMultiCoreWorkerPool({ enabled: true, horizon: initHorizon, lazy: true, workerFactory: null });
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
  let civRtsHud = null;
  const rtsController = createRtsSelectController({
    game,
    renderer,
    onSelectionChange: () => civRtsHud?.update?.(),
  });
  app.rtsController = rtsController;
  const splineBuildTool = createSplineBuildTool({
    game,
    renderer,
    onBuilt: () => civRtsHud?.update?.(),
  });
  app.splineBuildTool = splineBuildTool;
  const centerOnCivCapital = (targetGame) => {
    const st = targetGame?.state;
    if (!st) return false;
    const pf = Array.isArray(st.civFactions)
      ? st.civFactions.find((f) => f && (f.isPlayer || f.id === 1 || f.id === 'player'))
      : null;
    const playerFid = pf?.id ?? 1;
    const cc = Array.isArray(st.civBuildings)
      ? st.civBuildings.find((b) => b && (b.factionId === playerFid || b.factionId === 1 || b.factionId === 'player') && b.typeId === 'civic_center')
      : null;
    if (cc) {
      app.centerOn(cc.x + (Number(cc.w) || 3) * 0.5, cc.y + (Number(cc.h) || 3) * 0.5);
      return true;
    }
    if (pf && Number.isFinite(pf.capitalX) && Number.isFinite(pf.capitalY)) {
      app.centerOn(pf.capitalX, pf.capitalY);
      return true;
    }
    return false;
  };
  civRtsHud = createCivRtsHud({
    game,
    renderer,
    rtsController,
    splineBuildTool,
    container: $('viewport'),
    onToolClear: () => app.setTool(null),
    onToolbarRefresh: () => app.ui?.refreshToolbar?.(),
  });
  app.civRtsHud = civRtsHud;
  const campaignTopBar = createCampaignTopBar(app, $('viewport'));
  app.campaignTopBar = campaignTopBar;
  app.startCivRtsMode = () => {
    const g = app.game;
    if (!g) return null;
    const res = typeof g.startCivRtsMode === 'function' ? g.startCivRtsMode() : null;
    centerOnCivCapital(g);
    app.setTool(null);
    civRtsHud.update();
    app.ui.refreshToolbar();
    return res;
  };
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
  }, { signal });
  minimap.lensOverlayDraw = drawMinimapLensOverlay;
  minimap.alertHitTest = (st, lens, mx, my, cw, ch) => {
    const hit = hitTestMinimapAlert(st, lens, mx, my, cw, ch);
    if (hit) app.toast(`Jumped to ${hit.label}`, hit.kind === 'jam' ? 'warn' : 'info');
    return hit;
  };
  mountMinimapLensBar($('minimap-wrap'), minimap, app);
  app.soundscape = createCitySoundscape({ audioCtx: getAudioContext() });
  const unlockSoundscape = () => app.soundscape.unlock();
  window.addEventListener('pointerdown', unlockSoundscape, { once: true, signal });
  window.addEventListener('keydown', unlockSoundscape, { once: true, signal });
  if (bootLoadError) {
    const msg = bootLoadError && bootLoadError.message ? bootLoadError.message : 'invalid data';
    app.toast('Autosave could not be loaded (' + msg + '). Starting a new game; the autosave slot will not be overwritten this session.', 'error', false, 12000);
  }
  wireMinimapToggle($('minimap-wrap'), $('minimap-toggle'), signal);
  syncCampaignMinimapFrame(app);
  if (game?.state?.settings?.civRtsMode) {
    if (!centerOnCivCapital(game)) app.centerOnInterest();
    civRtsHud.update();
  } else {
    app.centerOnInterest();
  }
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
  simBehindEl.addEventListener('click', () => app.open('simWorkers'), { signal });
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

  const autosave = new AutosaveController(app);
  app.autosave = autosave;
  app.onMonth = () => autosave.onMonth();

  const unsubGameChanged = app.onGameChanged((nextGame) => {
    rtsController.setGame(nextGame);
    splineBuildTool.setGame(nextGame);
    civRtsHud.setGame(nextGame);
    campaignTopBar.update();
    syncCampaignMinimapFrame(app);
    toolbar.refresh();
    if (nextGame?.state?.settings?.civRtsMode) {
      centerOnCivCapital(nextGame);
      civRtsHud.update();
    }
    if (app.simWorkerPool && typeof app.simWorkerPool.reset === 'function') {
      app.simWorkerPool.reset();
    }
    if (app.simWorkerPool) {
      const nextHorizon = nextGame && nextGame.state
        ? (nextGame.state.settings?.asyncWorkerHorizon ?? 0)
        : 0;
      app.simWorkerPool.setConfig({ horizon: nextHorizon });
      if (nextGame && nextGame.state) {
        attachSimWorkerPool(nextGame.state, app.simWorkerPool);
      }
    }
  });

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
  const unsubHotkeys = onHotkeysChanged(rebuildShortcuts);
  const input = setupInput(app, canvas, shortcuts);

  let lastWin = 0, lastStatus = 0, lastSel = 0;
  trace('main: starting loop');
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
      globalThis.__ttTraceRender?.();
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
        civRtsHud.update();
        campaignTopBar.update();
        syncCampaignMinimapFrame(app);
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
      autosave.checkRealtime();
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

  /** Keep floating windows on-screen after rotation / resize (landscape phones). */
  const clampWindows = () => app.wm.clampAll();
  let orientTimer = null;
  window.addEventListener('resize', clampWindows, { signal });
  window.addEventListener('orientationchange', () => {
    if (orientTimer) clearTimeout(orientTimer);
    orientTimer = setTimeout(() => { orientTimer = null; clampWindows(); }, 60);
  }, { signal });

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (orientTimer) { clearTimeout(orientTimer); orientTimer = null; }
    ac.abort();
    unsubHotkeys?.();
    unsubGameChanged?.();
    loop.stop();
    autosave.dispose();
    app.simPool?.destroy?.();
    app.simWorkerPool?.destroy?.();
    renderer.destroy?.();
    civRtsHud?.destroy?.();
    campaignTopBar?.destroy?.();
    app.destroy();
  };
  app.dispose = dispose;

  const urlRoomCode = typeof getRoomCodeFromUrl === 'function' ? getRoomCodeFromUrl() : new URLSearchParams(location.search).get('room');
  if (urlRoomCode) {
    app.open('mpLobby', { roomCode: urlRoomCode });
  } else if (restored) {
    // F11: a restored autosave opens the title menu like a plain boot; Continue resumes the running game (no reload)
    if (shouldShowTitle()) openTitleMenu(app, { loaded: true });
    else app.toast('Continuing your autosaved game — New Game to start over', 'info');
  }
  else if (fromUrl) app.toast('Stress world ready: ' + game.state.vehicles.length + ' vehicles', 'good');
  else if (campaign && !shouldShowTitle()) app.open('history10k'); // Singularity campaign: open its guide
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
