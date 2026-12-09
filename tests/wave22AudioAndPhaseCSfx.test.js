/**
 * Wave 22 Audio Engine, Spatial Cleanup, Phase C SFX, Local Ambience & Volume Sync tests.
 */
import { describe, test, expect } from 'bun:test';
import {
  SOUND_NAMES,
  unlockAudio,
  installAudioUnlock,
  getAudioContext,
  getMasterGain,
  play,
  isMuted,
  setMuted,
  setSfxVolume,
} from '../js/audio/sfx.js';
import {
  playNationConstructionSfx,
  playEraAdvanceFanfare,
  playResearchCompleteChime,
} from '../js/audio/nationSfx.js';
import { setAudioCamera } from '../js/audio/spatial.js';
import { sampleViewportAmbience } from '../js/audio/localAmbience.js';
import { createCitySoundscape } from '../js/ui/soundscape.js';
import { createLineTool } from '../js/ui/tools/lineDrag.js';
import { createUtilityLinkTool } from '../js/ui/tools/utilityLink.js';
import { createElectrifyTool } from '../js/ui/tools/electrify.js';
import { createConduitTool } from '../js/ui/tools/conduit.js';
import { createCityBuildingTool } from '../js/ui/tools/cityBuilding.js';
import { openSettings } from '../js/ui/windows/settings.js';
import { createToolbar } from '../js/ui/toolbar.js';

/** Rich mock AudioContext that tracks buffers, sources, gains, panners, disconnects, and resumes. */
function makeMockAudioContextClass(tracker) {
  return class MockAudioContext {
    constructor() {
      tracker.ctorCalls += 1;
      tracker.instances.push(this);
      this.state = 'running';
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.destination = { kind: 'destination' };
      this.resumeCalls = 0;
      this.bufferCreates = 0;
      this.oscillators = [];
      this.bufferSources = [];
      this.gains = [];
      this.panners = [];
    }
    resume() {
      this.resumeCalls += 1;
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
    createBuffer(channels, length, sampleRate) {
      this.bufferCreates += 1;
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: () => data,
      };
    }
    createBufferSource() {
      const node = {
        buffer: null,
        loop: false,
        onended: null,
        started: false,
        stopped: false,
        disconnected: false,
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
        start() { this.started = true; },
        stop() { this.stopped = true; },
      };
      this.bufferSources.push(node);
      return node;
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { value: 440, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} },
        Q: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} },
        connect(dest) { return dest; },
        disconnect() {},
      };
    }
    createOscillator() {
      const node = {
        type: 'sine',
        onended: null,
        started: false,
        stopped: false,
        disconnected: false,
        frequency: {
          value: 440,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
          setTargetAtTime() {},
          linearRampToValueAtTime() {},
        },
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
        start() { this.started = true; },
        stop() { this.stopped = true; },
      };
      this.oscillators.push(node);
      return node;
    }
    createGain() {
      const node = {
        disconnected: false,
        gain: {
          value: 1,
          setValueAtTime(v) { this.value = v; },
          exponentialRampToValueAtTime() {},
          setTargetAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.value = v; },
        },
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
      };
      this.gains.push(node);
      return node;
    }
    createStereoPanner() {
      const node = {
        disconnected: false,
        pan: {
          value: 0,
          setValueAtTime(v) { this.value = v; },
          setTargetAtTime(v) { this.value = v; },
          linearRampToValueAtTime(v) { this.value = v; },
        },
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
      };
      this.panners.push(node);
      return node;
    }
  };
}

