/**
 * Pure-Code Era Foley & Fanfare Web Audio Synthesizer for Nation Mode.
 * 100% procedural Web Audio API synthesis — ZERO audio files, ZERO external URLs,
 * ZERO DOM dependencies, safe no-op when no AudioContext is available, and supports
 * injecting a mock/custom `audioCtx` for deterministic headless testing.
 */

import { computeSpatial, getAudioCamera } from './spatial.js';
import { isMuted, getSfxVolume, getAudioContext, getMasterGain, unlockAudio } from './sfx.js';

/** Global voice cap per AudioContext for nationSfx. */
export const MAX_NATION_VOICES = 24;
/** Cached 1-second white-noise AudioBuffer per AudioContext. */
const noiseBufferCache = new WeakMap();
/** Track per-trigger spatial buses so GainNode/StereoPannerNode disconnect once all sources end. */
const spatialBusCleanups = new WeakMap();
/** Per-context rate-limiting and active voice tracking. */
const ctxStateMap = new WeakMap();

function getCtxState(ctx) {
  let st = ctxStateMap.get(ctx);
  if (!st) {
    st = { lastPlayed: Object.create(null), voices: new Set() };
    ctxStateMap.set(ctx, st);
  }
  return st;
}

function getNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function pruneNationVoices(ctx, now) {
  const st = getCtxState(ctx);
  for (const v of st.voices) {
    if (v.endAt <= now) st.voices.delete(v);
  }
  return st;
}

function trackNationVoice(ctx, src, dur, delay = 0) {
  if (!ctx || !src) return;
  const st = getCtxState(ctx);
  const entry = { endAt: getNowMs() + (Math.max(0, delay) + Math.max(0.015, dur) + 0.08) * 1000 };
  st.voices.add(entry);
  const prevEnded = src.onended;
  src.onended = () => {
    st.voices.delete(entry);
    if (typeof prevEnded === 'function') {
      try { prevEnded(); } catch { /* ignore */ }
    }
  };
}

function resolveDefaultDest(ctx) {
  const sharedCtx = getAudioContext();
  const sharedMaster = getMasterGain();
  if (sharedCtx && ctx === sharedCtx && sharedMaster) return sharedMaster;
  return ctx ? ctx.destination : null;
}

/**
 * Acoustic synthesis profiles for all 6 Nation Mode eras.
 * Maps canonical era IDs to carrier frequency, waveform, decay, and harmonic chord notes.
 */
export const ERA_SOUND_PROFILES = Object.freeze({
  stone: Object.freeze({
    id: 'stone',
    label: 'Stone Age',
    carrierFreq: 165,
    waveform: 'triangle',
    decay: 0.14,
    harmonicChord: Object.freeze([261.63, 329.63, 392.0]),
  }),
  bronze_iron: Object.freeze({
    id: 'bronze_iron',
    label: 'Bronze & Iron Age',
    carrierFreq: 440,
    waveform: 'triangle',
    decay: 0.28,
    harmonicChord: Object.freeze([293.66, 369.99, 440.0, 587.33]),
  }),
  medieval_steam: Object.freeze({
    id: 'medieval_steam',
    label: 'Medieval & Steam Age',
    carrierFreq: 196,
    waveform: 'sawtooth',
    decay: 0.24,
    harmonicChord: Object.freeze([329.63, 415.3, 493.88, 659.25]),
  }),
  industrial: Object.freeze({
    id: 'industrial',
    label: 'Industrial Age',
    carrierFreq: 130,
    waveform: 'sawtooth',
    decay: 0.26,
    harmonicChord: Object.freeze([349.23, 440.0, 523.25, 698.46]),
  }),
  electrical_oil: Object.freeze({
    id: 'electrical_oil',
    label: 'Electrical & Oil Age',
    carrierFreq: 520,
    waveform: 'square',
    decay: 0.18,
    harmonicChord: Object.freeze([392.0, 493.88, 587.33, 783.99]),
  }),
  modern: Object.freeze({
    id: 'modern',
    label: 'Modern Age',
    carrierFreq: 660,
    waveform: 'sine',
    decay: 0.22,
    harmonicChord: Object.freeze([440.0, 554.37, 659.25, 880.0]),
  }),
});

/** Ordered list of the 6 canonical sound profile keys (index 0..5). */
const ERA_PROFILE_ORDER = Object.freeze([
  'stone',
  'bronze_iron',
  'medieval_steam',
  'industrial',
  'electrical_oil',
  'modern',
]);

