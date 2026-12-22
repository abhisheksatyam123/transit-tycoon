/**
 * Rail vehicle bodies: locomotives per model family and wagons per cargo type,
 * plus the metro car (dark blue, white stripe, line-colour band).
 */
import { obox, shadow, lamp } from './iso3d.js';
import { cargoColor } from './cargoColors.js';
import { shade } from '../core/palette.js';

const GLASS = '#1e2a38';
const BOGIE = '#262626';
/** Engine families keyed by model id. */
export const ENGINE_FAMILY = {
  eng_puffer: 'steam_small',
  eng_ploddy_choo: 'steam_small',
  eng_powernaut_choo: 'steam_small',
  eng_mighty_choo: 'steam_small',
  eng_comet: 'steam_big',
  eng_thunder: 'diesel',
  eng_twin_thunder: 'diesel',
  eng_powernaut_diesel: 'diesel',
  eng_ploddy_diesel: 'diesel',
  eng_arrow: 'diesel',
  eng_volt: 'electric',
  eng_spark: 'electric',
  eng_heavy_freight: 'electric',
  eng_metro_emu: 'electric',
  eng_bolt: 'hst',
  eng_shinkansen: 'hst',
  eng_mono_x2001: 'hst',
  eng_mono_z99: 'hst',
  eng_mono_z1: 'hst',
  eng_maglev_lev1: 'maglev',
  eng_maglev_lev2: 'maglev',
  eng_maglev_lev3: 'maglev',
  eng_maglev_x: 'maglev',
  eng_ai_maglev: 'neural_maglev',
};

/** Chassis and bogies common to all rail vehicles (L half length, W half width). */
function chassis(ctx, axis, L, W, col) {
  shadow(ctx, axis, L + 0.015, W + 0.022);
  obox(ctx, axis, -L, L, -W, W, 0.8, 2.8, BOGIE);
  // bogie frames + wheels
  for (const a of [-L * 0.68, L * 0.68]) {
    obox(ctx, axis, a - 0.045, a + 0.045, -W - 0.012, W + 0.012, 0, 1.6, '#111827');
    obox(ctx, axis, a - 0.055, a - 0.035, -W - 0.014, W + 0.014, 0, 1.8, '#0a0a0a');
    obox(ctx, axis, a + 0.035, a + 0.055, -W - 0.014, W + 0.014, 0, 1.8, '#0a0a0a');
  }
  // coupler area
  obox(ctx, axis, -L - 0.015, -L + 0.006, -0.02, 0.02, 1.2, 2.2, '#374151');
  obox(ctx, axis, L - 0.006, L + 0.015, -0.02, 0.02, 1.2, 2.2, '#374151');
  void col;
}

/** Sides of a long box with window band: used by coaches and metro. */
function windowBand(ctx, axis, L, W, z0, z1, color) {
  obox(ctx, axis, -L * 0.9, L * 0.9, -W - 0.004, W + 0.004, z0, z1, color || GLASS);
}

/**
 * Locomotive.
 * @param {string} family key from ENGINE_FAMILY
 * @param {number} s travel sign
 * @param {number} variant 0..n livery variant
 */
