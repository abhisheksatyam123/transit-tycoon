/**
 * App: the UI controller that ties a Game to the renderer, windows, tools and sounds.
 * Owns the active tool, simulation speed and game event subscriptions. Never mutates
 * game.state directly — only calls Game commands.
 */
import { newsDisplay, newsLevel, loadNewsPrefs, createNewsRateLimiter } from './newsPrefs.js';
import { newsCategoryOf } from '../simulation/news.js';
import { WindowManager } from './windowManager.js';
import { Toasts } from './toast.js';
import { createTools } from './tools/index.js';
import { openWindow } from './windows/index.js';
import { openEraDispatchModal } from './windows/eraDispatchModal.js';
import { signedMoney, money } from './format.js';
import { play, playVehicle } from '../audio/sfx.js';
import { KIND_EXPLOSION, KIND_BRAKE_SPARK, KIND_SPARK, KIND_DARK } from '../renderer/particles.js';
import { isFxOn, isReduceMotion } from '../renderer/vehicleFx.js';
import {
  playEraAdvanceFanfare,
  playResearchCompleteChime,
  playNationConstructionSfx,
} from '../audio/nationSfx.js';
import { NATION_ERA_BY_ID, NATION_TECH_BY_ID } from '../config/nationEras.js';
import { getCurrentNationEra } from '../simulation/nationProgress.js';
import * as nationConstruction from '../simulation/nationConstruction.js';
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
import { parseState } from '../simulation/save.js';
import { recordGameEnd } from './highscore.js';
import { openConfirm } from './modal.js';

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
    const g = this.game;
    const on = (ev, fn) => { g.on(ev, fn); this.subs.push([ev, fn]); };
    on('levelCrossingClosed', (e) => {
      let spatial;
      if (e && typeof e.x === 'number' && typeof e.y === 'number') {
        spatial = { x: e.x, y: e.y };
      } else if (e && typeof e.i === 'number' && g.state && g.state.map && g.state.map.width > 0) {
        const w = g.state.map.width;
        spatial = { x: e.i % w, y: Math.floor(e.i / w) };
      }
      play('crossing', spatial);
    });
    on('income', (e) => {
      if (!e || typeof e.x !== 'number') return;
      const amt = e.amount || 0;
      this.renderer.addFloatingText(e.x, e.y, signedMoney(amt), amt >= 0 ? '#4ade80' : '#f87171');
      if (amt > 0) {
        const v = e.vehicleId != null ? this.findVehicle(e.vehicleId) : null;
        if (!v || v.ownerId == null) {
          const now = Date.now();
          if (now - this._lastIncomeSoundAt >= 400) {
            this._lastIncomeSoundAt = now;
            play('income', { x: e.x, y: e.y });
          }
        }
      }
    });
    on('vehicleArrived', (e) => {
      if (e && e.vehicle && e.vehicle.ownerId != null) return;
      const src = (e && e.vehicle && typeof e.vehicle.x === 'number') ? e.vehicle
        : (e && e.station && typeof e.station.x === 'number') ? e.station
        : null;
      playVehicle('ding', src ? { x: src.x, y: src.y } : undefined);
    });
    on('news', (n) => {
      const d = newsDisplay(newsLevel(loadNewsPrefs(), newsCategoryOf(n)));
      const eff = this._newsLimiter.decide(n, d);
      if (eff.sound) play('news');
      if (eff.flash) this.ui.onNews(n);
      if (d.flash || d.toast) this.lastNewsItem = null; // visible item restarts the 'last message' cycle at the newest
      if (eff.toast) this.showNewsPopup(n, false, eff.groupKey ? { groupKey: eff.groupKey } : undefined);
    });
    on('disaster', (e) => { // disasters.js: smoke burst at the crash / collision point
      if (!e || typeof e.x !== 'number' || !this.renderer || !this.renderer.smoke) return;
      const p = this.renderer.tileCenterScreen(e.x, e.y);
      for (let k = 0; k < 14; k++) this.renderer.smoke.emit(p.x, p.y, 4 + (k % 4), k % 2 === 0);
    });
    on('crash', (e) => { // planeCrash.js / collisionSim.js: explosion + sparks + smoke + SFX
      if (!e || typeof e.x !== 'number') return;
      play(e.severity === 'minor' ? 'crash_minor' : 'crash_major', { x: e.x, y: e.y });
      if (!this.renderer || !this.renderer.smoke || !isFxOn()) return;
      const p = this.renderer.tileCenterScreen(e.x, e.y);
      const smoke = this.renderer.smoke;
      const isMinor = e.severity === 'minor';
      if (isReduceMotion()) {
        for (let k = 0; k < (isMinor ? 3 : 6); k++) smoke.add(p.x, p.y, 3 + (k % 3), KIND_DARK, 1.4);
        return;
      }
      const fireCount = isMinor ? 3 : 10;
      const sparkCount = isMinor ? 4 : 12;
      const smokeCount = isMinor ? 4 : 10;
      for (let k = 0; k < fireCount; k++) smoke.add(p.x, p.y, 2.5 + (k % 3) * 0.8, KIND_EXPLOSION, 0.7 + (k % 3) * 0.15);
      for (let k = 0; k < sparkCount; k++) smoke.add(p.x, p.y, 1.4 + (k % 2) * 0.5, k % 2 === 0 ? KIND_BRAKE_SPARK : KIND_SPARK, 0.45 + (k % 3) * 0.1);
      for (let k = 0; k < smokeCount; k++) smoke.add(p.x, p.y, 4 + (k % 4), KIND_DARK, 1.8 + (k % 3) * 0.4);
    });
    on('goal', (g) => {
      play('news');
      const rewardText = g && g.reward > 0 ? ` +${money(g.reward)}` : '';
      this.toast(`Goal complete: ${g.title}!${rewardText}`, 'good', false, 6000);
    });
    on('ageUp', (e) => {
      const isLocal = ((e?.companyId ?? null) === (this.localCompanyId ?? null));
      const state = this.game && this.game.state;
      const age = (e && e.age) ? e.age : e;
      const autoTownUnlocked = !!(
        e?.autoTownEvolutionUnlocked ||
        (isLocal && age?.index === 4 && state?.settings?.manualTownEvolutionUntilInfoAge)
      );
      if (!isLocal && !e?.autoTownEvolutionUnlocked) return;
      const ageName = (age && (age.name || (age.roman ? `Age ${age.roman}` : ''))) || 'a new Age';
      const isAge6 = !!(age && (age.index === 5 || age.roman === 'VI' || age.id === 'ai_robotics_age'));
      if (isLocal) {
        playEraAdvanceFanfare(age?.index ?? 1);
        this.toast(`Entered ${ageName}!`, isAge6 ? 'age6' : 'good', false, 7000);
        openEraDispatchModal(this, { age, prevAge: e?.prevAge || null, autoTownEvolutionUnlocked: autoTownUnlocked });
      }
      if (autoTownUnlocked) {
        this.toast('Information Age reached — automatic town evolution is now unlocked!', 'good', false, 8000);
      }
      if (isLocal && isAge6 && typeof document !== 'undefined' && document.body) {
        const prev = document.querySelector('.age6-unlock-banner');
        if (prev) {
          if (typeof prev._dismiss === 'function') prev._dismiss();
          else if (prev.parentNode) prev.parentNode.removeChild(prev);
        }
        const banner = document.createElement('div');
        banner.className = 'age6-unlock-banner';
        banner.setAttribute('role', 'status');
        banner.setAttribute('aria-live', 'polite');
        banner.title = 'Click or press Esc to dismiss';
        const icon = document.createElement('span');
        icon.className = 'age6-unlock-banner-icon';
        icon.textContent = 'VI';
        const body = document.createElement('div');
        body.className = 'age6-unlock-banner-body';
        const title = document.createElement('div');
        title.className = 'age6-unlock-banner-title';
        title.textContent = 'AGE VI UNLOCKED — AI & ROBOTICS AGE';
        const sub = document.createElement('div');
        sub.className = 'age6-unlock-banner-sub';
        sub.textContent = (age && age.desc) || 'Autonomous pods, cargo drones, eVTOLs, neural maglev & eco-arcologies are now online.';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'age6-unlock-banner-close';
        closeBtn.setAttribute('aria-label', 'Dismiss Age VI unlock banner');
        closeBtn.textContent = '×';
        body.appendChild(title);
        body.appendChild(sub);
        banner.appendChild(icon);
        banner.appendChild(body);
        banner.appendChild(closeBtn);
        let dismissed = false;
        const onBannerKey = (ev) => {
          if (ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            dismiss();
          }
        };
        const dismiss = () => {
          if (dismissed) return;
          dismissed = true;
          clearTimeout(timer);
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('keydown', onBannerKey, true);
          }
          if (banner.parentNode) banner.parentNode.removeChild(banner);
        };
        banner._dismiss = dismiss;
        const timer = setTimeout(dismiss, 8000);
        closeBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          dismiss();
        });
        banner.addEventListener('click', dismiss);
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('keydown', onBannerKey, true);
        }
        document.body.appendChild(banner);
      }
    });
    on('objective', (e) => {
      if (!e || e.status === 'active') return;
      recordGameEnd(g.state, e.status);
      this.open('objective');
    });
    on('month', () => { this.onMonth(); checkBankruptcy(this); });
    on('enginePreview', (e) => { if (e && e.modelId) openEnginePreviewDialog(this, e.modelId); });
    on('enginePreviewClosed', () => closeEnginePreviewDialog());
    on('vehicleReplaced', (e) => {
      if (e && e.oldId != null && e.newId != null && this.followId === e.oldId) {
        this.follow(e.newId);
      }
    });
  }

  /** Remove our game event listeners. */
  unsubscribe() {
    for (const [ev, fn] of this.subs) {
      try { this.game.off(ev, fn); } catch { /* ignore */ }
    }
    this.subs = [];
    if (typeof document !== 'undefined') {
      const banner = document.querySelector?.('.age6-unlock-banner');
      if (banner) {
        if (typeof banner._dismiss === 'function') banner._dismiss();
        else if (banner.parentNode) banner.parentNode.removeChild(banner);
      }
    }
  }

  /**
   * Replace the running game (new game / load). Closes windows and resets tools.
   * @param {any} game
   */
  setGame(game) {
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
    window.__game = game;
    if (typeof window !== 'undefined') window.__app = this;
    this.subscribe();
    showPendingEnginePreview(this); // a preview offer saved mid-offer is shown again
    this.centerOnInterest();
    // scenario editor maps start paused (time does not run while editing)
    if (game.state && game.state.editor) this.speed = 0;
    if (this.mp && typeof this.mp.onGameReplaced === 'function') this.mp.onGameReplaced(game);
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
   * @returns {boolean} ok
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
    if (this.tool && typeof this.tool.activate === 'function') this.tool.activate();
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
      closeIfOpen('nationBuildPalette');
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
      closeIfOpen('nationBuildPalette');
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
      closeIfOpen('nationBuildPalette');
      let bc = this.wm?.windows?.get('buildingCatalog') || null;
      if (!bc) bc = this.open('buildingCatalog') || this.wm?.windows?.get('buildingCatalog') || null;
      else if (bc.shaded) bc.setShaded?.(false);
      if (bc) {
        this.wm?.anchorWindow?.(bc, 'top-left');
        this.wm?.focus?.(bc);
      }
    } else if (activeId === 'nationBuilding') {
      closeIfOpen('roadBuilder');
      closeIfOpen('railBuilder');
      closeIfOpen('buildingCatalog');
      let np = this.wm?.windows?.get('nationBuildPalette') || null;
      if (!np) np = this.open('nationBuildPalette') || this.wm?.windows?.get('nationBuildPalette') || null;
      else if (np.shaded) np.setShaded?.(false);
      if (np) {
        this.wm?.anchorWindow?.(np, 'top-left');
        this.wm?.focus?.(np);
      }
    } else if (activeId === 'query' || activeId === null) {
      for (const bid of ['roadBuilder', 'railBuilder', 'buildingCatalog', 'nationBuildPalette']) {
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
    const state = this.game?.state;
    if (!state) return null;
    const checkList = (list, kind) => {
      if (!Array.isArray(list)) return null;
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item) continue;
        const def = nationConstruction.NATION_BUILDING_BY_ID?.[item.buildingId] || null;
        const fp = Array.isArray(item.footprint)
          ? item.footprint
          : (Array.isArray(def?.footprint) ? def.footprint : [1, 1]);
        const fw = Math.max(1, fp[0] | 0);
        const fh = Math.max(1, fp[1] | 0);
        if (x >= item.x && x < item.x + fw && y >= item.y && y < item.y + fh) {
          return { kind, item, def };
        }
      }
      return null;
    };
    return checkList(state.nationBuildings, 'building')
      || checkList(state.nationConstructionSites, 'site');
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
    const state = this.game?.state;
    if (!state) return;

    const ev = state._lastNationResearchEvent;
    if (ev && typeof ev.tick === 'number' && ev.tick !== this._lastPlayedNationEventTick) {
      this._lastPlayedNationEventTick = ev.tick;
      if (ev.newEra) {
        const eraIdx = typeof ev.newEra === 'object'
          ? (ev.newEra.index ?? 1)
          : (NATION_ERA_BY_ID[ev.newEra]?.index ?? 1);
        const eraName = typeof ev.newEra === 'object'
          ? (ev.newEra.name || ev.newEra.id || 'New Era')
          : (NATION_ERA_BY_ID[ev.newEra]?.name || ev.newEra);
        playEraAdvanceFanfare(eraIdx);
        this.toast(`Era Advanced: ${eraName}!`, 'good', false, 6000);
      } else if (ev.unlockedTech) {
        playResearchCompleteChime();
        const techName = ev.unlockedTech.name || NATION_TECH_BY_ID[ev.unlockedTech.id]?.name || ev.unlockedTech.id || 'Technology';
        this.toast(`Research complete: ${techName}`, 'good', false, 5000);
      }
    }

    if (!Array.isArray(state._nationEvents) || state._nationEvents.length === 0) return;
    const queued = state._nationEvents.splice(0, state._nationEvents.length);
    for (let i = 0; i < queued.length; i++) {
      const item = queued[i];
      if (!item || typeof item !== 'object') continue;
      const type = item.type || item.kind || '';

      if (type === 'construction_completed' && Array.isArray(item.buildings)) {
        const fallbackEraId = item.eraId || getCurrentNationEra(state)?.id || 'stone';
        let playedSfx = false;
        for (let j = 0; j < item.buildings.length; j++) {
          const b = item.buildings[j];
          if (!b || typeof b !== 'object') continue;
          const def = b.buildingId ? nationConstruction.NATION_BUILDING_BY_ID?.[b.buildingId] : null;
          const name = b.name || b.buildingName || def?.name || b.buildingId || 'Building';
          const eraId = b.eraId || def?.eraId || fallbackEraId;
          if (!playedSfx) {
            const spatial = typeof b.x === 'number' && typeof b.y === 'number' ? { x: b.x, y: b.y, minGain: 0.35 } : null;
            playNationConstructionSfx(eraId, null, spatial);
            playedSfx = true;
          }
          this.toast(`Completed ${name}`, 'good', false, 5000, { groupKey: 'nation:construction' });
        }
      } else if (type === 'building_completed' || type === 'construction_complete' || type === 'construction_completed' || type === 'buildingComplete') {
        const def = item.buildingId ? nationConstruction.NATION_BUILDING_BY_ID?.[item.buildingId] : null;
        const name = item.name || item.buildingName || def?.name || item.buildingId || 'Building';
        const eraId = item.eraId || def?.eraId || getCurrentNationEra(state)?.id || 'stone';
        const spatial = typeof item.x === 'number' && typeof item.y === 'number' ? { x: item.x, y: item.y, minGain: 0.35 } : null;
        playNationConstructionSfx(eraId, null, spatial);
        this.toast(item.message || `Completed ${name}`, 'good', false, 5000, { groupKey: 'nation:construction' });
      } else if (type === 'power_brownout' || type === 'brownout' || type === 'power_restored' || type === 'power_grid') {
        const isBrownout =
          type === 'power_brownout' ||
          type === 'brownout' ||
          item.brownout === true ||
          (typeof item.ratio === 'number' && item.ratio < 1);
        if (isBrownout) {
          play('error');
          const pct = typeof item.ratio === 'number' ? Math.round(item.ratio * 100) : null;
          this.toast(
            item.message || (pct != null ? `Power brownout: grid at ${pct}% capacity` : 'Power brownout: demand exceeds generation'),
            'error',
            false,
            6000,
          );
        } else {
          this.toast(item.message || 'Power grid restored to full capacity', 'good', false, 4500);
        }
      } else if (type === 'milestones_unlocked' && Array.isArray(item.milestones)) {
        let playedChime = false;
        for (let j = 0; j < item.milestones.length; j++) {
          const m = item.milestones[j];
          if (!m || typeof m !== 'object') continue;
          const title = m.title || m.name || m.id || 'Milestone';
          const rp = typeof m.rpBonus === 'number' && m.rpBonus > 0 ? ` (+${m.rpBonus} RP)` : '';
          if (!playedChime) {
            playResearchCompleteChime();
            playedChime = true;
          }
          this.toast(`Milestone: ${title}${rp}`, 'good', false, 5500, { groupKey: 'nation:milestone' });
        }
      } else if (type === 'chronicle_milestone' || type === 'chronicle' || type === 'milestone' || type === 'milestones_unlocked') {
        const title = item.title || item.name || item.id || 'Chronicle Milestone';
        const rp = typeof item.rpBonus === 'number' && item.rpBonus > 0 ? ` (+${item.rpBonus} RP)` : '';
        playResearchCompleteChime();
        this.toast(item.message || `Milestone: ${title}${rp}`, 'good', false, 5500, { groupKey: 'nation:milestone' });
      } else if (type === 'era_advance' || type === 'era_advanced') {
        const eraIdx = typeof item.eraIndex === 'number'
          ? item.eraIndex
          : (NATION_ERA_BY_ID[item.eraId]?.index ?? 1);
        const eraName = item.eraName || item.name || NATION_ERA_BY_ID[item.eraId]?.name || item.eraId || 'New Era';
        playEraAdvanceFanfare(eraIdx);
        this.toast(item.message || `Era Advanced: ${eraName}!`, 'good', false, 6000);
      } else if (type === 'tech_unlocked' || type === 'research_complete') {
        const techName = item.techName || item.name || NATION_TECH_BY_ID[item.techId]?.name || item.techId || 'Technology';
        playResearchCompleteChime();
        this.toast(item.message || `Research complete: ${techName}`, 'good', false, 5000);
      } else if (item.message) {
        this.toast(item.message, item.severity === 'error' ? 'error' : item.severity === 'good' ? 'good' : 'info', false, 5000);
      }
    }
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
