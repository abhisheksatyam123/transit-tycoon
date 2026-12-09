/**
 * Tests for Wave 15 Track 15D — Zoom-Aware Localized Spatial Audio & Viewport Ambience Mixer.
 */
import { describe, test, expect } from 'bun:test';
import {
  setAudioCamera,
  getAudioCamera,
  projectTileToWorld,
  viewportMarginForZoom,
  computeSpatial,
} from '../js/audio/spatial.js';
import {
  sampleViewportAmbience,
  LocalAmbienceMixer,
} from '../js/audio/localAmbience.js';
import { playNationConstructionSfx } from '../js/audio/nationSfx.js';
import { createCitySoundscape } from '../js/ui/soundscape.js';

/** Build a mock AudioContext supporting GainNode, StereoPannerNode, BiquadFilterNode, Oscillator, and BufferSource. */
function createMockAudioContext(withPanner = true) {
  const gains = [];
  const panners = [];
  const filters = [];
  const oscillators = [];
  const bufferSources = [];

  function makeParam(initial = 0) {
    const calls = [];
    const p = {
      value: initial,
      calls,
      setValueAtTime(v, t) { p.value = v; calls.push({ fn: 'setValueAtTime', v, t }); },
      setTargetAtTime(v, t, tc) { p.value = v; calls.push({ fn: 'setTargetAtTime', v, t, tc }); },
      linearRampToValueAtTime(v, t) { p.value = v; calls.push({ fn: 'linearRampToValueAtTime', v, t }); },
      exponentialRampToValueAtTime(v, t) { p.value = v; calls.push({ fn: 'exponentialRampToValueAtTime', v, t }); },
    };
    return p;
  }

  function makeNode(extra = {}) {
    const node = {
      connectedTo: [],
      disconnected: false,
      connect(dest) { node.connectedTo.push(dest); return dest; },
      disconnect() { node.disconnected = true; },
      ...extra,
    };
    return node;
  }

  const ctx = {
    state: 'running',
    currentTime: 2.0,
    sampleRate: 44100,
    destination: { kind: 'destination' },
    gains,
    panners,
    filters,
    oscillators,
    bufferSources,
    createGain() {
      const g = makeNode({ kind: 'gain', gain: makeParam(1) });
      gains.push(g);
      return g;
    },
    createBiquadFilter() {
      const f = makeNode({ kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1) });
      filters.push(f);
      return f;
    },
    createOscillator() {
      const o = makeNode({
        kind: 'oscillator',
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null,
        stoppedAt: null,
        start(t = 0) { o.startedAt = t; },
        stop(t = 0) { o.stoppedAt = t; },
      });
      oscillators.push(o);
      return o;
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return { numberOfChannels: channels, length, sampleRate, getChannelData() { return data; } };
    },
    createBufferSource() {
      const s = makeNode({
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        startedAt: null,
        stoppedAt: null,
        start(t = 0) { s.startedAt = t; },
        stop(t = 0) { s.stoppedAt = t; },
      });
      bufferSources.push(s);
      return s;
    },
  };

  if (withPanner) {
    ctx.createStereoPanner = () => {
      const p = makeNode({ kind: 'panner', pan: makeParam(0) });
      panners.push(p);
      return p;
    };
  }

  return ctx;
}

