/**
 * WebGPU 2D Civ-RTS Unit & LOD Sprite Atlas Batcher.
 *
 * Culls off-screen Civ-RTS units, maps unit types to compact class indices,
 * packs visible units into flat instance descriptors, and submits instanced
 * quads to `Gpu2DRenderer` / `QuadBatch` using dedicated `civ_lod:<classIndex>`
 * entries in `SpriteAtlas` (never colliding with Classic City/Transit entries).
 *
 * Safe no-op when headless or when `gpuRenderer` has no active backend.
 */

import { CIV_UNIT_TYPES } from '../config/civ/civUnits.js';
import { tileToScreen } from '../renderer/core/iso.js';
import { QuadBatch } from './quadBatch.js';

export const CIV_GPU_UNIT_CLASSES = Object.freeze([
  'civilian',
  'infantry',
  'ranged',
  'firearms',
  'mounted',
  'siege',
  'naval',
  'air',
  'drone',
  'mech',
  'support',
]);

const CLASS_INDEX_BY_NAME = new Map(
  CIV_GPU_UNIT_CLASSES.map((name, idx) => [name, idx])
);

const UNIT_CLASS_BY_TYPE = new Map();
for (let i = 0; i < CIV_UNIT_TYPES.length; i++) {
  const def = CIV_UNIT_TYPES[i];
  if (def && def.id) {
    const idx = CLASS_INDEX_BY_NAME.get(def.unitClass);
    if (idx !== undefined) {
      UNIT_CLASS_BY_TYPE.set(def.id, idx);
    }
  }
}

// Aliases and Rise of Nations / Civ-RTS extra unit types
const EXTRA_TYPE_CLASS = {
  citizen: 'civilian',
  worker: 'civilian',
  villager: 'civilian',
  general: 'mounted',
  spy: 'support',
  commando: 'firearms',
  supply_wagon: 'support',
  flamethrower: 'firearms',
  aa_gun: 'siege',
  attack_helicopter: 'air',
  aircraft_carrier: 'naval',
  rail_sniper: 'firearms',
  machine_gunner: 'firearms',
  hand_cannoneer: 'firearms',
  musketman: 'firearms',
  battering_ram: 'siege',
  trebuchet: 'siege',
  mangonel: 'siege',
  bombard_cannon: 'siege',
};

for (const [typeId, clsName] of Object.entries(EXTRA_TYPE_CLASS)) {
  if (!UNIT_CLASS_BY_TYPE.has(typeId)) {
    const idx = CLASS_INDEX_BY_NAME.get(clsName);
    if (idx !== undefined) UNIT_CLASS_BY_TYPE.set(typeId, idx);
  }
}

const DEFAULT_FACTION_COLOR = '#3b82f6';
const LOD_CELL_PX = 32;
const lodSpriteCache = new Map();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function resolveClassIndex(unit) {
  if (!unit) return 1;
  if (typeof unit.unitClass === 'string') {
    const direct = CLASS_INDEX_BY_NAME.get(unit.unitClass);
    if (direct !== undefined) return direct;
  }
  const typeId = String(unit.typeId || unit.type || '').toLowerCase();
  const mapped = UNIT_CLASS_BY_TYPE.get(typeId);
  if (mapped !== undefined) return mapped;
  if (typeof unit.role === 'string') {
    const byRole = CLASS_INDEX_BY_NAME.get(unit.role);
    if (byRole !== undefined) return byRole;
    if (unit.role === 'cavalry') return CLASS_INDEX_BY_NAME.get('mounted') ?? 4;
    if (unit.role === 'armor') return CLASS_INDEX_BY_NAME.get('siege') ?? 5;
    if (unit.role === 'air_ai') return CLASS_INDEX_BY_NAME.get('air') ?? 7;
  }
  return 1; // infantry fallback
}

