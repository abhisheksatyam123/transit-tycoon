/**
 * Zoom-Aware Viewport Ambience Sampler & Procedural Web Audio Mixer.
 *
 * Pure synthesis — zero external audio files, zero DOM or renderer imports,
 * and safe headless no-op when Web Audio API is unavailable.
 */

import { computeSpatial } from './spatial.js';
import { MODEL_BY_ID } from '../config/transport/vehicles.js';
import { CITY_BUILDING_BY_ID } from '../config/city/cityBuildings.js';

const CROSSFADE_TC = 0.22;

const HEAVY_INDUSTRY_RE = /steel|mill|refinery|factory|mine|coal|iron|power|plant|sawmill|foundry|smelter|chemical|oil|cement|quarry|reactor|turbine|substation/i;
const LIGHT_INDUSTRY_RE = /farm|forest|orchard|plantation|ranch|lumber_camp/i;
const AVIATION_STATION_RE = /airport|heliport|vertiport|airfield|helipad/i;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Smoothly ramp an AudioParam with fallback for minimal mocks. */
function rampParam(param, target, now, tc = CROSSFADE_TC) {
  if (!param) return;
  const safe = Number.isFinite(target) ? target : 0;
  try {
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(safe, now, tc);
    } else if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(safe, now + tc);
    } else {
      param.value = safe;
    }
  } catch {
    try { param.value = safe; } catch { /* ignore */ }
  }
}

/** Compute night/twilight bustle scaling (0.55x at night). */
function bustleTimeScale(timeOfDay) {
  if (!timeOfDay || typeof timeOfDay !== 'object') return 1.0;
  const phase = typeof timeOfDay.phase === 'string' ? timeOfDay.phase.toLowerCase() : '';
  if (phase === 'night') return 0.55;
  if (phase === 'dawn' || phase === 'dusk') return 0.8;
  if (Number.isFinite(Number(timeOfDay.hour))) {
    const h = ((Number(timeOfDay.hour) % 24) + 24) % 24;
    if (h < 5 || h >= 22) return 0.55;
    if (h < 7 || h >= 19) return 0.8;
  }
  return 1.0;
}

/** Resolve train traction bucket: 'steam' | 'diesel' | 'electric' | 'maglev'. */
function resolveTrainTraction(v, model) {
  const traction = String(v.traction || model?.traction || '').toLowerCase();
  const label = `${model?.name || ''} ${v.modelId || ''} ${v.name || ''}`;
  if (traction === 'maglev' || model?.railType === 3 || v.railType === 3 || /maglev/i.test(label)) {
    return 'maglev';
  }
  if (traction === 'electric' || traction === 'monorail' || /electric|volt|spark|shinkansen|emu/i.test(label)) {
    return 'electric';
  }
  if (traction === 'steam' || /steam|puffer|comet|choo/i.test(label)) {
    return 'steam';
  }
  return 'diesel';
}

/** Resolve entity world/tile position without treating footprint `h` as elevation. */
function entityCoords(ent, isFootprint = false) {
  if (typeof ent.wx === 'number' && typeof ent.wy === 'number') {
    return { wx: ent.wx, wy: ent.wy };
  }
  if (typeof ent.x === 'number' && typeof ent.y === 'number') {
    if (isFootprint) {
      const cx = ent.x + ((Number(ent.w) || 1) - 1) * 0.5;
      const cy = ent.y + ((Number(ent.h) || 1) - 1) * 0.5;
      return { x: cx, y: cy, h: 0 };
    }
    return { x: ent.x, y: ent.y, h: typeof ent.elev === 'number' ? ent.elev : 0 };
  }
  return null;
}

/** Helper accumulator for weighted energy + stereo pan centroid. */
function makeAccum() {
  return { w: 0, panSum: 0, speedSum: 0, maxSpeed: 0 };
}

function addSample(acc, weight, pan, speed = 0) {
  if (weight <= 0) return;
  acc.w += weight;
  acc.panSum += weight * pan;
  if (speed > 0) {
    acc.speedSum += weight * speed;
    if (speed > acc.maxSpeed) acc.maxSpeed = speed;
  }
}