export function drawEngine(ctx, axis, s, family, variant) {
  const L = 0.23, W = 0.076;
  if (family === 'neural_maglev' || family === 'maglev') shadow(ctx, axis, L + 0.015, W + 0.022);
  else chassis(ctx, axis, L, W, '#222');
  const frontEnd = s > 0 ? L : -L;
  if (family === 'steam_small') {
    const body = ['#166534', '#0f766e', '#7f1d1d'][variant % 3];
    obox(ctx, axis, -L * 0.72, L * 0.22, -W * 0.82, W * 0.82, 2.6, 7.4, '#1f2937', '#374151');
    obox(ctx, axis, L * 0.04, s > 0 ? L * 0.92 : -L * 0.92, -W * 0.86, W * 0.86, 2.6, 6.4, body, shade(body, 1.12));
    // cab
    obox(ctx, axis, s > 0 ? -L * 0.58 : L * 0.08, s > 0 ? -L * 0.06 : L * 0.58, -W * 0.9, W * 0.9, 2.6, 11.5, '#92400e', shade('#92400e', 1.1));
    obox(ctx, axis, s > 0 ? -L * 0.5 : L * 0.14, s > 0 ? -L * 0.14 : L * 0.5, -W - 0.004, W + 0.004, 7.2, 10.2, GLASS);
    // smokestack + dome
    obox(ctx, axis, (s > 0 ? L * 0.58 : -L * 0.58) - 0.032, (s > 0 ? L * 0.58 : -L * 0.58) + 0.032, -0.032, 0.032, 6.4, 15.5, '#111827', '#374151');
    obox(ctx, axis, (s > 0 ? L * 0.22 : -L * 0.22) - 0.045, (s > 0 ? L * 0.22 : -L * 0.22) + 0.045, -0.045, 0.045, 6.4, 9.2, '#0f172a');
    // flared stack lip + steam puff + red buffer beam
    { const sx = s > 0 ? L * 0.58 : -L * 0.58;
      obox(ctx, axis, sx - 0.042, sx + 0.042, -0.042, 0.042, 15.5, 16.6, '#111827', '#374151');
      obox(ctx, axis, sx - 0.028, sx + 0.028, -0.028, 0.028, 16.8, 20, '#e5e7eb', '#f8fafc');
      const be = s > 0 ? L * 0.95 : -L * 0.95;
      obox(ctx, axis, be - 0.012, be + 0.012, -W * 0.9, W * 0.9, 2.8, 4.4, '#b91c1c', '#ef4444'); }
    // brass/dark boiler bands + smokebox-door rim highlight
    for (const bf of [0.22, 0.50, 0.74]) {
      const bx = (s > 0 ? 1 : -1) * L * bf;
      obox(ctx, axis, bx - 0.008, bx + 0.008, -W * 0.88, W * 0.88, 2.6, 6.6, bf === 0.50 ? '#d4af37' : '#111827');
    }
    const sbEnd = s > 0 ? L * 0.92 : -L * 0.92;
    obox(ctx, axis, sbEnd - 0.006, sbEnd + 0.006, -W * 0.42, W * 0.42, 3.3, 5.7, '#94a3b8', '#cbd5e1');
    // running board
    obox(ctx, axis, -L * 0.85, L * 0.85, -W * 0.92, W * 0.92, 2.6, 3.2, '#111827');
  } else if (family === 'steam_big') {
    const body = ['#1d4ed8', '#991b1b', '#14532d'][variant % 3];
    obox(ctx, axis, -L * 0.62, L * 0.62, -W * 0.86, W * 0.86, 2.6, 8.4, '#111827', '#374151');
    obox(ctx, axis, -L * 0.38, L * 0.42, -W * 0.72, W * 0.72, 8.4, 12.6, body, shade(body, 1.12));
    // cab
    obox(ctx, axis, s > 0 ? -L * 0.9 : L * 0.45, s > 0 ? -L * 0.45 : L * 0.9, -W * 0.88, W * 0.88, 6.5, 12.8, '#0f172a', '#1f2937');
    obox(ctx, axis, s > 0 ? -L * 0.82 : L * 0.52, s > 0 ? -L * 0.52 : L * 0.82, -W - 0.004, W + 0.004, 8.5, 11.5, GLASS);
    obox(ctx, axis, (s > 0 ? L * 0.62 : -L * 0.62) - 0.042, (s > 0 ? L * 0.62 : -L * 0.62) + 0.042, -0.042, 0.042, 8.4, 17.5, '#0a0a0a');
    obox(ctx, axis, (s > 0 ? L * 0.18 : -L * 0.18) - 0.055, (s > 0 ? L * 0.18 : -L * 0.18) + 0.055, -0.055, 0.055, 12.6, 15.2, '#9ca3af');
    obox(ctx, axis, -L * 0.62, L * 0.62, -W * 0.9, W * 0.9, 6.2, 7.1, '#d4af37');
    // boiler bands + smokebox-door rim highlight
    for (const bf of [-0.22, 0.04, 0.28]) {
      const bx = L * bf;
      obox(ctx, axis, bx - 0.008, bx + 0.008, -W * 0.74, W * 0.74, 8.4, 12.75, bf === 0.04 ? '#d4af37' : '#111827');
    }
    const sbEndBig = s > 0 ? L * 0.62 : -L * 0.62;
    obox(ctx, axis, sbEndBig - 0.006, sbEndBig + 0.006, -W * 0.44, W * 0.44, 4.2, 7.4, '#cbd5e1', '#e2e8f0');
    obox(ctx, axis, -L * 0.92, L * 0.92, -W * 0.88, W * 0.88, 2.6, 3.3, '#1f2937');
  } else if (family === 'diesel') {
    const body = ['#b91c1c', '#334155', '#1d4ed8'][variant % 3];
    obox(ctx, axis, -L, L, -W, W, 2.6, 4.2, body, shade(body, 1.1));
    const hoodA = s > 0 ? L * 0.22 : -L; const hoodB = s > 0 ? L : -L * 0.22;
    obox(ctx, axis, hoodA, hoodB, -W * 0.9, W * 0.9, 4.2, 8.4, body, shade(body, 1.12));
    // cab
    obox(ctx, axis, s > 0 ? -L * 0.52 : L * 0.12, s > 0 ? -L * 0.12 : L * 0.52, -W, W, 4.2, 13.4, '#e5e7eb', '#f3f4f6');
    obox(ctx, axis, s > 0 ? -L * 0.46 : L * 0.18, s > 0 ? -L * 0.18 : L * 0.46, -W - 0.004, W + 0.004, 8.2, 11.8, GLASS);
    obox(ctx, axis, frontEnd - 0.014 * s, frontEnd + 0.004 * s, -W * 0.82, W * 0.82, 4.2, 7.4, GLASS);
    // vents/grille + slatted louvre lines + roof-fan rings
    for (let i = 0; i < 4; i++) {
      const a = (s > 0 ? L * 0.35 : -L * 0.65) + i * 0.06 * (s > 0 ? 1 : 1);
      obox(ctx, axis, a, a + 0.03, -W * 0.88, W * 0.88, 5.2, 7.8, '#1f2937');
      obox(ctx, axis, a + 0.004, a + 0.026, -W * 0.91, W * 0.91, 6.2, 6.5, '#64748b');
    }
    for (const rf of [0.42, 0.66]) {
      const rx = (s > 0 ? 1 : -1) * L * rf;
      obox(ctx, axis, rx - 0.024, rx + 0.024, -W * 0.45, W * 0.45, 8.4, 8.9, '#1e293b', '#64748b');
    }
    obox(ctx, axis, -L * 0.9, L * 0.9, -W - 0.003, W + 0.003, 3.8, 4.5, '#fbbf24');
  } else if (family === 'electric') {
    obox(ctx, axis, -L, L, -W, W, 2.6, 4.2, '#1e3a8a', '#1d4ed8');
    obox(ctx, axis, -L, L, -W, W, 4.2, 13.4, '#f8fafc', '#e5e7eb');
    obox(ctx, axis, -L, L, -W - 0.004, W + 0.004, 4.6, 6.2, '#1e3a8a');
    obox(ctx, axis, -L * 0.72, L * 0.72, -W - 0.004, W + 0.004, 9.2, 11.2, '#1e3a8a');
    // door/panel seams
    for (const df of [-0.62, -0.22, 0.22, 0.62]) {
      obox(ctx, axis, L * df - 0.005, L * df + 0.005, -W - 0.004, W + 0.004, 4.4, 12.8, '#94a3b8');
    }
    // cab windows + specular glass glints
    obox(ctx, axis, frontEnd - 0.01 * s, frontEnd + 0.01 * s, -W * 0.86, W * 0.86, 4.2, 12.4, '#dbeafe');
    obox(ctx, axis, -frontEnd - 0.01 * s, -frontEnd + 0.01 * s, -W * 0.86, W * 0.86, 4.2, 12.4, '#dbeafe');
    obox(ctx, axis, frontEnd - 0.008 * s, frontEnd + 0.008 * s, -W * 0.64, W * 0.64, 10.6, 11.8, '#f8fafc');
    // pantograph
    obox(ctx, axis, -L * 0.28, L * 0.28, -0.07, 0.07, 13.4, 16.2, '#374151');
    obox(ctx, axis, -L * 0.22, L * 0.22, -0.025, 0.025, 15.8, 18.4, '#111827');
    obox(ctx, axis, -L * 0.82, L * 0.82, -W * 0.62, W * 0.62, 13.4, 13.9, '#9ca3af');
    obox(ctx, axis, -L * 0.9, L * 0.9, -W - 0.003, W + 0.003, 3.8, 4.5, '#ef4444');
  } else if (family === 'maglev') {
    // Bogie-less Maglev hover-skirt silhouette (NO wheels): levitation apron + aerodynamic fuselage + tapered nose
    const stripe = ['#0284c7', '#2563eb', '#0d9488'][variant % 3];
    const [hull0, hull1] = s > 0 ? [-L, L * 0.7] : [-L * 0.7, L];
    const [band0, band1] = s > 0 ? [-L * 0.86, L * 0.64] : [-L * 0.64, L * 0.86];
    // Electromagnetic wraparound hover skirt (levitates above guideway, zero wheels)
    obox(ctx, axis, -L * 0.96, L * 0.96, -W * 0.88, W * 0.88, 1.5, 2.7, '#1e293b', '#334155');
    obox(ctx, axis, -L * 0.92, L * 0.92, -W * 0.92, W * 0.92, 1.9, 2.4, '#06b6d4');
    // Streamlined main fuselage
    obox(ctx, axis, hull0, hull1, -W, W, 2.7, 6.7, '#f8fafc', '#e2e8f0');
    obox(ctx, axis, band0, band1, -W - 0.004, W + 0.004, 3.2, 4.3, stripe);
    obox(ctx, axis, band0, band1, -W - 0.004, W + 0.004, 5.2, 6.3, GLASS);
    // Aerodynamic tapered nose cone + wraparound cockpit canopy
    const nose = s > 0 ? [L * 0.64, L * 1.04] : [-L * 1.04, -L * 0.64];
    const [wn0, wn1] = s > 0 ? [nose[0] + 0.012, nose[1] - 0.008] : [nose[0] + 0.008, nose[1] - 0.012];
    obox(ctx, axis, nose[0], nose[1], -W * 0.62, W * 0.62, 2.7, 5.5, '#f8fafc', '#e0f2fe');
    obox(ctx, axis, wn0, wn1, -W * 0.5, W * 0.5, 5.1, 6.8, '#0f172a');
    obox(ctx, axis, wn0 + 0.004, wn1 - 0.004, -W * 0.36, W * 0.36, 6.1, 6.6, '#bae6fd');
    for (const df of [-0.48, 0.12]) {
      obox(ctx, axis, L * df - 0.004, L * df + 0.004, -W - 0.004, W + 0.004, 3.0, 6.4, '#94a3b8');
    }
    obox(ctx, axis, nose[0], nose[1], -W * 0.42, W * 0.42, 3.6, 4.2, stripe);
  } else if (family === 'neural_maglev') {
    // Age VI Neural Maglev: brushed titanium needle-nose + cyan/violet guideway glow (no steel wheeled bogies)
    const [hull0, hull1] = s > 0 ? [-L, L * 0.72] : [-L * 0.72, L];
    const [c0, c1] = s > 0 ? [-L * 0.82, L * 0.65] : [-L * 0.65, L * 0.82];
    const [v0, v1] = s > 0 ? [-L * 0.76, L * 0.58] : [-L * 0.58, L * 0.76];
    const [w0, w1] = s > 0 ? [-L * 0.72, L * 0.54] : [-L * 0.54, L * 0.72];
    obox(ctx, axis, -L * 0.96, L * 0.96, -W * 0.72, W * 0.72, 1.8, 2.8, '#06b6d4', '#22d3ee');
    obox(ctx, axis, hull0, hull1, -W, W, 2.8, 6.8, '#cbd5e1', '#e2e8f0');
    obox(ctx, axis, c0, c1, -W - 0.004, W + 0.004, 3.2, 4.2, '#06b6d4');
    obox(ctx, axis, v0, v1, -W - 0.004, W + 0.004, 4.4, 5.0, '#8b5cf6');
    obox(ctx, axis, w0, w1, -W - 0.004, W + 0.004, 5.5, 6.5, '#0f172a');
    const nose = s > 0 ? [L * 0.62, L * 1.04] : [-L * 1.04, -L * 0.62];
    const [wn0, wn1] = s > 0 ? [nose[0] + 0.014, nose[1]] : [nose[0], nose[1] - 0.014];
    obox(ctx, axis, nose[0], nose[1], -W * 0.56, W * 0.56, 2.8, 5.4, '#cbd5e1', '#f8fafc');
    obox(ctx, axis, wn0, wn1, -W * 0.44, W * 0.44, 5.2, 6.8, '#0f172a');
    obox(ctx, axis, wn0 + 0.004, wn1 - 0.004, -W * 0.32, W * 0.32, 6.1, 6.6, '#bae6fd');
    for (const df of [-0.46, 0.14]) {
      obox(ctx, axis, L * df - 0.004, L * df + 0.004, -W - 0.004, W + 0.004, 3.0, 6.5, '#64748b');
    }
    obox(ctx, axis, nose[0], nose[1], -W * 0.36, W * 0.36, 4.0, 4.6, '#22d3ee');
  } else { // hst
    obox(ctx, axis, -L, L, -W, W, 2.6, 6.2, '#f8fafc', '#e5e7eb');
    obox(ctx, axis, -L * 0.65, L * 0.65, -W - 0.004, W + 0.004, 3.0, 4.2, '#dc2626');
    obox(ctx, axis, -L * 0.65, L * 0.65, -W - 0.004, W + 0.004, 5.6, 6.6, GLASS);
    const nose = s > 0 ? [L * 0.66, L] : [-L, -L * 0.66];
    obox(ctx, axis, nose[0], nose[1], -W * 0.62, W * 0.62, 2.6, 5.8, '#f8fafc', '#fef3c7');
    obox(ctx, axis, nose[0] + 0.018 * s, nose[1], -W * 0.52, W * 0.52, 5.8, 7.4, '#dbeafe');
    obox(ctx, axis, nose[0] + 0.022 * s, nose[1], -W * 0.36, W * 0.36, 6.6, 7.2, '#f8fafc');
    for (const df of [-0.52, 0.0, 0.48]) {
      obox(ctx, axis, L * df - 0.004, L * df + 0.004, -W - 0.004, W + 0.004, 2.8, 6.0, '#cbd5e1');
    }
    obox(ctx, axis, nose[0], nose[1], -W * 0.42, W * 0.42, 6.4, 6.9, '#dc2626');
    obox(ctx, axis, -L * 0.9, L * 0.9, -W * 0.86, W * 0.86, 2.6, 3.2, '#1f2937');
  }
  lamp(ctx, axis, s, L, -W * 0.62, -W * 0.22, 4.2, 5.8, '#fef9c3');
  lamp(ctx, axis, s, L, W * 0.22, W * 0.62, 4.2, 5.8, '#fef9c3');
  lamp(ctx, axis, -s, L, -W * 0.62, -W * 0.22, 4.2, 5.4, '#ef4444');
  lamp(ctx, axis, -s, L, W * 0.22, W * 0.62, 4.2, 5.4, '#ef4444');
}

