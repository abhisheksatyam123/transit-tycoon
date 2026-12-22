/**
 * Vehicle segment sprites: locomotives, wagons, buses and trucks in 4 travel directions.
 * dir bit = travel direction: N=1 (y-1), E=2 (x+1), S=4 (y+1), W=8 (x-1).
 * `info` is the owning vehicle (modelId, id, kind, livery, metroLine) passed by the renderer;
 * without it the generic cargo-based look is used.
 */
import { playerVehicleColour, shade } from '../core/palette.js';
import { HALF_W, HALF_H } from '../core/iso.js';
import { makeSprite, SpriteCache } from './canvas.js';
import { orient, obox, shadow } from './iso3d.js';
import { setCargoColorMap, cargoColor } from './cargoColors.js';
import { drawBus, drawTrolley, drawTruck } from './buses.js';
import { drawTram } from './trams.js';
import { vectorVehicleSprite } from '../canvasArt/vehicles/vehicleArt.js';
import { drawEngine, drawMetroCar, drawWagon, ENGINE_FAMILY } from './trains.js';

const cache = new SpriteCache();
const SIZE = 56;

/** The 4 primitive animal-drawn road vehicle model IDs with dedicated canvas + SVG sprites. */
export const PRIMITIVE_VEHICLE_IDS = Object.freeze([
  'bullock_cart',
  'heavy_ox_wagon',
  'horse_cart',
  'horse_stagecoach',
]);
const PRIMITIVE_SET = new Set(PRIMITIVE_VEHICLE_IDS);
/** Primitive models not yet present in svg/vehicles/vehicleArt.js ANIMAL_MODELS (avoid modern truck/bus fallback). */
const CUSTOM_PRIMITIVE_ONLY = new Set(['heavy_ox_wagon', 'horse_stagecoach']);

/**
 * True when `modelId` is one of the 4 primitive animal-drawn road vehicles.
 * @param {string} modelId
 * @returns {boolean}
 */
export function isPrimitiveVehicle(modelId) {
  return PRIMITIVE_SET.has(modelId);
}

/** Truck body per model id. */
const TRUCK_BODY = { trk_tanker: 'tank', trk_bulk: 'bulk', trk_log: 'logs', trk_goods: 'box', trk_mail: 'box', trk_steel: 'flat', trk_cattle: 'cattle', trk_heavy: 'flat', trk_armoured: 'box', pack_mule: 'cattle', bullock_cart: 'cattle', ox_wagon: 'cattle', heavy_ox_wagon: 'cattle' };
const CAB_COLORS = ['#1e6fd9', '#f2c230', '#b91c1c', '#e5e7eb', '#166534'];
const BUS_VARIANT = { bus_city: 0, bus_express: 1, bus_modern: 2, bus_artic: 2 };
const STAGECOACH_GLASS = '#1e2a38';

/** Helper to draw an axis-aligned wooden wheel pair at given along-axis positions. */
function drawWoodWheels(ctx, axis, positions, W, r) {
  for (const a of positions) {
    for (const b of [-W, W]) {
      obox(ctx, axis, a - 0.022, a + 0.022, b - 0.011, b + 0.011, 0, r, '#3b2412', '#52341b');
      obox(ctx, axis, a - 0.01, a + 0.01, b - 0.013, b + 0.013, r * 0.35, r * 0.65, '#8b6a3e', '#a47e4d');
    }
  }
}

/**
 * Draw a draft animal (ox or horse) facing travel sign `s` (+1 or -1) along `axis`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {'u'|'v'} axis
 * @param {number} s
 * @param {number} ac center along travel axis
 * @param {number} bc center across travel axis
 * @param {string} col coat color
 * @param {{horns?:boolean, mane?:boolean, dark?:string}} [opts]
 */
