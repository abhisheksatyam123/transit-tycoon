/**
 * App: the UI controller that ties a Game to the renderer, windows, tools and sounds.
 * Owns the active tool, simulation speed and game event subscriptions. Never mutates
 * game.state directly — only calls Game commands.
 */
import { newsLevel, loadNewsPrefs, createNewsRateLimiter } from './newsPrefs.js';
import { newsCategoryOf } from '../simulation/news.js';
import { WindowManager } from './windowManager.js';
import { Toasts } from './toast.js';
import { createTools } from './tools/index.js';
import { openWindow } from './windows/index.js';
import { signedMoney } from './format.js';
import { play } from '../audio/sfx.js';
import * as nationConstruction from '../simulation/nationConstruction.js';
import { runWithLoading, buildingLabel } from './loading.js';
import { showPendingEnginePreview } from './enginePreviewDialog.js';
import { touchIssues } from './diagCache.js';
import { localizeMoneyText } from './newsMoney.js';
import { nextLastNews } from './lastNews.js';
import { currentCurrency } from './units.js';
import { loadNewGameSettings, carryOverNewGameSettings } from './newGamePrefs.js';
import { loadGamePrefs } from './gamePrefs.js';
import { logger } from './logger.js';
import { unlockAutosaveSlot } from './autosaveGuard.js';
import { parseState } from '../simulation/save.js';
import { openConfirm } from './modal.js';
import { ISSUE_INVALIDATING_COMMANDS } from '../simulation/commandBus.js';
import { subscribeAppEvents, unsubscribeAppEvents } from './appEvents.js';
import { syncBuilderDock } from './builderDock.js';
import { findNationStructureAt, checkNationAudioEvents } from './nationEventBridge.js';

/** Speed while Tab is held (OpenTTD fast forward = the fastest speed). */
const FAST_FORWARD_SPEED = 4;
/**
 * Game commands that change orders, vehicles, stations or track: they mark the Issues scan stale.
 * Single source of truth: `COMMAND_META[name].invalidatesIssues` in simulation/commandBus.js.
 */
export const ISSUE_COMMANDS = ISSUE_INVALIDATING_COMMANDS;

/**
 * Wrap the game's command methods on the instance (so UI and window.__game calls both count) to mark
 * the Issues scan stale after a successful command. Results are passed through unchanged.
 * @param {any} game
 */
function watchIssueCommands(game) {
  for (const name of ISSUE_COMMANDS) {
    const fn = game[name];
    if (typeof fn !== 'function' || fn.__issuesWrapped) continue;
    const wrapped = function (...args) {
      const r = fn.apply(this, args);
      if (!r || r.ok !== false) touchIssues(game);
      return r;
    };
    wrapped.__issuesWrapped = true;
    game[name] = wrapped;
  }
}

/** Speed a freshly attached game starts at: a scenario-editor map is paused (time does not run while editing). */
export function startSpeed(game) {
  return game && game.state && game.state.editor ? 0 : 1;
}

export class App {
  /**
   * @param {{game:any, renderer:import('../renderer/renderer.js').Renderer, minimap:any,
   *   windowsEl:HTMLElement, toastsEl:HTMLElement, GameClass:any}} o
   */
  get camera() {
    return this.renderer.camera;
  }

  constructor(o) {
    this.game = o.game;
    watchIssueCommands(this.game);
    this.GameClass = o.GameClass;
    this.renderer = o.renderer;
    this.minimap = o.minimap;
    this.wm = new WindowManager(o.windowsEl);
    this.toasts = new Toasts(o.toastsEl);
    /** simulation speed multiplier (0 = paused); a restored scenario-editor map starts paused like setGame */
    this.speed = startSpeed(o.game);
    /** hold-Tab fast forward active (not saved) */
    this.fastForward = false;
    this.prevSpeed = 1;
    /** @type {import('./tools/index.js').Tool|null} */
    this.tool = null;
    this.tools = createTools(this);
    /** vehicle id the camera follows, or null */
    this.followId = null;
    /** selected station id (shows catchment) */
    this.selectedStationId = null;
    /** UI hooks set by main.js (toolbar/statusbar refreshers) */
    this.ui = { updateHint: () => {}, refreshToolbar: () => {}, onNews: (_n) => {} };
    /** @type {Array<[string, Function]>} */
    this.subs = [];
    /** @type {Set<(nextGame:any, prevGame:any)=>void>} */
    this._gameChangedListeners = new Set();
    /** @type {Set<(speed:number, opts:any)=>void>} */
    this._speedChangedListeners = new Set();
    this._destroyed = false;
    this._lastPlayedNationEventTick = -1;
    this._newsLimiter = createNewsRateLimiter();
    this._lastIncomeSoundAt = -Infinity;
    this.mp = null;
    this.localCompanyId = null;
    this.onMonth = () => {};
    this.subscribe();
    if (typeof window !== 'undefined') window.__app = this;
  }

