/**
 * AutosaveController: encapsulates the periodic rotating-ring autosave, pause/hidden-tab
 * Continue-slot save, real-time interval autosave, and beforeunload save with clean teardown.
 */
import { getSetting } from '../../../simulation/core/settings.js';
import { saveToSlotAsync, saveToSlot, slotMeta } from './storage.js';
import { autosaveSlotLocked, allAutosavesSuspended } from './autosaveGuard.js';
import {
  AUTOSAVE_SLOTS,
  advanceAutosaveCounter,
  autosaveIntervalMs,
  loadAutosavePrefs,
  pickAutosaveSlot,
} from '../../prefs/autosavePrefs.js';
import { titleMenuOpen } from '../../windows/system/titleMenu.js';
import { isEraDispatchModalOpen } from '../../windows/civ/eraDispatchModal.js';

const SLOW_SAVE_MS = 50; // longest slice above this = a save that was not sliced (sync fallback): clamp to yearly
const SLOW_SAVE_INTERVAL = 12;

/** A dialog or the title menu is open: no timed save now. */
function defaultModalOpen() {
  return (
    titleMenuOpen() ||
    isEraDispatchModalOpen() ||
    (typeof document !== 'undefined' && !!document.querySelector?.('.tm-overlay, section.prompt'))
  );
}

/** Run fn in browser idle time (its own task, not in the frame that ran the monthly game logic). */
function defaultWhenIdle(fn) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 3000 });
  else setTimeout(fn, 50);
}

export class AutosaveController {
  /**
   * @param {any} app
   * @param {{
   *   saveToSlotAsync?: typeof saveToSlotAsync,
   *   saveToSlot?: typeof saveToSlot,
   *   slotMeta?: typeof slotMeta,
   *   autosaveSlotLocked?: typeof autosaveSlotLocked,
   *   loadAutosavePrefs?: typeof loadAutosavePrefs,
   *   getSetting?: typeof getSetting,
   *   modalOpen?: () => boolean,
   *   whenIdle?: (fn: () => void) => void,
   *   now?: () => number,
   *   doc?: Document | EventTarget | null,
   *   win?: Window | EventTarget | null,
   * }} [opts]
   */
  constructor(app, opts = {}) {
    this.app = app;
    /** Warns once per session when browser storage quota is exceeded. */
    this.autosaveWarned = false;
    this.autosaveBusy = false;
    /** Longest main-thread slice/block of the last autosave (ms). */
    this.lastSerializeMs = 0;
    /** Game months since the last timed autosave (Settings > autosave interval; 0 = off). */
    this.monthsSinceSave = 0;
    /** A month ended since the Continue slot was written (pause / hidden tab save it). */
    this.dirty = false;
    this._now = opts.now || (() => Date.now());
    /** Real-time autosave (OpenTTD gui.autosave_interval game setting): last trigger time (ms). */
    this.lastAutosaveMs = this._now();
    this._disposed = false;

    this._saveToSlotAsync = opts.saveToSlotAsync || saveToSlotAsync;
    this._saveToSlot = opts.saveToSlot || saveToSlot;
    this._slotMeta = opts.slotMeta || slotMeta;
    // a suspended session (Battle Lab viewer) writes no slot at all: the ring is covered in autosave()
    this._autosaveSlotLocked = opts.autosaveSlotLocked || (() => autosaveSlotLocked() || allAutosavesSuspended());
    this._loadAutosavePrefs = opts.loadAutosavePrefs || loadAutosavePrefs;
    this._getSetting = opts.getSetting || getSetting;
    this._modalOpen = opts.modalOpen || defaultModalOpen;
    this._whenIdle = opts.whenIdle || defaultWhenIdle;
    this._doc = 'doc' in opts ? opts.doc : (typeof document !== 'undefined' ? document : null);
    this._win = 'win' in opts ? opts.win : (typeof window !== 'undefined' ? window : null);

    this._ac = new AbortController();
    const { signal } = this._ac;

    this._unsubSpeed = typeof app?.onSpeedChanged === 'function'
      ? app.onSpeedChanged((speed) => this.onSpeedChanged(speed))
      : null;

    if (this._doc && typeof this._doc.addEventListener === 'function') {
      this._doc.addEventListener('visibilitychange', () => {
        if (this._doc.hidden && this.dirty) this.saveContinue();
      }, { signal });
    }
    if (this._win && typeof this._win.addEventListener === 'function') {
      this._win.addEventListener('beforeunload', () => {
        this.saveOnUnload();
      }, { signal });
    }
  }

  _scheduleIdle(fn) {
    this._whenIdle(() => {
      if (!this._disposed) fn();
    });
  }

