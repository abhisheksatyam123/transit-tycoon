/**
 * Synthesised sound effects (Web Audio API, no audio files).
 * The AudioContext is created lazily on the first user gesture (browser autoplay policy).
 * Mute state persists in localStorage under 'tt.muted'.
 * Master volume (0..100, default 100) persists under 'tt.sfxVolume'. Gain = MASTER_GAIN * volume / 100,
 * so the default is exactly the original 0.35 gain.
 */

import { computeSpatial, getAudioCamera } from './spatial.js';
import { classifyTrainTraction } from '../renderer/trainAnim.js';

const MUTE_KEY = 'tt.muted';
const VOLUME_KEY = 'tt.sfxVolume';
/** Master gain at full volume (the original fixed level). */
export const MASTER_GAIN = 0.35;
export const SFX_VOLUME_DEFAULT = 100;

/** @type {AudioContext|null} */
let ctx = null;
/** @type {GainNode|null} */
let master = null;
/** @type {DynamicsCompressorNode|null} */
let limiter = null;
/** @type {AudioContext|null} */
let noiseBufCtx = null;
/** @type {AudioBuffer|null} */
let noiseBuf = null;
/** Track per-trigger spatial buses so their GainNode/StereoPannerNode disconnect once all sources end. */
const spatialBusCleanups = new WeakMap();

/** Test hook: forget the shared AudioContext, master gain, noise buffer, rate-limit timestamps and voice count. */
export function resetAudioForTests() {
  ctx = null;
  master = null;
  limiter = null;
  noiseBufCtx = null;
  noiseBuf = null;
  for (const k of Object.keys(lastPlayed)) delete lastPlayed[k];
  activeVoices.clear();
}

/** Return the shared AudioContext (or null before unlock). */
export function getAudioContext() {
  return ctx;
}

/** Return the shared master GainNode (or null before unlock). */
/** Return the shared master DynamicsCompressorNode limiter (or ctx.destination fallback). */
export function getMasterLimiter() {
  if (!ctx || ctx.state === 'closed') return null;
  return limiter || ctx.destination || null;
}

export function getMasterGain() {
  return master;
}
let muted = readMuted();
let volume = readVolume();
/** @type {Record<string, number>} last play time per sound (rate limiting) */
const lastPlayed = {};
/** Global polyphony cap across active Web Audio voices. */
export const MAX_POLYPHONY = 24;
/** @type {Set<{endAt:number}>} */
const activeVoices = new Set();

function pruneActiveVoices(now) {
  for (const v of activeVoices) {
    if (v.endAt <= now) activeVoices.delete(v);
  }
}

function trackVoice(src, dur, delay = 0) {
  if (!src) return;
  const now = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  const entry = { endAt: now + (Math.max(0, delay) + Math.max(0.01, dur) + 0.08) * 1000 };
  activeVoices.add(entry);
  const prevEnded = src.onended;
  src.onended = () => {
    activeVoices.delete(entry);
    if (typeof prevEnded === 'function') {
      try { prevEnded(); } catch { /* ignore */ }
    }
  };
}

/** @returns {boolean} */
function readMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

/** @returns {number} saved volume 0..100 (integer); invalid or missing -> default 100 */
function readVolume() {
  try {
    const raw = localStorage.getItem(VOLUME_KEY);
    if (raw === null || raw.trim() === '') return SFX_VOLUME_DEFAULT;
    const n = Number(raw);
    return Number.isFinite(n) ? clampVolume(n) : SFX_VOLUME_DEFAULT;
  } catch { return SFX_VOLUME_DEFAULT; }
}

/**
 * Clamp and round a volume to an integer 0..100.
 * @param {number} v
 * @returns {number}
 */
export function clampVolume(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return SFX_VOLUME_DEFAULT;
  return Math.max(0, Math.min(100, n));
}

/**
 * Pure master gain: 0 when muted, else MASTER_GAIN scaled by volume/100 (volume 100 -> exactly 0.35).
 * @param {number} volume 0..100
 * @param {boolean} isMuted
 * @returns {number}
 */
export function effectiveGain(volume, isMuted) {
  if (isMuted) return 0;
  return MASTER_GAIN * (clampVolume(volume) / 100);
}

