/**
 * Particle system with a fixed-size pool (no allocations per frame).
 * Kinds: 0 light smoke (steam/chimney), 1 dark smoke (diesel, industry, breakdown), 2 electric spark
 * (short, falling), 3 ship wake (flat ring, no drift), 4 faint road exhaust (small, light),
 * 5 brake spark, 6 maglev glow, 7 explosion fireball -> dark smoke, 8 slipstream,
 * 9 soft ivory steam wisp (chimney/cooling-tower with sinusoidal wind drift),
 * 10 short-lived cyan-white fountain spray droplets.
 */

const MAX = 1000;
export const KIND_SMOKE = 0;
export const KIND_DARK = 1;
export const KIND_SPARK = 2;
export const KIND_WAKE = 3;
export const KIND_EXHAUST = 4;
export const KIND_BRAKE_SPARK = 5;
export const KIND_MAGLEV_GLOW = 6;
export const KIND_EXPLOSION = 7;
export const KIND_SLIPSTREAM = 8;
export const KIND_STEAM_WISP = 9;
export const KIND_FOUNTAIN_SPRAY = 10;
export const KIND_AMBIENT_LEAF = 11;
export const KIND_RAPIDS_MIST = 12;

export class Smoke {
  constructor() {
    this.x = new Float32Array(MAX);
    this.y = new Float32Array(MAX);
    this.vx = new Float32Array(MAX);
    this.vy = new Float32Array(MAX);
    this.age = new Float32Array(MAX);
    this.life = new Float32Array(MAX);
    this.size = new Float32Array(MAX);
    this.kind = new Uint8Array(MAX);
    this.count = 0;
    this.seed = 12345;
    /** Uint8Array(kind -> 1): kinds that are advanced but not drawn here (the GPU renderer draws them as instanced billboards) */
    this.skipDraw = null;
  }

  /** @returns {number} pseudo-random [0,1) (cosmetic only) */
  rnd() {
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return this.seed / 0x7fffffff;
  }

  /** Add one particle of `kind` at world-screen position, with explicit life (seconds) and optional velocity. */
  add(wx, wy, size, kind, life, vx, vy) {
    if (this.count >= MAX) return false;
    const i = this.count++;
    this.x[i] = wx + (this.rnd() - 0.5) * 2;
    this.y[i] = wy;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.kind[i] = kind;
    if (kind === KIND_SPARK) { // pantograph sparks scatter sideways and fall
      this.vx[i] = (this.rnd() - 0.5) * 34;
      this.vy[i] = -16 - this.rnd() * 14;
    } else if (kind === KIND_BRAKE_SPARK) { // wheel/flange braking sparks spray low & outward
      this.vx[i] = (this.rnd() - 0.5) * 28;
      this.vy[i] = -10 - this.rnd() * 10;
    } else if (kind === KIND_WAKE) {
      this.vx[i] = Number.isFinite(vx) ? vx : 1;
      this.vy[i] = Number.isFinite(vy) ? vy : 0;
    } else if (kind === KIND_MAGLEV_GLOW) {
      this.vx[i] = 0; this.vy[i] = 0;
    } else if (kind === KIND_EXPLOSION) { // 360-degree radial burst velocity
      const ang = this.rnd() * Math.PI * 2;
      const spd = 18 + this.rnd() * 38;
      this.vx[i] = Math.cos(ang) * spd;
      this.vy[i] = Math.sin(ang) * spd * 0.75 - 6;
    } else if (kind === KIND_SLIPSTREAM) { // velocity-aligned aerodynamic wake streak
      this.vx[i] = Number.isFinite(vx) ? vx : (-22 + (this.rnd() - 0.5) * 6);
      this.vy[i] = Number.isFinite(vy) ? vy : (-6 + (this.rnd() - 0.5) * 4);
    } else if (kind === KIND_STEAM_WISP) { // soft rising chimney/cooling-tower steam wisp
      this.vx[i] = Number.isFinite(vx) ? vx : (2.2 + (this.rnd() - 0.5) * 3.5);
      this.vy[i] = Number.isFinite(vy) ? vy : (-11 - this.rnd() * 5);
    } else if (kind === KIND_FOUNTAIN_SPRAY) { // short-lived fountain water droplets
      this.vx[i] = Number.isFinite(vx) ? vx : ((this.rnd() - 0.5) * 18);
      this.vy[i] = Number.isFinite(vy) ? vy : (-18 - this.rnd() * 12);
    } else if (kind === KIND_AMBIENT_LEAF) { // gently drifting & fluttering woodland leaf
      this.vx[i] = Number.isFinite(vx) ? vx : (5 + (this.rnd() - 0.5) * 6);
      this.vy[i] = Number.isFinite(vy) ? vy : (3.5 + this.rnd() * 4.0);
    } else if (kind === KIND_RAPIDS_MIST) { // soft rising river-rapids / waterfall mist
      this.vx[i] = Number.isFinite(vx) ? vx : ((this.rnd() - 0.5) * 7);
      this.vy[i] = Number.isFinite(vy) ? vy : (-4.5 - this.rnd() * 4.5);
    } else {
      this.vx[i] = Number.isFinite(vx) ? vx : (4 + this.rnd() * 4);
      this.vy[i] = Number.isFinite(vy) ? vy : (-10 - this.rnd() * 6);
    }
    return true;
  }