  /**
   * Timed autosave into the rotating ring (auto-1..3, oldest overwritten). Compression runs in a worker;
   * skipped while a save is in flight. Never in the scenario editor or while a modal is open.
   */
  autosave() {
    const app = this.app;
    if (this._disposed || this.autosaveBusy || !app?.game || app.game.state?.editor || app.isMultiplayerGuest?.() || this._modalOpen() || allAutosavesSuspended()) {
      return;
    }
    this.autosaveBusy = true;
    const metas = AUTOSAVE_SLOTS.map((slot) => {
      const m = this._slotMeta(slot);
      return m ? { slot, savedAt: m.savedAt } : null;
    });
    const slot = pickAutosaveSlot(metas);
    const stats = {};
    // SV: serialise in time slices (sim held, commands blocked until the snapshot exists); stats.maxSliceMs = longest main-thread slice
    const pending = this._saveToSlotAsync(slot, app.game, stats);
    // longest main-thread block of the whole save: serialise slices, postMessage pieces (SV)
    pending.then(() => {
      this.lastSerializeMs = Math.max(stats.maxSliceMs ?? 0, stats.maxBlockMs ?? 0);
    }, () => {});
    pending
      .then((r) => {
        if (r && !r.ok && r.quota && !this.autosaveWarned) {
          this.autosaveWarned = true;
          app.toast?.('Autosave skipped: save too large for browser storage', 'error');
        }
      }, () => {})
      .finally(() => {
        this.autosaveBusy = false;
      });
  }

  /** Continue slot ('autosave'): written on pause / hidden tab; not periodic. Skipped in the editor. */
  saveContinue() {
    const app = this.app;
    if (
      this._disposed ||
      this.autosaveBusy ||
      !app?.game ||
      app.game.state?.editor ||
      app.isMultiplayerGuest?.() ||
      !this.dirty ||
      this._autosaveSlotLocked()
    ) {
      return;
    }
    this.dirty = false;
    this.autosaveBusy = true;
    this._saveToSlotAsync('autosave', app.game)
      .then((r) => {
        // the pause/hidden-tab save failed: keep the dirty flag so a later save is attempted
        if (r && r.ok === false) this.dirty = true;
      }, () => {
        this.dirty = true;
      })
      .finally(() => {
        this.autosaveBusy = false;
      });
  }

  /** Synchronous Continue-slot save on page unload. */
  saveOnUnload() {
    const app = this.app;
    if (
      this._disposed ||
      !app?.game ||
      app.game.state?.editor ||
      app.isMultiplayerGuest?.() ||
      this._autosaveSlotLocked()
    ) {
      return;
    }
    this._saveToSlot('autosave', app.game);
  }

  /** Month ended: count it against the Settings interval (off = never); a due save runs in idle time. */
  onMonth() {
    if (this._disposed) return;
    this.dirty = true;
    // Saves run in slices of ~8 ms (SV): the periodic interval is only clamped to yearly when a block
    // was too long for a smooth frame (lastSerializeMs = longest slice of the last save). Pause,
    // hidden-tab and close saves still run.
    const want = this._loadAutosavePrefs().interval;
    const interval = want && this.lastSerializeMs > SLOW_SAVE_MS ? Math.max(want, SLOW_SAVE_INTERVAL) : want;
    const r = advanceAutosaveCounter(interval, this.monthsSinceSave);
    this.monthsSinceSave = r.months;
    if (r.due) this._scheduleIdle(() => this.autosave());
  }

  /** Speed changed: when paused with unsaved monthly progress, flush Continue slot in idle time. */
  onSpeedChanged(speed) {
    if (this._disposed) return;
    if (speed === 0 && this.dirty && !this.app?.isMultiplayerGuest?.()) {
      this._scheduleIdle(() => this.saveContinue());
    }
  }

  /** OpenTTD gui.autosave_interval: real-time periodic save to 'autosave' slot (called each frame). */
  checkRealtime(nowMs = this._now()) {
    const app = this.app;
    if (this._disposed) return;
    const iv = autosaveIntervalMs(this._getSetting(app?.game && app.game.state, 'autosaveInterval'));
    if (
      iv > 0 &&
      !this.autosaveBusy &&
      app?.game &&
      !app.game.state?.editor &&
      !app.isMultiplayerGuest?.() &&
      !this._autosaveSlotLocked() &&
      !this._modalOpen()
    ) {
      if (nowMs - this.lastAutosaveMs >= iv) {
        this.lastAutosaveMs = nowMs;
        this.autosaveBusy = true;
        this._saveToSlotAsync('autosave', app.game).finally(() => {
          this.autosaveBusy = false;
        });
      }
    }
  }

  /** Remove visibilitychange/beforeunload listeners and App speed subscription. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._ac.abort();
    if (typeof this._unsubSpeed === 'function') {
      this._unsubSpeed();
      this._unsubSpeed = null;
    }
  }
}

export function createAutosaveController(app, opts) {
  return new AutosaveController(app, opts);
}
