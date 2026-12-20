/**
 * Interactive Model Showcase & Animation Codex Modal (Wave 9D + Wave 10D).
 *
 * Pure UI module (named exports only, zero circular dependencies).
 * Displays live-animated Canvas2D previews for all Civilization Units,
 * Civilization Buildings, and Spline Transit Vehicles across all 8 eras,
 * with Day/Night lighting toggle, unit animation state picker, building
 * construction/damage sliders, zoom-in stage inspector, and live Equipment &
 * Inventory Loadout customizer for Archer and Infantry units.
 */

import { CIV_ERAS, CIV_RESOURCES } from '../../config/civRtsEras.js';
import {
  CIV_UNIT_TYPES,
  CIV_UNIT_BY_ID,
  CIV_BUILDINGS,
  CIV_BUILDING_BY_ID,
} from '../../config/civUnits.js';
import { getFinalUnitSpriteForType, preloadUnitSpritesForTypes } from '../../renderer/civVectorUnits.js';
import { drawFootLockedShadow } from '../../renderer/civVectorUnits.js';
/* T3c: unit previews use final raster sprites only (GLB first, then atlas). No live models for units; buildings/vehicles/env unchanged. */
import {
  UNIT_INVENTORY_SLOTS,
  getDefaultUnitInventory,
  getCompatibleGearForSlot,
  resolveUnitInventoryStats,
} from '../../config/civUnitInventory.js';

const UNIT_ANIM_STATES = Object.freeze([
  'idle',
  'walk',
  'chop',
  'mine',
  'forage',
  'build',
  'haul',
  'attack',
  'dead',
  'sleep',
]);

const VECTOR_FOOT_UNIT_IDS = Object.freeze([
  'villager',
  'clubman',
  'spearman',
  'champion',
  'crossbowman',
  'monk',
  'scholar',
]);

const DEFAULT_SPLINE_VEHICLE_IDS = Object.freeze([
  'steam_locomotive',
  'diesel_train',
  'bullet_train',
  'maglev_train',
  'city_bus',
  'cargo_truck',
  'tram_car',
  'autonomous_pod',
]);

const DEFAULT_RESOURCE_MODEL_IDS = Object.freeze([
  'wood',
  'stone',
  'gold',
  'iron',
  'food',
  'oil',
]);

const DEFAULT_PROJECTILE_MODEL_IDS = Object.freeze([
  'arrow',
  'javelin',
  'boulder',
  'cannonball',
  'bullet',
  'sniper_trace',
  'rail_beam',
  'rocket',
  'flame_jet',
]);

function parseWorldItemId(rawId) {
  const s = String(rawId || '');
  if (s.startsWith('proj:')) return { kind: 'projectile', id: s.slice(5) };
  if (s.startsWith('res:')) return { kind: 'resource', id: s.slice(4) };
  return { kind: 'resource', id: s };
}

const INVENTORY_SLOT_LABELS = Object.freeze({
  weapon: 'Weapon',
  headgear: 'Headgear',
  armor: 'Armor',
  offhand: 'Offhand / Quiver / Shield',
  pack: 'Pack / Cape',
});

const UNIT_FILTER_OPTIONS = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'firearms', label: 'Firearms & Snipers' },
  { id: 'mounted', label: 'Mounted' },
  { id: 'unmounted', label: 'Unmounted' },
  { id: 'naval_air', label: 'Naval & Air' },
]);

const FIREARMS_UNIT_IDS = new Set([
  'hand_cannoneer',
  'musketeer',
  'musketman',
  'rifleman',
  'sniper',
  'machine_gunner',
  'rail_sniper',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'commando',
  'flamethrower',
]);

const MOUNTED_UNIT_IDS = new Set([
  'war_chariot',
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
]);

const NAVAL_AIR_UNIT_IDS = new Set([
  'galley',
  'frigate',
  'battleship',
  'fighter_jet',
  'stealth_bomber',
  'recon_drone',
  'attack_drone',
  'attack_helicopter',
  'aircraft_carrier',
]);

const BUILDING_FILTER_OPTIONS = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'production', label: 'Unit Production' },
  { id: 'wonders_forts', label: 'Wonders & Forts' },
  { id: 'civic_econ', label: 'Civic & Economy' },
]);

const WONDER_BUILDING_IDS = new Set([
  'wonder_pyramids',
  'wonder_colossus',
  'wonder_colosseum',
  'wonder_terracotta_army',
  'wonder_versailles',
  'wonder_supercollider',
]);

const FORT_BUILDING_IDS = new Set([
  'watchtower',
  'castle',
  'air_defense_turret',
  'missile_silo',
]);

function isBuildingWonder(id, def) {
  return Boolean(
    def?.isWonder
    || def?.category === 'wonder'
    || WONDER_BUILDING_IDS.has(id)
    || String(id || '').startsWith('wonder_'),
  );
}

function isBuildingFort(id, def) {
  return Boolean(def?.category === 'defense' || FORT_BUILDING_IDS.has(id));
}

function isBuildingProduction(id, def) {
  if (Array.isArray(def?.trainsUnits) && def.trainsUnits.length > 0) return true;
  return CIV_UNIT_TYPES.some((u) => u && u.trainBuilding === id);
}

function matchesBuildingFilter(id, filterId) {
  if (!filterId || filterId === 'all') return true;
  const def = CIV_BUILDING_BY_ID[id];
  if (filterId === 'production') return isBuildingProduction(id, def);
  if (filterId === 'wonders_forts') return isBuildingWonder(id, def) || isBuildingFort(id, def);
  if (filterId === 'civic_econ') {
    if (isBuildingWonder(id, def) || isBuildingFort(id, def)) return false;
    const cat = String(def?.category || '').toLowerCase();
    return cat === 'civic' || cat === 'housing' || cat === 'economy' || cat === 'science' || !isBuildingProduction(id, def);
  }
  return true;
}

function createWonderBadge(id, def) {
  const badge = document.createElement('span');
  badge.className = 'civ-unit-badge is-wonder';
  const wp = Number(def?.wonderPoints);
  badge.textContent = Number.isFinite(wp) && wp > 0
    ? `🏛️ Wonder (+${wp} WP)`
    : '🏛️ Wonder';
  return badge;
}

const CUSTOMIZABLE_UNIT_IDS = new Set([
  'archer',
  'clubman',
  'spearman',
  'swordsman',
  'infantry',
  'hand_cannoneer',
  'musketeer',
  'musketman',
  'rifleman',
  'sniper',
  'machine_gunner',
  'rail_sniper',
  'horse_archer',
  'cavalry',
  'knight',
  'dragoon',
  'mounted_rifleman',
  'mechanized_infantry',
  'hover_cavalry',
]);

function isUnitMounted(id, def) {
  if (typeof def?.mounted === 'boolean') return def.mounted;
  if (MOUNTED_UNIT_IDS.has(id)) return true;
  if (def?.animProfile === 'mounted' || def?.animProfile === 'chariot') return true;
  if (def?.role === 'cavalry') return true;
  return false;
}