function finalizeChannel(acc, gainScale = 1, panScale = 1, includeSpeed = false) {
  const energy = acc.w <= 0 ? 0 : clamp(1 - Math.exp(-acc.w * gainScale), 0, 1);
  const pan = acc.w > 0 ? clamp((acc.panSum / acc.w) * panScale, -0.85, 0.85) : 0;
  if (includeSpeed) {
    const speed = acc.w > 0 ? acc.speedSum / acc.w : 0;
    return { energy, pan, speed };
  }
  return { energy, pan };
}

/**
 * Pure viewport ambience sampler.
 * Scans ONLY entities audible in the current viewport via `computeSpatial` and returns
 * per-category localized energy, stereo pan centroid, and zoom presence scaling.
 *
 * @param {any} state Simulation state snapshot (read-only)
 * @param {{ x: number, y: number, zoom: number, viewW: number, viewH: number }} cam
 * @param {{ hour?: number, phase?: string } | null} [timeOfDay]
 */
export function sampleViewportAmbience(state, cam, timeOfDay = null) {
  const z = cam && Number.isFinite(Number(cam.zoom)) && Number(cam.zoom) > 0 ? Number(cam.zoom) : 1;
  // Zoomed out (< 0.9): calm 0.25x overview mix with narrowed pan;
  // Zoomed in (>= 1.2): full 1.0x localized presence and full stereo spread.
  const zoomBlend = clamp((z - 0.9) / 0.3, 0, 1);
  const presence = lerp(0.25, 1.0, zoomBlend);
  const panScale = lerp(0.45, 1.0, zoomBlend);

  const trainsAcc = {
    steam: makeAccum(),
    diesel: makeAccum(),
    electric: makeAccum(),
    maglev: makeAccum(),
  };
  const industryAcc = makeAccum();
  const townAcc = makeAccum();
  const roadAcc = makeAccum();
  const aviationAcc = makeAccum();

  if (!state || typeof state !== 'object' || !cam) {
    return {
      zoom: z,
      presence,
      panScale,
      trains: {
        steam: { energy: 0, pan: 0, speed: 0 },
        diesel: { energy: 0, pan: 0, speed: 0 },
        electric: { energy: 0, pan: 0, speed: 0 },
        maglev: { energy: 0, pan: 0, speed: 0 },
      },
      industry: { energy: 0, pan: 0 },
      town: { energy: 0, pan: 0 },
      road: { energy: 0, pan: 0 },
      aviation: { energy: 0, pan: 0 },
      countryside: { energy: 0, pan: 0 },
    };
  }

  const todScale = bustleTimeScale(timeOfDay);

  // 1. Vehicles: trains (by traction), road traffic, aircraft/eVTOLs
  const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v || v.inDepot || v.crashed || v.state === 'depot' || v.state === 'stopped') continue;
    const pos = entityCoords(v, false);
    if (!pos) continue;
    const sp = computeSpatial(pos, cam);
    if (!sp.audible) continue;

    const model = v.model || (v.modelId ? MODEL_BY_ID[v.modelId] : null);
    const kind = v.kind || (model?.kind === 'engine' ? 'train' : model?.kind) || 'road';

    if (kind === 'train' || kind === 'engine') {
      const traction = resolveTrainTraction(v, model);
      const rawSpeed = Number(v.speed);
      const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 0.1;
      // Normalize whether speed is tiles/tick (~0.05..0.35) or km/h (~40..400)
      const speedNorm = speed > 2 ? clamp(speed / 180, 0.2, 1.8) : clamp(speed / 0.18, 0.2, 1.8);
      addSample(trainsAcc[traction], sp.gain * (0.65 + 0.55 * speedNorm), sp.pan, speedNorm);
    } else if (kind === 'aircraft' || model?.shape === 'evtol' || model?.shape === 'drone') {
      addSample(aviationAcc, sp.gain * 0.9, sp.pan);
    } else if (kind === 'road' || kind === 'bus' || kind === 'truck' || kind === 'tram') {
      addSample(roadAcc, sp.gain * 0.5, sp.pan);
    }
  }

  // 1b. Active rail construction tracklayers (read-only)
  const tracklayers = Array.isArray(state.construction?.tracklayers) ? state.construction.tracklayers : [];
  for (let i = 0; i < tracklayers.length; i++) {
    const u = tracklayers[i];
    if (!u || u.status === 'idle') continue;
    const pos = entityCoords(u, false);
    if (!pos) continue;
    const sp = computeSpatial(pos, cam);
    if (!sp.audible) continue;

    const kind = String(u.vehicleType || u.type || '').toLowerCase();
    if (kind === 'catenary_car') {
      addSample(trainsAcc.electric, sp.gain * 0.75, sp.pan, 0.5);
    } else if (kind === 'tracklayer_edk') {
      addSample(trainsAcc.diesel, sp.gain * 0.7, sp.pan, 0.45);
      addSample(industryAcc, sp.gain * 0.55, sp.pan);
    } else {
      addSample(trainsAcc.diesel, sp.gain * 0.55, sp.pan, 0.4);
      addSample(industryAcc, sp.gain * 0.4, sp.pan);
    }
  }

  // 2. Industries (heavy industry & power vs lighter rural farms/forests)
  const industries = Array.isArray(state.industries) ? state.industries : [];
  for (let i = 0; i < industries.length; i++) {
    const ind = industries[i];
    if (!ind || ind.closingDown) continue;
    const pos = entityCoords(ind, true);
    if (!pos) continue;
    const sp = computeSpatial(pos, cam);
    if (!sp.audible) continue;

    const tag = `${ind.typeId || ''} ${ind.type || ''} ${ind.name || ''}`;
    let weight = 0.75;
    if (HEAVY_INDUSTRY_RE.test(tag)) weight = 1.15;
    else if (LIGHT_INDUSTRY_RE.test(tag)) weight = 0.18;
    addSample(industryAcc, sp.gain * weight, sp.pan);
  }

  // 3. City buildings (industrial/power -> industry; residential/commercial/civic -> town bustle)
  const cityBuildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  for (let i = 0; i < cityBuildings.length; i++) {
    const b = cityBuildings[i];
    if (!b) continue;
    const pos = entityCoords(b, true);
    if (!pos) continue;
    const sp = computeSpatial(pos, cam);
    if (!sp.audible) continue;

    const def = CITY_BUILDING_BY_ID[b.buildingId || b.typeId || b.id];
    const cat = String(b.category || def?.category || '').toLowerCase();
    const label = `${b.buildingId || ''} ${b.typeId || ''} ${b.id || ''} ${def?.name || ''}`;

    if (cat === 'industrial' || cat === 'utilities' || cat === 'power' || HEAVY_INDUSTRY_RE.test(label)) {
      addSample(industryAcc, sp.gain * 0.75, sp.pan);
    } else if (
      cat === 'residential' ||
      cat === 'commercial' ||
      cat === 'office' ||
      cat === 'civic' ||
      cat === 'services' ||
      cat === 'culture' ||
      cat === 'hospitality'
    ) {
      addSample(townAcc, sp.gain * 0.28 * todScale, sp.pan);
    }
  }

  // 4. Towns (population-weighted bustle, 0.55x at night)
  const towns = Array.isArray(state.towns) ? state.towns : [];
  for (let i = 0; i < towns.length; i++) {
    const t = towns[i];
    if (!t) continue;
    const pos = entityCoords(t, false);
    if (!pos) continue;
    const sp = computeSpatial(pos, cam);
    if (!sp.audible) continue;

    const pop = Math.max(0, Number(t.population ?? t.pop ?? 200) || 0);
    const popWeight = clamp(Math.sqrt(pop / 800), 0.25, 1.5);
    addSample(townAcc, sp.gain * popWeight * todScale, sp.pan);
  }

  // 5. Active stations (airports/vertiports -> aviation; transit stations -> town bustle)
  const stations = Array.isArray(state.stations) ? state.stations : [];
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    if (!st) continue;
    const pos = entityCoords(st, true);
    if (!pos) continue;
    const sp = computeSpatial(pos, cam);
    if (!sp.audible) continue;

    const stTag = `${st.kind || ''} ${st.type || ''} ${st.name || ''}`;
    if (AVIATION_STATION_RE.test(stTag)) {
      addSample(aviationAcc, sp.gain * 0.7, sp.pan);
    } else {
      addSample(townAcc, sp.gain * 0.45 * todScale, sp.pan);
    }
  }

  const trains = {
    steam: finalizeChannel(trainsAcc.steam, 1.15, panScale, true),
    diesel: finalizeChannel(trainsAcc.diesel, 1.1, panScale, true),
    electric: finalizeChannel(trainsAcc.electric, 1.15, panScale, true),
    maglev: finalizeChannel(trainsAcc.maglev, 1.15, panScale, true),
  };
  const industry = finalizeChannel(industryAcc, 1.0, panScale, false);
  const town = finalizeChannel(townAcc, 0.9, panScale, false);
  const road = finalizeChannel(roadAcc, 0.95, panScale, false);
  const aviation = finalizeChannel(aviationAcc, 1.05, panScale, false);

  // 6. Peaceful countryside: inverse of urban/industrial/transit energy when zoomed in (>= 1.0)
  const totalActivity = clamp(
    industry.energy +
      town.energy +
      road.energy +
      aviation.energy +
      trains.steam.energy +
      trains.diesel.energy +
      trains.electric.energy +
      trains.maglev.energy,
    0,
    1,
  );
  const countrysideZoom = z >= 1.0 ? clamp((z - 0.9) / 0.6, 0.16, 1) : 0;
  const countrysideEnergy = clamp((1 - totalActivity * 1.15) * countrysideZoom, 0, 1);

  return {
    zoom: z,
    presence,
    panScale,
    trains,
    industry,
    town,
    road,
    aviation,
    countryside: { energy: countrysideEnergy, pan: 0 },
  };
}

