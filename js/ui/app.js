/**
 * App: the UI controller that ties a Game to the renderer, windows, tools and sounds.
 * Owns the active tool, simulation speed and game event subscriptions. Never mutates
 * game.state directly — only calls Game commands.
 */
import { newsDisplay, newsLevel, loadNewsPrefs } from './newsPrefs.js';
import { newsCategoryOf } from '../simulation/news.js';
import { WindowManager } from './windowManager.js';
import { Toasts } from './toast.js';
import { createTools } from './tools/index.js';
import { openWindow } from './windows/index.js';
import { signedMoney, money } from './format.js';
import { play, playVehicle } from '../audio/sfx.js';
import { runWithLoading, buildingLabel } from './loading.js';
import { checkBankruptcy } from './bankruptcy.js';
import { openEnginePreviewDialog, closeEnginePreviewDialog, showPendingEnginePreview } from './enginePreviewDialog.js';
import { touchIssues } from './diagCache.js';
import { localizeMoneyText } from './newsMoney.js';
import { nextLastNews } from './lastNews.js';
import { currentCurrency } from './units.js';
import { loadNewGameSettings, carryOverNewGameSettings } from './newGamePrefs.js';
import { loadGamePrefs } from './gamePrefs.js';
import { logger } from './logger.js';
import { unlockAutosaveSlot } from './autosaveGuard.js';

