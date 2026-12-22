/**
 * Procedural city soundscape & milestone audio synthesizer (Web Audio API).
 *
 * Pure synthesis — zero external audio files, zero simulation mutations,
 * and safe headless no-op whenever AudioContext is unavailable.
 *
 * Matches js/audio/sfx.js conventions:
 *  - Lazy AudioContext creation on first unlock() / user gesture
 *  - Inherits initial mute state from sfx.js (tt.muted) unless overridden in opts
 *  - Caps master gain at MASTER_GAIN (0.35) so ambient beds blend cleanly with SFX
 */

import { isMuted as isSfxMuted, MASTER_GAIN, getAudioContext, getMasterLimiter, unlockAudio } from '../../audio/sfx.js';
import { LocalAmbienceMixer, sampleViewportAmbience } from '../../audio/localAmbience.js';

/** Supported milestone chime identifiers. */
export const CHIME_KINDS = Object.freeze([
  'tech_unlock',
  'supply_milestone',
  'building_complete',
  'goal_complete',
]);

const CHIME_SET = new Set(CHIME_KINDS);

/** Clamp a number to [min, max]; returns fallback if non-finite. */
function clamp(v, min, max, fallback = min) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Smoothly ramp an AudioParam with fallback for minimal mocks. */
function rampParam(param, target, now, timeConstant = 0.15) {
  if (!param) return;
  const safeTarget = Number.isFinite(target) ? target : 0;
  try {
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(safeTarget, now, timeConstant);
    } else if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(safeTarget, now + timeConstant);
    } else {
      param.value = safeTarget;
    }
  } catch {
    try { param.value = safeTarget; } catch { /* ignore */ }
  }
}

/** Compute weather bed target gain and filter settings from weather state (and optional activeCityEvent). */
export function computeWeatherParams(weather, activeCityEvent = null) {
  const kind = (weather && typeof weather.kind === 'string') ? weather.kind.toLowerCase() : 'clear';
  const intensity = clamp(weather && weather.intensity, 0, 1, kind === 'clear' ? 0 : 0.5);
  const isBlizzard = Boolean(
    (activeCityEvent && activeCityEvent.id === 'heavy_blizzard')
    || (weather && (weather.blizzard === true || kind === 'blizzard' || kind === 'heavy_blizzard'))
  );

  if (isBlizzard) {
    const effIntensity = Math.max(0.85, intensity || 0.9);
    const tick = weather && Number.isFinite(Number(weather.tick)) ? Number(weather.tick) : 0;
    const gust = 0.5 + 0.5 * Math.sin(tick * 0.035);
    return {
      gain: 0.14 + 0.24 * effIntensity + 0.05 * gust,
      filterType: 'bandpass',
      frequency: 360 + 260 * effIntensity + 140 * gust,
      q: 3.4,
      blizzard: true,
    };
  }

  if (intensity <= 0 || kind === 'clear') {
    return { gain: 0, filterType: 'lowpass', frequency: 800, q: 0.7 };
  }
  switch (kind) {
    case 'rain':
      return {
        gain: 0.05 + 0.26 * intensity,
        filterType: 'bandpass',
        frequency: 1200 + 1100 * intensity,
        q: 0.65,
      };
    case 'snow':
      return {
        gain: 0.03 + 0.13 * intensity,
        filterType: 'lowpass',
        frequency: 420 + 280 * intensity,
        q: 0.9,
      };
    case 'wind':
    case 'storm':
      return {
        gain: 0.06 + 0.28 * intensity,
        filterType: 'bandpass',
        frequency: 550 + 650 * intensity,
        q: 1.1,
      };
    case 'fog':
      return {
        gain: 0.015 + 0.055 * intensity,
        filterType: 'lowpass',
        frequency: 320,
        q: 0.7,
      };
    case 'cloudy':
      return {
        gain: 0.01 + 0.025 * intensity,
        filterType: 'lowpass',
        frequency: 380,
        q: 0.7,
      };
    default:
      return { gain: 0, filterType: 'lowpass', frequency: 600, q: 0.7 };
  }
}