/** Bed max gain ceilings (kept balanced beneath SFX). */
const BED_CEILINGS = Object.freeze({
  steam: 0.14,
  diesel: 0.13,
  electric: 0.10,
  maglev: 0.09,
  industry: 0.15,
  town: 0.12,
  road: 0.10,
  aviation: 0.11,
  countryside: 0.09,
});

/**
 * Procedural Web Audio local ambience bed mixer.
 * Routes each bed through a dedicated `GainNode` and `StereoPannerNode` (when supported)
 * into the parent destination node, crossfading smoothly with `setTargetAtTime(..., 0.22)`.
 */
export class LocalAmbienceMixer {
  /**
   * @param {AudioContext|null} ctx
   * @param {AudioNode|null} dest
   */
  constructor(ctx, dest) {
    this._ctx = ctx || null;
    this._dest = dest || null;
    this._destroyed = false;
    this._active = false;
    /** @type {Record<string, any>} */
    this._beds = {};
    /** @type {AudioNode[]} */
    this._nodes = [];
    /** @type {any[]} */
    this._sources = [];
    this._lastTargets = {};

    if (this._ctx && this._dest) {
      this._build(this._ctx, this._dest);
    }
  }

  _createNoiseBuffer(ctx) {
    const sampleRate = clamp(Number(ctx.sampleRate) || 44100, 8000, 192000);
    const len = Math.max(128, Math.floor(sampleRate * 2));
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let seed = 0x51a7f3c9;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      b0 = 0.985 * b0 + white * 0.06;
      b1 = 0.95 * b1 + white * 0.13;
      data[i] = clamp(b0 + b1 + white * 0.14, -1, 1);
    }
    return buf;
  }

  _makeBedBus(ctx, dest) {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    this._nodes.push(gain);

    let panner = null;
    if (typeof ctx.createStereoPanner === 'function') {
      try {
        panner = ctx.createStereoPanner();
        if (panner.pan) panner.pan.value = 0;
        gain.connect(panner);
        panner.connect(dest);
        this._nodes.push(panner);
      } catch {
        panner = null;
        gain.connect(dest);
      }
    } else {
      gain.connect(dest);
    }
    return { gain, panner };
  }

  _addNoiseBed(name, ctx, dest, noiseBuf, filterType, freq, q, now) {
    const bus = this._makeBedBus(ctx, dest);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    if (filter.frequency) filter.frequency.value = freq;
    if (filter.Q) filter.Q.value = q;

    src.connect(filter);
    filter.connect(bus.gain);
    src.start(now);

    this._sources.push(src);
    this._nodes.push(src, filter);
    this._beds[name] = { ...bus, filter, baseFreq: freq };
  }

  _addOscBed(name, ctx, dest, wave, freq, filterType, cutoff, q, now) {
    const bus = this._makeBedBus(ctx, dest);
    const osc = ctx.createOscillator();
    osc.type = wave;
    if (osc.frequency) osc.frequency.value = freq;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    if (filter.frequency) filter.frequency.value = cutoff;
    if (filter.Q) filter.Q.value = q;

    osc.connect(filter);
    filter.connect(bus.gain);
    osc.start(now);

    this._sources.push(osc);
    this._nodes.push(osc, filter);
    this._beds[name] = { ...bus, osc, filter, baseFreq: freq };
  }

  _build(ctx, dest) {
    try {
      const now = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
      const noiseBuf = this._createNoiseBuffer(ctx);

      this._addNoiseBed('steam', ctx, dest, noiseBuf, 'bandpass', 520, 1.3, now);
      this._addOscBed('diesel', ctx, dest, 'sawtooth', 54, 'lowpass', 145, 0.8, now);
      this._addOscBed('electric', ctx, dest, 'triangle', 220, 'bandpass', 420, 1.2, now);
      this._addOscBed('maglev', ctx, dest, 'sine', 360, 'bandpass', 720, 1.4, now);
      this._addOscBed('industry', ctx, dest, 'sawtooth', 64, 'lowpass', 190, 0.9, now);
      this._addNoiseBed('town', ctx, dest, noiseBuf, 'bandpass', 650, 0.7, now);
      this._addNoiseBed('road', ctx, dest, noiseBuf, 'bandpass', 320, 0.9, now);
      this._addNoiseBed('aviation', ctx, dest, noiseBuf, 'bandpass', 950, 1.1, now);
      this._addNoiseBed('countryside', ctx, dest, noiseBuf, 'bandpass', 1150, 0.65, now);

      this._active = true;
    } catch {
      this.destroy();
    }
  }

  /**
   * Apply a `sampleViewportAmbience(...)` snapshot to all procedural beds.
   * @param {ReturnType<typeof sampleViewportAmbience>} sample
   * @param {{ muted?: boolean }} [opts]
   */
  update(sample, opts = {}) {
    if (this._destroyed || !this._active || !this._ctx || !sample) return;
    const muted = Boolean(opts.muted);
    const now = Number.isFinite(this._ctx.currentTime) ? this._ctx.currentTime : 0;
    const presence = Number.isFinite(sample.presence) ? sample.presence : 1;

    const map = {
      steam: sample.trains?.steam,
      diesel: sample.trains?.diesel,
      electric: sample.trains?.electric,
      maglev: sample.trains?.maglev,
      industry: sample.industry,
      town: sample.town,
      road: sample.road,
      aviation: sample.aviation,
      countryside: sample.countryside,
    };

    const targets = {};
    for (const key of Object.keys(BED_CEILINGS)) {
      const bed = this._beds[key];
      const ch = map[key] || { energy: 0, pan: 0, speed: 0 };
      const ceiling = BED_CEILINGS[key];
      const gTarget = muted ? 0 : clamp((ch.energy || 0) * presence * ceiling, 0, ceiling);
      const pTarget = clamp(ch.pan || 0, -0.85, 0.85);
      targets[key] = { gain: gTarget, pan: pTarget };

      if (!bed) continue;
      rampParam(bed.gain && bed.gain.gain, gTarget, now, CROSSFADE_TC);
      if (bed.panner && bed.panner.pan) {
        rampParam(bed.panner.pan, pTarget, now, CROSSFADE_TC);
      }
      // Subtle pitch modulation for electric / maglev trains based on dominant speed
      if (bed.osc && (key === 'electric' || key === 'maglev') && Number.isFinite(ch.speed)) {
        const pitchScale = 0.85 + clamp(ch.speed, 0, 1.8) * 0.35;
        rampParam(bed.osc.frequency, bed.baseFreq * pitchScale, now, CROSSFADE_TC);
      }
    }
    this._lastTargets = targets;
  }

  /** Return an immutable snapshot of mixer targets. */
  getState() {
    return {
      active: this._active,
      destroyed: this._destroyed,
      targets: { ...this._lastTargets },
    };
  }

  /** Stop all bed sources, disconnect nodes, and release resources. */
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._active = false;
    for (const s of this._sources) {
      if (s && typeof s.stop === 'function') {
        try { s.stop(); } catch { /* ignore */ }
      }
    }
    for (const n of this._nodes) {
      if (n && typeof n.disconnect === 'function') {
        try { n.disconnect(); } catch { /* ignore */ }
      }
    }
    this._sources = [];
    this._nodes = [];
    this._beds = {};
    this._ctx = null;
    this._dest = null;
  }
}