/** Minimal DOM mock for settings + toolbar synchronization tests. */
function makeMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();
  const storage = new Map();
  class MockNode {}

  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const node = Object.setPrototypeOf({
      tagName: String(tag).toUpperCase(),
      id: '',
      type: '',
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      textContent: '',
      innerHTML: '',
      title: '',
      style: {},
      dataset: {},
      children: [],
      parentNode: null,
      parentElement: null,
      scrollWidth: 100,
      clientWidth: 1000,
      scrollHeight: 34,
      scrollLeft: 0,
      offsetWidth: 100,
      offsetHeight: 34,
      get firstChild() { return this.children[0] || null; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i >= 0 ? (this.parentNode.children[i + 1] || null) : null;
      },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'class') this.className = String(v);
        if (k === 'type') this.type = String(v);
        if (k === 'value') this.value = String(v);
        if (k === 'title') this.title = String(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(ch) {
        if (ch && typeof ch === 'object') {
          if (ch.parentNode && ch.parentNode !== node) {
            const old = ch.parentNode.children.indexOf(ch);
            if (old >= 0) ch.parentNode.children.splice(old, 1);
          }
          ch.parentNode = node;
          ch.parentElement = node;
          node.children.push(ch);
        }
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        const idx = node.children.indexOf(ref);
        ch.parentNode = node;
        ch.parentElement = node;
        if (idx >= 0) node.children.splice(idx, 0, ch);
        else node.children.push(ch);
        return ch;
      },
      replaceChild(newCh, oldCh) {
        const idx = node.children.indexOf(oldCh);
        if (idx >= 0) {
          oldCh.parentNode = null;
          oldCh.parentElement = null;
          newCh.parentNode = node;
          newCh.parentElement = node;
          node.children[idx] = newCh;
        }
        return oldCh;
      },
      removeChild(ch) {
        const idx = node.children.indexOf(ch);
        if (idx >= 0) {
          node.children.splice(idx, 1);
          ch.parentNode = null;
          ch.parentElement = null;
        }
        return ch;
      },
      append(...items) {
        for (const item of items) {
          if (Array.isArray(item)) this.append(...item);
          else if (item && typeof item === 'object') this.appendChild(item);
        }
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        const arr = listeners.get(ev);
        if (!arr) return;
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatch(ev, payload = {}) {
        const event = { target: node, stopPropagation() {}, preventDefault() {}, ...payload };
        if (typeof node['on' + ev] === 'function') node['on' + ev](event);
        for (const fn of listeners.get(ev) || []) fn(event);
      },
      contains(target) {
        if (target === node) return true;
        return node.children.some((c) => typeof c.contains === 'function' && c.contains(target));
      },
      querySelector(sel) {
        const all = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            all.push(c);
            walk(c);
          }
        };
        walk(node);
        return all.find((c) => {
          if (sel === 'button') return c.tagName === 'BUTTON';
          if (sel === 'kbd') return c.tagName === 'KBD';
          return false;
        }) || null;
      },
      getBoundingClientRect() { return { left: 0, top: 0, bottom: 34, width: 100, height: 34 }; },
      focus() {},
    }, MockNode.prototype);
    return node;
  };

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: makeEl('html'),
    body: makeEl('body'),
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createTextNode: (t) => Object.assign(new MockNode(), { nodeType: 3, textContent: String(t) }),
    getElementById: () => null,
    querySelector: () => null,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const arr = docListeners.get(ev);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(ev) {
      for (const fn of [...(docListeners.get(ev) || [])]) fn({});
    },
    _listeners: docListeners,
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const arr = winListeners.get(ev);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(ev) {
      for (const fn of [...(winListeners.get(ev) || [])]) fn({});
    },
    _listeners: winListeners,
  };

  const ls = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); },
  };

  return { doc, win, ls, makeEl, MockNode };
}

function findAll(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  for (const ch of node.children || []) findAll(ch, pred, out);
  return out;
}

