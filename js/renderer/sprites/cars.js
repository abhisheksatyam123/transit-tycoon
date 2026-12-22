/**
 * Traffic car sprites: 3-D isometric cars with body types chosen by a hash of car id.
 * Types (20): hatch, sedan, lada, suv, taxi, van, truck, minibus, police, ambulance,
 * coupe, pickup, electric_ev, microcar, limo, suv_luxury, fire_truck, box_truck,
 * tanker_truck, city_shuttle.
 */
import { makeSprite } from './canvas.js';
import { obox, shadow, orient, lamp, wheels } from './iso3d.js';
import { shade } from '../core/palette.js';

export const CAR_TYPES = [
  'hatch', 'sedan', 'lada', 'suv', 'taxi', 'van', 'truck', 'minibus', 'police', 'ambulance',
  'coupe', 'pickup', 'electric_ev', 'microcar', 'limo', 'suv_luxury', 'fire_truck', 'box_truck', 'tanker_truck', 'city_shuttle',
];
/** Cumulative weights out of 100 for CAR_TYPES. */
export const CUM = [10, 24, 30, 38, 44, 49, 53, 56, 58, 60, 65, 72, 80, 85, 87, 91, 93, 96, 97, 100];
/** Realistic body palette; index 16 = taxi yellow. */
export const CAR_PALETTE = ['#e8e8ea', '#f5f5f4', '#c4c8d0', '#9aa0aa', '#5b6068', '#1c1d21', '#1f3a66', '#23477a', '#b3261e', '#7a1f1f', '#2f6b3a', '#cdb98f', '#a8946a', '#3b5b8c', '#d9c9a0', '#c2410c', '#f5c400'];
const WHITE = 0, SILVER = 2, BLACK = 5, RED = 8, YELLOW = 16;
const LUXURY_COLORS = [BLACK, 4, 6, 1, SILVER];
const TANKER_COLORS = [WHITE, SILVER, RED];
const GLASS = '#22303f';
const SIZE = 40, AX = 20, AY = 28;

/** Geometry per body type: half length/width (tile units), body top, cabin span, cabin top. */
export const SPEC = {
  hatch: { L: 0.086, W: 0.036, h: 4.1, cab: [-0.52, 0.42], ch: 8.2, cw: 0.9 },
  sedan: { L: 0.098, W: 0.037, h: 4.1, cab: [-0.38, 0.28], ch: 7.8, cw: 0.87 },
  lada: { L: 0.092, W: 0.038, h: 4.5, cab: [-0.28, 0.38], ch: 8.6, cw: 0.97 },
  suv: { L: 0.098, W: 0.041, h: 5.8, cab: [-0.48, 0.28], ch: 10.0, cw: 0.94 },
  taxi: { L: 0.098, W: 0.037, h: 4.1, cab: [-0.38, 0.28], ch: 7.8, cw: 0.87 },
  van: { L: 0.118, W: 0.042, h: 8.2, cab: [0.42, 1], ch: 8.4, cw: 0.95 },
  truck: { L: 0.132, W: 0.042, h: 3.3, cab: [0.48, 1], ch: 8.4, cw: 0.95 },
  minibus: { L: 0.124, W: 0.041, h: 8.2, cab: [0.46, 1], ch: 8.6, cw: 0.95 },
  police: { L: 0.098, W: 0.037, h: 4.1, cab: [-0.38, 0.28], ch: 7.8, cw: 0.87 },
  ambulance: { L: 0.118, W: 0.042, h: 8.4, cab: [0.38, 1], ch: 8.6, cw: 0.95 },
  coupe: { L: 0.096, W: 0.038, h: 3.5, cab: [-0.36, 0.22], ch: 6.8, cw: 0.84 },
  pickup: { L: 0.112, W: 0.041, h: 4.9, cab: [-0.05, 0.48], ch: 9.2, cw: 0.92 },
  electric_ev: { L: 0.096, W: 0.038, h: 4.3, cab: [-0.46, 0.34], ch: 8.1, cw: 0.89 },
  microcar: { L: 0.066, W: 0.033, h: 4.2, cab: [-0.62, 0.42], ch: 8.4, cw: 0.92 },
  limo: { L: 0.146, W: 0.038, h: 4.1, cab: [-0.56, 0.38], ch: 7.9, cw: 0.88 },
  suv_luxury: { L: 0.112, W: 0.043, h: 6.2, cab: [-0.56, 0.32], ch: 10.8, cw: 0.94 },
  fire_truck: { L: 0.142, W: 0.044, h: 8.8, cab: [0.46, 1], ch: 9.2, cw: 0.96 },
  box_truck: { L: 0.136, W: 0.043, h: 3.4, cab: [0.50, 1], ch: 8.6, cw: 0.95 },
  tanker_truck: { L: 0.140, W: 0.043, h: 3.4, cab: [0.52, 1], ch: 8.5, cw: 0.95 },
  city_shuttle: { L: 0.128, W: 0.042, h: 8.6, cab: [0.48, 1], ch: 8.9, cw: 0.96 },
};

