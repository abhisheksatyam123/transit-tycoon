/**
 * Multi-Tile Scaled City Building Renderer (render-only; never mutates state).
 * Renders city buildings across 4 construction stages (excavation, foundation, frame, complete)
 * with isometric footprints scaled proportionally to w x h tiles and height scaled to floors * visualScale.
 * No imports from js/ui/.
 */
import { tileToScreen, HALF_W, HALF_H, TILE_W } from '../core/iso.js';
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { drawStyledBuilding } from './buildingStyles.js';
import { blit } from '../sprites/canvas.js';
import { getUtilitiesServicesSprite, UTILITIES_SMOKE_ANCHORS } from '../canvasArt/buildings/utilitiesServicesArt.js';
import { getCultureHospitalitySprite } from '../canvasArt/buildings/cultureHospitalityArt.js';
import { getTechEduSprite } from '../canvasArt/buildings/techEduArt.js';
import { vectorCivicSprite } from '../canvasArt/buildings/civicArt.js';
import { vectorCityResSprite } from '../canvasArt/buildings/cityResidentialArt.js';
import { vectorSupplyIndSprite, SUPPLY_SMOKE_ANCHORS, SUPPLY_IND_FOOTPRINTS } from '../canvasArt/buildings/supplyIndustryArt.js';
import { getSetting } from '../../simulation/core/settings.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { isHidePeopleSprites } from './streetLife.js';
import { KIND_SMOKE, KIND_DARK, KIND_STEAM_WISP, KIND_FOUNTAIN_SPRAY } from '../effects/particles.js';

/** Building catalog (static import; the bundler resolves it, unlike a runtime-built import path). */
const catalogById = CITY_BUILDING_BY_ID;

/** Stage name to numeric index mapping. */
const STAGE_MAP = {
  excavation: 0,
  foundation: 1,
  frame: 2,
  complete: 3,
};

/** Pixels of vertical extrusion per floor at visualScale = 1. */
const FLOOR_HEIGHT_PX = 9;

const CITY_HEATING_LIGHT_IDS = new Set(['heating_plant', 'district_heating_plant', 'heat_exchanger']);
const CITY_POWER_LIGHT_IDS = new Set([
  'power_plant',
  'coal_power_plant',
  'gas_power_plant',
  'nuclear_power_plant',
  'solar_plant',
  'wind_turbine',
  'hydro_plant',
  'geothermal_plant',
  'substation',
]);

/** Deterministic integer hash for building window lighting patterns. */
function drawEllipsePath(ctx, cx, cy, rx, ry) {
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  } else if (typeof ctx.translate === 'function' && typeof ctx.scale === 'function') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.restore();
  } else if (typeof ctx.arc === 'function') {
    ctx.arc(cx, cy, (rx + ry) * 0.5, 0, Math.PI * 2);
  }
}

function hashWinInt(a, b, c = 0) {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0);
}

/**
 * Shared cached lookup index for `state.cityBuildings` (byId & byCoord),
 * invalidated automatically when the array identity, length, or endpoints change.
 * Reused across cityBuildings.js, renderer/effects/colorGradePass.js, and renderer/effects/atmosphere.js.
 */
const _cityIdxCache = new WeakMap();
const EMPTY_CITY_INDEX = Object.freeze({ byId: null, byCoord: null });

export function getCityBuildingIndex(state) {
  const arr = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : null;
  if (!arr || arr.length === 0) return EMPTY_CITY_INDEX;
  const len = arr.length;
  const first = arr[0];
  const last = arr[len - 1];
  const cached = _cityIdxCache.get(arr);
  if (cached && cached.len === len && cached.first === first && cached.last === last) {
    return cached.idx;
  }
  const byId = new Map();
  const byCoord = new Map();
  for (let i = 0; i < len; i++) {
    const cb = arr[i];
    if (!cb) continue;
    if (cb.id != null) byId.set(cb.id, cb);
    const rx = cb.originX !== undefined ? cb.originX : cb.x;
    const ry = cb.originY !== undefined ? cb.originY : cb.y;
    if (typeof rx === 'number' && typeof ry === 'number') byCoord.set(`${rx},${ry}`, cb);
  }
  const idx = { byId, byCoord };
  _cityIdxCache.set(arr, { len, first, last, idx });
  return idx;
}

/**
 * Draw night window emissive dots directly aligned to a single completed city building
 * so foreground buildings naturally occlude background buildings' windows.
 */
const CITY_STOREFRONT_SPILL_IDS = new Set([
  'corner_shop', 'bakery_cafe', 'retail_strip', 'shopping_mall',
  'cinema_plaza', 'night_market', 'grand_hotel', 'resort_spa', 'concert_hall',
]);