/** Create the AudioContext if allowed. Call from a user gesture handler. */
export function unlockAudio() {
  if (ctx && ctx.state !== 'closed') {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        const p = ctx.resume();
        if (p && typeof p.then === 'function') {
          p.catch(() => {});
          return p;
        }
      } catch { /* ignore */ }
    }
    return Promise.resolve();
  }
  if (ctx && ctx.state === 'closed') {
    ctx = null;
    master = null;
    limiter = null;
    noiseBuf = null;
    noiseBufCtx = null;
  }
  const g = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  const AC = g && (g.AudioContext || /** @type {any} */ (g).webkitAudioContext);
  if (!AC) return null;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = effectiveGain(volume, muted);
    if (typeof ctx.createDynamicsCompressor === 'function') {
      limiter = ctx.createDynamicsCompressor();
      if (limiter.threshold) limiter.threshold.value = -10;
      if (limiter.knee) limiter.knee.value = 12;
      if (limiter.ratio) limiter.ratio.value = 12;
      if (limiter.attack) limiter.attack.value = 0.003;
      if (limiter.release) limiter.release.value = 0.12;
      master.connect(limiter);
      limiter.connect(ctx.destination);
    } else {
      limiter = null;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      const p = ctx.resume();
      if (p && typeof p.then === 'function') {
        p.catch(() => {});
        return p;
      }
    }
  } catch {
    ctx = null;
    master = null;
    limiter = null;
    return null;
  }
  return Promise.resolve();
}

/**
 * Install the gesture listeners that unlock audio, and keep the unlock armed across tab/window switches.
 * Browsers may suspend the context again when the page is hidden or loses focus, so visibilitychange and
 * window focus call unlockAudio() (which resumes a suspended context) and re-arm the one-shot gestures.
 */
export function installAudioUnlock() {
  let armed = false;
  const h = () => {
    armed = false;
    unlockAudio();
    window.removeEventListener('pointerdown', h);
    window.removeEventListener('keydown', h);
  };
  const arm = () => {
    if (armed) return;
    armed = true;
    window.addEventListener('pointerdown', h);
    window.addEventListener('keydown', h);
  };
  const suspendAudio = () => {
    if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
      try {
        const p = ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
  };
  const rearm = () => { unlockAudio(); arm(); };
  arm();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspendAudio();
      else rearm();
    });
  }
  window.addEventListener('focus', rearm);
}

/** @returns {boolean} */
export function isMuted() {
  return muted;
}

/**
 * Set mute state (persisted).
 * @param {boolean} m
 */
export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* ignore */ }
  if (master && ctx && master.gain) {
    const g = effectiveGain(volume, muted);
    if (typeof master.gain.setTargetAtTime === 'function') master.gain.setTargetAtTime(g, ctx.currentTime, 0.02);
    else if (typeof master.gain.setValueAtTime === 'function') master.gain.setValueAtTime(g, ctx.currentTime);
    else master.gain.value = g;
  }
}

/** @returns {number} master sound-effects volume 0..100 */
export function getSfxVolume() {
  return volume;
}

/**
 * Set the sound-effects volume (persisted, applied at once). Mute still silences everything.
 * @param {number} v 0..100
 */
export function setSfxVolume(v) {
  volume = clampVolume(v);
  try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* ignore */ }
  if (master && ctx && master.gain) {
    const g = effectiveGain(volume, muted);
    if (typeof master.gain.setTargetAtTime === 'function') master.gain.setTargetAtTime(g, ctx.currentTime, 0.02);
    else if (typeof master.gain.setValueAtTime === 'function') master.gain.setValueAtTime(g, ctx.currentTime);
    else master.gain.value = g;
  }
}

/**
 * Oscillator tone with an envelope.
 * @param {OscillatorType} type
 * @param {number} f0 start frequency
 * @param {number} f1 end frequency
 * @param {number} dur seconds
 * @param {number} vol peak gain
 * @param {number} [delay] seconds
 * @param {AudioNode|null} [dest]
 */