  /** Subscribe to game events (sounds, floating income, news). */
  subscribe() {
    subscribeAppEvents(this);
  }

  /** Remove our game event listeners. */
  unsubscribe() {
    unsubscribeAppEvents(this);
  }

  /**
   * Register a listener notified whenever `setGame()` replaces the active Game instance.
   * @param {(nextGame:any, prevGame:any)=>void} fn
   * @returns {()=>void} unsubscribe function
   */
  onGameChanged(fn) {
    if (typeof fn !== 'function') return () => {};
    this._gameChangedListeners.add(fn);
    return () => { this._gameChangedListeners.delete(fn); };
  }

  /**
   * Register a listener notified whenever `setSpeed()` changes the simulation speed.
   * @param {(speed:number, opts:any)=>void} fn
   * @returns {()=>void} unsubscribe function
   */
  onSpeedChanged(fn) {
    if (typeof fn !== 'function') return () => {};
    this._speedChangedListeners.add(fn);
    return () => { this._speedChangedListeners.delete(fn); };
  }

  /**
   * Cleanly tear down the App controller: clear active tool, unsubscribe game events,
   * close all floating windows, clear registered listeners, and release `window.__app` if owned.
   */
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.setTool(null);
    this.unsubscribe();
    this.wm?.closeAll?.({ includeSticky: true });
    this._gameChangedListeners.clear();
    this._speedChangedListeners.clear();
    if (typeof window !== 'undefined' && window.__app === this) {
      delete window.__app;
    }
  }

  /**
   * Replace the running game (new game / load). Closes windows and resets tools.
   * @param {any} game
   */
  setGame(game) {
    const prevGame = this.game;
    this.setTool(null);
    this.selectedNationBuildingId = null;
    this.wm.closeAll({ includeSticky: true }); // pinned windows too: they would show the previous game's data
    this.unsubscribe();
    this.game = game;
    watchIssueCommands(game);
    this.renderer.setGame(game);
    this.renderer.overlay.selection = null;
    this.renderer.overlay.catchment = null;
    this.renderer.overlay.selectedVehicleId = null;
    this.followId = null;
    this.selectedStationId = null;
    this._lastPlayedNationEventTick = -1;
    this._newsLimiter.reset();
    this._lastIncomeSoundAt = -Infinity;
    this.minimap.lastBase = -Infinity;
    if (typeof window !== 'undefined') {
      window.__game = game;
      window.__app = this;
    }
    this.subscribe();
    showPendingEnginePreview(this); // a preview offer saved mid-offer is shown again
    this.centerOnInterest();
    // scenario editor maps start paused (time does not run while editing)
    if (game.state && game.state.editor) this.speed = 0;
    if (this.mp && typeof this.mp.onGameReplaced === 'function') this.mp.onGameReplaced(game);
    for (const fn of Array.from(this._gameChangedListeners)) {
      fn(game, prevGame);
    }
    this.ui.refreshToolbar();
  }

  /**
   * Start a fresh game.
   * @param {{seed?:number,width?:number,height?:number,townCount?:number,startYear?:number,industryCount?:number}} opts
   */
  async newGame(opts) {
    const companyColour = opts && opts.companyColour; // New Game colour choice: applied after creation, never passed to the generator
    if (companyColour) { opts = { ...opts }; delete opts.companyColour; }
    // OpenTTD new-game settings: remembered Settings-window choices apply to every new game (not editor)
    opts = carryOverNewGameSettings(opts, loadNewGameSettings());
    const game = await runWithLoading(buildingLabel(opts && opts.scenario), () => this.GameClass.create(opts));
    if (companyColour) game.setCompanyColour(companyColour);
    this.setGame(game);
    if (loadGamePrefs().pauseOnNewGame && !game.state.editor) this.setSpeed(0); // OpenTTD pause_on_newgame (browser pref)
    this.toast(`New game started (seed ${game.state.seed})`, 'good');
    if (game.state.history10k && game.state.history10k.enabled) this.open('history10k'); // Singularity campaign guide
  }

  /** True when connected to a multiplayer room as a non-host guest (skips local autosave). */
  isMultiplayerGuest() {
    return !!(this.mp && typeof this.mp.isGuest === 'function' && this.mp.isGuest());
  }

  /**
   * Load a packed multiplayer snapshot string into a fresh Game instance.
   * @param {string} snapshotStr
   * @param {{silent?:boolean}} [opts]
   */
  async loadSnapshot(snapshotStr, opts = {}) {
    const state = parseState(snapshotStr);
    const game = new this.GameClass(state);
    this.setGame(game);
    if (!opts.silent) unlockAutosaveSlot();
    return game;
  }

  /**
   * Load a game from a serialized string.
   * @param {string} data
   * @returns {Promise<boolean>} ok
   */
  async loadFromString(data) {
    try {
      const game = await this.GameClass.deserializeAsync(data);
      const fromEditor = !!game.state.editor;
      this.setGame(game);
      unlockAutosaveSlot(); // a successful load proves the session healthy again
      if (fromEditor) {
        if (typeof document !== 'undefined' && document.body && typeof openConfirm === 'function') {
          openConfirm({
            question: 'This save is a Scenario Editor map. Play Scenario as a fresh company, or Cancel to Continue Editing?',
            yesText: 'Play Scenario',
            onYes: () => {
              const r = game.playScenario();
              if (r && r.ok) {
                this.setGame(game);
                this.setSpeed(1);
                this.toast('Scenario loaded: play mode, fresh company', 'good');
              }
            },
          });
        } else {
          game.playScenario();
          this.setGame(game);
          this.setSpeed(1);
          this.toast('Scenario loaded: play mode, fresh company', 'good');
        }
      } else {
        this.toast('Game loaded', 'good');
      }
      return true;
    } catch (err) {
      if (!logger.warn('app', 'Load failed', err)) console.warn('Load failed', err);
      this.toast('Could not load save: ' + (err && err.message ? err.message : 'invalid data'), 'error');
      play('error');
      return false;
    }
  }

  /** Centre the camera on the largest town, nation startTile, else the map centre. */
  centerOnInterest() {
    const s = this.game.state;
    const towns = Array.isArray(s.towns) ? s.towns.slice().sort((a, b) => b.population - a.population) : [];
    if (towns.length) this.centerOn(towns[0].x, towns[0].y);
    else if (s.nation?.startTile && Number.isFinite(s.nation.startTile.x) && Number.isFinite(s.nation.startTile.y)) {
      this.centerOn(s.nation.startTile.x, s.nation.startTile.y);
    } else this.centerOn(s.map.width / 2, s.map.height / 2);
  }

  /**
   * Centre camera on a tile.
   * @param {number} x
   * @param {number} y
   */
  centerOn(x, y) {
    const t = this.game.inBounds(Math.round(x), Math.round(y)) ? this.game.tile(Math.round(x), Math.round(y)) : null;
    this.renderer.camera.centerOn(x, y, t ? t.height : 0);
  }

  /**
   * Arm a Nation building blueprint for on-map placement.
   * @param {string|null} buildingId
   */
  onSelectNationBuilding(buildingId) {
    this.selectedNationBuildingId = buildingId || null;
    const hover = this.renderer?.overlay?.hover || null;
    if (buildingId) {
      if (this.tool?.id === 'nationBuilding') {
        this.tool.selectBuilding?.(buildingId);
        if (hover) this.tool.move?.(hover);
        this.ui?.updateHint?.();
      } else {
        this.setTool('nationBuilding');
      }
    } else if (this.tool?.id === 'nationBuilding') {
      this.setTool(null);
    }
  }

  /**
   * Activate a tool by id (toggles off if already active), a tool object, or null.
   * @param {string|import('./tools/index.js').Tool|null} t
   */
  setTool(t) {
    const next = typeof t === 'string' ? this.tools[t] : t;
    if (this.tool) this.tool.cancel();
    this.tool = next && next !== this.tool ? next : null;
    if (this.tool) {
      this.splineBuildTool?.disarm?.();
      this.rtsController?.setPendingBuild?.(null);
      this.civRtsHud?.update?.();
    }
    if (this.tool && typeof this.tool.activate === 'function') this.tool.activate();
    syncBuilderDock(this, this.tool?.id ?? null);
    const ov = this.renderer.overlay;
    ov.preview = null;
    if (!this.tool) this.refreshSelectionCatchment();
    else ov.catchment = null;
    this.ui.updateHint();
    this.ui.refreshToolbar();
  }

  /**
   * Set simulation speed (0 = pause).
   * @param {number} s
   * @param {{fromNetwork?:boolean}} [opts]
   */
  setSpeed(s, opts = {}) {
    if (this.game && this.game.state && this.game.state.editor) s = 0; // scenario editor: time stays paused
    if (!opts.fromNetwork && this.mp && typeof this.mp.isActiveGame === 'function' && this.mp.isActiveGame()) {
      this.mp.requestSpeed(s);
      return;
    }
    if (s > 0) this.prevSpeed = s;
    this.speed = s;
    this.ui.refreshToolbar();
    for (const fn of Array.from(this._speedChangedListeners)) {
      fn(this.speed, opts);
    }
  }

  /**
   * Hold-Tab fast forward (input.js): while on, the loop runs at the fastest speed (4x); paused stays paused.
   * Not saved; release restores the chosen speed (this.speed is never changed).
   * @param {boolean} on
   */
  setFastForward(on) {
    if (this.mp?.isActiveGame?.()) {
      this.fastForward = false;
      return;
    }
    this.fastForward = !!on;
  }

  /** Speed the simulation loop runs at (fast forward overrides the chosen speed while held). */
  effectiveSpeed() {
    return this.speed > 0 && this.fastForward ? FAST_FORWARD_SPEED : this.speed;
  }

  /** Toggle pause. */
  togglePause() {
    this.setSpeed(this.speed === 0 ? this.prevSpeed || 1 : 0);
  }

  /**
   * Handle a command result: toast on failure, sound + cost popup on success.
   * @param {{ok:boolean,error?:string,cost?:number}|undefined} res
   * @param {{x?:number,y?:number,sound?:string,quiet?:boolean}} [o]
   * @returns {boolean} ok
   */
  exec(res, o = {}) {
    if (!res || !res.ok) {
      this.toast((res && res.error) || 'Not possible', 'error', true);
      play('error');
      return false;
    }
    if (o.sound) {
      const spatial = typeof o.x === 'number' && typeof o.y === 'number' ? { x: o.x, y: o.y, minGain: 0.35 } : undefined;
      play(/** @type {any} */ (o.sound), spatial);
    }
    if (!o.quiet && res.cost && typeof o.x === 'number' && !(this.game.state && this.game.state.editor)) {
      this.renderer.addFloatingText(o.x, o.y, signedMoney(-res.cost), '#fca5a5');
    }
    this.minimap.lastBase = -Infinity;
    // area-scoped invalidation (renderer): chunk rebuild + net/heights only where the command touched;
    // a command with no known area keeps the full invalidation fallback.
    const cmdArea = res.area || null; // command-reported area (terrain-changing commands refresh heights)
    const area = cmdArea || o.area || null; // renderer-only hint (line/station tools) for chunk invalidation
    if (cmdArea && this.renderer.heights) this.renderer.heights.refreshArea(cmdArea.x0, cmdArea.y0, cmdArea.x1, cmdArea.y1);
    this.renderer.invalidateGround(area);
    return true;
  }

  /**
   * Show a toast.
   * @param {string} text
   * @param {'error'|'info'|'good'} [kind]
   * @param {boolean} [nearCursor]
   */
  toast(text, kind = 'info', nearCursor = false, ms, extraOpts) {
    return this.toasts.show(text, kind, { nearCursor, ms, ...(extraOpts || {}) });
  }

  /**
   * Show a news item as the news popup (toast, as on arrival) and centre the view on its location.
   * Used by arrival news, the status-bar ticker and the 'last message' hotkey.
   * @param {any} n news item
   * @param {boolean} [centre] centre on the item's location when it has one
   * @param {{groupKey?:string|null, dedupKey?:string, cooldownMs?:number}} [extraOpts]
   */
  showNewsPopup(n, centre = true, extraOpts) {
    this.toast(
      localizeMoneyText(n.text, currentCurrency()),
      n.kind === 'bad' ? 'error' : n.kind === 'good' ? 'good' : 'info',
      false,
      6000,
      extraOpts,
    );
    if (centre && typeof n.x === 'number') this.centerOn(n.x, n.y);
  }

  /** 'Last message' hotkey: show the newest visible item, then each older one on repeat (wraps to the newest). */
  showLastNews() {
    const prefs = loadNewsPrefs();
    const n = nextLastNews(this.game.state.news, this.lastNewsItem || null, (it) => newsLevel(prefs, newsCategoryOf(it)) !== 'off');
    if (!n) { this.toast('No news yet', 'info'); return; }
    this.lastNewsItem = n;
    this.showNewsPopup(n);
  }

  /** @param {number} id */
  findVehicle(id) {
    return this.game.state.vehicles.find((v) => v.id === id) || null;
  }

  /** @param {number} id */
  findStation(id) {
    return this.game.state.stations.find((s) => s.id === id) || null;
  }

  /** @param {number} id */
  findDepot(id) {
    return this.game.state.depots.find((d) => d.id === id) || null;
  }

  /** @param {number} id */
  findTown(id) {
    return this.game.state.towns.find((t) => t.id === id) || null;
  }

  /** @param {number} id */
  findIndustry(id) {
    return this.game.state.industries.find((i) => i.id === id) || null;
  }

  /**
   * Hit-test Nation buildings and construction sites covering tile `(x, y)`.
   * @param {number} x
   * @param {number} y
   * @returns {{kind:'building'|'site', item:any, def:any}|null}
   */
  findNationStructureAt(x, y) {
    return findNationStructureAt(this.game?.state, x, y);
  }

  /**
   * Demolish a Nation building or construction site by id, show toast, and refresh UI/map.
   * Delegates to `nationConstruction.demolishNationStructure(state, id)` when exported.
   * @param {number|string} id
   */
  demolishNationStructure(id) {
    const state = this.game?.state;
    if (!state || id == null) {
      return { ok: false, reason: 'invalid_state', error: 'Missing game state or structure id' };
    }
    const preBuilding = Array.isArray(state.nationBuildings)
      ? state.nationBuildings.find((b) => b && b.id === id)
      : null;
    const preSite = !preBuilding && Array.isArray(state.nationConstructionSites)
      ? state.nationConstructionSites.find((s) => s && s.id === id)
      : null;
    const preItem = preBuilding || preSite || null;

    let res;
    if (typeof nationConstruction.demolishNationStructure === 'function') {
      res = nationConstruction.demolishNationStructure(state, id);
    } else {
      let removed = null;
      let kind = null;
      const bList = Array.isArray(state.nationBuildings) ? state.nationBuildings : [];
      const bi = bList.findIndex((b) => b && b.id === id);
      if (bi >= 0) {
        removed = bList.splice(bi, 1)[0];
        kind = 'nation';
      } else {
        const sList = Array.isArray(state.nationConstructionSites) ? state.nationConstructionSites : [];
        const si = sList.findIndex((s) => s && s.id === id);
        if (si >= 0) {
          removed = sList.splice(si, 1)[0];
          kind = 'nation_site';
        }
      }
      res = removed
        ? { ok: true, kind, removed }
        : { ok: false, reason: 'not_found', error: 'Nation structure not found' };
    }

    if (res && res.ok) {
      const removed = res.removed || res.building || res.site || preItem || null;
      const bid = res.buildingId || removed?.buildingId;
      const name = (bid && nationConstruction.NATION_BUILDING_BY_ID?.[bid]?.name) || bid || 'Nation structure';
      const isSite = res.kind === 'nation_site' || (!res.kind && Boolean(preSite || res.site));
      const defaultMsg = isSite ? `Cancelled ${name} site` : `Demolished ${name}`;
      this.toast(res.message || defaultMsg, 'info');
      if (this.minimap) this.minimap.lastBase = -Infinity;
      this.renderer?.invalidateGround?.();
      this.refreshWindows();
    } else {
      this.toast((res && (res.message || res.error)) || 'Could not demolish structure', 'error');
    }
    return res;
  }

  /**
   * Open a named window (see windows/index.js).
   * Returns the FloatingWindow synchronously when cached, a Promise while lazy-loading,
   * or null if unknown.
   * @param {string} name
   * @param {any} [arg]
   */
  open(name, arg) {
    play('click');
    return openWindow(this, name, arg);
  }

  /**
   * Inspect a tile: depots/stations open directly; Nation buildings/sites and other tiles open tileInfo.
   * @param {number} x
   * @param {number} y
   * @param {boolean} [forceInfo] always open the info window (Query tool)
   */
  inspectTile(x, y, forceInfo = false) {
    if (!this.game.inBounds(x, y)) return;
    const b = this.game.tile(x, y).building;
    if (b && b.type === 'hq') return this.open('finances'); // T31: the HQ opens the company window
    if (!forceInfo && b) {
      if (b.type === 'depot') return this.open('depot', b.depotId);
      if (b.type === 'station' && b.kind === 'airport' && b.part === 'hangar' && b.depotId != null) return this.open('depot', b.depotId);
      if (b.type === 'station' && b.kind === 'waypoint') return this.open('waypoint', b.stationId);
      if (b.type === 'station') return this.open('station', b.stationId);
      if (b.type === 'industry') return this.open('industry', b.industryId);
    }
    const nationHit = this.findNationStructureAt(x, y);
    if (nationHit) {
      return this.open('tileInfo', { x, y, nationStructure: nationHit });
    }
    return this.open('tileInfo', { x, y });
  }

  /**
   * Select a station (show catchment while no tool is active).
   * @param {number|null} id
   */
  selectStation(id) {
    this.selectedStationId = id;
    this.refreshSelectionCatchment();
  }

  /** Recompute catchment / selection overlays for the selected station. */
  refreshSelectionCatchment() {
    const ov = this.renderer.overlay;
    const st = this.selectedStationId !== null ? this.findStation(this.selectedStationId) : null;
    if (!st) {
      ov.selection = null;
      if (!this.tool) ov.catchment = null;
      return;
    }
    ov.selection = st.tiles.map((t) => ({ x: t.x, y: t.y }));
    if (!this.tool) {
      try { ov.catchment = this.game.catchmentTiles(st.id) || null; } catch { ov.catchment = null; }
    }
  }

  /**
   * Follow a vehicle with the camera (null to stop).
   * @param {number|null} id
   */
  follow(id) {
    this.followId = id;
    this.renderer.overlay.selectedVehicleId = id;
  }

  /** Refresh all open windows and trigger Nation Mode audio/toast events if new. */
  refreshWindows() {
    this.wm?.updateAll?.();
    this.checkNationAudioEvents();
  }

  /**
   * Play Nation Mode era fanfare, research chime, construction foley, and toasts for
   * `_lastNationResearchEvent` and any queued entries in `state._nationEvents`.
   */
  checkNationAudioEvents() {
    checkNationAudioEvents(this);
  }

  /** Per-frame camera follow update. */
  updateFollow() {
    if (this.followId === null) return;
    const v = this.findVehicle(this.followId);
    if (!v) {
      this.followId = null;
      if (this.renderer && this.renderer.overlay) this.renderer.overlay.selectedVehicleId = null;
      return;
    }
    let segs = null;
    try { segs = this.game.getVehicleSegments(v); } catch { segs = null; }
    const s = segs && segs[0];
    const p = this.renderer.tileCenterScreen(s ? s.x : v.tx, s ? s.y : v.ty);
    if (v.kind === 'aircraft') {
      p.y -= ((s && s.alt) || v.alt || 0) * 60;
    }
    this.renderer.camera.x = p.x;
    this.renderer.camera.y = p.y;
    this.renderer.camera.clamp();
  }
}