export function drawCityBuildingNightWindows(ctx, b, ox, oy, meta, elev, darkness, state) {
  if (!ctx || !b || !(darkness > 0.25)) return;
  if (meta.stage < 3 || meta.floors <= 0 || meta.category === 'park') return;

  const { byId, byCoord } = getCityBuildingIndex(state);
  const rec = (byId && b.id != null ? byId.get(b.id) : null)
    || (byCoord ? byCoord.get(`${ox},${oy}`) : null);
  const recId = rec && rec.id != null ? rec.id : b.id;
  const powerByB = state && state.powerGrid && state.powerGrid.byBuilding ? state.powerGrid.byBuilding : null;
  const pwr = typeof b.powerRatio === 'number'
    ? b.powerRatio
    : (rec && typeof rec.powerRatio === 'number'
      ? rec.powerRatio
      : (recId != null && powerByB && typeof powerByB[recId] === 'number' ? powerByB[recId] : 1));
  if (pwr === 0) return;

  const bid = b.buildingId || (rec && rec.buildingId) || b.specId || '';
  const inactive = b.lastRan === false || (rec && rec.lastRan === false) || b.operational === false || (rec && rec.operational === false);

  const glowStrength = Math.min(1, (darkness - 0.25) / 0.6);
  const coreAlpha = +(0.55 + glowStrength * 0.40).toFixed(3);
  const haloAlpha = +(0.18 + glowStrength * 0.22).toFixed(3);
  let bCore = `rgba(255, 228, 132, ${coreAlpha})`;
  let bHalo = `rgba(255, 196, 78, ${haloAlpha})`;
  if (CITY_HEATING_LIGHT_IDS.has(bid)) {
    if (inactive) return;
    bCore = `rgba(253, 186, 116, ${coreAlpha})`;
    bHalo = `rgba(249, 115, 22, ${haloAlpha})`;
  } else if (CITY_POWER_LIGHT_IDS.has(bid)) {
    if (inactive) return;
    bCore = `rgba(186, 230, 253, ${coreAlpha})`;
    bHalo = `rgba(56, 189, 248, ${haloAlpha})`;
  } else if (bid === 'rail_construction_office') {
    bCore = `rgba(253, 224, 71, ${coreAlpha})`;
    bHalo = `rgba(245, 158, 11, ${haloAlpha})`;
  }

  const bw = meta.w;
  const bh = meta.h;
  const fp = projectFootprint(ox, oy, bw, bh, elev, 0.14);
  const rows = Math.min(8, Math.max(1, Math.round(meta.floors)));
  const colsW = Math.min(5, Math.max(2, bw + 1));
  const colsE = Math.min(5, Math.max(2, bh + 1));
  const baseZ = 7.5;
  const rowStep = 7.2;

  const pts = [];
  for (let r = 0; r < rows; r++) {
    const wz = baseZ + r * rowStep;
    // Left SW isometric facade (W -> S)
    for (let c = 0; c < colsW; c++) {
      if ((hashWinInt(ox * 13 + r, oy * 17 + c, r * 7 + c) % 5) === 0) continue;
      const t = 0.14 + 0.72 * ((c + 0.5) / colsW);
      const px = fp.W.x + (fp.S.x - fp.W.x) * t;
      const py = fp.W.y + (fp.S.y - fp.W.y) * t - wz;
      pts.push(px, py);
    }
    // Right SE isometric facade (S -> E)
    for (let c = 0; c < colsE; c++) {
      if ((hashWinInt(ox * 19 + r, oy * 23 + c, r * 11 + c + 31) % 5) === 0) continue;
      const t = 0.14 + 0.72 * ((c + 0.5) / colsE);
      const px = fp.S.x + (fp.E.x - fp.S.x) * t;
      const py = fp.S.y + (fp.E.y - fp.S.y) * t - wz;
      pts.push(px, py);
    }
  }

  // Warm sidewalk storefront spill for commercial & hospitality buildings
  const isStorefront = meta.category === 'commercial' || meta.category === 'hospitality'
    || CITY_STOREFRONT_SPILL_IDS.has(bid);
  if (isStorefront) {
    const outer = projectFootprint(ox, oy, bw, bh, elev, 0.02);
    const spillAlpha = +(0.22 * glowStrength).toFixed(3);
    ctx.fillStyle = `rgba(255, 206, 108, ${spillAlpha})`;
    // Front SW sidewalk apron strip
    ctx.beginPath();
    ctx.moveTo(fp.W.x + (fp.S.x - fp.W.x) * 0.1, fp.W.y + (fp.S.y - fp.W.y) * 0.1 - 0.5);
    ctx.lineTo(fp.W.x + (fp.S.x - fp.W.x) * 0.9, fp.W.y + (fp.S.y - fp.W.y) * 0.9 - 0.5);
    ctx.lineTo(outer.W.x + (outer.S.x - outer.W.x) * 0.92, outer.W.y + (outer.S.y - outer.W.y) * 0.92 + 1.5);
    ctx.lineTo(outer.W.x + (outer.S.x - outer.W.x) * 0.08, outer.W.y + (outer.S.y - outer.W.y) * 0.08 + 1.5);
    ctx.closePath();
    ctx.fill();
    // Front SE sidewalk apron strip
    ctx.beginPath();
    ctx.moveTo(fp.S.x + (fp.E.x - fp.S.x) * 0.1, fp.S.y + (fp.E.y - fp.S.y) * 0.1 - 0.5);
    ctx.lineTo(fp.S.x + (fp.E.x - fp.S.x) * 0.9, fp.S.y + (fp.E.y - fp.S.y) * 0.9 - 0.5);
    ctx.lineTo(outer.S.x + (outer.E.x - outer.S.x) * 0.92, outer.S.y + (outer.E.y - outer.S.y) * 0.92 + 1.5);
    ctx.lineTo(outer.S.x + (outer.E.x - outer.S.x) * 0.08, outer.S.y + (outer.E.y - outer.S.y) * 0.08 + 1.5);
    ctx.closePath();
    ctx.fill();
  }

  if (!pts.length) return;

  ctx.fillStyle = bHalo;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    ctx.moveTo(pts[i] + 2.8, pts[i + 1]);
    ctx.arc(pts[i], pts[i + 1], 2.8, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.fillStyle = bCore;
  for (let i = 0; i < pts.length; i += 2) {
    ctx.fillRect(pts[i] - 1.3, pts[i + 1] - 1.0, 2.6, 2.0);
  }
}

/** Default palettes per building category when colors are omitted. */
const CATEGORY_PALETTES = {
  residential: { wall: '#d9cbb8', roof: '#9a5b44', accent: '#64748b' },
  commercial: { wall: '#94a3b8', roof: '#475569', accent: '#38bdf8' },
  office: { wall: '#9fb3c8', roof: '#334155', accent: '#60a5fa' },
  civic: { wall: '#e2dcd0', roof: '#5b7c8d', accent: '#3b82f6' },
  industrial: { wall: '#b87a5e', roof: '#52525b', accent: '#f59e0b' },
  park: { wall: '#4f9d4a', roof: '#3f8340', accent: '#d6cfc2' },
  utilities: { wall: '#cbd5e1', roof: '#1e3a5f', accent: '#38bdf8' },
  services: { wall: '#d6c7b8', roof: '#7f1d1d', accent: '#3b82f6' },
  culture: { wall: '#f1f5f9', roof: '#334155', accent: '#f59e0b' },
  hospitality: { wall: '#f5e6d3', roof: '#9a3412', accent: '#fbbf24' },
  tech_edu: { wall: '#e2e8f0', roof: '#1e293b', accent: '#06b6d4' },
};

/** Clean fallback palettes for Track 17A Republic buildings when no dedicated SVG is registered. */
const FALLBACK_BUILDING_PALETTES = {
  logging_camp: { wall: '#8c6239', roof: '#4d3319', accent: '#65a30d' },
  heating_plant: { wall: '#9ca3af', roof: '#7f1d1d', accent: '#f97316' },
  technical_services_office: { wall: '#cbd5e1', roof: '#b45309', accent: '#f59e0b' },
  gas_station: { wall: '#f8fafc', roof: '#dc2626', accent: '#facc15' },
  repair_workshop: { wall: '#94a3b8', roof: '#334155', accent: '#f97316' },
  heat_exchanger: { wall: '#cbd5e1', roof: '#475569', accent: '#fb923c' },
  rail_construction_office: { wall: '#475569', roof: '#1e293b', accent: '#f59e0b' },
};

/**
 * Adjust a hex color's brightness by delta (-1..+1). Falls back to input if non-hex.
 * @param {string} hex
 * @param {number} delta
 * @returns {string}
 */
function shadeHex(hex, delta) {
  if (typeof hex !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return hex || '#94a3b8';
  let h = hex.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  const adj = (c) => Math.max(0, Math.min(255, Math.round(c + 255 * delta)));
  const r = adj((n >> 16) & 255);
  const g = adj((n >> 8) & 255);
  const b = adj(n & 255);
  return `rgb(${r},${g},${b})`;
}

/**
 * Resolve building metadata gracefully from tile.building, optional embedded spec, or CITY_BUILDING_BY_ID.
 * @param {any} b
 * @param {Record<string, any>|null} [catalog]
 * @returns {{w:number,h:number,floors:number,visualScale:number,category:string,colors:{wall:string,roof:string,accent:string},stage:number}}
 */
export function resolveCityBuildingMeta(b, catalog = null) {
  const dict = catalog || catalogById;
  const specId = b && (b.buildingId || b.specId || b.id);
  const spec = (b && b.spec) || (dict && specId ? dict[specId] : null) || null;

  const w = Math.max(1, Math.round(Number(b?.w ?? spec?.w ?? 1)) || 1);
  const h = Math.max(1, Math.round(Number(b?.h ?? spec?.h ?? 1)) || 1);

  const rawFloors = b?.floors !== undefined ? b.floors : (spec?.floors !== undefined ? spec.floors : 2);
  const floors = Math.max(0, Number.isFinite(Number(rawFloors)) ? Number(rawFloors) : 2);

  const rawScale = b?.visualScale ?? spec?.visualScale ?? 1;
  const visualScale = Number(rawScale) > 0 ? Number(rawScale) : 1;

  const category = String(b?.category || spec?.category || (floors === 0 ? 'park' : 'residential'));
  const basePalette = (specId && FALLBACK_BUILDING_PALETTES[specId])
    || CATEGORY_PALETTES[category]
    || CATEGORY_PALETTES.residential;
  const bColors = b?.colors || {};
  const sColors = spec?.colors || {};
  const colors = {
    wall: bColors.wall || sColors.wall || basePalette.wall,
    roof: bColors.roof || sColors.roof || basePalette.roof,
    accent: bColors.accent || sColors.accent || basePalette.accent,
  };

  let stage = 3;
  if (typeof b?.stage === 'number' && Number.isFinite(b.stage)) {
    stage = Math.max(0, Math.min(3, Math.floor(b.stage)));
  } else if (typeof b?.stage === 'string' && STAGE_MAP[b.stage] !== undefined) {
    stage = STAGE_MAP[b.stage];
  }

  const style = b?.style ?? spec?.style ?? null;
  return { w, h, floors, visualScale, category, style, colors, stage };
}

/**
 * Project the 4 isometric footprint corners [N, E, S, W] spanning (ox, oy) to (ox + w - 1, oy + h - 1).
 * @param {number} ox
 * @param {number} oy
 * @param {number} w
 * @param {number} h
 * @param {number} elev
 * @param {number} [inset=0]
 * @returns {{N:{x:number,y:number},E:{x:number,y:number},S:{x:number,y:number},W:{x:number,y:number}}}
 */
export function projectFootprint(ox, oy, w, h, elev, inset = 0) {
  const insX = Math.min(inset, w * 0.35);
  const insY = Math.min(inset, h * 0.35);
  const N = tileToScreen(ox - 0.5 + insX, oy - 0.5 + insY, elev);
  const E = tileToScreen(ox + w - 0.5 - insX, oy - 0.5 + insY, elev);
  const S = tileToScreen(ox + w - 0.5 - insX, oy + h - 0.5 - insY, elev);
  const W = tileToScreen(ox - 0.5 + insX, oy + h - 0.5 - insY, elev);
  return { N, E, S, W };
}

/** Linear interpolation between two 2D screen points. */
function lerpPt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Bilinear interpolation inside a footprint quad (u along N->E / w-axis, v along N->W / h-axis). */
function quadPt(fp, u, v, dy = 0) {
  const top = lerpPt(fp.N, fp.E, u);
  const bot = lerpPt(fp.W, fp.S, u);
  return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v - dy };
}

/** Draw a closed polygon from an array of {x,y} points. */
function fillStrokePoly(ctx, pts, fill, stroke = null, lineWidth = 1) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/** Draw a single yellow/black corner safety post with pulsing amber beacon at screen point (x, y). */
function drawSafetyPost(ctx, x, y, pulse = 0.6) {
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x - 1.5, y - 8, 3, 8);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(x - 1.5, y - 8, 3, 2.5);
  ctx.fillRect(x - 1.5, y - 3.5, 3, 2);
  // Pulsing amber hazard beacon atop post
  ctx.fillStyle = `rgba(251, 191, 36, ${(0.25 + 0.35 * pulse).toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(x, y - 9.5, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(x, y - 9.5, 1.4, 0, Math.PI * 2);
  ctx.fill();
}

/** Draw stacked construction material / wooden pallet props at screen point (x, y). */
function drawMaterialPallet(ctx, x, y) {
  ctx.fillStyle = '#78350f';
  ctx.fillRect(x - 5, y - 1.5, 10, 1.5);
  ctx.fillStyle = '#b45309';
  ctx.fillRect(x - 4.5, y - 4.5, 9, 3);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(x - 3.5, y - 6.5, 7, 2);
}

/** Stage 0: Graded earth pad, excavated pit outline, yellow/black corner safety posts & material pallets. */
function drawStageExcavation(ctx, ox, oy, meta, elev, tick = 0, reduceMotion = false) {
  const pad = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.04);
  fillStrokePoly(ctx, [pad.N, pad.E, pad.S, pad.W], '#8b6f4e', '#5c4630', 1);

  // Recessed excavation pit
  const pit = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.2);
  const depth = Math.min(7, 3 + Math.max(meta.w, meta.h));
  const pitN = { x: pit.N.x, y: pit.N.y + depth };
  const pitE = { x: pit.E.x, y: pit.E.y + depth };
  const pitS = { x: pit.S.x, y: pit.S.y + depth };
  const pitW = { x: pit.W.x, y: pit.W.y + depth };

  // Pit floor
  fillStrokePoly(ctx, [pit.N, pit.E, pit.S, pit.W], '#5e452b', '#3f2e1c', 1);
  // Inner recessed back walls (N->E and N->W visible inside pit)
  fillStrokePoly(ctx, [pit.N, pit.E, pitE, pitN], '#4d3822');
  fillStrokePoly(ctx, [pit.N, pit.W, pitW, pitN], '#3d2c1a');

  // Stacked material pallets near front corner
  const matPt = quadPt(pad, 0.82, 0.85);
  drawMaterialPallet(ctx, matPt.x, matPt.y);

  // Dashed caution perimeter around pit
  ctx.save();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(pad.N.x, pad.N.y - 4);
  ctx.lineTo(pad.E.x, pad.E.y - 4);
  ctx.lineTo(pad.S.x, pad.S.y - 4);
  ctx.lineTo(pad.W.x, pad.W.y - 4);
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  const phase = ((ox * 13 + oy * 19) % 32) * 0.2;
  const pulse = reduceMotion ? 0.6 : (0.5 + 0.5 * Math.sin((tick || 0) * 0.22 + phase));
  // Corner safety posts with pulsing amber beacons
  drawSafetyPost(ctx, pad.N.x, pad.N.y, pulse);
  drawSafetyPost(ctx, pad.E.x, pad.E.y, pulse);
  drawSafetyPost(ctx, pad.W.x, pad.W.y, pulse);
  drawSafetyPost(ctx, pad.S.x, pad.S.y, pulse);
}

/** Draw a concrete foundation slab with side thickness. */
function drawFoundationSlab(ctx, ox, oy, meta, elev, slabH = 4) {
  const lot = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.03);
  fillStrokePoly(ctx, [lot.N, lot.E, lot.S, lot.W], '#7c6a56', '#5a4c3d', 0.8);

  const base = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.1);
  const top = {
    N: { x: base.N.x, y: base.N.y - slabH },
    E: { x: base.E.x, y: base.E.y - slabH },
    S: { x: base.S.x, y: base.S.y - slabH },
    W: { x: base.W.x, y: base.W.y - slabH },
  };
  // Left & right slab rims
  fillStrokePoly(ctx, [base.W, base.S, top.S, top.W], '#8b95a1', '#64748b', 0.8);
  fillStrokePoly(ctx, [base.S, base.E, top.E, top.S], '#a3adb8', '#64748b', 0.8);
  // Concrete top
  fillStrokePoly(ctx, [top.N, top.E, top.S, top.W], '#cbd5e1', '#64748b', 0.9);
  return { base, top };
}

/** Stage 1: Concrete foundation slab scaled to w x h, rebar grid lines, construction barrier, pallets & beacons. */
function drawStageFoundation(ctx, ox, oy, meta, elev, tick = 0, reduceMotion = false) {
  const { base, top } = drawFoundationSlab(ctx, ox, oy, meta, elev, 4);

  // Rebar grid lines across top slab
  const cols = Math.max(2, meta.w * 3);
  const rows = Math.max(2, meta.h * 3);
  ctx.strokeStyle = '#6b4f3b';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let i = 1; i < cols; i++) {
    const t = i / cols;
    const p0 = lerpPt(top.N, top.E, t);
    const p1 = lerpPt(top.W, top.S, t);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  for (let j = 1; j < rows; j++) {
    const t = j / rows;
    const p0 = lerpPt(top.N, top.W, t);
    const p1 = lerpPt(top.E, top.S, t);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  ctx.stroke();

  // Construction barrier along front-facing W->S and S->E edges
  const drawBarrierEdge = (pA, pB, segs) => {
    for (let i = 0; i < segs; i++) {
      const a = lerpPt(pA, pB, i / segs);
      const b = lerpPt(pA, pB, (i + 1) / segs);
      ctx.strokeStyle = i % 2 === 0 ? '#f97316' : '#f8fafc';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 2);
      ctx.lineTo(b.x, b.y - 2);
      ctx.stroke();
    }
  };
  drawBarrierEdge(base.W, base.S, Math.max(2, meta.w * 2));
  drawBarrierEdge(base.S, base.E, Math.max(2, meta.h * 2));

  // Stacked pallet props on slab + pulsing amber corner beacons
  const palletPt = quadPt(top, 0.25, 0.72);
  drawMaterialPallet(ctx, palletPt.x, palletPt.y);
  const phase = ((ox * 11 + oy * 23) % 32) * 0.2;
  const pulse = reduceMotion ? 0.6 : (0.5 + 0.5 * Math.sin((tick || 0) * 0.22 + phase));
  drawSafetyPost(ctx, base.W.x, base.W.y, pulse);
  drawSafetyPost(ctx, base.E.x, base.E.y, pulse);
}

/** Draw an animated rotating yellow tower crane mounted at top center of the frame. */
function drawTowerCrane(ctx, cx, cy, tick, span) {
  const mastH = Math.max(18, Math.min(34, 16 + span * 5));
  const jibLen = Math.max(16, Math.min(38, 12 + span * 8));
  const counterLen = jibLen * 0.36;
  const angle = isReduceMotion() ? 0.5 : (((tick || 0) * 0.045) % (Math.PI * 2));

  // Isometric horizontal jib vector
  const jx = Math.cos(angle) * jibLen;
  const jy = Math.sin(angle) * jibLen * 0.5;
  const topY = cy - mastH;

  // Yellow lattice mast
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, topY);
  ctx.stroke();

  // Mast dark outline/rungs
  ctx.strokeStyle = '#854d0e';
  ctx.lineWidth = 0.8;
  for (let y = cy - 4; y > topY + 2; y -= 5) {
    ctx.beginPath();
    ctx.moveTo(cx - 2, y);
    ctx.lineTo(cx + 2, y);
    ctx.stroke();
  }

  // Operator cab
  ctx.fillStyle = '#facc15';
  ctx.fillRect(cx - 3, topY + 1, 6, 4);

  // Rotating jib + counter-jib
  const tipX = cx + jx;
  const tipY = topY + jy;
  const backX = cx - (jx / jibLen) * counterLen;
  const backY = topY - (jy / jibLen) * counterLen;

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(backX, backY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();

  // Apex tie-back cables
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(cx, topY - 6);
  ctx.lineTo(tipX, tipY);
  ctx.moveTo(cx, topY - 6);
  ctx.lineTo(backX, backY);
  ctx.stroke();

  // Counterweight block
  ctx.fillStyle = '#475569';
  ctx.fillRect(backX - 2.5, backY - 1.5, 5, 3.5);

  // Dangling hoist cable + hook
  const hookX = cx + jx * 0.72;
  const hookY = topY + jy * 0.72;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(hookX, hookY);
  ctx.lineTo(hookX, hookY + 11);
  ctx.stroke();
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(hookX - 1.5, hookY + 10, 3, 2.5);
}

/** Stage 2: Multi-story steel beam skeleton, horizontal floor decks, and animated rotating yellow tower crane. */
function drawStageFrame(ctx, ox, oy, meta, elev, tick) {
  const { top } = drawFoundationSlab(ctx, ox, oy, meta, elev, 4);
  const frameFloors = Math.max(1, Math.round(meta.floors));
  const totalH = Math.max(12, Math.round(frameFloors * FLOOR_HEIGHT_PX * meta.visualScale));
  const deckCount = Math.min(10, Math.max(1, frameFloors));
  const stepH = totalH / deckCount;

  // Draw horizontal floor decks back-to-front / bottom-to-top
  for (let f = 1; f <= deckCount; f++) {
    const dy = f * stepH;
    const dN = { x: top.N.x, y: top.N.y - dy };
    const dE = { x: top.E.x, y: top.E.y - dy };
    const dS = { x: top.S.x, y: top.S.y - dy };
    const dW = { x: top.W.x, y: top.W.y - dy };
    fillStrokePoly(ctx, [dN, dE, dS, dW], 'rgba(148,163,184,0.42)', '#475569', 1);
  }

  // Vertical steel columns along perimeter
  const xSteps = Math.max(1, meta.w);
  const ySteps = Math.max(1, meta.h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  // Back edges (N->E and N->W)
  for (let i = 0; i <= xSteps; i++) {
    const p = lerpPt(top.N, top.E, i / xSteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  for (let j = 1; j <= ySteps; j++) {
    const p = lerpPt(top.N, top.W, j / ySteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  // Front edges (W->S and S->E)
  for (let i = 1; i <= xSteps; i++) {
    const p = lerpPt(top.W, top.S, i / xSteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  for (let j = 1; j < ySteps; j++) {
    const p = lerpPt(top.E, top.S, j / ySteps);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - totalH);
  }
  ctx.stroke();

  // Diagonal cross-bracing on front faces
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(top.W.x, top.W.y);
  ctx.lineTo(top.S.x, top.S.y - totalH);
  ctx.moveTo(top.S.x, top.S.y);
  ctx.lineTo(top.E.x, top.E.y - totalH);
  ctx.stroke();

  // Animated yellow tower crane on top center
  const center = quadPt(top, 0.5, 0.5, totalH);
  drawTowerCrane(ctx, center.x, center.y, tick, Math.max(meta.w, meta.h));
}

/** Draw a volumetric multi-cluster isometric park tree at screen coordinate (x, y). */
function drawParkTree(ctx, x, y, scale = 1) {
  const s = scale;
  // Ground shadow
  ctx.fillStyle = 'rgba(15,23,42,0.22)';
  ctx.beginPath();
  ctx.arc(x + 1.8 * s, y + 0.4 * s, 4.8 * s, 0, Math.PI * 2);
  ctx.fill();
  // Trunk with shaded bark edge
  ctx.fillStyle = '#6b4423';
  ctx.fillRect(x - 1.1 * s, y - 5.5 * s, 2.2 * s, 5.5 * s);
  ctx.fillStyle = '#452a14';
  ctx.fillRect(x - 1.1 * s, y - 5.5 * s, 0.8 * s, 5.2 * s);
  // Deep under-canopy shadow sub-lobes
  ctx.fillStyle = '#245928';
  ctx.beginPath();
  ctx.arc(x - 2.2 * s, y - 6.4 * s, 3.3 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2f7033';
  ctx.beginPath();
  ctx.arc(x + 2.2 * s, y - 6.6 * s, 3.1 * s, 0, Math.PI * 2);
  ctx.fill();
  // Mid-tone main foliage crown
  ctx.fillStyle = '#3f8c43';
  ctx.beginPath();
  ctx.arc(x, y - 7.8 * s, 4.3 * s, 0, Math.PI * 2);
  ctx.fill();
  // Sunlit upper-right rim-light leaf clusters
  ctx.fillStyle = '#5bb95e';
  ctx.beginPath();
  ctx.arc(x + 1.1 * s, y - 9.4 * s, 2.8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7cd175';
  ctx.beginPath();
  ctx.arc(x + 1.6 * s, y - 10.0 * s, 1.6 * s, 0, Math.PI * 2);
  ctx.fill();
}

/** Stage 3 (floors === 0): Landscaped green plaza with animated fountain, benches, flowerbeds & pedestrians. */
function drawCompletePark(ctx, ox, oy, meta, elev, tick = 0, reduceMotion = false) {
  const pad = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.03);
  // Stone border curb + grass turf
  fillStrokePoly(ctx, [pad.N, pad.E, pad.S, pad.W], '#b8b2a6', '#78716c', 1);
  const turf = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.09);
  fillStrokePoly(ctx, [turf.N, turf.E, turf.S, turf.W], meta.colors.wall || '#4f9d4a', '#3a7a36', 0.8);

  // Deterministic turf mottling patches
  for (let m = 0; m < 6; m++) {
    const mh = hashWinInt(ox, oy, 300 + m);
    const mu = 0.12 + ((mh % 76) / 100);
    const mv = 0.12 + (((mh >>> 7) % 76) / 100);
    if (Math.abs(mu - 0.5) < 0.16 || Math.abs(mv - 0.5) < 0.16) continue;
    const mp = quadPt(turf, mu, mv);
    ctx.fillStyle = (m & 1) ? 'rgba(134, 198, 94, 0.24)' : 'rgba(42, 92, 38, 0.20)';
    ctx.beginPath();
    drawEllipsePath(ctx, mp.x, mp.y, 4.4, 2.2);
    ctx.fill();
  }

  // Crisscrossed stone pathways with flagstone paver joints
  const pathColor = meta.colors.accent || '#d6cfc2';
  const band = 0.14;
  fillStrokePoly(ctx, [
    quadPt(turf, 0.5 - band, 0),
    quadPt(turf, 0.5 + band, 0),
    quadPt(turf, 0.5 + band, 1),
    quadPt(turf, 0.5 - band, 1),
  ], pathColor);
  fillStrokePoly(ctx, [
    quadPt(turf, 0, 0.5 - band),
    quadPt(turf, 1, 0.5 - band),
    quadPt(turf, 1, 0.5 + band),
    quadPt(turf, 0, 0.5 + band),
  ], pathColor);
  ctx.strokeStyle = 'rgba(100, 94, 84, 0.36)';
  ctx.lineWidth = 0.65;
  for (let j = 1; j <= 5; j++) {
    const t = j / 6;
    if (Math.abs(t - 0.5) < 0.15) continue;
    const a0 = quadPt(turf, 0.5 - band, t);
    const a1 = quadPt(turf, 0.5 + band, t);
    ctx.beginPath();
    ctx.moveTo(a0.x, a0.y);
    ctx.lineTo(a1.x, a1.y);
    ctx.stroke();
    const b0 = quadPt(turf, t, 0.5 - band);
    const b1 = quadPt(turf, t, 0.5 + band);
    ctx.beginPath();
    ctx.moveTo(b0.x, b0.y);
    ctx.lineTo(b1.x, b1.y);
    ctx.stroke();
  }

  // Flowerbed accents in quadrants
  const flowerColors = ['#f43f5e', '#fbbf24', '#a855f7', '#fb7185'];
  const flowerSpots = [
    { u: 0.34, v: 0.34 }, { u: 0.66, v: 0.34 },
    { u: 0.34, v: 0.66 }, { u: 0.66, v: 0.66 },
  ];
  for (let i = 0; i < flowerSpots.length; i++) {
    const fp = quadPt(turf, flowerSpots[i].u, flowerSpots[i].v);
    ctx.fillStyle = '#3f6212';
    ctx.beginPath();
    drawEllipsePath(ctx, fp.x, fp.y, 4.2, 2.3);
    ctx.fill();
    ctx.fillStyle = flowerColors[(ox + oy + i) % flowerColors.length];
    ctx.beginPath();
    ctx.arc(fp.x - 1.5, fp.y - 0.5, 1.1, 0, Math.PI * 2);
    ctx.arc(fp.x + 1.4, fp.y + 0.3, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4 wrought-iron corner park lamp posts at inner path intersections (0.5 ± 0.14 / ±0.36)
  for (const ls of [
    { u: 0.36, v: 0.36 },
    { u: 0.64, v: 0.36 },
    { u: 0.36, v: 0.64 },
    { u: 0.64, v: 0.64 },
  ]) {
    const lp = quadPt(turf, ls.u, ls.v);
    ctx.strokeStyle = '#23201c';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(lp.x, lp.y);
    ctx.lineTo(lp.x, lp.y - 6.5);
    ctx.stroke();
    ctx.fillStyle = '#f5d4a2';
    ctx.beginPath();
    ctx.arc(lp.x, lp.y - 7.0, 1.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wooden park benches flanking central plaza
  for (const bs of [{ u: 0.37, v: 0.54 }, { u: 0.63, v: 0.46 }]) {
    const bp = quadPt(turf, bs.u, bs.v);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(bp.x - 3.2, bp.y - 2.0, 6.4, 2.0);
    ctx.fillStyle = '#334155';
    ctx.fillRect(bp.x - 2.8, bp.y, 1.0, 1.4);
    ctx.fillRect(bp.x + 1.8, bp.y, 1.0, 1.4);
  }

  // Central plaza circle / animated fountain basin
  const center = quadPt(turf, 0.5, 0.5);
  const r = Math.min(12, 4 + Math.min(meta.w, meta.h) * 2.5);
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(center.x, center.y, r * 0.65, 0, Math.PI * 2);
  ctx.fill();

  // Expanding water ripple ring + animated fountain jet
  const tAnim = reduceMotion ? 0 : (tick || 0);
  const ripplePhase = reduceMotion ? 0.45 : ((tAnim * 0.04) % 1);
  ctx.strokeStyle = `rgba(224, 242, 254, ${(0.75 * (1 - ripplePhase)).toFixed(2)})`;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(center.x, center.y, r * (0.2 + 0.42 * ripplePhase), 0, Math.PI * 2);
  ctx.stroke();

  const jetH = reduceMotion ? 5.5 : (5.0 + Math.sin(tAnim * 0.25) * 1.4);
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(center.x, center.y);
  ctx.lineTo(center.x, center.y - jetH);
  ctx.stroke();
  ctx.fillStyle = '#f0f9ff';
  ctx.beginPath();
  ctx.arc(center.x, center.y - jetH, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // 2-4 deterministic strolling park pedestrians (omitted when people are aggregate resources)
  if (!isHidePeopleSprites()) {
    const pedColors = ['#dc2626', '#2563eb', '#d97706', '#059669'];
    const pedCount = 2 + ((hashWinInt(ox, oy, 71) % 3)); // 2..4
    for (let i = 0; i < pedCount; i++) {
      const ph = hashWinInt(ox, oy, 100 + i);
      const axisU = (i & 1) === 0;
      const prog = reduceMotion
        ? ((ph % 100) / 100)
        : (((ph % 100) / 100 + tAnim * 0.006 * ((i & 2) ? -1 : 1)) % 1 + 1) % 1;
      const u = axisU ? (0.14 + prog * 0.72) : (0.46 + ((ph % 7) - 3) * 0.015);
      const v = axisU ? (0.46 + ((ph % 7) - 3) * 0.015) : (0.14 + prog * 0.72);
      const pp = quadPt(turf, u, v);
      ctx.fillStyle = 'rgba(15,23,42,0.22)';
      ctx.beginPath();
      drawEllipsePath(ctx, pp.x + 0.5, pp.y + 0.5, 1.5, 0.8);
      ctx.fill();
      ctx.fillStyle = pedColors[ph % pedColors.length];
      ctx.fillRect(pp.x - 1, pp.y - 3.6, 2, 3.2);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(pp.x, pp.y - 4.4, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Distribute trees in the 4 quadrants (more trees for larger footprints)
  const treeCoords = [];
  const stepU = 1 / (meta.w + 1);
  const stepV = 1 / (meta.h + 1);
  for (let i = 1; i <= meta.w; i++) {
    for (let j = 1; j <= meta.h; j++) {
      const u = i * stepU;
      const v = j * stepV;
      if (Math.abs(u - 0.5) < 0.16 && Math.abs(v - 0.5) < 0.16) continue;
      treeCoords.push({ u, v });
    }
  }
  if (!treeCoords.length) {
    treeCoords.push({ u: 0.24, v: 0.24 }, { u: 0.76, v: 0.24 }, { u: 0.24, v: 0.76 }, { u: 0.76, v: 0.76 });
  }
  // Sort back-to-front by u+v
  treeCoords.sort((a, b) => (a.u + a.v) - (b.u + b.v));
  const treeScale = Math.min(1.25, 0.8 + meta.visualScale * 0.2);
  for (const tc of treeCoords) {
    const pt = quadPt(turf, tc.u, tc.v);
    drawParkTree(ctx, pt.x, pt.y, treeScale);
  }
}

/** Draw an isometric framed, recessed window grid with sills and sky glints on one facade. */
function drawFacadeWindows(ctx, botA, botB, topA, topB, cols, rows, windowColor, sillColor = '#e2e8f0') {
  if (cols <= 0 || rows <= 0) return;
  for (let r = 0; r < rows; r++) {
    const v0 = (r + 0.25) / (rows + 0.25);
    const v1 = (r + 0.78) / (rows + 0.25);
    for (let c = 0; c < cols; c++) {
      const u0 = (c + 0.22) / cols;
      const u1 = (c + 0.78) / cols;
      const b0 = lerpPt(botA, botB, u0);
      const b1 = lerpPt(botA, botB, u1);
      const t0 = lerpPt(topA, topB, u0);
      const t1 = lerpPt(topA, topB, u1);
      const p00 = lerpPt(b0, t0, v0);
      const p10 = lerpPt(b1, t1, v0);
      const p11 = lerpPt(b1, t1, v1);
      const p01 = lerpPt(b0, t0, v1);
      // Recessed window pane + subtle dark frame
      ctx.fillStyle = windowColor;
      ctx.strokeStyle = 'rgba(15,23,42,0.38)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(p10.x, p10.y);
      ctx.lineTo(p11.x, p11.y);
      ctx.lineTo(p01.x, p01.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Sky glint highlight across upper-left pane
      const g10 = lerpPt(p00, p10, 0.55);
      const g01 = lerpPt(p00, p01, 0.55);
      ctx.fillStyle = 'rgba(224,242,254,0.35)';
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(g10.x, g10.y);
      ctx.lineTo(g01.x, g01.y);
      ctx.closePath();
      ctx.fill();
      // Crisp lower sill
      ctx.strokeStyle = sillColor;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.lineTo(p10.x, p10.y);
      ctx.stroke();
    }
  }
}

/** The catalogue art of a completed building, if there is any; `front`: anchored on the front-most tile. */
function catalogSprite(newCatId, supplyVariant) {
  const utilSpr = newCatId && getUtilitiesServicesSprite(newCatId, newCatId === 'wind_turbine' ? { omitBlades: true } : null);
  const cultSpr = !utilSpr && newCatId && getCultureHospitalitySprite(newCatId);
  const techSpr = !utilSpr && !cultSpr && newCatId && getTechEduSprite(newCatId);
  const civicSpr = !utilSpr && !cultSpr && !techSpr && newCatId
    && vectorCivicSprite(newCatId, supplyVariant);
  const cityResSpr = !utilSpr && !cultSpr && !techSpr && !civicSpr && newCatId
    && vectorCityResSprite(newCatId, supplyVariant);
  const supplySpr = !utilSpr && !cultSpr && !techSpr && !civicSpr && !cityResSpr && newCatId
    && vectorSupplyIndSprite(newCatId, supplyVariant, { multi: true });
  const fallbackSpr = !utilSpr && !cultSpr && !techSpr && !civicSpr && !cityResSpr && !supplySpr
    ? (newCatId === 'logging_camp'
      ? vectorSupplyIndSprite('sawmill_plant', supplyVariant, { multi: true })
      : (newCatId === 'heating_plant' ? vectorSupplyIndSprite('power_plant', supplyVariant, { multi: true }) : null))
    : null;
  return {
    sprite: utilSpr || cultSpr || techSpr || civicSpr || cityResSpr || supplySpr || fallbackSpr,
    front: !!(utilSpr || cultSpr || techSpr || civicSpr || cityResSpr),
  };
}

/** Stage 3 (floors > 0): Isometric 3D extruded building with shaded facades, parapet, and window grid. */
function drawCompleteBuilding(ctx, ox, oy, meta, elev, tick = 0, b = null) {
  const newCatId = b && (b.buildingId || b.specId || b.id);
  const supplyVariant = b?.variant ?? ((ox * 7 + oy * 13) & 3);
  const found = catalogSprite(newCatId, supplyVariant);
  const catSpr = found.sprite;
  if (catSpr) {
    const frontAnchored = !!(found.front || catSpr.w > TILE_W || catSpr.frontAnchored);
    if (frontAnchored) {
      const pt = tileToScreen(ox + meta.w - 1, oy + meta.h - 1, elev);
      blit(ctx, catSpr, pt.x, pt.y);
    } else {
      const fp = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.06);
      const cx = (fp.N.x + fp.S.x) / 2;
      const cy = (fp.N.y + fp.S.y) / 2;
      blit(ctx, catSpr, cx, cy);
    }
    return true;
  }
  if (meta.style) {
    const fp = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.06);
    if (drawStyledBuilding(ctx, [fp.N, fp.E, fp.S, fp.W], meta, { tick, baseH: elev })) return;
  }
  // Directional cast shadow polygon offset toward (-0.08, +0.10), scaled gently by floors
  const shScale = 1 + Math.min(0.18, meta.floors * 0.02) * 3;
  const shPad = projectFootprint(ox - 0.08 * shScale, oy + 0.10 * shScale, meta.w, meta.h, elev, 0.04);
  fillStrokePoly(ctx, [shPad.N, shPad.E, shPad.S, shPad.W], 'rgba(15, 23, 42, 0.24)');

  // Sidewalk / lot base pad
  const lot = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.02);
  fillStrokePoly(ctx, [lot.N, lot.E, lot.S, lot.W], '#94a3b8', '#64748b', 0.8);

  const base = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.1);
  const pxH = Math.max(10, Math.round(meta.floors * FLOOR_HEIGHT_PX * meta.visualScale));
  const roof = {
    N: { x: base.N.x, y: base.N.y - pxH },
    E: { x: base.E.x, y: base.E.y - pxH },
    S: { x: base.S.x, y: base.S.y - pxH },
    W: { x: base.W.x, y: base.W.y - pxH },
  };

  const leftWall = shadeHex(meta.colors.wall, -0.18);
  const rightWall = shadeHex(meta.colors.wall, 0.06);
  const strokeCol = shadeHex(meta.colors.wall, -0.35);

  // Left (SW-facing: W -> S) shaded facade
  fillStrokePoly(ctx, [base.W, base.S, roof.S, roof.W], leftWall, strokeCol, 1);
  // Right (SE-facing: S -> E) lit facade
  fillStrokePoly(ctx, [base.S, base.E, roof.E, roof.S], rightWall, strokeCol, 1);

  // Staggered brick/mortar course strokes across both facades
  if (pxH >= 12) {
    const courses = Math.min(5, Math.max(2, Math.floor(pxH / 6)));
    ctx.strokeStyle = shadeHex(meta.colors.wall, -0.26);
    ctx.lineWidth = 0.55;
    for (let c = 0; c < courses; c++) {
      const vt = (c + 0.5) / courses;
      const u0 = ((c % 2) * 0.25) + 0.12;
      const u1 = Math.min(0.9, u0 + 0.32);
      const lA = lerpPt(lerpPt(base.W, roof.W, vt), lerpPt(base.S, roof.S, vt), u0);
      const lB = lerpPt(lerpPt(base.W, roof.W, vt), lerpPt(base.S, roof.S, vt), u1);
      ctx.beginPath();
      ctx.moveTo(lA.x, lA.y);
      ctx.lineTo(lB.x, lB.y);
      ctx.stroke();
      const rA = lerpPt(lerpPt(base.S, roof.S, vt), lerpPt(base.E, roof.E, vt), u0);
      const rB = lerpPt(lerpPt(base.S, roof.S, vt), lerpPt(base.E, roof.E, vt), u1);
      ctx.beginPath();
      ctx.moveTo(rA.x, rA.y);
      ctx.lineTo(rB.x, rB.y);
      ctx.stroke();
    }
  }

  // Stone plinth trim around base
  const plinthH = Math.min(3.5, Math.max(2, pxH * 0.16));
  const plS = { x: base.S.x, y: base.S.y - plinthH };
  const plW = { x: base.W.x, y: base.W.y - plinthH };
  const plE = { x: base.E.x, y: base.E.y - plinthH };
  fillStrokePoly(ctx, [base.W, base.S, plS, plW], '#78716c', '#57534e', 0.7);
  fillStrokePoly(ctx, [base.S, base.E, plE, plS], '#a8a29e', '#57534e', 0.7);

  // Window grids scaled to footprint width/depth and floor count
  const winRows = Math.min(14, Math.max(1, Math.round(meta.floors)));
  const leftCols = Math.min(10, Math.max(2, meta.w * 2));
  const rightCols = Math.min(10, Math.max(2, meta.h * 2));
  drawFacadeWindows(ctx, base.W, base.S, roof.W, roof.S, leftCols, winRows, shadeHex(meta.colors.accent, -0.12));
  drawFacadeWindows(ctx, base.S, base.E, roof.S, roof.E, rightCols, winRows, meta.colors.accent);

  // Ground-floor entrance door + awning on SE-facing facade
  const d0 = lerpPt(base.S, base.E, 0.36);
  const d1 = lerpPt(base.S, base.E, 0.64);
  const doorH = Math.min(7.5, Math.max(4.5, pxH * 0.32));
  fillStrokePoly(ctx, [d0, d1, { x: d1.x, y: d1.y - doorH }, { x: d0.x, y: d0.y - doorH }], '#334155', '#1e293b', 0.7);
  fillStrokePoly(ctx, [
    { x: d0.x - 1, y: d0.y - doorH },
    { x: d1.x + 1, y: d1.y - doorH },
    { x: d1.x + 3, y: d1.y - doorH + 2.4 },
    { x: d0.x - 1, y: d0.y - doorH + 2.4 },
  ], meta.colors.accent || '#dc2626', '#1e293b', 0.6);

  // Roof face + parapet rim
  const parapetH = Math.min(4, Math.max(2, Math.round(meta.visualScale * 2.5)));
  const parapetTop = {
    N: { x: roof.N.x, y: roof.N.y - parapetH },
    E: { x: roof.E.x, y: roof.E.y - parapetH },
    S: { x: roof.S.x, y: roof.S.y - parapetH },
    W: { x: roof.W.x, y: roof.W.y - parapetH },
  };
  fillStrokePoly(ctx, [roof.W, roof.S, parapetTop.S, parapetTop.W], shadeHex(meta.colors.roof, -0.15));
  fillStrokePoly(ctx, [roof.S, roof.E, parapetTop.E, parapetTop.S], shadeHex(meta.colors.roof, 0.05));
  fillStrokePoly(ctx, [parapetTop.N, parapetTop.E, parapetTop.S, parapetTop.W], meta.colors.roof, shadeHex(meta.colors.roof, -0.28), 1);

  // Inset inner roof terrace
  const innerRoof = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.18);
  const irPts = [
    { x: innerRoof.N.x, y: innerRoof.N.y - pxH - parapetH + 1 },
    { x: innerRoof.E.x, y: innerRoof.E.y - pxH - parapetH + 1 },
    { x: innerRoof.S.x, y: innerRoof.S.y - pxH - parapetH + 1 },
    { x: innerRoof.W.x, y: innerRoof.W.y - pxH - parapetH + 1 },
  ];
  fillStrokePoly(ctx, irPts, shadeHex(meta.colors.roof, -0.08), shadeHex(meta.colors.roof, -0.22), 0.7);

  // Rooftop HVAC / chimney details for < 4 floor buildings, or mechanical penthouse for 4+ floors
  if (meta.floors < 4) {
    const hvacBase = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.34);
    const lift = pxH + parapetH - 1;
    const hB = {
      N: { x: hvacBase.N.x, y: hvacBase.N.y - lift },
      E: { x: hvacBase.E.x, y: hvacBase.E.y - lift },
      S: { x: hvacBase.S.x, y: hvacBase.S.y - lift },
      W: { x: hvacBase.W.x, y: hvacBase.W.y - lift },
    };
    const hT = {
      N: { x: hB.N.x, y: hB.N.y - 3.2 },
      E: { x: hB.E.x, y: hB.E.y - 3.2 },
      S: { x: hB.S.x, y: hB.S.y - 3.2 },
      W: { x: hB.W.x, y: hB.W.y - 3.2 },
    };
    fillStrokePoly(ctx, [hB.W, hB.S, hT.S, hT.W], '#64748b');
    fillStrokePoly(ctx, [hB.S, hB.E, hT.E, hT.S], '#94a3b8');
    fillStrokePoly(ctx, [hT.N, hT.E, hT.S, hT.W], '#cbd5e1', '#475569', 0.6);
  }
  if (meta.floors >= 4) {
    const phBase = projectFootprint(ox, oy, meta.w, meta.h, elev, Math.min(meta.w, meta.h) * 0.32);
    const phH = Math.min(8, 3 + Math.floor(meta.floors / 3));
    const lift = pxH + parapetH - 1;
    const pB = {
      N: { x: phBase.N.x, y: phBase.N.y - lift },
      E: { x: phBase.E.x, y: phBase.E.y - lift },
      S: { x: phBase.S.x, y: phBase.S.y - lift },
      W: { x: phBase.W.x, y: phBase.W.y - lift },
    };
    const pT = {
      N: { x: pB.N.x, y: pB.N.y - phH },
      E: { x: pB.E.x, y: pB.E.y - phH },
      S: { x: pB.S.x, y: pB.S.y - phH },
      W: { x: pB.W.x, y: pB.W.y - phH },
    };
    fillStrokePoly(ctx, [pB.W, pB.S, pT.S, pT.W], shadeHex(meta.colors.roof, -0.2));
    fillStrokePoly(ctx, [pB.S, pB.E, pT.E, pT.S], shadeHex(meta.colors.roof, -0.05));
    fillStrokePoly(ctx, [pT.N, pT.E, pT.S, pT.W], shadeHex(meta.colors.roof, 0.08), shadeHex(meta.colors.roof, -0.25), 0.7);
  }
}

/**
 * Draw all visible multi-tile city buildings across construction stages 0..3.
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights instance with tileH(x, y)
 * @param {{x0:number,x1:number,y0:number,y1:number}} [range]
 */
/** Map a construction stallReason to a compact alert label. */
function buildingStallLabel(reason) {
  const r = String(reason || '').toLowerCase();
  if (r.includes('material')) return 'NO MAT';
  if (r.includes('office')) return 'NO CO';
  if (r.includes('worker') || r.includes('labor')) return 'NO CREW';
  if (r.includes('machinery') || r.includes('equip')) return 'NO EQP';
  return 'STALLED';
}

/**
 * Determine the highest-priority Republic ambient warning badge for a city building,
 * or null when operating normally.
 */
function republicBuildingAlert(state, b, rec, meta) {
  const src = rec || b;
  if (!src) return null;
  if (src.onFire === true || (b && b.onFire === true)) {
    return { text: '🔥 FIRE', bg: 'rgba(220,38,38,0.95)', border: '#fde047' };
  }
  if (meta.stage < 3) {
    const reason = (src.site && src.site.stallReason) || src.stallReason || (b.site && b.site.stallReason) || b.stallReason;
    if (reason) {
      return { text: buildingStallLabel(reason), bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
    }
    return null;
  }
  const id = src.id != null ? src.id : b.id;
  const powerByB = state.powerGrid && state.powerGrid.byBuilding;
  const pwr = typeof src.powerRatio === 'number'
    ? src.powerRatio
    : (id != null && powerByB && typeof powerByB[id] === 'number' ? powerByB[id] : 1);
  if (pwr === 0) {
    return { text: '⚡ NO PWR', bg: 'rgba(185,28,28,0.92)', border: '#fca5a5' };
  }
  const waterByB = state.waterNetwork && state.waterNetwork.byBuilding;
  const wat = typeof src.waterRatio === 'number'
    ? src.waterRatio
    : (id != null && waterByB && typeof waterByB[id] === 'number' ? waterByB[id] : 1);
  if (wat === 0) {
    return { text: '💧 DRY', bg: 'rgba(185,28,28,0.92)', border: '#fca5a5' };
  }
  const staffByB = state.workforce && state.workforce.byBuilding;
  const jobs = Number(src.jobs ?? b.jobs ?? 0);
  const staff = typeof src.staffingRatio === 'number'
    ? src.staffingRatio
    : (id != null && staffByB && typeof staffByB[id] === 'number' ? staffByB[id] : 1);
  if (jobs > 0 && staff === 0) {
    return { text: '👷 0%', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  const bTypeId = src.buildingId || (b && b.buildingId) || '';
  if (bTypeId === 'gas_station' && ((src.storage && src.storage.fuel) || 0) <= 0) {
    return { text: '⛽ EMPTY', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  if (bTypeId === 'repair_workshop' && ((src.storage && src.storage.steel) || 0) <= 0) {
    return { text: '🔧 NO PARTS', bg: 'rgba(180,83,9,0.92)', border: '#fcd34d' };
  }
  return null;
}

/** Draw a tiny crisp floating alert pill above a stalled city building. */
function drawAmbientAlertBadge(ctx, ox, oy, meta, elev, alert) {
  const cx = ox + (meta.w - 1) * 0.5;
  const cy = oy + (meta.h - 1) * 0.5;
  const p = tileToScreen(cx, cy, elev);
  const lift = meta.stage < 3
    ? 22
    : Math.max(18, Math.round(meta.floors * FLOOR_HEIGHT_PX * meta.visualScale) + 14);
  const ph = 13;
  ctx.font = 'bold 9px monospace';
  const tw = typeof ctx.measureText === 'function' ? ctx.measureText(alert.text).width : alert.text.length * 6;
  const pw = Math.max(34, Math.ceil(tw) + 8);
  const px = Math.round(p.x - pw / 2);
  const py = Math.round(p.y - lift - ph);

  ctx.fillStyle = alert.bg;
  ctx.strokeStyle = alert.border;
  ctx.lineWidth = 1;
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 3);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeRect(px, py, pw, ph);
  }
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(alert.text, p.x, py + ph / 2 + 0.5);
}

/**
 * Collect visible city buildings bucketed by south-most footprint diagonal `d = (ox + w - 1) + (oy + h - 1)`
 * for interleaved diagonal depth-sorting inside `renderer.js`.
 */
const BEACON_BUILDING_IDS = new Map([
  ['sky_residences', { z: 218, u: -1.18, v: -1.18, color: '#ef4444', glow: 'rgba(239,68,68,' }],
  ['mega_tower', { z: 238, u: -1.18, v: -1.18, color: '#ef4444', glow: 'rgba(239,68,68,' }],
  ['penthouse_condo', { z: 120, u: -0.64, v: -0.64, color: '#ef4444', glow: 'rgba(239,68,68,' }],
  ['police_hq', { z: 48, u: -0.5, v: -0.5, color: '#38bdf8', glow: 'rgba(56,189,248,' }],
  ['fire_station', { z: 54, u: -0.5, v: -0.5, color: '#ef4444', glow: 'rgba(239,68,68,' }],
  ['wind_turbine', { z: 86.5, u: -0.06, v: 0, color: '#ef4444', glow: 'rgba(239,68,68,' }],
  ['observatory', { z: 58, u: 0, v: 0, color: '#38bdf8', glow: 'rgba(56,189,248,' }],
]);

const PLAZA_PATRON_IDS = new Set([
  'corner_shop', 'bakery_cafe', 'retail_strip', 'shopping_mall',
  'cinema_plaza', 'night_market', 'art_museum', 'concert_hall',
  'grand_hotel', 'university', 'school',
]);
const PLAZA_COAT_COLORS = ['#c04438', '#2f659c', '#3b7c54', '#c9932c', '#6e4d8c', '#475569'];

const FLAGPOLE_SPECS = new Map([
  ['school', { u: -0.24, v: 0.36, z: 16, color: '#2563eb' }],
  ['police_station', { u: -0.22, v: 0.36, z: 19, color: '#1d4ed8' }],
  ['customs_house', { u: -0.26, v: 0.36, z: 22, color: '#b91c1c' }],
  ['university', { u: -0.35, v: 0.38, z: 24, color: '#7c2d12' }],
]);

const WATER_RIPPLE_SPECS = new Map([
  ['penthouse_condo', { u: -0.30, v: -0.22, z: 46, rx: 5.5, ry: 2.8 }],
  ['courtyard_apts', { u: -0.49, v: -0.49, z: 1.0, rx: 4.2, ry: 2.2 }],
  ['shopping_mall', { u: -0.25, v: 0.30, z: 1.0, rx: 5.0, ry: 2.5 }],
  ['art_museum', { u: -0.30, v: 0.32, z: 1.0, rx: 5.2, ry: 2.6 }],
  ['resort_spa', { u: -0.35, v: -0.10, z: 1.5, rx: 6.4, ry: 3.2 }],
  ['sky_residences', { u: -0.20, v: -0.20, z: 58, rx: 5.0, ry: 2.5 }],
  ['mega_tower', { u: -0.22, v: 0.34, z: 1.0, rx: 5.6, ry: 2.8 }],
]);

const HVAC_FAN_SPECS = new Map([
  ['office_block', { u: -0.22, v: -0.28, z: 52, r: 3.4 }],
  ['shopping_mall', { u: -0.42, v: -0.42, z: 25, r: 4.0 }],
  ['data_center', { u: -0.30, v: -0.26, z: 22, r: 3.8 }],
  ['hospital', { u: -0.38, v: -0.32, z: 38, r: 3.6 }],
  ['midrise_apts', { u: 0.14, v: -0.02, z: 44, r: 3.0 }],
]);

const MARQUEE_SPECS = new Map([
  ['cinema_plaza', { z: 11.5, color: 'rgba(251, 191, 36,', core: '#fef08a', count: 4 }],
  ['night_market', { z: 9.2, color: 'rgba(249, 115, 22,', core: '#fed7aa', count: 5 }],
  ['concert_hall', { z: 14.0, color: 'rgba(250, 204, 21,', core: '#fef9c3', count: 4 }],
]);

/**
 * Draw animated live props (wind turbine rotors, rooftop beacons, fluttering flags,
 * pool/fountain ripples, spinning HVAC fans, pulsing marquees, and plaza patrons)
 * on a completed city building, respecting reduceMotion and zoom LOD.
 */
export function drawCityBuildingLiveProps(ctx, b, ox, oy, meta, elev, tick = 0, reduceMotion = false, zoom = 1, darkness = 0) {
  if (!ctx || !b || !meta || meta.stage < 3) return;
  const bid = b.buildingId || b.specId || b.id || '';
  if (!bid) return;

  const front = tileToScreen(ox + meta.w - 1, oy + meta.h - 1, elev);
  const tTick = reduceMotion ? 0 : (tick || 0);
  const seed = hashWinInt(ox, oy, bid.length * 13 + meta.w * 7 + meta.h);

  // 1. Animated 3-blade wind turbine rotor
  if (bid === 'wind_turbine') {
    const hx = front.x + 0.19 * HALF_W;
    const hy = front.y + 0.19 * HALF_H - 78.5;
    const baseAngle = reduceMotion ? (-98 * Math.PI / 180) : (tTick * 0.085 + (ox * 0.7 + oy * 1.1));
    const bladeLen = 28;
    for (let i = 0; i < 3; i++) {
      const rad = baseAngle + (i * Math.PI * 2) / 3;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const nx = -dy;
      const ny = dx;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#3f4852';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(hx + nx * 2.1, hy + ny * 2.1);
      ctx.lineTo(hx + dx * 10 + nx * 2.8, hy + dy * 10 + ny * 2.8);
      ctx.lineTo(hx + dx * bladeLen, hy + dy * bladeLen);
      ctx.lineTo(hx + dx * 10 - nx * 1.1, hy + dy * 10 - ny * 1.1);
      ctx.lineTo(hx - nx * 1.4, hy - ny * 1.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Red aviation tip stripe
      ctx.fillStyle = '#cc2929';
      ctx.beginPath();
      ctx.moveTo(hx + dx * (bladeLen - 5.5) + nx * 0.9, hy + dy * (bladeLen - 5.5) + ny * 0.9);
      ctx.lineTo(hx + dx * bladeLen, hy + dy * bladeLen);
      ctx.lineTo(hx + dx * (bladeLen - 5.5) - nx * 0.6, hy + dy * (bladeLen - 5.5) - ny * 0.6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#3f4852';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(hx, hy, 4.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 2. Deterministic phase-offset pulsing rooftop beacons
  const beacon = BEACON_BUILDING_IDS.get(bid);
  if (beacon) {
    const phase = ((ox * 17 + oy * 31) % 64) * 0.1;
    const pulse = reduceMotion ? 0.65 : (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(tTick * 0.18 + phase)));
    const bx = front.x + (beacon.u - beacon.v) * HALF_W;
    const by = front.y + (beacon.u + beacon.v) * HALF_H - beacon.z;
    ctx.fillStyle = `${beacon.glow}${(0.28 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = beacon.color;
    ctx.beginPath();
    ctx.arc(bx, by, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Fluttering flagpole banners (civic / educational landmarks)
  const flag = FLAGPOLE_SPECS.get(bid);
  if (flag) {
    const fx = front.x + (flag.u - flag.v) * HALF_W;
    const fy = front.y + (flag.u + flag.v) * HALF_H - flag.z;
    const poleH = 12;
    const wave = reduceMotion ? 0 : Math.sin(tTick * 0.22 + (seed & 31) * 0.2) * 1.4;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx, fy - poleH);
    ctx.stroke();

    ctx.fillStyle = flag.color;
    ctx.beginPath();
    ctx.moveTo(fx, fy - poleH);
    ctx.lineTo(fx + 3.6, fy - poleH + 0.6 + wave * 0.5);
    ctx.lineTo(fx + 7.2, fy - poleH + 0.2 + wave);
    ctx.lineTo(fx + 7.2, fy - poleH + 3.4 + wave);
    ctx.lineTo(fx + 3.6, fy - poleH + 3.8 + wave * 0.5);
    ctx.lineTo(fx, fy - poleH + 3.2);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Shimmering pool / fountain ripples
  const water = WATER_RIPPLE_SPECS.get(bid);
  if (water) {
    const wx = front.x + (water.u - water.v) * HALF_W;
    const wy = front.y + (water.u + water.v) * HALF_H - water.z;
    const phase = reduceMotion ? 0.45 : (((tTick * 0.03 + ((seed % 19) / 19))) % 1);
    const rScale = 0.35 + phase * 0.65;
    const alpha = +(0.52 * (1 - phase * 0.7)).toFixed(2);
    ctx.strokeStyle = `rgba(224, 242, 254, ${alpha})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    drawEllipsePath(ctx, wx, wy, water.rx * rScale, water.ry * rScale);
    ctx.stroke();
    // Secondary glint dot
    ctx.fillStyle = `rgba(240, 249, 255, ${(0.45 + 0.35 * Math.sin(tTick * 0.14 + seed)).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(wx - water.rx * 0.28, wy - water.ry * 0.18, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Spinning rooftop HVAC exhaust fans
  const fan = HVAC_FAN_SPECS.get(bid);
  if (fan) {
    const fx = front.x + (fan.u - fan.v) * HALF_W;
    const fy = front.y + (fan.u + fan.v) * HALF_H - fan.z;
    const ang = reduceMotion ? 0.4 : (tTick * 0.28 + (seed & 15) * 0.3);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    drawEllipsePath(ctx, fx, fy, fan.r, fan.r * 0.55);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 3; i++) {
      const a = ang + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(a) * (fan.r - 0.6), fy + Math.sin(a) * (fan.r * 0.55 - 0.3));
      ctx.stroke();
    }
  }

  // 6. Pulsing marquee / hanging lantern glow
  const marquee = MARQUEE_SPECS.get(bid);
  if (marquee) {
    const fp = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.10);
    const boost = darkness > 0.2 ? 1.0 : 0.45;
    for (let i = 0; i < marquee.count; i++) {
      const t = (i + 0.5) / marquee.count;
      const mx = fp.W.x + (fp.S.x - fp.W.x) * t;
      const my = fp.W.y + (fp.S.y - fp.W.y) * t - marquee.z;
      const pulse = reduceMotion ? 0.72 : (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tTick * 0.24 + i * 1.15 + (seed & 7))));
      ctx.fillStyle = `${marquee.color}${(0.34 * pulse * boost).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(mx, my, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = marquee.core;
      ctx.beginPath();
      ctx.arc(mx, my, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 7. Plaza / storefront apron patrons (2-5 animated figures when zoom >= 0.65)
  if (zoom >= 0.65 && PLAZA_PATRON_IDS.has(bid)) {
    const fp = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.04);
    const count = 2 + (seed % 4); // 2..5 patrons deterministically
    for (let i = 0; i < count; i++) {
      const ph = hashWinInt(ox + i * 7, oy + i * 13, seed + i * 19);
      const speed = 0.008 + (ph % 5) * 0.002;
      const baseT = ((ph >>> 4) % 100) / 100;
      const raw = reduceMotion ? baseT : ((baseT + tTick * speed) % 2);
      const t = 0.14 + 0.72 * (raw <= 1 ? raw : 2 - raw);
      const onRight = (ph & 1) === 1;
      const px = onRight
        ? fp.S.x + (fp.E.x - fp.S.x) * t
        : fp.W.x + (fp.S.x - fp.W.x) * t;
      const py = onRight
        ? fp.S.y + (fp.E.y - fp.S.y) * t + 1.0
        : fp.W.y + (fp.S.y - fp.W.y) * t + 1.0;
      const coat = PLAZA_COAT_COLORS[(ph >>> 8) % PLAZA_COAT_COLORS.length];
      const stride = reduceMotion ? 0 : Math.sin(tTick * 0.28 + i * 1.9);

      // Tiny shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.20)';
      ctx.beginPath();
      drawEllipsePath(ctx, px, py + 0.6, 1.5, 0.75);
      ctx.fill();
      // Alternating 1px legs
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px - 0.8 + stride * 0.5, py - 0.8, 0.7, 1.3);
      ctx.fillRect(px + 0.2 - stride * 0.5, py - 0.8, 0.7, 1.3);
      // Coat
      ctx.fillStyle = coat;
      ctx.fillRect(px - 1.1, py - 3.0, 2.2, 2.4);
      // Head
      ctx.fillStyle = '#f3d0b0';
      ctx.beginPath();
      ctx.arc(px, py - 3.9, 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Frames of the looping animation shared by all city buildings of one look. */
export const CITY_ANIM_FRAMES = 8;
/** A turning crane needs more: 16 steps per turn, close to the 0.36 rad step of the unshared art. */
export const CITY_CRANE_FRAMES = 16;

/** True when drawCityBuildingLiveProps draws something that moves on this completed building. */
function isAnimatedProp(bid, zoom) {
  return bid === 'wind_turbine' || BEACON_BUILDING_IDS.has(bid) || FLAGPOLE_SPECS.has(bid) || WATER_RIPPLE_SPECS.has(bid)
    || HVAC_FAN_SPECS.has(bid) || MARQUEE_SPECS.has(bid) || (zoom >= 0.65 && PLAZA_PATRON_IDS.has(bid));
}

const RESIDENTIAL_CHIMNEY_ANCHORS = Object.freeze({
  bakery_cafe: Object.freeze([{ u: 0.1, v: -0.2, z: 28, kind: 'steam', size: 2.2 }]),
  cottage: Object.freeze([{ u: -0.15, v: -0.15, z: 22, kind: 'smoke', size: 1.8 }]),
  townhouse: Object.freeze([{ u: -0.15, v: -0.15, z: 32, kind: 'smoke', size: 1.9 }]),
});

function emitCityBuildingSmoke(smoke, b, ox, oy, meta, elev) {
  if (!smoke || typeof smoke.add !== 'function' || meta.stage !== 3) return;
  if (b.operational === false || b.lastRan === false) return;
  const bid = b.buildingId || b.specId || b.id || '';

  if (meta.floors === 0) {
    // Park fountain spray droplets
    const turf = projectFootprint(ox, oy, meta.w, meta.h, elev, 0.09);
    const center = quadPt(turf, 0.5, 0.5);
    smoke.add(center.x, center.y - 4, 1.4, KIND_FOUNTAIN_SPRAY, 0.65);
    return;
  }

  const utilAnchors = UTILITIES_SMOKE_ANCHORS[bid];
  const supplyAnchors = SUPPLY_SMOKE_ANCHORS[bid];
  const resAnchors = RESIDENTIAL_CHIMNEY_ANCHORS[bid];
  const anchors = utilAnchors || supplyAnchors || resAnchors;
  if (!anchors || !anchors.length) return;

  const front = tileToScreen(ox + meta.w - 1, oy + meta.h - 1, elev);
  const fp = SUPPLY_IND_FOOTPRINTS[bid];
  const fw = fp ? fp[0] : meta.w;
  const fh = fp ? fp[1] : meta.h;
  const zs = 1 + (Math.max(fw, fh) - 1) * 0.42;

  for (const a of anchors) {
    let wx, wy;
    if ((supplyAnchors || a.supplyScale) && (fw > 1 || fh > 1)) {
      const uu = (a.u - 0.5) * fw + 0.5;
      const vv = (a.v - 0.5) * fh + 0.5;
      wx = front.x + (uu - vv) * HALF_W;
      wy = front.y + (uu + vv) * HALF_H - a.z * zs;
    } else {
      wx = front.x + (a.u - a.v) * HALF_W;
      wy = front.y + (a.u + a.v) * HALF_H - a.z;
    }
    const kind = a.kind === 'steam' ? KIND_STEAM_WISP
      : (a.kind === 'dark' ? KIND_DARK : KIND_SMOKE);
    const life = kind === KIND_STEAM_WISP ? 2.2 : 1.9;
    smoke.add(wx, wy, a.size || 2.8, kind, life);
  }
}

export function prepareCityBuildingBuckets(game, heights, range, opts = null) {
  const empty = { buckets: null, foreground: null, extraFront: null, count: 0, drawItem: null };
  if (!game) return empty;
  const state = game.state || game;
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles)) return empty;

  const W = map.width;
  const H = map.height;
  const r = range || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
  const dMin = opts && Number.isFinite(opts.dMin) ? opts.dMin : (r.x0 + r.y0);
  const dMax = opts && Number.isFinite(opts.dMax) ? opts.dMax : (r.x1 + r.y1);

  // Pad scan window slightly so multi-tile buildings anchored just outside range still draw if visible
  const x0 = Math.max(0, (r.x0 | 0) - 4);
  const y0 = Math.max(0, (r.y0 | 0) - 4);
  const x1 = Math.min(W - 1, (r.x1 | 0) + 1);
  const y1 = Math.min(H - 1, (r.y1 | 0) + 1);

  const catalog = game.cityBuildingById || state.cityBuildingById || catalogById;
  const buckets = new Map();
  const foreground = [];
  const extraFront = new Set();
  const FRONT_R = 3;
  let count = 0;

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      const b = tile && tile.building;
      if (!b || b.type !== 'city' || b.anchor !== true) continue;
      const ox = b.originX !== undefined ? b.originX : x;
      const oy = b.originY !== undefined ? b.originY : y;
      const meta = resolveCityBuildingMeta(b, catalog);
      if (ox + meta.w - 1 < r.x0 || ox > r.x1 || oy + meta.h - 1 < r.y0 || oy > r.y1) continue;
      const frontD = (ox + meta.w - 1) + (oy + meta.h - 1);
      const entry = { ox, oy, meta, tile, b, frontD };
      count++;
      if (frontD > dMax) {
        foreground.push(entry);
      } else {
        const bd = Math.max(dMin, frontD);
        let arr = buckets.get(bd);
        if (!arr) { arr = []; buckets.set(bd, arr); }
        arr.push(entry);
      }
      // Mark tiles in front of the city building so objCache redraws foreground objects after it
      for (let dy = 0; dy <= meta.h - 1 + FRONT_R; dy++) {
        const ty = oy + dy;
        if (ty < 0 || ty >= H) continue;
        for (let dx = 0; dx <= meta.w - 1 + FRONT_R; dx++) {
          if (dx < meta.w && dy < meta.h) continue;
          const tx = ox + dx;
          if (tx < 0 || tx >= W) continue;
          extraFront.add(ty * W + tx);
        }
      }
    }
  }

  if (!count) return empty;
  if (foreground.length > 1) foreground.sort((a, b) => a.frontD - b.frontD);

  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(W - 1, x | 0));
    const iy = Math.max(0, Math.min(H - 1, y | 0));
    return heights && typeof heights.tileH === 'function'
      ? heights.tileH(ix, iy)
      : (map.tiles[iy * W + ix]?.height || 0);
  };

  const reduceMotion = opts && typeof opts.reduceMotion === 'boolean' ? opts.reduceMotion : isReduceMotion();
  const tick = reduceMotion ? 0 : (Number(state.tick) || 0);
  const nightDarkness = opts && Number.isFinite(Number(opts.nightDarkness)) ? Number(opts.nightDarkness) : 0;
  const smoke = opts && opts.smoke ? opts.smoke : null;
  const smokeOn = opts && typeof opts.smokeOn === 'boolean' ? opts.smokeOn : Boolean(smoke);

  if (smoke && smokeOn && !reduceMotion && smoke._lastCityEmitTick !== tick) {
    smoke._lastCityEmitTick = tick;
    const emitFromList = (list) => {
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        emitCityBuildingSmoke(smoke, it.b, it.ox, it.oy, it.meta, hAt(it.ox, it.oy));
      }
    };
    for (const list of buckets.values()) emitFromList(list);
    emitFromList(foreground);
  }

  const isRepublic = getSetting(state, 'republicMode') === true;
  const utilityOverlayOn = Boolean(
    (opts && (opts.utilityOverlay || (opts.overlay && opts.overlay.utilityOverlay)))
    || (game && game.renderer && game.renderer.overlay && game.renderer.overlay.utilityOverlay)
  );
  const zoom = opts && typeof opts.zoom === 'number' ? opts.zoom : 1;
  const showAmbientBadges = isRepublic && !utilityOverlayOn && zoom >= 0.65;
  const { byId: recById, byCoord: recByCoord } = showAmbientBadges ? getCityBuildingIndex(state) : EMPTY_CITY_INDEX;

  const drawItem = (ctx, item) => {
    const { ox, oy, meta, b } = item;
    const elev = hAt(ox, oy);
    ctx.save();
    if (meta.stage === 0) {
      drawStageExcavation(ctx, ox, oy, meta, elev, tick, reduceMotion);
    } else if (meta.stage === 1) {
      drawStageFoundation(ctx, ox, oy, meta, elev, tick, reduceMotion);
    } else if (meta.stage === 2) {
      drawStageFrame(ctx, ox, oy, meta, elev, tick);
    } else if (meta.floors === 0) {
      drawCompletePark(ctx, ox, oy, meta, elev, tick, reduceMotion);
    } else {
      drawCompleteBuilding(ctx, ox, oy, meta, elev, tick, b);
      drawCityBuildingLiveProps(ctx, b, ox, oy, meta, elev, tick, reduceMotion, zoom, nightDarkness);
    }
    if (nightDarkness > 0.25) {
      drawCityBuildingNightWindows(ctx, b, ox, oy, meta, elev, nightDarkness, state);
    }
    if (showAmbientBadges) {
      const rec = (recById && b.id != null ? recById.get(b.id) : null)
        || (recByCoord ? recByCoord.get(`${ox},${oy}`) : null);
      const alert = republicBuildingAlert(state, b, rec, meta);
      if (alert) drawAmbientAlertBadge(ctx, ox, oy, meta, elev, alert);
    }
    ctx.restore();
  };

  /**
   * What a building looks like, independent of where it stands: equal keys mean equal pixels, so the GPU renderer
   * paints each look once. `paint` draws it on flat ground at the canonical tile (cox, coy); moving parts are a
   * few animation frames shared by every building of that look.
   */
  const lookOf = (item) => {
    const { ox, oy, meta, b } = item;
    // the art hashes the tile position (colour variant, lit windows): four canonical positions keep that variety
    const pos = (ox * 7 + oy * 13) & 3;
    const cox = 0, coy = pos;
    const bid = b.buildingId || b.specId || b.id || '';
    const { byId, byCoord } = getCityBuildingIndex(state);
    const rec = (byId && b.id != null ? byId.get(b.id) : null) || (byCoord ? byCoord.get(`${ox},${oy}`) : null);
    const recId = rec && rec.id != null ? rec.id : b.id;
    const grid = state.powerGrid?.byBuilding;
    const power = typeof b.powerRatio === 'number' ? b.powerRatio
      : (typeof rec?.powerRatio === 'number' ? rec.powerRatio
        : (recId != null && typeof grid?.[recId] === 'number' ? grid[recId] : 1));
    const night = nightDarkness > 0.25 ? nightDarkness : 0;
    const idle = night > 0 && (b.lastRan === false || rec?.lastRan === false || b.operational === false || rec?.operational === false);
    const alert = showAmbientBadges ? republicBuildingAlert(state, b, rec, meta) : null;
    // procedural styles puff smoke; they are only drawn when the building has no catalogue art
    const styled = !!meta.style && !catalogSprite(bid, b.variant ?? pos).sprite;
    const moving = !reduceMotion && (meta.stage < 3 || meta.floors === 0 || styled || isAnimatedProp(bid, zoom));
    const frames = meta.stage === 2 ? CITY_CRANE_FRAMES : CITY_ANIM_FRAMES;
    const phase = moving ? ((Math.floor(tick / 8) + pos) % frames) : 0;
    // the crane turns a full circle over the shared frames; other props step as before and repeat
    const artTick = meta.stage === 2 ? (phase * Math.PI * 2) / (0.045 * frames) : phase * 8;
    const patrons = zoom >= 0.65 && PLAZA_PATRON_IDS.has(bid) ? 1 : 0;
    const base = [bid, meta.stage, meta.floors, meta.w, meta.h, b.rot ?? 0, meta.visualScale, meta.category,
      meta.style ? JSON.stringify(meta.style) : '', meta.colors.wall, meta.colors.roof, meta.colors.accent,
      b.variant ?? '', pos, power === 0 ? 0 : 1, idle ? 1 : 0, Math.round(night * 4), alert?.text ?? '', patrons,
      isHidePeopleSprites() ? 1 : 0, reduceMotion ? 1 : 0].join('|');
    const paint = (ctx) => {
      const lit = { ...b, powerRatio: power, lastRan: idle ? false : undefined, operational: undefined };
      ctx.save();
      if (meta.stage === 0) drawStageExcavation(ctx, cox, coy, meta, 0, artTick, reduceMotion);
      else if (meta.stage === 1) drawStageFoundation(ctx, cox, coy, meta, 0, artTick, reduceMotion);
      else if (meta.stage === 2) drawStageFrame(ctx, cox, coy, meta, 0, artTick);
      else if (meta.floors === 0) drawCompletePark(ctx, cox, coy, meta, 0, artTick, reduceMotion);
      else {
        drawCompleteBuilding(ctx, cox, coy, meta, 0, artTick, lit);
        drawCityBuildingLiveProps(ctx, lit, cox, coy, meta, 0, artTick, reduceMotion, zoom, night);
      }
      if (night > 0) drawCityBuildingNightWindows(ctx, lit, cox, coy, meta, 0, night, {});
      if (alert) drawAmbientAlertBadge(ctx, cox, coy, meta, 0, alert);
      ctx.restore();
    };
    return { base, key: base + '|' + phase, cox, coy, paint };
  };

  return { buckets, foreground, extraFront, count, drawItem, lookOf, elevAt: hAt };
}

export function drawCityBuildings(ctx, game, heights, range, opts = null) {
  if (!ctx || !game) return;
  const state = game.state || game;
  const map = state && state.map;
  if (!map || !Array.isArray(map.tiles)) return;

  const W = map.width;
  const H = map.height;
  const r = range || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };

  // Pad scan window slightly so multi-tile buildings anchored just outside range still draw if visible
  const x0 = Math.max(0, (r.x0 | 0) - 4);
  const y0 = Math.max(0, (r.y0 | 0) - 4);
  const x1 = Math.min(W - 1, (r.x1 | 0) + 1);
  const y1 = Math.min(H - 1, (r.y1 | 0) + 1);

  const catalog = game.cityBuildingById || state.cityBuildingById || catalogById;
  const anchors = [];

  for (let y = y0; y <= y1; y++) {
    const row = y * W;
    for (let x = x0; x <= x1; x++) {
      const tile = map.tiles[row + x];
      const b = tile && tile.building;
      if (!b || b.type !== 'city' || b.anchor !== true) continue;
      const ox = b.originX !== undefined ? b.originX : x;
      const oy = b.originY !== undefined ? b.originY : y;
      const meta = resolveCityBuildingMeta(b, catalog);
      // Viewport intersection check against unpadded range
      if (ox + meta.w - 1 < r.x0 || ox > r.x1 || oy + meta.h - 1 < r.y0 || oy > r.y1) continue;
      anchors.push({ ox, oy, meta, tile, b });
    }
  }

  if (!anchors.length) return;

  // Painter's order: sort back-to-front by front-most corner diagonal
  anchors.sort((a, b) => ((a.ox + a.meta.w - 1) + (a.oy + a.meta.h - 1)) - ((b.ox + b.meta.w - 1) + (b.oy + b.meta.h - 1)));

  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(W - 1, x | 0));
    const iy = Math.max(0, Math.min(H - 1, y | 0));
    return heights && typeof heights.tileH === 'function'
      ? heights.tileH(ix, iy)
      : (map.tiles[iy * W + ix]?.height || 0);
  };

  const reduceMotion = opts && typeof opts.reduceMotion === 'boolean' ? opts.reduceMotion : isReduceMotion();
  const tick = reduceMotion ? 0 : (Number(state.tick) || 0);
  const nightDarkness = opts && Number.isFinite(Number(opts.nightDarkness)) ? Number(opts.nightDarkness) : 0;

  // Ambient Republic warning badges when utility overlays are OFF and zoom >= 0.65
  const isRepublic = getSetting(state, 'republicMode') === true;
  const utilityOverlayOn = Boolean(
    (opts && (opts.utilityOverlay || (opts.overlay && opts.overlay.utilityOverlay)))
    || (game && game.renderer && game.renderer.overlay && game.renderer.overlay.utilityOverlay)
  );
  let zoom = 1;
  if (opts && typeof opts.zoom === 'number') {
    zoom = opts.zoom;
  } else if (typeof ctx.getTransform === 'function') {
    const tr = ctx.getTransform();
    const dpr = (typeof window !== 'undefined' && Number(window.devicePixelRatio) > 0) ? window.devicePixelRatio : 1;
    if (tr && typeof tr.a === 'number' && tr.a > 0) zoom = tr.a / dpr;
  }
  const showAmbientBadges = isRepublic && !utilityOverlayOn && zoom >= 0.65;
  const { byId: recById, byCoord: recByCoord } = showAmbientBadges ? getCityBuildingIndex(state) : EMPTY_CITY_INDEX;

  ctx.save();
  for (const item of anchors) {
    const { ox, oy, meta, b } = item;
    const elev = hAt(ox, oy);
    if (meta.stage === 0) {
      drawStageExcavation(ctx, ox, oy, meta, elev, tick, reduceMotion);
    } else if (meta.stage === 1) {
      drawStageFoundation(ctx, ox, oy, meta, elev, tick, reduceMotion);
    } else if (meta.stage === 2) {
      drawStageFrame(ctx, ox, oy, meta, elev, tick);
    } else if (meta.floors === 0) {
      drawCompletePark(ctx, ox, oy, meta, elev, tick, reduceMotion);
    } else {
      drawCompleteBuilding(ctx, ox, oy, meta, elev, tick, b);
      drawCityBuildingLiveProps(ctx, b, ox, oy, meta, elev, tick, reduceMotion, zoom, nightDarkness);
    }
    if (nightDarkness > 0.25) {
      drawCityBuildingNightWindows(ctx, b, ox, oy, meta, elev, nightDarkness, state);
    }

    if (showAmbientBadges) {
      const rec = (recById && b.id != null ? recById.get(b.id) : null)
        || (recByCoord ? recByCoord.get(`${ox},${oy}`) : null);
      const alert = republicBuildingAlert(state, b, rec, meta);
      if (alert) drawAmbientAlertBadge(ctx, ox, oy, meta, elev, alert);
    }
  }
  ctx.restore();
}
