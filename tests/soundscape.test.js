/**
 * Tests for the procedural City Soundscape & Milestone Audio synthesizer (js/ui/soundscape.js).
 */
import { describe, test, expect } from 'bun:test';
import { CHIME_KINDS, CitySoundscape, createCitySoundscape } from '../js/ui/soundscape.js';

/** Build a rich mock AudioContext recording every created node, ramp, and oscillator schedule. */
function createMockAudioContext(initialState = 'running') {
  const gains = [];
  const filters = [];
  const oscillators = [];
  const bufferSources = [];
  const buffers = [];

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
    state: initialState,
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { kind: 'destination' },
    resumed: 0,
    closed: 0,
    gains,
    filters,
    oscillators,
    bufferSources,
    buffers,
    resume() {
      ctx.resumed++;
      ctx.state = 'running';
      return Promise.resolve();
    },
    close() {
      ctx.closed++;
      ctx.state = 'closed';
      return Promise.resolve();
    },
    createGain() {
      const g = makeNode({ kind: 'gain', gain: makeParam(1) });
      gains.push(g);
      return g;
    },
    createBiquadFilter() {
      const f = makeNode({
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
      });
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
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData() { return data; },
      };
      buffers.push(buf);
      return buf;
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

  return ctx;
}

describe('CitySoundscape — headless mode (no AudioContext)', () => {
  test('exports expected CHIME_KINDS, class, and factory', () => {
    expect(CHIME_KINDS).toEqual([
      'tech_unlock',
      'supply_milestone',
      'building_complete',
      'goal_complete',
    ]);
    const sc = createCitySoundscape({ muted: false });
    expect(sc instanceof CitySoundscape).toBe(true);
  });

  test('operates as a safe zero-throw no-op when AudioContext is absent', () => {
    const prevAC = globalThis.AudioContext;
    const prevWebkit = globalThis.webkitAudioContext;
    globalThis.AudioContext = undefined;
    globalThis.webkitAudioContext = undefined;
    try {
      const sc = createCitySoundscape({ muted: false });
      expect(sc.unlock()).toBe(false);
      expect(sc.getState().unlocked).toBe(false);

      // Update, volume, mute, chimes, and destroy must all succeed without throwing
      sc.update({ weather: { kind: 'rain', intensity: 0.8 }, timeOfDay: { hour: 14, phase: 'day' }, zoom: 1.5, activeCars: 120 });
      expect(sc.getState().weather.kind).toBe('rain');
      expect(sc.getState().targets.weather).toBeGreaterThan(0);

      for (const kind of CHIME_KINDS) {
        expect(sc.playChime(kind)).toBe(false);
      }

      expect(sc.setVolume(0.4)).toBe(0.4);
      expect(sc.setVolume(-2)).toBe(0);
      expect(sc.setVolume(5)).toBe(1);
      expect(sc.setMuted(true)).toBe(true);
      expect(sc.getState().targets.master).toBe(0);

      sc.destroy();
      expect(sc.getState().destroyed).toBe(true);
      // Idempotent destroy + post-destroy calls stay safe
      sc.destroy();
      sc.update({ weather: { kind: 'snow', intensity: 1 } });
      expect(sc.playChime('goal_complete')).toBe(false);
    } finally {
      globalThis.AudioContext = prevAC;
      globalThis.webkitAudioContext = prevWebkit;
    }
  });
});