/** Game commands that change orders, vehicles, stations or track: they mark the Issues scan stale. */
/** Speed while Tab is held (OpenTTD fast forward = the fastest speed). */
const FAST_FORWARD_SPEED = 4;
export const ISSUE_COMMANDS = ['setIndustryProduction', 'buildRail', 'buildTunnel', 'buildRoadTunnel', 'buildRoadBridge', 'buildLandBridge', 'buildTram', 'buildRoad',
  'buildRailPath', 'buildRoadPath', 'demolish', 'convertRail', 'convertRoad', 'buildSignal', 'pasteBlueprint', 'buildSignalRun', 'buildSignalSection', 'toggleOneWay', 'cycleSignalType', 'flipSignal',
  'removeSignal', 'convertSignal', 'buildRailStation', 'buildRoadStop', 'buildDepot', 'buildAirport', 'buildDock', 'buildShipDepot', 'buildBuoy', 'buildRailWaypoint', 'buildRoadWaypoint',
  'buildCanal', 'buildLock', 'buyVehicle', 'setGroupColour', 'setGroupFlag', 'setTypeColour', 'setVehicleColour', 'setOrders', 'modifyOrder', 'skipToOrder', 'startVehicle', 'stopVehicle', 'sendToDepot', 'sendForService', 'massSendToDepot',
  'sellVehicle', 'reverseVehicle', 'forceTrainProceed', 'turnRoadVehicle', 'massStartStop', 'cloneVehicle', 'refitVehicle', 'addWagons', 'removeWagons', 'addWagonModel', 'addEngine', 'removeEngine',
  'sellWagon', 'moveWagon', 'reorderWagon', 'unshareOrders', 'copyOrders', 'clearOrderBackup', 'setServiceInterval', 'setAutoreplace', 'setAutoreplaceWhenOld', 'setGroupAutoreplace', 'clearGroupAutoreplace', 'setGroupAutoreplaceWhenOld', 'setGroupKeepLength', 'setOrderStop', 'setOrderStopAt', 'setOrderTimetable', 'changeOrderTimes',
  'setTimetableAutofill', 'resetLateness', 'renameStation', 'moveStationSign', 'renameDepot', 'renameWaypoint', 'renameEngine', 'renamePresident', 'renameCompany', 'setCompanyManagerFace', 'setAirportClosed', 'moveSign', 'buildHQ', 'buildObject', 'setLoanAutopay',
  'expandTown', 'deleteTown', 'demolishIndustry'];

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
    this.onMonth = () => {};
    this.subscribe();
    if (typeof window !== 'undefined') window.__app = this;
  }

  /** Subscribe to game events (sounds, floating income, news). */
  subscribe() {
    const g = this.game;
    const on = (ev, fn) => { g.on(ev, fn); this.subs.push([ev, fn]); };
    on('levelCrossingClosed', () => play('crossing'));
    on('income', (e) => {
      if (!e || typeof e.x !== 'number') return;
      const amt = e.amount || 0;
      this.renderer.addFloatingText(e.x, e.y, signedMoney(amt), amt >= 0 ? '#4ade80' : '#f87171');
      if (amt > 0) play('income');
    });
    on('vehicleArrived', () => playVehicle('ding'));
    on('news', (n) => {
      const d = newsDisplay(newsLevel(loadNewsPrefs(), newsCategoryOf(n)));
      if (d.sound) play('news');
      if (d.flash) this.ui.onNews(n);
      this.lastNewsItem = null; // a new item restarts the 'last message' cycle at the newest
      if (d.toast) this.showNewsPopup(n, false);
    });
    on('disaster', (e) => { // disasters.js: smoke burst at the crash / collision point
      if (!e || typeof e.x !== 'number' || !this.renderer || !this.renderer.smoke) return;
      const p = this.renderer.tileCenterScreen(e.x, e.y);
      for (let k = 0; k < 14; k++) this.renderer.smoke.emit(p.x, p.y, 4 + (k % 4), k % 2 === 0);
    });
    on('crash', (e) => { // planeCrash.js: explosion of smoke at the crash tile
      if (!e || typeof e.x !== 'number' || !this.renderer || !this.renderer.smoke) return;
      const p = this.renderer.tileCenterScreen(e.x, e.y);
      for (let k = 0; k < 14; k++) this.renderer.smoke.emit(p.x, p.y, 4 + (k % 4), k % 2 === 0);
    });
    on('goal', (g) => {
      play('news');
      this.toast(`Goal complete: ${g.title}! +${money(g.reward)}`, 'good', false, 6000);
    });
    on('month', () => { this.onMonth(); checkBankruptcy(this); });
    on('enginePreview', (e) => { if (e && e.modelId) openEnginePreviewDialog(this, e.modelId); });
    on('enginePreviewClosed', () => closeEnginePreviewDialog());
  }

  /** Remove our game event listeners. */
  unsubscribe() {
    for (const [ev, fn] of this.subs) {
      try { this.game.off(ev, fn); } catch { /* ignore */ }
    }
    this.subs = [];
  }

  /**
   * Replace the running game (new game / load). Closes windows and resets tools.
   * @param {any} game
   */
  setGame(game) {
    this.setTool(null);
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
    this.minimap.lastBase = -Infinity;
    window.__game = game;
    if (typeof window !== 'undefined') window.__app = this;
    this.subscribe();
    showPendingEnginePreview(this); // a preview offer saved mid-offer is shown again
    this.centerOnInterest();
    // scenario editor maps start paused (time does not run while editing)
    if (game.state && game.state.editor) this.speed = 0;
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
  }

  /**
   * Load a game from a serialized string.
   * @param {string} data
   * @returns {boolean} ok
   */
  async loadFromString(data) {
    try {
      const game = await this.GameClass.deserializeAsync(data);
      // a saved scenario-editor map opens in play mode: a fresh company on its start year
      const fromEditor = !!game.state.editor;
      if (fromEditor) game.playScenario();
      this.setGame(game);
      if (fromEditor) this.setSpeed(1);
      unlockAutosaveSlot(); // a successful load proves the session healthy again
      this.toast(fromEditor ? 'Scenario loaded: play mode, fresh company' : 'Game loaded', 'good');
      return true;
    } catch (err) {
      if (!logger.warn('app', 'Load failed', err)) console.warn('Load failed', err);
      this.toast('Could not load save: ' + (err && err.message ? err.message : 'invalid data'), 'error');
      play('error');
      return false;
    }
  }

  /** Centre the camera on the largest town, else the map centre. */
  centerOnInterest() {
    const s = this.game.state;
    const towns = s.towns.slice().sort((a, b) => b.population - a.population);
    if (towns.length) this.centerOn(towns[0].x, towns[0].y);
    else this.centerOn(s.map.width / 2, s.map.height / 2);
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
   * Activate a tool by id (toggles off if already active), a tool object, or null.
   * @param {string|import('./tools/index.js').Tool|null} t
   */
  setTool(t) {
    const next = typeof t === 'string' ? this.tools[t] : t;
    if (this.tool) this.tool.cancel();
    this.tool = next && next !== this.tool ? next : null;
    // Plant trees: the build-trees picker (type + mode) is open while that tool is active (OpenTTD BuildTreesWindow)
    if (this.tool?.id === 'plant') this.open('plantTrees');
    else if (this.wm?.windows?.has('plantTrees')) this.wm.close('plantTrees');
    // Smart builder coordination: keep only one active builder open, docked top-left,
    // and auto-shade open builders when returning to query or idle (null) so the map opens up.
    const activeId = this.tool?.id ?? null;
    const closeIfOpen = (wid) => {
      if (this.wm?.isOpen ? this.wm.isOpen(wid) : this.wm?.windows?.has(wid)) {
        this.wm?.close?.(wid);
      }
    };
    if (activeId === 'road') {
      closeIfOpen('railBuilder');
      closeIfOpen('buildingCatalog');
      let rb = this.wm?.windows?.get('roadBuilder') || null;
      if (!rb) rb = this.open('roadBuilder') || this.wm?.windows?.get('roadBuilder') || null;
      else if (rb.shaded) rb.setShaded?.(false);
      if (rb) {
        this.wm?.anchorWindow?.(rb, 'top-left');
        this.wm?.focus?.(rb);
      }
    } else if (activeId === 'rail') {
      closeIfOpen('roadBuilder');
      closeIfOpen('buildingCatalog');
      let rb = this.wm?.windows?.get('railBuilder') || null;
      if (!rb) rb = this.open('railBuilder') || this.wm?.windows?.get('railBuilder') || null;
      else if (rb.shaded) rb.setShaded?.(false);
      if (rb) {
        this.wm?.anchorWindow?.(rb, 'top-left');
        this.wm?.focus?.(rb);
      }
    } else if (activeId === 'cityBuilding') {
      closeIfOpen('roadBuilder');
      closeIfOpen('railBuilder');
      let bc = this.wm?.windows?.get('buildingCatalog') || null;
      if (!bc) bc = this.open('buildingCatalog') || this.wm?.windows?.get('buildingCatalog') || null;
      else if (bc.shaded) bc.setShaded?.(false);
      if (bc) {
        this.wm?.anchorWindow?.(bc, 'top-left');
        this.wm?.focus?.(bc);
      }
    } else if (activeId === 'query' || activeId === null) {
      for (const bid of ['roadBuilder', 'railBuilder', 'buildingCatalog']) {
        const bw = this.wm?.windows?.get(bid);
        if (bw && !bw.shaded) bw.setShaded?.(true);
      }
    }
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
   */
  setSpeed(s) {
    if (this.game && this.game.state && this.game.state.editor) s = 0; // scenario editor: time stays paused
    if (s > 0) this.prevSpeed = s;
    this.speed = s;
    this.ui.refreshToolbar();
  }

  /**
   * Hold-Tab fast forward (input.js): while on, the loop runs at the fastest speed (4x); paused stays paused.
   * Not saved; release restores the chosen speed (this.speed is never changed).
   * @param {boolean} on
   */
  setFastForward(on) {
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
    if (o.sound) play(/** @type {any} */ (o.sound));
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
  toast(text, kind = 'info', nearCursor = false, ms) {
    return this.toasts.show(text, kind, { nearCursor, ms });
  }

  /**
   * Show a news item as the news popup (toast, as on arrival) and centre the view on its location.
   * Used by arrival news, the status-bar ticker and the 'last message' hotkey.
   * @param {any} n news item
   * @param {boolean} [centre] centre on the item's location when it has one
   */
  showNewsPopup(n, centre = true) {
    this.toast(localizeMoneyText(n.text, currentCurrency()), n.kind === 'bad' ? 'error' : n.kind === 'good' ? 'good' : 'info', false, 6000);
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
   * Open a named window (see windows/index.js).
   * @param {string} name
   * @param {any} [arg]
   */
  open(name, arg) {
    play('click');
    return openWindow(this, name, arg);
  }

  /**
   * Inspect a tile: depots/stations open directly; otherwise the tile info window.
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
    this.open('tileInfo', { x, y });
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

  /** Per-frame camera follow update. */
  updateFollow() {
    if (this.followId === null) return;
    const v = this.findVehicle(this.followId);
    if (!v) { this.followId = null; return; }
    let segs = null;
    try { segs = this.game.getVehicleSegments(v); } catch { segs = null; }
    const s = segs && segs[0];
    const p = this.renderer.tileCenterScreen(s ? s.x : v.tx, s ? s.y : v.ty);
    this.renderer.camera.x = p.x;
    this.renderer.camera.y = p.y;
    this.renderer.camera.clamp();
  }
}
