/**
 * Pure-Code Era Foley & Fanfare Web Audio Synthesizer for Nation Mode.
 * 100% procedural Web Audio API synthesis — ZERO audio files, ZERO external URLs,
 * ZERO DOM dependencies, safe no-op when no AudioContext is available, and supports
 * injecting a mock/custom `audioCtx` for deterministic headless testing.
 */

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

/**
 * Resolve a usable AudioContext: uses injected `audioCtx` if valid, otherwise attempts
 * global `AudioContext`/`webkitAudioContext` when `audioCtx == null`.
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

  const g = typeof globalThis !== 'undefined' ? globalThis : null;
  const AC = g && (g.AudioContext || g.webkitAudioContext);
  if (typeof AC !== 'function') return null;

  try {
    const instance = new AC();
    if (
      instance &&
      typeof instance.createOscillator === 'function' &&
      typeof instance.createGain === 'function'
    ) {
      return instance;
    }
    return null;
  } catch {
    return null;
  }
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

/**
 * Create and schedule a single oscillator + gain envelope node pair.
 * Returns the number of AudioNodes created (2: oscillator + gain).
 */
function scheduleTone(ctx, type, f0, f1, dur, vol, delay = 0) {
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
  if (ctx.destination) {
    gain.connect(ctx.destination);
  }

  if (typeof osc.start === 'function') osc.start(t);
  if (typeof osc.stop === 'function') osc.stop(t + safeDur + 0.03);

  return 2;
}

/**
 * Create a deterministic filtered noise burst when the AudioContext supports audio buffers.
 * Falls back cleanly to 0 nodes on minimal oscillator/gain-only mocks.
 */