describe('CitySoundscape — mock AudioContext synthesis & modulation', () => {
  test('lazily initializes graph on unlock() and ramps rain, snow, and clear weather gains', () => {
    const ctx = createMockAudioContext('running');
    const sc = createCitySoundscape({ audioCtx: ctx, muted: false });

    // Lazy: nothing created before unlock()
    expect(ctx.gains.length).toBe(0);
    expect(ctx.bufferSources.length).toBe(0);
    expect(ctx.oscillators.length).toBe(0);

    // Pre-unlock update is safe and stores state
    sc.update({ weather: { kind: 'clear', intensity: 0 }, zoom: 1, activeCars: 50 });
    expect(sc.getState().unlocked).toBe(false);

    expect(sc.unlock()).toBe(true);
    expect(sc.getState().unlocked).toBe(true);
    // masterGain, weatherGain, humGain
    expect(ctx.gains.length).toBe(3);
    expect(ctx.bufferSources.length).toBe(1);
    expect(ctx.bufferSources[0].loop).toBe(true);
    expect(ctx.bufferSources[0].startedAt).toBe(1.0);
    expect(ctx.oscillators.length).toBe(1); // ambient hum oscillator

    const [, weatherGain, humGain] = ctx.gains;

    // Clear weather -> weather bed gain ramps to 0
    sc.update({ weather: { kind: 'clear', intensity: 0 }, timeOfDay: { hour: 12, phase: 'day' }, zoom: 1.5, activeCars: 100 });
    expect(weatherGain.gain.value).toBe(0);
    expect(humGain.gain.value).toBeGreaterThan(0);

    // Rain -> weather bed gain ramps up cleanly
    sc.update({ weather: { kind: 'rain', intensity: 0.9 }, timeOfDay: { hour: 15, phase: 'day' }, zoom: 2.0, activeCars: 250 });
    const rainGain = weatherGain.gain.value;
    const busyHumGain = humGain.gain.value;
    expect(rainGain).toBeGreaterThan(0.2);
    expect(weatherGain.gain.calls.some((c) => c.fn === 'setTargetAtTime' && c.v === rainGain)).toBe(true);

    // Snow -> softer gain than heavy rain, still positive
    sc.update({ weather: { kind: 'snow', intensity: 0.7 }, timeOfDay: { hour: 23, phase: 'night' }, zoom: 0.5, activeCars: 10 });
    const snowGain = weatherGain.gain.value;
    const quietNightHum = humGain.gain.value;
    expect(snowGain).toBeGreaterThan(0);
    expect(snowGain).toBeLessThan(rainGain);
    expect(quietNightHum).toBeLessThan(busyHumGain);

    // Back to clear -> weather bed returns to 0
    sc.update({ weather: { kind: 'clear', intensity: 0 } });
    expect(weatherGain.gain.value).toBe(0);

    sc.destroy();
  });

  test('mute silences master, weather, and hum gains via setMuted() and update({ muted })', () => {
    const ctx = createMockAudioContext('running');
    const sc = createCitySoundscape({ audioCtx: ctx, muted: false });
    sc.unlock();

    const [masterGain, weatherGain, humGain] = ctx.gains;
    sc.update({ weather: { kind: 'rain', intensity: 0.8 }, zoom: 1.8, activeCars: 200 });
    expect(masterGain.gain.value).toBeGreaterThan(0);
    expect(weatherGain.gain.value).toBeGreaterThan(0);
    expect(humGain.gain.value).toBeGreaterThan(0);

    // Mute via update()
    sc.update({ muted: true });
    expect(sc.getState().muted).toBe(true);
    expect(masterGain.gain.value).toBe(0);
    expect(weatherGain.gain.value).toBe(0);
    expect(humGain.gain.value).toBe(0);
    expect(sc.playChime('tech_unlock')).toBe(false);

    // Unmute via setMuted(false)
    sc.setMuted(false);
    expect(sc.getState().muted).toBe(false);
    expect(masterGain.gain.value).toBeGreaterThan(0);
    expect(weatherGain.gain.value).toBeGreaterThan(0);

    // Mute via setMuted(true)
    sc.setMuted(true);
    expect(masterGain.gain.value).toBe(0);

    sc.destroy();
  });

  test('all 4 playChime kinds schedule oscillators with envelopes and ignore unknown kinds', () => {
    const ctx = createMockAudioContext('running');
    const sc = createCitySoundscape({ audioCtx: ctx, muted: false });
    sc.unlock();

    const baseOscCount = ctx.oscillators.length; // 1 for ambient hum
    expect(baseOscCount).toBe(1);

    let prevCount = baseOscCount;
    for (const kind of CHIME_KINDS) {
      const ok = sc.playChime(kind);
      expect(ok).toBe(true);
      expect(ctx.oscillators.length).toBeGreaterThan(prevCount);
      const added = ctx.oscillators.slice(prevCount);
      for (const osc of added) {
        expect(typeof osc.startedAt).toBe('number');
        expect(typeof osc.stoppedAt).toBe('number');
        expect(osc.stoppedAt).toBeGreaterThan(osc.startedAt);
      }
      prevCount = ctx.oscillators.length;
    }

    expect(sc.getState().chimesPlayed).toBe(4);
    expect(sc.playChime('nonexistent_chime')).toBe(false);
    expect(sc.oscillators).toBeUndefined();
    expect(ctx.oscillators.length).toBe(prevCount);

    sc.destroy();
  });

  test('setVolume clamps 0..1 and updates master gain proportionally', () => {
    const ctx = createMockAudioContext('running');
    const sc = createCitySoundscape({ audioCtx: ctx, muted: false });
    sc.unlock();

    const [masterGain] = ctx.gains;
    sc.setVolume(1);
    const fullGain = masterGain.gain.value;
    expect(fullGain).toBeGreaterThan(0);

    expect(sc.setVolume(0.5)).toBe(0.5);
    expect(masterGain.gain.value).toBeCloseTo(fullGain * 0.5, 6);

    expect(sc.setVolume(-10)).toBe(0);
    expect(masterGain.gain.value).toBe(0);

    expect(sc.setVolume(3.5)).toBe(1);
    expect(masterGain.gain.value).toBeCloseTo(fullGain, 6);

    // Non-finite input preserves current volume
    expect(sc.setVolume(NaN)).toBe(1);

    sc.destroy();
  });

  test('destroy() stops procedural sources, disconnects all nodes, and blocks further audio', () => {
    const ctx = createMockAudioContext('running');
    const sc = createCitySoundscape({ audioCtx: ctx, muted: false });
    sc.unlock();

    const [masterGain, weatherGain, humGain] = ctx.gains;
    const [weatherFilter, humFilter] = ctx.filters;
    const weatherSrc = ctx.bufferSources[0];
    const humOsc = ctx.oscillators[0];

    sc.destroy();
    expect(sc.getState().destroyed).toBe(true);
    expect(sc.getState().unlocked).toBe(false);

    expect(weatherSrc.stoppedAt).not.toBeNull();
    expect(humOsc.stoppedAt).not.toBeNull();
    expect(weatherSrc.disconnected).toBe(true);
    expect(humOsc.disconnected).toBe(true);
    expect(weatherFilter.disconnected).toBe(true);
    expect(humFilter.disconnected).toBe(true);
    expect(weatherGain.disconnected).toBe(true);
    expect(humGain.disconnected).toBe(true);
    expect(masterGain.disconnected).toBe(true);

    // Post-destroy operations are safe no-ops
    expect(sc.unlock()).toBe(false);
    expect(sc.playChime('goal_complete')).toBe(false);
  });
});
