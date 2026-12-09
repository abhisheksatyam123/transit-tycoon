/**
 * Floating window manager: draggable, closable, z-ordered windows with periodic refresh.
 * A window is created from a spec whose `build(body, win)` returns an optional `update()`
 * function; update() is called on every refresh tick and must patch the DOM in place
 * (so scroll positions and focused inputs survive).
 */
import { el } from './dom.js';
import { logger } from './logger.js';

/** Margin (px) used for anchored dock positions inside #windows. */
const ANCHOR_MARGIN = 12;
/** Minimum breathing-room margin (px) when clamping windows into the viewport. */
const CLAMP_MARGIN = 8;

/**
 * @typedef {'top-left'|'top-right'|'bottom-left'} WindowAnchor
 */

/**
 * @typedef {Object} WindowSpec
 * @property {string} title
 * @property {number} [width]
 * @property {string} [className]
 * @property {WindowAnchor} [anchor]
 * @property {(body:HTMLElement, win:FloatingWindow)=>(void|(()=>void))} build
 * @property {()=>void} [onClose]
 */

/**
 * @typedef {Object} FloatingWindow
 * @property {string} id
 * @property {HTMLElement} root
 * @property {HTMLElement} header
 * @property {HTMLElement} body
 * @property {HTMLElement} titleEl
 * @property {(()=>void)|null} update
 * @property {boolean} shaded rolled up to the title bar (UI-only; not saved)
 * @property {boolean} sticky kept open by closeTop/closeAll (UI-only; not saved)
 * @property {HTMLElement} shadeBtn
 * @property {HTMLElement} stickBtn
 * @property {(on:boolean)=>void} setShaded
 * @property {(on:boolean)=>void} setSticky
 * @property {(t:string)=>void} setTitle
 * @property {()=>void} close
 * @property {WindowSpec} spec
 */

/** Counter for unique window title ids (aria-labelledby). */
let winSeq = 0;