describe('1. Unified AudioContext, visibilitychange & Spatial Node Cleanup', () => {
  test('sfx.js exports getAudioContext/getMasterGain and shares one AudioContext with nationSfx and soundscape', () => {
    const origAC = globalThis.AudioContext;
    const origWin = globalThis.window;
    const origDoc = globalThis.document;
    const tracker = { ctorCalls: 0, instances: [] };
    const MockAC = makeMockAudioContextClass(tracker);
    const { doc, win } = makeMockDom();
    win.AudioContext = MockAC;
    globalThis.AudioContext = MockAC;
    globalThis.window = win;
    globalThis.document = doc;

    try {
      // Close any prior context so unlockAudio creates a fresh mock instance
      const prev = getAudioContext();
      if (prev && typeof prev.close === 'function') prev.close();

      setMuted(false);
      setSfxVolume(100);
      unlockAudio();

      const sharedCtx = getAudioContext();
      const masterGain = getMasterGain();
      expect(sharedCtx).toBeTruthy();
      expect(masterGain).toBeTruthy();
      expect(tracker.ctorCalls).toBe(1);

      // nationSfx reuses getAudioContext() without constructing a second AudioContext
      const n1 = playNationConstructionSfx('industrial');
      const n2 = playEraAdvanceFanfare(2);
      const n3 = playResearchCompleteChime();
      expect(n1.played).toBe(true);
      expect(n2.played).toBe(true);
      expect(n3.played).toBe(true);
      expect(tracker.ctorCalls).toBe(1);

      // soundscape reuses getAudioContext() whether passed explicitly or unlocked lazily
      const sc1 = createCitySoundscape({ audioCtx: getAudioContext(), muted: false });
      expect(sc1.unlock()).toBe(true);
      const sc2 = createCitySoundscape({ muted: false });
      expect(sc2.unlock()).toBe(true);
      expect(tracker.ctorCalls).toBe(1);

      // Suspended context resumes on document visibilitychange & window focus
      sharedCtx.state = 'suspended';
      const beforeResume = sharedCtx.resumeCalls;
      doc.hidden = false;
      doc.dispatch('visibilitychange');
      expect(sharedCtx.resumeCalls).toBeGreaterThan(beforeResume);
      const afterVis = sharedCtx.resumeCalls;
      win.dispatch('focus');
      expect(sharedCtx.resumeCalls).toBeGreaterThan(afterVis);

      // nationSfx drops triggers when context is suspended (never queues oscillators)
      const oscBefore = sharedCtx.oscillators.length;
      expect(playNationConstructionSfx('stone').played).toBe(false);
      expect(playEraAdvanceFanfare(1).played).toBe(false);
      expect(playResearchCompleteChime().played).toBe(false);
      expect(sharedCtx.oscillators.length).toBe(oscBefore);

      // installAudioUnlock attaches visibilitychange to document, not window
      const winVisBefore = (win._listeners.get('visibilitychange') || []).length;
      const docVisBefore = (doc._listeners.get('visibilitychange') || []).length;
      installAudioUnlock();
      expect((win._listeners.get('visibilitychange') || []).length).toBe(winVisBefore);
      expect((doc._listeners.get('visibilitychange') || []).length).toBe(docVisBefore + 1);

      sc1.destroy();
      sc2.destroy();
      sharedCtx.close();
    } finally {
      setMuted(false);
      setSfxVolume(100);
      if (origAC !== undefined) globalThis.AudioContext = origAC;
      else delete globalThis.AudioContext;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
    }
  });

  test('caches a shared 1-second noise buffer and disconnects spatial GainNode/StereoPannerNode onended', () => {
    const origAC = globalThis.AudioContext;
    const origWin = globalThis.window;
    const tracker = { ctorCalls: 0, instances: [] };
    const MockAC = makeMockAudioContextClass(tracker);
    globalThis.AudioContext = MockAC;
    globalThis.window = { AudioContext: MockAC };

    try {
      const prev = getAudioContext();
      if (prev && typeof prev.close === 'function') prev.close();

      setMuted(false);
      setSfxVolume(100);
      unlockAudio();
      const ctx = getAudioContext();

      // Provide a camera so spatial routing creates GainNode + StereoPannerNode
      setAudioCamera({ x: 0, y: 0, zoom: 1, viewW: 1000, viewH: 800 });

      play('utility_power', { wx: 40, wy: 10 });
      play('utility_pipe', { wx: -40, wy: 10 });
      play('utility_heat', { wx: 20, wy: -10 });
      play('conduit_build', { wx: 10, wy: 10 });

      // Only 1 shared 1-second noise buffer allocated across all noise triggers in sfx.js
      expect(ctx.bufferCreates).toBe(1);
      expect(ctx.panners.length).toBeGreaterThanOrEqual(4);

      // Fire onended on all oscillators and buffer sources -> spatial panners/gains disconnect
      for (const o of ctx.oscillators) if (typeof o.onended === 'function') o.onended();
      for (const s of ctx.bufferSources) if (typeof s.onended === 'function') s.onended();
      for (const p of ctx.panners) expect(p.disconnected).toBe(true);

      // nationSfx: shared noise buffer + spatial disconnect onended
      const nationCtx = new MockAC();
      playNationConstructionSfx('stone', nationCtx, { wx: 25, wy: 0 });
      playNationConstructionSfx('industrial', nationCtx, { wx: -25, wy: 0 });
      expect(nationCtx.bufferCreates).toBe(1);
      expect(nationCtx.panners.length).toBe(2);
      for (const o of nationCtx.oscillators) if (typeof o.onended === 'function') o.onended();
      for (const s of nationCtx.bufferSources) if (typeof s.onended === 'function') s.onended();
      for (const p of nationCtx.panners) expect(p.disconnected).toBe(true);

      ctx.close();
    } finally {
      setAudioCamera(null);
      if (origAC !== undefined) globalThis.AudioContext = origAC;
      else delete globalThis.AudioContext;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
    }
  });
});