/** Aliases from `nationEras.js` era IDs to `ERA_SOUND_PROFILES` keys. */
const ERA_ID_ALIASES = Object.freeze({
  stone_age: 'stone',
  coal_steam: 'medieval_steam',
  oil_electric: 'electrical_oil',
  modern_industrial: 'industrial',
  information_age: 'modern',
});

/**
 * Resolve an era ID (or alias) to a canonical `ERA_SOUND_PROFILES` entry.
 *
 * @param {string} [eraId='stone']
 * @returns {typeof ERA_SOUND_PROFILES.stone}
 */
function resolveEraProfile(eraId = 'stone') {
  if (typeof eraId === 'string') {
    if (Object.prototype.hasOwnProperty.call(ERA_SOUND_PROFILES, eraId)) {
      return ERA_SOUND_PROFILES[eraId];
    }
    const aliased = ERA_ID_ALIASES[eraId];
    if (aliased && Object.prototype.hasOwnProperty.call(ERA_SOUND_PROFILES, aliased)) {
      return ERA_SOUND_PROFILES[aliased];
    }
  }
  return ERA_SOUND_PROFILES.stone;
}

/** Resolve volume scalar (0..1) respecting global SFX mute & volume controls. */
function getVolumeScale() {
  if (isMuted()) return 0;
  const vol = Number(getSfxVolume());
  if (!Number.isFinite(vol)) return 1;
  return Math.max(0, Math.min(1, vol / 100));
}

/**
 * Resolve a usable AudioContext: uses injected `audioCtx` if valid, otherwise lazily creates
 * and caches a single global `AudioContext`/`webkitAudioContext` instance when `audioCtx == null`.
 * Returns `null` safely in headless environments.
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

/** Safely schedule a parameter value at time `t`. */
function setParamAt(param, value, t) {
  if (!param) return;
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, t);
  } else if ('value' in param) {
    param.value = value;
  }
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
    let seed = 0x9e3779b9;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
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

  trackNationVoice(ctx, osc, safeDur, delay);
  trackSpatialSource(osc, out);
  if (typeof osc.start === 'function') osc.start(t);
  if (typeof osc.stop === 'function') osc.stop(t + safeDur + 0.03);

  return 2;
}

/**
 * Create a deterministic filtered noise burst when the AudioContext supports audio buffers.
 * Falls back cleanly to 0 nodes on minimal oscillator/gain-only mocks.
 */