export class WindowManager {
  /**
   * @param {HTMLElement} container
   */
  constructor(container) {
    this.container = container;
    /** @type {Map<string, FloatingWindow>} */
    this.windows = new Map();
    /** @type {Map<string, HTMLElement|null>} element focused before each window opened */
    this.openers = new Map();
    this.z = 10;
    this.cascade = 0;
    this._onResize = () => this.clampAll();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this._onResize);
    }
  }

  /**
   * Current UI scale factor (--ui-scale CSS variable), defaulting to 1.
   * @returns {number}
   */
  _uiScale() {
    if (typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.documentElement) {
      const val = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale'));
      if (Number.isFinite(val) && val > 0) return val;
    }
    return 1;
  }

  /**
   * Viewport width and height in unzoomed container pixels.
   * @returns {{vw:number, vh:number}}
   */
  _viewportSize() {
    const k = this._uiScale();
    const rawW = (this.container && this.container.clientWidth)
      || (typeof window !== 'undefined' ? window.innerWidth : 0)
      || 1024;
    const rawH = (this.container && this.container.clientHeight)
      || (typeof window !== 'undefined' ? window.innerHeight : 0)
      || 768;
    return { vw: rawW / k, vh: rawH / k };
  }

  /**
   * Compute anchor coordinates for a window inside the container.
   * @param {WindowAnchor} anchor
   * @param {number} w
   * @param {number} h
   * @returns {{x:number, y:number}|null}
   */
  _anchorCoords(anchor, w, h) {
    const { vw, vh } = this._viewportSize();
    if (anchor === 'top-left') {
      return { x: ANCHOR_MARGIN, y: ANCHOR_MARGIN };
    }
    if (anchor === 'top-right') {
      return { x: Math.max(ANCHOR_MARGIN, vw - w - ANCHOR_MARGIN), y: ANCHOR_MARGIN };
    }
    if (anchor === 'bottom-left') {
      return { x: ANCHOR_MARGIN, y: Math.max(ANCHOR_MARGIN, vh - h - ANCHOR_MARGIN) };
    }
    return null;
  }

  /**
   * Dock a floating window to a named anchor ('top-left' | 'top-right' | 'bottom-left')
   * and clamp it within the visible viewport.
   * @param {FloatingWindow} win
   * @param {WindowAnchor} anchor
   */
  anchorWindow(win, anchor) {
    if (!win || !win.root || !anchor) return;
    const w = win.root.offsetWidth || parseFloat(win.root.style.width) || win.spec?.width || 320;
    const h = win.root.offsetHeight || (win.shaded ? 36 : 240);
    const coords = this._anchorCoords(anchor, w, h);
    if (!coords) return;
    win.root.style.left = coords.x + 'px';
    win.root.style.top = coords.y + 'px';
    this.clampToViewport(win);
  }

  /**
   * Open (or focus, if already open) a window.
   * @param {string} id unique key (e.g. 'vehicle:12')
   * @param {WindowSpec} spec
   * @param {{x?:number,y?:number,anchor?:WindowAnchor}} [pos]
   * @returns {FloatingWindow|null} null when build() threw: the window is closed (its onClose runs) and
   *   not registered, so a later open() of the same id builds it again instead of returning a broken window
   */
  open(id, spec, pos) {
    const anchor = (pos && pos.anchor) || (spec && spec.anchor) || null;
    const existing = this.windows.get(id);
    if (existing) {
      if (existing.shaded && typeof existing.setShaded === 'function') existing.setShaded(false);
      if (anchor) this.anchorWindow(existing, anchor);
      else this.clampToViewport(existing);
      this.focus(existing);
      return existing;
    }
    const titleEl = el('span.win-title', { id: 'win-title-' + (++winSeq), text: spec.title });
    // Title bar buttons, OpenTTD order (WWT_SHADEBOX, WWT_STICKYBOX, then close). Close stays last so the
    // controls keep that order and never overlap the title on narrow (phone) layouts.
    const shadeBtn = el('button.win-btn.win-shade', { type: 'button', title: 'Shade (roll up)', 'aria-label': 'Shade ' + spec.title, 'aria-pressed': 'false', text: '▾' });
    const stickBtn = el('button.win-btn.win-stick', { type: 'button', title: 'Pin (keep open on Esc / close all)', 'aria-label': 'Pin ' + spec.title, 'aria-pressed': 'false', text: '⚑' });
    const closeBtn = el('button.win-close.win-btn', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close ' + spec.title, text: '×' });
    const header = el('div.win-header', null, titleEl, el('div.win-ctrls', null, shadeBtn, stickBtn, closeBtn));
    const body = el('div.win-body');
    const root = el('section.win.hud-surface' + (spec.className ? '.' + spec.className : ''), { role: 'dialog', tabindex: '-1', 'aria-labelledby': titleEl.id }, header, body);
    if (spec.width) root.style.width = spec.width + 'px';
    /** Shade (roll up): hide the body, keep the title bar, position and width. */
    const setShaded = (on) => {
      const was = win.shaded;
      win.shaded = !!on;
      root.classList.toggle('shaded', win.shaded);
      root.classList.toggle('win-shaded', win.shaded);
      body.hidden = win.shaded;
      shadeBtn.setAttribute('aria-pressed', win.shaded ? 'true' : 'false');
      shadeBtn.setAttribute('aria-label', (win.shaded ? 'Unshade ' : 'Shade ') + titleEl.textContent);
      shadeBtn.title = win.shaded ? 'Unshade (roll down)' : 'Shade (roll up)';
      shadeBtn.textContent = win.shaded ? '▴' : '▾';
      // Shaded windows skip periodic refreshes (body hidden); refresh once on roll-down so it is current.
      if (was && !win.shaded && win.update) this.safeUpdate(win);
    };
    /** Sticky (pin): closeTop/closeAll skip this window; the close button still closes it. */
    const setSticky = (on) => {
      win.sticky = !!on;
      root.classList.toggle('sticky', win.sticky);
      stickBtn.setAttribute('aria-pressed', win.sticky ? 'true' : 'false');
      stickBtn.setAttribute('aria-label', (win.sticky ? 'Unpin ' : 'Pin ') + titleEl.textContent);
      stickBtn.title = win.sticky ? 'Unpin (close with Esc / close all)' : 'Pin (keep open on Esc / close all)';
    };
    /** @type {FloatingWindow} */
    const win = {
      id, root, header, body, titleEl, spec, update: null, shaded: false, sticky: false,
      shadeBtn, stickBtn, setShaded, setSticky,
      setTitle: (t) => {
        if (titleEl.textContent !== t) titleEl.textContent = t;
        closeBtn.setAttribute('aria-label', 'Close ' + t);
        shadeBtn.setAttribute('aria-label', (win.shaded ? 'Unshade ' : 'Shade ') + t);
        stickBtn.setAttribute('aria-label', (win.sticky ? 'Unpin ' : 'Pin ') + t);
      },
      close: () => this.close(id),
    };
    closeBtn.addEventListener('click', () => this.close(id));
    shadeBtn.addEventListener('click', () => setShaded(!win.shaded));
    stickBtn.addEventListener('click', () => setSticky(!win.sticky));
    header.addEventListener('dblclick', (e) => {
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('button')) return;
      setShaded(!win.shaded);
    });
    root.addEventListener('pointerdown', () => this.focus(win));
    this.makeDraggable(win, header);
    this.container.appendChild(root);
    const { vw, vh } = this._viewportSize();
    const w = spec.width || 320;
    const h = root.offsetHeight || 240;
    const anchored = anchor ? this._anchorCoords(anchor, w, h) : null;
    const hasExplicitPos = !!(pos && (pos.x !== undefined || pos.y !== undefined));
    const x = pos && pos.x !== undefined
      ? pos.x
      : (anchored ? anchored.x : Math.max(8, Math.min(vw - w - 8, 80 + (this.cascade % 8) * 26)));
    let y = pos && pos.y !== undefined
      ? pos.y
      : (anchored ? anchored.y : Math.max(8, Math.min(vh - 120, 20 + (this.cascade % 8) * 26)));
    // Narrow screens: the sheet is capped at 100dvh-12px (css/windows.css), so anchor it at the top
    // edge; a cascaded top (66px) would push its bottom past the viewport.
    if (!(pos && pos.y !== undefined) && !anchored && vw <= 640) y = 8;
    if (!anchored && !hasExplicitPos) this.cascade++;
    root.style.left = x + 'px';
    root.style.top = y + 'px';
    // Capture opener before spec.build() potentially focuses a child control inside the window.
    const opener = typeof document !== 'undefined' ? /** @type {HTMLElement|null} */ (document.activeElement) : null;
    this.windows.set(id, win);
    this.focus(win);
    let upd;
    try {
      upd = spec.build(body, win);
    } catch (err) {
      if (!logger.warn('window', `Window ${id} failed to build; closed`, err)) console.error(`Window ${id} failed to build; closed`, err);
      this.close(id);
      return null;
    }
    win.update = typeof upd === 'function' ? upd : null;
    if (win.update) this.safeUpdate(win);
    if (anchor === 'bottom-left' && !(pos && pos.y !== undefined)) {
      const builtH = root.offsetHeight || h;
      const reAnchored = this._anchorCoords(anchor, w, builtH);
      if (reAnchored) root.style.top = reAnchored.y + 'px';
    }
    this.clampToViewport(win);
    // keyboard/screen-reader users land inside the new dialog; remember the opener to return to on close
    if (!this.openers.has(id)) this.openers.set(id, opener);
    if (typeof root.contains !== 'function' || !root.contains(document.activeElement)) {
      root.focus({ preventScroll: true });
    }
    return win;
  }

  /**
   * Bring a window to the front and mark it as the active window.
   * @param {FloatingWindow} win
   */
  focus(win) {
    win.root.style.zIndex = String(++this.z);
    for (const w of this.windows.values()) {
      const active = w === win;
      w.root.classList.toggle('focused', active);
      w.root.classList.toggle('win-active', active);
    }
  }

  /**
   * Alias for focus() accepting either a FloatingWindow or its window id.
   * @param {FloatingWindow|string} winOrId
   */
  bringToFront(winOrId) {
    const win = typeof winOrId === 'string' ? this.windows.get(winOrId) : winOrId;
    if (win) this.focus(win);
  }

  /**
   * Close a window by id.
   * @param {string} id
   */
  close(id) {
    const win = this.windows.get(id);
    if (!win) return;
    const wasActive = win.root.classList.contains('win-active') || win.root.classList.contains('focused');
    this.windows.delete(id);
    const opener = this.openers.get(id);
    this.openers.delete(id);
    const hadFocus = win.root.contains(document.activeElement);
    win.root.remove();
    if (wasActive && this.windows.size > 0) {
      let top = null, z = -1;
      for (const w of this.windows.values()) {
        const wz = Number(w.root.style.zIndex) || 0;
        if (wz > z) { z = wz; top = w; }
      }
      if (top) {
        for (const w of this.windows.values()) {
          const active = w === top;
          w.root.classList.toggle('focused', active);
          w.root.classList.toggle('win-active', active);
        }
        if (typeof top.root.focus === 'function') top.root.focus({ preventScroll: true });
      }
    } else if (hadFocus && this.windows.size === 0 && opener && opener.isConnected && typeof opener.focus === 'function') {
      opener.focus({ preventScroll: true });
    }
    if (win.spec.onClose) win.spec.onClose();
  }

  /**
   * Close every window except sticky (pinned) ones (OpenTTD CloseNonVitalWindows, window.cpp:3382).
   * @param {{includeSticky?: boolean}} [opts] includeSticky: pinned windows too (used when the game changes,
   *   so no window keeps showing the previous game's data; pins are not saved, so nothing is lost)
   */
  closeAll(opts = {}) {
    for (const id of Array.from(this.windows.keys())) {
      const w = this.windows.get(id);
      if (w && w.sticky && !opts.includeSticky) continue;
      this.close(id);
    }
  }

  /**
   * Close the top-most window.
   * @returns {boolean} true if a window was closed
   */
  closeTop() {
    let top = null, z = -1;
    for (const w of this.windows.values()) {
      if (w.sticky) continue; // pinned windows survive Esc (OpenTTD WindowFlag::Sticky)
      const wz = Number(w.root.style.zIndex) || 0;
      if (wz > z) { z = wz; top = w; }
    }
    if (!top) return false;
    this.close(top.id);
    return true;
  }

  /**
   * @param {string} id
   * @returns {boolean}
   */
  isOpen(id) {
    return this.windows.has(id);
  }

  /** Refresh all windows (called periodically). Shaded (rolled up) windows are skipped. */
  updateAll() {
    for (const w of Array.from(this.windows.values())) if (w.update && !w.shaded) this.safeUpdate(w);
  }

  /**
   * Run a window's update, closing it if it throws (e.g. its object was removed).
   * @param {FloatingWindow} w
   */
  safeUpdate(w) {
    try {
      w.update();
    } catch (err) {
      if (!logger.warn('window', `Window ${w.id} update failed; closing`, err)) console.warn(`Window ${w.id} update failed; closing`, err);
      this.close(w.id);
    }
  }

  /**
   * Clamp a single floating window so it can never get stuck off-screen.
   * @param {FloatingWindow} win
   */
  clampToViewport(win) {
    if (!win || !win.root) return;
    const { vw, vh } = this._viewportSize();
    const w = win.root.offsetWidth || parseFloat(win.root.style.width) || win.spec?.width || 320;
    const h = win.root.offsetHeight || (win.shaded ? 36 : 120);
    const styleLeft = parseFloat(win.root.style.left);
    const styleTop = parseFloat(win.root.style.top);
    const curLeft = Number.isFinite(styleLeft) ? styleLeft : (win.root.offsetLeft || 0);
    const curTop = Number.isFinite(styleTop) ? styleTop : (win.root.offsetTop || 0);
    const minX = CLAMP_MARGIN;
    const minY = CLAMP_MARGIN;
    const maxX = Math.max(minX, vw - Math.min(w, Math.max(60, vw - CLAMP_MARGIN * 2)) - CLAMP_MARGIN);
    const maxY = Math.max(minY, vh - Math.min(h, Math.max(40, vh - CLAMP_MARGIN * 2)) - CLAMP_MARGIN);
    const left = Math.max(minX, Math.min(maxX, curLeft));
    const top = Math.max(minY, Math.min(maxY, curTop));
    win.root.style.left = left + 'px';
    win.root.style.top = top + 'px';
  }

  /**
   * Clamp every open window into the visible container (call after resize/orientation change).
   */
  clampAll() {
    for (const w of this.windows.values()) this.clampToViewport(w);
  }

  /**
   * Tear down the window manager: remove the global resize listener and close all windows.
   */
  destroy() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this._onResize) {
      window.removeEventListener('resize', this._onResize);
    }
    this.closeAll({ includeSticky: true });
  }

  /**
   * Make a window draggable by its header (pointer events, clamped to the container).
   * @param {FloatingWindow} win
   * @param {HTMLElement} handle
   */
  makeDraggable(win, handle) {
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
    /** @type {number|null} */
    let dragPointerId = null;
    handle.addEventListener('pointerdown', (e) => {
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('button')) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      if (dragging) return;
      dragging = true;
      dragPointerId = typeof e.pointerId === 'number' ? e.pointerId : null;
      sx = e.clientX; sy = e.clientY;
      const styleLeft = parseFloat(win.root.style.left);
      const styleTop = parseFloat(win.root.style.top);
      ox = Number.isFinite(styleLeft) ? styleLeft : (win.root.offsetLeft || 0);
      oy = Number.isFinite(styleTop) ? styleTop : (win.root.offsetTop || 0);
      try {
        if (typeof handle.setPointerCapture === 'function' && e.pointerId !== undefined) {
          handle.setPointerCapture(e.pointerId);
        }
      } catch { /* ignore capture errors on synthetic or detached pointers */ }
      e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      if (dragPointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== dragPointerId) return;
      // .win is CSS-zoomed by the UI scale (a11yPrefs): left/top are in unzoomed px, pointer deltas in screen px
      const k = this._uiScale();
      const { vw, vh } = this._viewportSize();
      const maxX = Math.max(CLAMP_MARGIN, vw - 60);
      const maxY = Math.max(CLAMP_MARGIN, vh - 30);
      win.root.style.left = Math.max(-(win.root.offsetWidth || win.spec?.width || 320) + 60, Math.min(maxX, ox + (e.clientX - sx) / k)) + 'px';
      win.root.style.top = Math.max(0, Math.min(maxY, oy + (e.clientY - sy) / k)) + 'px';
    });
    const end = (e) => {
      if (!dragging) return;
      if (dragPointerId !== null && e && typeof e.pointerId === 'number' && e.pointerId !== dragPointerId) return;
      const pid = dragPointerId;
      dragging = false;
      dragPointerId = null;
      try {
        if (typeof handle.releasePointerCapture === 'function' && pid !== null) {
          handle.releasePointerCapture(pid);
        }
      } catch { /* ignore release errors when pointer was never captured */ }
      this.clampToViewport(win);
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }
}