/**
 * Metro car (Moskva 81-765 style): dark blue body, white band, line-colour stripe.
 * @param {string} line '#RRGGBB' line colour or null
 */
export function drawMetroCar(ctx, axis, s, line, isEngine) {
  const L = 0.23, W = 0.068;
  chassis(ctx, axis, L, W, '#222');
  const body = '#1e3a8a';
  const stripe = line && /^#[0-9a-fA-F]{6}$/.test(line) ? line : '#dc2626';
  obox(ctx, axis, -L, L, -W, W, 2.6, 11.4, body, '#334155');
  obox(ctx, axis, -L, L, -W - 0.004, W + 0.004, 5.6, 7.0, '#f8fafc');
  obox(ctx, axis, -L, L, -W - 0.004, W + 0.004, 2.6, 3.4, stripe);
  obox(ctx, axis, -L, L, -W, W, 11.4, 11.9, '#475569');
  // window rows
  obox(ctx, axis, -L * 0.92, L * 0.92, -W - 0.004, W + 0.004, 7.4, 9.9, GLASS);
  for (let i = 0; i < 5; i++) {
    const a = -L * 0.78 + i * L * 0.39;
    obox(ctx, axis, a - 0.012, a + 0.012, -W - 0.004, W + 0.004, 7.4, 9.9, body);
  }
  // doors
  obox(ctx, axis, -L * 0.08, L * 0.08, -W - 0.004, W + 0.004, 3.6, 9.6, '#1e293b');
  if (isEngine) {
    const nose = s > 0 ? [L * 0.86, L] : [-L, -L * 0.86];
    obox(ctx, axis, nose[0], nose[1], -W * 0.92, W * 0.92, 2.6, 10.8, '#0f172a', '#1e293b');
    obox(ctx, axis, nose[0] + 0.01 * s, nose[1], -W * 0.72, W * 0.72, 5.8, 9.4, '#dbeafe');
  }
  lamp(ctx, axis, s, L, -W * 0.52, W * 0.52, 4.2, 5.4, '#fef9c3');
  lamp(ctx, axis, -s, L, -W * 0.52, W * 0.52, 4.2, 5.4, '#ef4444');
}