/** Compute low-frequency city/rail ambient hum gain and filter cutoff. */
function computeHumParams(zoom, activeCars, timeOfDay) {
  // Zoom: higher zoom = closer to street level = stronger ambient presence.
  const z = clamp(zoom, 0.2, 4, 1);
  const zoomFactor = clamp((z - 0.25) / 1.75, 0.15, 1, 0.5);

  // Active cars / vehicles: smooth sub-linear ramp so small towns hum gently and big cities sound fuller.
  const cars = Math.max(0, Number.isFinite(Number(activeCars)) ? Number(activeCars) : 0);
  const trafficFactor = cars <= 0 ? 0.08 : clamp(0.12 + 0.88 * Math.sqrt(Math.min(cars, 400) / 400), 0.12, 1);

  // Subtle time-of-day modulation (calmer at night).
  let todFactor = 1.0;
  if (timeOfDay && typeof timeOfDay === 'object') {
    const phase = typeof timeOfDay.phase === 'string' ? timeOfDay.phase.toLowerCase() : '';
    if (phase === 'night') todFactor = 0.65;
    else if (phase === 'dawn' || phase === 'dusk') todFactor = 0.85;
    else if (Number.isFinite(Number(timeOfDay.hour))) {
      const h = ((Number(timeOfDay.hour) % 24) + 24) % 24;
      if (h < 5 || h >= 22) todFactor = 0.65;
      else if (h < 7 || h >= 19) todFactor = 0.85;
    }
  }

  const gain = 0.16 * zoomFactor * trafficFactor * todFactor;
  const frequency = 115 + 95 * zoomFactor * trafficFactor;
  return { gain, frequency };
}

/**
 * Procedural city ambient soundscape + milestone chime synthesizer.
 */