/** Return a cached 1-second white-noise AudioBuffer for the active AudioContext. */
function getSharedNoiseBuffer() {
  if (!ctx || typeof ctx.createBuffer !== 'function') return null;
  if (noiseBuf && noiseBufCtx === ctx) return noiseBuf;
  const sr = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const len = Math.max(1, Math.floor(sr));
  const buf = ctx.createBuffer(1, len, sr);
  if (buf && typeof buf.getChannelData === 'function') {
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  noiseBuf = buf;
  noiseBufCtx = ctx;
  return buf;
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

function tone(type, f0, f1, dur, vol, delay = 0, dest = master) {
  const out = dest || master;
  if (!ctx || !out) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  trackVoice(o, dur, delay);
  trackSpatialSource(o, out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/**
 * Filtered noise burst using the cached 1-second white-noise buffer.
 * @param {number} dur
 * @param {number} freq filter frequency
 * @param {number} vol
 * @param {number} [delay]
 * @param {AudioNode|null} [dest]
 */
function noise(dur, freq, vol, delay = 0, dest = master) {
  const out = dest || master;
  if (!ctx || !out) return;
  const buf = getSharedNoiseBuffer();
  if (!buf) return;
  const t = ctx.currentTime + delay;
  const safeDur = Math.max(0.01, dur);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  if (safeDur > 1) src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, vol), t);
  if (typeof g.gain.exponentialRampToValueAtTime === 'function') {
    g.gain.exponentialRampToValueAtTime(0.0001, t + safeDur);
  }
  src.connect(f).connect(g).connect(out);
  trackVoice(src, safeDur, delay);
  trackSpatialSource(src, out);
  src.start(t);
  if (typeof src.stop === 'function') src.stop(t + safeDur + 0.02);
}

/** Bandpass-filtered noise burst for metallic brake hiss, rail clack, and electric arcs. */
function bandNoise(dur, freq, q, vol, delay = 0, dest = master) {
  const out = dest || master;
  if (!ctx || !out) return;
  const buf = getSharedNoiseBuffer();
  if (!buf) return;
  const t = ctx.currentTime + delay;
  const safeDur = Math.max(0.01, dur);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  if (safeDur > 1) src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, vol), t);
  if (typeof g.gain.exponentialRampToValueAtTime === 'function') {
    g.gain.exponentialRampToValueAtTime(0.0001, t + safeDur);
  }
  src.connect(f).connect(g).connect(out);
  trackVoice(src, safeDur, delay);
  trackSpatialSource(src, out);
  src.start(t);
  if (typeof src.stop === 'function') src.stop(t + safeDur + 0.02);
}

const departSteam = (dest) => {
  // Two-tone brass steam whistle + rhythmic cylinder chuff release
  tone('triangle', 587, 580, 0.26, 0.11, 0, dest);
  tone('sine', 740, 732, 0.26, 0.09, 0, dest);
  noise(0.07, 650, 0.28, 0.14, dest);
  tone('triangle', 92, 72, 0.07, 0.18, 0.14, dest);
  noise(0.06, 700, 0.24, 0.27, dest);
  tone('triangle', 98, 76, 0.07, 0.16, 0.27, dest);
};