function scheduleNoiseBurst(ctx, dur, filterType, filterFreq, q, vol, delay = 0, dest = null) {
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

  if (typeof ctx.createBiquadFilter === 'function') {
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    setParamAt(filter.frequency, filterFreq, t);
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
  trackNationVoice(ctx, src, safeDur, delay);
  trackSpatialSource(src, out);
  if (typeof src.start === 'function') src.start(t);
  if (typeof src.stop === 'function') src.stop(t + safeDur + 0.02);

  return nodesCreated;
}

/**
 * Synthesize era-authentic construction foley using pure Web Audio API nodes.
 * - `stone`: flint/wood percussive transient
 * - `bronze_iron`: metallic anvil bell harmonics
 * - `medieval_steam`: timber thud + steam puff
 * - `industrial`: heavy rivet strike + steam hiss
 * - `electrical_oil`: pneumatic wrench burst + relay click
 * - `modern`: crisp hydraulic servo sweep + clean chime
 *
 * @param {string} [eraId='stone']
 * @param {AudioContext|null} [audioCtx=null]
 * @param {{ wx?: number, wy?: number, x?: number, y?: number, h?: number, minGain?: number, margin?: number } | null} [spatial=null]
 * @returns {{ played: boolean, eraId: string, nodesCreated: number }}
 */
export function playNationConstructionSfx(eraId = 'stone', audioCtx = null, spatial = null) {
  const profile = resolveEraProfile(eraId);
  const volScale = getVolumeScale();
  if (volScale <= 0) {
    return { played: false, eraId: profile.id, nodesCreated: 0 };
  }

  let sp = null;
  if (spatial && getAudioCamera()) {
    sp = computeSpatial(spatial);
    if (!sp.audible) {
      return { played: false, eraId: profile.id, nodesCreated: 0 };
    }
  }

  const ctx = resolveAudioContext(audioCtx);
  if (!ctx || !isContextRunning(ctx)) {
    return { played: false, eraId: profile.id, nodesCreated: 0 };
  }

  const nowMs = getNowMs();
  const ctxState = pruneNationVoices(ctx, nowMs);
  if (ctxState.voices.size >= MAX_NATION_VOICES) {
    return { played: false, eraId: profile.id, nodesCreated: 0 };
  }
  if (ctxState.lastPlayed[profile.id] !== undefined && nowMs - ctxState.lastPlayed[profile.id] < 70) {
    return { played: false, eraId: profile.id, nodesCreated: 0 };
  }
  ctxState.lastPlayed[profile.id] = nowMs;

  const rootOut = resolveDefaultDest(ctx);
  const effectiveVol = rootOut === getMasterGain() ? 1 : volScale;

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

    const base = profile.carrierFreq;
    const decay = profile.decay;

    switch (profile.id) {
      case 'stone':
        // Flint strike crack + wooden mallet knock
        nodesCreated += scheduleTone(ctx, 'triangle', base, base * 0.55, decay, 0.24 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'sine', 1480, 620, 0.045, 0.14 * effectiveVol, 0.005, dest);
        nodesCreated += scheduleNoiseBurst(ctx, 0.055, 'bandpass', 2100, 1.8, 0.22 * effectiveVol, 0, dest);
        break;

      case 'bronze_iron':
        // Metallic anvil strike with inharmonic bell partials
        nodesCreated += scheduleTone(ctx, 'triangle', base, base * 0.98, decay, 0.2 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'sine', base * 1.5, base * 1.49, decay * 0.85, 0.13 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'sine', base * 2.76, base * 2.72, decay * 0.65, 0.09 * effectiveVol, 0.004, dest);
        nodesCreated += scheduleNoiseBurst(ctx, 0.03, 'highpass', 3200, 1.2, 0.14 * effectiveVol, 0, dest);
        break;

      case 'medieval_steam':
        // Heavy timber thud followed by pressurized steam puff
        nodesCreated += scheduleTone(ctx, 'triangle', base * 0.72, base * 0.34, 0.13, 0.25 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'sawtooth', base, base * 0.7, 0.1, 0.1 * effectiveVol, 0.015, dest);
        nodesCreated += scheduleTone(ctx, 'sine', 960, 740, decay * 0.7, 0.05 * effectiveVol, 0.09, dest);
        nodesCreated += scheduleNoiseBurst(ctx, 0.16, 'bandpass', 1500, 1.4, 0.19 * effectiveVol, 0.08, dest);
        break;

      case 'industrial':
        // Twin heavy steel rivet impacts + valve steam hiss
        nodesCreated += scheduleTone(ctx, 'sawtooth', base, base * 0.45, 0.11, 0.22 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'triangle', base * 4.8, base * 3.6, 0.09, 0.11 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'sawtooth', base * 1.08, base * 0.48, 0.11, 0.2 * effectiveVol, 0.11, dest);
        nodesCreated += scheduleNoiseBurst(ctx, 0.19, 'bandpass', 2400, 2.0, 0.2 * effectiveVol, 0.09, dest);
        break;

      case 'electrical_oil':
        // Pneumatic impact wrench pulses + crisp electromagnetic relay click
        nodesCreated += scheduleTone(ctx, 'square', base, base * 0.68, 0.055, 0.12 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'square', base * 1.05, base * 0.72, 0.055, 0.11 * effectiveVol, 0.065, dest);
        nodesCreated += scheduleTone(ctx, 'square', 1860, 1240, 0.03, 0.1 * effectiveVol, 0.13, dest);
        nodesCreated += scheduleNoiseBurst(ctx, 0.07, 'bandpass', 3000, 2.4, 0.14 * effectiveVol, 0.02, dest);
        break;

      case 'modern':
      default:
        // Smooth hydraulic servo glide + clean precision completion chime
        nodesCreated += scheduleTone(ctx, 'sine', 310, base, 0.14, 0.12 * effectiveVol, 0, dest);
        nodesCreated += scheduleTone(ctx, 'sine', base, base, decay, 0.14 * effectiveVol, 0.09, dest);
        nodesCreated += scheduleTone(ctx, 'sine', base * 1.5, base * 1.5, decay * 0.9, 0.09 * effectiveVol, 0.13, dest);
        break;
    }

    if (dest) {
      const bus = spatialBusCleanups.get(dest);
      if (bus && bus.remaining <= 0) disconnectSpatialBus(bus);
    }
    return { played: nodesCreated > 0, eraId: profile.id, nodesCreated };
  } catch {
    return { played: false, eraId: profile.id, nodesCreated: 0 };
  }
}

