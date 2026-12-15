/**
 * Procedural Web Audio sound effects synthesizer for Civilization / RTS gameplay.
 * 100% pure-code Web Audio API synthesis — ZERO audio files, ZERO external URLs,
 * ZERO DOM dependencies, safe no-op in headless Node environments, and supports
 * injecting a mock/custom `audioCtx` via `opts.audioCtx` for deterministic testing.
 */

import { computeSpatial, getAudioCamera } from './spatial.js';
import { isMuted, getSfxVolume, getAudioContext, getMasterGain, unlockAudio } from './sfx.js';

/** Global voice cap per AudioContext for civSfx. */
export const MAX_CIV_VOICES = 24;

/** All supported procedural Civilization / RTS sound effect kinds. */
export const CIV_SFX_KINDS = Object.freeze([
  'chop',
  'mine',
  'build',
  'dropoff',
  'select',
  'order',
  'melee',
  'arrow',
  'chariot',
  'cannon',
  'tank_fire',
  'laser',
  'era_up',
  'transit_board',
  'musket_fire',
  'sniper_crack',
  'mg_burst',
  'rail_shot',
  'flamethrower_whoosh',
  'trebuchet_launch',
  'elephant_trumpet',
  'monk_heal',
  'wonder_complete',
  'city_capture',
  'missile_launch',
  'aa_intercept',
  'carrier_sortie',
  'sonar_ping',
  'victory_fanfare',
  'diplomacy_chime',
]);

/** Per-kind default minimum interval (ms) to prevent voice stacking on rapid triggers. */
const DEFAULT_MIN_INTERVAL_MS = Object.freeze({
  chop: 75,
  mine: 75,
  build: 90,
  dropoff: 70,
  select: 40,
  order: 50,
  melee: 70,
  arrow: 65,
  chariot: 140,
  cannon: 110,
  tank_fire: 110,
  laser: 65,
  era_up: 300,
  transit_board: 90,
  musket_fire: 90,
  sniper_crack: 110,
  mg_burst: 140,
  rail_shot: 130,
  flamethrower_whoosh: 180,
  trebuchet_launch: 180,
  elephant_trumpet: 220,
  monk_heal: 160,
  wonder_complete: 400,
  city_capture: 400,
  missile_launch: 180,
  aa_intercept: 120,
  carrier_sortie: 200,
  sonar_ping: 250,
  victory_fanfare: 450,
  diplomacy_chime: 140,
});

/** Cached 1-second deterministic white-noise AudioBuffer per AudioContext. */
const noiseBufferCache = new WeakMap();
/** Track per-trigger spatial buses so GainNode/StereoPannerNode disconnect once all sources end. */
const spatialBusCleanups = new WeakMap();
/** Per-context rate-limiting and active voice tracking. */
const ctxStateMap = new WeakMap();
/** Per-custom-context DynamicsCompressorNode limiter cache. */
const customLimiterCache = new WeakMap();

function getCtxState(ctx) {
  let st = ctxStateMap.get(ctx);
  if (!st) {
    st = { lastPlayed: Object.create(null), voices: new Set() };
    ctxStateMap.set(ctx, st);
  }
  return st;
}

function getNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function pruneCivVoices(ctx, now) {
  const st = getCtxState(ctx);
  for (const v of st.voices) {
    if (v.endAt <= now) st.voices.delete(v);
  }
  return st;
}

function safeDisconnectNode(node) {
  if (node && typeof node.disconnect === 'function') {
    try { node.disconnect(); } catch { /* ignore */ }
  }
}

function trackCivVoice(ctx, src, dur, delay = 0, nodesToDisconnect = []) {
  if (!ctx || !src) return;
  const st = getCtxState(ctx);
  const entry = { endAt: getNowMs() + (Math.max(0, delay) + Math.max(0.015, dur) + 0.08) * 1000 };
  st.voices.add(entry);
  const prevEnded = src.onended;
  src.onended = () => {
    st.voices.delete(entry);
    safeDisconnectNode(src);
    for (let i = 0; i < nodesToDisconnect.length; i++) {
      safeDisconnectNode(nodesToDisconnect[i]);
    }
    if (typeof prevEnded === 'function') {
      try { prevEnded(); } catch { /* ignore */ }
    }
  };
}

function getCustomContextLimiter(ctx) {
  if (!ctx) return null;
  if (customLimiterCache.has(ctx)) return customLimiterCache.get(ctx);
  if (typeof ctx.createDynamicsCompressor === 'function' && ctx.destination) {
    try {
      const comp = ctx.createDynamicsCompressor();
      if (comp.threshold) comp.threshold.value = -10;
      if (comp.knee) comp.knee.value = 12;
      if (comp.ratio) comp.ratio.value = 12;
      if (comp.attack) comp.attack.value = 0.003;
      if (comp.release) comp.release.value = 0.12;
      comp.connect(ctx.destination);
      customLimiterCache.set(ctx, comp);
      return comp;
    } catch { /* fallback to destination */ }
  }
  return ctx.destination || null;
}

function resolveDefaultDest(ctx) {
  const sharedCtx = getAudioContext();
  const sharedMaster = getMasterGain();
  if (sharedCtx && ctx === sharedCtx && sharedMaster) return sharedMaster;
  return getCustomContextLimiter(ctx);
}

/** Resolve volume scalar (0..1) respecting global SFX mute & volume controls. */
function getVolumeScale() {
  if (isMuted()) return 0;
  const vol = Number(getSfxVolume());
  if (!Number.isFinite(vol)) return 1;
  return Math.max(0, Math.min(1, vol / 100));
}

/**
 * Resolve a usable AudioContext: uses injected `audioCtx` if valid, otherwise uses the shared
 * `sfx.js` AudioContext (unlocking lazily when available). Returns `null` safely in headless Node.
 *
 * @param {any} audioCtx
 * @returns {any|null}
 */