describe('2. Phase C SFX Registration & Tool Wiring', () => {
  test('registers utility_power, utility_pipe, utility_heat, and conduit_build in SOUND_NAMES', () => {
    expect(SOUND_NAMES).toContain('utility_power');
    expect(SOUND_NAMES).toContain('utility_pipe');
    expect(SOUND_NAMES).toContain('utility_heat');
    expect(SOUND_NAMES).toContain('conduit_build');
  });

  test('lineDrag supports both string and function () => string sound resolvers', () => {
    const sounds = [];
    let mode = 'a';
    const app = {
      game: { state: { date: { year: 1960 }, map: { width: 8, height: 8, tiles: [] } } },
      renderer: { overlay: {} },
      exec(_res, meta) { sounds.push(meta.sound); },
    };
    const tool = createLineTool(app, {
      id: 'test_line',
      label: 'Test',
      hint: 'Test',
      sound: () => (mode === 'a' ? 'utility_power' : 'demolish'),
      direct: () => true,
      command: () => ({ ok: true }),
      tiles: (x0, y0) => [{ x: x0, y: y0 }],
    });

    tool.down({ x: 1, y: 1 });
    tool.up({ x: 2, y: 1 });
    mode = 'b';
    tool.down({ x: 1, y: 1 });
    tool.up({ x: 2, y: 1 });

    expect(sounds).toEqual(['utility_power', 'demolish']);
  });

  test('utilityLink emits kind-specific sounds in build mode and demolish in removeMode', () => {
    const sounds = [];
    const app = {
      game: {
        state: { date: { year: 1960 }, map: { width: 16, height: 16, tiles: [] } },
        placeUtilityLink: () => ({ ok: true }),
        removeUtilityLink: () => ({ ok: true }),
      },
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      toast() {},
      exec(_res, meta) { sounds.push(meta.sound); },
    };
    const tool = createUtilityLinkTool(app);

    const drag = () => {
      tool.down({ x: 2, y: 2 });
      tool.up({ x: 4, y: 2 });
    };

    tool.setKind('power_line');
    tool.setRemoveMode(false);
    drag();

    tool.setKind('water_pipe');
    drag();

    tool.setKind('heating_pipe');
    drag();

    tool.setRemoveMode(true);
    drag();

    expect(sounds).toEqual(['utility_power', 'utility_pipe', 'utility_heat', 'demolish']);
  });

  test('electrify emits electric_arc when electrifying and demolish when unelectrifying', () => {
    const sounds = [];
    const app = {
      game: {
        state: { date: { year: 1960 }, map: { width: 16, height: 16, tiles: [] } },
        convertRail: () => ({ ok: true }),
      },
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      toast() {},
      exec(_res, meta) { sounds.push(meta.sound); },
    };
    const tool = createElectrifyTool(app);

    tool.down({ x: 1, y: 1 });
    tool.up({ x: 3, y: 1 });
    tool.key({ key: 'x' });
    tool.down({ x: 1, y: 1 });
    tool.up({ x: 3, y: 1 });

    expect(sounds).toEqual(['electric_arc', 'demolish']);
  });

  test('conduit emits conduit_build on build and click on source pick and X/R toggles', () => {
    const origAC = globalThis.AudioContext;
    const origWin = globalThis.window;
    const tracker = { ctorCalls: 0, instances: [] };
    const MockAC = makeMockAudioContextClass(tracker);
    globalThis.AudioContext = MockAC;
    globalThis.window = { AudioContext: MockAC };

    try {
      const prev = getAudioContext();
      if (prev && typeof prev.close === 'function') prev.close();
      setMuted(false);
      setSfxVolume(100);
      unlockAudio();
      const ctx = getAudioContext();

      const sounds = [];
      const b1 = { id: 1, buildingId: 'iron_mine', originX: 2, originY: 2, w: 2, h: 2, stage: 3 };
      const b2 = { id: 2, buildingId: 'steel_mill', originX: 6, originY: 2, w: 2, h: 2, stage: 3 };
      const app = {
        game: {
          state: { cityBuildings: [b1, b2], factoryConduits: { links: [] } },
          placeFactoryConduit: () => ({ ok: true, span: 4, cost: 100 }),
          removeFactoryConduit: () => ({ ok: true }),
        },
        renderer: { overlay: {} },
        ui: { updateHint() {} },
        toast() {},
        exec(_res, meta) { sounds.push(meta.sound); },
      };

      const tool = createConduitTool(app);
      const oscBefore = ctx.oscillators.length;
      tool.key({ key: 'x' }); // triggers click
      expect(ctx.oscillators.length).toBeGreaterThan(oscBefore);

      // Source pick + destination commit emits conduit_build
      tool.down({ x: 2, y: 2 });
      tool.down({ x: 6, y: 2 });
      expect(sounds).toEqual(['conduit_build']);

      ctx.close();
    } finally {
      if (origAC !== undefined) globalThis.AudioContext = origAC;
      else delete globalThis.AudioContext;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
    }
  });

  test('cityBuilding emits utility_heat for heat_exchanger and rail_clack for rail_construction_office', () => {
    const sounds = [];
    const app = {
      game: {
        state: { settings: {} },
        validateBuildingPlacement: () => ({ ok: true }),
        placeCityBuilding: () => ({ ok: true, suitability: 'ideal' }),
      },
      renderer: { overlay: {} },
      ui: { updateHint() {} },
      toast() {},
      exec(_res, meta) { sounds.push(meta.sound); },
    };
    const tool = createCityBuildingTool(app);

    tool.setBuilding('heat_exchanger');
    tool.down({ x: 4, y: 4 });
    tool.setBuilding('rail_construction_office');
    tool.down({ x: 5, y: 5 });
    tool.setBuilding('cottage');
    tool.down({ x: 6, y: 6 });

    expect(sounds).toEqual(['utility_heat', 'rail_clack', 'build']);
  });
});