function drawDraftAnimal(ctx, axis, s, ac, bc, col, opts = {}) {
  const dark = opts.dark || '#3b2412';
  const a0 = ac - 0.055;
  const a1 = ac + 0.055;
  // 4 legs
  for (const da of [-0.036, 0.036]) {
    for (const db of [-0.012, 0.012]) {
      obox(ctx, axis, ac + da - 0.006, ac + da + 0.006, bc + db - 0.006, bc + db + 0.006, 0, 2.5, shade(col, 0.78));
    }
  }
  // barrel body
  obox(ctx, axis, a0, a1, bc - 0.02, bc + 0.02, 2.4, 5.2, col, shade(col, 1.1));
  // neck + head at front (+s)
  const hn0 = s > 0 ? a1 - 0.012 : a0 - 0.032;
  const hn1 = s > 0 ? a1 + 0.032 : a0 + 0.012;
  obox(ctx, axis, hn0, hn1, bc - 0.014, bc + 0.014, 4.2, 6.8, col, shade(col, 1.08));
  const hd0 = s > 0 ? a1 + 0.018 : a0 - 0.052;
  const hd1 = s > 0 ? a1 + 0.052 : a0 - 0.018;
  obox(ctx, axis, hd0, hd1, bc - 0.011, bc + 0.011, 5.4, 7.1, shade(col, 0.94));
  if (opts.horns) {
    const ha = s > 0 ? a1 + 0.032 : a0 - 0.032;
    obox(ctx, axis, ha - 0.005, ha + 0.005, bc - 0.026, bc - 0.012, 6.8, 8.2, '#f3ead2', '#fffdf5');
    obox(ctx, axis, ha - 0.005, ha + 0.005, bc + 0.012, bc + 0.026, 6.8, 8.2, '#f3ead2', '#fffdf5');
  }
  if (opts.mane) {
    const ma = s > 0 ? a1 + 0.002 : a0 - 0.002;
    obox(ctx, axis, ma - 0.014, ma + 0.014, bc - 0.005, bc + 0.005, 5.0, 7.0, dark, dark);
  }
}

/**
 * Draw one of the 4 primitive animal-drawn vehicles in isometric 3D canvas space.
 * @param {CanvasRenderingContext2D} ctx
 * @param {'u'|'v'} axis
 * @param {number} s
 * @param {string} modelId
 * @param {string} cargo
 * @param {number} fill
 * @param {string|undefined} liv
 * @param {number} hv
 */