describe('spatial.js — pure zoom-aware spatial audio math', () => {
  test('projectTileToWorld matches 2:1 diamond isometric projection', () => {
    expect(projectTileToWorld(0, 0, 0)).toEqual({ wx: 0, wy: 0 });
    expect(projectTileToWorld(10, 4, 2)).toEqual({ wx: (10 - 4) * 32, wy: (10 + 4) * 16 - 2 * 8 });
  });

  test('setAudioCamera and getAudioCamera store and clear camera snapshot', () => {
    setAudioCamera({ x: 120, y: 240, zoom: 1.5, viewW: 1280, viewH: 720 });
    expect(getAudioCamera()).toEqual({ x: 120, y: 240, zoom: 1.5, viewW: 1280, viewH: 720 });
    setAudioCamera(null);
    expect(getAudioCamera()).toBeNull();
  });

  test('viewport culling tightens when zoomed in vs zoomed out', () => {
    // Source at wx = 450 relative to cam.x = 0, viewW = 1000
    // At zoom = 0.8: nx = 2 * 450 * 0.8 / 1000 = 0.72 -> inside viewport (audible)
    // At zoom = 2.0: nx = 2 * 450 * 2.0 / 1000 = 1.80 -> well outside margin (culled)
    const camOut = { x: 0, y: 0, zoom: 0.8, viewW: 1000, viewH: 800 };
    const camIn = { x: 0, y: 0, zoom: 2.0, viewW: 1000, viewH: 800 };

    const outRes = computeSpatial({ wx: 450, wy: 0 }, camOut);
    const inRes = computeSpatial({ wx: 450, wy: 0 }, camIn);

    expect(outRes.audible).toBe(true);
    expect(outRes.gain).toBeGreaterThan(0.2);
    expect(inRes).toEqual({ audible: false, gain: 0, pan: 0 });
  });

  test('zoom-tightened viewport margins shrink monotonically as zoom increases', () => {
    expect(viewportMarginForZoom(0.5)).toBeCloseTo(0.25, 6);
    expect(viewportMarginForZoom(0.8)).toBeCloseTo(0.25, 6);
    expect(viewportMarginForZoom(1.2)).toBeCloseTo(0.18, 6);
    expect(viewportMarginForZoom(2.2)).toBeCloseTo(0.14, 6);
    expect(viewportMarginForZoom(3.7)).toBeCloseTo(0.08, 6);
    expect(viewportMarginForZoom(4.0)).toBeCloseTo(0.08, 6);

    // At nx = 1.15 (over = 0.15): audible at zoom 1.2 (margin 0.18) but culled at zoom 3.0 (margin 0.108)
    const camMid = { x: 0, y: 0, zoom: 1.2, viewW: 1000, viewH: 800 };
    const camTight = { x: 0, y: 0, zoom: 3.0, viewW: 1000, viewH: 800 };
    const wxMid = (1.15 * 1000) / (2 * 1.2);
    const wxTight = (1.15 * 1000) / (2 * 3.0);

    expect(computeSpatial({ wx: wxMid, wy: 0 }, camMid).audible).toBe(true);
    expect(computeSpatial({ wx: wxTight, wy: 0 }, camTight).audible).toBe(false);
  });

  test('radial center attenuation drops off from center and sharpens with zoom', () => {
    const camLow = { x: 0, y: 0, zoom: 0.8, viewW: 1000, viewH: 800 };
    const camHigh = { x: 0, y: 0, zoom: 3.0, viewW: 1000, viewH: 800 };

    const centerLow = computeSpatial({ wx: 0, wy: 0 }, camLow);
    const edgeLow = computeSpatial({ wx: 500, wy: 0 }, camLow); // nx = 0.8
    const centerHigh = computeSpatial({ wx: 0, wy: 0 }, camHigh);
    const edgeHigh = computeSpatial({ wx: (0.8 * 1000) / (2 * 3.0), wy: 0 }, camHigh); // same nx = 0.8

    expect(centerLow.gain).toBeGreaterThan(edgeLow.gain);
    expect(centerHigh.gain).toBeGreaterThan(edgeHigh.gain);
    // Relative radial dropoff at same normalized screen radius is sharper at high zoom
    expect(edgeHigh.gain / centerHigh.gain).toBeLessThan(edgeLow.gain / centerLow.gain);
    // Center zoom presence boost is stronger when zoomed in
    expect(centerHigh.gain).toBeGreaterThan(centerLow.gain);
  });

  test('stereo pan stays strictly within [-0.85, +0.85] and tracks left/right screen position', () => {
    const cam = { x: 0, y: 0, zoom: 1.0, viewW: 1000, viewH: 800 };
    const center = computeSpatial({ wx: 0, wy: 0 }, cam);
    const left = computeSpatial({ wx: -250, wy: 0 }, cam);
    const right = computeSpatial({ wx: 250, wy: 0 }, cam);
    const farLeft = computeSpatial({ wx: -560, wy: 0 }, cam);
    const farRight = computeSpatial({ wx: 560, wy: 0 }, cam);

    expect(center.pan).toBe(0);
    expect(left.pan).toBeLessThan(0);
    expect(right.pan).toBeGreaterThan(0);
    expect(left.pan).toBeCloseTo(-0.425, 4);
    expect(right.pan).toBeCloseTo(0.425, 4);
    expect(farLeft.pan).toBe(-0.85);
    expect(farRight.pan).toBe(0.85);
  });

  test('minGain floor keeps player build/demolish edits audible even outside viewport', () => {
    const cam = { x: 0, y: 0, zoom: 2.0, viewW: 800, viewH: 600 };
    const withoutFloor = computeSpatial({ wx: 5000, wy: 0 }, cam);
    const withFloorOpt = computeSpatial({ wx: 5000, wy: 0 }, cam, { minGain: 0.35 });
    const withFloorProp = computeSpatial({ wx: -5000, wy: 0, minGain: 0.35 }, cam);

    expect(withoutFloor.audible).toBe(false);
    expect(withFloorOpt.audible).toBe(true);
    expect(withFloorOpt.gain).toBeCloseTo(0.35, 6);
    expect(withFloorOpt.pan).toBe(0.85);

    expect(withFloorProp.audible).toBe(true);
    expect(withFloorProp.gain).toBeCloseTo(0.35, 6);
    expect(withFloorProp.pan).toBe(-0.85);
  });
});