/** @type {Record<string, (dest?: AudioNode|null)=>void>} */
const SOUNDS = {
  click: (dest) => tone('square', 900, 700, 0.04, 0.08, 0, dest),
  build: (dest) => { noise(0.08, 1800, 0.5, 0, dest); tone('triangle', 220, 160, 0.09, 0.25, 0, dest); noise(0.06, 1400, 0.35, 0.09, dest); },
  demolish: (dest) => { noise(0.35, 600, 0.8, 0, dest); tone('sawtooth', 120, 40, 0.3, 0.2, 0, dest); },
  income: (dest) => { tone('sine', 1320, 1320, 0.08, 0.18, 0, dest); tone('sine', 1760, 1760, 0.12, 0.16, 0.07, dest); },
  error: (dest) => { tone('square', 220, 180, 0.12, 0.15, 0, dest); tone('square', 160, 140, 0.16, 0.15, 0.12, dest); },
  horn: (dest) => { tone('sawtooth', 330, 320, 0.35, 0.12, 0, dest); tone('sawtooth', 415, 405, 0.35, 0.1, 0, dest); },
  depart_train: departSteam,
  depart_steam: departSteam,
  depart_diesel: (dest) => {
    // Low diesel prime-mover throttle rev + dual-tone air horn
    tone('sawtooth', 58, 92, 0.32, 0.14, 0, dest);
    noise(0.22, 340, 0.18, 0, dest);
    tone('sawtooth', 311, 306, 0.24, 0.08, 0.05, dest);
    tone('sawtooth', 392, 386, 0.24, 0.07, 0.05, dest);
  },
  depart_electric: (dest) => {
    // Rising traction inverter harmonic whine + pantograph contact click
    bandNoise(0.025, 2600, 4, 0.12, 0, dest);
    tone('sine', 190, 460, 0.34, 0.09, 0.02, dest);
    tone('triangle', 380, 920, 0.30, 0.05, 0.02, dest);
  },
  depart_maglev: (dest) => {
    // Clean electromagnetic levitation glide shimmer
    tone('sine', 260, 520, 0.32, 0.07, 0, dest);
    tone('sine', 520, 1040, 0.28, 0.04, 0.03, dest);
  },
  rail_clack: (dest) => {
    // Rhythmic twin-axle rail-joint clack-clack
    bandNoise(0.028, 1250, 2.2, 0.14, 0, dest);
    tone('triangle', 145, 95, 0.028, 0.08, 0, dest);
    bandNoise(0.028, 1350, 2.2, 0.12, 0.075, dest);
    tone('triangle', 155, 100, 0.028, 0.07, 0.075, dest);
  },
  rail_brake: (dest) => {
    // Pneumatic air-brake release + subtle wheel-flange squeal
    bandNoise(0.24, 2400, 2.5, 0.09, 0, dest);
    tone('sine', 2150, 1850, 0.18, 0.025, 0.02, dest);
  },
  electric_arc: (dest) => {
    // Crisp pantograph high-voltage arc crackle
    bandNoise(0.045, 4200, 3.0, 0.11, 0, dest);
  },
  utility_power: (dest) => {
    // High-voltage pylon relay snap + brief transformer hum
    bandNoise(0.035, 3600, 3.2, 0.14, 0, dest);
    tone('sawtooth', 120, 120, 0.14, 0.08, 0.01, dest);
    tone('sine', 240, 238, 0.12, 0.06, 0.015, dest);
  },
  utility_pipe: (dest) => {
    // Metallic pipe coupling clank + water pressure whoosh
    tone('triangle', 340, 210, 0.09, 0.16, 0, dest);
    tone('sine', 680, 520, 0.06, 0.08, 0.01, dest);
    bandNoise(0.14, 1100, 1.8, 0.16, 0.03, dest);
  },
  utility_heat: (dest) => {
    // Insulated district-heating valve thud + pressurized steam hiss
    tone('triangle', 140, 75, 0.11, 0.18, 0, dest);
    bandNoise(0.18, 1900, 2.0, 0.15, 0.025, dest);
  },
  conduit_build: (dest) => {
    // Industrial conveyor/pipeline roller latch + pneumatic clamp
    noise(0.06, 1500, 0.32, 0, dest);
    tone('triangle', 260, 180, 0.08, 0.18, 0, dest);
    bandNoise(0.05, 2400, 2.4, 0.14, 0.065, dest);
    tone('sine', 520, 440, 0.06, 0.09, 0.07, dest);
  },
  depart_road: (dest) => { tone('sawtooth', 70, 60, 0.18, 0.1, 0, dest); noise(0.12, 300, 0.12, 0, dest); },
  ding: (dest) => { tone('sine', 1568, 1568, 0.4, 0.12, 0, dest); tone('sine', 2093, 2093, 0.5, 0.08, 0.04, dest); },
  crossing: (dest) => {
    // Metallic dual-harmonic railway crossing bell (ding-ding-ding)
    for (let k = 0; k < 3; k++) {
      const d = k * 0.22;
      tone('sine', 1180, 1175, 0.18, 0.09, d, dest);
      tone('triangle', 2360, 2340, 0.12, 0.045, d, dest);
    }
  },
  news: (dest) => { tone('sine', 660, 660, 0.1, 0.15, 0, dest); tone('sine', 880, 880, 0.1, 0.15, 0.11, dest); tone('sine', 990, 990, 0.16, 0.15, 0.22, dest); },
  crash_major: (dest) => {
    // Low sawtooth impact boom + noise rumble + metallic debris crunch
    tone('sawtooth', 110, 32, 0.45, 0.24, 0, dest);
    noise(0.5, 420, 0.65, 0, dest);
    bandNoise(0.28, 1850, 1.8, 0.22, 0.04, dest);
    tone('triangle', 160, 48, 0.25, 0.14, 0.06, dest);
  },
  crash_minor: (dest) => {
    // Short triangle thud + light metallic scrape
    tone('triangle', 150, 65, 0.14, 0.18, 0, dest);
    bandNoise(0.12, 1600, 2.2, 0.12, 0.02, dest);
  },
};

/** List of all registered synthesized sound names. */
export const SOUND_NAMES = Object.freeze(Object.keys(SOUNDS));

/** Resolve the traction-specific departure sound name for a train model (or vehicle). */
export function trainDepartureSound(model, v = null) {
  if (!model && !v) return 'depart_train';
  const { traction, isMaglev } = classifyTrainTraction(v, model);
  if (isMaglev || traction === 'maglev') return 'depart_maglev';
  if (traction === 'electric') return 'depart_electric';
  if (traction === 'steam') return 'depart_steam';
  return 'depart_diesel';
}