export function drawPrimitiveVehicle(ctx, axis, s, modelId, cargo, fill, liv, hv) {
  const q = Math.max(0, Math.min(1, fill || 0));
  const oxCol = hv % 2 ? '#e8dfd0' : '#8a5a2b';
  const horseCol = hv % 2 ? '#7c4a2a' : '#52301a';
  const bodyRange = (back, front) => (s > 0 ? [back, front] : [-front, -back]);

  if (modelId === 'heavy_ox_wagon') {
    const W = 0.072;
    shadow(ctx, axis, 0.25, W + 0.025);
    drawWoodWheels(ctx, axis, [-s * 0.16, -s * 0.02], W, 4.0);
    const [b0, b1] = bodyRange(-0.21, 0.03);
    // heavy oak undercarriage + slatted wooden wagon box
    obox(ctx, axis, b0, b1, -W, W, 2.2, 5.0, '#6d4c2d', '#86603b');
    // arched canvas wagon cover (off-white/cream linen with timber hoops)
    obox(ctx, axis, b0 + 0.008, b1 - 0.008, -W * 0.94, W * 0.94, 5.0, 9.6, '#ece4cc', '#f6f0de');
    obox(ctx, axis, b0 + 0.016, b1 - 0.016, -W * 0.72, W * 0.72, 9.6, 11.2, '#f2ead4', '#faf6ea');
    for (const frac of [-0.17, -0.09, -0.01]) {
      const a = s * frac;
      obox(ctx, axis, a - 0.006, a + 0.006, -W * 0.96, W * 0.96, 5.0, 10.2, '#8b7355', '#a38968');
    }
    if (q > 0) {
      const rear = s > 0 ? b0 - 0.004 : b1 - 0.026;
      obox(ctx, axis, rear, rear + 0.03, -W * 0.65, W * 0.65, 3.8, 3.8 + q * 3.8, cargoColor(cargo));
    }
    // timber drawbar + pair of heavy oxen
    const [sh0, sh1] = bodyRange(0.02, 0.15);
    obox(ctx, axis, sh0, sh1, -0.008, 0.008, 2.8, 3.5, '#4a3520');
    drawDraftAnimal(ctx, axis, s, s * 0.14, -0.036, oxCol, { horns: true });
    drawDraftAnimal(ctx, axis, s, s * 0.14, 0.036, oxCol, { horns: true });
    return;
  }

  if (modelId === 'horse_stagecoach') {
    const W = 0.07;
    const coachCol = liv && liv[0] === '#' ? liv : '#8b2635';
    shadow(ctx, axis, 0.25, W + 0.025);
    drawWoodWheels(ctx, axis, [-s * 0.15, -s * 0.01], W, 4.2);
    const [b0, b1] = bodyRange(-0.19, 0.02);
    // lower wooden chassis + lacquered stagecoach cabin
    obox(ctx, axis, b0, b1, -W * 0.9, W * 0.9, 2.4, 4.2, '#4a2a1a', '#5c3622');
    obox(ctx, axis, b0 + 0.01, b1 - 0.015, -W, W, 4.2, 9.6, coachCol, shade(coachCol, 1.1));
    // gold waist trim + dark passenger side windows
    obox(ctx, axis, b0 + 0.01, b1 - 0.015, -W - 0.003, W + 0.003, 5.4, 6.2, '#d4a23a', '#e8ba52');
    obox(ctx, axis, b0 + 0.03, b1 - 0.035, -W - 0.004, W + 0.004, 6.4, 8.6, STAGECOACH_GLASS);
    // roof + luggage rack + trunks
    obox(ctx, axis, b0 + 0.005, b1 - 0.01, -W * 0.95, W * 0.95, 9.6, 10.6, '#3b2214', '#4d2e1c');
    obox(ctx, axis, b0 + 0.035, b1 - 0.045, -W * 0.65, W * 0.65, 10.6, 12.2, '#7c4a2a', '#965d38');
    // front driver's box seat
    const [d0, d1] = bodyRange(0.0, 0.045);
    obox(ctx, axis, d0, d1, -W * 0.72, W * 0.72, 4.2, 7.6, '#4a2a1a', '#633a24');
    // harness shafts + pair of horses
    const [sh0, sh1] = bodyRange(0.03, 0.15);
    obox(ctx, axis, sh0, sh1, -0.007, 0.007, 2.9, 3.4, '#3b2412');
    drawDraftAnimal(ctx, axis, s, s * 0.145, -0.034, horseCol, { mane: true });
    drawDraftAnimal(ctx, axis, s, s * 0.145, 0.034, horseCol, { mane: true });
    return;
  }

  if (modelId === 'horse_cart') {
    const W = 0.058;
    shadow(ctx, axis, 0.21, W + 0.02);
    drawWoodWheels(ctx, axis, [-s * 0.08], W, 3.8);
    const [b0, b1] = bodyRange(-0.16, 0.01);
    obox(ctx, axis, b0, b1, -W, W, 2.4, 5.2, '#9a6b3b', '#b37f4a');
    if (q > 0) {
      obox(ctx, axis, b0 + 0.015, b1 - 0.035, -W * 0.78, W * 0.78, 5.0, 5.0 + q * 3.6, cargoColor(cargo));
    }
    const [seat0, seat1] = bodyRange(-0.02, 0.015);
    obox(ctx, axis, seat0, seat1, -W * 0.85, W * 0.85, 5.0, 6.8, '#5c3a1e', '#754b27');
    const [sh0, sh1] = bodyRange(0.0, 0.12);
    obox(ctx, axis, sh0, sh1, -0.022, -0.014, 2.8, 3.3, '#4a3520');
    obox(ctx, axis, sh0, sh1, 0.014, 0.022, 2.8, 3.3, '#4a3520');
    drawDraftAnimal(ctx, axis, s, s * 0.115, 0, horseCol, { mane: true });
    return;
  }

  // Default primitive: bullock_cart (two-wheel wooden cart pulled by a pair of oxen)
  const W = 0.062;
  shadow(ctx, axis, 0.22, W + 0.02);
  drawWoodWheels(ctx, axis, [-s * 0.085], W, 4.0);
  const [b0, b1] = bodyRange(-0.17, 0.01);
  obox(ctx, axis, b0, b1, -W, W, 2.4, 4.8, '#8b6a3e', '#a47e4d');
  if (q > 0) {
    obox(ctx, axis, b0 + 0.015, b1 - 0.015, -W * 0.8, W * 0.8, 4.6, 4.6 + q * 4.2, cargoColor(cargo));
  }
  const [sh0, sh1] = bodyRange(0.0, 0.13);
  obox(ctx, axis, sh0, sh1, -0.008, 0.008, 2.8, 3.4, '#4a3520');
  drawDraftAnimal(ctx, axis, s, s * 0.12, -0.032, oxCol, { horns: true });
  drawDraftAnimal(ctx, axis, s, s * 0.12, 0.032, oxCol, { horns: true });
}