describe('nationSfx.js — spatial routing for construction foley', () => {
  test('culls off-screen nation construction SFX and plays on-screen with spatial bus', () => {
    const ctx = createMockAudioContext(true);
    setAudioCamera({ x: 0, y: 0, zoom: 2.0, viewW: 800, viewH: 600 });
    try {
      const culled = playNationConstructionSfx('industrial', ctx, { wx: 4000, wy: 0 });
      expect(culled.played).toBe(false);
      expect(culled.nodesCreated).toBe(0);
      expect(ctx.oscillators.length).toBe(0);

      const audible = playNationConstructionSfx('industrial', ctx, { wx: 100, wy: 0 });
      expect(audible.played).toBe(true);
      expect(audible.nodesCreated).toBeGreaterThan(2);
      expect(ctx.panners.length).toBe(1);
      expect(ctx.panners[0].pan.value).toBeGreaterThan(0);
    } finally {
      setAudioCamera(null);
    }
  });
});

describe('localAmbience.js — viewport ambience sampler & procedural mixer', () => {
  test('zooming onto a steel mill isolates heavy industry and ignores far-away towns/trains', () => {
    const millPos = projectTileToWorld(20, 20);
    const cam = { x: millPos.wx, y: millPos.wy, zoom: 2.2, viewW: 1000, viewH: 800 };
    const state = {
      industries: [
        { id: 1, typeId: 'steel_mill', name: 'Ironforge Steel Mill', x: 19, y: 19, w: 3, h: 3 },
      ],
      towns: [
        { id: 1, name: 'Farville', x: 80, y: 80, population: 4500 },
      ],
      vehicles: [
        { id: 1, kind: 'train', modelId: 'eng_puffer', state: 'running', x: 80, y: 80, speed: 0.18 },
      ],
      stations: [],
      cityBuildings: [],
    };

    const sample = sampleViewportAmbience(state, cam, { hour: 13, phase: 'day' });
    expect(sample.presence).toBe(1);
    expect(sample.industry.energy).toBeGreaterThan(0.5);
    expect(sample.town.energy).toBe(0);
    expect(sample.trains.steam.energy).toBe(0);
    expect(sample.countryside.energy).toBeLessThan(0.35);
  });

  test('zooming onto a passing steam or maglev train isolates its traction and tracks stereo pan', () => {
    const camCenter = projectTileToWorld(30, 30);
    const cam = { x: camCenter.wx, y: camCenter.wy, zoom: 2.0, viewW: 1000, viewH: 800 };

    // Steam locomotive slightly to the left (tx < ty shifts wx negative)
    const steamState = {
      vehicles: [
        { id: 1, kind: 'train', modelId: 'eng_puffer', state: 'running', x: 28, y: 32, speed: 0.16 },
      ],
      industries: [],
      towns: [],
      stations: [],
    };
    const steamSample = sampleViewportAmbience(steamState, cam);
    expect(steamSample.trains.steam.energy).toBeGreaterThan(0.4);
    expect(steamSample.trains.steam.pan).toBeLessThan(0);
    expect(steamSample.trains.maglev.energy).toBe(0);
    expect(steamSample.trains.diesel.energy).toBe(0);
    expect(steamSample.trains.electric.energy).toBe(0);

    // Maglev train slightly to the right (tx > ty shifts wx positive)
    const maglevState = {
      vehicles: [
        { id: 2, kind: 'train', modelId: 'eng_maglev_x', state: 'running', x: 32, y: 28, speed: 0.30 },
      ],
      industries: [],
      towns: [],
      stations: [],
    };
    const maglevSample = sampleViewportAmbience(maglevState, cam);
    expect(maglevSample.trains.maglev.energy).toBeGreaterThan(0.4);
    expect(maglevSample.trains.maglev.pan).toBeGreaterThan(0);
    expect(maglevSample.trains.steam.energy).toBe(0);
  });

  test('zooming into open countryside produces peaceful countryside breeze, suppressed when zoomed out', () => {
    const emptyState = { industries: [], towns: [], vehicles: [], stations: [], cityBuildings: [] };
    const camIn = { x: 0, y: 0, zoom: 1.8, viewW: 1000, viewH: 800 };
    const camOut = { x: 0, y: 0, zoom: 0.6, viewW: 1000, viewH: 800 };

    const inSample = sampleViewportAmbience(emptyState, camIn);
    const outSample = sampleViewportAmbience(emptyState, camOut);

    expect(inSample.countryside.energy).toBeGreaterThan(0.8);
    expect(inSample.presence).toBe(1);

    expect(outSample.countryside.energy).toBe(0);
    expect(outSample.presence).toBeCloseTo(0.25, 6);
  });

  test('town bustle scales down at night (0.55x) and aviation detects visible airports & aircraft', () => {
    const p = projectTileToWorld(15, 15);
    const cam = { x: p.wx, y: p.wy, zoom: 1.6, viewW: 1000, viewH: 800 };
    const state = {
      towns: [{ id: 1, x: 15, y: 15, population: 1200 }],
      stations: [{ id: 1, kind: 'airport', name: 'Metro Airport', x: 16, y: 15 }],
      vehicles: [{ id: 1, kind: 'aircraft', modelId: 'air_evtol_taxi', state: 'running', x: 15, y: 16, speed: 0.25 }],
      industries: [],
      cityBuildings: [],
    };

    const day = sampleViewportAmbience(state, cam, { hour: 12, phase: 'day' });
    const night = sampleViewportAmbience(state, cam, { hour: 23, phase: 'night' });

    expect(day.town.energy).toBeGreaterThan(night.town.energy);
    expect(day.aviation.energy).toBeGreaterThan(0.5);
  });

  test('LocalAmbienceMixer and CitySoundscape crossfade beds smoothly with 0.22s time constant and destroy cleanly', () => {
    const ctx = createMockAudioContext(true);
    const sc = createCitySoundscape({ audioCtx: ctx, muted: false });
    sc.unlock();

    // Before passing state+camera, only the 3 base soundscape gains exist (100% backward compatible)
    expect(ctx.gains.length).toBe(3);

    const p = projectTileToWorld(20, 20);
    const cam = { x: p.wx, y: p.wy, zoom: 2.0, viewW: 1000, viewH: 800 };
    const state = {
      industries: [{ id: 1, typeId: 'steel_mill', x: 20, y: 20, w: 2, h: 2 }],
      towns: [],
      vehicles: [],
      stations: [],
    };

    sc.update({ weather: { kind: 'clear', intensity: 0 }, zoom: 2.0, state, camera: cam });
    expect(ctx.gains.length).toBeGreaterThan(3);
    expect(ctx.panners.length).toBe(9);
    // Verify 0.22s smooth crossfade time constant used on local ambience beds
    const used022 = ctx.gains.some((g) => g.gain.calls.some((c) => c.fn === 'setTargetAtTime' && c.tc === 0.22));
    expect(used022).toBe(true);
    expect(sc.getState().localAmbience.industry.energy).toBeGreaterThan(0.5);

    // Also verify LocalAmbienceMixer works gracefully without StereoPannerNode
    const noPanCtx = createMockAudioContext(false);
    const bus = noPanCtx.createGain();
    const mixer = new LocalAmbienceMixer(noPanCtx, bus);
    mixer.update(sampleViewportAmbience(state, cam));
    expect(mixer.getState().active).toBe(true);
    expect(mixer.getState().targets.industry.gain).toBeGreaterThan(0);
    mixer.destroy();
    expect(mixer.getState().destroyed).toBe(true);

    sc.destroy();
    expect(sc.getState().destroyed).toBe(true);
  });
});
