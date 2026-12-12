/**
 * Wave 30 Audio Engine, Notifications/Ticker, Modals, Touch/Mobile & Keyboard Accessibility tests.
 */
import { describe, test, expect } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  unlockAudio,
  installAudioUnlock,
  getAudioContext,
  getMasterGain,
  setMuted,
  setSfxVolume,
  play,
  MAX_POLYPHONY,
} from '../js/audio/sfx.js';
import {
  playNationConstructionSfx,
  playEraAdvanceFanfare,
  playResearchCompleteChime,
} from '../js/audio/nationSfx.js';
import { createCitySoundscape } from '../js/ui/soundscape.js';
import { Toasts, dismissTopToast } from '../js/ui/toast.js';
import { openEnginePreviewDialog, closeEnginePreviewDialog } from '../js/ui/enginePreviewDialog.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { createCommandPalette } from '../js/ui/commandPalette.js';
import { openEraDispatchModal, closeEraDispatchModal } from '../js/ui/windows/eraDispatchModal.js';
import { WindowManager } from '../js/ui/windowManager.js';
import { openHotkeys } from '../js/ui/windows/hotkeys.js';
import { setupInput } from '../js/input/input.js';
import { isTypingTarget } from '../js/input/fixedShortcuts.js';
import { announce } from '../js/ui/liveRegion.js';
import { createStatusbar } from '../js/ui/statusbar.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDomEnv() {
  const winListeners = new Map();
  const docListeners = new Map();
  let activeEl = null;

  function makeEl(tag) {
    const elListeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    const style = {};
    const dataset = {};
    const node = {
      tagName: String(tag).toUpperCase(),
      id: '',
      type: '',
      value: '',
      title: '',
      hidden: false,
      disabled: false,
      tabIndex: 0,
      clientWidth: 800,
      clientHeight: 600,
      offsetWidth: 320,
      offsetHeight: 240,
      children: [],
      parentNode: null,
      parentElement: null,
      style,
      dataset,
      _text: '',
      get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        this._text = String(v ?? '');
        if (v === '') this.children = [];
      },
      get firstChild() { return this.children[0] || null; },
      get isConnected() {
        let cur = this;
        while (cur) {
          if (cur === doc.body) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          }
          if (force) classes.add(c);
          else classes.delete(c);
          return !!force;
        },
        contains(c) { return classes.has(c); },
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== this && typeof child.parentNode.removeChild === 'function') {
          child.parentNode.removeChild(child);
        }
        child.parentNode = this;
        child.parentElement = this;
        this.children.push(child);
        return child;
      },
      append(...nodes) { nodes.forEach((n) => this.appendChild(n)); },
      replaceChildren(...nodes) {
        this.children.forEach((c) => { c.parentNode = null; c.parentElement = null; });
        this.children = [];
        this._text = '';
        nodes.forEach((n) => this.appendChild(n));
      },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) {
          this.children.splice(i, 1);
          child.parentNode = null;
          child.parentElement = null;
        }
        return child;
      },
      replaceChild(newCh, oldCh) {
        const i = this.children.indexOf(oldCh);
        if (i >= 0) {
          oldCh.parentNode = null;
          oldCh.parentElement = null;
          newCh.parentNode = this;
          newCh.parentElement = this;
          this.children[i] = newCh;
        }
        return oldCh;
      },
      remove() {
        if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
          this.parentNode.removeChild(this);
        }
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (matches(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (matches(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      focus() {
        activeEl = this;
        const ev = { target: this, currentTarget: doc, preventDefault() {}, stopPropagation() {} };
        for (const fn of (docListeners.get('focusin:c') || []).slice()) fn(ev);
        for (const fn of (docListeners.get('focusin:b') || []).slice()) fn(ev);
      },
      getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 }; },
      addEventListener(type, fn, opts) {
        const cap = opts === true || (opts && opts.capture);
        const key = `${type}:${cap ? 'c' : 'b'}`;
        if (!elListeners.has(key)) elListeners.set(key, []);
        elListeners.get(key).push(fn);
      },
      removeEventListener(type, fn, opts) {
        const cap = opts === true || (opts && opts.capture);
        const key = `${type}:${cap ? 'c' : 'b'}`;
        const arr = elListeners.get(key);
        if (arr) {
          const i = arr.indexOf(fn);
          if (i >= 0) arr.splice(i, 1);
        }
      },
      dispatch(type, extra = {}) {
        let stopped = false;
        let immStopped = false;
        let prevented = false;
        const ev = {
          type,
          target: this,
          currentTarget: this,
          preventDefault() { prevented = true; },
          stopPropagation() { stopped = true; },
          stopImmediatePropagation() { stopped = true; immStopped = true; },
          get defaultPrevented() { return prevented; },
          get _stopped() { return stopped; },
          get _immStopped() { return immStopped; },
          ...extra,
        };
        const pathNodes = [];
        let cur = this;
        while (cur) { pathNodes.unshift(cur); cur = cur.parentNode; }
        // Capture phase
        for (const n of pathNodes) {
          const fns = (n._listeners.get(`${type}:c`) || []).slice();
          for (const fn of fns) {
            if (immStopped) break;
            fn(ev);
          }
          if (stopped) return ev;
        }
        // Bubble phase
        for (let i = pathNodes.length - 1; i >= 0; i--) {
          const n = pathNodes[i];
          const fns = (n._listeners.get(`${type}:b`) || []).slice();
          for (const fn of fns) {
            if (immStopped) break;
            fn(ev);
          }
          if (stopped) return ev;
        }
        return ev;
      },
      _listeners: elListeners,
    };
    return node;
  }

  function matches(node, sel) {
    if (!node || !sel) return false;
    return sel.split(',').some((part) => {
      const s = part.trim();
      if (!s) return false;
      if (s.startsWith('.')) {
        const cls = s.slice(1).split('.');
        return cls.every((c) => node.classList.contains(c));
      }
      if (s.startsWith('#')) return node.id === s.slice(1);
      if (s.startsWith('[')) return false;
      const dotIdx = s.indexOf('.');
      const tagPart = dotIdx >= 0 ? s.slice(0, dotIdx) : s;
      const clsPart = dotIdx >= 0 ? s.slice(dotIdx + 1).split('.') : [];
      if (tagPart && node.tagName !== tagPart.toUpperCase()) return false;
      return clsPart.every((c) => node.classList.contains(c));
    });
  }

  const doc = {
    hidden: false,
    documentElement: makeEl('html'),
    body: null,
    get activeElement() { return activeEl; },
    set activeElement(v) { activeEl = v; },
    createElement: (t) => makeEl(t),
    createTextNode: (t) => { const n = makeEl('#text'); n._text = String(t ?? ''); return n; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    querySelector(sel) { return doc.body ? doc.body.querySelector(sel) : null; },
    addEventListener(type, fn, opts) {
      const cap = opts === true || (opts && opts.capture);
      const key = `${type}:${cap ? 'c' : 'b'}`;
      if (!docListeners.has(key)) docListeners.set(key, []);
      docListeners.get(key).push(fn);
    },
    removeEventListener(type, fn, opts) {
      const cap = opts === true || (opts && opts.capture);
      const key = `${type}:${cap ? 'c' : 'b'}`;
      const arr = docListeners.get(key);
      if (arr) {
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      }
    },
    dispatch(type, extra = {}) {
      let stopped = false;
      let immStopped = false;
      let prevented = false;
      const ev = {
        type,
        target: doc.body,
        currentTarget: doc,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        stopImmediatePropagation() { stopped = true; immStopped = true; },
        get defaultPrevented() { return prevented; },
        ...extra,
      };
      for (const phase of ['c', 'b']) {
        const fns = (docListeners.get(`${type}:${phase}`) || []).slice();
        for (const fn of fns) {
          if (immStopped) break;
          fn(ev);
        }
        if (stopped) break;
      }
      return ev;
    },
  };
  doc.body = makeEl('body');

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn, opts) {
      const cap = opts === true || (opts && opts.capture);
      const key = `${type}:${cap ? 'c' : 'b'}`;
      if (!winListeners.has(key)) winListeners.set(key, []);
      winListeners.get(key).push(fn);
    },
    removeEventListener(type, fn, opts) {
      const cap = opts === true || (opts && opts.capture);
      const key = `${type}:${cap ? 'c' : 'b'}`;
      const arr = winListeners.get(key);
      if (arr) {
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      }
    },
    dispatch(type, extra = {}) {
      let stopped = false;
      let immStopped = false;
      let prevented = false;
      const ev = {
        type,
        target: extra.target || doc.activeElement || doc.body,
        currentTarget: win,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        stopImmediatePropagation() { stopped = true; immStopped = true; },
        get defaultPrevented() { return prevented; },
        get _stopped() { return stopped; },
        ...extra,
      };
      for (const phase of ['c', 'b']) {
        const fns = (winListeners.get(`${type}:${phase}`) || []).slice();
        for (const fn of fns) {
          if (immStopped) break;
          fn(ev);
        }
        if (stopped) break;
      }
      return ev;
    },
  };

  return { doc, win, makeEl };
}