/**
 * Pure standalone isometric SVG sprite for the 4 primitive animal-drawn vehicles
 * (`bullock_cart`, `heavy_ox_wagon`, `horse_cart`, `horse_stagecoach`).
 * Returns `null` for non-primitive model IDs.
 * @param {string} modelId
 * @param {number} [dir] direction bit (N=1, E=2, S=4, W=8)
 * @param {string} [cargo] cargo id
 * @param {number} [fill] 0..1
 * @param {string} [livery] optional '#rrggbb' livery colour
 * @returns {string|null}
 */
export function primitiveVehicleSvg(modelId, dir = 2, cargo = 'WOOD', fill = 0.5, livery = undefined) {
  if (!isPrimitiveVehicle(modelId)) return null;
  const d = dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
  const { axis, s } = orient(d);
  const q = Math.max(0, Math.min(1, Number(fill) || 0));
  const polys = [];
  const f1 = (n) => Math.round(n * 10) / 10;
  const proj = (u, v, z) => `${f1((u - v) * HALF_W)},${f1((u + v) * HALF_H - z)}`;
  const pushBox = (a0, a1, b0, b1, z0, z1, color, top) => {
    const [u0, u1, v0, v1] = axis === 'u' ? [a0, a1, b0, b1] : [b0, b1, a0, a1];
    const p1 = `${proj(u0, v1, z0)} ${proj(u1, v1, z0)} ${proj(u1, v1, z1)} ${proj(u0, v1, z1)}`;
    const p2 = `${proj(u1, v0, z0)} ${proj(u1, v1, z0)} ${proj(u1, v1, z1)} ${proj(u1, v0, z1)}`;
    const p3 = `${proj(u0, v0, z1)} ${proj(u1, v0, z1)} ${proj(u1, v1, z1)} ${proj(u0, v1, z1)}`;
    polys.push(`<polygon points="${p1}" fill="${shade(color, 0.85)}" stroke="#12171f" stroke-width="0.45"/>`);
    polys.push(`<polygon points="${p2}" fill="${shade(color, 0.66)}" stroke="#12171f" stroke-width="0.45"/>`);
    polys.push(`<polygon points="${p3}" fill="${top || shade(color, 1.1)}" stroke="#12171f" stroke-width="0.45"/>`);
  };
  const bodyRange = (back, front) => (s > 0 ? [back, front] : [-front, -back]);
  const pushAnimal = (ac, bc, col, opts = {}) => {
    pushBox(ac - 0.055, ac + 0.055, bc - 0.02, bc + 0.02, 2.4, 5.2, col);
    const hd0 = s > 0 ? ac + 0.045 : ac - 0.088;
    const hd1 = s > 0 ? ac + 0.088 : ac - 0.045;
    pushBox(hd0, hd1, bc - 0.012, bc + 0.012, 4.6, 7.0, shade(col, 0.94));
    if (opts.horns) {
      const ha = s > 0 ? ac + 0.068 : ac - 0.068;
      pushBox(ha - 0.006, ha + 0.006, bc - 0.026, bc + 0.026, 6.8, 8.0, '#f3ead2', '#fffdf5');
    }
    if (opts.mane) {
      const ma = s > 0 ? ac + 0.036 : ac - 0.036;
      pushBox(ma - 0.014, ma + 0.014, bc - 0.006, bc + 0.006, 5.0, 6.9, '#3b2412', '#3b2412');
    }
  };

  if (modelId === 'heavy_ox_wagon') {
    const W = 0.072;
    const [b0, b1] = bodyRange(-0.21, 0.03);
    pushBox(b0, b1, -W, W, 2.2, 5.0, '#6d4c2d', '#86603b');
    pushBox(b0 + 0.008, b1 - 0.008, -W * 0.94, W * 0.94, 5.0, 9.6, '#ece4cc', '#f6f0de');
    pushBox(b0 + 0.016, b1 - 0.016, -W * 0.72, W * 0.72, 9.6, 11.2, '#f2ead4', '#faf6ea');
    pushAnimal(s * 0.14, -0.036, '#8a5a2b', { horns: true });
    pushAnimal(s * 0.14, 0.036, '#e8dfd0', { horns: true });
  } else if (modelId === 'horse_stagecoach') {
    const W = 0.07;
    const coachCol = livery && livery[0] === '#' ? livery : '#8b2635';
    const [b0, b1] = bodyRange(-0.19, 0.02);
    pushBox(b0, b1, -W, W, 4.2, 9.6, coachCol, shade(coachCol, 1.1));
    pushBox(b0 + 0.025, b1 - 0.03, -W - 0.004, W + 0.004, 6.4, 8.6, STAGECOACH_GLASS, STAGECOACH_GLASS);
    pushBox(b0 + 0.03, b1 - 0.04, -W * 0.65, W * 0.65, 9.6, 12.0, '#7c4a2a', '#965d38');
    pushAnimal(s * 0.145, -0.034, '#7c4a2a', { mane: true });
    pushAnimal(s * 0.145, 0.034, '#52301a', { mane: true });
  } else if (modelId === 'horse_cart') {
    const W = 0.058;
    const [b0, b1] = bodyRange(-0.16, 0.01);
    pushBox(b0, b1, -W, W, 2.4, 5.2, '#9a6b3b', '#b37f4a');
    if (q > 0) pushBox(b0 + 0.015, b1 - 0.035, -W * 0.78, W * 0.78, 5.0, 5.0 + q * 3.6, cargoColor(cargo));
    pushAnimal(s * 0.115, 0, '#7c4a2a', { mane: true });
  } else {
    const W = 0.062;
    const [b0, b1] = bodyRange(-0.17, 0.01);
    pushBox(b0, b1, -W, W, 2.4, 4.8, '#8b6a3e', '#a47e4d');
    if (q > 0) pushBox(b0 + 0.015, b1 - 0.015, -W * 0.8, W * 0.8, 4.6, 4.6 + q * 4.2, cargoColor(cargo));
    pushAnimal(s * 0.12, -0.032, '#8a5a2b', { horns: true });
    pushAnimal(s * 0.12, 0.032, '#e8dfd0', { horns: true });
  }

  return `<svg class="veh-primitive" data-model="${modelId}" data-dir="${d}" viewBox="-28 -36 56 56" width="56" height="56" aria-hidden="true">${polys.join('')}</svg>`;
}