function resolveAudioContext(audioCtx) {
  if (audioCtx !== null && audioCtx !== undefined) {
    if (
      typeof audioCtx.createOscillator === 'function' &&
      typeof audioCtx.createGain === 'function'
    ) {
      return audioCtx;
    }
    return null;
  }

  let shared = getAudioContext();
  if (!shared || shared.state === 'closed') {
    unlockAudio();
    shared = getAudioContext();
  }
  if (
    shared &&
    shared.state !== 'closed' &&
    typeof shared.createOscillator === 'function' &&
    typeof shared.createGain === 'function'
  ) {
    return shared;
  }
  return null;
}

/** Ensure a context is running; attempt resume if suspended and return false so nodes are not queued. */
function isContextRunning(ctx) {
  if (!ctx) return false;
  if (typeof ctx.state === 'string' && ctx.state !== 'running') {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
    return false;
  }
  return true;
}

/** Safely schedule a parameter value at time `t`. */
function setParamAt(param, value, t) {
  if (!param) return;
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, t);
  } else if ('value' in param) {
    param.value = value;
  }
}

/** Safely schedule an exponential ramp on an AudioParam. */
function rampParamExp(param, value, t) {
  if (!param) return;
  const safeVal = Math.max(0.0001, value);
  if (typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(safeVal, t);
  } else if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(safeVal, t);
  } else if ('value' in param) {
    param.value = safeVal;
  }
}

/** Disconnect a per-trigger spatial bus once all sources feeding it have ended. */
function disconnectSpatialBus(bus) {
  if (!bus || bus.disconnected) return;
  bus.disconnected = true;
  try { if (bus.gain && typeof bus.gain.disconnect === 'function') bus.gain.disconnect(); } catch { /* ignore */ }
  try { if (bus.panner && typeof bus.panner.disconnect === 'function') bus.panner.disconnect(); } catch { /* ignore */ }
  if (bus.gain) spatialBusCleanups.delete(bus.gain);
}

/** Attach an onended cleanup hook for a source feeding a per-trigger spatial bus. */
function trackSpatialSource(src, out) {
  const bus = out && spatialBusCleanups.get(out);
  if (!bus || !src) return;
  bus.remaining += 1;
  const prevEnded = src.onended;
  src.onended = () => {
    if (typeof prevEnded === 'function') {
      try { prevEnded(); } catch { /* ignore */ }
    }
    bus.remaining -= 1;
    if (bus.remaining <= 0) disconnectSpatialBus(bus);
  };
}