function parseHexRgb01(hex) {
  if (typeof hex !== 'string') return [0.231, 0.51, 0.965];
  const s = hex.trim();
  if (!s.startsWith('#')) return [0.231, 0.51, 0.965];
  let r = 59;
  let g = 130;
  let b = 246;
  if (s.length === 4) {
    r = parseInt(s[1] + s[1], 16);
    g = parseInt(s[2] + s[2], 16);
    b = parseInt(s[3] + s[3], 16);
  } else if (s.length >= 7) {
    r = parseInt(s.slice(1, 3), 16);
    g = parseInt(s.slice(3, 5), 16);
    b = parseInt(s.slice(5, 7), 16);
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return [0.231, 0.51, 0.965];
  }
  return [r / 255, g / 255, b / 255];
}

function computeWorldViewBounds(camera, viewport) {
  if (!camera || !Number.isFinite(camera.x) || !Number.isFinite(camera.y)) {
    return null;
  }
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const viewW = Number.isFinite(viewport?.width)
    ? viewport.width
    : Number.isFinite(viewport?.w)
      ? viewport.w
      : Number.isFinite(camera.viewW)
        ? camera.viewW
        : 1280;
  const viewH = Number.isFinite(viewport?.height)
    ? viewport.height
    : Number.isFinite(viewport?.h)
      ? viewport.h
      : Number.isFinite(camera.viewH)
        ? camera.viewH
        : 720;
  const margin = 96 / zoom;
  const hw = (viewW * 0.5) / zoom + margin;
  const hh = (viewH * 0.5) / zoom + margin;
  return {
    x0: camera.x - hw,
    x1: camera.x + hw,
    y0: camera.y - hh,
    y1: camera.y + hh,
  };
}

function sampleElevation(state, heights, tx, ty) {
  if (heights && typeof heights.surfaceH === 'function') {
    const h = heights.surfaceH(tx, ty);
    if (Number.isFinite(h)) return h;
  }
  const map = state?.map;
  if (!map || !map.tiles) return 0;
  const W = map.width | 0;
  const H = map.height | 0;
  if (W <= 0 || H <= 0) return 0;
  const ix = clamp(Math.round(tx), 0, W - 1);
  const iy = clamp(Math.round(ty), 0, H - 1);
  const tile = map.tiles[iy * W + ix];
  return Number.isFinite(tile?.height) ? tile.height : 0;
}

function classBaseSize(classIndex) {
  switch (classIndex) {
    case 5: // siege
    case 6: // naval
    case 7: // air
    case 9: // mech
      return 28;
    case 4: // mounted
      return 22;
    case 8: // drone
      return 16;
    default:
      return 18;
  }
}

function collectCivGpuInstances(state, camera = null, viewport = null) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  if (units.length === 0) {
    return { instances: [], culled: 0 };
  }

  const factionColorById = new Map();
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (f && f.id !== undefined) {
      factionColorById.set(f.id, f.color || f.colour || DEFAULT_FACTION_COLOR);
    }
  }

  const selectedSet = new Set(
    Array.isArray(state?.civSelectedUnitIds) ? state.civSelectedUnitIds : []
  );

  const heights = viewport?.heights || null;
  const bounds = computeWorldViewBounds(camera, viewport);
  const instances = [];
  let culled = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'riding' || u.insideBuildingId != null) {
      culled++;
      continue;
    }
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) {
      culled++;
      continue;
    }

    const elev = sampleElevation(state, heights, u.x, u.y);
    const wp = tileToScreen(u.x, u.y, elev);
    if (!Number.isFinite(wp?.x) || !Number.isFinite(wp?.y)) {
      culled++;
      continue;
    }

    if (
      bounds !== null &&
      (wp.x < bounds.x0 || wp.x > bounds.x1 || wp.y < bounds.y0 || wp.y > bounds.y1)
    ) {
      culled++;
      continue;
    }

    const classIndex = resolveClassIndex(u);
    const size = classBaseSize(classIndex);
    const colorHex =
      (typeof u.color === 'string' && u.color) ||
      factionColorById.get(u.factionId) ||
      DEFAULT_FACTION_COLOR;
    const selected = Boolean(u.selected) || selectedSet.has(u.id);
    const hpPct =
      Number.isFinite(u.hp) && Number.isFinite(u.maxHp) && u.maxHp > 0
        ? clamp(u.hp / u.maxHp, 0, 1)
        : 1;

    instances.push({
      x: wp.x,
      y: wp.y,
      size,
      classIndex,
      colorHex,
      selected,
      hpPct,
    });
  }

  return { instances, culled };
}