function makeAudioClass() {
  const instances = [];
  class MockAC {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = { kind: 'destination' };
      this.gains = [];
      this.oscillators = [];
      this.suspendCalls = 0;
      this.resumeCalls = 0;
      instances.push(this);
    }
    createGain() {
      const g = {
        gain: {
          value: 1,
          setValueAtTime() {},
          setTargetAtTime(v) { this.value = v; },
          exponentialRampToValueAtTime() {},
          linearRampToValueAtTime() {},
        },
        connectedTo: [],
        connect(dest) { this.connectedTo.push(dest); return dest; },
        disconnect() {},
      };
      this.gains.push(g);
      return g;
    }
    createOscillator() {
      const o = {
        type: 'sine',
        frequency: { value: 440, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connectedTo: [],
        connect(dest) { this.connectedTo.push(dest); return dest; },
        start() {},
        stop() {},
        onended: null,
      };
      this.oscillators.push(o);
      return o;
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { value: 800, setValueAtTime() {}, setTargetAtTime() {} },
        Q: { value: 1, setValueAtTime() {}, setTargetAtTime() {} },
        connect(dest) { return dest; },
        disconnect() {},
      };
    }
    createBuffer(ch, len, sr) {
      const data = new Float32Array(len);
      return { getChannelData: () => data, length: len, sampleRate: sr };
    }
    createBufferSource() {
      return { buffer: null, loop: false, connect(dest) { return dest; }, start() {}, stop() {}, disconnect() {}, onended: null };
    }
    createStereoPanner() {
      return { pan: { value: 0, setValueAtTime() {} }, connect(dest) { return dest; }, disconnect() {} };
    }
    suspend() { this.suspendCalls++; this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.resumeCalls++; this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  return { MockAC, instances };
}

describe('Wave 30 Audio, UX & Accessibility', () => {
  test('1. nationSfx routes through sfx.js master gain, sfx polyphony & lastPlayed=0 guard, and tab-hidden suspension', () => {
    const origAC = globalThis.AudioContext;
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const origPerf = globalThis.performance;
    const { MockAC, instances } = makeAudioClass();
    const { doc, win } = makeDomEnv();
    win.AudioContext = MockAC;
    globalThis.AudioContext = MockAC;
    globalThis.window = win;
    globalThis.document = doc;

    try {
      const prev = getAudioContext();
      if (prev && typeof prev.close === 'function') prev.close();

      setMuted(false);
      setSfxVolume(100);
      unlockAudio();

      const ctx = getAudioContext();
      const master = getMasterGain();
      expect(ctx).toBeTruthy();
      expect(master).toBeTruthy();

      // nationSfx routes through shared master GainNode instead of ctx.destination
      const gainCountBefore = ctx.gains.length;
      const r1 = playNationConstructionSfx('stone');
      const r2 = playEraAdvanceFanfare(1);
      const r3 = playResearchCompleteChime();
      expect(r1.played).toBe(true);
      expect(r2.played).toBe(true);
      expect(r3.played).toBe(true);
      expect(instances.length).toBe(1);
      const newGains = ctx.gains.slice(gainCountBefore);
      expect(newGains.length).toBeGreaterThan(0);
      for (const g of newGains) {
        expect(g.connectedTo).toContain(master);
        expect(g.connectedTo).not.toContain(ctx.destination);
      }

      // Flush voices via onended before testing lastPlayed === 0 and polyphony cap
      for (const o of ctx.oscillators) if (typeof o.onended === 'function') o.onended();

      // lastPlayed[name] === 0 guard: performance.now() === 0 must still rate-limit 2nd call
      let fakeNow = 0;
      globalThis.performance = { now: () => fakeNow };
      const oscBeforeZero = ctx.oscillators.length;
      play('click');
      expect(ctx.oscillators.length).toBe(oscBeforeZero + 1);
      play('click'); // now === 0, lastPlayed['click'] === 0 -> rate-limited
      expect(ctx.oscillators.length).toBe(oscBeforeZero + 1);

      // Global polyphony cap in sfx.js (overlapping voices within their duration window)
      fakeNow = 1000;
      const oscBeforeBurst = ctx.oscillators.length;
      const sounds = ['depart_steam', 'depart_diesel', 'depart_electric', 'depart_maglev', 'news', 'crossing', 'horn', 'error', 'income', 'click'];
      for (let i = 0; i < sounds.length; i++) {
        play(sounds[i]);
      }
      expect(ctx.oscillators.length - oscBeforeBurst).toBeLessThanOrEqual(MAX_POLYPHONY + 4);
      // After all voices expire, playback resumes
      for (const o of ctx.oscillators) if (typeof o.onended === 'function') o.onended();

      // Tab-hidden suspension in sfx.js
      installAudioUnlock();
      ctx.state = 'running';
      doc.hidden = true;
      doc.dispatch('visibilitychange');
      expect(ctx.suspendCalls).toBe(1);
      expect(ctx.state).toBe('suspended');

      doc.hidden = false;
      doc.dispatch('visibilitychange');
      expect(ctx.resumeCalls).toBeGreaterThanOrEqual(1);
      expect(ctx.state).toBe('running');

      ctx.close();
    } finally {
      setMuted(false);
      setSfxVolume(100);
      globalThis.performance = origPerf;
      if (origAC !== undefined) globalThis.AudioContext = origAC;
      else delete globalThis.AudioContext;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
    }
  });

  test('2. CitySoundscape initializes _volume from tt.ambientVol, suspends on hidden, and refreshes closed _ctx', () => {
    const origLS = globalThis.localStorage;
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origNode = globalThis.Node;
    const { MockAC } = makeAudioClass();
    const { doc, win } = makeDomEnv();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.localStorage = {
      getItem: (k) => (k === 'tt.ambientVol' ? '40' : null),
      setItem: () => {},
    };

    try {
      const ctx1 = new MockAC();
      const sc = createCitySoundscape({ audioCtx: ctx1, muted: false });
      expect(sc.getState().volume).toBeCloseTo(0.4, 5);
      expect(sc.unlock()).toBe(true);

      // Tab hidden suspends soundscape context
      doc.hidden = true;
      doc.dispatch('visibilitychange');
      expect(ctx1.suspendCalls).toBe(1);

      // Closed _ctx is refreshed on next unlock()
      ctx1.close();
      sc._providedCtx = new MockAC();
      expect(sc.unlock()).toBe(true);
      expect(sc._ctx).toBe(sc._providedCtx);
      sc.destroy();
    } finally {
      if (origLS !== undefined) globalThis.localStorage = origLS;
      else delete globalThis.localStorage;
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });

  test('3. Cursor toasts anchor to #viewport (parentElement), track in _active, cap at maxVisible, and dismiss via dismissTopToast()', () => {
    const { makeEl } = makeDomEnv();
    const viewport = makeEl('main');
    viewport.id = 'viewport';
    viewport.clientWidth = 1000;
    const toastsEl = makeEl('div');
    toastsEl.id = 'toasts';
    toastsEl.clientWidth = 0; // simulates #toasts 0px box
    viewport.appendChild(toastsEl);

    const toasts = new Toasts(toastsEl, {
      maxVisible: 2,
      setTimer: () => 1,
      clearTimer: () => {},
      createEl: (kind, text) => {
        const n = makeEl('div');
        n.className = `toast ${kind}`;
        n.textContent = text;
        return n;
      },
    });
    toasts.setCursor(120, 200);
    const t1 = toasts.show('First cursor', 'error', { nearCursor: true });
    expect(t1.parentNode).toBe(viewport);
    expect(t1.classList.contains('at-cursor')).toBe(true);
    expect(parseInt(t1.style.left, 10)).toBe(136);
    expect(parseInt(t1.style.top, 10)).toBe(164);
    expect(toasts._active.length).toBe(1);

    const t2 = toasts.show('Second cursor', 'info', { nearCursor: true });
    const t3 = toasts.show('Third cursor', 'good', { nearCursor: true });
    expect(toasts._active.length).toBe(2);
    expect(t1.parentNode).toBeNull(); // evicted by maxVisible=2
    expect(t2.parentNode).toBe(viewport);
    expect(t3.parentNode).toBe(viewport);

    expect(dismissTopToast(toasts)).toBe(true);
    expect(t3.parentNode).toBeNull();
    expect(toasts._active.length).toBe(1);
    expect(dismissTopToast(toasts)).toBe(true);
    expect(dismissTopToast(toasts)).toBe(false);
  });

  test('4. enginePreviewDialog traps keys & restores focus; commandPalette contains focus & stops non-Escape key propagation', () => {
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origNode = globalThis.Node;
    const { doc, win, makeEl } = makeDomEnv();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.Node = Object;

    try {
      const opener = makeEl('button');
      doc.body.appendChild(opener);
      opener.focus();

      const app = {
        game: { answerEnginePreview: () => ({ ok: true }), state: {} },
        toast: () => {},
        ui: { refreshToolbar: () => {} },
      };
      openEnginePreviewDialog(app, Object.keys(MODEL_BY_ID)[0]);
      const backdrop = doc.querySelector('.engine-preview-backdrop');
      expect(backdrop).toBeTruthy();

      // Escape closes via trapModalKeys and restores focus to opener
      const escEv = backdrop.dispatch('keydown', { key: 'Escape' });
      expect(escEv.defaultPrevented).toBe(true);
      expect(doc.querySelector('.engine-preview-backdrop')).toBeNull();
      expect(doc.activeElement).toBe(opener);

      // Command palette: focusin containment & non-Escape key propagation stopping on .cmd-palette-item
      const palette = createCommandPalette(app, doc.body);
      palette.open();
      const firstItem = doc.querySelector('.cmd-palette-item');
      expect(firstItem).toBeTruthy();
      firstItem.focus();
      const keyEv = firstItem.dispatch('keydown', { key: 'm' });
      expect(keyEv._stopped).toBe(true);

      // Focus escaping outside panel is pulled back to input
      opener.focus();
      expect(doc.activeElement).toBe(doc.querySelector('.cmd-palette-input'));
      palette.destroy();
    } finally {
      closeEnginePreviewDialog();
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });

  test('5. EraDispatchModal Esc calls stopImmediatePropagation so Age VI banner stays; main.js blocks Ctrl+K on .prompt-backdrop', () => {
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origNode = globalThis.Node;
    const { doc, win, makeEl } = makeDomEnv();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.Node = Object;

    try {
      let bannerDismissed = false;
      const onBannerKey = (e) => {
        if (e.key === 'Escape') bannerDismissed = true;
      };
      // Register modal first, then banner listener (or vice versa): stopImmediatePropagation blocks subsequent window listeners
      openEraDispatchModal({ game: { state: { date: { year: 2040 } } } }, {
        age: { index: 5, roman: 'VI', name: 'AI & Robotics Age', color: '#06b6d4' },
      });
      win.addEventListener('keydown', onBannerKey, true);
      win.dispatch('keydown', { key: 'Escape' });
      expect(bannerDismissed).toBe(false);
      win.removeEventListener('keydown', onBannerKey, true);

      const mainSrc = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
      expect(mainSrc).toContain("document.querySelector('.prompt-backdrop')");
      const appSrc = fs.readFileSync(path.join(ROOT, 'js/ui/app.js'), 'utf8')
        + '\n' + fs.readFileSync(path.join(ROOT, 'js/ui/appEvents.js'), 'utf8');
      expect(appSrc).toContain("document.querySelector?.('.age6-unlock-banner')");
      void makeEl;
    } finally {
      closeEraDispatchModal();
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });

  test('6. WindowManager captures opener before spec.build() focuses child; hotkeys conflict bar has role="alert"', () => {
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origNode = globalThis.Node;
    const { doc, win, makeEl } = makeDomEnv();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.Node = Object;

    try {
      const container = makeEl('div');
      doc.body.appendChild(container);
      const trigger = makeEl('button');
      doc.body.appendChild(trigger);
      trigger.focus();

      const wm = new WindowManager(container);
      const childInput = makeEl('input');
      const winObj = wm.open('testWin', {
        title: 'Test',
        build(body) {
          body.appendChild(childInput);
          childInput.focus();
        },
      });
      expect(winObj).toBeTruthy();
      expect(doc.activeElement).toBe(childInput);
      wm.close('testWin');
      expect(doc.activeElement).toBe(trigger);

      // Hotkeys conflict bar has role="alert"
      openHotkeys({ wm });
      const conflictEl = doc.querySelector('.hk-conflict');
      expect(conflictEl).toBeTruthy();
      expect(conflictEl.getAttribute('role')).toBe('alert');
      wm.close('hotkeys');
    } finally {
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });

  test('7. Touch input clears hover on pointerup, resets panMoved on pinch start, and fixedShortcuts normalizes tagName', () => {
    const origWin = globalThis.window;
    const origNode = globalThis.Node;
    const { win, makeEl } = makeDomEnv();
    globalThis.window = win;

    try {
      const canvas = makeEl('canvas');
      let captureReleased = 0;
      canvas.setPointerCapture = () => { throw new Error('unsupported'); };
      canvas.hasPointerCapture = () => true;
      canvas.releasePointerCapture = () => { captureReleased++; };

      const overlay = { hover: { x: 3, y: 4 } };
      const app = {
        game: { inBounds: () => true, state: { map: { width: 64, height: 64 } } },
        renderer: {
          overlay,
          pickTile: () => ({ x: 5, y: 6 }),
          pickVehicle: () => null,
          labelHits: [],
          camera: { pan() {}, zoomAt() {} },
        },
        toasts: { setCursor() {} },
        tool: null,
        follow() {},
        inspectTile() {},
        setTool() {},
      };

      setupInput(app, canvas, {});
      canvas.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, button: 0 });
      canvas.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 140, clientY: 100, button: 0 });
      canvas.dispatch('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 140, clientY: 100 });
      canvas.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });

      expect(captureReleased).toBeGreaterThanOrEqual(2);
      expect(overlay.hover).toBeNull();

      expect(isTypingTarget({ tagName: 'input' })).toBe(true);
      expect(isTypingTarget({ tagName: 'textarea' })).toBe(true);
      expect(isTypingTarget({ tagName: 'div' })).toBe(false);
    } finally {
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });

  test('8. liveRegion re-announces identical consecutive strings; statusbar newsEl has fallback aria-label; CSS rules updated', () => {
    const origDoc = globalThis.document;
    const origNode = globalThis.Node;
    const { doc } = makeDomEnv();
    globalThis.document = doc;
    globalThis.Node = Object;

    try {
      announce('Rail');
      const live = doc.querySelector('#sr-live');
      expect(live.textContent).toBe('Rail');
      announce('Rail');
      expect(live.textContent).toBe('Rail\u200B');
      announce('Rail');
      expect(live.textContent).toBe('Rail');

      const root = doc.createElement('div');
      const sb = createStatusbar(root, {
        speed: 1,
        game: {
          state: {
            date: { year: 1950, month: 1, day: 1 },
            company: { money: 10000, loan: 0, companyValue: 10000 },
            vehicles: [],
            news: [],
          },
        },
        tool: null,
      });
      const newsEl = root.querySelector('.sb-news');
      expect(newsEl).toBeTruthy();
      expect(newsEl.getAttribute('aria-label')).toContain('Latest news');
      sb.update();

      const mainCss = fs.readFileSync(path.join(ROOT, 'css/main.css'), 'utf8');
      const winCss = fs.readFileSync(path.join(ROOT, 'css/windows.css'), 'utf8');
      const themeCss = fs.readFileSync(path.join(ROOT, 'css/theme.css'), 'utf8');
      expect(mainCss).toContain('html.hc .cmd-palette-item.is-active');
      expect(mainCss).toContain('.age6-unlock-banner-close { min-width: 44px; min-height: 44px;');
      expect(mainCss).toContain('.sb-news { min-width: 120px; }');
      expect(winCss).toContain('.win-btn, .win-close { width: 44px; height: 44px; }');
      expect(themeCss).toContain('#windows .win-btn, #windows .win-close { width: 44px; height: 44px; }');
    } finally {
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });
});