/**
 * Stable small int from a string and a number.
 * @param {string} str
 * @param {number} n
 * @returns {number}
 */
function hash2(str, n) {
  let h = n | 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  return ((Math.imul(h, 0x2c1b3c6d) ^ (h >>> 9)) >>> 0);
}

/**
 * Rail vehicle on the metro: has a metroLine or livery and is a train.
 * @param {any} info
 */
function isMetro(info) {
  return !!info && info.kind === 'train' && !!(info.metroLine || info.livery);
}

/**
 * Draw one segment body.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} part
 * @param {number} dir
 * @param {string} cargo
 * @param {number} fill
 * @param {any} info
 */
function drawPart(ctx, part, dir, cargo, fill, info, gc) {
  const { axis, s } = orient(dir);
  const mid = info && info.modelId ? info.modelId : '';
  const hv = hash2(mid || part, info && info.id !== undefined ? info.id : 0);
  const metro = isMetro(info);
  // player vehicles without a livery take the chosen company colour (palette.js); rivals always carry one
  // group livery (gc, from the renderer's group map) beats the company colour; rivals always carry their own
  // per-vehicle paint (setVehicleColour, player only) beats even a metro line livery
  const liv = info && info.colour && info.ownerId == null ? info.colour : info && info.livery && info.livery[0] === '#' ? info.livery : gc || (info && info.ownerId == null ? playerVehicleColour() || undefined : undefined);
  if ((part === 'truck' || part === 'bus') && isPrimitiveVehicle(mid)) {
    drawPrimitiveVehicle(ctx, axis, s, mid, cargo, fill, liv, hv);
    return;
  }
  if (part === 'loco') {
    if (metro) drawMetroCar(ctx, axis, s, liv, true);
    else drawEngine(ctx, axis, s, ENGINE_FAMILY[mid] || 'diesel', hv % 2);
  } else if (part === 'wagon') {
    if (metro) drawMetroCar(ctx, axis, s, liv, false);
    else drawWagon(ctx, axis, s, cargo, fill);
  } else if (part === 'bus') {
    if (info && info.roadType === 'tram') drawTram(ctx, axis, s, mid === 'tram_electric' || mid === 'tram_artic', liv);
    else if (info && info.livery === 'trolley') drawTrolley(ctx, axis, s, hv % 4);
    else drawBus(ctx, axis, s, BUS_VARIANT[mid] !== undefined ? BUS_VARIANT[mid] : 0, hv % 4, liv);
  } else {
    const body = TRUCK_BODY[mid] || (cargo === 'WOOD' ? 'logs' : cargo === 'LVST' ? 'cattle' : cargo === 'OIL' ? 'tank' : 'bulk');
    drawTruck(ctx, axis, s, body, cargo, fill, CAB_COLORS[hv % CAB_COLORS.length]);
  }
}