/**
 * Cull off-screen Civ-RTS units and pack visible units into flat instance
 * descriptors ready for `Gpu2DRenderer` instanced quad submission.
 *
 * @param {object} state
 * @param {object|null} [camera]
 * @param {object|null} [viewport]
 * @returns {Array<{ x: number, y: number, size: number, classIndex: number, colorHex: string, selected: boolean, hpPct: number }>}
 */
export function buildCivGpuInstances(state, camera = null, viewport = null) {
  return collectCivGpuInstances(state, camera, viewport).instances;
}

/**
 * Create or retrieve a lightweight white-silhouette LOD canvas for a unit class
 * so GPU vertex color tinting (`r, g, b, a`) can tint all factions from one slot.
 */
function getLodSpriteCanvas(classIndex) {
  if (lodSpriteCache.has(classIndex)) {
    return lodSpriteCache.get(classIndex);
  }
  let canvas = null;
  if (typeof OffscreenCanvas === 'function') {
    canvas = new OffscreenCanvas(LOD_CELL_PX, LOD_CELL_PX);
  } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    canvas = document.createElement('canvas');
    canvas.width = LOD_CELL_PX;
    canvas.height = LOD_CELL_PX;
  }
  if (!canvas) {
    // Headless fallback descriptor for unit tests without DOM/OffscreenCanvas
    const stub = { width: LOD_CELL_PX, height: LOD_CELL_PX, classIndex };
    lodSpriteCache.set(classIndex, stub);
    return stub;
  }

  const ctx = canvas.getContext?.('2d');
  if (ctx) {
    const cx = LOD_CELL_PX * 0.5;
    const cy = LOD_CELL_PX * 0.5;
    ctx.clearRect(0, 0, LOD_CELL_PX, LOD_CELL_PX);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 1.6;

    ctx.beginPath();
    if (classIndex === 7 || classIndex === 8) {
      // Air / Drone: delta chevron
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx + 11, cy + 8);
      ctx.lineTo(cx, cy + 4);
      ctx.lineTo(cx - 11, cy + 8);
    } else if (classIndex === 6) {
      // Naval: elongated hull diamond
      ctx.moveTo(cx - 12, cy);
      ctx.lineTo(cx, cy - 7);
      ctx.lineTo(cx + 12, cy);
      ctx.lineTo(cx, cy + 7);
    } else if (classIndex === 5 || classIndex === 9) {
      // Siege / Mech: heavy hexagonal armor badge
      ctx.moveTo(cx - 10, cy - 6);
      ctx.lineTo(cx + 10, cy - 6);
      ctx.lineTo(cx + 12, cy + 4);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 12, cy + 4);
    } else {
      // Standard unit: crisp isometric diamond marker
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 10, cy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  lodSpriteCache.set(classIndex, canvas);
  return canvas;
}

/**
 * Phase-1 helper for `Gpu2DRenderer`: packs visible Civ-RTS units into
 * `gpuRenderer._civBatch` and ensures atlas UVs are uploaded BEFORE `beginFrame()`.
 *
 * @param {any} gpuRenderer
 * @param {object} state
 * @param {object|null} camera
 * @param {object|null} viewport
 * @returns {{ count: number, culled: number }}
 */
