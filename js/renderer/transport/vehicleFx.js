/**
 * Vehicle effects and sounds (render-only; never changes the simulation).
 * Pure code-generated procedural Canvas particles & Web Audio synthesis:
 *  - Steam locomotives: speed-coupled white steam chuffs + two-tone steam whistle & chuff departure
 *  - Diesel locomotives: throttle-coupled dark exhaust + diesel rev & air-horn departure
 *  - Electric locomotives: cyan-white pantograph arc sparks under catenary + inverter whine & arc crackle
 *  - Maglev trains: cyan-violet electromagnetic guideway pulse trail + glide shimmer
 *  - Braking trains: warm amber wheel/flange sparks + pneumatic air-brake hiss
 *  - Moving trains: rhythmic rail-joint clack when crossing tile joints at speed
 *  - Road buses/trucks (faint exhaust on ICE vehicles; zero tailpipe exhaust on EVs), ships (wake), broken-down and crashed vehicles (black smoke & explosion burst).
 * Only segments already on screen reach here (renderer culls first), and no smoke is drawn in tunnels
 * or depots. Particle emission is capped per frame.
 * Preference 'tt.fx' (localStorage, default on) = "Vehicle effects" in Settings > Interface.
 */
import { MODEL_BY_ID } from '../../config/transport/vehicles.js';
import { playVehicle, trainDepartureSound } from '../../audio/sfx.js';
import {
  KIND_SMOKE,
  KIND_DARK,
  KIND_SPARK,
  KIND_WAKE,
  KIND_EXHAUST,
  KIND_BRAKE_SPARK,
  KIND_MAGLEV_GLOW,
  KIND_EXPLOSION,
  KIND_SLIPSTREAM,
} from '../effects/particles.js';
import { HALF_W, HALF_H } from '../core/iso.js';
import { angleFromBit } from '../net/pose.js';
import { classifyTrainTraction } from './trainAnim.js';

const FX_KEY = 'tt.fx';
/** @type {boolean} */
let fxOn = readFx();
/** @type {boolean} synced from UI accessibility prefs (avoids renderer -> ui import) */
let reduceMotion = false;
/** @type {number} most recent render frame observed by VehicleFx.begin */
let lastFxFrame = 0;

/** @returns {boolean} */
function readFx() {
  try { return localStorage.getItem(FX_KEY) !== '0'; } catch { return true; }
}
/** @returns {boolean} whether vehicle particles are drawn */
export function isFxOn() { return fxOn; }
/** @param {boolean} v */
export function setReduceMotion(v) { reduceMotion = !!v; }
/** @returns {boolean} */
export function isReduceMotion() { return reduceMotion; }
/** @returns {number} most recent render frame counter */
export function getLastFxFrame() { return lastFxFrame; }
export function setFxOn(v) {
  fxOn = !!v;
  try { localStorage.setItem(FX_KEY, fxOn ? '1' : '0'); } catch { /* ignore */ }
}

/** True when a road vehicle model is zero-tailpipe-emission electric (EV / robo pod / hydrogen). */
function isZeroEmissionRoadModel(model) {
  if (!model) return false;
  if (model.electric || model.traction === 'electric') return true;
  const id = String(model.id || '');
  const name = String(model.name || '');
  return /_ev\b|ev_|robo_pod|robo_hauler|hydrogen/i.test(id) || /\belectric\b/i.test(name);
}

/** max particle emissions per frame from vehicles (keeps frame time flat on busy maps) */
const EMIT_BUDGET = 60;

export class VehicleFx {
  constructor() {
    /** @type {Map<number, {state:string, frame:number, speed:number, tileKey:number}>} last seen state per vehicle id */
    this.seen = new Map();
    this.budget = EMIT_BUDGET;
    /** vehicle.smoke_amount (0 none, 1 half, 2 normal); set once per frame by the renderer. */
    this.smokeAmount = 2;
    this.tiles = null;
    this.W = 0;
    this.frame = 0;
  }

  /**
   * Call once per frame before the segment loop.
   * @param {any[]} tiles
   * @param {number} W
   * @param {number} frame
   */
  begin(tiles, W, frame) {
    this.tiles = tiles; this.W = W; this.frame = frame;
    lastFxFrame = frame;
    this.budget = EMIT_BUDGET;
    if ((frame & 255) === 0) { // prune vehicles not seen for a while
      for (const [id, r] of this.seen) if (r.frame < frame - 300) this.seen.delete(id);
    }
  }

