/**
 * Era-advance fanfare synthesizer (pure Web Audio, zero audio files).
 *
 * Retained from the former Nation Mode sound module for its one surviving caller:
 * `ui/core/appEvents.js` plays `playEraAdvanceFanfare(ageIndex)` on every Ages
 * `ageUp` event (the Era Dispatch modal). The nation-only construction foley and
 * research chime were deleted with Nation Mode; this file keeps the legacy name
 * for import stability.
 */

import { isMuted, getSfxVolume, getAudioContext, getMasterGain, unlockAudio } from './sfx.js';

/** Global voice cap per AudioContext for nationSfx. */
export const MAX_NATION_VOICES = 24;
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