export class CitySoundscape {
  /**
   * @param {{
   *   audioCtx?: AudioContext|null,
   *   volume?: number,
   *   muted?: boolean,
   *   masterGainCap?: number,
   * }} [opts]
   */
  constructor(opts = {}) {
    this._providedCtx = opts.audioCtx || null;
    this._ownsCtx = false;
    /** @type {AudioContext|null} */
    this._ctx = null;

    this._masterGainCap = clamp(opts.masterGainCap, 0.05, 1, MASTER_GAIN);
    let defaultVol = 1;
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
        const raw = localStorage.getItem('tt.ambientVol');
        if (raw !== null && raw.trim() !== '') {
          const n = Number(raw);
          if (Number.isFinite(n)) defaultVol = clamp(n / 100, 0, 1, 1);
        }
      }
    } catch { /* ignore */ }
    this._volume = opts.volume !== undefined ? clamp(opts.volume, 0, 1, defaultVol) : defaultVol;
    this._muted = opts.muted !== undefined ? Boolean(opts.muted) : Boolean(isSfxMuted());

    this._unlocked = false;
    this._destroyed = false;
    this._chimesPlayed = 0;

    // Last observed world state (read-only snapshot; never mutates simulation)
    this._weather = { kind: 'clear', intensity: 0 };
    this._activeCityEvent = null;
    this._tick = 0;
    this._timeOfDay = { hour: 12, phase: 'day' };
    this._zoom = 1;
    this._activeCars = 0;

    this._targets = {
      master: this._muted ? 0 : this._volume * this._masterGainCap,
      weather: 0,
      hum: 0,
    };

    // Audio graph nodes (created lazily on unlock)
    if (this._localLimiter && typeof this._localLimiter.disconnect === 'function') { try { this._localLimiter.disconnect(); } catch {} }
    this._localLimiter = null;
    this._masterGain = null;
    this._weatherSrc = null;
    this._weatherFilter = null;
    this._weatherGain = null;
    this._humOsc = null;
    this._humFilter = null;
    this._humGain = null;
    this._localMixer = null;
    this._localAmbience = null;
    this._resumeBound = false;
    this._onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) this._suspendContext();
      else this._resumeContext();
    };
    this._onWindowFocus = () => {
      this._resumeContext();
    };
  }

  /** Suspend a running AudioContext when the tab is hidden. */
  _suspendContext() {
    if (this._destroyed || !this._ctx) return;
    if (this._ctx.state === 'running' && typeof this._ctx.suspend === 'function') {
      try {
        const p = this._ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
  }

  /** Resume a suspended AudioContext on tab visibility return or window focus. */
  _resumeContext() {
    if (this._destroyed || !this._ctx) return;
    if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
      try {
        const p = this._ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
  }

  _bindResumeListeners() {
    if (this._resumeBound || this._destroyed) return;
    this._resumeBound = true;
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', this._onWindowFocus);
    }
  }

  _unbindResumeListeners() {
    if (!this._resumeBound) return;
    this._resumeBound = false;
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('focus', this._onWindowFocus);
    }
  }

  /**
   * Lazily initialize or resume the AudioContext and build the procedural audio graph.
   * Safe no-op in headless environments without AudioContext.
   * @returns {boolean} true if audio graph is active/unlocked
   */
  unlock() {
    if (this._destroyed) return false;

    if (this._ctx) {
      if (this._ctx.state === 'closed') {
        this._teardownNodes();
        this._ctx = null;
        this._ownsCtx = false;
        this._unlocked = false;
      } else {
        if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
          try {
            const p = this._ctx.resume();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch { /* ignore */ }
        }
        this._unlocked = true;
        this._applyTargets();
        return true;
      }
    }

    let ctx = this._providedCtx && this._providedCtx.state !== 'closed' ? this._providedCtx : null;
    let owns = false;
    if (!ctx) {
      let shared = getAudioContext();
      if (!shared || shared.state === 'closed') {
        unlockAudio();
        shared = getAudioContext();
      }
      if (shared && shared.state !== 'closed') {
        ctx = shared;
      }
    }
    if (!ctx) {
      const AC = typeof globalThis !== 'undefined'
        ? (globalThis.AudioContext || /** @type {any} */ (globalThis).webkitAudioContext)
        : null;
      if (!AC) return false;
      try {
        ctx = new AC();
        owns = true;
      } catch {
        return false;
      }
    }

    try {
      this._ctx = ctx;
      this._ownsCtx = owns;
      this._buildGraph(ctx);
      this._unlocked = true;
      this._bindResumeListeners();
      this._resumeContext();
      this._applyTargets();
      return true;
    } catch {
      this._teardownNodes();
      this._ctx = null;
      this._ownsCtx = false;
      this._unlocked = false;
      return false;
    }
  }

  /** Build the procedural weather noise bed + low-frequency city hum graph. */
  _buildGraph(ctx) {
    const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;

    // Master bus routed through shared master limiter (or local compressor on private context)
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    const sharedCtx = getAudioContext();
    const sharedLimiter = sharedCtx && ctx === sharedCtx ? getMasterLimiter() : null;
    if (sharedLimiter) {
      masterGain.connect(sharedLimiter);
      this._localLimiter = null;
    } else if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      if (comp.threshold) comp.threshold.value = -10;
      if (comp.knee) comp.knee.value = 12;
      if (comp.ratio) comp.ratio.value = 12;
      if (comp.attack) comp.attack.value = 0.003;
      if (comp.release) comp.release.value = 0.12;
      masterGain.connect(comp);
      comp.connect(ctx.destination);
      this._localLimiter = comp;
    } else {
      masterGain.connect(ctx.destination);
      this._localLimiter = null;
    }
    this._masterGain = masterGain;

    // Weather bed: 2-second pink-weighted noise loop -> BiquadFilter -> Gain -> Master
    const sampleRate = clamp(ctx.sampleRate, 8000, 192000, 44100);
    const length = Math.max(128, Math.floor(sampleRate * 2));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Lightweight pink-ish smoothing filter (deterministic-safe LCG so noise is smooth and pleasant)
    let b0 = 0;
    let b1 = 0;
    let seed = 0x12345678;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      b0 = 0.99 * b0 + white * 0.055;
      b1 = 0.96 * b1 + white * 0.12;
      data[i] = clamp(b0 + b1 + white * 0.15, -1, 1, 0);
    }

    const weatherSrc = ctx.createBufferSource();
    weatherSrc.buffer = buffer;
    weatherSrc.loop = true;

    const weatherFilter = ctx.createBiquadFilter();
    weatherFilter.type = 'lowpass';
    weatherFilter.frequency.value = 800;
    if (weatherFilter.Q) weatherFilter.Q.value = 0.7;

    const weatherGain = ctx.createGain();
    weatherGain.gain.value = 0;

    weatherSrc.connect(weatherFilter);
    weatherFilter.connect(weatherGain);
    weatherGain.connect(masterGain);
    weatherSrc.start(now);

    this._weatherSrc = weatherSrc;
    this._weatherFilter = weatherFilter;
    this._weatherGain = weatherGain;

    // City / rail ambient hum: low triangle oscillator -> lowpass filter -> Gain -> Master
    const humOsc = ctx.createOscillator();
    humOsc.type = 'triangle';
    if (humOsc.frequency && typeof humOsc.frequency.setValueAtTime === 'function') {
      humOsc.frequency.setValueAtTime(58, now);
    } else if (humOsc.frequency) {
      humOsc.frequency.value = 58;
    }

    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 140;
    if (humFilter.Q) humFilter.Q.value = 0.8;

    const humGain = ctx.createGain();
    humGain.gain.value = 0;

    humOsc.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(masterGain);
    humOsc.start(now);

    this._humOsc = humOsc;
    this._humFilter = humFilter;
    this._humGain = humGain;
  }

  /**
   * Smoothly update ambient soundscape targets from current visual/world telemetry.
   * Never throws if audio is not unlocked or unavailable.
   *
   * @param {{
   *   weather?: { kind?: string, intensity?: number, blizzard?: boolean } | null,
   *   activeCityEvent?: { id?: string } | null,
   *   timeOfDay?: { hour?: number, phase?: string } | null,
   *   zoom?: number,
   *   activeCars?: number,
   *   muted?: boolean,
   *   state?: any,
   *   camera?: any,
   * }} [params]
   */
  update(params = {}) {
    if (this._destroyed) return;
    const p = params && typeof params === 'object' ? params : {};

    if (p.weather && typeof p.weather === 'object') {
      const kind = typeof p.weather.kind === 'string' ? p.weather.kind : 'clear';
      const intensity = clamp(p.weather.intensity, 0, 1, kind === 'clear' ? 0 : 0.5);
      this._weather = { kind, intensity, blizzard: Boolean(p.weather.blizzard) };
    }
    if (p.activeCityEvent !== undefined) {
      this._activeCityEvent = p.activeCityEvent || null;
    } else if (p.state && typeof p.state === 'object') {
      this._activeCityEvent = p.state.activeCityEvent || null;
    }
    if (p.state && Number.isFinite(Number(p.state.tick))) {
      this._tick = Number(p.state.tick);
    }
    if (p.timeOfDay && typeof p.timeOfDay === 'object') {
      this._timeOfDay = {
        hour: Number.isFinite(Number(p.timeOfDay.hour)) ? Number(p.timeOfDay.hour) : this._timeOfDay.hour,
        phase: typeof p.timeOfDay.phase === 'string' ? p.timeOfDay.phase : this._timeOfDay.phase,
      };
    }
    if (p.zoom !== undefined && Number.isFinite(Number(p.zoom))) {
      this._zoom = clamp(p.zoom, 0.1, 8, this._zoom);
    }
    if (p.activeCars !== undefined && Number.isFinite(Number(p.activeCars))) {
      this._activeCars = Math.max(0, Number(p.activeCars));
    }
    if (typeof p.muted === 'boolean') {
      this._muted = p.muted;
    }
    if (p.state && p.camera) {
      this._localAmbience = sampleViewportAmbience(p.state, p.camera, this._timeOfDay);
    }

    this._applyTargets();
  }

  /** Recompute and smoothly apply all gain & filter targets. */
  _applyTargets() {
    const wx = computeWeatherParams({ ...this._weather, tick: this._tick }, this._activeCityEvent);
    const hum = computeHumParams(this._zoom, this._activeCars, this._timeOfDay);

    const masterTarget = this._muted ? 0 : this._volume * this._masterGainCap;
    const weatherTarget = this._muted ? 0 : wx.gain;
    const humTarget = this._muted ? 0 : hum.gain;

    this._targets = {
      master: masterTarget,
      weather: weatherTarget,
      hum: humTarget,
    };

    if (!this._ctx || !this._unlocked || this._destroyed) return;
    if (this._ctx.state === 'closed') {
      this._teardownNodes();
      this._ctx = null;
      this._ownsCtx = false;
      this._unlocked = false;
      return;
    }
    const now = Number.isFinite(this._ctx.currentTime) ? this._ctx.currentTime : 0;

    rampParam(this._masterGain && this._masterGain.gain, masterTarget, now, 0.08);
    rampParam(this._weatherGain && this._weatherGain.gain, weatherTarget, now, 0.25);
    rampParam(this._humGain && this._humGain.gain, humTarget, now, 0.25);

    if (this._weatherFilter) {
      try { this._weatherFilter.type = wx.filterType; } catch { /* ignore */ }
      rampParam(this._weatherFilter.frequency, wx.frequency, now, 0.2);
      rampParam(this._weatherFilter.Q, wx.q, now, 0.2);
    }
    if (this._humFilter) {
      rampParam(this._humFilter.frequency, hum.frequency, now, 0.25);
    }
    if (this._localAmbience) {
      if (!this._localMixer && this._masterGain) {
        this._localMixer = new LocalAmbienceMixer(this._ctx, this._masterGain);
      }
      if (this._localMixer) {
        this._localMixer.update(this._localAmbience, { muted: this._muted });
      }
    }
  }

  /**
   * Schedule a single synthesized note onto the master bus.
   * @param {OscillatorType} type
   * @param {number} f0 start frequency (Hz)
   * @param {number} f1 end frequency (Hz)
   * @param {number} dur duration (seconds)
   * @param {number} peak peak gain (0..1)
   * @param {number} [delay=0] start delay (seconds)
   */
  _scheduleNote(type, f0, f1, dur, peak, delay = 0) {
    if (!this._ctx || !this._masterGain) return;
    const now = (Number.isFinite(this._ctx.currentTime) ? this._ctx.currentTime : 0) + delay;
    const osc = this._ctx.createOscillator();
    const env = this._ctx.createGain();

    osc.type = type;
    if (osc.frequency && typeof osc.frequency.setValueAtTime === 'function') {
      osc.frequency.setValueAtTime(f0, now);
      if (f1 !== f0 && typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
      }
    } else if (osc.frequency) {
      osc.frequency.value = f0;
    }

    if (env.gain && typeof env.gain.setValueAtTime === 'function') {
      env.gain.setValueAtTime(0.0001, now);
      if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
        env.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), now + Math.min(0.015, dur * 0.2));
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      } else if (typeof env.gain.linearRampToValueAtTime === 'function') {
        env.gain.linearRampToValueAtTime(peak, now + Math.min(0.015, dur * 0.2));
        env.gain.linearRampToValueAtTime(0, now + dur);
      }
    } else if (env.gain) {
      env.gain.value = peak;
    }

    osc.connect(env);
    env.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  /**
   * Play a synthesized milestone chime.
   * @param {'tech_unlock'|'supply_milestone'|'building_complete'|'goal_complete'} kind
   * @returns {boolean} true if chime oscillators were scheduled
   */
  playChime(kind) {
    if (this._destroyed || this._muted) return false;
    if (!CHIME_SET.has(kind)) return false;
    if (!this._ctx || !this._unlocked || !this._masterGain) return false;
    if (this._ctx.state === 'closed') {
      this._teardownNodes();
      this._ctx = null;
      this._ownsCtx = false;
      this._unlocked = false;
      return false;
    }
    if (this._ctx.state && this._ctx.state !== 'running') {
      if (typeof this._ctx.resume === 'function') {
        try {
          const p = this._ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch { /* ignore */ }
      }
      return false;
    }

    try {
      switch (kind) {
        case 'tech_unlock':
          // Crisp ascending C-major arpeggio (C5 -> E5 -> G5 -> C6)
          this._scheduleNote('triangle', 523.25, 523.25, 0.14, 0.22, 0.00);
          this._scheduleNote('triangle', 659.25, 659.25, 0.14, 0.22, 0.075);
          this._scheduleNote('triangle', 783.99, 783.99, 0.16, 0.24, 0.15);
          this._scheduleNote('sine', 1046.50, 1046.50, 0.32, 0.28, 0.225);
          break;

        case 'supply_milestone':
          // Warm resonant double-chime (G4 -> D5 with gentle overtone)
          this._scheduleNote('sine', 392.00, 392.00, 0.22, 0.24, 0.00);
          this._scheduleNote('triangle', 587.33, 587.33, 0.30, 0.22, 0.11);
          this._scheduleNote('sine', 1174.66, 1174.66, 0.24, 0.09, 0.11);
          break;

        case 'building_complete':
          // Soft wooden / bell tap (quick marimba body + subtle bell ping)
          this._scheduleNote('triangle', 440.00, 392.00, 0.09, 0.22, 0.00);
          this._scheduleNote('sine', 880.00, 880.00, 0.16, 0.12, 0.015);
          break;

        case 'goal_complete':
          // Bright celebratory C-major triad bloom (C5, E5, G5, C6)
          this._scheduleNote('sine', 523.25, 523.25, 0.42, 0.22, 0.00);
          this._scheduleNote('sine', 659.25, 659.25, 0.40, 0.20, 0.04);
          this._scheduleNote('triangle', 783.99, 783.99, 0.42, 0.20, 0.08);
          this._scheduleNote('sine', 1046.50, 1046.50, 0.50, 0.24, 0.14);
          break;

        default:
          return false;
      }
      this._chimesPlayed++;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Set soundscape volume (clamped 0..1).
   * @param {number} v
   * @returns {number} clamped volume
   */
  setVolume(v) {
    const n = Number(v);
    if (Number.isFinite(n)) {
      this._volume = Math.max(0, Math.min(1, n));
      this._applyTargets();
    }
    return this._volume;
  }

  /**
   * Mute or unmute the soundscape.
   * @param {boolean} b
   * @returns {boolean} current mute state
   */
  setMuted(b) {
    this._muted = Boolean(b);
    this._applyTargets();
    return this._muted;
  }

  /**
   * Return an immutable snapshot of current soundscape state.
   */
  getState() {
    return {
      unlocked: this._unlocked,
      destroyed: this._destroyed,
      muted: this._muted,
      volume: this._volume,
      weather: { ...this._weather },
      timeOfDay: { ...this._timeOfDay },
      zoom: this._zoom,
      activeCars: this._activeCars,
      targets: { ...this._targets },
      localAmbience: this._localAmbience,
      chimesPlayed: this._chimesPlayed,
    };
  }

  /** Stop all procedural sources, disconnect nodes, and release resources. */
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._unlocked = false;

    this._unbindResumeListeners();
    this._teardownNodes();

    if (this._ctx && this._ownsCtx && typeof this._ctx.close === 'function') {
      try {
        const p = this._ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    }
    this._ctx = null;
    this._ownsCtx = false;
  }

  _teardownNodes() {
    const stopNode = (n) => {
      if (n && typeof n.stop === 'function') {
        try { n.stop(); } catch { /* ignore */ }
      }
    };
    const disconnectNode = (n) => {
      if (n && typeof n.disconnect === 'function') {
        try { n.disconnect(); } catch { /* ignore */ }
      }
    };

    if (this._localMixer) {
      this._localMixer.destroy();
      this._localMixer = null;
    }

    stopNode(this._weatherSrc);
    stopNode(this._humOsc);

    disconnectNode(this._weatherSrc);
    disconnectNode(this._weatherFilter);
    disconnectNode(this._weatherGain);
    disconnectNode(this._humOsc);
    disconnectNode(this._humFilter);
    disconnectNode(this._humGain);
    disconnectNode(this._masterGain);

    this._weatherSrc = null;
    this._weatherFilter = null;
    this._weatherGain = null;
    this._humOsc = null;
    this._humFilter = null;
    this._humGain = null;
    this._masterGain = null;
  }
}

/**
 * Factory helper for CitySoundscape.
 * @param {ConstructorParameters<typeof CitySoundscape>[0]} [opts]
 * @returns {CitySoundscape}
 */
export function createCitySoundscape(opts = {}) {
  return new CitySoundscape(opts);
}