function isUnitFirearms(id, def) {
  if (FIREARMS_UNIT_IDS.has(id)) return true;
  const cls = String(def?.unitClass || '').toLowerCase();
  if (cls.includes('firearm') || cls.includes('sniper') || cls.includes('gun')) return true;
  if (def?.projectileType === 'bullet' && def?.role !== 'armor' && !def?.isNaval && !def?.isAir) return true;
  return false;
}

function isUnitNavalOrAir(id, def) {
  if (def?.isNaval || def?.isAir) return true;
  if (NAVAL_AIR_UNIT_IDS.has(id)) return true;
  if (def?.role === 'naval') return true;
  if (def?.role === 'air_ai' && def?.animProfile !== 'mech') return true;
  return false;
}

function matchesUnitFilter(id, filterId) {
  if (!filterId || filterId === 'all') return true;
  const def = CIV_UNIT_BY_ID[id];
  if (filterId === 'firearms') return isUnitFirearms(id, def);
  if (filterId === 'mounted') return isUnitMounted(id, def);
  if (filterId === 'unmounted') return !isUnitMounted(id, def);
  if (filterId === 'naval_air') return isUnitNavalOrAir(id, def);
  return true;
}

function createUnitBadges(id, def) {
  const wrap = document.createElement('div');
  wrap.className = 'civ-model-card-badges';
  const mounted = isUnitMounted(id, def);
  const mBadge = document.createElement('span');
  mBadge.className = `civ-unit-badge ${mounted ? 'is-mounted' : 'is-unmounted'}`;
  mBadge.textContent = mounted ? 'Mounted' : 'Unmounted';
  wrap.appendChild(mBadge);
  if (isUnitFirearms(id, def)) {
    const fBadge = document.createElement('span');
    fBadge.className = 'civ-unit-badge is-firearms';
    fBadge.textContent = 'Firearms';
    wrap.appendChild(fBadge);
  }
  return wrap;
}

const RES_ICON_BY_ID = Object.fromEntries(CIV_RESOURCES.map((r) => [r.id, r.icon]));
const ERA_BY_ID = Object.fromEntries(CIV_ERAS.map((e) => [e.id, e]));

/** Cached lazy-loaded renderer model modules. */
const modelLoaders = {
  loaded: false,
  loading: null,
  unitMod: null,
  buildingMod: null,
  vehicleMod: null,
  envMod: null,
};

async function loadModelRenderers() {
  if (modelLoaders.loaded) return modelLoaders;
  if (modelLoaders.loading) return modelLoaders.loading;

  modelLoaders.loading = Promise.allSettled([
    import('../../renderer/civUnitModels.js'),
    import('../../renderer/civBuildingModels.js'),
    import('../../renderer/splineVehicleModels.js'),
    import('../../renderer/models/civEnvironmentModels.js'),
  ]).then(([uRes, bRes, vRes, eRes]) => {
    modelLoaders.unitMod = uRes.status === 'fulfilled' ? uRes.value : null;
    modelLoaders.buildingMod = bRes.status === 'fulfilled' ? bRes.value : null;
    modelLoaders.vehicleMod = vRes.status === 'fulfilled' ? vRes.value : null;
    modelLoaders.envMod = eRes.status === 'fulfilled' ? eRes.value : null;
    modelLoaders.loaded = true;
    modelLoaders.loading = null;
    return modelLoaders;
  });

  return modelLoaders.loading;
}

function titleCaseId(id) {
  return String(id || '')
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatCost(cost) {
  if (!cost || typeof cost !== 'object') return 'Free';
  const parts = [];
  for (const [k, v] of Object.entries(cost)) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) continue;
    parts.push(`${RES_ICON_BY_ID[k] || k} ${Math.round(n)}`);
  }
  return parts.length ? parts.join('  ') : 'Free';
}