describe('3. Local Ambience Tracklayer Sampling', () => {
  test('sampleViewportAmbience maps active tracklayer_edk to diesel/industry and catenary_car to electric without mutating state', () => {
    const cam = { x: 0, y: 0, zoom: 1.4, viewW: 1000, viewH: 800 };

    const idleState = {
      vehicles: [],
      industries: [],
      cityBuildings: [],
      towns: [],
      stations: [],
      construction: {
        tracklayers: [
          { id: 1, vehicleType: 'tracklayer_edk', status: 'idle', wx: 0, wy: 0 },
          { id: 2, vehicleType: 'catenary_car', status: 'idle', wx: 0, wy: 0 },
        ],
      },
    };
    const idleSnap = sampleViewportAmbience(idleState, cam);
    expect(idleSnap.trains.diesel.energy).toBe(0);
    expect(idleSnap.trains.electric.energy).toBe(0);
    expect(idleSnap.industry.energy).toBe(0);

    const activeState = {
      vehicles: [],
      industries: [],
      cityBuildings: [],
      towns: [],
      stations: [],
      construction: {
        tracklayers: [
          { id: 1, vehicleType: 'tracklayer_edk', status: 'working', wx: -50, wy: 0 },
          { id: 2, vehicleType: 'catenary_car', status: 'dispatching', wx: 50, wy: 0 },
        ],
      },
    };
    const beforeJson = JSON.stringify(activeState);
    const snap = sampleViewportAmbience(activeState, cam);
    expect(snap.trains.diesel.energy).toBeGreaterThan(0);
    expect(snap.industry.energy).toBeGreaterThan(0);
    expect(snap.trains.electric.energy).toBeGreaterThan(0);
    expect(JSON.stringify(activeState)).toBe(beforeJson);
  });
});