  /**
   * Effects and traction-aware sounds for one on-screen segment.
   * @param {import('../effects/particles.js').Smoke} smoke
   * @param {any} s segment (part, _run, _info, x, y)
   * @param {number} px screen-space tile centre x (world)
   * @param {number} py
   * @param {boolean} smokeOn emission tick (every 8th frame)
   */
  segment(smoke, s, px, py, smokeOn) {
    const v = s._info;
    if (!v) return;
    const model = MODEL_BY_ID[v.modelId];
    const tileKey = (Math.round(s.y) | 0) * (this.W || 1) + (Math.round(s.x) | 0);
    const tile = this.tiles && tileKey >= 0 && tileKey < this.tiles.length ? this.tiles[tileKey] : null;
    const tileH = tile ? (Number(tile.height) || 0) : 0;
    const speed = Number(v.speed) || 0;
    const rec = this.seen.get(v.id);
    const fresh = !rec || rec.frame !== this.frame; // first segment of this vehicle this frame
    let accelerating = false;
    let braking = false;
    let uphill = false;
    let justCrashed = false;
    let chuffBeat = false;
    const prevPhase = rec && Number.isFinite(rec.chuffPhase) ? rec.chuffPhase : 0;
    let nextPhase = prevPhase;

    if (fresh) {
      if (v.kind === 'train' && v.state === 'running') {
        const step = Math.max(0.06, speed * 2.4);
        nextPhase = prevPhase + step;
        chuffBeat = !rec || Math.floor(nextPhase) > Math.floor(prevPhase);
      }
      if (rec && this.frame - rec.frame < 16) {
        if (rec.state !== 'crashed' && v.state === 'crashed') {
          justCrashed = true;
        } else if ((rec.state === 'loading' || rec.state === 'stopped') && v.state === 'running') {
          playVehicle(v.kind === 'train' ? trainDepartureSound(model, v) : 'depart_road', { wx: px, wy: py });
        } else if (v.kind === 'train' && v.state === 'running') {
          const dv = speed - (rec.speed || 0);
          accelerating = dv > 0.008;
          braking = dv < -0.015 && (rec.speed || 0) > 0.04;
          uphill = tileKey !== rec.tileKey && tileH > (rec.tileH || 0);
          if (braking) {
            playVehicle('rail_brake', { wx: px, wy: py });
          } else if (tileKey !== rec.tileKey && speed > 0.08 && !(model && model.railType === 3)) {
            // Rhythmic rail-joint clack on steel rails when crossing a tile joint at speed
            playVehicle('rail_clack', { wx: px, wy: py });
          }
        }
      }
      this.seen.set(v.id, { state: v.state, frame: this.frame, speed, tileKey, tileH, chuffPhase: nextPhase });
    }

    if (!fxOn || this.budget <= 0 || this.smokeAmount === 0 || reduceMotion) return;

    if (justCrashed) {
      const ey = py - (s.part === 'loco' ? 10 : 5);
      for (let i = 0; i < 6 && this.budget > 0; i++) {
        this.emit(smoke, px, ey, 2.4, KIND_EXPLOSION, 0.75);
      }
    }

    // Immediate braking wheel sparks (not delayed to every 8th frame)
    if (braking && s.part === 'loco' && !(model && model.railType === 3)) {
      this.emit(smoke, px, py - 2, 1.1, KIND_BRAKE_SPARK, 0.32);
      this.emit(smoke, px, py - 2, 0.9, KIND_BRAKE_SPARK, 0.28);
    }

    // Rhythmic startup chuff-chuff-chuff puffs for steam locomotives (driven by speed-scaled phase accumulator)
    if (s.part === 'loco' && s._run && !smokeOn && chuffBeat && speed > 0 && speed < 0.09) {
      const steamOnly = classifyTrainTraction(v, model).traction === 'steam';
      if (steamOnly && (this.smokeAmount >= 2 || smoke.rnd() < 0.5)) {
        this.emit(smoke, px, py - 14, accelerating ? 2.9 : 2.3, KIND_SMOKE, accelerating ? 2.1 : 1.7);
      }
    }

    if (!smokeOn) return;
    const moving = s._run && speed > 0;
    // smoke_amount 1 = half the emission chance (r doubled before the thresholds below); 2 = normal
    const r = this.smokeAmount === 1 ? smoke.rnd() * 2 : smoke.rnd();

    if (v.state === 'broken' || v.state === 'crashed') { // breakdown or crash wreck: black smoke
      if (r < 0.7) this.emit(smoke, px, py - (s.part === 'loco' ? 14 : 8), 3, KIND_DARK, 2.2);
      return;
    }

    if (s.part === 'loco') {
      const { traction, isHighSpeed, isMaglev } = classifyTrainTraction(v, model);
      const steam = traction === 'steam';
      if (steam) {
        if (s._run) {
          // Startup: rhythmic chuff beats; Cruise (speed >= 0.09): continuous billowing plumes
          if (speed >= 0.09 || chuffBeat || accelerating || r < 0.65) {
            const puffSize = accelerating ? 2.9 : (speed >= 0.09 ? 2.3 : (moving ? 2.1 : 1.5));
            this.emit(smoke, px, py - 14, puffSize, KIND_SMOKE, accelerating ? 2.1 : 1.8);
          }
        }
      } else if (isMaglev) {
        if (moving && r < 0.75) this.emit(smoke, px, py - 1, 2.4, KIND_MAGLEV_GLOW, 0.45);
      } else if (traction === 'electric') {
        const sparkChance = accelerating ? 0.55 : 0.35;
        if (moving && r < sparkChance && this.elecAt(s)) {
          this.emit(smoke, px, py - 16, 1.3, KIND_SPARK, 0.35);
          if (r < 0.12) playVehicle('electric_arc', { wx: px, wy: py });
        }
      } else {
        // Diesel: thicken dark exhaust puffs during acceleration or uphill climb
        const heavyLoad = accelerating || uphill;
        const chance = heavyLoad ? 0.80 : 0.5;
        if (moving && r < chance) {
          this.emit(smoke, px, py - 14, heavyLoad ? 2.4 : 1.5, KIND_DARK, heavyLoad ? 1.85 : 1.4);
          if (accelerating && uphill && this.budget > 0) {
            this.emit(smoke, px, py - 15, 2.1, KIND_DARK, 1.6);
          }
        }
      }

      // Aerodynamic slipstream wake streaks behind HST / Maglev locomotives at high speed
      if (moving && isHighSpeed && speed > 0.12 && this.budget > 0 && r < 0.75) {
        const ang = s.ang !== undefined ? s.ang : angleFromBit(s.dir || 2);
        const fx = Math.cos(ang);
        const fy = Math.sin(ang);
        const isoX = (fx - fy) * HALF_W;
        const isoY = (fx + fy) * HALF_H;
        const isoLen = Math.hypot(isoX, isoY) || 1;
        const ux = isoX / isoLen;
        const uy = isoY / isoLen;
        this.emit(smoke, px - ux * 6, py - 4 - uy * 6, 1.6, KIND_SLIPSTREAM, 0.28, -ux * 28, -uy * 28);
      }
    } else if (s.part === 'bus' || s.part === 'truck') {
      if (!isZeroEmissionRoadModel(model) && moving && r < 0.25) {
        this.emit(smoke, px, py - 3, 1.2, KIND_EXHAUST, 1.2);
      }
    } else if (s.part === 'ship') {
      if (moving && r < 0.6) {
        const ang = s.ang !== undefined ? s.ang : angleFromBit(s.dir || 2);
        const fx = Math.cos(ang);
        const fy = Math.sin(ang);
        const isoX = (fx - fy) * HALF_W;
        const isoY = (fx + fy) * HALF_H;
        const isoLen = Math.hypot(isoX, isoY) || 1;
        this.emit(smoke, px, py, 2.2, KIND_WAKE, 1.0, isoX / isoLen, isoY / isoLen);
      }
    }
  }

  /** @returns {boolean} the segment's tile is electrified (catenary above) */
  elecAt(s) {
    const t = this.tiles && this.tiles[Math.round(s.y) * this.W + Math.round(s.x)];
    return !!(t && t.elec);
  }

  /**
   * @returns {boolean} true when the particle was added
   */
  emit(smoke, x, y, size, kind, life, vx, vy) {
    if (!smoke.add(x, y, size, kind, life, vx, vy)) return false;
    this.budget--;
    return true;
  }
}