/** Return a cached 1-second deterministic white-noise AudioBuffer for the given AudioContext. */
function getSharedNoiseBuffer(ctx) {
  if (!ctx || typeof ctx.createBuffer !== 'function') return null;
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;
  const sampleRate = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const len = Math.max(1, Math.floor(sampleRate));
  const buffer = ctx.createBuffer(1, len, sampleRate);
  if (buffer && typeof buffer.getChannelData === 'function') {
    const data = buffer.getChannelData(0);
    let seed = 0x517cc1b7;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

/**
 * Create and schedule a single oscillator + gain envelope node pair.
 * Returns the number of AudioNodes created (2: oscillator + gain).
 */
function scheduleTone(ctx, type, f0, f1, dur, vol, delay = 0, dest = null) {
  const now = typeof ctx.currentTime === 'number' && Number.isFinite(ctx.currentTime)
    ? ctx.currentTime
    : 0;
  const t = now + Math.max(0, delay);
  const safeDur = Math.max(0.015, dur);
  const peak = Math.max(0.001, vol);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  setParamAt(osc.frequency, Math.max(20, f0), t);
  if (f1 !== f0) {
    rampParamExp(osc.frequency, Math.max(20, f1), t + safeDur);
  }

  setParamAt(gain.gain, 0.0001, t);
  rampParamExp(gain.gain, peak, t + Math.min(0.012, safeDur * 0.25));
  rampParamExp(gain.gain, 0.0001, t + safeDur);

  osc.connect(gain);
  const out = dest || resolveDefaultDest(ctx);
  if (out) {
    gain.connect(out);
  }

  trackCivVoice(ctx, osc, safeDur, delay, [gain]);
  trackSpatialSource(osc, out);
  if (typeof osc.start === 'function') osc.start(t);
  if (typeof osc.stop === 'function') osc.stop(t + safeDur + 0.03);

  return 2;
}

/**
 * Create a deterministic filtered noise burst when the AudioContext supports audio buffers.
 * Supports optional filter frequency sweep via `filterFreqEnd`.
 * Falls back cleanly to 0 nodes on minimal oscillator/gain-only mocks.
 */
function scheduleNoiseBurst(
  ctx,
  dur,
  filterType,
  filterFreq,
  q,
  vol,
  delay = 0,
  dest = null,
  filterFreqEnd = null,
) {
  if (
    typeof ctx.createBuffer !== 'function' ||
    typeof ctx.createBufferSource !== 'function'
  ) {
    return 0;
  }

  const now = typeof ctx.currentTime === 'number' && Number.isFinite(ctx.currentTime)
    ? ctx.currentTime
    : 0;
  const t = now + Math.max(0, delay);
  const safeDur = Math.max(0.015, dur);
  const buffer = getSharedNoiseBuffer(ctx);
  if (!buffer) return 0;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (safeDur > 1) src.loop = true;

  const gain = ctx.createGain();
  setParamAt(gain.gain, Math.max(0.001, vol), t);
  rampParamExp(gain.gain, 0.0001, t + safeDur);

  let nodesCreated = 2; // bufferSource + gain
  let filter = null;

  if (typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = filterType;
    setParamAt(filter.frequency, Math.max(40, filterFreq), t);
    if (typeof filterFreqEnd === 'number' && Number.isFinite(filterFreqEnd) && filterFreqEnd !== filterFreq) {
      rampParamExp(filter.frequency, Math.max(40, filterFreqEnd), t + safeDur);
    }
    if (filter.Q && typeof q === 'number') {
      setParamAt(filter.Q, q, t);
    }
    src.connect(filter);
    filter.connect(gain);
    nodesCreated += 1;
  } else {
    src.connect(gain);
  }

  const out = dest || resolveDefaultDest(ctx);
  if (out) {
    gain.connect(out);
  }
  trackCivVoice(ctx, src, safeDur, delay, filter ? [filter, gain] : [gain]);
  trackSpatialSource(src, out);
  if (typeof src.start === 'function') src.start(t);
  if (typeof src.stop === 'function') src.stop(t + safeDur + 0.02);

  return nodesCreated;
}

/**
 * Synthesis recipe table keyed by `CIV_SFX_KINDS`.
 * Each handler returns the count of AudioNodes created.
 *
 * @type {Record<string, (ctx: any, vol: number, pitch: number, dest: any, opts: any) => number>}
 */
const CIV_SYNTHS = {
  /** Woody thwack: filtered noise burst + low wood resonance. */
  chop(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'triangle', 195 * pitch, 82 * pitch, 0.095, 0.24 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 430 * pitch, 240 * pitch, 0.055, 0.13 * vol, 0.004, dest);
    n += scheduleNoiseBurst(ctx, 0.05, 'bandpass', 1150 * pitch, 1.7, 0.24 * vol, 0, dest, 680 * pitch);
    return n;
  },

  /** Metallic pickaxe clink: high harmonic sine/triangle ping + spark transient. */
  mine(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'triangle', 1860 * pitch, 1810 * pitch, 0.16, 0.15 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 2890 * pitch, 2830 * pitch, 0.13, 0.11 * vol, 0.002, dest);
    n += scheduleTone(ctx, 'sine', 4320 * pitch, 4180 * pitch, 0.085, 0.07 * vol, 0.004, dest);
    n += scheduleNoiseBurst(ctx, 0.03, 'highpass', 3400 * pitch, 1.2, 0.14 * vol, 0, dest);
    return n;
  },

  /** Rhythmic hammer tap: twin mallet/timber strikes with subtle nail ring. */
  build(ctx, vol, pitch, dest) {
    let n = 0;
    // Tap 1
    n += scheduleTone(ctx, 'triangle', 240 * pitch, 128 * pitch, 0.075, 0.21 * vol, 0, dest);
    n += scheduleNoiseBurst(ctx, 0.045, 'bandpass', 1650 * pitch, 1.6, 0.18 * vol, 0, dest);
    // Tap 2
    n += scheduleTone(ctx, 'triangle', 268 * pitch, 142 * pitch, 0.075, 0.19 * vol, 0.11, dest);
    n += scheduleTone(ctx, 'sine', 1180 * pitch, 960 * pitch, 0.05, 0.07 * vol, 0.112, dest);
    n += scheduleNoiseBurst(ctx, 0.04, 'bandpass', 1850 * pitch, 1.8, 0.16 * vol, 0.11, dest);
    return n;
  },

  /** Warm wooden/coin deposit chime. */
  dropoff(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'triangle', 185 * pitch, 118 * pitch, 0.065, 0.16 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 587.33 * pitch, 587.33 * pitch, 0.11, 0.14 * vol, 0.02, dest);
    n += scheduleTone(ctx, 'sine', 880.0 * pitch, 880.0 * pitch, 0.18, 0.15 * vol, 0.075, dest);
    n += scheduleTone(ctx, 'triangle', 1760.0 * pitch, 1745.0 * pitch, 0.11, 0.045 * vol, 0.08, dest);
    return n;
  },

  /** Crisp RTS unit acknowledgement click. */
  select(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'sine', 980 * pitch, 1320 * pitch, 0.032, 0.13 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 660 * pitch, 880 * pitch, 0.04, 0.08 * vol, 0.012, dest);
    return n;
  },

  /** Subtle two-tone move/gather/attack confirmation. */
  order(ctx, vol, pitch, dest, opts) {
    const orderType = opts && typeof opts.orderType === 'string' ? opts.orderType : 'move';
    let fA = 523.25; // C5
    let fB = 659.25; // E5
    let wave = 'sine';
    if (orderType === 'attack') {
      fA = 440.0; // A4
      fB = 659.25; // E5
      wave = 'triangle';
    } else if (orderType === 'gather') {
      fA = 493.88; // B4
      fB = 587.33; // D5
    }
    let n = 0;
    n += scheduleTone(ctx, wave, fA * pitch, fA * pitch, 0.055, 0.12 * vol, 0, dest);
    n += scheduleTone(ctx, wave, fB * pitch, fB * pitch, 0.085, 0.13 * vol, 0.055, dest);
    n += scheduleTone(ctx, 'sine', fB * 0.5 * pitch, fB * 0.5 * pitch, 0.075, 0.05 * vol, 0.055, dest);
    return n;
  },

  /** Sword/spear/club clash: metallic ring + scrape + low impact thud. */
  melee(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'triangle', 165 * pitch, 68 * pitch, 0.08, 0.2 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 1420 * pitch, 1080 * pitch, 0.12, 0.13 * vol, 0.005, dest);
    n += scheduleTone(ctx, 'sine', 2280 * pitch, 1940 * pitch, 0.095, 0.09 * vol, 0.008, dest);
    n += scheduleNoiseBurst(ctx, 0.065, 'highpass', 2600 * pitch, 1.5, 0.18 * vol, 0, dest);
    return n;
  },

  /** Bowstring twang + aerodynamic arrow whoosh. */
  arrow(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'triangle', 245 * pitch, 142 * pitch, 0.085, 0.16 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 490 * pitch, 310 * pitch, 0.06, 0.09 * vol, 0.004, dest);
    n += scheduleNoiseBurst(ctx, 0.13, 'bandpass', 1850 * pitch, 2.2, 0.16 * vol, 0.025, dest, 780 * pitch);
    return n;
  },

  /** Rhythmic hoofbeat / wooden wheel rumble. */
  chariot(ctx, vol, pitch, dest) {
    let n = 0;
    // Rolling wheel rumble bed
    n += scheduleTone(ctx, 'sawtooth', 70 * pitch, 60 * pitch, 0.25, 0.07 * vol, 0, dest);
    n += scheduleNoiseBurst(ctx, 0.26, 'lowpass', 280 * pitch, 1.0, 0.14 * vol, 0, dest);
    // Three-beat gallop hoofbeats
    const beats = [
      { delay: 0, f0: 155, f1: 72, gain: 0.18 },
      { delay: 0.085, f0: 170, f1: 78, gain: 0.15 },
      { delay: 0.165, f0: 148, f1: 68, gain: 0.17 },
    ];
    for (let i = 0; i < beats.length; i++) {
      const b = beats[i];
      n += scheduleTone(ctx, 'triangle', b.f0 * pitch, b.f1 * pitch, 0.055, b.gain * vol, b.delay, dest);
      n += scheduleNoiseBurst(ctx, 0.032, 'bandpass', 820 * pitch, 1.5, 0.12 * vol, b.delay, dest);
    }
    return n;
  },

  /** Punchy low-end cannon boom + rolling noise tail. */
  cannon(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'sine', 118 * pitch, 32 * pitch, 0.28, 0.28 * vol, 0, dest);
    n += scheduleTone(ctx, 'sawtooth', 88 * pitch, 28 * pitch, 0.23, 0.18 * vol, 0, dest);
    n += scheduleNoiseBurst(ctx, 0.055, 'bandpass', 1200 * pitch, 1.2, 0.24 * vol, 0, dest, 420 * pitch);
    n += scheduleNoiseBurst(ctx, 0.42, 'lowpass', 480 * pitch, 0.9, 0.26 * vol, 0.015, dest, 130 * pitch);
    return n;
  },

  /** Heavy tank cannon fire: metallic breech snap + punchy low-end boom + blast tail. */
  tank_fire(ctx, vol, pitch, dest) {
    let n = 0;
    // Metallic breech / muzzle snap
    n += scheduleTone(ctx, 'triangle', 920 * pitch, 410 * pitch, 0.045, 0.13 * vol, 0, dest);
    n += scheduleNoiseBurst(ctx, 0.035, 'highpass', 2500 * pitch, 1.3, 0.18 * vol, 0, dest);
    // Low-end cannon boom + tail
    n += scheduleTone(ctx, 'sine', 126 * pitch, 30 * pitch, 0.3, 0.3 * vol, 0.004, dest);
    n += scheduleTone(ctx, 'sawtooth', 96 * pitch, 26 * pitch, 0.25, 0.19 * vol, 0.004, dest);
    n += scheduleNoiseBurst(ctx, 0.44, 'lowpass', 540 * pitch, 0.9, 0.28 * vol, 0.018, dest, 140 * pitch);
    return n;
  },

  /** Sci-fi frequency-swept plasma/drone beam. */
  laser(ctx, vol, pitch, dest) {
    let n = 0;
    n += scheduleTone(ctx, 'sawtooth', 2400 * pitch, 260 * pitch, 0.18, 0.13 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 3300 * pitch, 420 * pitch, 0.155, 0.11 * vol, 0.006, dest);
    n += scheduleNoiseBurst(ctx, 0.14, 'bandpass', 2200 * pitch, 3.2, 0.12 * vol, 0, dest, 560 * pitch);
    return n;
  },

  /** Triumphant ascending brass/chord fanfare. */
  era_up(ctx, vol, pitch, dest, opts) {
    const rawEra = opts && Number.isFinite(Number(opts.eraIndex)) ? Math.max(0, Math.min(8, Math.floor(Number(opts.eraIndex)))) : 0;
    const eraScale = pitch * (1 + rawEra * 0.025);
    // Ascending C-major fanfare: C4 -> E4 -> G4 -> C5 -> E5
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    const stepSec = 0.085;
    let n = 0;
    for (let i = 0; i < notes.length; i++) {
      const freq = notes[i] * eraScale;
      const delay = i * stepSec;
      const isFinal = i === notes.length - 1;
      const dur = isFinal ? 0.46 : 0.22;
      const noteVol = (isFinal ? 0.15 : 0.11) * vol;

      n += scheduleTone(ctx, 'sawtooth', freq, freq, dur, noteVol, delay, dest);
      n += scheduleTone(ctx, 'sine', freq * 0.5, freq * 0.5, dur * 0.9, noteVol * 0.5, delay, dest);
    }
    // Sustained warm harmonic triad shimmer on the final beat
    const finalDelay = (notes.length - 1) * stepSec;
    n += scheduleTone(ctx, 'triangle', 392.0 * eraScale, 392.0 * eraScale, 0.44, 0.08 * vol, finalDelay, dest);
    n += scheduleTone(ctx, 'triangle', 523.25 * eraScale, 523.25 * eraScale, 0.46, 0.09 * vol, finalDelay, dest);
    return n;
  },

  /** Gentle two-note bell/chime when citizens board a bus or train. */
  transit_board(ctx, vol, pitch, dest) {
    let n = 0;
    // Soft G5 -> C6 transit boarding chime with delicate bell overtone
    n += scheduleTone(ctx, 'sine', 783.99 * pitch, 783.99 * pitch, 0.18, 0.12 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 1567.98 * pitch, 1560.0 * pitch, 0.11, 0.035 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 1046.5 * pitch, 1046.5 * pitch, 0.28, 0.13 * vol, 0.095, dest);
    n += scheduleTone(ctx, 'triangle', 2093.0 * pitch, 2080.0 * pitch, 0.16, 0.035 * vol, 0.095, dest);
    return n;
  },

  /** Sharp flintlock crack + low black-powder boom. */
  musket_fire(ctx, vol, pitch, dest) {
    let n = 0;
    // Flintlock pan spark & sharp crack
    n += scheduleTone(ctx, 'triangle', 1480 * pitch, 460 * pitch, 0.032, 0.16 * vol, 0, dest);
    n += scheduleNoiseBurst(ctx, 0.035, 'highpass', 3200 * pitch, 1.3, 0.24 * vol, 0, dest, 1400 * pitch);
    // Low black-powder boom + smoke tail
    n += scheduleTone(ctx, 'sine', 145 * pitch, 44 * pitch, 0.18, 0.25 * vol, 0.005, dest);
    n += scheduleNoiseBurst(ctx, 0.24, 'lowpass', 720 * pitch, 0.9, 0.22 * vol, 0.012, dest, 180 * pitch);
    return n;
  },

  /** High-velocity supersonic rifle snap + distant echo. */
  sniper_crack(ctx, vol, pitch, dest) {
    let n = 0;
    // Supersonic whip snap + tight barrel punch
    n += scheduleTone(ctx, 'triangle', 2800 * pitch, 720 * pitch, 0.032, 0.16 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 240 * pitch, 65 * pitch, 0.075, 0.22 * vol, 0, dest);
    n += scheduleNoiseBurst(ctx, 0.03, 'highpass', 4400 * pitch, 1.6, 0.26 * vol, 0, dest, 1800 * pitch);
    // Distant reverberant echo reflections
    n += scheduleNoiseBurst(ctx, 0.24, 'bandpass', 1550 * pitch, 1.8, 0.14 * vol, 0.075, dest, 520 * pitch);
    n += scheduleNoiseBurst(ctx, 0.18, 'bandpass', 1100 * pitch, 2.0, 0.075 * vol, 0.175, dest, 420 * pitch);
    return n;
  },

  /** Rapid 3-round staccato machine-gun chatter. */
  mg_burst(ctx, vol, pitch, dest) {
    let n = 0;
    const rounds = [
      { delay: 0, p: 1.0, g: 1.0 },
      { delay: 0.068, p: 1.03, g: 0.94 },
      { delay: 0.136, p: 0.98, g: 0.97 },
    ];
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      const rp = pitch * r.p;
      n += scheduleTone(ctx, 'triangle', 210 * rp, 72 * rp, 0.042, 0.19 * vol * r.g, r.delay, dest);
      n += scheduleNoiseBurst(ctx, 0.038, 'bandpass', 2200 * rp, 1.6, 0.22 * vol * r.g, r.delay, dest, 900 * rp);
    }
    return n;
  },

  /** Sci-fi electromagnetic charge chirp + plasma rail discharge. */
  rail_shot(ctx, vol, pitch, dest) {
    let n = 0;
    // Rising capacitor charge chirp
    n += scheduleTone(ctx, 'sine', 320 * pitch, 2600 * pitch, 0.095, 0.11 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 640 * pitch, 3900 * pitch, 0.09, 0.07 * vol, 0.004, dest);
    // High-energy plasma rail discharge
    n += scheduleTone(ctx, 'sine', 160 * pitch, 34 * pitch, 0.22, 0.26 * vol, 0.09, dest);
    n += scheduleTone(ctx, 'sawtooth', 2900 * pitch, 210 * pitch, 0.18, 0.15 * vol, 0.09, dest);
    n += scheduleNoiseBurst(ctx, 0.16, 'bandpass', 3400 * pitch, 2.8, 0.18 * vol, 0.092, dest, 640 * pitch);
    return n;
  },

  /** Bandpass-filtered roaring flame burst with pilot ignition puff. */
  flamethrower_whoosh(ctx, vol, pitch, dest) {
    let n = 0;
    // Pilot ignition pop
    n += scheduleTone(ctx, 'triangle', 135 * pitch, 60 * pitch, 0.055, 0.16 * vol, 0, dest);
    // Roaring bandpass flame jet + combustion rumble
    n += scheduleNoiseBurst(ctx, 0.34, 'bandpass', 520 * pitch, 1.1, 0.24 * vol, 0.008, dest, 1450 * pitch);
    n += scheduleNoiseBurst(ctx, 0.3, 'bandpass', 1600 * pitch, 1.8, 0.16 * vol, 0.025, dest, 880 * pitch);
    n += scheduleNoiseBurst(ctx, 0.36, 'lowpass', 340 * pitch, 0.9, 0.2 * vol, 0, dest, 190 * pitch);
    return n;
  },

  /** Creaking timber swing + heavy counterweight sling whoosh. */
  trebuchet_launch(ctx, vol, pitch, dest) {
    let n = 0;
    // Creaking timber arm & latch release
    n += scheduleTone(ctx, 'sawtooth', 118 * pitch, 178 * pitch, 0.13, 0.11 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 230 * pitch, 110 * pitch, 0.07, 0.17 * vol, 0.04, dest);
    // Counterweight thud + heavy sling whoosh
    n += scheduleTone(ctx, 'sine', 95 * pitch, 38 * pitch, 0.14, 0.2 * vol, 0.105, dest);
    n += scheduleNoiseBurst(ctx, 0.24, 'bandpass', 380 * pitch, 1.4, 0.22 * vol, 0.095, dest, 1250 * pitch);
    n += scheduleNoiseBurst(ctx, 0.2, 'bandpass', 1100 * pitch, 1.6, 0.14 * vol, 0.21, dest, 360 * pitch);
    return n;
  },

  /** Resonant brassy pitched elephant trumpet swell. */
  elephant_trumpet(ctx, vol, pitch, dest) {
    let n = 0;
    // Rising brassy swell
    n += scheduleTone(ctx, 'sawtooth', 210 * pitch, 460 * pitch, 0.16, 0.14 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 420 * pitch, 910 * pitch, 0.16, 0.09 * vol, 0.005, dest);
    // Sustained brassy descent + nasal breath resonance
    n += scheduleTone(ctx, 'sawtooth', 460 * pitch, 335 * pitch, 0.28, 0.15 * vol, 0.14, dest);
    n += scheduleTone(ctx, 'triangle', 910 * pitch, 640 * pitch, 0.26, 0.08 * vol, 0.14, dest);
    n += scheduleNoiseBurst(ctx, 0.34, 'bandpass', 1150 * pitch, 2.4, 0.1 * vol, 0.05, dest, 780 * pitch);
    return n;
  },

  /** Warm shimmering harmonic healing chime. */
  monk_heal(ctx, vol, pitch, dest) {
    let n = 0;
    // Warm D-major angelic arpeggio (D5 -> A5 -> D6 -> F#6) with soft sub warmth
    n += scheduleTone(ctx, 'sine', 293.66 * pitch, 293.66 * pitch, 0.42, 0.09 * vol, 0, dest);
    const notes = [587.33, 880.0, 1174.66, 1479.98];
    for (let i = 0; i < notes.length; i++) {
      const f = notes[i] * pitch;
      const delay = i * 0.065;
      n += scheduleTone(ctx, 'sine', f, f * 1.004, 0.34 - i * 0.03, 0.11 * vol, delay, dest);
    }
    // Delicate upper harmonic shimmer
    n += scheduleTone(ctx, 'triangle', 2349.32 * pitch, 2330.0 * pitch, 0.28, 0.04 * vol, 0.14, dest);
    return n;
  },

  /** Majestic major-chord fanfare for World Wonder completion. */
  wonder_complete(ctx, vol, pitch, dest) {
    let n = 0;
    // Heroic ascending C-major brass arpeggio: C4 -> G4 -> C5 -> E5 -> G5
    const arp = [261.63, 392.0, 523.25, 659.25, 783.99];
    const step = 0.095;
    for (let i = 0; i < arp.length; i++) {
      const f = arp[i] * pitch;
      const delay = i * step;
      const isFinal = i === arp.length - 1;
      const dur = isFinal ? 0.62 : 0.26;
      const nv = (isFinal ? 0.15 : 0.11) * vol;
      n += scheduleTone(ctx, 'sawtooth', f, f, dur, nv, delay, dest);
      n += scheduleTone(ctx, 'sine', f * 0.5, f * 0.5, dur * 0.95, nv * 0.55, delay, dest);
    }
    // Grand sustained major triad resolution + crystalline bell shimmer
    const chordAt = (arp.length - 1) * step;
    n += scheduleTone(ctx, 'triangle', 523.25 * pitch, 523.25 * pitch, 0.62, 0.11 * vol, chordAt, dest);
    n += scheduleTone(ctx, 'triangle', 659.25 * pitch, 659.25 * pitch, 0.62, 0.1 * vol, chordAt, dest);
    n += scheduleTone(ctx, 'sawtooth', 1046.5 * pitch, 1046.5 * pitch, 0.65, 0.1 * vol, chordAt + 0.03, dest);
    n += scheduleTone(ctx, 'sine', 2093.0 * pitch, 2085.0 * pitch, 0.45, 0.045 * vol, chordAt + 0.04, dest);
    return n;
  },

  /** Triumphant military snare roll + bold brass horn chord for city capture. */
  city_capture(ctx, vol, pitch, dest) {
    let n = 0;
    // Accelerating snare roll
    const snareDelays = [0, 0.065, 0.125, 0.18, 0.23];
    for (let i = 0; i < snareDelays.length; i++) {
      const g = (0.11 + i * 0.025) * vol;
      n += scheduleNoiseBurst(ctx, 0.04, 'bandpass', 2400 * pitch, 1.4, g, snareDelays[i], dest, 1400 * pitch);
    }
    // Final timpani / snare accent + triumphant F-major horn chord
    const hitAt = 0.28;
    n += scheduleTone(ctx, 'sine', 110 * pitch, 52 * pitch, 0.22, 0.22 * vol, hitAt, dest);
    const horns = [
      { f: 174.61, wave: 'sine', g: 0.13 }, // F3 bass
      { f: 261.63, wave: 'sawtooth', g: 0.11 }, // C4
      { f: 349.23, wave: 'sawtooth', g: 0.13 }, // F4
      { f: 440.0, wave: 'sawtooth', g: 0.12 }, // A4
      { f: 523.25, wave: 'triangle', g: 0.12 }, // C5
    ];
    for (let i = 0; i < horns.length; i++) {
      const h = horns[i];
      n += scheduleTone(ctx, h.wave, h.f * pitch, h.f * pitch, 0.58, h.g * vol, hitAt, dest);
    }
    return n;
  },

  /** Deep rocket ignition rumble + rising thrust whoosh. */
  missile_launch(ctx, vol, pitch, dest) {
    let n = 0;
    // Ignition thump & low combustion rumble
    n += scheduleTone(ctx, 'sine', 95 * pitch, 36 * pitch, 0.24, 0.24 * vol, 0, dest);
    n += scheduleTone(ctx, 'sawtooth', 68 * pitch, 42 * pitch, 0.34, 0.14 * vol, 0.01, dest);
    n += scheduleNoiseBurst(ctx, 0.36, 'lowpass', 320 * pitch, 0.9, 0.24 * vol, 0, dest, 140 * pitch);
    // Rising rocket thrust whoosh
    n += scheduleNoiseBurst(ctx, 0.42, 'bandpass', 340 * pitch, 1.3, 0.22 * vol, 0.04, dest, 1850 * pitch);
    n += scheduleNoiseBurst(ctx, 0.34, 'bandpass', 900 * pitch, 1.8, 0.14 * vol, 0.1, dest, 2400 * pitch);
    return n;
  },

  /** Sharp radar lock beep + high-velocity flak burst. */
  aa_intercept(ctx, vol, pitch, dest) {
    let n = 0;
    // Sharp dual radar lock chirp
    n += scheduleTone(ctx, 'sine', 1920 * pitch, 1920 * pitch, 0.045, 0.12 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 2480 * pitch, 2480 * pitch, 0.045, 0.13 * vol, 0.055, dest);
    // High-velocity flak detonation & shrapnel crack
    n += scheduleTone(ctx, 'triangle', 260 * pitch, 58 * pitch, 0.11, 0.22 * vol, 0.11, dest);
    n += scheduleNoiseBurst(ctx, 0.05, 'highpass', 2800 * pitch, 1.4, 0.24 * vol, 0.11, dest, 1200 * pitch);
    n += scheduleNoiseBurst(ctx, 0.19, 'bandpass', 1400 * pitch, 1.5, 0.2 * vol, 0.12, dest, 420 * pitch);
    return n;
  },

  /** Jet/rotor turbine spool-up + deck catapult launch. */
  carrier_sortie(ctx, vol, pitch, dest) {
    let n = 0;
    // Turbine / rotor spool-up
    n += scheduleTone(ctx, 'sawtooth', 160 * pitch, 740 * pitch, 0.24, 0.11 * vol, 0, dest);
    n += scheduleTone(ctx, 'sine', 320 * pitch, 1480 * pitch, 0.24, 0.08 * vol, 0.01, dest);
    n += scheduleNoiseBurst(ctx, 0.22, 'bandpass', 420 * pitch, 1.6, 0.15 * vol, 0, dest, 1950 * pitch);
    // Deck catapult latch snap + afterburner launch whoosh
    n += scheduleTone(ctx, 'triangle', 220 * pitch, 85 * pitch, 0.09, 0.2 * vol, 0.2, dest);
    n += scheduleNoiseBurst(ctx, 0.26, 'bandpass', 1100 * pitch, 1.3, 0.22 * vol, 0.21, dest, 2800 * pitch);
    return n;
  },

  /** Resonant underwater sine ping (1320 Hz) with exponential decay + soft echo. */
  sonar_ping(ctx, vol, pitch, dest) {
    let n = 0;
    // Primary underwater transducer ping (1320 Hz) + faint octave attack transient
    n += scheduleTone(ctx, 'sine', 1320 * pitch, 1312 * pitch, 0.34, 0.17 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 2640 * pitch, 2615 * pitch, 0.12, 0.045 * vol, 0, dest);
    // Soft underwater reverberant echoes
    n += scheduleTone(ctx, 'sine', 1320 * pitch, 1308 * pitch, 0.28, 0.065 * vol, 0.22, dest);
    n += scheduleTone(ctx, 'sine', 1315 * pitch, 1305 * pitch, 0.22, 0.028 * vol, 0.42, dest);
    return n;
  },

  /** Warm rising brass/major-triad chord fanfare (C4-E4-G4-C5). */
  victory_fanfare(ctx, vol, pitch, dest) {
    let n = 0;
    // Rising brass arpeggio: C4 -> E4 -> G4 -> C5
    const notes = [261.63, 329.63, 392.0, 523.25];
    const step = 0.095;
    for (let i = 0; i < notes.length; i++) {
      const f = notes[i] * pitch;
      const delay = i * step;
      const isFinal = i === notes.length - 1;
      const dur = isFinal ? 0.62 : 0.24;
      const nv = (isFinal ? 0.15 : 0.115) * vol;
      n += scheduleTone(ctx, 'sawtooth', f, f, dur, nv, delay, dest);
      n += scheduleTone(ctx, 'sine', f * 0.5, f * 0.5, dur * 0.95, nv * 0.55, delay, dest);
    }
    // Sustained warm major-triad resolution chord on the final beat
    const chordAt = (notes.length - 1) * step;
    n += scheduleTone(ctx, 'triangle', 261.63 * pitch, 261.63 * pitch, 0.62, 0.1 * vol, chordAt, dest);
    n += scheduleTone(ctx, 'triangle', 329.63 * pitch, 329.63 * pitch, 0.62, 0.1 * vol, chordAt, dest);
    n += scheduleTone(ctx, 'triangle', 392.0 * pitch, 392.0 * pitch, 0.62, 0.1 * vol, chordAt, dest);
    n += scheduleTone(ctx, 'sine', 659.25 * pitch, 659.25 * pitch, 0.52, 0.055 * vol, chordAt + 0.03, dest);
    return n;
  },

  /** Crisp two-note diplomatic treaty chime (A4-E5). */
  diplomacy_chime(ctx, vol, pitch, dest) {
    let n = 0;
    // Note 1: A4 (440 Hz) + delicate octave overtone
    n += scheduleTone(ctx, 'sine', 440.0 * pitch, 440.0 * pitch, 0.2, 0.14 * vol, 0, dest);
    n += scheduleTone(ctx, 'triangle', 880.0 * pitch, 876.0 * pitch, 0.11, 0.04 * vol, 0, dest);
    // Note 2: E5 (659.25 Hz) + delicate octave overtone
    n += scheduleTone(ctx, 'sine', 659.25 * pitch, 659.25 * pitch, 0.34, 0.15 * vol, 0.105, dest);
    n += scheduleTone(ctx, 'triangle', 1318.51 * pitch, 1312.0 * pitch, 0.18, 0.045 * vol, 0.105, dest);
    return n;
  },
};