describe('4. Settings & Toolbar Volume and Mute Sync', () => {
  test('Ambient volume slider and Sound checkbox in settings.js stay synced with toolbar.js and soundscape', () => {
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const origLS = globalThis.localStorage;
    const origNode = globalThis.Node;
    const { doc, win, ls, makeEl, MockNode } = makeMockDom();
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.localStorage = ls;
    globalThis.Node = MockNode;

    try {
      setMuted(false);
      ls.setItem('tt.ambientVol', '75');

      const scCalls = { setVolume: [], setMuted: [], unlock: 0 };
      const soundscape = {
        setVolume(v) { scCalls.setVolume.push(v); },
        setMuted(m) { scCalls.setMuted.push(m); },
        unlock() { scCalls.unlock += 1; return true; },
      };

      const root = makeEl('div');
      const settingsBody = makeEl('div');
      const app = {
        speed: 1,
        tool: null,
        soundscape,
        game: {
          state: { settings: {}, date: { year: 1960, month: 0 }, vehicles: [], undoStack: [] },
          setSetting(k, v) { this.state.settings[k] = v; },
        },
        renderer: { overlay: {}, showLinks: false, showMetro: false, invalidateGround() {} },
        ui: {},
        wm: {
          open(_id, opts) {
            const update = opts.build(settingsBody);
            return { update };
          },
        },
        open() {},
        setTool() {},
        setSpeed() {},
        toast() {},
      };

      const toolbar = createToolbar(root, app);
      app.ui.refreshToolbar = toolbar.refresh;
      const winHandle = openSettings(app);
      winHandle.update();

      const tbSlider = findAll(root, (n) => n.tagName === 'INPUT' && n.classList.contains('tb-vol-slider'))[0];
      const setAmbSlider = findAll(settingsBody, (n) => n.tagName === 'INPUT' && n.dataset?.pref === 'ambientVol')[0];
      expect(tbSlider).toBeTruthy();
      expect(setAmbSlider).toBeTruthy();
      expect(tbSlider.value).toBe('75');
      expect(setAmbSlider.value).toBe('75');

      // Moving Settings Ambient Volume slider updates localStorage, soundscape, and toolbar slider
      setAmbSlider.value = '40';
      setAmbSlider.dispatch('input');
      expect(ls.getItem('tt.ambientVol')).toBe('40');
      expect(scCalls.setVolume[scCalls.setVolume.length - 1]).toBeCloseTo(0.4, 5);
      expect(tbSlider.value).toBe('40');

      // Moving Toolbar slider updates localStorage and Settings slider on sync
      tbSlider.value = '85';
      tbSlider.dispatch('input');
      winHandle.update();
      expect(ls.getItem('tt.ambientVol')).toBe('85');
      expect(setAmbSlider.value).toBe('85');

      // Toggling Sound checkbox in Settings calls soundscape.setMuted and soundscape.unlock
      const soundRow = findAll(settingsBody, (n) => n.tagName === 'LABEL' && n.children.some((c) => c.tagName === 'INPUT' && c.type === 'checkbox') && n.children.some((c) => /sound/i.test(c.textContent)))[0];
      const soundCheckbox = soundRow.children.find((c) => c.tagName === 'INPUT');
      expect(soundCheckbox).toBeTruthy();
      expect(soundCheckbox.checked).toBe(true);

      soundCheckbox.checked = false;
      soundCheckbox.dispatch('change');
      expect(isMuted()).toBe(true);
      expect(scCalls.setMuted[scCalls.setMuted.length - 1]).toBe(true);

      soundCheckbox.checked = true;
      soundCheckbox.dispatch('change');
      expect(isMuted()).toBe(false);
      expect(scCalls.setMuted[scCalls.setMuted.length - 1]).toBe(false);
      expect(scCalls.unlock).toBeGreaterThanOrEqual(1);
    } finally {
      setMuted(false);
      if (origDoc !== undefined) globalThis.document = origDoc;
      else delete globalThis.document;
      if (origWin !== undefined) globalThis.window = origWin;
      else delete globalThis.window;
      if (origLS !== undefined) globalThis.localStorage = origLS;
      else delete globalThis.localStorage;
      if (origNode !== undefined) globalThis.Node = origNode;
      else delete globalThis.Node;
    }
  });
});
