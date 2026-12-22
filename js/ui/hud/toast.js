/**
 * Transient toast messages (errors, confirmations) shown near the cursor or above the status bar.
 * Supports deduplication, burst coalescing by groupKey, cooldown suppression, and a strict
 * stack cap so rapid bursts never overwhelm the screen.
 */
import { el } from '../core/dom.js';

const DEFAULT_MS = 2200;
const FADE_MS = 400;
const DEFAULT_MAX_VISIBLE = 3;

/** @type {Toasts|null} */
let activeToasts = null;

/**
 * Dismiss the most recently shown active toast from the active (or supplied) Toasts manager.
 * @param {Toasts|null} [instance]
 * @returns {boolean} true if a toast was dismissed
 */
export function dismissTopToast(instance = activeToasts) {
  if (instance && typeof instance.dismissTop === 'function') {
    return instance.dismissTop();
  }
  return false;
}

export class Toasts {
  /**
   * @param {HTMLElement} container
   * @param {{maxVisible?:number, now?:()=>number, setTimer?:typeof setTimeout, clearTimer?:typeof clearTimeout, createEl?:(kind:string, text:string)=>HTMLElement}} [opts]
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.lastX = -1;
    this.lastY = -1;
    this.maxVisible = Number.isFinite(opts.maxVisible) && opts.maxVisible > 0 ? Math.floor(opts.maxVisible) : DEFAULT_MAX_VISIBLE;
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this._setTimer = typeof opts.setTimer === 'function' ? opts.setTimer : (fn, ms) => setTimeout(fn, ms);
    this._clearTimer = typeof opts.clearTimer === 'function' ? opts.clearTimer : (id) => clearTimeout(id);
    this._createEl = typeof opts.createEl === 'function'
      ? opts.createEl
      : (kind, text) => el('div.toast.' + kind, {
        role: kind === 'error' ? 'alert' : 'status',
        'aria-live': kind === 'error' ? 'assertive' : 'polite',
        title: 'Click or press Esc to dismiss',
        text,
      });
    /** @type {Array<{el:HTMLElement, dedupKey:string, groupKey:string|null, baseText:string, count:number, fadeTimer:any, removeTimer:any}>} */
    this._active = [];
    /** @type {Map<string, number>} dedupKey -> last shown timestamp */
    this._recent = new Map();
    activeToasts = this;
  }

  /**
   * Dismiss the most recently shown active toast.
   * @returns {boolean} true if a toast was dismissed
   */
  dismissTop() {
    if (this._active.length === 0) return false;
    const top = this._active[this._active.length - 1];
    top.el.remove();
    return true;
  }

  /**
   * Remember the last pointer position (viewport CSS px relative to container).
   * @param {number} x
   * @param {number} y
   */
  setCursor(x, y) {
    this.lastX = x;
    this.lastY = y;
  }

  /**
   * Show a toast (or coalesce into an active duplicate / group toast).
   * @param {string} text
   * @param {'error'|'info'|'good'|'warn'} [kind]
   * @param {{nearCursor?:boolean, ms?:number, dedupKey?:string, groupKey?:string|null, cooldownMs?:number}} [opts]
   * @returns {HTMLElement|null} the toast element (remove() it to hide early), or null if suppressed by cooldown
   */
  show(text, kind = 'error', opts = {}) {
    activeToasts = this;
    const ms = opts.ms || DEFAULT_MS;
    const now = this._now();
    const isCursor = !!(opts.nearCursor && this.lastX >= 0);
    const dedupKey = opts.dedupKey || `${kind}:${text}`;
    const groupKey = opts.groupKey || null;

    if (!isCursor) {
      // 1. Coalesce exact duplicate already on screen
      const exact = this._active.find((e) => e.dedupKey === dedupKey);
      if (exact) {
        exact.count += 1;
        exact.el.textContent = `${exact.baseText} (×${exact.count})`;
        this._schedule(exact, ms);
        this._recent.set(dedupKey, now);
        return exact.el;
      }

      // 2. Coalesce burst in the same groupKey (e.g. multiple arrival or construction toasts)
      if (groupKey) {
        const grouped = this._active.find((e) => e.groupKey === groupKey);
        if (grouped) {
          grouped.count += 1;
          grouped.baseText = text;
          grouped.el.textContent = `${text} (+${grouped.count - 1} more)`;
          this._schedule(grouped, ms);
          this._recent.set(dedupKey, now);
          return grouped.el;
        }
      }

      // 3. Optional cooldown suppression for recently dismissed identical toasts
      if (opts.cooldownMs > 0) {
        const prev = this._recent.get(dedupKey);
        if (prev !== undefined && now - prev < opts.cooldownMs) return null;
      }
    }

    const t = this._createEl(kind, text);
    const cursorHost = isCursor
      ? ((this.container && (this.container.parentElement || (typeof this.container.closest === 'function' ? this.container.closest('#viewport') : null))) || this.container)
      : this.container;
    if (isCursor) {
      t.classList.add('at-cursor');
      const hostW = (cursorHost && cursorHost.clientWidth) || (this.container && this.container.clientWidth) || 0;
      const rawLeft = hostW > 0 ? Math.min(hostW - 220, this.lastX + 16) : (this.lastX + 16);
      t.style.left = Math.max(4, rawLeft) + 'px';
      t.style.top = Math.max(4, this.lastY - 36) + 'px';
    }
    cursorHost.appendChild(t);

    const entry = {
      el: t,
      dedupKey,
      groupKey: isCursor ? null : groupKey,
      baseText: text,
      count: 1,
      fadeTimer: null,
      removeTimer: null,
    };

    // Wrap remove() so manual early removal cleans up timers and active tracking
    const origRemove = typeof t.remove === 'function' ? t.remove.bind(t) : () => {};
    let removed = false;
    t.remove = () => {
      if (removed) return;
      removed = true;
      this._clearTimers(entry);
      const idx = this._active.indexOf(entry);
      if (idx >= 0) this._active.splice(idx, 1);
      origRemove();
    };
    if (typeof t.addEventListener === 'function') {
      t.addEventListener('click', () => t.remove());
    }

    this._active.push(entry);
    if (!isCursor) {
      this._recent.set(dedupKey, now);
    }
    while (this._active.length > this.maxVisible) {
      this._active[0].el.remove();
    }

    this._schedule(entry, ms);
    return t;
  }

  _clearTimers(entry) {
    if (entry.fadeTimer != null) { this._clearTimer(entry.fadeTimer); entry.fadeTimer = null; }
    if (entry.removeTimer != null) { this._clearTimer(entry.removeTimer); entry.removeTimer = null; }
  }

  _schedule(entry, ms) {
    this._clearTimers(entry);
    if (entry.el.classList && typeof entry.el.classList.remove === 'function') {
      entry.el.classList.remove('fade');
    }
    const fadeDelay = Math.max(0, ms - FADE_MS);
    entry.fadeTimer = this._setTimer(() => {
      if (entry.el.classList && typeof entry.el.classList.add === 'function') {
        entry.el.classList.add('fade');
      }
    }, fadeDelay);
    entry.removeTimer = this._setTimer(() => entry.el.remove(), ms);
  }
}
