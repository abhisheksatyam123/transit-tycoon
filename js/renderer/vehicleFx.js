/**
 * Vehicle effects and sounds (render-only; never changes the simulation).
 * Pure code-generated procedural Canvas particles & Web Audio synthesis:
 *  - Steam locomotives: speed-coupled white steam chuffs + two-tone steam whistle & chuff departure
 *  - Diesel locomotives: throttle-coupled dark exhaust + diesel rev & air-horn departure
 *  - Electric locomotives: cyan-white pantograph arc sparks under catenary + inverter whine & arc crackle
 *  - Maglev trains: cyan-violet electromagnetic guideway pulse trail + glide shimmer
 *  - Braking trains: warm amber wheel/flange sparks + pneumatic air-brake hiss
 *  - Moving trains: rhythmic rail-joint clack when crossing tile joints at speed
 *  - Road buses/trucks (faint exhaust), ships (wake), broken-down and crashed vehicles (black smoke & explosion burst).
 * Only segments already on screen reach here (renderer culls first), and no smoke is drawn in tunnels
 * or depots. Particle emission is capped per frame.
 * Preference 'tt.fx' (localStorage, default on) = "Vehicle effects" in Settings > Interface.
 */
import { MODEL_BY_ID } from '../config/vehicles.js';
import { playVehicle, trainDepartureSound } from '../audio/sfx.js';
import {
  KIND_SMOKE,
  KIND_DARK,
  KIND_SPARK,
  KIND_WAKE,
  KIND_EXHAUST,
  KIND_BRAKE_SPARK,
  KIND_MAGLEV_GLOW,
  KIND_EXPLOSION,
} from './particles.js';

const FX_KEY = 'tt.fx';
/** @type {boolean} */
let fxOn = readFx();
/** @type {boolean} synced from UI accessibility prefs (avoids renderer -> ui import) */
let reduceMotion = false;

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
export function setFxOn(v) {
  fxOn = !!v;
  try { localStorage.setItem(FX_KEY, fxOn ? '1' : '0'); } catch { /* ignore */ }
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
    this.budget = EMIT_BUDGET;
    if ((frame & 255) === 0) { // prune vehicles not seen for a while
      for (const [id, r] of this.seen) if (r.frame < frame - 300) this.seen.delete(id);
    }
  }

  /**
   * Effects and traction-aware sounds for one on-screen segment.
   * @param {import('./particles.js').Smoke} smoke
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
    const speed = Number(v.speed) || 0;
    const rec = this.seen.get(v.id);
    const fresh = !rec || rec.frame !== this.frame; // first segment of this vehicle this frame
    let accelerating = false;
    let braking = false;
    let justCrashed = false;

    if (fresh) {
      if (rec && this.frame - rec.frame < 16) {
        if (rec.state !== 'crashed' && v.state === 'crashed') {
          justCrashed = true;
        } else if ((rec.state === 'loading' || rec.state === 'stopped') && v.state === 'running') {
          playVehicle(v.kind === 'train' ? trainDepartureSound(model) : 'depart_road');
        } else if (v.kind === 'train' && v.state === 'running') {
          const dv = speed - (rec.speed || 0);
          accelerating = dv > 0.008;
          braking = dv < -0.015 && (rec.speed || 0) > 0.04;
          if (braking) {
            playVehicle('rail_brake');
          } else if (tileKey !== rec.tileKey && speed > 0.08 && !(model && model.railType === 3)) {
            // Rhythmic rail-joint clack on steel rails when crossing a tile joint at speed
            playVehicle('rail_clack');
          }
        }
      }
      this.seen.set(v.id, { state: v.state, frame: this.frame, speed, tileKey });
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

    if (!smokeOn) return;
    const moving = s._run && speed > 0;
    // smoke_amount 1 = half the emission chance (r doubled before the thresholds below); 2 = normal
    const r = this.smokeAmount === 1 ? smoke.rnd() * 2 : smoke.rnd();

    if (v.state === 'broken' || v.state === 'crashed') { // breakdown or crash wreck: black smoke
      if (r < 0.7) this.emit(smoke, px, py - (s.part === 'loco' ? 14 : 8), 3, KIND_DARK, 2.2);
      return;
    }

    if (s.part === 'loco') {
      const steam = !!model && /Steam/i.test(model.name || '');
      const isMaglev = !!model && (model.railType === 3 || model.traction === 'maglev' || /maglev/i.test(model.name || ''));
      if (steam) {
        if (s._run) {
          const puffSize = accelerating ? 2.8 : (moving ? 2.1 : 1.5);
          this.emit(smoke, px, py - 14, puffSize, KIND_SMOKE, accelerating ? 2.1 : 1.7);
        }
      } else if (isMaglev) {
        if (moving && r < 0.75) this.emit(smoke, px, py - 1, 2.4, KIND_MAGLEV_GLOW, 0.45);
      } else if (model && model.traction === 'electric') {
        const sparkChance = accelerating ? 0.55 : 0.35;
        if (moving && r < sparkChance && this.elecAt(s)) {
          this.emit(smoke, px, py - 16, 1.3, KIND_SPARK, 0.35);
          if (r < 0.12) playVehicle('electric_arc');
        }
      } else if (moving && r < (accelerating ? 0.75 : 0.5)) { // diesel
        this.emit(smoke, px, py - 14, accelerating ? 2.1 : 1.5, KIND_DARK, 1.4);
      }
    } else if (s.part === 'bus' || s.part === 'truck') {
      if (moving && r < 0.25) this.emit(smoke, px, py - 3, 1.2, KIND_EXHAUST, 1.2);
    } else if (s.part === 'ship') {
      if (moving && r < 0.6) this.emit(smoke, px, py, 2.2, KIND_WAKE, 1.0);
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
  emit(smoke, x, y, size, kind, life) {
    if (!smoke.add(x, y, size, kind, life)) return false;
    this.budget--;
    return true;
  }
}