function scheduleNoiseBurst(ctx, dur, filterType, filterFreq, q, vol, delay = 0) {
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
  const sampleRate = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const safeDur = Math.max(0.015, dur);
  const len = Math.max(1, Math.min(sampleRate, Math.floor(sampleRate * safeDur)));

  const buffer = ctx.createBuffer(1, len, sampleRate);
  if (buffer && typeof buffer.getChannelData === 'function') {
    const data = buffer.getChannelData(0);
    // Deterministic LCG white noise with linear decay envelope
    let seed = (Math.floor(filterFreq) * 1664525 + len * 1013904223) >>> 0;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const sample = (seed / 0xffffffff) * 2 - 1;
      data[i] = sample * (1 - i / len);
    }
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;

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

  if (ctx.destination) {
    gain.connect(ctx.destination);
  }
  if (typeof src.start === 'function') src.start(t);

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
 * @returns {{ played: boolean, eraId: string, nodesCreated: number }}
 */
export function playNationConstructionSfx(eraId = 'stone', audioCtx = null) {
  const profile = resolveEraProfile(eraId);
  const ctx = resolveAudioContext(audioCtx);
  if (!ctx) {
    return { played: false, eraId: profile.id, nodesCreated: 0 };
  }

  let nodesCreated = 0;
  try {
    const base = profile.carrierFreq;
    const decay = profile.decay;

    switch (profile.id) {
      case 'stone':
        // Flint strike crack + wooden mallet knock
        nodesCreated += scheduleTone(ctx, 'triangle', base, base * 0.55, decay, 0.24, 0);
        nodesCreated += scheduleTone(ctx, 'sine', 1480, 620, 0.045, 0.14, 0.005);
        nodesCreated += scheduleNoiseBurst(ctx, 0.055, 'bandpass', 2100, 1.8, 0.22, 0);
        break;

      case 'bronze_iron':
        // Metallic anvil strike with inharmonic bell partials
        nodesCreated += scheduleTone(ctx, 'triangle', base, base * 0.98, decay, 0.2, 0);
        nodesCreated += scheduleTone(ctx, 'sine', base * 1.5, base * 1.49, decay * 0.85, 0.13, 0);
        nodesCreated += scheduleTone(ctx, 'sine', base * 2.76, base * 2.72, decay * 0.65, 0.09, 0.004);
        nodesCreated += scheduleNoiseBurst(ctx, 0.03, 'highpass', 3200, 1.2, 0.14, 0);
        break;

      case 'medieval_steam':
        // Heavy timber thud followed by pressurized steam puff
        nodesCreated += scheduleTone(ctx, 'triangle', base * 0.72, base * 0.34, 0.13, 0.25, 0);
        nodesCreated += scheduleTone(ctx, 'sawtooth', base, base * 0.7, 0.1, 0.1, 0.015);
        nodesCreated += scheduleTone(ctx, 'sine', 960, 740, decay * 0.7, 0.05, 0.09);
        nodesCreated += scheduleNoiseBurst(ctx, 0.16, 'bandpass', 1500, 1.4, 0.19, 0.08);
        break;

      case 'industrial':
        // Twin heavy steel rivet impacts + valve steam hiss
        nodesCreated += scheduleTone(ctx, 'sawtooth', base, base * 0.45, 0.11, 0.22, 0);
        nodesCreated += scheduleTone(ctx, 'triangle', base * 4.8, base * 3.6, 0.09, 0.11, 0);
        nodesCreated += scheduleTone(ctx, 'sawtooth', base * 1.08, base * 0.48, 0.11, 0.2, 0.11);
        nodesCreated += scheduleNoiseBurst(ctx, 0.19, 'bandpass', 2400, 2.0, 0.2, 0.09);
        break;

      case 'electrical_oil':
        // Pneumatic impact wrench pulses + crisp electromagnetic relay click
        nodesCreated += scheduleTone(ctx, 'square', base, base * 0.68, 0.055, 0.12, 0);
        nodesCreated += scheduleTone(ctx, 'square', base * 1.05, base * 0.72, 0.055, 0.11, 0.065);
        nodesCreated += scheduleTone(ctx, 'square', 1860, 1240, 0.03, 0.1, 0.13);
        nodesCreated += scheduleNoiseBurst(ctx, 0.07, 'bandpass', 3000, 2.4, 0.14, 0.02);
        break;

      case 'modern':
      default:
        // Smooth hydraulic servo glide + clean precision completion chime
        nodesCreated += scheduleTone(ctx, 'sine', 310, base, 0.14, 0.12, 0);
        nodesCreated += scheduleTone(ctx, 'sine', base, base, decay, 0.14, 0.09);
        nodesCreated += scheduleTone(ctx, 'sine', base * 1.5, base * 1.5, decay * 0.9, 0.09, 0.13);
        break;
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

  const ctx = resolveAudioContext(audioCtx);
  if (!ctx) {
    return { played: false, eraIndex: clampedIndex, notesPlayed: 0 };
  }

  const profileKey = ERA_PROFILE_ORDER[clampedIndex];
  const profile = ERA_SOUND_PROFILES[profileKey] || ERA_SOUND_PROFILES.stone;
  const chord = profile.harmonicChord;
  const notes = [...chord, chord[0] * 2]; // Add triumphant octave resolution
  const pitchScale = 1 + clampedIndex * 0.03;
  const stepSec = Math.max(0.065, 0.105 - clampedIndex * 0.006);
  const brassWave = clampedIndex >= 2 ? 'sawtooth' : 'triangle';

  let notesPlayed = 0;
  try {
    for (let i = 0; i < notes.length; i++) {
      const freq = notes[i] * pitchScale;
      const delay = i * stepSec;
      const isFinal = i === notes.length - 1;
      const dur = isFinal ? 0.42 : 0.22;
      const vol = isFinal ? 0.16 : 0.12;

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
  const ctx = resolveAudioContext(audioCtx);
  if (!ctx) {
    return { played: false, notesPlayed: 0 };
  }

  // Bright E-major triad drafting-room bell chime (E5 -> G#5 -> B5)
  const chimeNotes = [659.25, 830.61, 987.77];
  let notesPlayed = 0;

  try {
    for (let i = 0; i < chimeNotes.length; i++) {
      const freq = chimeNotes[i];
      const delay = i * 0.085;
      const dur = i === chimeNotes.length - 1 ? 0.34 : 0.18;

      scheduleTone(ctx, 'sine', freq, freq, dur, 0.14, delay);
      scheduleTone(ctx, 'triangle', freq * 2, freq * 1.995, dur * 0.55, 0.045, delay);
      notesPlayed += 1;
    }

    return { played: notesPlayed > 0, notesPlayed };
  } catch {
    return { played: false, notesPlayed: 0 };
  }
}