/**
 * Provide cargo colours (from core data) used for load indicators.
 * @param {Record<string,string>} map
 */
export function setCargoColors(map) {
  setCargoColorMap(map);
  cache.clear();
}

/**
 * Vehicle segment sprite.
 * @param {'loco'|'wagon'|'bus'|'truck'} part
 * @param {number} dir travel direction bit
 * @param {string} cargo cargo id
 * @param {number} fill 0..1 (quantised to quarters)
 * @param {any} [info] owning vehicle (optional)
 * @param {string} [gc] group livery colour '#rrggbb' (optional; overrides the company colour)
 * @param {number} [sec] articulated segment index (optional)
 * @param {number} [angleRad] continuous tile-space heading in radians (optional)
 * @returns {import('./canvas.js').Sprite}
 */
export function vehicleSprite(part, dir, cargo, fill, info, gc, sec, angleRad) {
  const mid = info && info.modelId ? info.modelId : '';
  if (!CUSTOM_PRIMITIVE_ONLY.has(mid)) {
    const v = vectorVehicleSprite(part, dir, cargo, fill, info, gc, sec, angleRad);
    if (v) return v;
  }
  const q = Math.round(Math.max(0, Math.min(1, fill || 0)) * 4) / 4;
  const d = dir === 1 || dir === 2 || dir === 4 || dir === 8 ? dir : 2;
  let vk = 0;
  if (info) vk = isMetro(info) ? 1000 + (hash2(info.livery || info.metroLine || '', 0) % 64) : hash2(mid || part, info.id | 0) % 4;
  const pc = info && info.ownerId == null && !(info.livery && info.livery[0] === '#') ? playerVehicleColour() : ''; // player colour choice is part of the key
  const key = `v:${part}:${d}:${cargo}:${q}:${mid}:${vk}:${pc}:${gc || ''}`;
  return cache.get(key, () => makeSprite(SIZE, SIZE, SIZE / 2, SIZE * 0.66, (ctx) => {
    drawPart(ctx, part, d, cargo, q, info, gc);
  }));
}