/** Mix an integer into a well-distributed non-negative int. */
function mixHash(n) {
  let h = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Body type index and palette index for a car id (deterministic).
 * @param {number} id
 * @returns {{type:number, color:number}}
 */
export function carTraits(id) {
  const h = mixHash(id | 0);
  const r = h % 100;
  let type = 0;
  while (r >= CUM[type]) type++;
  const name = CAR_TYPES[type];
  let color;
  if (name === 'taxi') color = YELLOW;
  else if (name === 'police' || name === 'ambulance' || name === 'city_shuttle') color = WHITE;
  else if (name === 'fire_truck') color = RED;
  else if (name === 'minibus') color = (h >>> 8) % 3 === 0 ? YELLOW : WHITE;
  else if (name === 'limo') color = (h >>> 8) % 4 === 0 ? WHITE : BLACK;
  else if (name === 'box_truck') color = (h >>> 8) % 3 === 0 ? SILVER : WHITE;
  else if (name === 'suv_luxury') color = LUXURY_COLORS[(h >>> 8) % LUXURY_COLORS.length];
  else if (name === 'tanker_truck') color = TANKER_COLORS[(h >>> 8) % TANKER_COLORS.length];
  else color = mixHash(h ^ 0x9e37) % CAR_PALETTE.length;
  return { type, color };
}

/**
 * Draw a car body in tile space.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} name body type
 * @param {string} col body colour
 * @param {'u'|'v'} axis
 * @param {number} s travel sign
 */
function drawCar(ctx, name, col, axis, s) {
  const sp = SPEC[name];
  const L = sp.L, W = sp.W;
  const bodyDark = shade(col, 0.82);
  const trim = shade(col, 1.18);
  /** Map vehicle-local [-1=rear, +1=front] span [f0, f1] (f0 < f1) to ordered [a0, a1]. */
  const span = (f0, f1) => (s > 0 ? [f0 * L, f1 * L] : [-f1 * L, -f0 * L]);
  shadow(ctx, axis, L + 0.022, W + 0.032);
  wheels(ctx, axis, L, W, 2.7, 0.052);
  // chassis / lower trim
  obox(ctx, axis, -L, L, -W * 0.98, W * 0.98, 1.2, 2.2, '#1f2937');
  obox(ctx, axis, -L, L, -W, W, 2.0, sp.h, col, trim);
  // side accent line
  obox(ctx, axis, -L * 0.92, L * 0.92, -W - 0.003, W + 0.003, sp.h * 0.55, sp.h * 0.55 + 0.8, bodyDark);
  if (sp.cab) {
    const [c0, c1] = sp.cab;
    const [a0, a1] = span(c0, c1);
    obox(ctx, axis, a0, a1, -W * sp.cw, W * sp.cw, sp.h, sp.ch, GLASS, col);
    // windshield specular accent + roof specular highlight
    const [ws0, ws1] = span(c1 - 0.14, c1 - 0.02);
    obox(ctx, axis, ws0, ws1, -W * (sp.cw * 0.72), W * (sp.cw * 0.72), sp.ch - 1.1, sp.ch - 0.35, '#93c5fd', '#bae6fd');
    // roof + specular rim
    obox(ctx, axis, a0 + 0.008, a1 - 0.008, -W * (sp.cw - 0.05), W * (sp.cw - 0.05), sp.ch - 0.4, sp.ch, trim, shade(col, 1.28));
    // A/B pillar hint
    const mid = (a0 + a1) / 2;
    obox(ctx, axis, mid - 0.006, mid + 0.006, -W * sp.cw - 0.002, W * sp.cw + 0.002, sp.h, sp.ch - 0.2, col);
  }
  // front grille / bumper + metallic bumper highlights
  obox(ctx, axis, s > 0 ? L - 0.012 : -L - 0.004, s > 0 ? L + 0.004 : -L + 0.012, -W * 0.55, W * 0.55, 2.3, 3.4, '#374151');
  obox(ctx, axis, s > 0 ? L - 0.006 : -L - 0.005, s > 0 ? L + 0.005 : -L + 0.006, -W * 0.85, W * 0.85, 1.9, 2.35, '#cbd5e1', '#e2e8f0');
  obox(ctx, axis, s > 0 ? -L - 0.004 : L - 0.005, s > 0 ? -L + 0.005 : L + 0.004, -W * 0.82, W * 0.82, 1.85, 2.25, '#94a3b8');

  if (name === 'minibus') {
    obox(ctx, axis, -L * 0.9, L * 0.35, -W - 0.003, W + 0.003, sp.h * 0.42, sp.h - 0.8, GLASS);
    obox(ctx, axis, -L, L, -W, W, sp.h - 0.6, sp.h, shade(col, 1.08));
    obox(ctx, axis, s > 0 ? L * 0.55 : -L * 0.55, s > 0 ? L * 0.72 : -L * 0.38, -W - 0.003, W + 0.003, 2.4, sp.h * 0.45, '#64748b');
  }
  if (name === 'ambulance') {
    obox(ctx, axis, -L * 0.95, L * 0.25, -W - 0.003, W + 0.003, sp.h * 0.45, sp.h - 1, GLASS);
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 2.6, 4.2, '#dc2626');
    obox(ctx, axis, -L * 0.45, -L * 0.25, -W - 0.004, W + 0.004, sp.h * 0.55, sp.h * 0.82, '#dc2626');
    obox(ctx, axis, -L * 0.42, -L * 0.28, -W - 0.004, W + 0.004, sp.h * 0.62, sp.h * 0.75, '#f8fafc');
    obox(ctx, axis, -L * 0.38, -L * 0.32, -W - 0.004, W + 0.004, sp.h * 0.58, sp.h * 0.79, '#f8fafc');
  }
  if (name === 'van') {
    obox(ctx, axis, -L * 0.75, L * 0.3, -W - 0.003, W + 0.003, sp.h * 0.45, sp.h - 1.2, GLASS);
    obox(ctx, axis, -L, L, -W, W, sp.h - 0.5, sp.h, shade(col, 1.06));
  }
  if (name === 'truck') {
    // cargo box behind the cab + vertical corrugation ribs
    const [b0, b1] = span(-1, 0.42);
    obox(ctx, axis, b0, b1, -W, W, 3.2, 11.5, '#e7e5e4', '#f5f5f4');
    obox(ctx, axis, b0 + 0.01, b1 - 0.01, -W - 0.003, W + 0.003, 5.5, 8.5, '#64748b');
    for (const rf of [-0.78, -0.48, -0.18, 0.12]) {
      const [r0, r1] = span(rf - 0.014, rf + 0.014);
      obox(ctx, axis, r0, r1, -W - 0.004, W + 0.004, 3.5, 11.2, '#cbd5e1');
    }
    obox(ctx, axis, b0, b1, -W * 0.96, W * 0.96, 11.5, 12.1, '#d4d4d8');
    // mudflaps / rear
    obox(ctx, axis, s > 0 ? b0 - 0.006 : b1 - 0.002, s > 0 ? b0 + 0.002 : b1 + 0.006, -W * 0.35, W * 0.35, 1.2, 3.2, '#27272a');
  }
  if (name === 'taxi') {
    obox(ctx, axis, -0.04, 0.04, -0.022, 0.022, sp.ch, sp.ch + 2.2, '#fef08a', '#facc15');
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 2.2, 3.1, '#111827');
    obox(ctx, axis, -L * 0.25, L * 0.25, -W - 0.003, W + 0.003, sp.h - 0.3, sp.h, '#111827');
  }
  if (name === 'police') {
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 2.8, 4.3, '#1d4ed8');
    obox(ctx, axis, -L * 0.9, L * 0.9, -W - 0.003, W + 0.003, 4.3, 4.8, '#e5e7eb');
    obox(ctx, axis, -0.055, 0.055, -0.032, 0.032, sp.ch, sp.ch + 1.8, '#1e293b');
    obox(ctx, axis, -0.055, -0.005, -0.032, 0.032, sp.ch + 1.8, sp.ch + 3.1, '#2563eb', '#60a5fa');
    obox(ctx, axis, 0.005, 0.055, -0.032, 0.032, sp.ch + 1.8, sp.ch + 3.1, '#ef4444', '#f87171');
  }
  if (name === 'coupe') {
    // sporty rear spoiler wing and hood accent stripe
    const [sp0, sp1] = span(-0.98, -0.80);
    obox(ctx, axis, sp0, sp1, -W * 0.92, W * 0.92, sp.h + 0.4, sp.h + 1.3, '#111827', '#374151');
    const [hd0, hd1] = span(0.26, 0.90);
    obox(ctx, axis, hd0, hd1, -W * 0.28, W * 0.28, sp.h, sp.h + 0.25, bodyDark, trim);
  }
  if (name === 'pickup') {
    // open cargo bed behind cab with dark recessed bed liner and side rails
    const [b0, b1] = span(-0.96, -0.09);
    obox(ctx, axis, b0, b1, -W * 0.80, W * 0.80, sp.h - 0.5, sp.h + 0.15, '#1e293b', '#0f172a');
    obox(ctx, axis, b0, b1, -W, -W * 0.78, sp.h - 0.1, sp.h + 0.9, col, trim);
    obox(ctx, axis, b0, b1, W * 0.78, W, sp.h - 0.1, sp.h + 0.9, col, trim);
    const [tg0, tg1] = span(-1.0, -0.92);
    obox(ctx, axis, tg0, tg1, -W, W, sp.h - 0.1, sp.h + 0.85, bodyDark, trim);
  }
  if (name === 'electric_ev') {
    // cyan/teal EV rocker trim, front LED accent bar, and dark panoramic glass roof
    obox(ctx, axis, -L * 0.96, L * 0.96, -W - 0.003, W + 0.003, 1.8, 2.6, '#06b6d4', '#22d3ee');
    const [rf0, rf1] = span(-0.38, 0.26);
    obox(ctx, axis, rf0, rf1, -W * 0.76, W * 0.76, sp.ch - 0.3, sp.ch + 0.15, '#0f172a', '#1e293b');
    const [lb0, lb1] = span(0.92, 1.01);
    obox(ctx, axis, lb0, lb1, -W * 0.62, W * 0.62, 3.0, 3.6, '#22d3ee', '#67e8f9');
  }
  if (name === 'microcar') {
    // compact contrast safety cell trim along roof and side pillars
    const [c0, c1] = span(-0.62, 0.42);
    obox(ctx, axis, c0, c1, -W * 0.92, W * 0.92, sp.ch - 0.5, sp.ch + 0.25, '#334155', '#e2e8f0');
    obox(ctx, axis, -L * 0.75, L * 0.75, -W - 0.003, W + 0.003, 2.2, 2.9, '#cbd5e1');
  }
  if (name === 'limo') {
    // elongated tinted privacy cabin, chrome beltline, and multi-pillar stretch dividers
    const [c0, c1] = span(-0.56, 0.38);
    obox(ctx, axis, c0 + 0.006, c1 - 0.006, -W * sp.cw - 0.002, W * sp.cw + 0.002, sp.h + 0.2, sp.ch - 0.5, '#0f172a');
    obox(ctx, axis, -L * 0.96, L * 0.96, -W - 0.003, W + 0.003, sp.h - 0.5, sp.h + 0.15, '#cbd5e1', '#f8fafc');
    for (const frac of [-0.30, 0.06]) {
      const [p0, p1] = span(frac - 0.03, frac + 0.03);
      obox(ctx, axis, p0, p1, -W * sp.cw - 0.003, W * sp.cw + 0.003, sp.h, sp.ch - 0.2, col);
    }
  }
  if (name === 'suv_luxury') {
    // chrome beltline trim and metallic roof rack rails
    obox(ctx, axis, -L * 0.95, L * 0.95, -W - 0.003, W + 0.003, sp.h - 0.6, sp.h + 0.1, '#cbd5e1', '#f1f5f9');
    const [r0, r1] = span(-0.50, 0.26);
    obox(ctx, axis, r0, r1, -W * 0.84, -W * 0.70, sp.ch, sp.ch + 0.85, '#94a3b8', '#e2e8f0');
    obox(ctx, axis, r0, r1, W * 0.70, W * 0.84, sp.ch, sp.ch + 0.85, '#94a3b8', '#e2e8f0');
  }
  if (name === 'fire_truck') {
    // white reflective stripe, metallic equipment shutters, white rooftop ladder rack, and emergency lightbar
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 3.2, 4.4, '#f8fafc');
    const [eq0, eq1] = span(-0.88, 0.36);
    obox(ctx, axis, eq0, eq1, -W - 0.003, W + 0.003, 4.8, 7.6, '#94a3b8', '#cbd5e1');
    // rooftop extension ladder rack
    const [ld0, ld1] = span(-0.94, 0.40);
    obox(ctx, axis, ld0, ld1, -W * 0.52, -W * 0.28, sp.h, sp.h + 1.9, '#e2e8f0', '#ffffff');
    obox(ctx, axis, ld0, ld1, W * 0.28, W * 0.52, sp.h, sp.h + 1.9, '#e2e8f0', '#ffffff');
    obox(ctx, axis, ld0 + 0.015, ld1 - 0.015, -W * 0.32, W * 0.32, sp.h + 0.5, sp.h + 1.3, '#cbd5e1', '#f8fafc');
    // emergency lightbar on cab roof
    const [eb0, eb1] = span(0.64, 0.84);
    obox(ctx, axis, eb0, eb1, -W * 0.78, W * 0.78, sp.ch, sp.ch + 1.2, '#1e293b');
    obox(ctx, axis, eb0, eb1, -W * 0.78, -W * 0.16, sp.ch + 1.2, sp.ch + 2.4, '#ef4444', '#f87171');
    obox(ctx, axis, eb0, eb1, -W * 0.16, W * 0.16, sp.ch + 1.2, sp.ch + 2.4, '#f8fafc', '#ffffff');
    obox(ctx, axis, eb0, eb1, W * 0.16, W * 0.78, sp.ch + 1.2, sp.ch + 2.4, '#ef4444', '#f87171');
  }
  if (name === 'box_truck') {
    // tall white/light-tinted commercial cargo box behind cab + vertical corrugation ribs
    const [b0, b1] = span(-1.0, 0.44);
    obox(ctx, axis, b0, b1, -W * 1.02, W * 1.02, 3.3, 12.2, '#f1f5f9', '#ffffff');
    obox(ctx, axis, b0 + 0.012, b1 - 0.012, -W * 1.02 - 0.003, W * 1.02 + 0.003, 6.2, 8.6, '#3b82f6');
    for (const rf of [-0.80, -0.50, -0.20, 0.10]) {
      const [r0, r1] = span(rf - 0.014, rf + 0.014);
      obox(ctx, axis, r0, r1, -W * 1.02 - 0.004, W * 1.02 + 0.004, 3.6, 11.9, '#cbd5e1');
    }
    obox(ctx, axis, b0, b1, -W * 0.98, W * 0.98, 12.2, 12.7, '#cbd5e1', '#e2e8f0');
    const [mf0, mf1] = span(-1.02, -0.96);
    obox(ctx, axis, mf0, mf1, -W * 0.45, W * 0.45, 1.2, 3.3, '#27272a');
  }
  if (name === 'tanker_truck') {
    // silver cylindrical tank behind cab (stepped octagon-like layers + tank bands + hatches)
    const [b0, b1] = span(-0.98, 0.44);
    obox(ctx, axis, b0 + 0.01, b1 - 0.01, -W * 0.72, W * 0.72, 3.2, 4.4, '#334155');
    obox(ctx, axis, b0, b1, -W * 0.94, W * 0.94, 4.4, 9.2, '#cbd5e1', '#e2e8f0');
    obox(ctx, axis, b0 + 0.008, b1 - 0.008, -W * 0.70, W * 0.70, 9.2, 10.9, '#e2e8f0', '#f8fafc');
    // circumferential tank bands + top hatches + dorsal sheen
    obox(ctx, axis, b0 + 0.012, b1 - 0.012, -W * 0.24, W * 0.24, 10.7, 11.0, '#ffffff', '#ffffff');
    for (const frac of [-0.62, -0.25, 0.12]) {
      const [r0, r1] = span(frac - 0.025, frac + 0.025);
      obox(ctx, axis, r0, r1, -W * 0.96, W * 0.96, 4.4, 9.4, '#475569');
      obox(ctx, axis, r0, r1, -W * 0.72, W * 0.72, 9.2, 11.05, '#475569', '#64748b');
      obox(ctx, axis, r0, r1, -W * 0.34, W * 0.34, 11.05, 11.8, '#94a3b8', '#cbd5e1');
    }
  }
  if (name === 'city_shuttle') {
    // modern electric city shuttle with panoramic glass, cyan/teal livery trim, and roof battery/AC pod
    const [w0, w1] = span(-0.90, 0.42);
    obox(ctx, axis, w0, w1, -W - 0.003, W + 0.003, sp.h * 0.44, sp.h - 0.8, GLASS);
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 2.3, 3.9, '#0d9488', '#14b8a6');
    obox(ctx, axis, -L * 0.96, L * 0.96, -W - 0.003, W + 0.003, sp.h - 0.7, sp.h + 0.1, '#2dd4bf', '#5eead4');
    const [ac0, ac1] = span(-0.55, 0.25);
    obox(ctx, axis, ac0, ac1, -W * 0.62, W * 0.62, sp.h, sp.h + 1.4, '#e2e8f0', '#f8fafc');
    obox(ctx, axis, ac0 + 0.01, ac1 - 0.01, -W * 0.64, W * 0.64, sp.h + 0.3, sp.h + 0.8, '#14b8a6');
  }
  // lamps: headlights front, brake/tail lights rear
  lamp(ctx, axis, s, L, -W * 0.72, -W * 0.35, 2.4, 3.8, '#fef9c3');
  lamp(ctx, axis, s, L, W * 0.35, W * 0.72, 2.4, 3.8, '#fef9c3');
  lamp(ctx, axis, -s, L, -W * 0.72, -W * 0.35, 2.4, 3.7, '#ef4444');
  lamp(ctx, axis, -s, L, W * 0.35, W * 0.72, 2.4, 3.7, '#ef4444');
}

/** @type {Map<number, any>} */
const cache = new Map();
/** Drop the cached car sprites (tests / palette change). */
export function clearCarSprites() { cache.clear(); }
const DIRIDX = { 1: 0, 2: 1, 4: 2, 8: 3 };

/**
 * Cached sprite for a body type / palette colour / direction.
 * @param {number} type index into CAR_TYPES
 * @param {number} color index into CAR_PALETTE
 * @param {number} dir direction bit
 */
export function carSprite(type, color, dir) {
  const d = DIRIDX[dir] !== undefined ? DIRIDX[dir] : 1;
  const key = (type * CAR_PALETTE.length + color) * 4 + d;
  let s = cache.get(key);
  if (s) return s;
  const name = CAR_TYPES[type];
  const col = CAR_PALETTE[color];
  s = makeSprite(SIZE, SIZE, AX, AY, (ctx) => {
    const { axis, s: sg } = orient(dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2);
    drawCar(ctx, name, col, axis, sg);
  });
  cache.set(key, s);
  return s;
}