export function prepareCivGpuBatch(gpuRenderer, state, camera = null, viewport = null) {
  if (!gpuRenderer || !state?.settings?.civRtsMode) {
    if (gpuRenderer?._civBatch) gpuRenderer._civBatch.clear();
    return { count: 0, culled: 0 };
  }

  const { instances, culled } = collectCivGpuInstances(state, camera, viewport);
  if (!gpuRenderer._civBatch) {
    gpuRenderer._civBatch = new QuadBatch(Math.max(256, instances.length));
  }
  const batch = gpuRenderer._civBatch;
  batch.clear();

  if (instances.length === 0) {
    return { count: 0, culled };
  }

  const atlas = gpuRenderer._atlas;
  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    let u0 = 0;
    let v0 = 0;
    let u1 = 1;
    let v1 = 1;
    if (atlas && typeof atlas.acquire === 'function') {
      const sp = getLodSpriteCanvas(inst.classIndex);
      const uv = atlas.acquire(`civ_lod:${inst.classIndex}`, sp);
      if (uv) {
        u0 = uv.u0;
        v0 = uv.v0;
        u1 = uv.u1;
        v1 = uv.v1;
      }
    }
    const [r0, g0, b0] = parseHexRgb01(inst.colorHex);
    const boost = inst.selected ? 1.22 : inst.hpPct < 0.35 ? 0.72 : 1.0;
    const r = clamp(r0 * boost, 0, 1);
    const g = clamp(g0 * boost, 0, 1);
    const b = clamp(b0 * boost, 0, 1);
    const half = inst.size * 0.5;
    batch.push(
      inst.x - half,
      inst.y - half,
      inst.size,
      inst.size,
      u0,
      v0,
      u1,
      v1,
      r,
      g,
      b,
      1
    );
  }

  return { count: batch.count, culled };
}

/**
 * Phase-2 helper for `Gpu2DRenderer`: submits the already-prepared `_civBatch`
 * inside an active WebGPU render pass.
 *
 * @param {any} gpuRenderer
 * @returns {number} Number of quads drawn
 */
export function submitPreparedCivGpuBatch(gpuRenderer) {
  const batch = gpuRenderer?._civBatch;
  const backend = gpuRenderer?._gpuBackend;
  const tex = gpuRenderer?._atlas?.texture;
  if (!batch || batch.count <= 0 || !backend || typeof backend.drawBatch !== 'function' || !tex) {
    return 0;
  }
  backend.drawBatch(tex, batch.activeView(), batch.count);
  return batch.count;
}

/**
 * Submit a Civ-RTS unit batch to `gpuRenderer` (supports `Gpu2DRenderer` or
 * custom/mock quad renderers). Safe no-op when headless or unavailable.
 *
 * @param {any} gpuRenderer
 * @param {object} state
 * @param {object|null} [camera]
 * @param {object|null} [viewport]
 * @returns {{ drawn: number, culled: number }}
 */
export function renderCivGpuBatch(gpuRenderer, state, camera = null, viewport = null) {
  if (!gpuRenderer || !state?.settings?.civRtsMode) {
    return { drawn: 0, culled: 0 };
  }

  const { instances, culled } = collectCivGpuInstances(state, camera, viewport);
  if (instances.length === 0) {
    return { drawn: 0, culled };
  }

  if (typeof gpuRenderer.submitCivBatch === 'function') {
    gpuRenderer.submitCivBatch(instances);
    return { drawn: instances.length, culled };
  }
  if (typeof gpuRenderer.drawQuads === 'function') {
    gpuRenderer.drawQuads(instances);
    return { drawn: instances.length, culled };
  }
  if (typeof gpuRenderer.drawQuad === 'function') {
    for (let i = 0; i < instances.length; i++) {
      gpuRenderer.drawQuad(instances[i]);
    }
    return { drawn: instances.length, culled };
  }

  const backend = gpuRenderer._gpuBackend;
  if (backend && typeof backend.drawBatch === 'function' && gpuRenderer._atlas?.texture) {
    const { count } = prepareCivGpuBatch(gpuRenderer, state, camera, viewport);
    if (count > 0) {
      backend.drawBatch(gpuRenderer._atlas.texture, gpuRenderer._civBatch.activeView(), count);
      return { drawn: count, culled };
    }
  }

  return { drawn: 0, culled };
}