/**
 * Play a procedural Civilization / RTS sound effect by kind.
 *
 * @param {string} kind One of `CIV_SFX_KINDS`
 * @param {{
 *   audioCtx?: AudioContext | null,
 *   spatial?: { wx?: number, wy?: number, x?: number, y?: number, h?: number, minGain?: number, margin?: number } | null,
 *   volume?: number,
 *   pitch?: number,
 *   eraIndex?: number,
 *   orderType?: 'move' | 'gather' | 'attack' | string,
 *   minIntervalMs?: number,
 *   wx?: number,
 *   wy?: number,
 *   x?: number,
 *   y?: number,
 * } | null} [opts]
 * @returns {{ played: boolean, kind: string, nodesCreated: number }}
 */
export function playCivSfx(kind, opts = null) {
  const safeKind = typeof kind === 'string' ? kind : '';
  const synth = Object.prototype.hasOwnProperty.call(CIV_SYNTHS, safeKind) ? CIV_SYNTHS[safeKind] : null;
  if (!synth) {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }

  const options = opts && typeof opts === 'object' ? opts : {};
  const volScale = getVolumeScale();
  if (volScale <= 0) {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }

  const userVol = options.volume !== undefined ? Number(options.volume) : 1;
  const clampedUserVol = Number.isFinite(userVol) ? Math.max(0, Math.min(2, userVol)) : 1;
  if (clampedUserVol <= 0) {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }

  const rawPitch = options.pitch !== undefined ? Number(options.pitch) : 1;
  const pitch = Number.isFinite(rawPitch) ? Math.max(0.25, Math.min(4, rawPitch)) : 1;

  const spatialInput = options.spatial !== undefined
    ? options.spatial
    : (options.wx !== undefined || options.x !== undefined ? options : null);

  let sp = null;
  if (spatialInput && getAudioCamera()) {
    sp = computeSpatial(spatialInput);
    if (!sp.audible) {
      return { played: false, kind: safeKind, nodesCreated: 0 };
    }
  }

  const ctx = resolveAudioContext(options.audioCtx ?? null);
  if (!ctx || !isContextRunning(ctx)) {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }

  const nowMs = getNowMs();
  const ctxState = pruneCivVoices(ctx, nowMs);
  if (ctxState.voices.size >= MAX_CIV_VOICES) {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }

  const minInterval = Number.isFinite(Number(options.minIntervalMs))
    ? Math.max(0, Number(options.minIntervalMs))
    : (DEFAULT_MIN_INTERVAL_MS[safeKind] ?? 70);

  if (minInterval > 0 && ctxState.lastPlayed[safeKind] !== undefined && nowMs - ctxState.lastPlayed[safeKind] < minInterval) {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }
  ctxState.lastPlayed[safeKind] = nowMs;

  const rootOut = resolveDefaultDest(ctx);
  const baseVol = rootOut === getMasterGain() ? 1 : volScale;
  const effectiveVol = baseVol * clampedUserVol;

  let nodesCreated = 0;
  try {
    let dest = null;
    if (sp) {
      const busGain = ctx.createGain();
      const now = typeof ctx.currentTime === 'number' && Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
      setParamAt(busGain.gain, sp.gain, now);
      nodesCreated += 1;
      let panner = null;

      if (typeof ctx.createStereoPanner === 'function') {
        try {
          panner = ctx.createStereoPanner();
          setParamAt(panner.pan, sp.pan, now);
          busGain.connect(panner);
          if (rootOut) panner.connect(rootOut);
          nodesCreated += 1;
        } catch {
          panner = null;
          if (rootOut) busGain.connect(rootOut);
        }
      } else if (rootOut) {
        busGain.connect(rootOut);
      }
      spatialBusCleanups.set(busGain, { remaining: 0, gain: busGain, panner, disconnected: false });
      dest = busGain;
    }

    nodesCreated += synth(ctx, effectiveVol, pitch, dest, options);

    if (dest) {
      const bus = spatialBusCleanups.get(dest);
      if (bus && bus.remaining <= 0) disconnectSpatialBus(bus);
    }
    return { played: nodesCreated > 0, kind: safeKind, nodesCreated };
  } catch {
    return { played: false, kind: safeKind, nodesCreated: 0 };
  }
}