  /**
   * Emit one smoke puff (kept for existing callers: steam, chimneys).
   * @param {number} wx
   * @param {number} wy
   * @param {number} [size]
   * @param {boolean} [dark]
   */
  emit(wx, wy, size = 3, dark = false) {
    return this.add(wx, wy, size, dark ? KIND_DARK : KIND_SMOKE, 1.6 + this.rnd() * 1.2);
  }

  /**
   * Advance and draw (context in world space).
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} dt seconds
   * @param {{x0:number,y0:number,x1:number,y1:number}|null} [view] optional world viewport rect for culling
   */
  draw(ctx, dt, view = null, opts = null) {
    const stepDt = dt > 0 ? dt : 0;
    const windX = opts && Number.isFinite(opts.windX) ? opts.windX : 0;
    const windY = opts && Number.isFinite(opts.windY) ? opts.windY : 0;
    const nightEmissive = opts && Number.isFinite(opts.nightEmissive)
      ? Math.max(0, Math.min(1, opts.nightEmissive))
      : 0;
    const damp94 = stepDt > 0 ? Math.pow(0.94, stepDt * 60) : 1;
    const damp96 = stepDt > 0 ? Math.pow(0.96, stepDt * 60) : 1;
    const damp995 = stepDt > 0 ? Math.pow(0.995, stepDt * 60) : 1;
    const cullPad = 48;
    const vx0 = view ? view.x0 - cullPad : -Infinity;
    const vx1 = view ? view.x1 + cullPad : Infinity;
    const vy0 = view ? view.y0 - cullPad : -Infinity;
    const vy1 = view ? view.y1 + cullPad : Infinity;
    let w = 0;
    for (let i = 0; i < this.count; i++) {
      const age = this.age[i] + stepDt;
      if (age >= this.life[i]) continue;
      const t = age / this.life[i];
      const k = this.kind[i];
      const isStaticAnchor = k === KIND_WAKE || k === KIND_MAGLEV_GLOW;
      const hasWind = !isStaticAnchor && k !== KIND_EXPLOSION && k !== KIND_SPARK && k !== KIND_BRAKE_SPARK && k !== KIND_FOUNTAIN_SPRAY;
      const swayX = k === KIND_STEAM_WISP
        ? Math.sin(age * 3.4 + i * 1.1) * 6.5 * stepDt
        : k === KIND_AMBIENT_LEAF
          ? Math.sin(age * 4.2 + i * 1.7) * 9.0 * stepDt
          : 0;
      const x = this.x[i] + (isStaticAnchor ? 0 : this.vx[i] * stepDt) + swayX + (hasWind ? windX * stepDt : 0);
      const y = this.y[i] + (isStaticAnchor ? 0 : this.vy[i] * stepDt) + (hasWind ? windY * stepDt : 0);
      const visible = !(x < vx0 || x > vx1 || y < vy0 || y > vy1) && !(this.skipDraw && this.skipDraw[k]);
      if (visible) {
        if (k === KIND_WAKE) {
          const hLen = Math.hypot(this.vx[i], this.vy[i]) || 1;
          const ux = this.vx[i] / hLen;
          const uy = this.vy[i] / hLen;
          const nx = -uy;
          const ny = ux;
          const span = this.size[i] * (1.2 + t * 2.6);
          const back = this.size[i] * (1.8 + t * 3.4);
          ctx.globalAlpha = 0.42 * (1 - t);
          if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
            ctx.strokeStyle = '#e0f2fe';
            ctx.lineWidth = Math.max(0.8, 1.4 - t * 0.6);
            ctx.beginPath();
            // Outer bow V-chevron
            ctx.moveTo(x - ux * back + nx * span, y - uy * back + ny * span);
            ctx.lineTo(x + ux * (this.size[i] * 0.9), y + uy * (this.size[i] * 0.9));
            ctx.lineTo(x - ux * back - nx * span, y - uy * back - ny * span);
            // Inner stern V-chevron
            const s2 = span * 0.55;
            const b2 = back * 0.68;
            ctx.moveTo(x - ux * (b2 + 2) + nx * s2, y - uy * (b2 + 2) + ny * s2);
            ctx.lineTo(x - ux * 1.5, y - uy * 1.5);
            ctx.lineTo(x - ux * (b2 + 2) - nx * s2, y - uy * (b2 + 2) - ny * s2);
            ctx.stroke();
          } else {
            ctx.fillStyle = '#e0f2fe';
            ctx.beginPath();
            ctx.ellipse(x, y, this.size[i] * (1 + t * 3), this.size[i] * (0.5 + t), Math.atan2(uy, ux), 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (k === KIND_SPARK) {
          ctx.globalAlpha = (1 - t) * 0.45;
          ctx.fillStyle = '#38bdf8'; // soft cyan arc halo
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * 3.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = t < 0.5 ? '#f5faff' : '#7dd3fc'; // bright blue-white core
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * 1.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_BRAKE_SPARK) {
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = t < 0.4 ? '#fef08a' : '#f97316'; // yellow-hot -> amber braking spark
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * 1.35, 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_MAGLEV_GLOW) {
          ctx.globalAlpha = 0.42 * (1 - t);
          ctx.fillStyle = t < 0.5 ? '#38bdf8' : '#a855f7'; // cyan-to-violet maglev field pulse
          ctx.beginPath();
          ctx.ellipse(x, y, this.size[i] * (1.2 + t * 2.2), this.size[i] * (0.55 + t * 0.8), 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_EXPLOSION) {
          ctx.globalAlpha = 0.9 * (1 - t);
          ctx.fillStyle = t < 0.22 ? '#fef08a'
            : t < 0.45 ? '#f97316'
            : t < 0.68 ? '#dc2626'
            : '#3a3a3a';
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * (1.2 + t * 3.8), 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_SLIPSTREAM) {
          const vlen = Math.hypot(this.vx[i], this.vy[i]) || 1;
          const ux = this.vx[i] / vlen;
          const uy = this.vy[i] / vlen;
          const streakLen = this.size[i] * (3.5 + t * 5.0);
          ctx.globalAlpha = 0.28 * (1 - t);
          if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
            ctx.strokeStyle = '#bae6fd';
            ctx.lineWidth = Math.max(0.8, this.size[i] * 0.55 * (1 - t * 0.45));
            ctx.beginPath();
            ctx.moveTo(x - ux * streakLen, y - uy * streakLen);
            ctx.lineTo(x + ux * streakLen * 0.35, y + uy * streakLen * 0.35);
            ctx.stroke();
          } else {
            ctx.fillStyle = '#bae6fd';
            ctx.beginPath();
            ctx.ellipse(x, y, streakLen * 0.5, this.size[i] * 0.35, Math.atan2(uy, ux), 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (k === KIND_STEAM_WISP) {
          // Soft ivory 2-lobe rising wisp
          ctx.globalAlpha = 0.26 * (1 - t);
          ctx.fillStyle = '#faf8f2';
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * (1.35 + t * 3.5), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 0.48 * (1 - t);
          ctx.fillStyle = '#fffdf7';
          ctx.beginPath();
          ctx.arc(x - this.size[i] * 0.22, y - this.size[i] * 0.18, this.size[i] * (0.78 + t * 2.0), 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_FOUNTAIN_SPRAY) {
          // Short-lived cyan-white fountain droplets
          ctx.globalAlpha = 0.85 * (1 - t);
          ctx.fillStyle = t < 0.45 ? '#f0f9ff' : '#7dd3fc';
          ctx.beginPath();
          ctx.arc(x, y, Math.max(0.7, this.size[i] * (0.95 - t * 0.35)), 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_AMBIENT_LEAF) {
          // Fluttering ambient woodland leaf (rotated ellipse with arc fallback)
          ctx.globalAlpha = 0.74 * (1 - t);
          ctx.fillStyle = (i % 3) === 0 ? '#c88a36' : (i % 3) === 1 ? '#8fa844' : '#d4a648';
          const rx = Math.max(0.9, this.size[i] * 0.9);
          const ry = Math.max(0.5, this.size[i] * 0.45);
          ctx.beginPath();
          if (typeof ctx.ellipse === 'function') {
            ctx.ellipse(x, y, rx, ry, age * 2.8 + i, 0, Math.PI * 2);
          } else {
            ctx.arc(x, y, rx * 0.75, 0, Math.PI * 2);
          }
          ctx.fill();
        } else if (k === KIND_RAPIDS_MIST) {
          // Soft expanding river-rapids / waterfall spray mist
          ctx.globalAlpha = 0.30 * (1 - t);
          ctx.fillStyle = '#e6f4fc';
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * (1.2 + t * 2.8), 0, Math.PI * 2);
          ctx.fill();
        } else if (k === KIND_SMOKE || k === KIND_DARK) {
          // 2-lobe volumetric puff: larger soft outer halo + tighter inner core
          const rOuter = this.size[i] * (1.25 + t * 3.8);
          const rInner = this.size[i] * (0.72 + t * 2.1);
          ctx.globalAlpha = 0.34 * (1 - t);
          ctx.fillStyle = k === KIND_DARK ? '#52525b' : '#f1f5f9';
          ctx.beginPath();
          ctx.arc(x, y, rOuter, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 0.72 * (1 - t);
          ctx.fillStyle = k === KIND_DARK ? '#333338' : '#e2e8f0';
          ctx.beginPath();
          ctx.arc(x - this.size[i] * 0.28 * (1 + t), y - this.size[i] * 0.22 * (1 + t), rInner, 0, Math.PI * 2);
          ctx.fill();
          if (k === KIND_DARK && nightEmissive > 0.2 && t < 0.35) {
            ctx.globalAlpha = 0.55 * (1 - t / 0.35) * nightEmissive;
            ctx.fillStyle = '#fb923c';
            ctx.beginPath();
            ctx.arc(x, y, Math.max(0.8, this.size[i] * 0.68), 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.globalAlpha = 0.45 * (1 - t);
          ctx.fillStyle = '#9ca3af';
          ctx.beginPath();
          ctx.arc(x, y, this.size[i] * (1 + t * 3.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      this.x[w] = x; this.y[w] = y;
      this.vx[w] = k === KIND_EXPLOSION ? this.vx[i] * damp94
        : (k === KIND_SLIPSTREAM || k === KIND_RAPIDS_MIST) ? this.vx[i] * damp96
        : this.vx[i];
      this.vy[w] = (k === KIND_SPARK || k === KIND_BRAKE_SPARK || k === KIND_FOUNTAIN_SPRAY)
        ? this.vy[i] + 62 * stepDt
        : k === KIND_EXPLOSION
          ? this.vy[i] * damp94 - 6 * stepDt
          : (k === KIND_SLIPSTREAM || k === KIND_RAPIDS_MIST)
            ? this.vy[i] * damp96
            : this.vy[i] * damp995; // sparks & droplets fall under gravity
      this.age[w] = age; this.life[w] = this.life[i]; this.size[w] = this.size[i]; this.kind[w] = k;
      w++;
    }
    this.count = w;
    ctx.globalAlpha = 1;
  }
}