/**
 * Synthesize an uplifting era-scaled harmonic brass/chord arpeggio rising with `eraIndex` (0..5).
 *
 * @param {number} [eraIndex=1]
 * @param {AudioContext|null} [audioCtx=null]
 * @returns {{ played: boolean, eraIndex: number, notesPlayed: number }}
 */
export function playEraAdvanceFanfare(eraIndex = 1, audioCtx = null) {
  const numericIdx = Number(eraIndex);
  const clampedIndex = Number.isFinite(numericIdx)
    ? Math.max(0, Math.min(ERA_PROFILE_ORDER.length - 1, Math.floor(numericIdx)))
    : 0;

  const volScale = getVolumeScale();
  if (volScale <= 0) {
    return { played: false, eraIndex: clampedIndex, notesPlayed: 0 };
  }

  const ctx = resolveAudioContext(audioCtx);
  if (!ctx || !isContextRunning(ctx)) {
    return { played: false, eraIndex: clampedIndex, notesPlayed: 0 };
  }

  const profileKey = ERA_PROFILE_ORDER[clampedIndex];
  const profile = ERA_SOUND_PROFILES[profileKey] || ERA_SOUND_PROFILES.stone;
  const chord = profile.harmonicChord;
  const notes = [...chord, chord[0] * 2]; // Add triumphant octave resolution
  const pitchScale = 1 + clampedIndex * 0.03;
  const stepSec = Math.max(0.065, 0.105 - clampedIndex * 0.006);
  const brassWave = clampedIndex >= 2 ? 'sawtooth' : 'triangle';
  const effectiveVol = resolveDefaultDest(ctx) === getMasterGain() ? 1 : volScale;

  let notesPlayed = 0;
  try {
    for (let i = 0; i < notes.length; i++) {
      const freq = notes[i] * pitchScale;
      const delay = i * stepSec;
      const isFinal = i === notes.length - 1;
      const dur = isFinal ? 0.42 : 0.22;
      const vol = (isFinal ? 0.16 : 0.12) * effectiveVol;

      scheduleTone(ctx, brassWave, freq, freq, dur, vol, delay);
      // Warm harmonic overtone layer for brass fullness
      scheduleTone(ctx, 'sine', freq * 0.5, freq * 0.5, dur * 0.9, vol * 0.45, delay);
      notesPlayed += 1;
    }

    return { played: notesPlayed > 0, eraIndex: clampedIndex, notesPlayed };
  } catch {
    return { played: false, eraIndex: clampedIndex, notesPlayed: 0 };
  }
}

/**
 * Synthesize a crisp 3-note drafting-room bell/chime for completed research.
 *
 * @param {AudioContext|null} [audioCtx=null]
 * @returns {{ played: boolean, notesPlayed: number }}
 */
export function playResearchCompleteChime(audioCtx = null) {
  const volScale = getVolumeScale();
  if (volScale <= 0) {
    return { played: false, notesPlayed: 0 };
  }

  const ctx = resolveAudioContext(audioCtx);
  if (!ctx || !isContextRunning(ctx)) {
    return { played: false, notesPlayed: 0 };
  }

  // Bright E-major triad drafting-room bell chime (E5 -> G#5 -> B5)
  const chimeNotes = [659.25, 830.61, 987.77];
  const effectiveVol = resolveDefaultDest(ctx) === getMasterGain() ? 1 : volScale;
  let notesPlayed = 0;

  try {
    for (let i = 0; i < chimeNotes.length; i++) {
      const freq = chimeNotes[i];
      const delay = i * 0.085;
      const dur = i === chimeNotes.length - 1 ? 0.34 : 0.18;

      scheduleTone(ctx, 'sine', freq, freq, dur, 0.14 * effectiveVol, delay);
      scheduleTone(ctx, 'triangle', freq * 2, freq * 1.995, dur * 0.55, 0.045 * effectiveVol, delay);
      notesPlayed += 1;
    }

    return { played: notesPlayed > 0, notesPlayed };
  } catch {
    return { played: false, notesPlayed: 0 };
  }
}