/**
 * Wagon chosen by cargo: passenger coach (RZD green), mail van, tank, flat, box, cattle, hopper.
 * @param {string} cargo
 * @param {number} fill 0..1
 */
const LIQUID_WAGON_MODELS = new Set(['wag_tanker', 'wag_water', 'wag_cola', 'wag_plastic']);
const LIQUID_WAGON_CARGOS = new Set(['OIL', 'WATER', 'COLA', 'PLASTIC']);
const VAN_WAGON_MODELS = new Set([
  'wag_box', 'wag_crate', 'wag_fruit', 'wag_toys', 'wag_sweets', 'wag_batteries',
  'wag_fizzy', 'wag_candyfloss', 'wag_toffee', 'wag_bubbles', 'wag_diamonds', 'wag_rubber',
]);
const VAN_WAGON_CARGOS = new Set([
  'GOOD', 'FOOD', 'PAPR', 'FRUIT', 'TOYS', 'SWEETS', 'BATTERIES',
  'FIZZY_DRINKS', 'CANDYFLOSS', 'TOFFEE', 'BUBBLES', 'DIAMONDS', 'RUBBER',
]);

export function drawWagon(ctx, axis, s, cargo, fill, modelId = '') {
  const L = 0.225, W = 0.074;
  const mid = String(modelId || '');
  const isMaglev = /^wag_maglev_/.test(mid);
  const isMono = /^wag_mono_/.test(mid);
  if (isMaglev) {
    // Hover-skirted maglev underbody (no steel wheeled bogies)
    obox(ctx, axis, -L * 0.96, L * 0.96, -W * 0.86, W * 0.86, 1.4, 2.8, '#0f172a', '#1e293b');
    obox(ctx, axis, -L * 0.92, L * 0.92, -W * 0.88, W * 0.88, 1.6, 2.2, '#06b6d4');
  } else if (isMono) {
    // Straddle-beam monorail skirted underbody (no steel wheeled bogies)
    obox(ctx, axis, -L * 0.96, L * 0.96, -W * 0.92, W * 0.92, 1.2, 2.8, '#262b33', '#3a414c');
    obox(ctx, axis, -L * 0.92, L * 0.92, -W * 0.94, W * 0.94, 1.5, 2.0, '#d97706');
  } else {
    chassis(ctx, axis, L, W, '#222');
  }
  const isTanker = LIQUID_WAGON_CARGOS.has(cargo) || LIQUID_WAGON_MODELS.has(mid);
  const isBoxVan = VAN_WAGON_CARGOS.has(cargo) || VAN_WAGON_MODELS.has(mid);
  if (cargo === 'PASS') {
    obox(ctx, axis, -L, L, -W, W, 2.6, 10.4, isMaglev ? '#cbd5e1' : (isMono ? '#e2e8f0' : '#166534'), isMaglev ? '#e2e8f0' : (isMono ? '#f8fafc' : '#14532d'));
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 2.6, 3.3, '#e5e7eb');
    obox(ctx, axis, -L * 0.92, L * 0.92, -W - 0.004, W + 0.004, 6.2, 8.4, GLASS);
    obox(ctx, axis, -L * 0.92, L * 0.92, -W - 0.004, W + 0.004, 8.6, 9.3, '#d4af37');
    for (let i = 0; i < 4; i++) {
      const a = -L * 0.75 + i * L * 0.5;
      obox(ctx, axis, a - 0.01, a + 0.01, -W - 0.004, W + 0.004, 6.2, 8.4, '#14532d');
    }
  } else if (cargo === 'MAIL') {
    obox(ctx, axis, -L, L, -W, W, 2.6, 10.4, '#e2e8f0', '#cbd5e1');
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 5.2, 6.8, '#dc2626');
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 2.6, 3.4, '#1e3a8a');
    obox(ctx, axis, -L * 0.72, -L * 0.42, -W - 0.004, W + 0.004, 7.2, 9.2, GLASS);
  } else if (isTanker) {
    const tankCol = (cargo === 'WATER' || mid === 'wag_water') ? '#7dd3fc' : ((cargo === 'COLA' || mid === 'wag_cola') ? '#991b1b' : '#e5e7eb');
    obox(ctx, axis, -L * 0.92, L * 0.92, -W * 0.72, W * 0.72, 3.2, 10.4, tankCol, '#f8fafc');
    obox(ctx, axis, -L * 0.82, L * 0.82, -W * 0.62, W * 0.62, 7.2, 8.2, '#64748b');
    // saddle straps + dorsal sheen
    for (const sf of [-0.56, 0, 0.56]) {
      obox(ctx, axis, L * sf - 0.008, L * sf + 0.008, -W * 0.75, W * 0.75, 3.2, 10.55, '#475569');
    }
    obox(ctx, axis, -L * 0.86, L * 0.86, -W * 0.24, W * 0.24, 10.2, 10.55, '#f8fafc', '#ffffff');
    obox(ctx, axis, -L * 0.1, L * 0.1, -0.04, 0.04, 10.4, 11.4, '#475569');
    if (fill > 0) obox(ctx, axis, -L * 0.86, L * 0.86, -W * 0.52, W * 0.52, 3.6, 4.2 + 3.2 * fill, cargoColor(cargo));
  } else if (cargo === 'WOOD' || cargo === 'STEL' || cargo === 'BRICKS' || cargo === 'PREFAB' || cargo === 'CONCRETE' || cargo === 'BOARDS' || cargo === 'LUMBER') {
    obox(ctx, axis, -L, L, -W, W, 2.6, 3.8, '#3f3f46', '#52525b');
    if (fill > 0) {
      const zTop = 4.8 + 4.2 * fill;
      obox(ctx, axis, -L * 0.9, L * 0.9, -W * 0.82, W * 0.82, 3.8, zTop, cargoColor(cargo), '#a1a1aa');
      // Dark steel binding straps across flatbed cargo
      for (const sf of [-0.56, 0, 0.56]) {
        obox(ctx, axis, L * sf - 0.008, L * sf + 0.008, -W * 0.85, W * 0.85, 3.8, zTop + 0.25, '#1e293b', '#334155');
      }
    }
    for (const a of [-L * 0.96, L * 0.96]) obox(ctx, axis, a - 0.012, a + 0.012, -W - 0.004, W + 0.004, 3.8, 6.4, '#1f2937');
  } else if (cargo === 'LVST') {
    obox(ctx, axis, -L, L, -W, W, 2.6, 10.4, '#a16207', '#854d0e');
    obox(ctx, axis, -L, L, -W, W, 10.4, 11, '#78350f');
    for (let i = 0; i < 5; i++) { const a = -L * 0.82 + i * L * 0.41; obox(ctx, axis, a, a + 0.012, -W - 0.004, W + 0.004, 2.6, 10.4, '#422006'); }
  } else if (isBoxVan || cargo === 'GRAI') {
    obox(ctx, axis, -L, L, -W, W, 2.6, 11.2, '#b45309', '#92400e');
    obox(ctx, axis, -L, L, -W - 0.003, W + 0.003, 5.2, 9.2, '#7c2d12');
    // Corrugated vertical ribs + sunlit rib highlights + door framing
    for (let i = 0; i < 7; i++) {
      const a = -L * 0.86 + i * L * 0.286;
      obox(ctx, axis, a - 0.005, a + 0.005, -W - 0.004, W + 0.004, 2.8, 11.0, '#78350f');
      obox(ctx, axis, a + 0.005, a + 0.010, -W - 0.004, W + 0.004, 3.0, 10.8, '#d97706');
    }
    obox(ctx, axis, -L * 0.16, L * 0.16, -W - 0.004, W + 0.004, 3.2, 10.4, '#451a03');
    obox(ctx, axis, -L, L, -W, W, 11.2, 11.8, '#78350f');
    obox(ctx, axis, -L * 0.88, L * 0.88, -W * 0.22, W * 0.22, 11.8, 12.1, '#9ca3af');
  } else { // coal / ore hopper + side-stake ribs + faceted crown highlight
    obox(ctx, axis, -L, L, -W, W, 2.6, 6.4, '#4b5563', '#374151');
    for (const sf of [-0.72, -0.36, 0, 0.36, 0.72]) {
      obox(ctx, axis, L * sf - 0.006, L * sf + 0.006, -W - 0.004, W + 0.004, 2.7, 6.5, '#1f2937');
    }
    obox(ctx, axis, -L, L, -W * 0.96, W * 0.96, 6.4, 7, '#6b7280');
    if (fill > 0) {
      const col = cargoColor(cargo);
      const zHeap = 6.8 + 3.2 * fill;
      obox(ctx, axis, -L * 0.9, L * 0.9, -W * 0.86, W * 0.86, 6.4, zHeap, col);
      // Faceted mineral crown ridge highlight
      obox(ctx, axis, -L * 0.58, L * 0.58, -W * 0.42, W * 0.42, zHeap, zHeap + 0.9 * fill + 0.35, shade(col, 0.78), shade(col, 1.24));
    }
  }
  void s;
}