function formatBonusVal(val, decimals = 0) {
  const n = Number(val) || 0;
  const rounded = decimals > 0 ? Number(n.toFixed(decimals)) : Math.round(n);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

/** Normalize stat bonus fields returned by `resolveUnitInventoryStats`. */
function extractInventoryBonuses(unitId, inventory) {
  if (!inventory) return { atk: 0, def: 0, rng: 0, spd: 0 };
  try {
    const res = resolveUnitInventoryStats(unitId, inventory);
    if (!res || typeof res !== 'object') return { atk: 0, def: 0, rng: 0, spd: 0 };
    const b = res.bonuses && typeof res.bonuses === 'object' ? res.bonuses : res;
    const atk = Number(b.atkBonus ?? b.attackBonus ?? b.atk ?? b.attack ?? 0) || 0;
    const def = Number(b.defBonus ?? b.armorBonus ?? b.defenseBonus ?? b.def ?? b.armor ?? b.defense ?? 0) || 0;
    const rng = Number(b.rangeBonus ?? b.rngBonus ?? b.rng ?? b.range ?? 0) || 0;
    const spd = Number(b.speedBonus ?? b.spdBonus ?? b.spd ?? b.speed ?? 0) || 0;
    return { atk, def, rng, spd };
  } catch {
    return { atk: 0, def: 0, rng: 0, spd: 0 };
  }
}

function getDefaultInventorySafe(unitId, eraIndex) {
  try {
    const inv = getDefaultUnitInventory(unitId, eraIndex);
    if (inv && typeof inv === 'object') return { ...inv };
  } catch { /* fall through */ }
  return { weapon: null, headgear: null, armor: null, offhand: null, pack: null };
}

function getCompatibleGearSafe(unitId, slot) {
  try {
    const items = getCompatibleGearForSlot(unitId, slot);
    if (Array.isArray(items)) {
      return items.map((it) => {
        if (typeof it === 'string') return { id: it, name: titleCaseId(it) };
        if (it && typeof it === 'object') {
          const id = String(it.id ?? it.key ?? '');
          return { id, name: String(it.name ?? it.label ?? titleCaseId(id)) };
        }
        return null;
      }).filter(Boolean);
    }
  } catch { /* fall through */ }
  return [];
}

function buildFallbackPose(action, timeSec) {
  const phase = (timeSec * 2.2) % 1;
  const s = Math.sin(phase * Math.PI * 2);
  return {
    action,
    phase,
    bobY: action === 'sleep' ? 2 : Math.abs(s) * (action === 'walk' ? -2.2 : -0.6),
    leftLeg: action === 'walk' ? s * 0.65 : 0,
    rightLeg: action === 'walk' ? -s * 0.65 : 0,
    leftArm: action === 'walk' ? -s * 0.45 : 0,
    rightArm: action === 'chop' || action === 'mine' || action === 'build' || action === 'attack' ? s * 0.9 : 0,
    toolAngle: action === 'chop' || action === 'mine' || action === 'build' ? s * 1.1 : 0,
    torsoLean: action === 'haul' ? 0.25 : 0,
    wheelAngle: timeSec * 4,
    treadPhase: phase,
    hoverY: Math.sin(timeSec * 3.5) * 2.5,
    thrusterGlow: 0.5 + 0.5 * Math.sin(timeSec * 6),
    oarAngle: s * 0.6,
    wakePhase: phase,
    rollAngle: s * 0.08,
    sailBillow: 0.6 + 0.2 * s,
    bankAngle: s * 0.12,
    afterburnerGlow: 0.6 + 0.4 * Math.sin(timeSec * 8),
  };
}

/** Paint a subtle day/night backdrop and isometric plinth on a preview canvas. */
function paintPreviewBackdrop(ctx, w, h, nightAlpha, isVehicle = false) {
  ctx.clearRect(0, 0, w, h);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (nightAlpha > 0.5) {
    grad.addColorStop(0, '#090d1a');
    grad.addColorStop(0.65, '#12182b');
    grad.addColorStop(1, '#1a2030');
  } else {
    grad.addColorStop(0, '#22201c');
    grad.addColorStop(0.65, '#1c1a17');
    grad.addColorStop(1, '#26231d');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * (isVehicle ? 0.58 : 0.68);
  const rx = w * 0.34;
  const ry = h * 0.16;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fillStyle = nightAlpha > 0.5 ? 'rgba(30, 41, 68, 0.72)' : 'rgba(62, 56, 46, 0.65)';
  ctx.fill();
  ctx.strokeStyle = nightAlpha > 0.5 ? 'rgba(96, 165, 250, 0.32)' : 'rgba(224, 161, 43, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/** Draw a clean fallback badge when a parallel model module is not yet present. */
function drawFallbackModelBadge(ctx, w, h, label, nightAlpha) {
  ctx.save();
  ctx.fillStyle = nightAlpha > 0.5 ? 'rgba(148, 163, 184, 0.85)' : 'rgba(243, 237, 224, 0.82)';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w * 0.5, h * 0.45);
  ctx.restore();
}

/** Singleton active viewer handle so repeated open calls replace/reuse cleanly. */
let activeViewer = null;

/**
 * Close and cleanly tear down the Model Showcase & Animation Codex modal,
 * cancelling its `requestAnimationFrame` loop and keyboard listener.
 */
/** Return true while the Model Showcase & Animation Codex modal is open. */
export function isCivModelViewerOpen() {
  return activeViewer !== null;
}

export function closeCivModelViewer() {
  if (!activeViewer) return;
  const v = activeViewer;
  activeViewer = null;
  v.destroy();
}

/**
 * Open the interactive Model Showcase & Animation Codex modal.
 *
 * @param {any} [game] Optional Game instance used to default the Era Selector and team color.
 * @returns {{ el: HTMLElement | null, close: () => void }}
 */
export function openCivModelViewer(game = null) {
  closeCivModelViewer();

  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) {
    return { el: null, close: closeCivModelViewer };
  }

  const playerFaction = Array.isArray(game?.state?.civFactions)
    ? (game.state.civFactions.find((f) => f && (f.id === 1 || f.isPlayer)) || game.state.civFactions[0])
    : null;

  const uiState = {
    tab: /** @type {'units'|'buildings'|'vehicles'} */ ('units'),
    unitFilter: /** @type {'all'|'firearms'|'mounted'|'unmounted'|'naval_air'} */ ('all'),
    buildingFilter: /** @type {'all'|'production'|'wonders_forts'|'civic_econ'} */ ('all'),
    eraIndex: Math.max(0, Math.min(CIV_ERAS.length - 1, Number(playerFaction?.eraIndex) || 0)),
    nightAlpha: 0,
    unitAction: 'idle',
    constructionPct: 100,
    hpPct: 100,
    isTraining: true,
    richnessPct: 100,
    teamColor: playerFaction?.color || '#2563eb',
    focused: /** @type {{ tab: 'units'|'buildings'|'vehicles', id: string } | null} */ (null),
    inventory: /** @type {Record<string, string | null> | null} */ (null),
    inventoryCustomized: false,
  };

  let rafId = 0;
  let destroyed = false;
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  /** @type {Array<{ id: string, tab: 'units'|'buildings'|'vehicles', canvas: HTMLCanvasElement, w: number, h: number }>} */
  let cardCanvases = [];
  /** @type {{ canvas: HTMLCanvasElement, w: number, h: number } | null} */
  let stageCanvasInfo = null;

  const getIdsForTab = (tab) => {
    if (tab === 'units') {
      const ids = modelLoaders.unitMod?.UNIT_MODEL_IDS;
      const base = Array.isArray(ids) && ids.length > 0 ? ids : CIV_UNIT_TYPES.map((u) => u.id);
      const missing = VECTOR_FOOT_UNIT_IDS.filter((vid) => !base.includes(vid));
      return missing.length > 0 ? [...base, ...missing] : base;
    }
    if (tab === 'buildings') {
      const ids = modelLoaders.buildingMod?.BUILDING_MODEL_IDS;
      return Array.isArray(ids) && ids.length > 0 ? ids : CIV_BUILDINGS.map((b) => b.id);
    }
    if (tab === 'world') {
      const resIds = Array.isArray(modelLoaders.envMod?.RESOURCE_MODEL_IDS) && modelLoaders.envMod.RESOURCE_MODEL_IDS.length > 0
        ? modelLoaders.envMod.RESOURCE_MODEL_IDS
        : DEFAULT_RESOURCE_MODEL_IDS;
      const projIds = Array.isArray(modelLoaders.envMod?.PROJECTILE_MODEL_IDS) && modelLoaders.envMod.PROJECTILE_MODEL_IDS.length > 0
        ? modelLoaders.envMod.PROJECTILE_MODEL_IDS
        : DEFAULT_PROJECTILE_MODEL_IDS;
      return [
        ...resIds.map((r) => `res:${r}`),
        ...projIds.map((p) => `proj:${p}`),
      ];
    }
    const ids = modelLoaders.vehicleMod?.SPLINE_VEHICLE_MODEL_IDS;
    return Array.isArray(ids) && ids.length > 0 ? ids : DEFAULT_SPLINE_VEHICLE_IDS;
  };

  const syncDefaultInventory = (unitId, eraIndex, force = false) => {
    if (!CUSTOMIZABLE_UNIT_IDS.has(unitId)) {
      uiState.inventory = null;
      uiState.inventoryCustomized = false;
      return;
    }
    if (!force && uiState.inventoryCustomized && uiState.inventory) return;
    uiState.inventory = getDefaultInventorySafe(unitId, eraIndex);
    uiState.inventoryCustomized = false;
  };

  // ---- Build Modal DOM ----
  const modal = document.createElement('div');
  modal.className = 'civ-model-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Model Showcase and Animation Codex');

  const dialog = document.createElement('div');
  dialog.className = 'civ-model-dialog';

  // Header
  const header = document.createElement('div');
  header.className = 'civ-tech-header';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'civ-tech-title-wrap';
  const titleEl = document.createElement('h2');
  titleEl.className = 'civ-tech-title';
  titleEl.textContent = '🎨 Model Showcase & Animation Codex';
  const subEl = document.createElement('div');
  subEl.className = 'civ-tech-subtitle';
  subEl.textContent = 'Inspect live procedural Units, Buildings, and Spline Vehicles across all 8 Eras & Day/Night lighting';
  titleWrap.append(titleEl, subEl);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'civ-rts-btn';
  closeBtn.textContent = '✕ Close';
  closeBtn.addEventListener('click', () => closeCivModelViewer());
  header.append(titleWrap, closeBtn);

  // Controls Toolbar (Tabs + Era + Day/Night + Context Pickers)
  const controls = document.createElement('div');
  controls.className = 'civ-model-controls';

  const tabBar = document.createElement('div');
  tabBar.className = 'civ-model-tabs';
  /** @type {Record<string, HTMLButtonElement>} */
  const tabBtns = {};
  const tabDefs = [
    ['units', 'Units'],
    ['buildings', 'Buildings'],
    ['vehicles', 'Spline Vehicles'],
    ['world', '🌲 World & VFX'],
  ];
  for (const [tid, label] of tabDefs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'civ-rts-btn civ-model-tab';
    b.dataset.tab = tid;
    b.textContent = label;
    b.addEventListener('click', () => {
      uiState.tab = /** @type {any} */ (tid);
      uiState.focused = null;
      uiState.inventory = null;
      uiState.inventoryCustomized = false;
      syncControls();
      renderStage();
      renderGrid();
    });
    tabBtns[tid] = b;
    tabBar.appendChild(b);
  }

  const rightControls = document.createElement('div');
  rightControls.className = 'civ-model-ctrl-group';

  // Era Selector (0..7)
  const eraWrap = document.createElement('label');
  eraWrap.className = 'civ-model-ctrl';
  const eraLbl = document.createElement('span');
  eraLbl.textContent = 'Era';
  const eraSelect = document.createElement('select');
  eraSelect.className = 'civ-model-select';
  for (let i = 0; i < CIV_ERAS.length; i++) {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = `${i + 1}. ${CIV_ERAS[i].name}`;
    eraSelect.appendChild(opt);
  }
  eraSelect.value = String(uiState.eraIndex);
  eraSelect.addEventListener('change', () => {
    uiState.eraIndex = Math.max(0, Math.min(CIV_ERAS.length - 1, Number(eraSelect.value) || 0));
    if (uiState.focused?.tab === 'units' && CUSTOMIZABLE_UNIT_IDS.has(uiState.focused.id)) {
      if (!uiState.inventoryCustomized) {
        syncDefaultInventory(uiState.focused.id, uiState.eraIndex, true);
        renderStage();
      }
    }
  });
  eraWrap.append(eraLbl, eraSelect);

  // Day / Night Toggle
  const nightBtn = document.createElement('button');
  nightBtn.type = 'button';
  nightBtn.className = 'civ-rts-btn';
  nightBtn.addEventListener('click', () => {
    uiState.nightAlpha = uiState.nightAlpha > 0.5 ? 0 : 0.92;
    syncControls();
  });

  // Unit Animation State Picker
  const animWrap = document.createElement('label');
  animWrap.className = 'civ-model-ctrl';
  const animLbl = document.createElement('span');
  animLbl.textContent = 'Anim';
  const animSelect = document.createElement('select');
  animSelect.className = 'civ-model-select';
  for (let i = 0; i < UNIT_ANIM_STATES.length; i++) {
    const st = UNIT_ANIM_STATES[i];
    const opt = document.createElement('option');
    opt.value = st;
    opt.textContent = titleCaseId(st);
    animSelect.appendChild(opt);
  }
  animSelect.value = uiState.unitAction;
  animSelect.addEventListener('change', () => {
    uiState.unitAction = animSelect.value;
  });
  animWrap.append(animLbl, animSelect);

  // Building Construction & Damage Sliders
  const bldSlidersWrap = document.createElement('div');
  bldSlidersWrap.className = 'civ-model-sliders';

  const constrWrap = document.createElement('label');
  constrWrap.className = 'civ-model-ctrl';
  const constrLbl = document.createElement('span');
  constrLbl.textContent = 'Build 100%';
  const constrInput = document.createElement('input');
  constrInput.type = 'range';
  constrInput.min = '0';
  constrInput.max = '100';
  constrInput.value = String(uiState.constructionPct);
  constrInput.addEventListener('input', () => {
    uiState.constructionPct = Number(constrInput.value);
    constrLbl.textContent = `Build ${uiState.constructionPct}%`;
  });
  constrWrap.append(constrLbl, constrInput);

  const hpWrap = document.createElement('label');
  hpWrap.className = 'civ-model-ctrl';
  const hpLbl = document.createElement('span');
  hpLbl.textContent = 'HP 100%';
  const hpInput = document.createElement('input');
  hpInput.type = 'range';
  hpInput.min = '10';
  hpInput.max = '100';
  hpInput.value = String(uiState.hpPct);
  hpInput.addEventListener('input', () => {
    uiState.hpPct = Number(hpInput.value);
    hpLbl.textContent = `HP ${uiState.hpPct}%`;
  });
  hpWrap.append(hpLbl, hpInput);

  const trainVfxWrap = document.createElement('label');
  trainVfxWrap.className = 'civ-model-ctrl civ-model-toggle';
  trainVfxWrap.title = 'Toggle live training animations (forge sparks, moving cranes, welding flashes, monastery auras)';
  const trainVfxInput = document.createElement('input');
  trainVfxInput.type = 'checkbox';
  trainVfxInput.checked = uiState.isTraining;
  trainVfxInput.dataset.control = 'training-vfx';
  const trainVfxLbl = document.createElement('span');
  trainVfxLbl.textContent = '⚙️ Training VFX';
  trainVfxInput.addEventListener('change', () => {
    uiState.isTraining = Boolean(trainVfxInput.checked);
  });
  trainVfxWrap.append(trainVfxInput, trainVfxLbl);

  bldSlidersWrap.append(constrWrap, hpWrap, trainVfxWrap);
  // World & VFX Resource Richness Slider (10-100%)
  const worldControlsWrap = document.createElement('div');
  worldControlsWrap.className = 'civ-model-sliders';
  const richWrap = document.createElement('label');
  richWrap.className = 'civ-model-ctrl';
  const richLbl = document.createElement('span');
  richLbl.textContent = 'Richness 100%';
  const richInput = document.createElement('input');
  richInput.type = 'range';
  richInput.min = '10';
  richInput.max = '100';
  richInput.value = String(uiState.richnessPct);
  richInput.dataset.control = 'resource-richness';
  richInput.addEventListener('input', () => {
    uiState.richnessPct = Math.max(10, Math.min(100, Number(richInput.value) || 100));
    richLbl.textContent = `Richness ${uiState.richnessPct}%`;
  });
  richWrap.append(richLbl, richInput);
  worldControlsWrap.appendChild(richWrap);

  rightControls.append(eraWrap, nightBtn, animWrap, bldSlidersWrap, worldControlsWrap);
  controls.append(tabBar, rightControls);

  // Unit Category Filter bar (Units tab only)
  const filterBar = document.createElement('div');
  filterBar.className = 'civ-model-filterbar';
  filterBar.setAttribute('role', 'toolbar');
  filterBar.setAttribute('aria-label', 'Unit Category Filters');
  /** @type {Record<string, HTMLButtonElement>} */
  const filterBtns = {};
  for (let i = 0; i < UNIT_FILTER_OPTIONS.length; i++) {
    const fOpt = UNIT_FILTER_OPTIONS[i];
    const fb = document.createElement('button');
    fb.type = 'button';
    fb.className = 'civ-filter-pill';
    fb.dataset.filter = fOpt.id;
    fb.textContent = fOpt.label;
    fb.addEventListener('click', () => {
      uiState.unitFilter = /** @type {any} */ (fOpt.id);
      syncControls();
      renderGrid();
    });
    filterBtns[fOpt.id] = fb;
    filterBar.appendChild(fb);
  }

  // Body (Zoom-In Stage + Responsive Preview Grid)
  const body = document.createElement('div');
  body.className = 'civ-model-body';

  const stageWrap = document.createElement('div');
  stageWrap.className = 'civ-model-stage';
  stageWrap.hidden = true;

  const gridEl = document.createElement('div');
  gridEl.className = 'civ-model-grid';

  body.append(stageWrap, gridEl);
  // Building Category Filter bar (Buildings tab only)
  const bldFilterBar = document.createElement('div');
  bldFilterBar.className = 'civ-model-filterbar';
  bldFilterBar.setAttribute('role', 'toolbar');
  bldFilterBar.setAttribute('aria-label', 'Building Category Filters');
  /** @type {Record<string, HTMLButtonElement>} */
  const bldFilterBtns = {};
  for (let i = 0; i < BUILDING_FILTER_OPTIONS.length; i++) {
    const fOpt = BUILDING_FILTER_OPTIONS[i];
    const fb = document.createElement('button');
    fb.type = 'button';
    fb.className = 'civ-filter-pill';
    fb.dataset.bldFilter = fOpt.id;
    fb.textContent = fOpt.label;
    fb.addEventListener('click', () => {
      uiState.buildingFilter = /** @type {any} */ (fOpt.id);
      syncControls();
      renderGrid();
    });
    bldFilterBtns[fOpt.id] = fb;
    bldFilterBar.appendChild(fb);
  }

  dialog.append(header, controls, filterBar, bldFilterBar, body);
  modal.appendChild(dialog);

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeCivModelViewer();
  });

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (uiState.focused) {
        uiState.focused = null;
        uiState.inventory = null;
        uiState.inventoryCustomized = false;
        renderStage();
      } else {
        closeCivModelViewer();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  function syncControls() {
    const unitCount = getIdsForTab('units').length;
    const bldCount = getIdsForTab('buildings').length;
    const vehCount = getIdsForTab('vehicles').length;
    const worldCount = getIdsForTab('world').length;
    tabBtns.units.textContent = `Units (${unitCount})`;
    tabBtns.buildings.textContent = `Buildings (${bldCount})`;
    tabBtns.vehicles.textContent = `Spline Vehicles (${vehCount})`;
    tabBtns.world.textContent = `🌲 World & VFX (${worldCount})`;

    for (const [tid, btn] of Object.entries(tabBtns)) {
      btn.classList.toggle('civ-btn-brass', uiState.tab === tid);
      btn.setAttribute('aria-pressed', String(uiState.tab === tid));
    }

    const isNight = uiState.nightAlpha > 0.5;
    nightBtn.textContent = isNight ? '🌙 Night (0.92)' : '☀️ Day (0.00)';
    nightBtn.classList.toggle('civ-btn-brass', isNight);

    animWrap.hidden = uiState.tab !== 'units';
    bldSlidersWrap.hidden = uiState.tab !== 'buildings';
    worldControlsWrap.hidden = uiState.tab !== 'world';
    filterBar.hidden = uiState.tab !== 'units';

    const allUnitIds = getIdsForTab('units');
    for (let i = 0; i < UNIT_FILTER_OPTIONS.length; i++) {
      const fOpt = UNIT_FILTER_OPTIONS[i];
      const fb = filterBtns[fOpt.id];
      if (!fb) continue;
      const cnt = fOpt.id === 'all'
        ? allUnitIds.length
        : allUnitIds.filter((uid) => matchesUnitFilter(uid, fOpt.id)).length;
      fb.textContent = `${fOpt.label} (${cnt})`;
      const active = uiState.unitFilter === fOpt.id;
      fb.classList.toggle('is-active', active);
      fb.setAttribute('aria-pressed', String(active));
    }

    bldFilterBar.hidden = uiState.tab !== 'buildings';
    const allBldIds = getIdsForTab('buildings');
    for (let i = 0; i < BUILDING_FILTER_OPTIONS.length; i++) {
      const fOpt = BUILDING_FILTER_OPTIONS[i];
      const fb = bldFilterBtns[fOpt.id];
      if (!fb) continue;
      const cnt = fOpt.id === 'all'
        ? allBldIds.length
        : allBldIds.filter((bid) => matchesBuildingFilter(bid, fOpt.id)).length;
      fb.textContent = `${fOpt.label} (${cnt})`;
      const active = uiState.buildingFilter === fOpt.id;
      fb.classList.toggle('is-active', active);
      fb.setAttribute('aria-pressed', String(active));
    }
  }

  function setupHiDpiCanvas(w, h) {
    const c = document.createElement('canvas');
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const ctx = c.getContext('2d');
    if (ctx && dpr !== 1) ctx.scale(dpr, dpr);
    return c;
  }

  /** Build the Equipment & Inventory Loadout customizer panel for Archer/Infantry units. */
  function buildInventoryPanel(unitId) {
    const panel = document.createElement('div');
    panel.className = 'civ-inv-panel';
    panel.dataset.unitId = unitId;

    const head = document.createElement('div');
    head.className = 'civ-inv-header';
    const hTitle = document.createElement('span');
    hTitle.className = 'civ-inv-title';
    hTitle.textContent = '⚔️ Equipment & Inventory Loadout';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'civ-rts-btn civ-inv-reset';
    resetBtn.textContent = '↺ Reset to Era Default';
    resetBtn.addEventListener('click', () => {
      syncDefaultInventory(unitId, uiState.eraIndex, true);
      renderStage();
    });
    head.append(hTitle, resetBtn);

    const bonusRow = document.createElement('div');
    bonusRow.className = 'civ-inv-bonuses';

    const renderBonuses = () => {
      bonusRow.replaceChildren();
      const b = extractInventoryBonuses(unitId, uiState.inventory);
      const defs = [
        ['ATK', b.atk, 0],
        ['DEF', b.def, 0],
        ['RNG', b.rng, 1],
        ['SPD', b.spd, 3],
      ];
      for (const [label, val, dec] of defs) {
        const chip = document.createElement('span');
        chip.className = 'civ-inv-bonus-chip';
        if (val > 0) chip.classList.add('is-pos');
        else if (val < 0) chip.classList.add('is-neg');
        chip.textContent = `${formatBonusVal(val, dec)} ${label}`;
        bonusRow.appendChild(chip);
      }
    };

    const slotsGrid = document.createElement('div');
    slotsGrid.className = 'civ-inv-slots';

    const slots = UNIT_INVENTORY_SLOTS;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const field = document.createElement('label');
      field.className = 'civ-inv-slot';

      const lbl = document.createElement('span');
      lbl.className = 'civ-inv-slot-label';
      lbl.textContent = INVENTORY_SLOT_LABELS[slot] || titleCaseId(slot);

      const sel = document.createElement('select');
      sel.className = 'civ-model-select civ-inv-select';
      sel.dataset.slot = slot;

      const compat = getCompatibleGearSafe(unitId, slot);
      const curVal = uiState.inventory ? (uiState.inventory[slot] ?? '') : '';

      const hasNone = compat.some((item) => item.id === '' || item.id === 'none');
      if (!hasNone) {
        const noneOpt = document.createElement('option');
        noneOpt.value = '';
        noneOpt.textContent = 'None';
        sel.appendChild(noneOpt);
      }

      const seen = new Set(['']);
      for (let j = 0; j < compat.length; j++) {
        const item = compat[j];
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = item.name;
        sel.appendChild(opt);
      }

      if (curVal && !seen.has(curVal)) {
        const opt = document.createElement('option');
        opt.value = curVal;
        opt.textContent = titleCaseId(curVal);
        sel.appendChild(opt);
      }

      sel.value = curVal || '';
      sel.addEventListener('change', () => {
        if (!uiState.inventory) uiState.inventory = getDefaultInventorySafe(unitId, uiState.eraIndex);
        uiState.inventory[slot] = sel.value === '' ? null : sel.value;
        uiState.inventoryCustomized = true;
        renderBonuses();
      });

      field.append(lbl, sel);
      slotsGrid.appendChild(field);
    }

    renderBonuses();
    panel.append(head, bonusRow, slotsGrid);
    return panel;
  }

  function renderStage() {
    stageWrap.replaceChildren();
    stageCanvasInfo = null;
    if (!uiState.focused) {
      stageWrap.hidden = true;
      return;
    }

    stageWrap.hidden = false;
    const { tab, id } = uiState.focused;
    const stageW = 320;
    const stageH = 220;
    const canvas = setupHiDpiCanvas(stageW, stageH);
    canvas.className = 'civ-model-stage-canvas';
    stageCanvasInfo = { canvas, w: stageW, h: stageH };

    const info = document.createElement('div');
    info.className = 'civ-model-stage-info';

    const topRow = document.createElement('div');
    topRow.className = 'civ-model-stage-top';
    const titleBox = document.createElement('div');
    titleBox.className = 'civ-model-stage-title-wrap';
    const nameEl = document.createElement('h3');
    nameEl.className = 'civ-model-stage-title';
    titleBox.appendChild(nameEl);

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'civ-rts-btn';
    backBtn.textContent = '✕ Close Zoom';
    backBtn.addEventListener('click', () => {
      uiState.focused = null;
      uiState.inventory = null;
      uiState.inventoryCustomized = false;
      renderStage();
    });

    const statsGrid = document.createElement('div');
    statsGrid.className = 'civ-model-stats';

    const addStat = (k, v) => {
      const chip = document.createElement('div');
      chip.className = 'civ-model-stat';
      const kl = document.createElement('span');
      kl.className = 'civ-model-stat-k';
      kl.textContent = k;
      const vl = document.createElement('span');
      vl.className = 'civ-model-stat-v';
      vl.textContent = String(v);
      chip.append(kl, vl);
      statsGrid.appendChild(chip);
    };

    const descEl = document.createElement('p');
    descEl.className = 'civ-model-stage-desc';

    if (tab === 'units') {
      const def = CIV_UNIT_BY_ID[id];
      nameEl.textContent = def ? def.name : titleCaseId(id);
      if (def) {
        addStat('Role', titleCaseId(def.role));
        addStat('Era', ERA_BY_ID[def.eraId]?.name || titleCaseId(def.eraId));
        addStat('HP', def.hp);
        addStat('Attack', def.attack);
        addStat('Armor', def.armor);
        addStat('Range', def.range);
        addStat('Speed', def.speed);
        addStat('Pop Cost', def.popCost);
        addStat('Cost', formatCost(def.cost));
        if (def.trainBuilding) addStat('Trained At', CIV_BUILDING_BY_ID[def.trainBuilding]?.name || titleCaseId(def.trainBuilding));
        descEl.textContent = def.desc || '';
      } else {
        addStat('Model ID', id);
        descEl.textContent = 'Procedural civilization unit model.';
      }
    } else if (tab === 'buildings') {
      const def = CIV_BUILDING_BY_ID[id];
      nameEl.textContent = def ? def.name : titleCaseId(id);
      if (def) {
        addStat('Category', titleCaseId(def.category));
        addStat('Era', ERA_BY_ID[def.eraId]?.name || titleCaseId(def.eraId));
        addStat('Footprint', `${def.footprint?.w || 2}×${def.footprint?.h || 2}`);
        addStat('HP', def.hp);
        addStat('Build Work', def.buildWork);
        if (def.popCap) addStat('Pop Cap', `+${def.popCap}`);
        if (def.territoryRadius) addStat('Territory', `${def.territoryRadius} tiles`);
        if (def.sciencePerDay) addStat('Science/Day', `+${def.sciencePerDay}`);
        if (def.computePerDay) addStat('Compute/Day', `+${def.computePerDay}`);
        if (def.attack) addStat('Defense Atk', `${def.attack} (r ${def.attackRange})`);
        if (Number(def.wonderPoints) > 0) addStat('Wonder Points', `+${def.wonderPoints} WP`);
        addStat('Cost', formatCost(def.cost));
        const trainedIds = [];
        if (Array.isArray(def.trainsUnits)) {
          for (let ti = 0; ti < def.trainsUnits.length; ti++) {
            const uid = def.trainsUnits[ti];
            if (uid && !trainedIds.includes(uid)) trainedIds.push(uid);
          }
        }
        for (let ti = 0; ti < CIV_UNIT_TYPES.length; ti++) {
          const u = CIV_UNIT_TYPES[ti];
          if (u && u.trainBuilding === id && !trainedIds.includes(u.id)) {
            trainedIds.push(u.id);
          }
        }
        if (trainedIds.length > 0) {
          addStat('Trains', trainedIds.map((uid) => CIV_UNIT_BY_ID[uid]?.name || titleCaseId(uid)).join(', '));
        }
        descEl.textContent = def.desc || '';
      } else {
        addStat('Model ID', id);
        descEl.textContent = 'Procedural civilization structure model.';
      }
    } else if (tab === 'world') {
      const item = parseWorldItemId(id);
      if (item.kind === 'resource') {
        const icon = RES_ICON_BY_ID[item.id] || '🌲';
        nameEl.textContent = `${icon} ${titleCaseId(item.id)} Deposit`;
        addStat('Category', 'Resource Node');
        addStat('Model ID', item.id);
        addStat('Richness', `${uiState.richnessPct}%`);
        addStat('Lighting', uiState.nightAlpha > 0.5 ? 'Night' : 'Daylight');
        descEl.textContent = 'Procedural gatherable resource deposit that visually depletes as richness drops from 100% down to 10%.';
      } else {
        nameEl.textContent = `💥 ${titleCaseId(item.id)}`;
        addStat('Category', 'Battle Projectile VFX');
        addStat('Model ID', item.id);
        addStat('Era Preview', CIV_ERAS[uiState.eraIndex]?.name || `Era ${uiState.eraIndex + 1}`);
        addStat('Lighting', uiState.nightAlpha > 0.5 ? 'Night Glow' : 'Daylight');
        descEl.textContent = 'Procedural battle projectile and weapon trail VFX animated live across the stage.';
      }
    } else {
      nameEl.textContent = titleCaseId(id);
      addStat('Model ID', id);
      addStat('Era Preview', CIV_ERAS[uiState.eraIndex]?.name || `Era ${uiState.eraIndex + 1}`);
      addStat('Lighting', uiState.nightAlpha > 0.5 ? 'Night Headlights' : 'Daylight');
      descEl.textContent = 'Procedural spline-oriented transit vehicle model rendered live across heading angles.';
    }

    if (tab === 'units') {
      titleBox.appendChild(createUnitBadges(id, CIV_UNIT_BY_ID[id]));
    } else if (tab === 'buildings' && isBuildingWonder(id, CIV_BUILDING_BY_ID[id])) {
      const wb = document.createElement('div');
      wb.className = 'civ-model-card-badges';
      wb.appendChild(createWonderBadge(id, CIV_BUILDING_BY_ID[id]));
      titleBox.appendChild(wb);
    }
    topRow.append(titleBox, backBtn);
    info.append(topRow, descEl, statsGrid);

    if (tab === 'buildings') {
      const bDef = CIV_BUILDING_BY_ID[id];
      if (bDef?.wonderBonus) {
        const wBox = document.createElement('div');
        wBox.className = 'civ-wonder-bonus-box';
        wBox.textContent = `🏛️ Wonder Bonus: ${bDef.wonderBonus}`;
        info.appendChild(wBox);
      }
    }

    if (tab === 'units' && CUSTOMIZABLE_UNIT_IDS.has(id)) {
      if (!uiState.inventory) syncDefaultInventory(id, uiState.eraIndex, true);
      info.appendChild(buildInventoryPanel(id));
    }

    stageWrap.append(canvas, info);
  }

  function renderGrid() {
    gridEl.replaceChildren();
    cardCanvases = [];
    const rawIds = getIdsForTab(uiState.tab);
    const ids = uiState.tab === 'units'
      ? rawIds.filter((uid) => matchesUnitFilter(uid, uiState.unitFilter))
      : uiState.tab === 'buildings'
        ? rawIds.filter((bid) => matchesBuildingFilter(bid, uiState.buildingFilter))
        : rawIds;
    const cw = 176;
    const ch = 128;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'civ-model-card';
      card.dataset.modelId = id;
      card.dataset.modelTab = uiState.tab;

      const canvas = setupHiDpiCanvas(cw, ch);
      canvas.className = 'civ-model-canvas';
      cardCanvases.push({ id, tab: uiState.tab, canvas, w: cw, h: ch });

      const meta = document.createElement('div');
      meta.className = 'civ-model-card-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'civ-model-card-name';
      const tagEl = document.createElement('div');
      tagEl.className = 'civ-model-card-tag';

      if (uiState.tab === 'units') {
        const def = CIV_UNIT_BY_ID[id];
        nameEl.textContent = def ? def.name : titleCaseId(id);
        tagEl.textContent = def ? `${titleCaseId(def.role)} • ${ERA_BY_ID[def.eraId]?.name || ''}` : 'Unit';
      } else if (uiState.tab === 'buildings') {
        const def = CIV_BUILDING_BY_ID[id];
        nameEl.textContent = def ? def.name : titleCaseId(id);
        tagEl.textContent = def ? `${titleCaseId(def.category)} • ${def.footprint?.w || 2}×${def.footprint?.h || 2}` : 'Building';
      } else if (uiState.tab === 'world') {
        const item = parseWorldItemId(id);
        if (item.kind === 'resource') {
          const icon = RES_ICON_BY_ID[item.id] || '🌲';
          nameEl.textContent = `${icon} ${titleCaseId(item.id)}`;
          tagEl.textContent = 'Resource Node';
        } else {
          nameEl.textContent = titleCaseId(item.id);
          tagEl.textContent = 'Projectile VFX';
        }
      } else {
        nameEl.textContent = titleCaseId(id);
        tagEl.textContent = 'Spline Transit Vehicle';
      }

      meta.append(nameEl, tagEl);
      if (uiState.tab === 'units') {
        meta.appendChild(createUnitBadges(id, CIV_UNIT_BY_ID[id]));
      } else if (uiState.tab === 'buildings' && isBuildingWonder(id, CIV_BUILDING_BY_ID[id])) {
        const bDef = CIV_BUILDING_BY_ID[id];
        const wb = document.createElement('div');
        wb.className = 'civ-model-card-badges';
        wb.appendChild(createWonderBadge(id, bDef));
        meta.appendChild(wb);
        if (bDef?.wonderBonus) {
          const wLine = document.createElement('div');
          wLine.className = 'civ-wonder-bonus-line';
          wLine.textContent = bDef.wonderBonus;
          meta.appendChild(wLine);
          card.title = `${bDef.name} — ${bDef.wonderBonus}`;
        }
      }
      card.append(canvas, meta);
      card.addEventListener('click', () => {
        uiState.focused = { tab: uiState.tab, id };
        uiState.inventoryCustomized = false;
        syncDefaultInventory(id, uiState.eraIndex, true);
        renderStage();
        stageWrap.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      });

      gridEl.appendChild(card);
    }
  }

  function drawItem(ctx, w, h, tab, id, timeSec, scaleMult = 1) {
    const nightAlpha = uiState.nightAlpha;
    paintPreviewBackdrop(ctx, w, h, nightAlpha, tab === 'vehicles');

    const cx = w * 0.5;
    const cy = h * (tab === 'vehicles' ? 0.54 : tab === 'buildings' ? 0.64 : 0.62);

    if (tab === 'units') {
      const def = CIV_UNIT_BY_ID[id];
      const era = uiState.eraIndex || 0;
      const action = uiState.unitAction || 'idle';
      const dir8 = Math.floor((timeSec * 0.45) % 8);
      const frame = action === 'walk' || action === 'haul' ? Math.floor(timeSec * 4) % 4
        : action === 'attack' || action === 'chop' || action === 'mine' || action === 'build' || action === 'forage' ? Math.floor(timeSec * 3) % 2
        : action === 'dead' ? Math.min(2, Math.floor(timeSec * 2))
        : Math.floor(timeSec * 1) % 2;
      const scale = 1.55 * scaleMult;
      // Canonical final sprite (GLB first inside getFinalUnitSprite, else atlas). Descriptor math per DeepSeek contract.
      const spr = getFinalUnitSpriteForType(id, era, { action, dir8, frame, teamColor: uiState.teamColor });
      if (spr) {
        // Foot shadow only for figure sprites without baked shadows (GLB/vector rigs); procedural atlas art bakes its own.
        if (!spr.direct || spr.kind === 'glb' || spr.kind === 'vector') {
          ctx.save(); ctx.translate(cx, cy); ctx.scale(scale, scale);
          try { drawFootLockedShadow(ctx, spr.feet || [{ x: 0, y: 0, lift: 0 }], !!spr.flip); } catch {}
          ctx.restore();
        }
        ctx.save();
        if (spr.flip) { ctx.translate(cx, cy); ctx.scale(-1, 1); ctx.drawImage(spr.canvas, spr.sx, spr.sy, spr.sw, spr.sh, -spr.pivotX * scale, -spr.pivotY * scale, spr.worldW * scale, spr.worldH * scale); }
        else ctx.drawImage(spr.canvas, spr.sx, spr.sy, spr.sw, spr.sh, cx - spr.pivotX * scale, cy - spr.pivotY * scale, spr.worldW * scale, spr.worldH * scale);
        ctx.restore();
      } else {
        // Not loaded / unavailable: badge stays visible; canonical preload (GLB plan or selective atlas) fills later frames. No live model.
        preloadUnitSpritesForTypes([id], era).catch(() => {});
        drawFallbackModelBadge(ctx, w, h, def ? def.name : titleCaseId(id), nightAlpha);
      }
      return;
    }
    if (tab === 'buildings') {
      const def = CIV_BUILDING_BY_ID[id];
      const cRatio = uiState.constructionPct / 100;
      const hpRatio = uiState.hpPct / 100;
      const mockBld = {
        id: 1,
        typeId: id,
        factionId: 1,
        w: def?.footprint?.w || 2,
        h: def?.footprint?.h || 2,
        completed: uiState.constructionPct >= 100,
        buildProgress: (def?.buildWork || 200) * cRatio,
        hp: Math.round((def?.hp || 500) * hpRatio),
        maxHp: def?.hp || 500,
        isTraining: uiState.isTraining,
        trainQueue: uiState.isTraining
          ? [{ typeId: def?.trainsUnits?.[0] || 'villager', remainingTicks: 60, totalTicks: 120 }]
          : [],
      };
      const drawFn = modelLoaders.buildingMod?.drawCivBuildingModel;
      if (typeof drawFn === 'function') {
        ctx.save();
        try {
          drawFn(ctx, mockBld, {
            x: cx,
            y: cy,
            scale: 1.05 * scaleMult,
            eraIndex: uiState.eraIndex,
            nightAlpha,
            timeSec,
            teamColor: uiState.teamColor,
            constructionPct: cRatio,
            hpPct: hpRatio,
            isTraining: uiState.isTraining,
          });
        } catch {
          drawFallbackModelBadge(ctx, w, h, def ? def.name : titleCaseId(id), nightAlpha);
        }
        ctx.restore();
      } else {
        drawFallbackModelBadge(ctx, w, h, def ? def.name : titleCaseId(id), nightAlpha);
      }
      return;
    }

    if (tab === 'world') {
      const item = parseWorldItemId(id);
      if (item.kind === 'resource') {
        const richness = Math.max(0.1, Math.min(1, uiState.richnessPct / 100));
        const mockNode = {
          id: 1,
          type: item.id,
          resourceType: item.id,
          kind: item.id,
          amount: Math.round(500 * richness),
          maxAmount: 500,
          richness,
        };
        const drawFn = modelLoaders.envMod?.drawResourceNodeModel;
        if (typeof drawFn === 'function') {
          ctx.save();
          try {
            drawFn(ctx, mockNode, {
              x: cx,
              y: cy,
              scale: 1.45 * scaleMult,
              richness,
              richnessPct: uiState.richnessPct,
              eraIndex: uiState.eraIndex,
              nightAlpha,
              timeSec,
            });
          } catch {
            drawFallbackModelBadge(ctx, w, h, titleCaseId(item.id), nightAlpha);
          }
          ctx.restore();
        } else {
          drawFallbackModelBadge(ctx, w, h, `${RES_ICON_BY_ID[item.id] || ''} ${titleCaseId(item.id)} (${uiState.richnessPct}%)`, nightAlpha);
        }
        return;
      }

      // Battle Projectile VFX animated across the stage
      const progress = (timeSec * 0.75) % 1;
      const x0 = w * 0.16;
      const y0 = h * 0.62;
      const x1 = w * 0.84;
      const y1 = h * 0.36;
      const px = x0 + (x1 - x0) * progress;
      const py = y0 + (y1 - y0) * progress;
      const angle = Math.atan2(y1 - y0, x1 - x0);
      const mockProj = {
        id: 1,
        type: item.id,
        projectileType: item.id,
        kind: item.id,
        x: px,
        y: py,
        startX: x0,
        startY: y0,
        targetX: x1,
        targetY: y1,
        progress,
        angle,
      };
      const drawFn = modelLoaders.envMod?.drawBattleProjectileModel;
      if (typeof drawFn === 'function') {
        ctx.save();
        try {
          drawFn(ctx, mockProj, {
            x: px,
            y: py,
            x0,
            y0,
            x1,
            y1,
            startX: x0,
            startY: y0,
            targetX: x1,
            targetY: y1,
            progress,
            angle,
            scale: 1.2 * scaleMult,
            eraIndex: uiState.eraIndex,
            nightAlpha,
            timeSec,
            teamColor: uiState.teamColor,
          });
        } catch {
          drawFallbackModelBadge(ctx, w, h, titleCaseId(item.id), nightAlpha);
        }
        ctx.restore();
      } else {
        drawFallbackModelBadge(ctx, w, h, titleCaseId(item.id), nightAlpha);
      }
      return;
    }

    // Spline Vehicles
    const mockVeh = { id: 1, modelId: id, typeId: id, kind: id };
    const angle = Math.sin(timeSec * 0.65) * 0.45 - 0.35;
    const drawFn = modelLoaders.vehicleMod?.drawSplineVehicleModel;
    if (typeof drawFn === 'function') {
      ctx.save();
      try {
        drawFn(ctx, mockVeh, {
          x: cx,
          y: cy,
          angle,
          scale: 1.5 * scaleMult,
          eraIndex: uiState.eraIndex,
          nightAlpha,
          timeSec,
          teamColor: uiState.teamColor,
        });
      } catch {
        drawFallbackModelBadge(ctx, w, h, titleCaseId(id), nightAlpha);
      }
      ctx.restore();
    } else {
      drawFallbackModelBadge(ctx, w, h, titleCaseId(id), nightAlpha);
    }
  }

  function frame(now) {
    if (destroyed) return;
    const timeSec = Math.max(0, (now - startMs) / 1000);

    for (let i = 0; i < cardCanvases.length; i++) {
      const item = cardCanvases[i];
      const ctx = item.canvas.getContext('2d');
      if (ctx) drawItem(ctx, item.w, item.h, item.tab, item.id, timeSec, 1);
    }

    if (uiState.focused && stageCanvasInfo) {
      const ctx = stageCanvasInfo.canvas.getContext('2d');
      if (ctx) {
        drawItem(
          ctx,
          stageCanvasInfo.w,
          stageCanvasInfo.h,
          uiState.focused.tab,
          uiState.focused.id,
          timeSec,
          1.45,
        );
      }
    }

    rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(frame) : 0;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    window.removeEventListener('keydown', onKeyDown, true);
    if (modal.parentNode) modal.parentNode.removeChild(modal);
  }

  activeViewer = { destroy };

  syncControls();
  renderGrid();
  document.body.appendChild(modal);

  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(frame);
  }
  loadModelRenderers().then(() => {
    if (destroyed) return;
    syncControls();
    renderGrid();
    if (uiState.focused) {
      if (uiState.focused.tab === 'units' && CUSTOMIZABLE_UNIT_IDS.has(uiState.focused.id) && !uiState.inventoryCustomized) {
        syncDefaultInventory(uiState.focused.id, uiState.eraIndex, true);
      }
      renderStage();
    }
  });

  return { el: modal, close: closeCivModelViewer };
}