/** Play woody tree-chop thwack. */
export function playChopSfx(opts = null) { return playCivSfx('chop', opts); }
/** Play metallic pickaxe clink. */
export function playMineSfx(opts = null) { return playCivSfx('mine', opts); }
/** Play rhythmic hammer construction tap. */
export function playBuildSfx(opts = null) { return playCivSfx('build', opts); }
/** Play warm wooden/coin resource dropoff chime. */
export function playDropoffSfx(opts = null) { return playCivSfx('dropoff', opts); }
/** Play crisp RTS unit selection click. */
export function playSelectSfx(opts = null) { return playCivSfx('select', opts); }
/** Play subtle two-tone unit order confirmation. */
export function playOrderSfx(opts = null) { return playCivSfx('order', opts); }
/** Play sword/spear/club melee clash. */
export function playMeleeSfx(opts = null) { return playCivSfx('melee', opts); }
/** Play bowstring twang + arrow whoosh. */
export function playArrowSfx(opts = null) { return playCivSfx('arrow', opts); }
/** Play rhythmic chariot hoofbeat & wheel rumble. */
export function playChariotSfx(opts = null) { return playCivSfx('chariot', opts); }
/** Play punchy low-end cannon boom + noise tail. */
export function playCannonSfx(opts = null) { return playCivSfx('cannon', opts); }
/** Play armored tank cannon fire + breech snap. */
export function playTankFireSfx(opts = null) { return playCivSfx('tank_fire', opts); }
/** Play sci-fi frequency-swept plasma/drone beam. */
export function playLaserSfx(opts = null) { return playCivSfx('laser', opts); }
/** Play triumphant ascending brass/chord era-up fanfare. */
export function playEraUpSfx(opts = null) { return playCivSfx('era_up', opts); }
/** Play gentle transit boarding bell/chime. */
export function playTransitBoardSfx(opts = null) { return playCivSfx('transit_board', opts); }
/** Play sharp flintlock musket crack + black-powder boom. */
export function playMusketFireSfx(opts = null) { return playCivSfx('musket_fire', opts); }
/** Play high-velocity supersonic sniper snap + echo. */
export function playSniperCrackSfx(opts = null) { return playCivSfx('sniper_crack', opts); }
/** Play rapid 3-round staccato machine-gun burst. */
export function playMgBurstSfx(opts = null) { return playCivSfx('mg_burst', opts); }
/** Play sci-fi electromagnetic railgun charge chirp + plasma discharge. */
export function playRailShotSfx(opts = null) { return playCivSfx('rail_shot', opts); }
/** Play bandpass-filtered roaring flamethrower whoosh. */
export function playFlamethrowerWhooshSfx(opts = null) { return playCivSfx('flamethrower_whoosh', opts); }
/** Play creaking timber trebuchet swing + heavy whoosh. */
export function playTrebuchetLaunchSfx(opts = null) { return playCivSfx('trebuchet_launch', opts); }
/** Play resonant brassy elephant trumpet swell. */
export function playElephantTrumpetSfx(opts = null) { return playCivSfx('elephant_trumpet', opts); }
/** Play warm shimmering monk healing harmonic chime. */
export function playMonkHealSfx(opts = null) { return playCivSfx('monk_heal', opts); }
/** Play majestic major-chord World Wonder completion fanfare. */
export function playWonderCompleteSfx(opts = null) { return playCivSfx('wonder_complete', opts); }
/** Play triumphant military snare roll + horn chord for city capture. */
export function playCityCaptureSfx(opts = null) { return playCivSfx('city_capture', opts); }
/** Play deep rocket ignition rumble + rising thrust whoosh. */
export function playMissileLaunchSfx(opts = null) { return playCivSfx('missile_launch', opts); }
/** Play sharp radar lock beep + high-velocity flak burst. */
export function playAaInterceptSfx(opts = null) { return playCivSfx('aa_intercept', opts); }
/** Play jet/rotor spool-up + deck catapult launch. */
export function playCarrierSortieSfx(opts = null) { return playCivSfx('carrier_sortie', opts); }
/** Play resonant underwater sonar ping (1320 Hz) with soft echo. */
export function playSonarPingSfx(opts = null) { return playCivSfx('sonar_ping', opts); }
/** Play warm rising brass/major-triad victory fanfare (C4-E4-G4-C5). */
export function playVictoryFanfareSfx(opts = null) { return playCivSfx('victory_fanfare', opts); }
/** Play crisp two-note diplomatic treaty chime (A4-E5). */
export function playDiplomacyChimeSfx(opts = null) { return playCivSfx('diplomacy_chime', opts); }