/**
 * Create a lightweight per-trigger spatial bus (`GainNode` -> optional `StereoPannerNode` -> `master`).
 * Returns `master` directly when `sp` is null (global centered UI sound).
 * @param {{ audible: boolean, gain: number, pan: number } | null} sp
 * @returns {AudioNode|null}
 */
function buildSpatialDest(sp) {
  if (!ctx || !master) return null;
  if (!sp) return master;
  const g = ctx.createGain();
  g.gain.value = sp.gain;
  let panner = null;
  if (typeof ctx.createStereoPanner === 'function') {
    try {
      panner = ctx.createStereoPanner();
      if (panner.pan) panner.pan.value = sp.pan;
      g.connect(panner).connect(master);
      spatialBusCleanups.set(g, { remaining: 0, gain: g, panner, disconnected: false });
      return g;
    } catch {
      panner = null;
      /* gracefully fall back to unpanned gain bus */
    }
  }
  g.connect(master);
  spatialBusCleanups.set(g, { remaining: 0, gain: g, panner: null, disconnected: false });
  return g;
}

/**
 * Play a named sound effect (rate-limited per sound to avoid stacking).
 * When `spatial` is provided and an audio camera is active, off-screen sounds are culled
 * before creating any Web Audio nodes. Global UI sounds without `spatial` stay centered.
 * @param {'build'|'demolish'|'income'|'error'|'click'|'horn'|'news'|string} name
 * @param {{ wx?: number, wy?: number, x?: number, y?: number, h?: number, minGain?: number, margin?: number }} [spatial]
 */
export function play(name, spatial) {
  if (muted || !ctx) return;
  if (ctx.state !== 'running') {
    // a suspended context (tab in the background, autoplay policy) resumes on the next call; drop this sound
    if (typeof ctx.resume === 'function') { try { ctx.resume().catch(() => {}); } catch { /* ignore */ } }
    return;
  }
  let sp = null;
  if (spatial && getAudioCamera()) {
    sp = computeSpatial(spatial);
    if (!sp.audible) return;
  }
  const now = performance.now();
  pruneActiveVoices(now);
  if (activeVoices.size >= MAX_POLYPHONY) return;
  if (lastPlayed[name] !== undefined && now - lastPlayed[name] < 70) return;
  lastPlayed[name] = now;
  const fn = SOUNDS[name];
  if (fn) {
    try {
      const dest = buildSpatialDest(sp);
      if (dest) {
        fn(dest);
        const bus = spatialBusCleanups.get(dest);
        if (bus && bus.remaining <= 0) disconnectSpatialBus(bus);
      }
    } catch { /* ignore audio errors */ }
  }
}

/** Vehicle-sound budget: at most this many vehicle sounds per second across all vehicles. */
const VEH_PER_SEC = 4;
/** @type {number[]} timestamps (ms) of recent vehicle sounds */
const vehStamps = [];

/**
 * Play a vehicle sound (departure, arrival ding) under a global budget of VEH_PER_SEC per second so that
 * many vehicles don't spam. When `spatial` is passed and an audio camera is active, off-screen vehicles
 * are culled BEFORE consuming the rate-limit budget or creating Web Audio nodes.
 * @param {'depart_train'|'depart_road'|'ding'|string} name
 * @param {{ wx?: number, wy?: number, x?: number, y?: number, h?: number, minGain?: number, margin?: number }} [spatial]
 */
export function playVehicle(name, spatial) {
  if (muted || !ctx) return;
  if (ctx.state !== 'running') {
    if (typeof ctx.resume === 'function') { try { ctx.resume().catch(() => {}); } catch { /* ignore */ } }
    return;
  }
  let sp = null;
  if (spatial && getAudioCamera()) {
    sp = computeSpatial(spatial);
    if (!sp.audible) return;
  }
  const now = performance.now();
  pruneActiveVoices(now);
  if (activeVoices.size >= MAX_POLYPHONY) return;
  while (vehStamps.length && now - vehStamps[0] > 1000) vehStamps.shift();
  if (vehStamps.length >= VEH_PER_SEC) return;
  if (lastPlayed[name] !== undefined && now - lastPlayed[name] < 250) return;
  vehStamps.push(now);
  lastPlayed[name] = now;
  const fn = SOUNDS[name];
  if (fn) {
    try {
      const dest = buildSpatialDest(sp);
      if (dest) {
        fn(dest);
        const bus = spatialBusCleanups.get(dest);
        if (bus && bus.remaining <= 0) disconnectSpatialBus(bus);
      }
    } catch { /* ignore audio errors */ }
  }
}
